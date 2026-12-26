/* raw + areas/*.json → out/project (the canvas). node pack.cjs [only,names]  — ONLY for a draft */
const fs = require('fs');
const path = require('path');
const { page, RAW, HERE } = require('./build.cjs');
const { SETS } = require('./sets.cjs');
const SET = SETS[process.env.SET || 'a'];
const OUT = path.join(HERE, 'o', process.env.SET || 'a');
const P = path.join(OUT, 'project');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(P, 'assets'), { recursive: true });
fs.mkdirSync(path.join(P, 'ds/mygarage/fonts'), { recursive: true });
const draft = process.argv[2]?.split(',');
const ORDER = SET.areas;
const areas = draft ? [{ id: process.env.PID || 'draft', page: 'Проба', rows: [{ title: 'Проба', boards: draft }] }] : ORDER.filter((a) => fs.existsSync(`areas/${a}.json`)).map((id) => ({ id, ...JSON.parse(fs.readFileSync(`areas/${id}.json`, 'utf8')) })).flatMap(require('./pages.cjs').split);
const MAIN = SET.main;
const file = (n) => (n === MAIN ? 'Main' : n) + '.dc.html';
const have = new Set();
for (const a of areas) for (const r of a.rows) for (const b of r.boards) if (a.docs?.[b] || fs.existsSync(`${RAW}/${b}.json`)) have.add(b); else console.log('no board', a.id, b);
const stats = new Map();
const used = new Map();
/* One photo at several sizes is one file of this canvas: the largest that this canvas uses. */
const SAME = fs.existsSync('same.json') ? JSON.parse(fs.readFileSync('same.json', 'utf8')) : { map: {}, dims: {} };
const best = {};
for (const b of have) if (fs.existsSync(`${RAW}/${b}.json`)) for (const s of JSON.parse(fs.readFileSync(`${RAW}/${b}.json`, 'utf8')).assets) { const root = SAME.map[s.key] || s.key; if (!best[root] || (SAME.dims[s.key]?.[0] || 0) > (SAME.dims[best[root].key]?.[0] || 0)) best[root] = s; }
const one = (k) => best[SAME.map[k] || k]?.key || k;
const short = new Set();
const shortName = (k) => { for (let n = 5; ; n++) { const x = k.slice(0, n); if (!short.has(x)) { short.add(x); return x; } } };
const boards = {}, order = [], notes = {};
const at = process.env.AT || '2026-12-25T15:11:26.670Z';
const fixLinks = (html) => html.replace(/ href="([\w-]+)\.dc\.html"/g, (m, n) => (have.has(n) ? ` href="${file(n)}"` : '')).replace(/<a href="#"/g, '<a').replace(/<a( [^>]*?) href="#"/g, '<a$1');
/** Rows side by side on shelves, so that the whole page fills a wide window: the width that shows it largest. */
function shelves(groups) {
  const lay = (max) => { let x = 0, y = 0, tall = 0, W = 0; const out = []; for (const g of groups) { if (x && x + g.w > max) { y += tall + 420; x = 0; tall = 0; } out.push({ ...g, x, y }); x += g.w + 320; tall = Math.max(tall, g.h); W = Math.max(W, x - 320); } return { out, size: Math.max(W / 1.5, y + tall + 250) }; };
  const widths = []; for (let i = 0; i < groups.length; i++) { let w = -320; for (let j = i; j < groups.length; j++) { w += groups[j].w + 320; widths.push(w); } }
  const widest = Math.max(...groups.map((g) => g.w));
  return widths.filter((w) => w >= widest).map(lay).sort((p, q) => p.size - q.size)[0].out;
}
for (const a of areas) {
  const groups = [];
  a.rows.forEach((r, ri) => {
    const list = r.boards.filter((b) => have.has(b) && !boards[file(b)]);
    if (!list.length) return;
    let x = 0, tall = 0; const items = [];
    for (const b of list) {
      let w, h, title, html;
      const d = a.docs?.[b];
      if (d) {
        ({ w, h, title } = d);
        const pages = d.pages;
        const gap = 24;
        const ww = w * pages.length + gap * (pages.length - 1);
        const imgs = pages.map((f, i) => { const as = `assets/${b}-${i + 1}.png`; fs.copyFileSync(path.join(HERE, f), path.join(P, as)); return `<img src="${as}" alt="${title}, страница ${i + 1}" style="display: block; width: ${w}px; height: ${h}px; background: #ffffff; flex: none">`; });
        w = ww;
        html = `<!doctype html>\n<html lang="ru">\n<head>\n<meta charset="utf-8">\n<title>${title}</title>\n<script src="./support.js"></script>\n</head>\n<body>\n<x-dc>\n<helmet>\n<style>\nbody{margin:0}\n</style>\n</helmet>\n<div style="width: ${w}px; height: ${h}px; display: flex; gap: ${gap}px">\n${imgs.join('\n')}\n</div>\n</x-dc>\n<script type="text/x-dc" data-dc-script data-props='${JSON.stringify({ $preview: { width: w, height: h } })}'>\nclass Component extends DCLogic {\nrenderVals() {\nreturn {};\n}\n}\n</script>\n</body>\n</html>\n`;
      } else {
        const raw = JSON.parse(fs.readFileSync(`${RAW}/${b}.json`, 'utf8'));
        stats.now = b;
        for (const s0 of raw.assets) if (!used.has(one(s0.key))) { const s = best[SAME.map[s0.key] || s0.key]; const f = `assets/${shortName(s.key)}.${s.ext}`; fs.writeFileSync(path.join(P, f), s.text ?? Buffer.from(s.b64, 'base64')); used.set(s.key, f); }
        html = fixLinks(page(raw, { mode: 'tokens', stats, assetUrl: (k) => used.get(one(k)) || '', head: '<link rel="stylesheet" href="ds/mygarage/tokens.css">\n' }));
        ({ w, h, title } = raw);
      }
      // a picture written into the style (the wallpaper of a chat) is a file too: a board holds no data: addresses
      html = html.replace(/url\("data:image\/svg\+xml,([^"]*)"\)/g, (m, enc) => { const svg = decodeURIComponent(enc); const f = `assets/w${require('crypto').createHash('sha1').update(svg).digest('hex').slice(0, 6)}.svg`; fs.writeFileSync(path.join(P, f), svg); return `url("${f}")`; });
      fs.writeFileSync(path.join(P, file(b)), html);
      boards[file(b)] = { x, y: 0, w, h, title, page: a.id };
      items.push(boards[file(b)]);
      order.push(file(b));
      x += w + 80;
      tall = Math.max(tall, h);
    }
    groups.push({ id: `t-${a.id}-${ri + 1}`, title: r.title, items, w: Math.max(900, x - 80), h: tall });
  });
  for (const g of shelves(groups)) {
    for (const b of g.items) { b.x += g.x; b.y = g.y; }
    notes[g.id] = { x: g.x, y: g.y - 250, text: g.title, kind: 'title1', maxW: g.w, page: a.id };
  }
}
fs.copyFileSync('tokens.json', path.join(P, 'ds/mygarage/tokens.json'));
fs.copyFileSync('tokens.css', path.join(P, 'ds/mygarage/tokens.css'));
fs.copyFileSync(__dirname + '/../../node_modules/@fontsource/oswald/files/oswald-latin-600-normal.woff2', path.join(P, 'ds/mygarage/fonts/oswald-latin-600-normal.woff2'));
fs.writeFileSync(path.join(P, 'CODE.md'), `# ${SET.title}\n\nКакая доска какому файлу кода соответствует (пути — от app/src/ в репозитории MyGarage). Цвета и размеры досок — имена из ds/mygarage/tokens.css, они же переменные в коде.\n` + require('./codemap.cjs').table(SET.areas, SET.main));
const ds = process.env.DS ? [{ title: 'MyGarage', namespace: 'mygarage', artifact: process.env.DS, version: process.env.DSV || null, copiedAt: at }] : [];
// what the owner added on the canvas by hand, and versions made for him there, stays: keep/<set>.json (pages, boards, notes) + keep/<set>/*.dc.html, keep/<set>/assets/
const KEEP = `keep/${process.env.SET || 'a'}`;
const keep = fs.existsSync(`${KEEP}.json`) ? JSON.parse(fs.readFileSync(`${KEEP}.json`, 'utf8')) : { pages: [], boards: {} };
for (const [f, b] of Object.entries(keep.boards)) { fs.copyFileSync(`${KEEP}/${f}`, path.join(P, f)); boards[f] = b; order.push(f); }
Object.assign(notes, keep.notes);
if (fs.existsSync(`${KEEP}/assets`)) fs.cpSync(`${KEEP}/assets`, path.join(P, 'assets'), { recursive: true });
fs.writeFileSync(path.join(P, 'canvas.json'), require('./index.cjs').write({ v: 3, createdOnFiles: { v: 1, at }, title: SET.title, launch: { view: 'canvas', page: areas[0].id }, pages: [...areas.map((a) => ({ id: a.id, name: a.page })), ...keep.pages], boards, order, notes, designSystems: ds }));
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? walk(path.join(d, f.name)) : files.push(path.join(d, f.name)); })(P);
const size = files.reduce((s, f) => s + fs.statSync(f).size, 0);
console.log(`${order.length} boards, ${used.size} pictures, ${files.length} files, ${(size / 1048576).toFixed(1)} MB; pairs without a name ${stats.size}`);
fs.writeFileSync('files.json', JSON.stringify(files.map((f) => ({ as: path.relative(OUT, f).replace(/\\/g, '/'), path: f.replace(/\\/g, '/'), size: fs.statSync(f).size }))));
