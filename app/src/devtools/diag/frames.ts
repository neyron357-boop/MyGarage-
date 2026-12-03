import { doingAt, push, r0, r1, s } from './core';
import { controlOf, fieldOf, zoneOf } from './names';
import { INPUT_EVENTS, PERF_TYPES, type Box, type DiagEvent } from './schema';

/*
 * Smoothness (v2): every frame's time is noted — only its time, nothing is read from the page — and late frames are told
 * together (`frames`): when, how many, the worst, and what was moving then (a finger, a list, a sheet, typing, the
 * keyboard, a save, or nothing). The usual frame of this device is learned as it goes (16.7 ms at 60 Hz, 33.3 in Low Power
 * Mode). Where the browser measures more itself (Chrome: Event Timing, Long Animation Frames, Layout Shift; Safari has
 * none of these yet), that is noted too — `env.perf` says what was there.
 */

interface Burst {
  from: number;
  frames: number;
  long: number;
  dropped: number;
  worst: number;
  /** When the worst frame began (the frame before it was drawn): where a freeze is put, with what went on then. */
  worstAt: number;
  worstDuring: string[];
  lastLong: number;
  during: Set<string>;
}

interface Frames {
  raf: number;
  /** Every frame drawn while recording (also those not measured) — `frameCount()`. */
  n: number;
  last: number;
  ring: number[];
  base: number;
  total: number;
  long: number;
  dropped: number;
  worst: number;
  burst: Burst | null;
  observers: PerformanceObserver[];
}

let f: Frames | null = null;

const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
};

function endBurst(b: Burst): void {
  if (!s || !f) return;
  // A frame late by less than one more frame is not felt; a burst with a frame missed is.
  if (b.worst < f.base * 1.9 && b.long < 3) return;
  push('frames', {
    from: r1(b.from - s.t0),
    ms: r0(b.lastLong - b.from),
    frames: b.frames,
    long: b.long,
    dropped: b.dropped,
    worst: r1(b.worst),
    worstAt: r1(b.worstAt - s.t0),
    worstDuring: b.worstDuring.length ? b.worstDuring : ['idle'],
    during: b.during.size ? [...b.during] : ['idle'],
  });
}

function tick(ts: number): void {
  if (!f || !s) return;
  f.raf = requestAnimationFrame(tick);
  f.n++;
  const t0 = performance.now();
  const dt = f.last ? ts - f.last : 0;
  f.last = ts;
  // The app in the background (no frames) or the first frame: nothing to measure.
  if (!dt || document.visibilityState !== 'visible' || dt > 3000) return;
  f.total++;
  f.ring.push(dt);
  if (f.ring.length > 240) f.ring.shift();
  if (f.total === 30 || f.total % 240 === 0) {
    const m = median(f.ring.filter((x) => x < 60));
    if (m) f.base = m;
  }
  const limit = Math.max(f.base * 1.5, f.base + 5);
  if (dt > limit) {
    const missed = Math.max(1, Math.round(dt / f.base) - 1);
    f.long++;
    f.dropped += missed;
    f.worst = Math.max(f.worst, dt);
    if (!f.burst) f.burst = { from: ts - dt, frames: 0, long: 0, dropped: 0, worst: 0, worstAt: ts - dt, worstDuring: [], lastLong: ts, during: new Set() };
    const b = f.burst;
    b.long++;
    b.dropped += missed;
    const going = doingAt(ts, Math.max(250, dt + 50));
    if (dt > b.worst) {
      b.worst = dt;
      b.worstAt = ts - dt;
      b.worstDuring = going;
    }
    b.lastLong = ts;
    for (const k of going) b.during.add(k);
  }
  if (f.burst) {
    f.burst.frames++;
    if (ts - f.burst.lastLong > 500) {
      endBurst(f.burst);
      f.burst = null;
    }
  }
  s.selfMs += performance.now() - t0;
}

/** Frames drawn since recording began: two reads tell whether the page was drawn between two moments. */
export const frameCount = (): number => f?.n ?? 0;

const supported = (): string[] => {
  const types = typeof PerformanceObserver !== 'undefined' ? (PerformanceObserver.supportedEntryTypes ?? []) : [];
  return [...types];
};

function boxOf(r: DOMRectReadOnly | undefined): Box {
  return r && (r.width || r.height) ? [r0(r.x), r0(r.y), r0(r.width), r0(r.height)] : null;
}

function observe(type: string, fn: (list: PerformanceObserverEntryList) => void, extra: Record<string, unknown> = {}): void {
  if (!f || !supported().includes(type)) return;
  try {
    const o = new PerformanceObserver((list) => {
      const t = performance.now();
      try {
        fn(list);
      } catch {
        // quiet
      }
      if (s) s.selfMs += performance.now() - t;
    });
    o.observe({ type, buffered: false, ...extra } as PerformanceObserverInit);
    f.observers.push(o);
  } catch {
    // not here
  }
}

type EventTimingEntry = PerformanceEntry & { processingStart: number; processingEnd: number; interactionId?: number; target?: Node | null };
type LoafEntry = PerformanceEntry & { blockingDuration?: number; renderStart?: number; styleAndLayoutStart?: number; scripts?: { duration: number }[] };
type ShiftEntry = PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node?: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[] };

export function startFrames(): void {
  f = { raf: 0, n: 0, last: 0, ring: [], base: 16.7, total: 0, long: 0, dropped: 0, worst: 0, burst: null, observers: [] };
  f.raf = requestAnimationFrame(tick);
  // The browser's own: a slow interaction (≥ 64 ms from the input to the frame that showed it). One touch is reported as
  // many events (pointerdown, touchstart, mousedown, pointerup, click…): those of one interaction — the same interactionId,
  // or starting within 120 ms of it — are one input.slow, with the longest of them and how many there were.
  let last: { start: number; key: number; ev: DiagEvent } | null = null;
  observe(
    'event',
    (list) => {
      const entries = (list.getEntries() as EventTimingEntry[]).filter((e) => e.duration >= 64).sort((a, b) => a.startTime - b.startTime);
      for (const e of entries) {
        const key = e.interactionId ?? 0;
        const el = e.target instanceof Element ? e.target : null;
        const c = controlOf(el);
        const name = (INPUT_EVENTS as readonly string[]).includes(e.name) ? e.name : 'other';
        const same = last && ((key && key === last.key) || Math.abs(e.startTime - last.start) <= 120);
        if (same && last) {
          const was = last.ev;
          was.n = (Number(was.n) || 1) + 1;
          // The longest of them; of equally long ones, the one that names the input (pointerdown, click, keydown…).
          if (e.duration > Number(was.ms) || (r0(e.duration) === Number(was.ms) && was.name === 'other' && name !== 'other')) Object.assign(was, { name, ms: r0(e.duration), delay: r0(e.processingStart - e.startTime), proc: r0(e.processingEnd - e.processingStart), present: r0(e.startTime + e.duration - e.processingEnd) });
          if (was.ctl === 'none' && c) was.ctl = c.name;
          if (key && !last.key) last.key = key;
          continue;
        }
        const ev = push('input.slow', {
          name,
          ms: r0(e.duration),
          delay: r0(e.processingStart - e.startTime),
          proc: r0(e.processingEnd - e.processingStart),
          present: r0(e.startTime + e.duration - e.processingEnd),
          ctl: c?.name ?? (fieldOf(el) ? 'field' : 'none'),
          zone: el ? zoneOf(el) : null,
          at: s ? r1(e.startTime - s.t0) : null,
          n: 1,
        });
        if (ev) last = { start: e.startTime, key, ev };
      }
    },
    { durationThreshold: 64 },
  );
  // A frame that took ≥ 100 ms: how much of it was scripts, how much styles and layout.
  observe('long-animation-frame', (list) => {
    for (const e of list.getEntries() as LoafEntry[]) {
      if (e.duration < 100) continue;
      const script = (e.scripts ?? []).reduce((a, x) => a + x.duration, 0);
      const layout = e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : null;
      push('loaf', { ms: r0(e.duration), block: r0(e.blockingDuration ?? 0), script: r0(script), layout: layout === null ? null : r0(layout), at: s ? r1(e.startTime - s.t0) : null });
    }
  });
  // Something on the screen moved by itself (not right after an input).
  observe('layout-shift', (list) => {
    for (const e of list.getEntries() as ShiftEntry[]) {
      if (e.value < 0.01) continue;
      const src = (e.sources ?? []).slice().sort((a, b) => b.currentRect.width * b.currentRect.height - a.currentRect.width * a.currentRect.height)[0];
      const el = src?.node instanceof Element ? src.node : src?.node?.parentElement ?? null;
      push('shift', {
        value: Math.round(e.value * 1000) / 1000,
        input: e.hadRecentInput,
        n: e.sources?.length ?? 0,
        zone: el ? zoneOf(el) : null,
        ctl: el ? (controlOf(el)?.name ?? null) : null,
        from: boxOf(src?.previousRect),
        to: boxOf(src?.currentRect),
      });
    }
  });
}

/** At «Стоп»: the last burst, then the whole recording's frames in one. */
export function stopFrames(): void {
  if (!f) return;
  cancelAnimationFrame(f.raf);
  for (const o of f.observers) o.disconnect();
  if (f.burst) endBurst(f.burst);
  push('frames.sum', { frames: f.total, long: f.long, dropped: f.dropped, worst: r1(f.worst), base: r1(f.base) });
  f = null;
}

/** What the browser can measure here (for env.perf) — only the kinds the tool knows by name; a new kind of a later browser is not a word of the file. */
export function perfTypes(): string[] {
  return supported().filter((x) => (PERF_TYPES as readonly string[]).includes(x));
}
