import { db } from '../db/db';
import i18n from '../i18n';
import { dubaiDate, nowIso } from '../domain/dates';
import { voiceWords } from '../domain/foreignText';
import { isOpen, notTalk, takeTodos, TODO_ALONG_MS, TODO_QUIET_MS, todoLine, worthTodo, type TodoChatKind } from '../domain/todos';
import type { Settings, Todo } from '../domain/types';
import { waAutoOf, type WaAuto } from '../domain/waAuto';
import { kindOf, type WaChat, type WaMessage, type Who } from '../domain/whatsapp';
import { aiOn, aiTodos, aiVoiceText, type TodoChatAsk } from './ai';
import { keepTodoThrough, todoThroughOf } from './chatStudy';
import { claimOnce } from './claim';
import { getSettings } from './settings';
import { allTodos, dropAskedPrices, keepFound, mergeTodoTwins, tidyTodos } from './todos';
import { ensureChats, fetchChatMessages, loadPeople, onWaEvent, waReady, waStore } from './whatsapp';

/*
 * v1.64 — the day's things to do read off WhatsApp (the owner: «умный to do list дня из сообщений ватсапа, не важно это рабочий
 * или личный — любое сообщение, которое говорит делать что-то (независимо от языка), ИИ должен его обработать и добавить в to do
 * list… очень качественным»).
 *
 * As the customers' chats into the jobs' notes (services/clientNotes.ts): a chat that has been quiet a little after its last
 * message (`TODO_QUIET_MS` — a talk comes in bursts) is read from where it was read last (`ChatFact.todoThrough` — every device
 * goes on from there), by one open device (the server's `claimOnce`); voice messages written down by the garage's AI; a few
 * messages before for the context and its things on the list already. The AI (server/src/ai.mjs `todo`) says what the manager
 * has to do — asked of them, promised by them, written to themselves — and which of the list's things a later word made done,
 * called off or moved; domain/todos.ts takes only what holds (tied to a new message, sure enough, a day that can be so). Several
 * chats are asked in one question (the chats that spoke while no app was open — `sweepTodos`).
 *
 * Every chat: work and personal (the owner's word), groups (not a muted one), the chat with oneself — each switched off by itself
 * («WhatsApp сам → Дела из сообщений»). Tokens: nothing is asked of a chat whose new messages say nothing (thanks, «ok», a
 * sticker, a photo alone — `worthTodo`); photos are never sent (their caption is); a voice message — up to three minutes.
 *
 * The chats stay in WhatsApp: only the AI's short line of each thing is kept, with the message it points to (a tap opens the chat
 * there) — an exception to «the chats are never copied» by the owner's word, as the notes of v1.12 and v1.14.
 */

/** The first time a chat is read: its last day only. */
const FIRST_MS = 24 * 3600_000;
/** Read at once, however busy the talk, past this many new messages. */
const MANY = 25;
/** A chat's messages fetched, and given to the AI at most (the newest — a busy group's older talk is let go). */
const FETCH = 50;
const LINES = 40;
/** Chats in one question; lines in one question. */
const PER_ASK = 6;
const LINES_PER_ASK = 120;
/** Voice messages written down in a chat's talk, at most (each three minutes at most). */
const VOICES = 6;
/** The chats looked through now and then: those that spoke in the last two days, at most this many. */
const SWEEP_DAYS = 2;
const SWEEP_MAX = 40;

type TodoSet = WaAuto['todo'];
const settingsOf = (s: Settings) => waAutoOf(s.waAuto);

/** The garage's people by their numbers — read once a minute at most (a sweep looks at many chats). */
let people: { at: number; of: typeof db; map: Promise<Map<string, Who>> } | undefined;
function peopleNow(): Promise<Map<string, Who>> {
  if (!people || people.of !== db || Date.now() - people.at > 60_000) people = { at: Date.now(), of: db, map: loadPeople() };
  return people.map;
}

/** WhatsApp's own: a status, a channel, a broadcast — never read. */
const notAChat = (id: string) => /@(broadcast|newsletter)$/.test(id) || id.startsWith('status@');

interface ChatSide {
  kind: TodoChatKind;
  /** Who it is to the garage («a customer of the garage»…) — '' for a personal one. */
  role: string;
  /** A chat of the garage's work (a person of the base, a group the garage picked, a customer's group) — not a personal one. */
  work: boolean;
}

/** What a chat is for the AI and for the settings (personal or the garage's, a group, the chat with oneself). */
async function sideOfChat(chat: WaChat, wa: WaAuto): Promise<ChatSide> {
  if (chat.self) return { kind: 'self', role: '', work: false };
  if (chat.group) {
    if (chat.id === wa.work.to?.chat) return { kind: 'group', role: "the garage's work group (the manager, the mechanics, the owner)", work: true };
    if (chat.id === wa.boss.to?.chat) return { kind: 'group', role: "the garage owner's group (the manager's boss)", work: true };
    if (chat.id === wa.wash.to?.chat) return { kind: 'group', role: 'the car wash the garage sends cars to', work: true };
    const company = await db.customers.filter((c) => c.waGroup?.chat === chat.id).first();
    if (company) return { kind: 'group', role: 'a company customer of the garage and its people', work: true };
    return { kind: 'group', role: '', work: false };
  }
  if (chat.id === wa.boss.to?.chat) return { kind: 'person', role: "the garage's owner — the manager's boss", work: true };
  const who = chat.phone ? (await peopleNow()).get(chat.phone) : undefined;
  if (who?.kind === 'customer') return { kind: 'person', role: 'a customer of the garage', work: true };
  if (who?.kind === 'supplier') return { kind: 'person', role: 'a parts supplier or a contractor of the garage', work: true };
  if (who?.kind === 'employee') return { kind: 'person', role: 'one of the garage staff (a mechanic)', work: true };
  if (who?.kind === 'driver') return { kind: 'person', role: "a company customer's driver", work: true };
  const fact = await db.chatFacts.get(chat.id);
  if (!fact?.noRole && fact?.aiRole === 'customer') return { kind: 'person', role: 'probably a customer of the garage', work: true };
  if (!fact?.noRole && fact?.aiRole === 'supplier') return { kind: 'person', role: 'probably a parts supplier', work: true };
  return { kind: 'person', role: '', work: false };
}

/** Whether a chat is read at all by the settings: a muted group never; a group, a personal chat — when switched on. */
function readable(chat: WaChat, side: ChatSide, s: TodoSet): boolean {
  if (notAChat(chat.id)) return false;
  if (side.kind === 'group' && (!s.groups || (chat.muted && !side.work))) return false;
  if (!side.work && side.kind !== 'self' && !s.personal) return false;
  return true;
}

/** A chat as WhatsApp's list has it (read once, if no screen read it yet); one not in it — by its id. */
async function chatOf(id: string): Promise<WaChat> {
  let c = waStore().chats.find((x) => x.id === id);
  if (!c) {
    await ensureChats().catch(() => undefined);
    c = waStore().chats.find((x) => x.id === id);
  }
  return c ?? { id, name: '', group: id.endsWith('@g.us'), phone: /^(\d{8,})@c\.us$/.exec(id)?.[1] ?? '', unread: 0, t: 0, archived: false, pinned: false, muted: false, self: false, last: null };
}

/** A chat's new talk, ready to be asked about. */
interface Ready {
  chat: WaChat;
  side: ChatSide;
  fresh: WaMessage[];
  earlier: WaMessage[];
  /** Up to where it is read once answered (its last new message's time). */
  last: number;
}

/** Done or taken off lately — given to the AI too (v1.74: «did you send it?» is that thing, not a new one): this long, this many. */
const RECENT_MS = 2 * 24 * 3600_000;
const RECENT = 6;
/** Open things given to the AI, at most. */
const LISTED = 15;

/**
 * A chat's things as the AI is told of them (t1… in this order): the open ones in the order they came (those of one reading — by
 * their messages), then the lately done or taken off (not twins — v1.74).
 */
function listOf(chat: string, every: Todo[], nowMs: number): Todo[] {
  const all = every.filter((t) => t.from?.chat === chat);
  const order = (a: Todo, b: Todo) => a.createdAt.localeCompare(b.createdAt) || (a.from?.t ?? 0) - (b.from?.t ?? 0) || a.id.localeCompare(b.id);
  const open = all.filter(isOpen).sort(order).slice(0, LISTED);
  const ended = (t: Todo) => Date.parse(t.doneAt ?? t.goneAt ?? '') || 0;
  const recent = all
    .filter((t) => !isOpen(t) && !t.twinOf && nowMs - ended(t) < RECENT_MS)
    .sort((a, b) => ended(b) - ended(a))
    .slice(0, RECENT);
  return [...open, ...recent];
}

/** A short stable hash (a claim's key stays short however long the ids). */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/**
 * A chat's new messages since it was read — or nothing to ask: none new; still talking (`TODO_QUIET_MS`, unless `now`); nothing
 * said (read up to there, no question); another device reads them (the server's claim).
 */
async function prepare(id: string, s: TodoSet, wa: WaAuto, now: boolean, along: boolean): Promise<Ready | undefined> {
  const chat = await chatOf(id);
  const side = await sideOfChat(chat, wa);
  if (!readable(chat, side, s)) return undefined;
  const through = (await todoThroughOf(id)) ?? Date.now() - FIRST_MS;
  if (chat.t && chat.t <= through) return undefined;
  const msgs = (await fetchChatMessages(id, FETCH).catch(() => [] as WaMessage[])).filter((m) => !notTalk(m) && !m.pending && !m.failed && !m.queued).sort((a, b) => a.t - b.t);
  const all = msgs.filter((m) => m.t > through);
  if (!all.length) return undefined;
  const lastMsg = all.at(-1)!;
  // (the timer after a message waits TODO_QUIET_MS + 3 s; a phone's clock a little behind WhatsApp's does not hold it back)
  if (!now && Date.now() - lastMsg.t < (along ? TODO_ALONG_MS : TODO_QUIET_MS) - 10_000 && all.length < MANY) return undefined;
  if (!worthTodo(all)) {
    await keepTodoThrough(id, lastMsg.t, chat.phone);
    return undefined;
  }
  // one device reads this talk (a claim by its first and last message: a talk gone on — another may take it)
  if (!(await claimOnce(`todo:${hash(`${id}|${all[0].id}|${lastMsg.id}`)}`))) return undefined;
  return { chat, side, fresh: all.slice(-LINES), earlier: msgs.filter((m) => m.t <= through).slice(-6), last: lastMsg.t };
}

/** The question about one chat: its lines (a voice message as written down), the talk before, its things on the list. */
async function askOf(r: Ready, listed: Todo[], today: string): Promise<{ ask: TodoChatAsk; byShort: Map<string, WaMessage> }> {
  const voice = new Map<string, string>();
  const voices = r.fresh.filter((m) => (kindOf(m.type) === 'voice' || kindOf(m.type) === 'audio') && (m.file?.sec ?? 0) <= 180).slice(-VOICES);
  for (const m of voices) {
    const v = await aiVoiceText(m.id);
    // v1.59.2: a Tajik voice message — as the AI put it into Russian (voiceWords)
    if (v?.text) voice.set(m.id, voiceWords(v).replace(/\s+/g, ' ').trim());
  }
  const them = r.chat.group ? '' : r.chat.name || r.chat.phone;
  const byShort = new Map(r.fresh.map((m, k) => [`m${k + 1}`, m]));
  return {
    byShort,
    ask: {
      name: r.chat.name || r.chat.phone || '',
      kind: r.side.kind,
      role: r.side.role,
      lines: r.fresh.map((m, k) => todoLine(m, `m${k + 1}`, voice, them, today)),
      earlier: r.earlier.map((m) => todoLine(m, undefined, voice, them, today)),
      open: listed.map((t) => ({ text: t.text, day: t.day ?? '', time: t.at ? new Date(Date.parse(t.at) + 4 * 3600_000).toISOString().slice(11, 16) : '', ...(t.doneAt ? { state: 'done' as const } : t.goneAt ? { state: 'gone' as const } : {}) })),
    },
  };
}

/** The chats ready, a few in a question (`PER_ASK`, `LINES_PER_ASK`). */
function inAsks(list: Ready[]): Ready[][] {
  const out: Ready[][] = [];
  let cur: Ready[] = [];
  let lines = 0;
  for (const r of list) {
    if (cur.length && (cur.length >= PER_ASK || lines + r.fresh.length > LINES_PER_ASK)) {
      out.push(cur);
      cur = [];
      lines = 0;
    }
    cur.push(r);
    lines += r.fresh.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

let running: Promise<number> | undefined;
const waiting = new Set<string>();
let waitingNow = false;

/**
 * The chats' new talk read for things to do: how many new things were written. One reading at a time — chats that come meanwhile
 * are read right after it (`now` — not waiting for the talk to be quiet: «Проверить сейчас»).
 */
export function readTodoChats(ids: string[], opts: { now?: boolean } = {}): Promise<number> {
  for (const id of ids) waiting.add(id);
  if (opts.now) waitingNow = true;
  if (running) return running.then(() => readTodoChats([], opts));
  running = (async () => {
    let n = 0;
    while (waiting.size) {
      const list = [...waiting];
      const now = waitingNow;
      waiting.clear();
      waitingNow = false;
      n += await readNow(list, now);
    }
    return n;
  })().finally(() => (running = undefined));
  return running;
}

async function readNow(ids: string[], now: boolean): Promise<number> {
  const settings = await getSettings();
  const wa = settingsOf(settings);
  if (!wa.todo.on || !waReady() || !aiOn()) return 0;
  const ready: Ready[] = [];
  for (const id of ids) {
    const r = await prepare(id, wa.todo, wa, now, false).catch(() => undefined);
    if (r) ready.push(r);
  }
  if (!ready.length) return 0;
  // v1.82: the chats whose timers still run, quiet already — in the same question (its rules are paid for once)
  for (const id of [...later.keys()].slice(0, PER_ASK)) {
    if (ids.includes(id) || ready.length >= PER_ASK) continue;
    const r = await prepare(id, wa.todo, wa, false, true).catch(() => undefined);
    if (!r) continue;
    clearTimeout(later.get(id));
    later.delete(id);
    ready.push(r);
  }
  const today = dubaiDate();
  const lang = i18n.language === 'en' ? 'en' : 'ru';
  let written = 0;
  for (const batch of inAsks(ready)) {
    const every = await allTodos();
    const lists = batch.map((r) => listOf(r.chat.id, every, Date.now()));
    const asks = [];
    for (const [k, r] of batch.entries()) asks.push(await askOf(r, lists[k], today));
    const answers = await aiTodos(
      asks.map((a) => a.ask),
      lang,
    );
    // the AI did not answer: read again later, from the same place
    if (!answers) continue;
    for (const [k, r] of batch.entries()) {
      // (read again: a chat of this question that went before may have just written the same thing — v1.74)
      const current = await allTodos();
      const taken = takeTodos({
        chat: { id: r.chat.id, name: r.chat.self ? '' : r.chat.name || r.chat.phone, kind: r.side.kind },
        answer: answers[k],
        byShort: asks[k].byShort,
        open: lists[k],
        all: current.filter((t) => t.from?.chat === r.chat.id),
        others: current.filter((t) => t.from?.chat !== r.chat.id),
        now: nowIso(),
      });
      written += await keepFound(taken);
      await keepTodoThrough(r.chat.id, r.last, r.chat.phone);
    }
  }
  // two devices, two readings at once: the same thing twice — one (v1.74)
  await mergeTodoTwins().catch(() => 0);
  return written;
}

/**
 * The chats that spoke lately looked through (a talk had while no app was open): each with something new since it was read,
 * the newest first — read together, a few chats a question.
 */
export async function sweepTodos(opts: { now?: boolean } = {}): Promise<number> {
  const wa = settingsOf(await getSettings());
  if (!wa.todo.on || !waReady() || !aiOn()) return 0;
  await ensureChats().catch(() => undefined);
  const since = Date.now() - SWEEP_DAYS * 24 * 3600_000;
  const facts = new Map((await db.chatFacts.toArray()).map((f) => [f.id, f.todoThrough ?? 0]));
  const due = waStore()
    .chats.filter((c) => c.t > since && !notAChat(c.id) && c.t > (facts.get(c.id) ?? 0))
    .sort((a, b) => b.t - a.t)
    .slice(0, SWEEP_MAX)
    .map((c) => c.id);
  return due.length ? readTodoChats(due, opts) : 0;
}

let started = false;
const later = new Map<string, ReturnType<typeof setTimeout>>();
let sweepSoon: ReturnType<typeof setTimeout> | undefined;
/** Once, at the app's start: a chat read when it has been quiet a little after a message; the recent ones when WhatsApp is ready and now and then. */
export function startTodoWatch() {
  if (started || typeof window === 'undefined') return;
  started = true;
  // the old done ones let go; the same thing written twice (before v1.74, or by two devices) — one
  void tidyTodos()
    .then(() => mergeTodoTwins())
    .then(() => dropAskedPrices())
    .catch(() => 0);
  onWaEvent((ev) => {
    if (ev.t === 'msg' && !notAChat(ev.msg.chat)) {
      const chat = ev.msg.chat;
      clearTimeout(later.get(chat));
      if (later.size > 150) for (const [k, t] of later) (clearTimeout(t), later.delete(k));
      later.set(
        chat,
        setTimeout(() => {
          later.delete(chat);
          void readTodoChats([chat]).catch(() => 0);
        }, TODO_QUIET_MS + 3_000),
      );
    }
    if (ev.t === 'state' && ev.state.phase === 'ready') {
      clearTimeout(sweepSoon);
      sweepSoon = setTimeout(() => void sweepTodos().catch(() => 0), 50_000);
    }
  });
  setInterval(() => document.visibilityState === 'visible' && void sweepTodos().catch(() => 0), 10 * 60_000);
  // back on the screen (an iPhone runs nothing in the background) — the talk had meanwhile, once in two minutes at most
  let backAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !waReady() || Date.now() - backAt < 2 * 60_000) return;
    backAt = Date.now();
    clearTimeout(sweepSoon);
    sweepSoon = setTimeout(() => void sweepTodos().catch(() => 0), 6_000);
  });
}
