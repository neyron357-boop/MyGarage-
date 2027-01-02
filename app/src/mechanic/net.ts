import { SERVER } from '../server';
import { readRelay, RELAY } from '../services/sync/relay';
import type { Lang } from './strings';

/*
 * The garage's server, asked by the mechanic's page (v1.133): one address, `POST /api/m`, the link's key and the visit's key in the body,
 * never in an address — sent as plain text, so the browser asks no leave first. The server's address changes (its computer started again):
 * found by itself on the relay by the garage's code, as the customer's page and the owner's app find it.
 */

export interface Reply {
  status: number;
  body: Record<string, unknown> & { ok?: boolean; code?: string };
}
/** No answer of the garage: no internet, its computer off, the connection lost half-way. Whether it heard us is not known. */
export class NoNet extends Error {}
/** The garage's server is older than this page. */
export class OldGarage extends Error {}

let link = { g: '', k: '' };
let session = '';
let lang: Lang = 'en';
let base = '';
const ADDR = () => `mg.mech.server.${link.g}`;
const VISIT = 'mg.mech.visit';

export const keep = {
  get(k: string): string {
    try {
      return localStorage.getItem(k) ?? '';
    } catch {
      return '';
    }
  },
  set(k: string, v: string | undefined) {
    try {
      if (v === undefined) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      // the phone keeps nothing: asked anew next time
    }
  },
  /** What other links left: one job is kept at a time. */
  drop(prefix: string, but: string) {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(prefix) && k !== but) localStorage.removeItem(k);
    } catch {
      // nothing kept
    }
  },
};

/** While developing only: `?server=…` on this very computer. */
function devServer(): string | undefined {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return undefined;
  return new URLSearchParams(location.search).get('server')?.replace(/\/+$/, '') || undefined;
}
// (the commercial server is where the build says)
const at = () => devServer() ?? (SERVER || base);

export function setLink(l: { g: string; k: string }) {
  link = l;
  base = keep.get(ADDR());
  session = keep.get(VISIT);
}
export function setVisit(s: string | undefined) {
  session = s ?? '';
  keep.set(VISIT, s);
}
export const hasVisit = () => !!session;
export function setAskLang(l: Lang) {
  lang = l;
}

/** Its answer whole, its body too within the time: a connection may break half-way. */
async function post(url: string, body: object, ms: number): Promise<{ status: number; type: string; blob: Blob }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(`${url}/api/m`, { method: 'POST', body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store', referrerPolicy: 'no-referrer' });
    const type = res.headers.get('content-type') ?? '';
    // A tunnel with nothing behind it answers too (502, 530, its own page): that is no answer of the garage.
    if (!res.ok && !type.includes('json')) throw new NoNet(String(res.status));
    return { status: res.status, type, blob: await res.blob() };
  } catch (e) {
    throw e instanceof NoNet ? e : new NoNet(e instanceof Error ? e.message : 'net');
  } finally {
    clearTimeout(timer);
  }
}

let looking: Promise<boolean> | undefined;
let looked = 0;
/** The server's address now; true — another one than we had. Not more than once in five seconds. */
function findServer(): Promise<boolean> {
  if (devServer() || SERVER) return Promise.resolve(false);
  looking ??= (async () => {
    if (Date.now() - looked < 5000) return false;
    looked = Date.now();
    const left = await readRelay(RELAY, link.g).catch(() => undefined);
    const url = left?.u.replace(/\/+$/, '');
    if (!url || url === base || !/^https:\/\//.test(url)) return false;
    base = url;
    keep.set(ADDR(), base);
    return true;
  })().finally(() => (looking = undefined));
  return looking;
}

async function bring(body: object, ms: number) {
  if (!at()) await findServer();
  for (let again = false; ; again = true) {
    try {
      if (!at()) throw new NoNet('no address');
      return await post(at(), { k: link.k, ...(session ? { s: session } : {}), lang, ...body }, ms);
    } catch (e) {
      // (asked once more at the new address: the same command by the same name, so it is still done once)
      if (again || !(await findServer())) throw e;
    }
  }
}

export async function ask(body: object, ms = 20_000): Promise<Reply> {
  const r = await bring(body, ms);
  let j: Reply['body'];
  try {
    j = JSON.parse(await r.blob.text()) as Reply['body'];
  } catch {
    throw new NoNet('not an answer');
  }
  if (!j || typeof j !== 'object') throw new NoNet('not an answer');
  if (r.status === 401) throw new OldGarage();
  return { status: r.status, body: j };
}

/* ---------- Pictures ---------- */

export type Size = 'thumb' | 'card' | 'blob';
export interface Pic {
  url: string;
  type: string;
}
const LANES = 4;
let busy = 0;
const queue: (() => void)[] = [];
/** Four at a time; of those waiting — what was asked for last (it is on the screen now). */
async function inLane<T>(run: () => Promise<T>): Promise<T> {
  if (busy >= LANES) await new Promise<void>((go) => queue.push(go));
  busy += 1;
  try {
    return await run();
  } finally {
    busy -= 1;
    queue.pop()?.();
  }
}
const pics = new Map<string, Promise<Pic>>();
/** A picture of his own, on this phone already: not asked back. */
export function putPic(media: string, blob: Blob) {
  const p = Promise.resolve({ url: URL.createObjectURL(blob), type: blob.type });
  for (const size of ['thumb', 'card', 'blob']) pics.set(`${media}/${size}`, p);
}
export class NoFile extends Error {}
export function pic(media: string, size: Size): Promise<Pic> {
  const key = `${media}/${size}`;
  const had = pics.get(key);
  if (had) return had;
  const p = inLane(async () => {
    const r = await bring({ do: 'file', media, variant: size }, 40_000);
    if (r.status !== 200 || r.type.includes('json')) throw new NoFile();
    return { url: URL.createObjectURL(r.blob), type: r.type };
  });
  pics.set(key, p);
  p.catch(() => pics.delete(key));
  return p;
}
