// Small chart helpers shared by the page and the printable report. Plain HTML and CSS, no libraries.
(function (root) {
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const usd = (n) => '$' + fmt(Math.round(n));
  const usdc = (n) => { n = Math.round(n); return n >= 1e6 ? '$' + (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M' : n >= 1e3 ? '$' + Math.round(n / 1e3) + 'k' : '$' + n; };
  const PARTS = [['move', 'Move'], ['train', 'Train'], ['hire', 'Hire'], ['empty', 'Empty']];

  // Stacked bar of seats. The bar carries no text; one legend names every nonzero category with its count, so no number is printed twice
  // and a thin segment is never unlabelled.
  function seatBar(vals, total, opts) {
    opts = opts || {};
    const parts = PARTS.map(([k, name]) => ({ k, name, n: vals[k] || 0 })).filter(p => p.n > 0);
    const segs = parts.map(p => `<div class="seg ${p.k}" style="flex:${p.n} 1 0"></div>`).join('');
    const legend = `<ul class="legend keys">${parts.map(p => `<li><i class="sw ${p.k}"></i>${esc(p.name)} <b>${fmt(p.n)}</b></li>`).join('')}</ul>`;
    const label = parts.map(p => `${p.name} ${p.n}`).join(', ');
    return `<div class="seatbar${opts.small ? ' small' : ''}" role="img" aria-label="Seats: ${esc(label)} of ${total}">${segs}</div>${legend}`;
  }
  root.HMTC = { esc, fmt, usd, usdc, seatBar };
})(typeof window !== 'undefined' ? window : globalThis);
