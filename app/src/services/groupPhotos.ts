import { db, whereAnyOf } from '../db/db';
import { muteLocalWrites } from '../db/syncHooks';
import { dubaiDate } from '../domain/dates';
import {
  carsForPlate,
  NEW_CAR_SURE,
  OIL_SURE,
  oilDetail,
  oilCharged,
  oilLineOf,
  oilPieces,
  oilWorthLine,
  oldWashFix,
  oilTitle,
  plateOfRead,
  WASH_SURE,
  washDetail,
  washLineOf,
  washPieces,
  washPrice,
  wordsMark,
  type OilRead,
  type PhotoKind,
  type PhotoPiece,
  type WashRead,
} from '../domain/groupPhotos';
import { activeInvoice } from '../domain/invoice';
import { lineAmounts } from '../domain/vat';
import type { HistJob } from '../domain/linePrices';
import { servicePatch, servicePriceFor, servicePrices } from '../domain/servicePrice';
import type { Order, OrderItem, Plate, Vehicle } from '../domain/types';
import { waAutoOf } from '../domain/waAuto';
import type { WaMessage } from '../domain/whatsapp';
import { aiGroupPhotos, aiOn, notifyAi } from './ai';
import { claimWork, LEASE_MS, releaseClaim } from './claim';
import { madeJob, undoMade } from './aiJobUndo';
import { addItem, updateItem } from './estimate';
import { placeLabourLast } from './labourLine';
import { removeLines } from './flow';
import { checkIn } from './orders';
import { getSettings } from './settings';
import { fetchChatMessages, onWaEvent, waReady } from './whatsapp';

/*
 * The groups' photos made into the jobs' lines (v1.80, the owner's notes #57, #58 — the rules: domain/groupPhotos.ts).
 *
 * The work group: a mechanic's photo of the new oil at a car — once its words have come (`OIL_WAIT`), the garage's AI reads the plate,
 * the oil and its litres; the car's open job gets its oil change («CHANGE OIL & FILTER (10K KILOMETERS)», the description «4LTR 5W30»,
 * the price as the same service had on the nearest car — v1.73), or its line the description when it has none; no job — one is made
 * (the car in the base, or a new car read sure enough), only for a photo of today. The wash's group: a washed car's photo and its price —
 * the car's job (open, or handed over since the wash) gets «CAR WASH» at that price (and its cost: what the garage pays the wash), or its
 * wash line the price when none was typed. A job whose invoice is out gets nothing — said only.
 *
 * Every device that is open reads; one takes each photo (`claimOnce`); this device remembers what it read (`mygarage.groupPhotos`).
 * The writes are not news (`muteLocalWrites`): the wash already did the wash — the app's own report of a wash line does not go to it
 * again. Each is a card of the AI's with «Отменить». Nothing is sent to WhatsApp. The photos and the words are not kept.
 */

/** An oil photo is read this long after it (its words, the next photo). */
export const OIL_WAIT = 45_000;
/** A wash's price is read when the group has said nothing more about it this long. */
export const WASH_WAIT = 60_000;
/** Looked back this far. */
const LOOK_BACK = 24 * 3600_000;
/** A wash photo with no price this long — not waited for any more. */
const GIVE_UP = 12 * 3600_000;
/**
 * A photo the AI did not answer about — asked again, at most this many times. v1.86 (the AI audit Н6): by any device (the server counts
 * the tries of all of them); this device's own count stays for a server before v1.86.
 */
const TRIES = 5;
const KEY = 'mygarage.groupPhotos';
const KEEP_MS = 3 * 24 * 3600_000;

type Done = Record<string, number>;
/** Where there is no localStorage (the tests): in memory. */
let kept: Done = {};
function doneOf(): Done {
  if (typeof localStorage === 'undefined') return { ...kept };
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Done;
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}
function markDone(keys: string[]) {
  if (!keys.length) return;
  const now = Date.now();
  const d = doneOf();
  for (const k of keys) d[k] = now;
  for (const [k, at] of Object.entries(d)) if (now - at > KEEP_MS) delete d[k];
  if (typeof localStorage === 'undefined') return void (kept = d);
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* full — read again next time, the line's own mark keeps it once */
  }
}
const tries = new Map<string, number>();

/** The groups to read, as the settings say. */
async function groupsNow(): Promise<{ kind: PhotoKind; chat: string }[]> {
  const s = waAutoOf((await getSettings()).waAuto);
  return [
    ...(s.work.photos && s.work.to?.chat ? [{ kind: 'oil' as const, chat: s.work.to.chat }] : []),
    ...(s.wash.read && s.wash.to?.chat ? [{ kind: 'wash' as const, chat: s.wash.to.chat }] : []),
  ];
}

/** A piece's key: an oil photo once; a wash photo again when its words change (a price corrected). */
const keyOf = (kind: PhotoKind, p: PhotoPiece) => (kind === 'oil' ? `oil:${p.msg.id}` : `wash:${p.msg.id}:${wordsMark(p.words)}`);

/** What is ready to be asked about now, and what is not worth waiting for any more. */
export function duePieces(kind: PhotoKind, msgs: WaMessage[], done: Done, now = Date.now()): { due: PhotoPiece[]; dropped: string[] } {
  const since = now - LOOK_BACK;
  const all = (kind === 'oil' ? oilPieces(msgs) : washPieces(msgs)).filter((p) => p.msg.t > since);
  const due: PhotoPiece[] = [];
  const dropped: string[] = [];
  all.forEach((p, k) => {
    const key = keyOf(kind, p);
    if (done[key]) return;
    if (kind === 'oil') {
      const next = all[k + 1];
      if (now - p.last >= OIL_WAIT || (next && next.msg.t > p.last)) due.push(p);
      return;
    }
    if (!p.priced) {
      if (now - p.msg.t > GIVE_UP) dropped.push(key);
      return;
    }
    if (now - p.last >= WASH_WAIT) due.push(p);
  });
  return { due, dropped };
}

let running: Promise<number> | undefined;
/** The groups' new photos read and put on the jobs: how many lines were put. */
export function readGroupPhotos(): Promise<number> {
  running ??= readNow().finally(() => (running = undefined));
  return running;
}

/** Once on a device: the markup is on the wash lines the first v1.80 build put without it. */
const MARKUP_KEY = 'mygarage.groupPhotos.markup';
let markedUp = false;
export async function settleOldWashes(): Promise<number> {
  if (markedUp || (typeof localStorage !== 'undefined' && localStorage.getItem(MARKUP_KEY))) return 0;
  const wash = waAutoOf((await getSettings()).waAuto).wash;
  const fixes = (await db.items.filter((i) => i.fromPhoto?.kind === 'wash' && i.fromPhoto.cost === undefined).toArray())
    .map((i) => ({ i, patch: oldWashFix(i, wash.markup) }))
    .filter((x): x is { i: OrderItem; patch: Partial<OrderItem> } => !!x.patch);
  for (const { i, patch } of fixes) {
    const [job, was] = [await db.orders.get(i.orderId), { unitPriceFils: i.unitPriceFils, unitGrossFils: i.unitGrossFils, fromPhoto: i.fromPhoto }];
    if (!job) continue;
    await muteLocalWrites(() => updateItem(i.id, patch));
    notifyAi({ kind: 'wash', orderId: job.id, number: job.number, car: carName(await db.vehicles.get(job.vehicleId)), line: (i.titleEn || i.titleRu || '').trim(), fils: patch.unitPriceFils, cost: patch.fromPhoto?.cost, undo: () => updateItem(i.id, was) });
  }
  markedUp = true;
  if (typeof localStorage !== 'undefined')
    try {
      localStorage.setItem(MARKUP_KEY, '1');
    } catch {
      /* full — asked again next start; a line fixed once is not fixed again (its purchase is said now) */
    }
  return fixes.length;
}

/** Tests: this device as new — nothing read, the markup not settled. */
export function forgetGroupPhotos() {
  kept = {};
  markedUp = false;
  tries.clear();
}

async function readNow(): Promise<number> {
  if (!markedUp) await settleOldWashes().catch(() => 0);
  if (!waReady() || !aiOn()) return 0;
  let put = 0;
  for (const g of await groupsNow()) {
    const msgs = await fetchChatMessages(g.chat, 150).catch(() => [] as WaMessage[]);
    if (!msgs.length) continue;
    const { due, dropped } = duePieces(g.kind, msgs, doneOf());
    markDone(dropped);
    for (let i = 0; i < due.length; i += 6) put += await askAbout(g.kind, g.chat, due.slice(i, i + 6));
  }
  return put;
}

/** One question about a few photos; each answer put on its job. */
async function askAbout(kind: PhotoKind, chat: string, pieces: PhotoPiece[]): Promise<number> {
  const mine: PhotoPiece[] = [];
  for (const p of pieces) {
    // one device takes a photo (and a wash's price anew when its words change); v1.86 (the AI audit Н6): one whose AI was silent —
    // let go by it (below), taken by the next look of any device, `TRIES` in all
    const took = await claimWork(`gphoto:${keyOf(kind, p)}`, { max: TRIES, lease: LEASE_MS });
    if (took === 'mine') mine.push(p);
    else if (took !== 'off') markDone([keyOf(kind, p)]);
  }
  if (!mine.length) return 0;
  const keys = new Map(mine.map((p, k) => [`p${k + 1}`, p]));
  const answer = await aiGroupPhotos(
    kind,
    [...keys].map(([key, p]) => ({ key, photo: p.msg.id, words: p.words })),
  );
  if (!answer) {
    // not answered: again later — a few times, by any device
    for (const p of mine) await releaseClaim(`gphoto:${keyOf(kind, p)}`);
    const gone = mine.filter((p) => {
      const n = (tries.get(keyOf(kind, p)) ?? 0) + 1;
      tries.set(keyOf(kind, p), n);
      return n >= TRIES;
    });
    markDone(gone.map((p) => keyOf(kind, p)));
    return 0;
  }
  let put = 0;
  const byKey = new Map((answer as { key?: string }[]).map((r) => [String(r?.key ?? ''), r]));
  for (const [key, p] of keys) {
    const r = byKey.get(key);
    try {
      if (r) put += kind === 'oil' ? await putOil(r as OilRead, p, chat) : await putWash(r as WashRead, p, chat);
    } catch {
      /* a job changed under it (its invoice went out) — this photo left */
    }
    markDone([keyOf(kind, p)]);
  }
  return put;
}

/*
 * v1.86 (the AI audit Т7): the photos read here as an oil change — the work group's notes (services/workNotes.ts) do not show the AI
 * their picture again (until v1.86 each was paid for twice). On this device; on another — by the line the photo put on a job.
 */
const OIL_KEY = 'mygarage.groupPhotos.oil';
function oilSeen(): Done {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(OIL_KEY) ?? '{}') as Done;
  } catch {
    return {};
  }
}
function keepOilPhoto(id: string) {
  const d = oilSeen();
  const now = Date.now();
  d[id] = now;
  for (const [k, at] of Object.entries(d)) if (now - at > KEEP_MS) delete d[k];
  globalThis.localStorage?.setItem(OIL_KEY, JSON.stringify(d));
}
/**
 * Of these photos' messages, those read as an oil change (here, or a line one put on a job in the garage — the jobs not closed: the
 * photo is minutes old, and the whole table of lines is not read for it).
 */
export async function oilPhotosOf(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const want = new Set(ids);
  const seen = oilSeen();
  const out = new Set(ids.filter((id) => seen[id]));
  if (out.size === want.size) return out;
  const open = await db.orders.where('stage').noneOf(['closed', 'cancelled']).primaryKeys();
  for (const i of await whereAnyOf(db.items, 'orderId', open as string[])) if (i.fromPhoto?.kind === 'oil' && want.has(i.fromPhoto.msg)) out.add(i.fromPhoto.msg);
  return out;
}

/** The garage's car of the plate (an id), from the cars of that number. */
async function carOf(plate: Plate): Promise<Vehicle | undefined> {
  const cars = (await db.vehicles.toArray()).filter((v) => v.plate?.number?.replace(/\D/g, '') === plate.number);
  const id = carsForPlate(plate, cars);
  return id ? cars.find((v) => v.id === id) : undefined;
}

const atGarage = (o: Order) => !['delivered', 'closed', 'cancelled'].includes(o.stage);
const carName = (v?: Vehicle) => [v?.make, v?.model].filter(Boolean).join(' ');

/** A car's jobs, the newest first. */
async function jobsOf(vehicleId: string): Promise<Order[]> {
  return (await db.orders.where('vehicleId').equals(vehicleId).toArray()).filter((o) => o.stage !== 'cancelled').sort((a, b) => (b.arrivedAt ?? b.createdAt).localeCompare(a.arrivedAt ?? a.createdAt));
}

/** The job's lines and whether its invoice is out. */
async function linesOf(orderId: string): Promise<{ lines: OrderItem[]; invoiced: boolean }> {
  const [lines, invoices] = await Promise.all([db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  return { lines, invoiced: !!activeInvoice(invoices) };
}

/** The history the line's name and price come from (once a pass is enough — read anew each time: a photo is rare). */
async function history(): Promise<{ items: OrderItem[]; jobs: Map<string, HistJob> }> {
  const [items, orders, vehicles] = await Promise.all([db.items.toArray(), db.orders.toArray(), db.vehicles.toArray()]);
  items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const cars = new Map(vehicles.map((v) => [v.id, v]));
  const jobs = new Map<string, HistJob>(
    orders.map((o) => {
      const v = cars.get(o.vehicleId);
      return [o.id, { vehicleId: o.vehicleId, customerId: o.customerId, make: v?.make, model: v?.model, type: v?.type, complaint: o.complaint }];
    }),
  );
  return { items, jobs };
}

/** The work group's oil photo: its line on the car's job (or a job made for it). Lines put — 1, else 0. */
async function putOil(r: OilRead, p: PhotoPiece, chat: string): Promise<number> {
  if (r.oil === 'none' || !(r.sure >= OIL_SURE)) return 0;
  keepOilPhoto(p.msg.id);
  const plate = plateOfRead(r.plate);
  if (!plate) return 0;
  const car = await carOf(plate);
  const detail = oilDetail(r);
  const at = new Date(p.msg.t).toISOString();
  const mark: NonNullable<OrderItem['fromPhoto']> = { kind: 'oil', chat, msg: p.msg.id, at, ...(detail ? { detail } : {}) };
  // the car's job at the garage: the one with an oil line first, else the newest
  const open = car ? (await jobsOf(car.id)).filter(atGarage) : [];
  if (!open.length && !oilWorthLine(r)) return 0;
  let job: Order | undefined;
  for (const o of open) {
    if (!oilLineOf((await linesOf(o.id)).lines, r.oil)) continue;
    job = o;
    break;
  }
  job ??= open[0];
  let made = false;
  if (!job) {
    // a job made only for today's photo, and a new car only read sure
    if (dubaiDate(at) !== dubaiDate() || (!car && !(r.sure >= NEW_CAR_SURE))) return 0;
    job = await muteLocalWrites(() =>
      checkIn({ ...(car ? { vehicleId: car.id } : {}), plate, make: car ? '' : r.make, model: car ? '' : r.model, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true }),
    );
    made = true;
  }
  const { lines, invoiced } = await linesOf(job.id);
  const v = car ?? (await db.vehicles.get(job.vehicleId));
  const said = { orderId: job.id, number: job.number, car: carName(v) };
  if (invoiced) {
    notifyAi({ kind: 'oil', ...said, line: detail, late: true });
    return 0;
  }
  // the same photo put already (another device, a pass before)
  if (lines.some((i) => i.fromPhoto?.msg === p.msg.id)) return 0;
  const have = oilLineOf(lines, r.oil);
  if (have) {
    // its description — when it has none, or the one a photo put before (the manager's words stay)
    const was = { detail: have.detail, fromPhoto: have.fromPhoto };
    if (!detail || (have.detail && have.detail !== have.fromPhoto?.detail)) return 0;
    if (have.detail === detail) return 0;
    await muteLocalWrites(() => updateItem(have.id, { detail, fromPhoto: mark }));
    const title = (have.titleEn || have.titleRu || '').trim();
    notifyAi({ kind: 'oil', ...said, line: title, detail, undo: () => updateItem(have.id, was) });
    return 1;
  }
  // its labour charge says it already; nothing of the oil read — not a line of its own
  if (oilCharged(lines, r.oil) || !oilWorthLine(r)) return 0;
  const { items, jobs } = await history();
  const title = oilTitle(r, items);
  const price = servicePriceFor(servicePrices(items, jobs, { lang: 'en', orderId: job.id, vehicleId: job.vehicleId, customerId: job.customerId, make: v?.make, model: v?.model, type: v?.type }), title);
  const item = await muteLocalWrites(() => addItem(job.id, { kind: 'labor', block: 'A', qty: 1, titleEn: title, ...(detail ? { detail } : {}), ...(price ? servicePatch(price) : {}), fromPhoto: mark }));
  await muteLocalWrites(() => placeLabourLast(job.id));
  const whole = made ? await madeJob(job.id) : undefined;
  notifyAi({
    kind: 'oil',
    ...said,
    line: title,
    detail,
    ...(made ? { made: true } : {}),
    ...(item.unitPriceFils ? { fils: item.unitGrossFils ?? lineAmounts(1, item.unitPriceFils, item.vatRateBp).gross } : {}),
    // (v1.110: the job made for the photo — whole only while it is as it was made; money or work on it since — asked first)
    undo: async () => (made ? await undoMade(whole) : void (await removeLines([item.id]))),
  });
  return 1;
}

/** How long before a job's end a wash still belongs to it, and after its photo a job may have come. */
const SAME_VISIT = 12 * 3600_000;

/** The wash's photo and price: on the car's wash line (or a new one). Lines put — 1, else 0. */
async function putWash(r: WashRead, p: PhotoPiece, chat: string): Promise<number> {
  if (!r.car || !(r.price > 0) || r.price > 2000 || !(r.sure >= WASH_SURE)) return 0;
  const plate = plateOfRead(r.plate);
  if (!plate) return 0;
  const car = await carOf(plate);
  if (!car) return 0;
  // the visit the wash was in: at the garage now, or handed over since the photo
  const t = p.msg.t;
  const job = (await jobsOf(car.id)).find((o) => Date.parse(o.arrivedAt ?? o.createdAt) <= t + SAME_VISIT && (atGarage(o) || Date.parse(o.closedAt ?? o.updatedAt ?? o.createdAt) >= t - SAME_VISIT));
  if (!job) return 0;
  const [settings, { lines, invoiced }] = await Promise.all([getSettings(), linesOf(job.id)]);
  const words = waAutoOf(settings.waAuto).wash;
  // the wash's own price — the purchase; the customer's — with the markup (v1.80: +10 AED unless set otherwise)
  const { costFils, unitPriceFils } = washPrice(r, words.markup);
  const detail = washDetail(r);
  const said = { orderId: job.id, number: job.number, car: carName(car), fils: unitPriceFils, cost: costFils };
  const mark: NonNullable<OrderItem['fromPhoto']> = { kind: 'wash', chat, msg: p.msg.id, at: new Date(t).toISOString(), fils: unitPriceFils, cost: costFils, ...(detail ? { detail } : {}) };
  const have = washLineOf(lines, words.words);
  if (invoiced) {
    // the invoice is out: the wash's price said only, when no line of the job has it
    if (!have || (have.costPriceFils ?? 0) !== costFils) notifyAi({ kind: 'wash', ...said, line: (have?.titleEn || words.caption).trim(), detail, late: true });
    return 0;
  }
  if (have) {
    const patch: Partial<OrderItem> = {};
    const appPrice = !have.unitPriceFils || have.unitPriceFils === have.fromPhoto?.fils || (have.histPrice && have.histPrice.fils === have.unitPriceFils);
    if (have.approvalState === 'draft' && appPrice && have.unitPriceFils !== unitPriceFils) Object.assign(patch, { unitPriceFils, unitGrossFils: undefined, histPrice: undefined });
    const appCost = !have.costPriceFils || have.costPriceFils === (have.fromPhoto?.cost ?? have.fromPhoto?.fils);
    if (appCost && have.costPriceFils !== costFils) patch.costPriceFils = costFils;
    if (!have.detail && detail) patch.detail = detail;
    if (!Object.keys(patch).length) return 0;
    const was: Partial<OrderItem> = { fromPhoto: have.fromPhoto };
    for (const k of Object.keys(patch) as (keyof OrderItem)[]) (was as Record<string, unknown>)[k] = have[k];
    await muteLocalWrites(() => updateItem(have.id, { ...patch, fromPhoto: mark }));
    notifyAi({ kind: 'wash', ...said, line: (have.titleEn || have.titleRu || '').trim(), detail: detail || have.detail, undo: () => updateItem(have.id, was) });
    return 1;
  }
  const item = await muteLocalWrites(() =>
    addItem(job.id, { kind: 'labor', block: 'A', qty: 1, titleEn: words.caption.trim() || 'CAR WASH', unitPriceFils, costPriceFils: costFils, ...(detail ? { detail } : {}), fromPhoto: mark }),
  );
  await muteLocalWrites(() => placeLabourLast(job.id));
  notifyAi({ kind: 'wash', ...said, line: item.titleEn ?? '', detail, undo: async () => void (await removeLines([item.id])) });
  return 1;
}

let started = false;
let soon: ReturnType<typeof setTimeout> | undefined;
/** Once, at the app's start: read after a group's message (its words given time), when WhatsApp is ready, now and then. */
export function startGroupPhotos() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const later = (ms: number) => {
    clearTimeout(soon);
    soon = setTimeout(() => void readGroupPhotos().catch(() => 0), ms);
  };
  onWaEvent((ev) => {
    if (ev.t === 'msg') void groupsNow().then((gs) => gs.some((g) => g.chat === ev.msg.chat) && later(Math.max(OIL_WAIT, WASH_WAIT) + 5_000));
    if (ev.t === 'state' && ev.state.phase === 'ready') later(40_000);
  });
  setInterval(() => document.visibilityState === 'visible' && void readGroupPhotos().catch(() => 0), 5 * 60_000);
}
