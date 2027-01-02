import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { it } from 'node:test';
import { DIRS, openStore } from '../src/store.mjs';

/* v1.166 (note №10: «удали… полностью»): «Детали и механик» is gone — a garage's base of v1.133–v1.165 opened by this server. */

/** A base as the server of before left it: the parts' copies for the devices, and its journal nobody may change. */
function oldBase() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-gone-'));
  openStore(dir).close();
  const file = path.join(dir, DIRS.service, 'garage.db');
  const db = new DatabaseSync(file);
  const put = db.prepare('INSERT INTO records (tbl, id, data, deleted, rev, device, at) VALUES (?, ?, ?, 0, ?, ?, ?)');
  put.run('orders', 'job-1', '{"number":401}', 1, 'pc', '2026-12-30');
  put.run('partChecks', 'setup', '{"since":"2026-12-29"}', 2, null, '2026-12-30');
  put.run('partChecks', 'part-1', '{"orderId":"job-1"}', 3, null, '2026-12-30');
  db.exec("CREATE TABLE part_events (n INTEGER PRIMARY KEY, t TEXT NOT NULL); INSERT INTO part_events VALUES (1, 'confirmed');");
  db.exec("CREATE TRIGGER part_events_kept BEFORE DELETE ON part_events BEGIN SELECT RAISE(ABORT, 'kept'); END;");
  db.close();
  return { dir, file };
}

it('every device is told once that the parts’ copies are gone; the job and the old journal stay', () => {
  const { dir, file } = oldBase();
  const store = openStore(dir);
  const { changes } = store.pull('phone', 0);
  assert.deepEqual(changes.filter((c) => c.t === 'partChecks').map((c) => [c.k, c.d ?? null]).sort(), [['part-1', null], ['setup', null]]);
  assert.equal(store.record('orders', 'job-1').number, 401);
  const rev = store.lastRev();
  store.close();
  const again = openStore(dir);
  assert.equal(again.lastRev(), rev);
  again.close();
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM part_events').get().n, 1);
  db.close();
});

it('a device of an older version cannot bring them back', () => {
  const { dir } = oldBase();
  const store = openStore(dir);
  store.push('phone', [{ t: 'partChecks', k: 'setup', d: { since: '2026-12-29' } }]);
  assert.equal(store.record('partChecks', 'setup'), undefined);
  assert.equal(store.counts().partChecks ?? 0, 0);
  store.close();
});
