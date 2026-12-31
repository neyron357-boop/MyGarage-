import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { openNodeSqlite } from '../src/db/idb/driverNode';
import { IdbFactory, install } from '../src/db/idb/idb';
import { earsOf } from '../src/platform/events';
import { AppBlob, AppFile, AppFileReader, appBlobs } from '../src/platform/blob';
import { carrying } from '../src/platform/handover';
import { calmStorage, SYNC_STATE } from '../src/platform/storage';
import { asked, onlyLocal, refused } from '../src/check/onlyLocal';

/*
 * The app as a process of Node, for test/server.test.ts: its database and its localStorage in files, its real start and syncing; what a
 * person would do comes line by line. Killed and started again on the same folder, it is the same phone; its localStorage is on the disk at
 * once, its database when SQLite has put it there (test/server.test.ts `powerOff`).
 */
const dir = process.argv.at(-1)!;
const kv = join(dir, 'storage.json');
const kept = new Map<string, string>(existsSync(kv) ? JSON.parse(readFileSync(kv, 'utf8')) : []);
// (whole or not at all, as the phone's own: killed in the middle, the one before stays)
const save = () => (writeFileSync(`${kv}.new`, JSON.stringify([...kept])), renameSync(`${kv}.new`, kv));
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
  }, (key) => key !== SYNC_STATE || !!process.env.MG_UNSETTLED || idb.settle()),
);
const idb = new IdbFactory(openNodeSqlite(join(dir, 'garage.db')), { blobs: appBlobs, nextTask: (fn) => void setImmediate(fn) });
const { crypto } = globalThis;
put('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto), randomUUID: crypto.randomUUID.bind(crypto) });
put('navigator', { userAgent: 'MyGarage (iPhone)', product: 'ReactNative' });
put('window', g);
Object.assign(g, earsOf());
const page = { ...earsOf(), documentElement: { lang: 'ru' }, visibilityState: 'visible', hidden: false };
put('document', page);
install(idb);
for (const [name, value] of Object.entries({ Blob: AppBlob, File: AppFile, FileReader: AppFileReader })) put(name, value);
// `fetch` as Expo's: a Blob goes as its bytes, what comes is a Blob of the app's own.
const { fetch } = globalThis;
put('fetch', async (to: string, init: RequestInit = {}) => {
  const body = init.body as unknown;
  const res = await fetch(to, body instanceof AppBlob ? { ...init, body: (await body.arrayBuffer()) as BodyInit } : init);
  return Object.assign(res, { blob: async () => new AppBlob([await res.arrayBuffer()], { type: res.headers.get('content-type') ?? '' }) });
});
/** iOS's own sending, as far as Node can play it: a request of its own, nothing of its life after the app's. */
let rested = 0;
const sending = g.fetch;
put(
  'fetch',
  carrying(sending, {
    hidden: () => page.hidden,
    left: () => (page.hidden ? 28 : 0),
    onFront: (fn) => (page.addEventListener('visibilitychange', fn), () => page.removeEventListener('visibilitychange', fn)),
    upload(bytes, url, headers) {
      const ctl = new AbortController();
      return { cancel: () => ctl.abort(), done: sending(url, { method: 'PUT', headers, body: bytes, signal: ctl.signal }).then(async (r: Response) => ({ status: r.status, body: await r.text() })) };
    },
  }),
);
onlyLocal();

const { db } = await import('../../app/src/db/db');
// (after Dexie, as in index.ts — here the web app's own copy of it)
const { subtleOf } = await import('../src/platform/subtle');
Object.assign(g.crypto, { subtle: subtleOf(async (d) => crypto.subtle.digest('SHA-256', d as Uint8Array<ArrayBuffer>)) });
const { syncConfig, syncState } = await import('../../app/src/services/sync/config');
const { finishPairing, cancelPairing, forgetSync } = await import('../../app/src/services/sync/engine');
const { addMedia } = await import('../../app/src/services/media');
const { gate } = await import('../src/platform/handover');
const { connect, openBase, startServer } = await import('../src/server');
const { wholeJob } = await import('../src/check/history');
const { serverCheck } = await import('../src/check/serverCheck');

await openBase('ru', () => process.exit(3));
void startServer('ru', { hidden: () => page.hidden, rest: () => void rested++, settle: () => idb.settle() });

/** Pictures of no meaning: nothing here can make one smaller or look at it, the bytes are what is checked. */
const eyes = {
  photo: async () => new AppBlob([randomBytes(300 * 1024)], { type: 'image/jpeg' }) as unknown as Blob,
  sha: async (b: Blob) => createHash('sha256').update((b as unknown as AppBlob).bytesNow()).digest('hex'),
};
let asking: Awaited<ReturnType<typeof connect>>;
const does: Record<string, (a: any) => unknown> = {
  connect: async ({ url, code }) => ((asking = await connect(url, code)) ? { asked: { server: asking.server, local: asking.local } } : {}),
  take: () => void finishPairing(asking!, 'take'),
  no: () => cancelPairing(asking!),
  forget: () => forgetSync(),
  job: ({ no }) => wholeJob(no),
  edit: ({ id, set }) => db.orders.update(id, set),
  drop: ({ t, id }) => db.table(t).delete(id),
  see: ({ on }) => {
    Object.assign(page, { hidden: !on, visibilityState: on ? 'visible' : 'hidden' });
    page.dispatchEvent({ type: 'visibilitychange' } as Event);
  },
  /** A file of no meaning. */
  file: async ({ owner, size, kind }) => {
    const m = await addMedia({ ownerType: 'order', ownerId: owner, slot: 'note', kind, compress: false, file: new AppBlob([randomBytes(size)], { type: kind === 'video' ? 'video/mp4' : 'image/jpeg' }) as unknown as Blob });
    return { id: m.id, sha: m.sha256 };
  },
  up: async ({ id }) => ({ up: (await db.mediaBlobs.get(id))?.up, rested, given: gate.given }),
  items: ({ id }) => db.items.where('orderId').equals(id).primaryKeys(),
  look: async () => ({
    paired: !!syncConfig(),
    live: !!syncState().live,
    busy: !!syncState().busy,
    pending: syncState().pending ?? 0,
    lastAt: syncState().lastAt,
    error: syncState().lastError,
    cursor: syncState().cursor,
    refill: !!syncState().refill,
    refused,
    asked: [...asked],
    orders: Object.fromEntries((await db.orders.toArray()).map((o) => [o.id, [o.number, o.mileageKm]])),
    counts: Object.fromEntries(await Promise.all(['orders', 'customers', 'vehicles', 'items', 'events', 'invoices', 'payments', 'settings', 'employees'].map(async (t) => [t, await db.table(t).count()]))),
  }),
  check: ({ port, jobs }) => new Promise((done, bad) => void serverCheck(port, jobs, (r: any) => r.done && done(r), eyes).catch(bad)),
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
