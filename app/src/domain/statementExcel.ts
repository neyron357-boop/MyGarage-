import type { LineStatus, Statement } from './account';
import { formatDate } from './dates';
import { discountInTotals } from './discount';
import { lineName } from './items';
import { tidyDetail } from './lineDetail';
import type { ExpenseMethod, HistoryLine, InvoiceLine } from './types';
import { buildWorkbook, colName, sheetRef, type XCell, type XSheet, type XStyle } from './xlsx';

/*
 * The statement of account as an Excel workbook (feedback #42, 05/12 — the owner: «сделай так чтобы стейтмент не только в пдф
 * было но и в формате excel таблицы. Также тут и по месяцам также»): the same statement as its PDF (pdf/statement.tsx) — the
 * invoices picked of a period as they stand today, the payments that paid them, the charges beside them — as a table the
 * customer's accountant can sort, filter and add up:
 *   — «Statement»: the garage, the customer, the period; Invoiced · Paid · the charges · Balance due; the summary by month;
 *   — «Invoices»: every invoice — month, day, number, car, amount, paid, balance, status, the day it was paid off;
 *   — «Payments»: every payment for them — day, receipt, way, the invoices it paid (by month), its part, the balance after;
 *   — «Invoice lines» (the invoices attached, as in the PDF): each invoice's lines — qty, price, discount, net, VAT, total.
 * The figures are formulas over the sheets (SUM, SUMIFS, COUNTIFS, SUBTOTAL — a filter counts the totals again), each with its
 * value worked out here; balances are ROUND(…, 2): what is paid off reads PAID, not 0.0000001. Days DD/MM/YYYY, English, as
 * the PDF; the PDF's ink: a dark head row, every other row light, PAID green · PART PAID amber · UNPAID red. Pure.
 */

const INK = '111827';
const HEAD_FILL = '333333';
const ZEBRA = 'F6F7F9';
const BAR = 'E5E5E5';
const GREY = '6B7280';
const RULE = '333333';
const MONEY = '#,##0.00;(#,##0.00)';
const DAY = 'dd/mm/yyyy';

const STATUS: Record<LineStatus, { text: string; color: string }> = {
  paid: { text: 'PAID', color: '2E7D32' },
  part: { text: 'PART PAID', color: 'B26A00' },
  unpaid: { text: 'UNPAID', color: 'C62828' },
};
const METHOD: Record<ExpenseMethod, string> = { cash: 'Cash', card: 'Card', transfer: 'Bank transfer', outside: 'Paid to the owner', credit: 'Credit' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthShort = (m: string) => `${MONTHS[+m.slice(5, 7) - 1].slice(0, 3)} ${m.slice(0, 4)}`;

const aed = (fils: number) => fils / 100;
const HEAD: XStyle = { bold: true, color: 'FFFFFF', fill: HEAD_FILL, valign: 'center', wrap: true };
const TOTAL: XStyle = { bold: true, top: RULE };
/** Every other row of a list is light (i — the row's place in the list, from 0). */
const z = (i: number, s: XStyle = {}): XStyle => (i % 2 ? { ...s, fill: ZEBRA } : s);
const ALIGN = { l: 'left', c: 'center', r: 'right' } as const;
const head = (titles: string[], align: string): XCell[] => titles.map((v, i) => ({ v, s: { ...HEAD, align: ALIGN[(align[i] ?? 'l') as keyof typeof ALIGN] } }));
/** PAID / PART PAID / UNPAID of a balance against its amount — as `statusOf`. */
const statusFormula = (balance: string, amount: string) => `IF(${balance}<=0,"PAID",IF(${balance}<${amount},"PART PAID","UNPAID"))`;

/** A line of an invoice as its page in the PDF has it. */
export interface StatementDetail {
  description: string;
  /** A few words under the name (`OrderItem.detail`). */
  detail?: string;
  qty: number;
  /** One, without VAT. */
  unitNetFils: number;
  /** The line's part of the discount, without VAT. */
  discountFils: number;
  netFils: number;
  vatFils: number;
  grossFils: number;
}

/**
 * This app's invoice's lines, as its Tax Invoice draws them (`invoicePageView`): each at its own amounts; the job's discount (v1.62 — not
 * shared over the lines) a row of its own, so the sheet's lines add up to the invoice.
 */
export function invoiceDetail(lines: InvoiceLine[]): StatementDetail[] {
  const spread = { ...discountInTotals(lines), rest: lines.filter((l) => l.kind === 'discount') };
  return [
    ...spread.lines.map(({ line: l, discount, vat, gross }) => {
      const detail = tidyDetail(l.detail);
      return {
        description: lineName(l.description, l.kind) + (l.customerSupplied ? ' (customer supplied part)' : ''),
        ...(detail ? { detail } : {}),
        qty: l.qty,
        unitNetFils: l.unitPriceFils,
        discountFils: discount,
        netFils: gross - vat,
        vatFils: vat,
        grossFils: gross,
      };
    }),
    ...spread.rest.map((l) => ({ description: lineName(l.description, l.kind), qty: l.qty, unitNetFils: l.unitPriceFils, discountFils: 0, netFils: l.gross - l.vat, vatFils: l.vat, grossFils: l.gross })),
  ];
}

/** An invoice from before the app: its lines as read off its PDF. */
export function historyDetail(lines: HistoryLine[]): StatementDetail[] {
  return lines.map((l) => ({ description: l.description, qty: l.qty, unitNetFils: l.unitNetFils, discountFils: l.discountFils ?? 0, netFils: l.netFils, vatFils: l.vatFils, grossFils: l.grossFils }));
}

export interface StatementBookMeta {
  garage: { name: string; address?: string; phone?: string; trn?: string; bank?: string };
  customer: { name: string; phone?: string; trn?: string };
  /** The day it is made — what is paid is counted up to it (YYYY-MM-DD). */
  today: string;
}

/** The days the statement is of, as the PDF says them: «all of it» starts at its first invoice; it ends today at the latest. */
export function statementDays(s: Pick<Statement, 'from' | 'to' | 'lines'>, today: string): { first: string; last: string } {
  return { first: s.from === '2000-01-01' ? (s.lines[0]?.date ?? s.from) : s.from, last: s.to > today ? today : s.to };
}

/**
 * The workbook's bytes. `details` — the lines of each invoice by its statement key (the invoices attached): a sheet of them;
 * none — no such sheet.
 */
export function statementWorkbook(s: Statement, meta: StatementBookMeta, details?: Map<string, StatementDetail[]>): Uint8Array {
  const { first, last } = statementDays(s, meta.today);
  const n = s.lines.length;
  const lastRow = n + 1;
  const INV = sheetRef('Invoices');
  const inv = (col: string) => `${INV}!$${col}$2:$${col}$${lastRow}`;
  const line = new Map(s.lines.map((l) => [l.key, l]));

  /* ---- Invoices ---- */
  const invoices: XSheet = {
    name: 'Invoices',
    cols: [6, 11, 11.5, 15, 34, 13, 13, 13, 12, 11.5],
    freeze: 1,
    ...(n ? { filter: `A1:J${lastRow}`, textNumbers: `D2:D${lastRow}` } : {}),
    printRows: '$1:$1',
    landscape: true,
    heights: { 1: 22 },
    rows: [
      head(['No.', 'Month', 'Date', 'Invoice No.', 'Vehicle', 'Amount', 'Paid', 'Balance', 'Status', 'Paid on'], 'cllllrrrcl'),
      ...s.lines.map((l, i) => {
        const r = i + 2;
        const st = STATUS[l.status];
        return [
          { v: i + 1, s: z(i, { align: 'center' }) },
          { date: `${l.date.slice(0, 7)}-01`, s: z(i, { fmt: 'mmm yyyy', align: 'left' }) },
          { date: l.date, s: z(i, { fmt: DAY, align: 'left' }) },
          { v: l.number ?? '—', s: z(i, { bold: true, align: 'left' }) },
          { v: l.label ?? '', s: z(i) },
          { v: aed(l.totalFils), s: z(i, { fmt: MONEY }) },
          { v: aed(l.paidFils), s: z(i, { fmt: MONEY }) },
          { f: `ROUND(F${r}-G${r},2)`, v: aed(l.balanceFils), s: z(i, { fmt: MONEY, bold: true }) },
          { f: statusFormula(`H${r}`, `F${r}`), v: st.text, s: z(i, { bold: true, color: st.color, align: 'center' }) },
          l.paidOn ? { date: l.paidOn, s: z(i, { fmt: DAY, align: 'left', color: GREY }) } : { s: z(i) },
        ];
      }),
      n
        ? [
            { v: 'TOTAL', s: TOTAL },
            { s: TOTAL },
            { s: TOTAL },
            { f: `SUBTOTAL(103,D2:D${lastRow})`, v: n, s: { ...TOTAL, fmt: '[=1]0 "invoice";0 "invoices"', align: 'left' } },
            { s: TOTAL },
            { f: `SUBTOTAL(109,F2:F${lastRow})`, v: aed(s.invoicedFils), s: { ...TOTAL, fmt: MONEY } },
            { f: `SUBTOTAL(109,G2:G${lastRow})`, v: aed(s.paidFils), s: { ...TOTAL, fmt: MONEY } },
            { f: `SUBTOTAL(109,H2:H${lastRow})`, v: aed(s.dueFils), s: { ...TOTAL, fmt: MONEY } },
            { s: TOTAL },
            { s: TOTAL },
          ]
        : [{ v: 'No invoices in this period.', s: { italic: true, color: GREY } }],
    ],
  };

  /* ---- Statement ---- */
  const rows: (XCell | null)[][] = [];
  const heights: Record<number, number> = {};
  const merges: string[] = [];
  const put = (cells: (XCell | null)[], height?: number) => {
    rows.push(cells);
    if (height) heights[rows.length] = height;
    return rows.length;
  };
  const LABEL: XStyle = { color: GREY };
  const g = meta.garage;
  merges.push(`A${put([{ v: g.name, s: { bold: true, size: 14, color: INK } }], 22)}:F1`);
  const contact = [g.address, g.phone].filter(Boolean).join(' · ');
  if (contact) put([{ v: contact, s: LABEL }]);
  if (g.trn) put([{ v: `TRN ${g.trn}`, s: LABEL }]);
  put([]);
  const title = put([{ v: 'STATEMENT OF ACCOUNT', s: { bold: true, size: 13, fill: BAR, valign: 'center', indent: 1 } }, ...Array.from({ length: 5 }, () => ({ s: { fill: BAR } }))], 26);
  merges.push(`A${title}:F${title}`);
  put([]);
  put([{ v: 'Bill to', s: LABEL }, { v: meta.customer.name || '—', s: { bold: true } }]);
  if (meta.customer.phone) put([{ v: 'Phone', s: LABEL }, { v: meta.customer.phone }]);
  // A TRN is digits kept as text: not a number to Excel (no green corner).
  const trnRow = meta.customer.trn ? put([{ v: 'TRN', s: LABEL }, { v: meta.customer.trn, s: { align: 'left' } }]) : 0;
  put([{ v: 'Invoices of', s: LABEL }, { v: `${formatDate(first)} – ${formatDate(last)}` }]);
  put([{ v: 'Date', s: LABEL }, { date: meta.today, s: { fmt: DAY, align: 'left' } }]);
  put([]);

  // Invoiced − paid + the charges = the balance due — over the «Invoices» sheet.
  const FIG: XStyle = { fmt: MONEY, align: 'right' };
  const invoiced = put([{ v: 'Invoiced' }, n ? { f: `SUM(${inv('F')})`, v: aed(s.invoicedFils), s: FIG } : { v: 0, s: FIG }]);
  const paid = put([{ v: 'Paid' }, n ? { f: `SUM(${inv('G')})`, v: aed(s.paidFils), s: { ...FIG, color: '2E7D32' } } : { v: 0, s: FIG }]);
  const charges = s.extras.map((e) => put([{ v: e.label }, { v: aed(e.amountFils), s: FIG }]));
  const settled = s.balanceFils <= 0 && n > 0;
  const lastPaid = s.lines.map((l) => l.paidOn ?? '').sort().at(-1) || meta.today;
  const DUE: XStyle = { bold: true, size: 12, fill: BAR };
  put(
    [
      { v: 'Balance due', s: DUE },
      { f: `ROUND(B${invoiced}-B${paid}${charges.map((r) => `+B${r}`).join('')},2)`, v: aed(s.balanceFils), s: { ...DUE, fmt: MONEY, align: 'right', color: s.balanceFils > 0 ? 'C62828' : INK } },
      settled ? { v: `PAID ${formatDate(lastPaid)}`, s: { bold: true, color: STATUS.paid.color, indent: 1 } } : null,
    ],
    22,
  );
  put([]);

  // The months: what each came to, what is paid, what is left — SUMIFS over the invoices' months.
  if (s.months.length) {
    put([
      { v: 'SUMMARY BY MONTH', s: { bold: true, color: INK } },
      s.extras.length ? { v: '(invoices only)', s: { italic: true, color: GREY } } : null,
    ]);
    put(head(['Month', 'Invoices', 'Invoiced', 'Paid', 'Balance', 'Status'], 'lrrrrc'), 20);
    const top = rows.length + 1;
    s.months.forEach((m, i) => {
      const r = rows.length + 1;
      put([
        { date: `${m.month}-01`, s: z(i, { fmt: 'mmmm yyyy', align: 'left', bold: true }) },
        { f: `COUNTIFS(${inv('B')},A${r})`, v: m.count, s: z(i, { align: 'right' }) },
        { f: `SUMIFS(${inv('F')},${inv('B')},A${r})`, v: aed(m.totalFils), s: z(i, { fmt: MONEY }) },
        { f: `SUMIFS(${inv('G')},${inv('B')},A${r})`, v: aed(m.paidFils), s: z(i, { fmt: MONEY }) },
        { f: `ROUND(C${r}-D${r},2)`, v: aed(m.balanceFils), s: z(i, { fmt: MONEY, bold: true }) },
        { f: statusFormula(`E${r}`, `C${r}`), v: STATUS[m.status].text, s: z(i, { bold: true, color: STATUS[m.status].color, align: 'center' }) },
      ]);
    });
    const bottom = rows.length;
    const t = rows.length + 1;
    put([
      { v: 'Total', s: TOTAL },
      { f: `SUM(B${top}:B${bottom})`, v: n, s: { ...TOTAL, align: 'right' } },
      { f: `SUM(C${top}:C${bottom})`, v: aed(s.invoicedFils), s: { ...TOTAL, fmt: MONEY } },
      { f: `SUM(D${top}:D${bottom})`, v: aed(s.paidFils), s: { ...TOTAL, fmt: MONEY } },
      { f: `ROUND(C${t}-D${t},2)`, v: aed(s.dueFils), s: { ...TOTAL, fmt: MONEY } },
      { s: TOTAL },
    ]);
    put([]);
  } else put([{ v: 'No invoices in this period.', s: { italic: true, color: GREY } }]);

  const NOTE: XStyle = { italic: true, color: GREY };
  put([{ v: `Invoices of this period and their payments up to ${formatDate(meta.today)}. Every invoice is on the "Invoices" sheet, every payment on "Payments".`, s: NOTE }]);
  put([{ v: 'Please quote the invoice numbers with your payment.', s: NOTE }]);
  if (g.bank?.trim()) {
    const text = g.bank.trim();
    const r = put([{ v: text, s: { color: INK, wrap: true, valign: 'top' } }], Math.max(15, text.split('\n').length * 13 + 4));
    merges.push(`A${r}:F${r}`);
  }

  const statement: XSheet = { name: 'Statement', cols: [24, 15, 16, 16, 16, 13], rows, heights, merges, ...(trnRow ? { textNumbers: `B${trnRow}` } : {}) };

  /* ---- Payments ---- */
  const pays = s.payments;
  const payLast = pays.length + 1;
  // What a payment paid of these invoices, by month: "Nov 2026: 382, 437".
  const appliedTo = (parts: { key: string; amountFils: number }[]) => {
    const by = new Map<string, string[]>();
    for (const p of parts) {
      const l = line.get(p.key);
      if (!l || p.amountFils <= 0) continue;
      const m = l.date.slice(0, 7);
      by.set(m, [...(by.get(m) ?? []), l.number ?? '—']);
    }
    return [...by]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([m, nums]) => `${monthShort(m)}: ${nums.join(', ')}`)
      .join('; ');
  };
  const payments: XSheet = {
    name: 'Payments',
    cols: [11.5, 16, 15, 44, 13, 14, 30],
    freeze: 1,
    ...(pays.length ? { filter: `A1:G${payLast}`, textNumbers: `B2:B${payLast}` } : {}),
    printRows: '$1:$1',
    landscape: true,
    heights: { 1: 22 },
    rows: [
      head(['Date', 'Receipt', 'Method', 'Applied to', 'Amount', 'Balance after', 'Note'], 'llllrrl'),
      ...pays.map((p, i) => [
        { date: p.date, s: z(i, { fmt: DAY, align: 'left' }) },
        { v: p.ref ?? '—', s: z(i) },
        { v: p.off ? 'Written off' : METHOD[p.method], s: z(i) },
        { v: appliedTo(p.parts), s: z(i, { wrap: true }) },
        { v: aed(p.amountFils), s: z(i, { fmt: MONEY, bold: true }) },
        { v: aed(p.leftFils), s: z(i, { fmt: MONEY }) },
        {
          v: p.amountFils < 0 ? 'Refund' : p.wholeFils !== undefined && p.wholeFils !== p.amountFils ? `Part of a payment of ${aed(p.wholeFils).toFixed(2)}` : '',
          s: z(i, { color: GREY }),
        },
      ]),
      pays.length
        ? [
            { v: 'TOTAL', s: TOTAL },
            { f: `SUBTOTAL(103,B2:B${payLast})`, v: pays.length, s: { ...TOTAL, fmt: '[=1]0 "payment";0 "payments"', align: 'left' } },
            { s: TOTAL },
            { s: TOTAL },
            { f: `SUBTOTAL(109,E2:E${payLast})`, v: aed(pays.reduce((a, p) => a + p.amountFils, 0)), s: { ...TOTAL, fmt: MONEY } },
            { s: TOTAL },
            { s: TOTAL },
          ]
        : [{ v: 'No payments for these invoices yet.', s: NOTE }],
      ...(pays.length ? [[], [{ v: 'Each payment shows the part of it applied to the invoices of this statement; "Balance after" is what was left of them right after it.', s: NOTE }]] : []),
    ],
  };

  /* ---- Invoice lines ---- */
  const sheets = [statement, invoices, payments];
  const withLines = details ? s.lines.flatMap((l) => (details.get(l.key) ?? []).map((d) => ({ l, d }))) : [];
  if (withLines.length) {
    const hasDetail = withLines.some((x) => x.d.detail);
    const hasDiscount = withLines.some((x) => x.d.discountFils);
    type Col = { title: string; width: number; align: 'l' | 'c' | 'r'; cell: (x: (typeof withLines)[number], i: number) => XCell; sum?: (x: StatementDetail) => number; count?: boolean };
    const cols: Col[] = [
      { title: 'Date', width: 11.5, align: 'l', cell: (x, i) => ({ date: x.l.date, s: z(i, { fmt: DAY, align: 'left' }) }) },
      { title: 'Invoice No.', width: 15, align: 'l', cell: (x, i) => ({ v: x.l.number ?? '—', s: z(i, { bold: true }) }) },
      { title: 'Vehicle', width: 26, align: 'l', cell: (x, i) => ({ v: x.l.label ?? '', s: z(i) }) },
      { title: 'Description', width: 44, align: 'l', cell: (x, i) => ({ v: x.d.description, s: z(i, { wrap: true }) }) },
      ...(hasDetail ? [{ title: 'Details', width: 26, align: 'l' as const, cell: (x: (typeof withLines)[number], i: number) => ({ v: x.d.detail ?? '', s: z(i, { color: GREY, wrap: true }) }) }] : []),
      { title: 'Qty', width: 6, align: 'c', cell: (x, i) => ({ v: x.d.qty, s: z(i, { align: 'center' }) }), sum: (d) => d.qty, count: true },
      { title: 'Unit price', width: 12, align: 'r', cell: (x, i) => ({ v: aed(x.d.unitNetFils), s: z(i, { fmt: MONEY }) }) },
      ...(hasDiscount
        ? [{ title: 'Discount', width: 11, align: 'r' as const, cell: (x: (typeof withLines)[number], i: number) => ({ v: aed(x.d.discountFils), s: z(i, { fmt: MONEY }) }), sum: (d: StatementDetail) => d.discountFils }]
        : []),
      { title: 'Amount excl. VAT', width: 15, align: 'r', cell: (x, i) => ({ v: aed(x.d.netFils), s: z(i, { fmt: MONEY }) }), sum: (d) => d.netFils },
      { title: 'VAT', width: 11, align: 'r', cell: (x, i) => ({ v: aed(x.d.vatFils), s: z(i, { fmt: MONEY }) }), sum: (d) => d.vatFils },
      { title: 'Total', width: 13, align: 'r', cell: (x, i) => ({ v: aed(x.d.grossFils), s: z(i, { fmt: MONEY, bold: true }) }), sum: (d) => d.grossFils },
    ];
    const end = withLines.length + 1;
    const lastCol = colName(cols.length - 1);
    sheets.push({
      name: 'Invoice lines',
      cols: cols.map((c) => c.width),
      freeze: 1,
      filter: `A1:${lastCol}${end}`,
      printRows: '$1:$1',
      landscape: true,
      textNumbers: `B2:B${end}`,
      heights: { 1: 22 },
      rows: [
        head(
          cols.map((c) => c.title),
          cols.map((c) => c.align).join(''),
        ),
        ...withLines.map((x, i) => cols.map((c) => c.cell(x, i))),
        cols.map((c, ci): XCell => {
          if (ci === 0) return { v: 'TOTAL', s: TOTAL };
          if (!c.sum) return { s: TOTAL };
          const col = colName(ci);
          const total = withLines.reduce((a, x) => a + c.sum!(x.d), 0);
          return { f: `SUBTOTAL(109,${col}2:${col}${end})`, v: c.count ? total : aed(total), s: { ...TOTAL, ...(c.count ? { align: 'center' } : { fmt: MONEY }) } };
        }),
      ],
    });
  }

  return buildWorkbook(sheets, { title: `Statement of Account - ${meta.customer.name} - ${formatDate(first)} - ${formatDate(last)}`, author: meta.garage.name });
}
