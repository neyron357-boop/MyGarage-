import net from 'node:net';

/*
 * How often something may be tried: counted by a key (an address, a login's print) in a window, in memory of a fixed size — a flood of
 * new keys pushes out the oldest ones, never the server.
 */
export function createLimiter({ max, windowMs, keys = 20_000, now = () => Date.now() }) {
  const seen = new Map();
  const live = (key) => {
    const row = seen.get(key);
    if (row && row.until <= now()) {
      seen.delete(key);
      return undefined;
    }
    return row;
  };
  return {
    /** Seconds to wait, or 0 — may be tried. */
    wait(key) {
      const row = live(key);
      return row && row.n >= max ? Math.max(1, Math.ceil((row.until - now()) / 1000)) : 0;
    },
    hit(key) {
      const row = live(key);
      if (row) {
        row.n++;
        return;
      }
      seen.set(key, { n: 1, until: now() + windowMs });
      if (seen.size > keys) seen.delete(seen.keys().next().value);
    },
    /** How many times it was tried. */
    count: (key) => live(key)?.n ?? 0,
    clear: (key) => seen.delete(key),
    size: () => seen.size,
  };
}

/** An IPv6 address's network (/64): one home has as many addresses as it likes. */
function network(ip) {
  const [head, tail] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail === undefined ? [] : tail ? tail.split(':') : [];
  const all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return `${all.slice(0, 4).map((x) => x.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** The larger network an address is of (an IPv6 /48: one customer is often given all 65 536 networks of it); an IPv4 — itself. */
export function wideOf(who) {
  const m = /^([0-9a-f]+:[0-9a-f]+:[0-9a-f]+):[0-9a-f]+::\/64$/.exec(who);
  return m ? `${m[1]}::/48` : who;
}

/**
 * Who asks, for the limits. The word of a proxy (`X-Forwarded-For`) is taken only when it is ours (`trustProxy` — how many of them):
 * each adds the address it saw at the end, so what the client wrote there himself is never read.
 */
export function addressOf(req, trustProxy = 0) {
  let ip = String(req.socket?.remoteAddress ?? '');
  if (trustProxy > 0) {
    const list = String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    const said = list[list.length - trustProxy];
    if (said && net.isIP(said)) ip = said;
  }
  ip = ip.replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
  return net.isIPv6(ip) ? network(ip) : ip || 'unknown';
}
