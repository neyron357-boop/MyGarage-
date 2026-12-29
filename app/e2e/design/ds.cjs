/* The design system: ds.comps.cjs + the taken screens → ds/project. node ds.cjs [Comp,Comp] */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { cut, raws } = require('./cut.cjs');
const { resolver } = require('./build.cjs');
const map = JSON.parse(fs.readFileSync('tokens-map.json', 'utf8'));
const P = path.join(__dirname, 'ds/project');
fs.rmSync(path.join(__dirname, 'ds'), { recursive: true, force: true });
fs.mkdirSync(path.join(P, 'fonts'), { recursive: true });
const only = process.argv[2]?.split(',');
const { comps, readme } = require('./ds.comps.cjs');
const heights = fs.existsSync('ds.heights.json') ? JSON.parse(fs.readFileSync('ds.heights.json', 'utf8')) : {};
const RADIUS = (s, where) => { for (const [k, v] of Object.entries(map.family)) s = s.split(k).join(v); return s.replace(/border-radius: ([^;"]+)/g, (m, v) => (map.radius[where][v] ? `border-radius: var(--${map.radius[where][v]})` : m)); };
const tidy = (s) => s.replace(/\bflow-(start|end)\b/g, 'flex-$1').replace(/ href="[^"]*"/g, '');
/** One fragment: markup with token variables, its rules under names of its own, its pictures. */
function part(st, pre, pics) {
  const c = cut(st.raw, st.sel, st);
  const R = resolver('tokens', c.raw.where, null, /^(owner|client)-/.exec(st.raw)?.[1]);
  let html = c.html;
  if (st.edit) html = st.edit(html);
  const used = new Set([...html.matchAll(/ class="([^"]*)"/g)].flatMap((m) => m[1].split(' ')).filter((x) => /^x\d+$/.test(x)));
  html = html.replace(/ class="([^"]*)"/g, (_, k) => ` class="${k.split(' ').map((x) => (/^x\d+$/.test(x) ? pre + x : x)).join(' ')}"`);
  const rules = c.raw.rules.filter(([n]) => used.has(n)).map(([n, body]) => { const q = pre + n; if (body.startsWith('::')) return `.${q}${body}`; const [a, b] = body.split('@@DARK@@'); return `.${q}{${a}}` + (b ? `\n[data-theme$="dark"] .${q}{${b}}` : ''); }).join('\n');
  const A = (s) => s.replace(/@@A\{(\w+)\}@@/g, (_, k) => { const a = c.raw.assets.find((x) => x.key === k); pics.add(k); const f = path.join(P, `components/pics/${k}.${a.ext}`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, a.text ?? Buffer.from(a.b64, 'base64')); return `../pics/${k}.${a.ext}`; });
  const inh = c.inh.split('; ').filter((x) => !/^(text-align|white-space|visibility)/.test(x)).join('; ') + '; text-align: left';
  const fin = (s) => tidy(RADIUS(A(R(s)), c.raw.where));
  return { html: fin(html), rules: fin(rules), inh: fin(inh), reset: c.raw.reset };
}
const names = [];
for (const c of comps) {
  if (only && !only.includes(c.id)) continue;
  const pics = new Set();
  let reset = '', rules = '';
  const cells = [];
  c.states.forEach((st, i) => {
    let p;
    try { p = part(st, String.fromCharCode(97 + i), pics); } catch (e) { console.log('MISS', c.id, st.cap, e.message); return; }
    reset ||= p.reset;
    if (p.rules) rules += p.rules + '\n';
    const g = { list: 'var(--app-canvas-list)', card: 'var(--app-card)', canvas: 'var(--app-canvas)', wall: 'var(--wa-wall-bg)', none: 'transparent' }[st.on || 'none'];
    const box = `${st.w && !st.free ? 'overflow: hidden; ' : ''}${st.w ? `width: ${st.w}px; ` : ''}${st.h ? `height: ${st.h}px; overflow: hidden; transform: translateZ(0); ` : ''}${st.on ? `background: ${g}; ` : ''}${st.pad ? `padding: ${st.pad}; ` : ''}${st.round ? `border-radius: ${st.round}; overflow: hidden; ` : ''}position: relative; ${st.css || ''}`;
    cells.push(`<div class="pv-s"><div class="pv-c">${st.cap}</div><div style="${box}${p.inh}">${p.html}</div></div>`);
  });
  if (!cells.length) continue;
  const dir = path.join(P, 'components', c.id);
  fs.mkdirSync(dir, { recursive: true });
  const h = heights[c.id] || 200;
  fs.writeFileSync(path.join(dir, 'preview.html'), `<!-- @dsCard group="${c.group}" height=${h} subtitle="${c.title}" -->
<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>${c.title}</title>
<style>
[data-theme$="light"]{color-scheme:light}
[data-theme$="dark"]{color-scheme:dark}
${reset}
${rules}body{margin:0;background:var(--app-canvas)}
.pv{display:flex;flex-wrap:wrap;gap:${c.gap || 24}px;padding:20px;align-items:flex-start;background:var(--app-canvas)}
.pv-s{display:flex;flex-direction:column;gap:8px;max-width:100%}
.pv-c{font:400 12px/1.35 var(--font-ui);color:var(--app-label-2)}
</style>
</head>
<body>
<div class="pv">
${cells.join('\n')}
</div>
</body>
</html>
`);
  fs.writeFileSync(path.join(dir, 'README.md'), c.md.trim() + `\n\n**В коде:** ${c.code}\n`);
  names.push(c.id);
}
fs.copyFileSync('tokens.json', path.join(P, 'tokens.json'));
fs.copyFileSync('tokens.css', path.join(P, 'tokens.css'));
fs.copyFileSync(__dirname + '/../../node_modules/@fontsource/oswald/files/oswald-latin-600-normal.woff2', path.join(P, 'fonts/oswald-latin-600-normal.woff2'));
fs.writeFileSync(path.join(P, 'README.md'), readme);
for (const f of ['ds.cover.html']) if (fs.existsSync(f)) { fs.mkdirSync(path.join(P, 'components/Cover'), { recursive: true }); fs.copyFileSync(f, path.join(P, 'components/Cover/preview.html')); }
console.log(names.length, 'components');
/* The index, the pictures' groups and the list of files to send. */
{
  const blobs = fs.existsSync('ds.blobs.json') ? JSON.parse(fs.readFileSync('ds.blobs.json', 'utf8')) : {};
  const G = [['Logo', 'ds-logo', 'l', ['mark.svg', 'app-icon.svg', 'app-icon-512.png']], ['Zam', 'ds-zam', 'm'], ['Icons', 'ds-icons', 's']];
  const GMD = {
    Logo: '# Logo\n\n`mark.svg` — знак в приложении, рядом слово MyGarage полужирным. `app-icon.svg`, `app-icon-512.png` — значок на экране телефона. Знак белый на графите `#1C1C1E` в обеих темах; не перекрашивать и не ставить на фото.\n',
    Zam: '# Zam\n\nЛицо Зама — помощника приложения: шестигранная гайка с тёмным лицом. Настроение видно по глазам. Плоское: без свечения, теней и градиентов. В приложении оно живое (`src/features/zam/ZamFace.tsx`), здесь — остановленные выражения.\n',
    Icons: '# Icons\n\nTabler Icons (MIT), те, что в приложении встречаются чаще всего. Контур 1,8, поле 24. Чернила `#1c1c1e`: на экране значок берёт цвет слова рядом, поэтому в макете вставляйте сам SVG и ставьте `currentColor`. `-filled` — только выбранная вкладка, отметка, закреплённое.\n',
  };
  const assetGroups = {};
  for (const [name, dir, tile, order] of G) {
    const files = {};
    for (const [k, v] of Object.entries(blobs)) if (k.startsWith(dir + '/')) { const f = k.slice(dir.length + 1); files[f] = { name: f, ...v }; }
    if (!Object.keys(files).length) continue;
    assetGroups[name] = { name, tile, order: order || Object.keys(files).sort(), files };
    fs.mkdirSync(path.join(P, 'assets', name), { recursive: true });
    fs.writeFileSync(path.join(P, 'assets', name, 'README.md'), GMD[name]);
  }
  const at = new Date().toISOString();
  const born = fs.existsSync('ds.born') ? fs.readFileSync('ds.born', 'utf8') : (fs.writeFileSync('ds.born', at), at);
  fs.writeFileSync(path.join(P, 'design-system.json'), JSON.stringify({ v: 3, layout: 'files', createdOnFiles: { v: 1, at: born }, title: 'MyGarage', namespace: 'mygarage', libraries: [], sections: {}, groups: Object.keys(assetGroups), assetGroups, blobs: {}, docs: { sections: [] }, lastChange: { by: 'Claude', at, via: 'Claude Code', note: process.env.NOTE || 'Снято с живого приложения v1.124.2' } }, null, 1));
  const list = [];
  (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? walk(path.join(d, f.name)) : list.push(path.join(d, f.name)); })(P);
  const rel = (f) => path.relative(path.join(__dirname, 'ds'), f).replace(/\\/g, '/');
  list.sort((a, b) => (/design-system\.json$/.test(a) ? 1 : 0) - (/design-system\.json$/.test(b) ? 1 : 0));
  console.log(list.length, 'files', (list.reduce((s, f) => s + fs.statSync(f).size, 0) / 1024) | 0, 'K; biggest', list.map((f) => [fs.statSync(f).size, rel(f)]).sort((a, b) => b[0] - a[0]).slice(0, 4).map((x) => x[1] + ' ' + (x[0] >> 10) + 'K').join(', '));
  fs.writeFileSync('ds.files.txt', list.map(rel).join('\n'));
}
