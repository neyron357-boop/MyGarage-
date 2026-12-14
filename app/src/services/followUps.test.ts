import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { byPosition } from '../domain/items';
import { addItem, ensureFollowUps, ensureLabourLine, updateItem } from './estimate';
import { removeLines, restoreFromBin, restoreLines } from './flow';
import { saveFollowUps } from './followUps';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { saveSettings } from './settings';
import { aiFollowUps, onAiNotice, setAiTransport, type AiNotice } from './ai';

/*
 * v1.74 — the owner 14/12: «если в заказе… добавляю… позиции, которые связаны с рулевым управлением… alignment… сумма фиксированная,
 * 100 дирхамов… приложение из позиции сразу определяло… и сразу добавляло»; «если я указываю колодки… диск скимминг… на каждый диск…
 * передние колодки — 2 диска по 30 дирхамов, 60». Every name made up.
 */

async function job(make = 'Toyota', model = 'Camry') {
  return checkIn({ plate: { emirate: 'DXB', code: 'V', number: String(Math.floor(Math.random() * 90000) + 10000) }, make, model, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
}
const lines = async (orderId: string) => (await db.items.where('orderId').equals(orderId).toArray()).sort(byPosition);
/** A line added by hand, as «Добавить позицию» adds it. */
const add = async (orderId: string, titleEn: string, kind: 'part' | 'labor' = 'part') => {
  const i = await addItem(orderId, { kind, block: 'A', titleEn });
  await ensureLabourLine(orderId);
  return i;
};
const followOf = async (orderId: string, id: string) => (await lines(orderId)).find((i) => i.follow?.id === id);

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  setAiTransport(undefined);
});

describe('a tie rod end — the wheel alignment comes by itself, 100 AED (v1.74)', () => {
  it('once, before the labour charge, marked with what brought it; the labour charge still comes', async () => {
    const o = await job();
    await add(o.id, 'TIE ROD END LH');
    await add(o.id, 'TIE ROD END RH');
    const all = await lines(o.id);
    expect(all.map((i) => i.titleEn)).toEqual(['TIE ROD END LH', 'TIE ROD END RH', 'WHEEL ALIGNMENT', expect.stringMatching(/^LABOUR CHARGES/)]);
    const align = all[2];
    expect([align.kind, align.qty, align.unitPriceFils, align.approvalState]).toEqual(['labor', 1, 10_000, 'draft']);
    expect(align.follow).toEqual({ id: 'align', for: ['TIE ROD END LH', 'TIE ROD END RH'], qty: 1, fils: 10_000 });
    expect(all.filter((i) => i.follow?.id === 'align')).toHaveLength(1);
  });

  it('typed with VAT — the 100 is the price with VAT', async () => {
    await saveSettings({ pricesIncludeVat: true });
    const o = await job();
    await add(o.id, 'LOWER ARM');
    const a = await followOf(o.id, 'align');
    expect([a?.unitGrossFils, a?.unitPriceFils]).toEqual([10_000, 9_524]);
  });

  it('the garage’s own name from its history', async () => {
    const h = await job();
    await addItem(h.id, { kind: 'labor', block: 'A', titleEn: 'ALIGNMENT', unitPriceFils: 10_000 });
    const o = await job();
    await add(o.id, 'BALL JOINT');
    expect((await followOf(o.id, 'align'))?.titleEn).toBe('ALIGNMENT');
  });

  it('not for a stabilizer link, a rear shock, a wheel bearing; not when typed by hand already', async () => {
    const o = await job();
    for (const n of ['LINK ROD', 'REAR SHOCK ABSORBER', 'WHEEL BEARING']) await add(o.id, n);
    expect((await lines(o.id)).some((i) => i.follow)).toBe(false);
    const p = await job();
    await add(p.id, 'WHEEL ALIGNMENT', 'labor');
    await add(p.id, 'TIE ROD END');
    expect((await lines(p.id)).filter((i) => /ALIGN/.test(i.titleEn ?? ''))).toHaveLength(1);
  });

  it('taken off by hand — not again on that job; «Отменить» — wanted again', async () => {
    const o = await job();
    await add(o.id, 'TIE ROD END');
    const a = (await followOf(o.id, 'align'))!;
    const removed = await removeLines([a.id]);
    expect((await db.orders.get(o.id))?.followOff).toEqual(['align']);
    await add(o.id, 'LOWER ARM');
    expect(await followOf(o.id, 'align')).toBeUndefined();
    await restoreLines(removed);
    expect((await db.orders.get(o.id))?.followOff).toBeUndefined();
    expect((await lines(o.id)).filter((i) => i.follow?.id === 'align')).toHaveLength(1);
  });

  it('its part gone — it goes into the job’s bin; the part back — it comes back, the same line', async () => {
    const o = await job();
    const tie = await add(o.id, 'TIE ROD END');
    const a = (await followOf(o.id, 'align'))!;
    const gone = await removeLines([tie.id]);
    expect(await followOf(o.id, 'align')).toBeUndefined();
    expect((await db.orders.get(o.id))?.followOff).toBeUndefined();
    expect((await db.orders.get(o.id))?.removedLines?.some((r) => r.item.id === a.id)).toBe(true);
    await restoreLines(gone);
    expect((await followOf(o.id, 'align'))?.id).toBe(a.id);
    expect((await db.orders.get(o.id))?.removedLines?.some((r) => r.item.id === a.id)).toBe(false);
  });

  it('its price typed by hand — the person’s: stays when the part goes', async () => {
    const o = await job();
    const tie = await add(o.id, 'TIE ROD END');
    const a = (await followOf(o.id, 'align'))!;
    await updateItem(a.id, { unitPriceFils: 12_000 });
    await removeLines([tie.id]);
    expect((await db.items.get(a.id))?.unitPriceFils).toBe(12_000);
  });

  it('the owner turns it off — not added; an untouched one on an open job goes', async () => {
    const o = await job();
    await add(o.id, 'TIE ROD END');
    await saveFollowUps({ align: { off: true } });
    expect(await followOf(o.id, 'align')).toBeUndefined();
    const p = await job();
    await add(p.id, 'TIE ROD END');
    expect(await followOf(p.id, 'align')).toBeUndefined();
  });
});

describe('brake pads — the discs skimmed, 30 AED each (v1.74)', () => {
  it('front pads — two discs, 60; rear pads too — four; new front discs — the rear two only', async () => {
    const o = await job();
    await add(o.id, 'FRONT BRAKE PADS');
    let s = (await followOf(o.id, 'skim'))!;
    expect([s.titleEn, s.qty, s.unitPriceFils, s.follow?.for]).toEqual(['DISC SKIMMING', 2, 3_000, ['FRONT BRAKE PADS']]);
    await add(o.id, 'REAR BRAKE PADS');
    s = (await followOf(o.id, 'skim'))!;
    expect([s.qty, s.follow?.qty, s.follow?.for]).toEqual([4, 4, ['FRONT BRAKE PADS', 'REAR BRAKE PADS']]);
    await add(o.id, 'FRONT BRAKE DISCS');
    s = (await followOf(o.id, 'skim'))!;
    expect([s.qty, s.follow?.for]).toEqual([2, ['REAR BRAKE PADS']]);
    // one skimming line, never two
    expect((await lines(o.id)).filter((i) => i.follow?.id === 'skim')).toHaveLength(1);
  });

  it('pads with new discs on the same axle — none; brake shoes — none', async () => {
    const o = await job();
    await add(o.id, 'FRONT BRAKE PADS & DISCS');
    await add(o.id, 'REAR BRAKE SHOES');
    expect((await lines(o.id)).some((i) => i.follow)).toBe(false);
  });

  it('the pads renamed in their sheet — the skimming follows', async () => {
    const o = await job();
    const p = await add(o.id, 'ENGINE MOUNT');
    await updateItem(p.id, { titleEn: 'BRAKE PADS' });
    await ensureFollowUps(o.id);
    expect((await followOf(o.id, 'skim'))?.qty).toBe(2);
  });

  it('a bin entry brought back by hand — wanted again', async () => {
    const o = await job();
    await add(o.id, 'FRONT BRAKE PADS');
    const s = (await followOf(o.id, 'skim'))!;
    await removeLines([s.id]);
    expect((await db.orders.get(o.id))?.followOff).toEqual(['skim']);
    await restoreFromBin(o.id, [s.id]);
    expect((await db.orders.get(o.id))?.followOff).toBeUndefined();
    expect((await lines(o.id)).filter((i) => i.follow?.id === 'skim')).toHaveLength(1);
  });

  it('the owner’s own price per disc', async () => {
    await saveFollowUps({ skim: { fils: 3_500 } });
    const o = await job();
    await add(o.id, 'BRAKE PADS FRONT & REAR');
    const s = (await followOf(o.id, 'skim'))!;
    expect([s.qty, s.unitPriceFils]).toEqual([4, 3_500]);
  });
});

describe('the AC’s circuit opened — its gas, priced by the history (v1.74)', () => {
  it('the nearest car’s price; none — no price', async () => {
    const h = await job('Toyota', 'Camry');
    await addItem(h.id, { kind: 'labor', block: 'A', titleEn: 'AC GAS REFILL', unitPriceFils: 18_000 });
    const o = await job('Toyota', 'Camry');
    await add(o.id, 'AC COMPRESSOR');
    const g = (await followOf(o.id, 'acGas'))!;
    expect([g.titleEn, g.unitPriceFils, g.histPrice?.from]).toEqual(['AC GAS REFILL', 18_000, 'model']);
    const p = await job('Nissan', 'Patrol');
    await add(p.id, 'CONDENSER');
    expect((await followOf(p.id, 'acGas'))?.unitPriceFils).toBe(0);
  });
});

describe('the garage’s AI — only a line the rules do not know (v1.74)', () => {
  it('asked once for the name; its word adds the service with its mark and a card; «Отменить» takes it off for good', async () => {
    const asked: unknown[] = [];
    setAiTransport(async (path, body) => {
      asked.push({ path, body });
      if (path === 'follow') return { lines: [{ name: 'TRAK ROD ASSY', needs: ['align'] }] };
      return {};
    });
    const seen: AiNotice[] = [];
    const off = onAiNotice((n) => seen.push(n));
    try {
      const o = await job();
      await add(o.id, 'TRAK ROD ASSY');
      expect(await followOf(o.id, 'align')).toBeUndefined();
      expect(await aiFollowUps(o.id)).toBe(true);
      const a = (await followOf(o.id, 'align'))!;
      expect(a.follow).toMatchObject({ id: 'align', ai: true, for: ['TRAK ROD ASSY'] });
      expect(asked).toEqual([{ path: 'follow', body: { names: ['TRAK ROD ASSY'] } }]);
      // asked once: its word kept on the line
      expect(await aiFollowUps(o.id)).toBe(false);
      expect(asked).toHaveLength(1);
      const card = seen.find((n) => n.kind === 'follow');
      expect(card).toMatchObject({ kind: 'follow', lines: [{ title: 'WHEEL ALIGNMENT', qty: 1, for: ['TRAK ROD ASSY'] }] });
      await card!.undo();
      expect(await followOf(o.id, 'align')).toBeUndefined();
      expect((await db.orders.get(o.id))?.followOff).toEqual(['align']);
    } finally {
      off();
      setAiTransport(undefined);
    }
  });
});
