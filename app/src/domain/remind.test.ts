import { describe, expect, it } from 'vitest';
import { freshCars, isSelfRemind, leftToSelf, remindKey, type RemindFacts } from './remind';
import type { Task } from './today';
import { waAutoOf } from './waAuto';
import { clientsHour, clientsUntil, modeOf, ruleOf, waSelfOf, withMode, type SelfOp } from './waSelf';

const H = 3_600_000;
const D = 24 * H;
const NOW = Date.parse('2027-03-10T09:00:00.000Z'); // 13:00 Dubai
const iso = (ms: number) => new Date(ms).toISOString();
const on = (op: SelfOp, more: object = {}, self: object = {}) => waAutoOf({ self: { ops: { [op]: { on: true, since: iso(NOW - 5 * D), ...more } }, ...self } } as never);
const facts: RemindFacts = { company: false, shut: false, here: false, copy: false };
const task = (x: Partial<Task>): Task => ({ kind: 'followUp', key: 'k', vehicleId: 'v1', customerId: 'c1', orderId: 'o1', at: iso(NOW - H), late: false, ...x });

describe('the customers’ reminders on «Авто» (v1.124)', () => {
  it('nothing goes by itself until it is picked; picked — from that moment on', () => {
    const s = waAutoOf(undefined);
    expect(modeOf(s, 'remind.follow')).toBe('ask');
    expect(isSelfRemind(s, task({}), facts, NOW)).toBe(false);
    const x = withMode(s, 'remind.follow', 'self', iso(NOW));
    expect(x.section).toEqual({});
    expect(x.self.ops).toEqual({ 'remind.follow': { on: true, since: iso(NOW) } });
    // picked again — its moment stays; put back and picked later — a new one
    const s2 = waAutoOf({ self: x.self } as never);
    expect(withMode(s2, 'remind.follow', 'self', iso(NOW + D)).self.ops!['remind.follow']!.since).toBe(iso(NOW));
    const s3 = waAutoOf({ self: withMode(s2, 'remind.follow', 'ask').self } as never);
    expect(withMode(s3, 'remind.follow', 'self', iso(NOW + D)).self.ops!['remind.follow']!.since).toBe(iso(NOW + D));
    // the other operations keep no moment
    expect(withMode(s, 'boss.expense', 'self').self.ops).toEqual({ 'boss.expense': { on: true } });
  });

  it('what was due before it, or long ago — the person’s', () => {
    const s = on('remind.follow');
    expect(isSelfRemind(s, task({ at: iso(NOW - H) }), facts, NOW)).toBe(true);
    expect(isSelfRemind(s, task({ at: iso(NOW - 6 * D) }), facts, NOW)).toBe(false);
    expect(isSelfRemind(on('remind.follow', { since: iso(NOW - 30 * D) }), task({ at: iso(NOW - 6 * D) }), facts, NOW)).toBe(false);
    // a rule with no moment (kept by hand) sends nothing
    expect(isSelfRemind(on('remind.follow', { since: undefined }), task({}), facts, NOW)).toBe(false);
  });

  it('not while all is paused; not of a car here, a copy, a closed customer; a company — as its switch says', () => {
    const s = on('remind.follow');
    expect(isSelfRemind(on('remind.follow', {}, { paused: true }), task({}), facts, NOW)).toBe(false);
    for (const x of [{ here: true }, { copy: true }, { shut: true }, { company: true }]) expect(isSelfRemind(s, task({}), { ...facts, ...x }, NOW)).toBe(false);
    expect(isSelfRemind(on('remind.follow', { company: true }), task({}), { ...facts, company: true }, NOW)).toBe(true);
    expect(ruleOf(on('remind.booking'), 'remind.booking').company).toBe(true);
    // a debt, a statement, what was declined: never
    for (const kind of ['debt', 'statement', 'declined', 'answer'] as const) expect(isSelfRemind(s, task({ kind }), facts, NOW)).toBe(false);
  });

  it('a booking’s eve: not of one made the same afternoon; back in «Зам» if it did not go by a quarter to six', () => {
    const s = on('remind.booking');
    const at = Date.parse('2027-03-10T13:00:00.000Z');
    const x = task({ kind: 'bookedTomorrow', at: iso(at) });
    expect(isSelfRemind(s, x, { ...facts, made: iso(at - 2 * D) }, at + 60_000)).toBe(true);
    expect(isSelfRemind(s, x, { ...facts, made: iso(at - H) }, at + 60_000)).toBe(false);
    expect(leftToSelf(s, x, facts, at - 3 * H)).toBe(true);
    expect(leftToSelf(s, x, facts, at + 40 * 60_000)).toBe(true);
    expect(leftToSelf(s, x, facts, at + 50 * 60_000)).toBe(false);
  });

  it('a company’s cars: only those with something new, whatever lay there before', () => {
    const due = (vehicleId: string, days: number) => ({ vehicleId, key: 'oil' as const, dueAt: iso(NOW + 7 * D + days * D), lastAt: '2026-09-01T00:00:00.000Z' });
    const x = task({ kind: 'service', vehicleId: '', at: iso(NOW - 40 * D), dues: [due('old', -40), due('new', -1), due('soon', 3)] });
    const s = on('remind.service');
    expect(freshCars(x, ruleOf(s, 'remind.service').since, NOW)).toEqual(['new']);
    expect(isSelfRemind(s, x, { ...facts, company: true }, NOW)).toBe(true);
    // the person's car among them: the line stays in «Зам»
    expect(leftToSelf(s, x, { ...facts, company: true }, NOW)).toBe(false);
    expect(leftToSelf(s, { ...x, dues: [due('new', -0.5)] }, { ...facts, company: true }, NOW)).toBe(true);
  });

  it('keys: the same on every device, another for a booking moved or a service done again; as the server takes them', () => {
    const b = task({ kind: 'bookedTomorrow' });
    const one = remindKey(b, { bookedFor: '2027-03-11T06:00:00.000Z' });
    expect(one).toBe(remindKey({ ...b }, { bookedFor: '2027-03-11T06:00:00.000Z' }));
    expect(one).not.toBe(remindKey(b, { bookedFor: '2027-03-11T10:00:00.000Z' }));
    const s = task({ kind: 'service', dues: [{ vehicleId: 'a', key: 'oil', dueAt: iso(NOW), lastAt: '1' }, { vehicleId: 'b', key: 'oil', dueAt: iso(NOW), lastAt: '1' }] });
    expect(remindKey(s)).toBe(remindKey({ ...s, dues: [...s.dues!].reverse() }));
    expect(remindKey(s, { cars: ['a'] })).not.toBe(remindKey(s));
    for (const k of [one, remindKey(s), remindKey(task({ kind: 'mulkiya', expires: '2027-04-01' })), remindKey(task({}))]) expect(k).toMatch(/^[A-Za-z0-9:._@-]{3,200}$/);
  });

  it('the hours customers are written to: their own, the wait inside them', () => {
    const s = waSelfOf({});
    const at = (h: number, m = 0) => Date.parse(`2027-03-10T00:00:00+04:00`) + h * H + m * 60_000;
    expect([at(9, 59), at(10), at(19, 59), at(20)].map((x) => clientsHour(s, x))).toEqual([false, true, true, false]);
    expect(clientsHour(s, at(19, 50), 15)).toBe(false);
    const any = waSelfOf({ clients: { from: 0, to: 0, max: 3 } });
    expect(clientsHour(any, at(3))).toBe(true);
    // the same day all the same: past midnight «tomorrow» is another day
    expect(clientsHour(any, at(23, 50), 15)).toBe(false);
    expect([clientsUntil(s, at(3)), clientsUntil(any, at(3)), clientsUntil(any, at(23, 59))]).toEqual([at(20), at(24), at(24)]);
    expect(clientsUntil(waSelfOf({ clients: { from: 1200, to: 120, max: 3 } }), at(21))).toBe(at(24));
    expect(waSelfOf({ clients: { from: 'x', max: 0 } as never }).clients).toEqual({ from: 600, to: 1200, max: 10 });
  });
});
