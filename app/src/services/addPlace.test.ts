import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { additionsOf, adviceGroup, chosenGroup, draftGroup, groupLines, placeFor, placeOf, tabsOf } from '../domain/lineGroups';
import { sameOnJob } from '../domain/lineTwins';
import { liveLines } from '../domain/flow';
// (loaded before the lines are taken off: `removeLines` calls it after, when this file may be done)
import './buyOk';
import { addDeclinedBack, addItem, ensureLabourLine } from './estimate';
import { removeLines, restoreLines } from './flow';
import { copyToGroup, dropCopies, intoNewGroup, moveToGroup, putLinesBack, renameLineGroup } from './lineGroups';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.151, №18 — «Один ＋» (the owner 31/12: «Номер 18 вариант 1»): the one «＋» asks where a line goes; a tab comes with its first
 * line and there is no empty one. Played on made-up data.
 */

const job = () =>
  checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Toyota', model: 'Camry', name: 'Place Test', phone: '050 333 4477', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const now = async (id: string) => ({ order: (await db.orders.get(id))!, items: await db.items.where('orderId').equals(id).toArray() });
const put = (id: string, titleEn: string) => (group?: string) => addItem(id, { kind: 'part', block: 'A', titleEn, ...(group ? { group } : {}) });

describe('v1.151 (№18): a tab comes with its first line', () => {
  it('nothing picked — the job; the draft, the advice, an addition are made with the line', async () => {
    const o = await job();
    await put(o.id, 'FRONT BRAKE PADS')();
    let n = await now(o.id);
    expect(placeFor(n.order, n.items, 'job')).toEqual({});
    expect(placeFor(n.order, n.items, 'draft')).toEqual({ make: 'draft' });
    expect(placeFor(n.order, n.items, 'advice')).toEqual({ make: 'advice' });
    expect(placeFor(n.order, n.items, 'more')).toEqual({ make: 'parts' });
    expect(n.order.lineGroups).toBeUndefined();

    const draft = await intoNewGroup(o.id, 'draft', put(o.id, 'SHOCK ABSORBERS'));
    n = await now(o.id);
    expect(draftGroup(n.order)?.id).toBe(draft.group);
    expect(tabsOf(n.order, n.items)).toHaveLength(2);
    expect(draft.out).toMatchObject({ group: draft.group, unconfirmed: 'group' });
    // Seen by the manager only: not a line the job counts.
    expect(liveLines(n.items).map((i) => i.titleEn)).toEqual(['FRONT BRAKE PADS']);
    expect(placeFor(n.order, n.items, 'draft')).toEqual({ id: draft.group });
    expect(placeOf(n.order, draft.group)).toBe('draft');
    expect(placeOf(n.order, chosenGroup(n.order))).toBe('job');

    const advice = await intoNewGroup(o.id, 'advice', put(o.id, 'TIMING BELT'));
    const more = await intoNewGroup(o.id, 'parts', put(o.id, 'WIPER BLADES'));
    n = await now(o.id);
    expect(adviceGroup(n.order)?.id).toBe(advice.group);
    expect(placeOf(n.order, advice.group)).toBe('advice');
    expect(placeOf(n.order, more.group)).toBe('more');
    // The addition counts at once.
    expect(liveLines(n.items).map((i) => i.titleEn).sort()).toEqual(['FRONT BRAKE PADS', 'WIPER BLADES']);
    // The labour charge — of the work only, never of the draft and the recommendations.
    for (const g of [draft.group, advice.group]) await ensureLabourLine(o.id, g);
    n = await now(o.id);
    expect(groupLines(n.order, n.items, draft.group)).toHaveLength(1);
    expect(groupLines(n.order, n.items, advice.group)).toHaveLength(1);
  });

  it('two lines typed fast are of one new addition; the second asked «ещё одно» — of another', async () => {
    const o = await job();
    await put(o.id, 'OIL FILTER')();
    let mine: string | undefined;
    const line = (name: string) => intoNewGroup(o.id, 'parts', put(o.id, name), () => mine).then((r) => ((mine = r.group), r));
    const [a, b] = await Promise.all([line('WIPER BLADES'), line('WASHER PUMP')]);
    expect(a.group).toBe(b.group);
    let n = await now(o.id);
    expect(tabsOf(n.order, n.items)).toHaveLength(2);
    // Still being made — the next «Дополнение» is it.
    expect(placeFor(n.order, n.items, 'more')).toEqual({ id: a.group });
    const other = await intoNewGroup(o.id, 'parts', put(o.id, 'HORN'));
    n = await now(o.id);
    expect(other.group).not.toBe(a.group);
    expect(additionsOf(n.order, n.items).map((g) => g.id)).toEqual([a.group, other.group]);
    // One labour charge for the two, though each asked for it at once (it came twice).
    await Promise.all([ensureLabourLine(o.id, a.group), ensureLabourLine(o.id, a.group)]);
    n = await now(o.id);
    expect(groupLines(n.order, n.items, a.group).filter((i) => i.autoLabour)).toHaveLength(1);
    // The one open wins over the last.
    expect(placeFor(n.order, n.items, 'more', a.group)).toEqual({ id: a.group });
  });

  it('an addition the customer was told of is not added to by «Дополнение» from another tab — a new one', async () => {
    const o = await job();
    await put(o.id, 'OIL FILTER')();
    const { group } = await intoNewGroup(o.id, 'parts', put(o.id, 'WIPER BLADES'));
    let n = await now(o.id);
    await db.items.update(groupLines(n.order, n.items, group)[0].id, { approvalState: 'pending' });
    n = await now(o.id);
    expect(placeFor(n.order, n.items, 'more')).toEqual({ make: 'parts' });
    expect(placeFor(n.order, n.items, 'more', group)).toEqual({ id: group });
  });

  it('the line failed — no tab and no groups on the job', async () => {
    const o = await job();
    await put(o.id, 'OIL FILTER')();
    const was = (await now(o.id)).order;
    await expect(intoNewGroup(o.id, 'draft', () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    const { order } = await now(o.id);
    expect([order.lineGroups, order.groupsAre]).toEqual([was.lineGroups, was.groupsAre]);
    // Nothing written — the same.
    await intoNewGroup(o.id, 'parts', async () => null);
    expect((await now(o.id)).order.lineGroups).toBeUndefined();
    // A job with a draft: the failed addition leaves the draft where it is.
    const { group } = await intoNewGroup(o.id, 'draft', put(o.id, 'HORN'));
    await expect(intoNewGroup(o.id, 'parts', () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    const after = await now(o.id);
    expect(tabsOf(after.order, after.items).map((g) => g.id)).toEqual([chosenGroup(after.order), group]);
    expect(after.order.lineGroups).toHaveLength(2);
  });

  it('its last line taken off — no tab; brought back — the tab is back; the next addition takes the empty one', async () => {
    const o = await job();
    await put(o.id, 'OIL FILTER')();
    const { group, out } = await intoNewGroup(o.id, 'parts', put(o.id, 'WIPER BLADES'));
    const gone = await removeLines([out.id]);
    let n = await now(o.id);
    for (const i of groupLines(n.order, n.items, group)) await removeLines([i.id]);
    n = await now(o.id);
    expect(tabsOf(n.order, n.items)).toHaveLength(1);
    expect(placeFor(n.order, n.items, 'more')).toEqual({ make: 'parts' });
    await restoreLines(gone);
    n = await now(o.id);
    expect(tabsOf(n.order, n.items).map((g) => g.id)).toContain(group);
    await removeLines([out.id]);
    expect((await intoNewGroup(o.id, 'parts', put(o.id, 'HORN'))).group).toBe(group);
    expect((await now(o.id)).order.lineGroups).toHaveLength(2);
    // One he named himself keeps its name for its own lines.
    await renameLineGroup(o.id, group, 'Bumper');
    n = await now(o.id);
    for (const i of groupLines(n.order, n.items, group)) await removeLines([i.id]);
    expect((await intoNewGroup(o.id, 'parts', put(o.id, 'FENDER'))).group).not.toBe(group);
  });

  it('picked lines moved or copied into a draft the job had not; «Отменить» leaves no tab', async () => {
    const o = await job();
    const a = await put(o.id, 'OIL FILTER')();
    const b = await put(o.id, 'TIMING BELT')();
    const moved = await intoNewGroup(o.id, 'advice', (g) => moveToGroup([b.id], g));
    let n = await now(o.id);
    expect(n.items.find((i) => i.id === b.id)).toMatchObject({ group: moved.group, unconfirmed: 'group' });
    expect(tabsOf(n.order, n.items)).toHaveLength(2);
    await putLinesBack(moved.out!);
    n = await now(o.id);
    expect(tabsOf(n.order, n.items)).toHaveLength(1);
    expect(liveLines(n.items).some((i) => i.id === b.id)).toBe(true);
    const copied = await intoNewGroup(o.id, 'draft', (g) => copyToGroup([a.id], g));
    expect(copied.out!.ids).toHaveLength(1);
    await dropCopies(copied.out!);
    n = await now(o.id);
    expect(tabsOf(n.order, n.items)).toHaveLength(1);
    // A line the customer was told of does not go into the draft: nothing is made for it.
    await db.items.update(a.id, { approvalState: 'approved' });
    const none = await intoNewGroup(o.id, 'draft', (g) => moveToGroup([a.id], g));
    expect(none.out).toBeNull();
    n = await now(o.id);
    expect(tabsOf(n.order, n.items)).toHaveLength(1);
  });

  it('options to choose: another option is its own; the job’s group — «В заказ»', async () => {
    const o = await job();
    await put(o.id, 'ORIGINAL PADS')();
    const opt = await intoNewGroup(o.id, 'choice', put(o.id, 'COPY PADS'));
    const n = await now(o.id);
    expect(n.order.groupsAre).toBe('choice');
    expect(opt.out.unconfirmed).toBe('group');
    expect(placeFor(n.order, n.items, 'more')).toEqual({ make: 'choice' });
    expect(placeFor(n.order, n.items, 'more', opt.group)).toEqual({ id: opt.group });
    expect(placeFor(n.order, n.items, 'job', opt.group)).toEqual({ id: chosenGroup(n.order) });
    expect(sameOnJob(n.order, n.items, 'COPY PADS', chosenGroup(n.order))).toBeUndefined();
  });

  it('what was declined before comes back into the group open', async () => {
    const o = await job();
    const was = await put(o.id, 'REAR DISCS')();
    const { group } = await intoNewGroup(o.id, 'parts', put(o.id, 'HORN'));
    expect((await addDeclinedBack(o.id, was.id, group)).group).toBe(group);
  });
});
