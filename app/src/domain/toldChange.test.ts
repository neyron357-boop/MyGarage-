import { describe, expect, it } from 'vitest';
import { isTold, toldChanged } from './toldChange';
import type { OrderItem } from './types';

const line = (x: Partial<OrderItem> = {}) => ({ id: 'i', orderId: 'o', kind: 'part', block: 'A', titleEn: 'ENGINE MOUNT', titleRu: 'ОПОРА', qty: 2, unit: 'pcs', unitPriceFils: 10000, vatRateBp: 500, approvalState: 'pending', ...x }) as unknown as OrderItem;

describe('what the customer was told, changed or not (v1.166, note №8)', () => {
  it('ours — not his business', () => {
    expect(toldChanged(line(), line({ costPriceFils: 7000, supplierId: 's', partNumber: 'X1', photos: ['p'], offers: [{ id: 'a' }] } as never), 'en')).toBe(false);
    expect(toldChanged(line({ detail: 'USED' }), line({ detail: ' used ' }), 'en')).toBe(toldChanged(line({ detail: 'USED' }), line({ detail: 'used' }), 'en'));
    expect(toldChanged(line({ lineOff: { pctBp: 1000 } }), line({ lineOff: { pctBp: 1000 } }), 'en')).toBe(false);
  });
  it('the name in the documents’ language only', () => {
    expect(toldChanged(line(), line({ titleRu: 'ДРУГОЕ' }), 'en')).toBe(false);
    expect(toldChanged(line(), line({ titleEn: 'GEAR MOUNT' }), 'en')).toBe(true);
  });
  it('how many, the sum, its VAT, a discount, the description, whose part', () => {
    for (const x of [{ qty: 1 }, { unitPriceFils: 10001 }, { vatRateBp: 0 }, { lineOff: { pctBp: 500 } }, { detail: 'USED' }, { customerSupplied: true }]) expect(toldChanged(line(), line(x as never), 'en'), JSON.stringify(x)).toBe(true);
  });
  it('told — waiting or agreed; not a draft nor a refused one', () => {
    expect((['pending', 'approved', 'draft', 'declined'] as const).map((approvalState) => isTold({ approvalState }))).toEqual([true, true, false, false]);
  });
});
