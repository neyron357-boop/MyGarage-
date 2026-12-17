import { describe, expect, it } from 'vitest';
import type { PartAsk } from './types';
import { offerSource, offersInOrder } from './offerSource';

const ask = (over: Partial<PartAsk>): PartAsk => ({ id: 'a1', supplierId: 's1', phone: '971500000001', at: '2026-09-01T08:00:00.000Z', items: [], text: '', via: 'server', ...over });

describe('an offer’s source (v1.93)', () => {
  it('the chat from the message’s own id, the moment from the request’s answer', () => {
    const asks = [ask({ replies: [{ id: 'false_971500000001@c.us_3EB0AA', at: '2026-09-01T09:15:00.000Z', text: '1. 250', lines: 1 }] })];
    expect(offerSource({ msg: 'false_971500000001@c.us_3EB0AA', supplierId: 's1' }, asks)).toEqual({ msg: 'false_971500000001@c.us_3EB0AA', chat: '971500000001@c.us', at: '2026-09-01T09:15:00.000Z' });
  });
  it('an id without its chat — the request’s number; typed by hand — none', () => {
    expect(offerSource({ msg: 'X1', supplierId: 's1' }, [ask({ replies: [{ id: 'X1', at: '2026-09-01T09:15:00.000Z', text: '', lines: 1 }] })])?.chat).toBe('971500000001@c.us');
    expect(offerSource({ supplierId: 's1' }, [ask({})])).toBeUndefined();
  });
  it('lists the cheapest first, no price after, «нет» last', () => {
    const list = [{ id: 'a', costFils: 30000 }, { id: 'b', na: true as const }, { id: 'c' }, { id: 'd', costFils: 20000 }];
    expect(offersInOrder(list).map((o) => o.id)).toEqual(['d', 'a', 'c', 'b']);
  });
});
