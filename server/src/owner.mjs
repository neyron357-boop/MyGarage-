import crypto from 'node:crypto';
import { randomCode } from './client.mjs';
import { dayMessage, dubaiDate, dubaiTime, factsOf, gotBefore, gotRecord, invoiceKept, invoicePaper, messagesOf, OWNER_TABLES, ownerFeed, ownerGot, ownerSettled, ownerUngot, wasOf, whatIsNew, wordsOf } from './gen/owner.mjs';
import { keyHash } from './relay.mjs';
import { httpError } from './store.mjs';

/*
 * The owner's money app (v1.109, the manager: «специальное приложение для владельца, связанное только финансы… ссылку открывает в
 * браузере, устанавливает на главный экран как приложение, и туда приходит оповещение по каждой операции… всю историю финансов»).
 *
 * One link, one secret key in it (after «#» — never sent to the site it opens). The page (https://neyron357-boop.github.io/owner/,
 * app/src/owner) finds this server as the customers' pages do (relay.mjs: the address sealed with a key made of the link's own) and
 * asks one address, `POST /api/o {k, v, do, …}`: `k` — the link's key, `v` — this copy of the app (a phone, a browser).
 *
 * What it gets is made HERE from the garage's records, by the app's own rules (gen/owner.mjs — a bundle of app/src/owner/feed.ts):
 * no phone of the manager has to be on, no copy goes stale, each figure is the one he sees in «Учёт». The feed is held in memory:
 * a table written — only that table is read again; the page is told at once (a question that waits, 25 s — the quick tunnel carries
 * no streams, events.mjs).
 *
 * A notification of every operation (app/src/owner/tell.ts — what, when, in which words): what he was told is kept (`owner_told`), so
 * nothing is said twice, a sum put right is said as corrected, one taken back as cancelled; made the day the link is made, nothing
 * from before it is told. Not taken by the push service (no internet) — tried again for two days.
 *
 * v1.168 (the manager: «чтобы владелец мог провести оплату… без меня»): the one thing he writes — a customer paid him straight
 * (`do: 'got'`, `'ungot'`: app/src/owner/pay.ts). Written here, as a device would: the manager's devices take it, his phone says it.
 *
 * Else he reads money and nothing more: no way from this key to the garage's other data, its chats or its writing; the files — only the
 * photos and signatures the feed names; v1.112 — the invoices given to customers, each opened as the paper it is (`do: 'invoice'`). The manager makes the link, sees the phones it is on, turns it off (`/api/owner`).
 */

const PAGE = 'https://neyron357-boop.github.io/owner/';
const LINK = 'owner.link';
const DEVICES = 'owner.devices';
const QUEUE = 'owner.queue';
const DAY = 'owner.day';
const OLD = 'owner.old';
const TOLD = 'owner.told';
/** How what he was told is compared: other rules — told anew without a word, or every operation would be «corrected». */
const TOLD_V = '1';
const KEY = /^[A-Za-z0-9]{20,40}$/;
const COPY = /^[A-Za-z0-9_-]{8,40}$/;
const MODES = new Set(['all', 'day', 'off']);
const MAX_COPIES = 12;
const WAIT = 25_000;
const KEEP = 2 * 86_400_000;
/** The evening's one notification, for whoever wants only that (minutes of the day, Dubai) — the computer was off then: in the morning. */
const EVENING = 22 * 60;
const NOON = 12 * 60;
/** A notification not taken is tried again at the latest after this: the net is back, and he waits. */
const AGAIN = 2 * 60_000;

/** What the copy runs on, as its browser says: «iPhone», «Android»… */
export function phoneName(agent) {
  const a = String(agent || '');
  if (/iPhone/.test(a)) return 'iPhone';
  if (/iPad/.test(a)) return 'iPad';
  if (/Android/.test(a)) return 'Android';
  if (/Windows/.test(a)) return 'Windows';
  if (/Macintosh|Mac OS/.test(a)) return 'Mac';
  return 'Browser';
}

export function createOwner({ store, push, relay, events, log = () => {}, page = PAGE, now = () => Date.now(), wait = WAIT, every = 30_000 }) {
  const read = (k, def) => {
    try {
      const v = store.metaGet(k);
      return v ? JSON.parse(v) : def;
    } catch {
      return def;
    }
  };
  const write = (k, v) => store.metaSet(k, JSON.stringify(v));

  /* ---------- The link and the copies of the app it is on ---------- */

  let link = read(LINK, null);
  let copies = read(DEVICES, {});
  const saveCopies = () => write(DEVICES, copies);
  const live = () => !!link && !link.off;

  const misses = new Map();
  const missesOf = (who) => (misses.get(who) ?? []).filter((x) => x > now() - 600_000);
  /** The link's key, or the question is not answered: a stranger's (30 wrong in ten minutes — no answer at all), one turned off. */
  function check(k, who) {
    if (missesOf(who).length >= 30) throw httpError(429, 'too many tries');
    const key = String(k ?? '');
    const same = !!link && KEY.test(key) && key.length === link.key.length && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(link.key));
    if (same && !link.off) return;
    if (same || (KEY.test(key) && read(OLD, []).includes(keyHash(key)))) throw Object.assign(httpError(410, 'link off'), { body: { ok: false, off: true } });
    misses.set(who, [...missesOf(who), now()]);
    if (misses.size > 5000) misses.delete(misses.keys().next().value);
    throw httpError(404, 'no such link');
  }

  function copyOf(b, agent) {
    const id = String(b.v ?? '');
    if (!COPY.test(id)) throw httpError(400, 'bad copy');
    let c = copies[id];
    let changed = false;
    if (!c) {
      const ids = Object.keys(copies);
      // The one not opened for longest makes room — never the phone that gets the notifications, while there is another.
      const spare = (x) => (copies[x].hidden ? 0 : copies[x].sub ? 2 : 1);
      if (ids.length >= MAX_COPIES) delete copies[ids.sort((x, y) => spare(x) - spare(y) || (copies[x].seenAt ?? 0) - (copies[y].seenAt ?? 0))[0]];
      c = copies[id] = { name: phoneName(agent), app: false, lang: 'en', mode: 'all', at: now(), seenAt: now(), unseen: 0 };
      changed = true;
      log(`owner: opened on a new ${c.name}`);
    }
    const set = (k, v) => {
      if ((v !== undefined || k === 'hidden') && c[k] !== v) {
        c[k] = v;
        changed = true;
      }
    };
    // (taken off the manager's list, opened again: on it again)
    if (b.on && c.hidden) set('hidden', undefined);
    if (c.hidden === undefined) delete c.hidden;
    if (b.app !== undefined) set('app', !!b.app);
    if (b.lang === 'en' || b.lang === 'ru') set('lang', b.lang);
    if (MODES.has(b.mode)) set('mode', b.mode);
    // On his screen now: nothing is unread. (Written down once a minute — he may keep it open.)
    if (b.on) {
      if (c.unseen || now() - (c.seenAt ?? 0) > 60_000) changed = true;
      c.unseen = 0;
      c.seenAt = now();
    }
    if (changed) saveCopies();
    return { id, c };
  }

  /* ---------- The feed, held ready ---------- */

  const tables = new Map();
  const stale = new Set(OWNER_TABLES);
  let feed = null;
  let ver = '';
  let files = new Set();
  let waiting = new Map();
  let told = new Map();
  const waiters = new Set();

  function make() {
    const at = now();
    const today = dubaiDate(new Date(at).toISOString());
    if (feed && !stale.size && feed.head.today === today) return feed;
    for (const t of stale) tables.set(t, t === 'settings' ? store.record('settings', 'main') : store.rowsOf(t, { papers: t === 'media' }));
    stale.clear();
    feed = ownerFeed(Object.fromEntries(tables), new Date(at).toISOString(), (op) => wasOf(told.get(op.k), op));
    files = new Set([
      ...Object.values(feed.ops).flatMap((l) => l.flatMap((o) => [...(o.pics ?? []), ...(o.sign ? [o.sign] : []), ...(o.job?.pic ? [o.job.pic] : [])])),
      ...Object.values(feed.inv).flatMap((l) => l.flatMap((i) => (i.pic ? [i.pic] : []))),
    ]);
    const v = crypto.createHash('sha256').update(JSON.stringify(feed.head)).digest('base64url').slice(0, 16);
    if (v !== ver) {
      ver = v;
      for (const w of [...waiters]) w();
    }
    return feed;
  }

  /** Until the feed is another one than `v`, or the time is up, or the asker is gone. */
  const another = (v, ms, signal) =>
    new Promise((done) => {
      if (ver !== v || signal?.aborted) return done();
      const end = () => {
        clearTimeout(timer);
        waiters.delete(end);
        signal?.removeEventListener('abort', end);
        done();
      };
      const timer = setTimeout(end, ms);
      timer.unref?.();
      waiters.add(end);
      signal?.addEventListener('abort', end);
    });

  /* ---------- What he is told ---------- */

  let looking = null;
  let lookAt = 0;
  /** Looked at in so long — sooner, if it was to be sooner: writes one after another do not put it off. */
  const lookIn = (ms) => {
    const at = Date.now() + ms;
    if (looking && lookAt <= at) return;
    clearTimeout(looking);
    lookAt = at;
    looking = setTimeout(() => {
      looking = null;
      look();
    }, ms);
    looking.unref?.();
  };

  /** Everything there is counts as told, without a word: the day the link is made (or made to work again). */
  function baseline() {
    // (from the start: which tables are read, what was put right — all anew)
    for (const t of OWNER_TABLES) stale.add(t);
    const had = told;
    told = new Map();
    waiting = new Map();
    for (const list of Object.values(make().ops)) for (const op of list) told.set(op.k, { k: op.k, facts: factsOf(op), op, ...(had.get(op.k)?.fixedAt ? { first: had.get(op.k).first, fixedAt: had.get(op.k).fixedAt } : {}) });
    store.toldPut([...told.values()], [], { clear: true });
    store.metaSet(TOLD, TOLD_V);
    // Tonight's evening is the first one: of today, and of what is written down from now on.
    write(DAY, { d: dubaiDate(new Date(now() - 86_400_000).toISOString()), at: new Date(now()).toISOString() });
  }

  function look() {
    if (!live()) return;
    try {
      let f = make();
      const again = ownerSettled(Object.fromEntries(tables), new Date(now()).toISOString());
      if (again.length) {
        events?.changed?.(store.push(null, again, { server: true }), null);
        f = make();
      }
      const { news, next } = whatIsNew(f, told, waiting, now());
      const put = [];
      for (const op of news.fresh) put.push({ k: op.k, facts: factsOf(op), op });
      for (const { op, was } of news.changed) {
        const t = told.get(op.k);
        put.push({ k: op.k, facts: factsOf(op), op, first: t?.first ?? { f: was.f, way: was.way, d: was.d, dir: was.dir, ...(was.count ? { count: was.count } : {}) }, fixedAt: new Date(now()).toISOString() });
      }
      const gone = news.gone.map((o) => o.k);
      if (put.length || gone.length) {
        const subscribed = Object.entries(copies).filter(([, c]) => c.sub && c.mode === 'all');
        for (const [id, c] of subscribed) for (const m of messagesOf(news, f.head, c.lang)) enqueue(id, m);
        for (const t of put) told.set(t.k, t);
        for (const k of gone) told.delete(k);
        store.toldPut(put, gone);
        // What was put right is said on its line too.
        if (news.changed.length) {
          feed = null;
          make();
        }
        log(`owner: told ${news.fresh.length} new, ${news.changed.length} corrected, ${gone.length} cancelled (${subscribed.length} phones)`);
        void pump();
      }
      if (next !== undefined) lookIn(next + 50);
    } catch (e) {
      log(`owner: ${e?.stack || e}`);
    }
  }

  /* ---------- What he writes: a customer paid him straight (v1.168) ---------- */

  /** The words of the manager's phones, as their plan of notifications has them. */
  const managerLang = () => (/[a-z]/i.test((push.plan?.()?.away ?? '').replace('MyGarage', '')) ? 'en' : 'ru');
  const refuse = (x) => {
    throw x.no === 'bad' ? httpError(400, 'bad payment') : Object.assign(httpError(409, x.no), { body: { ok: false, no: x.no, ...(x.due !== undefined ? { due: x.due } : {}) } });
  };
  /** Written down for all the garage's devices; he knows of his own — no notification of it to him; the manager is told. */
  function writeHis(r, off) {
    const prefs = store.record('settings', 'main')?.notify;
    const says = prefs?.news?.ownerPaid !== false;
    const rev = store.push(null, [...r.changes, ...(says ? [{ t: 'news', k: r.news.id, d: r.news }] : [])], { server: true });
    events?.changed?.(rev, null);
    try {
      const op = opOf(r.k);
      waiting.delete(r.k);
      if (op && !off) {
        const t = { k: op.k, facts: factsOf(op), op };
        told.set(op.k, t);
        store.toldPut([t]);
      } else if (off) {
        told.delete(r.k);
        store.toldPut([], [r.k]);
      }
    } catch (e) {
      // (it is written: the rest is only what is said of it)
      log(`owner: ${e?.stack || e}`);
    }
    if (!says || prefs?.on === false) return;
    const url = r.news.orderId ? `#/orders/${r.news.orderId}` : '#/money';
    void Promise.resolve(push.news('', { key: `${r.news.id}${off ? ':off' : ''}`, tag: r.news.id, title: r.news.title, body: r.news.body, url })).catch(() => undefined);
  }
  /** What is written, as his phone shows it: the operation of the feed. */
  const opOf = (k) => Object.values(make().ops).flatMap((l) => l).find((o) => o.k === k);

  let queue = read(QUEUE, []);
  const saveQueue = () => write(QUEUE, queue);
  function enqueue(id, m) {
    const mine = queue.filter((x) => x.id === id);
    // The same operation said again before it went: the newer word alone.
    queue = queue.filter((x) => !(x.id === id && x.m.tag === m.tag));
    if (mine.length > 100) queue.splice(queue.findIndex((x) => x.id === id), 1);
    queue.push({ id, m, at: now(), next: 0, tries: 0 });
    saveQueue();
  }

  /** The notification as an iPhone shows it by itself (Declarative Web Push), and as the page's worker reads it elsewhere (sw.ts). */
  function payload(m, unseen, lang) {
    const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
    const badge = String(Math.min(unseen, 99));
    return {
      web_push: 8030,
      notification: { title: cut(m.title, 140), body: cut(m.body, 400), navigate: `${page}${m.open ? `?open=${encodeURIComponent(m.open)}` : ''}`, tag: m.tag, lang, dir: 'ltr', silent: false, app_badge: badge },
      app_badge: Number(badge),
    };
  }

  let pumping = false;
  /** What waits is sent, each phone's in its order; not taken — again in half a minute, a minute… for two days. */
  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      const held = new Set();
      for (const x of [...queue]) {
        if (!queue.includes(x) || held.has(x.id)) continue;
        const c = copies[x.id];
        const drop = () => (queue = queue.filter((y) => y !== x));
        if (!c?.sub || !live() || now() - x.at > KEEP) {
          drop();
          continue;
        }
        if (x.next > now()) {
          held.add(x.id);
          continue;
        }
        const unseen = (c.unseen ?? 0) + (x.m.test ? 0 : 1);
        const r = await push.deliver(c.sub, payload(x.m, unseen, c.lang), { ttl: KEEP / 1000, topic: x.m.tag });
        if (r.ok) {
          c.unseen = unseen;
          c.pushedAt = now();
          drop();
          // (at once: the computer turned off in the middle would say it again)
          saveQueue();
        } else if (r.gone) {
          delete c.sub;
          queue = queue.filter((y) => y.id !== x.id);
          log(`owner: notifications are off on ${c.name}`);
        } else if (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408) {
          // The service will never take this one.
          log(`owner: a notification not taken: ${r.status} ${r.error ?? ''}`.trim());
          drop();
        } else {
          x.tries++;
          x.next = now() + Math.min(AGAIN, 30_000 * 2 ** (x.tries - 1));
          held.add(x.id);
        }
      }
      saveQueue();
      saveCopies();
    } catch (e) {
      log(`owner: ${e?.stack || e}`);
    } finally {
      pumping = false;
    }
  }

  /** The evening in one notification — for a copy that asked for only that. `at` — the moment it was said last: what is written down after it is said the next time. */
  function evening() {
    const iso = new Date(now()).toISOString();
    const [h, m] = dubaiTime(iso).split(':').map(Number);
    const today = dubaiDate(iso);
    const before = dubaiDate(new Date(now() - 86_400_000).toISOString());
    const last = read(DAY, {});
    const min = h * 60 + m;
    const day = min >= EVENING && last.d !== today ? today : min < NOON && last.d && last.d < before ? before : undefined;
    if (!day) return;
    write(DAY, { d: day, at: iso });
    for (const [id, c] of Object.entries(copies)) {
      const msg = c.sub && c.mode === 'day' ? dayMessage(make(), day, c.lang, last.at) : undefined;
      if (msg) enqueue(id, msg);
    }
  }

  const off = store.onWrite((written) => {
    let mine = false;
    for (const t of OWNER_TABLES) {
      if (written && !written.has(t)) continue;
      stale.add(t);
      mine = true;
    }
    // A moment later: one action of the manager is a few writes. Nobody has the page open — there is no hurry (the whole feed is made anew:
    // a tenth of a second of the garage's server), a notification waits for quiet anyway.
    if (mine && live()) lookIn(waiters.size ? 400 : 5000);
  });

  let timer = null;
  function tick() {
    if (!live()) return;
    try {
      make();
      evening();
    } catch (e) {
      log(`owner: ${e?.stack || e}`);
    }
    void pump();
  }

  function newLink() {
    // (the records that cannot be made into his feed: said to the manager, and no link is left half made)
    for (const t of OWNER_TABLES) stale.add(t);
    make();
    if (link) write(OLD, [...read(OLD, []), keyHash(link.key)].slice(-50));
    link = { key: randomCode(22), at: new Date(now()).toISOString(), off: false };
    write(LINK, link);
    copies = {};
    queue = [];
    saveCopies();
    saveQueue();
    baseline();
    // The page's channel has the address now, not at the next round of six hours.
    relay?.paired?.(link.key);
    log('owner: a link made');
  }

  return {
    /** The page's channel on the relay (of a link turned off, and of the last ones replaced, too: a page there hears that it is, and keeps nothing). */
    relayHash: () => (link ? [keyHash(link.key), ...read(OLD, []).slice(-3)] : []),

    /** What the manager sees: the link, the phones it is on. */
    state: () => ({
      ok: true,
      link: link ? { key: link.key, at: link.at, off: !!link.off } : null,
      page,
      copies: Object.entries(copies)
        .filter(([, c]) => !c.hidden)
        .map(([id, c]) => ({ id, name: c.name, app: !!c.app, push: !!c.sub && c.mode !== 'off', at: new Date(c.at).toISOString(), seenAt: new Date(c.seenAt ?? c.at).toISOString() }))
        .sort((a, b) => b.seenAt.localeCompare(a.seenAt)),
    }),
    manage(b) {
      if (b?.do === 'make') {
        if (!link || b.again) newLink();
      } else if (b?.do === 'off' || b?.do === 'on') {
        if (!link) throw httpError(404, 'no link');
        const on = b.do === 'on';
        if (on === !!link.off) {
          link = { ...link, off: !on };
          write(LINK, link);
          if (on) baseline();
          else for (const w of [...waiters]) w();
          log(`owner: the link is ${on ? 'on again' : 'off'}`);
        }
      } else if (b?.do === 'drop' || b?.do === 'keep') {
        // Off the manager's list (and back): the phone itself goes on as it was — a new link is what cuts one off.
        const c = copies[String(b.id)];
        if (c) {
          if (b.do === 'drop') c.hidden = true;
          else delete c.hidden;
          saveCopies();
        }
      } else throw httpError(400, 'do what?');
      return this.state();
    },

    /** The page's one question. */
    async ask(b, { who = '', agent = '', signal } = {}) {
      if (!b || typeof b !== 'object') throw httpError(400, 'bad question');
      check(b.k, who);
      const { id, c } = copyOf(b, agent);
      switch (b.do) {
        case 'feed': {
          let f = make();
          if (typeof b.ver === 'string' && b.ver === ver) {
            if (b.wait) await another(ver, wait, signal);
            // (turned off meanwhile)
            check(b.k, who);
            f = make();
            if (b.ver === ver) return { ok: true, same: true, ver, me: { mode: c.mode, on: !!c.sub } };
          }
          const have = b.have && typeof b.have === 'object' ? b.have : {};
          const ops = {};
          for (const m of f.head.months) if (have[m.m] !== m.h) ops[m.m] = f.ops[m.m];
          // (a page from before v1.112 does not ask for the invoices)
          let inv;
          if (b.inv && typeof b.inv === 'object') {
            inv = {};
            for (const m of f.head.inv) if (b.inv[m.m] !== m.h) inv[m.m] = f.inv[m.m];
          }
          return { ok: true, ver, head: f.head, ops, ...(inv ? { inv } : {}), push: push.publicKey(), me: { mode: c.mode, on: !!c.sub } };
        }
        // An invoice as the paper the customer was given (v1.112): drawn on his phone from this (app/src/owner/app/paper.tsx).
        case 'invoice': {
          const f = make();
          const i = String(b.id ?? '');
          const all = Object.fromEntries(tables);
          const paper = Object.values(f.inv).some((l) => l.some((x) => x.id === i)) ? invoicePaper(all, i) : undefined;
          if (!paper) throw httpError(404, 'no such invoice');
          // (not paid yet: the very file the customer was given, where the garage has it — as the manager's app opens it)
          const pdf = invoiceKept(all, i, store.pdfsOf(i));
          const file = pdf && store.file(pdf, 'blob');
          if (b.file) {
            if (!file) throw httpError(404, 'no such file');
            return { file };
          }
          return { ok: true, paper: file ? { ...paper, kept: 1 } : paper };
        }
        case 'file': {
          const f = String(b.id ?? '');
          make();
          if (!files.has(f)) throw httpError(404, 'no such file');
          const size = b.size === 'thumb' || b.size === 'card' ? b.size : 'blob';
          // A signature is kept as it was drawn only; a photo's middle size may not be made yet.
          const file = store.file(f, size) ?? (size === 'thumb' ? store.file(f, 'card') : undefined) ?? store.file(f, 'blob') ?? store.file(f, 'card');
          if (!file) throw httpError(404, 'no such file');
          return { file };
        }
        // A customer paid him straight (v1.168): an invoice, or what a customer owes. Asked again with the same `id` — written once.
        case 'got': {
          make();
          const r = Object.fromEntries(tables);
          const before = gotBefore(r, b.id);
          if (before) return { ok: true, op: opOf(before) };
          // Taken back since (by him, by the manager): a request that was long on its way does not bring it again.
          if (['payments', 'incomes'].some((t) => store.known(t, `own-${b.id}`))) refuse({ no: 'gone' });
          const x = ownerGot(r, { id: b.id, inv: b.inv, c: b.c, f: b.f, way: b.way, d: b.d }, new Date(now()).toISOString(), (name) => store.record('counters', name), managerLang());
          if (x.no) refuse(x);
          writeHis(x, false);
          log(`owner: wrote down a payment made to him (${b.way})`);
          return { ok: true, op: opOf(x.k) };
        }
        // His own, taken back. Gone already — as he wanted.
        case 'ungot': {
          make();
          const r = Object.fromEntries(tables);
          const k = String(b.op ?? '');
          if (!gotRecord(r, k) && !opOf(k)) return { ok: true };
          const x = ownerUngot(r, k, new Date(now()).toISOString(), managerLang());
          if (x.no) refuse(x);
          writeHis(x, true);
          log('owner: took back a payment made to him');
          return { ok: true };
        }
        case 'sub': {
          const s = b.sub;
          const { pushService, encrypt } = await import('./push.mjs');
          if (!pushService(s?.endpoint)) throw httpError(400, 'not a push service');
          try {
            encrypt('{}', s);
          } catch {
            throw httpError(400, 'bad subscription');
          }
          const fresh = c.sub?.endpoint !== s.endpoint;
          c.sub = { endpoint: String(s.endpoint), keys: { p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) } };
          // One phone's older copies (the app removed and put back) with the same address: one of them only.
          for (const [other, o] of Object.entries(copies)) if (other !== id && o.sub?.endpoint === c.sub.endpoint) delete o.sub;
          saveCopies();
          if (fresh) log(`owner: notifications are on (${c.name})`);
          // Turned on by his own tap: he sees at once what they look like.
          if (b.hello) {
            const w = wordsOf(c.lang);
            enqueue(id, { title: w.helloTitle, body: w.helloBody, tag: 'hello', test: true });
            void pump();
          }
          return { ok: true, me: { mode: c.mode, on: true } };
        }
        case 'unsub':
          delete c.sub;
          queue = queue.filter((x) => x.id !== id);
          saveCopies();
          saveQueue();
          return { ok: true, me: { mode: c.mode, on: false } };
        case 'set':
          return { ok: true, me: { mode: c.mode, on: !!c.sub } };
        default:
          throw httpError(400, 'do what?');
      }
    },

    start() {
      if (timer) return;
      timer = setInterval(tick, every);
      timer.unref?.();
      if (!live()) return;
      try {
        told = new Map(store.toldAll().map((t) => [t.k, t]));
        // Other rules than what is kept was told by: from now on by the new ones, nothing said again.
        if (store.metaGet(TOLD) !== TOLD_V) baseline();
      } catch (e) {
        // (the owner's app never stops the garage's server)
        log(`owner: ${e?.stack || e}`);
      }
      lookIn(1000);
    },
    stop() {
      off();
      clearInterval(timer);
      clearTimeout(looking);
      looking = null;
      timer = null;
      for (const w of [...waiters]) w();
    },
    /** For the tests: what waits to be said, looked at now. */
    look,
    pump,
    tick,
  };
}
