import { db } from '../db/db';
import { dubaiDate, formatDate, formatDateTime, nowIso } from '../domain/dates';
import { fitsCaption } from '../domain/docMessage';
import { documentName } from '../domain/invoicePage';
import { activeInvoice, paidOnInvoice } from '../domain/invoice';
import { paperOf } from '../domain/paperLines';
import type { LedgerEntry, LedgerSource } from '../domain/ledger';
import { noteBesides } from '../domain/ledger';
import { formatAed } from '../domain/money';
import { hasTrail, moneyTrail, type MoneyTrail, type TrailRow } from '../domain/moneyTrail';
import type { Customer, Expense, ExpenseCategory, IncomeCategory, Media, Order, Settings, Vehicle } from '../domain/types';
import type { MoneyTrailView, TrailLine } from '../pdf/moneyTrail';
import { Album, DAY_LANG, isPicture, pictureOf, pictureOrder, positions, wordsFor } from './dayReport';
import type { PdfFile } from './documents';
import { loadIncomeCategories } from './incomeCategories';
import { inLanes } from './lanes';
import { loadLedgerWith } from './ledger';
import { getSettings } from './settings';

/*
 * Where one money that came in went, for the owner (v1.141 — the manager: «на любой приход… PDF-файл, и в нём подробно указано, куда эти
 * деньги ушли… после каждого минуса — остаток… со всеми чеками, со всеми документами… чтобы визуально он сразу вникал»): the figures are
 * the book's own (domain/moneyTrail.ts), the receipts — the photos kept with each line (what a debt paid was bought with — its invoice
 * too), said in English, as everything the owner gets. Never kept: made again, it says what the book has then.
 */

export interface TrailData {
  trail: MoneyTrail;
  orders: Map<string, Order>;
  vehicles: Map<string, Vehicle>;
  customers: Map<string, Customer>;
  cats: ExpenseCategory[];
  incomeCats: IncomeCategory[];
  settings: Settings;
  /** The jobs it was paid for: a payment's one, all those a customer's debt was spread over. */
  jobs: Order[];
  /** A customer's debt paid at once: how much of it went to each job, to his invoices from before the app, to none of them (paid over). */
  spread?: { jobs: { orderId: string; fils: number }[]; historyFils: number; restFils: number };
  /** Of its one job, as of the last day: the invoice, what it came to, what was still to pay — closed without it, settled with the owner. */
  invoice?: { number: string; totalFils: number; dueFils: number; closed?: 'waived' | 'owner' };
  /** The purchases on credit that were paid, by the payment that says nothing of its own: their positions. */
  purchases: Map<string, Expense>;
  /** By the line: its photos, in order. */
  photos: Map<string, Media[]>;
  /** By the photo whose edges were set by hand: which ones — other edges, another picture. */
  edges: Map<string, string>;
  /** By the line, a purchase paid in parts: what the whole of it came to (its receipt says that sum). */
  wholes: Map<string, number>;
  /** Of what was taken on credit (`trail.credits`): the same of them — the video shows them, the PDF has its own. */
  onCredit: Pick<TrailData, 'photos' | 'wholes' | 'edges'>;
}

const keyOf = (e: Pick<LedgerEntry, 'source' | 'id'>) => `${e.source}:${e.id}`;

/** The figures alone — what the operation's sheet shows. */
export async function loadTrail(ref: { source: LedgerSource; id: string }, till = dubaiDate()) {
  const [book, cats] = await Promise.all([loadLedgerWith(), db.expenseCategories.toArray()]);
  const entry = book.entries.find((e) => e.id === ref.id && e.source === ref.source);
  if (!entry || !hasTrail(entry)) return undefined;
  const shares = entry.source === 'income' ? book.raw.payments.filter((p) => p.incomeId === entry.id) : [];
  const orderIds = new Set([...(entry.orderId ? [entry.orderId] : []), ...shares.map((p) => p.orderId)]);
  const jobs = book.raw.orders.filter((o) => orderIds.has(o.id));
  const vehicles = new Set([...(entry.vehicleId ? [entry.vehicleId] : []), ...jobs.map((o) => o.vehicleId)]);
  const trail = moneyTrail({ entries: book.entries, ref, till, mine: { orders: orderIds, vehicles }, codes: new Map(cats.map((c) => [c.id, c.code])) });
  return trail && { trail, jobs, cats, shares, raw: book.raw };
}

/** Everything the paper says. */
export async function loadTrailData(ref: { source: LedgerSource; id: string }, till?: string): Promise<TrailData | undefined> {
  const got = await loadTrail(ref, till);
  if (!got) return undefined;
  const { trail, jobs, cats, shares, raw } = got;
  const entries = [trail.entry, ...trail.rows.map((r) => r.e), ...trail.unpaid.map((x) => x.e)];
  const historyFils = trail.entry.source === 'income' ? (raw.incomes.find((i) => i.id === trail.entry.id)?.historyParts ?? []).reduce((s, h) => s + h.amountFils, 0) : 0;
  const jobShares = shares.map((p) => ({ orderId: p.orderId, fils: p.kind === 'refund' ? -p.amountFils : p.amountFils }));
  const restFils = trail.entry.source === 'income' && trail.entry.category === 'debt' ? Math.max(0, trail.entry.amountFils - historyFils - jobShares.reduce((s, x) => s + x.fils, 0)) : 0;
  const spread = jobShares.length > 1 || historyFils || (jobShares.length && restFils) ? { jobs: jobShares, historyFils, restFils } : undefined;
  // One job's money alone has one invoice to say.
  const one = jobs.length === 1 && !spread ? jobs[0] : undefined;
  const ids = (list: (string | undefined)[]) => [...new Set(list.filter((x): x is string => !!x))];
  const orders = new Map(raw.orders.map((o) => [o.id, o]));
  const all = [...entries, ...trail.credits.map((x) => x.e)];
  const [vehicles, customers, incomeCats, settings, invoices, { photos, wholes, edges }, onCredit] = await Promise.all([
    db.vehicles.bulkGet(ids([...all.flatMap((e) => [e.vehicleId, orders.get(e.orderId ?? '')?.vehicleId]), ...jobs.map((o) => o.vehicleId)])),
    db.customers.bulkGet(ids([...all.map((e) => e.customerId), ...jobs.map((o) => o.customerId)])),
    loadIncomeCategories(),
    getSettings(),
    one ? db.invoices.where('orderId').equals(one.id).toArray() : [],
    photosOf(entries, raw.expenses),
    photosOf(trail.credits.map((x) => x.e), raw.expenses),
  ]);
  // As it stood on the last day: an invoice of a later day, a payment after it are not of this paper.
  const inv = activeInvoice(invoices);
  const said = inv && one && dubaiDate(inv.issuedAt) <= trail.till ? inv : undefined;
  const paid = said && one ? paidOnInvoice(said, invoices, raw.payments.filter((p) => p.orderId === one.id && dubaiDate(p.receivedAt) <= trail.till)) : 0;
  const waived = one?.waived && dubaiDate(one.waived.at) <= trail.till ? one.waived : undefined;
  const expenses = new Map(raw.expenses.map((x) => [x.id, x]));
  return {
    trail,
    orders,
    vehicles: new Map(vehicles.flatMap((v) => (v ? [[v.id, v] as const] : []))),
    customers: new Map(customers.flatMap((c) => (c ? [[c.id, c] as const] : []))),
    cats,
    incomeCats,
    settings,
    jobs,
    ...(spread ? { spread } : {}),
    ...(said ? { invoice: { number: said.number, totalFils: said.totalFils, dueFils: Math.max(0, said.totalFils - paid), ...(waived ? { closed: waived.via === 'owner' ? ('owner' as const) : ('waived' as const) } : {}) } } : {}),
    purchases: new Map(raw.creditPayments.flatMap((c) => ((x) => (x && !c.note ? [[c.id, x] as const] : []))(expenses.get(c.expenseId)))),
    photos,
    edges,
    wholes,
    onCredit,
  };
}

/**
 * The photos of the lines: a line's own (an employee's signature is kept under his payment); an expense paid in parts — its paper may be
 * kept with another part; a debt paid — the invoice of what it was bought with first, then its own slip.
 */
async function photosOf(entries: LedgerEntry[], expenses: { id: string; splitId?: string; amountFils: number; voidedAt?: string }[]): Promise<Pick<TrailData, 'photos' | 'wholes' | 'edges'>> {
  const parts = new Map<string, { id: string; amountFils: number }[]>();
  for (const x of expenses) if (x.splitId && !x.voidedAt) parts.set(x.splitId, [...(parts.get(x.splitId) ?? []), x]);
  const splitOf = new Map(expenses.flatMap((x) => (x.splitId ? [[x.id, x.splitId] as const] : [])));
  /** The expense whose paper it is, then the other parts of the same purchase. */
  const paperOwners = (expenseId: string) => [expenseId, ...(parts.get(splitOf.get(expenseId) ?? '') ?? []).map((x) => x.id).filter((id) => id !== expenseId)];
  const owners = new Set<string>();
  for (const e of entries) {
    owners.add(e.salary?.paymentId ?? e.id).add(e.id);
    const paper = e.source === 'expense' ? e.id : e.credit?.expenseId;
    if (paper) for (const id of paperOwners(paper)) owners.add(id);
  }
  const media = (await db.media.where('ownerId').anyOf([...owners]).toArray()).filter(isPicture).sort(pictureOrder);
  const by = new Map<string, Media[]>();
  for (const m of media) by.set(m.ownerId, [...(by.get(m.ownerId) ?? []), m]);
  const paperOf = (expenseId: string) => paperOwners(expenseId).map((id) => (by.get(id) ?? []).filter((m) => m.slot !== 'signature')).find((l) => l.length) ?? [];
  const photos = new Map<string, Media[]>();
  const wholes = new Map<string, number>();
  for (const e of entries) {
    const own = by.get(e.id) ?? [];
    const list = e.source === 'expense' ? [...(own.some((m) => m.slot !== 'signature') ? [] : paperOf(e.id)), ...own] : e.credit ? [...paperOf(e.credit.expenseId), ...own] : own;
    const all = e.salary && e.salary.paymentId !== e.id ? [...list, ...(by.get(e.salary.paymentId) ?? [])] : list;
    // One paper kept twice (a part's copy) — once.
    photos.set(keyOf(e), all.filter((m, i) => all.findIndex((x) => x.id === m.id || (!!m.sha256 && x.sha256 === m.sha256)) === i));
    const split = e.source === 'expense' ? e.splitId : splitOf.get(e.credit?.expenseId ?? '');
    const whole = split ? (parts.get(split) ?? []).reduce((s, x) => s + x.amountFils, 0) : 0;
    if (whole > e.amountFils && e.source === 'expense') wholes.set(keyOf(e), whole);
  }
  const scans = await db.media.where('ownerId').anyOf(media.map((m) => m.id)).toArray();
  const edges = new Map(scans.flatMap((m) => (m.slot === 'scan' && m.scan?.hand ? [[m.ownerId, m.id + JSON.stringify(m.scan.quad)] as const] : [])));
  return { photos, wholes, edges };
}

/* ---------- Words ---------- */

/** A note as long as a line can be: a whole receipt typed into one would not fit its page. */
const brief = (s: string | undefined, max = 180) => (s && [...s].length > max ? `${[...s].slice(0, max - 1).join('').trimEnd()}…` : s);

const money = (fils: number) => (fils < 0 ? `−${formatAed(-fils, DAY_LANG, false)}` : formatAed(fils, DAY_LANG, false));
const plus = (fils: number) => `+ ${money(fils)}`;
const minus = (fils: number) => `− ${money(fils)}`;

export function words(d: TrailData) {
  const k = wordsFor(d, DAY_LANG);
  const w = (key: string, o?: Record<string, unknown>) => k.t(`moneyTrail.pdf.${key}`, o);
  const cash = d.trail.purse === 'cash';
  const cars = d.trail.entry.orderId || d.trail.entry.vehicleId || d.jobs.length;
  /** «This car» only when the money was for a car (several — «These cars»). */
  const to = (x: NonNullable<TrailRow['to']>) => w(x === 'car' && d.jobs.length > 1 ? 'to.carsMine' : x === 'cars' && !cars ? 'to.carsAny' : `to.${x}`);
  /** What it was and whose: «Parts · Star Spares», «Credit paid · Moon Motors», «Advance · Imran». */
  const title = (e: LedgerEntry) => {
    if (e.source === 'closing') return w(e.kind === 'out' ? 'short' : 'over');
    if (e.source === 'income' && e.category === 'debt') return [k.label(e), k.person(d.customers.get(e.customerId ?? ''))].filter(Boolean).join(' · ');
    const shop = e.source === 'credit' ? (e.owedTo ?? e.vendor) : e.source === 'expense' ? (e.shop ?? e.vendor ?? e.owedTo) : undefined;
    return [e.source === 'credit' && !e.voucher ? w('debtPaid') : k.label(e), brief(shop, 90)].filter(Boolean).join(' · ');
  };
  const note = (e: LedgerEntry) => {
    // A debt paid: its note is the whole paper of the purchase in one line — the first positions, as the purchase's own line has them.
    const buy = e.source === 'credit' ? d.purchases.get(e.id) : undefined;
    const paper = buy && paperOf(buy);
    const own = e.source === 'expense' ? e.expenseNote : noteBesides(e);
    if (paper?.lines.length) return [positions({ ...e, lines: paper.lines }), brief(paper.note)].filter(Boolean).join(' · ');
    return [positions(e), brief(own)].filter((s): s is string => !!s && s !== e.vendor).join(' · ');
  };
  const who = (e: LedgerEntry) => k.jobWho(e.orderId, e.vehicleId, e.customerId);
  /** The money's own job: one — its number, car, customer; a debt paid at once — the customer, what went to each. */
  const mine = () => {
    const e = d.trail.entry;
    if (!d.spread) return [k.jobWho(e.orderId ?? d.jobs[0]?.id, e.vehicleId, e.customerId)].filter(Boolean);
    const list = d.spread.jobs.map((s) => `№${d.orders.get(s.orderId)?.number ?? '?'} ${money(s.fils)}`);
    const parts = [...list.slice(0, 8), ...(list.length > 8 ? [w('spreadMore', { n: list.length - 8 })] : []), ...(d.spread.historyFils ? [w('history', { sum: money(d.spread.historyFils) })] : []), ...(d.spread.restFils ? [w('rest', { sum: money(d.spread.restFils) })] : [])];
    return [k.person(d.customers.get(e.customerId ?? d.jobs[0]?.customerId ?? '')), w('spread', { list: parts.join('; ') })].filter(Boolean);
  };
  return { ...k, w, cash, to, title, note, who, mine };
}

/** The paper's every word; `pics` — the photos by their ids, those that could be had. */
export function trailView(d: TrailData, pics: ReadonlyMap<string, string> = new Map(), made = nowIso()): MoneyTrailView {
  const { trail: t, invoice } = d;
  const { w, cash, to, title, note, who, mine, label, way, wayKey } = words(d);
  const album = new Album(new Map([...d.photos].map(([id, list]) => [id, list.flatMap((m) => pics.get(m.id) ?? [])])));
  const dayWord = (day: string) => `${new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Asia/Dubai' }).format(new Date(`${day}T12:00:00+04:00`))}, ${formatDate(day)}`;
  const picsOf = (e: LedgerEntry, sum: string) => album.of(keyOf(e), () => ({ title: `${title(e)} · ${sum}`, sub: [formatDate(e.date), who(e)].filter(Boolean).join(' · ') }));

  const head = t.entry;
  const paidFor = mine();
  // The photos are numbered as they stand on the paper: the money's own, what is not paid yet, then the lines.
  const inPics = picsOf(head, plus(head.amountFils));
  const unpaidPics = new Map(t.unpaid.map(({ e }) => [e.id, picsOf(e, money(e.amountFils))]));
  const today = dubaiDate(made);
  const leftLabel = cash ? (t.till >= today ? w('leftCash') : w('leftCashAt', { day: formatDate(t.till) })) : w('left');

  const line = (r: TrailRow): TrailLine => {
    const e = r.e;
    const whole = d.wholes.get(keyOf(e));
    const sum = e.kind === 'in' ? plus(e.amountFils) : minus(e.amountFils);
    return {
      title: title(e),
      sub: [
        who(e),
        note(e),
        e.source === 'closing' && e.closing ? w('counted', { sum: money(e.closing.actualFils) }) : '',
        whole ? w('part', { sum: money(whole) }) : '',
        cash || !e.method || e.source === 'closing' ? '' : way(wayKey(e)),
        r.earlierFils ? w('earlier', { sum: money(r.earlierFils) }) : '',
      ].filter(Boolean),
      ...(r.to === 'car' ? { mine: to('car') } : {}),
      amount: sum,
      tone: e.kind === 'in' ? 'in' : 'out',
      left: money(r.leftFils),
      low: r.leftFils < 0,
      pics: picsOf(e, sum),
    };
  };
  const days: MoneyTrailView['days'] = [];
  for (const r of t.rows) {
    const day = dayWord(r.e.date);
    const last = days.at(-1);
    if (last?.day === day) last.rows.push(line(r));
    else days.push({ day, rows: [line(r)] });
  }
  const most = Math.max(1, ...t.groups.map((g) => g.fils));
  // More than «received − paid out» in it: the figures one under another, as a sum on paper.
  const extra = t.beforeFils || t.otherInFils || t.countFils || t.earlierFils;
  return {
    garage: d.settings.name,
    logo: d.settings.logoDataUrl,
    title: w('title'),
    from: `${formatDate(head.date)} –`,
    till: formatDate(t.till),
    made: w('made', { at: formatDateTime(made) }),
    received: {
      label: w('received'),
      sum: `${plus(head.amountFils)} AED`,
      sub: [
        [formatDate(head.date), label(head), head.method ? way(wayKey(head)) : ''].filter(Boolean).join(' · '),
        ...paidFor,
        invoice ? w(invoice.dueFils <= 0 ? 'invoicePaid' : invoice.closed === 'owner' ? 'invoiceOwner' : invoice.closed ? 'invoiceWaived' : 'invoiceDue', { no: invoice.number, total: money(invoice.totalFils), due: money(invoice.dueFils) }) : '',
        note(head),
      ].filter(Boolean),
      pics: inPics,
    },
    tiles: [
      { label: w('received'), value: plus(head.amountFils), tone: 'in' },
      { label: w('out'), value: t.outFils ? minus(t.outFils) : money(0), tone: 'out' },
      { label: leftLabel, value: money(t.leftFils), tone: t.leftFils < 0 ? 'out' : 'ink' },
    ],
    ...(extra
      ? {
          math: [
            ...(t.beforeFils ? [{ label: w('before'), value: money(t.beforeFils), tone: t.beforeFils < 0 ? ('out' as const) : ('ink' as const) }] : []),
            { label: w('received'), value: plus(head.amountFils), tone: 'in' as const, main: true },
            ...(t.otherInFils ? [{ label: w('other'), value: plus(t.otherInFils), tone: 'in' as const }] : []),
            ...(t.earlierFils ? [{ label: w('earlierIn'), value: plus(t.earlierFils), tone: 'in' as const }] : []),
            { label: w('out'), value: t.outFils ? minus(t.outFils) : money(0), tone: 'out' as const },
            ...(t.countFils ? [{ label: w('count'), value: t.countFils < 0 ? minus(-t.countFils) : plus(t.countFils), tone: t.countFils < 0 ? ('out' as const) : ('in' as const) }] : []),
          ],
        }
      : {}),
    ...(t.groups.length > 1 ? { where: { title: w('where'), rows: t.groups.map((g) => ({ label: to(g.to), value: money(g.fils), part: g.fils / most, mine: g.to === 'car' })) } } : {}),
    ...(t.unpaid.length
      ? {
          unpaid: {
            title: w(d.jobs.length > 1 ? 'unpaidMany' : 'unpaid'),
            sub: w('unpaidSub'),
            total: money(t.unpaidFils),
            rows: t.unpaid.map(({ e, leftFils }) => {
              const whole = d.wholes.get(keyOf(e));
              return {
                title: title(e),
                sub: [
                  [formatDate(e.date), d.jobs.length > 1 ? who(e) : ''].filter(Boolean).join(' · '),
                  note(e),
                  whole ? w('part', { sum: money(whole) }) : '',
                  leftFils !== e.amountFils ? w('unpaidPart', { total: money(e.amountFils), paid: money(e.amountFils - leftFils) }) : '',
                ].filter(Boolean),
                left: money(leftFils),
                pics: unpaidPics.get(e.id) ?? [],
              };
            }),
          },
        }
      : {}),
    list: { title: w('list'), what: w('what'), amount: w('amount'), left: w('left') },
    ...(t.beforeFils ? { before: { title: w('before'), left: money(t.beforeFils) } } : {}),
    first: { title: `${w('received')} · ${label(head)}`, sub: paidFor, amount: plus(head.amountFils), tone: 'in', left: money(t.startFils), low: t.startFils < 0, pics: [] },
    firstDay: dayWord(head.date),
    days,
    ...(t.rows.length ? {} : { nothing: w('nothing') }),
    end: { title: leftLabel, left: money(t.leftFils) },
    ...(album.list.length ? { photos: { title: w('photos'), list: album.list } } : {}),
    footer: w(cash ? 'footerCash' : 'footerBank'),
    page: w('page', { p: '{{p}}', n: '{{n}}' }),
  };
}

/** The words with the file: what came, what went and on what, what is left, what is still not paid for this car. */
export function trailText(d: TrailData): string {
  const { trail: t } = d;
  const { t: tr, w, cash, to, mine } = words(d);
  const m = (k: string, o?: Record<string, unknown>) => tr(`moneyTrail.msg.${k}`, o);
  const text = (short: boolean) =>
    [
      m('title', { sum: formatAed(t.entry.amountFils, DAY_LANG), day: formatDate(t.entry.date) }),
      ...(short ? [] : mine()),
      '',
      // Every figure the last one is made of, as the paper has them: the owner reads this first.
      ...(t.beforeFils ? [`${w('before')}: ${money(t.beforeFils)}`] : []),
      ...(t.otherInFils ? [`${w('other')}: ${plus(t.otherInFils)}`] : []),
      ...(t.earlierFils ? [`${w('earlierIn')}: ${plus(t.earlierFils)}`] : []),
      m('out', { sum: money(t.outFils), day: formatDate(t.till) }),
      ...t.groups.map((g) => `• ${to(g.to)} — ${money(g.fils)}`),
      ...(t.countFils ? [`${w('count')}: ${t.countFils < 0 ? minus(-t.countFils) : plus(t.countFils)}`] : []),
      m(cash ? 'leftCash' : 'left', { sum: money(t.leftFils) }),
      ...(cash ? [] : [m('bank')]),
      ...(t.unpaidFils ? ['', m(d.jobs.length > 1 ? 'unpaidMany' : 'unpaid', { sum: money(t.unpaidFils) })] : []),
      '',
      m('more'),
    ].join('\n');
  const whole = text(false);
  return fitsCaption(whole) ? whole : text(true);
}

/** Lines with no photo of their paper — the owner would ask: what the manager adds before he sends. Not the staff's money, not cash handed over. */
export const trailNoReceipt = (d: TrailData): LedgerEntry[] =>
  [...d.trail.rows.map((r) => r.e), ...d.trail.unpaid.map((x) => x.e)].filter((e) => (e.source === 'expense' || (e.source === 'credit' && !e.voucher)) && !e.salary && !d.photos.get(keyOf(e))?.length);

export const trailKey = keyOf;

/** What the paper and the message say, and with which photos: the same — the file made of it is still right. */
export function trailMark(d: TrailData): string {
  const pics = new Map([...d.photos.values()].flat().map((m) => [m.id, m.id + (d.edges.get(m.id) ?? '')]));
  return JSON.stringify(trailView(d, pics, `${dubaiDate()}T08:00:00.000Z`)) + trailText(d);
}

/* ---------- The file ---------- */

/** More photos than this in one file — each at a card's size (1080 px): a month of receipts at full size is more than a phone holds. */
const FULL_PHOTOS = 40;

export interface TrailFile {
  pdf: PdfFile;
  /** Photos that could not be had now (no link with the garage's server): the file is without them. */
  missing: number;
}

/** `kept` — the pictures read for the file before (the sheet makes it again after each photo added); those not in it any more are let go. */
export async function trailFile(d: TrailData, kept = new Map<string, string>()): Promise<TrailFile> {
  const pics = new Map<string, string>();
  const media = [...new Map([...d.photos.values()].flat().map((m) => [m.id, m])).values()];
  const small = media.length > FULL_PHOTOS;
  const keep = new Set<string>();
  const [{ renderMoneyTrail }] = await Promise.all([
    import('../pdf/moneyTrail'),
    inLanes(media, 3, async (m) => {
      const key = `${m.id}|${small}|${d.edges.get(m.id) ?? ''}`;
      keep.add(key);
      const src = kept.get(key) ?? (await pictureOf(m, small).catch(() => undefined));
      if (!src) return;
      pics.set(m.id, src);
      kept.set(key, src);
    }),
  ]);
  for (const key of kept.keys()) if (!keep.has(key)) kept.delete(key);
  const { w } = words(d);
  const blob = await renderMoneyTrail(trailView(d, pics));
  const e = d.trail.entry;
  const car = d.spread ? undefined : d.vehicles.get(e.vehicleId ?? d.jobs[0]?.vehicleId ?? '');
  return { pdf: { blob, filename: documentName([w('file'), money(e.amountFils), formatDate(e.date).replace(/\//g, '-')].join(' - '), car) }, missing: media.length - pics.size };
}

/** The PDF straight from the operation's sheet, up to now. */
export async function trailPdf(ref: { source: LedgerSource; id: string }): Promise<PdfFile | undefined> {
  const d = await loadTrailData(ref);
  return d && (await trailFile(d)).pdf;
}
