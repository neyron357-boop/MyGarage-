import type { DiagEvent, EventName, Value } from './schema';

/*
 * What every part of the recorder shares while a recording runs: the session, its events, its pseudo-ids, its timers and
 * listeners (all taken off at «Стоп»), and what is going on now (a finger down, a list moving, a sheet opening, typing…)
 * — late frames and marks are told with it. Nothing here runs without a recording: `s` is null then, and every helper is
 * a no-op.
 */

export type IdKind = 'c' | 'f' | 'p' | 'l' | 'w' | 'o';
/** What is going on: the last moment of each (performance.now). */
export type Doing = 'touch' | 'scroll' | 'panel' | 'typing' | 'keyboard' | 'save';

export interface Core {
  t0: number;
  events: DiagEvent[];
  off: (() => void)[];
  timers: Set<number>;
  frames: Set<number>;
  ids: Record<IdKind, WeakMap<object, string>>;
  next: Record<IdKind, number>;
  doing: Record<Doing, number>;
  /** Fingers on the screen now. */
  fingers: number;
  /** Scroll events so far (a gesture tells whether a list moved under it). */
  scrolls: number;
  /** The last tap: when, on what, where (a sheet's closing, a mark's context). */
  lastDown: { t: number; ctl: string; id: string | null; dialog: Element | null } | null;
  /** The last finished gesture (a sheet swiped away). */
  lastGesture: { t: number; kind: string; dir: string | null; dialog: Element | null } | null;
  /** The screen in front and its sheet on top, as last noted (a mark's context). */
  screen: string | null;
  /** What the keyboard covers now, from the last viewport reading (px). */
  cover: number;
  /** Time spent in the recorder's own handlers (ms) — its cost, told in the file. */
  selfMs: number;
  /** Ends the recording (the event limit). */
  limit: () => void;
}

export let s: Core | null = null;
export function setCore(c: Core | null): void {
  s = c;
}

export const now = () => performance.now();
export const r1 = (n: number) => Math.round(n * 10) / 10;
export const r0 = (n: number) => Math.round(n);

/** Diagnostics never take the app down: a failing handler is quiet; its time is counted as the recorder's own. */
export function safe<A extends unknown[]>(fn: (...a: A) => void): (...a: A) => void {
  return (...a: A) => {
    const t = now();
    try {
      fn(...a);
    } catch (e) {
      if (import.meta.env.DEV) console.warn('diag:', e);
    }
    if (s) s.selfMs += now() - t;
  };
}

export function push(e: EventName, fields: Record<string, Value> = {}): DiagEvent | null {
  if (!s) return null;
  const ev = { t: r1(now() - s.t0), e, ...fields } as DiagEvent;
  s.events.push(ev);
  if (s.events.length >= MAX) queueMicrotask(() => s?.limit());
  return ev;
}
let MAX = Infinity;
export function setMax(n: number): void {
  MAX = n;
}

export function idOf(kind: IdKind, o: object): string {
  const map = s!.ids[kind];
  let id = map.get(o);
  if (!id) {
    id = `${kind}${++s!.next[kind]}`;
    map.set(o, id);
  }
  return id;
}

export function hasId(kind: IdKind, o: object): boolean {
  return !!s?.ids[kind].has(o);
}

export function timer(fn: () => void, ms: number): number {
  const id = window.setTimeout(() => {
    s?.timers.delete(id);
    safe(fn)();
  }, ms);
  s?.timers.add(id);
  return id;
}
export function clearTimer(id: number): void {
  if (!id) return;
  window.clearTimeout(id);
  s?.timers.delete(id);
}
export function frame(fn: () => void): number {
  const id = requestAnimationFrame(() => {
    s?.frames.delete(id);
    safe(fn)();
  });
  s?.frames.add(id);
  return id;
}

export function listen(target: EventTarget, type: string, fn: (e: Event) => void, opts: AddEventListenerOptions): void {
  const h = safe(fn);
  target.addEventListener(type, h, opts);
  s!.off.push(() => target.removeEventListener(type, h, opts));
}

/** Something is going on now (for late frames: what moved then). */
export function doing(kind: Doing): void {
  if (s) s.doing[kind] = now();
}

/** What was going on within `ms` before `at`. */
export function doingAt(at: number, ms = 250): Doing[] {
  if (!s) return [];
  const out: Doing[] = [];
  for (const k of Object.keys(s.doing) as Doing[]) if (at - s.doing[k] <= ms) out.push(k);
  if (s.fingers > 0 && !out.includes('touch')) out.push('touch');
  return out;
}

export function newCore(limit: () => void): Core {
  return {
    t0: now(),
    events: [],
    off: [],
    timers: new Set(),
    frames: new Set(),
    ids: { c: new WeakMap(), f: new WeakMap(), p: new WeakMap(), l: new WeakMap(), w: new WeakMap(), o: new WeakMap() },
    next: { c: 0, f: 0, p: 0, l: 0, w: 0, o: 0 },
    doing: { touch: -Infinity, scroll: -Infinity, panel: -Infinity, typing: -Infinity, keyboard: -Infinity, save: -Infinity },
    fingers: 0,
    scrolls: 0,
    lastDown: null,
    lastGesture: null,
    screen: null,
    cover: 0,
    selfMs: 0,
    limit,
  };
}

/** Takes everything off (listeners, timers, frames). */
export function teardown(c: Core): void {
  for (const off of c.off)
    try {
      off();
    } catch {
      // gone already
    }
  for (const id of c.timers) window.clearTimeout(id);
  for (const id of c.frames) cancelAnimationFrame(id);
}
