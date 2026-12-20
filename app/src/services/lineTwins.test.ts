import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { liveLines } from '../domain/flow';
import { itemAmounts } from '../domain/items';
import { groupsOf, movable } from '../domain/lineGroups';
import { extraTwins, lineTwins, sameOnJob, twinName } from '../domain/lineTwins';
import { sumAmounts } from '../domain/vat';
import { addItem, sendVersion } from './estimate';
import { approveAll } from './flow';
import { addLineGroup, copyToGroup, moveToGroup, putLinesBack } from './lineGroups';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.101 — the owner's note №100: «сделать защиту от случайных дублей». Job №546 on 20/12 (played here on made-up data): «RTA
 * PASSING», agreed, could not be moved to the group «INSURANCE/RTA» — it was copied, both counted (the groups are additions), and the
 * invoice billed it twice. Now an agreed line moves between additions; a line counted twice is found — the job's screen marks it,
 * «Готово» says it and takes the extra draft off; «Добавить позицию» asks a second tap.
 */

const job = () =>
  checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Kia', model: 'Carnival', name: 'Twins Test', phone: '050 333 4466', docLanguage: 'en', complaint: 'RTA', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const lines = async (orderId: string) => db.items.where('orderId').equals(orderId).toArray();
const total = async (orderId: string) => sumAmounts(liveLines(await lines(orderId)).map(itemAmounts)).gross;

describe('v1.101: the same line twice on a job', () => {
  it('job №546: an agreed line moves to an addition (its word kept, the total the same); a copy of it is found as twice', async () => {
    const o = await job();
    const rta = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'RTA PASSING', unitPriceFils: 17000 });
    await sendVersion(o.id, { via: 'whatsapp' });
    await approveAll(o.id);
    const before = await total(o.id);
    const g2 = await addLineGroup(o.id);
    let order = (await db.orders.get(o.id))!;
    const agreed = (await db.items.get(rta.id))!;
    expect(agreed.approvalState).toBe('approved');
    // additions: an agreed line can be moved (not into the recommendations)
    expect(movable(agreed, order)).toBe(true);
    expect(movable(agreed)).toBe(false);

    // a copy — the line counted twice: both found, the copy (a draft) is the extra one
    const made = (await copyToGroup([rta.id], g2.id))!;
    let all = await lines(o.id);
    const twins = lineTwins(order, all);
    expect([...twins.keys()].sort()).toEqual([rta.id, made.ids[0]].sort());
    expect(extraTwins(twins, all).map((i) => i.id)).toEqual([made.ids[0]]);
    expect(await total(o.id)).toBe(before * 2);
    await db.items.delete(made.ids[0]);

    // the move: in the addition, still agreed, the total the same, no twins
    const was = (await moveToGroup([rta.id], g2.id))!;
    const moved = (await db.items.get(rta.id))!;
    expect([moved.group, moved.approvalState, moved.unconfirmed]).toEqual([g2.id, 'approved', undefined]);
    expect(await total(o.id)).toBe(before);
    all = await lines(o.id);
    order = (await db.orders.get(o.id))!;
    expect(lineTwins(order, all).size).toBe(0);
    // «Отменить» — back where it was
    await putLinesBack(was);
    expect((await db.items.get(rta.id))!.group).toBe(was.lines[0].group);
  });

  it('options to choose: the same line in another option is the point — not twice; an agreed line does not move there', async () => {
    const o = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000 });
    const g2 = await addLineGroup(o.id, 'choice');
    await copyToGroup([pads.id], g2.id);
    const order = (await db.orders.get(o.id))!;
    const all = await lines(o.id);
    expect(lineTwins(order, all).size).toBe(0);
    // «Добавить позицию»: only within the option open
    expect(sameOnJob(order, all, 'front brake pads', groupsOf(order)[0].id)?.id).toBe(pads.id);
    expect(sameOnJob(order, all, 'FRONT BRAKE PADS', g2.id)?.group).toBe(g2.id);
    expect(movable({ ...pads, approvalState: 'approved' }, order)).toBe(false);
  });

  it('additions: a name typed again is found anywhere on the job, but the recommendations; not its other side or description', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'RTA PASSING', unitPriceFils: 17000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'TYRE', detail: 'MICHELIN', unitPriceFils: 40000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'TYRE', detail: 'BRIDGESTONE', unitPriceFils: 38000 });
    const g2 = await addLineGroup(o.id);
    const advice = await addLineGroup(o.id, 'advice');
    let order = (await db.orders.get(o.id))!;
    let all = await lines(o.id);
    expect(sameOnJob(order, all, ' rta passing. ', g2.id)).toBeTruthy();
    expect(sameOnJob(order, all, 'RTA PASSING', advice.id)).toBeUndefined();
    expect(sameOnJob(order, all, 'REAR BRAKE PADS', g2.id)).toBeUndefined();
    // two tyres of different makes — two lines, not one twice
    expect(lineTwins(order, all).size).toBe(0);
    // the same typed twice — twice; a recommendation of it — not (out of the total)
    const again = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'RTA PASSING', unitPriceFils: 17000, group: g2.id });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'RTA PASSING', group: advice.id });
    order = (await db.orders.get(o.id))!;
    all = await lines(o.id);
    const twins = lineTwins(order, all);
    expect(twins.size).toBe(2);
    expect(extraTwins(twins, all).map((i) => i.id)).toEqual([again.id]);
  });

  it('the labour charge of each addition is its own — not twice; the same labour typed twice in one group — twice', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', unitPriceFils: 10000 });
    const g2 = await addLineGroup(o.id);
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', unitPriceFils: 15000, group: g2.id });
    let order = (await db.orders.get(o.id))!;
    expect(lineTwins(order, await lines(o.id)).size).toBe(0);
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', unitPriceFils: 10000 });
    order = (await db.orders.get(o.id))!;
    expect(lineTwins(order, await lines(o.id)).size).toBe(2);
  });

  it('a name as compared: capitals, one space, no dot at its end', () => {
    expect(twinName('  rta   passing. ')).toBe('RTA PASSING');
    expect(twinName('Замена масла,')).toBe('ЗАМЕНА МАСЛА');
  });
});
