/*
 * A release changed only colours: the boards already taken get those very colours, everything else on them stays to the byte (what a
 * new capture would shuffle — hours, ids, the played data). The colours come from boards taken anew: RAW=<folder> node cap-….cjs, then
 *   node recolor.cjs learn <that folder> <board>…  — what differs between the old board and the new one, element by element
 *   node recolor.cjs [dry]                         — the rules below on every board of raw/ (`dry`: only says which)
 * v1.124.3 (Я1–Я12, Я60–Я64, Я66, Я67). For the next such release write its own rules.
 */
const fs = require('fs');
const { launch } = require('./lib.cjs');
const RAW = `${__dirname}/raw`;
const TAG = /<([a-zA-Z][\w-]*)((?:\s+[^\s=>"/]+(?:="[^"]*")?)*)\s*\/?>/g;
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
/** Every start tag numbered, so that what the DOM finds is found in the text. */
const numbered = (html) => { let n = 0; return html.replace(TAG, (m, t) => `${m.slice(0, t.length + 1)} data-i="${n++}"${m.slice(t.length + 1)}`); };
const edit = (html, by) => { let n = 0; return html.replace(TAG, (m) => { const f = by.get(n++); return f ? f(m) : m; }); };

const tagAt = (html, id) => { let n = 0; for (const m of html.matchAll(TAG)) if (n++ === id) return m[0]; return ''; };
const RULES = require('./recolor.rules.cjs');

(async () => {
  const [cmd, dir, ...names] = process.argv.slice(2);
  const b = await launch();
  const p = await b.newPage();
  await p.setContent('<p></p>');
  if (cmd === 'learn') {
    const bag = (o) => p.evaluate((h) => { const d = new DOMParser().parseFromString(h, 'text/html'); return [...d.body.querySelectorAll('*')].map((e) => [e.tagName.toLowerCase() + '.' + (e.getAttribute('class') || '') + ' «' + [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data.trim()).join('').slice(0, 24) + '»', e.getAttribute('style') || '']); }, o.html);
    for (const n of names) {
      const [was, now] = [read(`${RAW}/${n}.json`), read(`${dir}/${n}.json`)];
      const [a, z] = [await bag(was), await bag(now)];
      console.log(`## ${n}: ${a.length} → ${z.length}${JSON.stringify(was.rules) === JSON.stringify(now.rules) ? '' : ' · rules differ'}`);
      const said = new Set();
      for (let i = 0; i < Math.min(a.length, z.length); i++) {
        if (a[i][0] !== z[i][0]) { if (!said.has('x')) { said.add('x'); console.log(`   ряд сбился на ${i}: ${a[i][0]} / ${z[i][0]}`); } continue; }
        if (a[i][1] === z[i][1]) continue;
        const [x, y] = [a[i][1].split('; '), z[i][1].split('; ')];
        const s = `   ${a[i][0]}  −{${x.filter((v) => !y.includes(v)).join('; ')}}  +{${y.filter((v) => !x.includes(v)).join('; ')}}`;
        if (!said.has(s)) { said.add(s); console.log(s); }
      }
    }
  } else {
    const all = fs.readdirSync(RAW).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
    const total = {};
    for (let k = 0; k < all.length; k += 20) {
      const pack = all.slice(k, k + 20).map((n) => [n, read(`${RAW}/${n}.json`)]);
      const found = await p.evaluate(({ pack, sels }) => pack.map(([, h]) => { const d = new DOMParser().parseFromString(h, 'text/html'); return sels.map((s) => [...d.querySelectorAll(s)].map((e) => +e.getAttribute('data-i'))); }), { pack: pack.map(([n, o]) => [n, numbered(o.html)]), sels: RULES.map((r) => r.sel) });
      pack.forEach(([n, o], i) => {
        const by = new Map();
        const hit = new Set();
        found[i].forEach((ids, r) => (!RULES[r].to || (RULES[r].only && !RULES[r].only.includes(n)) ? [] : ids).forEach((id) => { const before = by.get(id) || ((m) => m); by.set(id, (m) => { const w = before(m); const z = RULES[r].to(w); if (z !== w) hit.add(RULES[r].id); return z; }); }));
        let html = edit(o.html, by);
        // A picture of its own in the dark theme (a CSS rule of the board, not a style of the element).
        const rules = o.rules.map((x) => [...x]);
        const assets = [...o.assets];
        found[i].forEach((ids, r) => { if (RULES[r].dark) for (const id of ids) {
          const cls = /class="([^"]*)"/.exec(tagAt(o.html, id))[1].split(' ');
          for (const x of rules) if (cls.includes(x[0]) && !x[1].includes('@@DARK@@')) { x[1] += `@@DARK@@background-image: url("@@A{${RULES[r].dark.key}}@@");`; hit.add(RULES[r].id); if (!assets.some((a) => a.key === RULES[r].dark.key)) assets.push(RULES[r].dark); }
        } });
        if (html === o.html && !hit.size) return;
        for (const h of hit) (total[h] ??= []).push(n);
        if (cmd !== 'dry') fs.writeFileSync(`${RAW}/${n}.json`, JSON.stringify({ ...o, html, rules, assets }));
      });
    }
    for (const [h, l] of Object.entries(total)) console.log(h, l.length, l.join(' '));
    console.log('boards', new Set(Object.values(total).flat()).size);
  }
  await b.close();
})();
