import { useSyncExternalStore } from 'react';
import { outboxStatus, type OutItem } from './waOutbox';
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
  item: Pick<OutItem, 'key' | 'note' | 'ask' | 'buy' | 'today' | 'boss' | 'title' | 'chat' | 'phone' | 'parts' | 'after'>;
  at: number;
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
const means = (it: OutItem) => !!(it.note || it.buy || it.today || it.boss);

/** Handed over and not said «sent» yet — what waits for the server's word (v1.110: an expense's, services/waAuto.ts). */
export const heldMarks = (): readonly HeldMark[] => list;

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
  list = [...list.filter((m) => !byKey.has(m.item.key)), ...keep1.map((i) => ({ item: { key: i.key, note: i.note, ask: i.ask, buy: i.buy, today: i.today, boss: i.boss, title: i.title, chat: i.chat, phone: i.phone, ...(i.after ? { after: i.after } : {}), parts: i.parts.filter((p) => p.text || p.caption).map((p) => ({ text: p.text, caption: p.caption })) }, at }))];
  keep();
  await settleMarks(states.map((s) => ({ key: s.key, state: s.state as OutboxFace['state'] })));
}

let settling = Promise.resolve();
/** What the server says of these keys: sent — written; failed or dropped — kept as not gone. */
export function settleMarks(faces: Pick<OutboxFace, 'key' | 'state' | 'error'>[]): Promise<void> {
  settling = settling.then(async () => {
    const by = new Map(faces.map((f) => [f.key, f]));
    const gone: HeldMark[] = [];
    let changed = false;
    for (const m of list) {
      const f = by.get(m.item.key);
      if (!f) continue;
      if (f.state === 'sent') gone.push(m);
      else if ((f.state === 'failed' || f.state === 'dropped') && m.failed !== (f.error || f.state)) {
        m.failed = f.error || f.state;
        changed = true;
      } else if ((f.state === 'queued' || f.state === 'sending') && m.failed) {
        m.failed = undefined;
        changed = true;
      }
    }
    if (gone.length) {
      const keys = new Set(gone.map((m) => m.item.key));
      list = list.filter((m) => !keys.has(m.item.key));
      changed = true;
      try {
        const w = writer ?? (await import('./waAuto')).writeSentMarks;
        await w(gone.map((m) => ({ ...m.item, parts: m.item.parts ?? [] }) as OutItem));
      } catch {
        // a record gone meanwhile — nothing to mark
      }
    }
    if (changed) keep();
  });
  return settling;
}

/** The messages of a job (or of «Сегодня» — no job) that did not go: shown in red with why. */
export function notGone(orderId?: string): HeldMark[] {
  return list.filter((m) => m.failed && (!orderId || [m.item.note?.orderId, m.item.ask?.orderId, m.item.buy?.orderId, m.item.boss?.orderId, m.item.today && 'orderId' in m.item.today ? (m.item.today as { orderId?: string }).orderId : undefined].includes(orderId)));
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
    const keys = list.filter((m) => !m.failed).map((m) => m.item.key);
    if (keys.length) void outboxStatus(keys.slice(-40)).catch(() => undefined);
  };
  setTimeout(ask, 5000);
  setInterval(ask, 120_000);
}
