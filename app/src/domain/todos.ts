import { justAcks } from './clientNotes';
import { dubaiAt, dubaiDate, dubaiTime, formatDate, shiftDay } from './dates';
import { isSignatureLine } from './signature';
import type { Todo, TodoSaid } from './types';
import { kindOf, type WaMessage } from './whatsapp';

/*
 * v1.64 — the day's things to do from WhatsApp (the owner: «умный to do list дня из сообщений ватсапа, не важно это рабочий или
 * личный — любое сообщение, которое говорит делать что-то (независимо от языка), ИИ должен его обработать и добавить в to do
 * list… очень качественным должно быть»).
 *
 * Here — the rules only, no base and no screen: which new messages are worth the AI's look at all (no tokens for «ok», 👍, a
 * sticker), each message as a line for it, what of its answer is taken (only a thing tied to a new message, sure enough, with a
 * day that can be so), the day and time a thing is due, and the list as the screen shows it. The reading — services/todoWatch.ts,
 * the writing — services/todos.ts.
 */

/**
 * A chat is read when it has been quiet this long after its last message (a talk comes in bursts, answers come). v1.82 (the owner:
 * «чтобы расход токенов был оптимизированным»): 3 minutes, not 40 seconds — half of all the AI's input went on this question (160–367
 * a day, ~1 600 tokens of rules in each): a talk of ten minutes was read in five bites.
 */
export const TODO_QUIET_MS = 3 * 60_000;
/** Read along with a chat whose time came, when quiet this long: one question for them both. */
export const TODO_ALONG_MS = 50_000;
/**
 * v1.86 (the AI audit Т3): the chats read in passes, a pass at most once in this — every chat gone quiet since the last one in one
 * question (until v1.86 a chat's own timer and most often a question of its own: 1 276 in eight days, the same rules in each).
 */
export const TODO_PASS_MS = TODO_QUIET_MS;

/*
 * v1.86 (the AI audit К1): a chat whose things the manager takes off one by one — all, or nearly — is read less often: its talk waits
 * for `NOISY_EVERY_MS` (or a full screen of new messages) and is read in one question. Only his word on each counts: done by him, or
 * taken off by him alone (`stale` — «Убрать старые», and four or more taken off in one minute — the list cleaned — are no word on
 * them). Replayed on the garage's 430 things of 16/12: no chat is so (taken off one by one — 27, done by him — 145, the AI closed
 * 169); a softer rule (four, 75 %) would have slowed a chat with a thing he did — not taken.
 */
export const NOISY_DAYS = 21;
export const NOISY_JUDGED = 5;
export const NOISY_SHARE = 0.8;
export const NOISY_EVERY_MS = 60 * 60_000;

/** The chats read less often now (the things of the AI written in the last `NOISY_DAYS`). */
export function noisyChats(todos: Todo[], nowMs: number): Set<string> {
  const ai = todos.filter((t) => t.kind !== 'hand' && t.from?.chat && !t.twinOf && nowMs - Date.parse(t.createdAt) < NOISY_DAYS * 86_400_000);
  // a list cleaned: four or more taken off by hand in one minute
  const minute = (s?: string) => (s ?? '').slice(0, 16);
  const perMinute = new Map<string, number>();
  for (const t of todos) if (t.goneBy === 'hand' && t.goneAt) perMinute.set(minute(t.goneAt), (perMinute.get(minute(t.goneAt)) ?? 0) + 1);
  const by = new Map<string, { judged: number; off: number }>();
  for (const t of ai) {
    const done = t.doneBy === 'hand';
    const off = t.goneBy === 'hand' && !t.stale && (perMinute.get(minute(t.goneAt)) ?? 0) < 4;
    if (!done && !off) continue;
    const c = by.get(t.from!.chat) ?? { judged: 0, off: 0 };
    c.judged++;
    if (off) c.off++;
    by.set(t.from!.chat, c);
  }
  return new Set([...by].filter(([, c]) => c.judged >= NOISY_JUDGED && c.off / c.judged >= NOISY_SHARE).map(([chat]) => chat));
}
/** The AI's word taken from this sure on. */
export const TODO_SURE = 0.6;
/** At most this many new things from one chat's talk (a wall of words is no list of twenty jobs). */
export const TODO_MAX = 8;
/** A thing's words — this long at most. */
export const TODO_TEXT_MAX = 140;
/** A day said further than this ahead is not taken as said (a misread year). */
const AHEAD_DAYS = 120;

/** A chat as the AI is told of it. */
export type TodoChatKind = 'person' | 'group' | 'self';

/**
 * The new messages of a chat worth the AI's look: any words beyond a thank-you, «ok», a greeting (either side — his own «завтра
 * скину» is a promise; «Call me» is two short words and a thing to do), a voice message (either side), a photo or a file with
 * such a caption. Nothing else (a sticker, a photo alone, a reaction, a deleted message).
 */
export function worthTodo(msgs: Pick<WaMessage, 'type' | 'text'>[]): boolean {
  return msgs.some((m) => {
    const kind = kindOf(m.type);
    if (kind === 'voice' || kind === 'audio') return true;
    if (kind !== 'text' && kind !== 'photo' && kind !== 'video' && kind !== 'file') return false;
    return !justAcks(m.text ?? '');
  });
}

/**
 * v1.78 (the owner's note #56: «проверь тут задачи дублируются часто» — one parts request sent to eight suppliers gave eight «find the
 * price and availability of …»): the app's own message to a supplier — its parts request, its order, «спросить снова» — signed with
 * the garage's name (`domain/signature.ts`). The app follows it itself: no thing of the manager's comes of it.
 */
export function appSigned(text: string | undefined): boolean {
  return (text ?? '').split('\n').some((l) => isSignatureLine(l.trim()));
}

/** v1.78: a parts price asked ("find the price and availability of …") — what the app's requests do, not a thing to do. */
export function asksPartsPrice(text: string): boolean {
  return /\bprices?\b[^.]*\bavailab|\bavailab[^.]*\bprices?\b|цен[аыуе]?\s[^.]*наличи|наличи[^.]*\sцен/i.test(text);
}

/** What is not talk: a message WhatsApp itself put there, one deleted. */
export const notTalk = (m: Pick<WaMessage, 'type'>) => ['notification', 'e2e_notification', 'gp2', 'revoked', 'call_log', 'protocol', 'ciphertext'].includes(m.type);

/**
 * A message as a line for the AI: its short id, its day (when not today) and time, who («Me» — the manager), what it answers
 * (a reply to his message says it is to him), its words — a voice message's as the AI wrote it down, a photo's caption.
 */
export function todoLine(m: WaMessage, id: string | undefined, voice: Map<string, string>, them: string, today: string): string {
  const kind = kindOf(m.type);
  const who = m.me ? 'Me' : m.from?.name || m.from?.phone || them || 'Someone';
  const words = (m.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 700);
  const body =
    kind === 'voice' || kind === 'audio'
      ? `(voice) ${voice.get(m.id) ?? '…'}`
      : kind === 'text'
        ? words
        : `[${kind}]${words ? ` ${words}` : ''}`;
  const iso = new Date(m.t).toISOString();
  const day = dubaiDate(iso);
  const when = `${day === today ? '' : `${formatDate(day).slice(0, 5)} `}${dubaiTime(iso)}`;
  const quote = m.quote ? ` (replying to ${m.quote.me ? 'Me' : 'them'}: «${(m.quote.text || `[${kindOf(m.quote.type)}]`).replace(/\s+/g, ' ').trim().slice(0, 80)}»)` : '';
  return `${id ? `[${id}] ` : ''}${when} ${who}${m.fwd ? ' (forwarded)' : ''}${quote}: ${body}`;
}

/** The AI's answer for one chat (server/src/ai.mjs `todo`). */
export interface AiTodo {
  text: string;
  kind: string;
  /** The new message it comes from (`m3`). */
  from: string;
  who: string;
  /** YYYY-MM-DD or ''; HH:MM or ''. */
  day: string;
  time: string;
  sure: number;
  /** v1.74: «high» · «normal» · «low» (none — an older server: ordinary). */
  prio?: string;
  /** v1.74: the thing on the list (`t2`) this one says again — '' when it is new. */
  same?: string;
}
export interface AiTodoChat {
  chat: string;
  todos: AiTodo[];
  /** Things on the list (`t1`…) the new messages say are done; called off; moved to another day or time. */
  done: string[];
  gone: string[];
  moved: { t: string; day: string; time: string }[];
}

/** A thing's words as compared (the same thing said twice is one): letters and digits only, lower case. */
export const sameWords = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/*
 * v1.74 — one thing once (the owner: «иногда в чате несколько раз пишем про одну вещь — в to do list сохраняется несколько раз»).
 * The AI is told which things are on the list and says when a message only says one of them again (`same`); and, as it does not
 * always, the app itself knows two lines of one thing — without AI: the words that say which thing it is (the person, the part,
 * the document — their stems: «Ахмеду» and «Ахмеда» are one), what is done to it (send — «отправить», «скинуть», «прислать»,
 * «send»: one verb), and its numbers (500 AED and 300 AED are two transfers; «2 канистры 5W-30» is «масло 5W-30» told more).
 * When the thing is due (today, at 5) does not tell one thing from another: its day is its own field.
 */

/** Words that do not say which thing it is: little words, days and times said, «please», «срочно». */
const STOP = new Set(
  (
    'в во на за с со у к ко по для и или а но о об от до из при про над под без через это этот эта эту эти тот та ту то же ли бы не ни ' +
    'его ему ей её ее их им ими мне меня мой моя мою моё мое мои свой свою своё свои твой твою наш нашу ваш вашу тебе тебя вам вас нам нас ' +
    'ещё еще уже тоже также все всё весь всю там тут здесь как что чтобы когда где пока надо нужно можно пожалуйста срочно сегодня завтра ' +
    'послезавтра вечером утром днём днем ночью сейчас потом позже сразу скорее быстро обязательно насчёт насчет aed дирхам дирхамов дх ' +
    'the a an to for of on in at by with from and or but my me his her him their them your you it its this that these those our us we ' +
    'please pls plz asap urgent urgently today tomorrow tonight morning evening now later again also too about aed dhs dh'
  ).split(' '),
);

/** What is done to the thing: the words of one deed — one word (their beginnings). */
const DEEDS: [string, string[]][] = [
  ['send', ['отправ', 'скин', 'присл', 'пришл', 'присыл', 'пересл', 'перешл', 'кинь', 'кину', 'send', 'sent', 'forward', 'share']],
  ['call', ['позвон', 'звон', 'перезвон', 'набер', 'набра', 'call', 'ring', 'phone']],
  ['buy', ['купи', 'купл', 'покуп', 'закуп', 'заказ', 'buy', 'bought', 'purchas', 'order']],
  ['pay', ['оплат', 'заплат', 'уплат', 'платеж', 'платёж', 'перевед', 'перевест', 'перевод', 'перечисл', 'pay', 'paid', 'transfer']],
  ['check', ['провер', 'посмотр', 'глян', 'check', 'look', 'inspect']],
  ['bring', ['привез', 'привёз', 'привоз', 'принес', 'принёс', 'принос', 'достав', 'bring', 'brought', 'deliver']],
  ['pick', ['забер', 'забра', 'забир', 'pick', 'collect']],
  ['remind', ['напомн', 'remind']],
  ['book', ['запиш', 'записа', 'заброн', 'бронир', 'book', 'reserv']],
  ['tell', ['ответ', 'напиш', 'написа', 'сообщ', 'сказа', 'скаж', 'reply', 'answer', 'write', 'tell', 'inform']],
];

const ENDINGS = ['иями', 'ями', 'ами', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ией', 'ием', 'иях', 'ться', 'тся', 'ях', 'ах', 'ов', 'ев', 'ей', 'ой', 'ий', 'ый', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ую', 'юю', 'ом', 'ем', 'ам', 'ям', 'ть', 'ти', 'ешь', 'ишь', 'ет', 'ит', 'ут', 'ют', 'ат', 'ят', 'ся', 'сь', 'а', 'я', 'о', 'е', 'ы', 'и', 'у', 'ю', 'ь', 'й'];

/** A word without its ending (Russian cases and verb forms, English plurals and tenses) — never shorter than 3 letters. */
function stem(w: string): string {
  if (/\d/.test(w)) return w;
  if (/^[a-z]+$/.test(w)) return w.length > 4 ? w.replace(/(ies|es|ed|ing|s)$/, '') : w;
  for (const e of ENDINGS) if (w.endsWith(e) && w.length - e.length >= 3) return w.slice(0, -e.length);
  return w;
}

interface TodoWords {
  /** What is done (`DEEDS`). */
  deeds: Set<string>;
  /** Which thing it is: the stems of the other words. */
  words: string[];
  /** Its numbers (a sum, a count, «5w30»). */
  nums: Set<string>;
}

/** A thing's line taken apart: its deeds, its words, its numbers (a time and a date said are not the thing). */
export function todoWords(text: string): TodoWords {
  const s = String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    // a time, a date — when, not what
    .replace(/\b\d{1,2}[:.]\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?\b/g, ' ')
    // «5W-30», «1,250», «A-123» — one token
    .replace(/(?<=[\p{L}\p{N}])[-,/](?=\p{N})/gu, '');
  const out: TodoWords = { deeds: new Set(), words: [], nums: new Set() };
  for (const w of s.split(/[^\p{L}\p{N}]+/u)) {
    if (!w || STOP.has(w)) continue;
    if (/\d/.test(w)) {
      out.nums.add(w);
      continue;
    }
    const deed = DEEDS.find(([, starts]) => starts.some((x) => w.startsWith(x)))?.[0];
    if (deed) out.deeds.add(deed);
    else if (w.length >= 2) out.words.push(stem(w));
  }
  return out;
}

/** Two stems of one word: the same, or one begins the other (at least four letters — «отправ» / «отправи»). */
const oneWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/**
 * Two lines of one thing. The words of the smaller found in the larger (four of five at least — and half of the larger: «Позвонить
 * маме» is not «позвонить маме, Лейле и в банк»); the same deed when both say one; the numbers of one among the other's. `far` —
 * two chats, or a typed one and a found one: «Отправить фото» to two customers is two things — two words or numbers in common at
 * least.
 */
export function sameTodo(a: string, b: string, far = false): boolean {
  if (sameWords(a) === sameWords(b) && !far) return true;
  const x = todoWords(a);
  const y = todoWords(b);
  const within = (p: Set<string>, q: Set<string>) => [...p].every((n) => q.has(n));
  if (!within(x.nums, y.nums) && !within(y.nums, x.nums)) return false;
  if (x.deeds.size && y.deeds.size && ![...x.deeds].some((d) => y.deeds.has(d))) return false;
  const [small, large] = x.words.length <= y.words.length ? [x.words, y.words] : [y.words, x.words];
  if (!small.length) return false;
  const shared = small.filter((w) => large.some((v) => oneWord(w, v))).length;
  const nums = Math.min(x.nums.size, y.nums.size);
  if (shared < 0.8 * small.length || shared < 0.5 * large.length) return false;
  // a line with no deed — its words say it all: two at least
  if ((!x.deeds.size || !y.deeds.size) && shared + nums < 2) return false;
  return !far || shared + nums >= 2;
}

/** A thing done or taken off this long after a message saying it again — that message is a new ask, not the old one. */
export const TWIN_AFTER_MS = 12 * 3600_000;
/** The other messages that said a thing — at most this many kept. */
export const MORE_MAX = 10;

/** The messages that said a thing: the first, then each again — the last one is the freshest word. */
export function saidOf(t: Pick<Todo, 'from' | 'more'>): TodoSaid[] {
  const first: TodoSaid[] = t.from ? [{ chat: t.from.chat, msg: t.from.msg, t: t.from.t, ...(t.from.who ? { who: t.from.who } : {}), ...(t.from.mine ? { mine: true } : {}) }] : [];
  return [...first, ...(t.more ?? [])].sort((p, q) => p.t - q.t);
}

/** How many times it was said (1 — once). */
export const timesSaid = (t: Pick<Todo, 'from' | 'more'>) => Math.max(1, saidOf(t).length);

/** A message added to the ones that said a thing (once; the newest `MORE_MAX` kept). */
export function withSaid(more: TodoSaid[] | undefined, said: TodoSaid, from?: Todo['from']): TodoSaid[] {
  const list = more ?? [];
  if (from?.msg === said.msg || list.some((m) => m.msg === said.msg)) return list;
  return [...list, said].sort((p, q) => p.t - q.t).slice(-MORE_MAX);
}

/*
 * v1.74 — the important apart from the rest (the owner: «выделять самые важные от неважных»). The AI says how much each thing
 * matters (`prio`: money, the boss or a customer waiting, a deadline, «срочно» — high; «как будет время», small errands — low); the
 * manager can say it himself (then the AI's word is not taken); someone who had to remind of it — said again `REMIND_AFTER_MS` or
 * more after it was first said — shows it matters to them: a step higher (the same talk going on, the manager reminding himself —
 * not: «we write about one thing several times» is a talk, not a reminder).
 */

/** Said again this long after it was first said — a reminder. */
export const REMIND_AFTER_MS = 2 * 3600_000;
export type TodoPrio = 'high' | 'normal' | 'low';
const PRIO_STEP: Record<TodoPrio, number> = { low: 0, normal: 1, high: 2 };
const PRIO_OF = ['low', 'normal', 'high'] as const;

/** The AI's word on how much a thing matters, as kept: «high» · «low» · nothing (ordinary). */
export function prioSaid(p: unknown): Todo['prio'] {
  const w = String(p ?? '').trim().toLowerCase();
  return w === 'high' ? 'high' : w === 'low' ? 'low' : undefined;
}

/** How much a thing matters on the list: the manager's word; else the AI's, a step higher when someone else had to remind of it. */
export function prioOf(t: Pick<Todo, 'prio' | 'prioBy' | 'more' | 'from'> & { createdAt?: string }): TodoPrio {
  const said: TodoPrio = t.prio ?? 'normal';
  if (t.prioBy === 'hand') return said;
  const first = t.from?.t ?? Date.parse(t.createdAt ?? '');
  const reminded = (t.more ?? []).some((m) => !m.mine && m.t - first >= REMIND_AFTER_MS);
  return reminded ? PRIO_OF[Math.min(2, PRIO_STEP[said] + 1)] : said;
}

/** The higher of two words on how much it matters (kept: «high» · «low» · nothing). */
function higher(a: Todo['prio'], b: Todo['prio']): Todo['prio'] {
  const s = Math.max(PRIO_STEP[a ?? 'normal'], PRIO_STEP[b ?? 'normal']);
  return s === 2 ? 'high' : s === 0 ? 'low' : undefined;
}

/** A thing's words as kept: one line, no quotes around it, the first letter big, not too long. */
export function cleanTodoText(s: string): string {
  let t = String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[-–—•*·\d.)\s]+/, '')
    .replace(/^["«“„']+|["»”'.;,]+$/g, '')
    .trim();
  if (t.length > TODO_TEXT_MAX) t = `${t.slice(0, TODO_TEXT_MAX - 1).replace(/\s+\S*$/, '')}…`;
  return t ? t[0].toLocaleUpperCase() + t.slice(1) : '';
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/**
 * The day and time a thing is due, as the AI said them — only what can be so: a real day, not before the day of its message
 * (a day before it is a misread — no day), not further than `AHEAD_DAYS` from today; a time alone — the day of its message
 * (passed already then — the next day). Nothing said — nothing.
 */
export function dueOf(day: string, time: string, msgT: number, now: string): { day?: string; at?: string } {
  const msgDay = dubaiDate(new Date(msgT).toISOString());
  const today = dubaiDate(now);
  const t = TIME.exec(String(time ?? '').trim());
  let d = DAY.test(String(day ?? '').trim()) && Number.isFinite(Date.parse(`${day}T00:00:00Z`)) ? String(day).trim() : '';
  if (d && (d < msgDay || d > shiftDay(today, AHEAD_DAYS))) d = '';
  if (!d && !t) return {};
  if (!d && t) {
    const same = dubaiAt(msgDay, Number(t[1]), Number(t[2]));
    d = Date.parse(same) > msgT ? msgDay : shiftDay(msgDay, 1);
  }
  return t ? { day: d, at: dubaiAt(d, Number(t[1]), Number(t[2])) } : { day: d };
}

/** A thing found in a message: the same id on every device (the chat, the message, its place in the answer). */
export const todoIdOf = (chat: string, msg: string, n: number) => `wa~${chat}~${msg}~${n}`;

export interface TodoChatMeta {
  id: string;
  name: string;
  kind: TodoChatKind;
}

/** v1.74: a thing on the list a new message only says again. */
export interface TodoAgain {
  id: string;
  said: TodoSaid;
  /** The day or time the new word gives it (the latest word wins). */
  due?: { day?: string; at?: string };
  /** The AI's word on how much it matters now. */
  prio?: Todo['prio'];
}

export interface TakenTodos {
  add: Todo[];
  /** v1.74: things on the list the new messages only say again — one thing, said once more (not a second one). */
  again: TodoAgain[];
  done: string[];
  gone: string[];
  moved: { id: string; day?: string; at?: string }[];
}

/**
 * What of the AI's answer for a chat is taken: each thing tied to one of the new messages (`byShort`), sure enough, with words —
 * new, or (v1.74) one already on the list said again: the AI's `same` (t2), or the app sees it is (`sameTodo`: this chat's things,
 * a thing of this same talk, the other chats' and the typed ones — `far`); then it is that thing said once more (`again`: who and
 * when, its new day or time, how much it matters), not a second one. Done or taken off before that message or within
 * `TWIN_AFTER_MS` after it — not again («ты отправил?»). The list's own things (`open`: `t1`… in the order they were given — the open
 * ones, then those done or taken off lately) the new messages say are done, called off or moved — only open ones. Never more than
 * `TODO_MAX` new.
 */
export function takeTodos(input: {
  chat: TodoChatMeta;
  answer: AiTodoChat | undefined;
  byShort: Map<string, WaMessage>;
  /** This chat's things given to the AI as t1… (open, then lately done or taken off). */
  open: Todo[];
  /** This chat's things (open, done, taken off) — none written twice. */
  all: Todo[];
  /** v1.74: the other chats' things and the typed ones — the same thing from there is that one. */
  others?: Todo[];
  now: string;
}): TakenTodos {
  const out: TakenTodos = { add: [], again: [], done: [], gone: [], moved: [] };
  const a = input.answer;
  if (!a) return out;
  const ids = new Set(input.all.map((t) => t.id));
  const byT = (t: unknown) => {
    const k = /^t(\d+)$/.exec(String(t ?? '').trim());
    return k ? input.open[Number(k[1]) - 1] : undefined;
  };
  const mine = input.all.filter((t) => !t.twinOf);
  const mineOpen = mine.filter(isOpen);
  const theirs = (input.others ?? []).filter((t) => isOpen(t) && !t.twinOf && t.from?.chat !== input.chat.id);
  /** Done or taken off when this message came, or soon after: its saying it again is the old thing («ты отправил?»). */
  const holds = (t: Todo, msgT: number) => {
    const end = t.doneAt ?? t.goneAt;
    return !!end && Date.parse(end) > msgT - TWIN_AFTER_MS;
  };
  for (const [n, x] of (a.todos ?? []).entries()) {
    const m = input.byShort.get(String(x?.from ?? '').trim());
    const text = cleanTodoText(x?.text);
    const sure = Number(x?.sure);
    if (!m || text.length < 3 || !(sure >= TODO_SURE)) continue;
    // v1.78: the app's own signed request is no thing of the manager's (it is followed by the app)
    if (m.me && appSigned(m.text)) continue;
    const who = String(x?.who ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const said: TodoSaid = { chat: input.chat.id, msg: m.id, t: m.t, ...(who && !m.me && who.toLowerCase() !== 'me' ? { who } : {}), ...(m.me ? { mine: true } : {}) };
    const due = dueOf(x.day, x.time, m.t, input.now);
    const prio = prioSaid(x.prio);
    // said again: the AI's word, else the app's own eye — this chat's open things, this talk's new ones, this chat's done just
    // then, the other chats' and the typed ones
    const named = byT(x?.same);
    const twin =
      (named && (isOpen(named) || holds(named, m.t)) ? named : undefined) ??
      mineOpen.find((t) => sameTodo(t.text, text)) ??
      out.add.find((t) => sameTodo(t.text, text)) ??
      mine.find((t) => !isOpen(t) && holds(t, m.t) && sameTodo(t.text, text)) ??
      theirs.find((t) => sameTodo(t.text, text, true));
    if (twin) {
      if (!isOpen(twin)) continue;
      const fresh = out.add.find((t) => t === twin);
      if (fresh) {
        // one thing said twice in this talk: one new thing, both its messages; the later word's day; the higher word
        const last = Math.max(...saidOf(fresh).map((s) => s.t));
        fresh.more = withSaid(fresh.more, said, fresh.from);
        if (!fresh.more.length) delete fresh.more;
        if (due.day && m.t >= last) {
          delete fresh.day;
          delete fresh.at;
          Object.assign(fresh, due);
        }
        const p = higher(fresh.prio, prio);
        if (p) fresh.prio = p;
        continue;
      }
      out.again.push({ id: twin.id, said, ...(due.day ? { due } : {}), ...(prio ? { prio } : {}) });
      continue;
    }
    if (out.add.length >= TODO_MAX) continue;
    const id = todoIdOf(input.chat.id, m.id, n);
    if (ids.has(id)) continue;
    const kind: Todo['kind'] = input.chat.kind === 'self' ? 'self' : x.kind === 'promise' ? 'promise' : x.kind === 'self' ? 'self' : 'ask';
    out.add.push({
      id,
      text,
      ...due,
      from: { chat: input.chat.id, name: input.chat.name.slice(0, 80), msg: m.id, t: m.t, ...(who && who.toLowerCase() !== 'me' ? { who } : {}), ...(m.me ? { mine: true } : {}), ...(input.chat.kind === 'group' ? { group: true } : {}) },
      kind,
      sure: Math.round(Math.min(1, sure) * 100) / 100,
      ...(prio ? { prio } : {}),
      createdAt: input.now,
    });
  }
  const done = new Set<string>();
  for (const t of a.done ?? []) {
    const x = byT(t);
    if (x && isOpen(x)) done.add(x.id);
  }
  out.done = [...done];
  out.gone = [...new Set((a.gone ?? []).map(byT).filter((x): x is Todo => !!x && isOpen(x) && !done.has(x.id)).map((x) => x.id))];
  for (const mv of a.moved ?? []) {
    const x = byT(mv?.t);
    if (!x || !isOpen(x) || done.has(x.id) || out.gone.includes(x.id)) continue;
    const due = dueOf(mv.day, mv.time, Date.parse(input.now), input.now);
    if (due.day && (due.day !== x.day || due.at !== x.at)) out.moved.push({ id: x.id, ...due });
  }
  return out;
}

/**
 * v1.74: the same thing on the list twice (written before v1.74, or by two chats): which stays — a typed one first (the manager's
 * own words), then the oldest — and its twins. Only open things; two typed ones are the manager's choice — never twins.
 */
export function twinsOf(todos: Todo[]): { keep: Todo; twins: Todo[] }[] {
  const open = todos
    .filter((t) => isOpen(t) && !t.twinOf)
    .sort((a, b) => (a.kind === 'hand' ? 0 : 1) - (b.kind === 'hand' ? 0 : 1) || a.createdAt.localeCompare(b.createdAt) || (a.from?.t ?? 0) - (b.from?.t ?? 0) || a.id.localeCompare(b.id));
  const groups: { keep: Todo; twins: Todo[] }[] = [];
  for (const t of open) {
    const g = groups.find((x) => !(x.keep.kind === 'hand' && t.kind === 'hand') && sameTodo(x.keep.text, t.text, !(x.keep.from && t.from && x.keep.from.chat === t.from.chat)));
    if (g) g.twins.push(t);
    else groups.push({ keep: t, twins: [] });
  }
  return groups.filter((g) => g.twins.length);
}

/** The thing that stays, with its twins: each message that said them, the sooner day and time, the higher word on how much it matters. */
export function mergedTwin(keep: Todo, twins: Todo[], now: string): Todo {
  let more = keep.more;
  for (const t of twins) for (const s of saidOf(t)) more = withSaid(more, s, keep.from);
  const next: Todo = { ...keep, updatedAt: now };
  if (more?.length) next.more = more;
  for (const t of twins) {
    if (!t.day || (next.day && todoMoment(t) >= todoMoment(next))) continue;
    next.day = t.day;
    if (t.at) next.at = t.at;
    else delete next.at;
  }
  if (keep.prioBy !== 'hand') {
    const p = twins.reduce<Todo['prio']>((p, t) => higher(p, t.prio), keep.prio);
    if (p) next.prio = p;
    else delete next.prio;
  }
  return next;
}

/**
 * v1.74: a thing said again, on the list: the message among those that said it; the new day or time when it is the latest word;
 * the higher word on how much it matters (unless the manager set it). Nothing new — the same thing back.
 */
export function saidAgain(t: Todo, g: TodoAgain, now: string): Todo {
  const last = Math.max(...saidOf(t).map((s) => s.t), 0);
  const more = withSaid(t.more, g.said, t.from);
  const next: Todo = { ...t };
  if (more.length) next.more = more;
  if (g.due?.day && g.said.t >= last && (g.due.day !== t.day || g.due.at !== t.at)) {
    delete next.day;
    delete next.at;
    Object.assign(next, g.due);
  }
  if (t.prioBy !== 'hand') {
    const p = higher(t.prio, g.prio);
    if (p) next.prio = p;
    else delete next.prio;
  }
  const same = JSON.stringify(next) === JSON.stringify(t);
  return same ? t : { ...next, updatedAt: now };
}

/** Still to do: not done, not taken off. */
export const isOpen = (t: Pick<Todo, 'doneAt' | 'goneAt'>) => !t.doneAt && !t.goneAt;

/** A thing past its time: its time gone, or its day before today. */
export function isLate(t: Pick<Todo, 'day' | 'at'>, now: string): boolean {
  if (t.at) return t.at <= now;
  return !!t.day && t.day < dubaiDate(now);
}

/** The moment a thing is about, for the order of «Сегодня» and the phone's notification: its time, its day, or when it came. */
export const todoMoment = (t: Pick<Todo, 'day' | 'at' | 'createdAt' | 'from'>): string => t.at ?? (t.day ? `${t.day}T00:00:00.000Z` : t.from ? new Date(t.from.t).toISOString() : t.createdAt);

export type TodoSection = 'late' | 'top' | 'today' | 'low' | 'later' | 'done';

/** When a thing was last said (its freshest message), else when it was written — «the newest first». */
const lastSaidAt = (t: Todo) => {
  const s = saidOf(t);
  return s.length ? new Date(s[s.length - 1].t).toISOString() : t.createdAt;
};

/**
 * The list as the screen shows it: «Просрочено» (its time or day gone — the important first, then the oldest), and of the rest to
 * do now, v1.74 — «Важно» (`prioOf` high), «Сегодня» (ordinary), «Не срочно» (low): each by its time, then a day, then those without
 * one, the last said first; «Позже» (a day ahead — the soonest first, the important first in a day), «Сделано» (done today, the last
 * first). Taken off — nowhere.
 */
export function todoSections(todos: Todo[], now: string): { key: TodoSection; list: Todo[] }[] {
  const today = dubaiDate(now);
  const by: Record<TodoSection, Todo[]> = { late: [], top: [], today: [], low: [], later: [], done: [] };
  const prio = new Map<Todo, TodoPrio>();
  for (const t of todos) {
    if (t.goneAt) continue;
    if (t.doneAt) {
      if (dubaiDate(t.doneAt) === today) by.done.push(t);
      continue;
    }
    const p = prioOf(t);
    prio.set(t, p);
    if (isLate(t, now)) by.late.push(t);
    else if (t.day && t.day > today) by.later.push(t);
    else by[p === 'high' ? 'top' : p === 'low' ? 'low' : 'today'].push(t);
  }
  const moment = (t: Todo) => todoMoment(t);
  const hi = (t: Todo) => (prio.get(t) === 'high' ? 0 : 1);
  by.late.sort((a, b) => hi(a) - hi(b) || moment(a).localeCompare(moment(b)));
  by.later.sort((a, b) => (a.day ?? '').localeCompare(b.day ?? '') || hi(a) - hi(b) || moment(a).localeCompare(moment(b)));
  // now: a time first (by it), then a day without a time, then the rest — the last said first
  const rank = (t: Todo) => (t.at ? 0 : t.day ? 1 : 2);
  const nowOrder = (a: Todo, b: Todo) => rank(a) - rank(b) || (rank(a) === 2 ? lastSaidAt(b).localeCompare(lastSaidAt(a)) : moment(a).localeCompare(moment(b)));
  for (const k of ['top', 'today', 'low'] as const) by[k].sort(nowOrder);
  by.done.sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));
  return (['late', 'top', 'today', 'low', 'later', 'done'] as const).filter((k) => by[k].length).map((key) => ({ key, list: by[key] }));
}

/** How many are to do today (late and today's), how many of them matter most (late or important), how many came and are not looked at yet. */
export function todoCounts(todos: Todo[], now: string): { due: number; top: number; fresh: number } {
  const today = dubaiDate(now);
  let due = 0;
  let top = 0;
  let fresh = 0;
  for (const t of todos) {
    if (!isOpen(t)) continue;
    if (!t.day || t.day <= today) {
      due++;
      if (isLate(t, now) || prioOf(t) === 'high') top++;
    }
    if (!t.seenAt && t.kind !== 'hand') fresh++;
  }
  return { due, top, fresh };
}
