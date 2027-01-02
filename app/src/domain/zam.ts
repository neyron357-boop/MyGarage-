import { dubaiDate, hoursBetween } from './dates';
import type { NewsKind } from './notify';
import type { Task } from './today';
import { saidOf, timesSaid } from './todos';
import type { Todo } from './types';

/*
 * v1.82 — «Зам», the garage's assistant (the owner 15/12: «полностью пересобрать экран to do list… объединить с ним и оповещения,
 * но я не хочу видеть огромный длинный список… только самые важные… виртуальный ассистент, у которого в углу аватарка, объясняет
 * мне коротко о самых важных вещах, пропущенных… чтобы я не читал списки»). On 15/12 «Сегодня» and «Дела» held 102 lines between
 * them, 75 of them from some 25 chats: one person gave up to twelve.
 *
 * What it says is decided here, with no AI: the day's things (domain/today.ts — the jobs' facts, the reminders, the things to do
 * from WhatsApp) and the news not seen put together into STORIES — one a person or a car, one for all the debts, one for the
 * messages to customers — each weighed, and only the few that matter now said (`deckOf`, `DECK_MAX`). The AI (services/zam.ts) only
 * puts a story of several things into words and says how much it matters; a story of one thing has the app's own words. Pure.
 */

/** At most this many are said; the rest waits behind one line. */
export const DECK_MAX = 5;
/** A story of this weight is worth saying by itself; a lighter one only when there is little else. */
export const WORTH = 36;
const LIGHT = 24;
const FEW = 3;

/** What happened (services/news.ts), kept until seen: its own words, the job it is about. */
export interface ZamNews {
  key: string;
  kind: NewsKind | 'quote' | 'booking' | 'ownerOff';
  title: string;
  body?: string;
  orderId?: string;
  at: string;
}

/** What a story is mostly about — its main button and its own words follow it (the heaviest thing in it). */
export type ZamLead = Task['kind'] | NewsKind | 'quote' | 'booking' | 'ownerOff';

export interface ZamStory {
  /** The same as long as it is about the same: `o:` a job, `w:` a chat, `t:` a thing typed, `r:` a reminder, `n:` a piece of news; `debts`, `after`, `calls`, `statements`. */
  key: string;
  lead: ZamLead;
  tasks: Task[];
  /** «Все дела» only (v1.108, `wholeList`): what is of another day or was put off, of the same person — shown in the row, not dealt with it. */
  ahead?: Task[];
  news: ZamNews[];
  orderId?: string;
  customerId?: string;
  vehicleId?: string;
  chat?: string;
  /** Whose it is, as the chat names them. */
  who?: string;
  late: boolean;
  /** Since when it waits (or its time) — the heaviest thing's. */
  at: string;
  /** The debts' sum. */
  sumFils?: number;
  score: number;
  /** Changes when what it says does (not with the minutes): the words made for it hold as long as it is the same. */
  print: string;
}

export interface ZamInput {
  /** «Сегодня», everything in it (domain/today.ts `todayTasks`) — what was put off already taken out. */
  tasks: Task[];
  /** The open things to do (their chat, how often they were said). */
  todos?: Todo[];
  news?: ZamNews[];
  /** The open jobs: whose each is. */
  jobs?: { orderId: string; customerId: string; vehicleId: string }[];
  /** The chats of customers of the base (chat → customer). */
  customerOfChat?: Map<string, string>;
  /** The chat of the garage's owner: what comes from it matters more. */
  boss?: string;
  /** How much the AI said a story matters (1..5), by its print. */
  weight?: (print: string) => number | undefined;
  now: string;
}

const CALLS: Task['kind'][] = ['service', 'declined', 'bookedTomorrow', 'mulkiya'];
const minutesTo = (iso: string, now: string) => (Date.parse(iso) - Date.parse(now)) / 60_000;

/** When a thing to do was last spoken of (its message, or the day it was typed). */
const lastWord = (x: Todo) => Math.max(...saidOf(x).map((m) => m.t), Date.parse(x.createdAt) || 0);

/** How much one thing of the day matters now. */
export function weightOf(task: Task, now: string, todo?: Todo): number {
  const h = hoursBetween(task.at, now);
  const to = minutesTo(task.at, now);
  switch (task.kind) {
    case 'reminder':
      // set by the manager for themselves — said first, at its time
      return to <= 15 ? 92 : 46;
    case 'promised':
      return task.late ? 88 : to <= 120 ? 80 : 56;
    case 'reply':
      return (task.late ? 80 : 74) + Math.min(6, Math.floor(h));
    case 'booked':
      // a car expected: its hour near; not come for a while — asked about; a whole day — hardly
      return task.late ? (h <= 4 ? 60 : h <= 24 ? 44 : 28) : to <= 60 ? 66 : 40;
    case 'debt':
      return task.late ? 60 : 54;
    case 'returnBy':
      return task.late ? 58 : 52;
    case 'answer':
      return h > 96 ? 30 : task.late ? 50 : 42;
    case 'collect':
      return h > 24 * 10 ? 28 : task.late ? 46 : 42;
    case 'outsource':
      return task.late ? 46 : 40;
    case 'todo': {
      let w = task.important ? 64 : task.minor ? 14 : 42;
      if (task.timed) w += to > 60 ? 6 : h <= 3 ? 24 : 8;
      else if (task.late) w += 6;
      // a thing nobody has spoken of for days has waited — and can wait behind what is of today
      const days = todo ? (Date.parse(now) - lastWord(todo)) / 86_400_000 : 0;
      if (!task.timed && todo?.prioBy !== 'hand') w -= days >= 4 ? 28 : days >= 2 ? 14 : 0;
      if (todo && timesSaid(todo) >= 3) w += 4;
      return w;
    }
    case 'statement':
      return 38;
    // v1.169 (№15): the cars that left, to be asked about — worth saying by themselves (a story of their own, `after`)
    case 'followUp':
      return 38;
    default:
      return 25;
  }
}

function newsWeight(n: ZamNews, now: string): number {
  const base = { answer: 86, payment: 78, request: 72, quote: 80, booking: 58, prices: 60, stock: 38, scan: 55, server: 62, ownerPaid: 70, ownerOff: 74 }[n.kind] ?? 40;
  return hoursBetween(n.at, now) > 24 ? base - 22 : base;
}

/** A short hash that stays the same for the same words. */
export function printOf(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/** Every story of now, the heaviest first. */
export function zamStories(input: ZamInput): ZamStory[] {
  const { now } = input;
  const todoBy = new Map((input.todos ?? []).map((x) => [x.id, x]));
  // a customer with one car in the garage: what their chat says is about it
  const jobsOf = new Map<string, string[]>();
  for (const j of input.jobs ?? []) jobsOf.set(j.customerId, [...(jobsOf.get(j.customerId) ?? []), j.orderId]);
  const jobById = new Map((input.jobs ?? []).map((j) => [j.orderId, j]));
  const jobOfChat = new Map<string, string>();
  for (const x of input.tasks) if (x.kind === 'reply' && x.chat && x.orderId && (jobsOf.get(x.customerId)?.length ?? 1) === 1) jobOfChat.set(x.chat, x.orderId);
  const chatKey = (chat: string) => {
    if (chat === input.boss) return `w:${chat}`;
    const known = jobOfChat.get(chat);
    if (known) return `o:${known}`;
    const mine = jobsOf.get(input.customerOfChat?.get(chat) ?? '') ?? [];
    return mine.length === 1 ? `o:${mine[0]}` : `w:${chat}`;
  };
  const keyOf = (x: Task): string => {
    if (x.kind === 'debt') return 'debts';
    if (x.kind === 'statement') return 'statements';
    if (x.kind === 'followUp') return 'after';
    if (CALLS.includes(x.kind)) return 'calls';
    if ((x.kind === 'todo' || x.kind === 'reply') && x.chat) return chatKey(x.chat);
    if (x.kind === 'todo') return `t:${x.todoId}`;
    if (x.kind === 'reminder' && !x.orderId) return `r:${x.reminderId}`;
    return x.orderId ? `o:${x.orderId}` : x.key;
  };

  const groups = new Map<string, { tasks: Task[]; news: ZamNews[] }>();
  const at = (k: string) => groups.get(k) ?? groups.set(k, { tasks: [], news: [] }).get(k)!;
  for (const x of input.tasks) at(keyOf(x)).tasks.push(x);
  for (const n of input.news ?? []) at(n.orderId ? `o:${n.orderId}` : `n:${n.key}`).news.push(n);

  const out: ZamStory[] = [];
  for (const [key, g] of groups) {
    const weighed = [
      ...g.tasks.map((x) => ({ w: weightOf(x, now, todoBy.get(x.todoId ?? '')), task: x as Task | undefined, news: undefined as ZamNews | undefined })),
      ...g.news.map((n) => ({ w: newsWeight(n, now), task: undefined as Task | undefined, news: n as ZamNews | undefined })),
    ].sort((a, b) => b.w - a.w || (a.task?.at ?? a.news!.at).localeCompare(b.task?.at ?? b.news!.at));
    const top = weighed[0];
    const tasks = weighed.flatMap((x) => (x.task ? [x.task] : []));
    const news = weighed.flatMap((x) => (x.news ? [x.news] : []));
    const sum = key === 'debts' ? tasks.reduce((n, x) => n + (x.amountFils ?? 0), 0) : 0;
    // several things of one person weigh a little more than the heaviest of them; big money — more
    // (none of them heavy — nothing is taken off: a story of light things weighed less than one of them, v1.169)
    let score = top.w + Math.min(6, Math.max(0, weighed.filter((x) => x.w >= WORTH).length - 1) * 2);
    if (sum >= 20_000_00) score += 8;
    const chat = tasks.find((x) => x.chat)?.chat;
    if (chat && chat === input.boss) score += 12;
    const orderId = key.startsWith('o:') ? key.slice(2) : undefined;
    const job = orderId ? jobById.get(orderId) : undefined;
    const print = printOf(
      [
        ...tasks.map((x) => `${x.key}|${x.late ? 1 : 0}|${x.important ? 1 : x.minor ? -1 : 0}|${x.kind === 'todo' ? `${x.text}|${x.timed ? x.at : ''}` : ''}|${x.amountFils ?? ''}`),
        ...news.map((n) => n.key),
      ]
        .sort()
        .join('\n'),
    );
    const said = input.weight?.(print);
    // the AI's word moves a story a little — never one whose time the facts already say (a customer waiting, a promise, a reminder)
    if (said && !['reply', 'promised', 'reminder', 'answer'].includes(top.task?.kind ?? '')) score += (Math.min(5, Math.max(1, said)) - 3) * 7;
    out.push({
      key,
      lead: top.task?.kind ?? top.news!.kind,
      tasks,
      news,
      ...(orderId ? { orderId } : {}),
      ...(job?.customerId || tasks[0]?.customerId ? { customerId: job?.customerId || tasks[0]?.customerId } : {}),
      ...(job?.vehicleId || tasks.find((x) => x.vehicleId)?.vehicleId ? { vehicleId: job?.vehicleId || tasks.find((x) => x.vehicleId)?.vehicleId } : {}),
      ...(chat ? { chat } : {}),
      ...(tasks.find((x) => x.who)?.who ? { who: tasks.find((x) => x.who)!.who } : {}),
      late: tasks.some((x) => x.late),
      at: top.task?.at ?? top.news!.at,
      ...(sum ? { sumFils: sum } : {}),
      score,
      print,
    });
  }
  return out.sort((a, b) => b.score - a.score || a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
}

/**
 * The few that are said now: the heaviest, five at most; a light one only when there is little else. Debts past their term always
 * have their place (the owner: «напоминает об долгах»): a busy day of chats pushed them out of the five — they take the last one.
 * v1.169 (№15, the owner: «раньше зам напоминал мне об автомобилях клиента которым завершили работу, чтобы спросить клиентов как
 * машина»): so have the cars that left and nobody asked about.
 */
export function deckOf(stories: ZamStory[]): ZamStory[] {
  const out = stories.filter((s) => s.score >= WORTH).slice(0, DECK_MAX);
  const always = stories.filter((s) => (s.key === 'debts' && s.late) || s.key === 'after');
  const missing = always.filter((s) => !out.includes(s));
  for (let i = out.length - 1; i >= 0 && out.length + missing.length > DECK_MAX; i--) if (!always.includes(out[i])) out.splice(i, 1);
  out.push(...missing);
  for (const s of stories) {
    if (out.length >= FEW) break;
    if (s.score < WORTH && s.score >= LIGHT) out.push(s);
  }
  return out;
}

/**
 * «Все дела» (v1.108, the owner's note №112: «каша и хаос… полностью пересобрать»): the whole day as one short list — a row a person or
 * a car, whatever there is about them (until then — seven sections of single things, three kinds of rows). `now` — what is told now
 * (`told`, the keys of domain's `sessionDeck`: they keep their place while the list is open), `wait` — everything else: the lighter
 * ones, then what is of another day or was put off (`later`) — in the row of the same person when they have one (`ahead`: «Готово»,
 * «Потом», «Напомнить» of the row are about today's only).
 */
export function wholeList(stories: ZamStory[], later: ZamStory[], told: string[]): { now: ZamStory[]; wait: ZamStory[] } {
  const ahead = new Map(later.map((s) => [s.key, s]));
  const whole = new Map(
    stories.map((s) => {
      const more = ahead.get(s.key);
      ahead.delete(s.key);
      return [s.key, more ? { ...s, ahead: more.tasks } : s];
    }),
  );
  const now = told.flatMap((k) => (whole.has(k) ? [whole.get(k)!] : []));
  const first = new Set(now.map((s) => s.key));
  return { now, wait: [...[...whole.values()].filter((s) => !first.has(s.key)), ...[...ahead.values()].sort((a, b) => a.at.localeCompare(b.at))] };
}

/** A story as heavy as this joins what is being told (a customer wrote, a reminder's time came); a lighter one waits for the next look. */
export const URGENT = 70;

/**
 * What is told from the moment the screen is opened until it is closed: the deck of that moment. A story dealt with leaves and
 * nothing comes in its place (the screen has an end, unlike a list); an urgent one joins right after the one being read; one taken
 * back («Отменить») stands where it stood. `order` — every key told so far, `done` — how many of them have left.
 */
export function sessionDeck(before: string[] | undefined, stories: ZamStory[], current?: string): { order: string[]; deck: ZamStory[]; done: number } {
  const order = before ? [...before] : deckOf(stories).map((s) => s.key);
  const added = before ? stories.filter((s) => s.score >= URGENT && !before.includes(s.key)).map((s) => s.key) : [];
  if (added.length) {
    const at = current === undefined ? order.length : order.indexOf(current) + 1;
    order.splice(at || order.length, 0, ...added);
  }
  const by = new Map(stories.map((s) => [s.key, s]));
  const deck = order.flatMap((k) => (by.has(k) ? [by.get(k)!] : []));
  return { order, deck, done: order.length - deck.length };
}

/** Put into words by the AI: a story of several things, or a customer's own words to answer; one thing — the app's own words. */
export function wantsWords(s: ZamStory): boolean {
  if (['debts', 'after', 'calls', 'statements'].includes(s.key)) return false;
  return s.tasks.length + s.news.length > 1 || (s.lead === 'reply' && !!s.tasks[0]?.text);
}

/** The old things to do nobody speaks of: found by the AI, nothing said for this long, no day ahead — taken off in one tap. */
export const OLD_MS = 3 * 86_400_000;
export function oldTodos(todos: Todo[], now: string): Todo[] {
  const today = dubaiDate(now);
  return todos.filter((x) => !x.doneAt && !x.goneAt && x.kind !== 'hand' && x.prioBy !== 'hand' && !(x.day && x.day >= today) && Date.parse(now) - lastWord(x) > OLD_MS);
}

/* ---------- The AI's words ---------- */

export interface ZamWords {
  /** What it is, in a few words — large («Рашид ждёт цену мотора»). */
  head: string;
  /** What goes on and what to do, a sentence or two. */
  say: string;
  /** How much it matters now, 1..5. */
  weight?: number;
}

/** The numbers a text says, as plain digits («1 250.00» → 1250, «17:00» → 17, 0). */
export function numbersIn(text: string): string[] {
  return (text.replace(/(\d)[\s  ,](?=\d{3}(\D|$))/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
}

const clip = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * An answer of the AI taken for a story only when it can be said: words there, not too long, and every number in them is one of the
 * facts' (a sum, a time, a count it made up — the app's own words instead).
 */
export function zamWordsOf(raw: { head?: unknown; say?: unknown; weight?: unknown } | undefined, facts: string): ZamWords | undefined {
  const head = clip(raw?.head, 90).replace(/[.!]$/, '');
  const say = clip(raw?.say, 320);
  if (head.length < 3 || say.length < 3) return undefined;
  const known = new Set(numbersIn(facts));
  // small counts are the AI's own counting («три дела») — digits up to ten are let through
  if (numbersIn(`${head} ${say}`).some((n) => !known.has(n) && Number(n) > 10)) return undefined;
  const weight = Math.round(Number(raw?.weight));
  return { head: head.charAt(0).toUpperCase() + head.slice(1), say, ...(weight >= 1 && weight <= 5 ? { weight } : {}) };
}
