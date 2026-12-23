import { db, uid } from '../db/db';
import { itemTitle } from '../domain/items';
import { garageSigner } from '../domain/signature';
import { orderKind, supplierOrderText, type Collect, type OrderLine } from '../domain/supplierOrder';
import type { Order, OrderItem, PartAsk, PartOffer, Supplier } from '../domain/types';
import { waDigits } from '../domain/whatsapp';
import { AppError } from './errors';
import { setProcurement } from './parts';
import { resolveSupplierWa } from './supplierWa';
import { queueWa, type OutItem } from './waOutbox';
import { holdMarks } from './waSentMarks';
import { getSettings } from './settings';

/*
 * «Заказать у X» (audit 27/11): the parts a supplier offered — taken in one tap. The order goes to the supplier through
 * «Проверить и отправить» (nothing leaves by itself); once it went, its lines are «заказано» at that supplier, at the
 * price they offered, expected when they are collected (`keepSentBuys`, from `sendAsked`) — not before.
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
  lines: { itemId: string; costFils?: number }[];
  /** When it is expected (ISO), the pickup time said. */
  expectedAt?: string;
}

/**
 * Where an order to a supplier goes (the audit of 30/11, Е1: «беру» went to `supplier.phone` — often a landline, «not on
 * WhatsApp», or another branch's mobile, while the lines were already «заказано»): the number it answered this job from (the
 * price taken came from there), else its working WhatsApp (v1.08, `resolveSupplierWa`); none working — not sent, named.
 */
async function orderNumber(order: Order, supplier: Supplier, msgs: Set<string>): Promise<string> {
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

/** An order this device cannot send itself — no garage's WhatsApp (v1.110): its words for the chat by a link, what it means kept by `keepLinkBuy`. */
export interface LinkBuy {
  supplierId: string;
  name: string;
  phone: string;
  text: string;
  item: OutItem;
}

export async function orderFromSupplier(orderId: string, supplierId: string, picks: BuyPick[], collect: Collect & { expectedAt?: string }): Promise<{ queued: number; link?: LinkBuy }> {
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
  const phone = await orderNumber(order, supplier, new Set(items.map((i) => offerOf(i)?.msg).filter((m): m is string => !!m)));
  if (!phone) throw new AppError('wa.err.noSupplierNumber');
  const lines: OrderLine[] = items.map((i) => {
    const o = offerOf(i);
    // v1.98 (note #88): the kind as the line's description says it, else as the supplier said it — never the app's guess
    return { name: itemTitle(i, 'en'), qty: i.qty, kind: orderKind(i, o), brand: o?.brand ?? (i.brand?.trim() || undefined), costFils: costOf(i) };
  });
  const title = [vehicle?.make, vehicle?.model, vehicle?.year].filter(Boolean).join(' ');
  const text = supplierOrderText({ title, vin: vehicle?.vin }, lines, collect, garageSigner(await getSettings()));
  const buy: BuyNote = { orderId, supplierId, lines: items.map((i) => ({ itemId: i.id, costFils: costOf(i) })), expectedAt: collect.expectedAt };
  const item: OutItem = { key: `buy:${orderId}:${supplierId}:${uid().slice(0, 8)}`, phone, title: `#${order.number} · ${supplier.name}`, parts: [{ text }], buy };
  const [r] = await queueWa([item]);
  // Nothing to send it by (v1.110, the calm-decisions audit, Н4: the sheet closed as if it went): its chat is opened by hand.
  if (r?.state === 'none') return { queued: 0, link: { supplierId, name: supplier.name, phone, text, item } };
  // Handed over already (no review on this device): kept now.
  if (r && r.state !== 'confirm') await holdMarks([item], [r]);
  return { queued: items.length };
}

/** The chat opened by hand with the order in it (as a request by a link — services/waAsk.ts): its lines «заказано»; as they were — for «Отменить». */
export async function keepLinkBuy(link: LinkBuy): Promise<OrderItem[]> {
  const were = (await db.items.bulkGet(link.item.buy!.lines.map((l) => l.itemId))).filter((i): i is OrderItem => !!i);
  await keepSentBuys([link.item]);
  return were;
}
/** «Отменить»: not ordered after all — those still as the order put them. */
export async function undoLinkBuy(were: OrderItem[]): Promise<void> {
  for (const w of were) {
    if ((await db.items.get(w.id))?.procurementStatus !== 'ordered' || w.procurementStatus === 'ordered') continue;
    await db.items.update(w.id, { procurementStatus: w.procurementStatus, supplierId: w.supplierId, costPriceFils: w.costPriceFils, expectedAt: w.expectedAt, orderedAt: w.orderedAt });
  }
}

/** The orders among what really went: their lines «заказано» at that supplier, at the price taken, expected then. */
export async function keepSentBuys(items: OutItem[]): Promise<void> {
  for (const it of items) {
    const b = it.buy;
    if (!b) continue;
    for (const l of b.lines) {
      const now = await db.items.get(l.itemId);
      // Bought or here already (another device, by hand): left as it is.
      if (!now || now.kind !== 'part' || (now.procurementStatus && now.procurementStatus !== 'needed')) continue;
      await setProcurement(l.itemId, { status: 'ordered', supplierId: b.supplierId, ...(l.costFils ? { costPriceFils: l.costFils } : {}), ...(b.expectedAt ? { expectedAt: b.expectedAt } : {}) });
    }
  }
}
