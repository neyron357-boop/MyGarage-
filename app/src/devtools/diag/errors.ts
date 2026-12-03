import { listen, push, s, timer } from './core';
import { screenOf, zoneOf } from './names';
import { ERROR_NAMES, LOAD_TAGS } from './schema';

/*
 * What went wrong without a word on the screen (v2): a script error and a failed promise — by the error's name only (a
 * message may hold anything); a picture, video or file that did not load (its tag, where it was); console errors and
 * warnings — how many, never what (the console is wrapped while recording and put back at «Стоп»).
 */

const nameOf = (x: unknown): string => {
  const n = x && typeof x === 'object' ? ((x as { name?: unknown }).name ?? (x as object).constructor?.name) : null;
  return typeof n === 'string' && (ERROR_NAMES as readonly string[]).includes(n) ? n : 'other';
};

let restore: (() => void) | null = null;

export function listenErrors(): void {
  listen(
    window,
    'error',
    (e) => {
      const t = e.target;
      if (t instanceof Element) {
        const tag = t.tagName.toLowerCase();
        push('error.load', { tag: (LOAD_TAGS as readonly string[]).includes(tag) ? tag : 'other', zone: zoneOf(t), screen: screenOf(t) });
        return;
      }
      push('error.js', { name: nameOf((e as ErrorEvent).error) });
    },
    { capture: true, passive: true },
  );
  listen(window, 'unhandledrejection', (e) => push('error.promise', { name: nameOf((e as PromiseRejectionEvent).reason) }), { passive: true });

  // Console errors and warnings: counted, told at most once a second.
  const counts = { error: 0, warn: 0 };
  let pending = 0;
  const flush = () => {
    pending = 0;
    for (const level of ['error', 'warn'] as const)
      if (counts[level]) {
        push('error.console', { level, n: counts[level] });
        counts[level] = 0;
      }
  };
  const orig = { error: console.error, warn: console.warn };
  const wrap = (level: 'error' | 'warn') =>
    function (this: Console, ...args: unknown[]) {
      // Our own quiet notes («diag:» in development) are not the app's.
      if (!(typeof args[0] === 'string' && args[0].startsWith('diag:')) && s) {
        counts[level]++;
        if (!pending) pending = timer(flush, 1000);
      }
      return orig[level].apply(this, args);
    };
  console.error = wrap('error');
  console.warn = wrap('warn');
  restore = () => {
    flush();
    console.error = orig.error;
    console.warn = orig.warn;
  };
}

export function stopErrors(): void {
  restore?.();
  restore = null;
}
