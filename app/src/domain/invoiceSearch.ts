import { dubaiDate } from './dates';
import { payerAsShop } from './debts';
import { paperOf } from './paperLines';
import { pnMatch } from './partNumbers';
import { expandToken, indexText, isSoft, matchToken, tokenize, type Indexed, type Term } from './search';
import type { Expense, PaperItem, SupplierPaper } from './types';

/*
 * The invoice a part was bought on, found by its line (v1.77, the owner: «меня попросили найти инвойс из магазина, который я
 * покупал запчасть, а в карточке заказа не было указана цена… снимал фотографию инвойса… ИИ мастерской считает все позиции…
 * вбиваю позицию, например, engine gasket, а там карточка поставщика открывается, а не сам конкретный инвойс. Мне нужна эта
 * фотография»). Pure: every paper that has a photo and its lines — the multi-scanner's supplier invoices (`papers`, their prices
 * per piece) and the receipts photographed as expenses (`Expense.lines`) — as one list of documents, and the documents whose
 * lines have the words searched. A word matches as the job search's do (domain/search.ts: the beginning of a word, either
 * language through the garage's dictionary, a part number with or without its dashes); a car's word (the line's car, the
 * paper's car, the job's car of the expense) or the seller's name only narrows — the line itself has to have one.
 */

export interface InvoiceLine {
  /** As printed (capitals). */
  name: string;
  qty: number;
  /** One piece's price without VAT, when the paper gave it. */
  unitFils?: number;
  partNumber?: string;
  /** What is searched in the line itself: its name, its part, its number, its brand. */
  text: Indexed;
  /** Its car (make, model, the models it fits): narrows, never finds alone. */
  car: Indexed;
}

export interface InvoiceDoc {
  /** `paper:<id>` or `expense:<id>`. */
  key: string;
  source: 'paper' | 'expense';
  id: string;
  /** Its photo (or PDF). */
  mediaId: string;
  /** Its day (YYYY-MM-DD); a paper not dated yet — the day it was taken. */
  date: string;
  /** Who sold it: the supplier in the base, else as printed. */
  seller?: string;
  invoiceNo?: string;
  totalFils?: number;
  /** A supplier of the base (its card). */
  supplierId?: string;
  lines: InvoiceLine[];
  /** The seller, the paper's number, its car, the expense's note: narrow, never find alone. */
  owner: Indexed;
}

export interface InvoiceMatch {
  doc: InvoiceDoc;
  /** The lines that have the words, in the paper's order (none — found by its number). */
  lines: number[];
  /** What to highlight (see `wordMatches`). */
  highlight: Term[];
  byNumber: boolean;
}

/** A paper's lines as the search reads them. */
function paperLine(l: PaperItem): InvoiceLine {
  return {
    name: l.name,
    qty: l.qty,
    ...(l.unitFils !== undefined ? { unitFils: l.unitFils } : {}),
    ...(l.partNumber ? { partNumber: l.partNumber } : {}),
    text: indexText(`${l.name} ${l.part ?? ''} ${l.partNumber ?? ''} ${l.brand ?? ''}`),
    car: indexText(`${l.make ?? ''} ${l.model ?? ''} ${(l.fits ?? []).map((f) => `${f.make} ${f.model}`).join(' ')}`),
  };
}

const NO_CAR = indexText('');

/**
 * Every invoice with a photo and its lines, the newest first: the supplier papers read (not one being read, a twin or one not
 * read), and the expenses with their receipt's photo and its positions — not one a paper already is (`SupplierPaper.expenseId`:
 * the paper has the prices), one per purchase paid in parts (each part keeps the same receipt), none cancelled.
 */
export function invoiceDocs(input: {
  papers: readonly SupplierPaper[];
  expenses: readonly Expense[];
  /** The supplier's name in the base, by id. */
  suppliers: ReadonlyMap<string, string>;
  /** The car of an expense's job («Toyota Camry»), by the vehicle's id. */
  cars?: ReadonlyMap<string, string>;
}): InvoiceDoc[] {
  const out: InvoiceDoc[] = [];
  const asPaper = new Set<string>();
  for (const p of input.papers) {
    if ((p.state !== 'done' && p.state !== 'look') || !p.mediaId || !p.lines?.length) continue;
    if (p.expenseId) asPaper.add(p.expenseId);
    const seller = (p.supplierId && input.suppliers.get(p.supplierId)) || p.vendor || undefined;
    out.push({
      key: `paper:${p.id}`,
      source: 'paper',
      id: p.id,
      mediaId: p.mediaId,
      date: p.date ?? dubaiDate(p.createdAt),
      ...(seller ? { seller } : {}),
      ...(p.invoiceNo ? { invoiceNo: p.invoiceNo } : {}),
      ...(p.totalFils ? { totalFils: p.totalFils } : {}),
      ...(p.supplierId ? { supplierId: p.supplierId } : {}),
      lines: p.lines.map(paperLine),
      owner: indexText(`${seller ?? ''} ${p.vendor ?? ''} ${p.invoiceNo ?? ''} ${p.car ?? ''} ${p.make ?? ''} ${p.model ?? ''}`),
    });
  }
  const splits = new Set<string>();
  // A purchase paid in parts: its first part (the one whose id is the purchase's) stands for it.
  const expenses = [...input.expenses].sort((a, b) => Number(b.id === b.splitId) - Number(a.id === a.splitId) || a.createdAt.localeCompare(b.createdAt));
  for (const e of expenses) {
    if (!e.receiptMediaId || e.voidedAt || asPaper.has(e.id)) continue;
    if (e.splitId) {
      if (splits.has(e.splitId)) continue;
      splits.add(e.splitId);
    }
    const { note, lines } = paperOf(e);
    if (!lines.length) continue;
    // (an old credit with the payer in the shop's place — the shop is the name on the paper: domain/debts.ts)
    const by = e.supplierId ? input.suppliers.get(e.supplierId) : undefined;
    const apart = !!by && payerAsShop(e, { name: by });
    const seller = (apart ? undefined : by) || e.vendor || undefined;
    const no = note?.match(/^#\s*(\S{1,20})/)?.[1];
    const car = e.vehicleId ? input.cars?.get(e.vehicleId) : undefined;
    out.push({
      key: `expense:${e.id}`,
      source: 'expense',
      id: e.id,
      mediaId: e.receiptMediaId,
      date: e.date,
      ...(seller ? { seller } : {}),
      ...(no ? { invoiceNo: no } : {}),
      totalFils: e.amountFils,
      ...(e.supplierId && !apart ? { supplierId: e.supplierId } : {}),
      lines: lines.map((l) => ({ name: l.name, qty: l.qty, ...(l.unitFils !== undefined ? { unitFils: l.unitFils } : {}), text: indexText(l.name), car: NO_CAR })),
      owner: indexText(`${seller ?? ''} ${e.vendor ?? ''} ${note ?? ''} ${car ?? ''}`),
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

/** «#98352», «№ 98352», «INV-98352»: the digits of a paper's number (no leading zeros). */
const digitsOf = (s: string) => s.replace(/\D/g, '').replace(/^0+/, '');

/**
 * The invoices whose lines have the words searched, the newest first (those found by their number before them). Every word that
 * is not only a kind of work («замена», «new») is in the line, or in its car, or in the paper's seller, number, car — and at least
 * one of them in the line itself (a car's or a seller's name alone lists no invoice: the cars and the suppliers are found as
 * themselves). At most `limit`; `total` — how many there are.
 */
export function matchInvoices(docs: readonly InvoiceDoc[], query: string, limit = 40): { matches: InvoiceMatch[]; total: number } {
  const tokens = tokenize(query);
  if (!tokens.length) return { matches: [], total: 0 };
  const allSoft = tokens.every(isSoft);
  const words = tokens.map((tok) => ({ tok, terms: expandToken(tok), soft: !allSoft && isSoft(tok) }));
  // «#98352», «№ 98352» — the paper's own number (four digits at least: shorter is a quantity or a part of a name).
  const asNumber = /^\s*[№#]?\s*(?:[a-z]{2,4}\s*-?\s*)?\d[\d\s/-]*$/i.test(query) ? digitsOf(query) : '';
  const out: InvoiceMatch[] = [];
  for (const doc of docs) {
    if (asNumber.length >= 4 && doc.invoiceNo && digitsOf(doc.invoiceNo) === asNumber) {
      out.push({ doc, lines: [], highlight: [], byNumber: true });
      continue;
    }
    const lines: number[] = [];
    const highlight = new Map<string, Term>();
    doc.lines.forEach((line, k) => {
      let inLine = 0;
      const seen: Term[][] = [];
      for (const { tok, terms, soft } of words) {
        if (matchToken(tok, terms, line.text) || pnMatch(tok, line.partNumber) >= 2) {
          seen.push(terms);
          if (!soft) inLine++;
          continue;
        }
        if (soft || matchToken(tok, terms, line.car) || matchToken(tok, terms, doc.owner)) continue;
        return;
      }
      if (!inLine) return;
      lines.push(k);
      for (const terms of seen) for (const t of terms) highlight.set(t.text, t);
    });
    if (lines.length) out.push({ doc, lines, highlight: [...highlight.values()], byNumber: false });
  }
  out.sort((a, b) => Number(b.byNumber) - Number(a.byNumber) || b.doc.date.localeCompare(a.doc.date));
  return { matches: out.slice(0, limit), total: out.length };
}
