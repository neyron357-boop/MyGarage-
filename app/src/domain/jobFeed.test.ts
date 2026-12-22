import { describe, expect, it } from 'vitest';
import { feedCounts, isKey, jobFeed, kindOfNote, smallSums } from './jobFeed';
import type { HistoryEntry, HistoryWhat } from './jobHistory';
import type { JobNote } from './types';

const T = (hm: string, day = '2026-12-20') => new Date(`${day}T${hm}:00+04:00`).toISOString();
let k = 0;
const e = (what: HistoryWhat, hm: string, more: Partial<HistoryEntry> = {}, day?: string): HistoryEntry => ({ id: `e${++k}`, at: T(hm, day), what, ...more });
const n = (hm: string, more: Partial<JobNote> = {}, day?: string): JobNote => ({ id: `n${++k}`, orderId: 'o', kind: 'text', text: 'pads', createdAt: T(hm, day), ...more });
const photo = (hm: string, more: Partial<JobNote> = {}, day?: string) => n(hm, { kind: 'photo', text: undefined, mediaId: `m${++k}`, ...more }, day);

describe('v1.108: a job’s history as one feed', () => {
  it('the newest day first, in it the newest first; what decides something — rows, the little changes — one row, last', () => {
    const quote = e('quote', '12:00', { ref: '1', fils: 50000 });
    const pay = e('payment', '15:00', { fils: 50000 });
    const old = e('created', '09:00', {}, '2026-12-18');
    const small = [e('added', '10:00', { names: ['A', 'B', 'C'] }), e('changed', '10:05'), e('changed', '10:20'), e('done', '14:00', { names: ['A'] }), e('mechanic', '14:30')];
    const note = n('13:00');
    const days = jobFeed([note], [old, ...small, quote, pay]);
    expect(days.map((d) => d.day)).toEqual(['2026-12-20', '2026-12-18']);
    expect(days[0].items.map((x) => x.k)).toEqual(['entry', 'note', 'entry', 'small']);
    expect(days[0].items[0].id).toBe(pay.id);
    const last = days[0].items[3];
    expect(last.k === 'small' && last.fold).toBe(true);
    expect(last.k === 'small' && last.list.map((x) => x.what)).toEqual(['mechanic', 'done', 'changed', 'changed', 'added']);
    expect(last.k === 'small' && smallSums(last.list)).toEqual({ added: 3, changed: 2, done: 1, other: 1 });
  });

  it('one or two little changes of a day are shown as they are', () => {
    const [d] = jobFeed([], [e('added', '10:00', { names: ['A'] }), e('done', '11:00', { names: ['A'] })]);
    expect(d.items).toHaveLength(1);
    expect(d.items[0].k === 'small' && d.items[0].fold).toBe(false);
  });

  it('photos taken in a row are one row of pictures, as they were taken; a while later, or the AI’s — another', () => {
    const a = [photo('10:00'), photo('10:02'), photo('10:09'), photo('10:40')];
    const chat = photo('10:41', { ai: { from: 'client', span: '10:30–10:41', msgs: ['x'] } });
    const [d] = jobFeed([...a, chat], []);
    expect(d.items.map((x) => (x.k === 'shots' ? x.notes.map((y) => y.id) : x.k))).toEqual([[chat.id], [a[3].id], [a[0].id, a[1].id, a[2].id]]);
  });

  it('the photos the AI kept with its note stand under it — not as rows of their own; the note gone, they stand by themselves', () => {
    const ai = { from: 'client' as const, span: '10:02–10:20', msgs: ['m'] };
    const note = n('10:20', { ai, text: 'wants original pads' });
    const p1 = photo('10:22', { ai, replyTo: note.id });
    const p2 = photo('10:21', { ai, replyTo: note.id, text: 'the light on the panel' });
    const [d] = jobFeed([note, p1, p2], []);
    expect(d.items).toHaveLength(1);
    expect(d.items[0].k === 'note' && d.items[0].shots?.map((x) => x.id)).toEqual([p2.id, p1.id]);
    const [left] = jobFeed([p1, p2], []);
    expect(left.items.flatMap((x) => (x.k === 'shots' ? x.notes.map((y) => y.id) : [x.id])).sort()).toEqual([p1.id, p2.id].sort());
    // an own answer is a row of its own, its quote says what it answers
    const own = n('12:00');
    const answer = n('12:05', { replyTo: own.id });
    expect(jobFeed([own, answer], [])[0].items.map((x) => x.id)).toEqual([answer.id, own.id]);
  });

  it('a chip shows one kind — its little changes where they were, none folded', () => {
    const asked = e('asked', '11:00', { names: ['NOOR'] });
    const got = [e('parts', '12:00', { names: ['PADS'], word: 'received' }), e('parts', '12:30', { names: ['DISC'], word: 'received' }), e('outsource', '12:40', { names: ['WASH'] })];
    const said = n('11:30', { said: { by: 'supplier', who: 'NOOR', supplierId: 's', msg: 'm' } });
    const days = jobFeed([said, n('11:40')], [asked, ...got, e('payment', '13:00', { fils: 100 })], 'suppliers');
    expect(days[0].items.map((x) => x.k)).toEqual(['small', 'note', 'entry']);
    expect(days[0].items[0].k === 'small' && !days[0].items[0].fold && days[0].items[0].list).toHaveLength(3);
  });

  it('whose a thing is: the notes by who said them, a report by where it went', () => {
    expect(kindOfNote({ said: { by: 'supplier', who: 'A', supplierId: 's', msg: 'm' } })).toBe('suppliers');
    expect(kindOfNote({ ai: { from: 'client', span: '', msgs: [] } })).toBe('client');
    expect(kindOfNote({ ai: { from: 'work', span: '', msgs: [] } })).toBe('garage');
    expect(kindOfNote({ rating: { stars: 5 } })).toBe('client');
    expect(kindOfNote({})).toBe('notes');
    const counts = feedCounts([n('10:00')], [e('group', '11:00', { word: 'client' }), e('group', '11:01', { word: 'work' }), e('invoice', '12:00')]);
    expect([counts.get('notes'), counts.get('client'), counts.get('garage'), counts.get('money'), counts.get('lines')]).toEqual([1, 1, 1, 1, undefined]);
  });

  it('what «Готово» agreed by itself goes with the little changes; the customer’s own yes is a row', () => {
    expect(isKey({ what: 'agreed', via: 'at_invoice' })).toBe(false);
    expect(isKey({ what: 'agreed', via: 'in_person' })).toBe(true);
    expect(isKey({ what: 'group', word: 'work' })).toBe(false);
    expect(isKey({ what: 'group', word: 'client' })).toBe(true);
  });
});
