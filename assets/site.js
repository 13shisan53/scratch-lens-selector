/* 站点共享工具（格式化 / 提示 / 品牌名） */
window.UI = (function () {
  const fmt = (n, d) => {
    d = d === undefined ? 2 : d;
    if (!isFinite(n)) return '—';
    const s = Number(n).toFixed(d);
    return d > 0 ? s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') : s;
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const brandName = b => (b === 'HIK' ? '海康' : '大华');

  function toast(msg) {
    let t = document.getElementById('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.className = 'toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('on'), 1800);
  }

  return { fmt, esc, clamp, brandName, toast };
})();
