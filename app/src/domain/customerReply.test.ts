import { describe, expect, it } from 'vitest';
import { aiAnswerOf, carsAsked, needsAnswer, readCustomerAnswer, whichJob, type AskedJob } from './customerReply';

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

describe('v1.110: which of the customer’s jobs his words are about (D2)', () => {
  const camry: AskedJob = { id: 'a', number: 431, make: 'Toyota', model: 'Camry', plate: { code: 'K', number: '12345' }, sums: [42000] };
  const patrol: AskedJob = { id: 'b', number: 432, make: 'Nissan', model: 'Patrol', plate: { code: 'Q', number: '54321' }, sums: [125000] };
  const prado: AskedJob = { id: 'c', number: 433, make: 'Toyota', model: 'Land Cruiser Prado', plate: { code: '', number: '777' }, sums: [42000, 90050] };
  const two = [camry, patrol];
  const which = (text: string, jobs = two, more: { quote?: string; before?: string } = {}) => {
    const w = whichJob({ text, ...more }, jobs);
    return w.kind === 'one' ? w.id : w.kind;
  };

  it('a bare «ok» of two cars — ambiguous; of one — that one', () => {
    for (const t of ['ok', 'Yes please', 'تمام', 'да', 'no', 'all ok', 'всё хорошо']) expect(which(t)).toBe('ambiguous');
    expect(which('ok', [camry])).toBe('a');
  });

  it('named by the model, the make, the plate, the job’s number, the sum as written', () => {
    for (const t of ['ok camry', 'Camry go ahead', 'ok for the Toyota', 'ok K 12345', 'k12345 ok', '12345 ok', '431 ok', 'job no. 431 ok', 'ok 420', '420 AED ok', '420.00 yes', 'камри да', 'كامري تمام']) expect([t, which(t)]).toEqual([t, 'a']);
    for (const t of ['1,250 ok', '1250 yes', 'ok 1250.00', 'yes 1250dhs', '1250/- ok', 'باترول تمام', 'по патролу да', '٥٤٣٢١ ok']) expect([t, which(t)]).toEqual([t, 'b']);
  });

  it('the make of two of three, a sum of two — nothing told apart; a word of one model — that one', () => {
    const three = [camry, patrol, prado];
    expect(which('toyota ok', three)).toBe('ambiguous');
    expect(which('420 ok', three)).toBe('ambiguous');
    expect(which('prado ok', three)).toBe('c');
    expect(which('landcruiser prado ok', three)).toBe('c');
    expect(which('toyota 900.50 ok', three)).toBe('c');
  });

  it('two signs of different jobs — ambiguous', () => {
    expect(which('camry 1250 ok')).toBe('ambiguous');
    expect(which('camry yes, patrol no')).toBe('ambiguous');
    expect(which('ok camry', two, { quote: 'Hello Omar! Quotation for your Nissan Patrol (Dubai Q 54321), job no. 432:' })).toBe('ambiguous');
  });

  it('both, all the cars', () => {
    for (const t of ['both ok', 'ok both', 'all cars go ahead', 'yes all', 'да, обе', 'обе машины делайте', 'все', 'كلها تمام']) expect([t, which(t)]).toEqual([t, 'all']);
    // Of three «both» says nothing sure; a car named with «all» — all of that car.
    expect(which('both ok', [camry, patrol, prado])).toBe('ambiguous');
    expect(which('camry all of it ok')).toBe('a');
  });

  it('the quoted message is our quote of that job', () => {
    const quote = 'Hello Omar! Quotation for your Toyota Camry (Dubai K 12345), job no. 431:\n\n• FRONT BRAKE PADS × 1 — 420.00 AED';
    expect(which('ok', two, { quote })).toBe('a');
    expect(which('all ok', two, { quote })).toBe('a');
    // Something of ours that names no car — nothing.
    expect(which('ok', two, { quote: 'Thank you!' })).toBe('ambiguous');
  });

  it('a bare number — only when our «which car?» was the last thing we wrote', () => {
    const before = 'Hello Omar! You replied “Ok” — which car is it for?\n\n1. Toyota Camry · K 12345 — 420.00 AED\n2. Nissan Patrol · Q 54321 — 1,250.00 AED\n\nReply with the number, or “all”.';
    expect(whichJob({ text: '1', before }, two)).toEqual({ kind: 'one', id: 'a', rest: '' });
    expect(whichJob({ text: '2 yes', before }, two)).toEqual({ kind: 'one', id: 'b', rest: 'yes' });
    expect(whichJob({ text: '1 and 2', before }, two)).toEqual({ kind: 'all', rest: '' });
    expect(whichJob({ text: 'both', before }, two)).toEqual({ kind: 'all', rest: '' });
    expect(which('camry', two, { before })).toBe('a');
    expect(which('3', two, { before })).toBe('ambiguous');
    expect(which('1')).toBe('ambiguous');
    // A list of lines is not our question, whatever its sums.
    expect(carsAsked('1. BRAKE PADS — 420.00 AED\n2. OIL — 1,250.00 AED', two)).toBeUndefined();
  });

  it('the car taken out of his words — the answer is read', () => {
    const rest = (t: string) => readCustomerAnswer(whichJob({ text: t }, two).rest, lines);
    expect(rest('ok for camry')).toEqual({ kind: 'all' });
    expect(rest('Camry 420 AED go ahead please')).toEqual({ kind: 'all' });
    expect(rest('patrol not now')).toEqual({ kind: 'none' });
    expect(rest('camry only pads')).toMatchObject({ kind: 'some', agree: ['p', 'l'] });
    expect(rest('not camry')).toEqual({ kind: 'unknown' });
    expect(rest('обе машины делайте')).toEqual({ kind: 'all' });
  });
});
