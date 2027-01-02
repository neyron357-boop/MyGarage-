import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { vi } from 'vitest';

/*
 * For the checks of the commercial server with the app's own code (cloud*.test.ts): the real server as a process of its own on this
 * computer, and devices — each with its storage and its base; a page (a tab) is the app's modules loaded anew, as a browser loads them.
 */
const SRC = path.resolve(__dirname, '../../../../server/src/cloud');
const NODE = ['--disable-warning=ExperimentalWarning'];
export const PASSWORD = 'long enough 1';

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

export class Cloud {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-cloud-'));
  url = '';
  private port = 0;
  private proc?: ChildProcess;
  async start() {
    this.port ||= await freePort();
    this.url = `http://127.0.0.1:${this.port}`;
    this.proc = spawn(process.execPath, [...NODE, path.join(SRC, 'main.mjs')], { env: { ...process.env, DATA_DIR: this.dir, PORT: String(this.port), SIGNUP: 'open', TRUST_PROXY: '1', BACKUP_GAP_SECONDS: '1' }, stdio: 'ignore' });
    for (let i = 0; i < 150; i++) {
      if (await fetch(`${this.url}/api/ready`).then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('the server did not start');
  }
  async stop() {
    const p = this.proc;
    if (!p) return;
    this.proc = undefined;
    await new Promise<void>((done) => {
      p.once('exit', () => done());
      p.kill('SIGTERM');
    });
  }
  /** The command line (docs/production/server.md). */
  cli = (...args: string[]) => promisify(execFile)(process.execPath, [...NODE, path.join(SRC, 'cli.mjs'), ...args], { env: { ...process.env, DATA_DIR: this.dir } });
  async end() {
    await this.stop();
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}

/** A device's storage — and its own address in the world: the server counts new garages and passwords by it. */
let addresses = 0;
class Box implements Storage {
  address = `203.0.113.${++addresses}`;
  private kept = new Map<string, string>();
  get length() {
    return this.kept.size;
  }
  clear = () => this.kept.clear();
  getItem = (k: string) => this.kept.get(k) ?? null;
  key = (i: number) => [...this.kept.keys()][i] ?? null;
  removeItem = (k: string) => void this.kept.delete(k);
  setItem = (k: string, v: string) => void this.kept.set(k, v);
}

const now = new AsyncLocalStorage<Box>();
// Whose storage it is goes with the work begun on that device, through every wait and timer of it.
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => now.getStore() });

/** What a proxy before the server would say of this device. */
export const from = (): Record<string, string> => ({ 'X-Forwarded-For': now.getStore()?.address ?? '203.0.113.250' });

const load = async () => ({
  db: await import('../../db/db'),
  hooks: await import('../../db/syncHooks'),
  config: await import('./config'),
  engine: await import('./engine'),
  account: await import('./account'),
  identity: await import('./identity'),
  api: await import('./api'),
  seed: await import('../seed'),
  settings: await import('../settings'),
  first: await import('../firstStart'),
  clients: await import('../clientPage'),
});
export type Mods = Awaited<ReturnType<typeof load>>;

let n = 0;
export class Device {
  box = new Box();
  private base = `cloud-${process.pid}-${++n}`;
  /** A page opened: the app's start as far as the base goes (main.tsx). */
  open(): Promise<Page> {
    return now.run(this.box, async () => {
      vi.resetModules();
      const m = await load();
      m.db.setDb(new m.db.GarageDB(this.base));
      const page = new Page(m, this);
      m.account.onMove(() => void (page.moved = true));
      await m.account.settleMove();
      if (!m.identity.isMechanic()) await m.seed.ensureSeed();
      return page;
    });
  }
}
export class Page {
  moved = false;
  constructor(
    readonly m: Mods,
    readonly device: Device,
  ) {}
  do<T>(fn: (m: Mods) => Promise<T>): Promise<T> {
    return now.run(this.device.box, () => fn(this.m));
  }
  /** Synced to the end, and what the starter lists are after it (main.tsx). */
  sync() {
    return this.do(async (m) => {
      await m.engine.syncNow();
      if (!m.identity.isMechanic() && m.config.syncConfig() && !m.config.syncState().refill) {
        await m.seed.ensureSeed('ru', true);
        await m.account.nameFromAccount();
      }
      return m.config.syncState();
    });
  }
}
