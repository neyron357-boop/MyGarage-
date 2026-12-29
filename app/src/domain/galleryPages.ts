import { dubaiDate } from './dates';
import type { GalleryItem } from './jobGallery';

/*
 * A job's photos on paper (v1.135, the owner's note №161: «чтобы мог скачать пдф галерею истории фото в один файл»): which go, in what
 * order and how they stand in rows. Pure; drawn by pdf/gallery.tsx.
 */

/** The photos by the day they were taken, as the job went: the oldest first (the screen's gallery — the newest first). No videos: paper has none. */
export function galleryDays(items: GalleryItem[]): { day: string; items: GalleryItem[] }[] {
  const out: { day: string; items: GalleryItem[] }[] = [];
  for (const x of items.filter((i) => !i.video).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))) {
    const day = dubaiDate(x.at);
    const last = out[out.length - 1];
    if (last?.day === day) last.items.push(x);
    else out.push({ day, items: [x] });
  }
  return out;
}

/** What is written under a photo besides its time: the part it is of. Never a note's or a chat's words — the file goes out of the garage. */
export const galleryWords = (x: GalleryItem): string | undefined => (x.kind === 'parts' ? x.title?.trim() || undefined : undefined);

/** The long side a photo is put in with: a job of a hundred photos must still open on a phone and go by WhatsApp. */
export const gallerySide = (photos: number): number => (photos <= 40 ? 1600 : photos <= 100 ? 1200 : 900);

export interface PhotoRow {
  h: number;
  /** Which photos, and how wide each. */
  cells: { i: number; w: number }[];
}

/**
 * Photos in rows `width` wide, whole (never cropped — a photo may be shown for its edge): those of a row are one height, about `high`, a
 * lying one wider than a standing one. The last row is not blown up to fill the width.
 */
export function photoRows(ratios: number[], width: number, high: number, gap: number): PhotoRow[] {
  const rows: PhotoRow[] = [];
  let from = 0;
  const heightOf = (a: number, b: number) => (width - gap * (b - a - 1)) / ratios.slice(a, b).reduce((s, r) => s + r, 0);
  const put = (to: number, most: number) => {
    const h = Math.min(heightOf(from, to), most);
    rows.push({ h, cells: ratios.slice(from, to).map((r, k) => ({ i: from + k, w: r * h })) });
    from = to;
  };
  for (let to = 1; to <= ratios.length; to++) {
    if (heightOf(from, to) > high) continue;
    // Full with this one: with it a little low, or without it a little high — whichever is nearer to what is wanted.
    const without = to - 1 > from ? heightOf(from, to - 1) : Infinity;
    if (without - high < high - heightOf(from, to) && without <= high * 1.35) {
      put(to - 1, without);
      if (heightOf(from, to) <= high) put(to, high);
    } else put(to, high * 1.35);
  }
  if (from < ratios.length) put(ratios.length, high);
  return rows;
}
