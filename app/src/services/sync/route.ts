import { syncConfig, type SyncConfig } from './config';

/*
 * Where a call to the garage's server goes (v1.89, the server audit 17/12: «стало медленно работать… ватсап данные
 * медленно появляются»). Measured on the garage's PC that morning: the server answered in 2 ms, the same call through
 * the tunnel took 0.3–2.5 s — the garage's upload is narrow and uneven (0.5–14.6 Mbit/s within ten minutes), and the
 * quick tunnel lands in Amsterdam or London four hours in ten.
 *
 * - On the computer the server runs on, every call goes straight to it (127.0.0.1), not only the files (v0.42.3): its
 *   calls through the tunnel left by that same upload and came back — the chats' list 2 s instead of 0.06, the PC's
 *   «печатает…» every 3 s on the phone's road.
 * - Through the tunnel, every call comes to one address, `/api/via`, its own in `X-Path` — once the server has said it
 *   takes it (`X-Via-Ok` on any answer; an older server never says so, and is called as before). A browser asks leave
 *   (CORS) of each address before it calls it with a key: 77 000 of the tunnel's 165 000 requests in three days were
 *   that asking — each a second trip to Amsterdam and back.
 */

export const NEAR = 'http://127.0.0.1:8787';

type Near = { token: string; ok: boolean; at: number; again: number };
let near: Near | undefined;
export const nearNow = (): Near | undefined => near;
export function setNear(n: Near | undefined) {
  near = n;
}

let lost: (() => void) | undefined;
/** Told when this computer's server stopped answering a call (engine: looks for it again a little later). */
export function onNearLost(fn: () => void) {
  lost = fn;
}

/** This computer's server did not answer (restarting, the browser's leave taken back): the tunnel until it is found again. */
export function nearLost() {
  if (!near?.ok) return;
  near = { ...near, ok: false, at: Date.now(), again: Date.now() + 15_000 };
  lost?.();
}

/**
 * The address a call of this device goes to: this computer's own server when it is here and this is the device's own
 * server (a new address tried by `findServer` — as it is), else the address itself.
 */
export function serverBase(cfg: Pick<SyncConfig, 'url' | 'token'>): string {
  if (cfg.url === NEAR) return NEAR;
  return near?.ok && near.token === cfg.token && cfg.url === syncConfig()?.url ? NEAR : cfg.url;
}

/** The addresses whose server takes `/api/via` (it said so). */
const viaBases = new Set<string>();
export function heardVia(base: string, res: Pick<Response, 'headers'>) {
  if (res.headers.get('X-Via-Ok') === '1') viaBases.add(base);
}
export function forgetVia(base?: string) {
  if (base === undefined) viaBases.clear();
  else viaBases.delete(base);
}
export const takesVia = (base: string): boolean => base !== NEAR && viaBases.has(base);

/** The call's address and headers: at its own address, or at the one address with its own in `X-Path`. */
export function addressed(base: string, path: string, headers: Record<string, string>): { url: string; headers: Record<string, string>; via: boolean } {
  return takesVia(base) ? { url: `${base}/api/via`, headers: { ...headers, 'X-Path': path }, via: true } : { url: base + path, headers, via: false };
}

/**
 * A call to the server (`path` — /api/…): to its address and by the way it takes; what it said of itself noted. Throws
 * as `fetch` does (no network, stopped) — this computer's server that does not answer is let go for the tunnel.
 */
export async function serverFetch(cfg: Pick<SyncConfig, 'url' | 'token'>, path: string, init: RequestInit & { headers?: Record<string, string> } = {}, far = false): Promise<Response> {
  // (`far`, v1.169: by the tunnel even on the server's own computer — sync/hedge.ts)
  const base = far ? cfg.url : serverBase(cfg);
  const to = addressed(base, path, init.headers ?? {});
  let res: Response;
  try {
    // `targetAddressSpace`: Chrome's own words for a page asking this computer (Local Network Access).
    res = await fetch(to.url, { ...init, headers: to.headers, ...(base === NEAR ? { targetAddressSpace: 'loopback' } : {}) } as RequestInit);
  } catch (e) {
    if (base === NEAR && (e as Error)?.name !== 'AbortError') nearLost();
    throw e;
  }
  heardVia(base, res);
  // Asked at the one address of a server that no longer takes it (an older one put back): at its own, once.
  if (to.via && res.status === 404 && res.headers.get('X-Via-Ok') !== '1') {
    forgetVia(base);
    return fetch(base + path, { ...init, headers: init.headers });
  }
  return res;
}
