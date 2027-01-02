/*
 * The bodies of requests held in memory: how much one address, one device, one garage and everybody together may have here at a time. A
 * JSON body is kept whole until it is read — without a count of it one sender could take the memory of every garage.
 *
 * The first 64 KB of a stranger's body are counted by his address. More is taken only from whoever is known by then (`admit`), and the
 * whole of it — by its own word — is counted at once: what there is no room for is refused before it is sent. A body that stands still,
 * or comes slower than any phone's, is cut off.
 */

const KB = 1024;
const MB = 1024 * KB;
export const HEAD = 64 * KB;

/** `total` — of all, `per` — of one key. */
function createPool(total, per) {
  const by = new Map();
  let sum = 0;
  return {
    take(key, n) {
      const had = by.get(key) ?? 0;
      if (sum + n > total || had + n > per) return false;
      sum += n;
      by.set(key, had + n);
      return true;
    },
    give(key, n) {
      const left = (by.get(key) ?? 0) - n;
      if (left > 0) by.set(key, left);
      else by.delete(key);
      sum -= n;
    },
    held: () => sum,
  };
}

const POOLS = {
  // (the heads: by the address, apart for each way in — none of them is shut by another)
  account: [32 * MB, MB],
  o: [32 * MB, MB],
  m: [32 * MB, MB],
  // A mechanic's photos by his link: by the garage.
  photos: [104 * MB, 26 * MB],
  // What signed-in devices send: by the garage, and by the device.
  data: [192 * MB, 64 * MB],
  device: [192 * MB, 32 * MB],
  mechanic: [96 * MB, 8 * MB],
};

export function createBodies({ refuse, pools = {}, stallMs = 20_000, graceMs = 30_000, perSecond = 8 * KB, everyMs = 2000 }) {
  const pool = Object.fromEntries(Object.entries({ ...POOLS, ...pools }).map(([k, v]) => [k, createPool(...v)]));
  const tooLarge = () => refuse(413, 'too_large', 'too large');
  const busy = () => refuse(503, 'busy', 'busy, try again in a minute', { wait: 15 });

  /**
   * The body, read whole: `{ chunks, done }` — `done()` when it is not needed any more. `max` — the most of it; `head` — `[pool, key]` its
   * first part is counted by; `admit(head bytes)` — whose the rest is, `[[pool, key]…]`, or thrown: nobody's. No `head` — known from the start.
   */
  async function read(req, { max, head, admit }) {
    const said = Number(req.headers['content-length']) || 0;
    const counted = [];
    const count = (name, key, n) => {
      if (!pool[name].take(key, n)) throw busy();
      counted.push([name, key, n]);
    };
    const done = () => {
      for (const [name, key, n] of counted.splice(0)) pool[name].give(key, n);
    };
    const whole = (bytes) => {
      const n = said || (req.headers['transfer-encoding'] ? max : 0);
      for (const [name, key] of admit(bytes)) count(name, key, n);
    };
    const chunks = [];
    let size = 0;
    let known = !head;
    const began = Date.now();
    let last = began;
    const watch = setInterval(() => {
      const t = Date.now();
      if (t - last > stallMs || (t - began > graceMs && size < ((t - began - graceMs) / 1000) * perSecond)) req.destroy();
    }, everyMs);
    watch.unref?.();
    try {
      if (said > max) throw tooLarge();
      if (known) whole();
      for await (const c of req.iterator({ destroyOnReturn: false })) {
        last = Date.now();
        size += c.length;
        if (size > max) throw tooLarge();
        chunks.push(c);
        if (known) continue;
        if (size <= HEAD) count(...head, c.length);
        else {
          whole(Buffer.concat(chunks));
          known = true;
        }
      }
      return { chunks, done };
    } catch (e) {
      done();
      // (the answer goes out; what is still coming is let by, not kept)
      if (!req.destroyed) req.resume();
      throw e;
    } finally {
      clearInterval(watch);
    }
  }

  return { read, held: (name) => pool[name].held() };
}
