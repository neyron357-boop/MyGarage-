import { useSyncExternalStore } from 'react';
import { db, uid } from '../db/db';
import { wholeTable } from './tableCache';
import type { ChatFact, Customer, Supplier } from '../domain/types';
import {
  applyEvent,
  chatIdOf,
  MAX_FILE_BYTES,
  mergeMessages,
  msgKey,
  nameMentions,
  peopleIndex,
  searchWordsOf,
  waDigits,
  sameMessages,
  sendKind,
  unreadTotal,
  wireMentions,
  type ChatRoles,
  type Person,
  type PhoneHistoryState,
  type WaChat,
  type WaEvent,
  type WaLists,
  type WaMent,
  type WaMessage,
  type WaStatus,
  type WaTag,
  type Who,
} from '../domain/whatsapp';
import { AI_ROLES_V } from '../domain/chatStudy';
import { dubaiDate, nowIso } from '../domain/dates';
import { safeType, UNKNOWN_TYPE } from '../domain/fileKind';
import { waAutoOf } from '../domain/waAuto';
import { AppError } from './errors';
import { getSettings, saveSettings } from './settings';
import { callJson, SyncError } from './sync/api';
import { lineFault, partLost, partSize, sendParts } from './sync/parts';
import { syncConfig } from './sync/config';
import { hedged } from './sync/hedge';
import { addressed, nearLost, serverBase, serverFetch } from './sync/route';
import { filesBase, onServerSaid, onStreamBack } from './sync/engine';
import { aiTrust } from './aiTrust';

/*
 * The garage's WhatsApp on this device (v0.78): asked of the garage's server (server/src/whatsapp.mjs — the server is
 * a linked device of the account; this device never talks to WhatsApp). What is read — the state, the chats, a chat's
 * messages — is kept here in memory while the app is open and kept right by what the server says on the open stream
 * (a message, its ticks, a chat's unread). Nothing of WhatsApp goes into the app's data: not synced, not backed up.
 *
 * What stands in the way is a state, not an error: no server connected, a server not updated yet, the bridge not
 * installed there, not linked. Sending says what went wrong in a line (`wa.err.*`).
 */

export interface WaCallInit {
  method?: 'GET' | 'POST';
  body?: unknown;
  /** A file's bytes (`file`): what to call it and its caption go in `query`. */
  file?: Blob;
  query?: Record<string, string>;
  timeout?: number;
}
type Transport = (path: string, init: WaCallInit) => Promise<unknown>;
let transport: Transport | undefined;
let transportSrc: ((kind: 'media' | 'avatar', id: string) => string) | undefined;
/** The server's part played by a test (and by the browser scenario): its answers, and where a file's picture is. */
export function setWaTransport(t: Transport | undefined, src?: (kind: 'media' | 'avatar', id: string) => string) {
  transport = t;
  transportSrc = src;
  store = { ...EMPTY };
  people = undefined;
  chatsWanted = false;
  forgetSends();
  emit();
}

/** A device paired with the garage's server may have WhatsApp there. */
export const waCan = (): boolean => !!transport || !!syncConfig();

/* ---------- What is kept while the app is open ---------- */

export interface ChatMeta {
  /** There may be older messages than those read. */
  more: boolean;
  limit: number;
  loading: boolean;
  at: number;
  failed?: boolean;
}

export interface WaStore {
  status?: WaStatus;
  /** The server answers, but knows nothing of WhatsApp: it is older than v0.78. */
  old: boolean;
  /** The server could not be reached when last asked. */
  away: boolean;
  statusAt: number;
  chats: WaChat[];
  chatsAt: number;
  chatsLoading: boolean;
  messages: Record<string, WaMessage[]>;
  meta: Record<string, ChatMeta>;
  /** Linking, unlinking, starting again — one at a time. */
  busy: boolean;
  /** What the server's outbox said of the items this device looks at (v0.79), by key. */
  outbox: Record<string, OutboxFace>;
  /** The chats could not be read when last asked (v0.84: «Не удалось загрузить чаты» — what was read stays). */
  chatsFailed?: boolean;
  /** Recordings stopped before they were sent, by chat (v0.84). */
  voices: Record<string, VoiceDraft>;
  /** The chats shown are those kept on this device (v0.88), read from the server when: until it answers again. */
  chatsKept?: number;
}

const EMPTY: WaStore = { old: false, away: false, statusAt: 0, chats: [], chatsAt: 0, chatsLoading: false, messages: {}, meta: {}, busy: false, outbox: {}, voices: {} };

/* ---------- Kept on this device (v0.88) ---------- */

/*
 * The chats' list and their pictures kept on this device (v0.88, the owner: «нужно чтобы контакты в кеше сохранились
 * локально, а то каждый раз замечаю, как они перезагружаются»): the list is there at once when the app opens — while
 * the server is asked — and put right by what it says; a picture once brought is drawn at once, without its fade (kept
 * by the chat, not by the server's address: a new tunnel after the computer starts again does not bring them all again).
 * This device's only — its own storage, not the app's data: never synced, never in a copy; WhatsApp unlinked — gone.
 * The messages themselves are still read from the server when a chat is opened.
 */
const LIST_KEY = 'mygarage.wa.list';
const NOPIC_KEY = 'mygarage.wa.nopic';
const PICS = 'mygarage-wa-pics';
const DAY = 24 * 60 * 60_000;
/** A picture is asked again after a week (the server's own copy is a week's too). */
const PIC_DAYS = 7;
const local = (): Storage | undefined => (typeof localStorage === 'undefined' ? undefined : localStorage);

interface KeptList {
  device: string;
  at: number;
  chats: WaChat[];
}
function keptList(): KeptList | undefined {
  const cfg = syncConfig();
  if (!cfg) return undefined;
  try {
    const v = JSON.parse(local()?.getItem(LIST_KEY) ?? 'null') as KeptList | null;
    return v && v.device === cfg.deviceId && Array.isArray(v.chats) ? v : undefined;
  } catch {
    return undefined;
  }
}
let keepTimer: ReturnType<typeof setTimeout> | undefined;
/** The list as it is now, kept — a moment later (a busy account changes it every few seconds: written once for them all). */
function keepList() {
  if (transport || keepTimer) return;
  keepTimer = setTimeout(() => {
    keepTimer = undefined;
    const cfg = syncConfig();
    if (!cfg || !store.chatsAt || !store.chats.length) return;
    try {
      local()?.setItem(LIST_KEY, JSON.stringify({ device: cfg.deviceId, at: store.chatsAt, chats: store.chats } satisfies KeptList));
    } catch {
      // full: kept while the app is open
    }
  }, 2000);
}
/** WhatsApp unlinked (or this device let go): nothing of it stays here. */
export function forgetKeptWa() {
  clearTimeout(keepTimer);
  keepTimer = undefined;
  try {
    local()?.removeItem(LIST_KEY);
    local()?.removeItem(NOPIC_KEY);
    // v1.82: what «Зам» put into words of the chats (services/zam.ts `WORDS`)
    local()?.removeItem('mygarage.zam.words');
  } catch {
    // nothing kept
  }
  noPics = {};
  for (const url of pics.values()) URL.revokeObjectURL(url);
  pics.clear();
  if (typeof caches !== 'undefined') void caches.delete(PICS).catch(() => undefined);
}
/** The store at the app's start: the chats kept, if this device has them. */
function startStore(): WaStore {
  const kept = transport ? undefined : keptList();
  return kept ? { ...EMPTY, chats: kept.chats, chatsKept: kept.at } : { ...EMPTY };
}

/** Pictures of this visit, by chat: drawn at once. */
const pics = new Map<string, string>();
const picAsking = new Map<string, Promise<string | undefined>>();
/** Chats found without a picture, and when (asked again after a week). */
let noPics: Record<string, number> | undefined;
function noPicsNow(): Record<string, number> {
  if (!noPics) {
    try {
      noPics = JSON.parse(local()?.getItem(NOPIC_KEY) ?? '{}') as Record<string, number>;
    } catch {
      noPics = {};
    }
  }
  return noPics;
}
function saveNoPics() {
  const all = noPicsNow();
  const now = Date.now();
  for (const [k, t] of Object.entries(all)) if (now - t > PIC_DAYS * DAY) delete all[k];
  try {
    local()?.setItem(NOPIC_KEY, JSON.stringify(all));
  } catch {
    // kept while the app is open
  }
}
/** A chat's picture already here (drawn at once). */
export const waPictureNow = (chat: string): string | undefined => (transportSrc ? transportSrc('avatar', chat) : pics.get(chat));
/** The chat has no picture (not asked again for a week). */
export const waNoPicture = (chat: string): boolean => {
  const t = noPicsNow()[chat];
  return !!t && Date.now() - t < PIC_DAYS * DAY;
};
/** Four pictures asked at a time: a quick tunnel takes 200 requests at most, and the list has hundreds of chats. */
let picsRunning = 0;
const picsWaiting: (() => void)[] = [];
async function picSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (picsRunning >= 4) await new Promise<void>((r) => picsWaiting.push(r));
  picsRunning++;
  try {
    return await fn();
  } finally {
    picsRunning--;
    picsWaiting.shift()?.();
  }
}
const picKey = (chat: string) => `${typeof location === 'undefined' ? 'https://app.local' : location.origin}/__wa-picture/${encodeURIComponent(chat)}`;
function picUrl(chat: string, blob: Blob): string {
  const url = URL.createObjectURL(blob);
  const was = pics.get(chat);
  if (was) URL.revokeObjectURL(was);
  pics.set(chat, url);
  return url;
}
/** A picture from the server, kept here (`box`); none — said so for a week. */
async function bringPicture(chat: string, box: Cache | undefined): Promise<Blob | null | undefined> {
  const src = fileAddress('avatar', chat);
  if (!src) return undefined;
  const res = await picSlot(() => fetch(src));
  if (res.status === 404) {
    noPicsNow()[chat] = Date.now();
    saveNoPics();
    await box?.delete(picKey(chat));
    return null;
  }
  if (!res.ok) return undefined;
  const blob = await res.blob();
  await box?.put(picKey(chat), new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg', 'X-At': String(Date.now()) } })).catch(() => undefined);
  return blob;
}
/**
 * A chat's picture: kept here — at once (and brought again after a week, quietly); else from the server, then kept.
 * None (no picture, no server) — undefined.
 */
export function waPicture(chat: string): Promise<string | undefined> {
  const now = waPictureNow(chat);
  if (now) return Promise.resolve(now);
  if (waNoPicture(chat)) return Promise.resolve(undefined);
  let p = picAsking.get(chat);
  if (!p) {
    p = (async () => {
      const box = typeof caches === 'undefined' ? undefined : await caches.open(PICS).catch(() => undefined);
      const hit = await box?.match(picKey(chat)).catch(() => undefined);
      if (hit) {
        const url = picUrl(chat, await hit.blob());
        if (Date.now() - Number(hit.headers.get('X-At') ?? 0) > PIC_DAYS * DAY) void bringPicture(chat, box).catch(() => undefined);
        return url;
      }
      try {
        const blob = await bringPicture(chat, box);
        return blob ? picUrl(chat, blob) : undefined;
      } catch {
        return undefined;
      }
    })().finally(() => picAsking.delete(chat));
    picAsking.set(chat, p);
  }
  return p;
}
/** The pictures of the kept chats taken out of this device's keeping (no server asked) — the list then draws them at once. */
async function warmPictures(chats: WaChat[]) {
  if (typeof caches === 'undefined' || transport) return;
  const box = await caches.open(PICS).catch(() => undefined);
  if (!box) return;
  for (const c of chats.slice(0, 60)) {
    if (pics.has(c.id)) continue;
    const hit = await box.match(picKey(c.id)).catch(() => undefined);
    if (hit) picUrl(c.id, await hit.blob());
  }
}
/** The outbox's faces as read (v0.79). */
export function keepOutbox(items: OutboxFace[]) {
  if (!items.length) return;
  const next = { ...store.outbox };
  for (const it of items) next[it.key] = it;
  set({ outbox: next });
  faceListeners.forEach((f) => f(items));
}
/** Who hears what the server says of outbox items, read or by the stream (v1.18.7: the marks of what went — waSentMarks.ts). */
const faceListeners = new Set<(faces: OutboxFace[]) => void>();
export function onOutboxFaces(f: (faces: OutboxFace[]) => void): () => void {
  faceListeners.add(f);
  return () => void faceListeners.delete(f);
}
let store: WaStore = startStore();
// The kept chats' pictures, ready before the list is opened (a moment after the start, from this device alone).
if (store.chats.length && typeof window !== 'undefined') setTimeout(() => void warmPictures(store.chats).catch(() => undefined), 1500);
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
function set(patch: Partial<WaStore>) {
  store = { ...store, ...patch };
  // The list read from the server (or put right by its stream): kept on this device (v0.88).
  if (patch.chats && store.chatsAt) keepList();
  emit();
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const waStore = (): WaStore => store;
/** Told of every change of the store (`ui/waSel.ts` — a screen's own part of it). */
export const subscribeWa = (f: () => void) => subscribe(f);

/** The store, for the screens. */
export function useWa(): WaStore {
  return useSyncExternalStore(subscribe, waStore, waStore);
}

/** Linked and working: chats can be read and messages sent. */
export const waReady = (s: WaStore = store): boolean => s.status?.phase === 'ready';

/* ---------- Asking the server ---------- */

function failure(e: unknown): Error {
  if (e instanceof AppError) return e;
  const status = e instanceof SyncError ? e.status : -1;
  if (status === 0) return new AppError('wa.err.offline');
  if (status === 409 || status === 503) return new AppError('wa.err.notReady');
  if (status === 429) return new AppError('wa.err.tooMany');
  if (status === 413) return new AppError('wa.err.tooBig');
  if (status === 401) return new AppError('wa.err.revoked');
  return new AppError('wa.err.failed');
}

/** A call to the server's WhatsApp (v0.79: the outbox's services call it too). */
export const waCall = <T,>(path: string, init: WaCallInit = {}): Promise<T> => call<T>(path, init);

/** A chat's last messages, read and handed over — not kept in the lists (a supplier's answers read, v0.79). */
export async function fetchChatMessages(chat: string, limit = 60, opts: { lite?: boolean } = {}): Promise<WaMessage[]> {
  // `lite` (v0.91): who, when, the kind and the words only — a chat studied (services/chatStudy.ts), a few kilobytes.
  // Else `slim` (v1.89, the server audit 17/12): all of it but the preview pictures — a reader never shows one, and they were
  // nine tenths of a chat's bytes on the garage's narrow upload (an older server gives them still).
  const r = await call<{ messages: WaMessage[] }>('messages', { query: { chat, limit: String(limit), ...(opts.lite ? { lite: '1' } : { slim: '1' }) }, timeout: 100_000 });
  return r.messages ?? [];
}

/**
 * A chat's history as deep as WhatsApp Web has it (v0.91.1, the owner: «чтобы ИИ посмотрел абсолютно все истории»): who,
 * when, the kind and a few words of each message — no picture, no file. `end` — WhatsApp's word on what is left on the
 * phone: 0 — more there; 2 — more there, not given to this linked device; 1 — nothing more; null — not said.
 */
export interface WaHistory {
  messages: Pick<WaMessage, 'id' | 't' | 'me' | 'type' | 'text'>[];
  more: boolean;
  end: number | null;
}
export async function fetchChatHistory(chat: string, limit = 3000): Promise<WaHistory> {
  const r = await call<{ messages?: WaHistory['messages']; more?: boolean; end?: number | null }>('history', { query: { chat, limit: String(limit) }, timeout: 170_000 });
  return { messages: r.messages ?? [], more: !!r.more, end: typeof r.end === 'number' ? r.end : null };
}

/**
 * The phone asked for a chat's older messages (v0.91.1) — WhatsApp Web's own «get older messages from your phone». The
 * phone answers only with WhatsApp open on it: `result` — `ok` (they came), `failed`, `none` (no answer in 40 s); `paused` —
 * WhatsApp stopped such asks for a while after failures.
 */
export interface PhoneHistoryAsk {
  asked: boolean;
  end: number | null;
  result?: 'ok' | 'failed' | 'none' | 'unknown';
  paused?: boolean;
  endNow?: number | null;
}
export const askPhoneHistory = (chat: string): Promise<PhoneHistoryAsk> => call<PhoneHistoryAsk>('history-sync', { method: 'POST', body: { chat }, timeout: 100_000 });

/**
 * The server fetching the older messages from the phone by itself (v0.91.3): where it stands, and a pass now. A server from
 * before it answers 404 (`SyncError`) — the app's own asks then (services/chatStudy.ts `olderFromPhone`).
 */
export const phoneHistoryState = (): Promise<PhoneHistoryState> => call<PhoneHistoryState>('history-state', { timeout: 20_000 });
export const runPhoneHistory = (): Promise<PhoneHistoryState> => call<PhoneHistoryState>('history-run', { method: 'POST', body: {}, timeout: 20_000 });

async function call<T>(path: string, init: WaCallInit = {}): Promise<T> {
  if (transport) return (await transport(path, init)) as T;
  const cfg = syncConfig();
  if (!cfg) throw new SyncError(0, 'no server');
  const q = init.query ? `?${new URLSearchParams(init.query).toString()}` : '';
  if (init.file) {
    // A file goes as it is (not as JSON) — on the computer the server runs on, straight to it.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), init.timeout ?? 300_000);
    let res: Response;
    try {
      res = await serverFetch(cfg, `/api/wa/${path}${q}`, { method: 'POST', headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': init.file.type || 'application/octet-stream' }, body: init.file, signal: ctl.signal, cache: 'no-store' });
    } catch {
      throw new SyncError(0, 'offline');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new SyncError(res.status, res.statusText);
    return (await res.json()) as T;
  }
  return callJson<T>(cfg, `/api/wa/${path}${q}`, { method: init.method, body: init.body, timeout: init.timeout });
}

let asking: Promise<WaStore> | undefined;
/** Where it stands: asked of the server (at most once at a time). */
export function refreshWa(): Promise<WaStore> {
  if (!waCan()) {
    if (store.status || store.old) set({ ...EMPTY });
    return Promise.resolve(store);
  }
  asking ??= (async () => {
    try {
      const status = await call<WaStatus>('status', { timeout: 15_000 });
      const was = store.status?.phase;
      set({ status, old: false, away: false, statusAt: Date.now() });
      // Unlinked: nothing of it stays on this device (v0.88).
      if (status.phase === 'off' && !status.linked) forgetKeptWa();
      // Ready just now (linked, or back): the chats are read again — where a screen has asked for them.
      if (status.phase === 'ready' && was !== 'ready' && chatsWanted) void loadChats(true);
      if (status.phase !== 'ready' && store.chats.length) set({ chats: [], chatsAt: 0, chatsKept: undefined, messages: {}, meta: {} });
      // What waited for the network goes now (v0.84).
      if (status.phase === 'ready' && was !== 'ready') later(300);
    } catch (e) {
      const status = e instanceof SyncError ? e.status : -1;
      // The server is there and has no such address: an older one.
      if (status === 404 || status === 405) set({ old: true, away: false, status: undefined, statusAt: Date.now() });
      else set({ away: true, statusAt: Date.now() });
    } finally {
      asking = undefined;
    }
    return store;
  })();
  return asking;
}

async function act(path: 'link' | 'logout' | 'restart' | 'code', body?: unknown): Promise<void> {
  if (store.busy) return;
  set({ busy: true });
  try {
    const status = await call<WaStatus>(path, { method: 'POST', body, timeout: 80_000 });
    set({ status, old: false, away: false, statusAt: Date.now(), ...(path === 'logout' ? { chats: [], chatsAt: 0, chatsKept: undefined, messages: {}, meta: {} } : {}) });
    if (path === 'logout') forgetKeptWa();
  } catch (e) {
    throw failure(e);
  } finally {
    set({ busy: false });
  }
}
/** The server becomes a linked device: a QR (and, asked for, a code) appears in the state. */
export const linkWa = () => act('link');
/** The code to type on the phone, for the account of this number. */
export const linkWaCode = (phone: string) => act('code', { phone });
export const unlinkWa = () => act('logout');
export const restartWa = () => act('restart');

/* ---------- Chats and messages ---------- */

let chatsAsking: Promise<void> | undefined;
/** A screen has shown the chats: from then on they are kept right (the app's start asks only how many wait). */
let chatsWanted = false;
/**
 * The chats once (v0.80.2): read if they never were — from then on the server's stream keeps them right. A job's screen
 * asks this, not `loadChats`: opening jobs one after another read the whole list each time.
 */
export const ensureChats = (): Promise<void> => (store.chatsAt ? Promise.resolve() : loadChats());

/** The chats, read from the server (`force` — again, though read a moment ago). */
/**
 * What WhatsApp said while a read was on its way (v0.89, the owner: «ватсап должен в реальном времени обрабатывать входящие
 * сообщения и события моментально»): the read's answer was made before it — a message that came meanwhile was put in,
 * and then the answer put it out again until the next event (through the garage's tunnel a read takes a second or
 * three). What was said meanwhile is put again over the answer; it changes nothing twice (one id — one message, ticks only
 * grow, a chat's line by its time).
 */
const reads = new Set<WaEvent[]>();
async function heardWhile<T>(read: () => Promise<T>): Promise<{ answer: T; said: WaEvent[] }> {
  const said: WaEvent[] = [];
  reads.add(said);
  try {
    return { answer: await read(), said };
  } finally {
    reads.delete(said);
  }
}
const sayAgain = (lists: WaLists, said: WaEvent[]): WaLists => said.reduce(applyEvent, lists);

export function loadChats(force = false): Promise<void> {
  chatsWanted = true;
  if (!waReady()) return Promise.resolve();
  if (!force && store.chatsAt && Date.now() - store.chatsAt < 20_000) return Promise.resolve();
  chatsAsking ??= (async () => {
    set({ chatsLoading: true });
    try {
      const { answer: r, said } = await heardWhile(() => call<{ chats: WaChat[]; total: number; unread: number }>('chats', { query: { limit: '1000' }, timeout: 60_000 }));
      const next = sayAgain({ chats: r.chats ?? [], messages: store.messages }, said);
      set({ chats: next.chats, messages: next.messages, chatsAt: Date.now(), chatsKept: undefined, chatsLoading: false, chatsFailed: false });
    } catch {
      set({ chatsLoading: false, chatsFailed: true });
    } finally {
      chatsAsking = undefined;
    }
  })();
  return chatsAsking;
}

const PAGE = 40;
const metaOf = (chat: string): ChatMeta => store.meta[chat] ?? { more: true, limit: PAGE, loading: false, at: 0 };

/** A chat's last messages (`limit` — how many; more are asked for as the chat is scrolled up). */
export async function loadMessages(chat: string, limit = metaOf(chat).limit): Promise<void> {
  if (!waReady() || !chat || metaOf(chat).loading) return;
  set({ meta: { ...store.meta, [chat]: { ...metaOf(chat), loading: true, failed: false } } });
  try {
    const { answer: r, said } = await heardWhile(() => call<{ messages: WaMessage[]; more: boolean }>('messages', { query: { chat, limit: String(limit) }, timeout: 100_000 }));
    // What is being sent from here and not on WhatsApp yet stays in the list; what came while it was read, too.
    const waiting = (store.messages[chat] ?? []).filter((m) => m.pending);
    const next = sayAgain({ chats: store.chats, messages: { ...store.messages, [chat]: mergeMessages(r.messages ?? [], waiting) } }, said);
    set({
      chats: next.chats,
      messages: next.messages,
      meta: { ...store.meta, [chat]: { more: !!r.more && (r.messages?.length ?? 0) >= limit, limit, loading: false, at: Date.now() } },
    });
    void nameOldMentions(chat);
  } catch {
    set({ meta: { ...store.meta, [chat]: { ...metaOf(chat), loading: false, failed: true } } });
  }
}
/** v1.107: a server from before it hands over «@» with digits — a group's people name them here. */
async function nameOldMentions(chat: string) {
  if (!chat.endsWith('@g.us') || !store.messages[chat]?.some((m) => !m.ments && /@\d{5,20}/.test(m.text))) return;
  const folk = await groupPeople(chat);
  const list = store.messages[chat];
  if (!folk.length || !list) return;
  const next = list.map((m) => nameMentions(m, folk));
  if (next.some((m, i) => m !== list[i])) set({ messages: { ...store.messages, [chat]: next } });
}
/** Older messages of the chat. */
export const moreMessages = (chat: string) => loadMessages(chat, Math.min(400, metaOf(chat).limit + PAGE * 2));

/* ---------- Live (v0.87) ---------- */

/** The chats whose messages are on a screen now, by how many screens show each. */
const onScreen = new Map<string, number>();
/** A chat's messages are on a screen (`ChatThread`): read again after a gap, as long as they are. */
export function showingChat(chat: string): () => void {
  onScreen.set(chat, (onScreen.get(chat) ?? 0) + 1);
  return () => {
    const n = (onScreen.get(chat) ?? 1) - 1;
    if (n > 0) onScreen.set(chat, n);
    else {
      onScreen.delete(chat);
      // Left with the greeting as the app put it (v1.108): nobody typed it — not there the next time. (A moment later: while the app is
      // developed React takes a screen off and puts it back at once.)
      setTimeout(() => !onScreen.has(chat) && greetings.delete(chat), 0);
    }
  };
}

/**
 * A chat's messages read again quietly: what came is put in, what is shown stays (older messages, a file's local copy);
 * nothing changed — nothing is drawn again. A chat never read is not (it is read when opened).
 */
async function freshen(chat: string): Promise<void> {
  const meta = store.meta[chat];
  if (!waReady() || !meta || meta.loading || !store.messages[chat]) return;
  try {
    const r = await call<{ messages: WaMessage[]; more: boolean }>('messages', { query: { chat, limit: String(meta.limit) }, timeout: 100_000 });
    const had = store.messages[chat];
    if (!had) return;
    const next = mergeMessages(had, (r.messages ?? []).map(withEarlyAck));
    if (!sameMessages(had, next)) set({ messages: { ...store.messages, [chat]: next } });
  } catch {
    // the stream is the way; the chat is read again when it is opened
  }
}

let catching: ReturnType<typeof setTimeout> | undefined;
/**
 * What WhatsApp said while this device did not hear it (v0.87, the owner: «ватсап не живой… придётся каждый раз обновлять
 * приложение»): the device's stream to the server was closed (the app in the background, the network, the server
 * restarting) or the server's to WhatsApp was — the chats' list (where a screen uses it) and the chats on a screen are
 * read again. The rest are read when they are opened.
 */
export function catchUpWa(ms = 300) {
  clearTimeout(catching);
  catching = setTimeout(() => {
    catching = undefined;
    if (!waReady()) return;
    if (chatsWanted && store.chatsAt) void loadChats(true);
    for (const chat of onScreen.keys()) void freshen(chat);
  }, ms);
}
onStreamBack(() => catchUpWa());

/** The chat is read (its unread number goes on every device, and on the phone). */
/** A chat's own menu (v1.57.1, the WhatsApp audit С3): what WhatsApp Web's does — by a person's click only. */
export type WaChatOp = 'pin' | 'unpin' | 'mute' | 'unmute' | 'archive' | 'unarchive';
export async function chatOp(chat: string, op: WaChatOp): Promise<{ ok: boolean; why?: string }> {
  const r = await call<{ ok?: boolean; why?: string; pinned?: boolean; archived?: boolean; muted?: boolean }>('chat-op', { method: 'POST', body: { chat, op }, timeout: 30_000 });
  if (r?.ok) set({ chats: store.chats.map((c) => (c.id === chat ? { ...c, pinned: !!r.pinned, archived: !!r.archived, muted: !!r.muted } : c)) });
  return { ok: !!r?.ok, why: r?.why };
}

/** The messages' words searched (v1.57.1, the WhatsApp audit С4) — WhatsApp Web's own search of what it keeps; newest first. */
export async function searchWaMessages(q: string, chat?: string): Promise<WaMessage[]> {
  const words = q.trim();
  if (words.length < 2 || !waReady()) return [];
  // One chat's (v1.58.1, П1): WhatsApp's search of that chat only, deeper.
  const query: Record<string, string> = chat ? { q: words, limit: '60', chat } : { q: words, limit: '30' };
  const r = await call<{ messages?: WaMessage[] }>('search', { query, timeout: 30_000 });
  return (r?.messages ?? []).filter((m) => m && m.chat && m.id && (!chat || m.chat === chat));
}

/** A chat's photos, videos, documents and links, newest first (v1.58.1, the WhatsApp audit М3): asked when shown, kept nowhere. */
export async function chatMedia(chat: string): Promise<WaMessage[]> {
  if (!waReady()) return [];
  const r = await call<{ messages?: WaMessage[] }>('chat-media', { query: { chat }, timeout: 95_000 });
  return (r?.messages ?? []).filter((m) => m && m.id);
}

export interface WaPresence {
  online: boolean;
  typing: 'typing' | 'recording' | null;
}
/** Whether the other side types or is online (v1.58.1, П7) — asked while the chat is on a PC's screen. */
export async function chatPresence(chat: string): Promise<WaPresence | null> {
  if (!waReady()) return null;
  const r = await call<Partial<WaPresence>>('presence', { query: { chat }, timeout: 12_000 });
  return r ? { online: !!r.online, typing: r.typing === 'typing' || r.typing === 'recording' ? r.typing : null } : null;
}

/**
 * A message the chat on the screen should show (v1.58.1, П1: a match of the chat's search): its older messages are read until
 * it is among them (WhatsApp keeps up to 400 here), then it is scrolled to and lit. `false` — too far back.
 */
export async function reachMessage(chat: string, t: number): Promise<boolean> {
  for (let i = 0; i < 12; i++) {
    const list = store.messages[chat] ?? [];
    const first = list.find((m) => !m.pending);
    if (first && first.t <= t) return true;
    const meta = metaOf(chat);
    if (list.length && (!meta.more || meta.limit >= 400)) return false;
    if (meta.loading) await new Promise((r) => setTimeout(r, 300));
    else await (list.length ? moreMessages(chat) : loadMessages(chat));
  }
  return false;
}

export async function seenWa(chat: string): Promise<void> {
  const row = store.chats.find((c) => c.id === chat);
  if (!waReady() || !row?.unread) return;
  set({ chats: store.chats.map((c) => (c.id === chat ? { ...c, unread: 0 } : c)) });
  try {
    await call('seen', { method: 'POST', body: { chat }, timeout: 40_000 });
  } catch {
    // said again when the chat is opened next
  }
}

function putPending(chat: string, m: WaMessage) {
  set({ messages: { ...store.messages, [chat]: mergeMessages(store.messages[chat] ?? [], [m]) } });
}
/**
 * Ticks heard before their message is here (v0.80, «в приложении в ожидании, а в WhatsApp уже отправилось»): WhatsApp's
 * tick comes on the open stream, the send's own answer through the server a moment later — the tick waits for it (two
 * minutes) and is put on it when it comes.
 */
const earlyAcks = new Map<string, { ack: number; at: number }>();
const EARLY_MS = 120_000;
function keepEarlyAck(id: string, ack: number) {
  const now = Date.now();
  for (const [k, v] of earlyAcks) if (now - v.at > EARLY_MS) earlyAcks.delete(k);
  const had = earlyAcks.get(msgKey(id));
  if (!had || ack > had.ack) earlyAcks.set(msgKey(id), { ack, at: now });
}
function withEarlyAck(m: WaMessage): WaMessage {
  const early = earlyAcks.get(msgKey(m.id));
  return early && Date.now() - early.at <= EARLY_MS && early.ack > m.ack ? { ...m, ack: early.ack } : m;
}

function settle(chat: string, pendingId: string, sent: WaMessage, local?: string) {
  const list = (store.messages[chat] ?? []).filter((m) => m.id !== pendingId);
  const msg = withEarlyAck(local ? { ...sent, local } : sent);
  const next = applyEvent({ chats: store.chats, messages: { ...store.messages, [chat]: list } }, { t: 'msg', msg, chat: null });
  set({ chats: next.chats, messages: next.messages });
}

/** One message of a chat changed in place (its state while it goes). */
function patchMsg(chat: string, id: string, patch: Partial<WaMessage>) {
  const list = store.messages[chat];
  if (!list?.some((m) => m.id === id)) return;
  set({ messages: { ...store.messages, [chat]: list.map((m) => (m.id === id ? { ...m, ...patch } : m)) } });
}

/* ---------- Sending (v0.84): one message for one tap ---------- */

/**
 * What is being sent from here, by its place in the chat (v0.84, the brief: «различай черновик, ожидание отправки, отправку,
 * подтверждённые статусы и ошибку… повторный тап, потеря сети, перезапуск… повтор не должен создавать дубли»). Its place's
 * id is also its key on the garage's server (server/whatsapp/once.mjs): asked again under it — after the network dropped
 * the answer, after «Повторить» — the server gives the same message, it never sends a second one.
 *
 * The chat's own sends (`queue`) wait for the network: no answer, the server restarting, WhatsApp not ready, too many a
 * minute — «В очереди», and they go by themselves, in order, when the server answers again. The rest (a document from a
 * sheet) are said not sent at once, as before. A text waiting is kept on this device (`QUEUE_KEY`), so it goes after the
 * app is opened again too; a file waits while the app is open.
 */
interface Outgoing {
  id: string;
  chat: string;
  t: number;
  kind: 'text' | 'file' | 'voice';
  text: string;
  quote?: string;
  /** «@» people of a group (v1.58.2). */
  mentions?: string[];
  /** v1.107: the same words with the people's names («@Ahmed») — how they are shown; `text` is how they go. */
  shown?: string;
  ments?: WaMent[];
  blob?: Blob;
  name?: string;
  doc?: boolean;
  seconds?: number;
  local?: string;
  queue: boolean;
  /** The last try ended with no answer: it may have gone — the next one is asked by the key first. */
  unsure?: boolean;
  queued?: boolean;
  running?: boolean;
  /** A file in parts (v1.141.1): how much of it the server has. */
  up?: number;
  /** The server was asked to send it (a file whose parts are still going up was not: it cannot have gone). */
  asked?: boolean;
  /** The server does not know whether WhatsApp took it: sent again only by a person — this is that try's name. */
  lostIn?: boolean;
  again?: string;
  /** It cannot go by itself (said why): not kept for the next start. */
  failed?: boolean;
  tries: number;
  settle?: { resolve: (m: WaMessage) => void; reject: (e: unknown) => void };
}
const outgoing = new Map<string, Outgoing>();
/** A file going up: its way to stop it («×» on its progress). */
const uploads = new Map<string, () => void>();
const QUEUE_KEY = 'mygarage.wa.queue';

/** No answer, or an answer that says «not now»: tried again by itself. */
const transient = (e: unknown): boolean => e instanceof SyncError && (lineFault(e) || e.status === 409 || e.status === 429);
/** No answer at all: whether it went is not known (a file still going up in parts — it did not). */
const unknownEnd = (o: Outgoing, e: unknown): boolean => o.asked !== false && lineFault(e) && (e as SyncError).status !== 503;

/** The texts waiting for the network, kept on this device (only the words one typed, nothing of WhatsApp's). */
function keepQueue() {
  const texts = [...outgoing.values()].filter((o) => o.kind === 'text' && o.queue && !o.failed).map((o) => ({ id: o.id, chat: o.chat, t: o.t, text: o.text, quote: o.quote, mentions: o.mentions, shown: o.shown, ments: o.ments }));
  try {
    if (texts.length) globalThis.localStorage?.setItem(QUEUE_KEY, JSON.stringify(texts.slice(-60)));
    else globalThis.localStorage?.removeItem(QUEUE_KEY);
  } catch {
    // kept while the app is open
  }
}

function pendingOf(o: Outgoing, quote?: WaMessage): WaMessage {
  const type = o.kind === 'text' ? 'chat' : o.kind === 'voice' ? 'ptt' : (() => {
    const kind = o.doc ? 'doc' : sendKind({ type: o.blob?.type ?? '', name: o.name ?? '' });
    return kind === 'photo' ? 'image' : kind === 'video' ? 'video' : kind === 'audio' ? 'audio' : 'document';
  })();
  return {
    id: o.id,
    chat: o.chat,
    t: o.t,
    me: true,
    type,
    text: o.kind === 'voice' ? '' : (o.shown ?? o.text),
    ...(o.ments?.length ? { ments: o.ments } : {}),
    ack: 0,
    pending: true,
    local: o.local,
    ...(o.blob ? { file: { mime: o.blob.type, name: o.name, size: o.blob.size, here: true, ...(o.seconds ? { sec: Math.max(1, Math.round(o.seconds)) } : {}) } } : {}),
    ...(quote ? { quote: { id: quote.id, type: quote.type, text: quote.text, me: quote.me, thumb: quote.file?.thumb } } : {}),
  };
}

/** Nothing of a file moved for so long — the line is dead: given up, and gone on with from where it stopped. */
const STALL_MS = 40_000;
/** All of it went up, WhatsApp is sending it: how long an answer is waited for in one request. */
const ANSWER_MS = 300_000;

/**
 * Bytes up to the server, told how many went. No limit on the whole (v1.141.1): a slow line is let go on while it moves, one that
 * stands still is given up (`STALL_MS`).
 */
function post<T>(o: Outgoing, path: string, body: Blob, answerMs: number, progress: (loaded: number) => void): Promise<T> {
  const cfg = syncConfig();
  if (!cfg) return Promise.reject(new SyncError(0, 'no server'));
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    const x = new XMLHttpRequest();
    const watch = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        reject(lostEnd('timeout'));
        x.abort();
      }, ms);
    };
    // at this computer's server straight, or the one address through the tunnel (v1.89, sync/route.ts)
    const to = addressed(serverBase(cfg), path, { Authorization: `Bearer ${cfg.token}`, 'Content-Type': body.type || 'application/octet-stream' });
    x.open('POST', to.url);
    for (const [k, v] of Object.entries(to.headers)) x.setRequestHeader(k, v);
    let loaded = 0;
    let allUp = false;
    // All of it went up and no answer came: a sheet's file (nothing asks again for it) — it may have gone, said so.
    const lostEnd = (why: string) => (allUp && !o.queue && o.asked ? new AppError('wa.err.unsure') : new SyncError(0, why));
    x.upload.onprogress = (e) => {
      if (e.loaded <= loaded) return;
      loaded = e.loaded;
      watch(STALL_MS);
      progress(loaded);
    };
    x.upload.onload = () => {
      allUp = true;
      watch(answerMs);
    };
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) {
        try {
          resolve(JSON.parse(x.responseText) as T);
        } catch {
          reject(new SyncError(502, 'bad answer'));
        }
      } else reject(new SyncError(x.status, x.statusText));
    };
    x.onerror = () => reject(lostEnd('offline'));
    x.onabort = () => reject(new AppError('wa.err.stopped'));
    uploads.set(o.id, () => x.abort());
    watch(STALL_MS);
    x.send(body);
  }).finally(() => {
    clearTimeout(timer);
    uploads.delete(o.id);
  });
}

/** Till when this server is known not to take parts (one before v1.141.1): files go to it whole. */
let wholeTill = 0;

/** A file up to the server — with how much of it went (the bubble's ring), stoppable; then sent. */
async function upload(o: Outgoing, query: Record<string, string>): Promise<{ msg: WaMessage }> {
  const blob = o.blob!;
  if (transport) return transport('file', { method: 'POST', file: blob, query, timeout: 300_000 }) as Promise<{ msg: WaMessage }>;
  let shown = 0;
  const progress = (bytes: number) => {
    const p = Math.min(1, bytes / (blob.size || 1));
    // A step at a time (not every packet): the chat draws one bubble again, not on every few kilobytes.
    if (Math.abs(p - shown) >= 0.04 || (p >= 1 && shown < 1)) {
      shown = p;
      patchMsg(o.chat, o.id, { progress: p });
    }
  };
  const whole = () => {
    o.asked = true;
    return post<{ msg: WaMessage }>(o, `/api/wa/file?${new URLSearchParams(query).toString()}`, blob, ANSWER_MS, progress);
  };
  if ((Date.now() < wholeTill && o.up === undefined) || (o.up === undefined && blob.size <= Math.min(partSize(), PART_WHOLE))) {
    try {
      return await whole();
    } catch (e) {
      if (e instanceof SyncError && e.message === 'timeout') partLost(blob.size);
      throw e;
    }
  }
  return inParts(o, query, progress, whole);
}
/** A file up to this goes in one request with its sending. */
const PART_WHOLE = 1024 * 1024;

/**
 * v1.141.1, the owner: «почему большие файлы не получается отправить по ватсапу, очень долгая загрузка и не идет». The file went
 * in one request of five minutes at most, and a line that broke — or an iPhone that put the app to sleep — began it from nothing.
 * Now: its parts first, each on from where the server's copy ends; then the server is asked to send it and says how it went,
 * asked again while WhatsApp takes it (a tunnel does not wait longer than 100 s). One key — one message, however often asked.
 */
async function inParts(o: Outgoing, query: Record<string, string>, progress: (bytes: number) => void, whole: () => Promise<{ msg: WaMessage }>): Promise<{ msg: WaMessage }> {
  const blob = o.blob!;
  const cfg = syncConfig();
  if (!cfg) throw new SyncError(0, 'no server');
  const wholeNow = () => {
    wholeTill = Date.now() + 10 * 60_000;
    o.up = undefined;
    return whole();
  };
  for (let turn = 0; turn < 3; turn++) {
    if ((o.up ?? 0) < blob.size) {
      o.asked = false;
      progress(o.up ?? 0);
      try {
        await sendParts(
          blob,
          async (part, at) => {
            if (outgoing.get(o.id) !== o) throw new AppError('wa.err.stopped');
            const r = await post<{ have?: number }>(o, `/api/wa/part?${new URLSearchParams({ key: o.id, at: String(at), total: String(blob.size) }).toString()}`, part, STALL_MS, (n) => progress(at + n));
            const have = Number(r.have);
            return { have, moved: have !== at + part.size };
          },
          {
            from: o.up,
            tries: 3,
            have: (at) => {
              o.up = at;
              progress(at);
            },
            wait: (ms) => stoppable(o, ms),
          },
        );
      } catch (e) {
        if (!(e instanceof SyncError && e.status === 404)) throw e;
        return wholeNow();
      }
    }
    // All of it is there: no ring any more, «Отправляется» — WhatsApp has it now, nothing here can stop it.
    o.asked = true;
    patchMsg(o.chat, o.id, { progress: undefined });
    const q = new URLSearchParams({ ...query, total: String(blob.size), mime: blob.type || 'application/octet-stream', ...(o.again ? { again: o.again } : {}) }).toString();
    const till = Date.now() + 40 * 60_000;
    let lost = 0;
    for (;;) {
      let r: { msg?: WaMessage; going?: boolean; have?: number; unsure?: boolean };
      try {
        r = await callJson(cfg, `/api/wa/file?${q}`, { method: 'POST', timeout: 75_000 });
        lost = 0;
      } catch (e) {
        // A server from before it (put back meanwhile) knows nothing of the parts: whole.
        // Asked before with no answer — it may have gone with the other one: only a person sends it again.
        if (e instanceof SyncError && ((e.status === 400 && e.message === 'empty file') || (e.status === 404 && e.message === 'not found'))) {
          if (!o.unsure && !lost) return wholeNow();
          o.up = undefined;
          throw new AppError('wa.err.unsure');
        }
        if (!lineFault(e)) throw e;
        // The answer did not come: asked again under the same key — it is one message. A sheet's file is not asked about for ever:
        // it is said that it may have gone (sent anew from the sheet, it would be a second one).
        if (++lost > 4) throw o.queue ? e : new AppError('wa.err.unsure');
        await stoppable(o, 1500 * lost);
        continue;
      }
      if (r.msg) return { msg: r.msg };
      if (r.unsure) {
        o.lostIn = true;
        throw new AppError('wa.err.unsure');
      }
      if (r.going) {
        if (Date.now() > till) throw new SyncError(504, 'no answer');
        // (the server holds its answer; one that does not is not asked without a pause)
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      // The server has not all of it (its copy was lost): on from what it has.
      o.up = Number(r.have) || 0;
      break;
    }
  }
  throw new SyncError(504, 'no answer');
}

/** A pause between tries that «×» ends too. */
function stoppable(o: Outgoing, ms: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    uploads.set(o.id, () => {
      clearTimeout(timer);
      reject(new AppError('wa.err.stopped'));
    });
  }).finally(() => uploads.delete(o.id));
}

async function attemptOf(o: Outgoing): Promise<WaMessage> {
  if (o.kind === 'text') {
    const init = { method: 'POST' as const, body: { chat: o.chat, text: o.text, quote: o.quote, key: o.id, mentions: o.mentions?.length ? o.mentions : undefined }, timeout: 80_000 };
    const cfg = syncConfig();
    // (one road only — a phone's — is not asked twice: the second ask could come after a first that failed half-way, and send anew)
    if (transport || !cfg || serverBase(cfg) === cfg.url) return (await call<{ msg: WaMessage }>('send', init)).msg;
    // v1.169 (№13): no answer in a few seconds — asked by the other road too, under the same key (one message: whatsapp/once.mjs)
    const r = await hedged((again, stop) => callJson<{ msg: WaMessage }>(cfg, '/api/wa/send', { ...init, body: { ...init.body, ...(again ? { again: true } : {}) }, far: again, stop }), { stuck: nearLost, absent: (e) => e instanceof SyncError && e.message === 'offline' });
    return r.msg;
  }
  const query: Record<string, string> = { chat: o.chat, name: o.name || 'file', key: o.id };
  if (o.kind === 'voice') query.voice = '1';
  else {
    if (o.text) query.caption = o.text;
    if (o.doc || sendKind({ type: o.blob?.type ?? '', name: o.name ?? '' }) === 'doc') query.doc = '1';
  }
  if (o.quote) query.quote = o.quote;
  const r = await upload(o, query);
  return o.kind === 'voice' && r.msg.file && o.seconds ? { ...r.msg, file: { ...r.msg.file, sec: r.msg.file.sec || Math.max(1, Math.round(o.seconds)) } } : r.msg;
}

/** One try of a send; its end decides: sent, waiting for the network, or not sent (with why). */
async function run(id: string): Promise<void> {
  const o = outgoing.get(id);
  if (!o || o.running) return;
  o.running = true;
  o.queued = false;
  o.failed = false;
  o.tries++;
  patchMsg(o.chat, id, { pending: true, failed: false, queued: false, checking: !!o.unsure, err: undefined, progress: o.kind === 'text' || (o.blob && o.up === o.blob.size) ? undefined : (o.up ?? 0) / (o.blob?.size || 1) });
  keepQueue();
  try {
    if (!waReady()) throw new SyncError(409, 'not ready');
    const msg = await attemptOf(o);
    if (outgoing.get(id) !== o) return;
    outgoing.delete(id);
    keepQueue();
    // (v1.107: a server from before it answers with «@» digits — the names are known here.)
    settle(o.chat, id, o.ments?.length && !msg.ments ? nameMentions(msg, o.ments) : msg, o.local);
    o.settle?.resolve(msg);
  } catch (e) {
    o.running = false;
    // Taken out of the chat meanwhile («Удалить»): nothing more to say.
    if (outgoing.get(id) !== o) return;
    if (o.queue && transient(e)) {
      o.queued = true;
      o.unsure = o.unsure || unknownEnd(o, e);
      patchMsg(o.chat, id, { pending: true, queued: true, checking: false, progress: undefined });
      keepQueue();
      later(o.tries < 3 ? 3000 : 10_000);
      return;
    }
    const err = failure(e);
    o.failed = true;
    shownInChat.add(err);
    o.unsure = o.unsure || unknownEnd(o, e);
    patchMsg(o.chat, id, { pending: true, failed: true, queued: false, checking: false, progress: undefined, err: err instanceof AppError ? err.code : 'wa.err.failed' });
    keepQueue();
    o.settle?.reject(err);
    o.settle = undefined;
  }
}

/** Failures said by their message in the chat (the screen does not say them again). */
const shownInChat = new WeakSet<object>();
export const inChat = (e: unknown): boolean => typeof e === 'object' && !!e && shownInChat.has(e);

let flushTimer: ReturnType<typeof setTimeout> | undefined;
/** Nothing being sent (a played server begins afresh). */
function forgetSends() {
  for (const stop of uploads.values()) stop();
  outgoing.clear();
  uploads.clear();
  clearTimeout(flushTimer);
  flushTimer = undefined;
}
function later(ms: number) {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    void flushWa();
  }, ms);
}
/** The chats whose waiting messages are going now. */
const flushing = new Set<string>();
/**
 * What waits for the network, sent — in the order it was written, each chat's own after one another (v0.84). Asked when
 * the network or the app comes back, when WhatsApp is ready again, and every few seconds while something waits. One chat does not
 * wait for another (v1.141.1): a big file on a slow line goes for minutes, and the words to other people go meanwhile.
 */
export async function flushWa(): Promise<void> {
  const free = () => [...outgoing.values()].filter((o) => o.queued && !o.running && !flushing.has(o.chat)).sort((a, b) => a.t - b.t);
  if (!free().length) return;
  if (!waReady()) await refreshWa();
  if (!waReady()) return later(10_000);
  const chats = new Map<string, Outgoing[]>();
  for (const o of free()) chats.set(o.chat, [...(chats.get(o.chat) ?? []), o]);
  await Promise.all(
    [...chats].map(async ([chat, waiting]) => {
      flushing.add(chat);
      try {
        for (const o of waiting) {
          if (outgoing.get(o.id) !== o || !o.queued) continue;
          await run(o.id);
          // Still no network: the rest wait with it (a later one does not overtake).
          if (outgoing.get(o.id)?.queued) break;
        }
      } finally {
        flushing.delete(chat);
      }
      if ([...outgoing.values()].some((o) => o.queued)) later(10_000);
    }),
  );
}

/** A send begun: in the chat at once, then as WhatsApp has it. */
function begin(o: Omit<Outgoing, 'tries' | 't' | 'id'> & { id?: string; t?: number }, quote?: WaMessage, after?: Promise<unknown>): Promise<WaMessage> {
  const out: Outgoing = { ...o, id: o.id ?? `p:${uid()}`, t: o.t ?? Date.now(), tries: 0, quote: quote?.id ?? o.quote };
  outgoing.set(out.id, out);
  putPending(out.chat, pendingOf(out, quote));
  const done = new Promise<WaMessage>((resolve, reject) => (out.settle = { resolve, reject }));
  if (after) void after.catch(() => undefined).then(() => run(out.id));
  else void run(out.id);
  return done;
}

/**
 * A text to the chat: shown at once as on its way, then as WhatsApp has it — or as not sent (thrown too). `queue` (the
 * chat's own field): no network — it waits and goes by itself; thrown only when it cannot go at all.
 */
export async function sendWaText(chat: string, text: string, quote?: WaMessage, opts: { queue?: boolean; /** The people «@» may name (v1.107). */ people?: readonly WaMent[] } = {}): Promise<WaMessage> {
  const words = text.trim();
  if (!words) throw new AppError('wa.err.empty');
  if (!opts.queue && !waReady()) throw new AppError('wa.err.notReady');
  const wire = wireMentions(words, opts.people ?? []);
  return begin({ chat, kind: 'text', text: wire.text, queue: !!opts.queue, ...(wire.ids.length ? { mentions: wire.ids, shown: words, ments: wire.ments } : {}) }, quote);
}

/* ---------- One message, by a click (v1.58.2, the WhatsApp audit П3, П4, В3, В6) ---------- */

/** The six quick reactions, as WhatsApp Web offers them. */
export const QUICK_REACTS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** Set the same of a message here at once (the server's word comes a moment later and agrees). */
function patchMessage(m: Pick<WaMessage, 'id' | 'chat'>, patch: (x: WaMessage) => WaMessage | null) {
  const list = store.messages[m.chat];
  if (!list) return;
  const next = list.flatMap((x) => (x.id === m.id ? (patch(x) ?? []) : [x]));
  set({ messages: { ...store.messages, [m.chat]: next } });
}

/** A reaction of ours put under a message, another of ours taken back (WhatsApp keeps one per person); '' — taken back. */
export async function reactWa(m: Pick<WaMessage, 'id' | 'chat' | 'reacts'>, emoji: string): Promise<void> {
  if (!waReady()) throw new AppError('wa.err.notReady');
  const was = (m.reacts ?? []).find((r) => r.mine)?.e ?? '';
  const put = was === emoji ? '' : emoji;
  patchMessage(m, (x) => {
    let list = (x.reacts ?? []).map((r) => (r.mine ? { ...r, n: r.n - 1, mine: false } : r)).filter((r) => r.n > 0);
    if (put) {
      const same = list.find((r) => r.e === put);
      list = same ? list.map((r) => (r.e === put ? { ...r, n: r.n + 1, mine: true } : r)) : [...list, { e: put, n: 1, mine: true }];
    }
    return { ...x, reacts: list };
  });
  try {
    await call('react', { method: 'POST', body: { id: m.id, emoji: put }, timeout: 40_000 });
  } catch (e) {
    patchMessage(m, (x) => ({ ...x, reacts: m.reacts }));
    throw failure(e);
  }
}

/** Can our message still be edited (WhatsApp: 15 minutes, text only)? */
export const canEditWa = (m: WaMessage, now = Date.now()): boolean => m.me && !m.pending && !m.failed && m.type === 'chat' && now - m.t < 15 * 60_000 - 20_000;

/** Our text changed (WhatsApp's «Изменить»): the new words at once, «изменено» under them. */
export async function editWa(m: WaMessage, text: string, people: readonly WaMent[] = []): Promise<void> {
  const words = text.trim();
  if (!words) throw new AppError('wa.err.empty');
  if (!waReady()) throw new AppError('wa.err.notReady');
  if (!canEditWa(m)) throw new AppError('wa.edit.late');
  const before = m.text;
  // v1.107: the people named stay named.
  const wire = wireMentions(words, [...(m.ments ?? []), ...people]);
  patchMessage(m, (x) => ({ ...x, text: words, ments: wire.ments.length ? wire.ments : undefined, edited: true }));
  try {
    await call('edit', { method: 'POST', body: { id: m.id, text: wire.text, mentions: wire.ids.length ? wire.ids : undefined }, timeout: 40_000 });
  } catch (e) {
    patchMessage(m, (x) => ({ ...x, text: before, ments: m.ments, edited: m.edited }));
    if (e instanceof SyncError && e.status === 409) throw new AppError('wa.edit.late');
    throw failure(e);
  }
}

/** «Удалить у себя»: gone from this account's chats; the other side keeps it. */
export async function deleteWaForMe(m: WaMessage): Promise<void> {
  if (!waReady()) throw new AppError('wa.err.notReady');
  await call('delete-me', { method: 'POST', body: { id: m.id }, timeout: 40_000 }).catch((e) => {
    throw failure(e);
  });
  patchMessage(m, () => null);
}

/** A group's people for «@» (v1.58.2, В6), asked once per chat while the app is open. */
export type WaPerson = WaMent;
const groupFolk = new Map<string, Promise<WaPerson[]>>();
export function groupPeople(chat: string): Promise<WaPerson[]> {
  if (!chat.endsWith('@g.us') || !waReady()) return Promise.resolve([]);
  let got = groupFolk.get(chat);
  if (!got) {
    got = call<{ people?: WaPerson[] }>('participants', { query: { chat }, timeout: 20_000 })
      // (the name as it stands after «@»: one line, no marks of WhatsApp's own — as the server writes it, rows.mjs `mentionName`)
      .then((r) => (r?.people ?? []).filter((p) => p && p.id).map((p) => ({ ...p, name: (p.name ?? '').replace(/[*_~`<>@\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40).trim() })))
      .catch(() => {
        groupFolk.delete(chat);
        return [];
      });
    groupFolk.set(chat, got);
  }
  return got;
}

/**
 * Who reacted to a message (v1.93, the owner: «нажатие на существующую реакцию открывает список пользователей, поставивших её —
 * как в WhatsApp»): read from WhatsApp Web when asked, nothing kept. A server from before v1.93 answers 404 — the chips' own
 * numbers then (`fallback`).
 */
export interface WaReactor {
  id: string;
  name: string;
  phone: string;
  e: string;
  /** ms; 0 — not said */
  t: number;
  me: boolean;
}
export async function waReactors(m: Pick<WaMessage, 'id' | 'reacts'>): Promise<WaReactor[]> {
  if (!waReady()) throw new AppError('wa.err.notReady');
  try {
    const r = await call<{ people?: WaReactor[] }>('reactors', { query: { id: m.id }, timeout: 20_000 });
    return (r?.people ?? []).filter((p) => p && p.e).sort((a, b) => Number(b.me) - Number(a.me) || b.t - a.t);
  } catch (e) {
    if (e instanceof SyncError && e.status === 404) return [];
    throw failure(e);
  }
}

/** The manager's frequent phrases by the PC's four folders (v1.93, server/src/myPhrases.mjs): the chats named, newest first. */
export const askPhrases = (folders: Record<string, string[]>, fresh = false): Promise<{ folders?: Record<string, unknown[]> }> => call('phrases', { method: 'POST', body: { folders, fresh }, timeout: 150_000 });

/** A place (v1.93: the garage's place from «/»): WhatsApp's own location message with its pin, sent once under its key. */
export interface WaPlace {
  lat: number;
  lng: number;
  name?: string;
  address?: string;
  url?: string;
}
export async function sendWaPlace(chat: string, place: WaPlace): Promise<void> {
  if (!waReady()) throw new AppError('wa.err.notReady');
  let r: { msg?: WaMessage | null };
  try {
    r = await call<{ msg?: WaMessage | null }>('place', { method: 'POST', body: { chat, ...place, key: `p:${uid()}` }, timeout: 75_000 });
  } catch (e) {
    throw failure(e);
  }
  if (r?.msg) waSaid({ t: 'msg', msg: r.msg, chat: null });
}

/** A message that did not go, sent again — the same one, under the same key: if it went after all, it is not sent twice. */
export function retryWa(chat: string, id: string): Promise<WaMessage> | undefined {
  const o = outgoing.get(id);
  if (!o || o.chat !== chat || o.running) return undefined;
  o.queued = false;
  if (o.lostIn) {
    o.lostIn = false;
    o.again = uid();
  }
  const done = new Promise<WaMessage>((resolve, reject) => (o.settle = { resolve, reject }));
  void run(id);
  return done;
}
/** Can it be sent again from here (its words or its file are still here)? */
export const canRetryWa = (id: string): boolean => outgoing.has(id);

/** A file going up stopped: it stays in the chat, not sent — «Повторить» or «Удалить». */
export function stopWaUpload(id: string) {
  uploads.get(id)?.();
}

/**
 * A message that did not go (or waits): taken out of the chat. One still going up is stopped; one whose answer never came
 * may have gone — WhatsApp has it then, and the chat shows it when read again.
 */
export function dropFailed(chat: string, id: string) {
  outgoing.delete(id);
  uploads.get(id)?.();
  keepQueue();
  const list = store.messages[chat];
  if (list?.some((m) => m.id === id && (m.failed || m.pending))) set({ messages: { ...store.messages, [chat]: list.filter((m) => m.id !== id) } });
}

/**
 * A message forwarded to another chat (v0.80.3, the owner: «пересылка в каждом сообщении; если это клиент — короткое
 * примечание, от какого клиента»): WhatsApp's own forwarding (the file goes with it); `note` — a line sent just before it.
 * True — gone; false — standing in that chat, still on its way (a weak network, a large file).
 */
export async function forwardWa(message: Pick<WaMessage, 'id'>, to: string, note?: string): Promise<boolean> {
  if (!waReady()) throw new AppError('wa.err.notReady');
  if (note?.trim()) await sendWaText(to, note);
  const asked = Date.now();
  try {
    const r = await call<{ late?: boolean } | undefined>('forward', { method: 'POST', body: { id: message.id, to }, timeout: 90_000 });
    return !r?.late;
  } catch (e) {
    // (what became of it is not known — no answer in time, the connection lost while it went: «Не отправлено» would have it forwarded again,
    // and it might be there twice; no connection from the start — nothing went)
    if (e instanceof SyncError && (e.status === 504 || e.status === 524 || (e.status === 0 && Date.now() - asked > 3000))) throw new AppError('wa.err.unsure');
    throw failure(e);
  }
}

/**
 * A message of ours taken back for everyone (v0.83, the owner: «удалять у всех сообщения»): WhatsApp's «Удалить у всех»,
 * through the garage's server; in the chat it becomes «Сообщение удалено» at once (the server's stream says the same a
 * moment later). Too late for WhatsApp — said so, nothing deleted.
 */
export async function deleteWaForAll(message: Pick<WaMessage, 'id' | 'chat'>): Promise<void> {
  if (!waReady()) throw new AppError('wa.err.notReady');
  let r: { msg?: WaMessage | null };
  try {
    r = await call<{ msg?: WaMessage | null }>('delete', { method: 'POST', body: { id: message.id }, timeout: 60_000 });
  } catch (e) {
    if (e instanceof SyncError && e.status === 409) throw new AppError('wa.delAll.late');
    throw failure(e);
  }
  if (r.msg) waSaid({ t: 'msg', msg: r.msg, chat: null, was: true });
}

/**
 * A voice message (v0.81, the user's brief: «удержание микрофона начинает запись, отпускание отправляет голосовое в текущий
 * чат… сразу показывать голосовое в переписке со статусом отправки; при сбое — ошибка и повтор»): in the chat at once as
 * on its way (playable from here), sent as WhatsApp's own voice message — the bridge makes it Opus in Ogg, as WhatsApp
 * records them (server/whatsapp/voice.mjs). v0.84: no network — it waits and goes by itself; not sent — «Повторить» sends
 * the same recording under the same key.
 */
export async function sendWaVoice(chat: string, blob: Blob, seconds: number, quote?: WaMessage): Promise<WaMessage> {
  if (blob.size > MAX_FILE_BYTES) throw new AppError('wa.err.tooBig');
  const ext = /mp4|aac|m4a/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm';
  const local = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : undefined;
  return begin({ chat, kind: 'voice', text: '', blob, name: `voice.${ext}`, seconds, local, queue: true }, quote);
}

/**
 * A file to the chat (a photo, a video, a PDF…), with its caption. `doc`: as a document even if it is a picture. `queue`
 * (the chat's own «＋» and camera, v0.84): no network — it waits; a ring shows how much of it went up.
 */
export async function sendWaFile(chat: string, file: Blob, opts: { name: string; caption?: string; doc?: boolean; quote?: WaMessage; queue?: boolean; /** Sent once this has ended (the files picked together go in their order). */ after?: Promise<unknown> } = { name: 'file' }): Promise<WaMessage> {
  if (!opts.queue && !waReady()) throw new AppError('wa.err.notReady');
  if (file.size > MAX_FILE_BYTES) throw new AppError('wa.err.tooBig');
  const kind = opts.doc ? 'doc' : sendKind({ type: file.type, name: opts.name });
  const local = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && (kind === 'photo' || kind === 'video') ? URL.createObjectURL(file) : undefined;
  return begin({ chat, kind: 'file', text: opts.caption?.trim() ?? '', blob: file, name: opts.name, doc: opts.doc, local, queue: !!opts.queue }, opts.quote, opts.after);
}

/* ---------- What is typed and not sent yet (v0.84) ---------- */

/**
 * A chat's draft — the same in «WhatsApp» and on a job's tab (one chat, one draft), back after the app is opened again
 * (only the words one typed are kept on this device). The message being answered stays with its chat while the app is
 * open: another job opened meanwhile does not take it.
 */
const DRAFTS_KEY = 'mygarage.wa.drafts';
let draftsCache: Record<string, string> | undefined;
function draftsAll(): Record<string, string> {
  if (!draftsCache) {
    try {
      draftsCache = JSON.parse(globalThis.localStorage?.getItem(DRAFTS_KEY) ?? '{}') as Record<string, string>;
    } catch {
      draftsCache = {};
    }
  }
  return draftsCache;
}
let draftsSave: ReturnType<typeof setTimeout> | undefined;
/**
 * The greeting the app put into a chat's empty field (v1.108, the owner's note №116) — no draft: nobody typed it, no list says «Черновик».
 * It gives way to the next job's, goes with the chat left as it was, and is the person's own words once they touch it.
 */
const greetings = new Map<string, string>();
export const waDraft = (chat: string): string => draftsAll()[chat] ?? greetings.get(chat) ?? '';
/** Every chat's draft (a PC's list, v1.57.1 — «Черновик: …» in the chat's row). */
export const waDrafts = (): Readonly<Record<string, string>> => draftsAll();
export function setWaDraft(chat: string, text: string) {
  greetings.delete(chat);
  const all = draftsAll();
  if ((all[chat] ?? '') === text) return;
  if (text) all[chat] = text;
  else delete all[chat];
  clearTimeout(draftsSave);
  draftsSave = setTimeout(() => {
    try {
      const keys = Object.keys(all);
      // The newest 80 chats' drafts: nobody keeps more open at once.
      for (const k of keys.slice(0, Math.max(0, keys.length - 80))) delete all[k];
      if (Object.keys(all).length) globalThis.localStorage?.setItem(DRAFTS_KEY, JSON.stringify(all));
      else globalThis.localStorage?.removeItem(DRAFTS_KEY);
    } catch {
      // kept while the app is open
    }
  }, 300);
}
const replies = new Map<string, WaMessage>();
export const waReplyOf = (chat: string): WaMessage | null => replies.get(chat) ?? null;
export function setWaReply(chat: string, m: WaMessage | null) {
  if (m) replies.set(chat, m);
  else replies.delete(chat);
}

/** A recording that was stopped before it was sent (a call, the app put away, another chat opened): its chat keeps it. */
export interface VoiceDraft {
  blob: Blob;
  seconds: number;
  url: string;
  /** Why it stopped: by hand (locked, «■»), or by something else. */
  how: 'stopped' | 'interrupted';
}
export const waVoiceDraft = (chat: string, s: WaStore = store): VoiceDraft | undefined => s.voices[chat];
export function setWaVoiceDraft(chat: string, v: VoiceDraft | null) {
  const had = store.voices[chat];
  if (had && had !== v) URL.revokeObjectURL?.(had.url);
  const next = { ...store.voices };
  if (v) next[chat] = v;
  else delete next[chat];
  set({ voices: next });
}

/** The texts left waiting when the app was closed: back in their chats, on their way again. */
function restoreQueue() {
  let texts: { id: string; chat: string; t: number; text: string; quote?: string; mentions?: string[]; shown?: string; ments?: WaMent[] }[] = [];
  try {
    texts = JSON.parse(globalThis.localStorage?.getItem(QUEUE_KEY) ?? '[]');
  } catch {
    return;
  }
  for (const x of texts) {
    if (!x?.id || !x.chat || !x.text || outgoing.has(x.id)) continue;
    const o: Outgoing = { id: x.id, chat: x.chat, t: x.t, kind: 'text', text: x.text, quote: x.quote, mentions: Array.isArray(x.mentions) ? x.mentions : undefined, shown: x.shown, ments: Array.isArray(x.ments) ? x.ments : undefined, queue: true, queued: true, unsure: true, tries: 1 };
    outgoing.set(o.id, o);
    putPending(o.chat, { ...pendingOf(o), queued: true });
  }
  if (outgoing.size) later(2000);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flushWa());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void flushWa());
  restoreQueue();
}

/** Is this number on WhatsApp — and its chat (the one already in the list, if there is one). */
export async function numberOnWa(phone: string): Promise<{ ok: boolean; chat: string }> {
  const chat = chatIdOf(phone);
  if (!chat) return { ok: false, chat: '' };
  const digits = chat.split('@')[0];
  const known = store.chats.find((c) => !c.group && c.phone === digits);
  if (known) return { ok: true, chat: known.id };
  try {
    const r = await call<{ ok: boolean; chat: string }>('number', { query: { phone: digits }, timeout: 40_000 });
    return { ok: !!r.ok, chat: r.chat || chat };
  } catch (e) {
    throw failure(e);
  }
}

/** We wrote in this chat today (Dubai): they are greeted already (v1.108, the greeting of a job's chat). */
export function wroteToday(chat: string, s: WaStore = store, now: Date = new Date()): boolean {
  const today = dubaiDate(now);
  const ours = (m: { me: boolean; t: number } | null | undefined) => !!m?.me && dubaiDate(new Date(m.t)) === today;
  return ours(s.chats.find((c) => c.id === chat)?.last) || (s.messages[chat] ?? []).some(ours);
}

/**
 * The greeting put into a chat's field as it is opened from a job (v1.108, note №116): only where the person typed nothing and we did not
 * write today. They wrote today and what came before it is not read yet — decided once it is: a greeting in the middle of a talk is
 * none. The field on the screen already is told (`mg-wa-greet`; `was` — the greeting that gives way).
 */
export async function greetChat(chat: string, words: string): Promise<void> {
  const typed = () => !!draftsAll()[chat]?.trim();
  const put = (text?: string) => {
    const was = greetings.get(chat);
    if (was === text) return;
    if (text) greetings.set(chat, text);
    else greetings.delete(chat);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('mg-wa-greet', { detail: { chat, was: was ?? '' } }));
  };
  if (typed()) return;
  if (wroteToday(chat)) return put();
  const last = store.chats.find((c) => c.id === chat)?.last;
  if (last && dubaiDate(new Date(last.t)) === dubaiDate() && !metaOf(chat).at) {
    put();
    await loadMessages(chat);
    if (!metaOf(chat).at || typed() || wroteToday(chat)) return;
  }
  put(words);
}

/** The chat of a number among those read (no question to the server): a customer's chat from a job, at once. */
export function chatOfPhone(phone: string | undefined, s: WaStore = store): WaChat | undefined {
  const digits = chatIdOf(phone).split('@')[0];
  return digits ? s.chats.find((c) => !c.group && c.phone === digits) : undefined;
}

/** Numbers already asked about (v0.80): their chat, or null — not on WhatsApp; asked once while the app is open. */
const numberChats = new Map<string, string | null>();
/**
 * A number's chat (a job's customer, a card of the board): among the chats read, else asked of the server once — the
 * next time it is there at once. Null: the number has no WhatsApp. A server away throws (nothing is remembered then).
 */
export async function chatOfNumber(phone: string | undefined): Promise<string | null> {
  const listed = chatOfPhone(phone);
  if (listed) return listed.id;
  const digits = chatIdOf(phone).split('@')[0];
  if (!digits) return null;
  const kept = numberChats.get(digits);
  if (kept !== undefined) return kept;
  const r = await numberOnWa(digits);
  numberChats.set(digits, r.ok ? r.chat : null);
  return r.ok ? r.chat : null;
}

/* ---------- Files ---------- */

function fileAddress(kind: 'media' | 'avatar', id: string): string | undefined {
  if (transportSrc) return transportSrc(kind, id);
  const cfg = syncConfig();
  if (!cfg?.mediaKey) return undefined;
  return `${filesBase(cfg)}/api/wa/${kind}?id=${encodeURIComponent(id)}&d=${encodeURIComponent(cfg.deviceId)}&k=${encodeURIComponent(cfg.mediaKey)}`;
}
/** A message's file, as an address a picture, a video or a sound element loads by itself (in parts: a video plays as it comes). */
export const waFileSrc = (messageId: string): string | undefined => (messageId.startsWith('p:') ? undefined : fileAddress('media', messageId));
/** A chat's picture — none said until the server is asked (the element falls back to initials). */
export const waAvatarSrc = (chatId: string): string | undefined => fileAddress('avatar', chatId);

/** A message's file itself (to share, to save) — of a type from the list (domain/fileKind.ts), never just what its sender called it. */
export async function waFileBlob(m: WaMessage): Promise<File | undefined> {
  const src = m.local ?? waFileSrc(m.id);
  if (!src) return undefined;
  const res = await fetch(src);
  if (!res.ok) return undefined;
  const blob = await res.blob();
  // (a server of v1.143.5 names no type for what a browser could run: then the message's own word, by the same list)
  const type = safeType(blob.type) === UNKNOWN_TYPE ? safeType(m.file?.mime) : safeType(blob.type);
  const ext = type === UNKNOWN_TYPE ? 'bin' : type.split('/')[1].replace('jpeg', 'jpg').split(';')[0];
  return new File([blob], m.file?.name || `whatsapp-${new Date(m.t).toISOString().slice(0, 10)}.${ext}`, { type });
}

/* ---------- The garage's people ---------- */

let people: Promise<Map<string, Who>> | undefined;
/**
 * The garage's customers, suppliers, mechanics and drivers by their numbers — whose chat a chat is. (Nothing `given` — not in a live
 * query: the suppliers and the customers are as they were read since they last changed. The same with `loadChatRoles`.)
 */
export async function loadPeople(given?: { suppliers?: Supplier[]; customers?: Customer[] }): Promise<Map<string, Who>> {
  const [customers, suppliers, employees, drivers] = await Promise.all([given?.customers ?? wholeTable(db.customers), given?.suppliers ?? wholeTable(db.suppliers), db.employees.toArray(), db.drivers.toArray()]);
  const list: Person[] = [
    ...customers.filter((c) => !c.archivedAt).map((c): Person => ({ kind: 'customer', id: c.id, name: ((c.type === 'company' && c.companyName) || c.name || '').trim(), phones: [c.whatsapp, c.phone] })),
    // v1.08: its WhatsApp number too (found working, or set by hand) — its chat is the supplier's
    ...suppliers.map((s): Person => ({ kind: 'supplier', id: s.id, name: s.name, phones: [s.phone, s.whatsapp] })),
    ...employees.filter((e) => e.active).map((e): Person => ({ kind: 'employee', id: e.id, name: e.name, phones: [e.phone] })),
    ...drivers.filter((d) => !d.archivedAt).map((d): Person => ({ kind: 'driver', id: d.id, name: d.name, phones: [d.phone] })),
  ];
  return peopleIndex(list);
}
/**
 * What the garage knows of each chat's person, as words a search finds (v1.93): by number (a customer's, a supplier's, an employee's,
 * a driver's) and by chat (a company's own group) — company, TRN, cars (make, model, plate, VIN), a supplier's makes.
 */
export async function loadSearchWords(): Promise<Map<string, string>> {
  const [customers, vehicles, suppliers] = await Promise.all([wholeTable(db.customers), wholeTable(db.vehicles), wholeTable(db.suppliers)]);
  const carsOf = new Map<string, typeof vehicles>();
  for (const v of vehicles) {
    if (!v.customerId) continue;
    const list = carsOf.get(v.customerId) ?? [];
    list.push(v);
    carsOf.set(v.customerId, list);
  }
  const out = new Map<string, string>();
  const put = (key: string, words: string) => {
    if (!key || !words) return;
    out.set(key, `${out.get(key) ?? ''} ${words}`.trim());
  };
  for (const c of customers) {
    if (c.archivedAt) continue;
    const words = searchWordsOf(c, carsOf.get(c.id) ?? []);
    for (const ph of new Set([waDigits(c.whatsapp), waDigits(c.phone)])) put(ph, words);
    if (c.waGroup?.chat) put(c.waGroup.chat, words);
  }
  for (const s of suppliers) {
    const words = searchWordsOf({ name: s.name, nameAr: s.nameAr, makes: s.makes });
    for (const ph of new Set([waDigits(s.phone), waDigits(s.whatsapp)])) put(ph, words);
  }
  return out;
}

/**
 * What makes a chat the garage's (v0.81, «Только гараж»): the statuses given by hand, and the groups the garage writes to
 * by itself — the work group, the boss, the wash, the customers' own groups.
 */
export async function loadChatRoles(given?: { facts?: ChatFact[]; customers?: Customer[] }): Promise<ChatRoles> {
  const [settings, customers, facts] = await Promise.all([getSettings(), given?.customers ?? wholeTable(db.customers), given?.facts ?? wholeTable(db.chatFacts)]);
  const auto = waAutoOf(settings.waAuto);
  const groups = new Set([auto.work.to?.chat, auto.boss.to?.chat, auto.wash.to?.chat, ...customers.map((c) => c.waGroup?.chat)].filter((x): x is string => !!x));
  // The AI's word (services/chatStudy.ts) — only to the question of v0.91.2: the earlier ones (v0.86 with the settings, v0.91
  // with the chat) gave chats that are nothing to the garage a status, and are asked again. «Не относится к гаражу» by hand — none.
  const ai: NonNullable<ChatRoles['ai']> = {};
  const off = new Set<string>();
  for (const f of facts) {
    if (f.noRole) {
      ai[f.id] = 'other';
      off.add(f.id);
    } else if (f.aiRole && (f.aiV ?? 0) >= AI_ROLES_V) ai[f.id] = f.aiRole;
  }
  // design/calm: the garage's own groups, pinned over the list's two folders in this order.
  const own = [auto.work.to?.chat, auto.boss.to?.chat, auto.wash.to?.chat].filter((x): x is string => !!x);
  return { tags: settings.waChatTags ?? {}, groups, ai, off, own };
}

/**
 * Chats picked in the list given one status (or theirs taken off — null): kept with the garage's settings. v0.91.2: taken off
 * means «nothing to the garage» — the AI's status goes too and the AI is not asked about it again (`ChatFact.noRole`); a
 * status given — that mark goes.
 */
export async function tagChats(ids: string[], tag: WaTag | null): Promise<void> {
  const tags = { ...((await getSettings()).waChatTags ?? {}) };
  for (const id of ids) {
    if (tag) tags[id] = tag;
    else delete tags[id];
  }
  await saveSettings({ waChatTags: tags });
  await db.transaction('rw', db.chatFacts, async () => {
    for (const id of ids) {
      const was = await db.chatFacts.get(id);
      // v1.48 (audit У1): a chat's status the AI gave, put otherwise by hand — counted (the same status — the AI's word confirmed)
      if ((was?.aiRole === 'customer' || was?.aiRole === 'supplier') && tag !== was.aiRole) aiTrust('roles', 'edited');
      if (tag && !was?.noRole) continue;
      const phone = was?.phone || store.chats.find((c) => c.id === id)?.phone || '';
      const { noRole: _no, ...rest } = was ?? { id, phone };
      await db.chatFacts.put({ ...rest, id, phone, ...(tag ? {} : { noRole: true as const }), updatedAt: nowIso() });
    }
  });
}

/** The same, read once and kept (a lookup from a place that only needs a name now and then). */
export function knownPeople(): Promise<Map<string, Who>> {
  people ??= loadPeople();
  return people;
}

/* ---------- On this device ---------- */

export interface WaPrefs {
  /** A document's message goes from the app itself (the server sends it), not by opening WhatsApp. */
  direct: boolean;
  /** A chat opened here is read on WhatsApp too (the blue ticks go to who wrote). */
  seen: boolean;
  /** «Только гараж» (v0.81): the list shows the chats that are something to the garage — on by default. */
  garageOnly: boolean;
}
const PREFS_KEY = 'mygarage.wa';
const DEFAULT_PREFS: WaPrefs = { direct: true, seen: true, garageOnly: true };
let prefsCache: WaPrefs | undefined;
export function waPrefs(): WaPrefs {
  if (!prefsCache) {
    try {
      prefsCache = { ...DEFAULT_PREFS, ...(JSON.parse(globalThis.localStorage?.getItem(PREFS_KEY) ?? '{}') as Partial<WaPrefs>) };
    } catch {
      prefsCache = { ...DEFAULT_PREFS };
    }
  }
  return prefsCache;
}
export function setWaPrefs(patch: Partial<WaPrefs>) {
  prefsCache = { ...waPrefs(), ...patch };
  try {
    globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(prefsCache));
  } catch {
    // kept for this visit
  }
  emit();
}
export function useWaPrefs(): WaPrefs {
  useSyncExternalStore(subscribe, waStore, waStore);
  return waPrefs();
}

/** Messages waiting to be read, for the app's badges: from the chats when they are read, else as the server last said. */
export const waUnread = (s: WaStore = store): number => (!waReady(s) ? 0 : s.chatsAt ? unreadTotal(s.chats) : (s.status?.unread ?? 0));

/* ---------- What the server says ---------- */

/**
 * Whoever wants to hear what WhatsApp says as it says it (v0.79: a supplier's answer read at once, the outbox's
 * progress shown): every event of the stream, after the lists took it.
 */
type WaListener = (ev: WaEvent | OutboxEvent) => void;
const waListeners = new Set<WaListener>();
export function onWaEvent(fn: WaListener): () => void {
  waListeners.add(fn);
  return () => void waListeners.delete(fn);
}

/** What the server's outbox says of an item: queued, sent, failed (v0.79, server/src/waOutbox.mjs). */
export interface OutboxFace {
  key: string;
  /** v1.10: `held` — a queue's step, one of the suppliers before it wrote: the app decides. */
  state: 'queued' | 'sending' | 'sent' | 'failed' | 'dropped' | 'none' | 'held';
  /** v1.10: when it was held (the supplier's message). */
  heard?: number;
  /** v1.10.1: whose message held it (a number's digits, or a chat). */
  heardFrom?: string;
  at?: number;
  /** v0.91.7 (#76): kept until then («Отправить позже»). */
  after?: number;
  /** v1.124: not sent after it. */
  until?: number;
  title?: string;
  chat?: string;
  error?: string;
  tries?: number;
  parts?: number;
  done?: number;
  /** v1.120: an answer the server sent by itself — its messages' ids («Отменить» takes them back). */
  msgs?: string[];
}
export type OutboxEvent = { t: 'outbox'; item: OutboxFace };

/** An event of the stream (`{"wa": …}`): the state, a message, its ticks, a chat's line. */
export function waSaid(value: unknown) {
  waHeard(value);
  const ev = value as WaEvent | OutboxEvent | undefined;
  if (ev && typeof ev === 'object' && 't' in ev)
    for (const fn of waListeners) {
      try {
        fn(ev);
      } catch {
        // a listener's own trouble
      }
    }
}
function waHeard(value: unknown) {
  const ev = value as WaEvent | OutboxEvent | undefined;
  if (!ev || typeof ev !== 'object' || !('t' in ev)) return;
  if (ev.t === 'outbox') {
    const item = ev.item;
    if (item?.key) {
      set({ outbox: { ...store.outbox, [item.key]: item } });
      faceListeners.forEach((f) => f([item]));
    }
    return;
  }
  if (ev.t === 'state') {
    const was = store.status?.phase;
    set({ status: ev.state, old: false, away: false, statusAt: Date.now() });
    if (ev.state.phase === 'ready' && was !== 'ready' && chatsWanted) void loadChats(true);
    if (ev.state.phase !== 'ready' && store.chats.length) set({ chats: [], chatsAt: 0, chatsKept: undefined, messages: {}, meta: {} });
    if (ev.state.phase === 'off' && !ev.state.linked) forgetKeptWa();
    if (ev.state.phase === 'ready' && was !== 'ready') later(300);
    return;
  }
  if (ev.t === 'chats') {
    // The server read its list anew (every ten minutes, and after a new chat): this one follows, if it is in use.
    if (store.chatsAt) void loadChats(true);
    else if (store.status) set({ status: { ...store.status, unread: ev.unread, chats: ev.n } });
    return;
  }
  if (ev.t === 'gap') {
    // The server did not hear WhatsApp for a moment (v0.87): what is on a screen is read again.
    catchUpWa();
    return;
  }
  // The server's fetching of the older messages (v0.91.3): for its listeners only (services/chatStudy.ts, «Настройка»).
  if (ev.t === 'history' || ev.t === 'historyState') return;
  if (!store.chatsAt && ev.t === 'chat' && store.status && typeof ev.unread === 'number') set({ status: { ...store.status, unread: ev.unread } });
  const said: WaEvent = ev.t === 'msg' ? { ...ev, msg: withEarlyAck(ev.msg) } : ev;
  // A new message from the other side (v1.58.2, М2): a PC's sound and notification listen (features/whatsapp/waAlerts.ts).
  if (said.t === 'msg' && !said.was && !said.msg.me) for (const f of incoming) f(said.msg);
  for (const log of reads) log.push(said);
  const had = store.messages;
  const next = applyEvent({ chats: store.chats, messages: had }, said);
  if (next.chats !== store.chats || next.messages !== had) set({ chats: next.chats, messages: next.messages });
  if (said.t === 'msg' && !said.msg.ments && /@\d{5,20}/.test(said.msg.text)) void nameOldMentions(said.msg.chat);
  // A tick for a message not here yet (its send not answered yet): kept for it — also when the chat's line took it
  // (v0.88: the line knew the message, the chat did not yet, and its answer came with ack 0 — the clock stayed).
  if (ev.t === 'ack' && ev.ack > 0 && next.messages === had) keepEarlyAck(ev.id, ev.ack);
}
onServerSaid('wa', waSaid);

const incoming = new Set<(m: WaMessage) => void>();
/** A new message of the other side, as WhatsApp says it (not a change of one, not ours). */
export function onWaIncoming(f: (m: WaMessage) => void): () => void {
  incoming.add(f);
  return () => incoming.delete(f);
}
