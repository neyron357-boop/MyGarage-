import { db } from '../db/db';
import { dubaiDate, formatDate, formatDateTime, monthWord, nowIso, shiftDay } from '../domain/dates';
import { DAY_WAYS, dayReport, wayOf, type DayCheckKind, type DayEntry, type DayJob, type DayReport, type DayWay } from '../domain/dayReport';
import { incomeCategoryName } from '../domain/incomeCategories';
import { noteBesides, type LedgerEntry } from '../domain/ledger';
import { formatAed } from '../domain/money';
import { formatPlate } from '../domain/plates';
import type { Customer, ExpenseCategory, IncomeCategory, Lang, Media, Order, Settings, Vehicle } from '../domain/types';
import { tFor } from '../i18n';
import type { DayDebtBox, DayJobRow, DayMoveRow, DayPhoto, DayPic, DayTile, DayView, DayWayKey, Tone } from '../pdf/dayReport';
import { loadCompanyDebts, loadDebtors } from './debts';
import type { PdfFile } from './documents';
import { loadIncomeCategories } from './incomeCategories';
import { inLanes } from './lanes';
import { loadLedger } from './ledger';
import { cardBlob, mediaBlob } from './media';
import { paperKindOf, paperPageBlob } from './paperScan';
import { getSettings } from './settings';
import { wholeTable } from './tableCache';
import { blobBase64 } from './waOutbox';
import { expenseCatName } from '../domain/expenseCats';

/*
 * The day's money for the owner (v1.90; v1.90.1 — the user: «максимально по-простому… движение денег в хронологическом порядке…
 * мини-превью фотографий… детализации внизу… всё на английском»): its numbers (domain/dayReport.ts — from the money book and the
 * jobs) read from the device, the photos of its lines brought at the size they are kept, said in words — the PDF and its message in
 * English (the owner's report), the sheet's figures in the manager's language —, drawn as a PDF (pdf/dayReport.tsx). Made when
 * asked — the sheet in «Деньги», and the evening's summary to the boss (services/dailySummary.ts) — never kept: a PDF made again
 * later has what the books have then.
 */

/** The report's language: English (the owner's — the user: «всё на английском, не нужно добавлять русский»). */
export const DAY_LANG: Lang = 'en';

export interface DayData {
  r: DayReport;
  settings: Settings;
  orders: Map<string, Order>;
  vehicles: Map<string, Vehicle>;
  customers: Map<string, Customer>;
  cats: ExpenseCategory[];
  incomeCats: IncomeCategory[];
}

export async function loadDay(day = dubaiDate()): Promise<DayData> {
  const [
    settings,
    book,
    orders,
    invoices,
    items,
    payments,
    incomes,
    closings,
    debts,
    movements,
    creditPayments,
    expenses,
    cats,
    incomeCats,
    vehicles,
    customers,
    debtors,
    credits,
  ] = await Promise.all([
    getSettings(),
    loadLedger(),
    wholeTable(db.orders),
    wholeTable(db.invoices),
    wholeTable(db.items),
    wholeTable(db.payments),
    wholeTable(db.incomes),
    wholeTable(db.cashClosings),
    wholeTable(db.debts),
    wholeTable(db.cashMovements),
    wholeTable(db.creditPayments),
    wholeTable(db.expenses),
    wholeTable(db.expenseCategories),
    loadIncomeCategories(),
    wholeTable(db.vehicles),
    wholeTable(db.customers),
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
  // Only the lines the report shows are looked at for their signatures.
  const shown = book.entries.filter((e) => e.date === day || (e.date < day && dubaiDate(typedAt.get(`${e.source} ${e.id}`) ?? e.date) === day));
  const ids = shown.map((e) => e.id);
  const signatures = ids.length ? await db.media.where('ownerId').anyOf(ids).toArray() : [];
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
    debts,
    customers: new Map(customers.map((c) => [c.id, c])),
    typedAt,
    signed,
    owed: { customersFils: debtors.reduce((s, d) => s + d.totalFils, 0), customers: debtors.length, weFils: credits.reduce((s, c) => s + c.leftFils, 0), we: credits.length },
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

/* ---------- The photos of the day's lines ---------- */

/** A receipt, a slip, a transfer's screenshot, a part; the receiver's signature. */
export const isPicture = (m: Media) => (m.kind === 'photo' && (m.slot === 'receipt' || m.slot === 'proof')) || m.slot === 'signature';
export const pictureOrder = (a: Media, b: Media) =>
  Number(b.slot === 'receipt') - Number(a.slot === 'receipt') ||
  Number(a.slot === 'signature') - Number(b.slot === 'signature') ||
  a.createdAt.localeCompare(b.createdAt) ||
  a.id.localeCompare(b.id);

/** A file the PDF takes in as it is (JPEG or PNG — the photos and signatures the app keeps), as a picture's address. */
export async function asPicture(b: Blob): Promise<string | undefined> {
  const h = new Uint8Array(await b.slice(0, 4).arrayBuffer());
  const mime = h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff ? 'image/jpeg' : h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47 ? 'image/png' : undefined;
  return mime ? `data:${mime};base64,${await blobBase64(b)}` : undefined;
}

export const within = <T>(ms: number, p: Promise<T>) => Promise.race([p, new Promise<undefined>((ok) => setTimeout(() => ok(undefined), ms))]);

/**
 * A photo at the size it is kept — what the owner zooms into: a paper — its scan (straight and white, as the app shows it; «Фото»
 * picked for it — the photo), else the photo itself (here, or from the server); none there — its card (1080). `card` (v1.141) — the card
 * first: a file with dozens of photos; `page` (v1.142) — the scan at that size, as the app shows it: the owner's video.
 */
export async function pictureOf(m: Media, card: boolean | 'page' = false): Promise<string | undefined> {
  const kind = paperKindOf(m);
  const tries: (() => Promise<Blob | undefined>)[] = [...(card === 'page' && kind ? [() => paperPageBlob(m.id, kind, 'card')] : []), ...(card ? [() => cardBlob(m.id)] : []), ...(kind ? [() => paperPageBlob(m.id, kind, 'full')] : []), () => mediaBlob(m.id), () => cardBlob(m.id)];
  for (const t of tries) {
    const b = await within(20_000, t()).catch(() => undefined);
    const src = b && (await asPicture(b).catch(() => undefined));
    if (src) return src;
  }
  return undefined;
}

/** The photos of the day's lines (and of what was bought on credit, and typed today for an earlier day), each line's in order. */
export async function loadDayPictures(d: DayData): Promise<Map<string, string[]>> {
  return picturesOf([...d.r.moves, ...d.r.credits, ...d.r.late].map((x) => x.e));
}

/**
 * The pictures of lines of the book (v1.96 — the Money Tracker's PDF too): each line's receipts and proofs, the employee's
 * signature under a salary — a scan as the app shows a paper, else the photo as it is kept; a file once.
 */
export async function picturesOf(entries: Pick<LedgerEntry, 'id' | 'source' | 'salary'>[]): Promise<Map<string, string[]>> {
  const owners = new Map<string, string>();
  for (const e of entries) {
    if (e.source === 'closing') continue;
    owners.set(e.id, e.id);
    // An employee's signature is kept under his payment.
    if (e.salary) owners.set(e.salary.paymentId, e.id);
  }
  const out = new Map<string, string[]>();
  if (!owners.size) return out;
  const media = (
    await db.media
      .where('ownerId')
      .anyOf([...owners.keys()])
      .toArray()
  )
    .filter(isPicture)
    .sort(pictureOrder);
  const got = new Map<string, string>();
  await inLanes(media, 3, async (m) => {
    const src = await pictureOf(m).catch(() => undefined);
    if (src) got.set(m.id, src);
  });
  for (const m of media) {
    const src = got.get(m.id);
    const id = owners.get(m.ownerId);
    if (!src || !id) continue;
    const list = out.get(id) ?? [];
    // The same file twice (a split expense's parts share one receipt) — once.
    if (!list.includes(src)) list.push(src);
    out.set(id, list);
  }
  return out;
}

/* ---------- Words ---------- */

/** «1,240.00» — the same in both languages (DESIGN.md). */
const money = (fils: number) => formatAed(fils, 'en', false);
const signedMoney = (fils: number) => (fils < 0 ? `−${money(-fils)}` : money(fils));
/** Zero is just 0.00 — no sign before it. */
const plus = (fils: number) => (fils ? `+ ${money(fils)}` : money(0));
const minus = (fils: number) => (fils ? `− ${money(fils)}` : money(0));

/** The words of the day for one language: what a line of the book is called, whose it is, how it was paid. */
export function wordsFor(d: Pick<DayData, 'orders' | 'vehicles' | 'customers' | 'cats' | 'incomeCats'>, lang: Lang) {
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
    if (e.source === 'payment') return t(e.category === 'refund' ? 'cashReason.refund' : e.category === 'prepayment' ? 'cashReason.prepayment' : 'cashReason.order_payment');
    if (e.source === 'income') {
      if (e.category === 'debt') return t('cashReason.debt_payment');
      const c = d.incomeCats.find((x) => x.code === e.category);
      return c ? incomeCategoryName(c, lang) : t(`income.category.${e.category}`, { defaultValue: t('income.category.other') });
    }
    if (e.source === 'credit') return t(e.voucher ? 'voucher.paid' : 'cashReason.credit_payment');
    if (e.source === 'closing') return w('count');
    if (e.source === 'movement') return e.category === 'collection' ? w('handed') : t(`cashReason.${e.category}`);
    const c = d.cats.find((x) => x.id === e.category);
    return c ? expenseCatName(c, lang) : t('ledger.out');
  };
  const wayKey = (e: LedgerEntry): DayWayKey => (e.purse === 'credit' ? 'credit' : wayOf(e));
  const way = (k: DayWayKey) => w(`way.${k}`);
  /** «№401 · Toyota Camry · Dubai A 12345 · Ahmed». */
  const jobWho = (orderId?: string, vehicleId?: string, customerId?: string) => {
    const o = orderId ? d.orders.get(orderId) : undefined;
    const v = d.vehicles.get(vehicleId ?? o?.vehicleId ?? '');
    const c = d.customers.get(customerId ?? o?.customerId ?? '');
    return [o ? `№${o.number}` : '', car(v), plate(v), person(c)].filter(Boolean).join(' · ');
  };
  return { t, w, car, plate, person, label, wayKey, way, jobWho };
}

type Words = ReturnType<typeof wordsFor>;

/** The receipt's positions, short: «PADS × 2 · DISC · OIL FILTER (+3)». */
export function positions(e: LedgerEntry): string {
  const lines = e.lines ?? [];
  if (!lines.length) return '';
  const head = lines.slice(0, 4).map((l) => (l.qty > 1 ? `${l.name} × ${l.qty}` : l.name));
  return head.join(' · ') + (lines.length > 4 ? ` (+${lines.length - 4})` : '');
}

/** Numbers the photos as they first come in the report (the same file — one number, one page). */
export class Album {
  list: DayPhoto[] = [];
  private bySrc = new Map<string, number>();
  constructor(private pics: ReadonlyMap<string, string[]>) {}
  of(id: string, row: () => { title: string; sub: string }): DayPic[] {
    return (this.pics.get(id) ?? []).map((src) => {
      let n = this.bySrc.get(src);
      if (!n) {
        n = this.list.length + 1;
        this.bySrc.set(src, n);
        this.list.push({ n, src, ...row() });
      }
      return { n, src };
    });
  }
}

/** A money of the day as a line: what and whose it was, its way, the sum, the cash in hand after it (a cash line), its photos. */
function moveRow(x: DayEntry, d: DayData, k: Words, album: Album, opts: { cash?: boolean; time?: string } = {}): DayMoveRow {
  const e = x.e;
  const sub: string[] = [];
  let title = k.label(e);
  if (e.source === 'closing' && e.closing) {
    const diff = e.closing.diffFils;
    sub.push(k.w(diff < 0 ? 'countShort' : diff > 0 ? 'countOver' : 'countEven', { sum: money(e.closing.actualFils), diff: money(Math.abs(diff)) }));
    if (e.note) sub.push(k.w('why', { text: e.note }));
  } else if (e.source === 'payment') {
    const who = k.jobWho(e.orderId, e.vehicleId, e.customerId);
    if (who) sub.push(who);
    if (x.job)
      sub.push(
        x.job.invoiceNo
          ? k.w(x.job.dueFils > 0 ? 'jobLeft' : 'jobPaid', { no: x.job.invoiceNo, total: money(x.job.invoiceFils ?? 0), due: money(x.job.dueFils) })
          : k.w('noInvoice'),
      );
  } else if (e.source === 'income' && e.category === 'debt') {
    const who = k.person(d.customers.get(e.customerId ?? ''));
    if (who) title = `${title} · ${who}`;
    const parts = (x.spread ?? []).map((s) => {
      const o = d.orders.get(s.orderId);
      return [o ? `№${o.number}` : '', k.car(d.vehicles.get(o?.vehicleId ?? '')), money(s.fils)].filter(Boolean).join(' ');
    });
    if (x.historyFils) parts.push(k.w('history', { sum: money(x.historyFils) }));
    if (parts.length) sub.push(k.w('spread', { list: parts.join('; ') }));
    const note = noteBesides(e);
    if (note) sub.push(note);
  } else {
    // Whose: the employee or the seller, the one owed; then the job, its car and customer.
    // v1.111 (№127): bought on credit — the shop in the title; the one owed, when it is not the shop, under it.
    const credit = e.source === 'expense' && e.purse === 'credit';
    const owed = credit && e.owedTo && (!e.vendor || e.shop) ? k.w('oweTo', { name: e.owedTo }) : '';
    const to = credit ? (e.shop ?? (e.vendor ? (e.owedTo ?? e.vendor) : '')) : e.owedTo ? k.w('owedTo', { name: e.owedTo }) : (e.vendor ?? '');
    if (to) title = `${title} · ${to}`;
    const who = k.jobWho(e.orderId, e.vehicleId, e.customerId);
    if (who) sub.push(who);
    const said = [owed, positions(e), e.source === 'expense' ? e.expenseNote : noteBesides(e)].filter((s): s is string => !!s && s !== e.vendor);
    if (said.length) sub.push(said.join(' · '));
    // v1.93: bought on credit today and paid off today — both said on its line: taken, paid today, left.
    if (x.credit && x.credit.paidTodayFils > 0) sub.push(k.w('creditToday', { taken: money(e.amountFils), paid: money(x.credit.paidTodayFils), left: money(x.credit.leftFils) }));
    else if (e.purse === 'credit' && e.leftFils !== undefined && e.leftFils !== e.amountFils) sub.push(k.w('creditLeft', { sum: money(e.leftFils) }));
    if (x.paysToday) sub.push(k.w('paysToday'));
  }
  const closing = e.source === 'closing';
  // Bought on credit: no money moved — its sum without a sign (v1.93: «−500» twice read as the expense counted twice).
  const amount = closing ? (e.amountFils ? (e.kind === 'in' ? plus(e.amountFils) : minus(e.amountFils)) : money(0)) : e.purse === 'credit' ? money(e.amountFils) : e.kind === 'in' ? plus(e.amountFils) : minus(e.amountFils);
  const tone: Tone = e.purse === 'credit' ? 'credit' : closing && !e.amountFils ? 'dim' : e.kind === 'in' ? 'in' : 'out';
  const wk = k.wayKey(e);
  const time = opts.time ?? x.time;
  const pics = album.of(e.id, () => ({ title, sub: [time, amount, sub[0]].filter(Boolean).join(' · ') }));
  return {
    time,
    way: wk,
    wayLabel: [k.way(wk), e.ownerWay && k.way(e.ownerWay).toLowerCase()].filter(Boolean).join(' · '),
    title,
    sub: sub.slice(0, 3),
    // A signature under an employee's money is its picture; one missing is the manager's to get before he sends (`dayChecks`).
    ...(x.credit ? { flag: x.credit.leftFils <= 0 ? { text: k.w('creditPaid'), tone: 'good' as Tone } : { text: k.w('creditLeft', { sum: money(x.credit.leftFils) }), tone: 'credit' as Tone } } : {}),
    amount,
    tone,
    ...(opts.cash && e.purse === 'cash' ? { cash: signedMoney(e.cashAfter), cashTone: e.cashAfter < 0 ? ('bad' as Tone) : ('ink' as Tone) } : {}),
    pics,
  };
}

function jobRow(j: DayJob, d: DayData, k: Words): DayJobRow {
  const o = j.order;
  const v = d.vehicles.get(o.vehicleId);
  const paper = j.invoice ?? j.issued.find((i) => i.type !== 'credit_note');
  // v1.93: left on credit today and paid back before the day was out — both said.
  const backToday = !!j.debtToday && j.debtToday.leftFils <= 0 && j.how === 'paid';
  const status = backToday ? k.w('how.debtBack') : j.how === 'debt' && j.debtDue ? k.w('how.debtTill', { day: formatDate(j.debtDue).slice(0, 5) }) : k.w(`how.${j.how}`);
  // «No charge» is grey, not red (v1.97): a job closed without payment is the manager's decision, said with its reason in his message.
  const statusTone: Tone = j.how === 'paid' ? 'good' : j.how === 'debt' ? 'credit' : j.how === 'waiting' ? 'warn' : 'dim';
  return {
    car: [`№${o.number}`, k.car(v)].filter(Boolean).join(' · '),
    sub: [k.plate(v), k.person(d.customers.get(o.customerId))].filter(Boolean).join(' · '),
    invoice: paper?.number ?? '—',
    total: j.invoice ? money(j.totalFils) : '—',
    paid: money(j.paidFils),
    left: money(j.dueFils),
    leftTone: j.dueFils > 0 && j.how !== 'waived' && j.how !== 'owner' ? 'credit' : 'dim',
    status,
    statusTone,
  };
}

/** What came and went by each way: the cash first — what is in hand —, then the others that moved today. */
function tiles(r: DayReport, k: Words): DayTile[] {
  const { w } = k;
  const list: DayTile[] = [];
  const cashSub = [w('tile.start', { sum: signedMoney(r.cash.start) }), w('tile.inOut', { in: plus(r.cash.inFils), out: minus(r.cash.outFils) })];
  if (r.cash.closing && r.cash.diffFils) cashSub.push(w(r.cash.diffFils < 0 ? 'tile.short' : 'tile.over', { sum: money(Math.abs(r.cash.diffFils)) }));
  else if (!r.cash.closing) cashSub.push(r.cash.still ? w('still', { day: formatDate(r.cash.still).slice(0, 5) }) : w('tile.notCounted'));
  list.push({ way: 'cash', label: w('tile.cash'), value: signedMoney(r.cash.end), tone: r.cash.end < 0 ? 'bad' : 'ink', sub: cashSub });
  for (const x of DAY_WAYS.filter((x): x is Exclude<DayWay, 'cash'> => x !== 'cash')) {
    const inF = r.money.in[x];
    const outF = r.money.out[x];
    if (!inF && !outF) continue;
    const owner = x === 'outside';
    const sub = inF ? [w(owner ? 'tile.ownerGot' : 'tile.got')] : [w(owner ? 'tile.ownerPaid' : 'tile.paid')];
    if (inF && outF) sub.push(w(owner ? 'tile.ownerPaidSum' : 'tile.paidSum', { sum: minus(outF) }));
    list.push({ way: x, label: k.way(x), value: inF ? plus(inF) : minus(outF), tone: inF ? 'in' : 'out', sub });
  }
  return list;
}

/** The PDF's every word and figure, in one language; `pics` — the lines' photos (`loadDayPictures`). */
export function dayView(d: DayData, lang: Lang, made = nowIso(), pics: ReadonlyMap<string, string[]> = new Map()): DayView {
  const k = wordsFor(d, lang);
  const { r } = d;
  const { w } = k;
  const album = new Album(pics);
  const closing = r.cash.closing;
  // (counted the next morning — v1.153: its day is said too)
  const time = (iso: string) => (dubaiDate(iso) === r.day ? formatDateTime(iso).slice(11) : formatDateTime(iso).replace(/\/\d{4}/, ''));

  // The day as it went: the cash at its start, every money, the cash at its end.
  const rows: DayMoveRow[] = [
    { time: '', title: w('start'), sub: [], tone: 'ink', cash: signedMoney(r.cash.start), cashTone: r.cash.start < 0 ? 'bad' : 'ink', pics: [], edge: true },
  ];
  for (const x of r.moves) rows.push(moveRow(x, d, k, album, { cash: true }));
  if (!r.moves.length) rows.push({ time: '', title: w('nothing'), sub: [], tone: 'dim', pics: [] });
  rows.push({
    time: '',
    title: w('end'),
    sub: [
      closing ? (r.cash.closings > 1 ? w('countedTimes', { n: r.cash.closings, time: time(closing.closedAt) }) : w('counted', { time: time(closing.closedAt) })) : r.cash.still ? w('still', { day: formatDate(r.cash.still).slice(0, 5) }) : w('notCounted'),
    ],
    tone: 'ink',
    cash: signedMoney(r.cash.end),
    cashTone: r.cash.end < 0 ? 'bad' : 'ink',
    pics: [],
    edge: true,
  });

  const b = r.debts;
  const owedUs: DayDebtBox = {
    title: w('owedUs'),
    value: money(b.customersFils),
    tone: b.customersFils ? 'credit' : 'ink',
    count: b.customers ? w('clients', { count: b.customers }) : undefined,
    lines: [],
  };
  for (const j of r.jobs.filter((j) => j.left && (j.debtToday || j.how === 'debt'))) {
    const o = j.order;
    const who = [`№${o.number}`, k.car(d.vehicles.get(o.vehicleId)), k.person(d.customers.get(o.customerId))].filter(Boolean).join(' · ');
    // v1.93: paid back the same day — the debt and its payment both stay in sight, the line says it is closed.
    if (j.debtToday && j.debtToday.leftFils <= 0) owedUs.lines.push({ text: w('newDebtBack', { who }), value: plus(j.debtToday.fils), tone: 'good' });
    else owedUs.lines.push({ text: j.debtDue ? w('newDebtTill', { who, day: formatDate(j.debtDue).slice(0, 5) }) : w('newDebt', { who }), value: plus(j.debtToday?.fils ?? j.dueFils), tone: 'credit' });
  }
  if (b.paidFils) owedUs.lines.push({ text: w('debtPaid'), value: minus(b.paidFils), tone: 'in' });
  const weOwe: DayDebtBox = { title: w('weOwe'), value: money(b.weFils), tone: b.weFils ? 'credit' : 'ink', count: b.we ? w('credits', { count: b.we }) : undefined, lines: [] };
  if (b.takenFils) weOwe.lines.push({ text: w('taken'), value: plus(b.takenFils), tone: 'credit' });
  if (b.paidOffFils) weOwe.lines.push({ text: w('paidOff'), value: minus(b.paidOffFils), tone: 'out' });
  // v1.93: what is left of today's purchases on credit — 0 with ✅ when all were paid off today.
  if (b.takenFils && b.takenPaidFils) weOwe.lines.push({ text: b.takenLeftFils ? w('takenLeft') : w('takenAllPaid'), value: money(b.takenLeftFils), tone: b.takenLeftFils ? 'credit' : 'good' });

  const weekday = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { weekday: 'long', timeZone: 'Asia/Dubai' }).format(new Date(`${r.day}T12:00:00+04:00`));
  const credits = r.credits.map((x) => moveRow(x, d, k, album));
  const late = r.late.map((x) => moveRow(x, d, k, album, { time: formatDate(x.e.date).slice(0, 5) }));
  return {
    garage: d.settings.name,
    logo: d.settings.logoDataUrl,
    title: w('title'),
    weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    date: formatDate(r.day),
    made: w('made', { at: formatDateTime(made) }),
    tiles: tiles(r, k),
    totals: [
      { label: w('totalIn'), value: plus(r.money.inFils), tone: r.money.inFils ? 'in' : 'dim' },
      { label: w('totalOut'), value: minus(r.money.outFils), tone: r.money.outFils ? 'out' : 'dim' },
    ],
    moves: { title: w('movesTitle'), sub: w('movesSub'), rows },
    details: w('details'),
    jobs: r.jobs.length ? { title: w('jobsTitle'), rows: r.jobs.map((j) => jobRow(j, d, k)) } : undefined,
    debts: { title: w('debtsTitle'), boxes: [owedUs, weOwe] },
    credits: credits.length ? { title: w('creditsTitle'), sub: w('creditsSub'), rows: credits } : undefined,
    late: late.length ? { title: w('lateTitle'), sub: w('lateSub'), rows: late } : undefined,
    photos: album.list.length ? { title: w('photosTitle'), list: album.list } : undefined,
    cols: {
      time: w('col.time'),
      way: w('col.way'),
      what: w('col.what'),
      amount: w('col.amount'),
      cash: w('col.cash'),
      day: w('col.day'),
      car: w('col.car'),
      invoice: w('col.invoice'),
      paid: w('col.paid'),
      left: w('col.left'),
      status: w('col.status'),
    },
    footer: w('footer'),
    page: w('page', { p: '{{p}}', n: '{{n}}' }),
  };
}

/** The message with the PDF (English, the owner's): the cash in hand, what came by each way, in and out — the PDF for the rest. */
export function dayText(d: DayData): string {
  const t = tFor(DAY_LANG);
  const m = (k: string, o?: Record<string, unknown>) => t(`dayReport.msg.${k}`, o);
  const { r } = d;
  const why = r.cash.diffFils && r.cash.closing?.comment?.trim() ? m('reason', { text: r.cash.closing.comment.trim() }) : '';
  const box = r.cash.closing
    ? [m('counted'), r.cash.diffFils < 0 ? m('short', { sum: money(-r.cash.diffFils) }) : r.cash.diffFils > 0 ? m('over', { sum: money(r.cash.diffFils) }) : '']
        .filter(Boolean)
        .join(', ') + (why ? ` (${why})` : '')
    : r.cash.still
      ? m('still', { day: formatDate(r.cash.still).slice(0, 5) })
      : m('notCounted');
  const lines = [m('title', { date: formatDate(r.day) }), `${m('cash', { sum: signedMoney(r.cash.end) })} — ${box}`];
  for (const x of DAY_WAYS.filter((x) => x !== 'cash')) {
    const inF = r.money.in[x];
    const outF = r.money.out[x];
    if (inF || outF) lines.push(`${m(`way.${x}`)}: ${[inF ? plus(inF) : '', outF ? minus(outF) : ''].filter(Boolean).join(' · ')}`);
  }
  lines.push(m('total', { in: plus(r.money.inFils), out: minus(r.money.outFils) }));
  // v1.93: taken on credit today — and paid off today, said so (the payment is in «Out» once; the purchase moved no money).
  const d0 = r.debts;
  if (d0.takenFils) lines.push(d0.takenPaidFils && !d0.takenLeftFils ? m('creditDone', { taken: money(d0.takenFils) }) : m('credit', { taken: money(d0.takenFils), paid: money(d0.takenPaidFils), left: money(d0.takenLeftFils) }));
  // v1.97 (the owner's questions in the chats — «He transfer?», «Where did you buy?», «Card or cash?», «For which car?»): every
  // money of the day, a line each — whose, for which car, how much, how; the receipts stay in the PDF.
  const k = wordsFor(d, DAY_LANG);
  const list = (title: string, xs: DayEntry[]) => {
    if (!xs.length) return [];
    const shown = xs.slice(0, MSG_LINES).map((x) => `• ${msgWhat(x, d, k)} — ${money(x.e.amountFils)} ${k.way(k.wayKey(x.e)).toLowerCase()}`);
    return ['', title, ...shown, ...(xs.length > MSG_LINES ? [m('andMore', { n: xs.length - MSG_LINES })] : [])];
  };
  const moved = r.moves.filter((x) => x.e.source !== 'closing');
  lines.push(...list(m('received'), moved.filter((x) => x.e.kind === 'in')), ...list(m('paidOut'), moved.filter((x) => x.e.kind === 'out')));
  return [...lines, '', m('more')].join('\n');
}

/** Lines of each list in the message; the rest — «and N more in the PDF». */
const MSG_LINES = 10;

/** A money of the day in the message: «№350 Toyota Camry · Ahmed», «Parts · Star Spares · №350 Toyota Camry», «Cash handed to the owner». */
function msgWhat(x: DayEntry, d: DayData, k: Words): string {
  const e = x.e;
  const o = e.orderId ? d.orders.get(e.orderId) : undefined;
  const v = d.vehicles.get(e.vehicleId ?? o?.vehicleId ?? '');
  const job = [o ? `№${o.number}` : '', k.car(v)].filter(Boolean).join(' ');
  if (e.source === 'payment') return [job || k.label(e), k.person(d.customers.get(e.customerId ?? o?.customerId ?? ''))].filter(Boolean).join(' · ');
  if (e.source === 'income' && e.category === 'debt') return [k.label(e), k.person(d.customers.get(e.customerId ?? ''))].filter(Boolean).join(' · ');
  // (money that moved — whom it was given to; a purchase on credit is not in these lists)
  return [k.label(e), e.owedTo ?? e.vendor ?? '', job].filter(Boolean).join(' · ');
}

/** Something the manager fixes before he sends the day (v1.97): the owner's file says what there is, not what is missing. */
export interface DayCheck {
  key: string;
  kind: DayCheckKind;
  /** What it is about — «Инструмент · Ace Hardware», «Касса», «№350 Toyota Camry» —, its sum, what is wrong. */
  what: string;
  sum?: string;
  say: string;
  /** The line of the book it is about — its sheet attaches the photo, takes the signature. */
  entry?: LedgerEntry;
  /** The count without its reason (v1.146): it is written there. */
  closingId?: string;
  /** A job let go: the beginning of the message's line that says why (v1.146) — the message is the owner's, in English. */
  lead?: string;
}

/**
 * What would make the owner ask, found before the day goes (v1.97, the manager: «в отчётах есть места… которые могут вызвать
 * вопросы с меня»): an expense without its receipt photo, an employee's cash without his signature, the cash not counted, a
 * difference without its reason, a job closed without payment (its reason — in the message). In the manager's language.
 * v1.146: each leads to where it is put right; a past day whose money was counted by a later close has nothing left to count.
 */
export async function dayChecks(d: DayData, lang: Lang): Promise<DayCheck[]> {
  const t = tFor(lang);
  const c = (k: string, o?: Record<string, unknown>) => t(`dayReport.check.${k}`, o);
  const k = wordsFor(d, lang);
  const out: DayCheck[] = [];
  const paid = [...d.r.moves, ...d.r.credits].filter((x) => x.e.source === 'expense' && !x.e.salary && x.e.amountFils > 0);
  const withPhoto = new Set(
    paid.length
      ? (await db.media.where('ownerId').anyOf(paid.map((x) => x.e.id)).toArray()).filter(isPicture).map((m) => m.ownerId)
      : [],
  );
  const line = (kind: 'receipt' | 'sign', x: DayEntry) => out.push({ key: `${kind} ${x.e.id}`, kind, what: msgWhat(x, d, k), sum: money(x.e.amountFils), say: c(kind), entry: x.e });
  for (const x of paid) if (!withPhoto.has(x.e.id)) line('receipt', x);
  for (const x of d.r.moves) if (x.e.salary && x.e.method === 'cash' && !x.signed) line('sign', x);
  const { cash } = d.r;
  if (!cash.closing) {
    // (no cash moved since the last count: nothing to count — «Касса» does not ask either, v1.153)
    if (!cash.countedLater && !cash.still) out.push({ key: 'count', kind: 'count', what: c('cash'), sum: signedMoney(cash.end), say: c('count') });
  } else if (cash.diffFils && !cash.closing.comment?.trim())
    out.push({ key: 'reason', kind: 'reason', what: c(cash.diffFils < 0 ? 'short' : 'over'), sum: money(Math.abs(cash.diffFils)), say: c('reason'), closingId: cash.closing.id });
  for (const j of d.r.jobs.filter((j) => j.how === 'waived')) {
    const job = [`№${j.order.number}`, k.car(d.vehicles.get(j.order.vehicleId))].filter(Boolean).join(' ');
    out.push({ key: `free ${j.order.id}`, kind: 'free', what: job, say: c('free'), lead: tFor(DAY_LANG)('dayReport.msg.free', { job }) });
  }
  return out;
}

/** The day's PDF (English, with the photos of its lines) and its message. */
export async function dayReportFile(day: string, data?: DayData): Promise<{ pdf: PdfFile; text: string; data: DayData }> {
  const d = data ?? (await loadDay(day));
  const [{ renderDayReport }, pics] = await Promise.all([import('../pdf/dayReport'), loadDayPictures(d)]);
  const blob = await renderDayReport(dayView(d, DAY_LANG, nowIso(), pics));
  const name = `${tFor(DAY_LANG)('dayReport.pdf.file')} ${formatDate(day).replace(/\//g, '-')}.pdf`;
  return { pdf: { blob, filename: name }, text: dayText(d), data: d };
}

/** The day the sheet opens on: today — and yesterday's until noon when today has nothing yet (the morning after a late close). */
export async function dayToReport(now = nowIso()): Promise<string> {
  const today = dubaiDate(now);
  const hour = Number(new Date(now).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', hour12: false }));
  if (hour >= 12) return today;
  // (Payments by when they were received: from the start of the day in Dubai.)
  const [p, i, e] = await Promise.all([
    db.payments
      .where('receivedAt')
      .aboveOrEqual(new Date(`${today}T00:00:00+04:00`).toISOString())
      .count(),
    db.incomes.where('date').equals(today).count(),
    db.expenses.where('date').equals(today).count(),
  ]);
  return p + i + e ? today : shiftDay(today, -1);
}
