import { describe, expect, it } from 'vitest';
import { needsEnglish, withSaid } from './complaint';

describe('the complaint written by the AI (v1.54)', () => {
  it('offers English only while Russian or Arabic letters are in the field', () => {
    expect(needsEnglish('Стук спереди справа на кочках')).toBe(true);
    expect(needsEnglish('صوت في الفرامل')).toBe(true);
    expect(needsEnglish('Brake noise. A/C not cooling.')).toBe(false);
    expect(needsEnglish('')).toBe(false);
  });

  it('puts what was said after what is there, on a line of its own — not twice', () => {
    expect(withSaid('', 'Knocking from the front right over bumps.')).toBe('Knocking from the front right over bumps.');
    expect(withSaid('Oil change', 'Knocking from the front right over bumps.')).toBe('Oil change\nKnocking from the front right over bumps.');
    expect(withSaid('Oil change\nKnocking from the front right over bumps.', 'knocking from the front right over bumps.')).toBe('Oil change\nKnocking from the front right over bumps.');
    expect(withSaid('Oil change', '  ')).toBe('Oil change');
  });

  it('takes the field over when it was the Russian put in English', () => {
    expect(withSaid('Стучит спереди', 'Knocking at the front.', { replace: true })).toBe('Knocking at the front.');
  });
});
