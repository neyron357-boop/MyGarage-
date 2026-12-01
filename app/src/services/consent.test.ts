import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { itemAmounts } from '../domain/items';
import { addItem } from './estimate';
import { approveAll, repriceLine } from './flow';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/* v1.18.5 — the stress audit of 30/11, В3: a new price of an agreed line goes to the customer, or is agreed in person. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const job = () => checkIn({ plate: { emirate: 'DXB', code: 'V', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Kia', model: 'Rio', name: 'Price Test', phone: '050 222 3344', docLanguage: 'en', complaint: '', arrivedNow: true });

describe('В3: a new price of an agreed line', () => {
  it('«Отправить клиенту» — a draft again at the new price', async () => {
    const o = await job();
    const i = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 10000 });
    await approveAll(o.id);
    expect(await repriceLine(i.id, 15750, 'send')).toBe('draft');
    const now = (await db.items.get(i.id))!;
    expect([now.approvalState, itemAmounts(now).gross]).toEqual(['draft', 15750]);
  });
  it('«Клиент согласен лично» — agreed at the new price, as before', async () => {
    const o = await job();
    const i = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 10000 });
    await approveAll(o.id);
    expect(await repriceLine(i.id, 15750)).toBe('agreed');
    expect((await db.items.get(i.id))!.approvalState).toBe('approved');
  });
});
