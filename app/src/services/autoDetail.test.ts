import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { aiDetailSaid, brandOf, countryOf, detailWords, wordsWorthAsking } from '../domain/autoDetail';
import type { PartOffer } from '../domain/types';
import { setAiTransport } from './ai';
import { forgetDetailSaid, settleDetails } from './autoDetail';
import { addItem, updateItem } from './estimate';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.106 — the owner's note №106: «автовставка описания в каждой позиции по ИИ». A part's description by itself, as the garage writes it
 * («AFTERMARKET - KYB BRAND», «AFTERMARKET · GERMANY BRAND», «GENUINE»): off the supplier's offer on the line, off the kind words of its
 * name; the AI reads a country or a warranty off the supplier's words — only as far as the message says it. Typed by hand — never touched.
 * Made-up jobs and messages.
 */

const job = (make = 'Toyota') =>
  checkIn({ plate: { emirate: 'DXB', code: 'Q', number: String(Math.floor(Math.random() * 90000) + 10000) }, make, model: 'Hilux', name: 'Detail Test', phone: '050 333 7722', docLanguage: 'en', complaint: 'Shocks', arrivedNow: true });
const offer = (o: Partial<PartOffer>): PartOffer => ({ id: uid(), kind: 'aftermarket', costFils: 30000, supplierId: 'sup-1', ...o });
const item = (id: string) => db.items.get(id);

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  forgetDetailSaid();
});
afterEach(() => setAiTransport(undefined));

describe('v1.106: a part’s description by itself', () => {
  it('the words: kind, warranty, brand, the brand’s country — as the garage writes them', () => {
    expect(detailWords({ kind: 'aftermarket', brand: 'KYB' })).toBe('AFTERMARKET · KYB');
    expect(detailWords({ kind: 'aftermarket', country: 'GERMANY' })).toBe('AFTERMARKET · GERMANY BRAND');
    expect(detailWords({ kind: 'used', months: 3 })).toBe('USED · WARRANTY 3 MONTHS');
    expect(detailWords({ kind: 'oem' })).toBe('GENUINE');
    expect(detailWords({})).toBeUndefined();
    expect(brandOf('DUP')).toBeUndefined();
    expect(brandOf('japan')).toBeUndefined();
    expect(brandOf('TOYOTA', 'Toyota')).toBeUndefined();
    expect(countryOf('german')).toBe('GERMANY');
    expect(wordsWorthAsking('kyb 380 each')).toBe(false);
    expect(wordsWorthAsking('german brand 378, 6 month warranty')).toBe(true);
  });

  it('the supplier’s offer on the line: its kind and brand; another offer taken — the description follows; typed by hand — kept', async () => {
    const o = await job();
    const kyb = offer({ kind: 'aftermarket', brand: 'KYB', costFils: 30000 });
    const oem = offer({ kind: 'oem', brand: 'TOYOTA', costFils: 52000, supplierId: 'sup-2' });
    const p = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'REAR SHOCK ABSORBERS', unitPriceFils: 40000 });
    await updateItem(p.id, { offers: [kyb, oem], supplierId: 'sup-1', costPriceFils: 30000 });
    await settleDetails(o.id);
    expect((await item(p.id))?.detail).toBe('AFTERMARKET · KYB');
    expect((await item(p.id))?.autoDetail?.offer).toBe(kyb.id);
    // the original taken instead: the car's make is not a brand to say
    await updateItem(p.id, { supplierId: 'sup-2', costPriceFils: 52000 });
    await settleDetails(o.id);
    expect((await item(p.id))?.detail).toBe('GENUINE');
    // typed by hand: the person's
    await updateItem(p.id, { detail: 'GENUINE · TOYOTA JAPAN' });
    await updateItem(p.id, { supplierId: 'sup-1', costPriceFils: 30000 });
    await settleDetails(o.id);
    expect((await item(p.id))?.detail).toBe('GENUINE · TOYOTA JAPAN');
  });

  it('the kind in a draft’s name moves into its description; a kind nobody said — nothing', async () => {
    const o = await job();
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS ORIGINAL', unitPriceFils: 20000 });
    const b = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'AIR FILTER', unitPriceFils: 5000 });
    const unsure = offer({ kind: 'aftermarket', unsure: true, costFils: 2000 });
    await updateItem(b.id, { offers: [unsure], supplierId: 'sup-1', costPriceFils: 2000 });
    await settleDetails(o.id);
    const pads = await item(a.id);
    expect(pads?.titleEn).toBe('FRONT BRAKE PADS');
    expect(pads?.detail).toBe('GENUINE');
    expect((await item(b.id))?.detail).toBeUndefined();
  });

  it('the AI reads the supplier’s words — a country, a warranty; only what the message has', async () => {
    const o = await job('Nissan');
    const p = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT SHOCK ABSORBERS LEFT AND RIGHT', unitPriceFils: 40000 });
    const said = offer({ kind: 'aftermarket', costFils: 37800, msg: 'm1' });
    await updateItem(p.id, { offers: [said], supplierId: 'sup-1', costPriceFils: 37800 });
    await db.orders.update(o.id, { asks: [{ id: 'a1', supplierId: 'sup-1', phone: '971500000000', at: '2026-12-21T08:00:00.000Z', items: [p.id], text: 'request', via: 'server', replies: [{ id: 'm1', at: '2026-12-21T09:00:00.000Z', text: 'Shock absorber german brand 378 each, 6 months warranty', lines: 1 }] }] });
    let asked = 0;
    setAiTransport(async (path) => {
      asked++;
      expect(path).toBe('detail-auto');
      return { kind: 'aftermarket', brand: 'SACHS', country: 'GERMANY', warranty: 6, sure: 0.9 };
    });
    await settleDetails(o.id);
    const got = await item(p.id);
    // «SACHS» is not in the message — not taken
    expect(got?.detail).toBe('AFTERMARKET · WARRANTY 6 MONTHS · GERMANY BRAND');
    expect(got?.autoDetail?.by).toBe('ai');
    // asked once an offer
    await updateItem(p.id, { titleEn: 'FRONT SHOCK ABSORBERS L&R' });
    await settleDetails(o.id);
    expect(asked).toBe(1);
  });

  it('the AI’s words checked against the message', () => {
    const text = 'kyb japan 380, 1 year warranty';
    expect(aiDetailSaid({ kind: 'aftermarket', brand: 'KYB', country: 'JAPAN', warranty: 12, sure: 0.8 }, text)).toEqual({ kind: 'aftermarket', brand: 'KYB', country: 'JAPAN', months: 12 });
    expect(aiDetailSaid({ kind: 'aftermarket', brand: 'BOSCH', country: 'CHINA', warranty: 6, sure: 0.8 }, text)).toEqual({ kind: 'aftermarket' });
    expect(aiDetailSaid({ kind: 'aftermarket', brand: 'KYB', sure: 0.3 }, text)).toBeUndefined();
  });
});
