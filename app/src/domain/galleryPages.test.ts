import { describe, expect, it } from 'vitest';
import { galleryDays, gallerySide, galleryWords, photoRows } from './galleryPages';
import type { GalleryItem } from './jobGallery';

const g = (id: string, at: string, more: Partial<GalleryItem> = {}): GalleryItem => ({ id, at, kind: 'notes', ...more });

describe('v1.135: a job’s photos on paper (№161)', () => {
  it('by Dubai days, the oldest first; no videos', () => {
    const days = galleryDays([g('c', '2026-12-21T09:00:00Z'), g('v', '2026-12-21T08:00:00Z', { video: true }), g('b', '2026-12-20T21:00:00Z'), g('a', '2026-12-20T10:00:00Z')]);
    // (21:00 UTC is already the next day in Dubai)
    expect(days.map((d) => [d.day, d.items.map((x) => x.id)])).toEqual([
      ['2026-12-20', ['a']],
      ['2026-12-21', ['b', 'c']],
    ]);
    expect(galleryDays([g('v', '2026-12-21T08:00:00Z', { video: true })])).toEqual([]);
  });

  it('a part is named; the words of a note or a chat never go out', () => {
    expect(galleryWords(g('p', '', { kind: 'parts', title: 'FRONT BRAKE PADS' }))).toBe('FRONT BRAKE PADS');
    for (const kind of ['notes', 'chats', 'car', 'damage', 'papers'] as const) expect(galleryWords(g('n', '', { kind, title: 'he pays less than he says' }))).toBeUndefined();
  });

  it('every photo stands once, in its own shape, inside the width; a row is never too high', () => {
    const shapes = [4 / 3, 3 / 4, 16 / 9, 9 / 16, 1, 3, 0.4];
    for (let n = 1; n <= 40; n++) {
      const ratios = Array.from({ length: n }, (_, i) => shapes[(i * i + n) % shapes.length]);
      const rows = photoRows(ratios, 526, 210, 8);
      expect(rows.flatMap((r) => r.cells.map((c) => c.i))).toEqual(ratios.map((_, i) => i));
      for (const r of rows) {
        expect(r.cells.reduce((s, c) => s + c.w, 0) + 8 * (r.cells.length - 1)).toBeLessThanOrEqual(526.01);
        expect(r.h).toBeLessThanOrEqual(210 * 1.35 + 0.01);
        for (const c of r.cells) expect(c.w / r.h).toBeCloseTo(ratios[c.i], 5);
      }
    }
  });

  it('lying photos two in a row, standing ones three; a last one alone is not blown up', () => {
    expect(photoRows(Array(5).fill(4 / 3), 526, 210, 8).map((r) => r.cells.length)).toEqual([2, 2, 1]);
    expect(photoRows(Array(6).fill(3 / 4), 526, 210, 8).map((r) => r.cells.length)).toEqual([3, 3]);
    expect(photoRows([4 / 3], 526, 210, 8)[0].h).toBe(210);
  });

  it('many photos are put in smaller', () => {
    expect([1, 40, 41, 100, 101].map(gallerySide)).toEqual([1600, 1600, 1200, 1200, 900]);
  });
});
