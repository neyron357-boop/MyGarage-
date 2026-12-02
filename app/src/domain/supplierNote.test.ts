import { describe, expect, it } from 'vitest';
import { copiesToNotes, keptWords, NOTE_MAX } from './supplierNote';

describe('a supplier’s answer into the job’s notes (v1.28)', () => {
  it('an answer that put something on the lines — always', () => {
    expect(copiesToNotes('original', true)).toBe(true);
    expect(copiesToNotes('NA', true)).toBe(true);
  });

  it('a price the rules could not place — yes; a bare word, a bill’s money, a phone — no', () => {
    expect(copiesToNotes('one of them we have for 65, other one checking', false)).toBe(true);
    expect(copiesToNotes('ok wait', false)).toBe(false);
    expect(copiesToNotes('checking', false)).toBe(false);
    expect(copiesToNotes('CAN YOU SEND ME RECEIPT FOR 358 PLZ', false)).toBe(false);
    expect(copiesToNotes('call me 0501234567', false)).toBe(false);
    expect(copiesToNotes('   ', true)).toBe(false);
  });

  it('the words kept as written; a whole pasted list cut', () => {
    expect(keptWords('  1. CAP 45\r\n2. BOTTLE 120  ')).toBe('1. CAP 45\n2. BOTTLE 120');
    const long = keptWords('x'.repeat(NOTE_MAX + 50));
    expect(long.length).toBe(NOTE_MAX);
    expect(long.endsWith('…')).toBe(true);
  });
});
