import { describe, expect, it } from 'vitest';
import { placeFresh, scrollsItself, stepsToRestore, type Place } from './place';

/** A moment in Dubai (UTC+4) as ms. */
const dubai = (day: string, hm: string) => Date.parse(`${day}T${hm}:00+04:00`);

const step = (path: string, key: string, scroll?: number) => {
  const [pathname, q] = path.split('?');
  return { pathname, search: q ? `?${q}` : '', hash: '', key, scroll };
};

const place = (at: number, steps = [step('/', 'a'), step('/orders/o1', 'b', 420)], shell: Place['shell'] = 'phone'): Place => ({ v: 1, at, shell, steps });

describe('placeFresh — the same working day (v1.21)', () => {
  it('left this morning, opened in the afternoon: back where it was', () => {
    expect(placeFresh(dubai('2026-12-01', '09:10'), dubai('2026-12-01', '17:40'))).toBe(true);
  });
  it('left in the evening, opened the next morning: a new day on the board', () => {
    expect(placeFresh(dubai('2026-12-01', '19:30'), dubai('2026-12-02', '08:00'))).toBe(false);
  });
  it('past midnight, less than two hours: still the place', () => {
    expect(placeFresh(dubai('2026-12-01', '23:40'), dubai('2026-12-02', '00:50'))).toBe(true);
    expect(placeFresh(dubai('2026-12-01', '22:30'), dubai('2026-12-02', '00:40'))).toBe(false);
  });
  it('nothing written, or a time from the future: no place', () => {
    const now = dubai('2026-12-01', '12:00');
    expect(placeFresh(0, now)).toBe(false);
    expect(placeFresh(Number.NaN, now)).toBe(false);
    expect(placeFresh(now + 3_600_000, now)).toBe(false);
  });
});

describe('stepsToRestore — which screens open again', () => {
  const now = dubai('2026-12-01', '15:00');
  const at = dubai('2026-12-01', '14:00');
  it('opened at the first address: the phone gets its whole stack, the one in front last', () => {
    const steps = stepsToRestore(place(at), '/', true, now);
    expect(steps?.map((s) => s.pathname)).toEqual(['/', '/orders/o1']);
    expect(steps?.[1].scroll).toBe(420);
  });
  it('iOS reloading the screen it was left on: the screens under it come back too', () => {
    expect(stepsToRestore(place(at), '/orders/o1', true, now)?.length).toBe(2);
    const tab = place(at, [step('/', 'a'), step('/orders/o1?tab=notes', 'b')]);
    expect(stepsToRestore(tab, '/orders/o1?tab=notes', true, now)?.length).toBe(2);
  });
  it('opened at another address (a notification tapped): that address, nothing brought back', () => {
    expect(stepsToRestore(place(at), '/orders/o2', true, now)).toBeNull();
  });
  it('a computer — or a place written by the other layout — gets only the screen in front', () => {
    expect(stepsToRestore(place(at), '/', false, now)?.map((s) => s.pathname)).toEqual(['/orders/o1']);
    expect(stepsToRestore(place(at, [step('/money?tab=cash', 'm')], 'desk'), '/', true, now)?.map((s) => s.search)).toEqual(['?tab=cash']);
  });
  it('yesterday’s place, a broken one or none: the app starts as it always did', () => {
    expect(stepsToRestore(place(dubai('2026-11-30', '18:00')), '/', true, now)).toBeNull();
    expect(stepsToRestore(null, '/', true, now)).toBeNull();
    expect(stepsToRestore({ v: 2, at, shell: 'phone', steps: [] }, '/', true, now)).toBeNull();
    expect(stepsToRestore({ v: 1, at, shell: 'phone', steps: [{ pathname: 'orders', search: '', hash: '', key: 'x' }] }, '/', true, now)).toBeNull();
  });
  it('a deep stack keeps its last twelve screens', () => {
    const many = Array.from({ length: 20 }, (_, i) => step(`/orders/o${i}`, `k${i}`));
    const steps = stepsToRestore(place(at, many), '/', true, now);
    expect(steps?.length).toBe(12);
    expect(steps?.[11].pathname).toBe('/orders/o19');
  });
});

describe('scrollsItself — screens that place themselves', () => {
  it('a chat opens at its newest message: its scroll is not brought back', () => {
    expect(scrollsItself('/whatsapp/chat/123%40lid', '')).toBe(true);
    expect(scrollsItself('/orders/o1', '?tab=notes')).toBe(true);
    expect(scrollsItself('/notes', '')).toBe(true);
  });
  it('lists and a job: they are', () => {
    expect(scrollsItself('/', '')).toBe(false);
    expect(scrollsItself('/orders/o1', '')).toBe(false);
    expect(scrollsItself('/money', '?tab=ledger')).toBe(false);
  });
});
