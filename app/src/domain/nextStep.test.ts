import { describe, expect, it } from 'vitest';
import type { Phase } from './flow';
import type { JobStatus } from './jobStatus';
import { nextStep, nowOrder, pricesMissing, type NextFacts } from './nextStep';
import type { OrderItem } from './types';

/* v1.149 (the owner: «Номер 16 вариант 1»): the black button of the customer's card — the job's own next step. */
const step = (phase: Phase, f: Partial<NextFacts> = {}) => nextStep({ phase, unpriced: 0, reach: true, ...f });

describe('the next step of a job, as one button outside it', () => {
  it('each step of the job says its own', () => {
    expect(step('booked')).toBe('arrived');
    expect(step('look')).toBe('add');
    expect(step('price', { unpriced: 2 })).toBe('price');
    expect(step('price')).toBe('toClient');
    expect(step('wait', { quote: true })).toBe('remind');
    expect(step('work')).toBe('finish');
    expect(step('pay', { invoiced: true })).toBe('pay');
    expect(step('debt', { invoiced: true })).toBe('pay');
    expect(step('out', { invoiced: true })).toBe('collect');
  });
  it('told the car is ready — the keys next, not the same words again', () => {
    expect(step('out', { invoiced: true, told: true })).toBe('handOver');
    // refused: nothing was invoiced, nobody is told «ready»
    expect(step('out')).toBe('handOver');
  });
  it('nobody to write to — no reminder and no call to come', () => {
    expect(step('wait', { reach: false, quote: true })).toBe('open');
    expect(step('out', { reach: false, invoiced: true })).toBe('handOver');
  });
  it('something new beside a quote that waits — its price, then the new quote; never a «yes» to the old sum (v1.154.1)', () => {
    expect(step('wait', { quote: true, fresh: 1 })).toBe('toClient');
    expect(step('wait', { quote: true, fresh: 2, unpriced: 1 })).toBe('price');
    expect(step('wait', { quote: true, fresh: 1, locked: true })).toBe('open');
    expect(step('wait', { quote: true, fresh: 1, chosenThere: true })).toBe('open');
    // nothing new — as before
    expect(step('wait', { quote: true, fresh: 0 })).toBe('remind');
  });
  it('the car gone with its original, or not here by hand — nobody is called to come for it (v1.154.1)', () => {
    expect(step('out', { invoiced: true, away: true })).toBe('handOver');
    // the money of a car gone is still taken
    expect(step('pay', { invoiced: true, away: true })).toBe('pay');
  });
  it('waits, but no quote of ours is out — the job itself', () => {
    expect(step('wait')).toBe('open');
  });
  it('chosen on the job: options are with him, the job is locked', () => {
    expect(step('price', { chosenThere: true })).toBe('open');
    expect(step('price', { locked: true, unpriced: 1 })).toBe('open');
    expect(step('look', { locked: true })).toBe('open');
  });
  it('the invoice open for changes — «Готово» saves them, no quote again', () => {
    expect(step('price', { amending: true })).toBe('finish');
    expect(step('price', { amending: true, unpriced: 1 })).toBe('price');
  });
  it('gone and cancelled — nothing to do', () => {
    expect(step('closed')).toBeUndefined();
    expect(step('cancelled')).toBeUndefined();
  });
});

describe('which of his cars is on top', () => {
  const s = (o: Partial<JobStatus>): { status: JobStatus } => ({ status: { kind: 'work', tab: 'mech', where: 'here', late: false, since: '2026-12-20T08:00:00Z', ...o } as JobStatus });
  it('the manager’s move, then those here before those to come, the late, the longest waiting', () => {
    const toCome = s({ tab: 'away', where: 'away' as JobStatus['where'] });
    const inWork = s({});
    const late = s({ tab: 'client', late: true });
    const older = s({ since: '2026-12-10T08:00:00Z' });
    const mine = s({ tab: 'me', since: '2026-12-30T08:00:00Z' });
    expect(nowOrder([toCome, inWork, late, older, mine])).toEqual([mine, late, older, inWork, toCome]);
  });
  it('the list given is not moved', () => {
    const list = [s({}), s({ tab: 'me' })];
    const was = [...list];
    nowOrder(list);
    expect(list).toEqual(was);
  });
});

describe('lines whose price stops the quote', () => {
  const line = (o: Partial<OrderItem>): OrderItem => ({ id: 'i', orderId: 'o', kind: 'part', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: 0, vatRateBp: 500, approvalState: 'draft', createdAt: '2026-12-20T08:00:00Z', ...o }) as OrderItem;
  it('a priced line, a declined one and a discount do not', () => {
    expect(pricesMissing([line({}), line({ unitPriceFils: 5000 }), line({ approvalState: 'declined' }), line({ kind: 'discount' })])).toBe(1);
  });
});
