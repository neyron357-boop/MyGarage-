import type { Route } from './parts';

/*
 * A new version of the app (v1.112). Its worker takes its place by itself, with the new files; the page that is open is still the old one —
 * and what it brings only when it is needed (an invoice's paper) is gone with it. So the page is opened again: when he comes back to it, or
 * when such a part is asked for — on the same screen he was on.
 */

const KEY = 'mg-owner.again';
/** Not more often: a part that cannot be brought for another reason would open the page over and over. */
const PAUSE = 60_000;

/** The screen the page was opened again on. */
export function placeKept(): Route | undefined {
  try {
    const x = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { at: number; route?: Route } | null;
    if (!x?.route) return undefined;
    sessionStorage.setItem(KEY, JSON.stringify({ at: x.at }));
    return x.route;
  } catch {
    return undefined;
  }
}

function again(route?: Route): boolean {
  try {
    const x = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { at: number } | null;
    if (x && Date.now() - x.at < PAUSE) return false;
    sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), route }));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

/** A part of the app is not there: the newest version is looked for, and the page opened again with it. */
export async function newestApp(route: Route): Promise<void> {
  if (!navigator.onLine || !('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  if (!reg) return void again(route);
  const taken = new Promise<void>((ok) => navigator.serviceWorker.addEventListener('controllerchange', () => ok(), { once: true }));
  await reg.update().catch(() => undefined);
  if (reg.installing || reg.waiting) await Promise.race([taken, new Promise((ok) => setTimeout(ok, 15_000))]);
  again(route);
}

/** A new version took over while the page was open: opened again when he next comes back to the app. */
export function renewWhenBack(where: () => Route | undefined): void {
  if (!('serviceWorker' in navigator)) return;
  let had = !!navigator.serviceWorker.controller;
  let old = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // (the very first one: this page is of it)
    if (had) old = true;
    had = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (old && document.visibilityState === 'visible') again(where());
  });
}
