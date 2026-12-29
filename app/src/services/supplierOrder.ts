import { db } from '../db/db';
import { buySum } from '../domain/buyOk';
import { itemTitle } from '../domain/items';
import { garageSigner } from '../domain/signature';
import { orderKind, sellsNoVat, supplierOrderText, toBuy, type Collect, type OrderLine } from '../domain/supplierOrder';
import type { Order, OrderItem, PartAsk, PartOffer, Supplier } from '../domain/types';
import { waDigits } from '../domain/whatsapp';
import type { BuyPay } from '../domain/buyOk';
import { buyGate, buyKey, buysOnServer } from './buyOk';
import { AppError } from './errors';
import { setProcurement } from './parts';
import { resolveSupplierWa } from './supplierWa';
import { oneAtATime } from './serial';
import { queueWa, takeBackWa, type OutItem } from './waOutbox';
import { forgetAsks, waAsks } from './waConfirm';
import { forgetMark, heldMarks, holdMarks } from './waSentMarks';
import { getSettings } from './settings';

/*
 * «Заказать у X» (audit 27/11): the parts a supplier offered — taken in one tap. The order goes to the supplier through
 * «Проверить и отправить» (nothing leaves by itself); once it went, its lines are «заказано» at that supplier, at the
 * price they offered, expected when they are collected (`keepSentBuys`, from `sendAsked`) — not before.
 * v1.111 (№128, «золотое правило»): none goes before the customer agreed to every part and the owner confirmed the purchase and its
 * payment — `buyGate` (services/buyOk.ts) stands right before the message is made; no setting and no other way round it.
 */

export interface BuyPick {
  itemId: string;
  /** The offer taken (`PartOffer.id`); none — the line as it is. */
  offerId?: string;
  /** v1.108 (№118): the price said to the supplier, for one without VAT — the line's own or typed; `null` — none said; not given — the offer's. */
  costFils?: number | null;
}

/** What an order carries to be kept on the job once it really went. */
export interface BuyNote {
  orderId: string;
  supplierId: string;
  /** `again` — ordered or here already as this order was made: a second one on purpose. */
  lines: { itemId: string; costFils?: number; again?: true }[];
  /** When it is expected (ISO), the pickup time said. */
  expectedAt?: string;
  /** How it is paid, as the owner confirmed it (v1.111): the gate is asked again as the order is sent. */
  pay?: BuyPay;
}

/**
 * Where an order to a supplier goes (the audit of 30/11, Е1: «беру» went to `supplier.phone` — often a landline, «not on
 * WhatsApp», or another branch's mobile, while the lines were already «заказано»): the number it answered this job from (the
 * price taken came from there), else its working WhatsApp (v1.08, `resolveSupplierWa`); none working — not sent, named.
 */
export async function orderNumber(order: Order, supplier: Supplier, msgs: Set<string>): Promise<string> {
  const asks = (order.asks ?? []).filter((a) => a.supplierId === supplier.id && waDigits(a.phone));
  const last = (a: PartAsk) => a.replies?.[a.replies.length - 1]?.at ?? a.at;
  const newest = (list: PartAsk[]) => [...list].sort((a, b) => last(b).localeCompare(last(a)))[0];
  const ask = newest(asks.filter((a) => a.replies?.some((r) => msgs.has(r.id)))) ?? newest(asks.filter((a) => a.replies?.length));
  if (ask) return waDigits(ask.phone);
  const t = await resolveSupplierWa(supplier.id);
  if (t.state === 'none') throw new AppError('ask.noWaFor', { names: supplier.name });
  if (t.to) return waDigits(t.to);
  // Not asked yet (WhatsApp not ready): its number as a request takes it — the server asks WhatsApp before it sends.
  const s = (await db.suppliers.get(supplier.id)) ?? supplier;
  return waDigits(s.whatsapp) || waDigits(s.phone);
}

/** An order as it stands ready when the garage's WhatsApp is not linked here: nothing went — the manager opens the shop's chat himself. */
export interface OrderByHand {
  phone: string;
  text: string;
  buy: BuyNote;
}

/**
 * `queued` — how many parts are on their way (in «Проверить и отправить», or handed over). `byHand` — no WhatsApp of the garage here:
 * NOTHING was sent (v1.111: until now the sheet closed as if it had) — the words and the number, and once the manager sent them
 * himself, `orderedByHand`.
 */
export function orderFromSupplier(orderId: string, supplierId: string, picks: BuyPick[], collect: Collect & { expectedAt?: string }, pay: BuyPay): Promise<{ queued: number; byHand?: OrderByHand }> {
  // One purchase of a job at a time: a confirmation being taken back waits for this order, and then drops it (services/buyOk.ts).
  return oneAtATime(`buy:${orderId}`, () => makeOrder(orderId, supplierId, picks, collect, pay));
}

/**
 * The manager sent the order himself (the shop's chat opened by its link): its lines «заказано», as after the garage's own message.
 * «Отменить» — a chat opened and nothing sent: to buy again, as they were.
 */
export async function orderedByHand(order: OrderByHand): Promise<{ undo: () => Promise<void> }> {
  const { orderId, lines, supplierId, pay } = order.buy;
  await buyGate(orderId, lines.map((l) => ({ ...l, supplierId })), pay ?? 'cash');
  const was = (await db.items.bulkGet(lines.map((l) => l.itemId))).filter((i): i is OrderItem => !!i);
  await keepSentBuys([{ key: '', parts: [], buy: order.buy }]);
  return {
    undo: async () => {
      for (const i of was) {
        const now = await db.items.get(i.id);
        // (changed since — received, another shop's: left as it is)
        if (!now || now.procurementStatus !== 'ordered' || now.supplierId !== supplierId || (i.procurementStatus === 'ordered' && !lines.find((l) => l.itemId === i.id)?.again)) continue;
        await db.items.update(i.id, { procurementStatus: i.procurementStatus, supplierId: i.supplierId, costPriceFils: i.costPriceFils, expectedAt: i.expectedAt, orderedAt: i.orderedAt, purchaseVatFils: i.purchaseVatFils, shopSaid: i.shopSaid, returnBy: i.returnBy, noReturn: i.noReturn });
      }
    },
  };
}

async function makeOrder(orderId: string, supplierId: string, picks: BuyPick[], collect: Collect & { expectedAt?: string }, pay: BuyPay): Promise<{ queued: number; byHand?: OrderByHand }> {
  const [order, supplier] = await Promise.all([db.orders.get(orderId), db.suppliers.get(supplierId)]);
  if (!order || !supplier) throw new AppError('err.notFound');
  const vehicle = await db.vehicles.get(order.vehicleId);
  const items = (await db.items.bulkGet(picks.map((p) => p.itemId))).filter((i): i is OrderItem => !!i && i.kind === 'part');
  if (!items.length) throw new AppError('wa.err.noParts');
  const offerOf = (i: OrderItem): PartOffer | undefined => {
    const id = picks.find((p) => p.itemId === i.id)?.offerId;
    return id ? i.offers?.find((o) => o.id === id) : undefined;
  };
  const costOf = (i: OrderItem): number | undefined => {
    const said = picks.find((p) => p.itemId === i.id)?.costFils;
    return said === undefined ? offerOf(i)?.costFils : said || undefined;
  };
  // In an order handed over and not gone yet («Позже», WhatsApp away), from this device or another — not ordered twice, whichever shop.
  const going = await buysOnServer(orderId, items.map((i) => i.id));
  if (going.size) throw new AppError('buyOk.err.onWay', { names: items.filter((i) => going.has(i.id)).map((i) => itemTitle(i, 'en')).join(', ') });
  // The golden rule: the customer, then the owner — before anything is made for the shop.
  await buyGate(orderId, items.map((i) => ({ itemId: i.id, costFils: costOf(i), supplierId })), pay);
  const phone = await orderNumber(order, supplier, new Set(items.map((i) => offerOf(i)?.msg).filter((m): m is string => !!m)));
  if (!phone) throw new AppError('wa.err.noSupplierNumber');
  const lines: OrderLine[] = items.map((i) => {
    const o = offerOf(i);
    // v1.98 (note #88): the kind as the line's description says it, else as the supplier said it — never the app's guess
    return { name: itemTitle(i, 'en'), qty: i.qty, kind: orderKind(i, o), brand: o?.brand ?? (i.brand?.trim() || undefined), costFils: costOf(i), noVat: sellsNoVat(i, supplierId) };
  });
  const title = [vehicle?.make, vehicle?.model, vehicle?.year].filter(Boolean).join(' ');
  // v1.113: the job's number, and the total as it is asked for at the door — with VAT, a shop without VAT as it sells
  const text = supplierOrderText({ title, vin: vehicle?.vin, number: order.number }, lines, collect, garageSigner(await getSettings()), buySum(items.map((i) => ({ item: i, costFils: costOf(i), supplierId }))));
  const buy: BuyNote = { orderId, supplierId, lines: items.map((i) => ({ itemId: i.id, costFils: costOf(i), ...(toBuy(i) ? {} : { again: true as const }) })), expectedAt: collect.expectedAt, pay };
  const item: OutItem = { key: buyKey(orderId, supplierId, items.map((i) => i.id)), phone, title: `#${order.number} · ${supplier.name}`, parts: [{ text }], items: items.map((i) => i.id), buy };
  const [r] = await queueWa([item]);
  if (!r || r.state === 'none') return { queued: 0, byHand: { phone, text, buy } };
  // An order with any of these parts prepared before and not sent, or that could not be sent — to this shop or another: this newer one
  // takes its place. (Its other parts are still to buy, with the owner's word; kept, it bought these twice.)
  const older = (x: Pick<OutItem, 'key' | 'buy'>) => x.key !== item.key && x.buy?.orderId === orderId && x.buy.lines.some((l) => items.some((i) => i.id === l.itemId));
  forgetAsks(waAsks().filter((a) => older(a.item)).map((a) => a.id));
  // (v1.113: and a question about the old price of these parts, prepared and not sent — they are being ordered)
  forgetAsks(waAsks().filter((a) => a.item.still?.orderId === orderId && a.item.still.itemIds.some((id) => items.some((i) => i.id === id))).map((a) => a.id));
  const failed = heldMarks().filter((m) => m.failed && older(m.item)).map((m) => m.item.key);
  for (const k of failed) forgetMark(k);
  if (failed.length) void takeBackWa(failed);
  // Handed over already (no review on this device): kept now.
  if (r.state !== 'confirm') await holdMarks([item], [r]);
  return { queued: items.length };
}

/** The orders among what really went: their lines «заказано» at that supplier, at the price taken, expected then. */
export async function keepSentBuys(items: OutItem[]): Promise<void> {
  for (const it of items) {
    const b = it.buy;
    if (!b) continue;
    for (const l of b.lines) {
      const now = await db.items.get(l.itemId);
      // Bought or here already (another device, by hand): left as it is — v1.113: unless it was ordered again on purpose (it never came):
      // of this shop, from now.
      const again = !!l.again && (now?.procurementStatus === 'ordered' || now?.procurementStatus === 'in_transit');
      if (!now || now.kind !== 'part' || (now.procurementStatus && now.procurementStatus !== 'needed' && !again)) continue;
      await setProcurement(l.itemId, { status: 'ordered', again, supplierId: b.supplierId, ...(l.costFils ? { costPriceFils: l.costFils } : {}), ...(b.expectedAt ? { expectedAt: b.expectedAt } : {}) });
    }
  }
}
