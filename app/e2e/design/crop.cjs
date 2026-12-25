/* node crop.cjs in out x y w h scale */
const { launch } = require('./lib.cjs'); const fs = require('fs');
(async () => { const [, , i, o, x, y, w, h, s] = process.argv; const b = await launch(); const p = await (await b.newContext({ deviceScaleFactor: 1, viewport: { width: Math.round(w * s), height: Math.round(h * s) } })).newPage();
const t = /png$/.test(i) ? 'png' : 'jpeg';
await p.setContent(`<body style="margin:0;overflow:hidden"><img style="position:absolute;transform-origin:0 0;transform:scale(${s}) translate(${-x}px,${-y}px)" src="data:image/${t};base64,${fs.readFileSync(i).toString('base64')}">`); await p.waitForTimeout(200); await p.screenshot({ path: o }); await b.close(); })();
