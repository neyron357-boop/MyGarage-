/* Several pictures on one page to look at: node sheet.cjs out.png width file… */
const fs = require('fs'); const path = require('path');
const { launch } = require('./lib.cjs');
(async () => { const [, , out, w, ...fsx] = process.argv; const b = await launch(); const p = await b.newPage({ viewport: { width: +w, height: 400 } });
  await p.setContent(`<body style="margin:0;display:flex;flex-wrap:wrap;gap:10px;background:#999;align-items:flex-start;font:12px sans-serif">${fsx.map((f) => { const [q, ww] = f.split('@'); return `<figure style="margin:0"><figcaption style="background:#ff0">${path.basename(q)}</figcaption><img src="data:image/png;base64,${fs.readFileSync(q).toString('base64')}" style="display:block;${ww ? `width:${ww}px` : ''}"></figure>`; }).join('')}</body>`);
  await p.waitForTimeout(200); await p.screenshot({ path: out, fullPage: true }); await b.close(); })();
