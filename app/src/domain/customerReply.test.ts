import { describe, expect, it } from 'vitest';
import { aiAnswerOf, needsAnswer, readCustomerAnswer } from './customerReply';

const lines = [
  { id: 'p', name: 'FRONT BRAKE PADS' },
  { id: 'd', name: 'FRONT BRAKE DISCS' },
  { id: 'l', name: 'LABOR CHARGE: FRONT BRAKE PADS, FRONT BRAKE DISCS', labour: true },
];

describe('the customer’s answer to the quote (audit 27/11)', () => {
  it('yes in any of the garage’s languages — all; no — none', () => {
    for (const t of ['yes', 'Ok', 'ok bro', 'Go ahead please', 'تمام', 'ماشي', 'haan', 'theek hai', 'Да', 'делайте', 'ok 👍', 'Okay thanks']) expect(readCustomerAnswer(t, lines)).toEqual({ kind: 'all' });
    for (const t of ['no', 'Not now', 'لا', 'нет', 'не надо']) expect(readCustomerAnswer(t, lines)).toEqual({ kind: 'none' });
  });

  it('some by name: only the pads; without the discs', () => {
    expect(readCustomerAnswer('only pads', lines)).toEqual({ kind: 'some', agree: ['p', 'l'], refuse: ['d'] });
    // The labour charge goes with the parts agreed, whatever its words.
    expect(readCustomerAnswer('ok without discs', lines)).toEqual({ kind: 'some', agree: ['p', 'l'], refuse: ['d'] });
    expect(readCustomerAnswer('без дисков', lines)).toMatchObject({ kind: 'some', refuse: ['d'] });
    expect(readCustomerAnswer('только колодки', lines)).toMatchObject({ kind: 'some', agree: ['p', 'l'] });
  });

  it('an option by its number, only when options were sent', () => {
    expect(readCustomerAnswer('option 2', lines, 2)).toEqual({ kind: 'option', option: 2 });
    expect(readCustomerAnswer('2', lines, 2)).toEqual({ kind: 'option', option: 2 });
    expect(readCustomerAnswer('вариант 1', lines, 3)).toEqual({ kind: 'option', option: 1 });
    expect(readCustomerAnswer('2', lines, 0).kind).not.toBe('option');
    expect(readCustomerAnswer('option 5', lines, 2).kind).not.toBe('option');
  });

  it('a question or anything else — nothing proposed', () => {
    expect(readCustomerAnswer('how much without discs?', lines)).toEqual({ kind: 'question' });
    expect(readCustomerAnswer('ok but why so expensive?', lines)).toEqual({ kind: 'question' });
    expect(readCustomerAnswer('I will call you', lines)).toEqual({ kind: 'unknown' });
    expect(readCustomerAnswer('yes tomorrow', lines)).toEqual({ kind: 'unknown' });
    expect(readCustomerAnswer('', lines)).toEqual({ kind: 'unknown' });
  });
});

describe('v1.49: the AI’s reading of an answer the rules could not read (AI audit Н6)', () => {
  const lines = [
    { id: 'pads', name: 'FRONT BRAKE PADS' },
    { id: 'discs', name: 'FRONT BRAKE DISCS' },
    { id: 'labour', name: 'LABOR CHARGE: REPLACE FRONT BRAKE PADS', labour: true },
  ];
  it('sure — all, none, or the lines it names; the labour charge goes with the parts agreed', () => {
    expect(aiAnswerOf({ kind: 'all', agree: [], refuse: [], confidence: 0.9 }, lines)).toEqual({ kind: 'all' });
    expect(aiAnswerOf({ kind: 'none', agree: [], refuse: [], confidence: 0.9 }, lines)).toEqual({ kind: 'none' });
    expect(aiAnswerOf({ kind: 'some', agree: [1], refuse: [2], confidence: 0.9 }, lines)).toEqual({ kind: 'some', agree: ['pads', 'labour'], refuse: ['discs'] });
    // none agreed: the labour charge refused with them
    expect(aiAnswerOf({ kind: 'some', agree: [], refuse: [1, 2], confidence: 0.9 }, lines)).toEqual({ kind: 'some', agree: [], refuse: ['pads', 'discs', 'labour'] });
  });
  it('not sure, a question, numbers the quote has not — nothing proposed', () => {
    expect(aiAnswerOf({ kind: 'all', agree: [], refuse: [], confidence: 0.6 }, lines)).toBeUndefined();
    expect(aiAnswerOf({ kind: 'question', agree: [], refuse: [], confidence: 0.95 }, lines)).toBeUndefined();
    expect(aiAnswerOf({ kind: 'some', agree: [7], refuse: [], confidence: 0.95 }, lines)).toBeUndefined();
    expect(aiAnswerOf(undefined, lines)).toBeUndefined();
  });
});

describe('v1.49: a customer’s message that waits for an answer (AI audit Н11)', () => {
  const m = (text: string, type = 'chat', me = false) => ({ text, type, me });
  it('a question, a request, something told, a voice message — waits', () => {
    expect(needsAnswer(m('when will my car be ready?'))).toBe(true);
    expect(needsAnswer(m('кузов стучит справа сзади'))).toBe(true);
    expect(needsAnswer(m('متى تكون السيارة جاهزة؟'))).toBe(true);
    expect(needsAnswer(m('', 'ptt'))).toBe(true);
  });
  it('«ok», thanks, a sticker, a bare photo, the garage’s own — does not', () => {
    for (const t of ['ok', 'OK 👍', 'thanks bro', 'Thank you', 'спасибо', 'شكرا', 'yes please', 'ok thanks'])
      expect(needsAnswer(m(t))).toBe(false);
    expect(needsAnswer(m('', 'sticker'))).toBe(false);
    expect(needsAnswer(m('', 'image'))).toBe(false);
    expect(needsAnswer(m('when ready?', 'chat', true))).toBe(false);
  });
});
