import { VERSION } from '../config.mjs';
import { createAccounts, refuse } from './accounts.mjs';
import { createBodies } from './bodies.mjs';
import { API } from './config.mjs';
import { addressOf, createLimiter } from './limits.mjs';
import { mayCall, routeOf, suspendedMayAsk, suspendedMayCall } from './policy.mjs';
import { sameRequest, scope } from './garages.mjs';

/*
 * The front of the commercial server: whose a request is, and may he — then the garage's own handler (../api.mjs) answers it.
 *
 * The garage is found by the credential alone: a device's key, a device's id and its pictures' key in a file's address, a link's key.
 * No header, name or id a client sends says which garage it is; a credential not known is answered the same whatever there is.
 *
 *   /api/health, /api/ready          — the process is up; it takes work
 *   /api/account/…                   — people, garages, devices (accounts.mjs)
 *   POST /api/pair                   — a device by a one-time code (the app's own way in)
 *   /api/c/:id…, /api/o, /api/m      — the customers', the owner's, the mechanics' pages, by their links
 *   everything else of ../api.mjs    — by a device's key, by its role (policy.mjs)
 *
 * There is no AI, WhatsApp, tunnel or relay here: their addresses answer 503 or 404, all the rest works without them.
 */

const VIA = '/api/via';
const SYNC = 2;
const KB = 1024;
const MB = 1024 * KB;
/** The pages' questions: a mechanic's photos come in his. */
const LINK_BODY = { o: 64 * KB, m: 13 * MB };
/** What a signed-in device sends at once (the app sends 1.5 MB at a time, or one record): a mechanic's device — far less. */
const BIG = new Set(['/api/sync/push', '/api/sync/replace']);
const bodyMax = (role, path) => (path === '/api/diagnostics/batch' ? 8 * MB : BIG.has(path) && role !== 'mechanic' ? 32 * MB : 4 * MB);
/** The link's key where the page itself puts it: first in the body (app/src/mechanic/net.ts). */
const LINK_KEY = /^\s*\{\s*"k"\s*:\s*"([\w-]{8,64})"/;

export function createCloudApi({ config, control, garages, log = () => {}, now = () => Date.now(), limits = {}, accounts = createAccounts({ config, control, garages, log, now, limits }), ready = () => true, bodies = createBodies({ refuse }) }) {
  /** Links tried that are nobody's: one after another from one address — not answered for a while. */
  const misses = createLimiter({ now, max: 30, windowMs: 10 * 60_000, ...limits.links });

  function send(res, status, body, headers = {}) {
    if (res.headersSent || res.destroyed) return res.destroy();
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  }

  /** A stranger's small body, counted by his address. */
  async function bodyOf(req, max, who) {
    const { chunks, done } = await bodies.read(req, { max, head: ['account', who] });
    done();
    return Buffer.concat(chunks);
  }
  function jsonOf(buf) {
    let v;
    try {
      v = JSON.parse(buf.toString('utf8') || '{}');
    } catch {
      throw refuse(400, 'bad_json', 'bad json');
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw refuse(400, 'bad_json', 'bad json');
    return v;
  }
  const inGarage = (garage, fn, device) => scope.run({ garage, device }, fn);

  function corsOf(req, res) {
    const origin = req.headers.origin;
    if (!origin || !config.origins.includes(origin)) return false;
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Size, X-Sync, X-Path');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '7200');
    res.setHeader('Access-Control-Expose-Headers', 'X-Via-Ok');
    res.setHeader('Vary', 'Origin');
    return true;
  }

  const tokenOf = (req) => /^Bearer\s+([\w-]{20,200})$/i.exec(String(req.headers.authorization ?? ''))?.[1];
  const stranger = () => refuse(401, 'not_signed_in', 'not paired');
  const suspended = () => refuse(403, 'suspended', 'the garage is suspended');

  /* ---------- The pages opened by a link alone ---------- */

  const NO_LINK = { c: { ok: false, error: 'no such page' }, o: { ok: false, error: 'no such link' }, m: { ok: false, code: 'no_link' } };

  async function linked(req, res, kind, route, who) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '7200' });
      return res.end();
    }
    const wait = misses.wait(who);
    if (wait) return send(res, 429, { ok: false, code: 'too_many', error: 'too many tries', wait });
    const linkOf = (key) => (typeof key === 'string' && key.length <= 64 ? control.byLink(kind, key) : undefined);
    const noLink = () => {
      misses.hit(who);
      return send(res, 404, NO_LINK[kind]);
    };
    const ask = (link, body, pass) => {
      if (link.state !== 'active' && !(kind === 'c' ? req.method !== 'POST' : suspendedMayAsk(kind, body))) throw suspended();
      const garage = garages.get(link.garage);
      return inGarage(link.garage, () => garage.open(pass, res));
    };
    if (kind === 'c') {
      const link = linkOf(route.parts[2]);
      if (!link) return noLink();
      // (a question or a rating: a few lines — read whole first, as everything of a stranger's)
      const pass = req.method === 'POST' ? sameRequest(req, [await bodyOf(req, 32 * KB, who)]) : req;
      return ask(linkOf(route.parts[2]) ?? link, undefined, pass);
    }
    if (req.method !== 'POST') return send(res, 404, { ok: false, error: 'not found' });
    // More than a few words is taken only of a link that is somebody's: its key stands first.
    const admit = (head) => {
      const link = linkOf(LINK_KEY.exec(head.toString('latin1', 0, 200))?.[1]);
      if (link) return [['photos', link.garage]];
      misses.hit(who);
      throw Object.assign(new Error('no such link'), { status: 404, body: NO_LINK[kind] });
    };
    const { chunks, done } = await bodies.read(req, { max: LINK_BODY[kind], head: [kind, who], admit });
    try {
      const body = jsonOf(Buffer.concat(chunks));
      const link = linkOf(body.k);
      return link ? await ask(link, body, sameRequest(req, chunks)) : noLink();
    } finally {
      done();
    }
  }

  /* ---------- People ---------- */

  async function account(req, res, route, who) {
    const action = route.parts.slice(2).join('/');
    const opening = Object.hasOwn(accounts.open, action) ? accounts.open[action] : undefined;
    if (opening) {
      if (req.method !== 'POST') throw refuse(404, 'not_found', 'not found');
      return send(res, 200, { ok: true, api: API, ...(await opening(jsonOf(await bodyOf(req, 16 * KB, who)), { who })) });
    }
    // Asked before the body is read, and again after it: it may come for minutes, and he be let go meanwhile.
    const known = () => {
      const cred = control.byToken(tokenOf(req));
      if (!cred) throw stranger();
      return cred;
    };
    known();
    const mine = Object.hasOwn(accounts.mine, action) ? accounts.mine[action] : undefined;
    if (!mine || req.method !== (mine.method ?? 'POST')) throw refuse(404, 'not_found', 'not found');
    const b = req.method === 'POST' ? jsonOf(await bodyOf(req, 16 * KB, who)) : {};
    const cred = known();
    if (mine.writes && cred.state !== 'active') throw suspended();
    let name = '';
    try {
      name = garages.get(cred.garage).store.deviceOf(tokenOf(req))?.name ?? '';
    } catch {
      // (the garage does not open now: its people are let go and sign out all the same)
    }
    return send(res, 200, { ok: true, api: API, ...(await mine.run(b, { user: cred.user, garage: cred.garage, role: cred.role, device: { id: cred.device, name } }, { who, still: known })) });
  }

  /* ---------- Everything ---------- */

  async function front(req, res) {
    const who = addressOf(req, config.trustProxy);
    // What is said of the address further on is this server's word alone.
    for (const h of ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded']) delete req.headers[h];
    req.headers['cf-connecting-ip'] = who;

    const at = routeOf(req.url);
    // The app asks it before it shows its ways in: what this server is, whether a garage can be made here.
    const health = (r) => r?.path === '/api/health' && (req.method === 'GET' || req.method === 'HEAD');
    const well = () => send(res, 200, { ok: true, app: 'mygarage-server', version: VERSION, api: API, kind: 'cloud', signup: config.signup === 'open' });
    if (health(at)) {
      corsOf(req, res);
      return well();
    }
    if (at?.path === '/api/ready' && (req.method === 'GET' || req.method === 'HEAD')) {
      const ok = ready();
      return send(res, ok ? 200 : 503, { ok, api: API });
    }
    const kind = at && { '/api/o': 'o', '/api/m': 'm' }[at.path];
    if (kind) return linked(req, res, kind, at, who);
    if (at?.parts[1] === 'c' && at.parts.length >= 3) return linked(req, res, 'c', at, who);

    const allowed = corsOf(req, res);
    res.setHeader('X-Via-Ok', '1');
    if (req.method === 'OPTIONS') {
      res.writeHead(allowed ? 204 : 403);
      return res.end();
    }
    let route = at;
    if (at?.path === VIA) {
      route = routeOf(req.headers['x-path']);
      // (never this address again, nor a page's)
      if (!route || route.path === VIA || route.parts[1] === 'c' || route.path === '/api/o' || route.path === '/api/m') throw refuse(400, 'bad_path', 'bad X-Path');
    }
    if (!route) throw refuse(404, 'not_found', 'not found');
    if (health(route)) return well();

    if (route.parts[1] === 'account') return account(req, res, route, who);
    if (route.path === '/api/pair') {
      if (req.method !== 'POST') throw refuse(404, 'not_found', 'not found');
      if (!(Number(req.headers['x-sync']) >= SYNC)) throw refuse(426, 'update', 'Обновите приложение: закройте его и откройте снова');
      return send(res, 200, accounts.pair(jsonOf(await bodyOf(req, 4 * KB, who)), { who }));
    }

    // Whose: a picture's own address carries the device and its pictures' key (read by the garage itself); all the rest — the key.
    const byAddress = route.parts[1] === 'media' && route.query.has('k') && (req.method === 'GET' || req.method === 'HEAD');
    const cred = byAddress ? control.byDevice(route.query.get('d')) : control.byToken(tokenOf(req));
    if (!cred) throw stranger();
    if (!mayCall(cred.role, req.method, route)) throw refuse(403, 'forbidden', 'not for this role');
    if (cred.state !== 'active' && !suspendedMayCall(req.method, route)) throw suspended();
    if (route.path === '/api/forget' && req.method === 'POST') {
      accounts.cutDevice(cred.garage, cred.device);
      return send(res, 200, { ok: true });
    }
    const garage = garages.get(cred.garage);
    // (the device of an address is only said there: it is let in by its key, before anything is decided by its role)
    if (byAddress && garage.store.mediaDevice(cred.device, route.query.get('k'))?.id !== cred.device) throw stranger();
    const read = req.method === 'POST' ? () => bodyOfDevice(req, route.path, cred) : undefined;
    return inGarage(cred.garage, () => garage.answer(cred, req, res, read), cred.device);
  }

  /** What a device sends, counted by the device and by its garage. */
  async function bodyOfDevice(req, path, { role, garage, device }) {
    const body = await bodies.read(req, {
      max: bodyMax(role, path),
      admit: () => [
        ['data', garage],
        [role === 'mechanic' ? 'mechanic' : 'device', device],
      ],
    });
    // (every question of the API is an object)
    const first = body.chunks.find((c) => /\S/.test(c.toString('latin1', 0, 64)));
    if (first && !/^\s*\{/.test(first.toString('latin1', 0, 64))) {
      body.done();
      throw refuse(400, 'bad_json', 'bad json');
    }
    return body;
  }

  return async function api(req, res) {
    try {
      await front(req, res);
    } catch (e) {
      // (the one who asked is gone, or was cut off in the middle of his body)
      if (e.code === 'ECONNRESET' || e.code === 'ERR_STREAM_PREMATURE_CLOSE') return res.destroy();
      const status = e.status || 500;
      if (status >= 500 && status !== 503) log(`error ${req.method} ${String(req.url).split('?')[0].replace(/\/c\/[^/]+/, '/c/…')}: ${e.stack || e.message}`);
      const body = e.body ?? { ok: false, api: API, code: status >= 500 ? 'error' : 'bad_request', error: status >= 500 ? 'error' : e.message };
      send(res, status, body, body.wait ? { 'Retry-After': String(body.wait) } : {});
    }
  };
}
