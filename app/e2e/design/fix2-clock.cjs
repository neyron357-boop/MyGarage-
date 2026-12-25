/* The boards were taken on 25/12/2026 at about 20:50 (Dubai): a browser whose pages live at that moment, whatever the hour is. */
const AT = Date.parse('2026-12-25T16:50:00Z');
module.exports = (b, more) => new Proxy(b, { get(t, k) { if (k !== 'newContext') { const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; } return async (o) => {
  const c = await t.newContext(o);
  await c.addInitScript((off) => {
    const R = Date, now = () => R.now() + off;
    window.Date = new Proxy(R, { construct: (d, a, n) => Reflect.construct(d, a.length ? a : [now()], n === window.Date ? d : n), apply: () => new R(now()).toString(), get: (d, k) => (k === 'now' ? now : Reflect.get(d, k)) });
  }, AT - Date.now());
  if (more) await more(c);
  return c;
}; } });
