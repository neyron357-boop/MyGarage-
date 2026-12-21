import { uid } from '../db/db';
import { AppError } from './errors';
import { queueWa, retryOutbox, takeBackWa } from './waOutbox';
import { onOutboxFaces, waStore } from './whatsapp';

/*
 * A message typed in a chat, sent at a time (v1.104.1, замечание №103: «правая кнопка мыши отправка по времени»): a right click on
 * «Отправить» (a hold on a phone — as «Отправить · N» to suppliers) — the time picked (`SendLaterSheet`); the garage's server keeps
 * it until then (`after`, as «Позже» of «Проверить и отправить», v1.101.1) — the app may be closed by then. The words only: the
 * server sends a message's words alone — a quote and «@» do not go with one sent later.
 *
 * This device remembers what it put off, to show it in its chat over the field until it goes («🕒 22:30 · words · ×»): the server's
 * word on it (`sent`, taken back — `dropped`) takes it off the list. Nothing here goes by itself: the person typed the words and
 * picked the time.
 */

export interface LaterMsg {
  key: string;
  chat: string;
  text: string;
  /** When it goes (ms). */
  at: number;
}

const KEEP = 'mygarage.wa.later';
/** Kept a while after its time — the server fails what waited three days (server/src/waOutbox.mjs). */
const STALE_MS = 3 * 24 * 3600_000;

function read(): LaterMsg[] {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEEP) ?? '[]') as LaterMsg[];
    const now = Date.now();
    return Array.isArray(v) ? v.filter((m) => m && typeof m.key === 'string' && typeof m.chat === 'string' && m.at > now - STALE_MS) : [];
  } catch {
    return [];
  }
}
let list: LaterMsg[] = read();
const subs = new Set<() => void>();
function write(next: LaterMsg[]) {
  list = next;
  try {
    globalThis.localStorage?.setItem(KEEP, JSON.stringify(next));
  } catch {
    // the list stays while the app is open
  }
  subs.forEach((f) => f());
}

/** What this device put off (for `useSyncExternalStore`). */
export const laterMsgs = (): LaterMsg[] => list;
export function onLaterMsgs(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}

// Gone, or taken back (here, on another device, on the queue's page): off the list.
onOutboxFaces((faces) => {
  const done = new Set(faces.filter((f) => f.state === 'sent' || f.state === 'dropped').map((f) => f.key));
  if (list.some((m) => done.has(m.key))) write(list.filter((m) => !done.has(m.key)));
});

/** Whether the garage's server keeps a message for its time (v0.91.7) — one that does not would send it now. */
export const laterCan = (): boolean => !!waStore().status?.later;

/** The words to the chat at `at`: handed to the server now (kept on this device to be handed over when it is not reached). */
export async function sendWaTextAt(chat: string, text: string, at: number): Promise<LaterMsg> {
  if (!laterCan()) throw new AppError('later.oldServer');
  const words = text.trim();
  if (!words) throw new AppError('wa.err.empty');
  const m: LaterMsg = { key: `later:${uid()}`, chat, text: words, at };
  const [r] = await queueWa([{ key: m.key, chat, title: words.slice(0, 120), parts: [{ text: words }], after: at }], { confirmed: true });
  if (!r || r.state === 'none') throw new AppError('wa.err.notReady');
  write([...list.filter((x) => x.key !== m.key), m]);
  return m;
}

/**
 * Taken back before its time: off the server's queue and this list. False — it is going this moment, or the server could not be
 * asked (no connection): then it is not taken back, and stays on the list.
 */
export async function unsendWaTextAt(key: string): Promise<boolean> {
  const left = await takeBackWa([key]);
  if (left.length) return false;
  write(list.filter((m) => m.key !== key));
  return true;
}

/** One that did not go (`failed`): asked to go again now. */
export const retryWaTextAt = (key: string): Promise<void> => retryOutbox(key);
