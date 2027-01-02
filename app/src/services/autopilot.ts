import { db } from '../db/db';
import { askedFor } from '../domain/askedBefore';
import { nextToAsk } from '../domain/askPick';
import { anyCountryPart } from '../domain/carOrigin';
import { mostOrdered, soldForMake } from '../domain/oftenOrdered';
import { wholeTable } from './tableCache';
import type { Ranked } from '../domain/supplierRank';
import { autopilotStep, quoteOut, type AutopilotStep } from '../domain/autopilot';
import { isAside, liveLines } from '../domain/flow';
import { itemAmounts, itemTitle } from '../domain/items';
import { linePill, nextPill, type PillFacts } from '../domain/linePill';
import type { Order, OrderItem } from '../domain/types';
import { waAutoOf } from '../domain/waAuto';
import { waDigits } from '../domain/whatsapp';
import { waTarget } from '../domain/supplierWa';
import { waAsks } from './waConfirm';
import { waStore } from './whatsapp';
import { activeTurns } from './askTurns';
import { AppError } from './errors';
import { getSettings } from './settings';
import { suppliersForJob } from './supplierRank';
import { askedBefore, askSuppliers } from './waAsk';

/*
 * A request's autopilot on its job (v0.98, domain/autopilot.ts): how far its quote is (the news «Смета готова»), and — on the lines
 * themselves since v1.152 (the owner's №17: «Умная пилюля») — whom to ask the price of each part of: those the garage
 * orders from most (v1.166), as «Спросить цену» offers them.
 */

export interface AutopilotView {
  step: AutopilotStep;
  totalFils: number;
  /** Every priced part is at its supplier's answer with the markup (else a price was put by hand: not said so). */
  byAnswers: boolean;
  /** v1.134: no work on the quote, and nobody said there is none (× on the labour charge) — its sum is without it. */
  noLabour: boolean;
}

/** How many suppliers the autopilot asks (no more than the garage's own limit). */
export const AUTO_ASK = 3;

/** Has an autopilot: made of a request in WhatsApp, or (v1.134) its suppliers were asked for prices. */
export const hasAutopilot = (o: Pick<Order, 'fromChat' | 'asks'>): boolean => !!o.fromChat || !!o.asks?.length;

export { quoteOut };

/** The job's autopilot (`hasAutopilot`). */
export async function autopilotOf(orderId: string): Promise<AutopilotView | undefined> {
  const order = await db.orders.get(orderId);
  if (!order || !hasAutopilot(order)) return undefined;
  const items = await db.items.where('orderId').equals(orderId).toArray();
  const next = autopilotStep(items, order.asks ?? []);
  const live = liveLines(items).filter((i) => i.kind !== 'discount');
  return {
    step: next === 'quote' && quoteOut(order, items) ? 'none' : next,
    // (v1.134: the job's discount too — the sum is the one the customer gets)
    totalFils: liveLines(items).reduce((n, i) => n + (itemAmounts(i).gross || 0), 0),
    byAnswers: live.filter((i) => i.kind === 'part' && !i.customerSupplied && i.approvalState === 'draft').every((i) => i.costBy?.price !== undefined && i.unitPriceFils === i.costBy.price),
    noLabour: !order.labourOff && !live.some((i) => i.kind === 'labor' && !i.outsource),
  };
}

/** What the lines' pills say (domain/linePill.ts), read of the job. */
export interface LineAsks {
  /** The parts whose request is on its way: prepared and not sent yet, or a queue of suppliers goes on over them. */
  busy: ReadonlySet<string>;
  /** Whom to ask about a part — those ordered from most not asked about it yet, at most `AUTO_ASK`. */
  who: ReadonlyMap<string, { id: string; name: string }[]>;
  /** When a pill's word changes by itself (then it is read again). */
  next?: number;
}

const factsOf = (order: Pick<Order, 'fromChat' | 'asks'>, now: number): Pick<PillFacts, 'asks' | 'now' | 'asking'> => ({ asks: order.asks ?? [], now, asking: hasAutopilot(order) });

export async function lineAsks(orderId: string, now = Date.now()): Promise<LineAsks> {
  const order = await db.orders.get(orderId);
  if (!order || !hasAutopilot(order)) return { busy: new Set(), who: new Map() };
  const items = await db.items.where('orderId').equals(orderId).toArray();
  const asks = order.asks ?? [];
  // A queue with nobody left to ask goes on no more; a request prepared and not sent yet — its parts are being asked.
  const at = new Map(asks.map((a) => [a.id, Date.parse(a.at)]));
  const box = waStore().outbox;
  const goes = (s: { key: string; ask: string }) => ['queued', 'held', 'sending'].includes(box[s.key]?.state ?? '') || (at.get(s.ask) ?? 0) > now;
  const busy = new Set([
    ...activeTurns(order).flatMap((q) => (q.steps.some(goes) ? q.parts : [])),
    ...waAsks().flatMap((a) => (a.item.ask?.orderId === orderId ? a.item.ask.ask.items : [])),
  ]);
  const facts = factsOf(order, now);
  // (those that would say «Спросить» if there is somebody to ask)
  const open = items.filter((i) => linePill(i, { ...facts, busy: busy.has(i.id), others: 1 }) === 'ask');
  const who = new Map<string, { id: string; name: string }[]>();
  if (open.length) {
    // Never a shop asked about the part already, nor one whose number is known not to be on WhatsApp.
    const before = await askedBefore(order);
    const max = Math.min(AUTO_ASK, waAutoOf((await getSettings()).waAuto).ask.max);
    for (const draft of [false, true]) {
      const mine = open.filter((i) => isAside(i) === draft);
      if (!mine.length) continue;
      const data = await suppliersForJob(orderId, 'en', wholeTable, draft);
      const make = data?.vehicle?.make;
      // (v1.166, №7: the same shops as «Спросить цену» offers — those ordered from most)
      const reachable = (r: Ranked) => !!r.chat || (!!waDigits(r.supplier.phone) && waTarget(r.supplier).state !== 'none');
      for (const i of mine) {
        const any = anyCountryPart(itemTitle(i, 'en'));
        const list = nextToAsk(mostOrdered(data?.parts ?? [], data?.ordered ?? new Map(), any ? undefined : make), [i], { before: (r) => askedFor(before, r.supplier.id, r.supplier.phone), reachable, sells: (r) => any || soldForMake(r, make) }, max);
        if (list.length) who.set(i.id, list.map((r) => ({ id: r.supplier.id, name: r.supplier.name })));
      }
    }
  }
  return { busy, who, next: nextPill(items, asks, now) };
}

/** The parts that go with one asked about: those whose pills say the same and that these suppliers were not asked about — one message, not one a part. */
export const askedTogether = (l: LineAsks, items: OrderItem[], itemId: string): OrderItem[] => {
  const one = items.find((i) => i.id === itemId);
  return one ? [one, ...items.filter((i) => i.id !== itemId && l.who.has(i.id) && isAside(i) === isAside(one))] : [];
};

/**
 * «Спросить» on a line (v1.152): the request to the suppliers its pill names — through «Проверить и отправить», as every message
 * (v0.84.4). Read anew: a second tap, or one on an old screen, asks nobody twice.
 */
export async function askAbout(orderId: string, itemId: string): Promise<{ asked: number; noNumber: string[]; noWa: string[]; notSent?: string[] }> {
  const l = await lineAsks(orderId);
  const who = l.who.get(itemId);
  if (!who?.length) throw new AppError('autopilot.nothingToAsk');
  const items = await db.items.where('orderId').equals(orderId).toArray();
  return askSuppliers(
    orderId,
    who.map((s) => ({ supplierId: s.id })),
    { items: askedTogether(l, items, itemId), sheets: [], usedFiles: [] },
  );
}
