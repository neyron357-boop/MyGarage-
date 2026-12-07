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

/** A part of the app that could not be loaded (as `ErrorBoundary` tells it apart). */
const CHUNK = /dynamically imported module|Importing a module script failed|error loading dynamically/i;

let restore: (() => void) | null = null;
/** React and the crash screen both log the same error: told once. */
let lastErr: Error | null = null;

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
        // v1.56.6 (запись 07/12: экран сбоя в 18:40 — в записи только «2 ошибки консоли»): ошибка, пойманная экраном сбоя
        // (`ErrorBoundary` пишет её в консоль), — её вид словом; часть приложения, которой нет после обновления, —
        // ChunkLoadError. Текст ошибки не пишется.
        const err = level === 'error' ? args.find((a) => a instanceof Error) : undefined;
        if (err instanceof Error && err !== lastErr) {
          lastErr = err;
          push('error.js', { name: CHUNK.test(err.message) ? 'ChunkLoadError' : nameOf(err) });
        }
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
