import { liveLines } from './flow';
import { boughtOutside, type Bill } from './profit';
import { amountsBeforeOff, buyTakesVat, itemAmounts, itemOff, itemTitle } from './items';
import { isLabourCharge } from './linePrices';
import { roundFils } from './money';
import type { Expense, Lang, OrderItem } from './types';
import { vatOf, type Amounts } from './vat';

/*
 * The job for the owner to check (v0.82, the owner's note 24/11: «отправку владельцу для подтверждения — PDF, качественнее и
 * понятнее; поставщика — в отдельную вкладку, с логотипом из WhatsApp; прозрачно все данные; распиши таксы понятно; чаще
 * это с просьбой спросить владельца, сколько ставить за оплату труда — чтобы готовое короткое сообщение было»). Pure: what
 * every line is bought and sold for, each without VAT, its VAT and with it; the job's VAT — taken from the customer, paid
 * to the sellers, what is left to pay; the profit with VAT (as the garage's books count it — `jobProfit`) and without;
 * the sellers each with their lines. The PDF — pdf/ownerCheck.tsx; the data — services/ownerCheck.ts.
 */

export interface OwnerLine {
  name: string;
  qty: number;
  kind: OrderItem['kind'];
  /** The customer pays — after the line's own discount (`off`, without VAT). */
  sale: Amounts;
  off: number;
  /** Bought or paid out (none — not entered yet; a customer's own part — nothing). */
  buy?: Amounts;
  supplierId?: string;
  own?: boolean;
  /** v1.140: off the garage's own shelf — its cost is in that row, not «no cost». */
  shelf?: true;
  /** Work handed outside (what we pay them is its «buy»). */
  outside?: boolean;
  /**
   * v1.62 (the owner: «подшипники левый и правый — 2 штуки, каждый по 140: сначала одна штука сколько стоит, в позиции 2 штуки — 2
   * штуки вот это будет стоить»): one piece without VAT — what it is bought for and sold for (before the line's own discount); only
   * when the line is not one piece.
   */
  each?: { buy?: number; sale?: number };
}

export interface OwnerExtra {
  name: string;
  buy: Amounts;
}

export interface OwnerSeller {
  supplierId: string;
  lines: { name: string; qty: number; buy?: Amounts }[];
  /** What they are paid for this job, with VAT (lines whose cost is known). */
  total: number;
}

/** v1.153 (№20): a line that makes the profit untrue, by its name — what it lacks. */
export interface OwnerGap {
  itemId: string;
  name: string;
  what: 'cost' | 'price' | 'both';
}

export interface OwnerCheck {
  parts: OwnerLine[];
  work: OwnerLine[];
  /** The job's other expenses (towing, consumables…) and what was paid for parts beyond their lines' costs. */
  extra: OwnerExtra[];
  /** The job's own discount (its discount lines), negative. */
  discount: Amounts;
  /** What the customer pays in all; what went out in all — each without VAT, its VAT, with it. */
  sale: Amounts;
  buy: Amounts;
  vat: { out: number; in: number; due: number };
  profit: { gross: number; net: number };
  /** Lines with no price for the customer; parts and work outside with no cost. */
  unpriced: number;
  noCost: number;
  /** Those lines by name, in the job's order (v1.153). */
  gaps: OwnerGap[];
  /** Their cost not entered, the profit is shown too high. Not said when something is paid for the job's parts beyond its lines: it may be theirs. */
  tooHigh: boolean;
  sellers: OwnerSeller[];
  /** Ask the owner what to charge for the labour: the job has no labour charge, or one without a price. */
  askLabour: boolean;
}

const add = (a: Amounts, b: Amounts): Amounts => ({ net: a.net + b.net, vat: a.vat + b.vat, gross: a.gross + b.gross });
const ZERO: Amounts = { net: 0, vat: 0, gross: 0 };

/** A cost as paid: what was typed without VAT and the seller's VAT (written, else at the line's rate — as `itemCostPaid`). */
function buyOf(i: OrderItem): Amounts | undefined {
  if (i.costPriceFils === undefined) return undefined;
  const net = roundFils(i.costPriceFils * i.qty);
  // (work outside too since v1.87 — what the contractor charges is typed without VAT)
  const vat = i.purchaseVatFils ?? (buyTakesVat(i) ? vatOf(net, i.vatRateBp) : 0);
  return { net, vat, gross: net + vat };
}

export function ownerCheckOf(input: {
  items: OrderItem[];
  expenses: Pick<Expense, 'id' | 'amountFils' | 'vatFils' | 'categoryId' | 'vendor' | 'note' | 'voidedAt'>[];
  partsCategoryId?: string;
  categoryName: (id: string) => string;
  /** The job's profit with VAT as the books count it (`jobProfit`). */
  profit: number;
  /** What was paid for parts beyond their lines' costs (as `jobProfit` counts it), with VAT. */
  partsBeyond: number;
  /** v1.140: off the garage's own shelf, with VAT, and what the row is called. */
  shelf?: { fils: number; name: string; lines?: ReadonlySet<string> };
  /** v1.116: the bills met with their lines of work outside, the expenses counted so (`jobProfit`): a line's cost is its bill, no row of its own. */
  bills?: Map<string, Bill>;
  covered?: Set<string>;
  docLang: Lang;
  beyondName: string;
  /** The garage's VAT rate: the VAT in what was paid beyond the lines (an expense of the book, VAT in it). */
  vatRateBp: number;
}): OwnerCheck {
  const live = liveLines(input.items);
  const lines = live.filter((i) => i.kind !== 'discount');
  // Work outside whose bill is in the book: what it says, its VAT as written on it.
  const billed = (b: Bill): Amounts => ({ net: b.amountFils - b.vatFils, vat: b.vatFils, gross: b.amountFils });
  const line = (i: OrderItem): OwnerLine => {
    const outside = boughtOutside(i);
    // Work outside already paid: what the expense that paid it says.
    const bill = outside ? input.bills?.get(i.id) : undefined;
    const paid = bill ? billed(bill) : undefined;
    const buy = i.customerSupplied ? undefined : (paid ?? (i.kind === 'part' || outside ? buyOf(i) : undefined));
    const each = i.qty !== 1 && !i.customerSupplied ? { ...(buy && i.costPriceFils !== undefined && !paid ? { buy: i.costPriceFils } : {}), ...(amountsBeforeOff(i).gross ? { sale: amountsBeforeOff({ ...i, qty: 1 }).net } : {}) } : undefined;
    return {
      name: itemTitle(i, input.docLang) || '—',
      qty: i.qty,
      ...(each && (each.buy !== undefined || each.sale !== undefined) ? { each } : {}),
      kind: i.kind,
      sale: itemAmounts(i),
      off: itemOff(i),
      ...(buy ? { buy } : {}),
      supplierId: (i.kind === 'part' ? i.supplierId : i.outsource?.supplierId) || undefined,
      ...(i.customerSupplied ? { own: true } : {}),
      ...(outside ? { outside: true } : {}),
      ...(input.shelf?.lines?.has(i.id) ? { shelf: true as const } : {}),
    };
  };
  const byItem = new Map(lines.map((i) => [i.id, line(i)]));
  const parts = lines.filter((i) => i.kind === 'part').map((i) => byItem.get(i.id)!);
  const work = lines.filter((i) => i.kind !== 'part').map((i) => byItem.get(i.id)!);
  const extra: OwnerExtra[] = input.expenses
    .filter((e) => !e.voidedAt && !input.covered?.has(e.id) && !(input.partsCategoryId && e.categoryId === input.partsCategoryId))
    .map((e) => ({ name: [input.categoryName(e.categoryId), e.vendor || e.note].filter(Boolean).join(' · ') || '—', buy: { net: e.amountFils - e.vatFils, vat: e.vatFils, gross: e.amountFils } }));
  const own = (name: string, gross: number) => {
    const net = roundFils((gross * 10000) / (10000 + input.vatRateBp));
    extra.unshift({ name, buy: { net, vat: gross - net, gross } });
  };
  if (input.shelf && input.shelf.fils > 0) own(input.shelf.name, input.shelf.fils);
  if (input.partsBeyond > 0) own(input.beyondName, input.partsBeyond);
  const discount = live.filter((i) => i.kind === 'discount').map(itemAmounts).reduce(add, ZERO);
  const sale = add([...parts, ...work].map((l) => l.sale).reduce(add, ZERO), discount);
  const buy = [...[...parts, ...work].flatMap((l) => (l.buy ? [l.buy] : [])), ...extra.map((x) => x.buy)].reduce(add, ZERO);
  const sellers = new Map<string, OwnerSeller>();
  for (const l of [...parts, ...work]) {
    if (!l.supplierId || l.own) continue;
    const s = sellers.get(l.supplierId) ?? { supplierId: l.supplierId, lines: [], total: 0 };
    s.lines.push({ name: l.name, qty: l.qty, ...(l.buy ? { buy: l.buy } : {}) });
    s.total += l.buy?.gross ?? 0;
    sellers.set(l.supplierId, s);
  }
  const gaps = lines.flatMap((i): OwnerGap[] => {
    const l = byItem.get(i.id)!;
    // (0 typed by hand is a price; the garage's own shelf is a cost)
    const price = !l.own && l.sale.gross === 0 && !i.zeroByHand;
    const cost = (l.kind === 'part' || !!l.outside) && !l.own && !l.buy && !l.shelf;
    return price || cost ? [{ itemId: i.id, name: l.name, what: price && cost ? 'both' : cost ? 'cost' : 'price' }] : [];
  });
  const labour = work.filter((l) => !l.outside && isLabourCharge(l.name));
  return {
    parts,
    work,
    extra,
    discount,
    sale,
    buy,
    vat: { out: sale.vat, in: buy.vat, due: sale.vat - buy.vat },
    profit: { gross: input.profit, net: sale.net - buy.net },
    unpriced: gaps.filter((g) => g.what !== 'cost').length,
    noCost: gaps.filter((g) => g.what !== 'price').length,
    gaps,
    tooHigh: input.partsBeyond <= 0 && gaps.some((g) => g.what === 'cost'),
    sellers: [...sellers.values()].sort((a, b) => b.total - a.total),
    askLabour: !labour.length || labour.some((l) => l.sale.gross === 0),
  };
}

/** The profit's part of what the customer pays, in whole percents, both without VAT (v1.153); nothing asked of him — none. */
export function profitShare(c: Pick<OwnerCheck, 'sale' | 'profit'>): number | undefined {
  return c.sale.net > 0 ? Math.round((c.profit.net / c.sale.net) * 100) : undefined;
}
