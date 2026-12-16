// Builds site/Hire_Move_Train_Report.pdf from site/report.html with headless Chromium.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..', 'site');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const srv = http.createServer((q, s) => { const f = path.join(root, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); s.end(d); } }); });
srv.listen(0, async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto(`http://127.0.0.1:${srv.address().port}/report.html`); await p.waitForSelector('body[data-ready]');
  await p.pdf({ path: path.join(root, 'Hire_Move_Train_Report.pdf'), format: 'Letter', printBackground: true, preferCSSPageSize: true });
  await b.close(); srv.close(); console.log('wrote site/Hire_Move_Train_Report.pdf');
});
