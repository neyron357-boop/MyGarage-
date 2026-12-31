/* Запись двух устройств сразу по общим часам: время страниц замедлено в K раз, кадры — снимками, мышь и касания — рядом. */
const fs = require('fs'), path = require('path'); const { BUILD } = require('./world.cjs');
const now = () => Number(process.hrtime.bigint()) / 1e6;
function duo(devs, name, K = +process.env.K || 16) {
  const S = devs.map((d) => { const dir = path.join(BUILD, 'clips', `${name}-${d.kind}`); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); return { d, dir, frames: [] }; });
  let on = false, t0 = 0, loops = []; const ev = [], marks = {}, mouse = []; let M = { x: 720, y: 450 };
  const at = () => Math.round((now() - t0) / K), wait = (ms) => new Promise((r) => setTimeout(r, ms * K)), mark = (n) => (marks[n] = at());
  const grab = async (s, n) => { const t = at(), v = s.d.page.viewportSize(); const { data } = await s.d.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 90, optimizeForSpeed: true, clip: { x: 0, y: 0, ...v, scale: s.d.scale } }); const f = String(n).padStart(5, '0') + '.jpg'; fs.writeFileSync(path.join(s.dir, f), Buffer.from(data, 'base64')); s.frames.push([t, f]); };
  const start = async () => {
    await Promise.all(devs.map(async (d) => { await d.page.evaluate((k) => window.__slow(k), K); await d.cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / K }); }));
    t0 = now(); on = true; mouse.push([0, M.x, M.y]);
    loops = S.map(async (s) => { for (let n = 0; on; n++) try { await grab(s, n); } catch (e) { if (on) console.log('кадр', e.message.slice(0, 80)); break; } });
  };
  const stop = async () => { on = false; await Promise.all(loops); const ms = at();
    for (const s of S) { fs.writeFileSync(path.join(s.dir, 'clip.json'), JSON.stringify({ name, ms, frames: s.frames, ev: ev.filter((e) => e.on === s.d.kind), mouse: s.d.kind === 'pc' ? mouse : [], marks })); console.log(name, s.d.kind, 'кадров', s.frames.length, 'мс', ms, 'шаг', Math.round(ms / s.frames.length)); } console.log(JSON.stringify(marks)); };
  const pc = devs.find((d) => d.kind === 'pc'), ph = devs.find((d) => d.kind === 'phone');
  const mid = async (l) => { const b = await l.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  /** Мышь едет к месту: плавно, путь пишется. */
  const move = async (l, ms = 420, dx = 0, dy = 0) => { const p = l.x !== undefined ? l : await mid(l), a = { ...M }, b = { x: p.x + dx, y: p.y + dy }, s0 = at(); for (;;) { const u = Math.min(1, (at() - s0) / ms), e = u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2; M = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e }; mouse.push([at(), M.x, M.y]); await pc.page.mouse.move(M.x, M.y); if (u >= 1) break; } };
  const click = async (l, { ms, button = 'left', dx, dy } = {}) => { await move(l, ms, dx, dy); await wait(60); ev.push({ on: 'pc', t: at(), k: button === 'right' ? 'right' : 'click', x: M.x, y: M.y }); await pc.page.mouse.down({ button }); await wait(50); await pc.page.mouse.up({ button }); };
  const key = async (k, label = k) => { ev.push({ on: 'pc', t: at(), k: 'key', key: label }); await pc.page.keyboard.press(k); };
  const type = async (page, text, ms = 55) => { for (const c of text) { ev.push({ on: page === pc?.page ? 'pc' : 'phone', t: at(), k: 'key', key: c }); await page.keyboard.type(c); await wait(ms); } };
  const tap = async (l, { lead = 200, hold = 60, dx = 0, dy = 0 } = {}) => { const p = l.x !== undefined ? l : await mid(l), x = p.x + dx, y = p.y + dy; await wait(lead); ev.push({ on: 'phone', t: at(), k: 'tap', x, y }); await ph.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await wait(hold); await ph.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  return { start, stop, off: () => (on = false), wait, at, mark, move, click, key, type, tap, set: (x, y) => { M = { x, y }; } };
}
module.exports = { duo };
