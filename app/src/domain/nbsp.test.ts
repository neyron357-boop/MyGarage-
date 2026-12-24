import { describe, expect, it } from 'vitest';
import { keepDots, keepGrade, keepNumbers, keepShort, keepTogether, NBSP } from './nbsp';

const nb = (s: string) => s.replace(/_/g, NBSP);

describe('keepNumbers (design audit 02/12, С6)', () => {
  it('keeps the thousands of a number together', () => {
    expect(keepNumbers('Пора менять ремень ГРМ, 90 000 км')).toBe(nb('Пора менять ремень ГРМ, 90_000_км'));
    expect(keepNumbers('1 250 000')).toBe(nb('1_250_000'));
  });
  it('keeps a number with its unit or noun', () => {
    expect(keepNumbers('1 машина · 1 заказ')).toBe(nb('1_машина · 1_заказ'));
    expect(keepNumbers('Карта · VAT 5.71 AED · Съёмник')).toBe(nb('Карта · VAT_5.71_AED · Съёмник'));
    expect(keepNumbers('просрочен 1 д')).toBe(nb('просрочен 1_д'));
  });
  it('leaves separators and long words free to wrap', () => {
    expect(keepNumbers('02/12/2026 · Пора менять')).toBe('02/12/2026 · Пора менять');
    expect(keepNumbers('Toyota Camry 2018')).toBe('Toyota Camry 2018');
    expect(keepNumbers('')).toBe('');
  });
});

describe('keepTogether', () => {
  it('turns every space into a no-break one', () => {
    expect(keepTogether('+971 52 555 1212')).toBe(nb('+971_52_555_1212'));
  });
});

describe('keepDots, keepGrade (v1.123)', () => {
  it('«·» goes with what follows it, a figure with the word before it', () => {
    expect(keepDots('Карта · Съёмник')).toBe(nb('Карта ·_Съёмник'));
    expect(keepDots('ждёт ответа · 1 ч')).toBe(nb('ждёт ответа_·_1 ч'));
    expect(keepDots('без точки')).toBe('без точки');
  });
  it('an oil grade is one word; other hyphens break as they did', () => {
    expect(keepGrade('МОТОРНОЕ МАСЛО 5W-30')).toBe('МОТОРНОЕ МАСЛО 5W\u2060-\u206030');
    expect(keepGrade('INV-2026-9999, Механик-электрик')).toBe('INV-2026-9999, Механик-электрик');
  });
});

describe('keepShort', () => {
  it('a short word goes with the next one', () => {
    expect(keepShort('останутся в истории и на месте')).toBe('останутся в истории и на месте');
    expect(keepShort('В работе')).toBe('В работе');
  });
});
