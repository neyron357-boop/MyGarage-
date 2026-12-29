import { db } from '../db/db';
import { autopilotStep, partsToPrice, type AutopilotStep } from '../domain/autopilot';
import { liveLines } from '../domain/flow';
import { groupOf, groupsAwaiting, groupsOf } from '../domain/lineGroups';
import { itemAmounts } from '../domain/items';
import { optionGross, optionsToChoose } from '../domain/quoteOptions';
import type { Order, OrderItem } from '../domain/types';
import { waAutoOf } from '../domain/waAuto';
import { waDigits } from '../domain/whatsapp';
import { AppError } from './errors';
import { getSettings } from './settings';
import { suppliersForJob } from './supplierRank';
import { askSuppliers } from './waAsk';

/*
 * A request's autopilot on its job (v0.98, domain/autopilot.ts): where it stands and its one next step — the suppliers to ask
 * (the best ranked for this car and these parts, as «Поставщики» lists them), the answers coming, the quote ready.
 */

export interface AutopilotView {
  step: AutopilotStep;
  /** The parts to ask the price of (not asked yet). */
  parts: OrderItem[];
  /** Whom to ask: the first of the ranked suppliers with a WhatsApp number. */
  suppliers: { id: string; name: string }[];
  /** Asked about this job, and of them answered. */
  asked: number;
  answered: number;
  /** Lines still without a price (the parts priced). */
  left: OrderItem[];
  totalFils: number;
  /** Every priced part is at its supplier's answer with the markup (else a price was put by hand: not said so). */
  byAnswers: boolean;
  /** v1.134: no work on the quote, and nobody said there is none (× on the labour charge) — its sum is without it. */
  noLabour: boolean;
  /** The quote's options to choose between (the audit of 30/11, В2: «оригинал / копия» summed as one quote) — each its own sum. */
  optionTotals?: number[];
}

/** How many suppliers the autopilot asks (no more than the garage's own limit). */
export const AUTO_ASK = 3;

/** Has an autopilot: made of a request in WhatsApp, or (v1.134) its suppliers were asked for prices. */
export const hasAutopilot = (o: Pick<Order, 'fromChat' | 'asks'>): boolean => !!o.fromChat || !!o.asks?.length;

/**
 * The quote's options or its groups are with the customer, not chosen yet: no quote to send again (they would go summed as one), the
 * answer is waited for. Over once any of their lines is decided another way («agreed in person», sent whole).
 */
export function quoteOut(o: Order, items: OrderItem[]): boolean {
  const drafts = (lines: OrderItem[]) => lines.every((i) => i.approvalState === 'draft' || i.approvalState === 'cancelled');
  const sent = o.quoteOptions?.some((x) => x.chosenAt) ? [] : (o.quoteOptions ?? []).filter((x) => x.sentAt);
  if (sent.length && drafts(items.filter((i) => sent.some((x) => x.itemIds.includes(i.id))))) return true;
  const ids = groupsAwaiting(o);
  const groups = groupsOf(o);
  return ids.length > 0 && drafts(items.filter((i) => i.kind !== 'discount' && ids.includes(groupOf(i, groups))));
}

/** The job's autopilot (`hasAutopilot`). */
export async function autopilotOf(orderId: string): Promise<AutopilotView | undefined> {
  const order = await db.orders.get(orderId);
  if (!order || !hasAutopilot(order)) return undefined;
  const items = await db.items.where('orderId').equals(orderId).toArray();
  const asks = order.asks ?? [];
  const next = autopilotStep(items, asks);
  const step = next === 'quote' && quoteOut(order, items) ? 'none' : next;
  const asked = new Set(asks.flatMap((a) => a.items));
  const parts = partsToPrice(items).filter((i) => !asked.has(i.id));
  let suppliers: AutopilotView['suppliers'] = [];
  if (step === 'ask') {
    const max = Math.min(AUTO_ASK, waAutoOf((await getSettings()).waAuto).ask.max);
    const ranked = await suppliersForJob(orderId, 'en');
    suppliers = (ranked?.parts ?? [])
      .filter((r) => !!waDigits(r.supplier.phone) || !!r.chat)
      .slice(0, max)
      .map((r) => ({ id: r.supplier.id, name: r.supplier.name }));
  }
  const live = liveLines(items).filter((i) => i.kind !== 'discount');
  return {
    step,
    parts,
    suppliers,
    asked: asks.length,
    answered: asks.filter((a) => (a.replies ?? []).some((r) => r.lines > 0)).length,
    left: live.filter((i) => i.approvalState === 'draft' && !i.customerSupplied && !(itemAmounts(i).gross > 0)),
    // (v1.134: the job's discount too — the sum is the one the customer gets)
    totalFils: liveLines(items).reduce((n, i) => n + (itemAmounts(i).gross || 0), 0),
    byAnswers: live.filter((i) => i.kind === 'part' && !i.customerSupplied && i.approvalState === 'draft').every((i) => i.costBy?.price !== undefined && i.unitPriceFils === i.costBy.price),
    noLabour: !order.labourOff && !live.some((i) => i.kind === 'labor' && !i.outsource),
    optionTotals: ((o) => (o.length ? o.map((x) => optionGross(items, x)) : undefined))(optionsToChoose(items, order.quoteOptions)),
  };
}

/** «Спросить цены»: the request to the ranked suppliers — through «Проверить и отправить», as every message (v0.84.4). */
export async function askForPrices(orderId: string): Promise<{ asked: number; noNumber: string[] }> {
  const v = await autopilotOf(orderId);
  if (!v || v.step !== 'ask' || !v.parts.length) throw new AppError('autopilot.nothingToAsk');
  if (!v.suppliers.length) throw new AppError('autopilot.noSuppliers');
  return askSuppliers(
    orderId,
    v.suppliers.map((s) => ({ supplierId: s.id })),
    { items: v.parts, sheets: [], usedFiles: [] },
  );
}
