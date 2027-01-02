import type { TFunction } from 'i18next';
import { dubaiDate, dubaiTime, formatDateTime, monthWord } from '../domain/dates';
import { isAdvance, type FinOp } from '../domain/finance';
import { expenseSplit, needsReceipt, OWNER_FACTS, type Advance, type CountRow, type Fact, type FinanceReport, type Period } from '../domain/financeReport';
import { formatAed } from '../domain/money';
import { formatPlate } from '../domain/plates';
import type { Lang, MoneyLogRow } from '../domain/types';
import { tFor } from '../i18n';
import { changesFor, type FinanceData } from './finance';
import { expenseCatName } from '../domain/expenseCats';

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
  who: string;
  supplier: string;
  /** On credit (v1.111, №127): the shop and whom it is owed to — «Bought from Al Noor Auto · owed to Ahmed»; one and the same — «owed to …». */
  sides: string;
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
export function opView(o: FinOp, n: number, data: FinanceData, r: FinanceReport, lang: DocLang): OpView {
  const t = tFor(lang);
  const e = o.entry;
  const order = o.orderId ? data.lookups.orders.get(o.orderId) : undefined;
  const car = o.vehicleId ? data.lookups.vehicles.get(o.vehicleId) : order ? data.lookups.vehicles.get(order.vehicleId) : undefined;
  const cat = o.categoryId ? data.lookups.expenseCats.get(o.categoryId) : undefined;
  const incomeCat = o.source === 'income' && e ? data.lookups.incomeCats.get(e.category) : undefined;
  const catName = cat ? expenseCatName(cat, lang) : incomeCat ? (lang === 'ru' ? incomeCat.nameRu : incomeCat.nameEn) || incomeCat.nameEn : '';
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
    what = [t(e?.voucher ? 'voucher.paid' : 'fin.type.credit_repayment'), o.counterparty, e?.voucher ? e.note : e?.expenseNote].filter(Boolean).join(' — ');
  } else {
    what = e?.expenseNote || e?.note || e?.vendor || catName || kindWord(t, o);
  }
  if (o.kind === 'in' && order && !what.includes(`#${order.number}`) && o.type !== 'owner_cash_advance') what = `#${order.number} ${what}`.trim();
  // v1.97: how it was paid, in plain words — the cash box, a card, the owner himself, on credit. The owner's advances (ADV-…,
  // «Funding source», «not linked») are gone from the words: no one linked payments to them, and «0 % used» on money long spent
  // only raised questions (the manager's note #85).
  const known = o.method !== 'not_recorded' && o.method !== 'none';
  const source =
    o.kind === 'in'
      ? ''
      : o.holder === 'owner'
        ? t('fin.paid.owner')
        : o.holder === 'none'
          ? t('fin.paid.credit')
          : o.holder === 'bank'
            ? known
              ? t('fin.paid.bank', { method: t(`fin.method.${o.method}`).toLowerCase() })
              : t('fin.paid.bankAny')
            : t('fin.paid.cash_box');
  const flags: string[] = [];
  if (o.proposal) flags.push(`${t('fin.status.proposed')}: ${t(`fin.type.${o.proposal.type}`)}`);
  if (needsReceipt(o) && !o.receipt) flags.push(t('fin.status.noReceipt'));
  if (!o.time && !o.count && o.source !== 'owner_took') flags.push(t('fin.status.timeUnknown'));
  return {
    op: o,
    n,
    what: what.trim(),
    type: kindWord(t, o),
    // A method nobody recorded is not said («Method: Not recorded» read as something missing).
    // (v1.168: the owner said himself how he was paid)
    method: o.method === 'not_recorded' ? (e?.ownerWay ? t(`fin.method.${e.ownerWay}`) : '') : t(`fin.method.${o.method}`),
    holder: t(`fin.holder.${o.holder}`),
    source,
    who: o.counterparty ?? '',
    // (the seller only: whom a credit is owed to is `who` — named as the shop, he read as the one it was bought from, №127)
    supplier: o.kind !== 'out' ? '' : o.type === 'credit_purchase' && e?.vendor ? (e.shop ?? o.counterparty ?? e.vendor) : e?.vendor || '',
    sides: o.type === 'credit_purchase' && o.counterparty ? [e?.shop ? t('fin.doc.boughtFrom', { name: e.shop }) : '', t('fin.doc.owedTo', { name: o.counterparty })].filter(Boolean).join(' · ') : '',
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
  title: string;
  periodLine: string;
  made: string;
  garage: string;
  /** The summary as the owner reads it — the money only (`OWNER_FACTS`). */
  story: string[];
  /** What waits for the manager before he sends (a type, a receipt, a reason, the book cash below zero) — his screen only. */
  checks: string[];
  /** The changes of the period's records, in words (services/finance.ts `changesFor`) — the manager's screen; not in the owner's files (v1.97). */
  changes: ChangeView[];
}

export function reportView(data: FinanceData, r: FinanceReport, lang: DocLang, now = new Date().toISOString()): ReportViewModel {
  const t = tFor(lang);
  const ops = new Map<string, OpView>();
  r.ops.forEach((o, i) => ops.set(o.key, opView(o, i + 1, data, r, lang)));
  const single = r.period.from === r.period.to;
  return {
    lang,
    t,
    r,
    data,
    ops,
    title: r.advance ? `${t('fin.doc.title')} · ${r.advance.no}` : single ? t('fin.doc.dayTitle') : t('fin.doc.title'),
    periodLine: single ? t('fin.doc.dayLine', { date: dmy(r.period.from) }) : t('fin.doc.periodLine', { from: dmy(r.period.from), to: dmy(r.period.to) }),
    made: t('fin.doc.made', { at: formatDateTime(now) }),
    garage: (data.settings.name || '').trim(),
    story: storyOf(r.summary.facts.filter((f) => OWNER_FACTS.has(f.k)), lang),
    checks: storyOf(r.summary.facts.filter((f) => !OWNER_FACTS.has(f.k) && f.k !== 'reconciled' && f.k !== 'notReconciled'), lang),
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
// v1.97 (note #85): the advances are gone from the words — a link of money to one (`funds`, `advance`) is not said either.
const HIDDEN = new Set(['supplierId', 'owedSupplierId', 'expenseId', 'funds', 'advance']);
const shownKeys = (c: MoneyLogRow) => [...new Set([...Object.keys(c.was ?? {}), ...Object.keys(c.now ?? {})])].filter((k) => !HIDDEN.has(k));
/** A word on a record that only linked it to an advance — nothing left to say. */
const said = (c: MoneyLogRow) => c.table !== 'moneyTags' || shownKeys(c).length > 0;

function changeViews(data: FinanceData, r: FinanceReport, lang: DocLang, ops: Map<string, OpView>): ChangeView[] {
  return changesFor(data.log, r.period, new Set(r.ops.map((o) => o.key))).filter(said).map(changeMaker(data, lang, ops));
}

/** Every change of one money record and of the word on it (its type), oldest first — the operation's sheet. */
export function recordChanges(data: FinanceData, op: FinOp, x: OpView, lang: DocLang): ChangeView[] {
  const id = op.entry?.id;
  const rows = data.log.filter((c) => c.recId === op.key || (!!id && c.recId === id)).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  return rows.filter(said).map(changeMaker(data, lang, new Map([[op.key, x]])));
}

/** One change of the log in words. */
function changeMaker(data: FinanceData, lang: DocLang, ops: Map<string, OpView>): (c: MoneyLogRow) => ChangeView {
  const t = tFor(lang);
  const L = data.lookups;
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
        return c ? expenseCatName(c, lang) : '—';
      }
      case 'category': {
        const c = L.incomeCats.get(String(x));
        return c ? expenseCatName(c, lang) : String(x);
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
    // The one owed is one word, a person (`lenderId`) or a supplier (`owedName`): «creditor: AHMAD → Omar Khan», not «→ —».
    const keys = [...new Set(shownKeys(c).map((k) => (k === 'lenderId' ? 'owedName' : k)))];
    // (neither named — the shop itself is owed)
    const val = (x: MoneyLogRow['was'], k: string): unknown => (k === 'owedName' ? ((x?.lenderId ? L.lenders.get(String(x.lenderId))?.name : undefined) ?? x?.owedName ?? x?.vendor ?? t('owed.seller')) : x?.[k]);
    let detail: string;
    // (the shop put right on an old credit moves the payer to his own place: owed to him as before — nothing to say)
    if (c.act === 'edit') detail = keys.filter((k) => k !== 'owedName' || val(c.was, k) !== val(c.now, k)).map((k) => `${field(k)}: ${show(c.table, k, val(c.was, k))} → ${show(c.table, k, val(c.now, k))}`).join('; ');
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
        // The reason of a difference is said with it: «short 5.00 — reason: change given wrong».
        const why = f.diffFils && f.why?.trim() ? t('fin.fact.reason', { why: f.why.trim() }) : '';
        out.push(t('fin.fact.counted', { when: countWhen(f), diff: why ? `${diff} — ${why}` : diff }) + (f.later ? ` ${t('fin.fact.countedLater', { count: f.later })}` : ''));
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
    // v1.97: the difference says its reason at once (the owner's first question about a difference: «why?»).
    `${t('fin.wa.diff')}: ${final ? `${signed(final.diffFils, lang)} AED${final.diffFils && final.why?.trim() ? ` — ${t('fin.fact.reason', { why: final.why.trim() })}` : ''}` : t('fin.wa.notCounted')}`,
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

/* ---------------- The cash in one word, the count's reason, who paid (v1.97) ---------------- */

const plain = (f: number) => aed(f, 'en').replace(/ AED$/, '');

/** The report's word on the cash, on top of the PDF: matches, short, over, not counted — with the amount. */
export function cashStatus(v: Pick<ReportViewModel, 't' | 'r'>): { text: string; tone: 'good' | 'bad' | 'warn' | 'dim' } {
  const { t, r } = v;
  const c = r.summary.finalCount ?? r.summary.lastCount;
  if (!c) return { text: t('fin.status.cashNotCounted'), tone: 'dim' };
  const d = r.summary.countDiffFils;
  if (!d) return { text: t('fin.status.cashOk'), tone: 'good' };
  return d < 0 ? { text: t('fin.status.cashShort', { amount: plain(-d) }), tone: 'bad' } : { text: t('fin.status.cashOver', { amount: plain(d) }), tone: 'warn' };
}

/** The reason of the period's count difference, when one count found it and said why: «reason: change given wrong». */
export function countReason(v: Pick<ReportViewModel, 't' | 'r'>): string {
  const withDiff = v.r.counts.filter((c) => c.diffFils);
  const why = withDiff.length === 1 ? withDiff[0].why?.trim() : undefined;
  return why ? v.t('fin.fact.reason', { why }) : '';
}

/** «Paid: from the cash box 680.00 · by the owner himself 500.00 · bought on credit 900.00 (400.00 of it already repaid).» */
export function splitWords(v: Pick<ReportViewModel, 't'>, s: ReturnType<typeof expenseSplit>): string | undefined {
  const t = v.t;
  const parts = [
    s.boxFils ? t('fin.doc.split.box', { amount: plain(s.boxFils) }) : '',
    s.bankFils ? t('fin.doc.split.bank', { amount: plain(s.bankFils) }) : '',
    s.ownerFils ? t('fin.doc.split.owner', { amount: plain(s.ownerFils) }) : '',
    s.creditFils ? t('fin.doc.split.credit', { amount: plain(s.creditFils) }) + (s.repaidFils ? ` (${t('fin.doc.split.repaid', { amount: plain(s.repaidFils) })})` : '') : '',
  ].filter(Boolean);
  return parts.length > 1 || s.repaidFils ? t('fin.doc.split.paid', { list: parts.join(' · ') }) : undefined;
}

