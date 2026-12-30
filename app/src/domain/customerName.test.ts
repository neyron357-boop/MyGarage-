import { describe, expect, it } from 'vitest';
import { customerFace, manyCars } from './customerName';

const plate = (number: string) => ({ emirate: 'DXB' as const, code: 'K', number });
const c = { type: 'individual' as const, name: '', phone: '' };

describe('customerFace (v1.140)', () => {
  it('the company, the name', () => {
    expect(customerFace({ ...c, type: 'company', name: 'Test Person', companyName: 'Test Cars LLC' }, [])).toEqual({ name: 'Test Cars LLC' });
    expect(customerFace({ ...c, type: 'company', name: 'Test Person', companyName: ' ' }, [])).toEqual({ name: 'Test Person' });
    expect(customerFace({ ...c, name: 'Test Person' }, [{ plate: plate('11111') }])).toEqual({ name: 'Test Person' });
  });
  it('nameless — the newest car with a number, else the phone, else nothing', () => {
    expect(customerFace({ ...c, phone: '+971500000001' }, [{ plate: plate('11111'), createdAt: '2026-01-01' }, { plate: plate('22222'), createdAt: '2026-05-01' }, { createdAt: '2026-06-01' }])).toEqual({ plate: plate('22222') });
    expect(customerFace({ ...c, phone: '+971500000001' }, [{}])).toEqual({ phone: '+971500000001' });
    expect(customerFace(c, [])).toBeUndefined();
  });
  it('more than two cars — by their number', () => {
    expect([1, 2, 3].map(manyCars)).toEqual([false, false, true]);
  });
});
