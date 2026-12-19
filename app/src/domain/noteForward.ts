import type { JobNote } from './types';

/*
 * Notes passed on to a WhatsApp chat (v1.19.3, the owner: «быстрая пересылка из заметок заказов в ватсап чаты — выбор нескольких и
 * их пересылка»; «снимаю — сохраняется в одном месте как заметки, потом их можно переслать в заметки заказов или в чат ватсап»).
 * Each note goes as it is, in the order they were made: words — a message; a photo or a video — the file as it was taken (from
 * the garage's server, `full`), its words its caption; a voice note — WhatsApp's own voice message. Pure.
 *
 * A circle (#83, 19/12, the owner: «при пересылке кружка на ватсап чат, нужно чтобы на ватсап чат также как кружки отправлялись») —
 * WhatsApp's own round video message (`round`); such a message has no caption, so its title (the work it shows) and its words go
 * as a message right after it.
 */

export interface ForwardPart {
  text?: string;
  media?: string;
  caption?: string;
  full?: boolean;
  voice?: boolean;
  /** #83: a circle — WhatsApp's round video message (a video in a circle, no caption). */
  round?: boolean;
}

/** A note to forward; `title` — a circle's title as it reads now (domain/circleTitle.ts `circleTitle`, the caller's). */
export type ForwardNote = Pick<JobNote, 'kind' | 'text' | 'mediaId' | 'createdAt'> & Partial<Pick<JobNote, 'round'>> & { title?: string };

/** The parts of one note, in the order they go. */
function partsOf(n: ForwardNote): ForwardPart[] {
  const words = n.text?.trim();
  if (n.kind === 'video' && n.round && n.mediaId) {
    const said = [n.title?.trim(), words].filter(Boolean).join('\n');
    return [{ media: n.mediaId, full: true, round: true }, ...(said ? [{ text: said.slice(0, 1000) }] : [])];
  }
  if ((n.kind === 'photo' || n.kind === 'video') && n.mediaId) return [{ media: n.mediaId, full: true, ...(words ? { caption: words.slice(0, 1000) } : {}) }];
  if (n.kind === 'voice' && n.mediaId) return [{ media: n.mediaId, voice: true }, ...(words ? [{ text: words }] : [])];
  return words ? [{ text: words }] : [];
}

export function notesToParts(notes: ForwardNote[]): ForwardPart[] {
  return notesInItems(notes, Infinity).flat();
}

/** The most parts in one message of the server's queue (server/src/waOutbox.mjs: `parts` ≤ 12). */
export const PARTS_MAX = 12;

/**
 * The notes' parts in messages of the queue of at most `max` parts each, in order — a note's parts never apart (a circle and its
 * title in one). A note of more parts than `max` (none is) — its own.
 */
export function notesInItems(notes: ForwardNote[], max = PARTS_MAX): ForwardPart[][] {
  const out: ForwardPart[][] = [];
  let item: ForwardPart[] = [];
  for (const n of [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const parts = partsOf(n);
    if (!parts.length) continue;
    if (item.length && item.length + parts.length > max) {
      out.push(item);
      item = [];
    }
    item.push(...parts);
  }
  if (item.length) out.push(item);
  return out;
}

/** WhatsApp Web takes a file whole through its page: over this, a note's file goes by the phone's «Поделиться». */
export const WA_FORWARD_MAX = 64 * 1024 * 1024;
