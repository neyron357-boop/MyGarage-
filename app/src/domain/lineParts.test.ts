import { describe, expect, it } from 'vitest';
import { itemAmounts } from './items';
import { customerHeard, lineParts, partsElsewhere } from './lineParts';
import type { OrderItem } from './types';

let n = 0;
const line = (approvalState: OrderItem['approvalState'], fils: number, over: Partial<OrderItem> = {}): OrderItem => ({ id: `i${++n}`, orderId: 'o', kind: 'part', approvalState, qty: 1, block: 'A', unitPriceFils: fils, vatRateBp: 500, ...over }) as OrderItem;
const keys = (lines: OrderItem[], heard = customerHeard(lines, true)) => lineParts(lines, heard).map((p) => [p.key, p.items.length]);

describe('v1.152 (№19): a job’s lines in parts', () => {
  it('agreed, waiting, new — in that order, each line where it belongs, their order kept', () => {
    const [a, b, c, d] = [line('draft', 100), line('approved', 200), line('pending', 300), line('approved', 400)];
    const parts = lineParts([a, b, c, d], true);
    expect(parts.map((p) => [p.key, p.items.map((i) => i.id)])).toEqual([
      ['agreed', [b.id, d.id]],
      ['waiting', [c.id]],
      ['new', [a.id]],
    ]);
  });

  it('nothing sent, or everything agreed — no headings', () => {
    expect(keys([line('draft', 100), line('draft', 200)])).toEqual([]);
    expect(keys([line('approved', 100), line('approved', 200)])).toEqual([]);
    expect(keys([])).toEqual([]);
  });

  it('all of it waits — its heading alone (since when, «Напомнить»)', () => {
    expect(keys([line('pending', 100), line('pending', 200)])).toEqual([['waiting', 2]]);
  });

  it('a company that is not asked: its drafts are not «new» to anybody — unless something was sent to it', () => {
    const lines = [line('approved', 100), line('draft', 200)];
    expect(customerHeard(lines, false)).toBe(false);
    expect(keys(lines, customerHeard(lines, false))).toEqual([]);
    expect(customerHeard([...lines, line('pending', 50)], false)).toBe(true);
  });

  it('another tab’s lines new to a customer who has the rest of the job — a heading for them alone', () => {
    const [sent, added] = [line('pending', 100), line('draft', 200)];
    expect(keys([added], customerHeard([sent, added], true))).toEqual([['new', 1]]);
    // agreed on this tab, the rest waits elsewhere — nothing to tell apart here
    expect(keys([line('approved', 100)], true)).toEqual([]);
  });

  it('the parts’ sums with the discount are the total to the fils', () => {
    const lines = [line('approved', 33_333, { qty: 3 }), line('pending', 9_999), line('draft', 12_345, { lineOff: { fils: 101 } as never }), line('draft', 0)];
    const off = { ...line('pending', 4_762), kind: 'discount' } as OrderItem;
    const total = [...lines, off].reduce((s, i) => s + itemAmounts(i).gross, 0);
    expect(lineParts(lines, true).reduce((s, p) => s + p.gross, 0) + itemAmounts(off).gross).toBe(total);
    expect(itemAmounts(off).gross).toBeLessThan(0);
    // the discount alone tells nobody anything
    expect(customerHeard([off], true)).toBe(false);
  });
});

describe('v1.154.1: what stands on the job’s other tabs', () => {
  const away = (live: OrderItem[], open: OrderItem[]) => partsElsewhere(live, open, customerHeard(live, true)).map((p) => [p.key, p.items.length]);
  const [asked, added, yes] = [line('pending', 100), line('draft', 50), line('approved', 70)];

  it('sent here, an addition typed after it on another tab — «Новое» is said here too, with its sum', () => {
    expect(away([asked, added], [asked])).toEqual([['new', 1]]);
    expect(partsElsewhere([asked, added], [asked], true)[0].gross).toBe(itemAmounts(added).gross);
  });

  it('all agreed here, the addition waits there; agreed there — nothing to do with it', () => {
    expect(away([yes, asked], [yes])).toEqual([['waiting', 1]]);
    expect(away([asked, yes], [asked])).toEqual([]);
  });

  it('this tab has such a heading of its own, one tab, nothing sent, only the discount — nothing', () => {
    expect(away([added, line('draft', 10)], [added])).toEqual([]);
    expect(away([asked, added, line('draft', 10)], [asked, added])).toEqual([]);
    expect(away([asked, added], [asked, added])).toEqual([]);
    expect(away([asked, line('draft', -10, { kind: 'discount' })], [asked])).toEqual([]);
  });
});
