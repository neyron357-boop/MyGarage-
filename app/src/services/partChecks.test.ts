import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { AHMED, BOSS, Play } from '../domain/parts/play';
import type { PartState } from '../domain/parts/types';
import type { OrderItem } from '../domain/types';
import { createCustomer } from './customers';
import { addItem } from './estimate';
import { checkIn, loadOrderBundle } from './orders';
import { askMechanic, askText, jobParts, mechanicUrl, needMechanic, partDo, partStops, setPartsTransport, takePart, takeWords } from './partChecks';
import { ensureSeed } from './seed';
import { SyncError } from './sync/api';

/* v1.133: the parts' confirmations in the app — what holds an order here, and how the garage's server is spoken to. Invented data. */

const SINCE = '2020-01-01T00:00:00.000Z';
let asked: Record<string, unknown>[] = [];
const names = (items: OrderItem[]) => items.map((i) => i.titleEn).join(', ');

async function job(title = 'MAIN SEAL') {
  const c = await createCustomer({ name: 'Test Client', phone: '050 000 0001', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const { id } = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '10203' }, make: 'Hyundai', model: 'Sonata', year: 2016, name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Leak', arrivedNow: true });
  const i = await addItem(id, { kind: 'part', block: 'A', titleEn: title, qty: 1 });
  return { id, item: i };
}
/** The part's copy as the server would send it, played on the very line. */
async function copy(orderId: string, itemId: string, make: (p: Play) => Play): Promise<PartState> {
  const b = await loadOrderBundle(orderId);
  const v = b!.vehicle;
  const item = b!.items.find((x) => x.id === itemId)!;
  const play = make(new Play({ names: [item.titleEn!], qty: item.qty, car: { id: v.id, make: v.make, model: v.model, year: v.year } }));
  const p = { ...play.p!, id: itemId, orderId };
  await db.partChecks.put(p);
  return p;
}
const stops = async (orderId: string) => {
  const b = (await loadOrderBundle(orderId))!;
  return partStops(b.order, b.vehicle, b.items.filter((i) => i.kind === 'part'));
};

beforeEach(async () => {
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  asked = [];
});
afterEach(async () => {
  setPartsTransport(undefined);
  await db.delete();
});

describe('the order is held until the mechanic says which part it is', () => {
  it('a server without the confirmations holds nothing', async () => {
    const { id } = await job();
    expect((await stops(id)).size).toBe(0);
    expect(await jobParts(id)).toBeUndefined();
  });

  it('a new part not on the server yet is held; one from before is not', async () => {
    const { id, item } = await job();
    await db.partChecks.put({ id: 'setup', orderId: '', since: SINCE, v: 1 });
    expect((await stops(id)).get(item.id)).toEqual(['new']);
    await db.partChecks.put({ id: 'setup', orderId: '', since: '2099-01-01T00:00:00.000Z', v: 1 });
    expect((await stops(id)).size).toBe(0);
  });

  it('confirmed — free; the line changed on this device since — held again; the price alone changes nothing', async () => {
    const { id, item } = await job('REAR CRANKSHAFT SEAL');
    await db.partChecks.put({ id: 'setup', orderId: '', since: SINCE, v: 1 });
    const p = await copy(id, item.id, (x) => x);
    const b = (await loadOrderBundle(id))!;
    await expect(needMechanic(b.order, b.vehicle, b.items.filter((i) => i.kind === 'part'), names)).rejects.toMatchObject({ code: 'buyOk.err.mechanic', params: { names: 'REAR CRANKSHAFT SEAL' } });
    if (p.questions.some((q) => q.need && !p.answers[q.k])) return;
    await copy(id, item.id, (x) => x.says({ do: 'confirm' }));
    expect((await stops(id)).size).toBe(0);
    await db.items.update(item.id, { unitPriceFils: 12300, costPriceFils: 4500 });
    expect((await stops(id)).size).toBe(0);
    await db.items.update(item.id, { qty: 2 });
    expect((await stops(id)).get(item.id)).toEqual(['again']);
  });

  it('ordered without the mechanic by a written reason — free, and never called confirmed', async () => {
    const { id, item } = await job('BATTERY');
    await db.partChecks.put({ id: 'setup', orderId: '', since: SINCE, v: 1 });
    const p = await copy(id, item.id, (x) => x.does({ do: 'override', reason: 'The car stands on the lift' }));
    expect((await stops(id)).size).toBe(0);
    expect(p.confs).toHaveLength(0);
  });
});

describe('the server is spoken to', () => {
  it('a lost answer: the same command with the same number, done once', async () => {
    let n = 0;
    setPartsTransport(async (body) => {
      asked.push(body);
      if (n++ === 0) throw new SyncError(0, 'network');
      return { ok: true, parts: [] };
    });
    await partDo({ do: 'override', part: 'p', reason: 'x' });
    expect(asked).toHaveLength(2);
    expect(asked[0].op).toBeTruthy();
    expect(asked[1].op).toBe(asked[0].op);
  });

  it('its refusals are said in words; an older server is named as such', async () => {
    setPartsTransport(async () => {
      throw new SyncError(409, 'stale');
    });
    await expect(partDo({ do: 'oem', part: 'p' })).rejects.toMatchObject({ code: 'pc.err.stale' });
    setPartsTransport(async () => {
      throw new SyncError(404, 'not found');
    });
    await expect(partDo({ do: 'oem', part: 'p' })).rejects.toMatchObject({ code: 'pc.err.old' });
  });

  it('the message has the car, the plate, the job and the link — no price', async () => {
    setPartsTransport(async (body) => {
      asked.push(body);
      return { ok: true, link: { id: 'l', code: 'ABC234', key: 'K'.repeat(16), until: '2027-01-01', to: { id: 'm1', name: 'Ahmed' } }, asked: 1 };
    });
    const { id, item } = await job();
    await db.items.update(item.id, { unitPriceFils: 98700 });
    const { link } = await askMechanic(id, 'm1', [item.id]);
    expect(asked[0]).toMatchObject({ do: 'ask', order: id, employee: 'm1', parts: [item.id] });
    const b = (await loadOrderBundle(id))!;
    const text = askText(b, 'DXB K 10203', mechanicUrl(link));
    expect(text).toContain('PARTS CONFIRMATION REQUIRED');
    expect(text).toContain('Hyundai Sonata 2016');
    expect(text).toContain(`ABC234${'K'.repeat(16)}`);
    expect(text).not.toContain('987');
  });
});

describe('the mechanic’s word on the job’s line', () => {
  it('taken over by a tap, and taken back', async () => {
    const { id, item } = await job();
    const p = await copy(id, item.id, (x) => x);
    const back = await takeWords({ ...p, spec: { ...p.spec, name: 'REAR MAIN SEAL', qty: 2 } });
    expect(await db.items.get(item.id)).toMatchObject({ titleEn: 'REAR MAIN SEAL', qty: 2 });
    await back();
    expect(await db.items.get(item.id)).toMatchObject({ titleEn: 'MAIN SEAL', qty: 1 });
  });

  it('…of a line agreed at 10 % off with another: the discount follows the line, and is agreed as it was once taken back', async () => {
    const { id, item } = await job();
    await db.items.update(item.id, { unitPriceFils: 20000, unitGrossFils: undefined });
    await addItem(id, { kind: 'fee', block: 'A', titleEn: 'Check', unitPriceFils: 10000 });
    const { setDiscount, syncDiscount } = await import('./discount');
    await setDiscount(id, { pctBp: 1000 });
    const { approveAll } = await import('./flow');
    await approveAll(id);
    const off = async () => (await db.items.where('orderId').equals(id).toArray()).filter((i) => i.kind === 'discount').map((i) => [i.approvalState, i.unitGrossFils]);
    expect(await off()).toEqual([['approved', 3150]]);
    const p = await copy(id, item.id, (x) => x);
    const back = await takeWords({ ...p, spec: { ...p.spec, name: 'REAR MAIN SEAL', qty: 2 } });
    await syncDiscount(id);
    expect(await off()).toEqual([['draft', 5250]]);
    await back();
    expect(await off()).toEqual([['approved', 3150]]);
    // (v1.154.1: with a line without VAT added since — one discount, the sum it was)
    await addItem(id, { kind: 'fee', block: 'A', titleEn: 'RTA fee', unitPriceFils: 5000, vatRateBp: 0 });
    await syncDiscount(id);
    const was = await db.items.where('orderId').equals(id).toArray();
    const again = await takeWords({ ...p, spec: { ...p.spec, name: 'REAR MAIN SEAL', qty: 2 } });
    await syncDiscount(id);
    await again();
    await syncDiscount(id);
    expect((await db.items.where('orderId').equals(id).toArray()).map((i) => [i.id, i.approvalState, i.unitPriceFils])).toEqual(was.map((i) => [i.id, i.approvalState, i.unitPriceFils]));
  });

  it('both sides and one piece: put as he confirmed it, not made two by the name', async () => {
    const { id, item } = await job('SHOCK ABSORBER');
    const p = await copy(id, item.id, (x) => x);
    await takeWords({ ...p, spec: { ...p.spec, name: 'FRONT SHOCK ABSORBER LEFT AND RIGHT', qty: 1 } });
    expect(await db.items.get(item.id)).toMatchObject({ titleEn: 'FRONT SHOCK ABSORBER LEFT AND RIGHT', qty: 1 });
  });

  it('a line waiting for the customer’s answer is taken over too: a draft again', async () => {
    const { id, item } = await job();
    const p = await copy(id, item.id, (x) => x);
    await db.items.update(item.id, { approvalState: 'pending', unitPriceFils: 10000 });
    await takeWords({ ...p, spec: { ...p.spec, name: 'REAR MAIN SEAL' } });
    expect(await db.items.get(item.id)).toMatchObject({ titleEn: 'REAR MAIN SEAL', approvalState: 'draft' });
  });

  it('the garage’s server put back to the version before: no order is held any more', async () => {
    const { id } = await job();
    await db.partChecks.put({ id: 'setup', orderId: '', since: SINCE, v: 1 });
    setPartsTransport(async () => {
      throw new SyncError(404, 'not found');
    });
    const b = (await loadOrderBundle(id))!;
    await needMechanic(b.order, b.vehicle, b.items.filter((i) => i.kind === 'part'), names);
    expect((await stops(id)).size).toBe(0);
  });

  it('a part he asked for himself comes on the job once, under its own story', async () => {
    const { id } = await job();
    const p = new Play({}).add({ name: 'DRAIN PLUG', qty: 1 }, AHMED).p!;
    const mine = { ...p, id: 'mech-part-1', orderId: id };
    await takePart(mine);
    await takePart(mine);
    expect(await db.items.where('orderId').equals(id).filter((i) => i.id === 'mech-part-1').count()).toBe(1);
    expect(BOSS.kind).toBe('manager');
  });
});
