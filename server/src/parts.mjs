import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { randomCode } from './client.mjs';
import {
  applyEvent,
  buyStops,
  carOfJob,
  causesOf,
  decideAdd,
  decideLine,
  decideManager,
  decideMechanic,
  foldPart,
  hintsFor,
  lastGot,
  lastOrder,
  gotPn,
  mechanicsOf,
  missingOf,
  nameWith,
  oemSeal,
  openNeeds,
  PART_LANGS,
  PartError,
  seeLine,
  partWord,
  specMark,
  STATEMENT,
  statsOf,
  statusOf,
  untouched,
  validConf,
  vinSeal,
  wordsOf,
} from './gen/parts.mjs';
import { DIRS, httpError } from './store.mjs';

/*
 * Mechanic parts confirmation (v1.133). The mechanic and the manager agree on which part it is before it is bought; what was said, by
 * whom and when stays as it was said. Everything that decides is here, on the garage's computer — the app and the mechanic's page only ask:
 *
 *  - the truth is the journal (partsStore.mjs `part_events`): it grows and is never changed. What a part is now is counted from it by the
 *    app's own rules (app/src/domain/parts, bundled as gen/parts.mjs); the devices hold a copy to read (`partChecks`), a table they
 *    cannot write;
 *  - the job's lines are watched (`look`): another name, place, quantity, number or car — a new version, the old «yes» no longer its own;
 *    another price or seller — nothing;
 *  - a mechanic comes by a link (`/api/m`, the key in the question's body): one job (or his own jobs), one person, a time it ends, and a
 *    PIN of his own that no device of the garage is ever told. He is shown a list made field by field (`partView`) — no price, no
 *    seller, no customer, nobody else's work;
 *  - an order to a shop through this server's WhatsApp is held against the same rules (`mayOrder`, waOutbox.mjs).
 *
 * Nothing here sends a WhatsApp message by itself.
 */

const LINK_KEY = /^[A-Za-z0-9]{16}$/;
const OP = /^[A-Za-z0-9_-]{8,64}$/;
const PART = /^[A-Za-z0-9_-]{6,80}$/;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SESSION = 30 * DAY;
const PIN_FREE = 5;
const PIN_MOST = 12;
const WATCHED = new Set(['items', 'orders', 'vehicles', 'supplierReturns']);
const TABLE = 'partChecks';
const PICTURE = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const cut = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, n);
const line = (s, n) => cut(s, n * 2).replace(/\s+/g, ' ').slice(0, n);

/** What the bytes are, whatever they are called. */
export function kindOfBytes(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return { kind: 'photo', type: PICTURE.jpg };
  if (b.length > 8 && b.toString('latin1', 1, 4) === 'PNG') return { kind: 'photo', type: PICTURE.png };
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { kind: 'photo', type: PICTURE.webp };
  if (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3) return { kind: 'audio', type: 'audio/webm' };
  if (b.length > 12 && b.toString('latin1', 4, 8) === 'ftyp') return { kind: 'audio', type: 'audio/mp4' };
  if (b.length > 4 && b.toString('latin1', 0, 4) === 'OggS') return { kind: 'audio', type: 'audio/ogg' };
  return undefined;
}

/** A phone's kind, for the record of who said «yes» (never its address). */
export function phoneKind(agent) {
  const a = String(agent ?? '');
  if (/iPhone|iPad/.test(a)) return 'iPhone';
  if (/Android/.test(a)) return 'Android';
  if (/Windows/.test(a)) return 'Windows';
  if (/Macintosh/.test(a)) return 'Mac';
  return 'phone';
}

export function createParts({ store, ai, push, events, cards, clientPages, log = () => {}, now = () => Date.now(), lookMs = 250, aiMs = 4000, tellMs = 20_000 }) {
  const P = store.parts;
  const iso = () => new Date(now()).toISOString();
  let started = false;

  /* ---------- What a part is now ---------- */

  const cache = new Map();
  function partOf(id) {
    if (!id) return undefined;
    const hit = cache.get(id);
    if (hit) return hit;
    const p = foldPart(P.events(id));
    if (p) keep(p);
    return p;
  }
  function keep(p) {
    cache.delete(p.id);
    cache.set(p.id, p);
    if (cache.size > 600) cache.delete(cache.keys().next().value);
  }

  /**
   * Everything written goes through here: one step of the base — the events, what they were asked by (`op`: the same command sent twice
   * is done once), and only then the copies for the devices.
   */
  function act(op, fn) {
    if (op) {
      const had = P.done(op);
      if (had !== undefined) return had;
    }
    const over = new Map();
    const jobs = new Set();
    const at = iso();
    const result = P.tx(() => {
      const box = {
        at,
        part: (id) => over.get(id) ?? partOf(id),
        /** The drafts of a decision, written as events of this part. */
        write(id, job, drafts, who) {
          let p = box.part(id);
          for (const x of drafts) {
            const [e] = P.append([{ part: id, job, ver: x.ver, t: x.t, who, d: x.d }], at);
            p = applyEvent(p, e);
            const media = x.d.media ?? [];
            for (const m of media) if (!P.file(m)) P.fileAdd(m, id, job, who.id ?? who.name, x.d.evidence ?? 'old', at, store.file(m, 'blob')?.sha256 ?? null);
            for (const m of media) P.fileFor(id, m);
          }
          if (p && drafts.length) {
            over.set(id, p);
            P.index(id, job, wordsOf(p.spec.name).what.join(' '), p.spec.car.id, at);
          }
          return p;
        },
        /** An event of the job itself: a link, a PIN. */
        job(job, t, d, who) {
          P.append([{ part: '', job, ver: 0, t, who, d }], at);
          jobs.add(job);
        },
      };
      const r = fn(box);
      if (op) P.keep(op, now(), r);
      return r;
    });
    for (const p of over.values()) keep(p);
    if (over.size || jobs.size) mirror([...over.keys()], [...jobs].filter(Boolean));
    return result;
  }

  /** The devices' copy: a part with its whole story (what a dispute needs is at hand without a connection), a job's links. */
  const copyOf = (p) => ({ ...p, events: p.events.map(({ prev: _p, hash: _h, ...e }) => e) });
  const jobCopy = (job) => ({
    id: `job:${job}`,
    orderId: job,
    links: P.linksOf(job).map((l) => ({ id: l.id, to: l.employee, at: l.at, by: l.by, until: new Date(Number(l.until)).toISOString(), off: !!l.off, ...(l.opened ? { opened: l.opened } : {}) })),
    log: P.jobEvents(job).map(({ prev: _p, hash: _h, ...e }) => e),
  });
  function mirror(parts, jobs = []) {
    const changes = [...parts.map((id) => ({ t: TABLE, k: id, d: copyOf(partOf(id)) })), ...jobs.map((j) => ({ t: TABLE, k: `job:${j}`, d: jobCopy(j) }))];
    if (!changes.length || !started) return;
    const rev = store.push(null, changes, { server: true });
    events?.changed?.(rev, null);
  }

  /* ---------- The job's lines ---------- */

  const carOf = (order) => (order?.vehicleId ? carOfJob(order.vehicleId, store.record('vehicles', order.vehicleId)) : {});
  const seenOf = (item, order, back) => seeLine(order ? item : undefined, carOf(order), item?.supplierId ? store.record('suppliers', item.supplierId)?.name : '', back);
  const BOUGHT = new Set(['ordered', 'in_transit', 'received', 'installed', 'returned']);

  /** Whose hand it was: the garage's only manager by name, with the device — or the device alone. */
  function managerBy(device) {
    const staff = store.rowsOf('employees').filter((e) => e.active !== false && /manager/.test(String(e.role ?? '')));
    const via = line(typeof device === 'string' ? store.devices().find((d) => d.id === device)?.name : device?.name, 60) || 'MyGarage';
    if (staff.length === 1) return { kind: 'manager', id: staff[0].id, name: line(staff[0].name, 60), role: 'Manager', via };
    return { kind: 'manager', name: via, role: 'Manager', via };
  }
  const mechanicBy = (e, agent) => ({ kind: 'mechanic', id: e.id, name: line(e.name, 60), role: roleOf(e.role), via: phoneKind(agent) });
  const roleOf = (code) => {
    const own = (store.record('settings', 'main')?.positions ?? []).find?.((p) => p.code === code);
    return line(own?.nameEn || String(code ?? 'mechanic').replace(/_/g, ' '), 40).replace(/^./, (c) => c.toUpperCase());
  };

  /** One line of a job held against its part. `ask` — a part from before, taken in because someone asks of it now. */
  function lookAt(box, id, who, { ask = false, back } = {}) {
    const p = box.part(id);
    const item = store.record('items', id);
    if (!p) {
      if (!item || item.kind !== 'part' || typeof item.orderId !== 'string') return undefined;
      const order = store.record('orders', item.orderId);
      // Written before the journal began and come only now (a phone with no connection, a line put back): from before it too.
      if (!P.old(id) && item.createdAt && item.createdAt < String(store.metaGet('parts.since') ?? '')) P.markOld(id);
      const old = P.old(id);
      // From before the confirmations, carried over, typed in after the fact, or put on a finished job: not taken in by itself.
      if (!order || (old && !ask)) return undefined;
      if (!ask && (order.imported || order.backdated || order.closedAt)) {
        P.markOld(id);
        return undefined;
      }
      const drafts = decideLine(undefined, { ...seenOf(item, order), legacy: old || !!order.imported || !!order.backdated }, who);
      return drafts.length ? box.write(id, item.orderId, drafts, who) : undefined;
    }
    // A mechanic's own part nobody has put on the job yet.
    if (!item && p.line === undefined) return p;
    const drafts = decideLine(p, seenOf(item, item ? store.record('orders', item.orderId) : undefined, back), who);
    return drafts.length ? box.write(id, item?.orderId ?? p.orderId, drafts, who) : p;
  }

  /** What the devices wrote since the last look, taken into the journal. Before every command too: a decision is made on what is now. */
  function look() {
    if (!started) return;
    let from = Number(store.metaGet('parts.rev') ?? 0);
    const fresh = new Set();
    for (;;) {
      const rows = P.written(from, 500);
      if (!rows.length) break;
      from = rows[rows.length - 1].rev;
      const todo = new Map();
      for (const r of rows) {
        if (!WATCHED.has(r.tbl)) continue;
        const put = (id, more = {}) => todo.set(id, { ...todo.get(id), device: r.device, ...more });
        if (r.tbl === 'items') put(r.id);
        else if (r.tbl === 'supplierReturns' && r.data?.itemId) put(r.data.itemId, { back: line(r.data.reason, 200) || undefined });
        else if (r.tbl === 'orders') for (const id of P.partsOfJob(r.id)) put(id);
        else if (r.tbl === 'vehicles') for (const id of P.partsOfCar(r.id)) put(id);
      }
      // Each by itself: a record that cannot be read is passed by, and holds neither the others nor the server's start.
      for (const [id, x] of todo)
        try {
          act(undefined, (box) => {
            const before = box.part(id);
            const p = lookAt(box, id, managerBy(x.device), { back: x.back });
            if (p && (!before || before.ver !== p.ver)) fresh.add(id);
          });
        } catch (e) {
          log(`parts: line ${String(id).slice(0, 40)} passed by — ${e.message}`);
        }
      store.metaSet('parts.rev', String(from));
    }
    if (fresh.size) wantAi([...fresh]);
  }
  let lookTimer = null;
  function lookSoon(tables) {
    if (tables && ![...tables].some((t) => WATCHED.has(t))) return;
    lookTimer ??= setTimeout(() => {
      lookTimer = null;
      try {
        look();
      } catch (e) {
        log(`parts: ${e.stack || e.message}`);
      }
    }, lookMs);
    lookTimer.unref?.();
  }

  /* ---------- The AI: only what is not said, never an answer ---------- */

  const APP = { kind: 'app', name: 'MyGarage' };
  const asking = new Set();
  let aiTimer = null;
  function wantAi(ids) {
    for (const id of ids) asking.add(id);
    if (!ai?.on?.() || aiTimer) return;
    aiTimer = setTimeout(() => {
      aiTimer = null;
      void askAi().catch((e) => log(`parts ai: ${e.message}`));
    }, aiMs);
    aiTimer.unref?.();
  }
  /** The names the tables do not know (or all of them — `every`), asked of the AI one job at a time; its questions pass the same rules. */
  async function askAi(every = false) {
    const byJob = new Map();
    for (const id of asking) {
      const p = partOf(id);
      if (p && !p.off && !validConf(p) && !(p.legacy && untouched(p)) && (every || !p.checkedBy)) byJob.set(p.orderId, [...(byJob.get(p.orderId) ?? []), p]);
    }
    asking.clear();
    if (!ai?.on?.() || !ai.partClarify) return 0;
    let n = 0;
    for (const [job, parts] of byJob) {
      const order = store.record('orders', job);
      const car = carOf(order);
      let said;
      try {
        said = await ai.partClarify({
          car: [car.make, car.model, car.year, car.engine].filter(Boolean).join(' '),
          vin: car.vin ?? '',
          complaint: order?.complaint ?? '',
          lines: parts.slice(0, 30).map((p, i) => ({ n: i + 1, name: p.spec.name, qty: p.spec.qty, first: p.first.text, notes: p.proofs.map((x) => x.note).filter(Boolean).slice(0, 3).join(' · ') })),
        });
      } catch (e) {
        log(`parts ai: ${e.message}`);
        continue;
      }
      act(undefined, (box) => {
        parts.slice(0, 30).forEach((was, i) => {
          const r = said.lines.find((x) => x.n === i + 1);
          if (!r) return;
          const p = box.part(was.id);
          const drafts = decideManager(p, { do: 'aiCheck', ver: was.ver, mark: specMark(was.spec), questions: r.questions, note: r.note }, APP);
          if (drafts.length) box.write(p.id, p.orderId, drafts, APP);
          n += 1;
        });
      });
    }
    return n;
  }

  /** The questions' words in the mechanic's language: the tables' own, else the AI's kept translation — asked for once, shown when it comes. */
  const wordKey = (lang, w) => `partword:1:${lang}:${sha(w).slice(0, 32)}`;
  const translating = new Set();
  function wordIn(w, lang, missing) {
    if (lang === 'en' || !w) return undefined;
    const own = partWord(w, lang);
    if (own) return own;
    const kept = store.aiCacheGet?.(wordKey(lang, w))?.value;
    if (typeof kept === 'string') return kept || undefined;
    missing.add(w);
    return undefined;
  }
  function translate(lang, words) {
    const list = [...words].filter((w) => !translating.has(`${lang}:${w}`)).slice(0, 40);
    if (!list.length || !ai?.on?.() || !ai.partWords) return;
    for (const w of list) translating.add(`${lang}:${w}`);
    void ai
      .partWords({ lang, words: list })
      .then((r) => list.forEach((w, i) => r.words[i] && store.aiCachePut(wordKey(lang, w), 'partWords', now(), r.words[i])))
      .catch((e) => log(`parts words: ${e.message}`))
      .finally(() => setTimeout(() => list.forEach((w) => translating.delete(`${lang}:${w}`)), 60_000).unref?.());
  }

  /* ---------- News for the manager ---------- */

  const jobTitle = (job) => {
    const o = store.record('orders', job);
    const c = carOf(o);
    return line([o?.number ? `#${o.number}` : '', c.make, c.model].filter(Boolean).join(' '), 50);
  };
  function tell(key, title, body, job) {
    const prefs = store.record('settings', 'main')?.notify;
    if (prefs?.news?.parts === false) return;
    const url = `#/orders/${job}`;
    const id = `parts:${key}`;
    const rev = store.push(null, [{ t: 'news', k: id, d: { id, kind: 'parts', title: line(title, 90), ...(body ? { body: line(body, 240) } : {}), orderId: job, at: iso() } }], { server: true });
    events?.changed?.(rev, null);
    if (prefs?.on === false) return;
    void Promise.resolve(push?.news?.('', { key: id, title, body, url })).catch(() => undefined);
  }
  /** Several «yes» one after another — one piece of news. */
  const yes = new Map();
  function tellYes(job, who, names) {
    const k = `${job}:${who.id}`;
    const had = yes.get(k);
    if (had) {
      had.names.push(...names);
      return;
    }
    const row = { names: [...names] };
    yes.set(k, row);
    const t = setTimeout(() => {
      yes.delete(k);
      const n = [...new Set(row.names)];
      tell(`yes:${job}:${now()}`, `✅ ${who.name} · ${jobTitle(job)}`, n.length > 4 ? `${n.slice(0, 4).join(', ')} +${n.length - 4}` : n.join(', '), job);
    }, tellMs);
    t.unref?.();
  }

  /* ---------- Links, PINs, sessions ---------- */

  const misses = new Map();
  const recent = (who) => (misses.get(who) ?? []).filter((x) => x > now() - 600_000);
  function missed(who) {
    misses.set(who, [...recent(who), now()]);
    if (misses.size > 5000) misses.delete(misses.keys().next().value);
  }
  const busy = new Map();
  /** A page asks a few times a minute, a person taps a few times a second at most. */
  function pace(key, most) {
    const t = now();
    const list = (busy.get(key) ?? []).filter((x) => x > t - 60_000);
    if (list.length >= most) throw httpError(429, 'too many');
    list.push(t);
    busy.set(key, list);
    if (busy.size > 5000) busy.delete(busy.keys().next().value);
  }

  const gone = (code) => Object.assign(httpError(410, code), { body: { ok: false, code } });
  const refuse = (status, code, more = {}) => Object.assign(httpError(status, code), { body: { ok: false, code, ...more } });

  function linkOf(k, who) {
    if (recent(who).length >= 30) throw refuse(429, 'too_many');
    const l = LINK_KEY.test(String(k ?? '')) ? P.linkBy(sha(String(k))) : undefined;
    if (!l) {
      missed(who);
      throw refuse(404, 'no_link');
    }
    if (l.off) throw gone('link_off');
    if (Number(l.until) <= now()) throw gone('link_expired');
    const e = store.record('employees', l.employee);
    if (!e || e.active === false) throw gone('link_off');
    if (l.job && !store.record('orders', l.job)) throw gone('link_off');
    return { ...l, person: { ...e, id: l.employee } };
  }

  const pinHash = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('base64url');
  function setPin(id, pin) {
    const p = String(pin ?? '');
    if (!/^\d{4,6}$/.test(p)) throw refuse(400, 'pin_short');
    if (/^(\d)\1+$/.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p)) throw refuse(400, 'pin_weak');
    const salt = crypto.randomBytes(16).toString('base64url');
    P.pinPut(id, salt, pinHash(p, salt), iso());
  }
  /** A PIN tried: after five wrong ones it waits longer and longer; after twelve — only the manager opens it anew. Kept over a restart. */
  const HEAD = 'head';
  function tryPin(id, pin) {
    const row = P.pin(id);
    if (!row) throw refuse(403, 'pin_none');
    // (the head's has nobody above to open it anew from a phone: it waits, a day at most; let go on the server's own page)
    if (id !== HEAD && Number(row.tries) >= PIN_MOST) throw refuse(403, 'pin_blocked');
    if (Number(row.locked) > now()) throw refuse(403, 'pin_wait', { wait: Math.ceil((Number(row.locked) - now()) / 1000) });
    const a = Buffer.from(pinHash(String(pin ?? ''), row.salt));
    const b = Buffer.from(row.hash);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      if (Number(row.tries)) P.pinTry(0, 0, id);
      return;
    }
    const tries = Number(row.tries) + 1;
    const wait = tries >= PIN_FREE ? Math.min(DAY, 60_000 * 2 ** (tries - PIN_FREE)) : 0;
    P.pinTry(tries, wait ? now() + wait : 0, id);
    throw refuse(403, id !== HEAD && tries >= PIN_MOST ? 'pin_blocked' : 'pin_wrong', { left: Math.max(0, PIN_FREE - tries), ...(wait ? { wait: wait / 1000 } : {}) });
  }

  function sessionOf(b, link) {
    const s = /^[A-Za-z0-9_-]{32,64}$/.test(String(b.s ?? '')) ? P.session(sha(String(b.s))) : undefined;
    return s && s.employee === link.employee && Number(s.until) > now() ? s : undefined;
  }

  /* ---------- What a mechanic is shown ---------- */

  const onHisJob = (order, id) => mechanicsOf(order).includes(id);
  /** His jobs in work, newest first. */
  const hisJobs = (id) =>
    store
      .rowsOf('orders')
      .filter((o) => !o.closedAt && !o.archivedAt && !o.imported && o.outcome !== 'cancelled' && onHisJob(o, id))
      .sort((a, b) => String(b.arrivedAt ?? b.createdAt ?? '').localeCompare(String(a.arrivedAt ?? a.createdAt ?? '')))
      .slice(0, 40);

  const PROOF_SHOWN = new Set(['old', 'place', 'damage', 'diagram', 'catalogue', 'sample', 'marked', 'box', 'label', 'part', 'compare']);
  /** A real photo of a choice: put to it by the manager, else the garage's own of such a part on such a car. */
  function optionPhoto(p, q, o) {
    const put = p.proofs.filter((x) => x.q === q.k && x.v === o.v).pop();
    if (put) return put.media;
    const name = q.role === 'which' ? o.label : q.role === 'spot' ? nameWith(p.spec.name, o.v === 'both' ? ['BOTH'] : wordsOf(o.label).spots) : '';
    if (!name) return undefined;
    const w = wordsOf(name);
    for (const id of P.alike(w.what.join(' '), p.id)) {
      const x = partOf(id);
      if (!x || !validConf(x) || (x.check && !x.check.ok)) continue;
      if (String(x.spec.car.make).toUpperCase() !== String(p.spec.car.make).toUpperCase() || String(x.spec.car.model).toUpperCase() !== String(p.spec.car.model).toUpperCase()) continue;
      if (wordsOf(x.spec.name).spots.join() !== w.spots.join()) continue;
      const ph = x.proofs.filter((y) => ['sample', 'part', 'old', 'label'].includes(y.kind)).pop();
      if (ph) return ph.media;
    }
    return undefined;
  }
  /** The car's diagram with the part outlined, as the manager keeps it on the line (v0.59). */
  function diagramsOf(item) {
    const ids = Array.isArray(item?.diagramIds) ? item.diagramIds : [];
    return ids.slice(0, 6).map((media) => ({
      media,
      kind: 'diagram',
      marks: (Array.isArray(item.diagramMarks) ? item.diagramMarks : []).filter((m) => m.id === media).map(({ x, y, rx, ry }) => ({ x, y, rx, ry })),
    }));
  }

  /** A part as a mechanic sees it: each field named here, nothing passed through. */
  function partView(p, lang, missing) {
    const item = store.record('items', p.id);
    const conf = validConf(p);
    const got = p.buy === 'received' ? lastGot(p) : undefined;
    const tr = (w) => wordIn(w, lang, missing);
    const photos = [
      ...(Array.isArray(item?.mediaIds) ? item.mediaIds : []).slice(0, 12).map((media) => ({ media, kind: 'old' })),
      ...p.proofs.filter((x) => PROOF_SHOWN.has(x.kind) && !x.q).map((x) => ({ media: x.media, kind: x.kind, ...(x.of ? { of: x.of } : {}), ...(x.note ? { note: x.note } : {}), ...(x.spots?.length ? { spots: x.spots } : {}) })),
    ].filter((x, i, a) => a.findIndex((y) => y.media === x.media) === i);
    const words = `${item?.detail ?? ''} ${item?.brand ?? ''}`.toUpperCase();
    const kind = /GENUINE|ORIGINAL|OEM/.test(words) ? 'genuine' : /USED|SECOND/.test(words) ? 'used' : /AFTERMARKET|COPY|DUPLICATE/.test(words) ? 'aftermarket' : '';
    return {
      id: p.id,
      ver: p.ver,
      mark: specMark(p.spec),
      status: statusOf(p),
      name: p.spec.name,
      nameIn: partWord(p.spec.name, lang) ?? '',
      first: { text: p.first.text, by: p.first.by.kind === 'mechanic' ? p.first.by.name : 'Manager', at: p.first.at },
      qty: p.spec.qty,
      unit: p.spec.unit ?? 'pcs',
      attrs: Object.values(p.spec.attrs ?? {}),
      ...(p.spec.pn && oemSeal(p) === 'ok' ? { pn: p.spec.pn } : {}),
      vin: p.spec.pn && oemSeal(p) === 'ok' ? vinSeal(p) : 'none',
      kind,
      asked: !!p.asked,
      questions: p.questions.filter((q) => !p.answers[q.k]).map((q) => ({
        k: q.k,
        label: q.label,
        labelIn: tr(q.label),
        kind: q.kind,
        need: q.need,
        ...(q.unit ? { unit: q.unit } : {}),
        ...(q.min !== undefined ? { min: q.min } : {}),
        ...(q.max !== undefined ? { max: q.max } : {}),
        ...(q.options ? { options: q.options.map((o) => ({ v: o.v, label: o.label, labelIn: tr(o.label), ...(o.where ? { where: o.where, whereIn: tr(o.where) } : {}), photo: optionPhoto(p, q, o) })) } : {}),
      })),
      photos,
      diagrams: diagramsOf(item),
      ...(conf ? { conf: { by: conf.by.name, at: conf.at } } : {}),
      again: !conf && p.confs.length > 0,
      ...(p.refusal?.ver === p.ver ? { refusal: { at: p.refusal.at, reason: p.refusal.reason ?? p.refusal.code ?? '' } } : {}),
      ...(p.correction?.ver === p.ver ? { correction: { at: p.correction.at, note: p.correction.note ?? '' } } : {}),
      ...(got ? { got: { at: got.at, pn: gotPn(got) ?? '', orderedPn: lastOrder(p)?.pn ?? '' } } : {}),
      ...(p.check ? { check: { ok: p.check.ok, at: p.check.at, by: p.check.by.name } } : {}),
      ...(p.installed ? { installed: p.installed.at } : {}),
    };
  }

  const partsOn = (job) => P.partsOfJob(job).map(partOf).filter((p) => p && !p.off);
  function jobView(order, lang, missing, scope, full = true) {
    const v = store.record('vehicles', order.vehicleId);
    const c = carOf(order);
    const parts = partsOn(order.id).filter((p) => !untouched(p) && (p.asked || p.first.by.kind === 'mechanic' || p.confs.length || p.buy === 'received' || (scope === 'own' && !store.record('items', p.id)?.unconfirmed)));
    const cover = order.vehicleId ? P.cover(order.vehicleId) : undefined;
    return {
      id: order.id,
      number: order.number,
      car: { title: line([c.make, c.model, c.year].filter(Boolean).join(' '), 80), plate: c.plate ?? '', vin: c.vin ?? '', color: line(v?.color, 30), ...(cover ? { photo: cover } : {}) },
      complaint: line(order.complaint, 300),
      count: { all: parts.length, wait: parts.filter((p) => !validConf(p) && p.buy === 'none' && !(p.refusal?.ver === p.ver) && !(p.correction?.ver === p.ver)).length, check: parts.filter((p) => p.buy === 'received' && !p.check).length },
      ...(full ? { parts: parts.map((p) => partView(p, lang, missing)) } : {}),
    };
  }
  /** Every file his view names: he may read these and no other. */
  function mayRead(jobs, media) {
    for (const o of jobs) {
      const v = jobView(o, 'en', new Set(), 'own');
      if (v.car.photo === media) return true;
      for (const p of v.parts) if (p.photos.some((x) => x.media === media) || p.diagrams.some((x) => x.media === media) || p.questions.some((q) => q.options?.some((x) => x.photo === media))) return true;
    }
    return false;
  }

  /* ---------- A file from his phone ---------- */

  async function keepUpload(raw, { by, job, kind }) {
    const bytes = Buffer.from(String(raw.data ?? ''), 'base64');
    const what = kindOfBytes(bytes);
    if (!what || bytes.length < 200 || bytes.length > 9_000_000) throw refuse(400, 'file');
    const id = `pe_${crypto.randomBytes(12).toString('hex')}`;
    const at = iso();
    const save = (variant, b, type) => {
      const dir = path.join(store.dataDir, DIRS.tmp);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = path.join(dir, `${id}.${variant}.${crypto.randomBytes(4).toString('hex')}`);
      fs.writeFileSync(tmp, b);
      store.keepFile(id, variant, type, tmp, b.length, crypto.createHash('sha256').update(b).digest('hex'));
    };
    save('blob', bytes, what.type);
    const small = raw.thumb ? Buffer.from(String(raw.thumb), 'base64') : undefined;
    if (what.kind === 'photo' && small && small.length < 200_000 && kindOfBytes(small)?.type === PICTURE.jpg) save('thumb', small, PICTURE.jpg);
    const rev = store.push(
      null,
      [{ t: 'media', k: id, d: { id, ownerType: 'partCheck', ownerId: job, slot: 'evidence', kind: what.kind, mime: what.type, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), locked: true, createdAt: at } }],
      { server: true },
    );
    events?.changed?.(rev, null);
    P.fileAdd(id, null, job, by, what.kind === 'audio' ? 'voice' : kind, at, sha(bytes));
    if (what.type === PICTURE.jpg) cards?.later?.();
    return { id, kind: what.kind, type: what.type, bytes };
  }
  /** Files a command names: his own, sent for this job. */
  function ownFiles(list, by, job) {
    const ids = (Array.isArray(list) ? list : []).map(String).slice(0, 12);
    for (const id of ids) {
      const f = P.file(id);
      if (!f || f.by !== by || f.job !== job) throw refuse(400, 'file');
    }
    return ids;
  }

  /* ---------- The mechanic's page ---------- */

  /** Everything the page asks, one address, the keys in the body. `who` — the caller's address, `agent` — his browser's name. */
  async function mechanic(b, { who = '', agent = '' } = {}) {
    if (!b || typeof b !== 'object') throw refuse(400, 'bad');
    const link = linkOf(b.k, who);
    const me = link.person;
    const lang = PART_LANGS.includes(b.lang) ? b.lang : 'en';
    pace(`m:${link.employee}`, 240);
    const garage = line(store.record('settings', 'main')?.name, 80);
    const s = sessionOf(b, link);

    if (b.do === 'pin' || b.do === 'newpin') {
      // One at a time for a person, whoever holds the link.
      pace(`pin:${link.employee}`, 20);
      if (b.do === 'newpin') {
        if (P.pin(me.id)) throw refuse(409, 'pin_set');
        setPin(me.id, b.pin);
        act(undefined, (box) => box.job(link.job ?? '', 'pin_set', {}, mechanicBy(me, agent)));
        tell(`pin:${me.id}:${now()}`, `🔑 ${line(me.name, 40)}`, `PIN · ${phoneKind(agent)}`, link.job ?? '');
        log('parts: a mechanic made his PIN');
      } else tryPin(me.id, b.pin);
      const token = crypto.randomBytes(32).toString('base64url');
      P.sessionsOld(now());
      P.sessionAdd(sha(token), me.id, now() + SESSION, phoneKind(agent), iso());
      return { ok: true, s: token };
    }
    if (!s) {
      const row = P.pin(me.id);
      return { ok: true, need: row ? 'pin' : 'newpin', name: line(String(me.name).split(' ')[0], 40), garage };
    }
    if (link.job && !link.opened) {
      act(undefined, (box) => {
        P.linkOpened(iso(), link.id);
        box.job(link.job, 'link_opened', { link: link.id }, mechanicBy(me, agent));
      });
    }

    const jobs = () => (link.job ? [{ ...store.record('orders', link.job), id: link.job }] : hisJobs(me.id));
    const jobOf = (id) => {
      const o = jobs().find((x) => x.id === String(id ?? link.job ?? ''));
      if (!o) throw refuse(404, 'no_job');
      return o;
    };
    const view = (job) => {
      const missing = new Set();
      const list = jobs();
      const one = job ?? link.job;
      const o = one ? list.find((x) => x.id === one) : undefined;
      const r = {
        ok: true,
        me: { name: line(me.name, 60), role: roleOf(me.role) },
        garage,
        statement: STATEMENT,
        ai: !!ai?.on?.(),
        one: !!link.job,
        until: new Date(Number(link.until)).toISOString(),
        ...(o ? { job: jobView(o, lang, missing, link.job ? 'asked' : 'own') } : { jobs: list.map((x) => jobView(x, lang, missing, 'own', false)) }),
      };
      if (missing.size) {
        translate(lang, missing);
        if (ai?.on?.()) r.more = true;
      }
      return r;
    };

    if (b.do === 'view') {
      look();
      return view(b.job ? jobOf(b.job).id : undefined);
    }
    if (b.do === 'file') {
      const media = String(b.media ?? '');
      const variant = ['thumb', 'card', 'blob'].includes(b.variant) ? b.variant : 'card';
      if (!mayRead(jobs(), media)) throw refuse(404, 'file');
      const f = store.file(media, variant) ?? store.file(media, 'card') ?? store.file(media, 'blob');
      if (!f) throw refuse(404, 'file');
      return { file: f };
    }
    if (b.do === 'out') {
      P.sessionsDrop(me.id);
      return { ok: true };
    }

    // From here on something is written: once for its number, whatever the connection does.
    if (!OP.test(String(b.op ?? ''))) throw refuse(400, 'op');
    const op = `m:${me.id}:${b.op}`;
    const actor = mechanicBy(me, agent);
    const had = P.done(op);
    if (had !== undefined) return b.do === 'upload' || b.do === 'hear' ? had : { ...view(had.job), did: had };
    look();

    if (b.do === 'upload' || b.do === 'hear') {
      pace(`up:${me.id}`, 30);
      const job = jobOf(b.job).id;
      const f = await keepUpload(b, { by: me.id, job, kind: ['old', 'place', 'damage', 'marked', 'compare'].includes(b.kind) ? b.kind : 'old' });
      const r = { ok: true, media: f.id };
      if (b.do === 'hear') {
        if (f.kind !== 'audio') throw refuse(400, 'file');
        r.heard = await hear(f, job);
      }
      P.keep(op, now(), r);
      return r;
    }

    const partIn = (id) => {
      const p = PART.test(String(id ?? '')) ? partOf(String(id)) : undefined;
      if (!p) throw refuse(404, 'gone');
      jobOf(p.orderId);
      return p;
    };
    try {
      const did = act(op, (box) => {
        if (b.do === 'all') {
          const list = (Array.isArray(b.parts) ? b.parts : []).slice(0, 60);
          if (!list.length) throw new PartError('empty', 400);
          const names = [];
          let job;
          for (const x of list) {
            const p = partIn(x?.part);
            job = p.orderId;
            const drafts = decideMechanic(box.part(p.id), { do: 'confirm', ver: x.ver, mark: x.mark, how: 'all' }, actor);
            if (drafts.length) box.write(p.id, p.orderId, drafts, actor);
            names.push(p.spec.name);
          }
          return { do: 'all', job, names };
        }
        if (b.do === 'add') {
          const order = jobOf(b.job);
          const id = String(b.part ?? '');
          if (!/^[A-Za-z0-9-]{16,64}$/.test(id) || box.part(id) || store.record('items', id)) throw new PartError('bad', 400);
          const media = ownFiles(b.media, me.id, order.id);
          const voice = b.voice ? ownFiles([b.voice], me.id, order.id)[0] : undefined;
          const drafts = decideAdd({ name: b.name, qty: b.qty, spots: b.spots, note: b.note, media, voice, text: b.text, lang: b.said, english: b.english }, carOf(order), actor, { part: id, job: order.id });
          const p = box.write(id, order.id, drafts, actor);
          return { do: 'add', job: order.id, part: id, names: [p.spec.name], conf: !!validConf(p) };
        }
        const p = partIn(b.part);
        const media = ownFiles(b.media, me.id, p.orderId);
        if (b.do === 'proof') {
          if (!media.length) throw new PartError('empty', 400);
          const drafts = decideManager(p, { do: 'proof', media, kind: b.kind, note: b.note, of: b.of }, { ...actor, kind: 'app' });
          box.write(p.id, p.orderId, drafts, actor);
          return { do: 'proof', job: p.orderId, part: p.id };
        }
        const drafts = decideMechanic(box.part(p.id), { do: b.do, ver: b.ver, mark: b.mark, answers: b.answers, name: b.name, spots: b.spots, qty: b.qty, note: b.note, media, code: b.code, reason: b.reason, ok: b.ok }, actor);
        const q = drafts.length ? box.write(p.id, p.orderId, drafts, actor) : p;
        return { do: b.do, job: p.orderId, part: p.id, names: [q.spec.name], conf: !!validConf(q), ok: b.ok };
      });
      after(did, actor, b);
      return { ...view(did.job), did };
    } catch (e) {
      if (e instanceof PartError) throw refuse(e.status, e.code, e.code === 'stale' || e.code === 'clarify' || e.code === 'off' ? { view: view(partOf(String(b.part ?? ''))?.orderId ?? link.job ?? undefined) } : {});
      throw e;
    }
  }

  function after(did, actor, b) {
    const title = (sign) => `${sign} ${actor.name} · ${jobTitle(did.job)}`;
    const name = did.names?.[0] ?? '';
    if (did.part) wantAi([did.part]);
    if (did.do === 'all') tellYes(did.job, actor, did.names);
    else if (did.do === 'confirm' && did.conf) tellYes(did.job, actor, did.names);
    else if (did.do === 'correct') tell(`fix:${b.op}`, title('✏️'), [name, line(b.note, 160)].filter(Boolean).join(' — '), did.job);
    else if (did.do === 'reject') tell(`no:${b.op}`, title('✖️'), [name, line(b.reason, 160)].filter(Boolean).join(' — '), did.job);
    else if (did.do === 'add') tell(`add:${b.op}`, title('➕'), name, did.job);
    else if (did.do === 'gotcheck' && b.ok !== true) tell(`wrong:${b.op}`, title('⚠️ WRONG PART'), [name, line(b.note, 160)].filter(Boolean).join(' — '), did.job);
    else if (did.do === 'gotcheck') tellYes(did.job, actor, [`${name} ✓`]);
  }

  /** What he said aloud, as parts to look through: his recording and words stay as they are, nothing is added by itself. */
  async function hear(f, job) {
    if (!ai?.on?.() || !ai.partVoice) return null;
    pace(`hear:${job}`, 8);
    const c = carOf(store.record('orders', job));
    try {
      const r = await ai.partVoice({ audio: { type: f.type, data: f.bytes.toString('base64') }, car: [c.make, c.model, c.year].filter(Boolean).join(' ') });
      return { text: r.text, lang: r.lang, english: r.english, parts: r.parts };
    } catch (e) {
      log(`parts voice: ${e.message}`);
      return null;
    }
  }

  /* ---------- The garage's own devices ---------- */

  function makeLink(box, { job, employee, hours, by }) {
    const e = store.record('employees', employee);
    if (!e || e.active === false) throw new PartError('employee', 400);
    const key = randomCode(16);
    const id = randomCode(10);
    const until = now() + Math.min(Math.max(Number(hours) || 72, 1), 24 * 60) * HOUR;
    P.linkAdd(id, sha(key), job ?? null, employee, box.at, by.name, until);
    box.job(job ?? '', 'link_made', { link: id, to: { kind: 'mechanic', id: employee, name: line(e.name, 60) }, until: new Date(until).toISOString() }, by);
    return { id, key, code: clientPages?.code?.() ?? '', until: new Date(until).toISOString(), to: { kind: 'mechanic', id: employee, name: line(e.name, 60) } };
  }

  const people = () => new Map(P.pins().map((x) => [x.id, { at: x.at, blocked: Number(x.tries) >= PIN_MOST, wait: Number(x.locked) > now() }]));

  /** A question or a command of a paired device. */
  async function device(b, dev) {
    if (!b || typeof b !== 'object') throw httpError(400, 'bad');
    const who = managerBy(dev);
    look();
    switch (b.do) {
      case 'state':
        return { ok: true, since: store.metaGet('parts.since'), ai: !!ai?.on?.() };
      case 'may': {
        const items = {};
        for (const id of (Array.isArray(b.items) ? b.items : []).map(String).slice(0, 200)) items[id] = stopsOf(id);
        return { ok: true, items };
      }
      case 'hints': {
        const p = partOf(String(b.part ?? ''));
        if (!p) return { ok: true, hints: [] };
        return { ok: true, hints: hintsFor(p, P.alike(wordsOf(p.spec.name).what.join(' '), p.id).map(partOf).filter(Boolean)) };
      }
      case 'access':
        return { ok: true, pins: Object.fromEntries(people()), links: P.ownLinks().filter((l) => !l.off && Number(l.until) > now()).map((l) => ({ id: l.id, to: l.employee, at: l.at, until: new Date(Number(l.until)).toISOString(), opened: l.opened ?? undefined })) };
      case 'verify': {
        const broken = P.broken();
        return { ok: true, whole: !broken, ...(broken ? { at: broken } : {}) };
      }
      case 'ai': {
        for (const id of P.partsOfJob(String(b.order ?? ''))) asking.add(id);
        return { ok: true, n: await askAi(true) };
      }
      case 'story':
        return { ok: true, ...(await story(String(b.part ?? ''))) };
      case 'stats':
        return stats(b);
      default:
        break;
    }
    if (!OP.test(String(b.op ?? ''))) throw httpError(400, 'op');
    const op = `d:${b.op}`;
    try {
      return act(op, (box) => write(box, b, who, dev));
    } catch (e) {
      if (e instanceof PartError) throw refuse(e.status, e.code);
      throw e;
    }
  }

  function write(box, b, who, dev) {
    const order = () => {
      const id = String(b.order ?? '');
      if (!store.record('orders', id)) throw new PartError('no_job', 404);
      return id;
    };
    switch (b.do) {
      case 'ask': {
        const job = order();
        const ids = (Array.isArray(b.parts) && b.parts.length ? b.parts.map(String) : [...new Set([...P.itemsOf(job).filter((i) => i.kind === 'part').map((i) => i.id), ...P.partsOfJob(job)])]).slice(0, 100);
        const l = makeLink(box, { job, employee: String(b.employee ?? ''), hours: b.hours, by: who });
        let n = 0;
        for (const id of ids) {
          const p = lookAt(box, id, who, { ask: true }) ?? box.part(id);
          if (!p || p.off || p.orderId !== job) continue;
          if (validConf(p) && !p.correction) continue;
          box.write(id, job, decideManager(p, { do: 'ask', to: l.to, link: l.id, until: l.until }, who), who);
          n += 1;
        }
        wantAi(ids);
        return { ok: true, link: l, asked: n };
      }
      case 'myLink':
        return { ok: true, link: makeLink(box, { employee: String(b.employee ?? ''), hours: b.hours || 24 * 30, by: who }) };
      case 'linkOff': {
        const job = b.order ? order() : null;
        let n = 0;
        for (const l of job ? P.linksOf(job) : P.ownLinks()) {
          if (b.link ? l.id !== b.link : b.employee && l.employee !== b.employee) continue;
          if (!P.linkOff(l.id)) continue;
          box.job(job ?? '', 'link_off', { link: l.id }, who);
          n += 1;
        }
        return { ok: true, off: n };
      }
      case 'pinReset': {
        const id = String(b.employee ?? '');
        const e = store.record('employees', id);
        if (!e) throw new PartError('employee', 404);
        P.pinDrop(id);
        P.sessionsDrop(id);
        box.job('', 'pin_reset', { to: { kind: 'mechanic', id, name: line(e.name, 60) } }, who);
        return { ok: true };
      }
      default:
        break;
    }
    // Of one part, or of several at once (an override, a check of the numbers).
    const ids = (Array.isArray(b.parts) && b.parts.length ? b.parts : [b.part]).map(String).slice(0, 60);
    const out = [];
    for (const id of ids) {
      const p = lookAt(box, id, who, { ask: b.do !== 'order' }) ?? box.part(id);
      if (!p) throw new PartError('gone', 404);
      const cmd = { ...b, ...(b.do === 'oem' && ids.length > 1 ? { pn: p.spec.pn } : {}) };
      if (cmd.do === 'aiCheck' || cmd.do === 'ask') throw new PartError('unknown', 400);
      const drafts = decideManager(p, cmd, who);
      if (drafts.length) box.write(id, p.orderId, drafts, who);
      out.push({ part: id, ver: box.part(id).ver, status: statusOf(box.part(id)) });
    }
    void dev;
    return { ok: true, parts: out };
  }

  /* ---------- Orders to shops ---------- */

  /** What stands between a line and its order; a part from before the confirmations — nothing. */
  function stopsOf(id) {
    const p = partOf(id);
    if (p) return buyStops(p);
    if (P.old(id)) return [];
    const item = store.record('items', id);
    if (!item) return ['unknown'];
    return item.kind === 'part' ? (P.old(id) ? [] : ['unconfirmed']) : [];
  }
  /**
   * An order to a shop on its way through this server's WhatsApp (waOutbox.mjs, before it is taken and again before it goes): the parts it
   * names (`items`; an older app — by its key `buy:<job>:<shop>:<ids>:…`) are confirmed, checked — or ordered with a reason.
   */
  function mayOrder(it) {
    if (!started || !String(it.key).startsWith('buy:')) return undefined;
    look();
    let ids = Array.isArray(it.items) ? it.items : undefined;
    if (!ids) {
      const [, job, , names = ''] = String(it.key).split(':');
      const short = (id) => id.replace(/[^A-Za-z0-9-]/g, '').slice(0, 6);
      const want = new Set(names.split('.'));
      const items = P.itemsOf(job).filter((i) => i.kind === 'part');
      ids = want.has('_') ? items.filter((i) => !BOUGHT.has(i.procurementStatus)).map((i) => i.id) : items.filter((i) => want.has(short(i.id))).map((i) => i.id);
    }
    for (const id of ids) {
      const stops = stopsOf(String(id));
      if (stops.length) return `parts: ${stops[0]}`;
    }
    return undefined;
  }

  /* ---------- For the head: figures and the story of a dispute ---------- */

  function stats(b) {
    if (!P.pin(HEAD)) {
      // The first digits typed are his PIN only when he was asked to think one up.
      if (!b.pin || b.newpin !== true) return { ok: true, need: 'newpin' };
      setPin(HEAD, b.pin);
    } else {
      if (!b.pin) return { ok: true, need: 'pin' };
      tryPin(HEAD, b.pin);
    }
    const day = (s, d) => (/^\d{4}-\d{2}-\d{2}/.test(String(s ?? '')) ? new Date(s).toISOString() : d);
    const to = day(b.to, iso());
    const from = day(b.from, new Date(now() - 30 * DAY).toISOString());
    const all = P.since(from, to).map((id) => partOf(id) ?? foldPart(P.events(id))).filter(Boolean);
    const numbers = {};
    for (const p of all) numbers[p.orderId] ??= store.record('orders', p.orderId)?.number;
    return { ok: true, stats: statsOf(all, from, to), numbers };
  }

  /** The AI reads the story of one part: a few words and which events they stand on. An addition beside the rules' own findings. */
  async function story(id) {
    const p = partOf(id);
    if (!p) throw httpError(404, 'gone');
    if (!ai?.on?.() || !ai.partStory) throw httpError(503, 'ai off');
    const list = p.events.slice(-80).map((e, i) => ({ n: i + 1, id: e.id, at: e.at, by: e.who.kind, what: e.t, ver: e.ver, name: e.d.spec?.name ?? e.d.name, qty: e.d.spec?.qty ?? e.d.qty, number: e.d.spec?.pn ?? e.d.pn, box: e.d.boxPn, inside: e.d.partPn, ok: e.d.ok, code: e.d.code, words: line([e.d.note, e.d.reason, e.d.text, e.d.source].filter(Boolean).join(' · '), 400) || undefined }));
    const r = await ai.partStory({ car: [p.spec.car.make, p.spec.car.model, p.spec.car.year].filter(Boolean).join(' '), events: list.map(({ id: _i, ...e }) => e) });
    return {
      text: r.text,
      causes: r.causes.map((c) => ({ cause: c.cause, events: c.events.map((n) => list[n - 1]?.id).filter(Boolean) })).filter((c) => c.events.length),
      rules: causesOf(p),
      missing: missingOf(p),
    };
  }

  /* ---------- On and off ---------- */

  let unwatch = null;
  return {
    /** From the first start of this version: what is on the jobs already is «from before» — nothing is made up about it. */
    start() {
      if (started) return;
      started = true;
      let since = store.metaGet('parts.since');
      if (!since) {
        since = iso();
        P.tx(() => {
          P.markAllOld();
          store.metaSet('parts.rev', String(store.lastRev()));
          store.metaSet('parts.since', since);
        });
        log('parts: the journal begins; the parts before it are not touched');
      }
      const setup = { id: 'setup', orderId: '', since, v: 1 };
      if (JSON.stringify(store.record(TABLE, 'setup')) !== JSON.stringify(setup)) {
        const rev = store.push(null, [{ t: TABLE, k: 'setup', d: setup }], { server: true });
        events?.changed?.(rev, null);
      }
      P.dropOps(now() - 90 * DAY);
      P.sessionsOld(now());
      const broken = P.broken();
      if (broken) log(`parts: the journal does not agree with its seal at ${broken}`);
      // Written before the last stop, not copied to the devices yet.
      for (const id of P.everyPart()) {
        const row = store.record(TABLE, id);
        const p = foldPart(P.events(id));
        if (p && (row?.events?.length ?? 0) !== p.events.length) mirror([(keep(p), id)]);
      }
      try {
        look();
      } catch (e) {
        log(`parts: ${e.stack || e.message}`);
      }
      unwatch = store.onWrite?.(lookSoon) ?? null;
    },
    stop() {
      unwatch?.();
      clearTimeout(lookTimer);
      clearTimeout(aiTimer);
      started = false;
    },
    look,
    /** On the server's own page only (127.0.0.1): the head forgot his PIN — he thinks up another. */
    headPinDrop() {
      P.pinDrop(HEAD);
      log('parts: the head’s PIN let go');
    },
    mechanic,
    device,
    mayOrder,
    /** The AI's turn now (tests). */
    askAi: (every) => askAi(every),
    partOf,
  };
}
