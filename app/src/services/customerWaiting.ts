import { db } from '../db/db';
import { needsAnswer } from '../domain/customerReply';
import type { WaitingIn } from '../domain/today';
import { kindOf } from '../domain/whatsapp';
import { nowIso } from '../domain/dates';
import { clientOfChat } from './clientNotes';
import { ensureChats, subscribeWa, waCan, waStore } from './whatsapp';

/*
 * Customers who wait for the garage's answer (v1.49, AI audit Н11: «вопрос клиента в WhatsApp, на который не ответили, теряется»):
 * a customer's chat (their number in the base, or their company's group) whose last message is theirs and asks or tells something
 * (`needsAnswer`: not «ok», «thanks», a sticker, a bare photo) — fifteen minutes on, it is a thing of «Сегодня» («Ждёт ответа»), and
 * a notification once. Read from the chat list as WhatsApp says it now — nothing kept but the mark of a message not to be said again
 * (`ChatFact.replySeen`, «Не нужно»). Answered in WhatsApp (here or on the phone) — the chat's last message is the garage's: it goes.
 */

/** A customer's message waits this long before «Сегодня» says it (an answer within it is no news). */
export const WAIT_MS = 15 * 60_000;
/** Not after two days: an old question is not a thing of today. */
const KEEP_MS = 2 * 24 * 3600_000;

let list: WaitingIn[] = [];
const listeners = new Set<() => void>();
export const waitingNow = (): WaitingIn[] => list;
export function subscribeWaiting(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
const keyOf = (w: WaitingIn[]) => w.map((x) => `${x.chat}:${x.msgId}:${x.orderId ?? ''}`).join('|');

/** The list made again from the chats as they are now. */
export async function readWaiting(now = Date.now()): Promise<WaitingIn[]> {
  if (!waCan()) return [];
  // the chat list, read once if no screen read it yet (then WhatsApp's own events keep it)
  await ensureChats().catch(() => undefined);
  const chats = waStore().chats.filter((c) => !c.self && !c.archived && c.last && !c.last.me && now - c.last.t >= WAIT_MS && now - c.last.t <= KEEP_MS && needsAnswer(c.last));
  const out: WaitingIn[] = [];
  for (const c of chats.slice(0, 40)) {
    const last = c.last!;
    if ((await db.chatFacts.get(c.id))?.replySeen === last.id) continue;
    const customer = await clientOfChat(c.id).catch(() => undefined);
    if (!customer) continue;
    // the customer's job in the garage now, the newest — its car and number on the line
    const open = (await db.orders.where('customerId').equals(customer.id).toArray()).filter((o) => !['closed', 'cancelled'].includes(o.stage) && !o.archivedAt).sort((a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt))[0];
    out.push({
      chat: c.id,
      msgId: last.id,
      customerId: customer.id,
      who: ((customer.type === 'company' && customer.companyName) || customer.name || c.name || '').trim(),
      ...(open ? { orderId: open.id, vehicleId: open.vehicleId } : {}),
      at: new Date(last.t).toISOString(),
      text: kindOf(last.type) === 'voice' ? '' : (last.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
    });
  }
  return out;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let reading = false;
function schedule(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void refresh(), ms);
}
async function refresh() {
  if (reading) return schedule(2000);
  reading = true;
  try {
    const next = await readWaiting();
    if (keyOf(next) !== keyOf(list)) {
      list = next;
      listeners.forEach((f) => f());
    }
  } catch {
    // the chats not read yet: the next time
  } finally {
    reading = false;
  }
}

/** «Не нужно»: this message is not said again (another device too); a newer one from them is. */
export async function replyNotNeeded(chat: string, msgId: string): Promise<void> {
  const was = await db.chatFacts.get(chat);
  const phone = was?.phone || waStore().chats.find((c) => c.id === chat)?.phone || '';
  await db.chatFacts.put({ ...(was ?? { id: chat, phone }), replySeen: msgId, updatedAt: nowIso() });
  list = list.filter((w) => !(w.chat === chat && w.msgId === msgId));
  listeners.forEach((f) => f());
}

/** «Отменить» after «Не нужно». */
export async function replyNeededAgain(chat: string, msgId: string): Promise<void> {
  const was = await db.chatFacts.get(chat);
  if (was?.replySeen !== msgId) return;
  const { replySeen: _r, ...rest } = was;
  await db.chatFacts.put({ ...rest, updatedAt: nowIso() });
  schedule(0);
}

let started = false;
/** Once, at the app's start: the chats as WhatsApp says them; once a minute (a message's fifteen minutes pass by themselves). */
export function startCustomerWaiting() {
  if (started || typeof window === 'undefined') return;
  started = true;
  subscribeWa(() => schedule(2000));
  setInterval(() => document.visibilityState === 'visible' && schedule(0), 60_000);
  schedule(8000);
}
