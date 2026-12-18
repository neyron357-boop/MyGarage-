import type { FinOp } from '../domain/finance';
import { expenseTotal, isExpenseOp } from '../domain/financeReport';
import { moneyBookTotals, type MoneyWay } from '../domain/moneyBook';
import { buildWorkbook, sheetRef, type XCell, type XChart, type XCondRule, type XSheet, type XStyle } from '../domain/xlsx';
import { aed, dmy, reportFileName, type ReportViewModel } from './financeDocs';
import { sheetRowOf, type SheetLookups, type SheetRow } from './moneySheet';

/*
 * The Money Tracker workbook (v1.96): nine sheets — Overview (opens first: the main figures, the summary in words, the cash
 * equation, the charts, the original totals by way), Owner Advances, Daily Cash Flow, Expense Details, Owner Direct Transactions, Card and
 * Bank, Credit and Debt, Reconciliation, All Transactions. Totals, balances and checks are formulas (their values worked out
 * here too: a viewer that does not count still shows them); heads frozen, filters on, colours by condition — green money in,
 * red money out, blue a move between purses, orange what waits (credit, a difference, a proposal, a missing receipt). «All
 * Transactions» keeps the old Money Tracker's columns A–G exactly (Date · Type · Amount (AED) · Payment · Category · Cash
 * Balance · Notes, «Cash Start» above them): its totals by way are the old sheet's, and it loads back into the app.
 */

const NAVY = '1F3864';
const INK = '1F2937';
const GREY = '6B7280';
const LINE = 'D9DEE8';
const HEAD_FILL = 'EEF2F8';
const GREEN = '1E7B34';
const GREEN_FILL = 'E3F4E7';
const RED = 'B3261E';
const RED_FILL = 'FBE7E5';
const BLUE = '1F6F8B';
const ORANGE = 'B45F06';
const ORANGE_FILL = 'FDEFD9';
const BAR_IN = '3A9A5B';
const BAR_OUT = 'D0533F';
const BAR_TOTAL = '3B5B92';

const MONEY = '#,##0.00';
const MONEY_SIGNED = '+#,##0.00;-#,##0.00;0.00';
const DATE = 'dd\\/mm\\/yyyy';
const PCT = '0%';

const S = {
  title: { bold: true, size: 15, color: NAVY } as XStyle,
  sub: { size: 10, color: GREY } as XStyle,
  section: { bold: true, size: 12, color: NAVY, bottom: LINE } as XStyle,
  head: { bold: true, color: NAVY, fill: HEAD_FILL, bottom: LINE, wrap: true, valign: 'center' } as XStyle,
  text: { color: INK, valign: 'top' } as XStyle,
  wrap: { color: INK, wrap: true, valign: 'top' } as XStyle,
  grey: { color: GREY, valign: 'top' } as XStyle,
  date: { fmt: DATE, color: INK, valign: 'top' } as XStyle,
  money: { fmt: MONEY, color: INK, valign: 'top' } as XStyle,
  moneyIn: { fmt: MONEY, color: GREEN, valign: 'top' } as XStyle,
  moneyOut: { fmt: MONEY, color: RED, valign: 'top' } as XStyle,
  signed: { fmt: MONEY_SIGNED, color: INK, valign: 'top' } as XStyle,
  total: { bold: true, fmt: MONEY, color: INK, top: LINE } as XStyle,
  totalLabel: { bold: true, color: INK, top: LINE } as XStyle,
  big: { bold: true, size: 13, fmt: MONEY, color: INK } as XStyle,
  label: { color: INK } as XStyle,
  pct: { fmt: PCT, color: INK, valign: 'top' } as XStyle,
  bar: { color: BAR_TOTAL, valign: 'top' } as XStyle,
};

const fils = (f: number) => Math.round(f) / 100;
const cell = (v: string | number | undefined, s: XStyle = S.text): XCell => ({ v: v ?? '', s });
const money = (f: number | undefined, s: XStyle = S.money): XCell => (f === undefined ? { v: '', s } : { v: fils(f), s });
const day = (d: string): XCell => ({ date: d, s: S.date });
const f = (formula: string, v: number | string, s: XStyle = S.money): XCell => ({ f: formula, v, s });
const heads = (list: string[]): XCell[] => list.map((h) => cell(h, S.head));

/** The conditional colours every money table shares: a negative balance red, a status that waits orange. */
const neg = (range: string): { range: string; rules: XCondRule[] } => ({ range, rules: [{ when: 'lessThan', value: '0', style: { color: RED, bold: true, fill: RED_FILL } }] });
const words = (range: string, first: string, list: { text: string; color: string; fill?: string }[]): { range: string; rules: XCondRule[] } => ({
  range,
  rules: list.map((w) => ({ when: 'expression', value: `ISNUMBER(SEARCH("${w.text.replace(/"/g, '""')}",${first}))`, style: { color: w.color, bold: true, fill: w.fill } })),
});

function titled(sheetTitle: string, v: ReportViewModel, extra?: string): XCell[][] {
  return [[cell(sheetTitle, S.title)], [cell([v.garage, v.periodLine, extra].filter(Boolean).join(' · '), S.sub)], []];
}

/** The way a line of the book went, as the old sheet names it. */
const PAYMENT: Record<MoneyWay, string> = { cash: 'Cash', card: 'Card', transfer: 'Transfer', cheque: 'Cheque', owner: 'Owner', credit: 'Credit' };

export interface FinanceBookInput {
  v: ReportViewModel;
  /** For the old sheet's notes and categories (services/moneySheet.ts). */
  sheet: SheetLookups;
}

export function financeWorkbook({ v, sheet }: FinanceBookInput): Uint8Array {
  const { t, r } = v;
  const name = {
    overview: t('fin.xl.overview'),
    advances: t('fin.xl.advances'),
    daily: t('fin.xl.daily'),
    expenses: t('fin.xl.expenses'),
    ownerDirect: t('fin.xl.ownerDirect'),
    bank: t('fin.xl.bank'),
    credit: t('fin.xl.credit'),
    reconciliation: t('fin.xl.reconciliation'),
    all: 'All Transactions',
  };
  const typeStatus = [
    { text: t('fin.status.explain'), color: ORANGE, fill: ORANGE_FILL },
    { text: t('fin.status.unconfirmed'), color: ORANGE, fill: ORANGE_FILL },
    { text: t('fin.status.proposed'), color: ORANGE, fill: ORANGE_FILL },
    { text: t('fin.status.noReceipt'), color: ORANGE },
    { text: t('fin.status.shortage'), color: RED },
    { text: t('fin.status.surplus'), color: ORANGE },
    { text: t('fin.status.over'), color: RED, fill: RED_FILL },
    { text: t('fin.status.reconciled'), color: GREEN, fill: GREEN_FILL },
  ];

  /* ---------- All Transactions (the old sheet's columns, then the new answers) ---------- */
  const entries = r.ops.filter((o) => !!o.entry);
  const legacy: { op: FinOp; row: SheetRow }[] = entries.map((o) => ({ op: o, row: sheetRowOf(o.entry!, sheet) }));
  const allHead = 7;
  const allFirst = allHead + 1;
  const allRows: XCell[][] = [
    [cell(`${name.all}`, S.title)],
    [cell([v.garage, v.periodLine, t('fin.xl.importNote')].filter(Boolean).join(' · '), S.sub)],
    [],
    [cell('Cash Start', S.head)],
    [money(r.summary.openingFils, S.big)],
    [],
    heads([
      'Date',
      'Type',
      'Amount (AED)',
      'Payment',
      'Category',
      'Cash Balance',
      'Notes',
      t('fin.col.type'),
      t('fin.col.method'),
      t('fin.col.holder'),
      t('fin.col.source'),
      t('fin.col.advance'),
      t('fin.col.who'),
      t('fin.col.order'),
      t('fin.col.vehicle'),
      t('fin.col.plate'),
      t('fin.col.receipt'),
      t('fin.col.status'),
      t('fin.col.time'),
    ]),
  ];
  let runCash = r.summary.openingFils;
  legacy.forEach(({ op, row }, i) => {
    const x = v.ops.get(op.key)!;
    const n = allFirst + i;
    const prev = i ? `F${n - 1}` : '$A$5';
    if (row.way === 'cash') runCash += row.type === 'Income' ? row.amountFils : -row.amountFils;
    allRows.push([
      day(row.date),
      cell(row.type, { ...S.text, color: row.type === 'Income' ? GREEN : RED }),
      money(row.amountFils, row.type === 'Income' ? S.moneyIn : S.moneyOut),
      cell(PAYMENT[row.way]),
      cell(row.category),
      f(`ROUND(IF(D${n}="Cash",${prev}+IF(B${n}="Income",C${n},-C${n}),${prev}),2)`, fils(runCash)),
      cell(row.notes, S.text),
      cell(x.type),
      cell(x.method),
      cell(x.holder),
      cell(x.source),
      cell(x.advances),
      cell(x.who),
      cell(x.order),
      cell(x.vehicle),
      cell(x.plate),
      cell(receiptWord(v, x.receipt)),
      cell(x.flags.join('; ')),
      cell(op.time ?? ''),
    ]);
  });
  const allLast = Math.max(allFirst, allFirst + legacy.length - 1);
  const allSheet: XSheet = {
    name: name.all,
    rows: allRows,
    cols: [11, 9, 13, 10, 18, 13, 46, 22, 14, 12, 28, 18, 20, 9, 18, 14, 16, 26, 7],
    freeze: allHead,
    filter: `A${allHead}:S${allLast}`,
    heights: { [allHead]: 30 },
    partialRanges: `F${allFirst}:F${allLast}`,
    printRows: `$${allHead}:$${allHead}`,
    landscape: true,
    tab: '8A94A3',
    conditional: [neg(`F${allFirst}:F${allLast}`), words(`R${allFirst}:R${allLast}`, `R${allFirst}`, typeStatus)],
  };
  const legacyTotals = moneyBookTotals({ cashStartFils: r.summary.openingFils, rows: legacy.map((l) => l.row) });

  /* ---------- Daily Cash Flow ---------- */
  const dHead = 4;
  const dFirst = dHead + 1;
  const dailyRows: XCell[][] = [
    ...titled(name.daily, v, t('fin.ui.equationDay')),
    heads([
      t('fin.col.date'),
      t('fin.col.opening'),
      t('fin.line.owner'),
      t('fin.line.customers'),
      `${t('fin.line.other_in')} / ${t('fin.line.transfer_in')}`,
      t('fin.line.parts'),
      t('fin.line.staff'),
      t('fin.line.workshop'),
      t('fin.line.credit_repay'),
      t('fin.line.returned'),
      t('fin.line.refunds'),
      t('fin.line.transfer_out'),
      t('fin.line.adjust'),
      t('fin.sum.received'),
      t('fin.sum.out'),
      t('fin.col.closing'),
      t('fin.sum.actual'),
      t('fin.sum.diff'),
      t('fin.col.status'),
    ]),
  ];
  // A day opens with what the one before closed with after its count: its Closing (what the records said) + its Difference.
  let dn = dFirst;
  for (const row of r.flow.rows) {
    const prev = dn === dFirst ? `${fils(r.summary.openingFils)}` : `ROUND(P${dn - 1}+N(R${dn - 1}),2)`;
    if (row.kind === 'quiet') {
      const bal = fils(row.balanceFils);
      dailyRows.push([
        day(row.from),
        f(prev, bal),
        ...Array.from({ length: 11 }, () => money(0, S.grey)),
        f(`SUM(C${dn}:E${dn})`, 0),
        f(`SUM(F${dn}:L${dn})`, 0),
        f(`ROUND(B${dn}+N${dn}-O${dn}+M${dn},2)`, bal),
        cell(''),
        cell(''),
        cell(row.days > 1 ? t('fin.doc.quietDays', { from: dmy(row.from), to: dmy(row.to) }) : t('fin.doc.quiet'), S.grey),
      ]);
    } else {
      const d = row.day;
      const L = d.lines;
      dailyRows.push([
        day(d.date),
        f(prev, fils(d.openingFils)),
        money(L.owner, S.moneyIn),
        money(L.customers, S.moneyIn),
        money(L.other_in + L.transfer_in, S.moneyIn),
        money(L.parts, S.moneyOut),
        money(L.staff, S.moneyOut),
        money(L.workshop, S.moneyOut),
        money(L.credit_repay, S.moneyOut),
        money(L.returned, { ...S.moneyOut, color: BLUE }),
        money(L.refunds, S.moneyOut),
        money(L.transfer_out, { ...S.moneyOut, color: BLUE }),
        money(d.adjustFils, { ...S.signed, color: d.adjustFils ? ORANGE : INK }),
        f(`SUM(C${dn}:E${dn})`, fils(d.receivedFils)),
        f(`SUM(F${dn}:L${dn})`, fils(d.spentFils)),
        f(`ROUND(B${dn}+N${dn}-O${dn}+M${dn},2)`, fils(d.expectedFils)),
        d.final ? money(d.final.actualFils) : cell(t('fin.status.not_counted'), S.grey),
        d.final ? money(d.final.diffFils, S.signed) : cell(''),
        cell(t(`fin.status.${d.status}`)),
      ]);
    }
    dn++;
  }
  const dLast = Math.max(dFirst, dn - 1);
  const hasDays = dn > dFirst;
  const totalRow = dn + 1;
  dailyRows.push([]);
  // Rounded: a column of signed amounts (corrections, differences) adds up to a few 1e-13 of a dirham — Excel shows «−0.00».
  const sumCol = (c: string) => f(`ROUND(SUM(${c}${dFirst}:${c}${dLast}),2)`, 0, S.total);
  const dTot: XCell[] = [cell(t('fin.xl.total'), S.totalLabel), f(hasDays ? `B${dFirst}` : `${fils(r.summary.openingFils)}`, fils(r.summary.openingFils), S.total)];
  const flowTotals = [r.flow.lines.owner, r.flow.lines.customers, r.flow.lines.other_in + r.flow.lines.transfer_in, r.flow.lines.parts, r.flow.lines.staff, r.flow.lines.workshop, r.flow.lines.credit_repay, r.flow.lines.returned, r.flow.lines.refunds, r.flow.lines.transfer_out, r.flow.adjustFils, r.flow.receivedFils, r.flow.spentFils];
  'CDEFGHIJKLMNO'.split('').forEach((c, i) => {
    const x = sumCol(c);
    x.v = fils(flowTotals[i]);
    dTot.push(x);
  });
  // The total's Closing — the cash the period ends with (after its last count); its Difference — every day's added up.
  dTot.push(f(hasDays ? `ROUND(P${dLast}+N(R${dLast}),2)` : `${fils(r.summary.closingFils)}`, fils(r.summary.closingFils), S.total));
  dTot.push(cell(''));
  const diffTotal = sumCol('R');
  diffTotal.v = fils(r.flow.diffFils);
  dTot.push(diffTotal);
  dailyRows.push(dTot);
  dailyRows.push([cell(t('fin.xl.check'), S.grey), f(`IF(ROUND(B${totalRow}+N${totalRow}-O${totalRow}+M${totalRow}+R${totalRow}-P${totalRow},2)=0,"OK","CHECK")`, 'OK', { bold: true, color: GREEN })]);
  const dailySheet: XSheet = {
    name: name.daily,
    rows: dailyRows,
    cols: [11, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 13, 12, 12, 22],
    freeze: dHead,
    filter: `A${dHead}:S${dLast}`,
    heights: { [dHead]: 44 },
    partialRanges: `B${dFirst}:B${dLast}`,
    printRows: `$${dHead}:$${dHead}`,
    landscape: true,
    tab: '1F6F8B',
    conditional: [
      neg(`P${dFirst}:P${dLast}`),
      { range: `R${dFirst}:R${dLast}`, rules: [{ when: 'lessThan', value: '0', style: { color: RED, bold: true } }, { when: 'greaterThan', value: '0', style: { color: ORANGE, bold: true } }] },
      words(`S${dFirst}:S${dLast}`, `S${dFirst}`, typeStatus),
    ],
  };

  /* ---------- Owner Advances ---------- */
  const advHead = 4;
  const advFirst = advHead + 1;
  const advs = r.advances;
  const advLast = Math.max(advFirst, advFirst + advs.length - 1);
  const linked = advs.flatMap((a) => a.links.map((l) => ({ a, l })));
  const lTitle = advLast + 3;
  const lHead = lTitle + 1;
  const lFirst = lHead + 1;
  const lLast = Math.max(lFirst, lFirst + linked.length - 1);
  const spentWord = t('fin.col.spent');
  const returnedWord = t('fin.col.returned');
  const advRows: XCell[][] = [
    ...titled(name.advances, v),
    heads([
      t('fin.col.advance'),
      t('fin.col.date'),
      t('fin.col.time'),
      t('fin.col.from'),
      t('fin.col.to'),
      t('fin.col.method'),
      t('fin.col.purpose'),
      t('fin.col.amount'),
      t('fin.col.spent'),
      t('fin.col.returned'),
      t('fin.col.balance'),
      t('fin.col.used'),
      t('fin.col.progress'),
      t('fin.col.status'),
      t('fin.col.estimate'),
    ]),
  ];
  advs.forEach((a, i) => {
    const n = advFirst + i;
    const used = a.amountFils ? (a.spentFils + a.returnedFils) / a.amountFils : 0;
    const blocks = Math.max(0, Math.min(10, Math.round(used * 10)));
    advRows.push([
      cell(a.no, { ...S.text, bold: true }),
      day(a.op.date),
      cell(a.op.time ?? ''),
      cell(a.from ?? ''),
      cell(a.to ?? ''),
      cell(t(`fin.method.${a.op.method}`)),
      cell(a.purpose ?? '', S.wrap),
      money(a.amountFils, S.moneyIn),
      f(`SUMIFS($F$${lFirst}:$F$${lLast},$A$${lFirst}:$A$${lLast},A${n},$E$${lFirst}:$E$${lLast},"${spentWord}")`, fils(a.spentFils), S.moneyOut),
      f(`SUMIFS($F$${lFirst}:$F$${lLast},$A$${lFirst}:$A$${lLast},A${n},$E$${lFirst}:$E$${lLast},"${returnedWord}")`, fils(a.returnedFils), { ...S.money, color: BLUE }),
      f(`ROUND(H${n}-I${n}-J${n},2)`, fils(a.balanceFils), { ...S.money, bold: true }),
      f(`IF(H${n}=0,0,(I${n}+J${n})/H${n})`, used, S.pct),
      f(`REPT("█",MAX(0,MIN(10,ROUND(L${n}*10,0))))&REPT("░",10-MAX(0,MIN(10,ROUND(L${n}*10,0))))`, '█'.repeat(blocks) + '░'.repeat(10 - blocks), S.bar),
      cell(t(`fin.status.${a.status}`)),
      money(a.estimate.fils, S.grey),
    ]);
  });
  if (!advs.length) advRows.push([cell(t('fin.doc.noAdvances'), S.grey)]);
  while (advRows.length < lTitle - 1) advRows.push([]);
  advRows.push([cell(t('fin.xl.linked'), S.section)]);
  advRows.push(heads([t('fin.col.advance'), t('fin.col.date'), t('fin.col.time'), t('fin.col.what'), t('fin.col.type'), t('fin.col.amount'), t('fin.col.balance'), t('fin.col.order'), t('fin.col.vehicle'), t('fin.col.receipt')]));
  const leftAfter = new Map<string, number>();
  linked.forEach(({ a, l }, i) => {
    const n = lFirst + i;
    const x = v.ops.get(l.op.key);
    const left = (leftAfter.get(a.key) ?? a.amountFils) - l.fils;
    leftAfter.set(a.key, left);
    advRows.push([
      cell(a.no),
      day(l.op.date),
      cell(l.op.time ?? ''),
      cell(x?.what ?? '', S.wrap),
      cell(l.kind === 'spent' ? spentWord : returnedWord),
      money(l.fils, l.kind === 'spent' ? S.moneyOut : { ...S.money, color: BLUE }),
      f(`ROUND(VLOOKUP(A${n},$A$${advFirst}:$H$${advLast},8,FALSE)-SUMIFS($F$${lFirst}:F${n},$A$${lFirst}:A${n},A${n}),2)`, fils(left)),
      cell(x?.order ?? ''),
      cell([x?.vehicle, x?.plate].filter(Boolean).join(' · ')),
      cell(x ? receiptWord(v, x.receipt) : ''),
    ]);
  });
  if (!linked.length) advRows.push([cell(t('fin.doc.noLinks'), S.grey)]);
  const est = advs.flatMap((a) => a.estimate.items.map((it) => ({ a, it })));
  if (est.length) {
    advRows.push([], [cell(t('fin.doc.estimateTitle'), { ...S.section, color: ORANGE })]);
    advRows.push(heads([t('fin.col.advance'), t('fin.col.date'), t('fin.col.time'), t('fin.col.what'), t('fin.col.estimate')]));
    for (const { a, it } of est) advRows.push([cell(a.no), day(it.op.date), cell(it.op.time ?? ''), cell(v.ops.get(it.op.key)?.what ?? describeOutside(it.op), S.wrap), money(it.fils, S.grey)]);
  }
  const advSheet: XSheet = {
    name: name.advances,
    rows: advRows,
    cols: [17, 11, 7, 14, 14, 13, 28, 13, 13, 13, 13, 9, 13, 16, 13],
    freeze: advHead,
    filter: advs.length ? `A${advHead}:O${advLast}` : undefined,
    heights: { [advHead]: 30, [lHead]: 30 },
    partialRanges: linked.length ? `G${lFirst}:G${lLast}` : undefined,
    landscape: true,
    tab: GREEN,
    conditional: [neg(`K${advFirst}:K${advLast}`), words(`N${advFirst}:N${advLast}`, `N${advFirst}`, typeStatus), neg(`G${lFirst}:G${lLast}`)],
  };

  /* ---------- Expense Details ---------- */
  const outs = r.ops.filter(isExpenseOp);
  // Credit counted once: a repayment of a purchase on credit listed too adds nothing to the total (column R).
  const outTotal = expenseTotal(outs);
  const bought = new Set(outs.filter((o) => o.type === 'credit_purchase').map((o) => o.id));
  const counted = (o: FinOp) => (o.type === 'credit_repayment' && o.entry?.credit?.expenseId && bought.has(o.entry.credit.expenseId) ? 0 : o.amountFils);
  const eHead = 4;
  const eFirst = eHead + 1;
  const eLast = Math.max(eFirst, eFirst + outs.length - 1);
  const expRows: XCell[][] = [
    ...titled(name.expenses, v),
    heads([
      t('fin.col.date'),
      t('fin.col.time'),
      t('fin.col.what'),
      t('fin.col.amount'),
      t('fin.col.recipient'),
      t('fin.col.supplier'),
      t('fin.col.category'),
      t('fin.col.method'),
      t('fin.col.source'),
      t('fin.col.advance'),
      t('fin.col.order'),
      t('fin.col.vehicle'),
      t('fin.col.plate'),
      t('fin.col.after'),
      t('fin.col.receipt'),
      t('fin.col.type'),
      t('fin.col.status'),
      t('fin.col.counted'),
    ]),
  ];
  for (const o of outs) {
    const x = v.ops.get(o.key)!;
    expRows.push([
      day(o.date),
      cell(o.time ?? ''),
      cell(x.what, S.wrap),
      money(o.amountFils, o.type === 'credit_purchase' ? { ...S.money, color: ORANGE } : S.moneyOut),
      cell(x.who),
      cell(x.supplier),
      cell(x.category),
      cell(x.method),
      cell(x.source, S.wrap),
      cell(x.advances),
      cell(x.order),
      cell(x.vehicle),
      cell(x.plate),
      money(x.afterFils),
      cell(receiptWord(v, x.receipt)),
      cell(x.type),
      cell(x.flags.join('; '), S.wrap),
      money(counted(o), counted(o) ? S.money : S.grey),
    ]);
  }
  if (!outs.length) expRows.push([cell(t('fin.doc.noExpenses'), S.grey)]);
  // The total of what is shown (a filter narrows it), each purchase on credit once.
  expRows.push([], [cell(t('fin.doc.expensesTotal'), S.totalLabel), cell(''), cell(''), f(`SUBTOTAL(9,R${eFirst}:R${eLast})`, fils(outTotal.fils), S.total)]);
  if (outTotal.repeatFils) expRows.push([cell(t('fin.doc.creditOnce', { amount: aed(outTotal.repeatFils, v.lang) }), S.grey)]);
  const expSheet: XSheet = {
    name: name.expenses,
    rows: expRows,
    cols: [11, 7, 34, 12, 18, 18, 16, 12, 26, 17, 9, 16, 14, 12, 18, 18, 26, 12],
    freeze: eHead,
    filter: `A${eHead}:R${eLast}`,
    heights: { [eHead]: 30 },
    printRows: `$${eHead}:$${eHead}`,
    landscape: true,
    tab: RED,
    conditional: [neg(`N${eFirst}:N${eLast}`), words(`O${eFirst}:Q${eLast}`, `O${eFirst}`, typeStatus)],
  };

  /* ---------- Owner Direct ---------- */
  const direct = r.ops.filter((o) => o.holder === 'owner');
  const oHead = 4;
  const oFirst = oHead + 1;
  const oLast = Math.max(oFirst, oFirst + direct.length - 1);
  const ownerRows: XCell[][] = [
    ...titled(name.ownerDirect, v, t('fin.doc.ownerDirectTitle')),
    heads([t('fin.col.date'), t('fin.col.type'), t('fin.col.what'), `${t('fin.sum.ownerIn')}`, `${t('fin.sum.ownerOut')}`, t('fin.col.who'), t('fin.col.order'), t('fin.col.vehicle'), t('fin.col.method')]),
  ];
  for (const o of direct) {
    const x = v.ops.get(o.key)!;
    ownerRows.push([day(o.date), cell(x.type), cell(x.what, S.wrap), o.kind === 'in' ? money(o.amountFils, S.moneyIn) : cell(''), o.kind === 'out' ? money(o.amountFils, S.moneyOut) : cell(''), cell(x.who), cell(x.order), cell([x.vehicle, x.plate].filter(Boolean).join(' · ')), cell(x.method)]);
  }
  if (!direct.length) ownerRows.push([cell(t('fin.sum.nothing'), S.grey)]);
  ownerRows.push([], [cell(t('fin.xl.total'), S.totalLabel), cell(''), cell(''), f(`SUBTOTAL(9,D${oFirst}:D${oLast})`, fils(r.summary.ownerDirect.collectedFils), S.total), f(`SUBTOTAL(9,E${oFirst}:E${oLast})`, fils(r.summary.ownerDirect.paidFils), S.total)]);
  const ownerSheet: XSheet = { name: name.ownerDirect, rows: ownerRows, cols: [11, 22, 34, 14, 14, 20, 9, 24, 14], freeze: oHead, filter: `A${oHead}:I${oLast}`, heights: { [oHead]: 30 }, tab: '8A94A3' };

  /* ---------- Card and Bank ---------- */
  const bankOps = r.ops.filter((o) => o.bank !== 0);
  const bHead = 4;
  const bFirst = bHead + 1;
  const bLast = Math.max(bFirst, bFirst + bankOps.length - 1);
  const bankRows: XCell[][] = [
    ...titled(name.bank, v),
    heads([t('fin.col.date'), t('fin.col.time'), t('fin.col.type'), t('fin.col.what'), t('fin.col.method'), t('fin.col.in'), t('fin.col.out'), t('fin.col.who'), t('fin.col.advance'), t('fin.col.order')]),
  ];
  for (const o of bankOps) {
    const x = v.ops.get(o.key)!;
    bankRows.push([day(o.date), cell(o.time ?? ''), cell(x.type), cell(x.what, S.wrap), cell(x.method), o.bank > 0 ? money(o.bank, S.moneyIn) : cell(''), o.bank < 0 ? money(-o.bank, S.moneyOut) : cell(''), cell(x.who), cell(x.advances), cell(x.order)]);
  }
  if (!bankOps.length) bankRows.push([cell(t('fin.sum.nothing'), S.grey)]);
  bankRows.push([], [cell(t('fin.xl.total'), S.totalLabel), cell(''), cell(''), cell(''), cell(''), f(`SUBTOTAL(9,F${bFirst}:F${bLast})`, fils(r.summary.bank.inFils), S.total), f(`SUBTOTAL(9,G${bFirst}:G${bLast})`, fils(r.summary.bank.outFils), S.total)]);
  const bankSheet: XSheet = { name: name.bank, rows: bankRows, cols: [11, 7, 20, 34, 13, 13, 13, 20, 17, 9], freeze: bHead, filter: `A${bHead}:J${bLast}`, heights: { [bHead]: 30 }, tab: '3949AB' };

  /* ---------- Credit and Debt ---------- */
  const cr = r.credit;
  const cHead = 4;
  const cFirst = cHead + 1;
  const cLast = Math.max(cFirst, cFirst + cr.creditors.length - 1);
  const creditRows: XCell[][] = [...titled(name.credit, v, t('fin.sum.credit')), heads([t('fin.col.creditor'), t('fin.col.taken'), t('fin.col.repaid'), t('fin.col.left')])];
  for (const c of cr.creditors) creditRows.push([cell(c.name || '—'), money(c.takenFils, { ...S.money, color: ORANGE }), money(c.repaidFils, S.moneyOut), money(c.leftFils, { ...S.money, bold: true })]);
  if (!cr.creditors.length) creditRows.push([cell(t('fin.doc.noCredit'), S.grey)]);
  creditRows.push([cell(t('fin.xl.total'), S.totalLabel), f(`SUM(B${cFirst}:B${cLast})`, fils(cr.creditors.reduce((s, c) => s + c.takenFils, 0)), S.total), f(`SUM(C${cFirst}:C${cLast})`, fils(cr.creditors.reduce((s, c) => s + c.repaidFils, 0)), S.total), f(`SUM(D${cFirst}:D${cLast})`, fils(cr.outstandingFils), S.total)]);
  const creditTotalRow = creditRows.length;
  creditRows.push([], [cell(t('fin.doc.s5'), S.section)]);
  const coHead = creditRows.length + 1;
  creditRows.push(heads([t('fin.col.date'), t('fin.col.creditor'), t('fin.col.what'), t('fin.col.taken'), t('fin.col.repaid'), t('fin.col.paidBy'), t('fin.col.order')]));
  for (const o of cr.ops) {
    const x = v.ops.get(o.key);
    const creditor = r.credit.creditors.find((c) => c.ops.includes(o))?.name ?? x?.who ?? '';
    creditRows.push([day(o.date), cell(creditor), cell(x?.what ?? '', S.wrap), o.type === 'credit_purchase' ? money(o.amountFils, { ...S.money, color: ORANGE }) : cell(''), o.type === 'credit_repayment' ? money(o.amountFils, S.moneyOut) : cell(''), cell(o.type === 'credit_purchase' ? '' : t(`fin.holder.${o.holder}`)), cell(x?.order ?? '')]);
  }
  const creditSheet: XSheet = { name: name.credit, rows: creditRows, cols: [20, 14, 34, 14, 14, 14, 9], freeze: cHead, heights: { [cHead]: 30, [coHead]: 30 }, tab: 'E69138', conditional: [{ range: `D${cFirst}:D${cLast}`, rules: [{ when: 'greaterThan', value: '0', style: { color: ORANGE, bold: true } }] }] };

  /* ---------- Reconciliation ---------- */
  const rcHead = 4;
  const rcFirst = rcHead + 1;
  const rcLast = Math.max(rcFirst, rcFirst + r.counts.length - 1);
  const recRows: XCell[][] = [
    ...titled(name.reconciliation, v),
    heads([t('fin.col.date'), t('fin.col.time'), t('fin.col.expected'), t('fin.col.actual'), t('fin.col.difference'), t('fin.col.status'), t('fin.col.explanation'), t('fin.col.later')]),
  ];
  r.counts.forEach((c, i) => {
    const n = rcFirst + i;
    recRows.push([day(c.op.date), cell(c.op.time ?? ''), money(c.expectedFils), money(c.actualFils), f(`ROUND(D${n}-C${n},2)`, fils(c.diffFils), S.signed), cell(t(`fin.status.${c.status}`)), cell(c.why ?? '', S.wrap), cell(c.later || '')]);
  });
  if (!r.counts.length) recRows.push([cell(t('fin.doc.noCounts'), S.grey)]);
  const unexplainedRow = recRows.length + 2;
  recRows.push(
    [],
    [
      cell(t('fin.sum.unreconciled'), S.totalLabel),
      cell(''),
      cell(''),
      cell(''),
      f(`SUMPRODUCT((F${rcFirst}:F${rcLast}="${t('fin.status.explain')}")*ABS(E${rcFirst}:E${rcLast}))`, fils(r.summary.unexplainedFils), S.total),
    ],
    // The end of the period: what the records say should be there, the count after the last operation, its difference.
    [cell(t('fin.sum.expected'), S.label), cell(''), money(r.summary.expectedFils, S.big)],
    [cell(t('fin.sum.actual'), S.label), cell(''), r.summary.finalCount ? money(r.summary.finalCount.actualFils, S.big) : cell(t('fin.status.not_counted'), S.grey)],
    [cell(t('fin.sum.diff'), S.label), cell(''), r.summary.finalCount ? money(r.summary.finalCount.diffFils, { ...S.big, fmt: MONEY_SIGNED }) : cell('')],
    [cell(t('fin.sum.remaining'), S.label), cell(''), money(r.summary.closingFils, S.big), cell(r.summary.finalCount ? t('fin.sum.countedAt', { date: dmy(r.summary.finalCount.op.date) }) : t('fin.ui.notCountedSince'), S.grey)],
  );
  if (r.summary.negative.length) {
    recRows.push([], [cell(t('fin.doc.negativeTitle'), { ...S.section, color: RED })]);
    for (const n of r.summary.negative) recRows.push([day(n.date), cell(''), money(n.lowFils, { ...S.money, color: RED, bold: true })]);
  }
  recRows.push([], [cell(t('fin.doc.changes'), S.section)], [cell(t('fin.doc.changesNote'), S.grey)]);
  if (!v.changes.length) recRows.push([cell(t('fin.doc.noChanges'), S.grey)]);
  else {
    recRows.push(heads([t('fin.col.date'), t('fin.col.time'), t('fin.col.record'), t('fin.col.change'), t('fin.col.notes')]));
    for (const c of v.changes) recRows.push([cell(c.day), cell(c.time), cell(c.record, S.wrap), cell(c.act, c.tone === 'bad' ? { ...S.grey, color: RED, bold: true } : S.grey), cell(c.detail, S.wrap)]);
  }
  const recSheet: XSheet = {
    name: name.reconciliation,
    rows: recRows,
    cols: [11, 7, 13, 13, 13, 20, 36, 14],
    freeze: rcHead,
    heights: { [rcHead]: 30 },
    tab: ORANGE,
    conditional: [
      { range: `E${rcFirst}:E${rcLast}`, rules: [{ when: 'lessThan', value: '0', style: { color: RED, bold: true } }, { when: 'greaterThan', value: '0', style: { color: ORANGE, bold: true } }] },
      words(`F${rcFirst}:F${rcLast}`, `F${rcFirst}`, typeStatus),
      { range: `E${unexplainedRow}`, rules: [{ when: 'greaterThan', value: '0', style: { color: ORANGE, bold: true, fill: ORANGE_FILL } }] },
    ],
  };

  /* ---------- Overview ---------- */
  const D = sheetRef(name.daily);
  const ADV = sheetRef(name.advances);
  const CR = sheetRef(name.credit);
  const RC = sheetRef(name.reconciliation);
  const ALL = sheetRef(name.all);
  const s = r.summary;
  const ov: XCell[][] = [
    [cell(v.title, S.title)],
    [cell([v.garage, v.periodLine, v.made].filter(Boolean).join(' · '), S.sub)],
    [cell(s.fullyReconciled ? t('fin.status.fully') : t('fin.status.notFully'), { bold: true, color: s.fullyReconciled ? GREEN : ORANGE })],
    [],
    [cell(t('fin.xl.mainFigures'), S.section)],
  ];
  // Each figure on its row (the row kept, the equation below points to them).
  const at: Record<string, number> = {};
  const figure = (key: string, label: string, formula: string, value: number, style: XStyle, note = '') => {
    ov.push([cell(label, S.label), f(formula, fils(value), style), cell(note, S.grey)]);
    at[key] = ov.length;
  };
  const tot = (c: string) => `${D}!${c}${totalRow}`;
  figure('open', t('fin.sum.opening'), tot('B'), s.openingFils, S.big);
  figure('owner', t('fin.sum.ownerFunds'), `${tot('C')}+${fils(s.ownerBankFils)}`, s.ownerCashFils + s.ownerBankFils, { ...S.big, color: GREEN }, t('fin.sum.cashBank', { cash: aed(s.ownerCashFils, v.lang).replace(/ AED$/, ''), bank: aed(s.ownerBankFils, v.lang).replace(/ AED$/, '') }));
  figure('customers', t('fin.sum.customerCash'), tot('D'), s.customerCashFils, { ...S.big, color: GREEN });
  figure('other', t('fin.sum.otherCash'), tot('E'), s.otherCashFils, { ...S.big, color: GREEN });
  figure('spent', t('fin.sum.spent'), `ROUND(${tot('O')}-${tot('J')}-${tot('L')},2)`, s.spentFils, { ...S.big, color: RED });
  figure('returned', t('fin.sum.returned'), tot('J'), s.returnedFils, { ...S.big, color: BLUE });
  // Moved to the bank — not spending, not the owner's: its own row, only when there was any.
  if (s.toBankFils) figure('bank', t('fin.line.transfer_out'), tot('L'), s.toBankFils, { ...S.big, color: BLUE });
  figure('adjust', t('fin.sum.adjust'), tot('M'), s.adjustFils, { ...S.big, fmt: MONEY_SIGNED, color: s.adjustFils ? ORANGE : INK });
  figure('count', t('fin.line.count'), tot('R'), s.countDiffFils, { ...S.big, fmt: MONEY_SIGNED, color: s.countDiffFils < 0 ? RED : s.countDiffFils ? ORANGE : INK });
  figure('left', t('fin.sum.remaining'), tot('P'), s.closingFils, { ...S.big, color: s.closingFils < 0 ? RED : NAVY }, s.finalCount ? t('fin.sum.countedAt', { date: dmy(s.finalCount.op.date) }) : t('fin.sum.bookFigure'));
  figure('credit', t('fin.sum.credit'), `${CR}!D${creditTotalRow}`, s.outstandingCreditFils, { ...S.big, color: s.outstandingCreditFils ? ORANGE : INK });
  figure('unrec', t('fin.sum.unreconciled'), `${RC}!E${unexplainedRow}`, s.unexplainedFils, { ...S.big, color: s.unexplainedFils ? ORANGE : INK }, s.lastCount ? '' : t('fin.status.not_counted'));
  const eqRow = ov.length + 1;
  // Opening + the owner's cash + customers + other − spent − handed back − to the bank ± corrections = remaining (the owner's bank money is not cash).
  const B = (k: string) => `B${at[k]}`;
  ov.push([cell(t('fin.ui.equation'), S.grey), f(`IF(ROUND(${B('open')}+${tot('C')}+${B('customers')}+${B('other')}-${B('spent')}-${B('returned')}${at.bank ? `-${B('bank')}` : ''}+${B('adjust')}+${B('count')}-${B('left')},2)=0,"OK","CHECK")`, 'OK', { bold: true, color: GREEN })]);
  ov.push([], [cell(t('fin.xl.story'), S.section)]);
  const storyRows: number[] = [];
  for (const line of v.story) {
    ov.push([cell(line, { ...S.wrap })]);
    storyRows.push(ov.length);
  }
  // Owner money and its advances in short.
  ov.push([], [cell(t('fin.doc.s2'), S.section)]);
  ov.push(heads([t('fin.col.advance'), t('fin.col.amount'), t('fin.col.spent'), t('fin.col.returned'), t('fin.col.balance'), t('fin.col.status')]));
  advs.forEach((a, i) => {
    const n = advFirst + i;
    ov.push([cell(a.no), f(`${ADV}!H${n}`, fils(a.amountFils)), f(`${ADV}!I${n}`, fils(a.spentFils)), f(`${ADV}!J${n}`, fils(a.returnedFils)), f(`${ADV}!K${n}`, fils(a.balanceFils), { ...S.money, bold: true }), cell(t(`fin.status.${a.status}`))]);
  });
  if (!advs.length) ov.push([cell(t('fin.doc.noAdvances'), S.grey)]);
  // The original classification: the old sheet's totals by way, counted from «All Transactions».
  ov.push([], [cell(t('fin.doc.legacy'), S.section)], [cell(t('fin.xl.legacyNote'), S.grey)]);
  ov.push(heads([t('fin.xl.way'), t('fin.col.in'), t('fin.col.out'), t('fin.col.count')]));
  const ways: MoneyWay[] = ['cash', 'card', 'transfer', 'cheque', 'owner', 'credit'];
  const allA = `${ALL}!$A$${allFirst}:$A$${allLast}`;
  const allB = `${ALL}!$B$${allFirst}:$B$${allLast}`;
  const allC = `${ALL}!$C$${allFirst}:$C$${allLast}`;
  const allD = `${ALL}!$D$${allFirst}:$D$${allLast}`;
  for (const w of ways) {
    const tt = legacyTotals.ways[w];
    ov.push([
      cell(PAYMENT[w]),
      f(`SUMIFS(${allC},${allB},"Income",${allD},"${PAYMENT[w]}")`, fils(tt.inFils), S.moneyIn),
      f(`SUMIFS(${allC},${allB},"Expense",${allD},"${PAYMENT[w]}")`, fils(tt.outFils), S.moneyOut),
      f(`COUNTIFS(${allD},"${PAYMENT[w]}")`, tt.count, { color: INK }),
    ]);
  }
  ov.push([cell(t('fin.xl.total'), S.totalLabel), cell(''), cell(''), f(`COUNT(${allA})`, legacy.length, { bold: true, top: LINE })]);
  // The charts' tables.
  ov.push([]);
  ov.push([cell(t('fin.doc.waterfall'), S.section)]);
  const wfHead = ov.length + 1;
  ov.push(heads(['', 'base', t('fin.col.in'), t('fin.col.out'), t('fin.xl.total')]));
  const steps: { label: string; kind: 'total' | 'up' | 'down'; fils: number }[] = [
    { label: t('fin.sum.opening'), kind: 'total', fils: s.openingFils },
    { label: t('fin.sum.ownerFunds'), kind: 'up', fils: s.ownerCashFils },
    { label: t('fin.sum.customerCash'), kind: 'up', fils: s.customerCashFils },
    { label: t('fin.sum.otherCash'), kind: 'up', fils: s.otherCashFils },
    { label: t('fin.sum.spent'), kind: 'down', fils: s.spentFils },
    { label: t('fin.sum.returned'), kind: 'down', fils: s.returnedFils },
    ...(s.toBankFils ? [{ label: t('fin.line.transfer_out'), kind: 'down' as const, fils: s.toBankFils }] : []),
    { label: t('fin.sum.adjust'), kind: s.adjustFils < 0 ? 'down' : 'up', fils: Math.abs(s.adjustFils) },
    ...(s.countDiffFils ? [{ label: t('fin.line.count'), kind: s.countDiffFils < 0 ? ('down' as const) : ('up' as const), fils: Math.abs(s.countDiffFils) }] : []),
    { label: t('fin.sum.remaining'), kind: 'total', fils: s.closingFils },
  ];
  let level = 0;
  const wf = steps.map((st) => {
    let base = 0;
    if (st.kind === 'total') level = st.fils;
    else if (st.kind === 'up') {
      base = level;
      level += st.fils;
    } else {
      level -= st.fils;
      base = level;
    }
    return { ...st, base };
  });
  const wfFirst = wfHead + 1;
  for (const st of wf) ov.push([cell(st.label), money(st.base, S.grey), money(st.kind === 'up' ? st.fils : 0, S.moneyIn), money(st.kind === 'down' ? st.fils : 0, S.moneyOut), money(st.kind === 'total' ? st.fils : 0)]);
  const wfLast = wfFirst + wf.length - 1;
  const wfOk = wf.every((st) => st.base >= 0) && s.closingFils >= 0 && s.openingFils >= 0;
  ov.push([]);
  ov.push([cell(t('fin.doc.balanceChart'), S.section)]);
  const balHead = ov.length + 1;
  ov.push(heads([t('fin.col.date'), t('fin.col.closing')]));
  const balFirst = balHead + 1;
  const dayRefs: { date: string; row: number; fils: number }[] = [];
  let rowNo = dFirst;
  for (const row of r.flow.rows) {
    if (row.kind === 'day') dayRefs.push({ date: row.day.date, row: rowNo, fils: row.day.closingFils });
    else dayRefs.push({ date: row.to, row: rowNo, fils: row.balanceFils });
    rowNo++;
  }
  // The day as words (dd/mm): a chart's categories read dates as numbers.
  // The cash each day ended with — after its count (Closing + Difference).
  for (const d of dayRefs) ov.push([cell(dmy(d.date)), f(`ROUND(${D}!P${d.row}+N(${D}!R${d.row}),2)`, fils(d.fils))]);
  const balLast = balFirst + Math.max(0, dayRefs.length - 1);
  ov.push([]);
  ov.push([cell(t('fin.doc.byCategory'), S.section)]);
  const catHead = ov.length + 1;
  ov.push(heads([t('fin.col.category'), t('fin.col.spent'), t('fin.col.count')]));
  const catFirst = catHead + 1;
  const catName = (id: string) => {
    const c = v.data.lookups.expenseCats.get(id);
    return c ? (v.lang === 'ru' ? c.nameRu : c.nameEn) || c.nameEn : t('fin.line.workshop');
  };
  for (const c of r.spend) ov.push([cell(catName(c.id)), money(c.fils, S.moneyOut), cell(c.count, { color: INK })]);
  const catLast = catFirst + Math.max(0, r.spend.length - 1);
  const ovName = sheetRef(name.overview);
  const charts: XChart[] = [];
  if (wfOk) {
    charts.push({
      type: 'column',
      stacked: true,
      title: t('fin.doc.waterfall'),
      cats: { ref: `${ovName}!$A$${wfFirst}:$A$${wfLast}`, values: wf.map((w) => w.label) },
      values: { ref: `${ovName}!$B$${wfFirst}:$B$${wfLast}`, values: wf.map((w) => fils(w.base)), name: 'base', hidden: true },
      color: 'FFFFFF',
      more: [
        { ref: `${ovName}!$C$${wfFirst}:$C$${wfLast}`, values: wf.map((w) => (w.kind === 'up' ? fils(w.fils) : 0)), name: t('fin.col.in'), color: BAR_IN },
        { ref: `${ovName}!$D$${wfFirst}:$D$${wfLast}`, values: wf.map((w) => (w.kind === 'down' ? fils(w.fils) : 0)), name: t('fin.col.out'), color: BAR_OUT },
        { ref: `${ovName}!$E$${wfFirst}:$E$${wfLast}`, values: wf.map((w) => (w.kind === 'total' ? fils(w.fils) : 0)), name: t('fin.xl.total'), color: BAR_TOTAL },
      ],
      noLabels: true,
      from: [7, 4],
      to: [15, 22],
    });
  }
  if (dayRefs.length > 1) {
    charts.push({
      type: 'line',
      title: t('fin.doc.balanceChart'),
      cats: { ref: `${ovName}!$A$${balFirst}:$A$${balLast}`, values: dayRefs.map((d) => dmy(d.date).slice(0, 5)) },
      values: { ref: `${ovName}!$B$${balFirst}:$B$${balLast}`, values: dayRefs.map((d) => fils(d.fils)), name: t('fin.col.closing') },
      color: BAR_TOTAL,
      from: [7, 23],
      to: [15, 40],
    });
  }
  if (r.spend.length) {
    charts.push({
      type: 'bar',
      title: t('fin.doc.byCategory'),
      cats: { ref: `${ovName}!$A$${catFirst}:$A$${catLast}`, values: r.spend.map((c) => catName(c.id)) },
      values: { ref: `${ovName}!$B$${catFirst}:$B$${catLast}`, values: r.spend.map((c) => fils(c.fils)), name: t('fin.col.spent') },
      color: BAR_OUT,
      fmt: '#,##0',
      from: [7, 41],
      to: [15, 41 + Math.max(10, r.spend.length * 2)],
    });
  }
  const overview: XSheet = {
    name: name.overview,
    rows: ov,
    cols: [34, 16, 16, 16, 16, 18, 4],
    heights: Object.fromEntries(storyRows.map((n, i) => [n, 14 * Math.max(1, Math.ceil(v.story[i].length / 95))])),
    merges: storyRows.map((n) => `A${n}:F${n}`),
    charts,
    tab: NAVY,
    conditional: [{ range: `B${eqRow}`, rules: [{ when: 'equal', value: '"CHECK"', style: { color: RED, bold: true, fill: RED_FILL } }] }],
  };

  return buildWorkbook([overview, advSheet, dailySheet, expSheet, ownerSheet, bankSheet, creditSheet, recSheet, allSheet], { title: v.title, author: v.garage });
}

function receiptWord(v: ReportViewModel, r: 'yes' | 'no' | 'na' | 'signed' | 'unsigned'): string {
  const t = v.t;
  return r === 'yes' ? t('fin.status.receipt') : r === 'no' ? t('fin.status.noReceipt') : r === 'signed' ? t('fin.status.signed') : r === 'unsigned' ? t('fin.status.notSigned') : '';
}

const describeOutside = (o: FinOp) => o.entry?.expenseNote || o.entry?.note || o.entry?.vendor || '';


/** The workbook as a file. */
export function financeExcelFile(input: FinanceBookInput): File {
  const bytes = financeWorkbook(input);
  return new File([bytes.slice()], reportFileName(input.v, 'xlsx'), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

