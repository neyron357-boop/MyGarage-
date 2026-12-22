import { describe, expect, it } from 'vitest';
import { jobGallery } from './jobGallery';
import type { DamageMark, JobNote, Media, OrderItem } from './types';

const m = (id: string, ownerType: Media['ownerType'], slot: string, hm: string, more: Partial<Media> = {}): Media =>
  ({ id, ownerType, ownerId: more.ownerId ?? 'x', slot, kind: 'photo', mime: 'image/jpeg', size: 1, sha256: '', locked: false, createdAt: `2026-12-20T${hm}:00.000Z`, ...more }) as Media;

describe('v1.108: a job’s photos and videos in one place', () => {
  const items = [{ id: 'i1', kind: 'part', titleEn: 'FRONT BRAKE PADS', titleRu: '', mediaIds: ['p1', 'p3'] }] as unknown as OrderItem[];
  const marks = [{ id: 'k1', inspectionId: 'a', view: 'front', x: 0, y: 0, type: 'dent', mediaId: 'd1', more: ['d2'] }] as unknown as DamageMark[];
  const notes = [
    { id: 'n1', orderId: 'o', kind: 'photo', mediaId: 'n1m', createdAt: '2026-12-20T10:00:00.000Z' },
    { id: 'n2', orderId: 'o', kind: 'video', round: true, seconds: 21, mediaId: 'n2m', createdAt: '2026-12-20T11:00:00.000Z' },
    { id: 'n3', orderId: 'o', kind: 'photo', mediaId: 'n3m', text: 'the light', ai: { from: 'client', span: '', msgs: [] }, createdAt: '2026-12-20T09:00:00.000Z' },
    { id: 'n4', orderId: 'o', kind: 'voice', mediaId: 'n4m', createdAt: '2026-12-20T09:30:00.000Z' },
  ] as unknown as JobNote[];
  const media = [
    m('c1', 'vehicle', 'cover', '08:00'),
    m('v1', 'vehicle', 'vin', '08:01'),
    m('u1', 'vehicle', 'mulkiya_back', '08:02'),
    m('o1', 'order', 'odometer', '08:03'),
    m('r1', 'order', 'obd_report', '08:04', { kind: 'pdf' }),
    m('p1', 'item', 'photo', '08:05', { ownerId: 'i1' }),
    m('p2', 'item', 'diagram', '08:06', { ownerId: 'i1' }),
    m('p3', 'item', 'other', '08:07', { ownerId: 'i1' }),
    m('p4', 'item', 'receipt', '08:08', { ownerId: 'i1' }),
    m('a1', 'inspection', 'front_left', '08:09', { takenAt: '2026-12-20T07:00:00.000Z' }),
    m('s1', 'inspection', 'signature', '08:10', { kind: 'signature' }),
    m('d1', 'inspection', 'damage', '08:11'),
    m('d2', 'inspection', 'damage', '08:12'),
    m('n1m', 'note', 'photo', '10:00'),
    m('n2m', 'note', 'video', '11:00', { kind: 'video', poster: true }),
    m('n3m', 'note', 'photo', '09:00'),
    m('n4m', 'note', 'voice', '09:30', { kind: 'audio' }),
  ];

  it('each by what it is of, the newest first — no diagrams, receipts, reports, signatures, recordings', () => {
    const out = jobGallery({ media, notes, items, marks, lang: 'en', titles: new Map([['n2', 'BRAKE DISC']]) });
    expect(out.map((x) => [x.id, x.kind])).toEqual([
      ['n2m', 'notes'],
      ['n1m', 'notes'],
      ['n3m', 'chats'],
      ['d2', 'damage'],
      ['d1', 'damage'],
      ['p3', 'parts'],
      ['p1', 'parts'],
      ['o1', 'papers'],
      ['u1', 'papers'],
      ['v1', 'papers'],
      ['c1', 'car'],
      ['a1', 'car'],
    ]);
    const circle = out[0];
    expect(circle).toMatchObject({ video: true, round: true, poster: true, seconds: 21, title: 'BRAKE DISC' });
    expect(out.find((x) => x.id === 'n3m')?.title).toBe('the light');
    expect(out.find((x) => x.id === 'p1')?.title).toBe('FRONT BRAKE PADS');
  });

  it('nothing taken — nothing', () => expect(jobGallery({ media: [], notes: [], items: [], marks: [], lang: 'en' })).toEqual([]));
});
