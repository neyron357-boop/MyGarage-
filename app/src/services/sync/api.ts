import type { SyncConfig } from './config';
import { serverFetch } from './route';

/*
 * Calls to the garage's server (server/src/api.mjs): JSON with the device's key, files as they are. Every call has
 * its time limit — a phone on a weak network waits, then tries again later, it never hangs.
 */

export class SyncError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

/** The address as typed or pasted: a host, an https://… address, or the server page's link with its code. */
export function parseAddress(input: string): { url: string; code?: string } {
  let s = input.trim();
  const code = /#pair=(\d{6})/.exec(s)?.[1];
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
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await serverFetch(cfg, path, { ...init, signal: ctl.signal, cache: 'no-store' });
  } catch (e) {
    throw new SyncError(0, (e as Error)?.name === 'AbortError' ? 'timeout' : 'offline');
  } finally {
    clearTimeout(t);
  }
}

async function failure(res: Response): Promise<SyncError> {
  let msg = res.statusText;
  try {
    msg = ((await res.json()) as { error?: string }).error ?? msg;
  } catch {
    // not JSON
  }
  return new SyncError(res.status, msg);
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

/** A file sent; the server says how much came — anything else is a failure (the file stays here). */
/** A file over this goes in parts (v1.19): a Cloudflare quick tunnel takes no request over 100 MB. */
export const WHOLE_FILE_MAX = 40 * 1024 * 1024;
export const FILE_PART = 16 * 1024 * 1024;

export async function putFile(cfg: SyncConfig, id: string, variant: 'blob' | 'thumb' | 'card', blob: Blob): Promise<void> {
  if (blob.size > WHOLE_FILE_MAX) return putParts(cfg, id, variant, blob);
  const res = await timed(
    cfg,
    `/api/media/${encodeURIComponent(id)}/${variant}`,
    { method: 'PUT', headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': blob.type || 'application/octet-stream', 'X-Size': String(blob.size) }, body: blob },
    Math.max(60_000, blob.size / 50),
  );
  if (!res.ok) throw await failure(res);
  const got = (await res.json()) as { size?: number };
  if (got.size !== blob.size) throw new SyncError(500, `size ${got.size} ≠ ${blob.size}`);
}

/**
 * A big file (a video up to 200 MB) in parts of 16 MB, one after another (`?at=&total=`); the server says where its copy
 * ends when a part comes out of place (409 `have`) — the next part goes from there, so a broken send goes on, not again.
 */
async function putParts(cfg: SyncConfig, id: string, variant: 'blob' | 'thumb' | 'card', blob: Blob): Promise<void> {
  const type = blob.type || 'application/octet-stream';
  let at = 0;
  for (let turns = 0; turns < 64; turns++) {
    const part = blob.slice(at, Math.min(blob.size, at + FILE_PART));
    const res = await timed(
      cfg,
      `/api/media/${encodeURIComponent(id)}/${variant}?at=${at}&total=${blob.size}`,
      { method: 'PUT', headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': type }, body: part },
      Math.max(60_000, part.size / 50),
    );
    if (res.status === 409) {
      const have = Number(((await res.json().catch(() => ({}))) as { have?: number }).have);
      at = Number.isSafeInteger(have) && have >= 0 && have < blob.size && have % FILE_PART === 0 ? have : 0;
      continue;
    }
    if (!res.ok) throw await failure(res);
    const got = (await res.json()) as { size?: number; partial?: boolean; have?: number };
    if (!got.partial) {
      if (got.size !== blob.size) throw new SyncError(500, `size ${got.size} ≠ ${blob.size}`);
      return;
    }
    at = Number(got.have);
    if (!Number.isSafeInteger(at) || at <= 0 || at >= blob.size) throw new SyncError(500, 'bad part');
  }
  throw new SyncError(500, 'too many parts');
}

/** A file back from the server (none — not there). */
export async function getFile(cfg: SyncConfig, id: string, variant: 'blob' | 'thumb' | 'card'): Promise<Blob | undefined> {
  const res = await timed(cfg, `/api/media/${encodeURIComponent(id)}/${variant}`, { headers: { Authorization: `Bearer ${cfg.token}` } }, 120_000);
  if (res.status === 404) return undefined;
  if (!res.ok) throw await failure(res);
  return res.blob();
}
