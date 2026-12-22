import { db } from '../db/db';
import { wholeTable } from './tableCache';
import { canonicalMake } from '../domain/carCatalog';
import { AI_ROLES_V, STUDY_V, backedRole, chatSigns, mergeSigns, mergeTurns, signsKey, spliceTurns, studyDue, turnsOf, wordsForAi, type ChatSigns, type KnownMake } from '../domain/chatStudy';
import { knowOf, type SupplierKnow } from '../domain/supplierRank';
import { nowIso } from '../domain/dates';
import type { ChatFact, Supplier } from '../domain/types';
import { chatRole, orderChats, waDigits, whoOf, type ChatRoles, type WaChat, type WaEvent, type WaMessage, type Who } from '../domain/whatsapp';
import { aiChatRoles, aiOn } from './ai';
import { SyncError } from './sync/api';
import { askPhoneHistory, fetchChatHistory, fetchChatMessages, knownPeople, loadChatRoles, loadPeople, onWaEvent, subscribeWa, waCall, waReady, waStore } from './whatsapp';
import { aiTrust } from './aiTrust';

/*
 * The garage's WhatsApp studied (v0.91, the owner: «ИИ должен быстро обрабатывать новые чаты или уже существующие,
 * определять их, присваивать им статусы… на какие марки авто она часто отвечает… в начале ИИ должен пройтись по всем
 * чатам и сделать то что сказал, потом дальше в таком духе при новых чатах»; «в реальном времени изучать переписки и учить
 * приложение и накапливать знание»):
 *  - every person's chat that is, or may be, a supplier (not a customer, a mechanic, a driver, a group) is read — its last
 *    80 messages, light (who, when, the kind, the words), and only when something new came since — and what the garage's
 *    requests in it came to is kept (`ChatFact.turns`, domain/chatStudy.ts): the app's own rules, no AI;
 *  - a chat the garage does not know, or a supplier whose makes nobody gave, is shown to the AI by its name and a few of its
 *    words — who it is and the makes it deals with (`aiRole`, `aiMakes`; a light model, a dozen at once, kept on the server);
 *  - all of it once when the app opens (again after six hours), then each chat a minute after its last message.
 * v0.91.1 (the owner: «много чатов, более ранние истории которых не загружаются — что сделать, чтобы ИИ посмотрел абсолютно
 * все истории»): a chat is read the first time as deep as WhatsApp Web has it (`/api/wa/history`, up to 3000 messages; then
 * only what is new); what stayed on the phone — `olderFromPhone`: the phone asked for each chat's older messages
 * (WhatsApp's own «get older messages from your phone»; it answers only with WhatsApp open on it, and only what the phone
 * gives this linked device — «All chat history» in its Linked devices), and the chat read deep again when they came.
 * The messages themselves are never kept — only what they came to. Any device with the garage's WhatsApp does it; a chat
 * read on one device in the last ten minutes is not read again on another. Nothing is sent.
 * v1.03 (the owner: «ИИ быстро и моментально прочитал новые входящие… каждый раз открываю ватсап — ИИ заново проходит все
 * чаты, а нужно, чтобы один раз уже прошёлся по всем, теперь обрабатывать только новые»): the list was gone through whole every
 * six hours and at each start that followed an unfinished pass (its mark was written only at the very end — an iPhone closing
 * the app half-way began again from the first chat), a quarter second on every chat even with nothing to read, and the chats
 * the AI had not answered about were read and asked again at every start. Now: only what a chat needs (`studyDue`: its first
 * read — once; what came since it was read), worked out from the kept records before anything is read; a pass cut short goes
 * on from where it stopped (each chat is kept as it is read); the AI's question is kept answered for every chat asked (one it
 * said nothing of — «other», asked again once its words show a car or parts), and when it does not answer at all it rests an
 * hour; the WhatsApp list shows the pass only until the first one is done on the device. A message is studied five seconds
 * after the chat goes quiet (a minute before).
 */

/** Read this many of a chat's last messages (what is new since it was read). */
const READ = 80;
/** The first read of a chat — as deep as WhatsApp Web has it. */
const DEEP = 3000;
/** A chat studied (here or on another device) this recently is not read again. */
const FRESH_MS = 10 * 60_000;
/**
 * The first pass over the chats done on this device (the key v0.91.1 wrote at the end of a whole pass): after it, the study goes
 * on unseen — before it, the WhatsApp list shows how far it is.
 */
const FIRST_KEY = 'mygarage.chatStudy.v2';
/** The AI did not answer (no key on the server, no network): the pass asks it nothing for this long. */
const AI_REST_MS = 60 * 60_000;
const AI_REST_KEY = 'mygarage.chatStudy.aiRest';
/** A chat whose read failed is not tried again in a pass for this long (a deep read through the tunnel timing out). */
const FAILED_MS = 30 * 60_000;
const AI_BATCH = 12;

/** On this device, kept in its storage — and here (a test, a browser that keeps nothing). */
const mem = new Map<string, string>();
function local(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? mem.get(key) ?? null;
  } catch {
    return mem.get(key) ?? null;
  }
}
function setLocal(key: string, value: string) {
  mem.set(key, value);
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // kept here only
  }
}
const firstPassDone = (): boolean => !!Number(local(FIRST_KEY));
const aiResting = (): boolean => Date.now() - (Number(local(AI_REST_KEY)) || 0) < AI_REST_MS;
/** A server without `/history` (before v0.91.1): its chats are not «first» for want of a deep read. */
let noHistory = false;
/** Reads that failed here, and when. */
const failed = new Map<string, number>();

/* ---------- What is going on (the WhatsApp list shows it) ---------- */

export interface StudyProgress {
  running: boolean;
  done: number;
  total: number;
  /** What it is doing: going through the chats, or asking the phone for older messages. */
  kind?: 'study' | 'phone';
}
let progress: StudyProgress = { running: false, done: 0, total: 0 };
const subs = new Set<() => void>();
export const studyProgress = (): StudyProgress => progress;
export function onStudyProgress(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}
function tell(p: StudyProgress) {
  progress = p;
  subs.forEach((f) => f());
}

/* ---------- Which chats ---------- */

/** A person's chat that is, or may be, a supplier: worth reading for what its requests came to. */
export function worthStudy(chat: Pick<WaChat, 'id' | 'phone' | 'group' | 'self'>, people: Map<string, Who>, roles: ChatRoles): boolean {
  if (chat.group || chat.self || roles.off?.has(chat.id)) return false;
  const role = chatRole(chat, people, roles);
  return !role || role === 'supplier' || role === 'service';
}

/**
 * Worth asking the AI about: a chat nobody said who it is (asked by the question before v0.91.2 — asked again: those answers
 * gave unrelated chats a status), one it said «other» whose words have since shown a car or parts, or a supplier whose makes
 * nobody gave (by hand, on its card). Never a chat said «Не относится к гаражу» by hand.
 */
function aiWanted(chat: WaChat, fact: ChatFact | undefined, people: Map<string, Who>, roles: ChatRoles, suppliers: Map<string, Supplier>): 'supplier' | 'unknown' | undefined {
  if (chat.group || chat.self || fact?.noRole) return undefined;
  const asked = (fact?.aiV ?? 0) >= AI_ROLES_V;
  const who = whoOf(chat, people);
  if (who) return who.kind === 'supplier' && !asked && !suppliers.get(who.id)?.makes?.length && !fact?.makes?.length ? 'supplier' : undefined;
  const tag = roles.tags[chat.id];
  if (tag) return (tag === 'supplier' || tag === 'service') && !asked && !fact?.makes?.length ? 'supplier' : undefined;
  if (roles.groups.has(chat.id)) return undefined;
  if (!asked) return 'unknown';
  return fact?.aiRole === 'other' && signsKey(fact.signs).length > (fact.aiSigns ?? '').length ? 'unknown' : undefined;
}

/* ---------- The work group's notes (v1.12) ---------- */

/** Where the work group's talk was put into the notes up to (its message's time, ms) — every device goes on from there. */
export async function notesThroughOf(chat: string): Promise<number | undefined> {
  return (await db.chatFacts.get(chat))?.notesThrough;
}

/** The work group's talk put into the notes up to this message's time (never back). */
export async function keepNotesThrough(chat: string, t: number): Promise<void> {
  const was = (await db.chatFacts.get(chat))?.notesThrough ?? 0;
  if (t > was) await keep(chat, { notesThrough: t });
}

/** v1.64: where its messages were read for the day's things to do (ms; none — never). */
export async function todoThroughOf(chat: string): Promise<number | undefined> {
  return (await db.chatFacts.get(chat))?.todoThrough;
}

/** v1.64: its messages read for the day's things to do up to this one's time (never back). */
export async function keepTodoThrough(chat: string, t: number, phone = ''): Promise<void> {
  const fact = await db.chatFacts.get(chat);
  if (t > (fact?.todoThrough ?? 0)) await keep(chat, { todoThrough: t, ...(!fact && phone ? { phone } : {}) });
}

/* ---------- One chat ---------- */

/** Its kept record, changed by `patch` (read and written at once — another device's makes by hand are not lost). */
async function keep(id: string, patch: Partial<ChatFact>): Promise<ChatFact> {
  return db.transaction('rw', db.chatFacts, async () => {
    const was = await db.chatFacts.get(id);
    const next: ChatFact = { ...(was ?? { id, phone: '' }), ...patch, id, updatedAt: nowIso() };
    await db.chatFacts.put(next);
    return next;
  });
}

/**
 * A chat read and what its requests came to kept. Not read when nothing came since it was (`force` — read anyway), or when
 * it was read a moment ago here or on another device. Returns the record and a few of its words (for the AI), or nothing.
 */
export async function studyChat(chat: Pick<WaChat, 'id' | 'phone' | 'name' | 't'>, opts: { force?: boolean; deep?: boolean } = {}): Promise<{ fact: ChatFact; words: string[] } | undefined> {
  const was = await db.chatFacts.get(chat.id);
  // (read a moment ago and nothing came since — v1.03: something new is read whenever it came)
  const newer = !!chat.t && chat.t > (was?.through ?? 0);
  if (!opts.force && !newer && was?.studiedAt && Date.now() - Date.parse(was.studiedAt) < FRESH_MS) return undefined;
  // Read deep once (v0.91.1); after that only when something came since — or when its requests were read the old way
  // (v0.91.6: their kinds of parts and what was offered not known yet).
  const stale = !!was?.turns?.length && (was.studyV ?? 0) < STUDY_V;
  const deep = opts.deep || stale || (!was?.deepAt && !noHistory);
  if (!opts.force && !deep && was?.through && chat.t && was.through >= chat.t) return undefined;
  let messages: Pick<WaMessage, 't' | 'me' | 'type' | 'text'>[];
  let end = was?.end;
  let deepAt = was?.deepAt;
  let whole = !stale;
  if (deep) {
    try {
      const h = await fetchChatHistory(chat.id, DEEP);
      messages = h.messages;
      end = h.end;
      deepAt = nowIso();
      whole = true;
    } catch (e) {
      // A server from before v0.91.1: the last messages, as before.
      if (!(e instanceof SyncError) || e.status !== 404) throw e;
      noHistory = true;
      messages = await fetchChatMessages(chat.id, READ, { lite: true });
    }
  } else messages = await fetchChatMessages(chat.id, READ, { lite: true });
  const times = messages.map((m) => m.t).filter((t) => t > 0);
  const turns = times.length ? mergeTurns(was?.turns, turnsOf(messages), Math.min(...times)) : was?.turns;
  const signs = mergeSigns(was?.signs, chatSigns(messages, turns));
  const fact = await keep(chat.id, {
    phone: chat.phone || was?.phone || '',
    name: chat.name || was?.name,
    turns: turns?.length ? turns : undefined,
    through: Math.max(was?.through ?? 0, ...times, chat.t || 0),
    studiedAt: nowIso(),
    ...(deepAt ? { deepAt } : {}),
    ...(end !== undefined ? { end } : {}),
    ...(signsKey(signs) ? { signs } : {}),
    ...(whole ? { studyV: STUDY_V } : {}),
  });
  return { fact, words: wordsForAi(messages.map((m, k) => ({ ...m, t: m.t || k }))) };
}

/**
 * The words the AI is shown of a chat not read just now (nothing new came): its last messages, light — and what they show
 * kept with the chat.
 */
async function wordsOf(chat: Pick<WaChat, 'id'>): Promise<{ words: string[]; signs?: ChatSigns }> {
  try {
    const messages = await fetchChatMessages(chat.id, 60, { lite: true });
    const was = await db.chatFacts.get(chat.id);
    const signs = mergeSigns(was?.signs, chatSigns(messages, was?.turns));
    if (signsKey(signs) !== signsKey(was?.signs)) await keep(chat.id, { signs });
    return { words: wordsForAi(messages), signs };
  } catch {
    return { words: [] };
  }
}

/** How sure the AI must be of «customer» or «supplier» (v0.91.2: was 0.6). */
const SURE = 0.8;

/**
 * The AI's word on a few chats, kept with each: who it is — only as sure as `SURE` and only as far as the chat's own words
 * back it (`backedRole`: no car talked about — no customer; no parts priced or asked and answered — no supplier, unless
 * its name says so); a supplier's makes (none said — none).
 */
async function askAiAbout(list: { chat: WaChat; words: string[]; known?: 'supplier'; signs?: ChatSigns }[]): Promise<number> {
  if (!list.length || !aiOn()) return 0;
  const said = await aiChatRoles(list.map(({ chat, words, known }) => ({ id: chat.id, name: chat.name, texts: words.length ? words : chat.last?.text ? [`${chat.last.me ? 'G' : 'T'}: ${chat.last.text}`] : [], ...(known ? { known } : {}) })));
  // Not answered at all: asked another time — the pass rests the AI an hour (v1.03: it was asked again at every start).
  if (!said) {
    setLocal(AI_REST_KEY, String(Date.now()));
    return 0;
  }
  let suppliers = 0;
  for (const one of list) {
    const r = said.find((x) => x.id === one.chat.id);
    const signs = one.signs ?? (await db.chatFacts.get(one.chat.id))?.signs;
    // v1.03: answered, but nothing said of this one — asked all the same: «other» (asked again once its words show a car or
    // parts); a supplier's makes — none said.
    if (!r) {
      await keep(one.chat.id, {
        ...(one.chat.phone ? { phone: one.chat.phone } : {}),
        ...(one.chat.name ? { name: one.chat.name } : {}),
        ...(one.known ? {} : { aiRole: 'other' as const }),
        aiAt: nowIso(),
        aiV: AI_ROLES_V,
        aiSigns: signsKey(signs),
      });
      continue;
    }
    const role = r.confidence >= SURE ? backedRole(r.role, signs, one.chat.name) : 'other';
    // A server from before v0.91 says no makes: the role is kept, the chat is asked again once it says them.
    const makes = (r.makes ?? []).map((m) => canonicalMake(m)).filter(Boolean);
    await keep(r.id, {
      // (a chat whose number WhatsApp hides — none to put over the kept one)
      ...(one.chat.phone ? { phone: one.chat.phone } : {}),
      ...(one.chat.name ? { name: one.chat.name } : {}),
      ...(one.known ? {} : { aiRole: role }),
      ...(r.makes && (role === 'supplier' || one.known) ? { aiMakes: makes.length ? makes : undefined } : {}),
      ...(r.makes ? { aiAt: nowIso(), aiV: AI_ROLES_V, aiSigns: signsKey(signs) } : {}),
    });
    if (!one.known && role === 'supplier') suppliers++;
    // v1.48 (audit У1): the AI's status given to a chat (not «other») — counted; put otherwise by hand — «edited» (tagChats)
    if (!one.known && (role === 'customer' || role === 'supplier')) aiTrust('roles', 'taken');
  }
  return suppliers;
}

/* ---------- All of them ---------- */

let sweeping: Promise<{ studied: number; suppliers: number }> | undefined;

/** What a pass would do now: the chats with something to read (what is new first), those the AI is to be asked about. */
export interface StudyPlan {
  todo: { chat: WaChat; due?: 'first' | 'new'; ai: boolean }[];
  first: number;
}

/**
 * The chats a pass has work in (v1.03), worked out from the kept records — nothing read: a chat read before and quiet since is
 * not in it. What is new first (it matters now), then the first reads, newest chats first; then those only the AI waits on.
 */
export function studyPlan(chats: WaChat[], x: { people: Map<string, Who>; roles: ChatRoles; facts: Map<string, ChatFact>; suppliers: Map<string, Supplier>; ai: boolean; now?: number }): StudyPlan {
  const now = x.now ?? Date.now();
  const todo: StudyPlan['todo'] = [];
  for (const chat of orderChats(chats)) {
    if (!worthStudy(chat, x.people, x.roles)) continue;
    const fact = x.facts.get(chat.id);
    const tried = failed.get(chat.id);
    const due = tried && now - tried < FAILED_MS ? undefined : studyDue(chat, fact, { deep: !noHistory });
    const ai = x.ai && !asked.has(chat.id) && !!aiWanted(chat, fact, x.people, x.roles, x.suppliers);
    if (due || ai) todo.push({ chat, due, ai });
  }
  const rank = (d?: 'first' | 'new') => (d === 'new' ? 0 : d === 'first' ? 1 : 2);
  todo.sort((a, b) => rank(a.due) - rank(b.due));
  return { todo, first: todo.filter((t) => t.due === 'first').length };
}

/**
 * The chats with work in them, one after another (a short pause after each read): read what they need, the AI asked about
 * those nobody knows (a dozen at once). The list as the app has it, else read from the server. Stops when WhatsApp goes away;
 * the next pass goes on from there. The WhatsApp list shows it only while the device's first pass is going (v1.03).
 */
export function studyChats(opts: { chats?: WaChat[] } = {}): Promise<{ studied: number; suppliers: number }> {
  sweeping ??= (async () => {
    let studied = 0;
    let suppliers = 0;
    try {
      const chats = opts.chats?.length ? opts.chats : waStore().chats.length ? waStore().chats : ((await waCall<{ chats: WaChat[] }>('chats', { query: { limit: '1000' }, timeout: 60_000 })).chats ?? []);
      const [people, roles, facts, sups] = await Promise.all([loadPeople(), loadChatRoles(), db.chatFacts.toArray(), wholeTable(db.suppliers)]);
      const factOf = new Map(facts.map((f) => [f.id, f]));
      const supplierOf = new Map(sups.map((s) => [s.id, s]));
      const ai = aiOn() && !aiResting();
      const { todo, first } = studyPlan(chats, { people, roles, facts: factOf, suppliers: supplierOf, ai });
      // Shown while the device's first pass is going; after it — new messages are studied unseen.
      const shown = first > 0 && !firstPassDone();
      if (shown) tell({ running: true, done: 0, total: todo.length, kind: 'study' });
      const queue: { chat: WaChat; words: string[]; known?: 'supplier'; signs?: ChatSigns }[] = [];
      let whole = true;
      for (const [k, { chat, due }] of todo.entries()) {
        if (!waReady()) {
          whole = false;
          break;
        }
        let words: string[] = [];
        if (due) {
          try {
            const r = await studyChat(chat);
            failed.delete(chat.id);
            if (r) {
              studied++;
              words = r.words;
              factOf.set(chat.id, r.fact);
            }
          } catch {
            // this one another time (not again in this half hour)
            failed.set(chat.id, Date.now());
          }
        }
        const want = ai && !asked.has(chat.id) ? aiWanted(chat, factOf.get(chat.id), people, roles, supplierOf) : undefined;
        if (want) {
          asked.add(chat.id);
          // Not read just now (nothing new): its last words read for the AI.
          const seen = words.length ? { words, signs: factOf.get(chat.id)?.signs } : await wordsOf(chat);
          queue.push({ chat, words: seen.words, signs: seen.signs, ...(want === 'supplier' ? { known: 'supplier' as const } : {}) });
        }
        if (queue.length >= AI_BATCH) suppliers += await askAiAbout(queue.splice(0)).catch(() => 0);
        if (shown) tell({ running: true, done: k + 1, total: todo.length, kind: 'study' });
        if (due || want) await new Promise((r) => setTimeout(r, PAUSE));
      }
      suppliers += await askAiAbout(queue).catch(() => 0);
      if (whole) setLocal(FIRST_KEY, String(Date.now()));
    } finally {
      if (progress.running && progress.kind === 'study') tell({ running: false, done: 0, total: 0 });
      sweeping = undefined;
    }
    return { studied, suppliers };
  })();
  return sweeping;
}

/**
 * What a chat's export from the phone came to, kept with the chat (v0.91.5, services/waExport.ts): its requests over the time
 * it covers (kept ones before and after stay), what its words show — never its words. Returns how many requests, from when.
 */
export async function learnFromExport(chat: { id: string; phone: string; name: string }, messages: Pick<WaMessage, 't' | 'me' | 'type' | 'text'>[]): Promise<{ turns: number; from: number }> {
  const times = messages.map((m) => m.t).filter((t) => t > 0);
  if (!times.length) return { turns: 0, from: 0 };
  const from = Math.min(...times);
  const to = Math.max(...times);
  const was = await db.chatFacts.get(chat.id);
  const fresh = turnsOf(messages);
  const turns = spliceTurns(was?.turns, fresh, from, to);
  const signs = mergeSigns(was?.signs, chatSigns(messages, turns));
  await keep(chat.id, {
    ...(chat.phone ? { phone: chat.phone } : {}),
    ...(chat.name && !was?.name ? { name: chat.name } : {}),
    turns: turns.length ? turns : undefined,
    through: Math.max(was?.through ?? 0, to),
    ...(signsKey(signs) ? { signs } : {}),
    exportAt: nowIso(),
    exportFrom: Math.min(from, was?.exportFrom ?? from),
  });
  return { turns: fresh.length, from };
}

/* ---------- What stayed on the phone ---------- */

export interface PhoneHistoryResult {
  /** Chats with older messages on the phone, as WhatsApp says. */
  chats: number;
  /** Asks sent; the phone answered with messages; it said no; it did not answer. */
  asked: number;
  ok: number;
  failed: number;
  none: number;
  /** Requests read in the history that came. */
  turns: number;
  /** Stopped: the phone did not answer three times running (WhatsApp is not open on it), or WhatsApp paused the asks. */
  stopped?: 'silent' | 'paused';
}

/** The chats, worth studying, whose older messages WhatsApp says are on the phone (0 — there; 2 — not given to this device). */
export async function phoneHistoryChats(): Promise<number> {
  return (await db.chatFacts.toArray()).filter((f) => f.end === 0 || f.end === 2).length;
}

let asking: Promise<PhoneHistoryResult> | undefined;
/** Asks of one chat in a row while the phone keeps sending older messages. */
const ASKS_A_CHAT = 6;

/**
 * The phone asked for the older messages of every chat worth studying that has them there (v0.91.1), one chat at a time:
 * the phone answers — the chat is read deep again, and asked again while more is left (a few times); three chats running
 * without an answer — WhatsApp is not open on the phone: stop and say so. Nothing is sent to anyone: the ask goes to the
 * garage's own phone.
 */
export function olderFromPhone(): Promise<PhoneHistoryResult> {
  asking ??= (async () => {
    const out: PhoneHistoryResult = { chats: 0, asked: 0, ok: 0, failed: 0, none: 0, turns: 0 };
    try {
      const chats = waStore().chats.length ? waStore().chats : ((await waCall<{ chats: WaChat[] }>('chats', { query: { limit: '1000' }, timeout: 60_000 })).chats ?? []);
      const [people, roles, facts] = await Promise.all([loadPeople(), loadChatRoles(), db.chatFacts.toArray()]);
      const factOf = new Map(facts.map((f) => [f.id, f]));
      const list = orderChats(chats).filter((c) => worthStudy(c, people, roles) && (factOf.get(c.id)?.end === 0 || factOf.get(c.id)?.end === 2));
      out.chats = list.length;
      tell({ running: true, done: 0, total: list.length, kind: 'phone' });
      let silent = 0;
      for (const [k, chat] of list.entries()) {
        if (!waReady()) break;
        const before = factOf.get(chat.id)?.turns?.length ?? 0;
        for (let round = 0; round < ASKS_A_CHAT; round++) {
          const r = await askPhoneHistory(chat.id);
          if (r.paused) {
            out.stopped = 'paused';
            break;
          }
          if (!r.asked) break;
          out.asked++;
          await keep(chat.id, { phoneAt: nowIso(), phoneAsk: r.result ?? 'unknown', end: r.endNow ?? r.end });
          if (r.result !== 'ok') {
            if (r.result === 'failed') out.failed++;
            else out.none++;
            silent = r.result === 'failed' ? 0 : silent + 1;
            break;
          }
          out.ok++;
          silent = 0;
          const had = (await db.chatFacts.get(chat.id))?.turns?.length ?? 0;
          const read = await studyChat(chat, { force: true, deep: true });
          // More left on the phone and more came — again; nothing new, or nothing left — enough for this chat.
          if (!read || (read.fact.end !== 0 && read.fact.end !== 2) || (read.fact.turns?.length ?? 0) <= had) break;
        }
        out.turns += Math.max(0, ((await db.chatFacts.get(chat.id))?.turns?.length ?? 0) - before);
        tell({ running: true, done: k + 1, total: list.length, kind: 'phone' });
        if (out.stopped) break;
        if (silent >= 3) {
          out.stopped = 'silent';
          break;
        }
      }
    } finally {
      tell({ running: false, done: 0, total: 0 });
      asking = undefined;
    }
    return out;
  })();
  return asking;
}

/** Asked of the AI while the app is open (a chat it could not say is not asked again until the app opens again). */
const asked = new Set<string>();
let PAUSE = 250;
/** The tests: the app opened again — what it keeps in memory gone, the device's marks kept. */
export function reopenChatStudy() {
  asked.clear();
  failed.clear();
  noHistory = false;
}
/** The tests: no pause between chats, nobody asked yet, no pass done, the AI not resting. */
export function resetChatStudy(pause = 0) {
  PAUSE = pause;
  reopenChatStudy();
  mem.clear();
  try {
    globalThis.localStorage?.removeItem(FIRST_KEY);
    globalThis.localStorage?.removeItem(AI_REST_KEY);
  } catch {
    // nothing kept
  }
}

/* ---------- As messages come ---------- */

const waiting = new Map<string, ReturnType<typeof setTimeout>>();
/**
 * A chat this long after its last message (a few messages in a row are read at once). v1.03: was a minute — the owner: «ИИ
 * быстро и моментально прочитал новые входящие сообщения».
 */
const QUIET_MS = 5000;
/** A pass after WhatsApp is ready (the app's own reads first), after the list is read again; at most this often for the list. */
const START_MS = 8000;
const LIST_MS = 4000;
const LIST_EVERY = 2 * 60_000;

async function studyNow(chat: WaChat, deep = false) {
  // The garage's people as read once (a busy account speaks often: the whole base is not read for each message).
  const [people, roles] = await Promise.all([knownPeople(), loadChatRoles()]);
  if (!worthStudy(chat, people, roles)) return;
  const r = await studyChat(chat, { force: true, deep });
  failed.delete(chat.id);
  const who = whoOf(chat, people);
  const [fact, sup] = await Promise.all([db.chatFacts.get(chat.id), who?.kind === 'supplier' ? db.suppliers.get(who.id) : undefined]);
  const want = aiWanted(chat, fact, people, roles, new Map(sup ? [[sup.id, sup]] : []));
  if (!want || asked.has(chat.id)) return;
  asked.add(chat.id);
  await askAiAbout([{ chat, words: r?.words ?? [], signs: fact?.signs, ...(want === 'supplier' ? { known: 'supplier' as const } : {}) }]);
}

let started = false;
/**
 * Once, at the app's start: each chat as it speaks (five seconds after it goes quiet); what came while the app was closed — a
 * pass when WhatsApp is ready, when the list is read again (the stream back, the app back from the background) and every half
 * hour: only the chats with something new (v1.03 — not the whole list every six hours).
 */
export function startChatStudy() {
  if (started || typeof window === 'undefined') return;
  started = true;
  onWaEvent((ev) => {
    const e = ev as WaEvent;
    // The server brought a chat's older messages from the phone (v0.91.3): read it as deep again, a moment later.
    if (e.t === 'history') {
      const id = e.chat;
      clearTimeout(waiting.get(`h:${id}`));
      waiting.set(
        `h:${id}`,
        setTimeout(() => {
          waiting.delete(`h:${id}`);
          void (async () => {
            const fact = await db.chatFacts.get(id);
            const known = waStore().chats.find((c) => c.id === id);
            const chat: WaChat = known ?? { id, name: fact?.name ?? '', phone: fact?.phone ?? '', group: false, unread: 0, t: 0, archived: false, pinned: false, muted: false, self: false, last: null };
            await studyNow(chat, true);
          })().catch(() => undefined);
        }, 8000),
      );
      return;
    }
    if (e.t !== 'msg' || !e.chat || e.chat.group || e.chat.self) return;
    const chat = e.chat;
    clearTimeout(waiting.get(chat.id));
    waiting.set(
      chat.id,
      setTimeout(() => {
        waiting.delete(chat.id);
        void studyNow(chat).catch(() => undefined);
      }, QUIET_MS),
    );
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let again = false;
  const run = () => {
    timer = undefined;
    if (!waReady()) return;
    // One at a time; asked again while one goes — once more after it (what the list brought meanwhile).
    if (sweeping) {
      again = true;
      return;
    }
    void studyChats()
      .catch(() => undefined)
      .finally(() => {
        if (!again) return;
        again = false;
        plan(LIST_MS);
      });
  };
  const plan = (ms: number) => {
    if (!timer) timer = setTimeout(run, ms);
  };
  let ready = false;
  let listAt = 0;
  let passAt = 0;
  // The store speaks at every event: only two numbers looked at.
  const look = () => {
    if (!waReady()) {
      ready = false;
      return;
    }
    const at = waStore().chatsAt;
    if (!ready) {
      ready = true;
      listAt = at;
      passAt = Date.now();
      plan(START_MS);
      return;
    }
    if (at && at !== listAt && Date.now() - passAt >= LIST_EVERY) {
      listAt = at;
      passAt = Date.now();
      plan(LIST_MS);
    }
  };
  subscribeWa(look);
  look();
  setInterval(() => {
    passAt = Date.now();
    plan(0);
  }, 30 * 60_000);
}

/* ---------- Makes by hand ---------- */

/**
 * Chats picked in the WhatsApp list given makes (v0.91, the owner: «выбрать несколько чатов, например поставщики Тойота, и
 * присвоить им марку Тойота, чтобы при поиске деталей первыми отображались»): `makes` — what the person left on; `common` —
 * what all the picked ones had when the sheet opened (one taken off there is taken off each); a make one of them had alone
 * stays. A supplier of the base keeps them on its card, any other chat on its record. Returns how many chats.
 */
export async function setChatMakes(chats: Pick<WaChat, 'id' | 'phone' | 'name' | 'group'>[], makes: string[], common: string[]): Promise<number> {
  const people = await loadPeople();
  const on = [...new Set(makes.map(canonicalMake).filter(Boolean))];
  const off = new Set(common.map(canonicalMake).filter((m) => !on.includes(m)).map((m) => m.toLowerCase()));
  const next = (had: string[] | undefined) => {
    const left = (had ?? []).map(canonicalMake).filter((m) => !off.has(m.toLowerCase()));
    for (const m of on) if (!left.some((x) => x.toLowerCase() === m.toLowerCase())) left.push(m);
    return left;
  };
  let n = 0;
  await db.transaction('rw', db.suppliers, db.chatFacts, async () => {
    for (const chat of chats) {
      if (chat.group) continue;
      const who = whoOf(chat, people);
      if (who?.kind === 'supplier') {
        const s = await db.suppliers.get(who.id);
        if (!s) continue;
        const makes = next(s.makes);
        // Given by hand now: no longer the app's guess (v0.60).
        await db.suppliers.update(s.id, { makes: makes.length ? makes : undefined, guessed: s.guessed?.filter((g) => g !== 'makes').length ? s.guessed.filter((g) => g !== 'makes') : undefined });
      } else {
        const was = await db.chatFacts.get(chat.id);
        const makes = next(was?.makes);
        await db.chatFacts.put({ ...(was ?? { id: chat.id, phone: chat.phone }), phone: chat.phone || was?.phone || '', name: chat.name || was?.name, makes: makes.length ? makes : undefined, updatedAt: nowIso() });
      }
      n++;
    }
  });
  return n;
}

/** The makes the picked chats have now — by hand (the card's for a supplier of the base): all of them, and those they share. */
export async function chatsMakes(chats: Pick<WaChat, 'id' | 'phone' | 'group'>[]): Promise<{ all: string[]; common: string[] }> {
  const people = await loadPeople();
  const lists: string[][] = [];
  for (const chat of chats) {
    if (chat.group) continue;
    const who = whoOf(chat, people);
    const had = who?.kind === 'supplier' ? (await db.suppliers.get(who.id))?.makes : (await db.chatFacts.get(chat.id))?.makes;
    lists.push((had ?? []).map(canonicalMake));
  }
  const all = [...new Set(lists.flat())];
  const common = all.filter((m) => lists.length > 0 && lists.every((l) => l.includes(m)));
  return { all, common };
}

/** The makes the chats are known for, by the chat and by the number (a supplier of the base: its card's first). */
export async function loadChatMakes(given?: { facts?: ChatFact[]; suppliers?: Supplier[] }): Promise<{ byChat: Map<string, KnownMake[]>; byPhone: Map<string, KnownMake[]> }> {
  const [facts, sups] = await Promise.all([given?.facts ?? db.chatFacts.toArray(), given?.suppliers ?? db.suppliers.toArray()]);
  const now = nowIso();
  const byChat = new Map<string, KnownMake[]>();
  const byPhone = new Map<string, KnownMake[]>();
  const factOf = new Map(facts.filter((f) => f.phone).map((f) => [f.phone, f]));
  for (const f of facts) {
    const k = knowOf(f, now);
    if (k?.makes.length) byChat.set(f.id, k.makes);
  }
  for (const s of sups) {
    const d = waDigits(s.whatsapp) || waDigits(s.phone);
    if (!d) continue;
    const k = knowOf(factOf.get(d), now, s.makes);
    if (k?.makes.length) byPhone.set(d, k.makes);
  }
  return { byChat, byPhone };
}

/** What a chat taught the garage (its card): a supplier of the base — with the makes on its card. */
export async function chatKnow(chatId: string, phone: string): Promise<SupplierKnow | undefined> {
  const [fact, people] = await Promise.all([db.chatFacts.get(chatId), loadPeople()]);
  const who = phone ? people.get(phone) : undefined;
  const hand = who?.kind === 'supplier' ? (await db.suppliers.get(who.id))?.makes : undefined;
  return knowOf(fact, nowIso(), hand);
}

/* ---------- The main suppliers by hand (v0.91.6) ---------- */

/**
 * Chats pinned on top by hand — main suppliers whatever their counts (`on`), or taken off the top (`off`): kept with each chat
 * (`ChatFact.pin`), the same on every device.
 */
export async function setChatPin(chats: Pick<WaChat, 'id' | 'phone' | 'name'>[], pin: 'on' | 'off'): Promise<number> {
  let n = 0;
  for (const c of chats) {
    await keep(c.id, { ...(c.phone ? { phone: c.phone } : {}), ...(c.name ? { name: c.name } : {}), pin });
    n++;
  }
  return n;
}
