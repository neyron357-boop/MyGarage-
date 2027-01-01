import { useSyncExternalStore } from 'react';
import { isRemind } from '../domain/waSelf';
import { askToSend } from './waConfirm';
import { SyncError } from './sync/api';
import { dropOutbox, isPendingWa, outboxStatus, type OutItem } from './waOutbox';
import { lightPart } from './waRemakeLight';
import { onOutboxFaces, type OutboxFace } from './whatsapp';

/*
 * «Ушло» — only when it went (v1.18.7, stress audit 30/11, Е2, И3): a job's «отправлено», a supplier «спрошен», lines
 * «заказано», a «Сегодня» thing done were written when the message was handed to the garage's server — and a message the
 * server then could not send («не в WhatsApp», three days unsent) was seen only in «Автоматизация», while the job said «sent».
 * Now what a message means is kept here, on the device that sent it, until the server says of its key «sent» — then it is
 * written (`rememberSent`, `keepSentAsks`, `keepSentBuys`, `keepSentToday`); «failed» or «dropped» — kept as not gone, said in red
 * on its job (`useNotGone`), «Повторить» asks it again (the server queues a failed key anew).
 * Three words, everywhere: «Ждёт проверки» (in «Проверить и отправить»), «Передано» (handed to the server), «Ушло ✓✓».
 */

export interface HeldMark {
  item: Pick<OutItem, 'key' | 'note' | 'ask' | 'buy' | 'today' | 'boss' | 'ownerBuy' | 'ownerCheck' | 'still' | 'told' | 'day' | 'self' | 'title' | 'chat' | 'phone' | 'parts' | 'after' | 'until'>;
  at: number;
  /** When the server took this very copy (its clock, v1.122): what it says of an earlier one under the same key is not of this one. */
  took?: number;
  /** The server could not send it: why. */
  failed?: string;
}

const KEY = 'mygarage.wa.marks';
type Writer = (items: OutItem[]) => Promise<void>;
let writer: Writer | undefined;
let list: HeldMark[] = read();
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());

function read(): HeldMark[] {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]') as HeldMark[];
  } catch {
    return [];
  }
}
function keep() {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(list.slice(-300)));
  } catch {
    // nothing more to do
  }
  tell();
}

// (A supplier's request is kept at hand-over — its failure read by `askedOnJob`, the queue's steps need it at once.)
const means = (it: OutItem) => !!(it.note || it.buy || it.today || it.boss || it.ownerBuy || it.ownerCheck || it.still || it.told || it.day || it.self);

/** What writes the marks of a message gone (services/waAuto.ts gives it — no import cycle). */
export function setMarkWriter(w: Writer) {
  writer = w;
}

/** Handed to the server: what these messages mean waits for «sent». Those the server says are sent already — written now. */
export async function holdMarks(items: OutItem[], states: { key: string; state: string }[] = []): Promise<void> {
  const keep1 = items.filter(means);
  if (!keep1.length) return;
  const at = Date.now();
  const byKey = new Set(keep1.map((i) => i.key));
  list = [...list.filter((m) => !byKey.has(m.item.key)), ...keep1.map((i) => ({ item: { key: i.key, note: i.note, ask: i.ask, buy: i.buy, today: i.today, boss: i.boss, ownerBuy: i.ownerBuy, still: i.still, ...(i.ownerCheck ? { ownerCheck: i.ownerCheck } : {}), ...(i.told ? { told: i.told } : {}), ...(i.day ? { day: i.day } : {}), ...(i.self ? { self: i.self } : {}), title: i.title, chat: i.chat, phone: i.phone, ...(i.after ? { after: i.after } : {}), ...(i.until ? { until: i.until } : {}), parts: i.self ? i.parts.map(lightPart) : i.parts.filter((p) => p.text || p.caption).map((p) => ({ text: p.text, caption: p.caption })) }, at }))];
  keep();
  await settleMarks(states.map((s) => ({ key: s.key, state: s.state as OutboxFace['state'] })));
}

/** Being handed over this moment (v1.122): the server does not know it yet, or speaks of the copy it is put instead of. */
const handing = new Map<string, Promise<void>>();
export function handOver<T>(key: string, fn: () => Promise<T>): Promise<T> {
  let over!: () => void;
  const mine = new Promise<void>((done) => (over = done));
  handing.set(key, mine);
  return fn().finally(() => {
    if (handing.get(key) === mine) handing.delete(key);
    over();
  });
}
/** Once nothing of this key is being handed over: asked meanwhile, the server says «no such message» — and gets it a second later. */
export async function handedOver(key: string): Promise<void> {
  while (handing.has(key)) await handing.get(key);
}
/** The server has it, since then. */
export function markTook(key: string, took: number | undefined) {
  if (!took || !list.some((m) => m.item.key === key)) return;
  list = list.map((m) => (m.item.key === key ? { ...m, took } : m));
  keep();
}
/** Not a word of this copy: said while it was being handed over, or of the one before it. */
const notOfIt = (m: HeldMark, f: Pick<OutboxFace, 'state' | 'at'>) => !!m.item.self && f.state !== 'sent' && (handing.has(m.item.key) || (!!m.took && !!f.at && f.at < m.took));
/** The server has no such message any more — is it so? An answer may be late, of the copy taken off to put this one: asked about this one. */
async function lookFor(m: HeldMark) {
  const { key } = m.item;
  const f = await outboxStatus([key]).then((r) => r.items.find((x) => x.key === key), () => undefined);
  const now = list.find((x) => x.item.key === key);
  if (f && now?.at === m.at && now.took === m.took && !handing.has(key)) await settleMarks([f], true);
}

const same = (a: HeldMark, b: HeldMark) => a.item.key === b.item.key && a.at === b.at;
/** What is written onto a record of the garage: only once the record is read again (`recordsFresh`) — it may take seconds. */
// (v1.124: a customer's reminder that went by itself — told on the job, the car, the customer hours later)
const onRecord = (m: HeldMark) => !!(m.item.note || m.item.boss || m.item.told || m.item.day || (m.item.self && m.item.today));
const writes = { quick: Promise.resolve(), slow: Promise.resolve() };
/**
 * What these mean, written — and only then off the list (v1.122): taken off first, a part just ordered was to be ordered again for as long
 * as the writing waited for the sync, and the app closed meanwhile never wrote it.
 */
function writeGone(gone: HeldMark[], how: keyof typeof writes): Promise<void> {
  if (!gone.length) return Promise.resolve();
  writes[how] = writes[how].then(async () => {
    // (said by the stream and by the asking at once: written once)
    const now = gone.filter((m) => list.some((x) => same(x, m)));
    if (!now.length) return;
    let left: HeldMark[] = [];
    try {
      const w = writer ?? (await import('./waAuto')).writeSentMarks;
      await w(now.map((m) => ({ ...m.item, parts: m.item.parts ?? [] }) as OutItem));
    } catch (e) {
      // a record gone meanwhile — nothing to mark. Not in step with the garage's server yet (v1.122), or one that went by itself (nobody
      // else will say it did: the phone's base lost on return) — kept, asked again.
      left = now.filter((m) => e instanceof SyncError || m.item.self);
    }
    list = list.filter((x) => !now.some((m) => same(x, m)) || left.some((m) => same(x, m)));
    keep();
  });
  return writes[how];
}

let settling = Promise.resolve();
/** What the server says of these keys: sent — written; failed or dropped — kept as not gone. */
export async function settleMarks(faces: (Pick<OutboxFace, 'key' | 'state' | 'error'> & { at?: number })[], sure = false): Promise<void> {
  const gone: HeldMark[] = [];
  settling = settling.then(async () => {
    const by = new Map(faces.map((f) => [f.key, f]));
    const back: { m: HeldMark; why?: string }[] = [];
    const off = new Set<string>();
    let changed = false;
    // (a changed mark is a new one in a new list: the screens compare the list by itself — changed in place, none was drawn again)
    const next = list.map((m): HeldMark => {
      const f = by.get(m.item.key);
      if (!f || notOfIt(m, f)) return m;
      if (f.state === 'sent') gone.push(m);
      else if (m.item.self && !sure && (f.state === 'dropped' || f.state === 'none')) void lookFor(m);
      // v1.122: one that was to go by itself — taken off (its expense was, here or on another device): nothing to say; it could not go —
      // back into «Проверить и отправить», with why: nobody was looking at it.
      // (`held` — stopped by a pause on another device, which could not make it anew)
      else if (m.item.self && (f.state === 'failed' || f.state === 'dropped' || f.state === 'held' || (f.state === 'none' && !isPendingWa(m.item.key)))) {
        off.add(m.item.key);
        if (f.state === 'failed' || f.state === 'held') back.push({ m, why: f.state === 'failed' ? f.error || f.state : undefined });
      } else if ((f.state === 'failed' || f.state === 'dropped') && m.failed !== (f.error || f.state)) {
        changed = true;
        return { ...m, failed: f.error || f.state };
      } else if (f.state === 'none' && !m.failed && !isPendingWa(m.item.key)) {
        // (taken off the queue on another device while this one was not listening: it waited for «sent» for good — v1.111)
        changed = true;
        return { ...m, failed: 'dropped' };
      } else if ((f.state === 'queued' || f.state === 'sending') && m.failed) {
        changed = true;
        return { ...m, failed: undefined };
      }
      return m;
    });
    if (changed) list = next;
    if (off.size) {
      list = list.filter((m) => !off.has(m.item.key));
      changed = true;
      for (const { m, why } of back) {
        // (one place for it: not a red row in the queue with a «Повторить» of its own as well; off it first — «Отправить» puts the same key)
        await dropOutbox(m.item.key).catch(() => undefined);
        // (v1.124: a customer's reminder — back in «Зам», where it is written from; one place for it)
        if (isRemind(m.item.self!)) continue;
        askToSend([{ ...m.item, parts: m.item.parts ?? [], after: undefined, self: undefined }], { auto: true, why });
      }
    }
    if (changed) keep();
  });
  await settling;
  await Promise.all([writeGone(gone.filter((m) => !onRecord(m)), 'quick'), writeGone(gone.filter(onRecord), 'slow')]);
}

/** What waits for the server's «sent», or could not go (v1.110: an expense told to the boss — services/waAuto.ts; v1.111: his answer about a purchase — services/buyOk.ts). */
export const heldMarks = (): readonly HeldMark[] => list;
export function useHeldMarks(): readonly HeldMark[] {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => list,
  );
}

/** The messages of a job (or of «Сегодня» — no job) that did not go: shown in red with why. */
export function notGone(orderId?: string): HeldMark[] {
  return list.filter((m) => m.failed && (!orderId || [m.item.note?.orderId, m.item.ask?.orderId, m.item.buy?.orderId, m.item.boss?.orderId, m.item.ownerBuy?.orderId, m.item.ownerCheck?.orderId, m.item.still?.orderId, m.item.today && 'orderId' in m.item.today ? (m.item.today as { orderId?: string }).orderId : undefined].includes(orderId)));
}
export function useNotGone(orderId?: string): HeldMark[] {
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => list,
  );
  return notGone(orderId);
}
/** Taken off the list (dropped by hand). */
export function forgetMark(key: string) {
  list = list.filter((m) => m.item.key !== key);
  keep();
}
/** Tests: the garage's server says every message waiting went. */
export function allWentNow(): Promise<void> {
  return settleMarks(list.filter((m) => !m.failed).map((m) => ({ key: m.item.key, state: 'sent' as const })));
}
/** Tests. */
export function resetMarks() {
  list = [];
  keep();
}

let started = false;
/** Once: what the server says of an outbox item — read, the stream — settles the marks waiting for it. */
export function startSentMarks() {
  if (started) return;
  started = true;
  onOutboxFaces((faces) => void settleMarks(faces));
  // The stream may have said it while the app was closed: what still waits is asked of the server now and every two minutes.
  const ask = () => {
    const keys = list.filter((m) => !m.failed && !handing.has(m.item.key)).map((m) => m.item.key);
    // (v1.122: all of them, forty at a time — the last forty alone were asked, an older one was never heard of again)
    for (let i = 0; i < keys.length; i += 40) void outboxStatus(keys.slice(i, i + 40)).catch(() => undefined);
  };
  setTimeout(ask, 5000);
  setInterval(ask, 120_000);
}
