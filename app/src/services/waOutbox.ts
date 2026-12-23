import { useEffect } from 'react';
import type { BuyPay } from '../domain/buyOk';
import type { PartAsk } from '../domain/types';
import type { OwnerBuyNote } from './buyOk';
import type { StillNote } from './shopAnswers';
import type { TodaySend } from './todayBatch';
import { SyncError } from './sync/api';
import { askToSend } from './waConfirm';
import { keepOutbox, waCall, waCan, type OutboxFace } from './whatsapp';

/*
 * What goes to WhatsApp by itself (v0.79): handed to the garage's server once (server/src/waOutbox.mjs keeps it and
 * sends it when WhatsApp answers — the app may be closed by then). Not reached (no network, the server restarting): kept
 * on this device and handed over again a minute later, and at the next start. An item's key is its own: handed over
 * twice — from here, or from another device that saw the same thing happen — it goes once.
 */

export interface OutPart {
  text?: string;
  /** A photo the garage's server keeps (the car's): sent from there. */
  media?: string;
  caption?: string;
  /** Said instead when the photo never reached the server. */
  fallback?: string;
  /** A file made here (a PDF, a sheet of diagrams), base64. */
  data?: string;
  name?: string;
  mime?: string;
  doc?: boolean;
  /** v1.19.3: the stored file as it was taken (a note's photo or video), not its card. */
  full?: boolean;
  /** v1.19.3: a recording as WhatsApp's own voice message. */
  voice?: boolean;
  /** #83: a circle as WhatsApp's own round video message (no caption; its frames on a steady beat — server/whatsapp/mp4.mjs). */
  round?: boolean;
  /** v1.18.7 (Е14): how the app makes this PDF again — kept without its bytes when room is short (services/waRemake.ts). */
  remake?: { kind: 'invoice' | 'version' | 'quote' | 'statement' | 'expense' | 'day' | 'book'; id: string };
  /** v1.18.7 (Е14): its bytes were not kept and cannot be made again — said on the card, not sent without it. */
  lost?: boolean;
}

/** What a job's message was (v0.85): kept on the job once it really went (`rememberSent`), never sent to the server. */
export interface WaNote {
  orderId: string;
  kind: 'work' | 'client' | 'wash';
  trigger?: string;
  /** v1.18.7 (Е10): the agreed lines the work group is told of — on the job (`waSentItems`) once it went. */
  items?: string[];
}

export interface OutItem {
  key: string;
  note?: WaNote;
  /** A supplier's request (audit 27/11): kept on its job once it really went (`keepSentAsks`), never sent to the server. */
  ask?: { orderId: string; ask: PartAsk };
  /** An order to a supplier (audit 27/11): its lines «заказано» once it really went (`keepSentBuys`), never sent to the server. */
  buy?: { orderId: string; supplierId: string; lines: { itemId: string; costFils?: number; again?: true }[]; expectedAt?: string; pay?: BuyPay };
  /** v1.18.7 (Е10): an expense to the boss — `Expense.toBoss` once it went, never sent to the server. */
  boss?: { expenseId: string; orderId?: string; fils?: number; said?: string };
  /**
   * v1.111 (№128): the owner is asked to confirm a purchase and its payment — `buy_asked` in the job's journal once it went
   * (`keepSentOwnerAsks`), never sent to the server.
   */
  ownerBuy?: OwnerBuyNote;
  /** v1.113: an old price asked again of a shop — `shop_asked` in the job's journal once it went (`keepSentStills`), never sent to the server. */
  still?: StillNote;
  /** A customer's message of «Сегодня» (audit 27/11): the thing leaves the list once it really went (`keepSentToday`), never sent to the server. */
  today?: TodaySend;
  chat?: string;
  phone?: string;
  parts: OutPart[];
  title?: string;
  /** Seconds to pause before this chat (suppliers one after another). */
  gap?: number;
  /** v0.91.7 (#76): not before this moment (ms) — the server keeps it until then. */
  after?: number;
  /** v1.10: a queue's step — held while one of the suppliers before it (their keys, numbers) speaks since then. */
  gate?: { keys: string[]; phones: string[]; since: number; min?: number };
}

const PENDING = 'mygarage.wa.outbox';
/** Items too large to keep on the device: here while the app is open (v1.18.7). */
let heldHere: OutItem[] = [];
const readPending = (): OutItem[] => {
  try {
    const kept = JSON.parse(globalThis.localStorage?.getItem(PENDING) ?? '[]') as OutItem[];
    return [...kept, ...heldHere.filter((h) => !kept.some((k) => k.key === h.key))];
  } catch {
    return heldHere;
  }
};
const writePending = (list: OutItem[]) => {
  try {
    globalThis.localStorage?.setItem(PENDING, JSON.stringify(list));
  } catch {
    // Too large for the device's storage: a PDF the app makes is kept by its recipe (made again when it goes — v1.18.7, Е14);
    // an item with another file stays only while the app is open (`heldHere`) — never its words without it.
    heldHere = list.filter((it) => it.parts.some((p) => p.data && !p.remake));
    try {
      globalThis.localStorage?.setItem(PENDING, JSON.stringify(list.filter((it) => !heldHere.includes(it)).map((it) => ({ ...it, parts: it.parts.map((p) => (p.remake ? { ...p, data: undefined } : p)) }))));
    } catch {
      // nothing more to do
    }
  }
};

/** A file as the server takes it. */
export async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Handed to the server: each item queued there (or sent already — its key known). Not reached: kept here to be handed
 * over again (`flushWaOutbox`) — the result says «local».
 */
export async function queueWa(raw: OutItem[], { confirmed = false, auto = false }: { confirmed?: boolean; /** Prepared by itself, not by a tap (Е9). */ auto?: boolean } = {}): Promise<{ key: string; state: OutboxFace['state'] | 'local' | 'confirm' }[]> {
  if (!raw.length) return [];
  if (!waCan()) return raw.map((it) => ({ key: it.key, state: 'none' as const }));
  // Seen first (v0.85, the owner: «все автоотправки — с подтверждением и предварительным просмотром»): what the app
  // prepared waits for «Отправить» in «Проверить и отправить» (features/whatsapp/WaConfirm.tsx); that tap sends it.
  if (!confirmed) {
    askToSend(raw, { auto });
    return raw.map((it) => ({ key: it.key, state: 'confirm' as const }));
  }
  const items = raw.map(({ note: _note, ask: _ask, buy: _buy, today: _today, boss: _boss, ownerBuy: _ownerBuy, still: _still, ...item }) => item);
  try {
    const out: OutboxFace[] = [];
    // A few at a time: a request's sheets of diagrams make each item large.
    for (let i = 0; i < items.length; i += 8) {
      const r = await waCall<{ items: OutboxFace[] }>('outbox', { method: 'POST', body: { items: items.slice(i, i + 8) }, timeout: 120_000 });
      out.push(...(r.items ?? []));
    }
    keepOutbox(out);
    return out.map((x) => ({ key: x.key, state: x.state }));
  } catch (e) {
    // The server said no to the item itself (bad, too large): not kept to fail again.
    if (e instanceof SyncError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 409) throw e;
    const have = readPending();
    const keys = new Set(have.map((x) => x.key));
    writePending([...have, ...items.filter((x) => !keys.has(x.key))]);
    return items.map((it) => ({ key: it.key, state: 'local' as const }));
  }
}

let flushing = false;
/** What was kept here handed over again. */
export async function flushWaOutbox(): Promise<number> {
  if (flushing || !waCan()) return 0;
  const list = readPending();
  if (!list.length) return 0;
  flushing = true;
  try {
    // A PDF kept by its recipe — made again now (Е14).
    const { remakeParts } = await import('./waRemake');
    const batch = await Promise.all(list.slice(0, 20).map(async (it) => ({ ...it, parts: await remakeParts(it.parts) })));
    const r = await waCall<{ items: OutboxFace[] }>('outbox', { method: 'POST', body: { items: batch.filter((it) => !it.parts.some((p) => p.lost)) }, timeout: 120_000 });
    keepOutbox(r.items ?? []);
    const done = new Set((r.items ?? []).map((x) => x.key));
    heldHere = heldHere.filter((x) => !done.has(x.key));
    writePending(readPending().filter((x) => !done.has(x.key)));
    return done.size;
  } catch {
    return 0;
  } finally {
    flushing = false;
  }
}
export const pendingWaCount = (): number => readPending().length;
/** Kept here, not handed to the server yet: it does not know this key. */
export const isPendingWa = (key: string): boolean => readPending().some((x) => x.key === key);

/** Where these items stand (sent, waiting, failed) — kept in the WhatsApp store too. */
export async function outboxStatus(keys?: string[], timeout = 20_000): Promise<{ items: OutboxFace[]; queued: number; failed: number; sent: number }> {
  const r = await waCall<{ items: OutboxFace[]; queued: number; failed: number; sent: number }>('outbox', { query: keys?.length ? { keys: keys.join(',') } : undefined, timeout });
  keepOutbox(r.items ?? []);
  return r;
}
export async function retryOutbox(key: string): Promise<void> {
  const r = await waCall<{ item: OutboxFace }>('outbox-retry', { method: 'POST', body: { key } });
  keepOutbox([r.item]);
}
export async function dropOutbox(key: string): Promise<void> {
  const r = await waCall<{ item: OutboxFace }>('outbox-drop', { method: 'POST', body: { key } });
  keepOutbox([r.item]);
}

/**
 * Taken back before it went (v1.101.1, замечание №101: «Отправить позже» from «Проверить и отправить» → «Отменить»): off this
 * device's list waiting to be handed over, and off the garage server's queue. Those the server is sending this moment (409), or
 * could not be asked about (no connection), are returned — they were not taken back.
 */
export async function takeBackWa(keys: string[]): Promise<string[]> {
  const gone = new Set(keys);
  const have = readPending();
  const here = new Set(have.filter((it) => gone.has(it.key)).map((it) => it.key));
  if (here.size) {
    heldHere = heldHere.filter((it) => !gone.has(it.key));
    writePending(have.filter((it) => !gone.has(it.key)));
  }
  const left: string[] = [];
  for (const key of keys) {
    if (here.has(key)) continue;
    try {
      await dropOutbox(key);
    } catch (e) {
      // Not on the server (never reached it, or gone already) — nothing waits to go.
      if (!(e instanceof SyncError && e.status === 404)) left.push(key);
    }
  }
  return left;
}

let timer: ReturnType<typeof setInterval> | undefined;
/** Once, at the app's start: what waits here is handed over now and every minute. */
export function startWaOutbox() {
  if (timer || typeof window === 'undefined') return;
  void flushWaOutbox();
  timer = setInterval(() => void flushWaOutbox(), 60_000);
  window.addEventListener('online', () => void flushWaOutbox());
}

/** The items of these keys, read when the screen opens (and kept right by the stream after). */
export function useOutboxKeys(keys: string[]) {
  const k = keys.join(',');
  useEffect(() => {
    if (!k || !waCan()) return;
    void outboxStatus(k.split(',')).catch(() => undefined);
  }, [k]);
}
