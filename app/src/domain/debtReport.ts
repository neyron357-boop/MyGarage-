import { formatDate } from './dates';
import { AGE_BUCKETS, agesOf, debtDynamics, gridCell, gridColumns, type AgeBucket, type DebtFlow, type DebtMonthFlow, type DebtorView } from './debtDesk';
import { formatPlate } from './plates';
import { buildWorkbook, colName, type XCell, type XSheet, type XStyle } from './xlsx';

/*
 * The debts report (v1.56, the debts audit 05/12, package Д5 — the owner: «лёгкость анализа данных, финансов… формирования
 * отчётов»): who owes the garage and by how long past its term, the customers by month, every invoice owed on, how the debt went
 * month by month (invoiced, paid, owed at the end), and whom the garage owes — one model (`debtReportOf`), drawn as an Excel
 * workbook here (`debtReportWorkbook`) and as a PDF (pdf/debtReport.tsx). English, as the garage's documents; days DD/MM/YYYY.
 * Pure: the figures are those of «Долги» (domain/debtDesk.ts), the sums in the workbook formulas with their values worked out here.
 */

export const AGE_NAMES = ['Not due', '1–30 days', '31–60 days', '61+ days'] as const;

export interface ReportDebtor {
  name: string;
  company: boolean;
  terms: string;
  phone?: string;
  count: number;
  ages: [number, number, number, number];
  totalFils: number;
  lateDays: number;
  lastPay?: { date: string; fils: number };
  promise?: string;
}

export interface ReportInvoice {
  customer: string;
  month: string;
  date: string;
  number: string;
  car: string;
  totalFils: number;
  dueFils: number;
  term?: string;
  lateDays: number;
  bucket: AgeBucket;
}

export interface ReportCreditor {
  name: string;
  phone?: string;
  count: number;
  since?: string;
  leftFils: number;
}

export interface DebtReport {
  garage: string;
  today: string;
  debtors: ReportDebtor[];
  ages: [number, number, number, number];
  totalFils: number;
  /** The grid's months (oldest first) and each debtor's row of it. */
  months: string[];
  grid: { name: string; cells: number[]; late: boolean[]; totalFils: number }[];
  invoices: ReportInvoice[];
  dynamics: DebtMonthFlow[];
  creditors: ReportCreditor[];
  oweFils: number;
}

/** A customer's terms in the documents' words. */
export const termsEn = (v: Pick<DebtorView, 'billing' | 'payDay'>) => (v.billing === 'month' ? (v.payDay >= 31 ? 'Monthly · by month end' : `Monthly · by the ${v.payDay}th`) : 'On delivery');

const nameOf = (v: DebtorView) => (v.customer.type === 'company' && v.customer.companyName ? v.customer.companyName : v.customer.name) || 'Customer';

/** The twelve months up to this one (oldest first). */
export function lastMonths(today: string, n = 12): string[] {
  const y = +today.slice(0, 4);
  const m = +today.slice(5, 7);
  return Array.from({ length: n }, (_, i) => {
    const k = y * 12 + (m - 1) - (n - 1 - i);
    return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`;
  });
}

export function debtReportOf(input: {
  garage: string;
  today: string;
  views: DebtorView[];
  last: Map<string, { date: string; amountFils: number }>;
  /** Open promises by customer: the day said. */
  promises?: Map<string, string>;
  creditors: { name: string; phone?: string; credits: { expense: { date: string } }[]; leftFils: number }[];
  flows: DebtFlow[];
}): DebtReport {
  const { views, today } = input;
  const ordered = [...views].sort((a, b) => b.lateDays - a.lateDays || b.totalFils - a.totalFils);
  const months = gridColumns(ordered, 10_000);
  return {
    garage: input.garage,
    today,
    debtors: ordered.map((v) => {
      const l = input.last.get(v.id);
      const p = input.promises?.get(v.id);
      return {
        name: nameOf(v),
        company: v.company,
        terms: termsEn(v),
        ...(v.customer.phone ? { phone: v.customer.phone } : {}),
        count: v.count,
        ages: v.ages,
        totalFils: v.totalFils,
        lateDays: v.lateDays,
        ...(l ? { lastPay: { date: l.date, fils: l.amountFils } } : {}),
        ...(p ? { promise: p } : {}),
      };
    }),
    ages: agesOf(ordered),
    totalFils: ordered.reduce((a, v) => a + v.totalFils, 0),
    months,
    grid: ordered.map((v) => {
      const cells = months.map((m) => gridCell(v, m, months));
      return { name: nameOf(v), cells: cells.map((c) => c.dueFils), late: cells.map((c) => c.late), totalFils: v.totalFils };
    }),
    invoices: ordered.flatMap((v) =>
      v.items.map((i) => ({
        customer: nameOf(v),
        month: i.month,
        date: i.date,
        number: i.number ?? (i.jobNo !== undefined ? `Job ${i.jobNo}` : ''),
        car: i.vehicle ? [`${i.vehicle.make} ${i.vehicle.model}`.trim(), formatPlate(i.vehicle.plate, 'en')].filter(Boolean).join(' · ') : (i.plateText ?? ''),
        totalFils: i.totalFils,
        dueFils: i.dueFils,
        ...(i.term ? { term: i.term } : {}),
        lateDays: i.lateDays,
        bucket: i.bucket,
      })),
    ),
    dynamics: debtDynamics(input.flows, lastMonths(today)),
    creditors: input.creditors.map((c) => ({ name: c.name || '—', ...(c.phone ? { phone: c.phone } : {}), count: c.credits.length, ...(c.credits[0] ? { since: c.credits[0].expense.date } : {}), leftFils: c.leftFils })),
    oweFils: input.creditors.reduce((a, c) => a + c.leftFils, 0),
  };
}

/* ---------------- The workbook ---------------- */

const HEAD_FILL = '333333';
const ZEBRA = 'F6F7F9';
const RULE = '333333';
const RED = 'C62828';
const AMBER = 'B26A00';
const GREY = '6B7280';
const MONEY = '#,##0.00;(#,##0.00);"–"';
const DAY = 'dd/mm/yyyy';
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthEn = (m: string) => `${MONTH_NAMES[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const aed = (fils: number) => fils / 100;
const HEAD: XStyle = { bold: true, color: 'FFFFFF', fill: HEAD_FILL, valign: 'center', wrap: true };
const z = (i: number, s: XStyle = {}): XStyle => (i % 2 ? { ...s, fill: ZEBRA } : s);
const head = (titles: string[], right: number[] = []): XCell[] => titles.map((v, i) => ({ v, s: { ...HEAD, align: right.includes(i) ? 'right' : 'left' } }));
const money = (fils: number, s: XStyle = {}): XCell => ({ v: aed(fils), s: { fmt: MONEY, ...s } });
const sumOf = (col: number, from: number, to: number, value: number, s: XStyle = {}): XCell => ({ f: `SUM(${colName(col)}${from}:${colName(col)}${to})`, v: aed(value), s: { fmt: MONEY, bold: true, top: RULE, ...s } });
const ageColor = (b: number) => (b === 3 ? RED : b === 2 ? AMBER : undefined);

function title(r: DebtReport, what: string): (XCell | null)[][] {
  return [[{ v: r.garage, s: { bold: true, size: 13 } }], [{ v: `${what} · ${formatDate(r.today)}`, s: { color: GREY } }], []];
}

/** The report as a workbook: Aging · By month · Invoices · Dynamics · We owe. */
export function debtReportWorkbook(r: DebtReport): Uint8Array {
  // Aging: a row a customer; the totals as SUM over the rows.
  const top = 4;
  const first = top + 1;
  const lastRow = top + r.debtors.length;
  const aging: XSheet = {
    name: 'Aging',
    rows: [
      ...title(r, 'Debts by age'),
      head(['Customer', 'Type', 'Terms', 'Phone', 'Invoices', ...AGE_NAMES, 'Total', 'Days overdue', 'Last payment', 'Paid', 'Promised'], [4, 5, 6, 7, 8, 9, 10, 12]),
      ...r.debtors.map((d, i) => [
        { v: d.name, s: z(i, { bold: true }) },
        { v: d.company ? 'Company' : 'Person', s: z(i, { color: GREY }) },
        { v: d.terms, s: z(i, { color: GREY }) },
        { v: d.phone ?? '', s: z(i, { color: GREY }) },
        { v: d.count, s: z(i, { align: 'right' }) },
        ...AGE_BUCKETS.map((b) => money(d.ages[b], z(i, { color: ageColor(b) }))),
        { f: `SUM(F${first + i}:I${first + i})`, v: aed(d.totalFils), s: z(i, { fmt: MONEY, bold: true }) },
        d.lateDays ? { v: d.lateDays, s: z(i, { align: 'right', color: RED }) } : { v: '', s: z(i) },
        d.lastPay ? { date: d.lastPay.date, s: z(i, { fmt: DAY }) } : { v: '', s: z(i) },
        d.lastPay ? money(d.lastPay.fils, z(i)) : { v: '', s: z(i) },
        d.promise ? { date: d.promise, s: z(i, { fmt: DAY }) } : { v: '', s: z(i) },
      ]),
      r.debtors.length
        ? [{ v: 'Total', s: { bold: true, top: RULE } }, { v: '', s: { top: RULE } }, { v: '', s: { top: RULE } }, { v: '', s: { top: RULE } }, { f: `SUM(E${first}:E${lastRow})`, v: r.debtors.reduce((a, d) => a + d.count, 0), s: { bold: true, top: RULE, align: 'right' } }, ...AGE_BUCKETS.map((b) => sumOf(5 + b, first, lastRow, r.ages[b])), sumOf(9, first, lastRow, r.totalFils)]
        : [{ v: 'Nobody owes the garage', s: { color: GREY } }],
      [],
      [{ v: 'Share of the debt', s: { bold: true } }],
      ...AGE_BUCKETS.map((b) => [{ v: AGE_NAMES[b] }, { f: r.totalFils ? `${colName(5 + b)}${lastRow + 1}/J${lastRow + 1}` : '0', v: r.totalFils ? r.ages[b] / r.totalFils : 0, s: { fmt: '0%', color: ageColor(b) } }]),
    ],
    cols: [34, 10, 24, 16, 9, 13, 13, 13, 13, 14, 12, 13, 13, 12],
    freeze: top,
    filter: r.debtors.length ? `A${top}:N${lastRow}` : undefined,
    printRows: `$${top}:$${top}`,
    landscape: true,
    tab: 'C62828',
  };

  // By month: a row a customer, a column a month.
  const gTop = 4;
  const gFirst = gTop + 1;
  const gLast = gTop + r.grid.length;
  const mCols = r.months.length;
  const byMonth: XSheet = {
    name: 'By month',
    rows: [
      ...title(r, 'Owed by month of invoice'),
      head(['Customer', ...r.months.map(monthEn), 'Total'], Array.from({ length: mCols + 1 }, (_, i) => i + 1)),
      ...r.grid.map((g, i) => [
        { v: g.name, s: z(i, { bold: true }) },
        ...g.cells.map((c, k) => (c ? money(c, z(i, g.late[k] ? { color: RED } : {})) : { v: '', s: z(i) })),
        { f: mCols ? `SUM(B${gFirst + i}:${colName(mCols)}${gFirst + i})` : '0', v: aed(g.totalFils), s: z(i, { fmt: MONEY, bold: true }) },
      ]),
      r.grid.length ? [{ v: 'Total', s: { bold: true, top: RULE } }, ...Array.from({ length: mCols + 1 }, (_, k) => sumOf(k + 1, gFirst, gLast, k === mCols ? r.totalFils : r.grid.reduce((a, g) => a + g.cells[k], 0)))] : [],
    ],
    cols: [34, ...r.months.map(() => 13), 14],
    freeze: gTop,
    printRows: `$${gTop}:$${gTop}`,
    landscape: true,
  };

  // Invoices: every one owed on.
  const iTop = 4;
  const iFirst = iTop + 1;
  const iLast = iTop + r.invoices.length;
  const invoices: XSheet = {
    name: 'Invoices',
    rows: [
      ...title(r, 'Invoices owed on'),
      head(['Customer', 'Month', 'Date', 'Invoice', 'Car', 'Amount', 'Owed', 'Due by', 'Days overdue', 'Age'], [5, 6, 8]),
      ...r.invoices.map((x, i) => [
        { v: x.customer, s: z(i) },
        { v: monthEn(x.month), s: z(i, { color: GREY }) },
        { date: x.date, s: z(i, { fmt: DAY }) },
        { v: x.number, s: z(i) },
        { v: x.car, s: z(i, { color: GREY }) },
        money(x.totalFils, z(i)),
        money(x.dueFils, z(i, { bold: true, color: x.lateDays ? RED : undefined })),
        x.term ? { date: x.term, s: z(i, { fmt: DAY }) } : { v: '', s: z(i) },
        x.lateDays ? { v: x.lateDays, s: z(i, { align: 'right', color: RED }) } : { v: '', s: z(i) },
        { v: AGE_NAMES[x.bucket], s: z(i, { color: ageColor(x.bucket) ?? GREY }) },
      ]),
      r.invoices.length ? [{ v: 'Total', s: { bold: true, top: RULE } }, ...[1, 2, 3, 4].map(() => ({ v: '', s: { top: RULE } })), sumOf(5, iFirst, iLast, r.invoices.reduce((a, x) => a + x.totalFils, 0)), sumOf(6, iFirst, iLast, r.totalFils)] : [],
    ],
    cols: [30, 11, 12, 18, 34, 13, 13, 12, 12, 12],
    freeze: iTop,
    filter: r.invoices.length ? `A${iTop}:J${iLast}` : undefined,
    printRows: `$${iTop}:$${iTop}`,
    landscape: true,
    textNumbers: r.invoices.length ? `D${iFirst}:D${iLast}` : undefined,
  };

  // Dynamics: what was invoiced, paid and owed at the end of each month — with its chart.
  const dTop = 4;
  const dFirst = dTop + 1;
  const dLast = dTop + r.dynamics.length;
  const dynamics: XSheet = {
    name: 'Dynamics',
    rows: [
      ...title(r, 'The debt month by month'),
      head(['Month', 'Invoiced', 'Paid', 'Owed at month end'], [1, 2, 3]),
      ...r.dynamics.map((m, i) => [{ v: monthEn(m.month), s: z(i) }, money(m.billedFils, z(i)), money(m.paidFils, z(i, { color: '2E7D32' })), money(m.endFils, z(i, { bold: true }))]),
      [{ v: 'Total', s: { bold: true, top: RULE } }, sumOf(1, dFirst, dLast, r.dynamics.reduce((a, m) => a + m.billedFils, 0)), sumOf(2, dFirst, dLast, r.dynamics.reduce((a, m) => a + m.paidFils, 0)), { v: '', s: { top: RULE } }],
    ],
    cols: [14, 16, 16, 20],
    freeze: dTop,
    charts: r.dynamics.length
      ? [
          {
            type: 'column',
            title: 'Invoiced, paid and owed',
            cats: { ref: `'Dynamics'!$A$${dFirst}:$A$${dLast}`, values: r.dynamics.map((m) => monthEn(m.month)) },
            values: { ref: `'Dynamics'!$B$${dFirst}:$B$${dLast}`, values: r.dynamics.map((m) => aed(m.billedFils)), name: 'Invoiced' },
            color: '6B7280',
            more: [
              { ref: `'Dynamics'!$C$${dFirst}:$C$${dLast}`, values: r.dynamics.map((m) => aed(m.paidFils)), name: 'Paid', color: '2E7D32' },
              { ref: `'Dynamics'!$D$${dFirst}:$D$${dLast}`, values: r.dynamics.map((m) => aed(m.endFils)), name: 'Owed at month end', color: 'C62828' },
            ],
            noLabels: true,
            from: [5, 3],
            to: [15, 22],
          },
        ]
      : undefined,
  };

  // We owe: whom the garage owes.
  const cTop = 4;
  const cFirst = cTop + 1;
  const cLast = cTop + r.creditors.length;
  const weOwe: XSheet = {
    name: 'We owe',
    rows: [
      ...title(r, 'What the garage owes'),
      head(['To whom', 'Phone', 'Credits', 'Since', 'Owed'], [2, 4]),
      ...r.creditors.map((c, i) => [{ v: c.name, s: z(i, { bold: true }) }, { v: c.phone ?? '', s: z(i, { color: GREY }) }, { v: c.count, s: z(i, { align: 'right' }) }, c.since ? { date: c.since, s: z(i, { fmt: DAY }) } : { v: '', s: z(i) }, money(c.leftFils, z(i, { bold: true, color: AMBER }))]),
      r.creditors.length ? [{ v: 'Total', s: { bold: true, top: RULE } }, { v: '', s: { top: RULE } }, { v: '', s: { top: RULE } }, { v: '', s: { top: RULE } }, sumOf(4, cFirst, cLast, r.oweFils)] : [{ v: 'The garage owes nobody', s: { color: GREY } }],
    ],
    cols: [34, 16, 9, 12, 14],
    freeze: cTop,
  };
  return buildWorkbook([aging, byMonth, invoices, dynamics, weOwe], { title: `Debts ${formatDate(r.today)}`, author: r.garage });
}
