import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { marketerNow } from '../domain/marketers';
import { createCustomer, updateCustomer } from './customers';
import { addMarketer, freeCustomers, hideMarketer, loadMarketers, putMarketersBack, renameMarketer, setMarketer } from './marketers';
import { duplicateJob } from './jobCopy';
import { checkIn, setJobCustomer, setJobDay, type CheckInInput } from './orders';
import { ensureSeed } from './seed';
import { dubaiDate, shiftDay } from '../domain/dates';

const person = (name: string, phone = '') => createCustomer({ name, phone, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
const car = (number: string, more: Partial<CheckInInput> = {}): CheckInInput => ({ plate: { emirate: 'DXB', code: 'T', number }, make: 'Toyota', model: 'Camry', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, ...more });
const now = async (id: string) => marketerNow(await db.customers.get(id));

beforeEach(async () => {
  setDb(new GarageDB(`m-${uid()}`));
  await ensureSeed();
});

describe('the marketers', () => {
  it('one name — one person; hidden and added again — the same one back', async () => {
    const a = await addMarketer('  Test   One ');
    expect(a.name).toBe('Test One');
    await hideMarketer(a.id, true);
    expect((await addMarketer('test one')).id).toBe(a.id);
    expect((await loadMarketers()).map((m) => [m.name, m.hiddenAt])).toEqual([['Test One', undefined]]);
    const b = await addMarketer('Test Two');
    await expect(renameMarketer(b.id, 'TEST ONE')).rejects.toThrow('marketer.nameTaken');
    await expect(addMarketer(' ')).rejects.toThrow('marketer.nameNeeded');
  });

  it('a customer marked, put back; his card saved with an old copy does not take it off', async () => {
    const [a, c] = [await addMarketer('A'), await person('Test Person')];
    const was = await setMarketer([c.id], a.id, 'first');
    await updateCustomer(c.id, { ...c, name: 'Test Person 2' });
    expect(await now(c.id)).toBe(a.id);
    expect((await freeCustomers()).map((x) => x.c.id)).not.toContain(c.id);
    await putMarketersBack(was);
    expect(await now(c.id)).toBeUndefined();
    expect((await freeCustomers()).map((x) => x.c.id)).toContain(c.id);
  });

  it('marked in a row after «Гараж»: the jobs of then stay with the one of then', async () => {
    const [a, b, c] = [await addMarketer('A'), await addMarketer('B'), await person('Test Person')];
    await setMarketer([c.id], a.id, 'first');
    await setMarketer([c.id], undefined, 'new');
    await setMarketer([c.id], b.id, 'first');
    expect((await db.customers.get(c.id))!.marketer![0]).toEqual({ id: a.id, from: '' });
    expect(await now(c.id)).toBe(b.id);
  });
});

describe('a check-in', () => {
  it('a new customer is marked with the source; one in the base keeps his', async () => {
    const [a, b] = [await addMarketer('A'), await addMarketer('B')];
    const o = await checkIn(car('11111', { name: 'Test New', phone: '050 765 4321', marketerId: a.id, source: 'tiktok' }));
    expect(await db.customers.get(o.customerId)).toMatchObject({ marketer: [{ id: a.id, from: '' }], source: 'tiktok' });
    // the same phone on another car, another one tapped: his stays
    const o2 = await checkIn(car('11112', { phone: '050 765 4321', marketerId: b.id }));
    expect(o2.customerId).toBe(o.customerId);
    expect(await now(o.customerId)).toBe(a.id);
    // nobody tapped — the garage's
    expect((await db.customers.get((await checkIn(car('11113'))).customerId))!.marketer).toBeUndefined();
  });

  it('marked with no name yet, then put on a customer of the base: this job and the next are the marketer’s, those before not', async () => {
    const [a, c] = [await addMarketer('A'), await person('Test Person', '050 111 2233')];
    const o = await checkIn(car('11111', { marketerId: a.id }));
    await setJobCustomer(o.id, c.id);
    expect((await db.customers.get(c.id))!.marketer).toEqual([{ id: a.id, from: o.createdAt }]);
    const b = await addMarketer('B');
    const o2 = await checkIn(car('11112', { marketerId: b.id }));
    await setJobCustomer(o2.id, c.id);
    expect(await now(c.id)).toBe(a.id);
  });

  it('a copy put on a customer of the base first, its original after: both the marketer’s; the source comes along, his own stays', async () => {
    const [a, c, d] = [await addMarketer('A'), await person('Test Person', '050 111 2233'), await createCustomer({ name: 'Test Two', phone: '050 111 2244', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual', source: 'referral' })];
    const o = await checkIn(car('11111', { marketerId: a.id, source: 'instagram' }));
    await new Promise((r) => setTimeout(r, 5));
    const copy = await duplicateJob(o.id);
    expect(copy.createdAt > o.createdAt).toBe(true);
    await setJobCustomer(copy.id, c.id);
    expect(await db.customers.get(c.id)).toMatchObject({ marketer: [{ id: a.id, from: o.createdAt }], source: 'instagram' });
    await setJobCustomer(o.id, c.id);
    expect((await db.customers.get(c.id))!.marketer).toEqual([{ id: a.id, from: o.createdAt }]);
    const o2 = await checkIn(car('11112', { marketerId: a.id, source: 'tiktok' }));
    await setJobCustomer(o2.id, d.id);
    expect((await db.customers.get(d.id))!.source).toBe('referral');
  });

  it('the job that made him the marketer’s put on an earlier day — his from that day', async () => {
    const [a, c] = [await addMarketer('A'), await person('Test Person', '050 111 2233')];
    const o = await checkIn(car('11111', { marketerId: a.id }));
    await setJobCustomer(o.id, c.id);
    await setJobDay(o.id, shiftDay(dubaiDate(), -2));
    const at = (await db.orders.get(o.id))!.createdAt;
    expect(at < o.createdAt).toBe(true);
    expect((await db.customers.get(c.id))!.marketer).toEqual([{ id: a.id, from: at }]);
  });
});
