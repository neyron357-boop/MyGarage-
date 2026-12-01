import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { setMulkiya } from './cover';
import { updateCustomer } from './customers';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.22 (the owner: «если не указал имя клиента, оно должно браться из Mulkiya, если есть»): the card's front read on the phone
 * names a customer with no name — each photo once, never over a name typed, and «Отменить» takes it back. The phone's reader is
 * played here: a photo «reads» as the words last given (all made up; a photo kept may be stored made smaller).
 */
let said: string[] = [];
vi.mock('./vinReader', () => ({
  readDocument: async (blob: Blob) => {
    void blob;
    const words = said;
    return { words: words.map((text, k) => ({ text, x0: 0, x1: 100, y0: k * 40, y1: k * 40 + 30, conf: 90 })), skew: 0 };
  },
}));
const { forgetMulkiyaName, nameOffCard, readMulkiya } = await import('./mulkiya');

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  said = [];
});

const photo = (size: number, rows: string[]) => {
  said = rows;
  return new Blob([new Uint8Array(size)], { type: 'image/jpeg' });
};
const job = (name = '') =>
  checkIn({ plate: { emirate: 'DXB', code: 'M', number: String(10000 + Math.floor(Math.random() * 80000)) }, make: 'Nissan', model: 'Patrol', name, phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });

describe('the customer’s name off the Mulkiya (v1.22)', () => {
  it('a customer with no name takes the owner’s; the expiry with it; each photo once', async () => {
    const o = await job();
    await setMulkiya(o.vehicleId, 'mulkiya', photo(101, ['Traffic Plate No. M 12345', 'Owner SAMPLE ROAD TESTER', 'Exp. Date 14/03/2027']));
    const r = await readMulkiya(o.vehicleId);
    expect(r.named?.name).toBe('Sample Road Tester');
    expect(r.expiry).toBe('2027-03-14');
    expect((await db.customers.get(o.customerId))?.name).toBe('Sample Road Tester');
    // Read once: nothing more to read.
    await updateCustomer(o.customerId, { name: '' });
    expect(await readMulkiya(o.vehicleId)).toEqual({});
    // «Отменить»: back to no name — only while it is that name.
    await updateCustomer(o.customerId, { name: 'Sample Road Tester' });
    await forgetMulkiyaName(o.customerId, 'Sample Road Tester');
    expect((await db.customers.get(o.customerId))?.name).toBe('');
    await updateCustomer(o.customerId, { name: 'Typed Later' });
    await forgetMulkiyaName(o.customerId, 'Sample Road Tester');
    expect((await db.customers.get(o.customerId))?.name).toBe('Typed Later');
  });

  it('never over a name typed; a card that is not a Mulkiya names nobody', async () => {
    const o = await job('Typed Name');
    await setMulkiya(o.vehicleId, 'mulkiya', photo(102, ['Owner SAMPLE ROAD TESTER']));
    expect((await readMulkiya(o.vehicleId)).named).toBeUndefined();
    expect((await db.customers.get(o.customerId))?.name).toBe('Typed Name');
    const p = await job();
    expect(await nameOffCard(p.vehicleId, photo(103, ['VIN JN1TBNT30Z0000000', 'MADE IN JAPAN']))).toBeUndefined();
    expect(await nameOffCard(p.vehicleId, photo(104, ['Owner: SAMPLE TRADING LLC']))).toEqual({ customerId: p.customerId, name: 'Sample Trading LLC' });
    expect((await db.customers.get(p.customerId))?.name).toBe('Sample Trading LLC');
  });
});
