import { describe, expect, it } from 'vitest';
import { cleanNote, emptyNote, idleNote, shownNotes } from './noteWorth';
import type { JobNote } from './types';

const n = (id: string, text: string, x: Partial<JobNote> = {}): JobNote => ({ id, orderId: 'o', kind: 'text', text, createdAt: '2026-12-20T08:00:00.000Z', ai: { from: 'work', span: '10:00–10:05' }, ...x }) as JobNote;

describe('v1.140 (№34): the AI’s notes that say nothing', () => {
  it('empty and not', () => {
    for (const t of ['none', 'garage', 'Прислали 3 фото', 'Механик прислал фото машины.', 'Customer sent 2 photos', 'Garage sent a video to the group.', 'm3 sent a photo', '']) expect([t, emptyNote(t)]).toEqual([t, true]);
    for (const t of ['Прислали фото суппорта', 'Sent photos of the damaged bumper', 'Нет тормозов', 'Garage sent the quotation', 'Прислал 3 фото, течёт радиатор', 'Мастерская закрыта в пятницу']) expect([t, emptyNote(t)]).toEqual([t, false]);
  });
  it('a sentence with something in it is never empty, however like the app’s own letter it is', () => {
    const real = [
      'Смета по заказу №412 согласована, клиент просит скидку до 1500',
      'По заказу №412 клиент отказался от бампера, смета 1200 устраивает',
      'Заказ №412 готов к выдаче, осталась мойка и 350 AED доплаты',
      'Заказ №412 в работе — ждём насос до среды',
      'Customer called, approved the quotation for job no. 412 at 1,500',
      'Job no. 412 — done except the rear bumper, painter needs 2 more days',
      'The garage attached the statement of account; the customer disputes 500 AED',
      'Механик заменил колодки и прислал 3 фото.',
      'Клиент согласен на ремонт и прислал фото',
      'Клиент отказался и отправил фото машины',
      'Customer approved the repair and sent a photo',
      'Radiator leaking mechanic sent 2 photos',
      'Job #412\nRadiator leaking, order a new one',
      '№ заказа: 412\nКлиент отказался от бампера',
    ];
    for (const t of real) expect([t, idleNote(t)]).toEqual([t, false]);
    const list = real.map((t, k) => n(String(k), t));
    expect(shownNotes(list)).toBe(list);
    expect(idleNote('Job #412 · Ready')).toBe(true);
  });
  it('the marks of the messages are not for the reader', () => {
    expect(cleanNote('Pads are worn [m3], order new (m1, m2).')).toBe('Pads are worn, order new.');
    // a bolt's size, a model — not marks
    for (const t of ['Болт ступицы (M12) сорван', 'Need nuts (M8, M10)', 'Model (M4) — front pads']) expect(cleanNote(t)).toBe(t);
  });
  it('left out of the feed; its photos stay; one with a proposal or answered stays; a person’s own words always', () => {
    const list = [n('a', 'none'), n('p', '', { kind: 'photo', mediaId: 'x', replyTo: 'a', text: undefined }), n('b', 'none', { ai: { from: 'work', span: '', found: [{ name: 'PADS', kind: 'part' }] } }), n('c', 'garage'), n('r', 'what?', { ai: undefined, replyTo: 'c' }), n('h', 'none', { ai: undefined })];
    const out = shownNotes(list);
    expect(out.map((x) => x.id)).toEqual(['p', 'b', 'c', 'r', 'h']);
    expect(out[0]!.replyTo).toBeUndefined();
    const same = [n('k', 'Front pads done')];
    expect(shownNotes(same)).toBe(same);
  });
  it('a picture under the app’s own report — without its words', () => {
    expect(shownNotes([n('p', 'Job #412 · Ready', { kind: 'photo', mediaId: 'x' })])[0]!.text).toBeUndefined();
  });
});
