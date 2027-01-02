import { moved, staleWindow, type SyncConfig } from './config';
import { SyncError } from './error';
import { partLost, partSize, partWent, sendParts, type PartAnswer } from './parts';
import { serverFetch } from './route';

/*
 * Calls to the garage's server (server/src/api.mjs): JSON with the device's key, files as they are. Every call has
 * its time limit — a phone on a weak network waits, then tries again later, it never hangs.
 */

export { SyncError };

/** The address as typed or pasted: a host, an https://… address, or the server page's link with its code. */
export function parseAddress(input: string): { url: string; code?: string } {
  let s = input.trim();
  const code = /#pair=(\d{6,20})/.exec(s)?.[1];
  s = s.replace(/#.*$/, '').trim();
  if (!s) return { url: '' };
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    return { url: `${u.protocol}//${u.host}`, code };
  } catch {
    return { url: '' };
  }
}

/** An address a page of this app may call: https, or this computer's own server while developing. */
export function addressAllowed(url: string): boolean {
  return /^https:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);
}

/** A call to the server's `path` (where and how it goes — route.ts), given up after `ms`. */
async function timed(cfg: Pick<SyncConfig, 'url' | 'token'>, path: string, init: RequestInit & { headers?: Record<string, string> }, ms: number): Promise<Response> {
  // This device's base has become another garage's: nothing of the one before goes with this key, no answer to it is taken.
  if (cfg.token && staleWindow()) throw moved();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await serverFetch(cfg, path, { ...init, signal: ctl.signal, cache: 'no-store' });
    if (cfg.token && staleWindow()) throw moved();
    return res;
  } catch (e) {
    if (e instanceof SyncError) throw e;
    throw new SyncError(0, (e as Error)?.name === 'AbortError' ? 'timeout' : 'offline');
  } finally {
    clearTimeout(t);
  }
}

async function failure(res: Response): Promise<SyncError> {
  let msg = res.statusText;
  let body: SyncError['body'] = {};
  try {
    body = ((await res.json()) ?? {}) as SyncError['body'];
    msg = (body as { error?: string }).error ?? msg;
  } catch {
    // not JSON
  }
  return new SyncError(res.status, msg, body);
}

export async function callJson<T>(cfg: Pick<SyncConfig, 'url' | 'token'>, path: string, init: { method?: string; body?: unknown; timeout?: number } = {}): Promise<T> {
  const res = await timed(
    cfg,
    path,
    {
      method: init.method ?? 'GET',
      // The sync rules this app follows (v0.41.2): the server lets only such an app connect and send.
      headers: { 'X-Sync': '2', ...(cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {}), ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    },
    init.timeout ?? 30_000,
  );
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

type Variant = 'blob' | 'thumb' | 'card';
/** How long a request with a file may take: a minute, or 50 KB a second. */
const fileLimit = (size: number): number => Math.max(60_000, size / 50);

/**
 * A file sent; the server says how much came — anything else is a failure (the file stays here). One the line takes at once
 * goes whole; a bigger one, and one that did not go — in parts (v1.141.1, sync/parts.ts).
 */
export async function putFile(cfg: SyncConfig, id: string, variant: Variant, blob: Blob): Promise<void> {
  if (blob.size > partSize()) return putParts(cfg, id, variant, blob);
  const began = Date.now();
  let res: Response;
  try {
    res = await timed(
      cfg,
      `/api/media/${encodeURIComponent(id)}/${variant}`,
      { method: 'PUT', headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': blob.type || 'application/octet-stream', 'X-Size': String(blob.size) }, body: blob },
      fileLimit(blob.size),
    );
  } catch (e) {
    // Out of time (not «no network»): the next try goes in parts.
    if (e instanceof SyncError && e.message === 'timeout') partLost(blob.size);
    throw e;
  }
  if (!res.ok) throw await failure(res);
  const got = (await res.json()) as { size?: number };
  if (got.size !== blob.size) throw new SyncError(500, `size ${got.size} ≠ ${blob.size}`);
  partWent(blob.size, Date.now() - began);
}

/** Files on their way in parts: how much of each the server said it has — the next try goes on from there. */
const reached = new Map<string, number>();

/**
 * A file in parts, one after another (`?at=&total=`); a part out of its place — the server says where its copy ends (409
 * `have`), the next one goes from there. A server before v1.141.1 may still be writing the end of a part given up on (it does not
 * say `exact`): after a break the file begins anew there.
 */
async function putParts(cfg: SyncConfig, id: string, variant: Variant, blob: Blob): Promise<void> {
  const type = blob.type || 'application/octet-stream';
  const key = `${id}/${variant}/${blob.size}`;
  let exact = reached.has(key);
  await sendParts<true>(
    blob,
    async (part, at): Promise<PartAnswer<true>> => {
      const res = await timed(
        cfg,
        `/api/media/${encodeURIComponent(id)}/${variant}?at=${at}&total=${blob.size}`,
        { method: 'PUT', headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': type }, body: part },
        fileLimit(part.size),
      );
      if (res.status === 409) {
        const said = (await res.json().catch(() => ({}))) as { have?: number; exact?: boolean };
        const have = Number(said.have);
        exact = !!said.exact;
        return { have: exact && Number.isSafeInteger(have) && have >= 0 && have < blob.size ? have : 0, moved: true };
      }
      if (!res.ok) throw await failure(res);
      const got = (await res.json()) as { size?: number; partial?: boolean; have?: number; exact?: boolean };
      if (got.partial) {
        exact = !!got.exact;
        return !part.size && !exact ? { have: 0, moved: true } : { have: Number(got.have) };
      }
      if (got.size !== blob.size) throw new SyncError(500, `size ${got.size} ≠ ${blob.size}`);
      return { have: blob.size, done: true };
    },
    {
      from: reached.get(key),
      // Tried again here only while the line takes something: no network — the sync comes back to it by itself.
      tries: 1,
      have: (at) => (exact ? reached.set(key, at) : reached.delete(key)),
    },
  );
  reached.delete(key);
}

/** Whether the server has this file (no body is asked for). */
export async function hasFile(cfg: SyncConfig, id: string, variant: Variant): Promise<boolean> {
  const res = await timed(cfg, `/api/media/${encodeURIComponent(id)}/${variant}`, { method: 'HEAD', headers: { Authorization: `Bearer ${cfg.token}` } }, 30_000);
  if (res.status === 404) return false;
  if (!res.ok) throw new SyncError(res.status, res.statusText);
  return true;
}

/** A file back from the server (none — not there). */
export async function getFile(cfg: SyncConfig, id: string, variant: 'blob' | 'thumb' | 'card'): Promise<Blob | undefined> {
  const res = await timed(cfg, `/api/media/${encodeURIComponent(id)}/${variant}`, { headers: { Authorization: `Bearer ${cfg.token}` } }, 120_000);
  if (res.status === 404) return undefined;
  if (!res.ok) throw await failure(res);
  return res.blob();
}
