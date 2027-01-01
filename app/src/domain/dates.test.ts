import { describe, expect, it } from 'vitest';
import { dubaiDate, untilNextDay } from './dates';

describe('the day of the garage ends at its midnight (v1.164.1)', () => {
  it('so many ms are left of it — whatever the device’s own day is', () => {
    expect(untilNextDay(new Date('2027-01-15T15:00:00+04:00'))).toBe(9 * 3600_000);
    expect(untilNextDay(new Date('2027-01-15T23:59:59.500+04:00'))).toBe(500);
    // (at midnight itself — a whole day; 21:00 UTC is the next day here already)
    expect(untilNextDay(new Date('2027-01-16T00:00:00+04:00'))).toBe(24 * 3600_000);
    expect(untilNextDay(new Date('2026-12-31T21:00:00Z'))).toBe(23 * 3600_000);
  });

  it('by then it is the next day', () => {
    const now = new Date('2026-12-31T19:12:13.014Z');
    const then = now.getTime() + untilNextDay(now);
    expect([dubaiDate(new Date(then - 1)), dubaiDate(new Date(then))]).toEqual(['2026-12-31', '2027-01-01']);
  });
});
