import { useSyncExternalStore } from 'react';
import { uid } from '../db/db';
import type { DocWay } from '../domain/docMessage';
import type { OutItem } from './waOutbox';
import { lightPart } from './waRemakeLight';

/*
 * Nothing goes to WhatsApp by itself (v0.85, the owner: «все автоотправки в ватсап должны быть с подтверждением и нажатием
 * кнопки с предварительным просмотром что отправляем»). What the app prepares — the work group's report, the customer's
 * group, the boss's, the wash, the suppliers' requests, a tile's report — waits here, on the device where it happened,
 * until the person sees it (to whom, the words, the photos and files) and taps «Отправить» (`WaConfirm`,
 * features/whatsapp/WaConfirm.tsx); «Не отправлять» drops it. Only then `queueWa(…, { confirmed: true })` hands it to the
 * garage's server. Kept in localStorage while the app is closed (the files of a large one — in memory only).
 */

export interface WaAsk {
  id: string;
  at: string;
  item: OutItem;
  /** Prepared by itself (a report on an event, the evening summary) — not by the tap just made (v1.18.7, stress audit Е9). */
  auto?: boolean;
  /** v1.122: it was to go by itself and could not — why (the server's word). */
  why?: string;
  /** v1.107: a PDF with its words — only one of them goes («Только файл», «Только текст»); not said — both. */
  way?: DocWay;
}

const KEY = 'mygarage.wa.confirm';
let list: WaAsk[] = read();
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());

function read(): WaAsk[] {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]') as WaAsk[];
  } catch {
    return [];
  }
}

function keep() {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(list));
  } catch {
    // Too large to keep (PDFs): kept without the bytes — a PDF the app makes is made again when it goes, another file is said
    // «не сохранён» on its card (v1.18.7, stress audit Е14: such a message was lost at the next start).
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify(list.map((a) => ({ ...a, item: { ...a.item, parts: a.item.parts.map(lightPart) } }))));
    } catch {
      // nothing kept — it waits while the app is open
    }
  }
}

/** Prepared, to be seen and sent by hand. The same key again replaces what was waiting under it (the newer words). */
export function askToSend(items: OutItem[], { auto = false, why }: { auto?: boolean; why?: string } = {}): void {
  if (!items.length) return;
  const at = new Date().toISOString();
  const keys = new Set(items.map((i) => i.key));
  list = [...list.filter((a) => !keys.has(a.item.key)), ...items.map((item) => ({ id: uid(), at, item, ...(auto ? { auto: true } : {}), ...(why ? { why } : {}) }))];
  keep();
  tell();
}

/** Seen: sent or dropped — off the list. */
export function forgetAsks(ids: string[]): void {
  const gone = new Set(ids);
  list = list.filter((a) => !gone.has(a.id));
  keep();
  tell();
}

/** Put back as they were (v1.122: the deletion that took them off is undone). */
export function putBackAsks(asks: WaAsk[]): void {
  if (!asks.length) return;
  const keys = new Set(asks.map((a) => a.item.key));
  list = [...list.filter((a) => !keys.has(a.item.key)), ...asks];
  keep();
  tell();
}

/** The words of one changed before it goes. */
export function editAsk(id: string, item: OutItem): void {
  list = list.map((a) => (a.id === id ? { ...a, item } : a));
  keep();
  tell();
}

/** The file, the words, or both (v1.107) — nothing of the message is lost: picked again, it is back. */
export function setAskWay(id: string, way: DocWay): void {
  list = list.map((a) => (a.id === id ? { ...a, way: way === 'both' ? undefined : way } : a));
  keep();
  tell();
}

export function waAsks(): WaAsk[] {
  return list;
}

export function useWaAsks(): WaAsk[] {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => list,
  );
}

/** Tests: start empty. */
export function resetWaAsks() {
  list = [];
  keep();
  tell();
}
