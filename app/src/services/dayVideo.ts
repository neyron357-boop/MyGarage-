import { db } from '../db/db';
import { formatPlate, hasPlate } from '../domain/plates';
import { dubaiDate } from '../domain/dates';
import { DAY_WAYS, wayOf } from '../domain/dayReport';
import { itemTitle } from '../domain/items';
import { noteBesides, voucherAtOnce, type LedgerEntry } from '../domain/ledger';
import type { Customer, Media, Order } from '../domain/types';
import { carsIn, CREDITS, fold, STEPS, saidDiff, saidLeft, saidSum, spoken, sum2, type Story, type StoryCar, type StoryIcon, type StoryStep } from '../video/story';
import { coverIndex, visitCovers } from './cover';
import { asPicture, DAY_LANG, isPicture, loadDay, pictureOf, pictureOrder, within, wordsFor, type DayData } from './dayReport';
import { inLanes } from './lanes';
import { cardBlob } from './media';

/*
 * The day's report as a story for the owner's video (video/story.ts): the same figures and the same photos as the PDF's
 * (services/dayReport.ts), each money of the day a step. The words here are the program's own — the AI may say them shorter.
 */

const ICON: Record<string, StoryIcon> = { parts: 'parts', consumables: 'wash', rent: 'home', utilities: 'bolt', salaries: 'person', tools: 'tools', subcontract: 'tools' };
const WAY_WORD = { cash: 'cash', card: 'card', transfer: 'bank transfer', cheque: 'cheque', outside: 'paid by the owner, not from the garage' } as const;

/** «STAR SPARES AUTO SPARE PARTS TRADING LLC» → «Star Spares»: a shop as it is called, not as it is registered. */
export function shopName(name: string): string {
  const said = name.replace(/\([^)]*\)/g, ' ').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim() || name.trim();
  const legal = strip(said, /\s+(-|l\s?l\s?c|s\s?o\s?c|s\s?p\s?c|fze|fzco|est|establishment|co|company)$/i);
  const short = strip(legal, /\s+(-|l\s?l\s?c|fze|fzco|est|establishment|co|company|tr|trading|general|auto(motive)?|used|new|spare|parts?|accessories|and|&)$/i);
  // (a word that names no shop by itself — «Dubai», «New» — keeps the rest)
  return tidy(/^(the|new|first|al|dubai|sharjah|ajman|abu dhabi|gulf|emirates|uae|arab|arabian|auto|car|general|used|spare|parts)$/i.test(short) ? legal : short);
}
/** The words at the end that `tail` takes, one after another. */
const strip = (name: string, tail: RegExp): string => (tail.test(name) ? strip(name.replace(tail, ''), tail) : name);

/** «NISSAN PATROL», «star spares» → «Nissan Patrol», «Star Spares»; short ones (GAC, ASX) stay. */
export const tidy = (name: string) =>
  name
    .split(' ')
    .map((w) => (/^[A-Z]{4,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
/** «FOR GARAGE» → «For garage»: a category as it is read. */
export const calm = (label: string) => (label.length > 4 && label === label.toUpperCase() ? label[0] + label.slice(1).toLowerCase() : label);

type Books = Pick<DayData, 'orders' | 'vehicles' | 'customers' | 'cats' | 'incomeCats'>;
/** Of one money: its papers' pictures, what is left after it (none — it did not touch the cash box), what a debt paid was bought with. */
export interface StepOf {
  e: LedgerEntry;
  leftFils?: number;
  /** Taken on credit: how much of it is not paid. */
  owed?: number;
  /** A payment of what was taken on credit in this very story: no old debt. */
  fresh?: boolean;
  docs: string[];
  /** Its car's photo, by its id. */
  photo?: string;
  bought?: { name: string; qty: number }[];
}

/** A note without the number of its paper, wherever it stands: «radiator (inv #70417)» → «radiator», «#70417» → nothing. */
const wordsOnly = (note: string) =>
  note
    .replace(/^\s*#[^·\n]*(·\s*)?/, '')
    .replace(/[\s,(]*(?:\b(?:inv(?:oice)?|bill|receipt|ref)\b[\s.:]*(?:no\b[\s.:]*)?(?:#\s*[\w/-]+|\d[\w/-]*)|#\s*[\w/-]+)\)?/gi, '')
    .replace(/^[\s·.,:]+/, '');

/** What was bought, in the books' own words: «Radiator +2»; else a short note in English (a paper's number is no name). */
function briefOf(lines: { name: string }[], note: string): string {
  const said = (s: string) => {
    const t = s.replace(/\s+/g, ' ').trim();
    return t === t.toUpperCase() ? calm(t) : t.replace(/^[a-z]/, (c) => c.toUpperCase());
  };
  const more = lines.length > 1 ? ` +${lines.length - 1}` : '';
  const text = said(lines[0]?.name ?? wordsOnly(note));
  return /[A-Za-z]{3}/.test(text) && /^[\x20-\x7E]+$/.test(text) && text.length <= (lines.length ? 60 : 40) ? text + more : '';
}

/** The jobs' work, by the job: what a customer's money was for. */
export async function workDone(orderIds: Iterable<string>): Promise<Map<string, string>> {
  const done = new Map<string, string>();
  for (const id of new Set(orderIds)) {
    const items = await db.items.where('orderId').equals(id).toArray();
    done.set(id, items.slice(0, 12).map((i) => itemTitle(i, DAY_LANG)).join('; '));
  }
  return done;
}

/** Whose name a customer goes by. */
export const personOf = (c: Customer | undefined): string => {
  const name = (c?.type === 'company' && c.companyName) || c?.name || '';
  return name ? tidy(name.replace(/\s*\bL\.?\s?L\.?\s?C\b\.?/i, '').trim()) : '';
};

/** A money of the book as a step of the story. */
export function stepOf(x: StepOf, d: Books, k: ReturnType<typeof wordsFor>, done: ReadonlyMap<string, string>): StoryStep {
  const e = x.e;
  const way = wayOf(e);
  const credit = e.source === 'expense' && e.purse === 'credit';
  const kind = e.kind === 'in' ? 'in' : 'out';
  const o = e.orderId ? d.orders.get(e.orderId) : undefined;
  const v = d.vehicles.get(e.vehicleId ?? o?.vehicleId ?? '');
  const car = tidy(k.car(v));
  const plate = v ? formatPlate(v.plate, DAY_LANG) : '';
  // A debt paid; money left at a shop for later (a voucher) is the other way round: the shop holds the garage's.
  const code = d.cats.find((c) => c.id === e.category)?.code ?? '';
  const debt = (e.source === 'credit' && !e.voucher) || (e.source === 'expense' && code === 'debts');
  const left = e.source === 'credit' && !!e.voucher;
  // The cash box itself: put in, taken out — nobody paid; handed to the owner is its own.
  const box = e.source === 'movement' && (e.category !== 'collection' || kind === 'in');
  const put = box && kind === 'in';
  const label = debt ? (e.source === 'credit' ? 'Debt to a shop' : 'Debt paid') : left ? 'Left at a shop' : box ? (put ? 'Put into the cash box' : 'Taken from the cash box') : calm(k.label(e));
  const dirhams = saidSum(e.amountFils);
  const ofCar: StoryCar | undefined = v && { name: car, ...(hasPlate(v.plate) ? { plate: v.plate } : {}), ...(x.photo ? { photo: x.photo } : {}) };
  const base = { key: `${e.source} ${e.id}`, ...(ofCar ? { car: ofCar } : {}), way, fils: e.amountFils, cashFils: x.leftFils, docs: x.docs, what: label.replace(/^for (the )?(\w)/i, (_, __, c: string) => c.toUpperCase()), ...(debt ? { tag: x.fresh ? 'Debt' : 'Old debt' } : {}) };
  if (e.source === 'closing') {
    const diff = e.closing?.diffFils ?? 0;
    const found = e.closing?.actualFils ?? e.cashAfter;
    const say = `The cash was counted: ${saidSum(found)}. ${diff ? `That is ${saidDiff(diff)}.` : 'It matches.'}`;
    return { ...base, kind: 'count', icon: 'check', fils: found, diffFils: diff, title: 'Cash counted', sub: '', say, facts: '', docs: [], what: 'Cash count', keep: true };
  }
  const customer = d.customers.get(e.customerId ?? o?.customerId ?? '');
  // The customer paid it: a job's payment, a debt, work or goods sold; other money of a job (a shop gave back) is not from them.
  const paid = e.source === 'payment' || (e.source === 'income' && (e.category === 'debt' || ((e.category === 'service' || e.category === 'sales') && !!customer)));
  const person = paid ? personOf(customer) : '';
  const shop = shopName(e.owedTo ?? e.vendor ?? '');
  // (bought at one place, owed to the person who paid there)
  const seller = credit && e.shop ? shopName(e.shop) : '';
  const icon: StoryIcon = e.source === 'payment' ? (kind === 'in' ? 'car' : 'back') : put ? 'cash' : e.source === 'movement' ? 'handed' : e.source === 'credit' ? 'receipt' : e.salary ? 'person' : kind === 'in' ? 'cash' : code !== 'parts' && /\b(fuel|petrol|diesel|gasoline)\b/i.test(`${e.vendor ?? ''} ${e.expenseNote ?? ''}`) ? 'fuel' : (ICON[code] ?? 'receipt');
  const lines = e.lines?.length ? e.lines : (x.bought ?? []);
  const who = kind === 'in' ? person : seller ? `${seller} · owed to ${shop}` : shop;
  // (a note names goods; «December», «as agreed» under a rent, money handed over, a debt — says nothing of what it was)
  const goods = e.source === 'expense' && !e.salary && !debt && !['salaries', 'rent', 'utilities'].includes(code);
  const brief = briefOf(lines, goods ? (e.expenseNote ?? '') : '');
  const toOwner = kind === 'in' && way === 'outside';
  const what =
    e.source === 'payment' && kind === 'in'
      ? e.category === 'prepayment'
        ? 'the customer paid in advance'
        : 'the customer paid'
      : e.source === 'income' && e.category === 'debt'
        ? 'the customer paid an old debt'
        : debt
          ? e.source === 'credit' ? `the garage paid a shop for something it took ${x.fresh ? 'on credit (that purchase is told in this story too)' : 'earlier on credit'}` : 'the garage paid back what it owed'
          : left
            ? 'the garage left this money with the shop for later purchases — not a debt'
            : label;
  const facts = [
    credit ? `TAKEN ON CREDIT: ${dirhams}, no money paid — the garage owes it` : `${kind === 'in' ? 'MONEY IN' : 'MONEY OUT'}: ${dirhams}, ${toOwner ? 'given to the owner directly, not to the cash box' : WAY_WORD[way]}`,
    `kind: ${what}`,
    car && `car: ${car}`,
    kind === 'in' ? paid && `from: ${person || (car ? `the customer of the ${car}` : 'a customer')}` : shop && `${e.salary ? 'employee' : credit ? 'owed to' : 'paid to'}: ${shop}`,
    seller && `bought at: ${seller}`,
    lines.length > 0 && `bought: ${lines.slice(0, 12).map((l) => l.name + (l.qty > 1 ? ` x${l.qty}` : '')).join('; ')}`,
    e.orderId && paid && kind === 'in' && done.get(e.orderId) && `the job (what the customer pays for): ${done.get(e.orderId)}`,
    (e.source === 'expense' ? e.expenseNote : noteBesides(e)) && `the manager's note: ${String(e.source === 'expense' ? e.expenseNote : noteBesides(e)).slice(0, 500)}`,
  ].filter((f): f is string => !!f);
  const forCar = car ? ` for the ${car}` : '';
  const are = dirhams.startsWith('1 ') ? 'was' : 'were';
  let say: string;
  if (credit) say = `Taken on credit${seller || shop ? ` from ${seller || shop}` : ''}, ${code === 'other' ? 'other expenses' : label.toLowerCase()}${/^for /i.test(label) ? '' : forCar}: ${dirhams}${seller ? `, owed to ${shop}` : ''}.`;
  else if (box) say = `${dirhams} ${are} ${put ? 'put into' : 'taken out of'} the cash box${e.category === 'adjustment' ? ', a correction' : ''}.`;
  else if (e.source === 'movement') say = `${dirhams} ${are} handed to the owner.`;
  else if (e.category === 'refund') say = `${dirhams} ${are} given back to ${person || 'the customer'}${forCar}.`;
  else if (kind === 'in') say = paid ? `${person || 'The customer'} paid ${dirhams}${toOwner ? ' to the owner directly' : ''}${forCar}.` : `${dirhams} came in${toOwner ? ', to the owner directly' : ''}: ${label.toLowerCase()}${car ? `,${forCar}` : ''}.`;
  else if (e.salary) say = `${shop || 'An employee'} was paid ${dirhams}: ${label.toLowerCase()}.`;
  else if (debt && x.fresh) say = `${dirhams} ${are} paid${shop ? ` to ${shop}` : ''} for what was taken on credit${forCar}.`;
  else if (debt) say = `${dirhams} went on a debt${shop ? ` to ${shop}` : e.source === 'credit' ? ' to a shop' : ''}${forCar}.`;
  else if (left) say = `${dirhams} ${are} left with ${shop || 'a shop'} for later purchases.`;
  else say = `${dirhams} ${are} paid for ${code === 'other' ? 'other expenses' : code === 'salaries' ? 'the staff' : label.toLowerCase().replace(/^for (the )?/, 'the ')}${/^for /i.test(label) ? '' : forCar}.`;
  return { ...base, kind: credit ? 'credit' : kind, ...(credit ? { owed: x.owed ?? e.leftFils ?? e.amountFils } : {}), icon, title: e.source === 'payment' && kind === 'in' ? 'Payment for the repair' : label, sub: [car, plate, who].filter(Boolean).join(' · '), ...(who ? { who } : {}), ...(brief && !paid ? { brief, ...(lines.length ? {} : { loose: true }) } : {}), say, facts: facts.join('\n') };
}

/** What was taken on credit, told after all the money: in a few steps, and that it is no money is said first. */
export const onCredit = (steps: StoryStep[]): StoryStep[] => fold(steps, CREDITS).map((s, i) => (i ? s : { ...s, when: 'Now, what was taken on credit' }));

/** The photo of the car of each money (of a job — as it was at that visit), by its id: `photoOf(e)`. */
export async function carsOf(list: LedgerEntry[], orders: ReadonlyMap<string, Order>): Promise<(e: LedgerEntry) => string | undefined> {
  const visits = [...new Set(list.flatMap((e) => (e.orderId ? [e.orderId] : [])))].flatMap((id) => orders.get(id) ?? []);
  const vehicles = list.flatMap((e) => (!e.orderId && e.vehicleId ? [e.vehicleId] : []));
  const [byVisit, byCar] = await Promise.all([visitCovers(visits), coverIndex(vehicles)]);
  return (e) => (e.orderId ? byVisit.get(e.orderId) : byCar.get(e.vehicleId ?? ''));
}

/** All the cars' photos together wait no longer than this: the video goes without the rest — the plate is there anyway. */
const CARS_WAIT = 12_000;

/** The cars' photos, known by their ids until now, as pictures (the board's own small copies) — of those that are drawn; how many could not be had now. */
export async function showCars(steps: StoryStep[], own?: StoryCar): Promise<number> {
  const drawn = new Set([own, ...carsIn(steps)]);
  for (const p of steps.flatMap((s) => s.many?.parts ?? [])) if (p.car && !drawn.has(p.car)) delete p.car.photo;
  const all = [...drawn].filter((c): c is StoryCar => !!c?.photo);
  let late = 0;
  const till = Date.now() + CARS_WAIT;
  const pics = new Map<string, string>();
  await inLanes([...new Set(all.map((c) => c.photo!))], 4, async (id) => {
    const left = till - Date.now();
    const b = left > 0 ? await within(left, cardBlob(id)).catch(() => undefined) : undefined;
    const src = b && (await asPicture(b).catch(() => undefined));
    if (src) pics.set(id, src);
    else if (!b) late++;
  });
  for (const c of all) c.photo = pics.get(c.photo!);
  return late;
}

/** So many photos at the size they are kept; more — a step smaller: a phone holds them all while it draws. */
const SHARP = 12;

/** The steps' papers, known by their ids until now, as pictures — only of the steps told one by one; how many could not be had. */
export async function showPapers(steps: StoryStep[], media: ReadonlyMap<string, Media>): Promise<number> {
  const wanted = new Set(steps.flatMap((s) => (s.docs = s.docs.slice(0, steps.length > 12 ? 2 : 3))));
  const pics = new Map<string, string>();
  await inLanes([...wanted], 3, async (id) => {
    const src = await pictureOf(media.get(id)!, wanted.size > SHARP ? 'page' : false).catch(() => undefined);
    if (src) pics.set(id, src);
  });
  // (the same file twice — a split expense's parts share one receipt — once)
  for (const s of steps) s.docs = [...new Set(s.docs.flatMap((id) => pics.get(id) ?? []))];
  return wanted.size - pics.size;
}

/** The day's money and its photos: the receipts, the signature under a salary, for a debt paid — the invoice of what was taken then. */
async function dayMedia(d: DayData): Promise<{ of: Map<string, string[]>; media: Map<string, Media> }> {
  const owners = new Map<string, string[]>();
  for (const { e } of [...d.r.moves, ...d.r.credits]) if (e.source !== 'closing') owners.set(e.id, [e.id, ...(e.salary ? [e.salary.paymentId] : []), ...(e.source === 'credit' && e.credit ? [e.credit.expenseId] : [])]);
  const list = (await db.media.where('ownerId').anyOf([...new Set([...owners.values()].flat())]).toArray()).filter(isPicture).sort(pictureOrder);
  const of = new Map([...owners].map(([id, from]) => [id, from.flatMap((o) => list.filter((m) => m.ownerId === o).map((m) => m.id))]));
  return { of, media: new Map(list.map((m) => [m.id, m])) };
}

/** A story; its papers that could not be had; the cars' photos that could not be had now (they may be here the next time). */
export interface Told {
  story: Story;
  missing: number;
  late: number;
}

/** A customer's debt paid for one job: that job's money, though the book keeps it apart. */
function ofJob(x: DayData['r']['moves'][number]): LedgerEntry {
  const jobs = new Set((x.spread ?? []).map((s) => s.orderId));
  const all = (x.spread ?? []).reduce((n, s) => n + s.fils, 0);
  return !x.e.orderId && jobs.size === 1 && !x.historyFils && all === x.e.amountFils ? { ...x.e, orderId: [...jobs][0] } : x.e;
}

/** `photos: false` — the words and the figures alone (what the video is told by), its photos by their ids. */
export async function dayStory(day: string, data?: DayData, { photos = true } = {}): Promise<Told> {
  const d = data ?? (await loadDay(day));
  const { of, media } = await dayMedia(d);
  const k = wordsFor(d, DAY_LANG);
  const { r } = d;
  const at = new Date(`${day}T12:00:00+04:00`);
  const say = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'Asia/Dubai' }).format(at);
  // What was done on the jobs that were paid: the gist of a customer's money.
  const list = r.moves.map(ofJob);
  // (paid at once from the money kept at the shop — nothing was owed)
  const taken = r.credits.map((x) => x.e).filter((e) => !voucherAtOnce(e));
  const takenFils = taken.reduce((n, e) => n + e.amountFils, 0);
  const done = await workDone(list.flatMap((e) => (e.kind === 'in' && e.orderId ? [e.orderId] : [])));
  const photoOf = await carsOf([...list, ...taken], d.orders);
  const credits = onCredit(taken.map((e) => stepOf({ e, photo: photoOf(e), owed: e.leftFils, docs: of.get(e.id) ?? [] }, d, k, done)));
  const moves = fold(list.map((e, i) => stepOf({ e, fresh: r.moves[i].paysToday, photo: photoOf(e), leftFils: e.purse === 'cash' ? e.cashAfter : undefined, docs: of.get(e.id) ?? [] }, d, k, done)), STEPS - credits.length);
  const steps = [...moves, ...credits];
  const [missing, late] = photos ? await Promise.all([showPapers(steps, media), showCars(steps)]) : [0, 0];
  const by = new Map<string, number>();
  for (const x of r.moves) {
    if (x.e.kind !== 'out' || x.e.source === 'closing') continue;
    const label = x.e.salary ? 'Staff' : x.e.source === 'credit' ? (x.e.voucher ? 'Left at shops' : 'Debts to shops') : calm(k.label(x.e));
    by.set(label, (by.get(label) ?? 0) + x.e.amountFils);
  }
  const went = [...by].map(([label, fils]) => ({ label, fils })).sort((a, b) => b.fils - a.fils);
  const c = r.cash;
  const others = DAY_WAYS.filter((w) => w !== 'cash' && (r.money.in[w] || r.money.out[w])).map((w) => `${k.way(w)}: ${[r.money.in[w] ? `+${sum2(r.money.in[w])}` : '', r.money.out[w] ? `−${sum2(r.money.out[w])}` : ''].filter(Boolean).join('  ')}`);
  // What came and went past the cash box: said in the end too, or the day would sound smaller than it was.
  const past = { in: r.money.inFils - (r.money.in.cash ?? 0), out: r.money.outFils - (r.money.out.cash ?? 0) };
  const besides = [past.in ? `${saidSum(past.in)} came in` : '', past.out ? `${saidSum(past.out)} went out` : ''].filter(Boolean).join(' and ');
  // What is owed (the manager, 02/01/2027: «в видео отчёте нету кредитов которых брали и тд»): as the PDF's debts; the totals are of this minute — only in
  // the report of today.
  const b = r.debts;
  const now = day === dubaiDate();
  const owes: NonNullable<Story['owes']> = [
    ...(takenFils ? [{ label: 'Taken on credit', fils: takenFils, tone: 'we' as const }] : []),
    ...(now && b.weFils ? [{ label: 'The garage owes', fils: b.weFils, tone: 'we' as const }] : []),
    ...(b.newLeftFils ? [{ label: 'Customers left owing', fils: b.newLeftFils, tone: 'us' as const }] : []),
    ...(now && b.customersFils ? [{ label: 'Customers owe', fils: b.customersFils, tone: 'us' as const }] : []),
  ];
  const owedSaid = [
    takenFils ? `On credit, ${saidSum(takenFils)} ${saidSum(takenFils).startsWith('1 ') ? 'was' : 'were'} taken.` : '',
    now && b.weFils ? `The garage owes ${saidSum(b.weFils)} in all.` : '',
    now && b.customersFils ? `Customers owe the garage ${saidSum(b.customersFils)}.` : '',
  ].filter(Boolean);
  const story: Story = {
    garage: d.settings.name,
    kicker: 'Daily report',
    head: say({ weekday: 'long' }),
    date: say({ day: 'numeric', month: 'long', year: 'numeric' }),
    intro: `${say({ weekday: 'long' })}, ${say({ day: 'numeric', month: 'long' })}. The day started with ${saidLeft(c.start)} dirhams in cash.`,
    startFils: c.start,
    endFils: c.end,
    steps,
    purse: 'cash',
    panel: 'Cash in hand',
    ends: ['Start', 'End'],
    sums: [
      { label: 'Start of the day', fils: c.start, tone: 'ink' },
      { label: 'Cash in', fils: c.inFils, tone: 'in' },
      { label: 'Cash out', fils: c.outFils, tone: 'out' },
      ...(c.diffFils ? [{ label: c.diffFils < 0 ? 'Short at the count' : 'Over at the count', fils: Math.abs(c.diffFils), tone: c.diffFils < 0 ? ('out' as const) : ('in' as const) }] : []),
    ],
    leftLabel: 'Left in cash',
    ...(owes.length ? { owes } : {}),
    notes: [others.slice(0, 2), others.slice(2)].filter((l) => l.length).map((l) => l.join('   ')),
    went,
    outro: `So, the whole day. It started with ${saidLeft(c.start)} in cash. ${spoken(c.inFils)} came in, ${spoken(c.outFils)} went out.${besides ? ` Besides the cash, ${besides}.` : ''} ${saidLeft(c.end)} dirhams are left in cash.${owedSaid.length ? ` ${owedSaid.join(' ')}` : ''}`,
  };
  return { story, missing, late };
}
