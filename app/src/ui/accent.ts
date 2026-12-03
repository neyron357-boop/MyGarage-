import { useSyncExternalStore } from 'react';

/*
 * The app's accent colour on this device ("More → Appearance"). It is only a set of CSS variables (styles.css and
 * calm.css, `data-accent` on <html>): buttons, chips, tabs and links follow at once, nothing renders again. The steps
 * of a job keep their own colours (PHASE_META).
 * Graphite first and by default (the owner's calibration, 01/12/2026, docs/design/DESIGN.md: «всё графит» — no blue,
 * not even in small things); the iOS colours stay for whoever wants one.
 */

export const ACCENTS = ['graphite', 'blue', 'indigo', 'purple', 'pink', 'orange', 'green'] as const;
export type Accent = (typeof ACCENTS)[number];

/** The theme colour a swatch of the accent is painted with. */
export const ACCENT_COLOR: Record<Accent, string> = { graphite: 'dark', blue: 'blue', indigo: 'indigo', purple: 'grape', pink: 'pink', orange: 'orange', green: 'green' };

// A new key (v2): a blue kept from before the calibration was the old default, not a choice — everyone starts graphite.
const KEY = 'mygarage.accent.v2';
const EVENT = 'mygarage:accent';

// v1.39 (design audit 02/12, Р3): the picker is gone from «Оформление» — the app is graphite (DESIGN.md), and a colour chosen
// on this device before does not stay stuck on with nothing to change it back.
function read(): Accent {
  return 'graphite';
}

let current: Accent | undefined;

/** Puts the accent on the page (at start, before the first paint, and when it is changed). */
export function applyAccent(a: Accent = (current ??= read())): void {
  const root = document.documentElement;
  if (a === 'blue') delete root.dataset.accent;
  else root.dataset.accent = a;
}

export function setAccent(a: Accent): void {
  try {
    localStorage.setItem(KEY, a);
  } catch {
    // private mode: the choice lasts until the app is closed
  }
  current = a;
  applyAccent(a);
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
};

export function useAccent(): Accent {
  return useSyncExternalStore(subscribe, () => (current ??= read()), () => 'graphite' as Accent);
}
