import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { setAiTransport } from './ai';
import { createCustomer } from './customers';
import { addItem } from './estimate';
import { approveAll, lineDone } from './flow';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import {
  addCardPhotos,
  addClaim,
  cardForLine,
  cardFromPhoto,
  cardPhotos,
  carWarranties,
  fillFromPhoto,
  jobWarranties,
  loadWarranties,
  noCardFor,
  putWarranty,
  removeWarranty,
  restoreWarranty,
  saveWarranty,
  undoCardRead,
} from './warranties';
import { warrantyMatches, warrantyState } from '../domain/batteryWarranty';
import { dubaiDate, shiftDay } from '../domain/dates';

/* v1.74: the batteries' warranty cards at work. Every customer, car, battery and code is made up. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

async function job(plate = '12345', name = 'Omar Test') {
  const c = await createCustomer({ name, phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  return checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: plate }, make: 'Toyota', model: 'Camry', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
}
const jpeg = (n: number) => new File([new Uint8Array(3000).fill(n)], `c${n}.jpg`, { type: 'image/jpeg' });

describe('v1.74: a battery’s card on its job', () => {
  it('a sold battery with no card is asked about; the card kept — the car, the customer, the day by the line; one card a line', async () => {
    const o = await job();
    const bat = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY 75AH', unitPriceFils: 35000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY TERMINAL', unitPriceFils: 2000 });
    await approveAll(o.id);
    await lineDone(bat.id, true);
    let seen = await loadWarranties();
    expect(seen.missing.map((m) => m.item.id)).toEqual([bat.id]);
    expect(seen.missing[0].who.plateKey).toBe('K12345');

    const w = await cardForLine(bat.id);
    expect(w).toMatchObject({ orderId: o.id, itemId: bat.id, vehicleId: o.vehicleId, customerId: o.customerId });
    expect((await cardForLine(bat.id)).id).toBe(w.id);
    expect((await jobWarranties(o.id)).get(bat.id)?.id).toBe(w.id);
    seen = await loadWarranties();
    expect(seen.missing).toEqual([]);
    expect(seen.cards.map((r) => r.w.id)).toEqual([w.id]);
  });

  it('the typed fields in capitals; months make its end; a case with the seller and back; taken off and back', async () => {
    const o = await job();
    const bat = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', unitPriceFils: 30000 });
    const w = await cardForLine(bat.id);
    await saveWarranty(w.id, { code: ' ab-1234 ', brand: 'varta', months: 12, from: '2026-12-01' });
    const saved = (await db.warranties.get(w.id))!;
    expect(saved).toMatchObject({ code: 'AB-1234', brand: 'VARTA', months: 12, from: '2026-12-01' });
    expect(warrantyState(saved, '2027-06-01')).toBe('active');

    const before = await addClaim(w.id, 'sent', 'took it to the shop');
    expect(warrantyState((await db.warranties.get(w.id))!, '2027-06-01')).toBe('seller');
    await putWarranty(before);
    expect((await db.warranties.get(w.id))!.claims).toBeUndefined();

    await removeWarranty(w.id);
    expect((await loadWarranties()).cards).toEqual([]);
    expect((await jobWarranties(o.id)).size).toBe(0);
    await restoreWarranty(w.id);
    expect((await loadWarranties()).cards).toHaveLength(1);
  });

  it('«Карточки нет»: the line asks no more; «Отменить» — asked again', async () => {
    const o = await job();
    const bat = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', unitPriceFils: 30000 });
    await approveAll(o.id);
    const w = await noCardFor(bat.id);
    expect(w.none).toBe(true);
    expect((await loadWarranties()).missing).toEqual([]);
    await removeWarranty(w.id);
    expect((await loadWarranties()).missing).toHaveLength(1);
  });

  it('the car back: its card from the last visit is found, not this visit’s own', async () => {
    const o = await job();
    const bat = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', unitPriceFils: 30000 });
    const w = await cardForLine(bat.id);
    expect(await carWarranties(o.vehicleId, o.id)).toEqual([]);
    expect((await carWarranties(o.vehicleId, 'another')).map((x) => x.id)).toEqual([w.id]);
  });
});

describe('v1.74: the card read off its photo by the garage’s AI', () => {
  it('into the empty fields only, with its mark; «Отменить» — only what is still as it put it; typed over — the mark goes', async () => {
    const o = await job();
    const bat = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', unitPriceFils: 30000 });
    const w = await cardForLine(bat.id);
    await saveWarranty(w.id, { brand: 'MINE' });
    const asked: string[] = [];
    setAiTransport(async (path) => (asked.push(path), { isCard: true, code: 'WX-4471-209', brand: 'SAMPLECELL', size: 'D75L', months: 18, date: '12/12/2026', plate: 'Q 54321', confidence: 0.9 }));
    try {
      const photo = jpeg(1);
      await addCardPhotos(w.id, [photo]);
      expect(await cardPhotos(w.id)).toHaveLength(1);
      const done = await fillFromPhoto(w.id, photo);
      expect(asked).toEqual(['warranty']);
      expect(done?.filled).toEqual(['code', 'size', 'months']);
      const read = (await db.warranties.get(w.id))!;
      // the job's own day and car stay; the typed maker stays
      expect(read).toMatchObject({ code: 'WX-4471-209', size: 'D75L', months: 18, brand: 'MINE', vehicleId: o.vehicleId, ai: { filled: ['code', 'size', 'months'] } });
      expect(read.plate).toBeUndefined();
      await saveWarranty(w.id, { code: 'WX-4471-208' });
      expect((await db.warranties.get(w.id))!.ai?.filled).toEqual(['size', 'months']);
      await undoCardRead(w.id, done!);
      const back = (await db.warranties.get(w.id))!;
      expect(back.code).toBe('WX-4471-208');
      expect(back.size).toBeUndefined();
      expect(back.months).toBeUndefined();
      expect(back.ai).toBeUndefined();
    } finally {
      setAiTransport(undefined);
    }
  });

  it('a card from before: its car and its battery line found by the plate written on it; another plate — kept with the plate', async () => {
    const o = await job('54321');
    const bat = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', unitPriceFils: 30000 });
    await approveAll(o.id);
    let plate = 'K 54321 Dubai';
    setAiTransport(async () => ({ isCard: true, code: 'WX-1001', months: 12, date: '', plate, confidence: 0.9 }));
    try {
      const { w } = await cardFromPhoto(jpeg(2));
      expect(w).toMatchObject({ vehicleId: o.vehicleId, customerId: o.customerId, orderId: o.id, itemId: bat.id, code: 'WX-1001', plate: 'K 54321 DUBAI' });
      expect(await cardPhotos(w.id)).toHaveLength(1);
      expect((await loadWarranties()).missing).toEqual([]);

      plate = 'A 777';
      const other = await cardFromPhoto(jpeg(3));
      expect(other.w.vehicleId).toBeUndefined();
      expect(other.w.plate).toBe('A 777');
      const rows = (await loadWarranties()).cards;
      const row = rows.find((r) => r.w.id === other.w.id)!;
      expect(warrantyMatches(row.w, row.who, 'A777')).toBe(true);
      const mine = rows.find((r) => r.w.id === w.id)!;
      expect(warrantyMatches(mine.w, mine.who, 'omar')).toBe(true);
      expect(warrantyMatches(mine.w, mine.who, '0507654321')).toBe(true);
    } finally {
      setAiTransport(undefined);
    }
  });

  it('a card from before with its day written on it: found by the plate, it keeps that day — not the job’s', async () => {
    const o = await job('13579');
    const bat = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY 70AH', unitPriceFils: 30000 });
    await approveAll(o.id);
    const day = shiftDay(dubaiDate(), -10);
    const [y, m, d] = day.split('-');
    setAiTransport(async () => ({ isCard: true, code: 'WX-2002', months: 18, date: `${d}/${m}/${y}`, plate: 'K 13579', confidence: 0.9 }));
    try {
      const { w } = await cardFromPhoto(jpeg(5));
      expect(w).toMatchObject({ vehicleId: o.vehicleId, itemId: bat.id, from: day, months: 18 });
      expect(w.ai?.filled).toContain('from');
    } finally {
      setAiTransport(undefined);
    }
  });

  it('no AI — the card is kept with its photo, nothing read; typing its plate finds the car', async () => {
    const o = await job('24680');
    const { w, read } = await cardFromPhoto(jpeg(4));
    expect(read).toBeUndefined();
    expect(w.vehicleId).toBeUndefined();
    await saveWarranty(w.id, { plate: 'k 24680' });
    expect((await db.warranties.get(w.id))!.vehicleId).toBe(o.vehicleId);
  });
});
