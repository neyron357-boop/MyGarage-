import { db, uid } from '../db/db';
import { buySum, buyWords, cashShort, clientStep, okFor, openBuy, ownerAskText, ownerStep, type BuyDeal, type BuyOkLine, type BuyPay, type ClientStep, type OpenBuy, type YesBy } from '../domain/buyOk';
import { nowIso } from '../domain/dates';
import { itemTitle } from '../domain/items';
import { STAGES } from '../domain/stages';
import { consentOf } from '../domain/jobStatus';
import { formatPlate } from '../domain/plates';
import { orderable, orderKind, toBuy } from '../domain/supplierOrder';
import type { Customer, EstimateVersion, ItemDecision, Order, OrderEvent, OrderItem, Settings, Stage, Supplier, Vehicle } from '../domain/types';
import { waAutoOf, type WaTarget } from '../domain/waAuto';
import { neverSent, shownQuote } from '../domain/wholeQuote';
import { AppError } from './errors';
import { needMechanic } from './partChecks';
import { agreeLines, reviseLine, syncStage } from './flow';
import { withUndo } from './jobUndo';
import { draftBack, draftToJob, linesBack, onlyMoved, type DraftMoved } from './lineGroups';
import { addMedia, deleteMedia } from './media';
import { cashState } from './money';
import { assertUnlocked } from './orderLock';
import { logEvent } from './orders';
import { oneAtATime } from './serial';
import { getSettings } from './settings';
import { forgetAsks, waAsks } from './waConfirm';
import { outboxStatus, queueWa, takeBackWa, type OutItem } from './waOutbox';
import { waCan } from './whatsapp';
import { onLocalWrites } from '../db/syncHooks';
import type { BuyNote } from './supplierOrder';
import { forgetMark, heldMarks, holdMarks, settleMarks, type HeldMark } from './waSentMarks';

/*
 * The golden rule of buying (v1.111, №128; the rules — domain/buyOk.ts): the customer agrees → the owner confirms → the order goes to
 * the shop. Here it is asked, confirmed and taken back; `buyGate` stands before every order to a shop (services/supplierOrder.ts).
 * Nothing is sent by itself: the question to the owner waits in «Проверить и отправить», and is «asked» only once it went.
 * v1.118 (№137, the owner: «сделай так чтобы из черновика тоже было отправлят заказы и тд»): parts of the manager's draft are bought by the
 * same rule — the first yes takes them, and only them, into the job (the customer's; of one who is not asked, a company — the owner's), then
 * it is kept. Before that the draft stays the draft: asking the owner moves nothing. `buyGate` never lets a line still in the draft through.
 */

/** A part as it is about to be ordered: at what price for one without VAT (none — not known), from whom. How many — the line says. */
export interface BuyAsk {
  itemId: string;
  costFils?: number;
  supplierId?: string;
  /** The offer it is taken by. */
  offerId?: string;
}

/** What the garage's server says went to the owner (`OutItem.ownerBuy`): kept on the job then, as `buy_asked`. */
export interface OwnerBuyNote extends BuyDeal {
  orderId: string;
  id: string;
}

/** One purchase of a job at a time: a second tap waits for the first and finds it done. */
const lane = (orderId: string) => `buy:${orderId}`;

interface Facts {
  order: Order;
  customer?: Customer;
  vehicle?: Vehicle;
  /** The parts, in the job's order as they were given. */
  items: OrderItem[];
  events: OrderEvent[];
  decisions: ItemDecision[];
  versions: EstimateVersion[];
}

async function facts(orderId: string, ids: string[]): Promise<Facts> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const [customer, vehicle, items, events, decisions, versions] = await Promise.all([
    db.customers.get(order.customerId),
    db.vehicles.get(order.vehicleId),
    db.items.bulkGet(ids),
    db.events.where('orderId').equals(orderId).toArray(),
    db.decisions.where('orderId').equals(orderId).toArray(),
    db.versions.where('orderId').equals(orderId).toArray(),
  ]);
  return { order, customer, vehicle, items: items.filter((i): i is OrderItem => !!i && i.orderId === orderId && i.kind === 'part'), events, decisions, versions };
}

const names = (items: OrderItem[]) => items.map((i) => itemTitle(i, 'en')).join(', ');

/** The parts as they are confirmed: each needs a price — the owner is not asked about «сколько-то». */
function dealLines(items: OrderItem[], asks: BuyAsk[]): BuyOkLine[] {
  const by = new Map(asks.map((a) => [a.itemId, a]));
  const bare = items.filter((i) => !by.get(i.id)?.costFils);
  if (!items.length) throw new AppError('wa.err.noParts');
  if (bare.length) throw new AppError('buyOk.err.price', { names: names(bare) });
  return items.map((i) => {
    const a = by.get(i.id)!;
    return { itemId: i.id, qty: i.qty, costFils: a.costFils!, ...(a.supplierId ? { supplierId: a.supplierId } : {}), ...(a.offerId ? { offerId: a.offerId } : {}) };
  });
}

function clientOf(f: Facts, words = buyWords(f.events)): ClientStep {
  return clientStep({ items: f.items, consent: consentOf(f.customer), decisions: f.decisions, versions: f.versions, words });
}
/** First the customer (the owner: «сначала клиент, потом владелец»). */
function needClient(f: Facts, words = buyWords(f.events)): ClientStep {
  const c = clientOf(f, words);
  if (c.state !== 'ok' && c.state !== 'free') throw new AppError('buyOk.err.client', { names: names(f.items.filter((i) => c.left.includes(i.id))) });
  return c;
}

/**
 * The gate before an order to a shop: every part agreed to by the customer (one who is not asked — a company — is not), and confirmed
 * by the owner at this price, this many, paid this way. Read from the base at that very moment — not what a screen showed. Asked twice:
 * when the order is made, and when it is sent (`sendAsked`) — it may have waited for hours meanwhile.
 */
export async function buyGate(orderId: string, asks: BuyAsk[], pay: BuyPay): Promise<void> {
  const f = await facts(orderId, asks.map((a) => a.itemId));
  if (asks.some((a) => !f.items.some((i) => i.id === a.itemId && orderable(i)))) throw new AppError('buyOk.err.gone');
  const words = buyWords(f.events);
  needClient(f, words);
  // v1.133: which part it is — said by the mechanic, its number checked; or ordered without it, with a reason (services/partChecks.ts).
  await needMechanic(f.order, f.vehicle, f.items, names);
  const lines = dealLines(f.items, asks);
  const left = lines.filter((l) => !okFor(words.oks, l, pay)).map((l) => l.itemId);
  if (left.length) throw new AppError('buyOk.err.owner', { names: names(f.items.filter((i) => left.includes(i.id))) });
}

/**
 * An order made for a shop still stands as it is sent (`sendAsked`, «Повторить»): both yeses, and its parts still to be bought — ordered
 * meanwhile on another device, by hand, or here already, they are not ordered a second time (unless that was meant: `again`).
 */
export async function buyStands(b: BuyNote): Promise<void> {
  await buyGate(b.orderId, b.lines.map((l) => ({ itemId: l.itemId, costFils: l.costFils, supplierId: b.supplierId })), b.pay ?? 'cash');
  const had = (await db.items.bulkGet(b.lines.filter((l) => !l.again).map((l) => l.itemId))).filter((i): i is OrderItem => !!i && !toBuy(i));
  if (had.length) throw new AppError('buyOk.err.bought', { names: names(had) });
}

/** The words to the owner about this purchase, as things are now (the sheet shares the same when the garage's WhatsApp is not linked). */
export function ownerAskWords(i: {
  order: Pick<Order, 'number'>;
  customer?: Pick<Customer, 'type' | 'consent'>;
  vehicle?: Pick<Vehicle, 'make' | 'model' | 'year' | 'plate'>;
  settings: Pick<Settings, 'waAuto'>;
  rows: { item: OrderItem; costFils?: number; supplier?: Pick<Supplier, 'id' | 'name'>; kind?: string; brand?: string }[];
  client: ClientStep;
  pay: BuyPay;
  cashFils?: number;
}): string {
  const lang = waAutoOf(i.settings.waAuto).boss.lang ?? 'en';
  const shops = new Map<string, { name: string; lines: { name: string; qty: number; costFils: number; kind?: string; brand?: string }[] }>();
  for (const r of i.rows) {
    const key = r.supplier?.id ?? '';
    const shop = shops.get(key) ?? { name: r.supplier?.name ?? '—', lines: [] };
    shop.lines.push({ name: itemTitle(r.item, lang), qty: r.item.qty, costFils: r.costFils ?? 0, kind: r.kind, brand: r.brand });
    shops.set(key, shop);
  }
  return ownerAskText(
    {
      car: [i.vehicle?.make, i.vehicle?.model, i.vehicle?.year].filter(Boolean).join(' '),
      plate: i.vehicle ? formatPlate(i.vehicle.plate, lang) : '',
      number: i.order.number,
      shops: [...shops.values()],
      ...buySum(i.rows.map((r) => ({ item: r.item, costFils: r.costFils, supplierId: r.supplier?.id }))),
      client: i.client,
      company: i.customer?.type === 'company',
      pay: i.pay,
      cashFils: i.cashFils,
    },
    lang,
  );
}

export interface OwnerAsked {
  /** confirm — in «Проверить и отправить»; shared — the manager passed it on himself; none — no WhatsApp here: nothing went, nothing is kept. */
  state: 'confirm' | 'shared' | 'none' | 'handed';
  text: string;
}

/**
 * The owner is asked to confirm the purchase and how it is paid. Through the garage's WhatsApp — prepared for «Проверить и отправить»
 * (one question of a job waits at a time: a newer one takes its place) and «asked» once the server says it went; `share` — the manager
 * shared or copied the words himself: asked now.
 */
export function askOwner(orderId: string, asks: BuyAsk[], pay: BuyPay, opts: { to?: WaTarget; share?: boolean } = {}): Promise<OwnerAsked> {
  return oneAtATime(lane(orderId), async () => {
    await assertUnlocked(orderId);
    const f = await facts(orderId, asks.map((a) => a.itemId));
    const client = needClient(f);
    const lines = dealLines(f.items, asks);
    const [settings, cash] = await Promise.all([getSettings(), cashState()]);
    const { sum } = buySum(f.items.map((item, k) => ({ item, costFils: lines[k].costFils, supplierId: lines[k].supplierId })));
    if (pay === 'cash' && cashShort(sum, cash.expected) > 0) throw new AppError('buyOk.err.cash');
    const suppliers = new Map((await db.suppliers.bulkGet([...new Set(lines.map((l) => l.supplierId).filter((x): x is string => !!x))])).flatMap((s) => (s ? [[s.id, s] as const] : [])));
    const by = new Map(asks.map((a) => [a.itemId, a]));
    const text = ownerAskWords({
      order: f.order,
      customer: f.customer,
      vehicle: f.vehicle,
      settings,
      rows: f.items.map((item, k) => {
        const o = item.offers?.find((x) => x.id === by.get(item.id)?.offerId);
        return { item, costFils: lines[k].costFils, supplier: suppliers.get(lines[k].supplierId ?? ''), kind: orderKind(item, o), brand: o?.brand ?? (item.brand?.trim() || undefined) };
      }),
      client,
      pay,
      cashFils: cash.expected,
    });
    const note: OwnerBuyNote = { orderId, id: uid(), lines, sumFils: sum, pay, cashFils: Math.max(0, cash.expected) };
    if (opts.share) {
      forgetOwnerAsks(orderId);
      await keepAsked(note, 'share');
      return { state: 'shared', text };
    }
    const to = opts.to ?? waAutoOf(settings.waAuto).boss.to;
    if (!to) throw new AppError('buyOk.err.noOwner');
    // (one question of a job at a time: the one still waiting to be sent, or that could not be sent, is this one, newer)
    forgetOwnerAsks(orderId);
    const item: OutItem = { key: `buyok:${orderId}:${note.id.slice(0, 8)}`, chat: to.chat, title: `#${f.order.number} · ${to.name}`, parts: [{ text }], ownerBuy: note };
    const [r] = await queueWa([item]);
    if (!r || r.state === 'none') return { state: 'none', text };
    if (r.state === 'confirm') return { state: 'confirm', text };
    await holdMarks([item], [r]);
    return { state: 'handed', text };
  });
}

/** The questions to the owner about this job that have not gone: waiting in «Проверить и отправить», on the server, or failed there. */
function forgetOwnerAsks(orderId: string) {
  forgetAsks(waAsks().filter((a) => a.item.ownerBuy?.orderId === orderId).map((a) => a.id));
  // (the server's — behind the tap: he has answered aloud, or is asked anew; one that is just going, goes)
  void stopHeld((m) => m.item.ownerBuy?.orderId === orderId).catch(() => undefined);
}

/**
 * Messages handed to the garage's server and not gone: off its queue — «Позже», waiting for WhatsApp, failed. First what the server says
 * of them: one that went a moment ago means what it means. Returns the keys that could not be stopped (being sent, no connection).
 */
async function stopHeld(mine: (m: HeldMark) => boolean): Promise<string[]> {
  const asked = new Set(heldMarks().filter(mine).map((m) => m.item.key));
  if (!asked.size) return [];
  await outboxStatus([...asked], 8000).then((r) => settleMarks(r.items ?? []), () => undefined);
  const keys = heldMarks().map((m) => m.item.key).filter((k) => asked.has(k));
  const left = await takeBackWa(keys);
  for (const k of keys) if (!left.includes(k)) forgetMark(k);
  return left;
}

async function keepAsked(n: OwnerBuyNote, via?: 'share'): Promise<void> {
  if (!(await db.orders.get(n.orderId))) return;
  // (the same question said twice — two devices, the server heard again — is one)
  const has = (await db.events.where('orderId').equals(n.orderId).toArray()).some((e) => e.type === 'buy_asked' && e.payload?.id === n.id);
  if (has) return;
  const { orderId, ...deal } = n;
  await logEvent(orderId, 'buy_asked', { ...deal, ...(via ? { via } : {}) });
}

/** The questions to the owner among what really went (services/waAuto.ts `writeSentMarks`). */
export async function keepSentOwnerAsks(items: OutItem[]): Promise<void> {
  for (const it of items) if (it.ownerBuy) await keepAsked(it.ownerBuy);
}

/** The question to the owner on its way: waiting in «Проверить и отправить», handed to the server, or not gone. */
export function ownerAskOnWay(orderId: string): { state: 'review' | 'going' | 'failed'; note: OwnerBuyNote } | undefined {
  const inReview = waAsks().find((a) => a.item.ownerBuy?.orderId === orderId);
  if (inReview?.item.ownerBuy) return { state: 'review', note: inReview.item.ownerBuy };
  const held = heldMarks().filter((m) => m.item.ownerBuy?.orderId === orderId).pop();
  return held?.item.ownerBuy ? { state: held.failed ? 'failed' : 'going', note: held.item.ownerBuy } : undefined;
}

/* ---------- Orders not gone yet ---------- */

const short = (id: string) => id.replace(/[^A-Za-z0-9-]/g, '').slice(0, 6);
/**
 * An order's key on the garage's server: its job, its shop and its parts — the server's queue is one for all devices, and what an order
 * holds is known only where it was made. Too many parts for a key (200 signs) — `_`: any part of the job.
 */
export function buyKey(orderId: string, supplierId: string, itemIds: string[]): string {
  const key = (parts: string) => `buy:${orderId}:${supplierId}:${parts}:${uid().slice(0, 8)}`;
  const named = key(itemIds.map(short).join('.'));
  return named.length <= 200 ? named : key('_');
}

/** The job's orders waiting on the garage's server, made on any device: whose parts they are. No connection — none known. */
async function serverOrders(orderId: string): Promise<{ key: string; has: (itemId: string) => boolean }[]> {
  if (!waCan()) return [];
  const r = await outboxStatus(undefined, 5000).catch(() => undefined);
  return (r?.items ?? [])
    .filter((f) => f.key.startsWith(`buy:${orderId}:`) && (f.state === 'queued' || f.state === 'sending' || f.state === 'held'))
    .map((f) => {
      const parts = new Set((f.key.split(':').at(-2) ?? '').split('.'));
      return { key: f.key, has: (itemId) => parts.has('_') || parts.has(short(itemId)) };
    });
}

/**
 * Orders to shops for these parts that have not gone: what stood behind them is gone. Off «Проверить и отправить», and off the garage
 * server's queue — one sent «Позже», waiting for WhatsApp, or that could not be sent, from this device or another. How many; one that
 * cannot be stopped any more (it is being sent, or the server is out of reach) — said so (`wa.confirm.notBack`), never passed over.
 */
async function dropWaitingOrders(orderId: string, itemIds: string[]): Promise<number> {
  if (!itemIds.length) return 0;
  const of = (it: Pick<OutItem, 'buy'>) => it.buy?.orderId === orderId && it.buy.lines.some((l) => itemIds.includes(l.itemId));
  const gone = waAsks().filter((a) => of(a.item));
  forgetAsks(gone.map((a) => a.id));
  const before = heldMarks().filter((m) => of(m.item)).length;
  const left = await stopHeld((m) => of(m.item));
  const others = (await serverOrders(orderId)).filter((o) => !left.includes(o.key) && itemIds.some(o.has)).map((o) => o.key);
  if (others.length) left.push(...(await takeBackWa(others)));
  if (left.length) throw new AppError('wa.confirm.notBack');
  return gone.length + before + others.length;
}

/** Parts in an order handed to the garage's server and not gone yet («Позже», WhatsApp away): on their way to the shop. */
export function buysGoing(): Set<string> {
  return new Set(heldMarks().flatMap((m) => (m.failed ? [] : (m.item.buy?.lines ?? []).map((l) => l.itemId))));
}
/** …those handed over on the garage's other devices too, as its server says (asked as an order is made). */
export async function buysOnServer(orderId: string, itemIds: string[]): Promise<Set<string>> {
  const here = buysGoing();
  const out = new Set(itemIds.filter((id) => here.has(id)));
  if (out.size) return out;
  for (const o of await serverOrders(orderId)) for (const id of itemIds) if (o.has(id)) out.add(id);
  return out;
}

/** What the garage hears when an order was stopped by itself, or could not be (features/whatsapp/WaConfirm.tsx says it). */
type StopListener = (r: { stopped: number } | { failed: unknown }) => void;
const stopListeners = new Set<StopListener>();
export function onOrdersStopped(fn: StopListener): () => void {
  stopListeners.add(fn);
  return () => void stopListeners.delete(fn);
}

/**
 * These parts are not to be bought any more (the customer refused, the line went back to a draft, off the job): the orders with them that
 * have not gone are stopped — a yes is taken back on the line itself as often as by the sheet's ×. Agreed again meanwhile (a new price
 * told in person passes through a draft) — nothing.
 */
export async function stopOrdersOf(orderId: string, itemIds: string[]): Promise<void> {
  try {
    const n = await oneAtATime(lane(orderId), async () => {
      const events = await db.events.where('orderId').equals(orderId).toArray();
      // (a job nothing was bought for by the rule: the server is not asked)
      if (!events.some((e) => e.type === 'buy_ok')) return 0;
      const order = await db.orders.get(orderId);
      const asked = order && consentOf(await db.customers.get(order.customerId)) === 'ask';
      const now = new Map((await db.items.bulkGet(itemIds)).flatMap((i) => (i ? [[i.id, i] as const] : [])));
      const off = itemIds.filter((id) => {
        const i = now.get(id);
        return !i || !orderable(i) || (asked && i.approvalState !== 'approved');
      });
      return dropWaitingOrders(orderId, off);
    });
    if (n) stopListeners.forEach((f) => f({ stopped: n }));
  } catch (failed) {
    stopListeners.forEach((f) => f({ failed }));
  }
}

let watching = false;
/** Once, with the app: a part agreed to, then not — by any way on the job — stops its orders. */
export function startBuyWatch() {
  if (watching) return;
  watching = true;
  const off = new Map<string, Set<string>>();
  onLocalWrites((writes) => {
    for (const w of writes) {
      if (w.table !== 'items' || w.kind !== 'update' || !w.was) continue;
      const [was, now] = [w.was, w.obj] as unknown as [OrderItem, OrderItem];
      if (now.kind !== 'part' || !((was.approvalState === 'approved' && now.approvalState !== 'approved') || (orderable(was) && !orderable(now)))) continue;
      const ids = off.get(now.orderId);
      if (ids) ids.add(now.id);
      else {
        off.set(now.orderId, new Set([now.id]));
        setTimeout(() => {
          const list = [...(off.get(now.orderId) ?? [])];
          off.delete(now.orderId);
          void stopOrdersOf(now.orderId, list);
        }, 400);
      }
    }
  });
}

/** The screenshots of a yes, kept with the job (they leave and come back with it): not a paper to scan, not the car's photos. */
async function keepShots(orderId: string, slot: 'buyOwnerOk' | 'buyClientOk', files: Blob[]): Promise<string[]> {
  const ids: string[] = [];
  try {
    for (const file of files) ids.push((await addMedia({ ownerType: 'order', ownerId: orderId, slot, file })).id);
  } catch (e) {
    for (const id of ids) await deleteMedia(id).catch(() => undefined);
    throw e;
  }
  return ids;
}

export interface OwnerOk {
  id: string;
  /** «Отменить»: taken back by a record of its own. */
  undo: () => Promise<void>;
  /** The draft's parts this yes took into the job (v1.118). */
  moved?: DraftMoved;
}

/**
 * The parts of a purchase that are still in the manager's draft — into the job, before a yes is kept on them (v1.118, №137). None there —
 * nothing. Its «Отменить» — `backToDraft`.
 */
export function takeOutOfDraft(orderId: string, itemIds: string[]): Promise<DraftMoved | null> {
  return oneAtATime(lane(orderId), async () => {
    await assertUnlocked(orderId);
    return draftToJob(orderId, itemIds);
  });
}
export function backToDraft(moved: DraftMoved): Promise<void> {
  return oneAtATime(lane(moved.were.orderId), async () => {
    // (their orders first, as with a yes taken back: one that cannot be stopped any more — the part is bought, and stays the job's)
    await dropWaitingOrders(moved.were.orderId, await linesBack(moved));
    await draftBack(moved);
  });
}

/**
 * The owner confirmed the purchase and how it is paid: by a screenshot of the chat, or aloud (one button — «в этом случае достаточно
 * кнопки подтверждения, без подписи. Но с фиксацией времени»). The record's own time is the time of his yes.
 */
export function confirmByOwner(orderId: string, how: { by: YesBy; files?: Blob[] }, asks: BuyAsk[], pay: BuyPay): Promise<OwnerOk> {
  return oneAtATime(lane(orderId), async () => {
    await assertUnlocked(orderId);
    const f = await facts(orderId, asks.map((a) => a.itemId));
    const words = buyWords(f.events);
    needClient(f, words);
    const lines = dealLines(f.items, asks);
    const was = ownerStep(lines, pay, words);
    const undoOf = (id: string): OwnerOk => ({ id, undo: () => takeBackOk(orderId, [id]).then(() => undefined) });
    // The second tap of two: confirmed already.
    if (was.state === 'ok' && (how.by === 'spoken' || was.by === 'shot')) return undoOf(was.okIds[was.okIds.length - 1]);
    if (how.by === 'shot' && !how.files?.length) throw new AppError('buyOk.err.noShot');
    const cash = await cashState();
    const { sum } = buySum(f.items.map((item, k) => ({ item, costFils: lines[k].costFils, supplierId: lines[k].supplierId })));
    if (pay === 'cash' && cashShort(sum, cash.expected) > 0) throw new AppError('buyOk.err.cash');
    const mediaIds = how.by === 'shot' ? await keepShots(orderId, 'buyOwnerOk', how.files ?? []) : [];
    const id = uid();
    // (one who is not asked: this is the first yes — of the draft's parts too)
    let moved: DraftMoved | null = null;
    try {
      moved = await draftToJob(orderId, f.items.map((i) => i.id));
      await logEvent(orderId, 'buy_ok', { id, by: how.by, ...(mediaIds.length ? { mediaIds } : {}), lines, sumFils: sum, pay, cashFils: Math.max(0, cash.expected) });
    } catch (e) {
      if (moved) await draftBack(moved).catch(() => undefined);
      for (const m of mediaIds) await deleteMedia(m).catch(() => undefined);
      throw e;
    }
    // He has answered: the question still waiting to be sent is not sent any more, nor one the server could not send.
    forgetOwnerAsks(orderId);
    if (!moved) return undoOf(id);
    const back = moved;
    return { id, moved: back, undo: () => takeBackOk(orderId, [id]).then(() => backToDraft(back)) };
  });
}

/**
 * The owner's confirmation taken back: a record of its own, nothing is erased. The orders of these parts not sent yet leave
 * «Проверить и отправить». Returns how many did.
 */
export function takeBackOk(orderId: string, okIds: string[]): Promise<number> {
  return oneAtATime(lane(orderId), async () => {
    await assertUnlocked(orderId);
    const { oks } = buyWords(await db.events.where('orderId').equals(orderId).toArray());
    const live = oks.filter((o) => okIds.includes(o.id));
    // The orders first: one that cannot be stopped now — his word stays, to be taken back again (written before it, the second tap found
    // nothing to take back and the order went).
    const n = await dropWaitingOrders(orderId, live.flatMap((o) => o.lines.map((l) => l.itemId)));
    for (const o of live) await logEvent(orderId, 'buy_ok_off', { id: o.id });
    return n;
  });
}

export interface ClientYes {
  /** The parts agreed to by it (those agreed before are as they were). */
  itemIds: string[];
  /** «Отменить»: those are drafts again — of the manager's draft, those it took from there. `only` — of them these (× with some of them picked). */
  undo: (only?: readonly string[]) => Promise<void>;
  /** The draft's parts this yes took into the job (v1.118). */
  moved?: DraftMoved;
}

/** The customer agreed to these parts: his words on a screenshot, or aloud. Recorded as every yes of his (`agreeLines`). */
export function agreeByClient(orderId: string, itemIds: string[], how: { by: YesBy; files?: Blob[] }): Promise<ClientYes> {
  return oneAtATime(lane(orderId), async () => {
    await assertUnlocked(orderId);
    if (how.by === 'shot' && !how.files?.length) throw new AppError('buyOk.err.noShot');
    const mediaIds = how.by === 'shot' ? await keepShots(orderId, 'buyClientOk', how.files ?? []) : [];
    let agreed: string[];
    let moved: DraftMoved | null = null;
    let asBefore: (() => Promise<void>) | undefined;
    const before = await db.items.bulkGet(itemIds);
    try {
      moved = await draftToJob(orderId, itemIds);
      const said = await withUndo(orderId, () => agreeLines(orderId, itemIds, how.by === 'shot' ? 'messenger' : 'in_person', how.by === 'shot' ? 'Screenshot' : undefined));
      agreed = said.done;
      if (!moved && before.some((i) => i?.approvalState === 'pending')) asBefore = said.undo;
      // (nothing was agreed to, and it was not agreed before: gone from the job meanwhile, set aside — not «Клиент согласен»)
      if (!agreed.length && !(await db.items.bulkGet(itemIds)).some((i) => i?.approvalState === 'approved')) throw new AppError('buyOk.err.gone');
    } catch (e) {
      if (moved) await draftBack(moved).catch(() => undefined);
      for (const id of mediaIds) await deleteMedia(id).catch(() => undefined);
      throw e;
    }
    // (only what this yes was about: what he agreed to by a quote before it is not on this screenshot; a second one right after — the same)
    // (after the decisions: the screenshot belongs to the yes just before it — domain/buyOk.ts `clientStep`)
    if (mediaIds.length) await logEvent(orderId, 'buy_client', { by: 'shot', mediaIds, itemIds: agreed.length ? agreed : itemIds });
    const of = (only?: readonly string[]) => (only ? agreed.filter((x) => only.includes(x)) : agreed);
    // v1.159 (№33 — his yes is the sheet's big button now): a quote was with him — «Отменить» leaves it with him, the lines wait for his answer
    // again. (Until then they came back as drafts: the job said «сказать цену» of a quote he had got four hours ago.)
    if (asBefore) {
      const back = asBefore;
      return {
        itemIds: agreed,
        undo: () =>
          oneAtATime(lane(orderId), async () => {
            await assertUnlocked(orderId);
            await dropWaitingOrders(orderId, agreed);
            await back();
          }),
      };
    }
    if (!moved) return { itemIds: agreed, undo: (only) => takeBackClient(orderId, of(only)).then(() => undefined) };
    const whole = moved;
    const undo = async (only?: readonly string[]) => {
      const back = onlyMoved(whole, only);
      await takeBackClient(orderId, of(only), back.were.lines.map((l) => l.id));
      await backToDraft(back);
      // (as they were: never told to the customer)
      for (const i of before) if (i && back.were.lines.some((l) => l.id === i.id) && (await db.items.get(i.id))?.approvalState === 'draft') await db.items.update(i.id, { lastVersionId: i.lastVersionId, introducedInVersionId: i.introducedInVersionId });
    };
    return { itemIds: agreed, moved: whole, undo };
  });
}

/** The stages only something agreed to brings a job to (domain/stages.ts `checkTransition`). */
const BY_YES = new Set<unknown>(['awaiting_parts', 'in_progress'] satisfies Stage[]);
/** Several steps of one move (`syncStage` goes by hops) are this near one another. */
const ONE_MOVE_MS = 10_000;
/**
 * A yes was what started the work, and it is taken back with nothing else agreed to: the job is where it was, and the customer's page does
 * not say the car is being worked on (as an answer undone — services/customerReply.ts). Read from the journal — the same for «Отменить», for
 * × and for a yes of another device, and when the work began later than he said it (a price was missing). Only what these yeses began: the
 * last yes before the step is one taken back, not another answer of his. Moved by anything else since — as it is. Returns since when.
 */
async function stepBack(orderId: string, taken: readonly string[]): Promise<string | undefined> {
  const [order, items, decisions, events] = await Promise.all([
    db.orders.get(orderId),
    db.items.where('orderId').equals(orderId).toArray(),
    db.decisions.where('orderId').equals(orderId).toArray(),
    db.events.where('orderId').equals(orderId).sortBy('at'),
  ]);
  if (!order || items.some((i) => i.approvalState === 'approved' && i.kind !== 'discount')) return undefined;
  const yeses = decisions.filter((d) => d.decision === 'approve' || d.decision === 'do_if_needed');
  // The yeses taken back — now, or before (two of them, × on one and then on the other): of each line, its last one by then. An answer of his
  // to a quote before it, on the same line, is not.
  const undos = [{ at: '9', itemIds: taken }, ...events.filter((e) => e.type === 'answer_undone').map((e) => ({ at: e.at, itemIds: (e.payload?.itemIds as string[] | undefined) ?? [] }))];
  const back = new Set(undos.flatMap((u) => u.itemIds.flatMap((id) => yeses.filter((d) => d.itemId === id && d.decidedAt <= u.at).sort((a, b) => a.decidedAt.localeCompare(b.decidedAt)).at(-1)?.id ?? [])));
  const gone = (d: ItemDecision) => back.has(d.id);
  const moves = events.filter((e) => e.type === 'stage');
  let from = moves.length;
  let since: string | undefined;
  for (let k = moves.length - 1; k >= 0; k--) {
    const m = moves[k];
    const next = moves[from];
    if (m.payload?.backward || m.payload?.reason || m.payload?.to !== (next ? next.payload?.from : order.stage)) break;
    if (!BY_YES.has(m.payload?.to) && !(next && Date.parse(next.at) - Date.parse(m.at) <= ONE_MOVE_MS)) break;
    const last = yeses.reduce((at, d) => (d.decidedAt <= m.at && d.decidedAt > at ? d.decidedAt : at), '');
    if (!last || !yeses.some((d) => d.decidedAt === last && gone(d))) break;
    from = k;
    since = last;
  }
  const was = moves[from]?.payload?.from as Stage | undefined;
  if (!since || !was || STAGES.indexOf(was) >= STAGES.indexOf(order.stage)) return undefined;
  await db.orders.update(orderId, { stage: was, stageChangedAt: moves[from - 1]?.at ?? order.createdAt, updatedAt: nowIso() });
  return since;
}

/**
 * The record of a yes said in the app (`agreeDrafts` — not a quote that was sent) whose every line was taken back: it says nothing any
 * more — withdrawn, as an answer undone is (services/customerReply.ts). Left «answered», the customer's page went on showing those parts and
 * prices as a quote agreed to (v1.118). `toDraft` — those that go back to the manager's draft: no trace of them, whatever went before.
 * Returns what the records left no longer say (some of their lines taken back) — for the journal: a record is never changed (`unsaidIn`).
 */
async function withdrawYes(orderId: string, taken: string[], toDraft: readonly string[]): Promise<Record<string, string[]>> {
  const [versions, items, decisions] = await Promise.all([db.versions.where('orderId').equals(orderId).toArray(), db.items.where('orderId').equals(orderId).toArray(), db.decisions.where('orderId').equals(orderId).toArray()]);
  const agreed = new Set(items.filter((i) => i.approvalState === 'approved').map((i) => i.id));
  // (a new price told in person for a line he had agreed to in a quote he did get: without it the page would say the old price again)
  const went = new Set(versions.filter((v) => !neverSent(v) && v.status !== 'withdrawn').map((v) => v.id));
  const told = new Set(decisions.filter((d) => went.has(d.versionId) && (d.decision === 'approve' || d.decision === 'do_if_needed')).map((d) => d.itemId));
  const untold = taken.filter((id) => toDraft.includes(id) || !told.has(id));
  const unsaid: Record<string, string[]> = {};
  for (const v of versions) {
    if (!neverSent(v) || v.status === 'withdrawn') continue;
    const own = v.items.map((x) => x.itemId);
    const spoken = v.status === 'answered' && !v.atInvoice && v.sentVia === 'in_person' && v.answeredAt === v.sentAt;
    const stands = own.some((x) => told.has(x)) && !own.some((x) => toDraft.includes(x));
    if (spoken && !stands && own.some((x) => taken.includes(x)) && !own.some((x) => agreed.has(x))) {
      await db.versions.update(v.id, { status: 'withdrawn' });
      continue;
    }
    // (its whole too: a part agreed to before it, taken back now)
    const shown = new Set([...own, ...shownQuote(v).items.map((x) => x.itemId)]);
    const lost = untold.filter((x) => shown.has(x));
    if (lost.length) unsaid[v.id] = lost;
  }
  return unsaid;
}

/** The customer's yes taken back: those parts are drafts again, and their orders not sent yet are dropped (`toDraft` — of the manager's draft). */
export function takeBackClient(orderId: string, itemIds: string[], toDraft: readonly string[] = []): Promise<number> {
  return oneAtATime(lane(orderId), async () => {
    await assertUnlocked(orderId);
    const back: string[] = [];
    for (const i of await db.items.bulkGet(itemIds)) {
      // (done since, or its invoice out — it is no more a purchase to stop)
      if (i && i.orderId === orderId && i.approvalState === 'approved' && !i.done) back.push(i.id);
    }
    // (the orders first, as with the owner's)
    const n = await dropWaitingOrders(orderId, back);
    for (const id of back) await reviseLine(id);
    if (back.length) {
      const unsaid = await withdrawYes(orderId, back, toDraft);
      const since = await stepBack(orderId, back);
      await logEvent(orderId, 'answer_undone', { itemIds: back, ...(since ? { since } : {}), ...(Object.keys(unsaid).length ? { unsaid } : {}) });
      if (since) await syncStage(orderId);
      // («Agreed — to do» prepared for the mechanics and not sent yet goes too; the two services know each other — asked for when needed)
      await import('./waAuto').then((m) => m.agreementUndone(orderId));
    }
    return n;
  });
}

/** What of the job the owner was asked about or confirmed and is not ordered yet — nor on its way to the shop. */
export function openBuyOf(b: { events: OrderEvent[]; items: OrderItem[] }): OpenBuy | undefined {
  const going = buysGoing();
  return openBuy(buyWords(b.events), new Set(b.items.filter((i) => toBuy(i) && !going.has(i.id)).map((i) => i.id)));
}
