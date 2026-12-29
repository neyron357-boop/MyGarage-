import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type { GalleryItem } from '../domain/jobGallery';
import type { Vehicle } from '../domain/types';

/* v1.135 (the owner's note №161): the job's photos in one PDF — every photo in its place, what could not be had said so. Made-up data. */

const fontDir = decodeURIComponent(new URL('./fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('./fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('./fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('./fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('./fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('a job’s photos in one PDF', () => {
  it('the car, the days, each photo’s time and part — and no note’s words; no day’s head alone at the foot of a sheet', async () => {
    const { galleryDoc } = await import('./gallery');
    const { DEFAULT_SETTINGS } = await import('../services/settings');
    const items: GalleryItem[] = Array.from({ length: 26 }, (_, i) => ({ id: `m${i}`, kind: 'notes', at: `2026-12-${20 + Math.floor(i / 5)}T0${i % 5}:15:00.000Z`, title: 'SECRET WORDS' }));
    items.push({ id: 'p', kind: 'parts', at: '2026-12-25T09:30:00.000Z', title: 'FRONT BRAKE PADS' }, { id: 'v', kind: 'notes', video: true, at: '2026-12-28T09:30:00.000Z' });
    const photos = new Map(items.map((x, i) => [x.id, { src: x.id === 'm3' ? undefined : DOT, ratio: i % 3 ? 3 / 4 : 4 / 3 }]));
    const blob = await galleryDoc({ order: { number: 9001 }, vehicle: { make: 'Hyundai', model: 'Sonata', year: 2016, plate: { emirate: 'DXB', code: 'K', number: '10203' }, vin: 'TESTVIN0000000001' } as Vehicle, settings: { ...DEFAULT_SETTINGS, name: 'EXAMPLE GARAGE LLC', nameAr: undefined, addressAr: undefined, logoDataUrl: undefined } }, items, photos);
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
    const doc = await task.promise;
    let text = '';
    let drawn = 0;
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const said = (await page.getTextContent()).items.flatMap((i) => ('str' in i && i.str.trim() ? [{ s: i.str, y: i.transform[5] as number }] : []));
      text += ` ${said.map((x) => x.s).join(' ')}`;
      for (const h of said.filter((x) => /^2\d\/12\/2026$/.test(x.s) && x.y < 700)) expect(said.some((x) => /^\d\d:\d\d/.test(x.s) && x.y < h.y), `a head alone on sheet ${p}`).toBe(true);
      const ops = await page.getOperatorList();
      drawn += ops.fnArray.filter((f) => f === pdfjs.OPS.paintImageXObject).length;
    }
    await task.destroy();
    text = text.replace(/\s+/g, ' ');
    expect(text.replace(/ /g, '')).toContain('PHOTOS');
    for (const x of ['EXAMPLE GARAGE LLC', 'Hyundai Sonata 2016', 'TESTVIN0000000001', '20/12/2026 – 25/12/2026', 'Photos: 27', 'FRONT BRAKE PADS', '04:15']) expect(text, x).toContain(x);
    expect(text).not.toContain('SECRET');
    expect(text).not.toContain('28/12/2026');
    expect(text.match(/Image unavailable/g)).toHaveLength(1);
    expect(text.match(/\b\d\d:\d\d\b/g)).toHaveLength(27);
    expect(drawn).toBe(26);
  }, 60_000);
});
