import type { JobNote } from './types';

/*
 * Notes passed on to a WhatsApp chat (v1.19.3, the owner: «быстрая пересылка из заметок заказов в ватсап чаты — выбор нескольких и
 * их пересылка»; «снимаю — сохраняется в одном месте как заметки, потом их можно переслать в заметки заказов или в чат ватсап»).
 * Each note goes as it is, in the order they were made: words — a message; a photo or a video — the file as it was taken (from
 * the garage's server, `full`), its words its caption; a voice note — WhatsApp's own voice message. Pure.
 */

export interface ForwardPart {
  text?: string;
  media?: string;
  caption?: string;
  full?: boolean;
  voice?: boolean;
}

export function notesToParts(notes: Pick<JobNote, 'kind' | 'text' | 'mediaId' | 'createdAt'>[]): ForwardPart[] {
  const out: ForwardPart[] = [];
  for (const n of [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const words = n.text?.trim();
    if ((n.kind === 'photo' || n.kind === 'video') && n.mediaId) out.push({ media: n.mediaId, full: true, ...(words ? { caption: words.slice(0, 1000) } : {}) });
    else if (n.kind === 'voice' && n.mediaId) {
      out.push({ media: n.mediaId, voice: true });
      if (words) out.push({ text: words });
    } else if (words) out.push({ text: words });
  }
  return out;
}

/** WhatsApp Web takes a file whole through its page: over this, a note's file goes by the phone's «Поделиться». */
export const WA_FORWARD_MAX = 64 * 1024 * 1024;
