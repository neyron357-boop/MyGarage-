import { db } from '../db/db';
import { formatPlate } from '../domain/plates';
import { DAY_WAYS, wayOf } from '../domain/dayReport';
import { itemTitle } from '../domain/items';
import { noteBesides, type LedgerEntry } from '../domain/ledger';
import type { Customer, Media } from '../domain/types';
import { few, fold, saidDiff, saidLeft, saidSum, spoken, sum2, type Story, type StoryIcon, type StoryStep } from '../video/story';
import { DAY_LANG, isPicture, loadDay, pictureOf, pictureOrder, wordsFor, type DayData } from './dayReport';
import { inLanes } from './lanes';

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
  docs: string[];
  bought?: { name: string; qty: number }[];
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
  const base = { key: `${e.source} ${e.id}`, way, fils: e.amountFils, cashFils: x.leftFils, docs: x.docs, what: label.replace(/^for (the )?(\w)/i, (_, __, c: string) => c.toUpperCase()), ...(debt ? { tag: 'Old debt' } : {}) };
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
  const icon: StoryIcon = e.source === 'payment' ? (kind === 'in' ? 'car' : 'back') : put ? 'cash' : e.source === 'movement' ? 'handed' : e.source === 'credit' ? 'receipt' : e.salary ? 'person' : kind === 'in' ? 'cash' : code !== 'parts' && /\b(fuel|petrol|diesel|gasoline)\b/i.test(`${e.vendor ?? ''} ${e.expenseNote ?? ''}`) ? 'fuel' : (ICON[code] ?? 'receipt');
  const lines = e.lines?.length ? e.lines : (x.bought ?? []);
  const toOwner = kind === 'in' && way === 'outside';
  const what =
    e.source === 'payment' && kind === 'in'
      ? e.category === 'prepayment'
        ? 'the customer paid in advance'
        : 'the customer paid'
      : e.source === 'income' && e.category === 'debt'
        ? 'the customer paid an old debt'
        : debt
          ? e.source === 'credit' ? 'the garage paid a shop for something it took earlier on credit' : 'the garage paid back what it owed'
          : left
            ? 'the garage left this money with the shop for later purchases — not a debt'
            : label;
  const facts = [
    `${kind === 'in' ? 'MONEY IN' : 'MONEY OUT'}: ${dirhams}, ${toOwner ? 'given to the owner directly, not to the cash box' : WAY_WORD[way]}`,
    `kind: ${what}`,
    car && `car: ${car}`,
    kind === 'in' ? paid && `from: ${person || (car ? `the customer of the ${car}` : 'a customer')}` : shop && `${e.salary ? 'employee' : 'paid to'}: ${shop}`,
    lines.length > 0 && `bought: ${lines.slice(0, 12).map((l) => l.name + (l.qty > 1 ? ` x${l.qty}` : '')).join('; ')}`,
    e.orderId && paid && kind === 'in' && done.get(e.orderId) && `the job (what the customer pays for): ${done.get(e.orderId)}`,
    (e.source === 'expense' ? e.expenseNote : noteBesides(e)) && `the manager's note: ${String(e.source === 'expense' ? e.expenseNote : noteBesides(e)).slice(0, 500)}`,
  ].filter((f): f is string => !!f);
  const forCar = car ? ` for the ${car}` : '';
  const are = dirhams.startsWith('1 ') ? 'was' : 'were';
  let say: string;
  if (box) say = `${dirhams} ${are} ${put ? 'put into' : 'taken out of'} the cash box${e.category === 'adjustment' ? ', a correction' : ''}.`;
  else if (e.source === 'movement') say = `${dirhams} ${are} handed to the owner.`;
  else if (e.category === 'refund') say = `${dirhams} ${are} given back to ${person || 'the customer'}${forCar}.`;
  else if (kind === 'in') say = paid ? `${person || 'The customer'} paid ${dirhams}${toOwner ? ' to the owner directly' : ''}${forCar}.` : `${dirhams} came in${toOwner ? ', to the owner directly' : ''}: ${label.toLowerCase()}${car ? `,${forCar}` : ''}.`;
  else if (e.salary) say = `${shop || 'An employee'} was paid ${dirhams}: ${label.toLowerCase()}.`;
  else if (debt) say = `${dirhams} went on a debt${shop ? ` to ${shop}` : e.source === 'credit' ? ' to a shop' : ''}${forCar}.`;
  else if (left) say = `${dirhams} ${are} left with ${shop || 'a shop'} for later purchases.`;
  else say = `${dirhams} ${are} paid for ${code === 'other' ? 'other expenses' : code === 'salaries' ? 'the staff' : label.toLowerCase().replace(/^for (the )?/, 'the ')}${/^for /i.test(label) ? '' : forCar}.`;
  return { ...base, kind, icon, title: e.source === 'payment' && kind === 'in' ? 'Payment for the repair' : label, sub: [car, plate, kind === 'in' ? person : shop].filter(Boolean).join(' · '), say, facts: facts.join('\n') };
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
  for (const { e } of d.r.moves) if (e.source !== 'closing') owners.set(e.id, [e.id, ...(e.salary ? [e.salary.paymentId] : []), ...(e.source === 'credit' && e.credit ? [e.credit.expenseId] : [])]);
  const list = (await db.media.where('ownerId').anyOf([...new Set([...owners.values()].flat())]).toArray()).filter(isPicture).sort(pictureOrder);
  const of = new Map([...owners].map(([id, from]) => [id, from.flatMap((o) => list.filter((m) => m.ownerId === o).map((m) => m.id))]));
  return { of, media: new Map(list.map((m) => [m.id, m])) };
}

/** `photos: false` — the words and the figures alone (what the video is told by), its photos by their ids. */
export async function dayStory(day: string, data?: DayData, { photos = true } = {}): Promise<{ story: Story; missing: number }> {
  const d = data ?? (await loadDay(day));
  const { of, media } = await dayMedia(d);
  const k = wordsFor(d, DAY_LANG);
  const { r } = d;
  const at = new Date(`${day}T12:00:00+04:00`);
  const say = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'Asia/Dubai' }).format(at);
  // What was done on the jobs that were paid: the gist of a customer's money.
  const done = await workDone(r.moves.flatMap((x) => (x.e.kind === 'in' && x.e.orderId ? [x.e.orderId] : [])));
  const steps = fold(r.moves.map((x) => stepOf({ e: x.e, leftFils: x.e.purse === 'cash' ? x.e.cashAfter : undefined, docs: of.get(x.e.id) ?? [] }, d, k, done)));
  const missing = photos ? await showPapers(steps, media) : 0;
  const by = new Map<string, number>();
  for (const x of r.moves) {
    if (x.e.kind !== 'out' || x.e.source === 'closing') continue;
    const label = x.e.salary ? 'Staff' : x.e.source === 'credit' ? (x.e.voucher ? 'Left at shops' : 'Debts to shops') : calm(k.label(x.e));
    by.set(label, (by.get(label) ?? 0) + x.e.amountFils);
  }
  const went = few([...by].map(([label, fils]) => ({ label, fils })).sort((a, b) => b.fils - a.fils), 5);
  const c = r.cash;
  const others = DAY_WAYS.filter((w) => w !== 'cash' && (r.money.in[w] || r.money.out[w])).map((w) => `${k.way(w)}: ${[r.money.in[w] ? `+${sum2(r.money.in[w])}` : '', r.money.out[w] ? `−${sum2(r.money.out[w])}` : ''].filter(Boolean).join('  ')}`);
  // What came and went past the cash box: said in the end too, or the day would sound smaller than it was.
  const past = { in: r.money.inFils - (r.money.in.cash ?? 0), out: r.money.outFils - (r.money.out.cash ?? 0) };
  const besides = [past.in ? `${saidSum(past.in)} came in` : '', past.out ? `${saidSum(past.out)} went out` : ''].filter(Boolean).join(' and ');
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
    notes: others.length ? [others.join('   ')] : [],
    went,
    outro: `So, the whole day. It started with ${saidLeft(c.start)} in cash. ${spoken(c.inFils)} came in, ${spoken(c.outFils)} went out.${besides ? ` Besides the cash, ${besides}.` : ''} ${saidLeft(c.end)} dirhams are left in cash.`,
  };
  return { story, missing };
}
