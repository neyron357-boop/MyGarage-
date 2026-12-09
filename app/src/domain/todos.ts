import { justAcks } from './clientNotes';
import { dubaiAt, dubaiDate, dubaiTime, formatDate, shiftDay } from './dates';
import type { Todo } from './types';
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

/** A chat is read when it has been quiet this long after its last message (a talk comes in bursts, answers come). */
export const TODO_QUIET_MS = 40_000;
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

export interface TakenTodos {
  add: Todo[];
  done: string[];
  gone: string[];
  moved: { id: string; day?: string; at?: string }[];
}

/**
 * What of the AI's answer for a chat is taken: each thing tied to one of the new messages (`byShort`), sure enough, with words,
 * not on the list already (open, done or taken off — the same words from this chat); the list's own things (`open`: `t1`… in
 * the order they were given) the new messages say are done, called off or moved. Never more than `TODO_MAX` new.
 */
export function takeTodos(input: {
  chat: TodoChatMeta;
  answer: AiTodoChat | undefined;
  byShort: Map<string, WaMessage>;
  /** This chat's things on the list (open — they were given to the AI as t1…; all — not written twice). */
  open: Todo[];
  all: Todo[];
  now: string;
}): TakenTodos {
  const out: TakenTodos = { add: [], done: [], gone: [], moved: [] };
  const a = input.answer;
  if (!a) return out;
  const seen = new Set(input.all.map((t) => sameWords(t.text)));
  const ids = new Set(input.all.map((t) => t.id));
  for (const [n, x] of (a.todos ?? []).entries()) {
    if (out.add.length >= TODO_MAX) break;
    const m = input.byShort.get(String(x?.from ?? '').trim());
    const text = cleanTodoText(x?.text);
    const sure = Number(x?.sure);
    if (!m || text.length < 3 || !(sure >= TODO_SURE)) continue;
    const key = sameWords(text);
    if (!key || seen.has(key)) continue;
    const id = todoIdOf(input.chat.id, m.id, n);
    if (ids.has(id)) continue;
    seen.add(key);
    const kind: Todo['kind'] = input.chat.kind === 'self' ? 'self' : x.kind === 'promise' ? 'promise' : x.kind === 'self' ? 'self' : 'ask';
    const who = String(x?.who ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    out.add.push({
      id,
      text,
      ...dueOf(x.day, x.time, m.t, input.now),
      from: { chat: input.chat.id, name: input.chat.name.slice(0, 80), msg: m.id, t: m.t, ...(who && who.toLowerCase() !== 'me' ? { who } : {}), ...(m.me ? { mine: true } : {}), ...(input.chat.kind === 'group' ? { group: true } : {}) },
      kind,
      sure: Math.round(Math.min(1, sure) * 100) / 100,
      createdAt: input.now,
    });
  }
  const byT = (t: string) => {
    const k = /^t(\d+)$/.exec(String(t ?? '').trim());
    return k ? input.open[Number(k[1]) - 1] : undefined;
  };
  const done = new Set<string>();
  for (const t of a.done ?? []) {
    const x = byT(t);
    if (x && !x.doneAt && !x.goneAt) done.add(x.id);
  }
  out.done = [...done];
  out.gone = [...new Set((a.gone ?? []).map(byT).filter((x): x is Todo => !!x && !x.doneAt && !x.goneAt && !done.has(x.id)).map((x) => x.id))];
  for (const mv of a.moved ?? []) {
    const x = byT(mv?.t);
    if (!x || done.has(x.id) || out.gone.includes(x.id)) continue;
    const due = dueOf(mv.day, mv.time, Date.parse(input.now), input.now);
    if (due.day && (due.day !== x.day || due.at !== x.at)) out.moved.push({ id: x.id, ...due });
  }
  return out;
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

export type TodoSection = 'late' | 'today' | 'later' | 'done';

/**
 * The list as the screen shows it: «Просрочено» (its time or day gone), «Сегодня» (due today — by its time; then those without a
 * day, the newest first), «Позже» (a day ahead — the soonest first), «Сделано» (done today, the last first). Taken off — nowhere.
 */
export function todoSections(todos: Todo[], now: string): { key: TodoSection; list: Todo[] }[] {
  const today = dubaiDate(now);
  const by: Record<TodoSection, Todo[]> = { late: [], today: [], later: [], done: [] };
  for (const t of todos) {
    if (t.goneAt) continue;
    if (t.doneAt) {
      if (dubaiDate(t.doneAt) === today) by.done.push(t);
      continue;
    }
    if (isLate(t, now)) by.late.push(t);
    else if (t.day && t.day > today) by.later.push(t);
    else by.today.push(t);
  }
  const moment = (t: Todo) => todoMoment(t);
  by.late.sort((a, b) => moment(a).localeCompare(moment(b)));
  by.later.sort((a, b) => moment(a).localeCompare(moment(b)));
  // today: a time first (by it), then a day without a time, then the rest — the newest first
  const rank = (t: Todo) => (t.at ? 0 : t.day ? 1 : 2);
  by.today.sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? moment(b).localeCompare(moment(a)) : moment(a).localeCompare(moment(b))));
  by.done.sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));
  return (['late', 'today', 'later', 'done'] as const).filter((k) => by[k].length).map((key) => ({ key, list: by[key] }));
}

/** How many are to do today (late and today's), and how many came and are not looked at yet. */
export function todoCounts(todos: Todo[], now: string): { due: number; fresh: number } {
  const today = dubaiDate(now);
  let due = 0;
  let fresh = 0;
  for (const t of todos) {
    if (!isOpen(t)) continue;
    if (!t.day || t.day <= today) due++;
    if (!t.seenAt && t.kind !== 'hand') fresh++;
  }
  return { due, fresh };
}
