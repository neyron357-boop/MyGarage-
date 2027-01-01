import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { createUploads } from '../../server/src/uploads.mjs';
import { AppBlob } from '../src/platform/blob';
import { BIG, carrying, FIRST, gate, type Ios } from '../src/platform/handover';

/* The way of a file with the app on the screen and behind it: the parts are taken by the server's own code, iOS is played here. */
const dir = mkdtempSync(join(tmpdir(), 'mg-hand-'));
const path = join(dir, 'x.upload');
const MB = 1024 * 1024;
let done: Buffer | undefined;
let asked: { by: string; method: string; at: string | null; size: number; url: string }[] = [];
/** Bytes after which the next request that long is cut. */
let cut = 0;
const take = createUploads();
const server: Server = createServer(async (req, res) => {
  const url = new URL((req.headers['x-path'] as string) ?? req.url!, 'http://x');
  asked.push({ by: String(req.headers['x-by'] ?? 'app'), method: req.method!, at: url.searchParams.get('at'), size: Number(req.headers['content-length'] ?? 0), url: req.url! });
  const say = (status: number, body: object, headers = {}) => res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body));
  if (req.method === 'HEAD') return done ? res.writeHead(200, { 'Content-Length': done.length }).end() : res.writeHead(404).end();
  if (cut && Number(req.headers['content-length']) > cut) {
    let n = 0;
    const most = cut;
    req.on('data', (d) => (n += d.length) > most && (cut = 0, req.destroy()));
  }
  if (!url.searchParams.has('at')) {
    const all: Buffer[] = [];
    for await (const c of req) all.push(c);
    done = Buffer.concat(all);
    return say(200, { ok: true, size: done.length });
  }
  const total = Number(url.searchParams.get('total'));
  try {
    const got = await take(path, req, { at: Number(url.searchParams.get('at')), total, whole: async () => ((done = readFileSync(path)), rmSync(path), true) });
    if (got.done) return say(200, { ok: true, size: total });
    return got.moved ? say(409, { have: got.have, exact: true }) : say(200, { ok: true, partial: true, have: got.have, exact: true });
  } catch (e: any) {
    if (!res.destroyed) say(e.status ?? 500, {});
  }
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
afterAll(() => (server.close(), server.closeAllConnections(), rmSync(dir, { recursive: true, force: true })));

let hidden = false;
let left = 28;
let network = true;
let front: (() => void)[] = [];
/** iOS keeps what it was given until it may send it. */
let leisure: Promise<void> | undefined;
const bodyOf = (b: unknown) => (b instanceof AppBlob ? Buffer.from(b.bytesNow()) : undefined);
const plain = (async (to: string, init: RequestInit) => {
  if (!network) throw new TypeError('Network request failed');
  return fetch(to, { ...init, body: bodyOf(init.body) });
}) as unknown as typeof fetch;
const ios: Ios = {
  hidden: () => hidden,
  left: () => left,
  onFront: (fn) => (front.push(fn), () => void (front = front.filter((f) => f !== fn))),
  upload(bytes, url, headers, moved) {
    const ctl = new AbortController();
    const gone = new Promise<never>((_, no) => ctl.signal.addEventListener('abort', () => no(new Error('cancelled'))));
    const go = async () => {
      await leisure;
      moved();
      const r = await fetch(url, { method: 'PUT', headers: { ...headers, 'x-by': 'ios' }, body: bodyOf(bytes), signal: ctl.signal });
      return { status: r.status, body: await r.text() };
    };
    return { done: Promise.race([go(), gone]), cancel: () => ctl.abort() };
  },
};
beforeEach(() => {
  [hidden, left, network, leisure, done, asked, cut, front] = [false, 28, true, undefined, undefined, [], 0, []];
  rmSync(path, { force: true });
});
const file = (size: number) => new AppBlob([randomBytes(size)], { type: 'video/mp4' });
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const go = (f: typeof fetch, b: AppBlob, at?: number, size = 2 * MB, id = 'x') =>
  f(`${base}/api/media/${id}/blob${at === undefined ? '' : `?at=${at}&total=${b.size}`}`, { method: 'PUT', headers: { Authorization: 'Bearer k' }, body: (at === undefined ? b : b.slice(at, at + size)) as unknown as BodyInit });

it('a small file and everything that is not a file go as they did', async () => {
  const f = carrying(plain, ios);
  const b = file(300_000);
  expect(await (await go(f, b)).json()).toEqual({ ok: true, size: b.size });
  expect(asked.map((a) => [a.by, a.at])).toEqual([['app', null]]);
  expect(sha(done!)).toBe(sha(b.bytesNow()));
});

it('a big one: a short beginning, then all the rest by iOS in one request — asked for whole, or by the parts of the syncing', async () => {
  const b = file(9 * MB + 7);
  expect(await (await go(carrying(plain, ios), b)).json()).toEqual({ ok: true, size: b.size });
  expect(asked.map((a) => [a.by, a.method, a.at, a.size])).toEqual([
    ['app', 'PUT', '1', 1],
    ['app', 'HEAD', null, 0],
    ['app', 'PUT', '0', FIRST],
    ['ios', 'PUT', String(FIRST), b.size - FIRST],
  ]);
  expect(sha(done!)).toBe(sha(b.bytesNow()));
  done = undefined;
  const f = carrying(plain, ios);
  expect(await (await go(f, b, 0)).json()).toMatchObject({ have: 0 });
  expect(await (await go(f, b, 0)).json()).toMatchObject({ have: FIRST });
  expect(await (await go(f, b, FIRST)).json()).toEqual({ ok: true, size: b.size });
  expect(sha(done!)).toBe(sha(b.bytesNow()));
});

it('cut in the middle, and the app begun anew: on from where it stopped; sent whole before — not sent again', async () => {
  const b = file(12 * MB);
  cut = 5 * MB;
  await expect(go(carrying(plain, ios), b)).rejects.toThrow('Network');
  await vi.waitFor(() => expect(existsSync(path)).toBe(true));
  asked = [];
  // (another app: it remembers nothing of the last one)
  await go(carrying(plain, ios), b);
  expect(sha(done!)).toBe(sha(b.bytesNow()));
  const sent = asked.reduce((n, a) => n + a.size, 0);
  expect(sent).toBeLessThan(8 * MB);
  expect(asked.some((a) => a.at === '0')).toBe(false);
  asked = [];
  expect(await (await go(carrying(plain, ios), b)).json()).toEqual({ ok: true, size: b.size });
  expect(asked.map((a) => a.size)).toEqual([1, 0]);
});

it('behind the screen: no network, or the time over — a photo is given to iOS; its own request is not left beside', async () => {
  const f = carrying(plain, ios);
  hidden = true;
  const b = file(400_000);
  await go(f, b);
  expect(asked.map((a) => a.by)).toEqual(['app']);
  network = false;
  await go(f, b);
  network = true;
  left = 3;
  await go(f, b);
  expect(asked.map((a) => a.by)).toEqual(['app', 'ios', 'ios']);
  expect(sha(done!)).toBe(sha(b.bytesNow()));
  hidden = false;
  network = false;
  await expect(go(f, b)).rejects.toThrow();
  expect(asked).toHaveLength(3);
});

it('no network behind the screen, a big one unknown to the server: iOS is given a byte, never the beginning', async () => {
  hidden = true;
  network = false;
  const b = file(5 * MB);
  const f = carrying(plain, { ...ios, upload: (...a) => ((network = true), ios.upload(...a)) });
  expect(await (await go(f, b, 0)).json()).toMatchObject({ have: 0 });
  expect(asked.map((a) => [a.by, a.method, a.at, a.size])).toEqual([['ios', 'PUT', '1', 1], ['app', 'HEAD', null, 0]]);
});

it('in front again, what iOS puts off is taken back and goes at once', async () => {
  hidden = true;
  left = 0;
  leisure = new Promise(() => undefined);
  const f = carrying(plain, ios);
  const b = file(100_000);
  const going = go(f, b);
  await vi.waitFor(() => expect(front).toHaveLength(1));
  hidden = false;
  front[0]();
  expect(await (await going).json()).toEqual({ ok: true, size: b.size });
  expect(asked.map((a) => a.by)).toEqual(['app']);
});

it('an address that sent the app on to another one gets nothing by iOS', async () => {
  hidden = true;
  const sent = (async (to: string, init: RequestInit) => Object.defineProperty(await plain(to, init), 'redirected', { value: true })) as unknown as typeof fetch;
  const f = carrying(sent, ios);
  await go(f, file(1000));
  network = false;
  await expect(go(f, file(1000))).rejects.toThrow('Network');
  expect(asked.map((a) => a.by)).toEqual(['app']);
});

it('iOS does not take it: the parts of the syncing, by the app itself', async () => {
  const f = carrying(plain, { ...ios, upload: () => ({ done: Promise.reject(new Error('its service is down')), cancel: () => undefined }) });
  const b = file(7 * MB);
  expect(await (await go(f, b)).json()).toEqual({ ok: true, size: b.size });
  expect(new Set(asked.map((a) => a.by))).toEqual(new Set(['app']));
  expect(sha(done!)).toBe(sha(b.bytesNow()));
});

it('by the server’s one address the part’s place is in `X-Path`; an address the check does not let out is not given to iOS', async () => {
  const b = file(BIG + 1);
  const f = carrying(plain, ios);
  const init = { method: 'PUT', headers: { 'X-Path': '/api/media/v/blob', 'X-Size': String(b.size) }, body: b as unknown as BodyInit };
  expect(await (await f(`${base}/api/via`, init)).json()).toEqual({ ok: true, size: b.size });
  expect(new Set(asked.map((a) => a.url))).toEqual(new Set(['/api/via']));
  expect(sha(done!)).toBe(sha(b.bytesNow()));
  gate.ok = () => false;
  done = undefined;
  await expect(go(carrying(plain, ios), b)).rejects.toThrow('Network');
  gate.ok = () => true;
});
