import { db } from '../db/db';
import type { AnswerUndo } from './customerReply';
import { AppError } from './errors';
import { addMedia, deleteMedia } from './media';
import { logEvent } from './orders';
import { SyncError } from './sync/api';
import { waCall, waReady, waStore } from './whatsapp';

/*
 * A chat's screenshot (v1.131, №153, the owner: «скриншот как мобильная версия, точь в точь из ватсап веба в оригинальном интерфейсе…
 * не хочу заполнять память телефона этим»): taken by the garage's server of its own WhatsApp Web (server/whatsapp/shot.mjs) — nothing
 * is drawn here. It lives in this device's memory while its sheet is open; kept only where a person puts it (a chat, a yes of the
 * customer or the owner).
 */

/** WhatsApp is linked and this server takes screenshots (one not restarted since the update does not say so). */
export const waShotCan = (): boolean => waReady() && !!waStore().status?.shot;

export interface WaShot {
  file: File;
  /** Where it stands from the message (or the chat's end), px: the next one is asked from here. */
  by: number;
  /** There is more above, below. */
  up: boolean;
  down: boolean;
}

/** `id` — at this message; none — the chat's end. `by` — px from there, below zero — older. */
export async function takeWaShot(chat: string, at: { id?: string; by?: number } = {}): Promise<WaShot> {
  let r: { data?: string; mime?: string; by?: number; up?: boolean; down?: boolean };
  try {
    r = await waCall('shot', { query: { chat, ...(at.id ? { id: at.id } : {}), ...(at.by ? { by: String(Math.round(at.by)) } : {}) }, timeout: 95_000 });
  } catch (e) {
    const status = e instanceof SyncError ? e.status : -1;
    throw new AppError(status === 0 ? 'wa.err.offline' : status === 409 || status === 503 ? 'wa.err.notReady' : 'wa.shot.failed');
  }
  if (!r?.data) throw new AppError('wa.shot.failed');
  const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
  const mime = r.mime || 'image/jpeg';
  return { file: new File([bytes], `WhatsApp-${Date.now()}.jpg`, { type: mime }), by: r.by ?? 0, up: !!r.up, down: !!r.down };
}

/** The chat a message's id names («false_<chat>_<key>»). */
const chatOfId = (id: string): string => id.split('_')[1] ?? '';

/**
 * The customer's answer just recorded by the manager's tap: the chat at that very message, photographed by itself and kept on the job
 * («подтверждения клиента про смету… должно сняться автоматически»). The words and the time are kept with the decision anyway: no
 * screenshot — nothing is said, nothing waits. Taken back meanwhile — not kept. Returns how many jobs have it.
 */
export async function keepAnswerShot(u: AnswerUndo): Promise<number> {
  const chat = chatOfId(u.msgId);
  if (!waShotCan() || !chat) return 0;
  const shot = await takeWaShot(chat, { id: u.msgId }).catch(() => undefined);
  if (!shot) return 0;
  let n = 0;
  for (const j of u.jobs) {
    const was = new Map(j.was.items.map((i) => [i.id, i.approvalState]));
    const itemIds = j.now.items.filter((i) => (i.approvalState === 'approved' || i.approvalState === 'declined') && was.get(i.id) !== i.approvalState).map((i) => i.id);
    if (!itemIds.length) continue;
    const media = await addMedia({ ownerType: 'order', ownerId: j.orderId, slot: 'answerShot', file: shot.file });
    const kept = await db.transaction('rw', db.orders, db.events, async () => {
      const gone = !(await db.orders.get(j.orderId)) || (await db.events.where('orderId').equals(j.orderId).toArray()).some((e) => e.type === 'answer_undone' && e.payload?.since === j.at);
      if (!gone) await logEvent(j.orderId, 'answer_shot', { mediaIds: [media.id], itemIds, msgId: u.msgId });
      return !gone;
    });
    if (kept) n++;
    else await deleteMedia(media.id);
  }
  return n;
}
