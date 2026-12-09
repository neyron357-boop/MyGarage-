import { orderDue } from './debts';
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
 * the job's discount on them, the VAT and the total — and, from the second on, what came, went or changed its price since the one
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

/** The quotes of a visit as the page shows them (`hidden` — versions the manager took off it). */
export function pageQuotes(q: QuoteInput, hidden: ReadonlySet<string> = new Set()): PageQuote[] {
  const all = [...q.versions].sort((a, b) => a.number - b.number || a.sentAt.localeCompare(b.sentAt));
  const agreed = agreedVersions(all, q.decisions);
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
    const order = [...shown.filter((s) => s.kind !== 'discount').map((s) => s.itemId), ...[...snap.keys()]].filter((id, k, a) => a.indexOf(id) === k);
    const lines = new Map<string, PageQuoteLine>();
    for (const id of order) {
      const s = snap.get(id);
      if (!s || !yes.has(id)) continue;
      lines.set(id, { name: lineName(s.title, s.kind), ...(tidyDetail(s.detail) ? { detail: tidyDetail(s.detail) } : {}), qty: s.qty || 1, gross: s.gross, ...(s.section ? { section: s.section } : {}) });
    }
    if (!lines.size) continue;
    const gross = [...lines.values()].reduce((x, l) => x + l.gross, 0);
    const vatOf = [...lines.keys()].reduce((x, id) => x + (snap.get(id)?.vat ?? 0), 0);
    // The job's discount of this quote — on what was agreed of it (a part agreed: its share).
    const disc = shown.filter((s) => s.kind === 'discount');
    const all0 = shown.filter((s) => s.kind !== 'discount').reduce((x, s) => x + s.gross, 0);
    const mine = shown.filter((s) => s.kind !== 'discount' && lines.has(s.itemId)).reduce((x, s) => x + s.gross, 0);
    const share = all0 > 0 ? Math.min(1, mine / all0) : 1;
    const dGross = Math.round(disc.reduce((x, s) => x + s.gross, 0) * share);
    const dVat = Math.round(disc.reduce((x, s) => x + s.vat, 0) * share);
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
      ...(dGross < 0 ? { before: gross, discount: -dGross } : {}),
      vat: vatOf + dVat,
      total: gross + dGross,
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
