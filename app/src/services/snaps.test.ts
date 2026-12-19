import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { notesInItems, notesToParts } from '../domain/noteForward';
import { addItem, updateItem } from './estimate';
import { addNote, setCircleTitle } from './notes';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

const queued: unknown[] = [];
vi.mock('./waOutbox', () => ({ queueWa: async (items: { key: string }[], opts: unknown) => (queued.push({ items, opts }), items.map((i) => ({ key: i.key, state: 'queued' }))) }));

const { addSnap, forwardNotes, moveNotes, moveNotesBack, SNAPS, snapNotes } = await import('./snaps');

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  queued.length = 0;
});

const job = () => checkIn({ plate: { emirate: 'DXB', code: 'S', number: String(10000 + Math.floor(Math.random() * 89999)) }, make: 'Kia', model: 'Rio', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });

describe('«Снимки» and notes passed on (v1.19.3)', () => {
  it('a shot is a note of the shots — a photo, or the video as it was taken', async () => {
    await addSnap(new File([new Uint8Array(10)], 'a.mp4', { type: 'video/mp4' }));
    const list = await snapNotes();
    expect(list.map((n) => [n.orderId, n.kind])).toEqual([[SNAPS, 'video']]);
    await expect(addSnap(new File(['x'], 'a.txt', { type: 'text/plain' }))).rejects.toThrow();
  });

  it('moved into a job — that job’s notes; «Отменить» brings them back', async () => {
    const o = await job();
    const a = await addNote(SNAPS, { text: 'scratch on the door' });
    const b = await addNote(SNAPS, { text: 'and the bumper', replyTo: a.id });
    const moved = await moveNotes([a.id, b.id], o.id);
    expect(moved).toHaveLength(2);
    expect((await db.notes.where('orderId').equals(o.id).toArray()).map((n) => n.text).sort()).toEqual(['and the bumper', 'scratch on the door']);
    expect((await db.notes.get(b.id))!.replyTo).toBeUndefined();
    await moveNotesBack(moved);
    expect(await snapNotes()).toHaveLength(2);
  });

  it('each note as it is, in order: words, the photo with its words as caption, a voice message', () => {
    const parts = notesToParts([
      { kind: 'voice', mediaId: 'v1', text: undefined, createdAt: '2026-12-01T10:02:00Z' },
      { kind: 'text', text: ' brake pads ', createdAt: '2026-12-01T10:00:00Z' },
      { kind: 'photo', mediaId: 'p1', text: 'worn', createdAt: '2026-12-01T10:01:00Z' },
      { kind: 'video', mediaId: 'm1', createdAt: '2026-12-01T10:03:00Z' },
    ]);
    expect(parts).toEqual([{ text: 'brake pads' }, { media: 'p1', full: true, caption: 'worn' }, { media: 'v1', voice: true }, { media: 'm1', full: true }]);
  });

  it('forwarded to a chat — sent at once (the person picked the chat), one item with every note', async () => {
    const a = await addNote(SNAPS, { text: 'call the customer' });
    await forwardNotes([a], { chat: '971500000001@c.us', name: 'Ali' });
    expect(queued).toHaveLength(1);
    const q = queued[0] as { items: { chat: string; parts: unknown[] }[]; opts: { confirmed: boolean } };
    expect(q.opts.confirmed).toBe(true);
    expect(q.items[0].chat).toBe('971500000001@c.us');
    expect(q.items[0].parts).toEqual([{ text: 'call the customer' }]);
  });
});

describe('a circle forwarded (#83: «на ватсап чат также как кружки отправлялись»)', () => {
  it('WhatsApp’s round video message, no caption — its title and words a message right after it', () => {
    const parts = notesToParts([
      { kind: 'video', mediaId: 'c1', round: true, title: 'FRONT BRAKE PADS', text: 'left side', createdAt: '2026-12-01T10:00:00Z' },
      { kind: 'video', mediaId: 'c2', round: true, createdAt: '2026-12-01T10:01:00Z' },
      { kind: 'video', mediaId: 'v1', text: 'a video', createdAt: '2026-12-01T10:02:00Z' },
    ]);
    expect(parts).toEqual([{ media: 'c1', full: true, round: true }, { text: 'FRONT BRAKE PADS\nleft side' }, { media: 'c2', full: true, round: true }, { media: 'v1', full: true, caption: 'a video' }]);
  });

  it('more than a queue’s message holds (12 parts) — several, a circle never apart from its title', () => {
    const notes = Array.from({ length: 7 }, (_, i) => ({ kind: 'video' as const, mediaId: `c${i}`, round: true as const, title: `LINE ${i}`, createdAt: `2026-12-01T10:0${i}:00Z` }));
    const items = notesInItems(notes);
    expect(items.map((x) => x.length)).toEqual([12, 2]);
    expect(items[1]).toEqual([{ media: 'c6', full: true, round: true }, { text: 'LINE 6' }]);
    expect(notesInItems([...notes, { kind: 'text', text: 'and', createdAt: '2026-12-01T10:09:00Z' }]).map((x) => x.length)).toEqual([12, 3]);
  });

  it('the title is its line as named now; several messages go one after another, each its own key', async () => {
    const o = await job();
    const line = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
    const circle = await addNote(o.id, { video: new Blob([new Uint8Array(10)], { type: 'video/mp4' }), round: true, seconds: 8 });
    await setCircleTitle(circle.id, { title: 'FRONT BRAKE PADS', line: line.id });
    await updateItem(line.id, { titleEn: 'FRONT BRAKE PADS AND DISCS' });
    const more = [];
    for (let i = 0; i < 11; i++) more.push(await addNote(o.id, { text: `note ${i}` }));
    await forwardNotes([(await db.notes.get(circle.id))!, ...more], { chat: '971500000001@c.us' });
    const sent = queued as { items: { key: string; parts: unknown[] }[] }[];
    expect(sent).toHaveLength(2);
    expect(sent[0].items[0].parts.slice(0, 2)).toEqual([{ media: circle.mediaId, full: true, round: true }, { text: 'FRONT BRAKE PADS AND DISCS' }]);
    expect(sent[0].items[0].parts).toHaveLength(12);
    expect(sent[1].items[0].parts).toEqual([{ text: 'note 10' }]);
    expect(sent[1].items[0].key).toBe(`${sent[0].items[0].key}:2`);
  });
});
