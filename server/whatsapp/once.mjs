/*
 * One message for one tap (v0.84, the brief: «повтор не должен создавать дубли… после таймаута с неизвестным результатом
 * сначала сверяй отправку по идентификатору»): the app gives each send its own key and sends it again under the same key
 * when it does not know how the first ended (the network dropped, the answer never came). The same key here again — the
 * same message: still on its way, it is waited for; sent, its answer is given again. Nothing is sent twice.
 *
 * Kept while this process lives (half an hour a key). A send that failed forgets its key: sent again, it goes.
 * v1.169: the app may ask of one send by two roads at once (`again` — the second): come when the first has just failed, it is told the
 * same failure, never sent anew — WhatsApp may have taken the message all the same. Only a person's «Повторить» sends it again.
 *
 * No dependency — the server's tests read it.
 */

/** A key the app makes: «p:» and its own id, or the same in other words — letters, digits, «:», «_», «-». */
export const SEND_KEY = /^[0-9A-Za-z:_-]{6,80}$/;
const KEEP_MS = 30 * 60_000;
const MOST = 2000;
/** A failure is remembered for the second road this long. */
const FAILED_MS = 90_000;

export function createOnce({ now = () => Date.now() } = {}) {
  /** key → the send's promise and when it began (the map keeps the order they began in). */
  const sends = new Map();
  const failed = new Map();
  const tidy = () => {
    const t = now();
    for (const [k, v] of sends) {
      if (t - v.at <= KEEP_MS && sends.size <= MOST) break;
      sends.delete(k);
    }
  };
  /** `fn` once for the key; without a key (or a bad one) — every time, as before. */
  return function once(key, fn, { again = false } = {}) {
    if (typeof key !== 'string' || !SEND_KEY.test(key)) return fn();
    tidy();
    const had = sends.get(key);
    if (had) return had.p;
    for (const [k, v] of failed) if (now() - v.at > FAILED_MS) failed.delete(k);
    if (again && failed.has(key)) return Promise.reject(failed.get(key).e);
    failed.delete(key);
    const p = Promise.resolve().then(fn);
    sends.set(key, { p, at: now() });
    p.catch((e) => {
      if (sends.get(key)?.p !== p) return;
      sends.delete(key);
      failed.set(key, { e, at: now() });
    });
    return p;
  };
}
