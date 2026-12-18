/* 型号数据库页逻辑 */
(function () {
  const D = window.SELECTOR;
  if (!D) {
    document.getElementById('tbl-note').textContent = '数据未加载：请确认 data/selector-data.js 与页面在同一目录下。';
    return;
  }
  const { fmt, esc } = window.UI;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const M = D.meta;
  const PAGE = 200;

  const COLS = {
    cameras: [['品牌', 'brand'], ['型号', 'm'], ['分辨率', 'res'], ['像元(μm)', 'px'], ['靶面', 'inch'], ['帧率(fps)', 'fps'], ['接口', 'if'], ['卡口', 'mount'], ['黑白/彩色', 'color'], ['传感器', 'sensor']],
    lenses: [['品牌', 'brand'], ['型号', 'm'], ['焦距(mm)', 'f'], ['F数', 'fn'], ['像面(mm)', 'circle'], ['卡口', 'mount'], ['最近物距(mm)', 'mod'], ['畸变(%)', 'dist']],
    tele: [['品牌', 'brand'], ['型号', 'm'], ['倍率', 'mag'], ['工作距离', 'wdTxt'], ['像面(mm)', 'circle'], ['卡口', 'mount'], ['景深', 'dof'], ['分辨力', 'res']],
    lights: [['品牌', 'brand'], ['型号', 'm'], ['类型', 't'], ['颜色', 'color'], ['功率', 'pTx'], ['尺寸(mm)', 'size'], ['发光角(°)', 'angle'], ['接口', 'if']],
    controls: [['品牌', 'brand'], ['型号', 'm'], ['类型', 't'], ['通道', 'ch'], ['输出功率(W)', 'p'], ['输出电压', 'vout'], ['亮度控制', 'dim']]
  };
  const DESC = {
    cameras: '工业面阵相机：已剔除官网「即将退市 / 已下架」，支持按分辨率、像元、靶面、接口与卡口核对。',
    lenses: 'FA / 面阵镜头：焦距、光圈、像面与最近物距用于反算工作距离与覆盖范围。',
    tele: '远心镜头：工作距离通常固定（110/140/150/200/290/410 mm…），按倍率与靶面匹配。',
    lights: '工业光源：类型、颜色、功率、发光尺寸与发光角度；部分型号官网未标注尺寸，已标为「—」。',
    controls: '大华（华睿 iRAYPLE）光源控制器：按通道数与输出功率选配，需 ≥ 光源总功率 × 1.3。'
  };
  const SORT_FIX = ['px', 'f', 'circle', 'mag', 'dist'];

  let tab = 'cameras', sortKey = null, sortDir = 1, limit = PAGE;

  function cellValue(r, key) {
    let v = r[key];
    if (key === 'res') return r.w + ' × ' + r.h;
    if (key === 'brand') return r.brand === 'HIK' ? '海康' : '大华';
    if (key === 'color') return r.color === 'Color' ? '彩色' : (r.color === 'Mono' ? '黑白' : (v || '—'));
    if (key === 'mount') return r.mount || '—';
    if (key === 'angle') return v ? v + '°' : '—';
    if (key === 'sensor') return v || '—';
    return v === undefined || v === '' || v === null ? '—' : v;
  }

  function filtered() {
    const q = $('#q').value.trim().toLowerCase();
    const bf = $('#tblBrand').value;
    let rows = D[tab].filter(r => (!bf || r.brand === bf) &&
      (!q || Object.values(r).some(v => String(v).toLowerCase().includes(q))));
    if (sortKey) {
      rows = rows.slice().sort((a, b) => {
        const x = a[sortKey], y = b[sortKey];
        if (typeof x === 'number' && typeof y === 'number') return (x - y) * sortDir;
        return String(x == null ? '' : x).localeCompare(String(y == null ? '' : y)) * sortDir;
      });
    }
    return rows;
  }

  function render() {
    const cols = COLS[tab];
    const all = filtered();
    const total = all.length;
    const rows = all.slice(0, limit);

    $('#tbl thead').innerHTML = '<tr>' + cols.map(c => {
      const on = sortKey === c[1] ? (sortDir > 0 ? ' ▲' : ' ▼') : '';
      return `<th data-k="${c[1]}">${c[0]}${on}</th>`;
    }).join('') + '</tr>';

    $('#tbl tbody').innerHTML = rows.map(r => '<tr>' + cols.map(c => {
      let v = cellValue(r, c[1]);
      if (typeof v === 'number') {
        if (SORT_FIX.includes(c[1])) v = fmt(v, c[1] === 'f' ? 1 : 2);
        else if (['fps', 'mod', 'size', 'p'].includes(c[1])) v = fmt(v, 1);
      }
      if (c[1] === 'brand') {
        return `<td><span class="brand-dot ${r.brand === 'HIK' ? 'hik' : 'dh'}"><i></i>${esc(v)}</span></td>`;
      }
      return `<td class="${c[1] === 'm' ? 'mono' : ''}">${esc(v)}</td>`;
    }).join('') + '</tr>').join('');

    $('#rowCount').textContent = total;
    $('#tabDesc').textContent = DESC[tab];
    const more = $('#moreWrap');
    if (total > rows.length) {
      more.style.display = 'flex';
      $('#moreBtn').textContent = `加载更多（剩余 ${total - rows.length} 条）`;
    } else {
      more.style.display = 'none';
    }
    $('#tbl-note').innerHTML =
      `显示 <b>${rows.length}</b> / ${total} 条（当前品类共 ${D[tab].length} 条）· ` +
      `数据抓取：海康 ${esc(M.fetchedAt.HIK)} / 大华 ${esc(M.fetchedAt.DH)} · ` +
      `来源 hikrobotics.com、irayple.com · 点击表头排序`;
  }

  function activate(k, push) {
    if (!COLS[k]) return;
    tab = k;
    sortKey = null;
    limit = PAGE;
    $$('.tab').forEach(x => x.classList.toggle('on', x.dataset.k === k));
    if (push) {
      try { history.replaceState(null, '', '#' + k); } catch (e) { }
    }
    render();
  }

  $('#tabs').addEventListener('click', e => {
    const t = e.target.closest('.tab');
    if (!t) return;
    activate(t.dataset.k, true);
  });
  $('#tbl thead').addEventListener('click', e => {
    const th = e.target.closest('th');
    if (!th) return;
    const k = th.dataset.k;
    if (!k) return;
    if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = 1; }
    render();
  });
  let ti = null;
  $('#q').addEventListener('input', () => { clearTimeout(ti); ti = setTimeout(() => { limit = PAGE; render(); }, 140); });
  $('#tblBrand').addEventListener('change', () => { limit = PAGE; render(); });
  $('#moreBtn').addEventListener('click', () => { limit += PAGE; render(); });

  const initial = (location.hash || '').replace('#', '');
  if (COLS[initial]) {
    tab = initial;
    $$('.tab').forEach(x => x.classList.toggle('on', x.dataset.k === tab));
  }
  window.addEventListener('hashchange', () => {
    const k = (location.hash || '').replace('#', '');
    if (COLS[k] && k !== tab) activate(k, false);
  });
  render();
})();
