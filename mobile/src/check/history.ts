import { db, uid } from '../../../app/src/db/db';
import { approveAll } from '../../../app/src/services/flow';
import { addItem } from '../../../app/src/services/estimate';
import { addPayment, quickInvoice } from '../../../app/src/services/money';
import { addNote } from '../../../app/src/services/notes';
import { checkIn } from '../../../app/src/services/orders';
import { ensureSeed } from '../../../app/src/services/seed';

/*
 * An invented history of the garage, made by the web app's own services: for measuring the database (bench/bench.ts on a computer,
 * dbCheck.ts in the app itself).
 */

/** One job from the car's arrival to its payment. */
export async function wholeJob(n: number): Promise<string> {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(30000 + n) }, make: 'Toyota', model: 'Camry', name: `Customer ${n}`, phone: `050 000 ${1000 + (n % 9000)}`, docLanguage: 'en', arrivedNow: true, complaint: 'Oil service' } as never);
  for (let k = 0; k < 6; k++) await addItem(o.id, { kind: k % 2 ? 'part' : 'labor', block: 'A', titleEn: `Line ${n}.${k}`, unitPriceFils: 1000 * (k + 1) } as never);
  await approveAll(o.id);
  await quickInvoice(o.id);
  await addPayment(o.id, { kind: 'payment', amountFils: 500, method: 'cash' } as never);
  await addNote(o.id, { text: `Note ${n}` } as never);
  return o.id;
}

/** One whole job made by the services, then the same with other ids, plates and days — so many times as there are jobs. Not written yet. */
export async function makeHistory(jobs: number): Promise<{ rows: Map<string, unknown[]>; orders: string[]; total: number }> {
  await ensureSeed();
  const before = new Map<string, Set<unknown>>();
  for (const t of db.tables) before.set(t.name, new Set(await t.toCollection().primaryKeys()));
  await wholeJob(0);
  const mould: [string, string][] = [];
  for (const t of db.tables) {
    if (t.name === 'counters' || t.name === 'syncTombs' || t.name === 'mediaBlobs') continue;
    for (const r of await t.toArray()) if (typeof r.id === 'string' && !before.get(t.name)!.has(r.id)) mould.push([t.name, JSON.stringify(r)]);
  }
  const ids = [...new Set(mould.flatMap(([, r]) => r.match(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f-]{21}/g) ?? []))].filter((id) => mould.some(([, r]) => r.includes(`"id":"${id}"`)));
  const rows = new Map<string, unknown[]>();
  const orders: string[] = [];
  let total = 0;
  for (let n = 1; n < jobs; n++) {
    const fresh = new Map(ids.map((id) => [id, uid()]));
    const day = new Date(Date.UTC(2024, 0, 1) + ((n * 86400e3 * 1000) / jobs)).toISOString().slice(0, 10);
    for (const [t, text] of mould) {
      let r = text.replace(/\d{4}-\d\d-\d\d(?=T)/g, day).replace(/30000/g, String(30000 + n)).replace(/Customer 0/g, `Customer ${n}`);
      for (const [a, b] of fresh) r = r.replaceAll(a, b);
      const row = JSON.parse(r);
      if (t === 'orders') orders.push(row.id);
      if (!rows.has(t)) rows.set(t, []);
      rows.get(t)!.push(row);
      total++;
    }
  }
  return { rows, orders, total };
}

export const writeHistory = (rows: Map<string, unknown[]>) =>
  db.transaction('rw', db.tables, async () => {
    for (const [t, list] of rows) await db.table(t).bulkAdd(list);
  });
