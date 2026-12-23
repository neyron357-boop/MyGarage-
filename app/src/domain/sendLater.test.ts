import { describe, expect, it } from 'vitest';
import { laterAt, laterChoices, laterStart } from './sendLater';

const at = (s: string) => Date.parse(s);

describe('send later (v0.91.7, #76)', () => {
  it('the moments offered: in 30 min, an hour, two; this evening while ahead; tomorrow morning — in Dubai', () => {
    // 10:00 in Dubai.
    const now = at('2026-11-27T06:00:00Z');
    const c = laterChoices(now);
    expect(c.map((x) => x.key)).toEqual(['in30', 'in60', 'in120', 'evening', 'morning']);
    expect(new Date(c[3].at).toISOString()).toBe('2026-11-27T14:00:00.000Z');
    expect(new Date(c[4].at).toISOString()).toBe('2026-11-28T05:00:00.000Z');
    // 17:45 in Dubai: 18:00 is too close — not offered.
    expect(laterChoices(at('2026-11-27T13:45:00Z')).map((x) => x.key)).toEqual(['in30', 'in60', 'in120', 'morning']);
    // 23:30 in Dubai (the next day in Dubai is still «tomorrow» from its own date).
    const late = laterChoices(at('2026-11-27T19:30:00Z'));
    expect(new Date(late.find((x) => x.key === 'morning')!.at).toISOString()).toBe('2026-11-28T05:00:00.000Z');
  });

  it('v1.110: at night «in the morning» is the morning ahead — not a day later — and stands first', () => {
    const iso = (now: string) => laterChoices(at(now)).map((x) => [x.key, new Date(x.at).toISOString()]);
    // 01:30 in Dubai: 9:00 of the same day.
    expect(iso('2026-11-27T21:30:00Z')[0]).toEqual(['morning', '2026-11-28T05:00:00.000Z']);
    // 21:00 in Dubai: tomorrow's 9:00, first of all.
    expect(iso('2026-11-27T17:00:00Z')[0]).toEqual(['morning', '2026-11-28T05:00:00.000Z']);
    // 19:59: the working day is not over — last, as it was.
    expect(iso('2026-11-27T15:59:00Z').at(-1)).toEqual(['morning', '2026-11-28T05:00:00.000Z']);
    // 07:30: today's 9:00, in its usual place; 08:45 — too close, the next morning.
    expect(iso('2026-11-28T03:30:00Z').at(-1)).toEqual(['morning', '2026-11-28T05:00:00.000Z']);
    expect(iso('2026-11-28T04:45:00Z').at(-1)).toEqual(['morning', '2026-11-29T05:00:00.000Z']);
  });

  it('a time typed for today or tomorrow; past or not a time — none', () => {
    const now = at('2026-11-27T06:00:00Z');
    expect(new Date(laterAt('today', '14:30', now)!).toISOString()).toBe('2026-11-27T10:30:00.000Z');
    expect(new Date(laterAt('tomorrow', '8:05', now)!).toISOString()).toBe('2026-11-28T04:05:00.000Z');
    expect(laterAt('today', '09:00', now)).toBeUndefined();
    expect(laterAt('today', '25:00', now)).toBeUndefined();
    expect(laterAt('today', 'soon', now)).toBeUndefined();
  });

  it('the field starts an hour ahead, on a quarter, in Dubai', () => {
    expect(laterStart(at('2026-11-27T06:07:00Z'))).toBe('11:15');
    expect(laterStart(at('2026-11-27T06:00:00Z'))).toBe('11:00');
  });
});
