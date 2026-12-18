import { dubaiDate } from '../domain/dates';
import type { FinOp } from '../domain/finance';
import { expenseTotal, isExpenseOp, type Advance, type FinanceReport, type Period } from '../domain/financeReport';
import type { FinBar, FinLine, FinPdfView, FinTone } from '../pdf/finance';
import { aed, countWords, dmy, opView, quickText, reportFileName, reportView, signed, type DocLang, type OpView, type ReportViewModel } from './financeDocs';
import { financeExcelFile } from './financeExcel';
import { loadFinance, reportOf, type FinanceData } from './finance';
import { picturesOf } from './dayReport';
import type { SheetLookups } from './moneySheet';

/*
 * The owner's report files (v1.96): the PDF (pdf/finance.tsx) in the report's words, the workbook (services/financeExcel.ts) and
 * the WhatsApp text — of a day, a week, a month, any period or one advance; the same report under all three, so their figures
 * are the same. English unless Russian is asked.
 */

const plain = (f: number) => aed(f, 'en').replace(/ AED$/, '');
const toneOf = (o: FinOp): FinTone => (o.type === 'cash_returned_to_owner' || o.type === 'internal_transfer' ? 'move' : o.type === 'cash_adjustment' || o.type === 'credit_purchase' ? 'warn' : o.kind === 'in' ? 'in' : 'out');
const amountOf = (o: FinOp) => `${o.kind === 'in' ? '+' : '−'}${plain(o.amountFils)}`;
/** A step's amount with its direction; nothing moved — no sign («0.00», not «−0.00»). */
const plus = (fils: number) => (fils ? `+${plain(fils)}` : plain(0));
const minus = (fils: number) => (fils ? `−${plain(fils)}` : plain(0));

class Album {
  private next = 1;
  readonly list: { n: number; src: string; key: string }[] = [];
  private bySrc = new Map<string, number>();
  constructor(
    private pics: ReadonlyMap<string, string[]>,
    private word: (n: number) => string,
  ) {}
  of(o: FinOp): { n: number; src: string; label: string }[] {
    const srcs = o.entry ? this.pics.get(o.entry.id) ?? [] : [];
    return srcs.map((src) => {
      let n = this.bySrc.get(src);
      if (!n) {
        n = this.next++;
        this.bySrc.set(src, n);
        this.list.push({ n, src, key: o.key });
      }
      return { n, src, label: this.word(n) };
    });
  }
}

function lineOf(x: OpView, v: ReportViewModel, album: Album, opts: { when?: 'time' | 'day'; after?: boolean } = {}): FinLine {
  const o = x.op;
  const t = v.t;
  const sub = [x.type !== x.what ? x.type : '', x.method !== t('fin.method.cash') ? x.method : '', [x.order, x.vehicle, x.plate].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  const flag = x.flags.find((f) => f !== t('fin.status.timeUnknown'));
  return {
    when: opts.when === 'day' ? dmy(o.date).slice(0, 5) : o.time ?? '—',
    what: x.what || x.type,
    sub: sub || undefined,
    amount: o.count ? signed(o.count.diffFils, 'en') : amountOf(o),
    tone: o.count ? (o.count.diffFils ? 'warn' : 'dim') : toneOf(o),
    after: opts.after === false || x.afterFils === undefined ? undefined : plain(x.afterFils),
    afterTone: x.afterFils !== undefined && x.afterFils < 0 ? 'bad' : undefined,
    flag: flag ? { text: flag, tone: 'warn' } : undefined,
    pics: album.of(o),
    shade: !!o.count,
  };
}

function advanceCard(a: Advance, v: ReportViewModel, album: Album): FinPdfView['owner']['advances'][number] {
  const t = v.t;
  const lang = v.lang;
  const o = a.op;
  const tone: FinTone = a.status === 'over' ? 'bad' : a.status === 'unconfirmed' ? 'warn' : a.status === 'used' ? 'dim' : 'good';
  const view = (op: FinOp) => v.ops.get(op.key) ?? opView(op, 0, v.data, v.r, lang, v.advanceNo);
  return {
    no: a.no,
    status: { text: t(`fin.status.${a.status}`), tone },
    facts: [
      [dmy(o.date), o.time ?? t('fin.status.timeUnknown'), t(`fin.method.${o.method}`)].join(' · '),
      [a.from ? `${t('fin.col.from')}: ${a.from}` : '', a.to ? `${t('fin.col.to')}: ${a.to}` : ''].filter(Boolean).join(' · '),
      a.purpose ? `${t('fin.col.purpose')}: ${a.purpose}` : '',
    ].filter(Boolean),
    figures: [
      { label: t('fin.col.amount'), value: plain(a.amountFils), tone: 'in' },
      { label: t('fin.col.spent'), value: plain(a.spentFils), tone: 'out' },
      { label: t('fin.col.returned'), value: plain(a.returnedFils), tone: 'move' },
      { label: t('fin.col.left'), value: plain(a.balanceFils), tone: a.balanceFils < 0 ? 'bad' : 'ink' },
    ],
    pct: a.usedBp / 100,
    pctText: `${Math.round(a.usedBp / 100)}% ${t('fin.col.used').toLowerCase()}`,
    timelineTitle: t('fin.doc.timeline'),
    timelineHeads: [t('fin.col.date'), t('fin.col.in'), t('fin.col.out'), t('fin.col.balance')],
    timeline: a.days.map((d) => ({
      date: dmy(d.date),
      in: d.inFils ? `+${plain(d.inFils)}` : '',
      out: d.spentFils + d.returnedFils ? `−${plain(d.spentFils + d.returnedFils)}` : '',
      outTone: d.spentFils ? 'out' : 'move',
      left: plain(d.afterFils),
      leftTone: d.afterFils < 0 ? 'bad' : 'ink',
    })),
    linkedTitle: t('fin.doc.linkedTitle'),
    linked: a.links.map((l) => ({ ...lineOf(view(l.op), v, album, { when: 'day', after: false }), amount: `−${plain(l.fils)}`, tone: l.kind === 'returned' ? 'move' : 'out', shade: false })),
    noLinks: a.links.length ? undefined : t('fin.doc.noLinks'),
    estimate: a.estimate.fils
      ? {
          title: t('fin.doc.estimateTitle'),
          text: t('fin.doc.estimateText', { amount: aed(a.estimate.fils, lang) }),
          lines: a.estimate.items.slice(0, 8).map((it) => ({ ...lineOf(view(it.op), v, album, { when: 'day', after: false }), amount: `≈ ${plain(it.fils)}`, tone: 'warn' as FinTone, pics: [], shade: false })),
        }
      : undefined,
  };
}

/** What the PDF shows, in the report's words. */
export function financePdfView(v: ReportViewModel, pics: ReadonlyMap<string, string[]> = new Map()): FinPdfView {
  const { t, r, lang } = v;
  const s = r.summary;
  const album = new Album(pics, (n) => t('fin.doc.photo', { n }));
  const ownerSub = s.ownerBankFils ? t('fin.sum.cashBank', { cash: plain(s.ownerCashFils), bank: plain(s.ownerBankFils) }) : undefined;
  const counted = s.lastCount;
  // The eight figures, in the owner's order; other receipts and corrections under them, only when there were any.
  const tiles: FinPdfView['tiles'] = [
    { label: t('fin.sum.opening'), value: plain(s.openingFils), tone: 'ink' },
    { label: t('fin.sum.ownerFunds'), value: plain(s.ownerCashFils + s.ownerBankFils), sub: ownerSub, tone: 'in' },
    { label: t('fin.sum.customerCash'), value: plain(s.customerCashFils), tone: 'in' },
    { label: t('fin.sum.spent'), value: plain(s.spentFils), tone: 'out' },
    { label: t('fin.sum.returned'), value: plain(s.returnedFils), tone: 'move' },
    { label: t('fin.sum.remaining'), value: plain(s.closingFils), sub: s.finalCount ? t('fin.sum.countedAt', { date: dmy(s.finalCount.op.date) }) : t('fin.sum.bookFigure'), tone: s.closingFils < 0 ? 'bad' : 'ink' },
    { label: t('fin.sum.credit'), value: plain(s.outstandingCreditFils), tone: s.outstandingCreditFils ? 'warn' : 'ink' },
    {
      label: t('fin.sum.unreconciled'),
      value: plain(s.unexplainedFils),
      sub: counted ? t('fin.sum.countedAt', { date: dmy(counted.op.date) }) : t('fin.status.not_counted'),
      tone: s.unexplainedFils || !counted ? 'warn' : 'ink',
    },
  ];
  const alsoItems = [
    ...(s.otherCashFils ? [{ label: t('fin.sum.otherCash'), value: `+${plain(s.otherCashFils)}`, tone: 'in' as FinTone }] : []),
    ...(s.toBankFils ? [{ label: t('fin.line.transfer_out'), value: `−${plain(s.toBankFils)}`, tone: 'move' as FinTone }] : []),
    ...(s.adjustFils ? [{ label: t('fin.line.adjust'), value: signed(s.adjustFils, 'en'), tone: 'warn' as FinTone }] : []),
    ...(s.countDiffFils ? [{ label: t('fin.line.count'), value: signed(s.countDiffFils, 'en'), tone: (s.countDiffFils < 0 ? 'bad' : 'warn') as FinTone }] : []),
  ];
  const waterfall: FinBar[] = [
    { label: t('fin.sum.opening'), fils: s.openingFils, text: plain(s.openingFils), tone: 'ink', kind: 'total' },
    { label: t('fin.line.owner'), fils: s.ownerCashFils, text: plus(s.ownerCashFils), tone: 'in', kind: 'up' },
    { label: t('fin.line.customers'), fils: s.customerCashFils, text: plus(s.customerCashFils), tone: 'in', kind: 'up' },
    ...(s.otherCashFils ? [{ label: t('fin.line.other_in'), fils: s.otherCashFils, text: `+${plain(s.otherCashFils)}`, tone: 'in' as FinTone, kind: 'up' as const }] : []),
    { label: t('fin.sum.spent'), fils: s.spentFils, text: minus(s.spentFils), tone: 'out', kind: 'down' },
    { label: t('fin.line.returned'), fils: s.returnedFils, text: minus(s.returnedFils), tone: 'move', kind: 'down' },
    ...(s.toBankFils ? [{ label: t('fin.line.transfer_out'), fils: s.toBankFils, text: `−${plain(s.toBankFils)}`, tone: 'move' as FinTone, kind: 'down' as const }] : []),
    ...(s.adjustFils ? [{ label: t('fin.line.adjust'), fils: Math.abs(s.adjustFils), text: signed(s.adjustFils, 'en'), tone: 'warn' as FinTone, kind: s.adjustFils < 0 ? ('down' as const) : ('up' as const) }] : []),
    ...(s.countDiffFils ? [{ label: t('fin.line.count'), fils: Math.abs(s.countDiffFils), text: signed(s.countDiffFils, 'en'), tone: (s.countDiffFils < 0 ? 'bad' : 'warn') as FinTone, kind: s.countDiffFils < 0 ? ('down' as const) : ('up' as const) }] : []),
    { label: t('fin.sum.remaining'), fils: s.closingFils, text: plain(s.closingFils), tone: s.closingFils < 0 ? 'bad' : 'ink', kind: 'total' },
  ];
  const balance = r.flow.rows.map((row) => {
    const fils = row.kind === 'day' ? row.day.closingFils : row.balanceFils;
    return { label: dmy(row.kind === 'day' ? row.day.date : row.to).slice(0, 5), fils, text: plain(fils) };
  });
  const catName = (id: string) => {
    const c = v.data.lookups.expenseCats.get(id);
    return c ? (lang === 'ru' ? c.nameRu : c.nameEn) || c.nameEn : t('fin.line.workshop');
  };
  const categories: FinBar[] = r.spend.slice(0, 10).map((c) => ({ label: catName(c.id), fils: c.fils, text: plain(c.fils), tone: 'out' }));

  // 2 — the owner's money.
  const unconfirmed = r.ops.filter((o) => o.proposal?.type === 'owner_cash_advance' || o.proposal?.type === 'owner_bank_advance');
  const confirmedAdvances = r.advances.filter((a) => a.confirmed);
  const direct = r.ops.filter((o) => o.holder === 'owner');
  const owner: FinPdfView['owner'] = {
    rule: v.data.owner.confirmed ? t('fin.ui.ownerRule', { cats: v.data.owner.categories.map((c) => v.data.lookups.incomeCats.get(c)?.nameEn ?? c).join(', ') }) : undefined,
    unconfirmed: unconfirmed.length ? { title: t('fin.doc.unconfirmedTitle'), lines: unconfirmed.map((o) => lineOf(v.ops.get(o.key)!, v, album, { when: 'day', after: false })) } : undefined,
    advances: confirmedAdvances.map((a) => advanceCard(a, v, album)),
    none: confirmedAdvances.length ? undefined : t('fin.doc.noAdvances'),
    direct: direct.length ? { title: t('fin.doc.ownerDirectTitle'), lines: direct.map((o) => lineOf(v.ops.get(o.key)!, v, album, { when: 'day', after: false })) } : undefined,
  };

  // 3 — the cash day by day.
  const days: FinPdfView['days'] = r.flow.rows.map((row) => {
    if (row.kind === 'quiet') return { kind: 'quiet', text: row.days > 1 ? t('fin.doc.quietDays', { from: dmy(row.from), to: dmy(row.to) }) : `${dmy(row.from)} · ${t('fin.doc.quiet')}`, after: plain(row.balanceFils) };
    const d = row.day;
    const lines = [
      ...(['owner', 'customers', 'other_in', 'transfer_in', 'parts', 'staff', 'workshop', 'credit_repay', 'returned', 'refunds', 'transfer_out'] as const)
        .filter((l) => d.lines[l])
        .map((l) => ({
          label: t(`fin.line.${l}`),
          value: ['owner', 'customers', 'other_in', 'transfer_in'].includes(l) ? `+${plain(d.lines[l])}` : `−${plain(d.lines[l])}`,
          tone: (['owner', 'customers', 'other_in', 'transfer_in'].includes(l) ? 'in' : l === 'returned' || l === 'transfer_out' ? 'move' : 'out') as FinTone,
        })),
      ...(d.adjustFils ? [{ label: t('fin.line.adjust'), value: signed(d.adjustFils, 'en'), tone: 'warn' as FinTone }] : []),
    ];
    // Closing — what the records say should be there; then the count after the last operation and its difference.
    return {
      kind: 'day',
      day: {
        title: `${dmy(d.date)} · ${new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${d.date}T12:00:00Z`))}`,
        sub: [
          `${t('fin.col.opening')} ${plain(d.openingFils)}`,
          `${t('fin.col.closing')} ${plain(d.expectedFils)}`,
          d.final ? `${t('fin.sum.actual')} ${plain(d.final.actualFils)}` : '',
          d.final?.diffFils ? `${t('fin.col.difference')} ${signed(d.final.diffFils, 'en')}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        status: { text: d.status === 'not_counted' ? t('fin.status.not_counted') : countWords({ status: d.status, diffFils: d.counts.reduce((x, c) => x + c.diffFils, 0) }, lang), tone: statusTone(d.status) },
        lines,
        ops: d.ops.map((x) => lineOf(v.ops.get(x.op.key)!, v, album)),
        note: [d.lowFils !== undefined ? t('fin.fact.negative', { date: dmy(d.date), amount: signed(d.lowFils, lang) }) : '', d.untimed ? `${t('fin.status.timeUnknown')}: ${d.untimed}` : ''].filter(Boolean).join(' · ') || undefined,
      },
    };
  });

  // 4 — every expense.
  const outs = r.ops.filter(isExpenseOp);
  const outTotal = expenseTotal(outs);
  const expenses = outs.map((o) => {
    const x = v.ops.get(o.key)!;
    const pics = album.of(o);
    const receipt =
      x.receipt === 'yes'
        ? { text: pics.length ? `✓ ${t('fin.status.receipt')}` : t('fin.status.receipt'), tone: 'good' as FinTone, pics }
        : x.receipt === 'no'
          ? { text: t('fin.status.noReceipt'), tone: 'warn' as FinTone, pics: [] }
          : x.receipt === 'signed'
            ? { text: t('fin.status.signed'), tone: 'good' as FinTone, pics }
            : x.receipt === 'unsigned'
              ? { text: t('fin.status.notSigned'), tone: 'warn' as FinTone, pics: [] }
              : { text: '', tone: 'dim' as FinTone, pics };
    return {
      what: x.what || x.type,
      amount: `−${plain(o.amountFils)}`,
      tone: toneOf(o),
      rows: [
        [dmy(o.date), o.time ?? t('fin.status.timeUnknown'), x.type, x.category].filter(Boolean).join(' · '),
        [`${t('fin.col.method')}: ${x.method}`, x.source ? `${t('fin.col.source')}: ${x.source}` : ''].filter(Boolean).join(' · '),
        [x.who ? `${t('fin.col.recipient')}: ${x.who}` : '', x.supplier && x.supplier !== x.who ? `${t('fin.col.supplier')}: ${x.supplier}` : ''].filter(Boolean).join(' · '),
        [x.order, x.vehicle, x.plate].filter(Boolean).join(' · '),
        x.afterFils !== undefined ? `${t('fin.col.after')}: ${plain(x.afterFils)}` : '',
      ].filter(Boolean),
      receipt,
      flags: x.flags.filter((f) => f !== t('fin.status.noReceipt') && f !== t('fin.status.timeUnknown')),
    };
  });

  // 5 — credit and debt.
  const cr = r.credit;
  const credit: FinPdfView['credit'] = {
    heads: [t('fin.col.creditor'), t('fin.col.taken'), t('fin.col.repaid'), t('fin.col.left')],
    creditors: cr.creditors.map((c) => ({ name: c.name || '—', taken: plain(c.takenFils), repaid: plain(c.repaidFils), left: plain(c.leftFils) })),
    total: [t('fin.xl.total'), plain(cr.creditors.reduce((x, c) => x + c.takenFils, 0)), plain(cr.creditors.reduce((x, c) => x + c.repaidFils, 0)), plain(cr.outstandingFils)],
    note: `${t('fin.sum.creditTaken')}: ${plain(cr.takenFils)} · ${t('fin.sum.creditRepaid')}: ${plain(cr.repaidFils)}${cr.unheldFils ? ` (${t('fin.sum.creditUnheld')}: ${plain(cr.unheldFils)})` : ''} · ${t('fin.sum.credit')}: ${plain(cr.outstandingFils)}`,
    lines: cr.ops.map((o) => ({ ...lineOf(v.ops.get(o.key)!, v, album, { when: 'day', after: false }), tone: o.type === 'credit_purchase' ? 'warn' : 'out', amount: o.type === 'credit_purchase' ? `+${plain(o.amountFils)}` : `−${plain(o.amountFils)}` })),
    empty: cr.ops.length || cr.creditors.length ? undefined : t('fin.doc.noCredit'),
  };

  // 6 — the counts and the changes.
  const recon: FinPdfView['recon'] = {
    countsTitle: t('fin.doc.counts'),
    heads: [t('fin.col.date'), t('fin.col.expected'), t('fin.col.actual'), t('fin.col.difference'), t('fin.col.status')],
    counts: r.counts.map((c) => ({
      when: `${dmy(c.op.date).slice(0, 5)} ${c.op.time ?? ''}`.trim(),
      expected: plain(c.expectedFils),
      actual: plain(c.actualFils),
      diff: signed(c.diffFils, 'en'),
      diffTone: c.diffFils < 0 ? 'bad' : c.diffFils > 0 ? 'warn' : 'dim',
      status: { text: t(`fin.status.${c.status}`), tone: statusTone(c.status) },
      why: c.why,
      later: c.later ? t('fin.fact.countedLater', { count: c.later }) : undefined,
    })),
    noCounts: r.counts.length ? undefined : t('fin.doc.noCounts'),
    // The end of the period: what the records say should be there, the count after the last operation, the difference.
    now: [
      { label: t('fin.sum.expected'), value: plain(s.expectedFils), tone: s.expectedFils < 0 ? 'bad' : 'ink' },
      { label: t('fin.sum.actual'), value: s.finalCount ? plain(s.finalCount.actualFils) : t('fin.status.not_counted'), tone: s.finalCount ? 'ink' : 'warn' },
      { label: t('fin.sum.diff'), value: s.finalCount ? signed(s.finalCount.diffFils, 'en') : '—', tone: !s.finalCount ? 'dim' : s.finalCount.diffFils < 0 ? 'bad' : s.finalCount.diffFils > 0 ? 'warn' : 'good' },
      { label: t('fin.col.status'), value: s.fullyReconciled ? t('fin.status.fully') : t('fin.status.notFully'), tone: s.fullyReconciled ? 'good' : 'warn' },
    ],
    negativeTitle: s.negative.length ? t('fin.doc.negativeTitle') : undefined,
    negative: s.negative.map((n) => ({ date: dmy(n.date), value: signed(n.lowFils, 'en') })),
    changesTitle: t('fin.doc.changes'),
    changesNote: t('fin.doc.changesNote'),
    changes: v.changes.map((c) => ({ when: `${c.day.slice(0, 5)} ${c.time}`, what: c.record, act: c.act, tone: c.tone, detail: c.detail })),
    noChanges: v.changes.length ? undefined : t('fin.doc.noChanges'),
  };

  const photos = album.list.map((p) => {
    const x = v.ops.get(p.key);
    return { n: p.n, src: p.src, title: x ? `${x.what || x.type} · ${amountOf(x.op)} AED` : '', sub: x ? [dmy(x.op.date), x.op.time, x.who, [x.order, x.vehicle, x.plate].filter(Boolean).join(' ')].filter(Boolean).join(' · ') : '' };
  });

  return {
    garage: v.garage,
    logo: v.data.settings.logoDataUrl,
    title: v.title,
    period: v.periodLine,
    made: v.made,
    status: { text: s.fullyReconciled ? t('fin.status.fully') : t('fin.status.notFully'), tone: s.fullyReconciled ? 'good' : 'warn' },
    sections: [t('fin.doc.s1'), t('fin.doc.s2'), t('fin.doc.s3'), t('fin.doc.s4'), t('fin.doc.s5'), t('fin.doc.s6'), t('fin.doc.s7')],
    tiles,
    also: alsoItems.length ? { title: t('fin.doc.also'), items: alsoItems } : undefined,
    storyTitle: t('fin.xl.story'),
    story: v.story,
    equation: t('fin.ui.equation'),
    waterfallTitle: t('fin.doc.waterfall'),
    waterfall,
    balanceTitle: t('fin.doc.balanceChart'),
    balance,
    categoriesTitle: t('fin.doc.byCategory'),
    categories,
    owner,
    days,
    daysEmpty: days.length ? undefined : t('fin.doc.quiet'),
    expenses,
    expensesEmpty: expenses.length ? undefined : t('fin.doc.noExpenses'),
    expensesTotal: expenses.length ? { label: t('fin.doc.expensesTotal'), value: `−${plain(outTotal.fils)}`, note: outTotal.repeatFils ? t('fin.doc.creditOnce', { amount: plain(outTotal.repeatFils) }) : undefined } : undefined,
    credit,
    recon,
    photos,
    noPhotos: photos.length ? undefined : t('fin.doc.noDocs'),
    heads: { when: t('fin.col.time'), what: t('fin.col.what'), amount: t('fin.col.amount'), after: t('fin.col.after') },
    footer: t('fin.doc.footer'),
    page: t('fin.doc.page'),
  };
}

const statusTone = (s: string): FinTone => (s === 'reconciled' ? 'good' : s === 'shortage' ? 'bad' : s === 'not_counted' ? 'dim' : 'warn');


/* ---------- The files ---------- */

export interface ReportFiles {
  v: ReportViewModel;
  text: string;
  pdf: () => Promise<File>;
  excel: () => File;
}

/** The money sheet's lookups of the data (the workbook's «All Transactions»: each operation as the old sheet's row). */
export const sheetLookups = (data: FinanceData): SheetLookups => ({
  catBy: data.lookups.expenseCats,
  incomeBy: data.lookups.incomeCats,
  orderBy: data.lookups.orders,
  carBy: data.lookups.vehicles,
  customerBy: data.lookups.customers,
});

/** The report of a period (or of one advance) and its three forms. */
export async function reportFiles(period: Period & { advance?: string }, lang: DocLang = 'en', data?: FinanceData): Promise<ReportFiles> {
  const d = data ?? (await loadFinance());
  const r: FinanceReport = reportOf(d, period);
  const v = reportView(d, r, lang);
  const sheet = sheetLookups(d);
  return {
    v,
    text: quickText(v),
    pdf: async () => {
      const entries = r.ops.filter((o) => o.entry).map((o) => o.entry!);
      const [{ renderFinanceReport }, pics] = await Promise.all([import('../pdf/finance'), picturesOf(entries)]);
      const blob = await renderFinanceReport(financePdfView(v, pics));
      return new File([blob], reportFileName(v, 'pdf'), { type: 'application/pdf' });
    },
    excel: () => financeExcelFile({ v, sheet }),
  };
}

/** Today's report: the default of the screens. */
export const todayPeriod = (): Period => {
  const d = dubaiDate();
  return { from: d, to: d };
};
