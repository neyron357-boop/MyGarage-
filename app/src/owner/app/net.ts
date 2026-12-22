import { readRelay, RELAY } from '../../services/sync/relay';
import type { FeedHead, FeedOp } from '../types';
import { copyId, devServer } from './link';

/*
 * The garage's server, asked by the owner's app (v1.109): one address, `POST /api/o`, the question in the body — sent as plain text, so
 * the browser asks no leave first. The server's address changes (its computer started again): found by itself on the relay, as the
 * manager's devices find it (services/sync/relay.ts), with the link's own key.
 */

const ADDR = 'mg-owner.server';

export type Answer = {
  ok: boolean;
  same?: boolean;
  ver: string;
  head?: FeedHead;
  ops?: Record<string, FeedOp[]>;
  push?: string;
  me?: Me;
};
export interface Me {
  mode: 'all' | 'day' | 'off';
  on: boolean;
}

/** Not answered (no internet, the garage's computer off) — or the link itself: `off` turned off, `unknown` no such link. */
export class NoAnswer extends Error {
  constructor(readonly why: 'net' | 'off' | 'unknown') {
    super(why);
  }
}

let base = '';
try {
  base = localStorage.getItem(ADDR) ?? '';
} catch {
  // found anew
}
const at = () => devServer() ?? base;

async function post(url: string, body: object, ms: number, signal?: AbortSignal): Promise<Response> {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  const timer = setTimeout(stop, ms);
  signal?.addEventListener('abort', stop);
  if (signal?.aborted) stop();
  try {
    const res = await fetch(`${url}/api/o`, { method: 'POST', body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store', referrerPolicy: 'no-referrer' });
    // A tunnel with nothing behind it answers too (502, 530, its own page): that is no answer of the garage.
    if (!res.ok && !res.headers.get('content-type')?.includes('json')) throw new Error(String(res.status));
    if (res.status === 410) throw new NoAnswer('off');
    if (res.status === 404 && (body as { do?: string }).do !== 'file') throw new NoAnswer('unknown');
    if (!res.ok) throw new Error(String(res.status));
    // (its body too within the time: a connection may break half-way)
    return new Response(await res.blob(), { status: res.status, headers: res.headers });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

let looking: Promise<boolean> | undefined;
let looked = 0;
/** The server's address now, from the relay; true — another one than we had. Not more than once in five seconds. */
export function findServer(key: string): Promise<boolean> {
  if (devServer()) return Promise.resolve(false);
  looking ??= (async () => {
    if (Date.now() - looked < 5000) return false;
    looked = Date.now();
    const left = await readRelay(RELAY, key).catch(() => undefined);
    const url = left?.u.replace(/\/+$/, '');
    if (!url || url === base || !/^https:\/\//.test(url)) return false;
    base = url;
    try {
      localStorage.setItem(ADDR, base);
    } catch {
      // found again next time
    }
    return true;
  })().finally(() => (looking = undefined));
  return looking;
}

/** A question; the server not there — looked for at its new address, and asked once more. */
export async function ask(key: string, body: object, { ms = 15_000, signal }: { ms?: number; signal?: AbortSignal } = {}): Promise<Response> {
  const q = { k: key, v: copyId(), ...body };
  if (!at()) await findServer(key);
  for (let again = false; ; again = true) {
    try {
      if (!at()) throw new Error('no address');
      return await post(at(), q, ms, signal);
    } catch (e) {
      if (e instanceof NoAnswer) throw e;
      if (signal?.aborted || again || !(await findServer(key))) throw new NoAnswer('net');
    }
  }
}
export const answer = async (key: string, body: object, opts?: { ms?: number; signal?: AbortSignal }) => (await (await ask(key, body, opts)).json()) as Answer;

/* ---------------- Photos ---------------- */

const FILES = 'mg-owner-files';
const urls = new Map<string, Promise<string>>();
export type Size = 'thumb' | 'card' | 'blob';

/** A photo's address on this phone: brought once, kept (Cache Storage) — a receipt seen opens without the internet too. */
export function photo(key: string, id: string, size: Size): Promise<string> {
  const k = `${id}/${size}`;
  const had = urls.get(k);
  if (had) return had;
  const p = (async () => {
    const at = new Request(`${location.origin}${location.pathname}f/${encodeURIComponent(id)}/${size}`);
    const kept = await caches.open(FILES).catch(() => undefined);
    const hit = await kept?.match(at).catch(() => undefined);
    if (hit) return URL.createObjectURL(await hit.blob());
    const blob = await (await ask(key, { do: 'file', id, size }, { ms: 40_000 })).blob();
    void kept?.put(at, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } })).catch(() => undefined);
    return URL.createObjectURL(blob);
  })();
  urls.set(k, p);
  p.catch(() => urls.delete(k));
  return p;
}

/** The link is off: nothing of the garage stays on the phone. */
export async function forgetFiles() {
  urls.clear();
  await caches.delete(FILES).catch(() => undefined);
}
