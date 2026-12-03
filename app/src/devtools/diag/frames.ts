import { doingAt, now, push, r0, r1, s, whenDoing } from './core';
import { controlOf, fieldOf, zoneOf } from './names';
import { ACTIVE_MS, INPUT_EVENTS, PERF_TYPES, STALL_MS, type Box, type DiagEvent } from './schema';

/*
 * Smoothness (v2): every frame's time is noted — only its time, nothing is read from the page — and late frames are told
 * together (`frames`): when, how many, the worst, and what was moving then (a finger, a list, a sheet, typing, the
 * keyboard, a save, or nothing). The usual frame of this device is learned as it goes (16.7 ms at 60 Hz, 33.3 in Low Power
 * Mode). Where the browser measures more itself (Chrome: Event Timing, Long Animation Frames, Layout Shift; Safari has
 * none of these yet), that is noted too — `env.perf` says what was there.
 * v1.42 (a whole day): frames are watched only while something moves (a finger, a list, a sheet, typing, the keyboard, a
 * save) and ACTIVE_MS after — a frame clock running all day kept the phone from resting (5.7 % of the CPU of a phone
 * lying idle, 0.07 % without). In between, a check once a second (`stall`): late by STALL_MS or more — the app was busy by
 * itself (a sync, WhatsApp, a list made again), what a tap would have met.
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
  /** Watching frames until this moment (performance.now); 0 — not watching. */
  until: number;
  running: boolean;
  /** Time watched (ms) — the frames' share of the day. */
  watched: number;
  watchFrom: number;
  /** The second's check: when it is due, how many were late, the worst. */
  dog: number;
  due: number;
  stalls: number;
  stallMax: number;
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
  // Nothing moves any more: the clock stops (a burst going on is told) until the next touch, scroll, sheet…
  if (now() > f.until && s.fingers === 0) {
    f.running = false;
    f.raf = 0;
    f.last = 0;
    f.watched += now() - f.watchFrom;
    if (f.burst) {
      endBurst(f.burst);
      f.burst = null;
    }
    return;
  }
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

/** Something moves: frames are watched from now until ACTIVE_MS after the last such moment. */
export function wake(): void {
  if (!f || document.visibilityState !== 'visible') return;
  f.until = now() + ACTIVE_MS;
  if (f.running) return;
  f.running = true;
  f.watchFrom = now();
  f.last = 0;
  f.raf = requestAnimationFrame(tick);
}

/**
 * The half-second check (v1.42): a timer late by STALL_MS or more while the app is visible — it was busy. Every 0.5 s (not
 * every second): a block is seen only when it holds a check up, and only by how far past it — every 0.5 s, any block of
 * 0.75 s or more is seen, most of 0.4–0.75 s; a timer twice a second costs the phone nothing that shows.
 */
const DOG_MS = 500;
function watchdog(): void {
  if (!f || !s) return;
  const t = now();
  const late = t - f.due;
  const visible = document.visibilityState === 'visible';
  if (visible && f.due && late >= STALL_MS && late < 60_000) {
    f.stalls++;
    f.stallMax = Math.max(f.stallMax, late);
    push('stall', { ms: r0(late), loop: f.running, during: doingAt(t, late + 300).length ? doingAt(t, late + 300) : ['idle'] });
  }
  // In the background timers sleep: the next check counts from now.
  f.due = visible ? t + DOG_MS : 0;
  f.dog = window.setTimeout(watchdog, DOG_MS);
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
  f = { raf: 0, until: 0, running: false, watched: 0, watchFrom: 0, dog: 0, due: 0, stalls: 0, stallMax: 0, n: 0, last: 0, ring: [], base: 16.7, total: 0, long: 0, dropped: 0, worst: 0, burst: null, observers: [] };
  whenDoing(wake);
  wake();
  f.due = now() + DOG_MS;
  f.dog = window.setTimeout(watchdog, DOG_MS);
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
/**
 * The frames so far told as one `frames.sum` and counted again from zero (v1.42): at «Стоп» and each time the app goes to
 * the background — the iPhone may close it there, and a day's sum is the sum of its parts.
 */
export function flushFrames(): void {
  if (!f) return;
  if (f.burst) {
    endBurst(f.burst);
    f.burst = null;
  }
  if (f.running) {
    f.watched += now() - f.watchFrom;
    f.watchFrom = now();
  }
  if (f.total || f.watched || f.stalls)
    push('frames.sum', { frames: f.total, long: f.long, dropped: f.dropped, worst: r1(f.worst), base: r1(f.base), watched: r0(f.watched), stalls: f.stalls, stallMax: r0(f.stallMax) });
  f.total = 0;
  f.long = 0;
  f.dropped = 0;
  f.worst = 0;
  f.watched = 0;
  f.stalls = 0;
  f.stallMax = 0;
}

export function stopFrames(): void {
  if (!f) return;
  cancelAnimationFrame(f.raf);
  window.clearTimeout(f.dog);
  whenDoing(null);
  for (const o of f.observers) o.disconnect();
  flushFrames();
  f = null;
}

/** What the browser can measure here (for env.perf) — only the kinds the tool knows by name; a new kind of a later browser is not a word of the file. */
export function perfTypes(): string[] {
  return supported().filter((x) => (PERF_TYPES as readonly string[]).includes(x));
}
