import { clearTimer, doing, idOf, listen, now, push, r0, s, timer } from './core';
import { markNow } from './marks';
import { controlOf, dialogOf, screenOf, zoneOf } from './names';
import { MARK_HOLD_MS, type DiagEvent } from './schema';

/*
 * The finger's whole way (v2): from the first finger down to the last one up — how far it went, how fast, how fast at
 * release, which way, from which edge of the screen, how many fingers, whether a list moved under it. A plain tap is told
 * by the tap.* events; everything else is one `gesture` event at its end. Two fingers held still — the person's mark.
 * Touch events on a phone (they go on while a list scrolls, unlike pointer events), the mouse's drags on a computer.
 * Passive listeners only: nothing here can slow or stop a scroll.
 */

interface Seq {
  t0: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
  ident: number;
  path: number;
  maxSpeed: number;
  samples: [number, number, number][];
  fingers: number;
  on: string;
  id: string | null;
  zone: string;
  screen: string;
  dialog: Element | null;
  scrolls0: number;
  listTop0: number | null;
  edge: string | null;
  two: { timer: number; pts: Map<number, [number, number]> } | null;
  marked: boolean;
  mouse: boolean;
  /** The element the touch began on, listened to itself (see `watchTarget`). */
  target: EventTarget | null;
  /** v1.42 — the screen's reading of the finger: the strongest pressure (0–1) and the largest radius (px), where it gives them. */
  force: number;
  r: number;
  /** Two fingers: their distance at the start and now (a pinch's scale). */
  d0: number | null;
  d1: number | null;
}

/** The screen's reading of the last finger down (v1.42): what tap.down tells with it. */
let lastTouch: { t: number; force: number; r: number } | null = null;
export function touchNow(): { force: number | null; r: number | null } {
  if (!lastTouch || now() - lastTouch.t > 80) return { force: null, r: null };
  return { force: lastTouch.force > 0 ? r2(lastTouch.force) : null, r: lastTouch.r > 0 ? Math.round(lastTouch.r) : null };
}
/**
 * A tap.down told before its touchstart (browsers send the pointer event first): the touch, when it comes, fills in what
 * the screen read of the finger — the same finger (within 100 ms, at the same place).
 */
let pendingDown: { ev: DiagEvent; t: number; x: number; y: number } | null = null;
export function downWaitsForTouch(ev: DiagEvent | null, x: number, y: number): void {
  pendingDown = ev ? { ev, t: now(), x, y } : null;
}

const forceOf = (t: Touch) => (typeof t.force === 'number' && Number.isFinite(t.force) ? t.force : 0);
const radiusOf = (t: Touch) => Math.max(Number(t.radiusX) || 0, Number(t.radiusY) || 0);
const spread = (list: TouchList) => (list.length >= 2 ? Math.hypot(list[0].clientX - list[1].clientX, list[0].clientY - list[1].clientY) : null);

let seq: Seq | null = null;
/** Touch ends already told (by the page's listener): the target's own listener does not tell them again. */
const told = new WeakSet<Event>();
/** Takes the listeners off the touch's own target. */
let unwatch: (() => void) | null = null;

const EDGE_PX = 24;
const r2 = (n: number) => Math.round(n * 100) / 100;

function edgeOf(x: number, y: number): string | null {
  if (x <= EDGE_PX) return 'left';
  if (x >= window.innerWidth - EDGE_PX) return 'right';
  if (y <= EDGE_PX) return 'top';
  if (y >= window.innerHeight - EDGE_PX) return 'bottom';
  return null;
}

function begin(x: number, y: number, ident: number, target: EventTarget | null, mouse: boolean): void {
  if (!s) return;
  const el = target instanceof Element ? target : null;
  const c = controlOf(el);
  const scroller = el?.closest('.screen-scroll') ?? null;
  const t = now();
  seq = {
    t0: t,
    x0: x,
    y0: y,
    x,
    y,
    ident,
    path: 0,
    maxSpeed: 0,
    samples: [[t, x, y]],
    fingers: 1,
    on: c?.name ?? 'none',
    id: c ? idOf('c', c.el) : null,
    zone: el ? zoneOf(el) : 'other',
    screen: screenOf(el),
    dialog: el ? dialogOf(el) : null,
    scrolls0: s.scrolls,
    listTop0: scroller ? scroller.scrollTop : null,
    edge: edgeOf(x, y),
    two: null,
    marked: false,
    mouse,
    target,
    force: 0,
    r: 0,
    d0: null,
    d1: null,
  };
}

function move(x: number, y: number): void {
  if (!seq) return;
  const t = now();
  const d = Math.hypot(x - seq.x, y - seq.y);
  const last = seq.samples[seq.samples.length - 1];
  const dt = t - last[0];
  if (dt > 0) seq.maxSpeed = Math.max(seq.maxSpeed, d / dt);
  seq.path += d;
  seq.x = x;
  seq.y = y;
  seq.samples.push([t, x, y]);
  if (seq.samples.length > 12) seq.samples.shift();
}

function stopTwo(): void {
  if (seq?.two) {
    clearTimer(seq.two.timer);
    seq.two = null;
  }
}

function finish(cancel: boolean): void {
  const q = seq;
  seq = null;
  unwatch?.();
  unwatch = null;
  if (!q || !s) return;
  stopTwo();
  if (q.marked) return;
  const t = now();
  const ms = t - q.t0;
  const dx = q.x - q.x0;
  const dy = q.y - q.y0;
  const d = Math.hypot(dx, dy);
  // The speed at release: the last 100 ms of the way.
  const last = q.samples[q.samples.length - 1];
  const from = q.samples.find((p) => last[0] - p[0] <= 100) ?? last;
  const endSpeed = last[0] > from[0] ? Math.hypot(last[1] - from[1], last[2] - from[2]) / (last[0] - from[0]) : 0;
  const scrolled = s.scrolls > q.scrolls0;
  const horizontal = Math.abs(dx) > Math.abs(dy);
  let kind: string;
  if (q.fingers >= 2) kind = q.path > 30 ? 'pinch' : 'twoTap';
  else if (d < 10 && q.path < 16) {
    if (ms < 450 || q.mouse) return; // a tap — tap.* tells it
    kind = 'longPress';
  } else if (q.edge === 'left' && dx > 40 && horizontal) kind = 'edgeBack';
  else if (!horizontal) {
    if (dy > 30 && q.listTop0 !== null && q.listTop0 <= 0) kind = 'pull';
    else kind = scrolled ? 'scroll' : 'swipe';
  } else kind = endSpeed >= 0.3 || ms < 350 ? 'swipe' : 'drag';
  const dir = d < 10 ? null : horizontal ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  push('gesture', {
    kind,
    fingers: q.fingers,
    ms: r0(ms),
    dx: r0(dx),
    dy: r0(dy),
    path: r0(q.path),
    speed: r2(q.maxSpeed),
    end: r2(endSpeed),
    dir,
    edge: q.edge,
    x: r0(q.x0),
    y: r0(q.y0),
    on: q.on,
    id: q.id,
    zone: q.zone,
    screen: q.screen,
    sheet: q.dialog ? idOf('p', q.dialog) : null,
    scrolled,
    cancel,
    scale: q.d0 && q.d1 ? r2(q.d1 / q.d0) : null,
    force: q.force > 0 ? r2(q.force) : null,
    r: q.r > 0 ? r0(q.r) : null,
  });
  s.lastGesture = { t, kind, dir, dialog: q.dialog };
}

function touchOf(list: TouchList, ident: number): Touch | null {
  for (let i = 0; i < list.length; i++) if (list[i].identifier === ident) return list[i];
  return null;
}

export function listenTouch(): void {
  const opts = { capture: true, passive: true };
  listen(
    document,
    'touchstart',
    (e) => {
      if (!s) return;
      const te = e as TouchEvent;
      s.fingers = te.touches.length;
      doing('touch');
      const first = te.changedTouches[0];
      if (first) {
        lastTouch = { t: now(), force: forceOf(first), r: radiusOf(first) };
        const p = pendingDown;
        if (p && now() - p.t <= 100 && Math.hypot(first.clientX - p.x, first.clientY - p.y) <= 20) {
          if (p.ev.force === null && lastTouch.force > 0) p.ev.force = r2(lastTouch.force);
          if (p.ev.r === null && lastTouch.r > 0) p.ev.r = Math.round(lastTouch.r);
        }
        pendingDown = null;
      }
      if (!seq) {
        if (!first) return;
        begin(first.clientX, first.clientY, first.identifier, te.target, false);
        watchTarget(te.target);
      }
      if (!seq) return;
      seq.fingers = Math.max(seq.fingers, te.touches.length);
      for (let i = 0; i < te.touches.length; i++) {
        seq.force = Math.max(seq.force, forceOf(te.touches[i]));
        seq.r = Math.max(seq.r, radiusOf(te.touches[i]));
      }
      if (te.touches.length === 2 && seq.d0 === null) seq.d0 = spread(te.touches);
      // Two fingers down: held still MARK_HOLD_MS — the person's mark.
      if (te.touches.length === 2 && !seq.two && !seq.marked) {
        const pts = new Map<number, [number, number]>();
        for (let i = 0; i < te.touches.length; i++) pts.set(te.touches[i].identifier, [te.touches[i].clientX, te.touches[i].clientY]);
        const q = seq;
        q.two = {
          pts,
          timer: timer(() => {
            if (seq !== q || !q.two || (s?.fingers ?? 0) !== 2) return;
            q.two = null;
            q.marked = true;
            markNow('twoFinger');
          }, MARK_HOLD_MS),
        };
      } else if (te.touches.length !== 2) stopTwo();
    },
    opts,
  );
  listen(
    document,
    'touchmove',
    (e) => {
      if (!s || !seq) return;
      const te = e as TouchEvent;
      doing('touch');
      const tch = touchOf(te.touches, seq.ident);
      if (tch) {
        move(tch.clientX, tch.clientY);
        seq.force = Math.max(seq.force, forceOf(tch));
        seq.r = Math.max(seq.r, radiusOf(tch));
      }
      if (te.touches.length === 2 && seq.d0 !== null) seq.d1 = spread(te.touches);
      if (seq.two)
        for (let i = 0; i < te.touches.length; i++) {
          const p = seq.two.pts.get(te.touches[i].identifier);
          if (p && Math.hypot(te.touches[i].clientX - p[0], te.touches[i].clientY - p[1]) > 14) {
            stopTwo();
            break;
          }
        }
    },
    opts,
  );
  const lift = (e: Event) => {
    if (!s || told.has(e)) return;
    told.add(e);
    const te = e as TouchEvent;
    s.fingers = te.touches.length;
    doing('touch');
    if (!seq) return;
    const tch = touchOf(te.changedTouches, seq.ident);
    if (tch) move(tch.clientX, tch.clientY);
    if (te.touches.length < 2) stopTwo();
    if (te.touches.length === 0) finish(e.type === 'touchcancel');
  };
  listen(document, 'touchend', lift, opts);
  listen(document, 'touchcancel', lift, opts);
  /*
   * v1.41.1: a touch's end goes to the element it began on; taken off the page meanwhile (the dim of a sheet that closed
   * under the finger), its end never reaches the page — the gesture was told at the next touch, seconds long. The target
   * is listened to itself for the touch's end (passive, until it ends).
   */
  const watchTarget = (target: EventTarget | null) => {
    unwatch?.();
    unwatch = null;
    if (!(target instanceof Node)) return;
    const h = (e: Event) => {
      if (s) lift(e);
    };
    target.addEventListener('touchend', h, opts);
    target.addEventListener('touchcancel', h, opts);
    unwatch = () => {
      target.removeEventListener('touchend', h, opts);
      target.removeEventListener('touchcancel', h, opts);
    };
  };

  // A computer: the mouse's drags (a phone's pointers are told by the touch events above).
  listen(
    document,
    'pointerdown',
    (e) => {
      const pe = e as PointerEvent;
      if (pe.pointerType !== 'mouse' || pe.button !== 0 || seq) return;
      begin(pe.clientX, pe.clientY, -1, pe.target, true);
    },
    opts,
  );
  listen(
    document,
    'pointermove',
    (e) => {
      const pe = e as PointerEvent;
      if (pe.pointerType !== 'mouse' || !seq?.mouse || !(pe.buttons & 1)) return;
      move(pe.clientX, pe.clientY);
    },
    opts,
  );
  const up = (e: Event) => {
    const pe = e as PointerEvent;
    if (pe.pointerType !== 'mouse' || !seq?.mouse) return;
    move(pe.clientX, pe.clientY);
    finish(e.type === 'pointercancel');
  };
  listen(document, 'pointerup', up, opts);
  listen(document, 'pointercancel', up, opts);
}

/** At «Стоп»: a way still going is dropped. */
export function resetTouch(): void {
  seq = null;
  unwatch?.();
  unwatch = null;
  pendingDown = null;
  lastTouch = null;
}
