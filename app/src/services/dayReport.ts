import { db } from '../db/db';
import { dubaiDate, formatDate, formatDateTime, monthWord, nowIso, shiftDay } from '../domain/dates';
import { DAY_WAYS, dayReport, type DayAttention, type DayEntry, type DayJob, type DayReport } from '../domain/dayReport';
import { incomeCategoryName } from '../domain/incomeCategories';
import { noteBesides, type LedgerEntry } from '../domain/ledger';
import { formatAed } from '../domain/money';
import { formatPlate } from '../domain/plates';
import type { Customer, ExpenseCategory, IncomeCategory, Lang, Order, Settings, Vehicle } from '../domain/types';
import { waAutoOf } from '../domain/waAuto';
import { tFor } from '../i18n';
import type { DayJobRow, DayLineRow, DayNote, DayRow, DayTable, DayView, DayWayRow, Tone } from '../pdf/dayReport';
import { loadCompanyDebts, loadDebtors } from './debts';
import type { PdfFile } from './documents';
import { loadIncomeCategories } from './incomeCategories';
import { loadLedger } from './ledger';
import { proofIndex } from './proofs';
import { getSettings } from './settings';

/*
 * The day's money for the owner (v1.90): its numbers (domain/dayReport.ts — from the money book, the day's report, the jobs) read
 * from the device, said in the owner's language (the boss's of «WhatsApp → Автоматизация», picked again in the sheet), drawn as a
 * PDF (pdf/dayReport.tsx) with a short message for WhatsApp. Made when asked — the sheet in «Деньги», and the evening's summary to
 * the boss (services/dailySummary.ts) — never kept: a PDF made again later has what the books have then.
 */

export interface DayData {
  r: DayReport;
  settings: Settings;
  orders: Map<string, Order>;
  vehicles: Map<string, Vehicle>;
  customers: Map<string, Customer>;
  cats: ExpenseCategory[];
  incomeCats: IncomeCategory[];
}

/** The owner's language: the boss's (its reports), else the app's. */
export const ownerLangOf = (settings: Pick<Settings, 'waAuto'>, appLang: Lang): Lang => waAutoOf(settings.waAuto).boss.lang ?? appLang;

const HERE_NOT = new Set(['closed', 'cancelled', 'booked', 'delivered']);

export async function loadDay(day = dubaiDate()): Promise<DayData> {
  const [settings, book, orders, invoices, items, expenses, payments, incomes, closings, debts, movements, creditPayments, cats, incomeCats, moves, vehicles, customers, debtors, credits] = await Promise.all([
    getSettings(),
    loadLedger(),
    db.orders.toArray(),
    db.invoices.toArray(),
    db.items.toArray(),
    db.expenses.toArray(),
    db.payments.toArray(),
    db.incomes.toArray(),
    db.cashClosings.toArray(),
    db.debts.toArray(),
    db.cashMovements.toArray(),
    db.creditPayments.toArray(),
    db.expenseCategories.toArray(),
    loadIncomeCategories(),
    db.stockMoves.toArray(),
    db.vehicles.toArray(),
    db.customers.toArray(),
    loadDebtors(),
    loadCompanyDebts(),
  ]);
  // When each line of the book was typed: its time on the day, and an earlier day's line typed on this one.
  const typedAt = new Map<string, string>();
  for (const p of payments) typedAt.set(`payment ${p.id}`, p.typedAt ?? p.receivedAt);
  for (const i of incomes) typedAt.set(`income ${i.id}`, i.createdAt);
  for (const e of expenses) typedAt.set(`expense ${e.id}`, e.createdAt);
  for (const c of creditPayments) typedAt.set(`credit ${c.id}`, c.paidAt);
  for (const m of movements) typedAt.set(`movement ${m.id}`, m.at);
  for (const c of closings) typedAt.set(`closing ${c.id}`, c.closedAt);
  // Only the lines the report shows are looked at for their photos and signatures.
  const shown = book.entries.filter((e) => e.date === day || (e.date < day && dubaiDate(typedAt.get(`${e.source} ${e.id}`) ?? e.date) === day));
  const ids = shown.map((e) => e.id);
  const [photos, signatures] = await Promise.all([proofIndex(ids), ids.length ? db.media.where('ownerId').anyOf(ids).toArray() : []]);
  const signed = new Set(signatures.filter((m) => m.slot === 'signature').map((m) => m.ownerId));
  for (const e of shown) if (e.salary?.signed) signed.add(e.id);
  const r = dayReport({
    day,
    entries: book.entries,
    cashStartFils: book.cashStartFils,
    closings,
    orders,
    invoices,
    items,
    payments,
    incomes,
    expenses: expenses.filter((e) => !e.voidedAt),
    debts,
    typedAt,
    photos: new Set(photos.keys()),
    signed,
    partsCategoryId: cats.find((c) => c.code === 'parts')?.id,
    stockExpenseIds: moves.flatMap((m) => (m.expenseId ? [m.expenseId] : [])),
    owed: { customersFils: debtors.reduce((s, d) => s + d.totalFils, 0), customers: debtors.length, weFils: credits.reduce((s, c) => s + c.leftFils, 0), we: credits.length },
    hereNow: orders.filter((o) => !o.archivedAt && !HERE_NOT.has(o.stage)).length,
  });
  return {
    r,
    settings,
    orders: new Map(orders.map((o) => [o.id, o])),
    vehicles: new Map(vehicles.map((v) => [v.id, v])),
    customers: new Map(customers.map((c) => [c.id, c])),
    cats,
    incomeCats,
  };
}

/** «1,240.00» — the same in both languages (DESIGN.md). */
const money = (fils: number) => formatAed(fils, 'en', false);
const signedMoney = (fils: number) => (fils < 0 ? `−${money(-fils)}` : money(fils));
/** Zero is just 0.00 — no sign before it. */
const plus = (fils: number) => (fils ? `+ ${money(fils)}` : money(0));
const minus = (fils: number) => (fils ? `− ${money(fils)}` : money(0));

/** The words of the day for one language: what a line of the book is called, whose it is, how it was paid. */
function wordsFor(d: DayData, lang: Lang) {
  const t = tFor(lang);
  const w = (k: string, o?: Record<string, unknown>) => t(`dayReport.pdf.${k}`, o);
  const car = (v?: Vehicle) => (v ? [v.make, v.model].filter(Boolean).join(' ') : '');
  const plate = (v?: Vehicle) => (v ? formatPlate(v.plate, lang) : '');
  const person = (c?: Customer) => (c ? (c.type === 'company' && c.companyName) || c.name || t('customer.noName') : '');
  const label = (e: LedgerEntry): string => {
    if (e.salary) {
      const kind = t(`salary.kind.${e.salary.kind}`);
      return e.salary.month === e.date.slice(0, 7) ? kind : `${kind} ${t('salary.forMonth', { month: monthWord(e.salary.month, lang) })}`;
    }
    if (e.source === 'payment') return t(e.category === 'refund' ? 'cashReason.refund' : e.category === 'prepayment' ? 'cashReason.prepayment' : 'ledger.cat.order');
    if (e.source === 'income') {
      const c = d.incomeCats.find((x) => x.code === e.category);
      return c ? incomeCategoryName(c, lang) : t(`income.category.${e.category}`, { defaultValue: t('income.category.other') });
    }
    if (e.source === 'credit') return t('cashReason.credit_payment');
    if (e.source === 'closing') return t('ledger.cat.closing');
    if (e.source === 'movement') return t(`cashReason.${e.category}`);
    const c = d.cats.find((x) => x.id === e.category);
    return c ? (lang === 'ru' ? c.nameRu : c.nameEn) : t('ledger.out');
  };
  const way = (e: LedgerEntry) => (e.method === 'outside' ? w(e.kind === 'in' ? 'way.outsideIn' : 'way.outsideOut') : w(`way.${e.method ?? 'cash'}`));
  /** «№401 · Toyota Camry · Dubai A 12345 · Ahmed». */
  const jobWho = (orderId?: string, vehicleId?: string, customerId?: string) => {
    const o = orderId ? d.orders.get(orderId) : undefined;
    const v = d.vehicles.get(vehicleId ?? o?.vehicleId ?? '');
    const c = d.customers.get(customerId ?? o?.customerId ?? '');
    return [o ? `№${o.number}` : '', car(v), plate(v), person(c)].filter(Boolean).join(' · ');
  };
  return { t, w, car, plate, person, label, way, jobWho };
}

type Words = ReturnType<typeof wordsFor>;

/** The receipt's positions, short: «PADS × 2 · DISC · OIL FILTER (+3)». */
function positions(e: LedgerEntry): string {
  const lines = e.lines ?? [];
  if (!lines.length) return '';
  const head = lines.slice(0, 4).map((l) => (l.qty > 1 ? `${l.name} × ${l.qty}` : l.name));
  return head.join(' · ') + (lines.length > 4 ? ` (+${lines.length - 4})` : '');
}

function inRow(x: DayEntry, d: DayData, k: Words): DayLineRow {
  const e = x.e;
  const notes: string[] = [];
  if (x.job) {
    if (x.job.invoiceNo) notes.push(k.w(x.job.dueFils > 0 ? 'jobLeft' : 'jobPaid', { no: x.job.invoiceNo, total: money(x.job.invoiceFils ?? 0), paid: money(x.job.paidFils), due: money(x.job.dueFils) }));
    else notes.push(k.w('noInvoice', { paid: money(x.job.paidFils) }));
  }
  if (x.spread?.length || x.historyFils) {
    const parts = (x.spread ?? []).map((s) => {
      const o = d.orders.get(s.orderId);
      const v = d.vehicles.get(o?.vehicleId ?? '');
      return [o ? `№${o.number}` : '', k.car(v), money(s.fils)].filter(Boolean).join(' ');
    });
    if (x.historyFils) parts.push(k.w('history', { sum: money(x.historyFils) }));
    notes.push(k.w('spread', { list: parts.join('; ') }));
  }
  const note = noteBesides(e);
  if (note) notes.push(note);
  return { time: x.time, title: k.label(e), who: k.jobWho(e.orderId, e.vehicleId, e.customerId) || undefined, notes, way: k.way(e), value: money(e.amountFils), tone: 'in' };
}

function outRow(x: DayEntry, k: Words, tone: Tone = 'out'): DayLineRow {
  const e = x.e;
  // Whose: the employee or the seller, the one owed; then the job, its car and customer.
  const to = e.owedTo ? k.w('owedTo', { name: e.owedTo }) : e.vendor ?? '';
  const who = [to, k.jobWho(e.orderId, e.vehicleId, e.customerId)].filter(Boolean).join(' · ');
  const notes: string[] = [];
  const pos = positions(e);
  if (pos) notes.push(pos);
  const note = e.source === 'expense' ? e.expenseNote : noteBesides(e);
  if (note && note !== e.vendor) notes.push(note);
  if (e.purse === 'credit' && e.leftFils !== undefined && e.leftFils !== e.amountFils) notes.push(k.w('creditLeft', { sum: money(e.leftFils) }));
  // The proof the owner looks for: an employee's signature for his money, a receipt's photo for the rest.
  const proof: DayLineRow['proof'] = e.salary
    ? x.signed
      ? { text: k.w('signed'), tone: 'good' }
      : { text: k.w('unsigned'), tone: e.method === 'cash' ? 'bad' : 'warn' }
    : e.source === 'expense' || e.source === 'credit'
      ? x.photo
        ? { text: k.w('photo'), tone: 'good' }
        : { text: k.w('noPhoto'), tone: 'warn' }
      : x.photo
        ? { text: k.w('photo'), tone: 'good' }
        : undefined;
  return { time: x.time, title: k.label(e), who: who || undefined, notes, way: e.purse === 'credit' ? k.w('way.credit') : k.way(e), value: money(e.amountFils), tone, proof };
}

function table(list: DayEntry[], key: 'insTitle' | 'outsTitle' | 'creditsTitle', empty: 'noIns' | 'noOuts' | '', rows: (x: DayEntry) => DayLineRow, tone: Tone, k: Words): DayTable {
  const total = list.reduce((s, x) => s + x.e.amountFils, 0);
  return { title: k.w(key), count: k.w('n', { count: list.length }), total: money(total), totalTone: tone, rows: list.map(rows), empty: empty ? k.w(empty) : '' };
}

function note(a: DayAttention, k: Words): DayNote {
  const sum = money(Math.abs(a.fils));
  switch (a.kind) {
    case 'cashMinus':
      return { text: k.w('a.cashMinus', { sum: signedMoney(a.fils) }), tone: 'bad' };
    case 'short':
    case 'over':
      return { text: [k.w(`a.${a.kind}`, { sum }), a.comment ? k.w('a.why', { text: a.comment }) : ''].filter(Boolean).join(' · '), tone: a.kind === 'short' ? 'bad' : 'warn' };
    case 'notClosed':
      return { text: k.w('a.notClosed', { sum: signedMoney(a.fils) }), tone: 'warn' };
    case 'refund':
    case 'owner':
    case 'credit':
    case 'loose':
      return { text: k.w(`a.${a.kind}`, { sum }), tone: a.kind === 'loose' ? 'warn' : 'info' };
    default:
      return { text: k.w(`a.${a.kind}`, { count: a.n, sum }), tone: a.kind === 'unsigned' || a.kind === 'waived' ? 'bad' : a.kind === 'noPhoto' ? 'warn' : 'info' };
  }
}

function jobRow(j: DayJob, d: DayData, k: Words): DayJobRow {
  const o = j.order;
  const v = d.vehicles.get(o.vehicleId);
  const title = [`№${o.number}`, k.car(v)].filter(Boolean).join(' · ');
  const paper = j.invoice ?? j.issued.find((i) => i.type !== 'credit_note');
  const sub: string[] = [];
  if (j.discountFils) sub.push(k.w('discount', { sum: money(j.discountFils) }));
  for (const cn of j.issued.filter((i) => i.type === 'credit_note')) sub.push(k.w('creditNote', { no: cn.number }));
  if (j.writtenOffFils) sub.push(k.w('writtenOff', { sum: money(j.writtenOffFils) }));
  const status = j.how === 'debt' && j.debtDue ? k.w('how.debtTill', { day: formatDate(j.debtDue).slice(0, 5) }) : k.w(`how.${j.how}`);
  const statusTone: Tone = j.how === 'paid' ? 'good' : j.how === 'debt' ? 'credit' : j.how === 'waived' ? 'bad' : j.how === 'waiting' ? 'warn' : 'dim';
  return {
    title,
    sub: [k.plate(v), k.person(d.customers.get(o.customerId))].filter(Boolean).join(' · '),
    tag: k.w(j.left ? 'gone' : 'here'),
    invoice: paper?.number ?? '—',
    invoiceSub: sub,
    total: j.invoice ? money(j.totalFils) : '—',
    paid: money(j.paidFils),
    paidSub: j.paidTodayFils > 0 && j.paidTodayFils !== j.paidFils ? k.w('paidToday', { sum: money(j.paidTodayFils) }) : undefined,
    due: money(j.dueFils),
    dueTone: j.dueFils > 0 && j.how !== 'waived' && j.how !== 'owner' ? 'credit' : 'dim',
    status,
    statusTone,
    profit: signedMoney(j.profit.profit),
    profitTone: j.noCost ? 'dim' : j.profit.profit >= 0 ? 'good' : 'bad',
    profitSub: j.noCost ? k.w('noCost') : undefined,
  };
}

/** The PDF's every word and figure, in one language. */
export function dayView(d: DayData, lang: Lang, made = nowIso()): DayView {
  const k = wordsFor(d, lang);
  const { r } = d;
  const { w } = k;
  const ways = (by: Record<string, number>, kind: 'in' | 'out') =>
    DAY_WAYS.filter((x) => by[x]).map((x) => `${w(x === 'outside' ? (kind === 'in' ? 'way.outsideIn' : 'way.outsideOut') : `way.${x}`)} ${money(by[x])}`);
  const closing = r.cash.closing;
  const time = (iso: string) => formatDateTime(iso).slice(11);
  const cashSub = closing ? [w('closedAt', { time: time(closing.closedAt) })] : [w('notClosed')];
  if (closing && r.cash.diffFils < 0) cashSub.push(k.t('dayReport.msg.short', { sum: money(-r.cash.diffFils) }));
  if (closing && r.cash.diffFils > 0) cashSub.push(k.t('dayReport.msg.over', { sum: money(r.cash.diffFils) }));

  const cashRows: DayRow[] = [
    { label: w('start'), value: money(r.cash.start) },
    { label: w('cashIn'), value: plus(r.cash.inFils), tone: r.cash.inFils ? 'in' : 'dim' },
    { label: w('cashOut'), value: minus(r.cash.outFils - r.cash.handedFils), tone: r.cash.outFils - r.cash.handedFils ? 'out' : 'dim' },
  ];
  if (r.cash.handedFils) cashRows.push({ label: w('handed'), value: minus(r.cash.handedFils), tone: 'out' });
  if (r.cash.closings) cashRows.push({ label: w('diff'), value: r.cash.diffFils ? (r.cash.diffFils < 0 ? minus(-r.cash.diffFils) : plus(r.cash.diffFils)) : money(0), tone: r.cash.diffFils < 0 ? 'bad' : r.cash.diffFils > 0 ? 'warn' : 'dim' });
  cashRows.push({ label: w('end'), value: signedMoney(r.cash.end), strong: true, rule: true, tone: r.cash.end < 0 ? 'bad' : 'ink' });

  const wayRows: DayWayRow[] = [];
  const pair = (inF: number, outF: number) => ({ in: inF ? money(inF) : '—', out: outF ? money(outF) : '—' });
  for (const x of ['card', 'transfer', 'cheque'] as const) if (r.money.in[x] || r.money.out[x]) wayRows.push({ label: w(x), ...pair(r.money.in[x], r.money.out[x]) });
  if (r.money.in.outside || r.money.out.outside) wayRows.push({ label: w('outside'), sub: w('outsideSub'), ...pair(r.money.in.outside, r.money.out.outside) });
  if (r.money.creditFils) wayRows.push({ label: w('credit'), in: '—', out: money(r.money.creditFils), outTone: 'credit' });

  const jobsWithInvoice = r.jobs.filter((j) => j.invoice);
  const jobsProfit = r.jobs.reduce((s, j) => s + j.profit.profit, 0);
  const report = r.report;
  const catName = (id: string) => {
    const c = d.cats.find((x) => x.id === id);
    return c ? (lang === 'ru' ? c.nameRu : c.nameEn) : '';
  };
  const byCat = report.expensesByCategory
    .slice(0, 4)
    .map((c) => `${catName(c.categoryId)} ${money(c.gross)}`)
    .join(' · ');
  const resultRows: DayRow[] = [{ label: w('revenue'), value: money(report.revenueGross), sub: report.revenueGross ? w('revenueParts', { labor: money(report.laborGross), parts: money(report.partsGross), other: money(report.otherGross) }) : undefined }];
  if (report.otherIncome) resultRows.push({ label: w('otherIncome'), value: plus(report.otherIncome), tone: 'in' });
  if (report.writtenOffGross) resultRows.push({ label: w('writtenOffRow'), value: minus(report.writtenOffGross), tone: 'out' });
  resultRows.push({ label: w('partsCost'), value: minus(report.partsCostGross), tone: report.partsCostGross ? 'out' : 'dim' });
  resultRows.push({ label: w('expenses'), value: minus(report.expensesGross), tone: report.expensesGross ? 'out' : 'dim', sub: byCat || undefined });
  resultRows.push({ label: w('profitRow'), value: signedMoney(report.grossProfit), strong: true, rule: true, tone: report.grossProfit >= 0 ? 'good' : 'bad' });

  const b = r.debts;
  const debtRows: DayRow[] = [
    { label: w('owedUs'), value: money(b.customersFils), sub: b.customers ? w('clients', { count: b.customers }) : undefined, strong: true },
    { label: w('newDebt'), value: b.newFils ? plus(b.newFils) : money(0), tone: b.newFils ? 'credit' : 'dim' },
    { label: w('debtPaid'), value: b.paidFils ? minus(b.paidFils) : money(0), tone: b.paidFils ? 'in' : 'dim' },
    { label: w('weOwe'), value: money(b.weFils), sub: b.we ? w('credits', { count: b.we }) : undefined, strong: true, rule: true },
    { label: w('taken'), value: b.takenFils ? plus(b.takenFils) : money(0), tone: b.takenFils ? 'credit' : 'dim' },
    { label: w('paidOff'), value: b.paidOffFils ? minus(b.paidOffFils) : money(0), tone: b.paidOffFils ? 'out' : 'dim' },
  ];

  const weekday = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { weekday: 'long', timeZone: 'Asia/Dubai' }).format(new Date(`${r.day}T12:00:00+04:00`));
  const notes = r.attention.map((a) => note(a, k));
  return {
    garage: d.settings.name,
    logo: d.settings.logoDataUrl,
    title: w('title'),
    weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    date: formatDate(r.day),
    made: w('made', { at: formatDateTime(made) }),
    kpis: [
      { label: w('in'), value: money(r.money.inFils), tone: r.money.inFils ? 'in' : 'dim', sub: r.money.inFils ? ways(r.money.in, 'in') : [w('noMoney')] },
      { label: w('out'), value: money(r.money.outFils), tone: r.money.outFils ? 'out' : 'dim', sub: r.money.outFils ? ways(r.money.out, 'out') : [w('noMoney')] },
      { label: w('cashEnd'), value: signedMoney(r.cash.end), tone: r.cash.end < 0 ? 'bad' : 'ink', sub: cashSub },
      { label: w('profit'), value: signedMoney(report.grossProfit), tone: report.grossProfit >= 0 ? 'good' : 'bad', sub: [w('profitSub')] },
    ],
    cars: w('cars', { in: r.cars.in, out: r.cars.out, here: r.cars.here }),
    attentionTitle: w('attention'),
    notes,
    allGood: !notes.length && closing ? w('allGood') : undefined,
    cash: {
      title: w('cashTitle'),
      rows: cashRows,
      note: closing ? (r.cash.closings > 1 ? w('countedTimes', { n: r.cash.closings, time: time(closing.closedAt), sum: money(closing.actualFils) }) : w('counted', { time: time(closing.closedAt), sum: money(closing.actualFils) })) : w('notCounted'),
      noteTone: closing ? (r.cash.diffFils ? 'dim' : 'good') : 'warn',
    },
    ways: { title: w('waysTitle'), head: [w('wayIn'), w('wayOut')], rows: wayRows, empty: w('noWays') },
    ins: table(r.ins, 'insTitle', 'noIns', (x) => inRow(x, d, k), 'in', k),
    outs: table(r.outs, 'outsTitle', 'noOuts', (x) => outRow(x, k), 'out', k),
    credits: r.credits.length ? table(r.credits, 'creditsTitle', '', (x) => outRow(x, k, 'credit'), 'credit', k) : undefined,
    jobs: {
      title: w('jobsTitle'),
      count: String(r.jobs.length),
      rows: r.jobs.map((j) => jobRow(j, d, k)),
      totals:
        r.jobs.length > 1
          ? {
              label: w('total'),
              total: money(jobsWithInvoice.reduce((s, j) => s + j.totalFils, 0)),
              paid: money(r.jobs.reduce((s, j) => s + j.paidFils, 0)),
              due: money(r.jobs.reduce((s, j) => s + j.dueFils, 0)),
              profit: signedMoney(jobsProfit),
              profitTone: jobsProfit >= 0 ? 'good' : 'bad',
            }
          : undefined,
      empty: w('noJobs'),
    },
    result: { title: w('resultTitle'), sub: w('resultSub'), rows: resultRows },
    debts: { title: w('debtsTitle'), rows: debtRows },
    late: r.late.length
      ? {
          title: w('lateTitle'),
          sub: w('lateSub'),
          rows: r.late.map((x) => {
            const row = x.e.kind === 'in' ? inRow(x, d, k) : outRow(x, k);
            return { ...row, time: formatDate(x.e.date).slice(0, 5), value: x.e.kind === 'in' ? plus(x.e.amountFils) : minus(x.e.amountFils), tone: x.e.kind === 'in' ? 'in' : 'out' };
          }),
        }
      : undefined,
    cols: {
      time: w('col.time'),
      what: w('col.what'),
      inWhat: w('col.inWhat'),
      outWhat: w('col.outWhat'),
      way: w('col.way'),
      sum: w('col.sum'),
      proof: w('col.proof'),
      job: w('col.job'),
      invoice: w('col.invoice'),
      paid: w('col.paid'),
      due: w('col.due'),
      status: w('col.status'),
      profit: w('col.profit'),
      day: w('col.day'),
    },
    footer: w('footer'),
    page: w('page', { p: '{{p}}', n: '{{n}}' }),
  };
}

/** The message with the PDF: the figures the owner reads first, what not to miss, «the rest — in the PDF». */
export function dayText(d: DayData, lang: Lang): string {
  const t = tFor(lang);
  const m = (k: string, o?: Record<string, unknown>) => t(`dayReport.msg.${k}`, o);
  const { r } = d;
  const k = wordsFor(d, lang);
  const ways = DAY_WAYS.filter((x) => r.money.in[x]).map((x) => `${k.w(x === 'outside' ? 'way.outsideIn' : `way.${x}`).toLowerCase()} ${money(r.money.in[x])}`);
  const box = r.cash.closing ? [m('closed'), r.cash.diffFils < 0 ? m('short', { sum: money(-r.cash.diffFils) }) : r.cash.diffFils > 0 ? m('over', { sum: money(r.cash.diffFils) }) : ''].filter(Boolean).join(', ') : m('notClosed');
  const lines = [
    m('title', { date: formatDate(r.day) }),
    `${m('in', { sum: money(r.money.inFils) })}${ways.length > 1 ? ` (${ways.join(' · ')})` : ways.length ? ` (${ways[0]})` : ''}`,
    m('out', { sum: money(r.money.outFils) }),
    `${m('cash', { sum: signedMoney(r.cash.end) })} — ${box}`,
    m('profit', { sum: signedMoney(r.report.grossProfit) }),
    m('cars', { in: r.cars.in, out: r.cars.out }),
  ];
  if (r.debts.customersFils) lines.push(m('owed', { sum: money(r.debts.customersFils) }));
  // What not to miss — the first three (the PDF has all).
  const notes = r.attention.slice(0, 3).map((a) => `⚠️ ${note(a, k).text}`);
  return [...lines, ...(notes.length ? ['', ...notes] : []), '', m('more')].join('\n');
}

/** The day's PDF and its message, in the language asked (the owner's — `ownerLangOf`). */
export async function dayReportFile(day: string, lang: Lang, data?: DayData): Promise<{ pdf: PdfFile; text: string; data: DayData }> {
  const d = data ?? (await loadDay(day));
  const { renderDayReport } = await import('../pdf/dayReport');
  const blob = await renderDayReport(dayView(d, lang));
  const name = `${tFor(lang)('dayReport.pdf.file')} ${formatDate(day).replace(/\//g, '-')}.pdf`;
  return { pdf: { blob, filename: name }, text: dayText(d, lang), data: d };
}

/** The day the sheet opens on: today — and yesterday's until noon when today has nothing yet (the morning after a late close). */
export async function dayToReport(now = nowIso()): Promise<string> {
  const today = dubaiDate(now);
  const hour = Number(new Date(now).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', hour12: false }));
  if (hour >= 12) return today;
  // (Payments by when they were received: from the start of the day in Dubai.)
  const [p, i, e] = await Promise.all([db.payments.where('receivedAt').aboveOrEqual(new Date(`${today}T00:00:00+04:00`).toISOString()).count(), db.incomes.where('date').equals(today).count(), db.expenses.where('date').equals(today).count()]);
  return p + i + e ? today : shiftDay(today, -1);
}
