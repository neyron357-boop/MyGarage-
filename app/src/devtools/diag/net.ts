import { listen, push, r0, s } from './core';
import { NET_KINDS } from './schema';

/*
 * Requests (v2), never their address: what a request was for is read from its address on the device and only that word
 * is kept (`sync.push`, `ai.lines`, `asset`, `car`…). A slow one (≥ 1 s) or a failed one is an event; all of them are
 * counted by kind at «Стоп». The garage server's streams (`/api/sync/events`, `/api/sync/poll`) are long by design and are
 * only counted. Online and offline as the phone says.
 */

const SLOW_MS = 1000;

const AI = new Set(['lines', 'voice', 'vin', 'car', 'receipt']);
const SYNC = new Set(['push', 'pull', 'numbers', 'replace']);
const WA = new Set(['send', 'media', 'chats']);

/** What a request was for — one of NET_KINDS. Exported for the tests. */
export function netKind(address: string, here: string): (typeof NET_KINDS)[number] {
  let u: URL;
  try {
    u = new URL(address, here);
  } catch {
    return 'external';
  }
  const own = u.origin === new URL(here).origin;
  const parts = u.pathname.split('/').filter(Boolean);
  // Known services first (the VIN decoder has an /api/ of its own).
  if (/(^|\.)ntfy\.sh$/.test(u.hostname)) return 'relay';
  if (/nhtsa\.(dot\.)?gov$/.test(u.hostname)) return 'vin';
  if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) return 'font';
  const api = parts.indexOf('api');
  if (api >= 0) {
    const [group, sub] = [parts[api + 1], parts[api + 2]];
    if (group === 'sync') {
      if (sub === 'events' || sub === 'poll') return 'sync.stream';
      return SYNC.has(sub) ? (`sync.${sub}` as (typeof NET_KINDS)[number]) : 'sync';
    }
    if (group === 'wa') return WA.has(sub) ? (`wa.${sub}` as (typeof NET_KINDS)[number]) : 'wa';
    if (group === 'ai') return AI.has(sub) ? (`ai.${sub}` as (typeof NET_KINDS)[number]) : 'ai';
    if (group === 'media' || group === 'files') return 'media';
    if (group === 'push') return 'push';
    if (group === 'status' || group === 'health') return 'status';
    if (group === 'pair' || group === 'forget') return 'pair';
    if (group === 'claim') return 'claim';
    return 'api';
  }
  if (!own) return 'external';
  if (parts.includes('cars')) return 'car';
  if (parts.includes('ocr')) return 'ocr';
  if (/\.(woff2?|ttf|otf)$/i.test(u.pathname)) return 'font';
  return 'asset';
}

type ResEntry = PerformanceResourceTiming & { responseStatus?: number };

interface Agg {
  n: number;
  ms: number;
  max: number;
  fail: number;
}

let agg: Map<string, Agg> | null = null;
let obs: PerformanceObserver | null = null;

export function startNet(): void {
  agg = new Map();
  listen(window, 'online', () => push('net.online'), { passive: true });
  listen(window, 'offline', () => push('net.offline'), { passive: true });
  if (typeof PerformanceObserver === 'undefined' || !(PerformanceObserver.supportedEntryTypes ?? []).includes('resource')) return;
  try {
    obs = new PerformanceObserver((list) => {
      const t = performance.now();
      for (const e of list.getEntries() as ResEntry[]) {
        if (!agg) break;
        const kind = netKind(e.name, location.href);
        const ms = e.duration;
        const status = typeof e.responseStatus === 'number' && e.responseStatus > 0 ? e.responseStatus : null;
        const fail = status !== null && status >= 400;
        const a = agg.get(kind) ?? { n: 0, ms: 0, max: 0, fail: 0 };
        a.n++;
        a.ms += ms;
        a.max = Math.max(a.max, ms);
        if (fail) a.fail++;
        agg.set(kind, a);
        if (kind !== 'sync.stream' && (ms >= SLOW_MS || fail))
          push('net', { kind, ms: r0(ms), size: e.transferSize ? r0(e.transferSize / 1024) : null, status, fail, at: s ? r0(e.startTime - s.t0) : null });
      }
      if (s) s.selfMs += performance.now() - t;
    });
    obs.observe({ type: 'resource', buffered: false });
  } catch {
    obs = null;
  }
}

/** The requests so far, by kind, and counted again from zero (v1.42: at «Стоп» and when the app goes to the background). */
export function flushNet(): void {
  if (!agg) return;
  for (const [kind, a] of agg) push('net.sum', { kind, n: a.n, ms: r0(a.ms), max: r0(a.max), fail: a.fail });
  agg.clear();
}

export function stopNet(): void {
  obs?.disconnect();
  obs = null;
  flushNet();
  agg = null;
}
