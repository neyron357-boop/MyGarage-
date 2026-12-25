/* A part of a taken screen, with what it inherited from around it. */
const fs = require('fs');
const VOID = new Set(['img', 'input', 'br', 'hr', 'wbr']);
const INH = /^(color|font-family|font-size|font-weight|font-style|line-height|letter-spacing|text-align|text-transform|white-space|word-break|overflow-wrap|font-variant-numeric|fill|stroke|list-style-type|visibility)$/;
const cache = new Map();
function tree(html) {
  const root = { tag: '#root', at: {}, kids: [], start: 0 };
  const stack = [root];
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:@.-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(html)); ) {
    const top = stack[stack.length - 1];
    if (m[5] != null) { top.kids.push({ text: m[5] }); continue; }
    if (m[1]) { const n = stack.pop(); if (n.tag !== m[2]) throw new Error(`tree: </${m[2]}> closes <${n.tag}> at ${m.index}`); n.end = re.lastIndex; continue; }
    const at = {};
    for (const a of m[3].matchAll(/([\w:@.-]+)(?:="([^"]*)")?/g)) at[a[1]] = a[2] ?? '';
    const n = { tag: m[2], at, kids: [], up: top, start: m.index };
    top.kids.push(n);
    if (VOID.has(m[2]) || m[4]) n.end = re.lastIndex; else stack.push(n);
  }
  return root;
}
const raws = (name) => { if (!cache.has(name)) { const raw = JSON.parse(fs.readFileSync([process.env.RAW, 'raw', 'raw2'].filter(Boolean).map((d) => `${__dirname}/${d}/${name}.json`).find((f) => fs.existsSync(f)) ?? name, 'utf8')); cache.set(name, { raw, tree: tree(raw.html) }); } return cache.get(name); };
const text = (n) => (n.text != null ? n.text : n.kids.map(text).join(''));
const has = (n, sel) => sel.split('.').every((c, i) => (i === 0 ? !c || n.tag === c : (n.at.class || '').split(' ').includes(c)));
/** sel: 'tag.class.class' | '.class'; steps by spaces (descendants). */
function find(name, sel, { text: t, nth = 0 } = {}) {
  let set = [raws(name).tree];
  for (const s of sel.trim().split(/\s+/)) { const out = []; const seen = new Set(); for (const r of set) (function w(n) { for (const k of n.kids) if (k.tag) { if (has(k, s) && !seen.has(k)) { seen.add(k); out.push(k); } w(k); } })(r); set = out; }
  if (t) set = set.filter((n) => { const x = text(n).replace(/\s+/g, ' ').trim(); return t instanceof RegExp ? t.test(x) : x.includes(t); });
  return nth === 'all' ? set : nth === 'last' ? set[set.length - 1] : set[nth];
}
function cut(name, sel, o = {}) {
  const n = typeof sel === 'object' ? sel : find(name, sel, o);
  if (!n) throw new Error(`cut: no ${sel} in ${name}`);
  const { raw } = raws(name);
  const inh = {};
  const put = (st) => { for (const d of (st || '').split('; ')) { const i = d.indexOf(': '); if (i > 0 && INH.test(d.slice(0, i))) inh[d.slice(0, i)] = d.slice(i + 2); } };
  const chain = [];
  for (let u = n.up; u && u.tag !== '#root'; u = u.up) chain.unshift(u);
  put(raw.style.replace(/"/g, '&quot;'));
  chain.forEach((u) => put(u.at.style));
  return { html: raw.html.slice(n.start, n.end), inh: Object.entries(inh).map(([k, v]) => `${k}: ${v}`).join('; '), raw };
}
/** An outline: classes and first words — to choose what to cut. */
function outline(name, depth = 6, max = 220) {
  const out = [];
  (function w(n, d) { for (const k of n.kids) if (k.tag && out.length < max) { const c = (k.at.class || "").replace(/\bx\d+\b|\bmantine-\S+/g, "").trim(); if (c || /^(button|input|a|h1|textarea)$/.test(k.tag)) out.push("  ".repeat(d) + k.tag + (c ? "." + c.replace(/ +/g, ".") : "") + " «" + text(k).replace(/\s+/g, " ").trim().slice(0, 34) + "»"); if (d < depth && k.tag !== "svg") w(k, c ? d + 1 : d); } })(raws(name).tree, 0);
  return out.join('\n');
}
module.exports = { cut, find, outline, tree, text, raws };
if (require.main === module) console.log(outline(process.argv[2], +(process.argv[3] || 5)));
