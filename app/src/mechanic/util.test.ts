import { describe, expect, it } from 'vitest';
import type { Part, Question } from './types';
import { allSaid, answers, attrsShown, clock, inOrder, numbersDiffer, parseLink, qtyOf, saidOf, simple, spotsIn, toneOf, uid, wantOf, voiceType, weakPin, when, withSpots } from './util';

const ask = (more: Partial<Question> = {}): Question => ({ k: 'end', label: 'Front or rear?', labelIn: '', kind: 'pick', need: true, options: [{ v: 'front', label: 'FRONT' }, { v: 'rear', label: 'REAR' }], ...more }) as Question;
const part = (more: Partial<Part> = {}): Part => ({ id: 'a', ver: 1, mark: 'm', name: 'MAIN SEAL', status: 'awaiting', questions: [], attrs: [], ...more }) as unknown as Part;

describe('the link', () => {
  it('six letters of the garage and sixteen of the link', () => {
    expect(parseLink('#Gr4ge7ABCDEFGH12345678')).toEqual({ g: 'Gr4ge7', k: 'ABCDEFGH12345678' });
  });
  it('cut on the way or something else — none', () => {
    for (const x of ['', '#', '#Gr4ge7', '#Gr4ge7ABCDEFGH1234567', '#Gr4ge7ABCDEFGH123456789', '#Gr4ge7ABCDEFGH1234567/']) expect(parseLink(x)).toBeUndefined();
  });
});

describe('small things', () => {
  it('a name of its own the server takes', () => {
    const a = uid();
    expect(a).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    expect(uid()).not.toBe(a);
  });
  it('the time is Dubai’s, over midnight too', () => {
    expect(when('2026-12-29T09:05:00.000Z')).toBe('29/12/2026, 13:05');
    expect(when('2026-12-31T21:30:00.000Z')).toBe('01/01/2027, 01:30');
    expect(when('x')).toBe('');
    expect(clock(61.7)).toBe('1:01');
  });
  it('a PIN the server refuses is refused at once', () => {
    for (const p of ['1111', '1234', '4321', '7890', '000000']) expect(weakPin(p)).toBe(true);
    for (const p of ['4826', '1122', '1357']) expect(weakPin(p)).toBe(false);
  });
  it('a quantity', () => {
    expect(qtyOf('2')).toBe(2);
    expect(qtyOf('1,5')).toBe(1.5);
    for (const x of ['', '0', '-1', 'two', '1000']) expect(qtyOf(x)).toBeUndefined();
  });
  it('the numbers are compared without dashes and spaces; none — nothing to compare', () => {
    expect(numbersDiffer('AB123-45C00', 'ab12345c00')).toBe(false);
    expect(numbersDiffer('AB123-45C00', 'AB777-45C00')).toBe(true);
    expect(numbersDiffer('', 'AB777-45C00')).toBe(false);
  });
  it('what an iPhone can record', () => {
    expect(voiceType((x) => x === 'audio/mp4', true)).toBe('audio/mp4');
    expect(voiceType(() => true, false)).toBe('audio/webm;codecs=opus');
    expect(voiceType(() => false, true)).toBe('');
  });
});

describe('the place in the name', () => {
  it('goes where the garage writes it', () => {
    expect(withSpots('CONTROL ARM', ['LEFT', 'FRONT', 'LOWER'])).toBe('FRONT LOWER CONTROL ARM LEFT');
    expect(withSpots('FRONT LOWER CONTROL ARM LEFT', ['FRONT', 'LOWER', 'RIGHT'])).toBe('FRONT LOWER CONTROL ARM RIGHT');
    expect(withSpots('CONTROL ARM LEFT AND RIGHT', ['LEFT'])).toBe('CONTROL ARM LEFT');
    expect(withSpots('SHOCK ABSORBER', ['RIGHT', 'LEFT'])).toBe('SHOCK ABSORBER LEFT AND RIGHT');
  });
  it('a name without places keeps its words', () => {
    expect(withSpots('NUT AND BOLT', [])).toBe('NUT AND BOLT');
    expect(spotsIn('AFRONTED THING')).toEqual([]);
  });
});

describe('questions', () => {
  it('a choice is one of those given; a number is in its limits', () => {
    expect(answers(ask(), 'rear')).toBe(true);
    expect(answers(ask(), 'side')).toBe(false);
    expect(answers(ask(), undefined)).toBe(false);
    const n = ask({ kind: 'number', options: undefined, min: 30, max: 120 });
    expect(answers(n, '70')).toBe(true);
    expect(answers(n, '70,5')).toBe(true);
    expect(answers(n, '700')).toBe(false);
    expect(answers(n, '')).toBe(false);
  });
  it('nothing to confirm until what is needed is said', () => {
    const p = part({ status: 'clarify', questions: [ask(), ask({ k: 'sensor', need: false })] });
    expect(allSaid(p, {})).toBe(false);
    expect(allSaid(p, { end: 'rear' })).toBe(true);
    expect(allSaid(p, { end: 'rear', sensor: 'nonsense' })).toBe(false);
    expect(saidOf(p, { end: 'rear', sensor: '' })).toEqual({ end: 'rear' });
  });
});

describe('where a part stands', () => {
  it('those waiting for him come first, the rest in the garage’s order', () => {
    const list = (['ordered', 'verified', 'awaiting', 'received', 'confirmed', 'clarify'] as const).map((status) => part({ id: status, status }));
    expect(inOrder(list).map((p) => p.id)).toEqual(['awaiting', 'clarify', 'received', 'verified', 'ordered', 'confirmed']);
    expect(wantOf(part({ status: 'ordered' }))).toBe('none');
  });
  it('confirmed together — only those with nothing to answer', () => {
    expect(simple(part())).toBe(true);
    expect(simple(part({ status: 'clarify', questions: [ask()] }))).toBe(false);
    expect(simple(part({ questions: [ask({ need: false })] }))).toBe(false);
    expect(simple(part({ status: 'received' }))).toBe(false);
  });
  it('colours', () => {
    expect([toneOf(part({ status: 'clarify' })), toneOf(part()), toneOf(part({ status: 'wrong' })), toneOf(part({ status: 'later' as Part['status'] }))]).toEqual(['orange', 'yellow', 'red', 'grey']);
  });
  it('an answer already in the name is not said twice', () => {
    expect(attrsShown(part({ name: 'REAR MAIN SEAL', attrs: ['REAR', 'WITH SENSOR'] }))).toEqual(['WITH SENSOR']);
  });
});
