import { describe, expect, it } from 'vitest';
import { onlyOnce } from './waExtra';

describe('a voice message\'s meaning (v1.58.3)', () => {
  it('keeps each line once, without list marks', () => {
    expect(onlyOnce('- Нужны 2 шины на Camry\n• нужны 2 шины на Camry!\n1. Приедет завтра в 10:00')).toBe('Нужны 2 шины на Camry\nПриедет завтра в 10:00');
  });
  it('keeps a number that starts a line', () => {
    expect(onlyOnce('2 tyres 205/55 R16\n450 AED each')).toBe('2 tyres 205/55 R16\n450 AED each');
  });
  it('nothing said — nothing', () => {
    expect(onlyOnce('')).toBeUndefined();
    expect(onlyOnce(' \n - ')).toBeUndefined();
  });
});
