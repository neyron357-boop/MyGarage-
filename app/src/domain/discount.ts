import { isAwaitingClient, itemAmounts } from './items';
import { roundFils } from './money';
import { netFromGross } from './vat';
import type { EstimateVersion, ItemDecision, ItemKind, OrderItem } from './types';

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

/*
 * One rule of a percentage (v1.154.1): it is always the percentage of its own lines that still count — no more, no less — and it stands
 * where they stand. Its own lines: while nobody was told of it — all of the job's; once told or put on an invoice — those it was told of
 * (`OrderItem.discountOf`), those of the groups and options beside them too (`besideLines`): a line added after is at its full price until the
 * discount is given anew. So nothing of it is remembered but the percentage and the lines: whatever order he answers in, whatever is taken
 * off, priced anew or brought back — the sum is the same.
 */

/** Told of before its lines were kept (v1.154.1), or a new one beside it: as it stands until a line of it changes or a new paper goes (`oldDiscount`). */
export const isOldDiscount = (off: OrderItem[]): boolean => off.some((i) => i.approvalState !== off[0].approvalState || (i.approvalState !== 'draft' && !i.discountOf));

/** What was said of a job's discount: its quotes and his answers. */
export interface Said {
  versions: EstimateVersion[];
  decisions: ItemDecision[];
}

/** The lines a discount told before v1.154.1 was of: every line its quote showed (one written by «Готово» — not those that waited then). */
function toldOf(off: OrderItem, items: OrderItem[], { versions, decisions }: Said): string[] {
  const v = off.lastVersionId ? versions.find((x) => x.id === off.lastVersionId) : undefined;
  if (!v) return items.filter((i) => i.kind !== 'discount').map((i) => i.id);
  const own = new Set(v.items.map((s) => s.itemId));
  const said = v.atInvoice ? new Set(decisions.filter((d) => d.decision === 'approve' && d.decidedAt <= v.sentAt).map((d) => d.itemId)) : undefined;
  return (v.whole ?? v).items.filter((s) => s.kind !== 'discount' && (!said || own.has(s.itemId) || said.has(s.itemId))).map((s) => s.itemId);
}

/**
 * A discount of before v1.154.1 (`isOldDiscount`) put by the one rule, its lines read of its quote — only when something is made of it: a
 * line of it changed (`lines`), or `why` — the next quote, his «yes», the invoice. What he was told stays what he agrees to: while its lines
 * are as the last quote showed them it is `kept` — its sum as told, off those lines. Not once one of them is a draft again (it goes in the next
 * quote; till then his «yes» to another leaves it), nor on the invoice with one still waiting (only a part of it is billed). Two of them — an
 * older version left a new one beside the one told — are the last given. Undefined — nothing of it is to be touched.
 */
export function oldDiscount(items: OrderItem[], said: Said, why?: 'quote' | 'answer' | 'invoice', lines: readonly string[] = []): { items: OrderItem[]; kept?: string[] } | undefined {
  const off = discountLines(items);
  const offIds = new Set(off.map((i) => i.id));
  const number = (i: OrderItem) => said.versions.find((v) => v.id === i.lastVersionId)?.number ?? 0;
  const latest = Math.max(...off.map(number));
  const drafts = off.filter((i) => i.approvalState === 'draft');
  const last = drafts.length ? drafts : off.filter((i) => number(i) === latest);
  const of = new Set(off.flatMap((i) => i.discountOf ?? (i.approvalState === 'draft' ? [] : toldOf(i, items, said))));
  const base = discountBase(items);
  // (none of them left — off what the job has now, as the older version showed it)
  const mine = base.some((i) => of.has(i.id)) ? (id: string) => of.has(id) : () => true;
  const own = base.filter((i) => mine(i.id));
  const has = (state: OrderItem['approvalState']) => own.some((i) => i.approvalState === state);
  const changed = lines.some((id) => drafts.length > 0 || of.has(id) || offIds.has(id));
  if (!changed && (!why || (why === 'answer' && !drafts.length && has('draft')))) return undefined;
  const shown = [...said.versions].sort((a, b) => b.number - a.number).map((v) => (v.whole ?? v).items).find((l) => l.some((s) => offIds.has(s.itemId)));
  const gross = new Map(shown?.filter((s) => s.kind !== 'discount' && mine(s.itemId)).map((s) => [s.itemId, s.gross]));
  const asShown = own.length === gross.size && own.every((i) => gross.get(i.id) === itemAmounts(i).gross);
  const stands = !changed && !drafts.length && !has('draft') && (why === 'invoice' ? !has('pending') && grossOf([...base, ...off]) >= 0 : asShown);
  const pctBp = last[0].discountPctBp;
  // (its sum is the rule's already: its lines are written on it, and that is all)
  const right = asShown && -grossOf(off) === (pctBp ? discountGross({ pctBp }, grossOf(own)) : -grossOf(last));
  if (stands && !right) return { items, kept: own.map((i) => i.id) };
  return { items: items.map((i) => (!offIds.has(i.id) ? i : !last.includes(i) ? { ...i, approvalState: 'cancelled' } : i.approvalState === 'draft' || i.discountOf ? i : { ...i, discountOf: [...of] })) };
}

/** The job's lines its percentage is of (all — nobody was told yet, or it is an amount: that is off the whole job). */
export function ownLines(items: OrderItem[]): (line: Pick<OrderItem, 'id'>) => boolean {
  const of = discountLines(items).find((i) => i.discountPctBp && i.discountOf)?.discountOf;
  return (line) => !of || of.includes(line.id);
}

/**
 * The job's discount on some of its lines only — a quote's own, those agreed to, those going on the invoice: a percentage of its own lines
 * among them; an amount (it is off the whole) — as it is, unless it waits for the answer. As discount lines, not stored.
 */
export function discountOn(items: OrderItem[], lines: OrderItem[]): OrderItem[] {
  const off = discountLines(items);
  const pctBp = off.find((i) => i.discountPctBp)?.discountPctBp;
  if (isOldDiscount(off)) return off.filter((i) => i.approvalState === 'approved');
  if (!pctBp) return off.filter((i) => i.approvalState !== 'pending');
  const ids = new Set(lines.map((i) => i.id));
  const mine = ownLines(items);
  const own = discountBase(items).filter((i) => ids.has(i.id) && mine(i));
  return splitDiscount(own, discountGross({ pctBp }, grossOf(own))).map((p) => {
    const line = off.find((i) => i.vatRateBp === p.rateBp);
    return line && itemAmounts(line).gross === -p.grossFils ? line : { ...off[0], id: line?.id ?? `${off[0].id}:${p.rateBp}`, ...discountPrice(p) };
  });
}

/** What the customer has agreed to pay: the lines he agreed to, with their discount — the job's sum before its invoice (`orderDue`). */
export function agreedGross(items: OrderItem[]): number {
  const base = discountBase(items);
  const agreed = base.filter((i) => i.approvalState === 'approved');
  const off = discountOn(items, agreed);
  // (an amount is off the whole job: not agreed yet — it counts once nothing else waits, as the invoice will have it)
  const early = off.some((i) => i.approvalState === 'draft' && !i.discountPctBp) && (base.length > agreed.length || discountOutgrows(items));
  return grossOf(agreed) + (early ? 0 : grossOf(off));
}

/** The lines an invoice made now would have (`quickInvoice`): agreed, or agreed on the way — not one still waiting for his answer — and their discount. */
export function toInvoice({ items: all, ...said }: { items: OrderItem[] } & Said): OrderItem[] {
  const old = isOldDiscount(discountLines(all)) ? oldDiscount(all, said, 'invoice') : undefined;
  const items = old?.items ?? all;
  const base = discountBase(items);
  const lines = base.filter((i) => i.approvalState !== 'pending');
  const off = discountLines(items);
  const of = off.find((i) => i.discountOf)?.discountOf;
  // (an amount goes whole: with a line of it waiting for his answer it waits too)
  const whole = !!old?.kept || !off.some((i) => i.discountPctBp);
  const waits = !old?.kept && base.some((i) => i.approvalState === 'pending' && (!of || of.includes(i.id)));
  const going = whole ? (waits ? [] : off) : discountOn(items, lines);
  return [...lines, ...going.filter((i) => itemAmounts(i).gross !== 0)].map((i) => ({ ...i, approvalState: 'approved' }));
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
 * Where a discount stands and what it comes to, by its own lines (`own`) as they are now: one of them is to go to him (again) — it goes
 * with them; one waits for his answer — it waits; all agreed — it is agreed. None left — a draft of nothing, kept for the line that comes
 * back. Told of to nobody (`told` — no) — a draft. An amount more than the job's lines come to is no discount of theirs: a draft, to be put
 * right. `parts` — of a percentage: an amount is as it was given.
 */
export function settledDiscount(items: OrderItem[], own: OrderItem[], told: boolean): { state: 'draft' | 'pending' | 'approved'; parts?: DiscountPart[] } {
  const pctBp = discountLines(items).find((i) => i.discountPctBp)?.discountPctBp;
  const state = !told || !own.length || own.some((i) => i.approvalState === 'draft') || (!pctBp && discountOutgrows(items)) ? 'draft' : own.some(isAwaitingClient) ? 'pending' : 'approved';
  return { state, ...(pctBp ? { parts: splitDiscount(own, discountGross({ pctBp }, grossOf(own))) } : {}) };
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
