import { resolveSupplierWa } from './supplierWa';
import { waCandidates } from '../domain/supplierWa';
import { garageSigner } from '../domain/signature';
import { countLines, narrowRequest, requestParts } from '../domain/requestEdit';
import { askedFor, askedOnJob, notAskedYet, type AskOutState } from '../domain/askedBefore';
import { turnAt, type AskTurns } from '../domain/askTurns';
import { settleTurns } from './askTurns';
import { db, uid, whereAnyOf } from '../db/db';
import { wholeTable } from './tableCache';
import { nowIso } from '../domain/dates';
import { itemTitle, lineName } from '../domain/items';
import { salePrice } from '../domain/markup';
import { bestPriced } from '../domain/readyPrice';
import { shopNowOf } from '../domain/shopNow';
import { kindOnly, netUnit, numbersSaid, ownLines, parseReply, plainAnswer, saysPrice, type AskLine, type ParsedReply } from '../domain/supplierReply';
import { focusIndexes, namesLine, readThreads, type Thread, type ThreadJob } from '../domain/supplierThread';
import { aiPictureText, aiReadReply, aiVoiceText, type AiReply } from './ai';
import { kindOf, msgKey, type WaMessage } from '../domain/whatsapp';
import type { Order, OrderItem, PartAsk, PartOffer, Supplier, Vehicle } from '../domain/types';
import { waAutoOf } from '../domain/waAuto';
import { waDigits } from '../domain/whatsapp';
import { AppError } from './errors';
import { pricesNews, quoteNews } from './newsWatch';
import { keepSupplierWords } from './notes';
import { copiesToNotes } from '../domain/supplierNote';
import { updateItem } from './estimate';
import { partPhotos, partsRequestText } from './messages';
import { saveSupplier } from './parts';
import { oneAtATime } from './serial';
import { getSettings } from './settings';
import { blobBase64, outboxStatus, queueWa, type OutItem } from './waOutbox';
import { waAsks } from './waConfirm';
import { chatOfPhone, fetchChatMessages, loadChatRoles, numberOnWa, onWaEvent, subscribeWa, waReady, waStore } from './whatsapp';
import { onStreamBack } from './sync/engine';
import { aiTrust } from './aiTrust';
import { aboutOther, askedOffers, notThePrice, ourShopWords, readShopAnswers, type Asked, type ShopAnswers } from './shopAnswers';

/*
 * Parts asked of suppliers through the garage's WhatsApp, and their answers read (v0.79, the user: «автоотправка
 * заявок в WhatsApp поставщиков — сначала выбрать их, потом отправить»; «прочитать переписки с поставщиками… чтобы
 * приложение сразу выставляло цены к позициям заказа — без ИИ»).
 *
 * A request: the job's list (the car, its VIN, the parts, numbered) and the diagrams' sheets — to each supplier picked,
 * by the garage's server, one after another with a pause between (the manager's setting). Each is kept on the job
 * (`Order.asks`): to whom, which lines in which order. An answer from that supplier after it is read (domain/supplierReply.ts)
 * and its prices become the lines' offers (`PartOffer.msg`) — and, as set, the line's cost and the customer's price.
 */

/** The parts a request lists, as the request lists them. */
const askLines = (items: OrderItem[]): AskLine[] => items.map((i) => ({ name: lineName((i.titleEn || i.titleRu || '').trim()), qty: i.qty || 1, number: i.partNumber?.trim() || undefined }));

/** A supplier's number as WhatsApp has it (its own WhatsApp number from the book first). */
/** v1.08: its WhatsApp (the number found working, or set by hand), else its phone. */
const phoneOf = (s: Supplier): string => waDigits(s.whatsapp) || waDigits(s.phone) || '';

export interface AskPick {
  supplierId: string;
  /** A seller of used parts: the car's and the parts' photos with the words. */
  used?: boolean;
  /**
   * v1.09: asked again on purpose — every part picked, though it was asked about them on this job (the manager's tap on a
   * supplier the sheet says was asked). Otherwise a supplier asked before gets only the parts it was not asked about.
   */
  again?: boolean;
}

/**
 * Who was already asked on this job (v1.09, domain/askedBefore.ts): its requests, those waiting in «Проверить и отправить» on
 * this device; a request the server failed or dropped was not asked (its state read when not known here).
 */
export async function askedBefore(order: Order) {
  const waiting = waAsks().flatMap((a) => (a.item.ask?.orderId === order.id ? [a.item.ask.ask] : []));
  const keys = (order.asks ?? []).map((a) => a.key).filter((k): k is string => !!k);
  const unknown = keys.filter((k) => !waStore().outbox[k]);
  if (unknown.length && waReady()) await outboxStatus(unknown).catch(() => undefined);
  const faces = waStore().outbox;
  const states: Record<string, AskOutState | undefined> = Object.fromEntries(keys.map((k) => [k, faces[k]?.state]));
  return askedOnJob(order.asks ?? [], waiting, states);
}

/**
 * The request to each supplier picked, sent by the garage's server (`files` — the diagrams' sheets; `usedFiles` — the
 * car's and the parts' photos for a used-parts seller). What could not be asked (no number) is said back.
 */
/**
 * A supplier only in WhatsApp, asked (v0.91, the owner's note #74): made one of the base — its chat's name and number, the
 * makes given to the chat by hand (`wa:<chat>` in the sheet; services/supplierRank.ts `chatSuppliers`). One of the base
 * with the same number already — that one.
 */
export async function supplierOfChat(chatId: string): Promise<string | undefined> {
  const [fact, roles] = await Promise.all([db.chatFacts.get(chatId), loadChatRoles()]);
  const chat = waStore().chats.find((c) => c.id === chatId);
  const phone = chat?.phone || fact?.phone;
  if (!phone) return undefined;
  const have = (await db.suppliers.toArray()).find((s) => waDigits(s.phone) === phone || waDigits(s.whatsapp) === phone);
  if (have) return have.id;
  const s = await saveSupplier({ name: (chat?.name || fact?.name || '').trim() || `+${phone}`, phone: `+${phone}`, makes: fact?.makes?.length ? fact.makes : undefined, service: roles.tags[chatId] === 'service' || undefined });
  return s.id;
}

export async function askSuppliers(
  orderId: string,
  picks: AskPick[],
  x: {
    items: OrderItem[];
    sheets: File[];
    usedFiles: File[];
    /**
     * v1.113 (the calm-decisions audit, Н8: the wrong part is a common loss): with the parts' own photos, kept on the garage's server.
     */
    photos?: boolean;
    /** v0.91.7 (#76): sent then, not now (ms). */
    after?: number;
    /**
     * v1.10: in turn — the suppliers asked one after another in the order picked, each given this many minutes; the next one
     * only for what is still missing (services/askTurns.ts). Only from the sheet the manager sees (`seen`).
     */
    turns?: number;
    /**
     * v0.99 (audit W28): the request's words were in front of the person when he tapped «Отправить» (the sheet shows them) —
     * that tap is the one that sends (v0.84.4: seen and tapped); otherwise it waits in «Проверить и отправить».
     */
    seen?: boolean;
    /** v1.157 (№32): the request's words as the manager put them right in the sheet — its numbered lines are the parts asked about. */
    words?: string;
  },
): Promise<{ asked: number; noNumber: string[]; noWa: string[]; queued: boolean; already: string[]; onlyNew: number; next?: number; /** v1.151: nothing went to them — this device has no way to the garage's WhatsApp, or the server did not take it. */ notSent?: string[] }> {
  const settings = await getSettings();
  const s = waAutoOf(settings.waAuto);
  const later = x.after && x.after > Date.now() + 30_000 ? x.after : undefined;
  // A server that does not keep a message until its time would send it now.
  if (later && !waStore().status?.later) throw new AppError('later.oldServer');
  if (!picks.length) return { asked: 0, noNumber: [], noWa: [], queued: false, already: [], onlyNew: 0 };
  if (picks.length > s.ask.max) throw new AppError('wa.err.tooManySuppliers', { n: s.ask.max });
  if (!x.items.length) throw new AppError('wa.err.noParts');
  // The parts his own words ask about, in the order of its lines (v1.157): a line taken out of the list is not asked about.
  // v1.164.1: a line that is no one part of them — nothing goes (the sheet says it before the tap): a price for it would fall on another part.
  const said = x.words?.trim();
  const words = said && countLines(said);
  const read = said ? requestParts(said, askNamed(x.items)) : undefined;
  if (read?.unclear) throw new AppError('ask.unclear', { line: read.unclear });
  const listed = read ? read.parts.map((p) => x.items.find((i) => i.id === p.id)!) : x.items;
  // Suppliers only in WhatsApp (v0.91): of the base now — the request is kept on the job under them.
  if (picks.some((p) => p.supplierId.startsWith('wa:'))) {
    const ids = await Promise.all(picks.map(async (p) => (p.supplierId.startsWith('wa:') ? ((await supplierOfChat(p.supplierId.slice(3))) ?? p.supplierId) : p.supplierId)));
    picks = picks.map((p, k) => ({ ...p, supplierId: ids[k] }));
  }
  const order = await db.orders.get(orderId);
  const vehicle = order ? await db.vehicles.get(order.vehicleId) : undefined;
  if (!order || !vehicle) throw new AppError('err.notFound');
  const suppliers = (await db.suppliers.bulkGet(picks.map((p) => p.supplierId))).filter((v): v is Supplier => !!v);
  const sheets = await Promise.all(x.sheets.map(async (f) => ({ data: await blobBase64(f), name: f.name || 'diagrams.jpg', mime: f.type || 'image/jpeg' })));
  const used = await Promise.all(x.usedFiles.map(async (f) => ({ data: await blobBase64(f), name: f.name || 'photo.jpg', mime: f.type || 'image/jpeg' })));
  const batch = uid().slice(0, 8);
  const noNumber: string[] = [];
  // v1.08 (the owner: «при отправке из карточки заказа — всегда на актуальный и рабочий WhatsApp»): the number on WhatsApp,
  // made sure of now when not known (its other numbers, its invoices'); none of them on it — not sent, said.
  const noWa: string[] = [];
  const asks: PartAsk[] = [];
  const items: OutItem[] = [];
  // v1.09: no request twice to one supplier — asked on this job (sent, or waiting to be sent) about every part picked: not
  // again, unless picked again on purpose; asked about some — only the others go. One chat once a batch (two cards, one number).
  const prior = await askedBefore(order);
  const already: string[] = [];
  let onlyNew = 0;
  const toNow = new Set<string>();
  for (const sup0 of suppliers) {
    const pick = picks.find((p) => p.supplierId === sup0.id);
    const again = !!pick?.again;
    if (!again && !notAskedYet(askedFor(prior, sup0.id), listed).length) {
      already.push(sup0.name);
      continue;
    }
    // no number at all — said as before
    if (!waCandidates(sup0).length) {
      noNumber.push(sup0.name);
      continue;
    }
    const t = await resolveSupplierWa(sup0.id);
    const sup = (await db.suppliers.get(sup0.id)) ?? sup0;
    if (t.state === 'none') {
      noWa.push(sup.name);
      continue;
    }
    // Not asked yet (WhatsApp not ready): its number as before — the server asks WhatsApp before it sends.
    const phone = t.to ? waDigits(t.to) : phoneOf(sup);
    if (!phone) {
      noNumber.push(sup.name);
      continue;
    }
    const fresh = again ? listed : notAskedYet(askedFor(prior, sup.id, phone), listed);
    if (!fresh.length || toNow.has(phone)) {
      already.push(sup.name);
      continue;
    }
    toNow.add(phone);
    if (fresh.length < listed.length) onlyNew++;
    const isUsed = !!pick?.used;
    const files = isUsed ? used : sheets;
    // (of the parts this one is asked about)
    const pics = x.photos ? partPhotos(fresh) : [];
    const own = words && !isUsed ? narrowRequest(words, listed.map((i) => i.id), new Set(fresh.map((i) => i.id))) : undefined;
    const text = own ?? partsRequestText(vehicle as Vehicle, fresh, { diagrams: !isUsed && sheets.length > 0, used: isUsed, photos: !isUsed && pics.length > 0, from: garageSigner(settings) });
    const key = `ask:${orderId}:${batch}:${sup.id}`;
    // Asked when it goes: an answer is looked for after it.
    const ask: PartAsk = { id: `${batch}:${sup.id}`, supplierId: sup.id, phone, at: later ? new Date(later).toISOString() : nowIso(), items: fresh.map((i) => i.id), names: askNames(fresh), text, ...(own ? { edited: true as const } : {}), via: 'server', key, used: isUsed || undefined };
    asks.push(ask);
    items.push({ key, phone, gap: s.ask.gapSec, title: `#${order.number} · ${sup.name}`, parts: [{ text }, ...files, ...pics.map((media) => ({ media }))], ask: { orderId, ask }, ...(later ? { after: later } : {}) });
  }
  if (!items.length) return { asked: 0, noNumber, noWa, queued: false, already, onlyNew };
  // v1.10: in turn — the first now (or at its time), each next one a supplier's time later and held by the server while one
  // before it speaks; the job keeps the queue, any open device settles it as the answers come.
  let turn: AskTurns | undefined;
  if (x.turns && x.seen && items.length > 1) {
    if (!waStore().status?.turns) throw new AppError('turns.oldServer');
    const start = later ?? Date.now();
    let prev = start;
    for (const [k, it] of items.entries()) {
      if (!k) continue;
      prev = turnAt(prev, x.turns);
      it.after = prev;
      it.gate = { keys: items.slice(0, k).map((p) => p.key), phones: items.slice(0, k).map((p) => p.phone ?? ''), since: start, min: x.turns };
      asks[k].at = new Date(prev).toISOString();
    }
    const lines = (await db.items.bulkGet(listed.map((i) => i.id))).filter((i): i is OrderItem => !!i);
    turn = { id: batch, at: nowIso(), min: x.turns, parts: listed.map((i) => i.id), steps: items.map((it, k) => ({ supplierId: asks[k].supplierId, ask: asks[k].id, key: it.key, phone: it.phone ?? '' })), seen: lines.flatMap((i) => (i.offers ?? []).map((o) => o.id)) };
  }
  const went = await queueWa(items, { confirmed: !!x.seen });
  // Kept on the job only once it went (audit 27/11): a request dropped in «Проверить и отправить» is not «asked» —
  // `keepSentAsks` keeps it at «Отправить». Handed over already (seen in the sheet, or no review on this device) — kept now.
  // (A request handed over is «спрошен» — one the server then failed or dropped is not: `askedOnJob` reads its state, v1.09.)
  // v1.151: one that went nowhere (`none` — no garage WhatsApp on this device) is not «спрошен · ждём ответа»: not kept, said back.
  const gone = items.filter((it) => !NOWHERE.has(went.find((w) => w.key === it.key)?.state ?? ''));
  const lost = suppliers.filter((s) => items.some((it) => !gone.includes(it) && it.ask?.ask.supplierId === s.id)).map((s) => s.name);
  await keepSentAsks(gone.filter((it) => went.find((w) => w.key === it.key)?.state !== 'confirm'));
  if (turn && gone.length) {
    const t = turn;
    await db.transaction('rw', db.orders, async () => {
      const o = await db.orders.get(orderId);
      if (o) await db.orders.update(orderId, { askTurns: [...(o.askTurns ?? []), t].slice(-6) });
    });
  }
  return { asked: turn ? Math.min(1, gone.length) : gone.length, noNumber, noWa, queued: went.some((w) => w.state === 'confirm'), already, onlyNew, ...(turn && gone.length ? { next: items[1].after } : {}), ...(lost.length ? { notSent: lost } : {}) };
}
/** Where a message is when it went nowhere. */
const NOWHERE: ReadonlySet<string> = new Set(['none', 'failed', 'dropped']);

/** The supplier requests among what really went (audit 27/11): each kept on its job, its answer looked for after it. */
export async function keepSentAsks(items: OutItem[]): Promise<void> {
  const byJob = new Map<string, PartAsk[]>();
  for (const it of items) if (it.ask) byJob.set(it.ask.orderId, [...(byJob.get(it.ask.orderId) ?? []), it.ask.ask]);
  for (const [orderId, asks] of byJob) await keepAsks(orderId, asks);
  askPhones = undefined;
}

/** The request opened by hand (the supplier's chat by its link, the list in it): its answer is read the same way. */
export async function recordLinkAsk(orderId: string, supplierId: string, items: OrderItem[], text: string): Promise<void> {
  const sup = await db.suppliers.get(supplierId);
  const phone = sup ? phoneOf(sup) : '';
  if (!phone || !items.length) return;
  await keepAsks(orderId, [{ id: `${uid().slice(0, 8)}:${supplierId}`, supplierId, phone, at: nowIso(), items: items.map((i) => i.id), names: askNames(items), text, via: 'link' }]);
}

/** The parts by the names a request's lines are read by (domain/requestEdit.ts). */
export const askNamed = (items: OrderItem[]) => items.map((i) => ({ id: i.id, name: itemTitle(i, 'en') }));
/** The parts' names as asked (v1.137). */
const askNames = (items: OrderItem[]): Record<string, string> => Object.fromEntries(items.map((i) => [i.id, itemTitle(i, 'en')]));

async function keepAsks(orderId: string, asks: PartAsk[]) {
  const order = await db.orders.get(orderId);
  if (!order) return;
  // The last 30 requests of a job are kept (their answers with them).
  await db.orders.update(orderId, { asks: [...(order.asks ?? []), ...asks].slice(-30) });
  askPhones = undefined;
}

/* ---------- The answers ---------- */

/**
 * The numbers whose message is read at once (v0.80.2): those asked and not yet past their five days — and (v1.28) every
 * supplier of the base while a job still needs parts: the manager asks in the chat by hand too, and until v1.28 such an
 * answer waited for the supplier's next request through the app (measured on the garage's data, 02/12: 20–50 minutes, once
 * eight days). A message from anyone else is not a supplier's answer — nothing is read for it. Kept a minute (a busy account
 * writes every few seconds); a new request puts it aside at once.
 */
let askPhones: { at: number; set: Set<string> } | undefined;
async function openAskPhones(): Promise<Set<string>> {
  if (askPhones && Date.now() - askPhones.at < 60_000) return askPhones.set;
  const orders = await openOrders();
  const set = new Set(asksOf(orders).map((x) => x.ask.phone));
  for (const p of (await handPhones(orders)).keys()) set.add(p);
  askPhones = { at: Date.now(), set };
  return set;
}

/** The suppliers of the base by their numbers — those asked by hand in their chat are read (only while a job needs parts). */
async function handPhones(orders: Order[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!orders.length) return out;
  const items = await whereAnyOf(db.items, 'orderId', orders.map((o) => o.id));
  const needs = items.some((i) => i.kind === 'part' && (!i.procurementStatus || i.procurementStatus === 'needed') && !i.customerSupplied);
  // v1.113: the shops an order went to these days — what they say of it (when it comes, its return) is read too
  const since = new Date(Date.now() - 5 * 24 * 3600_000).toISOString();
  const ordered = new Set(items.flatMap((i) => (i.supplierId && (i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit') && (i.orderedAt ?? '') > since ? [i.supplierId] : [])));
  if (!needs && !ordered.size) return out;
  for (const s of await wholeTable(db.suppliers)) {
    if (s.archivedAt || (!needs && !ordered.has(s.id))) continue;
    for (const p of [waDigits(s.whatsapp), waDigits(s.phone)]) if (p && !out.has(p)) out.set(p, s.id);
  }
  return out;
}

const openOrders = () => db.orders.where('stage').noneOf(['closed', 'cancelled']).toArray();

/** Requests still worth reading answers to: five days, a job not closed. */
function asksOf(orders: Order[]): { order: Order; ask: PartAsk }[] {
  const since = Date.now() - 5 * 24 * 60 * 60_000;
  return orders.flatMap((order) => (order.asks ?? []).filter((a) => Date.parse(a.at) > since).map((ask) => ({ order, ask })));
}

/** The open jobs as a supplier's chat is read against them (v1.04): their cars, their lines a supplier is asked about. */
async function threadJobs(orders: Order[]): Promise<ThreadJob[]> {
  const [vehicles, items] = await Promise.all([db.vehicles.bulkGet([...new Set(orders.map((o) => o.vehicleId))]), whereAnyOf(db.items, 'orderId', orders.map((o) => o.id))]);
  const car = new Map(vehicles.filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  return orders.map((o) => {
    const v = car.get(o.vehicleId);
    return {
      orderId: o.id,
      vin: v?.vin?.trim().toUpperCase() || undefined,
      make: v?.make,
      model: v?.model,
      lines: items
        .filter((i) => i.orderId === o.id && i.kind !== 'labor' && i.kind !== 'discount')
        .map((i) => ({ id: i.id, name: lineName((i.titleEn || i.titleRu || '').trim()), open: (!i.procurementStatus || i.procurementStatus === 'needed') && !i.customerSupplied })),
    };
  });
}

/**
 * The messages this device has decided on and put nowhere (v1.04): not read again — a message with digits would ask the
 * AI each time. Eight days, on the device (what was put on a job is kept on the job: `PartAsk.replies`).
 */
const READ_KEY = 'mygarage.waAsk.read';
let readMemo: Map<string, number> | undefined;
function readHere(): Map<string, number> {
  if (readMemo) return readMemo;
  readMemo = new Map();
  try {
    for (const [id, t] of Object.entries(JSON.parse(localStorage.getItem(READ_KEY) ?? '{}') as Record<string, number>)) readMemo.set(id, t);
  } catch {
    // no storage (tests): this run only
  }
  return readMemo;
}
function keepRead() {
  const memo = readHere();
  const since = Date.now() - 8 * 24 * 60 * 60_000;
  for (const [id, t] of memo) if (t < since) memo.delete(id);
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(Object.fromEntries(memo)));
  } catch {
    // no storage
  }
}
/** Tests: every device starts with nothing decided. */
export function resetWaReplies() {
  readMemo = new Map();
  try {
    localStorage.removeItem(READ_KEY);
  } catch {
    // no storage
  }
}

/**
 * A request's answers kept with it (`PartAsk.replies`): the newest `KEEP_REPLIES` by their time. v1.72.1 (the owner's note №55:
 * «такие всплывающие оповещения приходят… я их уже посмотрел, после перезагрузки снова приходят»): a request whose supplier
 * wrote more than twelve times lost its oldest answers from the list — and read them again at every reading (the start, the
 * way back to the app, every 5 min): their old prices back on the lines, «💲 цены» told again. The chat is read in time order,
 * so a message older than all of a full list was read when they were.
 */
export const KEEP_REPLIES = 12;
export function readAlready(ask: Pick<PartAsk, 'replies'>, msg: { id: string; t: number }): boolean {
  const kept = ask.replies ?? [];
  if (kept.some((r) => r.id === msg.id)) return true;
  return kept.length >= KEEP_REPLIES && msg.t < Math.min(...kept.map((r) => Date.parse(r.at)));
}
/** A request's answers with one more: in their time order, the newest `KEEP_REPLIES`. */
export function withReply(replies: PartAsk['replies'], r: NonNullable<PartAsk['replies']>[number]): NonNullable<PartAsk['replies']> {
  return [...(replies ?? []).filter((x) => x.id !== r.id), r].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-KEEP_REPLIES);
}

/** The offer kept for a part, from a parsed one. */
function offerOf(o: ReturnType<typeof parseReply>['lines'][number]['offers'][number], ctx: { msg: string; supplierId: string; n: string; vat: 'net' | 'gross'; vatBp: number; ai?: boolean }): PartOffer {
  return {
    ...(ctx.ai ? { ai: true as const } : {}),
    id: ctx.n,
    kind: o.kind,
    costFils: o.na ? undefined : netUnit(o, ctx.vat, ctx.vatBp),
    supplierId: ctx.supplierId,
    days: o.days,
    msg: ctx.msg,
    unsure: !o.kindSaid && !o.na ? true : undefined,
    na: o.na ? true : undefined,
    brand: o.brand,
    note: o.note ?? (o.pending ? 'checking' : undefined),
  };
}

/*
 * v1.28 (the owner, 02/12: «поставщик написал цены, а приложение заметило аж через несколько минут… нужна моментальность»):
 * the chats are read one at a time from a queue, and the chat a message has just come from goes first — before the rest of a
 * reading of all the requests (at the start, on the way back to the app, every few minutes). Until v1.28 a message heard
 * during such a reading waited for it to end, then for a second whole one: measured on the garage's data, most prices were on
 * the job 5–10 s after the message, some 2–4 minutes.
 */
/** Chats to read before anything else: a message has just come from these numbers. */
const urgent = new Set<string>();
/** All the requests to be read (the start, the way back, the timer). */
let wholePass = false;
let reading: Promise<number> | undefined;
let lastWhole = 0;

/**
 * The answers to the open requests read: each supplier's chat once, the messages after the request that were not read
 * yet; their prices put on the lines. `phones` — these suppliers' chats, first (a message just came from one); none — all.
 * The promise ends when everything asked for, here and meanwhile, has been read.
 */
export function readReplies(phones?: string[]): Promise<number> {
  if (phones) for (const p of phones) urgent.add(p);
  else wholePass = true;
  // (a reading going on: its lanes waiting for work take this)
  wakeLanes();
  return (reading ??= drain().finally(() => {
    reading = undefined;
    // v1.10: what was read moves the queues of suppliers asked in turn
    void settleTurns().catch(() => undefined);
    // asked for while it was ending
    if (urgent.size || wholePass) void readReplies([]);
  }));
}

type Open = { order: Order; ask: PartAsk };

/** What a chat is read against: the settings, the open jobs, their requests by number, the suppliers asked by hand. */
interface ReadCtx {
  settings: Awaited<ReturnType<typeof getSettings>>;
  s: ReturnType<typeof waAutoOf>;
  orders: Order[];
  byPhone: Map<string, Open[]>;
  hand: Map<string, string>;
  jobs: ThreadJob[];
}
async function readCtx(): Promise<ReadCtx | undefined> {
  const settings = await getSettings();
  const s = waAutoOf(settings.waAuto);
  if (!s.ask.read || !waReady()) return undefined;
  const orders = await openOrders();
  const byPhone = new Map<string, Open[]>();
  for (const x of asksOf(orders)) byPhone.set(x.ask.phone, [...(byPhone.get(x.ask.phone) ?? []), x]);
  const [hand, jobs] = await Promise.all([handPhones(orders), threadJobs(orders)]);
  return { settings, s, orders, byPhone, hand, jobs };
}

/**
 * v1.81 (the owner: «ускорить догон… ответов поставщиков — по 2–3 чата одновременно»): up to `REPLY_LANES` suppliers' chats read at
 * once — the slow part is the chat brought from WhatsApp and, now and then, the AI (a voice message, a picture, a message the rules
 * could not read); never one chat twice at once; what is written onto the jobs — one at a time (`answer`).
 */
export const REPLY_LANES = 3;
/** Lanes waiting for work: woken when a chat is asked for or a lane is done with one. */
const idle = new Set<() => void>();
function wakeLanes() {
  for (const go of idle) go();
  idle.clear();
}

/** The queue read through: the urgent chats first, each against what is on the jobs now; then the rest of a whole reading. */
async function drain(): Promise<number> {
  let priced = 0;
  let stop = false;
  let pass: { ctx: ReadCtx; phones: string[]; at: number } | undefined;
  /** A whole reading's jobs being read (the lanes wait for it). */
  let making: Promise<void> | undefined;
  /** When each chat's last reading began. */
  const readAt = new Map<string, number>();
  const busy = new Set<string>();
  /** One chat read; `ctx` — the whole reading's, or none: read against what is on the jobs now. */
  const read = async (phone: string, ctx?: ReadCtx) => {
    busy.add(phone);
    readAt.set(phone, Date.now());
    try {
      const now = ctx ?? (await readCtx());
      if (!now) {
        urgent.clear();
        stop = true;
        return;
      }
      // (counted after the reading: `priced += await …` would add to the count as it was before it)
      const got = await readChat(phone, now);
      priced += got;
    } catch {
      // this chat another time (the next message, the next reading) — the others go on
    } finally {
      busy.delete(phone);
      wakeLanes();
    }
  };
  const lane = async (): Promise<void> => {
    for (;;) {
      if (stop) return;
      // A chat a message has just come from — not one being read right now (read again once that reading is done).
      const hot = [...urgent].find((p) => !busy.has(p));
      if (hot !== undefined) {
        urgent.delete(hot);
        await read(hot);
        continue;
      }
      if (wholePass) {
        wholePass = false;
        lastWhole = Date.now();
        making = (async () => {
          const ctx = await readCtx().catch(() => undefined);
          if (!ctx) stop = true;
          else pass = { ctx, phones: [...new Set([...ctx.byPhone.keys(), ...handSpoke(ctx)])], at: Date.now() };
        })();
      }
      if (making) {
        const was = making;
        await was;
        if (making === was) making = undefined;
        wakeLanes();
        continue;
      }
      const at = pass?.phones.findIndex((p) => !busy.has(p)) ?? -1;
      if (pass && at >= 0) {
        const [next] = pass.phones.splice(at, 1);
        // read since this reading began (a message came from it meanwhile): not again
        if ((readAt.get(next) ?? 0) >= pass.at) continue;
        await read(next, pass.ctx);
        continue;
      }
      // Nothing to take: done when no lane is reading; else wait — a lane done may leave its chat asked again.
      if (!busy.size) return;
      await new Promise<void>((go) => idle.add(go));
    }
  };
  await Promise.all(Array.from({ length: REPLY_LANES }, lane));
  keepRead();
  return priced;
}

/**
 * One supplier's chat read (v1.04, the owner: «ИИ не понимает контекста ответов поставщиков и присваивает большинство из них
 * к не тем заказам»): as the conversation it is (domain/supplierThread.ts) — each of their messages goes to the request the
 * talk before it was about, or nowhere; until v1.04 a message without a quote went to the request sent last, and, once its
 * job was closed, was read again onto another one. v1.28: a supplier with no request through the app is read too — parts
 * asked by hand in the chat.
 */
async function readChat(phone: string, ctx: ReadCtx): Promise<number> {
  const asks = ctx.byPhone.get(phone) ?? [];
  const supplierId = asks.length ? [...asks].sort((a, b) => Date.parse(b.ask.at) - Date.parse(a.ask.at))[0].ask.supplierId : ctx.hand.get(phone);
  if (!supplierId) return 0;
  let chat = chatOfPhone(phone)?.id;
  if (!chat) {
    try {
      const r = await numberOnWa(phone);
      chat = r.ok ? r.chat : undefined;
    } catch {
      chat = undefined;
    }
  }
  if (!chat) return 0;
  let msgs: WaMessage[];
  try {
    msgs = (await fetchChatMessages(chat, 100)).sort((a, b) => a.t - b.t);
  } catch {
    return 0;
  }
  const { orders, jobs, settings, s } = ctx;
  // v1.113: his answers to our order and to «is your price still the same?» — on the ordered lines, on his prices
  const asked = await oneAtATime('wa-replies', () => readShopAnswers(msgs, supplierId, orders)).catch((): ShopAnswers => ({ still: new Map(), told: new Set() }));
  const mine = ownLines(ourShopWords(msgs));
  const memo = readHere();
  const threads = readThreads(
    msgs.map((m) => ({ id: m.id, t: m.t, me: m.me, text: m.text, quote: m.quote ? { id: m.quote.id, text: m.quote.text } : undefined })),
    // (the questions about old prices are read by `readShopAnswers`: kept as requests they would cut the first request's talk short)
    asks.filter((x) => !x.ask.id.startsWith('s:')).map((x) => ({ id: x.ask.id, orderId: x.order.id, at: Date.parse(x.ask.at), text: x.ask.text, items: x.ask.items })),
    jobs,
  );
  const seen = new Set(asks.flatMap((a) => (a.ask.replies ?? []).map((r) => r.id)));
  let priced = 0;
  for (const raw of msgs) {
    if (raw.me || seen.has(raw.id) || memo.has(raw.id)) continue;
    // «1 hour», «7 days return», «14» to our order: no part's price
    if (asked.told.has(raw.id)) {
      memo.set(raw.id, raw.t);
      continue;
    }
    // v1.113: to «is your price still the same?» — by that question's own job and list, whatever request the talk before it was about
    // — unless he named another car («Patrol 450»)
    let q = asked.still.get(raw.id);
    const talk = threads.get(raw.id);
    const inTalk = talk?.ask ? asks.find((a) => a.ask.id === talk.ask) : talk?.chat ? byHand(talk.chat, orders, phone, supplierId) : undefined;
    if (q && talk?.why === 'car' && inTalk?.order.id !== q.order.id) q = undefined;
    let x = q ? openOf(q, orders, phone, supplierId) : inTalk;
    // About no request of ours (another car, parts asked by hand of no open job, nothing said before it): put nowhere.
    if (!x || raw.t < Date.parse(x.ask.at) - 60_000) continue;
    // Read already for its request (v1.72.1: older than all of a full list of its answers too).
    if (readAlready(x.ask, raw)) continue;
    // Audit 27/11: an answer said aloud (a voice message up to 3 minutes) or shown (a photo of the price list, a
    // screenshot of their system, a PDF quotation) — written down by the garage's AI, then read as words by the rules.
    const heard = await heardOf(raw);
    if (heard === null) {
      memo.set(raw.id, raw.t);
      continue;
    }
    const m = heard ? { ...raw, text: heard } : raw;
    if (!(m.text ?? '').trim()) continue;
    // (his voice or his photo turned out to be about something else)
    if (q && heard && aboutOther(heard, q)) {
      q = undefined;
      x = inTalk;
      if (!x || raw.t < Date.parse(x.ask.at) - 60_000 || readAlready(x.ask, raw)) continue;
    }
    const th = q ? undefined : talk;
    const how = heard ? heardHow(raw) : undefined;
    const got = await answer(x, { id: m.id, t: m.t, text: m.text ?? '', quote: m.quote?.text, how }, th, settings, s, { heard: !!heard, context: contextOf(msgs, threads, raw), mine, still: q });
    if (got === undefined) {
      memo.set(raw.id, raw.t);
      continue;
    }
    seen.add(raw.id);
    priced += got;
    // v0.97: the prices told at once — the supplier, the car, the lines with their prices.
    if (got > 0) {
      const now = await db.orders.get(x.order.id);
      const ask = now?.asks?.find((a) => a.id === x.ask.id);
      if (now && ask && (await pricesNews({ order: now, ask }, m.id).catch(() => false))) void quoteNews(now.id).catch(() => false);
    }
  }
  return priced;
}

/**
 * Suppliers asked by hand who spoke last in their chat these two days (the chats' list as this device has it): read with all
 * the requests — an answer that came while no app was open.
 */
function handSpoke(ctx: ReadCtx): string[] {
  const since = Date.now() - 2 * 24 * 3600_000;
  return waStore()
    .chats.filter((c) => !c.group && !!c.phone && ctx.hand.has(c.phone) && c.t > since && c.last && !c.last.me)
    .map((c) => c.phone);
}

/** How a message's words came when the AI wrote them down: said aloud, a picture, a PDF. */
function heardHow(m: WaMessage): 'voice' | 'photo' | 'file' {
  const kind = kindOf(m.type);
  return kind === 'voice' || kind === 'audio' ? 'voice' : kind === 'photo' ? 'photo' : 'file';
}

/** Our question about old prices as a request of its own (v1.113): its job, its parts in its order; kept once its answer gives something. */
function openOf(q: Asked, orders: Order[], phone: string, supplierId: string): Open | undefined {
  const order = orders.find((o) => o.id === q.order.id);
  if (!order) return undefined;
  const id = `s:${msgKey(q.msg).slice(-16)}:${supplierId}`;
  return { order, ask: order.asks?.find((a) => a.id === id) ?? { id, supplierId, phone, at: new Date(q.at).toISOString(), items: q.parts.map((p) => p.item.id), text: q.text, via: 'chat' } };
}

/** A request asked by hand in the chat (v1.04): kept on its job only once its answer gives something. */
function byHand(c: NonNullable<Thread['chat']>, orders: Order[], phone: string, supplierId: string): Open | undefined {
  const order = orders.find((o) => o.id === c.orderId);
  if (!order) return undefined;
  const id = `c:${msgKey(c.msg).slice(-16)}:${supplierId}`;
  const kept = order.asks?.find((a) => a.id === id);
  return { order, ask: kept ?? { id, supplierId, phone, at: new Date(c.at).toISOString(), items: c.items, text: c.text, via: 'chat' } };
}

/** The talk of the message's own thread just before it (the AI's context): a few lines, who said each. */
function contextOf(msgs: WaMessage[], threads: Map<string, Thread>, m: WaMessage): string[] {
  const th = threads.get(m.id);
  const key = th?.ask ?? th?.chat?.msg;
  if (!key) return [];
  const before = msgs.filter((x) => x.t <= m.t && x.id !== m.id).slice(-30);
  return before
    .filter((x) => {
      const t = threads.get(x.id);
      return (t?.ask ?? t?.chat?.msg) === key;
    })
    .slice(-6)
    .map((x) => `${x.me ? 'G' : 'S'}: ${(x.text ?? '').trim().replace(/\s+/g, ' ').slice(0, 140) || `[${kindOf(x.type)}]`}`);
}

/**
 * One message of a supplier read for the request its thread is (v1.04): by the rules, with what the talk before it was
 * about; the AI only when the rules placed nothing and it has digits (then with the talk, and only prices it says).
 * `undefined` — nothing for this request (nothing kept, not read again here).
 */
async function answer(
  x: Open,
  m: Said & { quote?: string },
  th: Thread | undefined,
  settings: Awaited<ReturnType<typeof getSettings>>,
  s: ReturnType<typeof waAutoOf>,
  /** `mine` — our own order's lines (`ownLines`); `still` — the question about old prices it answers (v1.113). */
  o: { heard: boolean; context: string[]; mine?: ReadonlySet<string>; still?: Asked },
): Promise<number | undefined> {
  const order = await db.orders.get(x.order.id);
  if (!order) return undefined;
  const stored = order.asks?.find((a) => a.id === x.ask.id);
  if (stored && readAlready(stored, m)) return 0;
  const { lines, car } = await linesOf({ order, ask: x.ask });
  const v = await db.vehicles.get(order.vehicleId);
  const focus = focusIndexes(th, x.ask.items);
  // v1.94: and what the chat says around it — their «no» right after the request, the kind our question asked, our own words
  let parsed: ParsedReply & { ai?: true } = parseReply(m.text, lines, { make: v?.make, car, focus, direct: th?.direct, kind: th?.kind, sent: x.ask.text, mine: o.mine });
  // A list longer than this request: another request's answer.
  if (parsed.other) return undefined;
  // v1.94: a kind alone is about the lines the talk was about («Ball joint original ?» — «ORIGINAL»)
  if (focus?.length) parsed = { ...parsed, focus };
  // …and to the prices of the message our question quoted («Original right ?» on «cvt coming 60+tax» — «yes»)
  if (th?.kindMsg) parsed = { ...parsed, kindMsg: th.kindMsg };
  if (o.heard) {
    parsed = { ...parsed, ai: true };
    // A voice message with only «no have» in it and no line named (the card machine, the account): not about the parts.
    if (parsed.lines.length && parsed.lines.every((l) => l.offers.every((of) => of.na)) && !lines.some((l) => namesLine(m.text, l.name))) parsed = { ...parsed, lines: [] };
  }
  // v1.113: said to «is your price still the same?» — about those lines' old prices
  const still = o.still?.parts.flatMap((p) => { const index = x.ask.items.indexOf(p.item.id); return index < 0 ? [] : [{ index, fils: p.fils, kind: p.kind }]; });
  if (still) {
    // Put only when all of it is understood (domain/supplierReply.ts `plainAnswer`); and not «20 more», nor the sum of two pieces.
    const brands = parsed.lines.flatMap((l) => l.offers.flatMap((of) => of.brand ?? []));
    const plain = plainAnswer(m.text, still.map((p) => lines[p.index]?.name ?? ''), { mine: o.mine, brands, car: v?.make });
    const wrong = parsed.lines.some((l) => {
      const p = still.find((y) => y.index === l.index);
      const q = lines[l.index]?.qty ?? 1;
      return l.offers.some((of) => {
        if (of.unitFils === undefined || !p?.fils || (of.kindSaid && of.kind !== p.kind)) return false;
        return notThePrice(m.text, of.unitFils, p.fils) || (/increas/i.test(m.text) && of.unitFils <= p.fils) || (q > 1 && Math.abs(of.unitFils - p.fils * q) < Math.abs(of.unitFils - p.fils));
      });
    });
    if (!plain || wrong) return undefined;
    parsed = { ...parsed, still };
  }
  // The app's own rules placed nothing and there are digits in it (v0.86): the AI reads it — with the talk before it.
  // v1.94: only digits that may be a price (not a time, a phone, «1 inner», bank details — read in the garage's chats 18/12:
  // 79 such questions in three weeks, a third of them about nothing)
  if (!parsed.lines.length && !o.heard && saysPrice(m.text, lines, { make: v?.make, car, sent: x.ask.text })) parsed = { ...((await aiRead(m, lines, car, focus, o.context)) ?? parsed), ...(still ? { still } : {}) };
  // Asked by hand: kept on the job only for an answer that gives something.
  if (!stored && !parsed.lines.length) return undefined;
  // v1.81: the chats are read a few at once — what goes onto the jobs, one at a time (two suppliers answering the same job at the
  // same moment: neither writes its answer over the other's).
  return oneAtATime('wa-replies', async () => {
    if (!stored && !(await db.orders.get(order.id))?.asks?.some((a) => a.id === x.ask.id)) await keepAsks(order.id, [x.ask]);
    return applyReply(order.id, x.ask.id, m, parsed, settings, s);
  });
}

/** A request's lines, as the request lists them (the line's own order). */
async function linesOf(x: { order: Order; ask: PartAsk }): Promise<{ items: OrderItem[]; lines: AskLine[]; car: string }> {
  const items = (await db.items.bulkGet(x.ask.items)).filter((i): i is OrderItem => !!i);
  const ordered = x.ask.items.map((id) => items.find((i) => i.id === id)).filter((i): i is OrderItem => !!i);
  const v = await db.vehicles.get(x.order.vehicleId);
  return { items, lines: askLines(ordered), car: [v?.make, v?.model].filter(Boolean).join(' ') };
}

/**
 * The AI's reading of a supplier's message (v0.86, the owner: «если поставщик дал цены, ИИ должен понимать, к какому заказу
 * относится, и в этом заказе заполнять цены закупок, но чтобы я понимал, что ИИ это заполнил»): only a message with digits
 * in which the rules placed nothing. v1.04 — the request is the one the chat's talk says (the AI does not choose among
 * jobs), the AI sees that talk and what it was about, and a price it gives is taken only when the message says that
 * number (one piece's, or the line's quantity's) — kept as read by the AI (`PartOffer.ai`, `OrderItem.costAi`).
 */
async function aiRead(m: { text: string; quote?: string }, lines: AskLine[], car: string, focus: number[] | undefined, context: string[]): Promise<(ParsedReply & { ai: true }) | undefined> {
  const id = 'A';
  const r = await aiReadReply(m.text, m.quote ?? '', [{ id, car, lines: lines.map((l) => `${l.name}${l.qty > 1 ? ` × ${l.qty}` : ''}`) }], { context, focus: focus?.map((i) => i + 1) });
  if (!r || r.ask !== id || !r.lines.length) return undefined;
  const said = numbersSaid(m.text);
  const says = (p: number, qty: number) => said.some((n) => Math.abs(n - p) < 0.01 || Math.abs(n - p * qty) < 0.01);
  const kept: AiReply = {
    ...r,
    lines: r.lines
      .filter((l) => l.n >= 1 && l.n <= lines.length)
      .map((l) => ({ ...l, offers: l.offers.filter((of) => of.na || (of.price >= 1 && says(of.price, lines[l.n - 1].qty || 1))) }))
      .filter((l) => l.offers.length),
  };
  return kept.lines.length ? { ...fromAi(kept), ai: true } : undefined;
}

/** The AI's lines as the rules give theirs. */
function fromAi(r: AiReply): ParsedReply {
  const vat = r.vat === 'incl' ? 'gross' : r.vat === 'excl' ? 'net' : 'unsaid';
  return {
    lines: r.lines.map((l) => ({
      index: l.n - 1,
      offers: l.offers.map((o) => ({
        kind: o.kind || 'aftermarket',
        kindSaid: !!o.kind,
        unitFils: o.na ? undefined : Math.round(o.price * 100),
        vat,
        brand: o.brand || undefined,
        na: o.na || undefined,
      })),
    })),
    unmatched: [],
  };
}

/**
 * The words of a supplier's answer that has none of its own (audit 27/11): a voice message (≤ 3 min) heard, a picture or a
 * PDF quotation (≤ 4 MB) whose caption gives no price — written down by the AI (its caption first). Else nothing: the
 * AI is asked only about such a message, once (`PartAsk.replies`).
 * v1.13: `null` — the AI heard or looked and found nothing (a photo of a part, a voice with no words): the message is
 * done with (until v1.13 it was asked again at every reading — every 15 minutes, on every device: half of the AI's
 * pictures a day); undefined — not asked, or the AI did not answer (asked again later).
 */
async function heardOf(raw: WaMessage): Promise<string | null | undefined> {
  const kind = kindOf(raw.type);
  const own = (raw.text ?? '').trim();
  if (!own && (kind === 'voice' || kind === 'audio') && (raw.file?.sec ?? 0) <= 180) {
    const h = await aiVoiceText(raw.id, 'ru', 'english');
    return h ? (h.english || h.text).trim() || null : undefined;
  }
  const pdf = kind === 'file' && /pdf/i.test(raw.file?.mime ?? '') && (raw.file?.size ?? 0) <= 4_000_000;
  if ((kind === 'photo' || pdf) && !/\d/.test(own)) {
    const seen = await aiPictureText(raw.id);
    return seen ? [own, seen].filter(Boolean).join('\n') : seen === '' ? null : undefined;
  }
  return undefined;
}

/**
 * One message of a supplier put on the request it answers: its prices as offers, its words kept with the request.
 * v1.04: a newer answer of the supplier for a line replaces his earlier offer of the same kind («ALL PRICES NOT SAME» and
 * the list again), and a cost (and the customer's price) the answers put follows it while nobody has changed it.
 */
/** Who is told when a newer answer moves a draft's price the answers put (v1.18.4, Б6). */
const answerMoved = new Set<(orderId: string, itemId: string, who?: string) => void>();
export function onAnswerMoved(f: (orderId: string, itemId: string, who?: string) => void): () => void {
  answerMoved.add(f);
  return () => answerMoved.delete(f);
}

/** A supplier's message as it is read: its words (written down by the AI for a voice message or a picture — `how`). */
type Said = { id: string; t: number; text: string; how?: 'voice' | 'photo' | 'file' };

async function applyReply(orderId: string, askId: string, m: Said, parsed: ParsedReply & { ai?: true }, settings: Awaited<ReturnType<typeof getSettings>>, s: ReturnType<typeof waAutoOf>): Promise<number> {
  const order = await db.orders.get(orderId);
  const ask = order?.asks?.find((a) => a.id === askId);
  if (!order || !ask || readAlready(ask, m)) return 0;
  const items = (await db.items.bulkGet(ask.items)).filter((i): i is OrderItem => !!i);
  const ai = !!parsed.ai;
  // (v1.94: or «YES» to our «Original?» — `kindAll` of a message that placed nothing)
  const kind = parsed.lines.length ? undefined : (parsed.kindAll ?? kindOnly(m.text));
  // When each earlier answer on this job was said (an offer older than this message may be replaced by it).
  const said = new Map((order.asks ?? []).flatMap((a) => (a.replies ?? []).map((r) => [r.id, Date.parse(r.at)] as const)));
  let priced = 0;
  // v1.28: lines the message put something on (a price, «not available», the kind)
  let placed = 0;
  const short = m.id.slice(-10);
  for (const [n, itemId] of ask.items.entries()) {
    const item = items.find((i) => i.id === itemId);
    if (!item) continue;
    let offers = [...(item.offers ?? [])];
    const before = JSON.stringify(offers);
    const mine = (o: PartOffer) => o.supplierId === ask.supplierId && !!o.msg && (ask.replies ?? []).some((r) => r.id === o.msg);
    // «original» on its own: the kind of what this supplier said last without one.
    const asked = (o: PartOffer) => !parsed.kindMsg || (!!o.msg && msgKey(o.msg) === msgKey(parsed.kindMsg));
    if (kind && (!parsed.focus || parsed.focus.includes(n))) offers = offers.map((o) => (mine(o) && o.unsure && asked(o) ? { ...o, kind, unsure: undefined } : o));
    let line = parsed.lines.find((l) => l.index === n);
    // v1.113: what he says to «is your price still the same?» is about that very price — a number takes its place, of its kind; «not
    // available» — it is no more. What he offered besides stays.
    const old = line && parsed.still?.find((s) => s.index === n);
    const again = !!old;
    // (what he said later of that price — «sorry, available» — stands)
    const since = (o: PartOffer) => !!o.still && Date.parse(o.still) > m.t;
    const sold = old ? askedOffers({ offers }, old, ask.supplierId, order.asks, new Date(m.t).toISOString()).filter((o) => !since(o)) : [];
    // (one bare number; of two — «230/120» — which is of which was not said)
    const one = (line?.offers.filter((o) => !o.kindSaid && !o.na && o.unitFils !== undefined).length ?? 0) <= 1;
    if (line && old && one && (sold.length || old.kind)) line = { ...line, offers: line.offers.map((o) => (o.kindSaid || (!o.na && o.unitFils === undefined) ? o : { ...o, kind: sold[0]?.kind ?? old.kind!, kindSaid: !sold[0]?.unsure, brand: o.brand ?? sold[0]?.brand })) };
    const answered = new Set(line?.offers.some((o) => o.na || o.unitFils !== undefined) ? sold.filter((x) => line!.offers.some((o) => o.kind === x.kind && (one || o.kindSaid))).map((o) => o.id) : []);
    // «na» to the whole request: only for the parts this supplier has not answered.
    if (line && !(parsed.naAll && !again && offers.some(mine))) {
      // v1.72.1: what his newer answer said of a kind stays — an older message read late does not bring his old price back.
      const newer = (kind: PartOffer['kind']) => offers.some((o) => o.supplierId === ask.supplierId && !!o.msg && o.msg !== m.id && (said.get(o.msg) ?? 0) > m.t && o.kind === kind);
      const all = line.offers;
      const keep = all.filter((o) => !newer(o.kind));
      // v1.110 (the calm-decisions audit, A20): «only left» after his price — that price stays, his words go to its note
      const words = keep.length && keep.every((o) => !o.na && !o.pending && o.unitFils === undefined) ? keep[0].note : undefined;
      const hisPrice = (o: PartOffer) => o.supplierId === ask.supplierId && !!o.msg && !o.na && o.costFils !== undefined && (said.get(o.msg) ?? 0) <= m.t;
      const onPrice = !!words && offers.some(hisPrice);
      if (onPrice) offers = offers.map((o) => (hisPrice(o) && !o.note?.includes(words) ? { ...o, note: [o.note, words].filter(Boolean).join(' · ') } : o));
      const fresh = (onPrice ? [] : keep).map((o) => offerOf(o, { msg: m.id, supplierId: ask.supplierId, n: `wa:${short}:${n}:${all.indexOf(o)}`, vat: s.ask.vat, vatBp: item.vatRateBp || settings.vatRateBp, ai }));
      const older = (o: PartOffer) => o.supplierId === ask.supplierId && !!o.msg && o.msg !== m.id && (said.get(o.msg) ?? 0) <= m.t && !since(o) && fresh.some((f) => f.kind === o.kind);
      offers = offers.filter((o) => o.msg !== m.id && !older(o) && !answered.has(o.id));
      offers.push(...fresh);
      if (keep.some((o) => !o.na && !o.pending && o.unitFils !== undefined)) priced++;
    }
    if (JSON.stringify(offers) === before) continue;
    placed++;
    const patch: Partial<OrderItem> = { offers };
    // As set: the line's cost (and its supplier) from the best offer — on a line without a cost yet, or whose cost the
    // answers put and nobody changed since (v1.04); not bought yet.
    const best = bestPriced(offers, s.ask.prefer);
    const byAnswers = !!item.costBy && item.costPriceFils === item.costBy.fils;
    // v1.137 (the audit of 30/12, №21): the customer has the price already — the cost it was made of stays; what the shop asks now is
    // said on the line (`shopNow`), not put silently.
    const given = item.approvalState !== 'draft' && item.costPriceFils !== undefined;
    const now = shopNowOf(item, offers, ask.supplierId);
    if (now !== 'same') {
      const who = now ? (await db.suppliers.get(ask.supplierId))?.name : undefined;
      patch.shopNow = now && { ...now, ...(who ? { who } : {}), at: new Date(m.t).toISOString() };
    }
    const free = !given && (item.costPriceFils === undefined || byAnswers) && (!item.procurementStatus || item.procurementStatus === 'needed') && !item.customerSupplied;
    // v0.98: a job of a request (its autopilot) takes the customer's price too — the quote is to be ready by itself.
    const prices = order.fromChat ? 'price' : s.ask.prices;
    if (best && best.costFils !== undefined && free && (prices === 'cost' || prices === 'price') && (best.costFils !== item.costPriceFils || best.id !== item.costBy?.offer)) {
      patch.costPriceFils = best.costFils;
      patch.supplierId = best.supplierId;
      // v1.113: «без VAT» was the other shop's
      if (item.supplierId && best.supplierId !== item.supplierId && item.purchaseVatFils === 0) patch.purchaseVatFils = undefined;
      // Put by the AI's reading: said so on the line (v0.86).
      patch.costAi = best.ai ? true : undefined;
      // v1.48 (audit У1): the AI's reading put as the cost — counted (typed over by hand later — «edited», services/estimate.ts)
      if (best.ai) aiTrust('reply', 'taken');
      // Whose answer and when — said on the line (v1.18.4, stress audit Б6: the cost and the price moved, unmarked).
      const who = best.supplierId ? (await db.suppliers.get(best.supplierId))?.name : undefined;
      const by: NonNullable<OrderItem['costBy']> = { offer: best.id, fils: best.costFils, kind: best.kind, who, at: new Date(m.t > 1e12 ? m.t : m.t * 1000).toISOString() };
      // …and the customer's price by the garage's markup — a draft line without a price, or with the one the answers put.
      const priceByAnswers = item.costBy?.price !== undefined && item.unitPriceFils === item.costBy.price;
      if (prices === 'price' && item.approvalState === 'draft' && !item.zeroByHand && (!item.unitPriceFils || priceByAnswers)) {
        Object.assign(patch, salePrice(best.costFils, item, settings));
        by.price = patch.unitPriceFils;
        // A price the manager may have seen already, moved by a newer answer: said (the job's screen shows it).
        if (priceByAnswers && patch.unitPriceFils !== item.unitPriceFils) answerMoved.forEach((f) => f(orderId, item.id, who));
      }
      patch.costBy = by;
    }
    try {
      await updateItem(item.id, patch);
    } catch {
      // a line sent to the customer keeps its price: the offers alone
      await updateItem(item.id, { offers, ...('shopNow' in patch ? { shopNow: patch.shopNow } : {}) });
    }
  }
  // The message kept with the request (read once; its words shown on the job's suppliers screen).
  const now = await db.orders.get(orderId);
  const asks = (now?.asks ?? []).map((a) => (a.id === askId ? { ...a, replies: withReply(a.replies, { id: m.id, at: new Date(m.t).toISOString(), text: m.text.slice(0, 400), lines: priced }) } : a));
  await db.orders.update(orderId, { asks });
  const sup = await db.suppliers.get(ask.supplierId);
  // v1.28 (the owner: «скопировать весь текст из чата поставщика и вставить в заметках заказа с отметкой названия поставщика»):
  // the answer's words as written, in the job's notes under the supplier's name — the prices put on the lines and the
  // message they came from, side by side; a price the rules could not place is read there.
  if (copiesToNotes(m.text, placed > 0)) {
    const who = sup?.name?.trim() || chatOfPhone(ask.phone)?.name?.trim() || `+${ask.phone}`;
    await keepSupplierWords(orderId, m.t, m.text, { by: 'supplier', who, supplierId: ask.supplierId, msg: m.id, ...(m.how ? { how: m.how } : {}) }).catch(() => undefined);
  }
  return priced;
}

/* ---------- Running ---------- */

let started = false;
let soon: ReturnType<typeof setTimeout> | undefined;
const waiting = new Set<string>();
/** A message's chat's number: from the event, the chats' list, else the chat's own id («971501234567@c.us»). */
const phoneOfEvent = (ev: { msg: WaMessage; chat?: { phone?: string } | null }): string =>
  ev.chat?.phone || waStore().chats.find((c) => c.id === ev.msg.chat)?.phone || (/^(\d{8,})@c\.us$/.exec(ev.msg.chat)?.[1] ?? '');

/**
 * Once, at the app's start: an answer read the moment it comes (v1.28: 0.6 s after it, ahead of anything else being read —
 * until v1.28 2.5 s, and behind a reading of all the requests); all the open requests as soon as WhatsApp is ready here
 * (until v1.28 a fixed 15 s after the start — WhatsApp not ready by then, the next reading was in 15 minutes), when the app
 * comes back to the screen and its stream to the server opens again (what was said while this device did not hear it), and
 * every 5 minutes (until v1.28 — 15).
 */
export function startWaReplies() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const whole = () => void readReplies().catch(() => undefined);
  onWaEvent((ev) => {
    if (ev.t === 'msg' && !ev.msg.me) {
      const phone = phoneOfEvent(ev);
      if (!phone) return;
      // Only a number asked for parts (or a supplier asked by hand): the rest of the account's messages read nothing (v0.80.2).
      void openAskPhones()
        .then((asked) => {
          if (!asked.has(phone)) return;
          waiting.add(phone);
          clearTimeout(soon);
          soon = setTimeout(() => {
            const list = [...waiting];
            waiting.clear();
            void readReplies(list).catch(() => undefined);
          }, 600);
        })
        .catch(() => undefined);
    }
    // The server did not hear WhatsApp for a moment: what it said meanwhile is read.
    if (ev.t === 'gap') setTimeout(whole, 1500);
  });
  // WhatsApp ready here — at the start, linked again, the server back: everything once.
  let ready = false;
  const look = () => {
    const now = waReady();
    if (now && !ready) setTimeout(whole, 1200);
    ready = now;
  };
  subscribeWa(look);
  look();
  // Back from the background (an iPhone runs nothing there) or the stream open again: what was said meanwhile.
  const back = () => {
    if (waReady() && Date.now() - lastWhole > 20_000) setTimeout(whole, 800);
  };
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && back());
  onStreamBack(back);
  setInterval(() => document.visibilityState === 'visible' && whole(), 5 * 60_000);
}

/** The words of a line as a supplier is asked (the list's own). */
export const askTitle = (i: OrderItem) => itemTitle(i, 'en');
