import { describe, expect, it } from 'vitest';
import { partsByJob, partsSummary, partWait } from './partsBoard';

const today = '2026-12-01';
const part = (orderId: string, status: string | undefined, o: { orderedAt?: string; expectedAt?: string } = {}) => ({ orderId, procurementStatus: status as never, ...o });

describe('«Запчасти» smarter (v1.19.8)', () => {
  it('a part’s wait: its day passed — late; no day and a week since ordered — late', () => {
    expect(partWait(part('a', 'ordered', { orderedAt: '2026-11-29T10:00:00Z', expectedAt: '2026-11-30' }), today)).toEqual({ orderedDays: 2, pastDays: 1, late: true });
    expect(partWait(part('a', 'ordered', { expectedAt: '2026-12-01' }), today).late).toBe(false);
    expect(partWait(part('a', 'in_transit', { orderedAt: '2026-11-20T10:00:00Z' }), today)).toEqual({ orderedDays: 11, late: true });
    expect(partWait(part('a', 'ordered', { orderedAt: '2026-11-29T10:00:00Z' }), today).late).toBe(false);
    expect(partWait(part('a', undefined), today).late).toBe(false);
  });

  it('by job: a late one first, then a car on the ground; all here — ready for the work', () => {
    const orders = new Map([
      ['booked', { id: 'booked', stage: 'booked', arrivedAt: '2026-11-01' }],
      ['here', { id: 'here', stage: 'in_progress', arrivedAt: '2026-11-28' }],
      ['late', { id: 'late', stage: 'in_progress', arrivedAt: '2026-11-30' }],
      ['done', { id: 'done', stage: 'in_progress', arrivedAt: '2026-11-15' }],
    ] as never) as never;
    const items = [part('booked', undefined), part('here', undefined), part('late', 'ordered', { expectedAt: '2026-11-28' }), part('late', undefined), part('done', 'received')];
    const g = partsByJob(items, orders, today);
    expect(g.map((x) => x.orderId)).toEqual(['late', 'done', 'here', 'booked']);
    expect(g[0].parts.map((p) => p.procurementStatus ?? 'needed')).toEqual(['needed', 'ordered']);
    expect(g.find((x) => x.orderId === 'done')!.ready).toBe(true);
    expect(partsSummary(items, today)).toEqual({ needed: 3, ordered: 1, late: 1, today: 1, ready: 1 });
  });
});
