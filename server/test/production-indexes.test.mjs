import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { DIRS, openStore } from '../src/store.mjs';

test('upgrade an existing garage twice without changing records or rev, and use both live indexes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mg-idx-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, DIRS.service, 'garage.db');
  let store = openStore(dir);
  try {
    store.push('test-a', [{ t: 'orders', k: 'a', d: { number: 650 } },
      { t: 'invoices', k: 'inv', d: { orderId: 'a', number: 'INV-2026-650', issuedAt: '2026-07-01T12:00:00Z' } }]);
  } finally { store.close(); }
  const old = new DatabaseSync(file);
  let before;
  try {
    old.exec('DROP INDEX IF EXISTS live_orders_number; DROP INDEX IF EXISTS live_invoices_order');
    before = old.prepare('SELECT * FROM records ORDER BY rev').all();
  } finally { old.close(); }
  for (let n = 0; n < 2; n++) openStore(dir).close();
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.deepEqual(db.prepare('SELECT * FROM records ORDER BY rev').all(), before);
    const plan = (sql, ...args) => db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args).map(r => r.detail).join(' ');
    assert.match(plan("SELECT id FROM records WHERE tbl = 'orders' AND deleted = 0 AND id <> ? AND json_extract(data, '$.number') = ? LIMIT 1", 'z', 650), /live_orders_number/);
    assert.match(plan("SELECT id, data FROM records WHERE tbl = 'invoices' AND deleted = 0 AND json_extract(data, '$.orderId') = ?", 'a'), /live_invoices_order/);
    assert.equal(db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  } finally { db.close(); }
  store = openStore(dir);
  try {
    store.push('test-b', [{ t: 'orders', k: 'b', d: { number: 650 } }]);
    assert.equal(store.record('orders', 'a').number, 650);
    assert.equal(store.record('orders', 'b').number, 651);
    assert.equal(store.record('invoices', 'inv').orderId, 'a');
    store.push('test-b', [{ t: 'orders', k: 'b', d: null }]);
    assert.equal(store.record('orders', 'b'), undefined);
    store.push('test-c', [{ t: 'orders', k: 'c', d: { number: 651 } }]);
    assert.equal(store.record('orders', 'c').number, 651);
  } finally { store.close(); }
});
