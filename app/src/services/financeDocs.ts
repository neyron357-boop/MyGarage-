import type { TFunction } from 'i18next';
import { dubaiDate, dubaiTime, formatDateTime, monthWord } from '../domain/dates';
import { advanceNumbers, isAdvance, mayBeAdvance, type FinOp } from '../domain/finance';
import { needsReceipt, unlinkedFils, type Advance, type CountRow, type Fact, type FinanceReport, type Period } from '../domain/financeReport';
import { formatAed } from '../domain/money';
import { formatPlate } from '../domain/plates';
import type { Lang, MoneyLogRow } from '../domain/types';
import { tFor } from '../i18n';
import { changesFor, type FinanceData } from './finance';

/*
 * The Money Tracker's words (v1.96): what each operation is called in the owner's report, the summary in sentences made only
 * of the report's facts, and the WhatsApp text. English by default, Russian when asked — the documents' language, not the
 * screen's. One place for the PDF (pdf/finance.tsx), the workbook (domain/financeBook.ts) and the screens.
 */

export type DocLang = Lang;

export const aed = (fils: number, lang: DocLang = 'en') => formatAed(fils, lang);
/** A signed sum: «+1,240.00», «−650.00». */
export const signed = (fils: number, lang: DocLang = 'en') => `${fils < 0 ? '−' : fils > 0 ? '+' : ''}${formatAed(Math.abs(fils), lang, false)}`;
export const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
/** «17 December 2026», «17 декабря 2026». */
export const dayLongDoc = (d: string, lang: DocLang) =>
  new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)).replace(/\s*г\.$/, '');

export interface OpView {
  op: FinOp;
  /** Its number in the report (the documents point to receipts by it). */
  n: number;
  what: string;
  type: string;
  method: string;
  holder: string;
  source: string;
  advances: string;
  who: string;
  supplier: string;
  category: string;
  order: string;
  vehicle: string;
  plate: string;
  /** Cash after it — only an operation of the cash box. */
  afterFils?: number;
  receipt: 'yes' | 'no' | 'na' | 'signed' | 'unsigned';
  /** What waits for a person, in words. */
  flags: string[];
}

/** What an operation is, in words — a day count is a count (its difference sets the cash), not a correction typed in. */
const kindWord = (t: TFunction, o: FinOp) => (o.count ? t('fin.doc.countOp') : t(`fin.type.${o.type}`));

/** The words of one operation. */
export function opView(o: FinOp, n: number, data: FinanceData, r: FinanceReport, lang: DocLang, advanceNo: Map<string, string>): OpView {
  const t = tFor(lang);
  const e = o.entry;
  const order = o.orderId ? data.lookups.orders.get(o.orderId) : undefined;
  const car = o.vehicleId ? data.lookups.vehicles.get(o.vehicleId) : order ? data.lookups.vehicles.get(order.vehicleId) : undefined;
  const cat = o.categoryId ? data.lookups.expenseCats.get(o.categoryId) : undefined;
  const incomeCat = o.source === 'income' && e ? data.lookups.incomeCats.get(e.category) : undefined;
  const catName = cat ? (lang === 'ru' ? cat.nameRu : cat.nameEn) || cat.nameEn : incomeCat ? (lang === 'ru' ? incomeCat.nameRu : incomeCat.nameEn) || incomeCat.nameEn : '';
  const lines = e?.lines ?? [];
  const tag = data.tags.get(o.key);
  let what = '';
  if (e?.salary) {
    const s = e.salary;
    const kind = t(`salary.kind.${s.kind}`);
    what = [s.month === o.date.slice(0, 7) ? kind : `${kind} ${t('salary.forMonth', { month: monthWord(s.month, lang) })}`, o.counterparty].filter(Boolean).join(' — ');
  } else if (o.source === 'closing') {
    const c = o.count!;
    what = t('fin.doc.countLine', { actual: aed(c.actualFils, lang), expected: aed(c.expectedFils, lang) });
  } else if (o.source === 'owner_took') {
    what = t('fin.type.owner_direct_collection');
  } else if (isAdvance(o) || o.proposal?.type === 'owner_cash_advance' || o.proposal?.type === 'owner_bank_advance') {
    what = tag?.advance?.purpose || e?.note || catName || kindWord(t, o);
  } else if (lines.length) {
    what = lines[0].name + (lines.length > 1 ? ` ${t('fin.doc.more', { n: lines.length - 1 })}` : '');
  } else if (o.source === 'income' && e?.category === 'debt') {
    what = [t('fin.type.customer_payment'), o.counterparty].filter(Boolean).join(' — ');
  } else if (o.source === 'credit') {
    what = [t('fin.type.credit_repayment'), o.counterparty, e?.expenseNote].filter(Boolean).join(' — ');
  } else {
    what = e?.expenseNote || e?.note || e?.vendor || catName || kindWord(t, o);
  }
  if (o.kind === 'in' && order && !what.includes(`#${order.number}`) && o.type !== 'owner_cash_advance') what = `#${order.number} ${what}`.trim();
  const fundsWords = o.funds.map((f) => advanceNo.get(f.adv)).filter(Boolean) as string[];
  const rest = unlinkedFils(o);
  const source =
    o.kind === 'in'
      ? ''
      : o.holder === 'owner'
        ? t('fin.source.owner')
        : o.holder === 'none'
          ? t('fin.source.credit')
          : fundsWords.length
            ? [fundsWords.length > 1 ? t('fin.source.advances', { list: fundsWords.join(', ') }) : t('fin.source.advance', { no: fundsWords[0] }), rest > 0 ? t('fin.source.rest', { amount: aed(rest, lang) }) : ''].filter(Boolean).join(' ')
            : o.holder === 'bank'
              ? t('fin.source.unallocatedBank')
              : t('fin.source.unallocated');
  const flags: string[] = [];
  if (o.proposal) flags.push(`${t('fin.status.proposed')}: ${t(`fin.type.${o.proposal.type}`)}`);
  if (needsReceipt(o) && !o.receipt) flags.push(t('fin.status.noReceipt'));
  if (!o.time && !o.count && o.source !== 'owner_took') flags.push(t('fin.status.timeUnknown'));
  return {
    op: o,
    n,
    what: what.trim(),
    type: kindWord(t, o),
    method: t(`fin.method.${o.method}`),
    holder: t(`fin.holder.${o.holder}`),
    source,
    advances: [...(isAdvance(o) ? [advanceNo.get(o.key) ?? ''] : []), ...fundsWords].filter(Boolean).join(', '),
    who: o.counterparty ?? '',
    supplier: o.kind === 'out' ? e?.vendor || e?.owedTo || '' : '',
    category: catName,
    order: order ? `#${order.number}` : '',
    vehicle: car ? [car.make, car.model].filter(Boolean).join(' ') : '',
    plate: car ? formatPlate(car.plate, lang) : '',
    afterFils: o.holder === 'cash_box' ? r.after.get(o.key) : undefined,
    receipt: e?.salary ? (e.salary.signed ? 'signed' : 'unsigned') : needsReceipt(o) ? (o.receipt ? 'yes' : 'no') : o.receipt ? 'yes' : 'na',
    flags,
  };
}

export interface ReportViewModel {
  lang: DocLang;
  t: TFunction;
  r: FinanceReport;
  data: FinanceData;
  /** Every operation of the period with its words, by key. */
  ops: Map<string, OpView>;
  advanceNo: Map<string, string>;
  title: string;
  periodLine: string;
  made: string;
  garage: string;
  story: string[];
  /** The changes the owner sees with the period, in words (services/finance.ts `changesFor`). */
  changes: ChangeView[];
}

export function reportView(data: FinanceData, r: FinanceReport, lang: DocLang, now = new Date().toISOString()): ReportViewModel {
  const t = tFor(lang);
  // The report's advances: those of the period and every older one an operation of the period is linked to.
  const advanceNo = new Map(r.advances.map((a) => [a.key, a.no]));
  const ops = new Map<string, OpView>();
  r.ops.forEach((o, i) => ops.set(o.key, opView(o, i + 1, data, r, lang, advanceNo)));
  const single = r.period.from === r.period.to;
  return {
    lang,
    t,
    r,
    data,
    ops,
    advanceNo,
    title: r.advance ? `${t('fin.doc.title')} · ${r.advance.no}` : single ? t('fin.doc.dayTitle') : t('fin.doc.title'),
    periodLine: single ? t('fin.doc.dayLine', { date: dmy(r.period.from) }) : t('fin.doc.periodLine', { from: dmy(r.period.from), to: dmy(r.period.to) }),
    made: t('fin.doc.made', { at: formatDateTime(now) }),
    garage: (data.settings.name || '').trim(),
    story: storyOf(r.summary.facts, lang),
    changes: changeViews(data, r, lang, ops),
  };
}

/* ---------------- The change log in words ---------------- */

/** One change of a money record, as the owner reads it. */
export interface ChangeView {
  row: MoneyLogRow;
  /** When it was changed, in Dubai: «16/03/2027» and «12:00». */
  day: string;
  time: string;
  /** What record: «Expense · Brake pads · 520.00 AED». */
  record: string;
  act: string;
  tone: 'bad' | 'warn' | 'dim';
  /** What changed: «amount: 500.00 AED → 520.00 AED; date: 14/03/2027 → 15/03/2027». */
  detail: string;
}

const TABLE_SOURCE: Record<string, string> = { payments: 'payment', incomes: 'income', expenses: 'expense', creditPayments: 'credit', cashMovements: 'movement', cashClosings: 'closing' };
const PAYMENT_KIND: Record<string, string> = { payment: 'customer_payment', prepayment: 'customer_deposit', refund: 'customer_refund' };
/** Ids that mean nothing to a reader — the record's words say it already. */
const HIDDEN = new Set(['lenderId', 'supplierId', 'expenseId']);

function changeViews(data: FinanceData, r: FinanceReport, lang: DocLang, ops: Map<string, OpView>): ChangeView[] {
  return changesFor(data.log, r.period, new Set(r.ops.map((o) => o.key))).map(changeMaker(data, lang, ops));
}

/** Every change of one money record and of the word on it (its type, its advances), oldest first — the operation's sheet. */
export function recordChanges(data: FinanceData, op: FinOp, x: OpView, lang: DocLang): ChangeView[] {
  const id = op.entry?.id;
  const rows = data.log.filter((c) => c.recId === op.key || (!!id && c.recId === id)).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  return rows.map(changeMaker(data, lang, new Map([[op.key, x]])));
}

/** One change of the log in words. */
function changeMaker(data: FinanceData, lang: DocLang, ops: Map<string, OpView>): (c: MoneyLogRow) => ChangeView {
  const t = tFor(lang);
  const L = data.lookups;
  const numbers = advanceNumbers(data.ops.filter((o) => isAdvance(o) || mayBeAdvance(o)));
  const all = new Map(data.ops.map((o) => [o.key, o]));
  const show = (table: string, f: string, x: unknown): string => {
    if (x === null || x === undefined || x === '') return '—';
    switch (f) {
      case 'amountFils':
      case 'vatFils':
      case 'actualFils':
      case 'expectedFils':
      case 'cashStartFils':
      case 'cardStartFils':
        return typeof x === 'number' ? aed(x, lang) : '—';
      case 'diffFils':
        return typeof x === 'number' ? `${signed(x, lang)} AED` : '—';
      case 'date':
        return typeof x === 'string' ? dmy(x) : '—';
      case 'receivedAt':
      case 'at':
      case 'voidedAt':
        return typeof x === 'string' ? `${dmy(dubaiDate(x))} ${dubaiTime(x)}` : '—';
      case 'method':
        return x === 'outside' ? t('fin.chg.outside') : x === 'credit' ? t('fin.chg.credit') : ['cash', 'card', 'transfer', 'cheque'].includes(String(x)) ? t(`fin.method.${x}`) : String(x);
      case 'categoryId': {
        const c = L.expenseCats.get(String(x));
        return c ? (lang === 'ru' ? c.nameRu : c.nameEn) || c.nameEn : '—';
      }
      case 'category': {
        const c = L.incomeCats.get(String(x));
        return c ? (lang === 'ru' ? c.nameRu : c.nameEn) || c.nameEn : String(x);
      }
      case 'orderId': {
        const o = L.orders.get(String(x));
        return o ? `#${o.number}` : '—';
      }
      case 'customerId':
        return L.customers.get(String(x))?.name || '—';
      case 'employeeId':
        return L.employees.get(String(x))?.name || '—';
      case 'type':
        return t(`fin.type.${x}`);
      case 'funds':
        return Array.isArray(x) && x.length ? x.map((f: { adv: string; fils: number }) => `${numbers.get(f.adv) ?? '?'} ${aed(f.fils, lang)}`).join(', ') : '—';
      case 'advance': {
        const a = x as { from?: string; to?: string; purpose?: string };
        return [a.purpose, a.from ? `${t('fin.col.from')}: ${a.from}` : '', a.to ? `${t('fin.col.to')}: ${a.to}` : ''].filter(Boolean).join(' · ') || '—';
      }
      case 'direction':
        return x === 'in' ? t('fin.chg.in') : x === 'out' ? t('fin.chg.out') : String(x);
      case 'kind':
        return table === 'payments' && PAYMENT_KIND[String(x)] ? t(`fin.type.${PAYMENT_KIND[String(x)]}`) : table === 'salaryPayments' ? t(`salary.kind.${x}`) : String(x);
      case 'month':
        return typeof x === 'string' ? monthWord(x, lang) : String(x);
      default:
        return typeof x === 'object' ? JSON.stringify(x) : String(x);
    }
  };
  const field = (f: string) => t(`fin.chg.field.${f}`);
  return (c) => {
    const key = c.table === 'moneyTags' ? c.recId : `${TABLE_SOURCE[c.table] ?? c.table}:${c.recId}`;
    const op = all.get(key);
    const said = (op ? ops.get(op.key)?.what : undefined) || [c.was?.note, c.was?.vendor, c.was?.comment, c.now?.note, c.now?.vendor, c.now?.comment].find((x) => typeof x === 'string' && x) || '';
    const amount = (c.now ?? c.was)?.amountFils ?? (c.table === 'moneyTags' ? op?.amountFils : undefined);
    const record = [t(`fin.chg.table.${c.table}`), said, typeof amount === 'number' ? aed(amount, lang) : ''].filter(Boolean).join(' · ');
    const keys = [...new Set([...Object.keys(c.was ?? {}), ...Object.keys(c.now ?? {})])].filter((k) => !HIDDEN.has(k));
    let detail: string;
    if (c.act === 'edit') detail = keys.map((k) => `${field(k)}: ${show(c.table, k, c.was?.[k])} → ${show(c.table, k, c.now?.[k])}`).join('; ');
    else if (c.act === 'delete') detail = ['date', 'receivedAt', 'at', 'method', 'note', 'vendor', 'comment'].filter((k) => c.was?.[k] !== undefined).map((k) => `${field(k)}: ${show(c.table, k, c.was?.[k])}`).join('; ');
    else if (c.table === 'moneyTags') detail = keys.map((k) => `${field(k)}: ${show(c.table, k, c.now?.[k])}`).join('; ');
    else {
      const own = c.now?.date ?? (typeof c.now?.receivedAt === 'string' ? dubaiDate(c.now.receivedAt) : typeof c.now?.at === 'string' ? dubaiDate(c.now.at) : undefined);
      detail = own ? t('fin.chg.addedFor', { date: dmy(String(own)) }) : '';
    }
    return {
      row: c,
      day: dmy(dubaiDate(c.at)),
      time: dubaiTime(c.at),
      record,
      act: c.act === 'delete' ? t('fin.chg.deleted') : c.act === 'edit' ? t('fin.chg.edited') : c.table === 'moneyTags' ? t('fin.chg.classified') : t('fin.chg.added'),
      tone: c.act === 'delete' ? 'bad' : c.table === 'moneyTags' && c.act === 'add' ? 'dim' : 'warn',
      detail,
    };
  };
}

const countWhen = (c: Pick<Fact & { k: 'counted' }, 'date' | 'time'>) => (c.time ? `${dmy(c.date)} ${c.time}` : dmy(c.date));

/** The summary in sentences — only the report's facts, nothing added. */
export function storyOf(facts: Fact[], lang: DocLang): string[] {
  const t = tFor(lang);
  const m = (f: number) => aed(f, lang);
  const out: string[] = [];
  for (const f of facts) {
    switch (f.k) {
      case 'start':
        out.push(t('fin.fact.start', { amount: m(f.openingFils) }));
        break;
      case 'owner':
        out.push(f.bankFils ? t('fin.fact.ownerBoth', { amount: m(f.cashFils + f.bankFils), cash: m(f.cashFils), bank: m(f.bankFils), count: f.count }) : t('fin.fact.ownerCash', { amount: m(f.cashFils), count: f.count }));
        break;
      case 'ownerUnconfirmed':
        out.push(t('fin.fact.ownerUnconfirmed', { amount: m(f.fils), count: f.count }));
        break;
      case 'customers':
        out.push(t('fin.fact.customers', { cash: m(f.cashFils), bank: m(f.bankFils) }));
        break;
      case 'otherIn':
        out.push(t('fin.fact.otherIn', { amount: m(f.fils) }));
        break;
      case 'spent':
        out.push(t('fin.fact.spent', { amount: m(f.fils), count: f.count }));
        break;
      case 'returned':
        out.push(t('fin.fact.returned', { amount: m(f.fils) }));
        break;
      case 'toBank':
        out.push(t('fin.fact.toBank', { amount: m(f.fils) }));
        break;
      case 'adjust':
        out.push(t('fin.fact.adjust', { amount: signed(f.fils, lang) }));
        break;
      case 'earlierCounts':
        out.push(t('fin.fact.earlierCounts', { amount: signed(f.fils, lang) }));
        break;
      case 'expected':
        out.push(t('fin.fact.expected', { amount: m(f.fils) }));
        break;
      case 'left':
        out.push(t('fin.fact.left', { amount: m(f.fils) }));
        break;
      case 'counted': {
        const diff = f.diffFils === 0 ? t('fin.fact.even') : f.diffFils < 0 ? t('fin.fact.short', { amount: m(-f.diffFils) }) : t('fin.fact.over', { amount: m(f.diffFils) });
        out.push(t('fin.fact.counted', { when: countWhen(f), diff }) + (f.later ? ` ${t('fin.fact.countedLater', { count: f.later })}` : ''));
        break;
      }
      case 'notCounted':
        out.push(t('fin.fact.notCounted'));
        break;
      case 'unexplained':
        out.push(t('fin.fact.unexplained', { amount: m(f.fils), count: f.count }));
        break;
      case 'negative':
        out.push(t('fin.fact.negative', { date: dmy(f.date), amount: signed(f.lowFils, lang) }));
        break;
      case 'noReceipt':
        out.push(t('fin.fact.noReceipt', { count: f.count, amount: m(f.fils) }));
        break;
      case 'unlinked':
        out.push(t('fin.fact.unlinked', { count: f.count, amount: m(f.fils) }));
        break;
      case 'credit':
        out.push(t('fin.fact.credit', { taken: m(f.takenFils), repaid: m(f.repaidFils), left: m(f.outstandingFils) }));
        break;
      case 'ownerDirect':
        out.push(t('fin.fact.ownerDirect', { in: m(f.collectedFils), out: m(f.paidFils) }));
        break;
      case 'proposals':
        out.push(t('fin.fact.proposals', { count: f.count }));
        break;
      case 'reconciled':
        out.push(t('fin.fact.reconciled'));
        break;
      case 'notReconciled':
        out.push(t('fin.fact.notReconciled', { why: f.why.map((w) => t(`fin.fact.why.${w}`)).join('; ') }));
        break;
    }
  }
  return out;
}

/** A count's words: «Cash shortage −0.50». */
export const countWords = (c: Pick<CountRow, 'status' | 'diffFils'>, lang: DocLang) => {
  const t = tFor(lang);
  return c.diffFils ? `${t(`fin.status.${c.status}`)} ${signed(c.diffFils, lang)}` : t(`fin.status.${c.status}`);
};

/** An advance's state in words. */
export const advanceState = (a: Advance, lang: DocLang) => tFor(lang)(`fin.status.${a.status}`);

/**
 * The quick text for WhatsApp, in the owner's form: the day (or the period), the cash from opening to closing, the count, and
 * each expense of the cash box — «• Description — 130.00 AED». Other receipts and corrections only when there were any.
 */
export function quickText(v: ReportViewModel): string {
  const { t, r, lang } = v;
  const s = r.summary;
  const m = (f: number) => aed(f, lang);
  const single = r.period.from === r.period.to;
  // «Closing cash» is what the records say should be in the box; «Actual» and «Difference» — the count after the last
  // operation (the owner's template: closing, actual, difference, each following from the lines above it).
  const final = s.finalCount;
  const lines = [
    single ? t('fin.wa.title') : t('fin.wa.titlePeriod'),
    single ? `${t('fin.wa.date')}: ${dayLongDoc(r.period.from, lang)}` : `${t('fin.wa.period')}: ${dayLongDoc(r.period.from, lang)} – ${dayLongDoc(r.period.to, lang)}`,
    '',
    `${t('fin.wa.opening')}: ${m(s.openingFils)}`,
    `${t('fin.wa.owner')}: ${m(s.ownerCashFils)}`,
    `${t('fin.wa.customers')}: ${m(s.customerCashFils)}`,
    ...(s.otherCashFils ? [`${t('fin.wa.other')}: ${m(s.otherCashFils)}`] : []),
    `${t('fin.wa.expenses')}: ${m(s.spentFils)}`,
    `${t('fin.wa.returned')}: ${m(s.returnedFils)}`,
    ...(s.toBankFils ? [`${t('fin.wa.toBank')}: ${m(s.toBankFils)}`] : []),
    ...(s.adjustFils ? [`${t('fin.wa.adjust')}: ${signed(s.adjustFils, lang)} AED`] : []),
    ...(s.earlierCountFils ? [`${t('fin.wa.earlier')}: ${signed(s.earlierCountFils, lang)} AED`] : []),
    `${t('fin.wa.closing')}: ${m(s.expectedFils)}`,
    `${t('fin.wa.actual')}: ${final ? m(final.actualFils) : t('fin.wa.notCounted')}`,
    `${t('fin.wa.diff')}: ${final ? `${signed(final.diffFils, lang)} AED` : t('fin.wa.notCounted')}`,
    '',
    `${t('fin.wa.details')}:`,
  ];
  const spent = r.flow.days.flatMap((d) => d.ops).filter((x) => x.op.cash < 0 && x.op.line !== 'returned' && x.op.line !== 'transfer_out' && x.op.line !== 'adjust' && x.op.line !== 'count');
  if (!spent.length) lines.push(`• ${t('fin.wa.none')}`);
  for (const x of spent) {
    const o = v.ops.get(x.op.key);
    const car = [o?.order, o?.vehicle].filter(Boolean).join(' ');
    lines.push(`• ${[o?.what || o?.type || '', car ? `(${car})` : ''].filter(Boolean).join(' ')} — ${m(-x.op.cash)}`);
  }
  return lines.join('\n');
}

/** The file name of a report: «Money report 2026-12-01 – 2026-12-17». */
export function reportFileName(v: Pick<ReportViewModel, 't' | 'r'>, ext: 'pdf' | 'xlsx'): string {
  const p: Period = v.r.period;
  const base = v.r.advance ? `${v.t('fin.doc.file')} ${v.r.advance.no}` : p.from === p.to ? `${v.t('fin.doc.file')} ${p.from}` : `${v.t('fin.doc.file')} ${p.from} – ${p.to}`;
  return `${base}.${ext}`;
}
