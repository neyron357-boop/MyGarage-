import fs from 'node:fs';
import path from 'node:path';
import { DIAG_TABLE, SCANNER_TABLE } from '../scanner.mjs';
import { DIRS, httpError } from '../store.mjs';
import { noContact, noMoney, unblot } from './words.mjs';

/*
 * The garage as a mechanic's device sees it: a limited view of the store, given to an API of its own (garages.mjs) — so no address of
 * that API has to remember who asks.
 *
 * What is shown is written down field by field (app/src/domain/types.ts): a table, a field, a kind of note added to the app later is not
 * seen until it is put here. Never: money (prices, costs, discounts, offers, payments), a customer (his record, phone, documents), a
 * supplier, an employee's salary or phone, a chat's words, papers and signatures. In the words people typed — sums with a currency,
 * phone numbers and addresses are blotted out (words.mjs), as well as rules can find them.
 *
 * What comes back is laid over the record as it is here: only the fields a mechanic fills, each checked; everything else stays as
 * stored, so his copy without prices never erases them. He deletes nothing and makes no job, line or money.
 */

/* ---------- Fields ---------- */

const simple = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** A value as it is — a simple one, or a list of them: an object is never passed whole. */
const plain = (v) => (simple(v) || (Array.isArray(v) && v.every(simple)) ? v : undefined);
const words = (v) => (typeof v === 'string' ? noMoney(v) : undefined);
const text = (v) => (typeof v === 'string' ? noContact(v) : undefined);
const obj = (fields) => (v) => (isObj(v) ? pick(fields, v) : undefined);
const list = (fields) => (v) => (Array.isArray(v) ? v.filter(isObj).map((x) => pick(fields, x)) : undefined);
/** «This check — that answer»: under any names, only an answer there is. */
const dict = (ok) => (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => ok(x, k))) : undefined);
const checks = dict((x) => typeof x === 'boolean' || ['ok', 'fail', 'unchecked'].includes(x));
const all = (names, how = plain) => Object.fromEntries(names.split(' ').map((n) => [n, how]));

function pick(fields, r) {
  const out = {};
  for (const [k, how] of Object.entries(fields)) {
    if (!Object.hasOwn(r, k) || r[k] === undefined) continue;
    const v = how(r[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/* ---------- Tables ---------- */

/** The photos a mechanic works with; a slot not here (a receipt, a payment's proof, a signature, a Mulkiya, a paper…) — not his. */
const SLOTS = new Set('front front_right right rear_right rear rear_left left front_left wheels roof windshield interior extra dashboard cover vin odometer photo video voice diagram damage problem car'.split(' '));
const MEDIA_KINDS = new Set(['photo', 'video', 'audio']);
/** What his photo may belong to, and the table it is in. */
const MEDIA_OWNERS = { order: 'orders', item: 'items', note: 'notes', inspection: 'inspections', vehicle: 'vehicles' };

/** What is told of a job's events: the work, never the money or a customer's answer. */
const EVENTS = new Set(['created', 'stage', 'mechanic', 'done', 'undone', 'qc_done', 'intake_saved', 'intake_signed', 'addendum', 'obd_imported', 'item_added']);
const EVENT_DATA = { ...all('stage from to itemId employeeIds kind codes backward'), title: words, checks };

const scanCar = all('vehicleUid make model subModel engine year licenseNumber mileage color vin yearMonth');

/** Written by a person of this server's accounts — through `mergeChange`, where the server signs it. */
const signed = (r) => /^u[0-9a-f]{24}$/.test(String(r.byUser));

/** table → `{ see(record)?, fields }`. */
const TABLES = {
  settings: { see: (r) => r.id === 'main', fields: all('id name nameAr setupDone logoDataUrl') },
  employees: { fields: all('id name role active') },
  positions: { fields: all('id code nameRu nameEn active crew') },
  // (`customerId` — an id alone: whose car it is, is not said anywhere in his copy)
  vehicles: { fields: { ...all('id plateSearch vin make model year engine color type customerId createdAt archivedAt'), plate: obj(all('emirate code number')) } },
  orders: {
    fields: {
      ...all('id number eaglecartNo customerId vehicleId stage outcome mechanicId mechanicIds docLanguage bookedFor arrivedAt backdated readyAt deliveredAt closedAt promisedReadyAt warrantyOfOrderId qcDoneAt testDriveStartKm testDriveEndKm archivedAt boardTab queue groupOn groupsAre mileageKm mileageOffered stageChangedAt createdAt updatedAt'),
      complaint: text,
      qcChecks: checks,
      locked: obj(all('at')),
      lineGroups: list({ ...all('id createdAt advice draft'), name: words }),
      copyOf: obj(all('id number')),
      obdScans: list({ ...all('id importedAt testedAt tool vin'), codes: list(all('code full description state system')), odometer: obj(all('value unit')) }),
    },
  },
  items: {
    see: (r) => r.kind === 'labor' || r.kind === 'part',
    fields: {
      ...all('id orderId kind block qty unit urgency approvalState bNeeded done doneAt mediaIds ownName customerSupplied procurementStatus orderedAt expectedAt receivedAt receivedQty diagramIds sampleIds group position unconfirmed stockNo employeeId createdAt'),
      ...all('titleRu titleEn ifNotDoneRu ifNotDoneEn detail brand partNumber', words),
      diagramMark: obj(all('id x y r')),
      diagramMarks: list(all('id x y rx ry')),
      fromStock: obj(all('id qty at')),
    },
  },
  notes: {
    // (what the app wrote down of a request in WhatsApp is an ordinary note but for its first word; one he wrote himself is signed)
    // The garage's own notes, a supplier's answer, a customer's chat or rating, a talk recorded «for the garage only» — not his.
    see: (r) => !!r.orderId && !r.said && !r.heard && !r.heardText && !r.rating && (!r.ai || r.ai.from === 'work') && (signed(r) || !/^\s*whatsapp\s*:/i.test(`${r.text ?? ''}`)),
    fields: { ...all('id orderId kind mediaId seconds peaks replyTo round titleLine createdAt byUser'), text, title: words },
  },
  media: {
    see: (r) => MEDIA_KINDS.has(r.kind) && SLOTS.has(r.slot) && Object.hasOwn(MEDIA_OWNERS, String(r.ownerType)),
    fields: all('id ownerType ownerId slot kind mime size sha256 locked createdAt takenAt poster visit byUser'),
  },
  inspections: {
    fields: {
      ...all('id orderId kind step mileageKm fuelLevel warningLights obdCodes obdNoCodes keysCount spareWheel jack mulkiyaInCar accidentRepair noDamage testDriveKm language signedAt completedAt locked createdAt'),
      functionChecks: checks,
      obdSkipReason: text,
      belongings: text,
      complaint: text,
      conditions: obj(all('testDriveAllowed promisedReadyAt')),
    },
  },
  damageMarks: { fields: { ...all('id inspectionId view x y type mediaId part more at'), note: text } },
  addenda: { fields: { ...all('id inspectionId createdAt'), text } },
  events: { see: (r) => EVENTS.has(r.type), fields: { ...all('id orderId at type byUser'), payload: obj(EVENT_DATA) } },
  stock: { fields: { ...all('id partNumber brand kind make model qty place fromItem goneAt role packL grade minQty createdAt updatedAt'), name: words } },
  scanDiags: {
    fields: {
      ...all('id key hash sn vid startedRaw startedAt zone vin receivedAt firstReceivedAt updates'),
      vehicle: obj(scanCar),
      vinInfo: obj(all('vin plate model year displacement trans carBrand engine cylinders')),
      systems: list(all('id index nameId uid name')),
      dtcs: list(all('id systemId code description status at show unknownSystem')),
    },
  },
  scanLinks: { fields: all('id vehicleId orderId by newCar choose mileageTaken mileageWas mileageKept at') },
};
export const MECHANIC_TABLES = Object.keys(TABLES);

/** A record as a mechanic sees it; nothing — he does not. */
export function viewOf(table, record) {
  const t = Object.hasOwn(TABLES, table) ? TABLES[table] : undefined;
  if (!t || !isObj(record) || (t.see && !t.see(record))) return undefined;
  return pick(t.fields, record);
}

/* ---------- What he writes ---------- */

const DAY = /^\d{4}-\d{2}-\d{2}T[\d:.]{5,15}(?:Z|[+-]\d{2}:?\d{2})?$/;
const when = (v) => typeof v === 'string' && DAY.test(v);
const flag = (v) => typeof v === 'boolean';
const upTo = (n) => (v) => typeof v === 'string' && v.length <= n;
const number = (lo, hi) => (v) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const KEY = /^[A-Za-z0-9._:-]{1,120}$/;
const id = (v) => typeof v === 'string' && KEY.test(v);
const oneOf = (...a) => (v) => a.includes(v);
const km = number(0, 5_000_000);

/** The steps of the work itself: a mechanic moves a job between these, never into an agreement, a handover or a closing. */
const WORK = new Set(['intake', 'diagnostics', 'awaiting_parts', 'in_progress', 'quality_check', 'ready']);

const SHUT = new Set(['delivered', 'closed', 'cancelled']);
/** What belongs to a step taken: with it, or not at all. */
const OF_STAGE = new Set(['stageChangedAt', 'readyAt']);

/** What he changes in a record already here: the field — is its value taken. */
const EDIT = {
  orders: {
    may: (r) => !r.locked && !r.closedAt && !r.deliveredAt && !r.archivedAt && !SHUT.has(r.stage),
    fields: {
      stage: (v) => WORK.has(v),
      stageChangedAt: when,
      readyAt: when,
      qcChecks: (v) => isObj(v) && Object.keys(v).length <= 100 && Object.entries(v).every(([k, x]) => k.length <= 80 && flag(x)),
      qcDoneAt: when,
      testDriveStartKm: km,
      testDriveEndKm: km,
      mileageKm: km,
      updatedAt: when,
    },
  },
  items: {
    may: (r, { record }) => EDIT.orders.may(record('orders', r.orderId) ?? { locked: true }),
    fields: { done: flag, doneAt: when, mediaIds: (v) => Array.isArray(v) && v.length <= 200 && v.every(id) },
  },
  notes: { may: (r, { user }) => !!r.byUser && r.byUser === user, fields: { text: upTo(20_000), title: upTo(500), titleLine: id } },
};
const WORDS = new Set(['text', 'title']);
/** Undone again: these go with the mark they belong to. */
const CLEARED = new Set(['doneAt', 'qcDoneAt', 'readyAt']);

/** What he adds: every field of it is listed; the rest of what came is not kept. */
const ADD = {
  notes: {
    need: (d, { record }) => id(d.orderId) && !!record('orders', d.orderId) && !/^rate:/.test(d.id),
    fields: {
      orderId: id, kind: oneOf('text', 'photo', 'video', 'voice'), text: upTo(20_000), mediaId: id, seconds: number(0, 86_400),
      peaks: (v) => Array.isArray(v) && v.length <= 2000 && v.every((x) => typeof x === 'number'), replyTo: id, round: oneOf(true), title: upTo(500), titleLine: id, createdAt: when,
    },
    must: ['orderId', 'kind', 'createdAt'],
  },
  media: {
    need: (d) => MEDIA_KINDS.has(d.kind) && SLOTS.has(d.slot) && Object.hasOwn(MEDIA_OWNERS, String(d.ownerType)),
    fields: {
      ownerType: upTo(20), ownerId: id, slot: upTo(40), kind: upTo(10), mime: (v) => typeof v === 'string' && /^(?:image|video|audio)\/[\w.+-]{1,60}(?:;[\w\s="'.,+-]{0,60})?$/.test(v),
      size: number(0, 1e11), sha256: upTo(64), locked: flag, createdAt: when, takenAt: when, poster: oneOf(true), visit: id,
    },
    must: ['ownerType', 'ownerId', 'slot', 'kind', 'mime', 'createdAt'],
  },
  events: {
    need: (d, { record }) => EVENTS.has(d.type) && d.type !== 'created' && d.type !== 'item_added' && id(d.orderId) && !!record('orders', d.orderId),
    fields: { orderId: id, at: when, type: upTo(40), payload: (v) => isObj(v) && JSON.stringify(v).length <= 20_000 },
    must: ['orderId', 'at', 'type'],
  },
};

/**
 * In a garage brought back from a copy (`epoch`): what this change is of is not here — and was not deleted. It is on the garage's other
 * devices, or on his, and comes back with them: till then his change is neither taken nor refused for good (`no_job` — his device keeps
 * it and sends it again).
 */
function away({ t, k, d, c }, { record, wasDeleted, user, epoch }) {
  if (!epoch || !isObj(d) || (c && (!ADD[t] || d.byUser !== user))) return false;
  const lost = (table, key) => id(key) && !record(table, key) && !wasDeleted(table, key);
  if (t === 'orders') return lost('orders', k);
  if (t === 'items') return lost('items', k) || (!!record('items', k) && lost('orders', record('items', k).orderId));
  return (t === 'notes' || t === 'events') && !record(t, k) && lost('orders', d.orderId);
}

/** The same whatever the order of the fields. */
const canon = (v) => JSON.stringify(v, (_k, x) => (isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
const same = (a, b) => canon(a) === canon(b);

const refused = (code, t, k) => Object.assign(httpError(403, code), { body: { ok: false, code, t, k } });

/**
 * One change of a mechanic's device laid over what is here. `{ d }` — to be written; `{ }` — nothing new; `back` — his device holds
 * something else than what is kept, and is to have this record again. Not his to do at all — thrown.
 */
export function mergeChange({ t, k, d, c }, ctx) {
  const table = String(t ?? '');
  const key = String(k ?? '');
  if (!Object.hasOwn(TABLES, table) || (!EDIT[table] && !ADD[table])) throw refused('forbidden', table.slice(0, 40), key.slice(0, 120));
  if (!isObj(d)) throw refused(d === null || d === undefined ? 'no_delete' : 'bad_record', table, key.slice(0, 120));
  if (!KEY.test(key)) throw refused('bad_record', table, key.slice(0, 120));
  const have = ctx.record(table, key);
  // A copy of what the server had: nothing of it is news — but what he himself made and a base brought back from a copy has not.
  if (c && (have || !ADD[table] || d.byUser !== ctx.user || ctx.wasDeleted(table, key))) return {};
  if (!have) {
    if (ctx.wasDeleted(table, key)) return { gone: true };
    const add = ADD[table];
    const rec = { ...d, id: key };
    if (!add || !add.need(rec, ctx)) {
      // (a copy of what is of a job deleted since: nothing to say)
      if (c) return {};
      throw refused('no_create', table, key);
    }
    const out = { id: key };
    for (const [f, ok] of Object.entries(add.fields)) {
      if (rec[f] === undefined || rec[f] === null) continue;
      if (!ok(rec[f])) throw refused('bad_record', table, key);
      out[f] = rec[f];
    }
    if (add.must.some((f) => out[f] === undefined)) throw refused('bad_record', table, key);
    if (out.payload) out.payload = pick(EVENT_DATA, out.payload);
    // Whose it is — the server's word, not the device's.
    out.byUser = ctx.user;
    return { d: out, back: !same(viewOf(table, out) ?? {}, { ...d, id: key }) };
  }
  const seen = viewOf(table, have);
  if (!seen) throw refused('forbidden', table, key);
  const next = { ...have };
  const edit = EDIT[table];
  if (edit?.may(have, ctx)) {
    for (const [f, ok] of Object.entries(edit.fields)) {
      const v = d[f];
      // (the same as he was shown — perhaps with a sum blotted out: the stored one stays)
      if (same(v, seen[f])) continue;
      if ((f === 'stage' && !WORK.has(have.stage)) || (OF_STAGE.has(f) && next.stage === have.stage)) continue;
      if (v === undefined || v === null) {
        if (CLEARED.has(f)) delete next[f];
        continue;
      }
      if (!ok(v)) continue;
      if (WORDS.has(f) && typeof have[f] === 'string') {
        // His note put right: the sums and phones blotted out of it stay; a blot taken out — which one is not known, the text stays.
        const whole = unblot(v, have[f], f === 'title');
        if (whole !== undefined) next[f] = whole;
        continue;
      }
      // Photos are put to a line, never taken off it.
      next[f] = f === 'mediaIds' ? [...new Set([...(Array.isArray(have[f]) ? have[f] : []), ...v])] : v;
    }
  }
  const changed = !same(next, have);
  const back = !same(viewOf(table, next), { ...d, id: key });
  return changed || back ? { d: next, back } : {};
}

/* ---------- What leaves his sight ---------- */

const leftKey = (t, k) => `left ${t} ${k}`;

/**
 * The store of a garage, noting what a mechanic could see and can no more: only of such a record his devices are told that it is gone. Of
 * one that was never his to see they are told nothing — not even its id.
 */
export function markLeaving(store) {
  const shown = (t, k) => !!viewOf(t, withId(store.record(t, k), k));
  const mark = (t, k) => store.metaSet(leftKey(t, k), '1');
  return {
    ...store,
    push(device, changes, o) {
      // (before the write: a mark too many does no harm, one missing — leaves a record on his device)
      for (const c of Array.isArray(changes) ? changes : []) {
        const t = String(c?.t ?? '');
        const k = String(c?.k ?? '');
        if (Object.hasOwn(TABLES, t) && k && !viewOf(t, withId(c.d, k)) && shown(t, k)) mark(t, k);
      }
      return store.push(device, changes, o);
    },
    replace(...a) {
      const was = MECHANIC_TABLES.flatMap((t) => store.rowsOf(t).filter((r) => viewOf(t, r)).map((r) => [t, r.id]));
      const r = store.replace(...a);
      for (const [t, k] of was) if (!shown(t, k)) mark(t, k);
      return r;
    },
  };
}
const withId = (d, k) => (isObj(d) ? { ...d, id: d.id ?? k } : d);

/* ---------- The limited store ---------- */

/** `user` — whose device it is: what he adds is signed with it. */
export function limitedStore(store, user) {
  const own = { record: store.record, wasDeleted: store.wasDeleted, user };
  // His files on their way lie apart: an upload of his never touches one of the garage's own.
  const dataDir = path.join(store.dataDir, DIRS.service, 'mechanics', user);
  fs.mkdirSync(path.join(dataDir, DIRS.tmp), { recursive: true });

  /** A photo he may open: its own record is his to see, and so is what it belongs to. */
  function mediaOf(mediaId) {
    const m = store.record('media', mediaId);
    const shown = m && viewOf('media', m);
    if (!shown) return undefined;
    const owner = MEDIA_OWNERS[m.ownerType];
    const whose = store.record(owner, String(m.ownerId));
    return whose && viewOf(owner, whose) ? m : undefined;
  }

  return {
    dataDir,
    lastRev: store.lastRev,
    deviceOf: store.deviceOf,
    mediaDevice: store.mediaDevice,
    mediaKey: store.mediaKey,
    mainDevice() {
      // (never his own; whose it is — not said)
      return store.mainDevice() ? { id: 'main', name: '' } : null;
    },
    counts() {
      const { byTable, rev, epoch } = store.counts();
      const mine = Object.fromEntries(Object.entries(byTable).filter(([t]) => Object.hasOwn(TABLES, t)));
      return { records: Object.values(mine).reduce((s, n) => s + n, 0), byTable: mine, rev, epoch };
    },
    pull(deviceId, since, limit, own) {
      const r = store.pull(deviceId, since, limit, own);
      const changes = [];
      for (const x of r.changes) {
        if (!Object.hasOwn(TABLES, x.t)) continue;
        const d = viewOf(x.t, withId(x.d, x.k)) ?? null;
        // (a record that is no longer his to see leaves his device as a deleted one)
        if (d || store.metaGet(leftKey(x.t, x.k))) changes.push({ ...x, d });
      }
      return { ...r, changes };
    },
    push(deviceId, changes, { server = false } = {}) {
      if (!Array.isArray(changes) || changes.length > 5000) throw httpError(400, 'changes');
      if (server) {
        // The server's own writer of a scanner's sessions (scanner.mjs) — nothing else comes this way.
        if (changes.some((x) => x.t !== DIAG_TABLE && x.t !== SCANNER_TABLE)) throw httpError(403, 'forbidden');
        return store.push(deviceId, changes, { server: true });
      }
      // All of them at once: one answer, not one for each.
      const ctx = { ...own, epoch: store.epoch ?? 0 };
      const waits = ctx.epoch ? changes.filter((x) => isObj(x) && away(x, ctx)).map((x) => ({ t: String(x.t), k: String(x.k) })) : [];
      if (waits.length) throw Object.assign(httpError(403, 'no_job'), { body: { ok: false, code: 'no_job', ...waits[0], waits } });
      const over = new Map();
      const at = (t, k) => JSON.stringify([t, k]);
      const now = { ...ctx, record: (t, k) => over.get(at(t, k)) ?? store.record(t, k) };
      const out = [];
      let back = false;
      for (const x of changes) {
        let r;
        try {
          r = mergeChange(x ?? {}, now);
        } catch (e) {
          // (with the record as he sees it: his device puts it back in the place of what is refused)
          if (e.body?.k) e.body.d = viewOf(String(e.body.t), withId(store.record(e.body.t, e.body.k), e.body.k)) ?? null;
          throw e;
        }
        if (r.gone) {
          // Deleted by the garage meanwhile: not brought back — his device hears of it once more.
          out.push({ t: x.t, k: String(x.k), d: null });
          back = true;
          continue;
        }
        if (!r.d) continue;
        over.set(at(x.t, String(x.k)), r.d);
        out.push({ t: x.t, k: String(x.k), d: r.d });
        back ||= !!r.back;
      }
      if (!out.length) return store.lastRev();
      // Nobody's own (`null`) is taken by every device, this one too: it has the record as it is kept.
      return store.push(back ? null : deviceId, out);
    },
    record: (t, k) => (t === DIAG_TABLE || t === SCANNER_TABLE ? store.record(t, k) : undefined),
    file: (mediaId, variant) => (mediaOf(mediaId) ? store.file(mediaId, variant) : undefined),
    /** A photo of his kept — a new one, or the same again; never in the place of another, nor as the small one of somebody else's. */
    keepFile(mediaId, variant, type, tmp, size, hash) {
      const rec = store.record('media', mediaId);
      const had = store.file(mediaId, variant);
      const again = had && had.sha256 === hash;
      // (his own, of a job not back yet in a garage brought back from a copy: kept for it)
      const wait = rec?.byUser === user && Object.hasOwn(MEDIA_OWNERS, String(rec.ownerType)) && !store.record(MEDIA_OWNERS[rec.ownerType], String(rec.ownerId)) && !store.wasDeleted(MEDIA_OWNERS[rec.ownerType], String(rec.ownerId));
      const fits = !rec || ((wait || !!mediaOf(mediaId)) && ((variant === 'blob' && rec.sha256 === hash) || (rec.byUser === user && (variant !== 'blob' || !/^[0-9a-f]{64}$/.test(String(rec.sha256))))));
      if (!fits || (had && !again) || !/^(?:image|video|audio)\//.test(String(type))) {
        fs.rmSync(tmp, { force: true });
        throw refused('forbidden', 'media', mediaId);
      }
      if (again) {
        fs.rmSync(tmp, { force: true });
        return had.path;
      }
      return store.keepFile(mediaId, variant, type, tmp, size, hash);
    },
  };
}
