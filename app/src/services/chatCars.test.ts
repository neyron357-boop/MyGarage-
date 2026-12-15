import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { loadChatCars } from './chatCars';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.83: whose car is on the board now — said in the rows of the WhatsApp list. Invented people and cars only.
 */
describe('a car in its owner’s chat row', () => {
  beforeEach(async () => {
    db.close();
    setDb(new GarageDB('test-' + uid()));
    await ensureSeed();
  });

  const car = (number: string, make: string, model: string, patch: { customerId?: string; name?: string; phone?: string } = {}) =>
    checkIn({ plate: { emirate: 'DXB', code: 'K', number }, make, model, name: 'Chat Test', phone: '050 333 4477', docLanguage: 'en', complaint: '', arrivedNow: true, ...patch });

  it('says the car and its status by the customer; how many more of theirs are here', async () => {
    const a = await car('10011', 'Toyota', 'Camry');
    let cars = await loadChatCars();
    expect(cars.byCustomer.get(a.customerId)).toMatchObject({ name: 'Toyota Camry', more: 0, status: { where: 'here' } });
    await car('10012', 'Nissan', 'Patrol', { customerId: a.customerId });
    cars = await loadChatCars();
    expect(cars.byCustomer.size).toBe(1);
    expect(cars.byCustomer.get(a.customerId)?.more).toBe(1);
  });

  it('a company’s own group says it too; a car that left — nothing', async () => {
    const a = await car('10013', 'Toyota', 'Hilux');
    await db.customers.update(a.customerId, { type: 'company', companyName: 'Sand Dune Logistics LLC', waGroup: { chat: '120363000000000077@g.us', name: 'Sand Dune — cars' } });
    expect((await loadChatCars()).byChat.get('120363000000000077@g.us')?.name).toBe('Toyota Hilux');
    await db.orders.update(a.id, { stage: 'closed' });
    const after = await loadChatCars();
    expect(after.byChat.size + after.byCustomer.size).toBe(0);
  });
});
