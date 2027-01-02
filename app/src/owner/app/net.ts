import { readRelay, RELAY } from '../../services/sync/relay';
import type { InvoicePaper } from '../feed';
import type { FeedHead, FeedInvoice, FeedOp } from '../types';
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
  /** v1.112: the invoices' months that changed; none — a garage's server from before. */
  inv?: Record<string, FeedInvoice[]>;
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

/** v1.168: what he wrote down is not taken: nothing is owed any more, more than is owed (`due` — what is), `gone` — taken back before, `moved` — changed since. */
export class Refused extends Error {
  constructor(
    readonly no: string,
    readonly due?: number,
  ) {
    super(no);
  }
}

/** The garage answered: it has no such file. */
export class NoFile extends Error {}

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
    if (res.status === 404) throw /^(file|invoice)$/.test((body as { do?: string }).do ?? '') ? new NoFile() : new NoAnswer('unknown');
    if (res.status === 409) {
      const x = (await res.json()) as { no?: string; due?: number };
      throw new Refused(x.no ?? 'none', x.due);
    }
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
      if (e instanceof NoAnswer || e instanceof NoFile || e instanceof Refused) throw e;
      if (signal?.aborted || again || !(await findServer(key))) throw new NoAnswer('net');
    }
  }
}
export const answer = async (key: string, body: object, opts?: { ms?: number; signal?: AbortSignal }) => (await (await ask(key, body, opts)).json()) as Answer;

/** v1.168: a customer paid him straight — written down in the garage; `id` is this payment's: asked again with it, it is written once. */
export const writeGot = async (key: string, q: { id: string; inv?: string; c?: string; f: number; way: string; d?: string }) => ((await (await ask(key, { do: 'got', ...q }, { ms: 20_000 })).json()) as { op?: FeedOp }).op;
export const takeBack = async (key: string, op: string) => void (await ask(key, { do: 'ungot', op }, { ms: 20_000 }));

/** An invoice as the paper the customer has (v1.112): what it is drawn from (paper.tsx). */
export const invoicePaper = async (key: string, id: string) => ((await (await ask(key, { do: 'invoice', id }, { ms: 20_000 })).json()) as { paper: InvoicePaper }).paper;

/** The file it was given as, kept by the garage. */
export const invoiceFile = async (key: string, id: string) => (await ask(key, { do: 'invoice', id, file: 1 }, { ms: 30_000 })).blob();

/* ---------------- Photos ---------------- */

const FILES = 'mg-owner-files';
const urls = new Map<string, Promise<string>>();
/** Those on the phone already: shown at once, with no blink. */
const here = new Map<string, string>();
export type Size = 'thumb' | 'card' | 'blob';
export const photoNow = (id: string, size: Size) => here.get(`${id}/${size}`);

/** A few at a time: the garage's way out is narrow, and what he looks at now is asked for first of the waiting. */
const LANES = 4;
let busy = 0;
const queue: (() => void)[] = [];
async function inLane<T>(run: () => Promise<T>): Promise<T> {
  if (busy >= LANES) await new Promise<void>((go) => queue.push(go));
  busy++;
  try {
    return await run();
  } finally {
    busy--;
    queue.pop()?.();
  }
}

function kept(k: string, name: string, bring: () => Promise<Blob>): Promise<string> {
  const had = urls.get(k);
  if (had) return had;
  const p = (async () => {
    const at = new Request(`${location.origin}${location.pathname}f/${name}`);
    const box = await caches.open(FILES).catch(() => undefined);
    const hit = await box?.match(at).catch(() => undefined);
    const blob = hit ? await hit.blob() : await inLane(bring);
    if (!hit) void box?.put(at, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } })).catch(() => undefined);
    const u = URL.createObjectURL(blob);
    here.set(k, u);
    return u;
  })();
  urls.set(k, p);
  p.catch(() => urls.delete(k));
  return p;
}

/** A photo's address on this phone: brought once, kept (Cache Storage) — a receipt seen opens without the internet too. */
export const photo = (key: string, id: string, size: Size): Promise<string> =>
  kept(`${id}/${size}`, `${encodeURIComponent(id)}/${size}`, async () => (await ask(key, { do: 'file', id, size }, { ms: 40_000 })).blob());

/** Where the models' reference photos are (`public/cars` of the manager's app, on the same site). */
const CARS = import.meta.env.DEV ? '/cars/' : '/MyGarage-/cars/';
/** A car's model as it looks, for a car never photographed: it is not that very car. */
export const modelPhoto = (file: string): Promise<string> =>
  kept(`model/${file}`, `model/${encodeURIComponent(file)}`, async () => {
    const r = await fetch(`${CARS}${encodeURIComponent(file)}.jpg`, { referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error(String(r.status));
    return r.blob();
  });
export const modelNow = (file: string) => here.get(`model/${file}`);

/** The link is off: nothing of the garage stays on the phone. */
export async function forgetFiles() {
  urls.clear();
  here.clear();
  await caches.delete(FILES).catch(() => undefined);
}
