import { isAwaitingClient, itemAmounts } from './items';
import { roundFils } from './money';
import { netFromGross } from './vat';
import type { ItemKind, OrderItem } from './types';

/**
 * A discount on the job: a percentage of its lines (basis points, 1000 = 10 %) or an amount off the
 * total (gross fils — what the customer pays less). It becomes discount lines (kind `discount`).
 */
export type DiscountSpec = { pctBp: number } | { grossFils: number };

// (An unconfirmed line — v0.88 — is not on the invoice: no discount on it.)
// v1.151: a line waiting for the customer's answer counts too, as in the job's total (`liveLines`): until then the discount of a quote he
// had not answered was not seen — the sheet opened at 0.00 and a second discount line was added to the first.
const counted = (i: OrderItem) => (i.approvalState === 'draft' && !i.unconfirmed) || i.approvalState === 'pending' || i.approvalState === 'approved';

/** The lines a discount applies to: what the job comes to, discounts aside. */
export function discountBase(items: OrderItem[]): OrderItem[] {
  return items.filter((i) => counted(i) && i.kind !== 'discount');
}

/** The job's discount lines that count (told to the customer or not, agreed, invoiced). */
export function discountLines(items: OrderItem[]): OrderItem[] {
  return items.filter((i) => counted(i) && i.kind === 'discount');
}

export function grossOf(items: OrderItem[]): number {
  return items.reduce((s, i) => s + itemAmounts(i).gross, 0);
}

/** How much the customer saves (gross fils) with this discount on lines worth `baseGross`. */
export function discountGross(spec: DiscountSpec, baseGross: number): number {
  return 'pctBp' in spec ? roundFils((baseGross * spec.pctBp) / 10000) : spec.grossFils;
}

/**
 * What a discount still waiting becomes with the lines of the quote it went in (v1.154.1) — it is their price, nobody answers it by itself.
 * `told` — those lines as they are now, `off` — the quote's discount, `over` — the lines it was counted on (`discountHolds`). Some still
 * wait — it waits with them (nothing). None does: some agreed, none to be told anew and the discount still theirs — agreed with them; else
 * a draft again: a line taken back or at a new price, one refused or taken off the job (10 % of it is no discount of the rest), all refused.
 */
export function discountWith(told: OrderItem[], off: OrderItem[], over: OrderItem[]): 'approve' | 'draft' | undefined {
  const own = told.filter((i) => i.kind !== 'discount');
  if (own.some(isAwaitingClient)) return undefined;
  if (own.some((i) => i.approvalState === 'draft' && !i.unconfirmed)) return 'draft';
  return own.some((i) => i.approvalState === 'approved' || i.approvalState === 'pending') && discountHolds(off, over) ? 'approve' : 'draft';
}

/**
 * Whether a discount told to the customer (`off`: its line of each VAT rate) is still the one of the lines it was counted on (`over`), as
 * they are now — those he agreed to or was told: a percentage — of all of them, to the fils; an amount — no more than they come to.
 */
export function discountHolds(off: OrderItem[], over: OrderItem[]): boolean {
  const left = grossOf(over.filter((i) => i.kind !== 'discount' && (i.approvalState === 'approved' || i.approvalState === 'pending')));
  const pctBp = off.find((i) => i.discountPctBp)?.discountPctBp;
  return pctBp ? discountGross({ pctBp }, left) === -grossOf(off) : -grossOf(off) <= left;
}

/** An amount off that is more than the job's lines (a percentage never is: it follows them). */
export function discountOutgrows(items: OrderItem[]): boolean {
  return -grossOf(discountLines(items).filter((i) => !i.discountPctBp)) > grossOf(discountBase(items));
}

/** The discount now on the job, as it was given: a percentage, an amount, or none. */
export function currentDiscount(items: OrderItem[]): DiscountSpec | null {
  const lines = discountLines(items);
  if (!lines.length) return null;
  const pct = lines.find((i) => i.discountPctBp)?.discountPctBp;
  return pct ? { pctBp: pct } : { grossFils: -grossOf(lines) };
}

export interface DiscountPart {
  rateBp: number;
  grossFils: number;
}

/**
 * One discount line per VAT rate of the lines, each in proportion to their gross: on taxed lines the
 * discount lowers their VAT too, on lines without VAT it carries none.
 */
export function splitDiscount(base: OrderItem[], grossOff: number): DiscountPart[] {
  const byRate = new Map<number, number>();
  for (const i of base) {
    const g = itemAmounts(i).gross;
    if (g > 0) byRate.set(i.vatRateBp, (byRate.get(i.vatRateBp) ?? 0) + g);
  }
  const total = [...byRate.values()].reduce((a, b) => a + b, 0);
  if (grossOff <= 0 || total <= 0) return [];
  const rates = [...byRate.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  let left = grossOff;
  const parts: DiscountPart[] = [];
  rates.forEach(([rateBp, g], k) => {
    const share = k === rates.length - 1 ? left : Math.min(left, roundFils((grossOff * g) / total));
    left -= share;
    if (share > 0) parts.push({ rateBp, grossFils: share });
  });
  return parts;
}

/** The price of a discount line: its gross kept to the fils, the VAT taken out of it. */
export function discountPrice(p: DiscountPart): Pick<OrderItem, 'unitPriceFils' | 'unitGrossFils' | 'vatRateBp'> {
  return p.rateBp > 0
    ? { unitPriceFils: netFromGross(p.grossFils, p.rateBp), unitGrossFils: p.grossFils, vatRateBp: p.rateBp }
    : { unitPriceFils: p.grossFils, unitGrossFils: undefined, vatRateBp: 0 };
}

/** A discount written on lines there are (`free` — draft ones): which take which part, the parts that need a line, the lines not needed. */
export function placeDiscount(free: OrderItem[], parts: DiscountPart[]): { put: { id: string; part: DiscountPart }[]; add: DiscountPart[]; gone: string[] } {
  const left = [...free];
  const put: { id: string; part: DiscountPart }[] = [];
  const add: DiscountPart[] = [];
  for (const part of parts) {
    const k = left.findIndex((d) => d.vatRateBp === part.rateBp);
    const d = k >= 0 ? left.splice(k, 1)[0] : left.shift();
    if (d) put.push({ id: d.id, part });
    else add.push(part);
  }
  return { put, add, gone: left.map((d) => d.id) };
}

/**
 * The job's percentage discount as its lines (`base`) are now, while it is a draft; undefined — none, or it is right already. No lines —
 * kept at nothing (v1.154.1: it went with the last line, and «Отменить» brought the line back 10 % dearer).
 */
export function fitPercent(items: OrderItem[], base: OrderItem[] = discountBase(items)): { pctBp: number; parts: DiscountPart[] } | undefined {
  const drafts = items.filter((i) => i.kind === 'discount' && i.approvalState === 'draft');
  const pctBp = drafts.find((d) => d.discountPctBp)?.discountPctBp;
  if (!pctBp) return undefined;
  const split = splitDiscount(base, discountGross({ pctBp }, grossOf(base)));
  const parts = split.length ? split : [{ rateBp: drafts[0].vatRateBp, grossFils: 0 }];
  const same = parts.length === drafts.length && parts.every((p) => drafts.some((d) => d.vatRateBp === p.rateBp && itemAmounts(d).gross === -p.grossFils));
  return same ? undefined : { pctBp, parts };
}

/** Titles of a discount line: "Discount 10%" on the documents, "Скидка 10 %" on a Russian screen. */
export function discountTitles(spec: DiscountSpec): { titleEn: string; titleRu: string } {
  if (!('pctBp' in spec)) return { titleEn: 'Discount', titleRu: 'Скидка' };
  const pct = String(spec.pctBp / 100);
  return { titleEn: `Discount ${pct}%`, titleRu: `Скидка ${pct.replace('.', ',')} %` };
}

/** Totals to pay with round numbers (to 1, 10, 50, 100 AED) below the current one, for one-tap discounts. */
export function roundTotals(grossFils: number): number[] {
  const out: number[] = [];
  for (const step of [100, 1000, 5000, 10000]) {
    const to = Math.floor(grossFils / step) * step;
    if (to > 0 && to < grossFils && !out.includes(to)) out.push(to);
  }
  return out.slice(0, 3);
}

/** v1.138: the round totals of «Выписать инвойс?» — not under what is paid already. */
export const roundChoices = (grossFils: number, paidFils = 0): number[] => roundTotals(grossFils).filter((to) => to >= paidFils);

/** The discount that brings the lines to this total (the job's own one, if any, gives way to it); none — nothing to take off. */
export function discountTo(items: OrderItem[], toFils: number): DiscountSpec | undefined {
  const before = grossOf(discountBase(items));
  return toFils > 0 && toFils < before ? { grossFils: before - toFils } : undefined;
}

/* ---------------- The discount on documents ---------------- */

/**
 * Whole fils close to `ideal` that add up to exactly `total`: each one is the ideal rounded down or up
 * (the ones that rounding moved furthest in the needed direction give way first).
 */
export function roundToTotal(ideal: number[], total: number): number[] {
  const out = ideal.map((x) => Math.round(x));
  let diff = total - out.reduce((a, b) => a + b, 0);
  while (diff !== 0 && out.length) {
    const step = Math.sign(diff);
    let best = 0;
    for (let i = 1; i < out.length; i++) if ((ideal[i] - out[i]) * step > (ideal[best] - out[best]) * step) best = i;
    out[best] += step;
    diff -= step;
  }
  return out;
}

/** `total` fils split in proportion to the weights, exactly. */
export function apportion(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  return sum > 0 ? roundToTotal(weights.map((w) => (total * w) / sum), total) : weights.map(() => 0);
}

/** A priced line of a document (invoice or quotation line). Discount lines are negative. */
export interface PricedLine {
  kind: ItemKind;
  net: number;
  vat: number;
  gross: number;
  /** Not kept on quotations sent before it was: lines with VAT and without are then told apart by their VAT. */
  vatRateBp?: number;
  /** The line's own discount without VAT (v0.82): `net` is after it — it goes into its Discount column too. */
  discountFils?: number;
}

export interface SpreadLine<T> {
  line: T;
  /** The line's part of the discount, excl. VAT (an amount off, positive). */
  discount: number;
  /** VAT and total of the line after its part of the discount. */
  vat: number;
  gross: number;
}

export interface SpreadDiscount<T> {
  /** Every line that is not a discount, in their order. */
  lines: SpreadLine<T>[];
  /** Discount lines without a line of their VAT rate to sit on: printed as they are. */
  rest: T[];
  /** What the lines come to before the discount (gross). */
  subtotal: number;
  /** All discount lines together (gross, negative). */
  discount: number;
}

const rateKey = (l: PricedLine) => l.vatRateBp ?? (l.vat === 0 ? 0 : -1);

/**
 * The discount as the garage's documents print it: in each line's Discount column (excl. VAT, like its
 * price), with the line's VAT and total after it, and once in the totals. The discount lines of each VAT
 * rate are shared over that rate's lines in proportion to their totals. Exact to the fils: the lines'
 * totals, VAT and discounts add up to the document's, and price × qty − discount + VAT = total on every line.
 * `spreadable`: lines that may take a share (not price ranges).
 */
export function spreadDiscount<T extends PricedLine>(lines: T[], spreadable: (l: T) => boolean = () => true): SpreadDiscount<T> {
  const base = lines.filter((l) => l.kind !== 'discount');
  const discounts = lines.filter((l) => l.kind === 'discount');
  // A line's own discount (v0.82) is in its column from the start; the job's discount is added to it below.
  const own = (l: T) => l.discountFils ?? 0;
  const out: SpreadLine<T>[] = base.map((line) => ({ line, discount: own(line), vat: line.vat, gross: line.gross }));
  const rest: T[] = [];
  for (const key of new Set(discounts.map(rateKey))) {
    const ds = discounts.filter((d) => rateKey(d) === key);
    const off = -ds.reduce((a, d) => a + d.gross, 0);
    const vatOff = -ds.reduce((a, d) => a + d.vat, 0);
    const idx = base.flatMap((l, i) => (rateKey(l) === key && l.gross > 0 && spreadable(l) ? [i] : []));
    const weights = idx.map((i) => base[i].gross);
    if (off <= 0 || off > weights.reduce((a, b) => a + b, 0)) {
      rest.push(...ds);
      continue;
    }
    const after = apportion(off, weights).map((share, k) => base[idx[k]].gross - share);
    // VAT after the discount: as each line's VAT would be on its new total, rounded so that together they
    // are exactly the document's VAT.
    const share = (l: T) => (l.vatRateBp !== undefined ? l.vatRateBp / (10000 + l.vatRateBp) : l.vat / l.gross);
    const vatAfter = idx.reduce((a, i) => a + base[i].vat, 0) - vatOff;
    const vats = roundToTotal(after.map((g, k) => g * share(base[idx[k]])), vatAfter);
    idx.forEach((i, k) => {
      out[i] = { line: base[i], discount: own(base[i]) + base[i].net - (after[k] - vats[k]), vat: vats[k], gross: after[k] };
    });
  }
  return { lines: out, rest, subtotal: base.reduce((a, l) => a + l.gross, 0), discount: discounts.reduce((a, d) => a + d.gross, 0) };
}

/**
 * The discount as the documents print it (v1.62, the owner: «когда добавляю общую скидку, в инвойсе или в смете она распределяется по
 * всем позициям — этого не нужно; все цены позиций такими же, какими были до скидки, просто итог суммы уменьшается»): each line at its
 * own amounts — its own discount (v0.82) in its Discount column, its VAT and total as they are; the job's discount lines only once, in
 * the totals (`discount` — together, with VAT, negative; `vat` — their VAT, negative). The lines' totals and the discount add up to
 * the document's total. `spreadDiscount` (v0.42–v1.61: a share on every line) is not used by the documents any more.
 */
export function discountInTotals<T extends PricedLine>(lines: T[]): { lines: SpreadLine<T>[]; discount: number; vat: number } {
  const discounts = lines.filter((l) => l.kind === 'discount');
  return {
    lines: lines.filter((l) => l.kind !== 'discount').map((line) => ({ line, discount: line.discountFils ?? 0, vat: line.vat, gross: line.gross })),
    discount: discounts.reduce((a, d) => a + d.gross, 0),
    vat: discounts.reduce((a, d) => a + d.vat, 0),
  };
}

/** "10%" when the discount lines were given as a percentage ("Discount 10%", "Скидка 10 %"). */
export function discountPctLabel(titles: string[]): string | undefined {
  const m = titles.map((s) => /(\d+(?:[.,]\d+)?)\s?%/.exec(s)).find(Boolean);
  return m ? `${m[1].replace(',', '.')}%` : undefined;
}
