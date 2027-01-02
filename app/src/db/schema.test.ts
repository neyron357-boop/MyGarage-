import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { GarageDB, SCHEMA_NOW, SCHEMA_STEPS, SCHEMA_VERSION, uid } from './db';

/** A table's indexes as IndexedDB holds them: its key path and every index's name, unique, multi. */
function shapeOf(idb: IDBDatabase): Record<string, string> {
  const out: Record<string, string> = {};
  const tx = idb.transaction([...idb.objectStoreNames], 'readonly');
  for (const name of [...idb.objectStoreNames].filter((n) => n !== '$meta')) {
    const s = tx.objectStore(name);
    const idx = [...s.indexNames].sort().map((i) => {
      const x = s.index(i);
      return `${x.name}${x.unique ? '&' : ''}${x.multiEntry ? '*' : ''}`;
    });
    out[name] = [`${JSON.stringify(s.keyPath)}${s.autoIncrement ? '++' : ''}`, ...idx].join(', ');
  }
  return out;
}

describe('v1.13: the schema given to Dexie once, as the sum of its steps', () => {
  it('the sum is the last word of every step on each table', () => {
    expect(SCHEMA_VERSION).toBe(26);
    expect(SCHEMA_NOW.marketers).toBe('id, _t');
    // v1.101 — a customer's documents (the owner's note №99).
    expect(SCHEMA_NOW.clientDocs).toBe('id, customerId, vehicleId, orderId, _t');
    expect(SCHEMA_NOW.scanDiags).toBe('id, vin, startedAt, _t');
    expect(SCHEMA_NOW.scanLinks).toBe('id, vehicleId, orderId, _t');
    // v1.96 — the Money Tracker: the word on an operation (its type, its advances) and the change log of money records.
    expect(SCHEMA_NOW.moneyTags).toBe('id, _t');
    expect(SCHEMA_NOW.moneyLog).toBe('id, at, rec, _t');
    expect(SCHEMA_NOW.news).toBe('id, orderId, at, _t');
    expect(SCHEMA_NOW.stockMoves).toBe('id, stockId, key, _t');
    expect(SCHEMA_NOW.warranties).toBe('id, orderId, itemId, vehicleId, _t');
    expect(SCHEMA_NOW.todos).toBe('id, from.chat, _t');
    expect(SCHEMA_NOW.positions).toBe('id, code, _t');
    expect(SCHEMA_NOW.clientLinks).toBe('id, vehicleId, customerId, _t');
    expect(SCHEMA_NOW.stock).toBe('id, name, make, _t');
    expect(SCHEMA_NOW.items).toBe('id, orderId, supplierId, procurementStatus, _t, fromStock.id, *shelfIds');
    expect(SCHEMA_NOW.orders).toBe('id, number, customerId, vehicleId, stage, createdAt, _t, driver.id');
    expect(SCHEMA_NOW.payments).toBe('id, orderId, receivedAt, incomeId, _t');
    expect(SCHEMA_NOW.mediaBlobs).toBe('id, up');
    expect(SCHEMA_NOW.syncTombs).toBe('++n');
    expect(SCHEMA_NOW.papers).toBe('id, hash, supplierId, state, date, _t');
    expect(Object.keys(SCHEMA_NOW)).toHaveLength(new Set(SCHEMA_STEPS.flatMap((s) => Object.keys(s))).size);
  });

  it('a new device gets the same tables and indexes as a device that went through every step', async () => {
    const stepwise = new Dexie(`steps-${uid()}`);
    SCHEMA_STEPS.forEach((s, k) => stepwise.version(k + 1).stores(s));
    await stepwise.open();
    const fresh = new GarageDB(`fresh-${uid()}`);
    await fresh.open();
    expect(shapeOf(fresh.backendDB())).toEqual(shapeOf(stepwise.backendDB()));
    expect(fresh.verno).toBe(SCHEMA_VERSION);
    stepwise.close();
    fresh.close();
  });

  it('a database left by any older version opens: its records stay, the tables and indexes it lacked are added', async () => {
    const want = await (async () => {
      const d = new GarageDB(`want-${uid()}`);
      await d.open();
      const s = shapeOf(d.backendDB());
      d.close();
      return s;
    })();
    for (let v = 1; v < SCHEMA_VERSION; v++) {
      const name = `old-${v}-${uid()}`;
      const old = new Dexie(name);
      SCHEMA_STEPS.slice(0, v).forEach((s, k) => old.version(k + 1).stores(s));
      await old.table('orders').add({ id: 'o1', number: 120, customerId: 'c1', vehicleId: 'v1', stage: 'closed', createdAt: '2026-11-01T08:00:00.000Z' });
      await old.table('customers').add({ id: 'c1', name: 'ABC', phone: '', createdAt: '2026-11-01T08:00:00.000Z' });
      old.close();
      const now = new GarageDB(name);
      await now.open();
      expect(shapeOf(now.backendDB()), `from v${v}`).toEqual(want);
      expect(await now.orders.get('o1'), `from v${v}`).toMatchObject({ number: 120, stage: 'closed' });
      expect(await now.customers.get('c1'), `from v${v}`).toMatchObject({ name: 'ABC' });
      expect(await now.orders.where('stage').equals('closed').count()).toBe(1);
      now.close();
    }
  });
});
