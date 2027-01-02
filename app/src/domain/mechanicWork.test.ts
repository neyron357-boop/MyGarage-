import { describe, expect, it } from 'vitest';
import { mayGoBack, mechanicSaid, nextWorkStep, onWorkList, workLines, workShut } from './mechanicWork';
import type { OrderItem, Stage } from './types';

const line = (p: Partial<OrderItem>) => ({ kind: 'labor', approvalState: 'approved', done: false, ...p }) as OrderItem;
const at = (stage: Stage, more = {}) => ({ stage, ...more });

describe('a mechanic’s steps', () => {
  it('go one after another, never into an agreement, a handover, a closing', () => {
    const done = [line({ done: true })];
    const seen: Stage[] = ['intake'];
    for (let s = nextWorkStep(at('intake'), done); s; s = nextWorkStep(at(s.to), done)) seen.push(s.to);
    expect(seen).toEqual(['intake', 'diagnostics', 'in_progress', 'quality_check', 'ready']);
    expect(nextWorkStep(at('awaiting_parts'), done)?.to).toBe('in_progress');
    for (const s of ['booked', 'awaiting_approval', 'ready', 'delivered', 'closed', 'cancelled'] as Stage[]) expect(nextWorkStep(at(s), done)).toBeUndefined();
  });
  it('wait for lines agreed, and for all of them done', () => {
    expect(nextWorkStep(at('diagnostics'), [line({ approvalState: 'pending' })])?.waits).toBe('stageErr.nothingApproved');
    expect(nextWorkStep(at('in_progress'), [line({}), line({ done: true })])?.waits).toBe('stageErr.workNotDone');
    expect(nextWorkStep(at('in_progress'), [line({ approvalState: 'declined' }), line({ done: true })])?.waits).toBeUndefined();
  });
  it('a job locked or given back is left as it is', () => {
    for (const o of [at('in_progress', { locked: { at: 'x' } }), at('in_progress', { deliveredAt: 'x' }), at('in_progress', { archivedAt: 'x' }), at('closed')]) {
      expect(workShut(o)).toBe(true);
      expect(nextWorkStep(o, [line({ done: true })])).toBeUndefined();
    }
    expect(onWorkList(at('in_progress', { locked: { at: 'x' } }))).toBe(true);
    expect(onWorkList(at('booked'))).toBe(false);
    expect(onWorkList(at('ready'))).toBe(true);
  });
});

describe('a check that found a fault, lines not agreed, his word for the manager', () => {
  it('back into work from the check and from «ready», while the job is open', () => {
    expect((['in_progress', 'quality_check', 'ready', 'delivered'] as Stage[]).filter((s) => mayGoBack(at(s)))).toEqual(['quality_check', 'ready']);
    expect(mayGoBack(at('ready', { locked: { at: 'x' } }))).toBe(false);
  });
  it('agreed lines are the work; not agreed yet — apart; refused — not at all', () => {
    const { agreed, waiting } = workLines((['approved', 'draft', 'pending', 'declined', 'cancelled'] as const).map((approvalState) => line({ id: approvalState, approvalState })));
    expect([agreed.map((i) => i.id), waiting.map((i) => i.id)]).toEqual([['approved'], ['draft', 'pending']]);
  });
  it('«Механик: готово» stands over «В работе» alone', () => {
    expect(mechanicSaid(at('ready'), { kind: 'work' })).toBe('ready');
    expect(mechanicSaid(at('quality_check'), { kind: 'inspect' })).toBe('quality_check');
    for (const kind of ['waitPay', 'needPrice', 'refused'] as const) expect(mechanicSaid(at('ready'), { kind })).toBeUndefined();
    expect(mechanicSaid(at('ready'), { kind: 'work', hold: { reason: 'part', at: 'x', on: 'work' } as never })).toBeUndefined();
    expect(mechanicSaid(at('in_progress'), { kind: 'work' })).toBeUndefined();
  });
});
