import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { createApi } from '../api.mjs';
import { createCards } from '../cards.mjs';
import { createClientPages } from '../client.mjs';
import { createEvents } from '../events.mjs';
import { createOwner } from '../owner.mjs';
import { createParts } from '../parts.mjs';
import { createPush } from '../push.mjs';
import { DIRS, httpError, openStore } from '../store.mjs';
import { GARAGE_ID, sha } from './control.mjs';
import { limitedStore, markLeaving } from './mechanic.mjs';
import { suspendedMayAsk } from './policy.mjs';
import { adoptFiles } from './restore.mjs';
import { createTurns } from './turns.mjs';

/*
 * The garages of one server: each in a folder of its own (<DATA_DIR>/garages/<id>), with its own base, files, copies, events and
 * background work — the very modules of the single-garage server (../main.mjs), one set a garage. Nothing of one is reached from
 * another: they only share the process.
 *
 * A garage that does not open, or falls in its background work, is closed and tried again later; the others go on. Whose a fall was is
 * known by the async context its work was started in (`scope`).
 */

const MIN = 60_000;
/** Whose work is being done now (main.mjs asks when something fell). */
export const scope = new AsyncLocalStorage();

const PAGE_ID = /^[A-Za-z0-9_-]{8,64}$/;
/** In a base's own meta: whose it is. */
const OWN_ID = 'garage';
const suspendedError = () => Object.assign(httpError(403, 'the garage is suspended'), { body: { ok: false, code: 'suspended', error: 'the garage is suspended' } });

/** The same request once more, its body read already. */
export const sameRequest = (req, chunks) => Object.assign(Readable.from(chunks), { method: req.method, url: req.url, headers: req.headers, socket: req.socket });

/** The garage's folder by its id — an id of ours, or no folder at all. */
export function garageDir(dataDir, id) {
  if (!GARAGE_ID.test(String(id))) throw httpError(404, 'not found');
  return path.join(dataDir, 'garages', id);
}

export function createGarages({ config, control, log = () => {}, fetchImpl, now = () => Date.now(), retryMs = MIN, openOne }) {
  /** id → { garage } or { error, tries, again }. */
  const rooms = new Map();
  const root = path.join(config.dataDir, 'garages');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  let closed = false;
  /** The heavy work nobody waits for (the owners' money pages made anew): one garage at a time, with a breath after each. */
  const turns = createTurns();

  /** The server's log has no person's words: a device's name, a long number (a phone in a chat's id) are taken out. */
  const logOf = (id, names = () => []) => (msg) => {
    let s = String(msg);
    for (const n of names()) if (n.length > 1) s = s.replaceAll(n, 'device');
    log(`[${id.slice(0, 9)}] ${s.replace(/\d{7,}/g, '#')}`);
  };

  /**
   * What the control base and the garage's own say of each other, put together at every opening: a device that is not known there is cut
   * off here (the server fell between the two), a link that is here is known there (the control base came back from a copy). A base that
   * goes less far than it once did is an older copy of itself: its numbers go on past those its devices have, its later files are found.
   */
  function agree(id, store, dir, say) {
    const known = new Set(control.devicesOf(id).map((d) => d.id));
    for (const d of store.devices()) if (!d.revoked && !known.has(d.id)) store.revoke(d.id);
    const db = new DatabaseSync(path.join(dir, DIRS.service, 'garage.db'), { readOnly: true });
    let links;
    let at;
    try {
      at = Number(db.prepare('SELECT COALESCE(MAX(rev), 0) AS r FROM records').get().r);
      links = [...db.prepare('SELECT id FROM client_pages').all().map((r) => ['c', sha(r.id)]), ...db.prepare('SELECT hash FROM part_links').all().map((r) => ['m', r.hash])];
    } finally {
      db.close();
    }
    let others = 0;
    control.tx(() => {
      for (const [kind, hash] of links) if (!control.claimLink(kind, hash, id)) others++;
    });
    if (others) say(`${others} links are another garage's`);
    let r = control.revision(id);
    if (at < r.seen) {
      r = control.wentBack(id, at);
      say(`its base is an older copy of itself: what came after it is not here; ${adoptFiles(dir)} files found again`);
    }
    store.raiseRev(r.floor);
    return r;
  }

  /** How far each base went, written down in the control base (`agree` tells by it a base brought back from a copy). */
  const noted = new Map();
  function noteRevisions(ids = [...rooms.keys()]) {
    const list = [];
    for (const id of ids) {
      const g = rooms.get(id)?.garage;
      const rev = g?.store?.lastRev();
      // (none written past the gap yet: what it is raised to is not how far it went)
      if (g && rev > g.floor && rev !== noted.get(id)) list.push([id, rev]);
    }
    if (!list.length) return;
    try {
      control.sawRevisions(list);
      for (const [id, rev] of list) noted.set(id, rev);
    } catch (e) {
      log(`how far the bases went is not written down: ${e.message}`);
    }
  }

  /**
   * The store as a request reaches it: a key opens it only to the device the front has let in (`scope`), a garage suspended takes nothing
   * — a request begun before it was too —, and `epoch` is told: another number — the base was brought back from a copy.
   */
  function facingStore(store, suspended, epoch) {
    const own = (d) => (d && d.id === scope.getStore()?.device ? d : undefined);
    const writes = (fn) => (...a) => {
      if (suspended()) throw suspendedError();
      return fn(...a);
    };
    return {
      ...store,
      epoch,
      deviceOf: (token) => own(store.deviceOf(token)),
      mediaDevice: (...a) => own(store.mediaDevice(...a)),
      pull: (...a) => ({ ...store.pull(...a), epoch }),
      counts: () => ({ ...store.counts(), epoch }),
      push: writes(store.push),
      replace: writes(store.replace),
      reserveNumbers: writes(store.reserveNumbers),
      claim: writes(store.claim),
      claimRelease: writes(store.claimRelease),
      keepFile(id, variant, type, tmp, ...a) {
        if (suspended()) {
          fs.rmSync(tmp, { force: true });
          throw suspendedError();
        }
        return store.keepFile(id, variant, type, tmp, ...a);
      },
    };
  }

  function make(id) {
    const dir = garageDir(config.dataDir, id);
    // A garage that had a base and has none, nor a copy of it (its disk is not there, the file is empty): never begun anew as an empty one.
    const had = control.wasOpened(id);
    const sized = (d, re) => fs.existsSync(d) && fs.readdirSync(d).some((f) => re.test(f) && fs.statSync(path.join(d, f)).size > 0);
    if (had && ![[path.join(dir, DIRS.service), /^garage\.db$/], [dir, /^garage(?:-прежняя)?\.db$/], [path.join(dir, DIRS.backups), /^garage-\d{4}-\d{2}-\d{2}\.db$/]].some((x) => sized(...x))) throw new Error('its base is not here');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    let store;
    const say = logOf(id, () => {
      try {
        return store ? store.devices().map((d) => String(d.name ?? '')) : [];
      } catch {
        return [];
      }
    });
    store = openStore(dir, { keepBackups: config.keepBackups, log: say });
    // Its own id in it: another garage's base, or one just begun in the place of the lost one, is not taken for this one's.
    const whose = store.metaGet(OWN_ID);
    if (whose !== id && (whose || (had && !store.devices().length))) {
      store.close();
      throw new Error(whose ? 'the base is another garage’s' : 'its base is not here');
    }
    if (!whose) store.metaSet(OWN_ID, id);
    store = markLeaving(store);
    const stops = [];
    const stop = () => {
      for (const fn of stops.splice(0).reverse()) {
        try {
          fn();
        } catch (e) {
          say(`stopping: ${e.message}`);
        }
      }
    };
    stops.push(() => store.close());
    try {
      const { floor, epoch } = agree(id, store, dir, say);
      const events = createEvents();
      stops.push(() => events.closeAll());
      const cards = createCards({ store, dataDir: dir, log: say });
      const push = createPush({ store, log: say, contact: config.pushContact, ...(fetchImpl ? { fetchImpl } : {}) });
      stops.push(() => push.stop());
      const pages = createClientPages({ store, log: say, events, news: (body) => push.news('', body) });
      const money = createOwner({ store, push, log: say, page: config.ownerPage, lazy: true, turn: (fn) => turns.add(() => scope.run({ garage: id }, fn)) });
      stops.push(() => money.stop());
      const parts = createParts({ store, push, events, cards, clientPages: pages, log: say });
      stops.push(() => parts.stop());

      const suspended = () => control.garage(id)?.state !== 'active';
      // The links of this garage are written down in the control base as they are made: by them alone a page finds its garage.
      const clientPages = {
        ...pages,
        // (no AI here: the page offers no assistant that would only refuse)
        page: (...a) => ({ ...pages.page(...a), ai: false }),
        put(body) {
          const page = body?.id;
          if (typeof page === 'string' && PAGE_ID.test(page) && !control.claimLink('c', sha(page), id)) throw httpError(409, 'this link is taken');
          return pages.put(body);
        },
      };
      const ownLink = (r) => {
        if (r.link?.key) control.claimLink('o', sha(r.link.key), id);
        return r;
      };
      ownLink(money.state());
      const owner = {
        state: () => money.state(),
        ask: (...a) => money.ask(...a),
        manage(b) {
          if (suspended() && !suspendedMayAsk('owner', b)) throw suspendedError();
          return ownLink(money.manage(b));
        },
      };
      const mechanics = {
        mechanic: (...a) => parts.mechanic(...a),
        async device(b, dev) {
          if (suspended() && !suspendedMayAsk('parts', b)) throw suspendedError();
          const r = await parts.device(b, dev);
          if (r?.link?.key) control.claimLink('m', sha(r.link.key), id);
          return r;
        },
      };
      // A device is paired by the front alone (api.mjs): the codes are the control base's.
      const pairing = {
        take() {
          throw httpError(404, 'not found');
        },
      };
      const common = { config, pairing, log: say, events, hideErrors: true };
      const facing = facingStore(store, suspended, epoch);
      const full = createApi({ ...common, store: facing, cards, push, clientPages, owner, mechanics });
      /** A mechanic's API — over the limited view, one a person: what he adds is signed as his. */
      const views = new Map();
      /** What a device asks right now: cut off in the middle of it too. */
      const asking = new Map();
      const limited = (user) => {
        let v = views.get(user);
        if (!v) {
          const mine = limitedStore(facing, user);
          v = { store: mine, api: createApi({ ...common, store: mine }) };
          views.set(user, v);
        }
        return v;
      };

      control.setOpened(id);
      push.start();
      money.start();
      parts.start();
      cards.later(3000);

      return {
        id,
        store,
        floor,
        events,
        push,
        /** The store and the API of a role's devices. */
        viewOf: (role, user) => (role === 'mechanic' ? limited(user) : { store: facing, api: full }),
        /** The pages opened by a link alone. */
        open: full,
        /** `read` — its body, taken first (`{ chunks, done }`, bodies.mjs): a device cut off meanwhile is broken off in it. */
        async answer({ role, user, device }, req, res, read) {
          const mine = asking.get(device) ?? new Set();
          const one = { req, res };
          asking.set(device, mine.add(one));
          let body;
          try {
            body = await read?.();
            if (body && !mine.has(one)) throw Object.assign(httpError(401, 'not paired'), { body: { ok: false, code: 'not_signed_in', error: 'not paired' } });
            await this.viewOf(role, user).api(body ? sameRequest(req, body.chunks) : req, res);
          } finally {
            body?.done();
            // (a stream goes on after its handler: till its connection ends)
            const end = () => {
              mine.delete(one);
              if (!mine.size && asking.get(device) === mine) asking.delete(device);
            };
            if (res.writableFinished || res.destroyed) end();
            else res.once('close', end);
          }
        },
        /** A device cut off: its streams and asks end now, its key and its pictures' key open nothing, no notification comes to it. */
        cut(device) {
          store.revoke(device);
          push.unsubscribe(device);
          // (an ask that waits is answered with nothing, a stream is ended; what is still being sent or taken is broken off)
          events.drop(device);
          const open = asking.get(device);
          for (const { req, res } of open ?? []) if (!res.writableEnded) req.destroy();
          open?.clear();
          asking.delete(device);
        },
        /** What listens now is answered and let go. */
        hush() {
          events.closeAll();
          money.hush();
        },
        backup: () => store.backup(),
        stop,
      };
    } catch (e) {
      stop();
      throw e;
    }
  }

  const unavailable = () => Object.assign(httpError(503, 'the garage is not available now'), { body: { ok: false, code: 'unavailable', error: 'the garage is not available now' } });

  function failed(id, e) {
    const was = rooms.get(id);
    const tries = (was?.tries ?? 0) + 1;
    rooms.set(id, { error: true, tries, again: now() + Math.min(30 * MIN, retryMs * 2 ** Math.min(tries - 1, 6)) });
    logOf(id)(`not available: ${e?.message || e}`);
  }

  /** The garage, opened if it is not yet; 503 — it does not open now. */
  function get(id) {
    const r = rooms.get(id);
    if (r?.garage) return r.garage;
    if (closed || (r?.error && r.again > now()) || !GARAGE_ID.test(String(id)) || !control.garage(id)) throw unavailable();
    try {
      const garage = scope.run({ garage: id }, () => (openOne ?? make)(id, make));
      rooms.set(id, { garage, tries: r?.tries ?? 0, since: now() });
      return garage;
    } catch (e) {
      failed(id, e);
      throw unavailable();
    }
  }

  /** Its background work fell: closed, and opened anew after a while. */
  function fell(id, e) {
    const r = rooms.get(id);
    if (!r?.garage) return;
    // (an hour without a fall — the count begins again)
    if (now() - r.since > 60 * MIN) r.tries = 0;
    noteRevisions([id]);
    failed(id, e);
    r.garage.stop();
  }

  /** Every garage opened, one after another with a breath between: what is asked meanwhile is answered. */
  async function openAll() {
    for (const g of control.garages()) {
      if (closed) return;
      const r = rooms.get(g.id);
      if (r?.garage || (r?.error && r.again > now())) continue;
      try {
        get(g.id);
      } catch {
        // said in the log, tried again
      }
      await new Promise((done) => setImmediate(done));
    }
  }

  /* ---------- The day's copies, one garage at a time ---------- */

  const copied = new Map();
  /** One step: the control base first, then the next garage without today's copy. False — all are copied. */
  function backupNext() {
    const day = new Date(now()).toLocaleDateString('sv');
    const due = (key) => {
      const c = copied.get(key);
      return c?.day !== day && !(c?.again > now());
    };
    const one = (key, fn) => {
      try {
        if (scope.run({ garage: key }, fn)) log(`${key === 'control' ? 'the control base' : `[${key.slice(0, 9)}] the base`} copied`);
        copied.set(key, { day });
      } catch (e) {
        copied.set(key, { again: now() + 60 * MIN });
        log(`backup of ${key.slice(0, 9)} failed: ${e.message}`);
      }
      return true;
    };
    noteRevisions();
    if (due('control')) return one('control', () => control.backup(config.keepBackups));
    for (const [id, r] of rooms) if (r.garage && due(id)) return one(id, () => r.garage.backup());
    return false;
  }

  const timers = [];
  return {
    get,
    /** Already open (for what is not worth opening one for). */
    peek: (id) => rooms.get(id)?.garage,
    openAll,
    backupNext,
    fell,
    start() {
      const again = setInterval(() => void openAll().catch((e) => log(`garages: ${e.message}`)), retryMs);
      const copy = setInterval(backupNext, config.backupGapMs);
      const note = setInterval(() => noteRevisions(), 5000);
      for (const t of [again, copy, note]) t.unref();
      timers.push(again, copy, note);
    },
    /** What listens now is let go (before the connections are waited for). */
    hush() {
      closed = true;
      for (const t of timers.splice(0)) clearInterval(t);
      for (const r of rooms.values()) r.garage?.hush();
    },
    closeAll() {
      this.hush();
      turns.stop();
      noteRevisions();
      for (const r of rooms.values()) r.garage?.stop();
      rooms.clear();
    },
  };
}
