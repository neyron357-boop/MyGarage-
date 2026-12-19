import { db, uid } from '../db/db';
import { circleTitle } from '../domain/circleTitle';
import { nowIso } from '../domain/dates';
import { type ForwardNote, notesInItems, WA_FORWARD_MAX } from '../domain/noteForward';
import type { JobNote, Lang, OrderItem } from '../domain/types';
import { AppError } from './errors';
import { mediaBlob } from './media';
import { addNote } from './notes';
import { queueWa } from './waOutbox';

/*
 * «Снимки» (v1.19.3, the owner: «в быстрых действиях «＋» — действие, которое сразу открывает камеру, фото или видео по выбору;
 * снимаю — оно сначала сохраняется в одном месте в приложении, как заметки; потом их можно переслать в заметки заказов, в чат
 * WhatsApp и т. д.»): the shots are notes of no job and no garage — `orderId` is `SNAPS` ('snaps'; no job ever has that id),
 * so the notes' own screen, its picking, its viewer and its player serve them; a shot moved to a job becomes that job's note
 * (`moveNotes`). The same `moveNotes` and `forwardNotes` serve a job's notes too.
 */
export const SNAPS = 'snaps';

/** The shots, oldest first (`SnapsPage`). */
export const snapNotes = () => db.notes.where('orderId').equals(SNAPS).sortBy('createdAt');
export const snapCount = () => db.notes.where('orderId').equals(SNAPS).count();

/** A photo or a video from the camera kept as a shot — the video as it was taken (up to 200 MB, services/media.ts). */
export async function addSnap(file: File): Promise<JobNote> {
  const video = file.type.startsWith('video/');
  if (!video && !file.type.startsWith('image/')) throw new AppError('err.notMedia');
  return addNote(SNAPS, video ? { video: file } : { photo: file });
}

/**
 * Notes moved to another job (or to the shots): the note itself moves — its file with it (owned by the note). The job they go to
 * comes first on the board. Gives back what moved, for «Отменить».
 */
export async function moveNotes(ids: string[], orderId: string): Promise<{ id: string; from: string }[]> {
  const moved: { id: string; from: string }[] = [];
  await db.transaction('rw', db.notes, db.orders, async () => {
    for (const id of ids) {
      const n = await db.notes.get(id);
      if (!n || n.orderId === orderId) continue;
      moved.push({ id, from: n.orderId });
      // an answer to a note left behind is an answer to nothing there
      await db.notes.update(id, { orderId, replyTo: undefined });
    }
    if (moved.length && orderId !== SNAPS && orderId !== '') await db.orders.update(orderId, { updatedAt: nowIso() });
  });
  return moved;
}

/** «Отменить» of `moveNotes`: each note back where it was. */
export async function moveNotesBack(moved: { id: string; from: string }[]): Promise<void> {
  await db.transaction('rw', db.notes, async () => {
    for (const m of moved) if (await db.notes.get(m.id)) await db.notes.update(m.id, { orderId: m.from });
  });
}

/** A note's file is too big for WhatsApp through the server (over 64 MB) — it goes by «Поделиться». */
export async function tooBigForWa(notes: JobNote[]): Promise<boolean> {
  const ids = notes.map((n) => n.mediaId).filter((x): x is string => !!x);
  if (!ids.length) return false;
  return (await db.media.bulkGet(ids)).some((m) => (m?.size ?? 0) > WA_FORWARD_MAX);
}

/**
 * The notes passed on to a WhatsApp chat — picked by the person and «Переслать» tapped there: sent now (no second review, as a
 * file sent from a chat), each note as it is, in order (domain/noteForward.ts); the files from the garage's server (one still on
 * this phone is waited for there while it goes up). A circle (#83) — WhatsApp's round video, its title (its line as named now, in
 * the job's documents' language) a message after it. More than a queue's message holds (12 parts) — several, one after another.
 */
export async function forwardNotes(notes: JobNote[], to: { chat: string; name?: string }): Promise<number> {
  if (!notes.length) return 0;
  if (await tooBigForWa(notes)) throw new AppError('notes.tooBigWa');
  const items = notesInItems(await withTitles(notes));
  if (!items.length) throw new AppError('err.emptyNote');
  const key = `notes:${to.chat.replace(/[^A-Za-z0-9]/g, '').slice(0, 30)}:${uid().slice(0, 8)}`;
  for (const [i, parts] of items.entries()) {
    // One at a time: the server sends its queue in the order it got it.
    const [r] = await queueWa([{ key: i ? `${key}:${i + 1}` : key, chat: to.chat, parts, title: to.name || to.chat }], { confirmed: true });
    if (!r || r.state === 'none') throw new AppError('wa.err.notReady');
  }
  return notes.length;
}

/** The notes with their circles' titles as they read now (a line's name as it is named now — domain/circleTitle.ts). */
async function withTitles(notes: JobNote[]): Promise<ForwardNote[]> {
  const circles = notes.filter((n) => n.round && (n.title?.trim() || n.titleLine));
  if (!circles.length) return notes;
  const lines = new Map<string, OrderItem>();
  for (const it of await db.items.bulkGet([...new Set(circles.map((n) => n.titleLine).filter((x): x is string => !!x))])) if (it) lines.set(it.id, it);
  const lang = new Map<string, Lang>();
  for (const o of await db.orders.bulkGet([...new Set(circles.map((n) => n.orderId))])) if (o) lang.set(o.id, o.docLanguage ?? 'en');
  return notes.map((n) => (circles.includes(n) ? { ...n, title: circleTitle(n, [...lines.values()], lang.get(n.orderId) ?? 'en') } : n));
}

/** The notes as files and words for the phone's own «Поделиться» (any app; a big video too). */
export async function notesForShare(notes: JobNote[]): Promise<{ files: File[]; text: string }> {
  const files: File[] = [];
  const words: string[] = [];
  for (const n of [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (n.text?.trim()) words.push(n.text.trim());
    if (!n.mediaId) continue;
    const b = await mediaBlob(n.mediaId);
    if (!b) continue;
    const ext = /png/.test(b.type) ? 'png' : /jpe?g/.test(b.type) ? 'jpg' : /quicktime/.test(b.type) ? 'mov' : /webm/.test(b.type) ? 'webm' : /mp4/.test(b.type) ? (n.kind === 'voice' ? 'm4a' : 'mp4') : /ogg/.test(b.type) ? 'ogg' : 'bin';
    files.push(new File([b], `${n.kind}-${n.createdAt.slice(0, 19).replace(/[:T]/g, '-')}.${ext}`, { type: b.type || 'application/octet-stream' }));
  }
  return { files, text: words.join('\n') };
}
