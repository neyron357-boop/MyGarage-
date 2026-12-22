import { itemTitle } from './items';
import type { DamageMark, JobNote, Lang, Media, OrderItem } from './types';

/*
 * Every photo and video of a job in one place (v1.108, the owner's note №121: «также хочу, чтобы была галерея медиафайлов»): the
 * car's own photo of this visit, the parts', those in the notes and out of the chats, the damage of the job card, the papers (the VIN,
 * the Mulkiya, the odometer). Not the receipts and proofs (the «Расходы» tab keeps its own), not signatures, not a catalogue's
 * diagrams. Pure; read by services/jobGallery.ts.
 */

export type GalleryKind = 'car' | 'parts' | 'notes' | 'chats' | 'damage' | 'papers';
/** The order of the gallery's chips. */
export const GALLERY_KINDS: GalleryKind[] = ['car', 'parts', 'notes', 'chats', 'damage', 'papers'];

export interface GalleryItem {
  id: string;
  kind: GalleryKind;
  at: string;
  video?: true;
  round?: true;
  /** A video's length, when it is known. */
  seconds?: number;
  /** A video with its first frame kept as a picture. */
  poster?: true;
  /** What it is of, in words (a part's name, a note's words, a round video's title). */
  title?: string;
}

const PAPERS = new Set(['vin', 'mulkiya', 'mulkiya_back', 'odometer']);
/** Slots of a line's own pictures — what is ordered from a catalogue (its diagrams, samples) and what was paid (a receipt) are not. */
const PART = new Set(['photo', 'deal', 'part']);

const moment = (m: Media) => m.takenAt ?? m.createdAt;

/** The gallery, the newest first. `media` — the job's records' and its car's of this visit; `titles` — the round videos' titles. */
export function jobGallery(input: { media: Media[]; notes: JobNote[]; items: OrderItem[]; marks: DamageMark[]; lang: Lang; titles?: ReadonlyMap<string, string> }): GalleryItem[] {
  const byId = new Map(input.media.map((m) => [m.id, m]));
  const out = new Map<string, GalleryItem>();
  const damage = new Set(input.marks.flatMap((m) => [m.mediaId, ...(m.more ?? [])]).filter((x): x is string => !!x));
  const lineOf = new Map(input.items.map((i) => [i.id, i]));
  // The lines' photos as the lines hold them (one taken off a line stays in the base for its «Отменить»).
  const onLine = new Set(input.items.flatMap((i) => i.mediaIds ?? []));
  for (const m of input.media) {
    if (m.kind !== 'photo' && m.kind !== 'video') continue;
    const base = { id: m.id, at: moment(m), ...(m.kind === 'video' ? { video: true as const } : {}), ...(m.poster ? { poster: true as const } : {}) };
    if (damage.has(m.id)) out.set(m.id, { ...base, kind: 'damage' });
    else if (PAPERS.has(m.slot)) out.set(m.id, { ...base, kind: 'papers' });
    else if (m.ownerType === 'item') {
      const line = lineOf.get(m.ownerId);
      if (PART.has(m.slot) || onLine.has(m.id)) out.set(m.id, { ...base, kind: 'parts', ...(line ? { title: itemTitle(line, input.lang) } : {}) });
    } else if (m.ownerType === 'vehicle' || m.ownerType === 'inspection') out.set(m.id, { ...base, kind: 'car' });
  }
  for (const n of input.notes) {
    if (!n.mediaId || (n.kind !== 'photo' && n.kind !== 'video')) continue;
    const m = byId.get(n.mediaId);
    const title = (n.round ? input.titles?.get(n.id) : undefined) ?? n.text?.trim();
    out.set(n.mediaId, {
      id: n.mediaId,
      kind: n.ai ? 'chats' : 'notes',
      at: n.createdAt,
      ...(n.kind === 'video' ? { video: true as const } : {}),
      ...(n.round ? { round: true as const } : {}),
      ...(n.seconds ? { seconds: n.seconds } : {}),
      ...(m?.poster ? { poster: true as const } : {}),
      ...(title ? { title } : {}),
    });
  }
  return [...out.values()].sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}
