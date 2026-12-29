/* Repairs of the areas pc1, pc2, owner, client (and docs): the areas' own scripts, changed while they are loaded (theirs stay as they are).
   node fix-pc-owner.cjs pc1|pc2 <part>…  |  node fix-pc-owner.cjs extra <begin|money|ops|…|client|docs> [names…]      ONLY=name,name    — into RAW (default tmp-fix3/raw) */
const fs = require('fs');
const path = require('path');
const Module = require('module');
process.env.RAW ||= path.join(__dirname, 'tmp-fix3/raw');
fs.mkdirSync(process.env.RAW, { recursive: true });
const [area, ...parts] = process.argv.slice(2);
const AT = { pc1: '2026-12-25T17:45:00Z', pc2: '2026-12-25T18:10:00Z', extra: '2026-12-25T19:05:00Z' }[area];
const OFF = Date.parse(process.env.AT_TIME || AT) - Date.now();
const shifted = (R, off) => { const now = () => R.now() + off; const D = new Proxy(R, { construct: (d, a, n) => Reflect.construct(d, a.length ? a : [now()], n === D ? d : n), apply: () => new R(now()).toString(), get: (d, k) => (k === 'now' ? now : Reflect.get(d, k)) }); return D; };
/** The browser whose pages live in the evening of 25/12/2026, as the other boards. */
exports.evening = (b) => new Proxy(b, { get(t, k) { if (k !== 'newContext') { const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; } return async (o) => {
  const c = await t.newContext(o);
  await c.addInitScript((off) => {
    const R = Date, now = () => R.now() + off;
    window.Date = new Proxy(R, { construct: (d, a, n) => Reflect.construct(d, a.length ? a : [now()], n === window.Date ? d : n), apply: () => new R(now()).toString(), get: (d, k) => (k === 'now' ? now : Reflect.get(d, k)) });
  }, OFF);
  return c;
}; } });
const me = `require(${JSON.stringify(__filename)})`;
/** The words of a board that stands already (title, row, code) stay with it. */
exports.words = (raw) => { const f = path.join(__dirname, 'raw', raw.name + '.json'); if (fs.existsSync(f)) { const o = JSON.parse(fs.readFileSync(f, 'utf8')); raw.group = o.group; raw.code = o.code; if (!P.title[raw.name]) raw.title = o.title; } if (P.title[raw.name]) raw.title = P.title[raw.name]; };
const P = require('./fix-pc-owner.parts.cjs');
const once = (src, a, b, f) => { const n = src.split(a).length - 1; if (n !== 1) throw new Error(`${f}: not once (${n}): ${String(a).slice(0, 90)}`); return src.replace(a, () => b); };
/** What stands between two marks is let go. */
const drop = (src, a, z, f, put = '') => { const i = src.indexOf(a), j = src.indexOf(z, i); if (i < 0 || j < 0) throw new Error(`${f}: no ${i < 0 ? a : z}`); return src.slice(0, i) + put + src.slice(j); };
const compile = Module.prototype._compile;
Module.prototype._compile = function (src, file) {
  const f = path.basename(file);
  if (path.dirname(file) === __dirname) {
    if (f === 'lib.cjs') src = once(src, 'raw.h = v.height;', `raw.h = v.height; ${me}.words(raw);`, f);
    if (f === 'cap-pc1.cjs') {
      src = once(src, "await open(b, 'desk')", `await open(${me}.evening(b), 'desk')`, f);
      src = drop(src, '// an icon whose padding is outside', 'const nested =', f);
      src = drop(src, "// a group's row of a table", '} catch (e) {', f);
      src = once(src, 'await p.snap(name, { title, group, ...rest,', `if (rest.sheet) { delete rest.sheet; const h = await ev(${P.need}); if (h > 900) rest.h = Math.max(h, rest.h || 0); }\n        await p.snap(name, { title, group, ...rest,`, f);
      src += `\nObject.assign(PARTS, require('./fix-pc-owner.parts.cjs').pc1({ X, J, B, SIDE, BAR, CARDS, ROWS, BOARD, HEADPC, ADDS, MAINB, LINES, JL, NAMES, AT }));\n`;
    }
    if (f === 'cap-pc2.cjs') {
      src = once(src, "open(P.browser ? P.browser(b) : b, 'desk')", `open(${me}.evening(P.browser ? P.browser(b) : b), 'desk')`, f);
      src = once(src, 'if (require.main === module) (async', 'if (process.env.RUN_PC2) (async', f);
      src = once(src, 'const parts = process.argv.slice(2);', `Object.assign(PARTS, require('./fix-pc-owner.parts.cjs').pc2({ X, SIDE }));\n  const parts = process.argv.slice(3);`, f);
      src = drop(src, "// the serializer's known gaps", 'const L = rest.links', f);
      src = drop(src, "// a group's row of a table", '} catch (e) {', f);
    }
    for (const [a, b, all] of P.patch[f] || []) src = all ? src.split(a).join(b) : once(src, a, b, f);
  }
  return compile.call(this, src, file);
};
if (require.main === module) {
  if (area === 'pc1') { process.argv = [process.argv[0], process.argv[1], ...parts]; require('./cap-pc1.cjs'); }
  else if (area === 'pc2') { process.env.RUN_PC2 = '1'; require('./cap-pc2.cjs'); }
  else if (area === 'extra') { global.Date = shifted(Date, OFF); process.argv = [process.argv[0], process.argv[1], ...parts]; require('./cap-extra.cjs'); }
  else throw new Error('area?');
}
