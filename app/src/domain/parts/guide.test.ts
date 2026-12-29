import { describe, expect, it } from 'vitest';
import { cleanAnswer, cleanQuestions, forbiddenWord, guideQuestions, joinQuestions } from './guide';
import { nameWith, sameName, specDiff, wordsOf } from './spec';
import { PART_WORDS, partWord } from './words';

const asks = (name: string, qty = 1) => guideQuestions({ name, qty }).questions.filter((q) => q.need).map((q) => q.k);

describe('names', () => {
  it('one part in other words, and another part in nearly the same', () => {
    for (const [a, b] of [['FRONT BRAKE PADS', 'Brake pad front'], ['HEADLIGHT LH', 'LEFT HEADLIGHT'], ['ЛЕВАЯ ФАРА', 'HEADLIGHT LH'], ['SHOCK ABSORBERS L&R', 'SHOCK ABSORBER LEFT AND RIGHT']])
      expect(sameName(a, b), `${a} = ${b}`).toBe(true);
    for (const [a, b] of [['FRONT MAIN SEAL', 'REAR MAIN SEAL'], ['HEATER HOSE', 'HEADER HOSE'], ['UPPER ARM', 'LOWER ARM'], ['BRAKE PADS', 'BRAKE DISCS'], ['WATER PUMP', 'WATER PUMP GASKET'], ['ЛЕВАЯ ФАРА', 'ПРАВАЯ ФАРА']])
      expect(sameName(a, b), `${a} ≠ ${b}`).toBe(false);
  });
  it('the place goes where the garage writes it, once', () => {
    expect(nameWith('CONTROL ARM', ['LEFT', 'UPPER', 'FRONT'])).toBe('FRONT UPPER CONTROL ARM LEFT');
    expect(nameWith('SHOCK ABSORBER', ['REAR', 'BOTH'])).toBe('REAR SHOCK ABSORBER LEFT AND RIGHT');
    expect(nameWith('FRONT MAIN SEAL', ['FRONT'])).toBe('FRONT MAIN SEAL');
    expect(wordsOf('Нижний рычаг передний левый').spots).toEqual(['FRONT', 'LEFT', 'LOWER']);
    expect(specDiff({ name: 'FRONT MAIN SEAL', qty: 1 }, { name: 'REAR MAIN SEAL', qty: 2 })).toEqual([{ field: 'spot', a: 'FRONT', b: 'REAR' }, { field: 'qty', a: '1', b: '2' }]);
  });
});

describe('what a name leaves unsaid', () => {
  it('the owner’s examples', () => {
    expect(asks('MAIN SEAL')).toEqual(['end']);
    expect(asks('CONTROL ARM')).toEqual(['end', 'side', 'level']);
    expect(asks('SHOCK ABSORBER')).toEqual(['end', 'side']);
    expect(asks('ENGINE MOUNT')).toEqual(['side']);
    for (const x of ['SENSOR', 'BEARING', 'VALVE', 'HOSE', 'GEAR OIL', 'DRIVE SHAFT', 'ENGINE GASKET']) expect(asks(x), x).toEqual(['which']);
    expect(asks('RADIATOR FAN')).toEqual(['motor']);
    expect(asks('HEADLIGHT')).toEqual(['side', 'lamp']);
    expect(asks('BRAKE PADS')).toEqual(['end']);
    expect(asks('Рычаг подвески')).toEqual(asks('SUSPENSION ARM'));
  });
  it('a typing mistake is asked about as the part it is', () => {
    expect(asks('SHOK ABSORBR')).toEqual(['end', 'side']);
  });
  it('nothing needless: what is said is not asked, a pair has no side', () => {
    expect(asks('FRONT BRAKE PADS')).toEqual([]);
    expect(asks('REAR MAIN SEAL')).toEqual([]);
    expect(asks('FRONT SHOCK ABSORBERS', 2)).toEqual([]);
    expect(asks('SHOCK ABSORBERS', 4)).toEqual([]);
    expect(asks('LED HEADLIGHT LH')).toEqual([]);
    expect(guideQuestions({ name: 'TYRE 265/65 R17', qty: 4 }).questions).toEqual([]);
    expect(guideQuestions({ name: 'LEFT WHATCHAMACALLIT', qty: 1 }).known).toBe(false);
  });
  it('each choice of the tables is said in five languages', () => {
    const names = ['MAIN SEAL', 'CONTROL ARM', 'SENSOR', 'BEARING', 'SEAL', 'GASKET', 'HOSE', 'BELT', 'PUMP', 'VALVE', 'FILTER', 'MOTOR', 'SWITCH', 'LIGHT', 'MOUNT', 'BUSH', 'RADIATOR', 'COMPRESSOR', 'FAN', 'GEAR OIL', 'DRIVE SHAFT', 'TIE ROD', 'HEADLIGHT', 'BRAKE PADS', 'RADIATOR FAN', 'OXYGEN SENSOR', 'ENGINE MOUNT', 'TIRE', 'ENGINE OIL'];
    for (const n of names)
      for (const q of guideQuestions({ name: n, qty: 1 }).questions)
        for (const w of [q.label, ...(q.options ?? []).flatMap((o) => [o.label, ...(o.where ? [o.where] : [])])]) expect(PART_WORDS[w], `${n}: ${w}`).toHaveLength(4);
    expect(partWord('FRONT', 'ru')).toBe('ПЕРЕДНИЙ');
    expect(partWord('SOMETHING ELSE', 'ur')).toBeUndefined();
  });
});

describe('questions from outside', () => {
  it('only a known shape, in limits; numbers, prices and percentages are dropped', () => {
    const q = cleanQuestions(
      [
        { k: 'Bearing place', label: 'Which bearing of the gearbox?', kind: 'pick', role: 'which', options: ['INPUT SHAFT BEARING', { label: 'OUTPUT SHAFT BEARING', where: 'At the propeller shaft' }, 'NONE OF THESE'] },
        { k: 'pn', label: 'Is it 90001-AA1112?', kind: 'pick', options: ['YES', 'NO'] },
        { k: 'x', label: 'Fits 95%?', kind: 'text' },
        { k: 'one', label: 'Only one choice?', kind: 'pick', options: ['A'] },
        { k: 'evil', label: 'Click', kind: 'html' },
        'nonsense',
        null,
      ],
      'ai',
    );
    expect(q).toEqual([{ k: 'bearing_place', label: 'Which bearing of the gearbox?', kind: 'pick', role: 'which', need: true, by: 'ai', options: [{ v: 'input_shaft_bearing', label: 'INPUT SHAFT BEARING' }, { v: 'output_shaft_bearing', label: 'OUTPUT SHAFT BEARING', where: 'At the propeller shaft' }] }]);
    expect([forbiddenWord('205/55 R16'), forbiddenWord('28 TEETH'), forbiddenWord('90001AA111')]).toEqual([false, false, true]);
    expect(cleanQuestions('{}', 'ai')).toEqual([]);
    expect(cleanQuestions(Array.from({ length: 30 }, (_, i) => ({ k: `k${i}`, label: `Question ${i}?`, kind: 'text' })), 'ai')).toHaveLength(6);
  });
  it('an answer is one of the choices, a number in its limits, a short text', () => {
    const [pick] = guideQuestions({ name: 'MAIN SEAL', qty: 1 }).questions;
    expect(cleanAnswer(pick, { v: 'rear' })).toEqual({ v: 'rear', label: 'REAR' });
    expect(cleanAnswer(pick, { v: 'middle' })).toBeUndefined();
    const num = { k: 'l', label: 'Litres?', kind: 'number' as const, role: 'spec' as const, need: true, unit: 'L', min: 1, max: 20 };
    expect([cleanAnswer(num, '7,5')?.label, cleanAnswer(num, 'many'), cleanAnswer(num, 99), cleanAnswer(num, '')]).toEqual(['7.5 L', undefined, undefined, undefined]);
  });
  it('the same thing is not asked twice', () => {
    const spec = { name: 'CONTROL ARM' };
    const own = guideQuestions({ ...spec, qty: 1 }).questions;
    const ai = cleanQuestions([{ k: 'position', label: 'Front or rear arm?', kind: 'pick', role: 'spot', options: ['FRONT', 'REAR'] }, { k: 'bushes', label: 'With bushes or without?', kind: 'pick', role: 'spec', options: ['WITH BUSHES', 'WITHOUT'] }], 'ai');
    expect(joinQuestions(own, ai, spec).map((q) => q.k)).toEqual(['end', 'side', 'level', 'bushes']);
  });
});
