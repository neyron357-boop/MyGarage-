import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { openNodeSqlite } from '../src/db/idb/driverNode';
import { IdbFactory, install } from '../src/db/idb/idb';
import { earsOf } from '../src/platform/events';
import { calmStorage } from '../src/platform/storage';
import { asked, onlyLocal, refused } from '../src/check/onlyLocal';

/*
 * The app as a process of Node, for test/server.test.ts: its database and its localStorage in files, its real start and syncing; what a
 * person would do comes line by line. Killed and started again on the same folder, it is the same phone.
 */
const dir = process.argv.at(-1)!;
const kv = join(dir, 'storage.json');
const kept = new Map<string, string>(existsSync(kv) ? JSON.parse(readFileSync(kv, 'utf8')) : []);
const save = () => writeFileSync(kv, JSON.stringify([...kept]));
const g = globalThis as Record<string, any>;
const put = (name: string, value: unknown) => Object.defineProperty(g, name, { value, configurable: true, writable: true });
put(
  'localStorage',
  calmStorage({
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => (kept.set(k, v), save()),
    removeItem: (k) => (kept.delete(k), save()),
    clear: () => (kept.clear(), save()),
    key: (i) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size;
    },
  }),
);
const { crypto } = globalThis;
put('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto), randomUUID: crypto.randomUUID.bind(crypto) });
put('navigator', { userAgent: 'MyGarage (iPhone)', product: 'ReactNative' });
put('window', g);
Object.assign(g, earsOf());
put('document', { ...earsOf(), documentElement: { lang: 'ru' }, visibilityState: 'visible', hidden: false });
install(new IdbFactory(openNodeSqlite(join(dir, 'garage.db')), { nextTask: (fn) => void setImmediate(fn) }));
onlyLocal();

const { db } = await import('../../app/src/db/db');
const { syncConfig, syncState } = await import('../../app/src/services/sync/config');
const { finishPairing, cancelPairing, forgetSync } = await import('../../app/src/services/sync/engine');
const { connect, openBase, startServer } = await import('../src/server');
const { wholeJob } = await import('../src/check/history');
const { serverCheck } = await import('../src/check/serverCheck');

await openBase('ru', () => process.exit(3));
void startServer('ru');

let asking: Awaited<ReturnType<typeof connect>>;
const does: Record<string, (a: any) => unknown> = {
  connect: async ({ url, code }) => ((asking = await connect(url, code)) ? { asked: { server: asking.server, local: asking.local } } : {}),
  take: () => void finishPairing(asking!, 'take'),
  no: () => cancelPairing(asking!),
  forget: () => forgetSync(),
  job: ({ no }) => wholeJob(no),
  edit: ({ id, set }) => db.orders.update(id, set),
  drop: ({ t, id }) => db.table(t).delete(id),
  items: ({ id }) => db.items.where('orderId').equals(id).primaryKeys(),
  look: async () => ({
    paired: !!syncConfig(),
    live: !!syncState().live,
    busy: !!syncState().busy,
    pending: syncState().pending ?? 0,
    lastAt: syncState().lastAt,
    error: syncState().lastError,
    refused,
    asked: [...asked],
    orders: Object.fromEntries((await db.orders.toArray()).map((o) => [o.id, [o.number, o.mileageKm]])),
    counts: Object.fromEntries(await Promise.all(['orders', 'customers', 'vehicles', 'items', 'events', 'invoices', 'payments', 'settings', 'employees'].map(async (t) => [t, await db.table(t).count()]))),
  }),
  check: ({ port, jobs }) => new Promise((done, bad) => void serverCheck(port, jobs, (r: any) => r.done && done(r)).catch(bad)),
};
const say = (x: unknown) => process.stdout.write(`@${JSON.stringify(x)}\n`);
createInterface({ input: process.stdin })
  .on('line', (line) => {
    const { n, what, ...a } = JSON.parse(line);
    void Promise.resolve()
      .then(() => does[what](a))
      .then((out) => say({ n, out: out ?? null }), (e) => say({ n, error: e?.message ?? String(e), status: e?.status }));
  })
  .on('close', () => process.exit(0));
say({ n: 0 });
