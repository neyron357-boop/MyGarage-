import { orderDue } from './debts';
import { discountOn, discountPctLabel, settledDiscount } from './discount';
import { paidNet } from './invoice';
import { adviceLines } from './lineGroups';
import { tidyDetail } from './lineDetail';
import { itemAmounts, itemTitle, lineName } from './items';
import type { EstimateVersion, Invoice, ItemDecision, Lang, Order, OrderItem, Payment, SnapshotItem } from './types';
import { shownQuote } from './wholeQuote';

/*
 * The quotes on the customer's page of their car (v1.63, the owner 09/12: «если первую смету я отправил клиенту, клиент одобрил со
 * всеми суммами, и я подтвердил, что он одобрил в своём приложении, на сайте клиента оно должно отображаться. До подтверждения не
 * должно отображаться… первая версия, потом вторая версия… после первой версии описание, почему версия поменялась — плюс вот это
 * добавилось… цена со скидкой, сколько скидку дали, если есть предоплата — предоплату, и сколько остаётся… клиент может скачать
 * этот файл»). Pure.
 *
 * A quote is on the page once the customer agreed to it and the manager said so in the app: a version (not withdrawn, not written by
 * «Готово» at the invoice) with an agreement of its own (`approve` or `do_if_needed`, not at the invoice). It shows what was agreed
 * by then — every line agreed in it or before it and not refused since (as each line was priced in the latest quote that showed it),
 * the job's discount on them (`discountThen`: by the job's own rule, v1.154.1), the VAT and the total — and, from the second on, what came, went or changed its price since the one
 * before. The customer's prices only: never a cost, a supplier, a part's brand or number. The visit's money said once, under its
 * quotes: what was paid and what is left (the app's own `orderDue`).
 */

/** A line of an agreed quote: its name, how many, what it costs the customer (with VAT, after its own discount). */
export interface PageQuoteLine {
  name: string;
  detail?: string;
  qty: number;
  gross: number;
  /** The job's part it is in (v1.56 sections), when the quote had them. */
  section?: string;
}

export interface PageQuote {
  /** The version's id. */
  id: string;
  /** Its number among the visit's quotes on the page (1, 2…). */
  n: number;
  /** When the customer agreed. */
  at: string;
  lines: PageQuoteLine[];
  /** Since the quote before it: what came, went, changed its price (the lines' names). */
  added?: string[];
  removed?: string[];
  repriced?: string[];
  /** Before the discount (with VAT) — only when there is one. */
  before?: number;
  /** The discount (with VAT, positive). */
  discount?: number;
  vat: number;
  total: number;
  /** Its PDF — a file the page may give (`/f/<id>/blob`). */
  file?: string;
}

/** A recommendation of the garage (v1.63): its name, words, how many and its price only when the manager put one. */
export interface PageAdvice {
  name: string;
  detail?: string;
  qty?: number;
  gross?: number;
}

/** What a visit's quotes are made of. */
export interface QuoteInput {
  /** The job's lines as they are: whether one he has not answered in a quote still waits, or is off the job. */
  items: Pick<OrderItem, 'id' | 'approvalState'>[];
  versions: EstimateVersion[];
  decisions: ItemDecision[];
  payments: Payment[];
  invoices: Invoice[];
  /** Each version's kept PDF (the version's id → the file's). */
  pdfs: ReadonlyMap<string, string>;
}

const AGREE = new Set<ItemDecision['decision']>(['approve', 'do_if_needed']);

/** The versions the customer agreed to, in their order — none written by «Готово» at the invoice, none withdrawn. */
export function agreedVersions(versions: EstimateVersion[], decisions: ItemDecision[]): EstimateVersion[] {
  const own = new Set(decisions.filter((d) => !d.atInvoice && AGREE.has(d.decision)).map((d) => d.versionId));
  return versions.filter((v) => !v.atInvoice && v.status !== 'withdrawn' && own.has(v.id)).sort((a, b) => a.number - b.number || a.sentAt.localeCompare(b.sentAt));
}

/** A frozen line as one of a job: what its discount is counted on. (Quotes before v0.5.1 kept no rate: with VAT — the 5 % there was.) */
const asLine = (s: SnapshotItem, approvalState: OrderItem['approvalState'], more: Partial<OrderItem> = {}): OrderItem => {
  const vatRateBp = s.vatRateBp ?? (s.vat ? 500 : 0);
  const gross = Math.abs(s.gross);
  return { id: s.itemId, orderId: '', kind: s.kind, block: s.block, qty: 1, unit: s.unit, unitPriceFils: vatRateBp ? Math.abs(s.net) : gross, ...(vatRateBp ? { unitGrossFils: gross } : {}), vatRateBp, approvalState, done: false, createdAt: '', ...more };
};

/**
 * The discount of what he agreed to by this quote — the job's own rule (domain/discount.ts, v1.154.1; a share of the quote's whole discount
 * said 1,000.00 where the job and the invoice had 950.00): a percentage — of its own lines among those agreed; an amount — whole, once
 * nothing it was told with waits for his answer. Everything the quote showed agreed — as it is printed there. `own` — the lines it was told
 * of, `waits` — those he has not answered.
 */
function discountThen(shown: SnapshotItem[], yes: SnapshotItem[], waits: SnapshotItem[], own: ReadonlySet<string>): { gross: number; vat: number } {
  const sum = (l: { gross: number; vat: number }[]) => ({ gross: l.reduce((x, s) => x + s.gross, 0), vat: l.reduce((x, s) => x + s.vat, 0) });
  const off = shown.filter((s) => s.kind === 'discount' && s.gross);
  if (!off.length) return sum([]);
  const ids = new Set(yes.map((s) => s.itemId));
  const base = shown.filter((s) => s.kind !== 'discount');
  if (base.length === ids.size && base.every((s) => ids.has(s.itemId))) return sum(off);
  const agreed = yes.map((s) => asLine(s, 'approved'));
  const lines = [...agreed, ...waits.map((s) => asLine(s, 'pending'))];
  const pct = discountPctLabel(off.map((s) => s.title));
  const discounts = off.map((s) => asLine(s, 'approved', { discountOf: [...own], ...(pct ? { discountPctBp: Math.round(parseFloat(pct) * 100) } : {}) }));
  const items = [...lines, ...discounts];
  if (!pct) {
    const mine = lines.filter((i) => own.has(i.id));
    if (settledDiscount(items, mine.length ? mine : lines, true).state !== 'approved') return sum([]);
  }
  return sum(discountOn(items, agreed).map(itemAmounts));
}

/** The quotes of a visit as the page shows them (`hidden` — versions the manager took off it). */
export function pageQuotes(q: QuoteInput, hidden: ReadonlySet<string> = new Set()): PageQuote[] {
  const all = [...q.versions].sort((a, b) => a.number - b.number || a.sentAt.localeCompare(b.sentAt));
  const agreed = agreedVersions(all, q.decisions);
  const now = new Map(q.items.map((i) => [i.id, i.approvalState]));
  const out: PageQuote[] = [];
  let prev: Map<string, PageQuoteLine> | undefined;
  for (const v of agreed) {
    const upTo = new Set(all.filter((x) => x.number <= v.number).map((x) => x.id));
    // Each line's last word up to this quote (a later «no» takes an earlier «yes» back).
    const last = new Map<string, ItemDecision>();
    for (const d of q.decisions.filter((x) => !x.atInvoice && upTo.has(x.versionId)).sort((a, b) => a.decidedAt.localeCompare(b.decidedAt))) last.set(d.itemId, d);
    const yes = new Set([...last.values()].filter((d) => AGREE.has(d.decision)).map((d) => d.itemId));
    // Each line as the latest quote up to this one priced it; in this quote's order, then those only earlier quotes showed.
    const snap = new Map<string, SnapshotItem>();
    for (const x of all.filter((x) => upTo.has(x.id))) for (const s of shownQuote(x).items) if (s.kind !== 'discount') snap.set(s.itemId, s);
    const shown = shownQuote(v).items;
    // (a quote of the whole job — v1.51 — has every line there was: one not in it was off the job by then; before — those the job still has)
    const before = v.whole ? [] : [...snap.keys()].filter((id) => now.get(id) === 'approved');
    const order = [...shown.filter((s) => s.kind !== 'discount').map((s) => s.itemId), ...before].filter((id, k, a) => a.indexOf(id) === k);
    const lines = new Map<string, PageQuoteLine>();
    for (const id of order) {
      const s = snap.get(id);
      if (!s || !yes.has(id)) continue;
      lines.set(id, { name: lineName(s.title, s.kind), ...(tidyDetail(s.detail) ? { detail: tidyDetail(s.detail) } : {}), qty: s.qty || 1, gross: s.gross, ...(s.section ? { section: s.section } : {}) });
    }
    if (!lines.size) continue;
    const gross = [...lines.values()].reduce((x, l) => x + l.gross, 0);
    const vatOf = [...lines.keys()].reduce((x, id) => x + (snap.get(id)?.vat ?? 0), 0);
    // The job's discount of this quote, on what was agreed of it: of the lines it was told with — written on it, else those of the quote that told it.
    const disc = shown.filter((s) => s.kind === 'discount');
    const told = all.filter((x) => upTo.has(x.id) && x.items.some((s) => disc.some((d) => d.itemId === s.itemId))).pop() ?? v;
    const own = new Set(disc.find((s) => s.discountOf)?.discountOf ?? shownQuote(told).items.map((s) => s.itemId));
    const open = (id: string) => !last.has(id) && ['draft', 'pending', 'approved'].includes(now.get(id) ?? '');
    const off = discountThen(shown, [...lines.keys()].map((id) => snap.get(id)!), shown.filter((s) => s.kind !== 'discount' && !lines.has(s.itemId) && open(s.itemId)), own);
    const agreedAt = q.decisions
      .filter((d) => d.versionId === v.id && !d.atInvoice && AGREE.has(d.decision))
      .map((d) => d.decidedAt)
      .sort()
      .pop()!;
    const quote: PageQuote = {
      id: v.id,
      n: 0,
      at: agreedAt,
      lines: [...lines.values()],
      ...(off.gross < 0 ? { before: gross, discount: -off.gross } : {}),
      vat: vatOf + off.vat,
      total: gross + off.gross,
      ...(q.pdfs.get(v.id) ? { file: q.pdfs.get(v.id) } : {}),
    };
    if (hidden.has(v.id)) {
      // Off the page: the next one says what changed since the one the customer sees.
      continue;
    }
    if (prev) {
      const added = [...lines.keys()].filter((id) => !prev!.has(id)).map((id) => lines.get(id)!.name);
      const removed = [...prev.keys()].filter((id) => !lines.has(id)).map((id) => prev!.get(id)!.name);
      const repriced = [...lines.keys()].filter((id) => prev!.has(id) && (prev!.get(id)!.gross !== lines.get(id)!.gross || prev!.get(id)!.qty !== lines.get(id)!.qty)).map((id) => lines.get(id)!.name);
      if (added.length) quote.added = added;
      if (removed.length) quote.removed = removed;
      if (repriced.length) quote.repriced = repriced;
    }
    quote.n = out.length + 1;
    out.push(quote);
    prev = lines;
  }
  return out;
}

/** A visit's money under its quotes: paid (an advance, or more) and what is left to pay — as the app counts it. */
export function quoteMoney(order: Order, items: OrderItem[], q: Pick<QuoteInput, 'payments' | 'invoices'>): { paid: number; left: number } {
  return { paid: Math.max(0, paidNet(q.payments)), left: Math.max(0, orderDue(order, items, q.invoices, q.payments)) };
}

/** The visit's recommendations as the page shows them (their words in the page's language; a price only when put). */
export function pageAdvice(order: Pick<Order, 'lineGroups'>, items: OrderItem[], lang: Lang): PageAdvice[] {
  return adviceLines(order, items).map((i) => ({
    name: itemTitle(i, lang),
    ...(tidyDetail(i.detail) ? { detail: tidyDetail(i.detail) } : {}),
    ...(i.qty > 1 ? { qty: i.qty } : {}),
    ...(i.unitPriceFils > 0 ? { gross: itemAmounts(i).gross } : {}),
  }));
}
