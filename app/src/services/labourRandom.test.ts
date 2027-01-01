import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { addItem, ensureLabourLine } from './estimate';
import { removeLines, setUnconfirmed } from './flow';
import { withUndo } from './jobUndo';
import { addLineGroup, moveToGroup } from './lineGroups';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.154.1: whatever was done to a job before, a line off, into the archive or another tab and «Отменить» at once leaves the same lines
 * and sums — the app's labour charge and the services the parts brought included (services/jobUndo.ts `withUndo`).
 */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const PARTS = ['ALTERNATOR', 'BATTERY', 'FRONT BRAKE PADS', 'TIE ROD END', 'STARTER MOTOR', 'RADIATOR'];
const WORKS = ['ALTERNATOR REPLACEMENT', 'CAR WASH', 'FRONT BRAKE PADS REPLACEMENT'];

const lines = async (id: string) =>
  (await db.items.where('orderId').equals(id).toArray()).map((i) => `${i.id.slice(0, 6)} ${i.titleEn} ${i.unitPriceFils} ${i.qty} ${i.group ?? ''} ${i.unconfirmed ?? ''} ${!!i.autoLabour} ${i.approvalState}`).sort();

async function run(seed: number, steps: number) {
  const r = rng(seed);
  const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)];
  setDb(new GarageDB(`labour-${uid()}`));
  await ensureSeed();
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'V', number: '12345' }, make: 'Toyota', model: 'Camry', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
  const groups: (string | undefined)[] = [undefined];
  if (r() < 0.5) {
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: pick(PARTS), unitPriceFils: 50_000 });
    await ensureLabourLine(o.id);
    groups.push((await addLineGroup(o.id)).id);
  }
  const log: string[] = [];
  for (let n = 0; n < steps; n++) {
    const all = (await db.items.where('orderId').equals(o.id).toArray()).sort((a, b) => a.id.localeCompare(b.id));
    const own = all.filter((i) => !i.autoLabour && !i.follow);
    const act = own.length < 2 ? 0 : Math.floor(r() * 7);
    if (act <= 1) {
      const group = pick(groups);
      const part = r() < 0.7;
      const item = await addItem(o.id, { kind: part ? 'part' : 'labor', block: 'A', titleEn: pick(part ? PARTS : WORKS), unitPriceFils: 10_000 + Math.floor(r() * 90) * 1_000, ...(group ? { group } : {}) });
      await ensureLabourLine(o.id, group);
      log.push(`add ${item.titleEn}`);
      continue;
    }
    const line = pick(own);
    const before = await lines(o.id);
    const keep = r() < 0.4;
    log.push(`${['', '', 'off', 'archive', 'move', 'off', 'off'][act]} ${line.titleEn}${keep ? '' : ' undo'}`);
    if (act === 3 && line.unconfirmed === 'group') continue;
    if (act === 4 && groups.length < 2) continue;
    const to = act === 4 ? (pick(groups) ?? (await db.orders.get(o.id))!.lineGroups![0].id) : '';
    const { undo } = await withUndo<unknown>(o.id, () => (act === 3 ? setUnconfirmed([line.id], !line.unconfirmed) : act === 4 ? moveToGroup([line.id], to) : removeLines([line.id])));
    if (keep) continue;
    await undo();
    expect(await lines(o.id), `seed ${seed}: ${log.join(' → ')}`).toEqual(before);
  }
}

describe('a line gone and back', () => {
  for (const from of [1, 11, 21, 31]) it(`leaves the job as it was, seeds ${from}…`, { timeout: 60_000 }, async () => {
    for (let s = from; s < from + 10; s++) await run(s, 14);
  });
});
