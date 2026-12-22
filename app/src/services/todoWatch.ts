import { db } from '../db/db';
import i18n from '../i18n';
import { dubaiDate, nowIso } from '../domain/dates';
import { voiceWords } from '../domain/foreignText';
import { isOpen, NOISY_EVERY_MS, noisyChats, notTalk, takeTodos, TODO_ALONG_MS, TODO_PASS_MS, TODO_QUIET_MS, todoLine, worthTodo, type TodoChatKind } from '../domain/todos';
import type { Settings, Todo } from '../domain/types';
import { waAutoOf, type WaAuto } from '../domain/waAuto';
import { kindOf, type WaChat, type WaMessage, type Who } from '../domain/whatsapp';
import { aiOn, aiTodos, hearVoices, type TodoChatAsk } from './ai';
import { keepTodoThrough, todoThroughOf } from './chatStudy';
import { claimWork, LEASE_MS, releaseClaim } from './claim';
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
 *
 * v1.86 (the AI audit Т3, К1, Н6, С9): the chats are read in passes — at most one in `TODO_PASS_MS`, every chat gone quiet since the
 * last one in one question (until v1.86 each chat had its own timer and most often a question of its own); a chat whose things the
 * manager takes off one by one waits an hour (`noisyChats`); a question the AI did not answer lets its chats go for any device's
 * next pass (four tries a talk); voice messages heard three at a time, only their words.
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
/** v1.86 (the AI audit Н6): tries of one talk, every device's together. */
const TODO_TRIES = 4;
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
  /** Its claim on the server (let go when the AI does not answer). */
  claim: string;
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
async function prepare(id: string, s: TodoSet, wa: WaAuto, now: boolean, along: boolean, noisy: Set<string>): Promise<Ready | undefined> {
  const chat = await chatOf(id);
  const side = await sideOfChat(chat, wa);
  if (!readable(chat, side, s)) return undefined;
  const through = (await todoThroughOf(id)) ?? Date.now() - FIRST_MS;
  if (chat.t && chat.t <= through) return undefined;
  const msgs = (await fetchChatMessages(id, FETCH).catch(() => [] as WaMessage[])).filter((m) => !notTalk(m) && !m.pending && !m.failed && !m.queued).sort((a, b) => a.t - b.t);
  const all = msgs.filter((m) => m.t > through);
  if (!all.length) return undefined;
  const lastMsg = all.at(-1)!;
  // v1.86 (the AI audit К1): a chat whose things he takes off one by one — its talk waits an hour (or a screenful) and is read at once
  if (!now && noisy.has(id) && Date.now() - through < NOISY_EVERY_MS && all.length < MANY) return undefined;
  // (the pass after a message waits TODO_QUIET_MS + 3 s; a phone's clock a little behind WhatsApp's does not hold it back)
  if (!now && Date.now() - lastMsg.t < (along ? TODO_ALONG_MS : TODO_QUIET_MS) - 10_000 && all.length < MANY) return undefined;
  if (!worthTodo(all)) {
    await keepTodoThrough(id, lastMsg.t, chat.phone);
    return undefined;
  }
  // one device reads this talk (a claim by its first and last message: a talk gone on — another may take it); tried enough by all of
  // them — that talk is let go
  const claim = `todo:${hash(`${id}|${all[0].id}|${lastMsg.id}`)}`;
  const took = await claimWork(claim, { max: TODO_TRIES, lease: LEASE_MS });
  if (took === 'spent') await keepTodoThrough(id, lastMsg.t, chat.phone);
  if (took !== 'mine') return undefined;
  return { chat, side, fresh: all.slice(-LINES), earlier: msgs.filter((m) => m.t <= through).slice(-6), last: lastMsg.t, claim };
}

/** The question about one chat: its lines (a voice message as written down), the talk before, its things on the list. */
async function askOf(r: Ready, listed: Todo[], today: string): Promise<{ ask: TodoChatAsk; byShort: Map<string, WaMessage> }> {
  const voice = new Map<string, string>();
  const voices = r.fresh.filter((m) => (kindOf(m.type) === 'voice' || kindOf(m.type) === 'audio') && (m.file?.sec ?? 0) <= 180).slice(-VOICES);
  // (v1.86, the AI audit С9, Т1: three at a time, only their words)
  const heard = await hearVoices(voices.map((m) => m.id));
  // v1.59.2: a Tajik voice message — as the AI put it into Russian (voiceWords)
  for (const [id, v] of heard) if (v.text) voice.set(id, voiceWords(v).replace(/\s+/g, ' ').trim());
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
const waitingAlong = new Set<string>();
let waitingNow = false;

/**
 * The chats' new talk read for things to do: how many new things were written. One reading at a time — chats that come meanwhile
 * are read right after it (`now` — not waiting for the talk to be quiet: «Проверить сейчас»; `along` — chats quiet a little only,
 * read in the same question when there is room).
 */
export function readTodoChats(ids: string[], opts: { now?: boolean; along?: string[] } = {}): Promise<number> {
  for (const id of ids) waiting.add(id);
  for (const id of opts.along ?? []) waitingAlong.add(id);
  if (opts.now) waitingNow = true;
  if (running) return running.then(() => readTodoChats([], opts.now ? { now: true } : {}));
  running = (async () => {
    let n = 0;
    while (waiting.size) {
      const list = [...waiting];
      const along = [...waitingAlong].filter((id) => !waiting.has(id));
      const now = waitingNow;
      waiting.clear();
      waitingAlong.clear();
      waitingNow = false;
      n += await readNow(list, now, along);
    }
    waitingAlong.clear();
    return n;
  })().finally(() => (running = undefined));
  return running;
}

async function readNow(ids: string[], now: boolean, along: string[] = []): Promise<number> {
  const settings = await getSettings();
  const wa = settingsOf(settings);
  if (!wa.todo.on || !waReady() || !aiOn()) return 0;
  const noisy = noisyChats(await allTodos(), Date.now());
  const ready: Ready[] = [];
  for (const id of ids) {
    const r = await prepare(id, wa.todo, wa, now, false, noisy).catch(() => undefined);
    if (r) ready.push(r);
  }
  if (!ready.length) return 0;
  // v1.82: the chats quiet a little already — in the same question (its rules are paid for once); v1.86 — the pass's
  for (const id of along) {
    if (ids.includes(id) || ready.length >= PER_ASK) continue;
    const r = await prepare(id, wa.todo, wa, false, true, noisy).catch(() => undefined);
    if (!r) continue;
    pending.delete(id);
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
    // the AI did not answer: read again later, from the same place — by any device (v1.86)
    if (!answers) {
      for (const r of batch) await releaseClaim(r.claim);
      continue;
    }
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

/*
 * v1.86 (the AI audit Т3): the chats that spoke since they were read — when this device heard them last — read together in a pass:
 * when the first of them has been quiet `TODO_QUIET_MS`, at most once in `TODO_PASS_MS`; those quiet `TODO_ALONG_MS` go along.
 */
const pending = new Map<string, number>();
let passAt = 0;
let passTimer: ReturnType<typeof setTimeout> | undefined;
function planPass() {
  clearTimeout(passTimer);
  if (!pending.size) return;
  const first = Math.min(...pending.values()) + TODO_QUIET_MS + 3_000;
  passTimer = setTimeout(() => void runPass(), Math.max(1_000, Math.max(first, passAt + TODO_PASS_MS) - Date.now()));
}
async function runPass() {
  const at = Date.now();
  const ready = [...pending].filter(([, t]) => at - t >= TODO_QUIET_MS).map(([id]) => id);
  if (!ready.length) return planPass();
  passAt = at;
  for (const id of ready) pending.delete(id);
  const along = [...pending].filter(([, t]) => at - t >= TODO_ALONG_MS).map(([id]) => id);
  await readTodoChats(ready, { along }).catch(() => 0);
  planPass();
}

let started = false;
let sweepSoon: ReturnType<typeof setTimeout> | undefined;
/** Once, at the app's start: a chat read when it has been quiet a little after a message; the recent ones when WhatsApp is ready and now and then. */
export function startTodoWatch() {
  if (started || typeof window === 'undefined') return;
  started = true;
  // the old done ones let go; the same thing written twice (before v1.74, or by two devices) — one. A chore: when the start is over
  // (v1.108: each of the three read all the things to do while the board was being read).
  setTimeout(
    () =>
      void tidyTodos()
        .then(() => mergeTodoTwins())
        .then(() => dropAskedPrices())
        .catch(() => 0),
    20_000,
  );
  onWaEvent((ev) => {
    if (ev.t === 'msg' && !notAChat(ev.msg.chat)) {
      // (more than a few hundred at once — let go: the sweep reads them)
      if (pending.size > 150) pending.clear();
      pending.delete(ev.msg.chat);
      pending.set(ev.msg.chat, Date.now());
      planPass();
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
