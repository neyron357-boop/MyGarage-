import 'fake-indexeddb/auto';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../../db/db';
import { createGarage, firstStep } from '../firstStart';
import { ensureSeed } from '../seed';
import { getSettings, saveSettings } from '../settings';
import { forgetSyncMemory, resetSyncState, restoreInstallId, setSyncConfig, syncConfig, syncState } from './config';
import { serverInfo } from './account';
import { finishPairing, pairDevice, syncNow } from './engine';

/*
 * A new garage whose first tap is «Подключить к серверу» (server/src/main.mjs, started here): an empty server has no name to give — the
 * first step asks for it after all; the garage's next device takes the name, never sends its own empty one.
 */
const main = path.resolve(__dirname, '../../../../server/src/main.mjs');
let proc: ChildProcess | undefined;
let url = '';
let admin = '';
let dataDir = '';

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
const newCode = async () => ((await (await fetch(`${admin}/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' } })).json()) as { code: string }).code;

type Kept = { db: GarageDB; config: ReturnType<typeof syncConfig>; state: ReturnType<typeof syncState>; install: string };
const devices: Record<string, Kept> = {};
let now = '';
/** This process as that device; a new one — as a person's: with nobody's name (the tests' own garage taken off). */
async function as(name: string): Promise<void> {
  if (now) Object.assign(devices[now], { config: syncConfig(), state: syncState() });
  const fresh = !devices[name];
  const d = (devices[name] ??= { db: new GarageDB(`first-${name}-${uid()}`), config: null, state: { cursor: 0, pushedT: 0, initialDone: false }, install: uid() });
  forgetSyncMemory();
  restoreInstallId(d.install);
  setDb(d.db);
  setSyncConfig(d.config);
  resetSyncState(d.state);
  now = name;
  if (!fresh) return;
  await ensureSeed();
  await saveSettings({ name: '', phone: '', address: '', email: '', trn: '', country: undefined });
}
/** As the sheet decides (features/settings/ServerCard.tsx). */
async function connect(): Promise<void> {
  const p = await pairDevice(url, await newCode(), 'iPhone');
  await finishPairing(p, !p.server ? 'send' : 'take');
  expect(syncState().lastError).toBeUndefined();
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'first-pair-'));
  const [port, adminPort] = [await freePort(), await freePort()];
  url = `http://127.0.0.1:${port}`;
  admin = `http://127.0.0.1:${adminPort}`;
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', main], { env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), ADMIN_PORT: String(adminPort), PUBLIC_URL: url, RELAY_URL: '' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the server did not start');
}, 20_000);
afterAll(() => {
  proc?.kill();
  setTimeout(() => fs.rmSync(dataDir, { recursive: true, force: true }), 300);
});

it('connected to an empty server first: the name and the country are still asked, by the second device too until one says them', async () => {
  await as('first');
  expect(await firstStep()).toBe('ask');
  // (a garage's own server: its six digits are asked, not a login)
  expect(await serverInfo(url)).toEqual({ cloud: false, signup: false });
  const p = await pairDevice(url, await newCode(), 'iPhone');
  expect(p.server).toBe(0);
  // Connected, the server's answer not here yet: not known.
  setSyncConfig(p.config);
  expect(await firstStep()).toBe('wait');
  await finishPairing(p, 'send');
  expect(await firstStep()).toBe('ask');
  // Opened again later: the name may have been given on another device meanwhile — looked at once it is in touch.
  resetSyncState({ ...syncState(), lastAt: '2020-01-01T00:00:00.000Z' });
  expect(await firstStep()).toBe('wait');
  await syncNow();
  expect(await firstStep()).toBe('ask');

  await as('second');
  await connect();
  expect(await firstStep()).toBe('ask');

  await as('first');
  await createGarage({ name: 'Test Auto Service', country: 'KZ', phone: '+7 701 000 00 01' });
  expect(await firstStep()).toBeUndefined();
  await syncNow();
  await as('second');
  await syncNow();
  expect(await getSettings()).toMatchObject({ name: 'Test Auto Service', country: 'KZ' });
  expect(await firstStep()).toBeUndefined();
}, 30_000);

it('a device connected to a garage with a name and no jobs yet takes it; nothing of the garage is written over', async () => {
  await as('third');
  await connect();
  expect(await getSettings()).toMatchObject({ name: 'Test Auto Service', country: 'KZ', phone: '+7 701 000 00 01' });
  expect(await firstStep()).toBeUndefined();
  const staff = await db.employees.count();
  await as('first');
  await syncNow();
  expect((await getSettings()).name).toBe('Test Auto Service');
  expect(await db.employees.count()).toBe(staff);
}, 30_000);
