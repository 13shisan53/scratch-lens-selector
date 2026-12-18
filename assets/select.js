/* 选型计算页逻辑 */
(function () {
  const D = window.SELECTOR;
  if (!D) {
    document.getElementById('out').innerHTML = '<div class="empty">数据未加载：请确认 data/selector-data.js 与页面在同一目录下。</div>';
    return;
  }
  const { fmt, esc, clamp, brandName, toast } = window.UI;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const M = D.meta;

  const IF_BW = { GigE: 118, 'USB3.0': 350, '10GigE': 1100, CoaXPress: 1200, CameraLink: 680, FAKRA: 350, '其他': 100 };
  const IF_FACTOR = { GigE: 1, 'USB3.0': 1.08, '10GigE': 1.7, CoaXPress: 2.1, CameraLink: 2.0, FAKRA: 1.5, '其他': 1 };

  /* ---------- 输入 ---------- */
  const IDS = ['fovW', 'fovH', 'defect', 'pxPer', 'blurPx', 'dofReq', 'wdMin', 'wdMax', 'speed', 'color',
    'material', 'scratch', 'surface', 'brandMode', 'monoMode', 'iface', 'priority', 'wantTele', 'allowRot'];
  const DEFAULTS = {};
  const KEY = 'scratch-selector-v3';

  function readInputs() {
    const o = {};
    IDS.forEach(id => {
      const el = $('#' + id);
      o[id] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? +el.value : el.value);
    });
    return o;
  }
  IDS.forEach(id => {
    const el = $('#' + id);
    DEFAULTS[id] = el.type === 'checkbox' ? el.checked : el.value;
  });
  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!saved) return;
      IDS.forEach(id => {
        if (!(id in saved)) return;
        const el = $('#' + id);
        if (el.type === 'checkbox') el.checked = !!saved[id]; else el.value = saved[id];
      });
    } catch (e) {}
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(readInputs())); } catch (e) {}
  }

  /* ---------- 基础 ---------- */
  function sensorOf(cam, rot) {
    const w = rot ? cam.h : cam.w, h = rot ? cam.w : cam.h;
    return { w, h, mw: w * cam.px / 1000, mh: h * cam.px / 1000, diag: Math.hypot(w * cam.px / 1000, h * cam.px / 1000) };
  }
  function mountOk(cam, lens) {
    if (!cam.mount || !lens.mount) return false;
    if (cam.mount === lens.mount) return true;
    if (cam.mount === 'CS' && lens.mount === 'C') return true;
    return false;
  }
  function parseF(fn) {
    const s = (fn || '').toUpperCase();
    const nums = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);
    if (!nums.length) return { min: 2.8, max: 11 };
    const min = Math.min.apply(null, nums);
    let max = Math.max.apply(null, nums);
    if (/C\b/.test(s) && max === min) max = 16;
    if (max <= min) max = Math.min(16, min * 4);
    return { min, max };
  }
  function expMinUs(s) {
    const t = (s || '').toLowerCase().replace(/μs|us|微秒/g, 'us');
    const m = t.match(/([\d.]+)\s*us/);
    return m ? +m[1] : 0;
  }
  const dataRate = cam => cam.w * cam.h * cam.fps / 1e6;
  const costIndex = cam => Math.pow(cam.mp, 0.55) * (IF_FACTOR[cam.if] || 1.2) * (cam.color === 'Color' ? 1.06 : 1);
  function parseDofMm(s) {
    const m = (s || '').match(/([\d.]+)\s*mm/i);
    return m ? +m[1] : 0;
  }

  /* ---------- 需求 ---------- */
  function requirements(o) {
    const acc = o.defect / Math.max(1, o.pxPer);
    const needW = Math.ceil(o.fovW / acc);
    const needH = Math.ceil(o.fovH / acc);
    const fpsNeed = o.speed > 0 ? o.speed / o.fovH : 0;
    return { acc, needW, needH, fpsNeed, wdMid: (o.wdMin + o.wdMax) / 2, dofReq: o.dofReq || 0, o };
  }

  /* ---------- 相机 ---------- */
  function evalCamera(cam, req) {
    const o = req.o;
    const fitN = cam.w >= req.needW && cam.h >= req.needH;
    const fitR = o.allowRot && cam.h >= req.needW && cam.w >= req.needH;
    if (!fitN && !fitR) return null;
    const rot = !fitN && fitR;
    const s = sensorOf(cam, rot);
    const realAcc = o.fovW / s.w;
    const defectPx = o.defect / realAcc;
    const bwCap = (IF_BW[cam.if] || 100) * 0.85;
    const rate = dataRate(cam);
    let fpsEff = cam.fps, bwOk = rate <= bwCap;
    if (!bwOk) fpsEff = bwCap * 1e6 / (cam.w * cam.h);
    const fpsOk = fpsEff >= req.fpsNeed * 0.999;
    if (!fpsOk && o.speed > 0) return null;
    if (cam.color === 'Color' && o.monoMode === 'only') return null;
    if (o.iface && cam.if !== o.iface) return null;
    const over = Math.max(1, (cam.w * cam.h) / (req.needW * req.needH));
    const weight = o.priority === 'cost' ? 46 : 20;
    let score = (over - 1) * weight + costIndex(cam) * (o.priority === 'cost' ? 5.2 : 1.6);
    if (cam.color === 'Color') score += 400;
    if (!bwOk) score += 15;
    if (!fpsOk) score += 2e5;
    if (cam.px < 2.5) score += 90;
    if (/板级|裸板|单板/.test(cam.d || '')) score += 60;
    if (/双目/.test(cam.d || '')) score += 40;
    if (req.fpsNeed > 0 && cam.fps > req.fpsNeed * 8) score += 25;
    return { cam, rot, s, realAcc, defectPx, bwOk, fpsOk, fpsEff, rate, bwCap, score, over };
  }
  function rankCameras(brand, req) {
    const out = [];
    for (const cam of D.cameras) {
      if (cam.brand !== brand) continue;
      const e = evalCamera(cam, req);
      if (e) out.push(e);
    }
    out.sort((a, b) => a.score - b.score || a.cam.m.localeCompare(b.cam.m));
    return out;
  }

  /* ---------- FA 镜头 ---------- */
  function evalLens(lens, camEval, req) {
    const o = req.o;
    if (!mountOk(camEval.cam, lens)) return null;
    if (!(lens.f > 0)) return null;
    if (o.color !== 'IR' && /(NIR|SWIR|红外|短波红外|900-1700|紫外|UV)/i.test(lens.m + ' ' + (lens.d || '') + ' ' + (lens.series || ''))) return null;
    const sw = camEval.s.mw, sh = camEval.s.mh, diag = camEval.s.diag;
    if (lens.circle > 0 && lens.circle < diag * 0.985) return null;
    const beta = Math.min(sw / o.fovW, sh / o.fovH);
    const wdNeed = lens.f * (1 + beta) / beta;
    if (lens.mod > 0 && wdNeed < lens.mod * 0.98) return null;
    if (wdNeed < o.wdMin * 0.85 || wdNeed > o.wdMax * 1.15) return null;
    const fovW = sw / beta, fovH = sh / beta;
    const wdOut = wdNeed < o.wdMin ? (o.wdMin - wdNeed) / o.wdMin
      : (wdNeed > o.wdMax ? (wdNeed - o.wdMax) / o.wdMax : 0);
    const wdDev = Math.abs(wdNeed - req.wdMid) / req.wdMid;
    const F = parseF(lens.fn);
    const c = 2 * camEval.cam.px / 1000;
    const fNeed = req.dofReq > 0 ? (req.dofReq * beta * beta) / (2 * c * (1 + beta)) : F.min;
    const fUse = clamp(fNeed, F.min, Math.min(F.max, 11));
    const dof = 2 * fUse * c * (1 + beta) / (beta * beta);
    const diffrUm = 2.44 * 0.55 * fUse;
    const diffrPx = diffrUm / camEval.cam.px;
    const overCircle = lens.circle > 0 ? lens.circle / diag - 1 : 0;
    const fReq = req.wdMid * beta / (1 + beta);
    const score = wdOut * 5000 + wdDev * 90 + Math.max(0, overCircle) * 45
      + (lens.dist || 0) * 4 + (lens.mod > 0 && lens.mod > wdNeed * 0.9 ? 60 : 0);
    return { lens, mag: beta, beta, fovW, fovH, wdNeed, wdOut, wdDev, fReq, F, fUse, dof, diffrUm, diffrPx, overCircle, score, err: wdOut };
  }
  function rankLenses(camEval, req, brand) {
    const out = [];
    for (const l of D.lenses) {
      if (brand && l.brand !== brand) continue;
      const e = evalLens(l, camEval, req);
      if (e) out.push(e);
    }
    out.sort((a, b) => a.score - b.score);
    return out;
  }

  /* ---------- 远心 ---------- */
  function evalTele(t, camEval, req) {
    const o = req.o;
    if (!mountOk(camEval.cam, t)) return null;
    const diag = camEval.s.diag;
    if (t.circle > 0 && t.circle < diag * 0.98) return null;
    const magReq = Math.min(camEval.s.mw / o.fovW, camEval.s.mh / o.fovH);
    const err = Math.abs(t.mag - magReq) / magReq;
    if (err > 0.22) return null;
    const wdOk = !t.wd || (t.wd >= o.wdMin * 0.85 && t.wd <= o.wdMax * 1.15);
    const fovW = camEval.s.mw / t.mag, fovH = camEval.s.mh / t.mag;
    if (fovW < o.fovW * 0.98 || fovH < o.fovH * 0.98) return null;
    const score = err * 1000 + (wdOk ? 0 : 250) + Math.max(0, t.circle / diag - 1) * 30;
    return { t, magReq, err, wdOk, fovW, fovH, score };
  }
  function rankTele(camEval, req, brand) {
    const out = [];
    for (const t of D.tele) {
      if (brand && t.brand !== brand) continue;
      const e = evalTele(t, camEval, req);
      if (e) out.push(e);
    }
    out.sort((a, b) => a.score - b.score);
    return out;
  }

  /* ---------- 光源 ---------- */
  const LIGHT_PLAN = {
    '金属': { '线状划痕': ['环形光源', '同轴光源', '条形光源'], '微裂纹': ['环形光源', '同轴光源', '条形光源'], '凹坑': ['穹顶光源', '环形光源', '同轴光源'], '油污': ['同轴光源', '条形光源', '环形光源'] },
    '玻璃': { '线状划痕': ['平行面光源', '面光源', '环形光源'], '微裂纹': ['平行面光源', '面光源', '同轴光源'], '凹坑': ['环形光源', '穹顶光源', '面光源'], '油污': ['面光源', '同轴光源', '平行面光源'] },
    '塑料': { '线状划痕': ['条形光源', '环形光源', '同轴光源'], '微裂纹': ['条形光源', '环形光源', '同轴光源'], '凹坑': ['穹顶光源', '条形光源', '环形光源'], '油污': ['同轴光源', '条形光源', '环形光源'] },
    '涂层': { '线状划痕': ['环形光源', '条形光源', '同轴光源'], '微裂纹': ['环形光源', '条形光源', '同轴光源'], '凹坑': ['穹顶光源', '环形光源', '同轴光源'], '油污': ['同轴光源', '条形光源', '环形光源'] },
    '陶瓷': { '线状划痕': ['同轴光源', '环形光源', '条形光源'], '微裂纹': ['环形光源', '同轴光源', '条形光源'], '凹坑': ['穹顶光源', '环形光源', '同轴光源'], '油污': ['同轴光源', '条形光源', '环形光源'] }
  };
  function lightTypes(o) {
    let types = (LIGHT_PLAN[o.material] || {})[o.scratch] || ['环形光源'];
    types = types.slice();
    if (o.surface !== '平面') types = ['穹顶光源'].concat(types.filter(t => t !== '穹顶光源'));
    return types;
  }
  function lightNeedSize(type, o) {
    const long = Math.max(o.fovW, o.fovH);
    const diag = Math.hypot(o.fovW, o.fovH);
    if (type === '条形光源') return { need: long, ideal: long * 1.25 };
    if (type === '线光源') return { need: long, ideal: long * 1.2 };
    if (type === '环形光源') return { need: diag * 0.85, ideal: diag * 1.15 };
    if (type === '穹顶光源') return { need: diag * 0.9, ideal: diag * 1.2 };
    return { need: diag * 0.85, ideal: diag * 1.05 };
  }
  function pickLights(brand, o) {
    const types = lightTypes(o);
    const picked = [];
    for (const type of types) {
      const { need, ideal } = lightNeedSize(type, o);
      const cands = [];
      for (const l of D.lights) {
        if (l.brand !== brand || l.t !== type) continue;
        const colorOk = !o.color || l.color === o.color;
        const size = l.size || 0;
        const sizeOk = size <= 0 || size >= need;
        let score = (colorOk ? 0 : 1200) + (sizeOk ? 0 : 1500)
          + (size > 0 ? Math.abs(size - ideal) / Math.max(ideal, 1) * 120 : 400);
        if (type === '环形光源' && /划痕|裂纹/.test(o.scratch) && l.angle > 0) score += l.angle * 0.6;
        if (o.speed > 150 && l.p < 10) score += 30;
        cands.push({ l, score, colorOk, sizeOk });
      }
      cands.sort((a, b) => a.score - b.score);
      if (cands.length) picked.push({ type, best: cands[0], alt: cands[1] || null });
    }
    return { types, picked };
  }
  function pickController(brand, lightList) {
    if (brand !== 'DH' || !D.controls.length) return null;
    const totalP = lightList.reduce((s, x) => s + (x.l.p || 0), 0);
    const chNeed = Math.max(1, Math.min(lightList.length, 4));
    const cands = D.controls.filter(c => (c.p || 0) >= Math.max(20, totalP * 1.3) && c.ch >= chNeed);
    if (!cands.length) {
      const big = D.controls.slice().sort((a, b) => (b.p || 0) - (a.p || 0))[0];
      return big ? { c: big, ok: false, totalP, chNeed } : null;
    }
    cands.sort((a, b) => (a.p || 0) - (b.p || 0) || (b.ch - a.ch));
    return { c: cands[0], ok: true, totalP, chNeed };
  }

  /* ---------- 方案 ---------- */
  function buildScheme(brand, req, o) {
    const cams = rankCameras(brand, req);
    if (!cams.length) return { brand, error: '没有满足精度 / 帧率 / 接口要求的相机' };
    const tries = cams.slice(0, 6);
    let best = null;
    for (const ce of tries) {
      const lenses = rankLenses(ce, req, brand);
      const tels = o.wantTele ? rankTele(ce, req, brand) : [];
      const l0 = lenses[0] || null;
      const t0 = tels[0] || null;
      if (!l0 && !t0) continue;
      const schemeScore = ce.score + (l0 ? l0.score * 0.12 : 600) + (t0 ? t0.score * 0.08 : 0);
      if (!best || schemeScore < best.schemeScore) best = { brand, ce, lenses, tele: tels, l0, t0, schemeScore };
    }
    if (!best) return { brand, error: '有相机，但没有卡口 / 像面 / 工作距离匹配的镜头（可取消远心或放宽工作距离）' };
    best.lights = pickLights(brand, o);
    best.controller = pickController(brand, best.lights.picked.map(p => p.best));
    best.checks = checksFor(best, req);
    return best;
  }

  /* ---------- 校核 ---------- */
  function checksFor(sch, req) {
    const o = req.o, ce = sch.ce, cam = ce.cam;
    const list = [];
    const add = (name, ok, detail, level) => list.push({ name, ok, detail, level: level || (ok ? 'ok' : 'bad') });
    add('像素精度', ce.realAcc <= req.acc * 1.02,
      `实际 ${fmt(ce.realAcc, 4)} mm/px · 要求 ≤ ${fmt(req.acc, 4)} mm/px`);
    add('缺陷成像像素', ce.defectPx >= o.pxPer * 0.95,
      `${fmt(o.defect, 3)} mm 划痕 ≈ ${fmt(ce.defectPx, 1)} px（目标 ≥ ${o.pxPer} px）`);
    add('帧率', ce.fpsOk,
      `${fmt(cam.fps, 1)} fps，带宽受限后可用 ${fmt(ce.fpsEff, 1)} fps · 需求 ${fmt(req.fpsNeed, 2)} fps`);
    add('接口带宽', ce.fpsOk,
      `满帧 ${fmt(ce.rate, 0)} MB/s（8bit）· ${cam.if} 可用 ${fmt(ce.bwCap, 0)} MB/s` +
      (ce.bwOk ? '' : ` → 降帧至 ${fmt(ce.fpsEff, 1)} fps 仍满足需求`),
      ce.fpsOk ? 'ok' : 'bad');
    const expMax = o.speed > 0 ? o.blurPx * ce.realAcc / o.speed * 1e6 : Infinity;
    const expMin = expMinUs(cam.exp);
    const expOk = !isFinite(expMax) || expMax >= (expMin ? expMin * 1.2 : 20);
    add('曝光 / 运动模糊', expOk,
      `允许曝光 ≤ ${isFinite(expMax) ? fmt(expMax, 0) + ' μs' : '不限'}${expMin ? ' · 相机最短 ' + fmt(expMin, 0) + ' μs' : ''}` +
      (expOk ? '' : ' → 需频闪或提高光源亮度'), expOk ? 'ok' : 'warn');
    if (isFinite(expMax) && expMax < 60)
      add('频闪 / 补光建议', false,
        `允许曝光仅 ${fmt(expMax, 1)} μs，连续光通常压不住运动模糊：建议频闪光源控制器 + 高亮光源，或降低产线速度`, 'warn');

    if (sch.l0) {
      const L = sch.l0, lens = L.lens;
      add('镜头像面覆盖', lens.circle > 0 && lens.circle >= ce.s.diag,
        lens.circle > 0
          ? `镜头 Φ${fmt(lens.circle, 1)} mm vs 靶面对角 Φ${fmt(ce.s.diag, 2)} mm`
          : `镜头像面未标注 · 靶面对角 Φ${fmt(ce.s.diag, 2)} mm，需按规格书确认`,
        lens.circle > 0 ? (lens.circle >= ce.s.diag ? 'ok' : 'bad') : 'warn');
      add('工作距离 / 最近物距', L.wdOut === 0 && req.wdMid >= (lens.mod || 0) * 0.98,
        `建议 WD ${fmt(L.wdNeed, 0)} mm · 允许 ${fmt(o.wdMin, 0)}–${fmt(o.wdMax, 0)} mm` +
        (lens.mod ? ` · 最近物距 ${fmt(lens.mod, 0)} mm` : ''),
        (L.wdOut === 0 && req.wdMid >= (lens.mod || 0) * 0.98) ? 'ok' : 'warn');
      add('景深', L.dof >= req.dofReq * 0.95,
        `F${fmt(L.fUse, 1)} 时约 ${fmt(L.dof, 2)} mm · 要求 ${fmt(req.dofReq, 2)} mm`,
        L.dof >= req.dofReq * 0.95 ? 'ok' : 'warn');
      add('衍射极限', L.diffrPx <= 2.2,
        `F${fmt(L.fUse, 1)} 时艾里斑 ${fmt(L.diffrUm, 1)} μm ≈ ${fmt(L.diffrPx, 1)} px`,
        L.diffrPx <= 2.2 ? 'ok' : 'warn');
      if (lens.dist) add('镜头畸变', lens.dist <= 1.0,
        `官方光学畸变 ${fmt(lens.dist, 2)}%` + (lens.dist > 1.0 ? ' → 测量场景需畸变校正' : ''),
        lens.dist <= 1.0 ? 'ok' : 'warn');
    } else {
      add('FA 镜头', false, '无匹配 FA 镜头，建议采用远心方案', 'warn');
    }
    if (sch.t0) {
      const T = sch.t0;
      add('远心镜头工作距离', T.wdOk,
        `${T.t.m} · ${T.t.wdTxt || '—'} vs 要求 ${o.wdMin}–${o.wdMax} mm`, T.wdOk ? 'ok' : 'warn');
      if (T.t.dof) add('远心景深（官方）', parseDofMm(T.t.dof) >= req.dofReq * 0.9,
        `${T.t.dof} · 要求 ${fmt(req.dofReq, 2)} mm`,
        parseDofMm(T.t.dof) >= req.dofReq * 0.9 ? 'ok' : 'warn');
    }
    const lp = sch.lights.picked;
    if (!lp.length) add('光源', false, '没有匹配的光源类型 / 颜色，请放宽颜色偏好', 'warn');
    else {
      const first = lp[0].best.l;
      const need = lightNeedSize(first.t, o).need;
      add('光源尺寸', first.size > 0 && first.size >= need,
        first.size > 0
          ? `${first.t} 外形 / 发光尺寸 ${fmt(first.size, 0)} mm · 建议 ≥ ${fmt(need, 0)} mm`
          : `${first.t} 尺寸未标注 · 建议发光面 ≥ 视场对角 ${fmt(Math.hypot(o.fovW, o.fovH), 0)} mm，需按规格书确认`,
        first.size > 0 ? (first.size >= need ? 'ok' : 'warn') : 'warn');
    }
    if (sch.controller)
      add('光源控制器功率 / 通道', sch.controller.ok,
        `${sch.controller.c.m} · ${sch.controller.c.p} W / ${sch.controller.c.ch} 通道 · 光源合计 ${fmt(sch.controller.totalP, 1)} W`,
        sch.controller.ok ? 'ok' : 'bad');
    if (o.surface !== '平面')
      add('曲面景深提醒', req.dofReq > 0, '曲面 / 圆柱需按弧高给出景深要求，并优先无影穹顶光', 'warn');
    return list;
  }

  /* ---------- 渲染 ---------- */
  let reqGlobal = null;

  function score01(sch) {
    return clamp(100 - Math.min(1000, sch.schemeScore) * 0.55, 20, 100);
  }
  function kv(obj) {
    return '<div class="kv">' + Object.entries(obj).map(([k, v]) => `<div>${esc(k)}<b>${esc(v)}</b></div>`).join('') + '</div>';
  }

  function schemeCard(sch, label) {
    if (sch.error) {
      return `<div class="card"><h3><span class="dot ${sch.brand === 'HIK' ? 'hik' : 'dh'}"></span>${label}方案</h3><div class="src bad">${esc(sch.error)}</div></div>`;
    }
    const ce = sch.ce, cam = ce.cam, o = reqGlobal.o;
    const L = sch.l0, T = sch.t0, lp = sch.lights.picked;
    const tag = sch.brand === 'HIK' ? 'hik' : 'dh';
    let h = `<div class="card pick">
      <div class="scheme-head">
        <div class="scheme-title"><span class="dot ${tag}"></span>${label}方案 <span class="tag ${tag}">${brandName(sch.brand)}</span></div>
        <div class="mini">综合评分 <b>${fmt(score01(sch), 0)}</b> / 100</div>
      </div>
      <div class="scorebar"><i style="width:${score01(sch)}%"></i></div>
      <h3 style="margin-top:12px">相机 <span class="tag">${cam.w} × ${cam.h} · ${fmt(cam.px, 2)} μm</span></h3>
      <div class="model">${esc(cam.m)}</div>
      <div class="src">${esc(cam.d || '')}</div>
      ${kv({
        '分辨率': cam.w + ' × ' + cam.h,
        '像元': fmt(cam.px, 2) + ' μm',
        '靶面': (cam.inch || '—') + '（' + fmt(ce.s.mw, 2) + ' × ' + fmt(ce.s.mh, 2) + ' mm）',
        '帧率': fmt(cam.fps, 1) + ' fps',
        '接口': cam.if,
        '卡口': cam.mount || '—',
        '黑白/彩色': cam.color === 'Color' ? '彩色' : (cam.color === 'Mono' ? '黑白' : '—'),
        '实际精度': fmt(ce.realAcc, 4) + ' mm/px'
      })}
      <div class="src" style="margin-top:8px">
        带宽 ${fmt(ce.rate, 0)} MB/s ${ce.bwOk ? '<span class="ok">✓</span>' : '<span class="warn">Δ 需降帧至 ' + fmt(ce.fpsEff, 1) + ' fps</span>'}
        ${ce.rot ? ' · <span class="warn">需旋转 90° 安装</span>' : ''}
        ${cam.sensor ? ' · 传感器 ' + esc(cam.sensor) : ''}
      </div>
    </div>`;

    h += `<div class="card"><h3>FA 镜头 <span class="tag">按焦距 / 卡口 / 像面匹配</span></h3>`;
    if (L) {
      h += `<div class="model">${esc(L.lens.m)}</div>
        <div class="src">${esc(L.lens.d || '')}</div>
        ${kv({
          '焦距': fmt(L.lens.f, 1) + ' mm',
          '光圈': L.lens.fn || '—',
          '像面': L.lens.circle > 0 ? 'Φ' + fmt(L.lens.circle, 1) + ' mm' : '未标注',
          '卡口': L.lens.mount,
          '建议工作距离': fmt(L.wdNeed, 0) + ' mm',
          '中位 WD 目标焦距': fmt(L.fReq, 1) + ' mm',
          '实际放大倍率': 'β ' + fmt(L.beta, 3),
          '视场': fmt(L.fovW, 1) + ' × ' + fmt(L.fovH, 1) + ' mm',
          '工作光圈': 'F' + fmt(L.fUse, 1)
        })}
        <div class="src" style="margin-top:8px">景深约 ${fmt(L.dof, 2)} mm · 衍射 ${fmt(L.diffrPx, 1)} px · 工作距离${L.wdOut > 0 ? '<span class="warn"> 超出区间 ' + fmt(L.wdOut * 100, 0) + '%</span>' : '在允许区间内'}</div>
        ${sch.lenses[1] ? `<div class="src" style="margin-top:4px">备选：${esc(sch.lenses[1].lens.m)}（${fmt(sch.lenses[1].lens.f, 0)} mm，视场 ${fmt(sch.lenses[1].fovW, 0)} mm）</div>` : ''}`;
    } else {
      h += `<div class="src warn">无匹配 FA 镜头：检查工作距离 ${o.wdMin}–${o.wdMax} mm、卡口 ${cam.mount || '—'} 与镜头像面。</div>`;
    }
    h += `</div>`;

    if (o.wantTele) {
      h += `<div class="card"><h3>远心镜头 <span class="tag">倍率 β ≈ ${fmt(T ? T.magReq : 0, 3)}</span></h3>`;
      if (T) {
        h += `<div class="model">${esc(T.t.m)}</div>
          <div class="src">${esc(T.t.d || '')}</div>
          ${kv({
            '放大倍率': fmt(T.t.mag, 3) + '×',
            '工作距离': T.t.wdTxt || '—',
            '像面': T.t.circle > 0 ? 'Φ' + fmt(T.t.circle, 1) + ' mm' : '未标注',
            '卡口': T.t.mount,
            '景深': T.t.dof || '—',
            '分辨力': T.t.res || '—',
            '视场': fmt(T.fovW, 1) + ' × ' + fmt(T.fovH, 1) + ' mm'
          })}`;
      } else {
        h += `<div class="src warn">工作距离 ${o.wdMin}–${o.wdMax} mm、倍率 ${fmt(reqGlobal.betaReq, 3)} 附近无匹配远心镜头。远心工作距离通常固定（110 / 150 / 200 / 290 / 410 mm），需按实际距离选型。</div>`;
      }
      h += `</div>`;
    }

    h += `<div class="card"><h3>光源 <span class="tag">${esc(sch.lights.types.join(' / '))}</span></h3>`;
    if (lp.length) {
      h += lp.map((p, i) => {
        const l = p.best.l;
        return `<div style="margin-bottom:10px">
          <div class="model">${i === 0 ? '★ ' : ''}${esc(l.m)} <span class="tag">${esc(l.t)}</span></div>
          <div class="src">${esc(l.d || '')}</div>
          ${kv(Object.assign({
            '颜色': l.color || '—',
            '功率': l.pTx || (l.p ? fmt(l.p, 1) + ' W' : '—'),
            '尺寸': l.size ? fmt(l.size, 0) + ' mm' : '未标注'
          }, l.angle ? { '发光角': l.angle + '°' } : {}, l.hole ? { '开孔': 'Φ' + fmt(l.hole, 0) + ' mm' } : {}))}
          ${p.alt ? `<div class="src">备选：${esc(p.alt.l.m)}（${fmt(p.alt.l.size, 0)} mm）</div>` : ''}
        </div>`;
      }).join('');
    } else {
      h += `<div class="src warn">该组合下没有匹配颜色 / 类型的光源，请放宽颜色偏好。</div>`;
    }
    if (sch.controller) {
      const c = sch.controller.c;
      h += `<div class="src" style="margin-top:6px">控制器：<b class="mono">${esc(c.m)}</b> · ${esc(c.t)} · ${c.ch} 通道 / ${c.p} W${sch.controller.ok ? '' : ' <span class="bad">功率或通道不足</span>'}</div>`;
    } else if (sch.brand === 'HIK') {
      h += `<div class="src" style="margin-top:6px">控制器：海康光源需按总功率另配恒流 / 恒压控制器（本工具未收录海康控制器型号）。</div>`;
    }
    h += `<div class="src" style="margin-top:6px">配光要点：${o.material} · ${o.scratch} · ${o.surface}${o.color ? (' · ' + o.color) : ''} → 优先 ${esc(sch.lights.types[0] || '—')}；环光外径建议 ≥ 视场对角 ${fmt(Math.hypot(o.fovW, o.fovH), 0)} mm，实际以打光试验为准。</div>`;
    h += `</div>`;

    h += `<div class="card"><h3>校核清单 <span class="tag">${sch.checks.filter(c => c.level === 'ok').length} 通过 / ${sch.checks.filter(c => c.level === 'warn').length} 待确认 / ${sch.checks.filter(c => c.level === 'bad').length} 不满足</span></h3><ul class="tight">` +
      sch.checks.map(c => `<li class="${c.level}">${esc(c.name)}：${esc(c.detail)}</li>`).join('') +
      `</ul></div>`;
    return h;
  }

  function comparison(schemes) {
    const rows = [
      ['方案状态', s => s.error ? '<span class="bad">无解</span>' : '<span class="ok">可落地</span>'],
      ['相机', s => s.error ? '—' : `<span class="mono">${esc(s.ce.cam.m)}</span>`],
      ['分辨率 / 像元', s => s.error ? '—' : `${s.ce.cam.w}×${s.ce.cam.h} / ${fmt(s.ce.cam.px, 2)} μm`],
      ['实际精度', s => s.error ? '—' : fmt(s.ce.realAcc, 4) + ' mm/px'],
      ['帧率 / 带宽后', s => s.error ? '—' : `${fmt(s.ce.cam.fps, 1)} / ${fmt(s.ce.fpsEff, 1)} fps`],
      ['接口 / 带宽', s => s.error ? '—' : `${s.ce.cam.if} / ${fmt(s.ce.rate, 0)} MB/s`],
      ['FA 镜头', s => s.error ? '—' : (s.l0 ? esc(s.l0.lens.m) : '无')],
      ['远心镜头', s => s.error ? '—' : (s.t0 ? esc(s.t0.t.m) : '无')],
      ['光源', s => s.error ? '—' : (s.lights.picked[0] ? esc(s.lights.picked[0].best.l.m) : '无')],
      ['控制器', s => s.error ? '—' : (s.controller ? esc(s.controller.c.m) : '另配')],
      ['综合评分', s => s.error ? '—' : fmt(score01(s), 0) + ' / 100']
    ];
    const bestBrand = schemes.filter(s => !s.error).sort((a, b) => score01(b) - score01(a))[0];
    return `<div class="card"><h3>双品牌方案对比 <span class="tag">同条件、同算法</span></h3>
      <div class="scroll"><table class="cmp"><thead><tr><th>项目</th>${schemes.map(s => `<th>${brandName(s.brand)}${bestBrand === s ? ' <span class="pill">推荐</span>' : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([name, fn]) => `<tr><td>${name}</td>${schemes.map(s => `<td>${fn(s)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      </div>`;
  }

  /* ---------- BOM ---------- */
  let lastBOM = [];
  function buildBOM(schemes) {
    const rows = [];
    schemes.forEach(s => {
      if (s.error) return;
      const b = brandName(s.brand);
      rows.push({ brand: b, cat: '相机', model: s.ce.cam.m, spec: `${s.ce.cam.w}×${s.ce.cam.h} ${fmt(s.ce.cam.px, 2)}μm ${s.ce.cam.if} ${s.ce.cam.mount || ''}` });
      if (s.l0) rows.push({ brand: b, cat: 'FA 镜头', model: s.l0.lens.m, spec: `${fmt(s.l0.lens.f, 1)}mm ${s.l0.lens.fn || ''} Φ${fmt(s.l0.lens.circle, 1)}mm ${s.l0.lens.mount}` });
      if (s.t0) rows.push({ brand: b, cat: '远心镜头', model: s.t0.t.m, spec: `${fmt(s.t0.t.mag, 3)}× ${s.t0.t.wdTxt || ''} Φ${fmt(s.t0.t.circle, 1)}mm` });
      s.lights.picked.forEach(p => rows.push({ brand: b, cat: '光源', model: p.best.l.m, spec: `${p.best.l.t} ${p.best.l.color} ${p.best.l.pTx || ''} ${p.best.l.size ? fmt(p.best.l.size, 0) + 'mm' : ''}` }));
      if (s.controller) rows.push({ brand: b, cat: '光源控制器', model: s.controller.c.m, spec: `${s.controller.c.t} ${s.controller.c.ch}通道 ${s.controller.c.p}W` });
    });
    return rows;
  }
  function bomCard(schemes) {
    const rows = buildBOM(schemes);
    lastBOM = rows;
    if (!rows.length) return '';
    return `<div class="card"><h3>BOM 清单 <span class="tag">${rows.length} 行 · 可直接导出采购 / 评审</span></h3>
      <div class="scroll" style="max-height:320px"><table><thead><tr><th>品牌</th><th>品类</th><th>型号</th><th>关键参数</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td>${r.brand}</td><td>${r.cat}</td><td class="mono">${esc(r.model)}</td><td>${esc(r.spec)}</td></tr>`).join('')}</tbody></table></div>
      <div class="btnrow3" style="margin-top:12px">
        <button class="ghost" id="copyBom">复制清单</button>
        <button class="ghost" id="csvBom">导出 CSV</button>
        <button class="ghost" id="printBtn">打印 / PDF</button>
      </div>
      </div>`;
  }

  /* ---------- 主流程 ---------- */
  function run() {
    const o = readInputs();
    if (!(o.fovW > 0) || !(o.fovH > 0) || !(o.defect > 0)) {
      $('#out').innerHTML = '<div class="empty">请填写有效的视场与划痕宽度。</div>';
      return;
    }
    if (o.wdMax <= o.wdMin) o.wdMax = o.wdMin + 1;
    const req = requirements(o);
    reqGlobal = req;
    reqGlobal.betaReq = 0;

    const brands = o.brandMode === 'both' ? ['HIK', 'DH'] : [o.brandMode];
    const schemes = brands.map(b => buildScheme(b, req, o));
    const best = schemes.filter(s => !s.error).sort((a, b) => score01(b) - score01(a))[0] || null;
    if (best) reqGlobal.betaReq = Math.min(best.ce.s.mw / o.fovW, best.ce.s.mh / o.fovH);

    let html = `<div class="calc">
      <b>需要精度</b> ${fmt(req.acc, 4)} mm/px（${fmt(o.defect, 3)} mm ÷ ${o.pxPer} px）→
      <b>需要像素</b> ${req.needW} × ${req.needH}；<b>帧率需求</b> ${fmt(req.fpsNeed, 2)} fps（${o.speed} mm/s ÷ ${o.fovH} mm）；
      <b>工作距离</b> ${o.wdMin}–${o.wdMax} mm；<b>景深要求</b> ${fmt(req.dofReq, 2)} mm。<br>
      曝光上限 ≈ ${o.speed > 0 ? fmt(o.blurPx * req.acc / o.speed * 1e6, 0) + ' μs' : '不限'}（允许 ${o.blurPx} px 模糊）；
      单帧数据量 ≈ ${fmt(req.needW * req.needH / 1e6, 1)} MB（8bit，按需求像素计）。
    </div>`;

    if (schemes.length === 2) html += comparison(schemes);
    schemes.forEach(s => { html += schemeCard(s, brandName(s.brand)); });
    if (best) html += checksSummary(best, req);
    html += bomCard(schemes);

    $('#out').innerHTML = html;
    $('#res-note').textContent = `${req.needW}×${req.needH} px 起 · ${brands.map(brandName).join(' / ')} · ${M.counts.cameras} 款相机参与匹配`;
    bindResultButtons();
    save();
  }

  function checksSummary(sch, req) {
    const bad = sch.checks.filter(c => c.level === 'bad').length;
    const warn = sch.checks.filter(c => c.level === 'warn').length;
    const verdict = bad ? '存在硬性不满足项，需调整条件' : (warn ? '可落地，但有需要实拍确认的项' : '全部校核通过');
    return `<div class="card"><h3>结论 <span class="tag ${bad ? '' : 'ok'}">${verdict}</span></h3>
      <div class="src">推荐方案：<b>${brandName(sch.brand)}</b> · <span class="mono">${esc(sch.ce.cam.m)}</span>
      ${sch.l0 ? ' + <span class="mono">' + esc(sch.l0.lens.m) + '</span>' : ''}
      ${sch.lights.picked[0] ? ' + <span class="mono">' + esc(sch.lights.picked[0].best.l.m) + '</span>' : ''}
      · 硬性不满足 ${bad} 项 / 需确认 ${warn} 项。</div>
      <div class="src">下一步：用样件做打光试验（先定光源角度与颜色，再定光圈），并用官方规格书复核接口、供电与安装尺寸。</div>
    </div>`;
  }

  function bindResultButtons() {
    const copy = $('#copyBom');
    if (copy) copy.onclick = () => {
      const txt = lastBOM.map(r => [r.brand, r.cat, r.model, r.spec].join('\t')).join('\n');
      const done = () => toast('清单已复制到剪贴板');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, done));
      } else fallbackCopy(txt, done);
    };
    const csv = $('#csvBom');
    if (csv) csv.onclick = () => {
      const head = ['品牌', '品类', '型号', '关键参数'];
      const body = lastBOM.map(r => [r.brand, r.cat, r.model, r.spec]);
      const text = '\ufeff' + [head].concat(body).map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '划痕检测选型BOM_' + new Date().toISOString().slice(0, 10) + '.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    };
    const pr = $('#printBtn');
    if (pr) pr.onclick = () => window.print();
  }
  function fallbackCopy(txt, done) {
    const ta = document.createElement('textarea');
    ta.value = txt;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    document.body.removeChild(ta);
  }

  /* ---------- 事件 ---------- */
  let timer = null;
  $$('.form input, .form select').forEach(el => {
    el.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 180); });
    el.addEventListener('change', run);
  });
  $('#calc').addEventListener('click', run);
  $('#reset').addEventListener('click', () => {
    IDS.forEach(id => {
      const el = $('#' + id);
      if (el.type === 'checkbox') el.checked = DEFAULTS[id] === true || DEFAULTS[id] === 'true';
      else el.value = DEFAULTS[id];
    });
    localStorage.removeItem(KEY);
    run();
    toast('已恢复默认条件');
  });

  restore();
  run();
})();
