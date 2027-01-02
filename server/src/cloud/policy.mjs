/*
 * Who may do what in a garage — pure rules, asked by the front (api.mjs) before anything of the garage is touched.
 *
 *   owner    — everything of his garage;
 *   admin    — everything but the owners' own: who the owners are, the garage's whole data replaced by a device's;
 *   mechanic — only what is listed here (a new address of the API is closed to him until it is written down), and through a limited view
 *              of the garage's data (mechanic.mjs).
 */

export const ROLES = ['owner', 'admin', 'mechanic'];
export const isRole = (r) => ROLES.includes(r);

/* ---------- People ---------- */

/** Whom he may ask in: an owner — anybody, an admin — a mechanic. */
export const mayInvite = (by, role) => isRole(role) && (by === 'owner' || (by === 'admin' && role === 'mechanic'));
/** Whom he may let go (himself — anybody may leave). */
export const mayRemove = (by, role, self = false) => self || by === 'owner' || (by === 'admin' && role === 'mechanic');
export const mayChangeRole = (by) => by === 'owner';
export const maySeeMembers = (by) => by === 'owner' || by === 'admin';
/** Whose devices he may see and cut off: his own, and those of whom he may let go. */
export const mayCutDevice = (by, role, own = false) => mayRemove(by, role, own);

/* ---------- The API's addresses ---------- */

/**
 * An address of the API as the garage's own handler will read it: nothing that two readers could take for two different addresses (a
 * double slash, dots, an encoded slash, a «#» after which one of them would stop reading) passes at all.
 */
export function routeOf(url) {
  const s = String(url ?? '');
  const m = /^(\/api(?:\/[A-Za-z0-9._~-]+)+)(\?[\x21\x22\x24-\x7e]*)?$/.exec(s);
  if (!m || s.length > 4096 || m[1].split('/').some((x) => /^\.+$/.test(x))) return null;
  return { path: m[1], parts: m[1].slice(1).split('/'), query: new URLSearchParams(m[2] ?? '') };
}

const isMedia = (p) => p.length === 4 && p[1] === 'media';

const MECHANIC = new Set([
  'GET /api/status',
  'GET /api/sync/pull',
  'GET /api/sync/events',
  'GET /api/sync/poll',
  'POST /api/sync/push',
  // The workshop's scanner tablet, signed in as a mechanic: it only sends diagnostics, written by the server's own rules (scanner.mjs).
  'POST /api/diagnostics/batch',
  'POST /api/scanners/heartbeat',
  'GET /api/scanners/status',
]);

/** May this role ask this address of its garage. */
export function mayCall(role, method, route) {
  if (role === 'owner') return true;
  if (role === 'admin') return route.path !== '/api/sync/replace';
  if (role !== 'mechanic') return false;
  if (isMedia(route.parts)) return method === 'GET' || method === 'HEAD' || method === 'PUT';
  return MECHANIC.has(`${method} ${route.path}`);
}

/* ---------- A garage suspended: everything is read, nothing is written ---------- */

/** Asked with POST, but nothing is written by them (or something is only turned off); `/api/parts`, `/api/owner` — by what is asked (below). */
const READS = new Set(['/api/forget', '/api/push/unsubscribe', '/api/client/off', '/api/parts', '/api/owner']);
export const suspendedMayCall = (method, route) => method === 'GET' || method === 'HEAD' || (method === 'POST' && READS.has(route.path));

const PARTS_READ = new Set(['state', 'may', 'hints', 'access', 'verify', 'story']);
const MECHANIC_READ = new Set(['view', 'file', 'pin', 'out']);
const OWNER_READ = new Set(['feed', 'invoice', 'file', 'unsub']);
/** What a page or a device asks in the body, of a garage suspended: `parts` — /api/parts, `m` — the mechanic's page, `o` — the owner's. */
export function suspendedMayAsk(what, body) {
  const d = String(body?.do ?? '');
  if (what === 'parts') return PARTS_READ.has(d) || (d === 'stats' && body.newpin !== true);
  if (what === 'm') return MECHANIC_READ.has(d);
  if (what === 'o') return OWNER_READ.has(d);
  return what === 'owner' && d === 'off';
}
