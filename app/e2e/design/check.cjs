/* What was built, drawn by a plain browser, against the picture of the living app. node check.cjs [names…]  MODE=light,dark | tokens */
const fs = require('fs');
const path = require('path');
const { req, RAW, HERE } = require('./lib.cjs');
const launch = process.env.GRAY ? require('./cap-extra-launch.cjs') : require('./lib.cjs').launch;
const { page: build } = require('./build.cjs');
const { PNG } = req('pngjs');
const OUT = path.join(HERE, 'check');
fs.mkdirSync(OUT, { recursive: true });
const names = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(RAW).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const modes = (process.env.MODE || 'light,dark').split(',');
function diff(a, b, file) {
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  const o = new PNG({ width: w, height: h });
  let bad = 0, big = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * a.width + x) * 4, j = (y * b.width + x) * 4, k = (y * w + x) * 4;
    const d = Math.max(Math.abs(a.data[i] - b.data[j]), Math.abs(a.data[i + 1] - b.data[j + 1]), Math.abs(a.data[i + 2] - b.data[j + 2]));
    if (d > 24) bad++;
    if (d > 90) big++;
    const g = 255 - (255 - a.data[i + 1]) * 0.25;
    o.data[k] = d > 24 ? 255 : g; o.data[k + 1] = d > 24 ? 0 : g; o.data[k + 2] = d > 24 ? 80 : g; o.data[k + 3] = 255;
  }
  if ((100 * bad) / (w * h) > 1.2) fs.writeFileSync(file, PNG.sync.write(o));
  return { bad: (100 * bad) / (w * h), big: (100 * big) / (w * h), size: a.width === b.width && a.height === b.height };
}
(async () => {
  const br = await launch();
  const jobs = names.flatMap((n) => modes.map((m) => [n, m]));
  const res = [];
  const tokensCss = fs.existsSync(HERE + '/tokens.css') ? fs.readFileSync(HERE + '/tokens.css', 'utf8') : '';
  const work = async () => {
    for (let j; (j = jobs.shift()); ) {
      const [name, m] = j;
      const raw = JSON.parse(fs.readFileSync(`${RAW}/${name}.json`, 'utf8'));
      const as = new Map(raw.assets.map((a) => [a.key, a]));
      const scheme = m.endsWith('dark') ? 'dark' : 'light';
      const tok = m.startsWith('tokens');
      const ctx = await br.newContext({ viewport: { width: raw.w, height: raw.h }, deviceScaleFactor: 2, hasTouch: raw.where === 'phone', isMobile: raw.where === 'phone' });
      const p = await ctx.newPage();
      let html = build(raw, { mode: tok ? 'tokens' : scheme, tweak: false, theme: (raw.where === 'phone' ? '' : 'pc-') + scheme, assetUrl: (k) => { const a = as.get(k); return a ? (a.text ? 'data:image/svg+xml;base64,' + Buffer.from(a.text).toString('base64') : `data:image/${a.ext === 'jpg' ? 'jpeg' : a.ext};base64,${a.b64}`) : ''; }, head: `<style>@font-face{font-family:Oswald;font-weight:600;src:url(data:font/woff2;base64,${fs.readFileSync(require('./lib.cjs').APP + '/node_modules/@fontsource/oswald/files/oswald-latin-600-normal.woff2').toString('base64')}) format('woff2')}${tok ? tokensCss : ''}</style>\n` });
      if (process.env.BOX) html = html.replace(/<button /g, '<div ').replace(/<\/button>/g, '</div>');
      html = html.replace('<script src="./support.js"></script>', '<meta name="viewport" content="width=device-width, initial-scale=1">').replace(/<\/?(x-dc|helmet)>/g, '');
      await p.setContent(html);
      await p.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode().catch(() => 0))); });
      const buf = await p.screenshot();
      fs.writeFileSync(`${OUT}/${name}.${m}.png`, buf);
      const live = PNG.sync.read(fs.readFileSync(`${RAW}/${name}.${scheme}.png`));
      const d = diff(live, PNG.sync.read(buf), `${OUT}/${name}.${m}.diff.png`);
      res.push([name, m, d]);
      if (process.env.LOG) fs.appendFileSync(process.env.LOG, `${name}\t${m}\t${d.bad.toFixed(2)}\t${d.big.toFixed(2)}\t${d.size ? '' : 'SIZE'}\n`);
      await ctx.close();
    }
  };
  await Promise.all([1, 2, 3, 4].map(work));
  res.sort((a, b) => b[2].bad - a[2].bad);
  for (const [n, m, d] of res) console.log(`${d.bad.toFixed(2).padStart(6)}%  strong ${d.big.toFixed(2)}%  ${n} ${m}${d.size ? '' : ' SIZE'}`);
  await br.close();
})().catch((e) => { console.error(e); process.exit(1); });
