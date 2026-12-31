import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { garageAt, until } from '../src/check/serverCheck';

/*
 * Two of this app and a garage's server started here (ci/server.mjs — the code of server/, an empty folder, no address left anywhere).
 */
const at = (p: string) => new URL(p, import.meta.url).pathname;
const root = mkdtempSync(join(tmpdir(), 'mg-server-'));
const children: ChildProcess[] = [];

/** Eight ports in a row, free. */
async function ports(): Promise<number> {
  const free = (p: number) => new Promise<boolean>((r) => { const s = createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
  for (;;) {
    const p = 20000 + Math.floor(Math.random() * 30000);
    if ((await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((n) => free(p + n)))).every(Boolean)) return p;
  }
}
async function garage(name: string) {
  const port = await ports();
  const child = spawn(process.execPath, [at('../ci/server.mjs'), mkdtempSync(join(root, name)), String(port)], { stdio: 'ignore' });
  children.push(child);
  const ask = garageAt(port);
  await until('the server', () => ask('counts').then(() => true, (e) => !/fetch failed/.test(e.message)), 20_000);
  return { port, url: `http://localhost:${port}`, ask, code: async () => (await ask('code')).code as string };
}

/** An iPhone: a process of its own (test/device.ts) on its folder. */
class Phone {
  readonly dir: string;
  /** All it ever printed. */
  said = '';
  private child?: ChildProcess;
  private n = 1;
  private waits = new Map<number, (r: any) => void>();
  constructor(name: string) {
    this.dir = mkdtempSync(join(root, name));
  }
  async open() {
    const child = spawn(at('../../app/node_modules/.bin/vite-node'), ['--config', at('../vitest.app.config.mts'), at('device.ts'), this.dir], { cwd: at('../../app'), detached: true });
    this.child = child;
    children.push(child);
    child.stderr!.on('data', (d) => (this.said += d));
    const ready = new Promise<void>((r) => this.waits.set(0, r));
    createInterface({ input: child.stdout! }).on('line', (line) => {
      if (!line.startsWith('@')) return void (this.said += `${line}\n`);
      const r = JSON.parse(line.slice(1));
      this.waits.get(r.n)?.(r);
    });
    child.once('exit', () => this.waits.get(0)?.(null));
    await ready;
    if (child.exitCode !== null) throw new Error(this.said);
    return this;
  }
  /** Closed as iOS closes an app: without a word. */
  async kill() {
    const gone = new Promise((r) => this.child!.once('exit', r));
    process.kill(-this.child!.pid!, 'SIGKILL');
    await gone;
  }
  /** The battery gone: of the database only what is on the disk itself — SQLite's log goes there when it is copied into the file. */
  async powerOff() {
    await this.kill();
    for (const end of ['-wal', '-shm']) rmSync(join(this.dir, `garage.db${end}`), { force: true });
  }
  async do(what: string, a: object = {}): Promise<any> {
    const n = this.n++;
    const r = await new Promise<any>((done) => (this.waits.set(n, done), this.child!.stdin!.write(`${JSON.stringify({ n, what, ...a })}\n`)));
    if ('error' in r) throw Object.assign(new Error(r.error), { status: r.status });
    return r.out;
  }
  look = () => this.do('look');
  sees = (what: string, ok: (l: any) => unknown, ms = 45_000) => until(what, async () => ok(await this.look()), ms);
}

afterAll(() => {
  for (const c of children) {
    try {
      if (c.exitCode === null) c.spawnargs.some((x) => x.endsWith('device.ts')) ? process.kill(-c.pid!, 'SIGKILL') : c.kill();
    } catch {
      // gone already
    }
  }
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

describe('two iPhones and one server', () => {
  let g: Awaited<ReturnType<typeof garage>>;
  let a: Phone;
  let b: Phone;
  const codes: string[] = [];
  const code = async () => (codes.push(await g.code()), codes.at(-1)!);
  let first = '';
  beforeAll(async () => {
    g = await garage('one');
    // (one more device, that only looks: what the server itself counts)
    await g.ask('pair');
    [a, b] = await Promise.all([new Phone('a').open(), new Phone('b').open()]);
  }, 60_000);

  it('the first fills the empty server, the second takes it all without a question', async () => {
    first = await a.do('job', { no: 1 });
    expect(await a.do('connect', { url: g.url, code: await code() })).toEqual({});
    await a.sees('sent', (l) => l.lastAt && !l.busy && l.live);
    expect(await b.do('connect', { url: `${g.url}/#pair=${await code()}`, code: '' })).toEqual({});
    await b.sees('taken', (l) => l.lastAt && !l.busy && l.live);
    const [x, y] = [await a.look(), await b.look()];
    expect(y.orders).toEqual(x.orders);
    // (its own starter lists gone: the garage's mechanics are two, not four)
    expect(y.counts).toEqual(x.counts);
    expect(y.counts.employees).toBe(2);
  });

  it('a change on one is on the other by itself, both ways', async () => {
    await a.do('edit', { id: first, set: { mileageKm: 101 } });
    await b.sees('from the first', (l) => l.orders[first][1] === 101, 10_000);
    await b.do('edit', { id: first, set: { mileageKm: 202 } });
    await a.sees('from the second', (l) => l.orders[first][1] === 202, 10_000);
  });

  it('no server: what is done waits, outlives a killed app, and goes when the server is back', async () => {
    const [item] = await a.do('items', { id: first });
    await g.ask('stop');
    const mine = await a.do('job', { no: 2 });
    await a.do('drop', { t: 'items', id: item });
    const theirs = await b.do('job', { no: 3 });
    await a.sees('waiting', (l) => l.pending > 5);
    expect((await a.look()).error).toBeUndefined();
    await a.kill();
    await a.open();
    expect(Object.keys((await a.look()).orders)).toContain(mine);
    await g.ask('start');
    await a.sees('the other’s job', (l) => l.orders[theirs]);
    await b.sees('its job', (l) => l.orders[mine]);
    await a.sees('at rest', (l) => !l.busy);
    const [x, y] = [await a.look(), await b.look()];
    expect(y.orders).toEqual(x.orders);
    expect(y.counts).toEqual(x.counts);
    expect(await b.do('items', { id: first })).not.toContain(item);
    // Two jobs made apart have numbers of their own.
    expect(new Set(Object.values<[number]>(x.orders).map(([n]) => n)).size).toBe(3);
  });

  it('a wrong code: refused, nothing kept, nothing lost', async () => {
    const c = await new Phone('c').open();
    await c.do('job', { no: 9 });
    const was = await c.look();
    const right = await code();
    await expect(c.do('connect', { url: g.url, code: right === '000000' ? '000001' : '000000' })).rejects.toMatchObject({ status: 403 });
    await expect(c.do('connect', { url: g.url, code: '12' })).rejects.toThrow('code');
    await expect(c.do('connect', { url: 'http://example.com', code: right })).rejects.toThrow('address');
    expect(await c.look()).toMatchObject({ paired: false, counts: was.counts });
    // Both sides have jobs: asked, nothing synced before the answer; «Отмена» — as it was.
    expect(await c.do('connect', { url: g.url, code: right })).toEqual({ asked: { server: 3, local: 1 } });
    await c.do('no');
    expect(await c.look()).toMatchObject({ paired: false, counts: was.counts });
    expect((await a.look()).counts.orders).toBe(3);
    await c.kill();
  });

  it('connected again, the server never told it had left: nothing twice, what was done meanwhile goes up', async () => {
    const was = (await a.look()).counts;
    await g.ask('stop');
    await a.do('forget');
    await g.ask('start');
    const mine = await a.do('job', { no: 4 });
    await b.do('edit', { id: first, set: { mileageKm: 303 } });
    expect(await a.do('connect', { url: g.url, code: await code() })).toEqual({});
    await a.sees('in step', (l) => l.lastAt && !l.busy && l.live && l.orders[first][1] === 303);
    await b.sees('its job', (l) => l.orders[mine]);
    const [x, y] = [await a.look(), await b.look()];
    expect(x.counts.orders).toBe(was.orders + 1);
    expect(y.counts).toEqual(x.counts);
    expect(await g.ask('counts')).toMatchObject(x.counts);
  });

  it('«Отключить», then connected again: asked, and the server’s data taken — nothing twice', async () => {
    const was = (await b.look()).counts;
    await b.do('forget');
    await until('the server told', async () => (await b.look()).asked.includes('/api/forget'));
    const gone = await b.do('job', { no: 5 });
    expect(await b.do('connect', { url: g.url, code: await code() })).toEqual({ asked: { server: 4, local: 5 } });
    await b.do('take');
    await b.sees('in step', (l) => l.lastAt && !l.busy && l.live && !l.orders[gone]);
    expect((await b.look()).counts).toEqual(was);
    expect(await g.ask('counts')).toMatchObject(was);
  });

  it('nobody was asked but this computer, the codes and the keys are printed nowhere', async () => {
    for (const p of [a, b]) {
      expect((await p.look()).refused).toEqual([]);
      const { token } = JSON.parse(new Map<string, string>(JSON.parse(readFileSync(join(p.dir, 'storage.json'), 'utf8'))).get('mygarage.sync')!);
      expect(token.length).toBeGreaterThan(20);
      for (const secret of [...codes, token]) expect(p.said).not.toContain(secret);
    }
  });
}, 180_000);

describe('the battery gone', () => {
  let g: Awaited<ReturnType<typeof garage>>;
  let a: Phone;
  const ids: string[] = [];
  beforeAll(async () => {
    g = await garage('power');
    await g.ask('pair');
    a = await new Phone('p').open();
    for (let no = 1; no <= 4; no++) ids.push(await a.do('job', { no }));
    await a.do('connect', { url: g.url, code: await g.code() });
    await a.sees('sent', (l) => l.lastAt && !l.busy && l.live && !l.pending);
  }, 60_000);

  it('what came from the server just before is not lost, whatever the moment', async () => {
    for (let round = 1; round <= 6; round++) {
      const km = round * 1000;
      const edits = (async () => {
        for (let i = 0; i < 12; i++) await g.ask('edit', { t: 'orders', k: ids[i % 4], set: { mileageKm: km + i } });
      })();
      if (round % 2) await a.sees('some of it', (l) => l.orders[ids[0]][1] >= km, 10_000);
      else await edits;
      await new Promise((r) => setTimeout(r, round * 17));
      await a.powerOff();
      await edits;
      await a.open();
      await a.sees(`round ${round}`, (l) => ids.every((id, i) => l.orders[id]?.[1] === km + 8 + i), 15_000);
    }
  });

  it('its own, sent already and then lost here: back from the server, a deletion too', async () => {
    await a.sees('at rest', (l) => !l.busy && !l.pending);
    const before = join(root, 'before');
    await a.powerOff();
    cpSync(a.dir, before, { recursive: true });
    await a.open();
    const mine = await a.do('job', { no: 50 });
    const [item] = await a.do('items', { id: ids[1] });
    await a.do('drop', { t: 'items', id: item });
    await until('sent', async () => (await g.ask('get', { t: 'orders', k: mine })).row && !(await g.ask('get', { t: 'items', k: item })).row, 10_000);
    await a.sees('all sent', (l) => !l.busy && !l.pending);
    const { counts } = await a.look();
    await a.powerOff();
    // (the disk had taken nothing of the last minute)
    cpSync(before, a.dir, { recursive: true });
    await a.open();
    await a.sees('its job', (l) => l.orders[mine], 15_000);
    await a.sees('in step', (l) => !l.busy && !l.pending);
    expect((await a.look()).counts).toEqual(counts);
    expect(await a.do('items', { id: ids[1] })).not.toContain(item);
    expect(await g.ask('counts')).toMatchObject(counts);
  });
}, 180_000);

describe('put away', () => {
  let g: Awaited<ReturnType<typeof garage>>;
  let a: Phone;
  let job = '';
  beforeAll(async () => {
    g = await garage('away');
    await g.ask('pair');
    a = await new Phone('w').open();
    job = await a.do('job', { no: 1 });
    await a.do('connect', { url: `http://localhost:${g.port + 4}`, code: await g.code() });
    await a.sees('sent', (l) => l.lastAt && !l.busy && l.live && !l.pending);
  }, 60_000);

  it('a job, a photo and a video begun, then put away: all of it there, then iOS may stop the app', async () => {
    await a.do('edit', { id: job, set: { mileageKm: 900 } });
    const photo = await a.do('file', { owner: job, size: 400_000 });
    const video = await a.do('file', { owner: job, size: 7_000_000, kind: 'video' });
    await a.do('see', { on: false });
    await until('at rest', async () => (await a.do('up', { id: video.id })).rested === 1, 20_000);
    for (const f of [photo, video]) {
      expect((await g.ask('file', { id: f.id, variant: 'blob' })).sha).toBe(f.sha);
      expect((await g.ask('get', { t: 'media', k: f.id })).row.sha256).toBe(f.sha);
    }
    expect((await g.ask('get', { t: 'orders', k: job })).row.mileageKm).toBe(900);
    expect((await a.do('up', { id: video.id })).given).toBe(1);
    await a.do('see', { on: true });
  });

  it('killed in the middle of a video: the next start goes on from where it stopped', async () => {
    const size = 12_000_000;
    await g.ask('road', { every: 0, pace: 3_000_000 });
    const video = await a.do('file', { owner: job, size, kind: 'video' });
    await until('half of it', async () => (await g.ask('road')).up > size / 2, 20_000);
    await a.kill();
    const { up } = await g.ask('road');
    expect(up).toBeLessThan(size);
    await a.open();
    await a.sees('sent', async () => (await a.do('up', { id: video.id })).up === 1, 30_000);
    expect((await g.ask('road')).up).toBeLessThan(size * 1.25);
    expect((await g.ask('file', { id: video.id, variant: 'blob' })).sha).toBe(video.sha);
    await until('its record', async () => (await g.ask('get', { t: 'media', k: video.id })).row?.sha256 === video.sha);
    await g.ask('road', { every: 0 });
  });

  it('written on a line that takes nothing and does not say so, the battery gone a second later: still here', async () => {
    await g.ask('road', { every: 0, pace: 1 });
    for (let round = 1; round <= 4; round++) {
      const mine = await a.do('job', { no: 10 + round });
      await a.do('edit', { id: job, set: { mileageKm: 1000 + round } });
      await new Promise((r) => setTimeout(r, 1000));
      await a.powerOff();
      await a.open();
      const l = await a.look();
      expect([l.orders[job][1], !!l.orders[mine]]).toEqual([1000 + round, true]);
    }
    await g.ask('road', { every: 0 });
    await g.ask('drop');
    await until('sent', async () => (await g.ask('get', { t: 'orders', k: job })).row.mileageKm === 1004, 45_000);
  });
}, 120_000);

it('the check of the simulator (src/check/serverCheck.ts) passes here too', async () => {
  const g = await garage('check');
  const p = await new Phone('d').open();
  await p.do('job', { no: 7000 });
  const r = await p.do('check', { port: g.port, jobs: 40 });
  expect(r.failed).toEqual([]);
  expect(r.passed).toBe(13);
  // The battery gone after it: nothing is taken anew from the start, all is there.
  await p.powerOff();
  await p.open();
  const l = await p.look();
  expect([l.refill, l.cursor >= r.about.left.cursor]).toEqual([false, true]);
  await p.sees('all of it', (x) => x.lastAt !== l.lastAt && !x.busy);
  expect((await p.look()).counts).toMatchObject(r.about.left.counts);
}, 240_000);
