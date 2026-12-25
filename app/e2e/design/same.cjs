/* One photo taken at several sizes is one file: groups pictures that look the same → same.json {key: key of the largest}. */
const fs = require('fs'); const http = require('http'); const { launch } = require('./lib.cjs');
(async () => {
  const all = new Map();
  for (const f of fs.readdirSync('raw').filter((f) => f.endsWith('.json'))) for (const a of JSON.parse(fs.readFileSync('raw/' + f, 'utf8')).assets) if (a.b64 && !all.has(a.key)) all.set(a.key, a);
  const srv = http.createServer((q, r) => { const a = all.get(q.url.slice(1)); if (!a) { r.setHeader('content-type', 'text/html'); return r.end('<body>'); } r.setHeader('content-type', a.ext === 'jpg' ? 'image/jpeg' : 'image/' + a.ext); r.end(Buffer.from(a.b64, 'base64')); }).listen(0);
  const b = await launch(); const p = await b.newPage(); await p.goto(`http://localhost:${srv.address().port}/`);
  const sig = await p.evaluate(async (keys) => { const out = []; const N = 24; const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
    for (const k of keys) { const i = new Image(); i.src = '/' + k; try { await i.decode(); } catch { continue; } g.clearRect(0, 0, N, N);
      // halve step by step so that a big picture and a small one are averaged alike
      let s = i, w = i.naturalWidth, h = i.naturalHeight; while (w > 96 && h > 96) { const t = document.createElement('canvas'); t.width = w >> 1; t.height = h >> 1; t.getContext('2d').drawImage(s, 0, 0, t.width, t.height); s = t; w >>= 1; h >>= 1; }
      g.drawImage(s, 0, 0, N, N); out.push([k, i.naturalWidth, i.naturalHeight, [...g.getImageData(0, 0, N, N).data]]); } return out; }, [...all.keys()]);
  await b.close(); srv.close();
  sig.sort((a, b) => b[1] * b[2] - a[1] * a[2]);
  /* a paper, a card, a signature: mostly one colour — never merged, only photos are */
  const flat = (d) => { const h = {}; for (let i = 0; i < d.length; i += 4) { const k = [d[i] >> 4, d[i + 1] >> 4, d[i + 2] >> 4].join(); h[k] = (h[k] || 0) + 1; } return Math.max(...Object.values(h)) > 0.16 * (d.length / 4); };
  const reps = [], map = {}, pairs = [];
  for (const s of sig) { let best = null, bd = 1e9; for (const r of reps) { if (Math.abs(r[1] / r[2] - s[1] / s[2]) > 0.02 * (s[1] / s[2])) continue; let d = 0, mx = 0; for (let i = 0; i < s[3].length; i++) { const x = Math.abs(s[3][i] - r[3][i]); d += x; if (x > mx) mx = x; } d /= s[3].length; if (d < bd) { bd = d; best = [r, mx]; } }
    const doc = s[1] <= s[2] || flat(s[3]);
    if (best && !doc && bd < 5 && best[1] < 110) { map[s[0]] = best[0][0]; pairs.push([bd.toFixed(2), best[1], s[0], best[0][0], s[1] + '×' + s[2], best[0][1] + '×' + best[0][2]]); } else reps.push(s); }
  const dims = Object.fromEntries(sig.filter((s) => map[s[0]] || Object.values(map).includes(s[0])).map((s) => [s[0], [s[1], s[2]]]));
  fs.writeFileSync('same.json', JSON.stringify({ map, dims })); pairs.sort((a, b) => b[0] - a[0]);
  console.log(sig.length, 'pictures →', reps.length); console.log(pairs.slice(0, 14).map((x) => x.join(' ')).join('\n'));
})();
