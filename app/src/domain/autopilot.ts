import { openAfter } from './askTurns';
import { liveLines } from './flow';
import { itemAmounts } from './items';
import { groupOf, groupsAwaiting, groupsOf } from './lineGroups';
import type { Order, OrderItem, PartAsk } from './types';

/*
 * A request's autopilot (v0.98, the manager: «от меня потребуется все это зарегистрировать и найти эти запчасти, цены, создать
 * смету и отправить на согласование. Все это я делал вручную, мне нужно, чтобы и мониторил, и все это за меня автоматически
 * делал»): a job made of a request in WhatsApp (services/waRequest.ts) goes on by itself as far as it may — what is left for
 * the manager is one tap a step, with what it does in sight (nothing goes to WhatsApp by itself — v0.84.4):
 *   ask    — its parts have no price and nobody was asked: «Спросить цены · 3» (the suppliers ranked for the job);
 *   wait   — asked, prices still coming;
 *   left   — the parts are priced (by the suppliers' answers, the sale price by the garage's markup), a line still has no price
 *            (a work the history knows no price of): it is named;
 *   quote  — every line priced: «Смета готова · 1 250 AED» («Клиенту» at the bottom sends it).
 * v1.134 (the owner, 29/12: «Готовая смета во всех заказах с запросом цен; отправляете вы касанием»): so goes every job whose suppliers
 * were asked, not only a request's.
 * Pure: the job's lines and its requests to suppliers → the step.
 */

export type AutopilotStep = 'ask' | 'wait' | 'left' | 'quote' | 'none';

type Line = Pick<OrderItem, 'id' | 'kind' | 'approvalState' | 'customerSupplied' | 'offers' | 'costPriceFils' | 'unitPriceFils' | 'unitGrossFils' | 'qty' | 'vatRateBp' | 'unconfirmed' | 'lineOff'> & Partial<OrderItem>;

/** The parts a supplier is to price: bought by the garage, still drafts, no price on them yet — a supplier's, or the customer's typed by hand. */
export function partsToPrice<T extends Line>(items: T[]): T[] {
  return items.filter((i) => i.kind === 'part' && !i.customerSupplied && i.approvalState === 'draft' && !i.unconfirmed && i.costPriceFils === undefined && !i.zeroByHand && !(i.unitPriceFils > 0) && !(i.offers ?? []).some((o) => !o.na && (o.costFils ?? 0) > 0));
}

/** v1.138: a shop asked this long ago (its open hours) and no price — silent. */
export const SILENT_MS = 2 * 3600_000;

type AskSaid = Pick<PartAsk, 'items' | 'at' | 'supplierId' | 'heard'>;

/** The part is not to be had where it was asked: every shop asked said so. */
function refused(i: Line, asks: AskSaid[]): boolean {
  return asks.every((a) => a.heard?.parts[i.id] === 'no' || (i.offers ?? []).some((o) => o.na && o.supplierId === a.supplierId));
}

/**
 * The parts asked about that nobody named a price of (the audit of 30/12, №2: seven requests of ten stay unanswered, and the job stood
 * on «Ждём цены»): the newest request for it is two open hours old, or every shop asked said it has none. `next` — when the first
 * of the others becomes so.
 */
export function silentParts<T extends Line>(items: T[], asks: AskSaid[], now: number): { parts: T[]; next?: number } {
  const parts: T[] = [];
  let next: number | undefined;
  for (const i of partsToPrice(items)) {
    const mine = asks.filter((a) => a.items.includes(i.id));
    if (!mine.length) continue;
    const last = Math.max(...mine.map((a) => Date.parse(a.at)));
    if (last <= now && (openAfter(last, SILENT_MS) <= now || refused(i, mine))) parts.push(i);
    else {
      const at = openAfter(last, SILENT_MS);
      next = next === undefined ? at : Math.min(next, at);
    }
  }
  return { parts, ...(next === undefined ? {} : { next }) };
}

export function autopilotStep(items: Line[], asks: Pick<PartAsk, 'items' | 'at'>[] = []): AutopilotStep {
  const live = liveLines(items as OrderItem[]).filter((i) => i.kind !== 'discount');
  if (!live.length) return 'none';
  const drafts = live.filter((i) => i.approvalState === 'draft');
  // Sent to the customer already (or agreed): the autopilot's part is done.
  if (!drafts.length) return 'none';
  const toPrice = partsToPrice(drafts as OrderItem[]);
  const asked = new Set(asks.flatMap((a) => a.items));
  if (toPrice.some((i) => !asked.has(i.id))) return 'ask';
  if (toPrice.length) return 'wait';
  const unpriced = drafts.filter((i) => !i.customerSupplied && !i.zeroByHand && !(itemAmounts(i as OrderItem).gross > 0));
  return unpriced.length ? 'left' : 'quote';
}

/**
 * The quote's options or its groups are with the customer, not chosen yet: no quote to send again (they would go summed as one), the
 * answer is waited for. Over once any of their lines is decided another way («agreed in person», sent whole).
 */
export function quoteOut(o: Partial<Pick<Order, 'quoteOptions' | 'lineGroups' | 'groupOn' | 'groupsSent' | 'groupsAre'>>, items: OrderItem[]): boolean {
  const drafts = (lines: OrderItem[]) => lines.every((i) => i.approvalState === 'draft' || i.approvalState === 'cancelled');
  const sent = o.quoteOptions?.some((x) => x.chosenAt) ? [] : (o.quoteOptions ?? []).filter((x) => x.sentAt);
  if (sent.length && drafts(items.filter((i) => sent.some((x) => x.itemIds.includes(i.id))))) return true;
  const ids = groupsAwaiting(o);
  const groups = groupsOf(o);
  return ids.length > 0 && drafts(items.filter((i) => i.kind !== 'discount' && ids.includes(groupOf(i, groups))));
}
