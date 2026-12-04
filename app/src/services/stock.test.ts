import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { createCustomer } from './customers';
import { addItem } from './estimate';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { setAiTransport } from './ai';
import { readPartLabel } from './partLabel';
import { addStockPart, loadStock, putOnStock, removeStockPart, returnToStock, retakeStock, saveStockPhotos, STOCK_PHOTO, stockForJob, stockPhotos, takeFromStock, undoStockPhotos, undoTakeFromStock, updateStockPart } from './stock';

/* v1.24: the garage's own stock at work. Every customer, car and part is made up. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

async function job(model = 'Camry', plate = '12345') {
  const c = await createCustomer({ name: 'Omar', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  return checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: plate }, make: 'Toyota', model, name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
}

describe('the stock and the jobs', () => {
  it('a job’s part the shelf has is offered under it; taken — its cost and price, here; «Отменить» — as it was', async () => {
    const bumper = await addStockPart({ name: 'camry front bumper', qty: 1, costFils: 40000, place: 'Shelf 2' });
    expect(bumper.name).toBe('CAMRY FRONT BUMPER');
    const o = await job();
    const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front bumper', unitPriceFils: 0 });
    const fits = await stockForJob(o.id);
    expect(fits.get(i.id)!.map((f) => [f.part.id, f.near, f.left])).toEqual([[bumper.id, 2, 1]]);

    const { before, took } = await takeFromStock(i.id, bumper.id);
    expect(took).toBe(1);
    const taken = (await db.items.get(i.id))!;
    expect(taken).toMatchObject({ fromStock: { id: bumper.id, qty: 1 }, costPriceFils: 40000, procurementStatus: 'received' });
    expect(taken.unitPriceFils).toBeGreaterThan(40000);
    // nothing left — not offered to another job
    const other = await job('Camry', '54321');
    await addItem(other.id, { kind: 'part', block: 'A', titleEn: 'FRONT BUMPER', unitPriceFils: 0 });
    expect((await stockForJob(other.id)).size).toBe(0);
    await expect(takeFromStock(i.id, bumper.id)).rejects.toThrow();

    await undoTakeFromStock(i.id, before);
    const back = (await db.items.get(i.id))!;
    expect(back.fromStock).toBeUndefined();
    expect(back.costPriceFils).toBeUndefined();
    expect(back.unitPriceFils).toBe(0);
    expect(back.procurementStatus ?? 'needed').toBe('needed');
    expect((await stockForJob(other.id)).size).toBe(1);
  });

  it('another model’s part is not offered', async () => {
    await addStockPart({ name: 'FRONT BUMPER', make: 'Toyota', model: 'Corolla', qty: 1 });
    const o = await job('Camry');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BUMPER', unitPriceFils: 0 });
    expect((await stockForJob(o.id)).size).toBe(0);
  });

  it('the shelf says which open job wants each part, and which took it; a refused line gives it back', async () => {
    const pads = await addStockPart({ name: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry', qty: 2, costFils: 9000 });
    const o = await job();
    const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 0 });
    let rows = await loadStock();
    expect(rows[0]).toMatchObject({ left: 2 });
    expect(rows[0].fits.map((f) => f.item.id)).toEqual([i.id]);

    await takeFromStock(i.id, pads.id);
    rows = await loadStock();
    expect(rows[0].left).toBe(1);
    expect(rows[0].fits).toEqual([]);
    expect(rows[0].taken.map((t) => t.order.id)).toEqual([o.id]);

    // one piece sold elsewhere: one came, the job holds it — none left; never fewer than the jobs took
    await updateStockPart(pads.id, { name: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry', qty: 1, costFils: 9000 });
    expect((await loadStock())[0].left).toBe(0);
    await db.items.update(i.id, { fromStock: { id: pads.id, qty: 2, at: '2026-12-01T09:00:00.000Z' } });
    await expect(updateStockPart(pads.id, { name: 'FRONT BRAKE PADS', qty: 1 })).rejects.toThrow();
    await db.items.update(i.id, { fromStock: { id: pads.id, qty: 1, at: '2026-12-01T09:00:00.000Z' } });

    // the customer refused it: back on the shelf
    await db.items.update(i.id, { approvalState: 'declined' });
    rows = await loadStock();
    expect(rows[0].left).toBe(1);
    expect(rows[0].taken).toEqual([]);
  });

  it('«Вернуть на склад» — the line wants its part again; «Отменить» takes it again', async () => {
    const p = await addStockPart({ name: 'OIL FILTER', make: 'Toyota', model: 'Camry', qty: 1, costFils: 2500 });
    const o = await job();
    const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'OIL FILTER', unitPriceFils: 0 });
    await takeFromStock(i.id, p.id);
    const before = await returnToStock(i.id);
    let now = (await db.items.get(i.id))!;
    expect(now.fromStock).toBeUndefined();
    expect(now.costPriceFils).toBeUndefined();
    expect(now.procurementStatus).toBe('needed');
    await retakeStock(i.id, before);
    now = (await db.items.get(i.id))!;
    expect(now.fromStock?.id).toBe(p.id);
  });

  it('a part off a job onto the shelf, once; off the list — offered no more', async () => {
    const o = await job();
    const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR', unitPriceFils: 0 });
    await db.items.update(i.id, { costPriceFils: 30000, partNumber: '16400-0V010' });
    const p = await putOnStock(i.id);
    expect(p).toMatchObject({ name: 'RADIATOR', make: 'Toyota', model: 'Camry', costFils: 30000, partNumber: '16400-0V010', fromItem: i.id });
    await expect(putOnStock(i.id)).rejects.toThrow();
    const other = await job('Camry', '77777');
    const j = await addItem(other.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR', unitPriceFils: 0 });
    expect((await stockForJob(other.id)).get(j.id)?.[0].part.id).toBe(p.id);
    await removeStockPart(p.id);
    expect((await stockForJob(other.id)).size).toBe(0);
  });
});

describe('v1.24: the phone told when a job needs a part the shelf has', () => {
  it('said once with the job and its parts; not when the manager turned it off', async () => {
    const { setNewsTransport } = await import('./news');
    const { stockNews } = await import('./stockNews');
    const { saveSettings } = await import('./settings');
    const { notifyOf } = await import('../domain/notify');
    const told: { key: string; title: string; body?: string; url?: string }[] = [];
    setNewsTransport(async (item) => void told.push(item));
    try {
      await addStockPart({ name: 'FRONT BUMPER', make: 'Toyota', model: 'Camry', qty: 1, costFils: 40000 });
      const o = await job();
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front bumper', unitPriceFils: 0 });
      expect(await stockNews()).toBe(1);
      expect(told).toHaveLength(1);
      expect(told[0]).toMatchObject({ url: `#/orders/${o.id}` });
      expect(told[0].title).toContain('Toyota Camry');
      expect(told[0].body).toContain('FRONT BUMPER');
      // looked again: the same news, not again
      expect(await stockNews()).toBe(0);
      // the manager does not want it
      const other = await job('Camry', '88888');
      await addItem(other.id, { kind: 'part', block: 'A', titleEn: 'FRONT BUMPER', unitPriceFils: 0 });
      await saveSettings({ notify: { ...notifyOf(undefined), news: { ...notifyOf(undefined).news, stock: false } } });
      expect(await stockNews()).toBe(0);
    } finally {
      setNewsTransport(undefined);
    }
  });
});

describe('v1.47.1 (note #41): a stock part photographed', () => {
  const jpeg = (n: number) => new File([new Uint8Array(3000).fill(n)], `p${n}.jpg`, { type: 'image/jpeg' });

  it('the photos are kept with the part at «Сохранить»; its row shows the first; «Отменить» — as it was', async () => {
    const p = await addStockPart({ name: 'oil filter', qty: 4 });
    const first = await saveStockPhotos(p.id, [jpeg(1), jpeg(2)]);
    expect(first.added).toHaveLength(2);
    const ids = await stockPhotos(p.id);
    // two kept in the same millisecond come in either order — the same order everywhere
    expect([...ids].sort()).toEqual([...first.added].sort());
    expect((await db.media.get(ids[0]))).toMatchObject({ ownerType: 'stock', ownerId: p.id, slot: STOCK_PHOTO, kind: 'photo' });
    expect((await loadStock()).find((r) => r.part.id === p.id)?.photo).toBe(ids[0]);
    // one more, the first taken off — and «Отменить»
    const done = await saveStockPhotos(p.id, [jpeg(3)], [ids[0]]);
    expect((await stockPhotos(p.id)).sort()).toEqual([ids[1], done.added[0]].sort());
    await undoStockPhotos(done);
    expect(await stockPhotos(p.id)).toEqual(ids);
    // a part with no photo — the box on its row
    const q = await addStockPart({ name: 'air filter', qty: 1 });
    expect((await loadStock()).find((r) => r.part.id === q.id)?.photo).toBeUndefined();
  });

  it('the garage’s AI reads the photo once; what it says is taken only when sure; no AI — nothing asked', async () => {
    const asked: { path: string; body: unknown }[] = [];
    let answer: unknown = { isPart: true, name: 'spark plug', partNumbers: ['90919-01253'], brand: 'DENSO', kind: 'aftermarket', make: 'Toyota', model: 'Corolla', confidence: 0.85 };
    setAiTransport(async (path, body) => (asked.push({ path, body }), answer));
    try {
      const f = jpeg(4);
      expect(await readPartLabel(f)).toEqual({ name: 'SPARK PLUG', partNumber: '90919-01253', brand: 'DENSO', kind: 'aftermarket', make: 'Toyota', model: 'Corolla' });
      await readPartLabel(f);
      expect(asked.map((a) => a.path)).toEqual(['label']);
      expect((asked[0].body as { image: { type: string } }).image.type).toBe('image/jpeg');
      answer = { isPart: true, name: 'X', partNumbers: [], brand: '', kind: '', confidence: 0.2 };
      expect(await readPartLabel(jpeg(5))).toBeUndefined();
      expect(await readPartLabel(new File(['%PDF'], 'a.pdf', { type: 'application/pdf' }))).toBeUndefined();
    } finally {
      setAiTransport(undefined);
    }
    expect(await readPartLabel(jpeg(6))).toBeUndefined();
  });
});
