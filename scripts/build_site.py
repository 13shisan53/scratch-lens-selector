"""把海康 + 大华（华睿 iRAYPLE）抓取结果整理成选型工具用的统一结构，并生成多页面站点。

输入：data/hik_products.json、data/hik_camera_params.json、data/dahua_products.json、scripts/layout.html、scripts/pages/*.html
输出：data/selector-data.js（双品牌统一数据）
      data/dahua-data.js（大华紧凑数据，便于单独引用）
      index.html / select.html / library.html / guide.html（总网页 + 子网页）

用法：python scripts/build_site.py
"""

import json
import os
import re

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def rnum(s, default=0.0):
    m = re.search(r"[-+]?\d+(?:\.\d+)?", s or "")
    return float(m.group(0)) if m else default


def parse_res(s):
    m = re.search(r"(\d+)\s*[×xX*]\s*(\d+)", s or "")
    return (int(m.group(1)), int(m.group(2))) if m else (0, 0)


def parse_px(s):
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:μm|um|µm)", s or "")
    return float(m.group(1)) if m else 0.0


def norm_iface(s):
    s = (s or "").lower()
    if "10gige" in s or "10 gigabit" in s or "10 gigabit" in s:
        return "10GigE"
    if "cxp" in s or "coaxpress" in s:
        return "CoaXPress"
    if "camera link" in s or "cameralink" in s:
        return "CameraLink"
    if "usb" in s:
        return "USB3.0"
    if "gige" in s or "gigabit" in s or "poe" in s:
        return "GigE"
    if "fakra" in s:
        return "FAKRA"
    return "其他"


def norm_mount(s):
    t = (s or "").upper().replace(" ", "").replace("×", "X").replace("*", "X")
    if "C-MOUNT" in t or "CMOUNT" in t or t.startswith("C-") or t == "C" or "C口" in (s or ""):
        return "C"
    if "CS-MOUNT" in t or "CSMOUNT" in t:
        return "CS"
    if "M58" in t:
        return "M58"
    if "M72" in t:
        return "M72"
    if "M42" in t:
        return "M42"
    if "M12" in t:
        return "M12"
    if "F-MOUNT" in t or "F接口" in (s or ""):
        return "F"
    return "其他"


def circle_mm(s):
    """'Φ9 mm(1/1.8'')' -> 9.0；'1.1"' -> 17.6（按 16mm/英寸换算）。"""
    t = s or ""
    m = re.search(r"[Φφ]\s*(\d+(?:\.\d+)?)\s*(?:mm|MM)?", t)
    if m:
        return float(m.group(1))
    m = re.search(r"(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)\s*[\"”″]", t)
    if m:
        return round(16.0 * float(m.group(1)) / float(m.group(2)), 2)
    m = re.search(r"(\d+(?:\.\d+)?)\s*[\"”″]", t)
    if m:
        return round(16.0 * float(m.group(1)), 2)
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:mm|MM)\b", t)
    return float(m.group(1)) if m else 0.0


def parse_size(s):
    """'720×32 mm' -> 720（取最长边）；'φ74×20 mm' -> 74。"""
    vals = [float(x) for x in re.findall(r"(?<![\d.])(\d+(?:\.\d+)?)(?![\d.])", s or "")]
    return max(vals) if vals else 0.0


def parse_inch(s):
    """从传感器类型 '1/2.9\"CMOS' / '1.1\"' 解析靶面；无则返回空。"""
    m = re.search(r"(\d+(?:\.\d+)?\s*/\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?)\s*[\"”]", s or "")
    if not m:
        return ""
    v = m.group(1).replace(" ", "")
    return v + '"'


INCH_DIAG = [
    ("1/4", 4.0), ("1/3.6", 5.0), ("1/3.2", 5.7), ("1/3", 6.0), ("1/2.9", 6.23),
    ("1/2.8", 6.46), ("1/2.7", 6.72), ("1/2.5", 7.18), ("1/2.3", 7.66), ("1/2", 8.0),
    ("1/1.8", 8.93), ("1/1.7", 9.5), ("2/3", 11.0), ("1/1.2", 13.3), ("1", 16.0),
    ("1.1", 17.6), ("4/3", 21.6), ("1.2", 19.3),
]


def guess_inch(w, h, px):
    diag = (w * px / 1000.0) ** 2 + (h * px / 1000.0) ** 2
    diag = diag ** 0.5
    best = min(INCH_DIAG, key=lambda kv: abs(kv[1] - diag))
    return best[0] + '"'


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


# ---------------- 相机 ----------------

# 官网 status 非「已发布」的型号（即将退市 / 已下架）不进选型库，避免推荐停产件。
EOL = ("即将退市", "已下架", "停产")


def alive(row):
    st = row.get("status")
    return not st or st not in EOL


def hik_cameras(raw, params):
    out = []
    status = {r["model"]: r.get("status") for r in raw["groups"]["camera"]["rows"]}
    for r in params.get("rows", []):
        if (status.get(r["model"]) or "") in EOL:
            continue
        p = r.get("params") or {}
        w, h = parse_res(p.get("分辨率"))
        px = rnum(p.get("像元尺寸"))
        if not (w and h and px):
            continue
        out.append({
            "brand": "HIK", "m": r["model"], "w": w, "h": h, "px": px,
            "inch": p.get("靶面尺寸") or guess_inch(w, h, px),
            "fps": rnum(p.get("最大帧率")),
            "if": norm_iface(p.get("数据接口")),
            "mount": norm_mount(p.get("镜头接口")),
            "exp": (p.get("曝光时间") or "").replace(" ", ""),
            "mp": round(w * h / 1e6, 1),
            "color": "Mono",
            "sensor": p.get("传感器型号") or "",
            "snr": p.get("信噪比") or "",
            "dr": p.get("动态范围") or "",
            "bits": p.get("位深") or "",
            "pw": p.get("功耗") or "",
            "wt": p.get("重量") or "",
            "d": r.get("desc") or "",
        })
    return out


def dahua_cameras(rows):
    out = []
    for r in rows:
        p = r.get("params") or {}
        w, h = parse_res(p.get("分辨率"))
        px = parse_px(p.get("像元"))
        if not (w and h and px):
            continue
        color = ""
        c = p.get("黑白/彩色") or ""
        if "黑白" in c or "Mono" in c:
            color = "Mono"
        elif "彩色" in c or "Color" in c:
            color = "Color"
        inch = parse_inch(p.get("传感器类型"))
        desc = strip_html(r.get("desc")) or r.get("category") or ""
        out.append({
            "brand": "DH", "m": r["model"], "w": w, "h": h, "px": px,
            "inch": inch or guess_inch(w, h, px),
            "fps": rnum(p.get("帧率")),
            "if": norm_iface(p.get("接口")),
            "mount": norm_mount(p.get("镜头接口")),
            "exp": (p.get("快门曝光") or "").replace(" ", ""),
            "mp": round(w * h / 1e6, 1),
            "color": color,
            "sensor": p.get("传感器") or "",
            "snr": p.get("信噪比") or "",
            "dr": p.get("动态范围") or "",
            "bits": p.get("位深") or "",
            "pw": p.get("功耗") or "",
            "wt": p.get("净重") or "",
            "d": desc[:120],
        })
    return out


def strip_html(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    s = re.sub(r"&[a-z]+;", " ", s)
    return re.sub(r"\s+", " ", s).strip()


# ---------------- 镜头 ----------------

def hik_lenses(raw):
    out = []
    for r in raw["groups"]["lens_fa"]["rows"]:
        if not alive(r):
            continue
        s = r["spec"]
        f = rnum(s.get("焦距"))
        if not f:
            continue
        out.append({
            "brand": "HIK", "m": r["model"], "f": f, "fn": s.get("F数") or "",
            "circle": circle_mm(s.get("像面尺寸")),
            "mount": norm_mount(s.get("接口类型")),
            "mod": 0.0, "dist": 0.0, "series": "MVL",
            "d": r.get("desc") or "",
        })
    return out


def dahua_lenses(rows):
    out = []
    for r in rows:
        p = r.get("params") or {}
        f = rnum(p.get("镜头焦距"))
        if not f:
            continue
        focus = p.get("对焦范围") or ""
        mod = 0.0
        m = re.search(r"([\d.]+)\s*m\b", focus)
        if m:
            mod = float(m.group(1)) * 1000
        dist = 0.0
        dv = p.get("光学畸变") or ""
        if dv:
            dist = rnum(dv)
            if "%" not in dv and abs(dist) <= 0.2:
                dist *= 100
        out.append({
            "brand": "DH", "m": r["model"], "f": f,
            "fn": p.get("光圈孔径") or p.get("光圈") or "",
            "circle": circle_mm(p.get("像面尺寸")),
            "mount": norm_mount(p.get("安装接口")),
            "mod": mod, "dist": abs(dist), "series": p.get("系列") or "",
            "d": strip_html(r.get("desc"))[:120] or p.get("系列") or "",
        })
    return out


def norm_tele(rows_hik, rows_dh):
    out = []
    for r in rows_hik:
        if not alive(r):
            continue
        s = r.get("spec") or {}
        mag = rnum(s.get("放大倍率"))
        if not mag:
            continue
        wd_txt = s.get("工作距离") or ""
        out.append({
            "brand": "HIK", "m": r["model"], "mag": mag, "wd": rnum(wd_txt),
            "wdTxt": wd_txt, "circle": circle_mm(s.get("像面尺寸")),
            "mount": norm_mount(s.get("接口类型")), "fno": "", "dof": "", "res": "",
            "dist": 0.0, "d": r.get("desc") or "",
        })
    for r in rows_dh:
        p = r.get("params") or {}
        mag = rnum(p.get("放大倍率"))
        if not mag:
            continue
        out.append({
            "brand": "DH", "m": r["model"], "mag": mag, "wd": rnum(p.get("工作距离")),
            "wdTxt": p.get("工作距离") or "", "circle": circle_mm(p.get("像方视野")),
            "mount": norm_mount(p.get("相机接口")), "fno": p.get("F数") or "",
            "dof": p.get("景深") or "", "res": p.get("分辨力") or "",
            "dist": abs(rnum(p.get("光学畸变"))), "d": strip_html(r.get("desc"))[:140],
        })
    return out


# ---------------- 光源 ----------------

LIGHT_MAP = [
    ("环形无影", "环形光源"), ("穹顶", "穹顶光源"), ("圆顶", "穹顶光源"),
    ("平面无影", "面光源"), ("平行面", "平行面光源"), ("平行同轴", "同轴光源"),
    ("同轴", "同轴光源"), ("高均匀条形", "条形光源"), ("组合条形", "条形光源"),
    ("条形", "条形光源"), ("VCSEL", "线光源"), ("高亮线", "线光源"),
    ("同轴线扫", "线光源"), ("线光源", "线光源"), ("开孔", "面光源"),
    ("面光源", "面光源"), ("背光", "面光源"), ("环形", "环形光源"),
    ("点光源", "点光源"),
]


def canon_light(t):
    t = t or ""
    for k, v in LIGHT_MAP:
        if k in t:
            return v
    return "其他"


HIK_LIGHT_TYPE = [
    ("MV-LGSS", "穹顶光源"), ("MV-LGES", "平面无影光源"), ("MV-LRSS", "环形无影光源"),
    ("MV-LRDS", "环形光源"), ("MV-LLDS", "条形光源"), ("MV-LLAS", "组合条形光源"),
    ("MV-LTHS", "高亮线光源"), ("MV-LTDS", "线光源"), ("MV-LTVS", "VCSEL线光源"),
    ("MV-LTVM", "VCSEL线光源"), ("MV-LBSS", "面光源(背光)"), ("MV-LBPS", "平行面光源"),
    ("MV-LBES", "中孔面光源"), ("MV-LBFH", "侧导平行面光源"), ("MV-LCDS", "同轴光源"),
    ("MV-LTZ", "同轴光源"), ("MV-LDSS", "点光源"), ("MV-LDFM", "点光源"),
    ("MV-LDFS", "点光源"), ("MV-CTH", "开孔面光源"),
]


def hik_light_type(model, desc):
    for pre, name in HIK_LIGHT_TYPE:
        if (model or "").startswith(pre):
            return name
    if "环" in (desc or ""):
        return "环形光源"
    if "面" in (desc or ""):
        return "面光源"
    if "线" in (desc or ""):
        return "线光源"
    return "其他"


def hik_light_color(model, desc):
    d = desc or ""
    for k, v in (("红外", "IR"), ("白色", "白光"), ("红色", "红光"),
                 ("蓝色", "蓝光"), ("绿色", "绿光")):
        if k in d:
            return v
    tail = (model or "").split("-")[-1].upper()
    if tail.startswith("IR"):
        return "IR"
    return {"W": "白光", "R": "红光", "B": "蓝光", "G": "绿光"}.get(
        tail[0] if tail else "", "其他")


def hik_light_size(model):
    m = re.match(r"MV-L[A-Z]{3}(?:-H)?-(\d+(?:\.\d+)?)", model or "")
    return float(m.group(1)) if m else 0.0


def hik_light_angle(desc):
    m = re.search(r"(\d+)\s*°", desc or "")
    return int(m.group(1)) if m else 0


def hik_lights(raw):
    out, seen = [], set()
    for g in ("light_std", "light_hik"):
        for r in raw["groups"][g]["rows"]:
            if r["model"] in seen or not alive(r):
                continue
            seen.add(r["model"])
            s = r["spec"]
            t_raw = hik_light_type(r["model"], r.get("desc") or "")
            out.append({
                "brand": "HIK", "m": r["model"], "t": canon_light(t_raw),
                "tRaw": t_raw, "color": hik_light_color(r["model"], r.get("desc") or ""),
                "if": s.get("接口类型") or "", "p": rnum(s.get("功率")),
                "pTx": s.get("功率") or "", "size": hik_light_size(r["model"]),
                "angle": hik_light_angle(r.get("desc") or ""), "hole": 0.0,
                "volt": "", "d": r.get("desc") or "",
            })
    return out


def dahua_lights(rows):
    out = []
    for r in rows:
        p = r.get("params") or {}
        size = parse_size(p.get("发光面尺寸"))
        if not size:
            size = parse_size(p.get("产品尺寸"))
        out.append({
            "brand": "DH", "m": r["model"], "t": canon_light(p.get("类型")),
            "tRaw": p.get("类型") or "", "color": p.get("颜色") or "",
            "if": p.get("光源接口") or "", "p": rnum(p.get("功率")),
            "pTx": p.get("功率") or "", "size": size,
            "angle": rnum(p.get("发光角度")), "hole": circle_mm(p.get("开孔直径")),
            "volt": p.get("输入电压") or "",
            "d": (strip_html(r.get("desc"))[:100] or p.get("类型") or ""),
        })
    return out


def dahua_controllers(rows):
    out = []
    for r in rows:
        p = r.get("params") or {}
        out.append({
            "brand": "DH", "m": r["model"], "t": p.get("类型") or "",
            "ch": int(rnum(p.get("通道数"), 1)),
            "p": rnum(p.get("输出功率")), "vin": p.get("输入电压") or "",
            "vout": p.get("输出电压") or "", "iout": p.get("输出电流") or "",
            "if": p.get("供电接口") or "", "dim": p.get("亮度控制") or "",
            "d": strip_html(r.get("desc"))[:100],
        })
    return out


def main():
    with open(os.path.join(HERE, "data", "hik_products.json"), encoding="utf-8") as f:
        hik_raw = json.load(f)
    with open(os.path.join(HERE, "data", "hik_camera_params.json"), encoding="utf-8") as f:
        hik_params = json.load(f)
    with open(os.path.join(HERE, "data", "dahua_products.json"), encoding="utf-8") as f:
        dh_raw = json.load(f)

    cameras = hik_cameras(hik_raw, hik_params) + dahua_cameras(dh_raw["groups"]["camera"]["rows"])
    lenses = hik_lenses(hik_raw) + dahua_lenses(
        dh_raw["groups"]["lens_fa"]["rows"] + dh_raw["groups"]["lens_large"]["rows"])
    tele = norm_tele(hik_raw["groups"]["lens_tele"]["rows"], dh_raw["groups"]["lens_tele"]["rows"])
    lights = hik_lights(hik_raw) + dahua_lights(dh_raw["groups"]["light"]["rows"])
    controls = dahua_controllers(dh_raw["groups"]["light_ctrl"]["rows"])

    cameras.sort(key=lambda c: (c["w"] * c["h"], c["m"]))
    lenses.sort(key=lambda x: (x["brand"], x["f"], x["m"]))
    tele.sort(key=lambda x: (x["brand"], x["mag"], x["m"]))
    lights.sort(key=lambda x: (x["brand"], x["t"], x["m"]))
    controls.sort(key=lambda x: (x["p"], x["m"]))

    data = {
        "meta": {
            "sources": {
                "HIK": "https://www.hikrobotics.com/cn/machinevision/visionproduct",
                "DH": "https://www.irayple.com/cn/product/vision",
            },
            "fetchedAt": {
                "HIK": hik_raw.get("fetched_at") or "2026-10-26",
                "DH": dh_raw.get("fetched_at") or "",
            },
            "counts": {
                "cameras": len(cameras), "lenses": len(lenses),
                "tele": len(tele), "lights": len(lights), "controls": len(controls),
            },
            "brands": {
                "HIK": {"name": "海康机器人", "cameras": sum(1 for c in cameras if c["brand"] == "HIK"),
                        "lenses": sum(1 for x in lenses if x["brand"] == "HIK"),
                        "tele": sum(1 for x in tele if x["brand"] == "HIK"),
                        "lights": sum(1 for x in lights if x["brand"] == "HIK")},
                "DH": {"name": "大华机器视觉", "cameras": sum(1 for c in cameras if c["brand"] == "DH"),
                       "lenses": sum(1 for x in lenses if x["brand"] == "DH"),
                       "tele": sum(1 for x in tele if x["brand"] == "DH"),
                       "lights": sum(1 for x in lights if x["brand"] == "DH")},
            },
        },
        "cameras": cameras, "lenses": lenses, "tele": tele,
        "lights": lights, "controls": controls,
    }
    js = "window.SELECTOR = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
    with open(os.path.join(HERE, "data", "selector-data.js"), "w", encoding="utf-8") as f:
        f.write(js)

    dh = {"meta": data["meta"]["brands"]["DH"], "cameras": [c for c in cameras if c["brand"] == "DH"],
          "lenses": [x for x in lenses if x["brand"] == "DH"],
          "tele": [x for x in tele if x["brand"] == "DH"],
          "lights": [x for x in lights if x["brand"] == "DH"], "controls": controls}
    with open(os.path.join(HERE, "data", "dahua-data.js"), "w", encoding="utf-8") as f:
        f.write("window.DAHUA = " + json.dumps(dh, ensure_ascii=False, separators=(",", ":")) + ";\n")

    # ---------------- 多页面站点渲染 ----------------
    counts = data["meta"]["counts"]
    brands = data["meta"]["brands"]
    hik_time = data["meta"]["fetchedAt"]["HIK"]
    dh_time = data["meta"]["fetchedAt"]["DH"]

    def pct(part, total):
        return "%.1f" % (part * 100.0 / total) if total else "0"

    tokens = {
        "CAM": str(counts["cameras"]),
        "LENS": str(counts["lenses"]),
        "TELE": str(counts["tele"]),
        "LIGHT": str(counts["lights"]),
        "CTRL": str(counts["controls"]),
        "HIK_TIME": hik_time,
        "DH_TIME": dh_time,
        "UPDATED": "%s / %s" % (hik_time, dh_time),
    }
    for prefix, key in (("CAM", "cameras"), ("LENS", "lenses"), ("TELE", "tele"), ("LIGHT", "lights")):
        hik_n = brands["HIK"][key]
        dh_n = brands["DH"][key]
        total = counts[key]
        tokens[prefix] = str(total)
        tokens[prefix + "_HIK"] = str(hik_n)
        tokens[prefix + "_DH"] = str(dh_n)
        tokens[prefix + "_HIK_PCT"] = pct(hik_n, total)
        tokens[prefix + "_DH_PCT"] = pct(dh_n, total)

    nav_items = [
        ("index.html", "home", "首页"),
        ("select.html", "select", "选型计算"),
        ("library.html", "library", "型号数据库"),
        ("guide.html", "guide", "原理与打光"),
    ]

    def nav_html(active):
        out = []
        for href, key, label in nav_items:
            cls = ' class="on"' if key == active else ""
            out.append('<a href="%s"%s>%s</a>' % (href, cls, label))
        return "".join(out)

    PAGES = [
        {
            "file": "index.html", "key": "home", "template": "home.html",
            "title": "划痕检测光学选型助手 · 海康 / 大华双品牌",
            "desc": "输入视场、最小划痕宽度与产线速度，自动给出海康机器人与大华（华睿 iRAYPLE）双品牌相机 + FA / 远心镜头 + 光源 + 控制器的可落地光学选型方案，并完成精度、带宽、曝光、景深、衍射与像面覆盖校核。",
            "meta": "",
            "scripts": ["assets/site.js"],
        },
        {
            "file": "select.html", "key": "select", "template": "select.html",
            "title": "选型计算 · 划痕检测光学选型助手",
            "desc": "输入检测条件，双品牌同条件对比相机、FA / 远心镜头、光源与控制器，并导出 BOM / CSV / PDF。",
            "meta": '<script src="data/selector-data.js"></script>',
            "scripts": ["assets/site.js", "assets/select.js"],
        },
        {
            "file": "library.html", "key": "library", "template": "library.html",
            "title": "型号数据库 · 划痕检测光学选型助手",
            "desc": "海康机器人 × 大华华睿官网在售工业相机、FA 镜头、远心镜头、光源与控制器全量型号库，可搜索、排序、按品牌筛选。",
            "meta": '<script src="data/selector-data.js"></script>',
            "scripts": ["assets/site.js", "assets/library.js"],
        },
        {
            "file": "guide.html", "key": "guide", "template": "guide.html",
            "title": "原理与打光 · 划痕检测光学选型助手",
            "desc": "划痕检测光学选型公式、镜头与景深 / 曝光 / 带宽校核方法、双品牌评分逻辑与材质打光策略对照表。",
            "meta": "",
            "scripts": ["assets/site.js"],
        },
    ]

    layout_path = os.path.join(HERE, "scripts", "layout.html")
    with open(layout_path, encoding="utf-8") as f:
        layout = f.read()

    leftover = re.compile(r"\{\{[A-Z0-9_]+\}\}")
    for pg in PAGES:
        tpl_path = os.path.join(HERE, "scripts", "pages", pg["template"])
        with open(tpl_path, encoding="utf-8") as f:
            body = f.read()
        scripts = "\n".join('<script src="%s"></script>' % s for s in pg["scripts"])
        for k, v in tokens.items():
            body = body.replace("{{" + k + "}}", v)
        repl = {
            "TITLE": pg["title"],
            "DESC": pg["desc"],
            "PAGE": pg["key"],
            "NAV": nav_html(pg["key"]),
            "BODY": body,
            "UPDATED": tokens["UPDATED"],
            "META_SCRIPT": pg["meta"],
            "SCRIPTS": scripts,
        }
        html = layout
        for k, v in repl.items():
            html = html.replace("{{" + k + "}}", v)
        left = leftover.findall(html)
        if left:
            raise RuntimeError("%s 存在未替换占位符：%s" % (pg["file"], ", ".join(sorted(set(left)))))
        with open(os.path.join(HERE, pg["file"]), "w", encoding="utf-8") as f:
            f.write(html)

    print("cameras=%d (HIK %d / DH %d)" % (
        len(cameras), brands["HIK"]["cameras"], brands["DH"]["cameras"]))
    print("lenses=%d tele=%d lights=%d controls=%d" % (len(lenses), len(tele), len(lights), len(controls)))
    for name in ("selector-data.js", "dahua-data.js"):
        p = os.path.join(HERE, "data", name)
        print("%s %.1f KB" % (name, os.path.getsize(p) / 1024))
    for pg in PAGES:
        p = os.path.join(HERE, pg["file"])
        print("%s %.1f KB" % (pg["file"], os.path.getsize(p) / 1024))


if __name__ == "__main__":
    main()
