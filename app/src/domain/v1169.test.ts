import { describe, expect, it } from 'vitest';
import { carPlan, CHECK_DAYS, dueNow, nextByCustomer, type ServiceDue } from './regularService';
import { todayTasks, type OpenJob, type PastJob } from './today';
import { todoForeign, todoSays, todoToSay, todoTranslated } from './todos';
import type { Todo } from './types';

/* v1.169 — the owner's notes №11, №14, №15 of 02/01/2027. Every name, car and day is made up. */

const NOW = '2026-11-12T08:00:00.000Z';
const past = (id: string, closedAt: string, p: Partial<PastJob['order']> = {}): PastJob => ({ order: { id, vehicleId: 'v9', customerId: 'c9', closedAt, outcome: 'completed', ...p }, items: [], hasPhone: true });
const open = (over: Partial<OpenJob> = {}, order: object = {}): OpenJob => ({ order: { id: 'o1', vehicleId: 'v9', customerId: 'c9', stageChangedAt: NOW, stage: 'diagnostics', ...order } as OpenJob['order'], phase: 'work', items: [], ...over });
const asks = (list: PastJob[], here: OpenJob[] = []) => todayTasks({ open: here, past: list, vehicles: new Map(), warnHours: 2, alertHours: 24, now: NOW }).filter((t) => t.kind === 'followUp').map((t) => t.orderId);

describe('№15: «Как машина?» — once a car, about its last visit, not while it is here', () => {
  it('two visits within the fortnight — the last one is asked about', () => {
    expect(asks([past('a', '2026-11-02T08:00:00.000Z'), past('b', '2026-11-08T08:00:00.000Z')])).toEqual(['b']);
    // the last one a day old: not asked about the one before it either
    expect(asks([past('a', '2026-11-02T08:00:00.000Z'), past('b', '2026-11-11T08:00:00.000Z')])).toEqual([]);
  });
  it('asked after it left, by its other paper — not again', () => {
    expect(asks([past('a', '2026-11-06T08:00:00.000Z', { followedUpAt: '2026-11-10T08:00:00.000Z' }), past('b', '2026-11-06T09:00:00.000Z')])).toEqual([]);
    expect(asks([past('a', '2026-10-20T08:00:00.000Z', { followedUpAt: '2026-10-24T08:00:00.000Z' }), past('b', '2026-11-06T09:00:00.000Z')])).toEqual(['b']);
  });
  it('here again — not asked; a copy of the job or a car that has left does not count as here', () => {
    const left = [past('a', '2026-11-06T08:00:00.000Z')];
    expect(asks(left, [open()])).toEqual([]);
    // a copy whose car left with the first paper — not here; one whose car stands here — here
    expect(asks(left, [open({ carLeft: true }, { copyOf: 'a' })])).toEqual(['a']);
    expect(asks(left, [open({}, { copyOf: 'a' })])).toEqual([]);
    expect(asks(left, [open({}, { stage: 'delivered' })])).toEqual(['a']);
    expect(asks(left, [open({ carLeft: true })])).toEqual(['a']);
  });
});

describe('№14: every customer has a reminder ahead', () => {
  const at = (day: string) => `${day}T08:00:00.000Z`;
  const visit = { at: at('2026-06-01') };
  it('a car whose oil was never changed here — a check-up half a year after its last visit', () => {
    const plan = carPlan(new Map(), { now: at('2026-11-25'), visit });
    expect(plan).toMatchObject([{ key: 'check', every: CHECK_DAYS, lastAt: visit.at, state: 'soon' }]);
    expect(dueNow(plan)).toHaveLength(1);
    expect(carPlan(new Map(), { now: at('2026-08-01'), visit })[0].state).toBe('ok');
    // forgotten for a year — nobody is reminded for ever
    expect(carPlan(new Map(), { now: at('2027-07-01'), visit })).toEqual([]);
    expect(carPlan(new Map(), { now: at('2026-11-25') })).toEqual([]);
  });
  it('its oil known, or another service sooner — no check-up; only one years away — the check-up first', () => {
    const now = at('2026-08-01');
    expect(carPlan(new Map([['oil', [{ at: visit.at }]]]), { now, visit }).map((d) => d.key)).toEqual(['oil']);
    expect(carPlan(new Map([['ac', [{ at: at('2025-09-01') }]]]), { now, visit }).map((d) => d.key)).toEqual(['ac']);
    expect(carPlan(new Map([['tyres', [{ at: visit.at }]]]), { now, visit }).map((d) => d.key)).toEqual(['check', 'tyres']);
  });
  it('who is next — a customer a line by the nearest day; who is due already or has the car here — not in it', () => {
    const d = (dueAt: string, state: ServiceDue['state'] = 'ok') => ({ key: 'oil', dueAt, state }) as ServiceDue;
    const car = (id: string, who: string, plan: ServiceDue[], more: { hereJob?: string; due?: unknown[] } = {}) => ({ id, customer: { id: who }, plan, due: [], ...more });
    const list = nextByCustomer([
      car('1', 'fleet', [d('2026-12-20')]),
      car('2', 'fleet', [d('2026-12-10')]),
      car('3', 'omar', [d('2026-12-15')]),
      car('4', 'late', [d('2026-11-01', 'due')], { due: [1] }),
      car('5', 'late', [d('2026-12-01')]),
      car('6', 'here', [d('2026-12-01')], { hereJob: 'o' }),
    ]);
    expect(list.map((x) => [x.car.customer.id, x.car.id, x.cars])).toEqual([['fleet', '2', 2], ['omar', '3', 1]]);
  });
});

describe('№11: a thing to do in the language of the device', () => {
  const x = (text: string, over: Partial<Todo> = {}): Todo => ({ id: 't', text, kind: 'ask', createdAt: NOW, ...over });
  it('which are to be put into it — the AI’s, not what was typed by hand', () => {
    expect(todoForeign(x('Отправить Omar инвойс за Camry'), 'en')).toBe(true);
    expect(todoForeign(x('Send Omar the invoice for Camry'), 'en')).toBe(false);
    expect(todoForeign(x('Send Omar the invoice for Camry'), 'ru')).toBe(true);
    expect(todoForeign(x('Отправить Omar invoice Nissan Patrol'), 'ru')).toBe(false);
    expect(todoForeign(x('Купить свечи', { kind: 'hand' }), 'en')).toBe(false);
  });
  it('shown in it once it was; its words put right since — as they are now', () => {
    const said = x('Купить 2 свечи', { other: { en: { text: 'Buy 2 spark plugs', of: 'Купить 2 свечи' } } });
    expect([todoSays(said, 'en'), todoSays(said, 'ru'), todoToSay(said, 'en')]).toEqual(['Buy 2 spark plugs', 'Купить 2 свечи', false]);
    const fixed = { ...said, text: 'Купить 4 свечи' };
    // two devices, two languages: a line foreign to both keeps both — neither takes the other's away
    const both = x('Send Рашид the invoice', { other: { en: { text: 'Send Rashid the invoice', of: 'Send Рашид the invoice' }, ru: { text: 'Отправить Рашиду инвойс', of: 'Send Рашид the invoice' } } });
    expect([todoToSay(both, 'en'), todoToSay(both, 'ru')]).toEqual([false, false]);
    // the AI's line written anew by hand — as typed
    expect(todoForeign(x('Позвонить после обеда', { typed: true }), 'en')).toBe(false);
    expect([todoSays(fixed, 'en'), todoToSay(fixed, 'en')]).toEqual(['Купить 4 свечи', true]);
  });
  it('a translation is taken whole: in the language asked for, with the same numbers', () => {
    const t = x('Отправить 2 инвойса до 18:00');
    expect(todoTranslated(t, 'Send 2 invoices by 18:00', 'en')).toBe('Send 2 invoices by 18:00');
    expect(todoTranslated(t, 'Send invoices by 18:00', 'en')).toBeUndefined();
    expect(todoTranslated(t, 'Send 2 инвойса by 18:00', 'en')).toBeUndefined();
    expect(todoTranslated(t, '', 'en')).toBeUndefined();
  });
});
