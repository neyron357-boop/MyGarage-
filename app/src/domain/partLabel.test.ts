import { describe, expect, it } from 'vitest';
import { labelFill, labelNumber, labelRead } from './partLabel';

// Made-up labels (no real paper of the garage's): what the AI may say, and what the app takes of it.
describe('v1.47.1 (note #41): a stock part off its photo', () => {
  it('takes a sure read: the name in capitals, the numbers, the maker, genuine or not', () => {
    expect(labelRead({ isPart: true, name: 'oil filter', partNumbers: ['90915-YZZE1', '0986AF0000'], brand: 'Toyota', kind: 'oem', make: 'toyota', model: 'camry', confidence: 0.9 })).toEqual({
      name: 'OIL FILTER',
      partNumber: '90915-YZZE1 / 0986AF0000',
      brand: 'TOYOTA',
      kind: 'oem',
      make: 'Toyota',
      model: 'Camry',
    });
  });

  it('takes nothing when not sure, not a part, or nothing readable', () => {
    expect(labelRead({ isPart: true, name: 'FRONT BRAKE PADS', partNumbers: [], brand: '', kind: '', confidence: 0.3 })).toBeUndefined();
    expect(labelRead({ isPart: false, name: 'BOX', partNumbers: ['ABC123'], brand: '', kind: '', confidence: 0.9 })).toBeUndefined();
    expect(labelRead({ isPart: true, name: '', partNumbers: ['1234567890123'], brand: '', kind: '', confidence: 0.9 })).toBeUndefined();
    expect(labelRead(undefined)).toBeUndefined();
    expect(labelRead(null)).toBeUndefined();
  });

  it('a number is a number: not a barcode, a year, a placeholder; a printed «P/N:» is not part of it; the same number once, three at most', () => {
    expect(labelNumber('P/N: 04465-33450')).toBe('04465-33450');
    expect(labelNumber('OC 90')).toBe('OC 90');
    expect(labelNumber('4006633123456')).toBeUndefined();
    expect(labelNumber('012345678905')).toBeUndefined();
    expect(labelNumber('2024')).toBeUndefined();
    expect(labelNumber('12345')).toBeUndefined();
    expect(labelNumber('SPARK')).toBeUndefined();
    expect(labelRead({ isPart: true, name: 'X', partNumbers: ['AB-1234', 'AB1234', 'CD5678', 'EF9012', 'GH3456'], brand: '', kind: '', confidence: 1 })?.partNumber).toBe('AB-1234 / CD5678 / EF9012');
  });

  it('a make only when the catalogue knows it; a model only when it is of that make; «used» is never said by a photo', () => {
    expect(labelRead({ isPart: true, name: 'BUMPER', partNumbers: [], brand: '', kind: 'used', make: 'Wunderauto', model: 'X', confidence: 1 })).toEqual({ name: 'BUMPER' });
    expect(labelRead({ isPart: true, name: 'BUMPER', partNumbers: [], brand: '', kind: '', make: 'Toyota', model: 'Altima', confidence: 1 })).toEqual({ name: 'BUMPER', make: 'Toyota' });
  });

  it('fills only the empty fields: what was typed stays', () => {
    const read = { name: 'OIL FILTER', partNumber: '90915-YZZE1', brand: 'TOYOTA', kind: 'oem' as const, make: 'Toyota', model: 'Camry' };
    const all = labelFill({ name: '', qty: 1 }, read);
    expect(all.next).toEqual({ name: 'OIL FILTER', partNumber: '90915-YZZE1', brand: 'TOYOTA', kind: 'oem', make: 'Toyota', model: 'Camry', qty: 1 });
    expect(all.filled).toEqual(['name', 'partNumber', 'brand', 'kind', 'make', 'model']);
    const some = labelFill({ name: 'FILTER SHELF 2', brand: 'DENSO', kind: 'aftermarket' as const, make: 'Nissan', qty: 2 }, read);
    expect(some.next).toEqual({ name: 'FILTER SHELF 2', partNumber: '90915-YZZE1', brand: 'DENSO', kind: 'aftermarket', make: 'Nissan', qty: 2 });
    expect(some.filled).toEqual(['partNumber']);
    // the same make typed, its model empty — the model comes
    expect(labelFill({ name: 'X', make: 'toyota' }, read).filled).toEqual(['partNumber', 'brand', 'kind', 'model']);
  });
});
