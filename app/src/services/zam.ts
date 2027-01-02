import type { TFunction } from 'i18next';
import { db } from '../db/db';
import { onTables } from '../db/onTables';
import { addDays, dayLong, dubaiDate, dubaiTime, formatDate, monthSpan, nowIso, whenParts } from '../domain/dates';
import { itemTitle } from '../domain/items';
import { shortAed } from '../domain/money';
import type { StatusKind } from '../domain/jobStatus';
import { FOLLOW_UP_DAYS, todoTask, type Task } from '../domain/today';
import { saidOf, timesSaid, todoSays } from '../domain/todos';
import type { Lang, NewsRow } from '../domain/types';
import { waAutoOf } from '../domain/waAuto';
import { deckOf, wantsWords, zamStories, zamWordsOf, type ZamNews, type ZamStory, type ZamWords } from '../domain/zam';
import i18n, { tFor } from '../i18n';
import { snoozedNow, subscribeSnoozed } from '../ui/todaySnooze';
import { aiOn, askAi } from './ai';
import { subscribeWaiting, waitingNow } from './customerWaiting';
import { carName, customerOf, DAY_TABLES, itemOf, loadDay, vehicleOf, whoName, type Day } from './day';
import { statusOf } from './flow';
import { newLines } from '../domain/flow';
import { tidyNews } from './news';
import { bundleAmountDue } from './orders';
import { getSettings } from './settings';
import { sayTodos } from './todoSays';
import { leftToApp } from './remindSelf';
import { tasksFor } from './today';
import { knownPeople, waStore } from './whatsapp';

/*
 * v1.82 — «Зам» (domain/zam.ts says what is worth saying; here — the day read, the words made, what was said remembered).
 *
 * One store for every place the assistant is seen (the corner, its screen, the list behind it): made again a moment after the data
 * changed. Its words: a story of one thing — the app's own (`ownWords`, nothing asked); a story of several things of one person or
 * car — the garage's AI (`/api/ai/zam`), asked only when the assistant is looked at or speaks up by itself, only about stories whose
 * words are not made yet (by what is in them — `print`; kept on the device), a few hundred tokens a time. No answer — the own words.
 * Its voice — the device's own, no AI (v1.92: features/zam/useZamVoice.ts).
 */

export interface ZamState {
  ready: boolean;
  now: string;
  day?: Day;
  /** Everything of the day not put off (the list behind the assistant counts it). */
  tasks: Task[];
  stories: ZamStory[];
  /** What is not of now: put off, of another day, what can wait and has no day («Все дела», v1.108). */
  later: ZamStory[];
  deck: ZamStory[];
  /** Of the deck — not said today yet: the number in the corner (what was looked at does not nag; tomorrow it is said again). */
  fresh: number;
  /** The AI's words being made now. */
  asking: boolean;
}

let state: ZamState = { ready: false, now: nowIso(), tasks: [], stories: [], later: [], deck: [], fresh: 0, asking: false };
const listeners = new Set<() => void>();
export const zamNow = (): ZamState => state;
export function subscribeZam(f: () => void): () => void {
  listeners.add(f);
  return () => void listeners.delete(f);
}
const set = (patch: Partial<ZamState>) => {
  state = { ...state, ...patch };
  listeners.forEach((f) => f());
};

const langNow = (): Lang => (i18n.language === 'en' ? 'en' : 'ru');

/* ---------- The words kept ---------- */

const WORDS = 'mygarage.zam.words';
const KEEP_WORDS = 80;
type Kept = ZamWords & { t: number };
let words: Map<string, Kept> | undefined;
function wordsKept(): Map<string, Kept> {
  if (words) return words;
  try {
    const since = Date.now() - 3 * 86_400_000;
    words = new Map((JSON.parse(localStorage.getItem(WORDS) ?? '[]') as [string, Kept][]).filter(([, w]) => w.t > since));
  } catch {
    words = new Map();
  }
  return words;
}
function keepWords(list: [string, ZamWords][]) {
  const all = wordsKept();
  for (const [k, w] of list) all.set(k, { ...w, t: Date.now() });
  words = new Map([...all].slice(-KEEP_WORDS));
  try {
    localStorage.setItem(WORDS, JSON.stringify([...words]));
  } catch {
    // kept while the app is open
  }
}
/** A story's words hold for the day they were made («сегодня», «вчера» in them) and the language. */
const wordsKey = (print: string, now: string, lang: Lang) => `${dubaiDate(now)}:${lang}:${print}`;

/** What is said of a story: the AI's words when they are made, else the app's own. */
export function wordsOf(s: ZamStory, day: Day, lang: Lang = langNow(), now = nowIso()): ZamWords & { ai?: boolean } {
  const made = wantsWords(s) ? wordsKept().get(wordsKey(s.print, now, lang)) : undefined;
  return made ? { head: made.head, say: made.say, ai: true } : ownWords(s, day, tFor(lang), lang, now);
}

/* ---------- The day, made into stories ---------- */

const asNews = (n: NewsRow): ZamNews => ({ key: n.id, kind: n.kind, title: n.title, ...(n.body ? { body: n.body } : {}), ...(n.orderId ? { orderId: n.orderId } : {}), at: n.at });

export interface ZamPeople {
  customerOfChat: Map<string, string>;
  boss?: string;
}
/** Whose the day's chats are: a customer of the garage (their number, their company's group) — said with their car. */
export async function peopleOf(day: Day): Promise<ZamPeople> {
  const people = await knownPeople().catch(() => new Map<string, { kind: string; id: string }>());
  const customerOfChat = new Map<string, string>((await db.customers.toArray()).flatMap((c) => (c.waGroup?.chat ? [[c.waGroup.chat, c.id] as const] : [])));
  for (const chat of new Set([...day.todos.flatMap((x) => (x.from ? [x.from.chat] : [])), ...waitingNow().map((w) => w.chat)])) {
    const phone = /^(\d{8,})@c\.us$/.exec(chat)?.[1] ?? waStore().chats.find((c) => c.id === chat)?.phone;
    const who = phone ? people.get(phone) : undefined;
    if (who?.kind === 'customer') customerOfChat.set(chat, who.id);
  }
  const boss = waAutoOf((await getSettings()).waAuto).boss.to?.chat;
  return { customerOfChat, ...(boss ? { boss } : {}) };
}

/** The assistant's look at a moment of the day (the plan of notifications makes one for the morning to come too). */
export function storiesOf(day: Day, people: ZamPeople, now: string): { tasks: Task[]; stories: ZamStory[]; later: ZamStory[] } {
  const all = tasksFor(day.bundles, day.past, now, day.reminders, undefined, waitingNow(), day.todos);
  // (v1.124: a customer's reminder the app is about to write itself — in «Все дела», not said)
  const off = new Set([...snoozedNow(Date.parse(now)), ...leftToApp(day, all, now)]);
  const tasks = all.filter((x) => !off.has(x.key));
  const lang = langNow();
  const same = {
    todos: day.todos,
    jobs: day.bundles.filter((b) => b.order.stage !== 'delivered' && !b.order.archivedAt).map((b) => ({ orderId: b.order.id, customerId: b.customer.id, vehicleId: b.vehicle.id })),
    ...people,
    now,
  };
  // (v1.168: what the owner was paid mostly closes the job it is about — said all the same)
  const stories = zamStories({
    ...same,
    tasks,
    news: day.news.filter((n) => !off.has(`news:${n.id}`) && (!n.orderId || day.byOrder.has(n.orderId) || n.kind === 'ownerPaid' || n.kind === 'ownerOff')).map(asNews),
    weight: (print) => wordsKept().get(wordsKey(print, now, lang))?.weight,
  });
  // «Все дела» (v1.108) has these too: put off for a while, of another day, what can wait and has no day of its own.
  const listed = new Set(all.map((x) => x.todoId));
  const later = zamStories({ ...same, tasks: [...all.filter((x) => off.has(x.key)), ...day.todos.filter((x) => !listed.has(x.id)).map((x) => todoTask(x, now))] });
  return { tasks, stories, later };
}

const breath = () => new Promise<void>((r) => setTimeout(r, 30));
let making: Promise<void> | undefined;
let again = false;
/** The assistant's day made again now. */
export function refreshZam(): Promise<void> {
  if (making) {
    again = true;
    return making;
  }
  making = (async () => {
    do {
      again = false;
      const now = nowIso();
      const day = await loadDay();
      // (the page free between the reading and the weighing: no one long task while a finger is on the board)
      if (!looking) await breath();
      const people = await peopleOf(day);
      if (!looking) await breath();
      const { tasks, stories, later } = storiesOf(day, people, now);
      const deck = deckOf(stories);
      const told = toldNow();
      set({ ready: true, now, day, tasks, stories, later, deck, fresh: deck.filter((s) => !told[toldKey(s)]).length });
    } while (again);
    // (№11: the things to do not in this device's language — put into it, once each)
    if (state.day && document.visibilityState === 'visible') void sayTodos(state.day.todos, langNow());
  })()
    .catch(() => undefined)
    .finally(() => (making = undefined));
  return making;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let due = 0;
/** Its screen in front: the change is on it at once; else — a few seconds later, with the plan of notifications (one reading). */
let looking = 0;
function soon(ms = looking ? 250 : 4500) {
  const at = Date.now() + ms;
  if (timer && due <= at) return;
  clearTimeout(timer);
  due = at;
  timer = setTimeout(() => {
    timer = undefined;
    void refreshZam().then(() => looking && void askWords());
  }, ms);
}

let started = false;
/** Once, at the app's start. */
export function startZam() {
  if (started || typeof window === 'undefined') return;
  started = true;
  onTables(DAY_TABLES, () => soon());
  subscribeWaiting(() => soon(800));
  subscribeSnoozed(() => void refreshZam());
  // the time goes on: a promise passes, a customer waits longer
  setInterval(() => document.visibilityState === 'visible' && soon(500), 60_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && soon(300));
  void tidyNews().catch(() => undefined);
  soon(1200);
}

/** The assistant's screen in front (its words made, every change on it at once) — until the returned is called; `read` — the day is as it is now. */
export function lookAtZam(read?: () => void): () => void {
  looking++;
  void refreshZam().then(() => {
    read?.();
    return askWords();
  });
  return () => void (looking = Math.max(0, looking - 1));
}

/** The morning's word and the afternoon's on the phone, made ahead (services/notify.ts): the three that matter most, how many in all. */
export function digestOf(day: Day, people: ZamPeople, at: string, lang: Lang): { body: string; n: number } | undefined {
  const deck = deckOf(storiesOf(day, people, at).stories);
  if (!deck.length) return undefined;
  const t = tFor(lang);
  const lines = deck.slice(0, 3).map((s) => `• ${wordsOf(s, day, lang, at).head}`);
  if (deck.length > 3) lines.push(t('zam.then', { count: deck.length - 3 }));
  return { body: lines.join('\n'), n: deck.length };
}

/* ---------- The AI's words ---------- */

/** Asked about this many of the heaviest stories (a few more than are said: the next ones are ready when those are done). */
const ASK_TOP = 8;
/** A story the AI did not answer is not asked of again for a while. */
const RETRY_MS = 15 * 60_000;
const ASKS_A_DAY = 60;
const tried = new Map<string, number>();
const ASKED = 'mygarage.zam.asks';
function mayAsk(now: string): boolean {
  const day = dubaiDate(now);
  try {
    const [d, n] = (localStorage.getItem(ASKED) ?? '').split('|');
    const used = d === day ? Number(n) || 0 : 0;
    if (used >= ASKS_A_DAY) return false;
    localStorage.setItem(ASKED, `${day}|${used + 1}`);
  } catch {
    // no storage: asked all the same
  }
  return true;
}

let askingNow: Promise<void> | undefined;
/** The words of the stories that have none yet, in one question. Quiet: no AI — the own words stay. */
export function askWords(): Promise<void> {
  if (askingNow) return askingNow;
  const day = state.day;
  if (!day || !aiOn()) return Promise.resolve();
  const now = nowIso();
  const lang = langNow();
  const list = state.stories.slice(0, ASK_TOP).filter((s) => {
    const k = wordsKey(s.print, now, lang);
    return wantsWords(s) && !wordsKept().has(k) && Date.now() - (tried.get(k) ?? 0) > RETRY_MS;
  });
  if (!list.length || !mayAsk(now)) return Promise.resolve();
  for (const s of list) tried.set(wordsKey(s.print, now, lang), Date.now());
  set({ asking: true });
  askingNow = (async () => {
    const facts = list.map((s) => factsOf(s, day, now));
    const r = await askAi<{ stories?: { key?: string; head?: string; say?: string; weight?: number }[] }>('zam', { lang, when: whenSaid(now), stories: facts }, 'zam', 45_000);
    const made: [string, ZamWords][] = [];
    for (const x of Array.isArray(r?.stories) ? r.stories : []) {
      const n = Number(/^s(\d+)$/.exec(String(x?.key))?.[1]) - 1;
      const w = list[n] && zamWordsOf(x, `${facts[n]}\n${whenSaid(now)}`);
      if (w) made.push([wordsKey(list[n].print, now, lang), w]);
    }
    if (made.length) keepWords(made);
  })()
    .catch(() => undefined)
    .then(async () => {
      askingNow = undefined;
      set({ asking: false });
      await refreshZam();
    });
  return askingNow;
}

/** «Tuesday 15/12, afternoon» — not the minute: the same stories asked again are the same question. */
function whenSaid(now: string): string {
  const h = Number(dubaiTime(now).slice(0, 2));
  return `${dayLong(now, 'en')} (${formatDate(dubaiDate(now)).slice(0, 5)}), ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}`;
}

const STATUS: Partial<Record<StatusKind, string>> = {
  coming: 'the car has not come yet',
  inspect: 'the car is here, being inspected',
  needPrice: 'the car is here, parts have no price yet',
  waitPrice: 'the car is here, suppliers were asked for prices',
  tellPrice: 'the car is here, the prices are ready but the customer was not told',
  waitAnswer: 'the car is here, the quote was sent and waits for the customer',
  work: 'the car is here, being repaired',
  waitPay: 'the car is ready and waits for the payment',
  pickUp: 'the car is ready and paid, to be picked up',
  ready: 'the car is ready, to be picked up',
  refused: 'the customer refused the quote, the car goes back',
  owes: 'the car is gone, money is owed',
};
const day2 = (iso: string) => formatDate(dubaiDate(iso)).slice(0, 5);
const money = (fils: number) => `${shortAed(fils)} AED`;

/** The job has something new since the quote he is silent on (v1.154.1): a new quote is due, not a reminder of the old sum. */
const newSince = (x: Task, day: Day): boolean => newLines(day.byOrder.get(x.orderId ?? '')?.items ?? []).length > 0;

/** A thing as the AI is told of it: what it is and its times as they are (never «for 3 hours» — that would change every hour). */
function factLine(x: Task, day: Day): string {
  const part = x.itemId ? itemOf(day, x) : undefined;
  const supplier = day.suppliers.get(x.supplierId ?? '')?.name;
  switch (x.kind) {
    case 'todo': {
      const t = day.todos.find((y) => y.id === x.todoId);
      const flags = [
        t?.kind === 'promise' ? 'promised by the manager' : '',
        x.important ? 'important' : x.minor ? 'can wait' : '',
        x.timed ? `${x.late ? 'was due' : 'due'} ${day2(x.at)} ${dubaiTime(x.at)}` : t?.day ? `${x.late ? 'was due' : 'due'} ${formatDate(t.day).slice(0, 5)}` : '',
        t && timesSaid(t) > 1 ? `said ${timesSaid(t)} times` : '',
        t ? `last spoken of ${day2(new Date(Math.max(...saidOf(t).map((m) => m.t), Date.parse(t.createdAt) || 0)).toISOString())}` : '',
      ].filter(Boolean);
      return `to do: ${x.text}${flags.length ? ` (${flags.join(', ')})` : ''}`;
    }
    case 'reply':
      return `their last WhatsApp message (${day2(x.at)} ${dubaiTime(x.at)}) has no answer yet: ${x.text ? `"${x.text}"` : 'a voice message'}`;
    case 'reminder':
      return `the manager's own reminder for ${day2(x.at)} ${dubaiTime(x.at)}: ${x.text ?? ''}`;
    case 'promised':
      return `promised to the customer for ${day2(x.at)} ${dubaiTime(x.at)}${x.late ? ' — the time has passed' : ''}`;
    case 'booked':
      return `booked to come ${day2(x.at)} ${dubaiTime(x.at)}${x.late ? ' — has not come' : ''}`;
    case 'answer':
      return `the quote was sent ${day2(x.at)} ${dubaiTime(x.at)}, the customer has not answered${newSince(x, day) ? '; new lines were added since — a new quote is to be sent, not a reminder of the old one' : ''}`;
    case 'collect':
      return `ready since ${day2(x.at)}, not picked up`;
    case 'returnBy':
      return `the part ${part ? itemTitle(part, 'en') : ''} can be returned to ${supplier ?? 'the supplier'} only until ${day2(x.at)}${x.late ? ' — passed' : ''}`;
    case 'outsource':
      return `work outside (${part ? itemTitle(part, 'en') : ''}) was due back from ${supplier ?? 'the contractor'} ${day2(x.at)}`;
    default:
      return x.kind;
  }
}

/** A story as the AI is told of it: whose it is, where the job stands, each thing a line. */
export function factsOf(s: ZamStory, day: Day, now = nowIso()): string {
  const b = day.byOrder.get(s.orderId ?? '');
  const v = vehicleOf(day, s);
  const c = customerOf(day, s);
  const who = whoName(c) || s.who || '';
  const st = b ? statusOf(b, now) : undefined;
  const owed = b && st && (st.kind === 'waitPay' || st.kind === 'owes') ? bundleAmountDue(b) : 0;
  const head = b
    ? `${carName(v) || 'a car'} of ${who || 'a customer'} (customer); ${STATUS[st!.kind] ?? ''}${owed > 0 ? `, ${money(owed)} to pay` : ''}`
    : `WhatsApp chat with ${who || 'someone'}${c ? ' (customer)' : ''}`;
  const list = s.tasks.slice(0, 9).map((x) => `- ${factLine(x, day)}`);
  if (s.tasks.length > 9) list.push(`- and ${s.tasks.length - 9} more small things`);
  for (const n of s.news) list.push(`- news ${day2(n.at)} ${dubaiTime(n.at)}: ${[plain(n.title), n.body].filter(Boolean).join(' — ')}`);
  return [head, ...list].join('\n');
}

/* ---------- The app's own words ---------- */

/** The words without the sign a notification begins with. */
const plain = (title: string) => title.replace(/^[^\p{L}\p{N}«“"]+/u, '').trim();

/** The day a car to be asked about left (its task is due a few days after). */
const leftOn = (x: Task) => day2(addDays(x.at, -FOLLOW_UP_DAYS));

/** What is said of a story with no AI: its heaviest thing — large, then what it means and what to do. */
export function ownWords(s: ZamStory, day: Day, t: TFunction, lang: Lang, now = nowIso()): ZamWords {
  const x = s.tasks[0];
  const c = customerOf(day, s);
  const who = whoName(c) || s.who || t('today.someone');
  const car = carName(vehicleOf(day, s)) || t('zam.own.car');
  const at = (iso: string) => {
    const w = whenParts(iso, lang, now);
    return [w.day, w.time].filter(Boolean).join(' ');
  };
  const more = s.tasks.length + s.news.length - 1;
  const and = more > 0 ? ` ${t('zam.own.more', { count: more })}` : '';
  if (s.key === 'debts') {
    const by = new Map<string, number>();
    for (const d of s.tasks) {
      const name = whoName(customerOf(day, d)) || t('today.someone');
      by.set(name, (by.get(name) ?? 0) + (d.amountFils ?? 0));
    }
    const top = [...by].sort((a, b) => b[1] - a[1]);
    const said = top.slice(0, 2).map(([n, f]) => `${n} — ${shortAed(f)}`).join(', ');
    return { head: t(s.late ? 'zam.own.debts' : 'zam.own.debtsToday', { sum: shortAed(s.sumFils ?? 0) }), say: top.length > 2 ? t('zam.own.debtsTop', { count: top.length, list: said }) : t('zam.own.debtsFew', { list: said }) };
  }
  // v1.169 (№15): the cars that left and nobody asked about
  if (s.key === 'after') {
    const cars = s.tasks.map((y) => carName(vehicleOf(day, y)) || t('zam.own.car'));
    if (cars.length === 1) return { head: t('zam.own.after', { count: 1, car: cars[0] }), say: t('zam.own.afterSay', { who, date: leftOn(x) }) };
    return { head: t('zam.own.afterAll', { count: new Set(s.tasks.map((y) => y.customerId)).size }), say: t('zam.own.afterAllSay', { list: cars.slice(0, 2).join(', ') + (cars.length > 2 ? ` +${cars.length - 2}` : '') }) };
  }
  if (s.key === 'calls') return { head: t('zam.own.calls', { count: s.tasks.length }), say: t('zam.own.callsSay') };
  if (s.key === 'statements') {
    const names = [...new Set(s.tasks.map((d) => whoName(customerOf(day, d))).filter(Boolean))];
    return { head: t('zam.own.statements', { count: s.tasks.length }), say: t('zam.own.statementsSay', { month: monthSpan(s.tasks.flatMap((y) => y.from ?? []).sort()[0], s.tasks.map((y) => y.month ?? '').sort().at(-1) || dubaiDate(now).slice(0, 7), lang, now), list: names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '') }) };
  }
  // news first when it is what weighs most
  if (s.news.length && !s.tasks.some((y) => y.kind === s.lead)) {
    const n = s.news[0];
    return { head: plain(n.title), say: `${[n.body, t(`zam.own.news.${n.kind}`)].filter(Boolean).join('. ')}${and}` };
  }
  switch (x?.kind) {
    case 'reply':
      return { head: t('zam.own.reply', { who }), say: (x.text ? t('zam.own.replySay', { text: x.text }) : t('zam.own.replyVoice')) + and };
    case 'reminder':
      return { head: x.text ?? t('reminder.title'), say: t('zam.own.reminder') + and };
    case 'promised':
      return { head: t('zam.own.promised', { car, when: at(x.at) }), say: t(x.late ? 'zam.own.promisedLate' : 'zam.own.promisedSay', { who }) + and };
    case 'booked':
      return { head: t(x.late ? 'zam.own.bookedLate' : 'zam.own.booked', { car, when: at(x.at) }), say: t(x.late ? 'zam.own.bookedLateSay' : 'zam.own.bookedSay', { who, when: at(x.at) }) + and };
    case 'answer':
      return { head: whoName(c) ? t('zam.own.answer', { who }) : t('zam.own.answerCar', { car }), say: t(newSince(x, day) ? 'zam.own.answerNew' : 'zam.own.answerSay', { car, when: at(x.at) }) + and };
    case 'collect':
      return { head: t('zam.own.collect', { car }), say: t('zam.own.collectSay', { who, date: day2(x.at) }) + and };
    case 'returnBy':
      return { head: t('zam.own.returnBy', { part: itemOf(day, x) ? itemTitle(itemOf(day, x)!, lang) : '' }), say: t(x.late ? 'zam.own.returnLate' : 'zam.own.returnSay', { date: day2(x.at), who: day.suppliers.get(x.supplierId ?? '')?.name ?? t('zam.own.supplier') }) + and };
    case 'outsource':
      return { head: t('zam.own.outsource', { who: day.suppliers.get(x.supplierId ?? '')?.name ?? t('zam.own.supplier') }), say: t('zam.own.outsourceSay', { part: itemOf(day, x) ? itemTitle(itemOf(day, x)!, lang) : '', car }) + and };
    case 'todo': {
      const todo = day.todos.find((y) => y.id === x.todoId);
      const from = todo?.from;
      const base = !from
        ? t('zam.own.todoHand')
        : todo.kind === 'promise'
          ? t('zam.own.todoPromise', { who: from.who || from.name || who })
          : todo.kind === 'self'
            ? t('zam.own.todoSelf')
            : t('zam.own.todoAsk', { who: from.who || from.name || who });
      const when = x.timed ? ` ${t(x.late ? 'zam.own.todoWasAt' : 'zam.own.todoAt', { when: at(x.at) })}` : x.late ? ` ${t('zam.own.todoLate')}` : '';
      return { head: todo ? todoSays(todo, lang) : (x.text ?? ''), say: base + when + and };
    }
    default:
      return { head: whoName(c) || car, say: t('zam.own.look') };
  }
}

/** The next thing with a time ahead that the deck does not say (a car booked, a promise, a reminder, a thing to do): within two days. */
export function upNext(day: Day, deck: ZamStory[], t: TFunction, lang: Lang, now = nowIso()): { what: string; when: string } | undefined {
  const said = new Set(deck.flatMap((s) => s.tasks.map((x) => x.key)));
  const list: { what: string; at: string }[] = [];
  for (const b of day.bundles) {
    if (b.order.archivedAt) continue;
    const car = carName(b.vehicle) || t('zam.own.car');
    if (b.order.bookedFor && b.order.stage === 'booked') list.push({ what: `${car} · ${t('zam.next.booked')}`, at: b.order.bookedFor });
    if (b.order.promisedReadyAt && !['ready', 'delivered'].includes(b.order.stage) && !said.has(`promised:${b.order.id}`)) list.push({ what: `${car} · ${t('zam.next.promised')}`, at: b.order.promisedReadyAt });
  }
  for (const r of day.reminders) if (!said.has(`reminder:${r.id}`)) list.push({ what: r.text, at: r.at });
  for (const x of day.todos) if (x.at && !said.has(`todo:${x.id}`)) list.push({ what: todoSays(x, lang), at: x.at });
  const next = list.filter((x) => x.at > now && Date.parse(x.at) - Date.parse(now) < 2 * 86_400_000).sort((a, b) => a.at.localeCompare(b.at))[0];
  if (!next) return undefined;
  const w = whenParts(next.at, lang, now);
  return { what: next.what, when: [w.day, w.time].filter(Boolean).join(' ') };
}

/* ---------- Speaking up by itself ---------- */

/** It speaks up when the app is opened again after this long — and only about what it has not said yet. */
export const BRIEF_GAP_MS = 25 * 60_000;
const TOLD = 'mygarage.zam.told';
function toldNow(): Record<string, number> {
  try {
    const today = dubaiDate();
    return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(TOLD) ?? '{}') as Record<string, number>).filter(([, t]) => dubaiDate(new Date(t).toISOString()) === today));
  } catch {
    return {};
  }
}
const toldKey = (s: ZamStory) => `${s.key}|${s.print}`;
/** These stories were said (in the corner) or seen (on the screen) today. */
export function markTold(stories: ZamStory[]) {
  const told = toldNow();
  const fresh = stories.filter((s) => !told[toldKey(s)]);
  if (!fresh.length) return;
  for (const s of fresh) told[toldKey(s)] = Date.now();
  try {
    localStorage.setItem(TOLD, JSON.stringify(told));
  } catch {
    // said again at most
  }
  set({ fresh: state.deck.filter((s) => !told[toldKey(s)]).length });
}
/** Of the deck, what has not been said yet. */
export function untold(): ZamStory[] {
  const told = toldNow();
  return state.deck.filter((s) => !told[toldKey(s)]);
}

/** Tests: everything forgotten. */
export function resetZam() {
  words = undefined;
  tried.clear();
  askingNow = undefined;
  state = { ready: false, now: nowIso(), tasks: [], stories: [], later: [], deck: [], fresh: 0, asking: false };
}
