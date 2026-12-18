"""抓取大华机器视觉（华睿 iRayple，www.irayple.com）真实型号与参数。

大华股份机器视觉产品线现以「华睿科技 / iRAYPLE」品牌运营，官网为 www.irayple.com。
本脚本直接调用官网前台接口，无需登录：

  分类： GET https://www.irayple.com/api/vision/firstClassification
  系列： GET https://www.irayple.com/api/vision/childClassification?id=<分类ID>
  列表： GET https://www.irayple.com/api/vision/productListNew?id=<系列ID>&page=<n>
  详情： GET https://www.irayple.com/api/product/productDetails?id=<产品ID>

用法：python scripts/fetch_dahua.py
输出：data/dahua_products.json（相机 / 镜头 / 光源 / 光源控制器 + 全部参数）

说明：列表接口每页固定 16 条，详情接口返回分组参数（基本参数 / 接口 / 结构 / 环境…），
      脚本把每组展开成 {参数名: 参数值}，后续 build_site.py 再归一化。
"""

import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import requests
from requests.adapters import HTTPAdapter

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

BASE = "https://www.irayple.com"
API = BASE + "/api"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Referer": BASE + "/cn/product/vision",
}

# 官网 HTTPS 首连握手较慢，复用连接（keep-alive）可把每条约 20 s 降到 0.1–0.2 s。
_local = threading.local()


def session():
    s = getattr(_local, "s", None)
    if s is None:
        s = requests.Session()
        s.headers.update(HEADERS)
        s.mount("https://", HTTPAdapter(pool_connections=4, pool_maxsize=8, max_retries=2))
        _local.s = s
    return s

# (key, 名称, 官网分类/系列 ID)
GROUPS = [
    ("camera", "面阵相机", ["110", "298", "178", "161", "234"]),
    ("camera_line", "线阵相机", ["117"]),
    ("lens_fa", "面阵镜头", ["122"]),
    ("lens_large", "线阵/大面阵镜头", ["187"]),
    ("lens_tele", "远心镜头", ["188"]),
    ("light", "工业光源", ["216"]),
    ("light_ctrl", "光源控制器", ["217"]),
]

PAGE_SIZE = 16


def get_json(url, params=None, tries=3):
    last = None
    for i in range(tries):
        try:
            r = session().get(url, params=params, timeout=60)
            r.raise_for_status()
            return r.json()
        except Exception as e:  # 网络抖动重试
            last = e
            time.sleep(0.6 * (i + 1))
    raise last


def fetch_series(sid):
    """一个系列的全部产品（列表页 + 详情）。"""
    first = get_json(API + "/vision/productListNew", {"id": sid, "page": 1}).get("data") or {}
    pages = int(first.get("totalPage") or 1)
    rows = list(first.get("list") or [])
    for p in range(2, pages + 1):
        d = get_json(API + "/vision/productListNew", {"id": sid, "page": p}).get("data") or {}
        rows.extend(d.get("list") or [])
        time.sleep(0.15)
    return rows


def fetch_detail(pid):
    """产品详情：把分组参数展开为字典。"""
    for i in range(3):
        try:
            d = get_json(API + "/product/productDetails", {"id": pid}).get("data") or {}
            params, groups = {}, {}
            for g in d.get("parameter") or []:
                key = (g.get("belong") or "").strip()
                kv = {}
                for c in g.get("child") or []:
                    n = (c.get("attr_name") or "").strip()
                    v = (c.get("attr_value") or "").strip()
                    if n:
                        kv[n] = v
                        params.setdefault(n, v)
                if kv:
                    groups[key] = kv
            return {
                "id": str(pid),
                "model": (d.get("model") or "").strip(),
                "category": (d.get("category_name") or "").strip(),
                "desc": (d.get("product_details") or "").strip(),
                "img": (d.get("imageArr") or [""])[0],
                "params": params,
                "groups": groups,
            }
        except Exception:
            time.sleep(0.6 * (i + 1))
    return {"id": str(pid), "error": "detail failed"}


def main():
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    dst = os.path.join(here, "data")
    os.makedirs(dst, exist_ok=True)
    cache_path = os.path.join(dst, "dahua_details.json")
    cache = {}
    if os.path.exists(cache_path):
        try:
            with open(cache_path, encoding="utf-8") as f:
                cache = json.load(f)
            print("detail cache: %d" % len(cache))
        except Exception:
            cache = {}

    out = {
        "source": BASE + "/cn/product/vision",
        "api": API,
        "brand": "大华机器视觉 / 华睿 iRAYPLE",
        "fetched_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "groups": {},
    }

    for key, name, series_ids in GROUPS:
        print("fetching %s ..." % name)
        rows, seen = [], set()
        for sid in series_ids:
            try:
                part = fetch_series(sid)
            except Exception as e:
                print("  series %s failed: %s" % (sid, e))
                continue
            for r in part:
                model = (r.get("model") or "").strip()
                pid = str(r.get("id") or "")
                if not model or not pid or model in seen:
                    continue
                seen.add(model)
                rows.append({
                    "id": pid,
                    "model": model,
                    "recommend": r.get("recommend"),
                    "listing": r.get("listing"),
                    "item": r.get("item") or {},
                })
        print("  %d models, fetching details ..." % len(rows))

        todo = [r["id"] for r in rows if r["id"] not in cache]
        done = 0
        with ThreadPoolExecutor(max_workers=8) as ex:
            for d in ex.map(fetch_detail, todo):
                cache[d["id"]] = d
                done += 1
                if done % 40 == 0:
                    print("    detail %d/%d" % (done, len(todo)))
                    with open(cache_path, "w", encoding="utf-8") as f:
                        json.dump(cache, f, ensure_ascii=False, separators=(",", ":"))

        merged = []
        for r in rows:
            d = cache.get(r["id"]) or {}
            merged.append({
                "model": r["model"],
                "id": r["id"],
                "recommend": r.get("recommend"),
                "item": r.get("item") or {},
                "category": d.get("category") or "",
                "desc": d.get("desc") or "",
                "img": d.get("img") or "",
                "params": d.get("params") or {},
                "groups": d.get("groups") or {},
            })
        out["groups"][key] = {"name": name, "rows": merged}
        print("  -> %d rows" % len(merged))

    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False, separators=(",", ":"))

    path = os.path.join(dst, "dahua_products.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("written %s (%.0f KB)" % (path, os.path.getsize(path) / 1024))


if __name__ == "__main__":
    main()
