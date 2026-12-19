import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { loadJobMoney } from './jobMoney';
import { addIncome, setOpeningBalances } from './ledger';
import { addExpense } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.100 (the owner's note #96): a job's «Расходы» tab — the money of its car, the list of the car's page, by visit: this job first,
 * every receipt's photo with whose it is. Invented data only.
 */

const at = (day: string, hhmm = '10:00') => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const spend = async (date: string, fils: number, link: { orderId?: string; vehicleId?: string }, receipt = false) =>
  addExpense({ date, categoryId: await cat('parts'), amountFils: fils, vatFils: 0, method: 'cash', note: 'test', overLimitComment: 'test', ...link, ...(receipt ? { receipt: new Blob(['r'], { type: 'image/png' }) } : {}) });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  forgetLastNow();
  at('2027-02-01', '07:00');
  db.close();
  setDb(new GarageDB(`jobmoney-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(1_000_000, 0);
});

describe('a job’s «Расходы» tab', () => {
  it('the car’s money by visit — this job first, its receipt’s photo, the other visit’s number', async () => {
    const car = { plate: { emirate: 'DXB' as const, code: 'A', number: '12345' }, make: 'Toyota', model: 'Camry', name: 'Test Customer', phone: '+971501234567', docLanguage: 'en' as const, complaint: '', arrivedNow: true };
    const first = await checkIn(car);
    await spend('2027-02-01', 30_000, { orderId: first.id });
    at('2027-02-05');
    const second = await checkIn({ ...car, vehicleId: first.vehicleId });
    const pads = await spend('2027-02-05', 65_000, { orderId: second.id }, true);
    await spend('2027-02-05', 5_000, { vehicleId: first.vehicleId });
    await addIncome({ category: 'service', method: 'cash', amountFils: 10_000, orderId: second.id });
    // another car's money is not this car's
    const other = await checkIn({ ...car, plate: { emirate: 'DXB', code: 'B', number: '777' } });
    await spend('2027-02-05', 99_000, { orderId: other.id });

    const m = await loadJobMoney(second.id, second.vehicleId);
    expect(m.visits.map((v) => (v.here ? 'here' : v.orderId === first.id ? 'first' : v.orderId ?? 'car'))).toEqual(['here', 'first', 'car']);
    expect(m.visits[0]).toMatchObject({ outFils: 65_000, inFils: 10_000 });
    expect(m.visits[1].outFils).toBe(30_000);
    expect(m.visits[2].outFils).toBe(5_000);
    expect(m.jobs.get(first.id)?.number).toBe(first.number);
    expect(m.photos.get(pads.id)?.map((p) => [p.kind, p.entryId])).toEqual([['sure', pads.id]]);
  });

  it('money linked to the job only (its car changed later) is still the job’s', async () => {
    const job = await checkIn({ plate: { emirate: 'DXB', code: 'C', number: '4321' }, make: 'Nissan', model: 'Patrol', name: 'Test', phone: '+971501110000', docLanguage: 'en', complaint: '', arrivedNow: true });
    const e = await spend('2027-02-01', 12_000, { orderId: job.id });
    await db.expenses.update(e.id, { vehicleId: undefined });
    const m = await loadJobMoney(job.id, job.vehicleId);
    expect(m.visits[0].entries.map((x) => x.id)).toEqual([e.id]);
  });
});
