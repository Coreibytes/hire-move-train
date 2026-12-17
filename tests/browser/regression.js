// Browser regression checks for the answer page and the printable report. Run: node tests/browser/regression.js
// Needs Playwright with Chromium. Serves site/ itself.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..', '..', 'site');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.pdf': 'application/pdf' };
const srv = http.createServer((q, s) => { const f = path.join(root, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); s.end(d); } }); });
let fails = 0, checks = 0;
const ok = (name, cond, detail) => { checks++; if (!cond) { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } };
const DEFAULT = 'Move 2, train 63, hire 22, and 33 seats stay empty at the deadline.';

(async () => {
  await new Promise(r => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  for (const width of [320, 390, 768, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } }); await ctx.route(/gc\.zgo\.at|goatcounter\.com/, r => r.fulfill({ status: 200, contentType: 'application/javascript', body: '' })); const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    const T = (n) => `${n} @${width}`;
    const answer = () => p.$eval('.answer', e => e.textContent);
    const settle = async () => { await p.waitForFunction(() => document.getElementById('print-note') && document.getElementById('print-note').textContent !== 'Updating\u2026', null, { timeout: 15000 }); await p.waitForTimeout(100); };
    await p.goto(base + '/index.html'); await p.waitForSelector('.answer'); await settle();
    ok(T('default answer'), (await answer()) === DEFAULT, await answer());
    ok(T('no overflow'), await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), await p.evaluate(() => document.documentElement.scrollWidth));
    ok(T('covered line'), (await p.$eval('.covered', e => e.textContent)).includes('87 of 120') && (await p.$eval('.covered', e => e.textContent)).includes('33 open'));
    ok(T('legend names every nonzero category'), (await p.$eval('.hero .legend', e => e.textContent)).includes('Move 2'));
    ok(T('assumptions collapsed'), await p.$eval('#assump', e => !e.open));
    ok(T('test-a-title link'), await p.$eval('a[href="#lab-section"]', e => !!e));
    ok(T('sample pdf link label'), (await p.$eval('#sample-pdf', e => e.textContent)).includes('Sample PDF'));
    // scenario apply, keyboard-only
    const balanced = p.getByRole('button', { name: 'Apply Balanced', exact: true });
    await balanced.focus(); await p.keyboard.press('Enter'); await settle();
    ok(T('apply Balanced by keyboard'), (await answer()) === 'Move 2, train 63, hire 55.', await answer());
    const href = await p.$eval('#print-live', e => e.getAttribute('href'));
    ok(T('live report url carries 3.06'), /hires_per_month=3\.06/.test(href) && /release_cap_pct=25/.test(href), href);
    ok(T('changed bar shown'), await p.$eval('.changed', e => !!e));
    // the live report reproduces the screen
    const rp = await ctx.newPage(); const rerrs = []; rp.on('pageerror', e => rerrs.push(e.message));
    await rp.goto(base + '/' + href); await rp.waitForSelector('body[data-ready]');
    ok(T('report matches Balanced'), (await rp.$eval('.answer', e => e.textContent)) === 'Move 2, train 63, hire 55.', await rp.$eval('.answer', e => e.textContent));
    ok(T('report labelled current plan'), (await rp.$eval('.kind', e => e.textContent)).includes('Current plan'));
    ok(T('report covered line'), (await rp.$eval('.covered', e => e.textContent)) === (await p.$eval('.covered', e => e.textContent)), '');
    ok(T('report no overflow'), await rp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2));
    await rp.close(); ok(T('report no errors'), rerrs.length === 0, rerrs.join('|'));
    // reset restores the default plan and title
    await p.click('#back-default'); await settle();
    ok(T('reset default plan'), (await answer()) === DEFAULT);
    ok(T('reset default title'), await p.$eval('#lab-job', e => e.value) === 'J003');
    ok(T('reset opening comparison'), await p.inputValue('#lab-alt') === '43-4141.00');
    // infeasible: 5000 seats in 1 month
    await p.evaluate(() => { document.getElementById('assump').open = true; });
    await p.fill('#f_months', '1'); await p.fill('#f_seats', '5000'); await settle();
    ok(T('infeasible row shown'), (await p.$eval('#scenarios', e => e.textContent)).includes('Not feasible'));
    ok(T('infeasible apply disabled'), await p.getByRole('button', { name: /not feasible/ }).first().isDisabled());
    ok(T('cards agree with hero on seats'), (await p.$eval('.need', e => e.textContent)).includes('5000'));
    await p.click('#reset-btn'); await settle();
    // invalid then valid input keeps the last valid answer and recovers
    await p.evaluate(() => { document.getElementById('assump').open = true; });
    await p.fill('#f_seats', '3abc');
    ok(T('invalid shows error'), (await p.$eval('#errors', e => e.textContent)).length > 0 && (await answer()) === DEFAULT);
    ok(T('print disabled while invalid'), (await p.$eval('#print-live', e => e.getAttribute('aria-disabled'))) === 'true');
    await p.fill('#f_seats', '100'); await settle();
    ok(T('100 seats: 13 open'), (await answer()) === 'Move 2, train 63, hire 22, and 13 seats stay empty at the deadline.', await answer());
    const href100 = await p.$eval('#print-live', e => e.getAttribute('href'));
    const r100 = await ctx.newPage(); await r100.goto(base + '/' + href100); await r100.waitForSelector('body[data-ready]');
    ok(T('report 100 seats'), (await r100.$eval('.answer', e => e.textContent)).includes('13 seats stay empty'));
    await r100.close();
    await p.click('#reset-btn'); await settle();
    // 0% release cap: no list, no swaps
    await p.evaluate(() => { document.getElementById('assump').open = true; });
    await p.fill('#f_release_cap_pct', '0'); await settle();
    ok(T('0% cap lab message'), (await p.$eval('#lab', e => e.textContent)).includes('Nobody is on the shortlist') && !(await p.$('#lab .hbar')));
    ok(T('0% cap no stale 42'), !(await p.$eval('#nerds', e => e.textContent)).includes('up to 42 people'));
    await p.click('#reset-btn'); await settle();
    // non-default title
    await p.selectOption('#lab-job', 'J014'); await settle();
    const alt = await p.$eval('#lab-alt', e => e.options[0].value); await p.selectOption('#lab-alt', alt); await settle();
    ok(T('title comparison table'), (await p.$$eval('table.cmp tbody tr', r => r.length)) >= 4);
    const href2 = await p.$eval('#print-live', e => e.getAttribute('href'));
    ok(T('report url carries title'), /job=J014/.test(href2) && href2.includes('alt=' + encodeURIComponent(alt)), href2);
    const r2 = await ctx.newPage(); await r2.goto(base + '/' + href2); await r2.waitForSelector('body[data-ready]');
    ok(T('report shows same title'), (await r2.$eval('.readas', e => e.textContent)).includes('Investment Representative'));
    await r2.close();
    await p.click('#reset-btn'); await settle();
    // rejected delivery
    await p.click('button[data-src="broken"]'); await p.waitForTimeout(200);
    ok(T('rejected: no answer'), (await p.$eval('#hero', e => e.textContent)).includes('No answer'));
    ok(T('rejected: analysis hidden'), await p.$eval('#lab-section', e => getComputedStyle(e).display === 'none'));
    ok(T('rejected: export disabled'), (await p.$eval('#print-live', e => e.getAttribute('aria-disabled'))) === 'true');
    ok(T('rejected: first finding focused'), await p.evaluate(() => { const a = document.activeElement; return !!a && (a.id === 'first-finding' || a.classList.contains('wide')); }));
    ok(T('rejected: no overflow'), await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), await p.evaluate(() => document.documentElement.scrollWidth));
    await p.click('button[data-src="clean"]'); await settle();
    ok(T('recovered'), (await answer()) === DEFAULT);
    // malformed report url
    const bad = await ctx.newPage(); await bad.goto(base + '/report.html?seats=3abc&job=ZZ'); await bad.waitForSelector('body[data-ready]');
    ok(T('malformed report url error'), (await bad.$eval('#rpt', e => e.textContent)).includes('refuses'));
    await bad.close();
    ok(T('no uncaught errors'), errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await browser.close(); srv.close();
  console.log(`${checks} browser checks, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
