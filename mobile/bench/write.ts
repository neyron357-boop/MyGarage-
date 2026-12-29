import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openNodeSqlite } from '../src/db/idb/driverNode';
import { IdbFactory, install } from '../src/db/idb/idb';

/*
 * Where the time of writing goes, on a computer (the same in the app itself — src/check/dbCheck.ts):
 *   cd app && npx vite-node --config ../mobile/vitest.app.config.mts ../mobile/bench/write.ts
 */
const dir = mkdtempSync(join(tmpdir(), 'mg-write-'));
install(new IdbFactory(openNodeSqlite(join(dir, 'made.db'))));
const JOBS = Number(process.env.JOBS ?? 1500);
const { makeHistory } = await import('../src/check/history');
const { writeCost } = await import('../src/check/writeCost');
const { rows } = await makeHistory(JOBS);
const later = (fn: () => void) => void setImmediate(fn);
console.log(JSON.stringify(await writeCost(openNodeSqlite(join(dir, 'cost.db')), { nextTask: later }, rows, JOBS - 1), null, 1).replace(/\{\s+"n"[^}]+\}/g, (s) => s.replace(/\s+/g, ' ')));
rmSync(dir, { recursive: true, force: true });
process.exit(0);
