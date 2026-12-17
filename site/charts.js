// Small chart helpers shared by the page and the printable report. Plain HTML and CSS, no libraries.
(function (root) {
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const usd = (n) => '$' + fmt(Math.round(n));
  const usdc = (n) => { n = Math.round(n); return n >= 1e6 ? '$' + (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M' : n >= 1e3 ? '$' + Math.round(n / 1e3) + 'k' : '$' + n; };
  const PARTS = [['move', 'Move'], ['train', 'Train'], ['hire', 'Hire'], ['empty', 'Empty']];

  // Stacked bar of seats: move, train, hire, empty.
  function seatBar(vals, total, opts) {
    opts = opts || {};
    const parts = PARTS.map(([k, name]) => ({ k, name, n: vals[k] || 0 })).filter(p => p.n > 0);
    const segs = parts.map(p => {
      const pct = p.n / total * 100;
      return `<div class="seg ${p.k}" style="flex:${p.n} 1 0" title="${esc(p.name)} ${p.n}">${pct >= 7 ? `<b>${p.n}</b>${opts.words === false || pct < (opts.small ? 24 : 14) ? '' : `<span> ${esc(p.name.toLowerCase())}</span>`}` : ''}</div>`;
    }).join('');
    // The bar labels every segment wide enough to hold text; the legend names only the thin ones, so no number appears twice.
    const thin = parts.filter(p => p.n / total * 100 < 7 || p.n / total * 100 < (opts.small ? 24 : 14));
    const legend = opts.legend === false || !thin.length ? '' : `<div class="legend">${thin.map(p => `<span><i class="sw ${p.k}"></i>${esc(p.name)}${p.n / total * 100 < 7 ? ` <b>${p.n}</b>` : ''}</span>`).join('')}</div>`;
    const label = parts.map(p => `${p.name} ${p.n}`).join(', ');
    return `<div class="seatbar${opts.small ? ' small' : ''}" role="img" aria-label="Seats: ${esc(label)} of ${total}">${segs}</div>${legend}`;
  }
  root.HMTC = { esc, fmt, usd, usdc, seatBar };
})(typeof window !== 'undefined' ? window : globalThis);
