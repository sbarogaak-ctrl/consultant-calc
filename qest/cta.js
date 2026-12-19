/* المستشار — زرار الواتساب يبعت أرقام العميل + كود المحتوى */
(() => {
  'use strict';
  const cta = document.querySelector('a.cta[href*="wa.me"]');
  if (!cta) return;
  const q = new URLSearchParams(location.search);
  const code = (q.get('c') || q.get('code') || '').trim().toUpperCase().slice(0, 8);
  const val = id => { const el = document.getElementById(id); return el && el.value ? el.value.trim() : ''; };
  const fmt = v => { const n = Number(String(v).replace(/[,\s]/g, '')); return Number.isFinite(n) && n > 0 ? n.toLocaleString('en-US') : v; };
  const out = id => { const el = document.getElementById('out-' + id); const t = el ? el.textContent.trim() : ''; return t === '–' ? '' : t; };
  const build = () => {
    const price = val('price'), down = val('down'), years = val('years'), months = val('months');
    const downAmt = out('down'), monthly = out('month');
    const parts = ['أهلاً، جبت من الحاسبة'];
    if (code) parts.push('كود ' + code);
    if (price) parts.push('سعر الوحدة ' + fmt(price));
    if (down) parts.push('المقدم ' + down + '%' + (downAmt ? ' (' + downAmt + ')' : ''));
    const mo = Number(months || 0);
    if (years || mo) parts.push('المدة ' + (years || '0') + ' سنة' + (mo > 0 ? ' و' + mo + ' شهر' : ''));
    if (monthly) parts.push('القسط الشهري ' + monthly);
    cta.href = 'https://wa.me/201284974848?text=' + encodeURIComponent(parts.join('، ') + '.');
  };
  document.addEventListener('input', () => setTimeout(build, 0), true);
  document.addEventListener('change', () => setTimeout(build, 0), true);
  build();
})();
