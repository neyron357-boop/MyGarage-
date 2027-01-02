import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { httpError } from '../store.mjs';
import { API } from './config.mjs';

/*
 * Passwords: scrypt with a salt of each person's own, off the main thread, a few at a time — the rest wait, and past a queue are told to
 * come later: signing in never takes the whole server.
 */

const scrypt = promisify(crypto.scrypt);

export function createPasswords({ N = 32_768, r = 8, p = 1, lanes = 2, queue = 100 } = {}) {
  let busy = 0;
  const waiting = [];
  async function inLane(fn) {
    if (busy >= lanes) {
      if (waiting.length >= queue) throw Object.assign(httpError(503, 'busy, try again in a minute'), { body: { ok: false, api: API, code: 'busy', error: 'busy, try again in a minute', wait: 15 } });
      await new Promise((go) => waiting.push(go));
    } else busy++;
    try {
      return await fn();
    } finally {
      // (the lane goes to the next one as it is)
      const next = waiting.shift();
      if (next) next();
      else busy--;
    }
  }
  const derive = (password, salt, o) => inLane(() => scrypt(String(password).normalize('NFKC'), salt, 32, { N: o.N, r: o.r, p: o.p, maxmem: 256 * o.N * o.r }));
  const nobody = { N, r, p, salt: crypto.randomBytes(16), hash: crypto.randomBytes(32) };

  function read(kept) {
    const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([\w-]+)\$([\w-]+)$/.exec(String(kept ?? ''));
    return m && { N: Number(m[1]), r: Number(m[2]), p: Number(m[3]), salt: Buffer.from(m[4], 'base64url'), hash: Buffer.from(m[5], 'base64url') };
  }

  return {
    async hash(password) {
      const salt = crypto.randomBytes(16);
      const h = await derive(password, salt, { N, r, p });
      return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${h.toString('base64url')}`;
    },
    /** Is it the one. Nobody's password (`kept` — none) is counted just as long, and is never right. */
    async verify(password, kept) {
      const k = read(kept);
      const o = k ?? nobody;
      const h = await derive(password, o.salt, o);
      const same = h.length === o.hash.length && crypto.timingSafeEqual(h, o.hash);
      return same && !!k;
    },
  };
}
