import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { phoneNear } from '../domain/phone';
import { splitTypedCode } from '../domain/plates';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/* v1.18.6 — the stress audit of 30/11, block А (check-in): made-up plates, names and numbers. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('А2: what is typed into «Код»', () => {
  it('figures past a code are the number', () => {
    expect(splitTypedCode('45678')).toEqual({ code: '', number: '45678' });
    expect(splitTypedCode('12')).toEqual({ code: '12', number: '' });
    expect(splitTypedCode('A12345')).toEqual({ code: 'A', number: '12345' });
    expect(splitTypedCode('aa')).toEqual({ code: 'AA', number: '' });
  });
});

describe('А5: a digit or two apart', () => {
  it('is the same number put right', () => {
    expect(phoneNear('+971501234567', '050 123 4568')).toBe(true);
    expect(phoneNear('+971501234567', '0501234576')).toBe(true);
    expect(phoneNear('+971501234567', '0559876543')).toBe(false);
    expect(phoneNear('+971501234567', '0501234567')).toBe(false);
  });
});

describe('А4: «Другой клиент»', () => {
  const plate = { emirate: 'DXB' as const, code: 'K', number: '71717' };
  it('the phone of a customer of the base — not taken when another customer is said', async () => {
    const a = await checkIn({ plate, make: 'Toyota', model: 'Camry', name: 'Owner One', phone: '050 111 7171', docLanguage: 'en', complaint: '', arrivedNow: true });
    const b = await checkIn({ plate: { ...plate, number: '72727' }, make: 'Kia', model: 'Rio', name: 'Someone Else', phone: '050 111 7171', docLanguage: 'en', complaint: '', arrivedNow: true, newCustomer: true });
    expect(b.customerId).not.toBe(a.customerId);
    expect((await db.customers.get(b.customerId))!.name).toBe('Someone Else');
  });
  it('a known car brought by another customer — the job is theirs, the car stays its owner’s', async () => {
    const a = await checkIn({ plate, make: 'Toyota', model: 'Camry', name: 'Owner One', phone: '050 111 7171', docLanguage: 'en', complaint: '', arrivedNow: true });
    const b = await checkIn({ vehicleId: a.vehicleId, plate, make: '', model: '', name: 'Driver Friend', phone: '050 333 7171', docLanguage: 'en', complaint: '', arrivedNow: true, newCustomer: true });
    expect(b.vehicleId).toBe(a.vehicleId);
    expect(b.customerId).not.toBe(a.customerId);
    expect((await db.vehicles.get(a.vehicleId))!.customerId).toBe(a.customerId);
  });
});
