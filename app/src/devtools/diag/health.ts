import { push, r0, s, timer } from './core';
import { HEALTH_MS, NAV_TYPES } from './schema';

/*
 * How the app holds up over a whole day (v1.42): every HEALTH_MS while it is visible — how many elements the page has, how
 * many screens the phone's stack keeps, sheets, pictures, the memory the browser says it uses (Chrome only) and, every
 * half hour, the storage the app takes. A page that only grows over the day is what makes it slower by the evening.
 * And how long the app took to start when the iPhone had closed it (a resumed segment).
 */

type Mem = { memory?: { usedJSHeapSize?: number } };

let lastStore = -Infinity;

function sample(): void {
  if (!s || document.visibilityState !== 'visible') return;
  const heap = (performance as Performance & Mem).memory?.usedJSHeapSize;
  const ev = push('health', {
    nodes: document.getElementsByTagName('*').length,
    screens: document.querySelectorAll('.screen').length,
    sheets: document.querySelectorAll('.mantine-Modal-content, .mantine-Drawer-content').length,
    imgs: document.images.length,
    heap: typeof heap === 'number' ? Math.round(heap / 1048576) : null,
    store: null,
  });
  const t = performance.now();
  if (ev && t - lastStore >= 30 * 60_000 && navigator.storage?.estimate) {
    lastStore = t;
    void navigator.storage
      .estimate()
      .then((e) => {
        if (typeof e.usage === 'number') ev.store = Math.round(e.usage / 1048576);
      })
      .catch(() => undefined);
  }
}

export function startHealth(): void {
  lastStore = -Infinity;
  const loop = () => {
    sample();
    timer(loop, HEALTH_MS);
  };
  // The first a moment after the start (not in the tap of «Начать запись»).
  timer(loop, 4000);
}

/** At «Стоп» and when the app goes to the background: one more reading. */
export function healthNow(): void {
  sample();
}

type NavEntry = PerformanceEntry & { type?: string; domContentLoadedEventEnd?: number };

/** How the page started (a resumed segment): how it was opened, ms to the first paint and to the page parsed. */
export function launchInfo(): { nav: string; boot: number; fcp: number | null; dom: number | null } {
  let nav = 'other';
  let dom: number | null = null;
  let fcp: number | null = null;
  try {
    const n = performance.getEntriesByType('navigation')[0] as NavEntry | undefined;
    if (n?.type && (NAV_TYPES as readonly string[]).includes(n.type)) nav = n.type;
    if (n?.domContentLoadedEventEnd) dom = r0(n.domContentLoadedEventEnd);
    const p = performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint');
    if (p) fcp = r0(p.startTime);
  } catch {
    // not measured here
  }
  return { nav, boot: r0(performance.now()), fcp, dom };
}
