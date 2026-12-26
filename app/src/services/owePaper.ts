import { db } from '../db/db';
import { dubaiDate, formatDate, formatDateTime, monthLong, nowIso } from '../domain/dates';
import { owedIndex, owedToOf, shopBeside, type Creditor } from '../domain/debts';
import { fitsCaption } from '../domain/docMessage';
import { documentName } from '../domain/invoicePage';
import { formatAed } from '../domain/money';
import { ofPeriod, onCredit, oweLedger, onePaperOnce, owePaper, paidInDays, thereFils, type OweEntry, type OweLedger, type OwePaper, type OwePeriod, type OweRow, type PaidThere } from '../domain/owePaper';
import { formatPhone } from '../domain/phone';
import { formatPlate, hasPlate } from '../domain/plates';
import type { CreditPayment, ExpenseCategory, Media, Settings } from '../domain/types';
import type { DayPhoto, DayPic } from '../pdf/dayReport';
import type { OwePaperView, OwePurchase } from '../pdf/owePaper';
import { DAY_LANG, isPicture, pictureOf, pictureOrder } from './dayReport';
import { companyDebtOf, loadCreditors, loadCredits, type CompanyDebt } from './debts';
import type { PdfFile } from './documents';
import { AppError } from './errors';
import { tFor } from '../i18n';
import { inLanes } from './lanes';
import { getSettings } from './settings';

/*
 * What the garage owes one creditor — one file for the owner (v1.119, the owner's notes №141–№142: «добавить возможность скачать и
 * отправить прямо владельцу, один файл пдф с инвойсами и информациями за что… чтобы понимал, за что была задолженность»; «тут частичная
 * оплата кредита, нужно также понятный пдф»): the figures are «Мы должны»' own (services/debts.ts, laid out by domain/owePaper.ts), the
 * invoices — the photos kept with each purchase (a paper — its scan, as in the day report). In English, as everything the owner gets.
 */

/**
 * One creditor's all (`key` — his card's), or one purchase on credit: what is still owed. With `period` (v1.128, №149: «нужен пдф для
 * четкого понимания, когда, для чего он дал в кредит, сколько за что, инвойсы») — his purchases of those days, paid off or not.
 */
export type OwePick = { key: string; period?: OwePeriod } | { expenseId: string };

export interface OweData {
  paper: OwePaper;
  /** The days it is of (v1.128): the paper is of what was bought on credit, not only of what is left to pay. */
  period?: OwePeriod;
  /** Whom it is owed to; none — the purchase names no seller. */
  to?: { name: string; phone?: string };
  /** The shop of each purchase, where he is not the shop himself. */
  shops: Map<string, string>;
  /** Of each purchase's job (`order`), or of its car or customer alone: «№401 · Toyota Camry · Dubai A 12345 · Ahmed Saleh», and short — the car alone. */
  jobs: Map<string, { whole: string; car: string; order: boolean }>;
  /** By the purchase or the payment: its photos, in order — the invoice, a slip. */
  photos: Map<string, Media[]>;
  /** By the payment: the receiver's signature. */
  signs: Map<string, Media>;
  /** Whose photos were read (a purchase paid in parts — all its parts) and which they were (`oweMark`): others now — the file is made again. */
  owners: string[];
  mark: string;
  /** His purchases paid in full already — not in this paper (one creditor's all only). */
  settled: number;
  /** The whole account with him, purchases and payments as they happened (one creditor's all only) — v1.126, №148. */
  ledger?: OweLedger;
  /** Of each purchase in it: the shop it was bought at (another than him), what was paid at the shop itself. */
  beside: Map<string, { shop?: string; thereFils: number }>;
  cats: ExpenseCategory[];
  settings: Settings;
}

/** One the garage owes or owed, with every credit of his: «Мы должны» has no card of one paid off in full. */
async function creditorOf(key: string): Promise<Creditor<CompanyDebt> | undefined> {
  const [all, suppliers, lenders] = await Promise.all([loadCredits(), db.suppliers.toArray(), db.lenders.toArray()]);
  const idx = owedIndex(suppliers, lenders);
  const mine = all.flatMap((d) => ((to) => (to?.key === key ? [{ d, to }] : []))(owedToOf(d.expense, idx)));
  if (!mine.length) return undefined;
  const list = mine.map((x) => x.d);
  return { ...mine[0].to, credits: list.filter((d) => d.leftFils > 0), settled: list.filter((d) => d.leftFils <= 0), leftFils: list.reduce((s, d) => s + Math.max(0, d.leftFils), 0) };
}

/** What the paper is made of; nothing owed any more (nothing bought in the days asked for) — none. */
export async function loadOwe(pick: OwePick): Promise<OweData | undefined> {
  const period = 'key' in pick ? pick.period : undefined;
  let c: Creditor<CompanyDebt> | undefined;
  let credits: CompanyDebt[];
  if ('key' in pick && period) {
    c = await creditorOf(pick.key);
    credits = c ? [...c.credits, ...c.settled].filter((d) => ofPeriod(d, period)) : [];
  } else if ('key' in pick) {
    c = (await loadCreditors()).creditors.find((x) => x.key === pick.key);
    credits = c?.credits ?? [];
  } else {
    c = (await loadCreditors()).creditors.find((x) => x.credits.some((d) => d.expense.id === pick.expenseId));
    const one = c?.credits.find((d) => d.expense.id === pick.expenseId) ?? (await companyDebtOf(pick.expenseId));
    credits = one && one.leftFils > 0 ? [one] : [];
  }
  if (!credits.length) return undefined;
  const paid: CreditPayment[] = [...(c?.credits ?? []), ...(c?.settled ?? []), ...credits].flatMap((d) => d.paid);
  // Paid at the shop, only the rest on credit (v0.58): the parts are of one paper, whose photo says the whole sum.
  const splits = new Set(('key' in pick && c ? [...c.credits, ...c.settled] : credits).map((x) => x.expense.splitId).filter((x) => !!x));
  const parts = splits.size ? await db.expenses.filter((e) => !!e.splitId && splits.has(e.splitId) && !e.voidedAt).toArray() : [];
  // (of a period — the purchases picked and no other: what the screen says of it)
  const bought = onePaperOnce(credits, c && !period ? [...c.credits, ...c.settled] : credits).map((x) => {
    const others = x.expense.splitId ? parts.filter((e) => e.splitId === x.expense.splitId && !x.ids.includes(e.id)) : [];
    const there = others.flatMap(({ id, date, amountFils, method }): PaidThere[] => (method !== 'credit' ? [{ id, date, amountFils, method }] : []));
    return { ...x, others, there, apartFils: others.reduce((s, e) => s + (e.method === 'credit' ? e.amountFils : 0), 0) };
  });
  const paper = owePaper(bought, paid);
  // (a purchase paid twice over: the debt does not count it, the account would — none then)
  const all = period ? credits : 'key' in pick && c ? [...c.credits, ...c.settled] : [];
  const story = all.some((x) => x.leftFils < 0) ? [] : onePaperOnce(all);
  const ledger = oweLedger(story);
  const beside: OweData['beside'] = new Map(
    story.map(({ expense: e, ids: own }) => [
      e.id,
      { shop: c && shopBeside(e, c), thereFils: parts.reduce((s, x) => s + (e.splitId && x.splitId === e.splitId && x.method !== 'credit' && !own.includes(x.id) ? x.amountFils : 0), 0) },
    ]),
  );
  const orders = new Map((await db.orders.bulkGet(ids(paper.rows.map((r) => r.orderId)))).flatMap((o) => (o ? [[o.id, o] as const] : [])));
  const vehicles = new Map((await db.vehicles.bulkGet(ids(paper.rows.map((r) => orders.get(r.orderId ?? '')?.vehicleId ?? r.vehicleId)))).flatMap((v) => (v ? [[v.id, v] as const] : [])));
  const customers = new Map((await db.customers.bulkGet(ids(paper.rows.map((r) => orders.get(r.orderId ?? '')?.customerId ?? r.customerId)))).flatMap((x) => (x ? [[x.id, x] as const] : [])));
  const jobs: OweData['jobs'] = new Map();
  for (const r of paper.rows) {
    const o = orders.get(r.orderId ?? '');
    const v = vehicles.get(o?.vehicleId ?? r.vehicleId ?? '');
    const who = customers.get(o?.customerId ?? r.customerId ?? '');
    const name = v ? [v.make, v.model].filter(Boolean).join(' ') : '';
    const plate = v && hasPlate(v.plate) ? formatPlate(v.plate, DAY_LANG) : '';
    const whole = [o ? `№${o.number}` : '', name, plate, who ? (who.type === 'company' && who.companyName) || who.name : ''].filter(Boolean).join(' · ');
    if (whole) jobs.set(r.id, { whole, car: [name, plate].filter(Boolean).join(' ') || (o ? `№${o.number}` : ''), order: !!o });
  }
  const owners = ids([...bought.flatMap((d) => [...d.ids, ...d.paid.map((p) => p.id)]), ...parts.map((e) => e.id)]);
  const [{ media, mark, hand }, cats, settings] = await Promise.all([picturesOf(owners), db.expenseCategories.toArray(), getSettings()]);
  const of = (id: string) => media.filter((m) => m.ownerId === id && m.slot !== 'signature');
  const photos: OweData['photos'] = new Map();
  const signs: OweData['signs'] = new Map();
  for (const d of bought) {
    // The invoice may be kept with another part of the same purchase (as `expenseFilePdf` has it): the first that has one.
    const own = oncePhoto(d.ids.flatMap(of), hand);
    const lent = own.length ? undefined : d.others.find((e) => of(e.id).length);
    photos.set(d.expense.id, lent ? of(lent.id) : own);
    // (a part's receipt is a copy of the purchase's own; its slip is its own)
    for (const e of d.there) if (e.id !== lent?.id) photos.set(e.id, of(e.id).filter((m) => m.slot === 'proof'));
    for (const p of paper.rows.find((r) => r.id === d.expense.id)?.paid ?? []) if (!p.atPurchase) photos.set(p.id, [p.id, ...(p.also ?? [])].flatMap(of));
  }
  // (one sum over two parts of a purchase is one payment: what is kept with either is its)
  for (const x of paper.rows.flatMap((r) => r.paid)) {
    const sign = media.find((m) => m.slot === 'signature' && [x.id, ...(x.also ?? [])].includes(m.ownerId));
    if (sign) signs.set(x.id, sign);
  }
  return {
    paper,
    ...(period ? { period } : {}),
    ...(c ? { to: { name: c.name, ...(c.phone ? { phone: c.phone } : {}) } } : {}),
    // (nobody owed is named: the shop itself, when it is written)
    shops: new Map(bought.flatMap((d) => ((s) => (s ? [[d.expense.id, s] as const] : []))(c ? shopBeside(d.expense, c) : d.expense.vendor?.trim()))),
    jobs,
    photos,
    signs,
    owners,
    mark,
    settled: 'key' in pick && c && !period ? onePaperOnce(c.settled).filter((d) => !bought.some((b) => b.ids.includes(d.expense.id))).length : 0,
    ...(ledger ? { ledger } : {}),
    beside,
    cats,
    settings,
  };
}

/** The same photo kept with two parts of a purchase is one page: the copy whose edges were set by hand, else the first. */
const oncePhoto = (list: Media[], hand: ReadonlySet<string>): Media[] =>
  list.filter((m) => {
    const same = list.filter((x) => x.id === m.id || (!!m.sha256 && x.sha256 === m.sha256));
    return m.id === (same.find((x) => hand.has(x.id)) ?? same[0]).id;
  });

/** The photos kept with these, in order, and their mark: which they are, and the corners set by hand on their scans («Края»). */
async function picturesOf(owners: string[]): Promise<{ media: Media[]; mark: string; /** The photos with such corners. */ hand: ReadonlySet<string> }> {
  const media = (await db.media.where('ownerId').anyOf(owners).toArray()).filter(isPicture).sort(pictureOrder);
  const scans = (await db.media.where('ownerId').anyOf(media.map((m) => m.id)).toArray()).filter((m) => m.scan?.hand);
  return { media, mark: [...media, ...scans].map((m) => m.id).sort().join(), hand: new Set(scans.map((m) => m.ownerId)) };
}

/** The mark of the photos as they are now: not the paper's own (`OweData.mark`) — it is of the photos before. */
export const oweMark = async (owners: string[]): Promise<string> => (await picturesOf(owners)).mark;

const ids = (list: (string | undefined)[]): string[] => [...new Set(list.filter((x): x is string => !!x))];

/** The purchases with no photo of their invoice — the manager's to add before he sends. */
export const oweNoInvoice = (d: OweData): OweRow[] => d.paper.rows.filter((r) => !d.photos.get(r.id)?.length);

/* ---------- Words ---------- */

const money = (fils: number) => formatAed(fils, DAY_LANG, false);

function words(d: OweData) {
  const t = tFor(DAY_LANG);
  const w = (k: string, o?: Record<string, unknown>) => t(`owePaper.pdf.${k}`, o);
  const category = (r: OweRow) => {
    const c = d.cats.find((x) => x.id === r.categoryId);
    return c?.nameEn || c?.nameRu || t('ledger.out');
  };
  /** What was bought: the paper's positions, else what is written of it, else its category. */
  const what = (r: OweRow): string[] => (r.items.length ? [...r.items, ...(r.more ? [w('more', { n: r.more })] : [])] : [r.note ?? category(r)]);
  const invoice = (r: OweRow) => (r.number ? w('invoice', { no: r.number }) : '');
  return { t, w, category, what, invoice };
}

/** The days as they are printed: «All time» — from his first purchase (or the first payment) to today. */
function daysOf(d: OweData, p: OwePeriod): string {
  const first = d.paper.rows.flatMap((r) => (p.by === 'invoice' ? [r.date] : r.paid.filter((x) => !x.atPurchase).map((x) => x.date))).sort()[0];
  const from = first && p.from < first && p.from <= ALL_FROM ? first : p.from;
  return from === p.to ? formatDate(from) : `${formatDate(from)} – ${formatDate(p.to)}`;
}
/** Where «Всё время» starts (`periodRange`). */
const ALL_FROM = '2000-01-01';

/** The paper's every word; `pics` — the photos by their ids, those that could be had. */
export function oweView(d: OweData, pics: ReadonlyMap<string, string> = new Map(), made = nowIso()): OwePaperView {
  const { t, w, category, what, invoice } = words(d);
  const p = d.paper;
  const per = d.period;
  const album: DayPhoto[] = [];
  const picsOf = (id: string, title: string, sub: string): DayPic[] => {
    const out: DayPic[] = [];
    for (const m of d.photos.get(id) ?? []) {
      const src = pics.get(m.id);
      if (!src) continue;
      // The same file (one paper of two purchases) — one page.
      let at = album.find((x) => x.src === src);
      if (!at) album.push((at = { n: album.length + 1, src, title, sub }));
      if (!out.some((x) => x.n === at.n)) out.push({ n: at.n, src });
    }
    return out;
  };
  const purchase = (r: OweRow): OwePurchase => {
    const shop = d.shops.get(r.id);
    const job = d.jobs.get(r.id);
    const kind = r.items.length || r.note ? category(r) : '';
    const of = [kind, formatDate(r.date), invoice(r)].filter(Boolean).join(' · ');
    const part = r.paid.length > 0;
    // The photo says the invoice's whole sum, whoever its other part is owed to.
    const there = per ? thereFils(r) : 0;
    const apart = [r.apartFils || there ? w('ofInvoice', { sum: money(r.totalFils + (r.apartFils ?? 0)) }) : '', there ? w('histThere', { sum: money(there) }) : ''].filter(Boolean).join(' · ');
    const slips = there ? r.paid.filter((x) => x.atPurchase) : [];
    const paid = r.paid.filter((x) => !slips.includes(x));
    const sums = part ? w('sums', { total: money(r.totalFils), paid: money(r.paidFils), left: money(r.leftFils) }) : '';
    return {
      items: what(r),
      sub: [of, shop ? w(d.to ? 'shopPaid' : 'shop', { shop, name: d.to?.name }) : '', job ? w(job.order ? 'for' : 'forCar', { job: job.whole }) : '', r.items.length ? (r.note ?? '') : '', apart].filter(Boolean),
      left: money(per ? r.totalFils - there : r.leftFils),
      ...(per ? { state: r.leftFils <= 0 ? { text: w('statePaid'), good: true } : { text: r.leftFils < r.totalFils - there ? w('stateLeft', { sum: money(r.leftFils) }) : w('stateUnpaid'), good: false } } : {}),
      ...(per && r.prices ? { prices: [...r.prices.fils.map(money)], ...(r.prices.vatFils ? { vat: { label: w('vat'), value: money(r.prices.vatFils) } } : {}) } : {}),
      pics: [
        ...picsOf(r.id, [invoice(r) || what(r)[0], money(r.totalFils + (r.apartFils ?? 0))].join(' · '), [formatDate(r.date), shop ?? d.to?.name, job?.whole, sums].filter(Boolean).join(' · ')),
        ...slips.flatMap((x) => picsOf(x.id, `${w('paidThere', { way: t(`dayReport.pdf.way.${x.method}`) })} · ${money(x.fils)}`, [invoice(r) || what(r)[0], shop ?? d.to?.name].filter(Boolean).join(' · '))),
      ],
      ...(paid.length
        ? {
            part: {
              ...(per ? {} : { ...(apart ? { label: w('thisPart') } : {}), total: money(r.totalFils) }),
              // (of a period the sum is beside it, and what is left — under the sum)
              ...(per ? {} : { left: money(r.leftFils) }),
              paid: paid.map((x) => {
                const text = w(x.atPurchase ? 'paidThere' : 'paidOn', { day: formatDate(x.date), way: x.voucher ? t('voucher.from') : t(`dayReport.pdf.way.${x.method}`) });
                const sign = d.signs.get(x.id);
                const signature = sign && pics.get(sign.id);
                return {
                  way: x.method,
                  text,
                  ...(x.wholeFils ? { sub: w('partOf', { sum: money(x.wholeFils) }) } : {}),
                  value: `− ${money(x.fils)}`,
                  ...(signature ? { signature } : {}),
                  // (a slip is of the one who got the money: the shop at the purchase, he who is owed after it)
                  pics: picsOf(x.id, `${text} · ${money(x.fils)}`, [invoice(r) || what(r)[0], x.atPurchase ? (shop ?? d.to?.name) : (d.to?.name ?? shop)].filter(Boolean).join(' · ')),
                };
              }),
            },
          }
        : {}),
    };
  };
  const entry = (e: OweEntry) => {
    const kind = d.cats.find((x) => x.id === e.categoryId);
    return {
      date: formatDate(e.date),
      text:
        e.kind === 'paid'
          ? [w('histPaid'), e.voucher ? t('voucher.from') : t(`dayReport.pdf.way.${e.method}`)].join(' · ')
          : [brief(e.items[0], 60) ?? brief(e.note, 60) ?? (kind?.nameEn || kind?.nameRu || t('ledger.out')), e.items.length > 1 ? `+${e.items.length - 1}` : ''].filter(Boolean).join(' '),
      sub: e.kind === 'paid' ? ((e.purchases ?? 1) > 1 ? w('histFor', { count: e.purchases }) : '') : [e.number ? w('invoice', { no: e.number }) : '', brief(d.beside.get(e.id)?.shop, 50), ((x) => (x ? w('histThere', { sum: money(x) }) : ''))(d.beside.get(e.id)?.thereFils)].filter(Boolean).join(' · '),
      value: `${e.kind === 'paid' ? '−' : '+'} ${money(e.fils)}`,
      left: money(e.leftFils),
      paid: e.kind === 'paid',
    };
  };
  const byId = new Map(p.rows.map((r) => [r.id, purchase(r)]));
  const times = p.rows.reduce((s, r) => s + r.paid.length, 0);
  const one = p.rows.length === 1;
  const sums = onCredit(p.rows);
  // Of a month — what was bought in it, as each purchase says beside it.
  const monthSum = (ids: string[]) => onCredit(p.rows.filter((r) => ids.includes(r.id))).boughtFils;
  return {
    garage: d.settings.name,
    logo: d.settings.logoDataUrl,
    title: w(!per ? 'title' : per.by === 'invoice' ? 'titleBought' : 'titlePaid'),
    asOf: w('asOf'),
    date: formatDate(dubaiDate(made)),
    made: w('made', { at: formatDateTime(made) }),
    ...(d.to ? { to: { label: w(per ? 'from' : 'to'), name: d.to.name, ...(d.to.phone ? { sub: formatPhone(d.to.phone) } : {}) } } : {}),
    ...(per ? { period: { label: w(per.by === 'invoice' ? 'boughtIn' : 'paidIn'), days: daysOf(d, per) } } : {}),
    // Of these purchases only: what was paid to him for others before is not «Paid 0.00».
    tiles: per ? [
      { label: w('bought'), value: money(sums.boughtFils), sub: w('purchases', { count: p.rows.length }), tone: 'ink' },
      { label: w('paid'), value: money(sums.paidFils), ...(per.by === 'payment' ? { sub: w('inDays', { sum: money(paidInDays(p.rows, per)) }) } : ((n) => (n ? { sub: w('payments', { count: n }) } : {}))(handed(d))), tone: sums.paidFils ? 'good' : 'ink' },
      { label: w('left'), value: money(sums.leftFils), tone: sums.leftFils > 0 ? 'warn' : 'good' },
    ] : [
      one ? { label: w(p.rows[0].apartFils ? 'thisPart' : 'total'), value: money(p.totalFils), tone: 'ink' } : { label: w('open'), value: money(p.totalFils), sub: w('purchases', { count: p.rows.length }), tone: 'ink' },
      { label: w(one ? 'paid' : 'paidOf'), value: money(p.paidFils), ...(times ? { sub: w('payments', { count: times }) } : {}), tone: p.paidFils ? 'good' : 'ink' },
      { label: w('left'), value: money(p.leftFils), tone: 'warn' },
    ],
    cols: { what: w('what'), left: w(per ? 'histSum' : 'left') },
    groups: p.months.length
      ? p.months.map((m) => ({ title: monthLong(m.month, DAY_LANG), left: money(per ? monthSum(m.ids) : m.leftFils), rows: m.ids.map((id) => byId.get(id)!) }))
      : [{ rows: p.rows.map((r) => byId.get(r.id)!) }],
    words: { total: w('total'), left: w('left') },
    sum: per && sums.leftFils <= 0 ? { label: w('sumPaid'), value: formatAed(sums.paidFils, DAY_LANG), good: true } : { label: w('sum'), value: formatAed(per ? sums.leftFils : p.leftFils, DAY_LANG) },
    ...(d.settled ? { settled: w('settled', { count: d.settled }) } : {}),
    ...(d.ledger
      ? {
          history: {
            title: w('history'),
            sums: w('histSums', { bought: money(d.ledger.boughtFils), paid: money(d.ledger.paidFils), left: money(d.ledger.leftFils) }),
            cols: { date: w('histDate'), what: w('histWhat'), sum: w('histSum'), left: w('histLeft') },
            ...(d.ledger.before ? { before: { text: w('histBefore', { count: d.ledger.before.count }), left: money(d.ledger.before.leftFils) } } : {}),
            rows: d.ledger.entries.map(entry),
          },
        }
      : {}),
    ...(album.length ? { photos: { title: w('photos'), list: album } } : {}),
    footer: w('footer'),
    page: w('page', { p: '{{p}}', n: '{{n}}' }),
  };
}

/** How many times money was handed over for these purchases: one sum for several of them — once. */
const handed = (d: OweData): number => (d.ledger ? d.ledger.payments : d.paper.rows.reduce((s, r) => s + r.paid.filter((x) => !x.atPurchase).length, 0));

/** A line of the message is a line: a note with a whole receipt in it is cut (the PDF has it all). */
const brief = (s: string | undefined, max: number) => (s && [...s].length > max ? `${[...s].slice(0, max - 1).join('').trimEnd()}…` : s);

/**
 * The message with it: whom, how much, what for — a line a purchase; one paid in part says what was paid. As many as the words of a file
 * may be long (`fitsCaption`), the rest are in the file. `got` — the photos that are in the file, once it is made.
 */
export function oweText(d: OweData, got?: ReadonlySet<string>): string {
  const { t, what } = words(d);
  const m = (k: string, o?: Record<string, unknown>) => t(`owePaper.msg.${k}`, o);
  const p = d.paper;
  const withInvoice = p.rows.filter((r) => d.photos.get(r.id)?.some((m) => !got || got.has(m.id))).length;
  const line = (r: OweRow) => {
    const items = what(r);
    const short = [brief(items[0], 80), items.length > 1 ? `+${r.items.length + r.more - 1}` : ''].filter(Boolean).join(' ');
    const sum = d.period
      ? [money(r.totalFils - thereFils(r)), r.leftFils <= 0 ? m('paidOff') : r.leftFils < r.totalFils - thereFils(r) ? m('leftOf', { sum: money(r.leftFils) }) : m('unpaid')].join(' · ')
      : r.paid.length ? m('part', { left: money(r.leftFils), total: money(r.totalFils), paid: money(r.paidFils) }) : money(r.leftFils);
    return `• ${[formatDate(r.date), r.number, short, brief(d.shops.get(r.id), 60), d.jobs.get(r.id)?.car].filter(Boolean).join(' · ')} — ${sum}`;
  };
  const sums = onCredit(p.rows);
  const head = (per: OwePeriod) => [
    per.by === 'invoice'
      ? m('titleBought', { name: d.to?.name ?? '', days: daysOf(d, per) })
      : m('titlePaid', { name: d.to?.name ?? '', days: daysOf(d, per), sum: formatAed(paidInDays(p.rows, per), DAY_LANG) }),
    m('sums', { bought: money(sums.boughtFils), paid: money(sums.paidFils), left: money(sums.leftFils) }),
    '',
  ];
  const text = (n: number) =>
    [
      ...(d.period ? head(d.period) : [d.to ? m('title', { name: d.to.name, sum: formatAed(p.leftFils, DAY_LANG) }) : m('titleNoName', { sum: formatAed(p.leftFils, DAY_LANG) })]),
      ...p.rows.slice(0, n).map(line),
      ...(p.rows.length > n ? [m('andMore', { n: p.rows.length - n })] : []),
      ...(withInvoice ? ['', m(withInvoice === p.rows.length ? 'inFile' : 'inFileN', { count: withInvoice })] : []),
    ].join('\n');
  let n = p.rows.length;
  while (n > 1 && !fitsCaption(text(n))) n--;
  return text(n);
}

/* ---------- The file ---------- */

export interface OweFile {
  pdf: PdfFile;
  /** The photos that are in it. */
  got: ReadonlySet<string>;
  /** Photos kept with the purchases that could not be had now (no link with the garage's server): the file is without them. */
  missing: number;
}

/** The PDF with the invoices in it. */
export async function oweFile(d: OweData): Promise<OweFile> {
  const pics = new Map<string, string>();
  const media = [...new Map([...[...d.photos.values()].flat(), ...d.signs.values()].map((m) => [m.id, m])).values()];
  const [{ renderOwePaper }] = await Promise.all([
    import('../pdf/owePaper'),
    inLanes(media, 3, async (m) => {
      const src = await pictureOf(m).catch(() => undefined);
      if (src) pics.set(m.id, src);
    }),
  ]);
  const { w } = words(d);
  const blob = await renderOwePaper(oweView(d, pics));
  return { pdf: { blob, filename: documentName([w(!d.period ? 'file' : d.period.by === 'invoice' ? 'titleBought' : 'titlePaid'), d.to?.name, (d.period ? daysOf(d, d.period).replace(' – ', ' to ') : formatDate(dubaiDate())).replace(/\//g, '-')].filter(Boolean).join(' - ')) }, got: new Set(pics.keys()), missing: media.length - pics.size };
}

/** The same, straight from what is picked. */
export async function owePdf(pick: OwePick): Promise<PdfFile> {
  const d = await loadOwe(pick);
  if (!d) throw new AppError('debt.companyNone');
  return (await oweFile(d)).pdf;
}
