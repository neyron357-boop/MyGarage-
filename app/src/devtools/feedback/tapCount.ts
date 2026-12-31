import type { Tap } from './usage';

/*
 * The ear of the tap count (usage.ts): one passive listener that notes what was tapped and where — nothing is read of the element, nothing
 * written — and a moment later, when the app is idle or put away, the part that counts comes and writes the lot at once. Only while the
 * pencil is shown and its own mode is closed.
 */

let taps: Tap[] = [];
let timer = 0;
let lastAt = -1e9;

async function flush() {
  window.clearTimeout(timer);
  timer = 0;
  const list = taps;
  taps = [];
  if (!list.length) return;
  try {
    await (await import('./usage')).writeTaps(list);
  } catch {
    // Not counted: a count is never worth an error in the app.
  }
}

export function countTaps(): () => void {
  const onClick = (e: MouseEvent) => {
    const el = e.target;
    // The click a label hands on to its field is the same tap; so is the one the iPhone's tick makes.
    if (!e.isTrusted || !(el instanceof Element) || el.id === 'mg-haptic' || e.timeStamp - lastAt < 30) return;
    lastAt = e.timeStamp;
    taps.push({ el, path: location.hash.replace(/^#/, '').split('?')[0] || '/', sheet: !!el.closest('[role="dialog"]'), at: Date.now() });
    if (!timer) timer = window.setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(() => void flush(), { timeout: 3000 }) : void flush()), 5000);
  };
  const away = () => document.visibilityState === 'hidden' && void flush();
  window.addEventListener('click', onClick, { capture: true, passive: true });
  document.addEventListener('visibilitychange', away);
  return () => {
    window.removeEventListener('click', onClick, true);
    document.removeEventListener('visibilitychange', away);
    void flush();
  };
}
