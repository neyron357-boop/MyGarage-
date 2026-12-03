import { db } from '../../db/db';
import { cameraKept } from '../../ui/camera';
import { isRemote, LOCAL_TABLES } from '../../db/syncHooks';
import { cleanFile } from './clean';
import { doing, doingAt, frame, hasId, idOf, listen, newCore, now, push, r0, r1, s, safe, setCore, setMax, teardown, timer, clearTimer, type Core } from './core';
import { buildInfo, envInfo } from './env';
import { listenErrors, stopErrors } from './errors';
import { frameCount, perfTypes, startFrames, stopFrames } from './frames';
import { insightsOf } from './insights';
import { listenShake } from './marks';
import {
  controlOf,
  DIALOG_SELECTOR,
  dialogOf,
  fieldKind,
  fieldOf,
  isDisabled,
  routeOf,
  screenName,
  screenOf,
  screenTab,
  sheetName,
  sigOf,
  zoneOf,
} from './names';
import { startNet, stopNet } from './net';
import { stopResponse, watchResponse } from './response';
import {
  ABOUT,
  CHECKPOINT_MS,
  DIAG_FORMAT,
  DIAG_V,
  LAYOUT_GAP_MS,
  MAX_EVENTS,
  MAX_MS,
  SCROLL_END_MS,
  SCROLL_GAP_MS,
  SCROLL_JUMP_PX,
  SHOWN_WITHIN_MS,
  type Box,
  type DiagEvent,
  type DiagFile,
  type Value,
} from './schema';
import { beginKept, forgetKept, keepFile, keepPiece, readKept, type Head } from './store';
import { listenTouch, resetTouch } from './touch';
import { listenTyping, stopTyping, typedSaved, unsavedIn } from './typing';
import { keyOfControl, keyOfWords } from './uiKeys';

/*
 * The recorder. Nothing here runs until «Начать запись»: every listener, observer, the frame clock and the database hooks
 * are put on at the start and all taken off at «Стоп» (or at the limits). While it runs it only notes what happens — it
 * never changes the page, writes the garage's database or draws anything (no floating panel); geometry is read at
 * moments (a tap, a panel, a focus, a settled viewport, a confirmation), at most once per LAYOUT_GAP_MS; every frame only
 * its time is noted (frames.ts). The parts: touch.ts (the finger's way, marks), frames.ts (smoothness), typing.ts,
 * response.ts (how soon a tap was answered), net.ts, errors.ts, marks.ts (shake); here — taps, panels, fields, the
 * viewport, layout, scroll, saves, waits and toasts.
 */

type Trans = { parent?: Trans; on: (ev: 'complete' | 'abort' | 'error', fn: () => void) => void };

interface Write {
  op: string;
  start: number;
  tables: Set<string>;
  n: number;
  done: boolean;
}

interface Sheet {
  openedAt: number;
  taps: number;
  typed: number;
  ready: boolean;
}

interface ScrollState {
  at: number;
  top: number;
  timer: number;
  lastY: number;
  lastAt: number;
}

interface Rec {
  head: Head;
  downs: WeakMap<Element, number>;
  writes: WeakMap<object, Write>;
  dialogs: Map<Element, Sheet>;
  topScreen: Element | null;
  topName: string | null;
  topTab: string | null;
  pointers: Map<number, { t: number; x: number; y: number; id: string | null; ctl: string; el: Element | null; box: Box }>;
  scrolls: WeakMap<Element | Document, ScrollState>;
  lastSaveEnd: { t: number; op: string } | null;
  lastClick: { t: number; ev: DiagEvent | null } | null;
  hapticAt: number;
  shown: { qa: number; lines: number; toasts: number };
  waits: Map<Element, { id: string; kind: string; t: number }>;
  toasts: Map<Element, { id: string; t: number }>;
  selecting: boolean;
  viewport: string;
  vvSrc: Set<string>;
  vvFrame: number;
  domFrame: number;
  layoutAt: number;
  layoutWait: number;
  layoutWhy: string;
  lastLayout: string;
  later: Map<string, number>;
  kept: number;
  piece: number;
  /** The keyboard holder's last focus (ui/keyboard.ts): when, and the frame count then (frames.ts). */
  hold: { t: number; frames: number } | null;
  /** Inside a `blur()` the app called (patched while recording): a blur then is the app's doing. */
  appBlur: number;
}

let r: Rec | null = null;
/** The last finished recording, once read from the device (or just stopped). */
let last: DiagFile | null = null;
let loaded = false;

export type RecState = { recording: false } | { recording: true; startedAt: string; events: number };
const subs = new Set<() => void>();
const tell = () => subs.forEach((fn) => fn());
export function subscribe(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
export function recState(): RecState {
  return s && r ? { recording: true, startedAt: r.head.env.startedAt, events: s.events.length } : { recording: false };
}

/* ---------------- geometry, at moments ---------------- */

function box(el: Element | null | undefined): Box {
  if (!el || !el.isConnected || el.getClientRects().length === 0) return null;
  const b = el.getBoundingClientRect();
  if (b.width === 0 && b.height === 0) return null;
  return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
}

function outerDialogs(): Element[] {
  return Array.from(document.querySelectorAll(DIALOG_SELECTOR)).filter((d) => !d.parentElement?.closest(DIALOG_SELECTOR));
}
const outerDialogOf = (el: Element | null): Element | null => {
  let d = el ? dialogOf(el) : null;
  while (d?.parentElement?.closest(DIALOG_SELECTOR)) d = d.parentElement.closest(DIALOG_SELECTOR);
  return d;
};

function topScreenEl(): Element | null {
  return document.querySelector('.screen[data-role="top"]');
}

function takeLayout(why: string) {
  if (!s || !r) return;
  const t = now();
  if (t - r.layoutAt < LAYOUT_GAP_MS) {
    // Asked again too soon: one reading at the end of the gap, for the latest reason.
    r.layoutWhy = why;
    if (!r.layoutWait)
      r.layoutWait = timer(() => {
        if (!r) return;
        r.layoutWait = 0;
        takeLayout(r.layoutWhy);
      }, LAYOUT_GAP_MS - (t - r.layoutAt));
    return;
  }
  r.layoutAt = t;
  const ds = outerDialogs();
  const sheet = ds[ds.length - 1] ?? null;
  const screenEl = topScreenEl();
  const active = fieldOf(document.activeElement);
  const vv = window.visualViewport;
  const fields: Record<string, Value> = {
    sheet: box(sheet),
    sheetHead: box(sheet?.querySelector('.mantine-Modal-header, .mantine-Drawer-header')),
    sheetBar: box(sheet?.querySelector('.qa-kinds, .sheet-footer')),
    field: box(active),
    nav: box(screenEl?.querySelector('.nav-bar') ?? document.querySelector('.desk-bar, .nav-bar')),
    bottom: box(screenEl?.querySelector('.sticky-bar')),
    tabBar: box(document.querySelector('.tab-bar')),
    plus: box(document.querySelector('.tab-plus')),
    vvTop: vv ? r1(vv.offsetTop) : null,
    vvH: vv ? r1(vv.height) : null,
    ih: window.innerHeight,
  };
  const key = JSON.stringify(fields);
  // The same as the last reading: nothing moved — not noted again (but the start always is).
  if (key === r.lastLayout && why !== 'start' && why !== 'mark') return;
  r.lastLayout = key;
  push('layout', { why, ...fields });
}

/** After the change is laid out and painted (two frames). */
function layoutSoon(why: string) {
  frame(() => frame(() => takeLayout(why)));
}
/** Once things settle (a sheet's animation, the keyboard): the reading is moved on by every new ask of the same kind. */
function layoutLater(why: string, ms: number) {
  if (!r) return;
  const was = r.later.get(why);
  if (was) clearTimer(was);
  r.later.set(
    why,
    timer(() => {
      r?.later.delete(why);
      takeLayout(why);
    }, ms),
  );
}

/* ---------------- the viewport ---------------- */

function readViewport() {
  if (!s || !r) return;
  r.vvFrame = 0;
  const vv = window.visualViewport;
  const ih = window.innerHeight;
  const ch = document.documentElement.clientHeight;
  const cover = vv ? r1(ch - vv.height) : null;
  const fields: Record<string, Value> = {
    src: r.vvSrc.size ? [...r.vvSrc] : ['start'],
    vw: vv ? r1(vv.width) : null,
    vh: vv ? r1(vv.height) : null,
    vTop: vv ? r1(vv.offsetTop) : null,
    vLeft: vv ? r1(vv.offsetLeft) : null,
    pageTop: vv ? r1(vv.pageTop) : null,
    scale: vv ? Math.round(vv.scale * 1000) / 1000 : null,
    iw: window.innerWidth,
    ih,
    ch,
    gap: vv ? r1(ih - (vv.offsetTop + vv.height)) : null,
    cover,
    appKb: document.documentElement.classList.contains('kb'),
  };
  r.vvSrc.clear();
  const { src: _src, ...values } = fields;
  const key = JSON.stringify(values);
  if (key === r.viewport) return;
  r.viewport = key;
  if (cover !== null && cover !== s.cover) doing('keyboard');
  s.cover = cover ?? 0;
  push('viewport', fields);
  layoutLater('viewport', 160);
}

/* ---------------- what the page shows ---------------- */

function closeHow(d: Element): string {
  if (!s) return 'app';
  const t = now();
  const down = s.lastDown;
  const g = s.lastGesture;
  // Flung away first: a tap that came after it on the dim of the sheet already going did not close it (v1.41.1 — the
  // owner's recording of 03/12 said «backdrop» for two sheets swiped away).
  if (g && t - g.t < 1500 && g.dialog === d && g.dir === 'down' && (!down || down.t < g.t || (down.ctl === 'backdrop' && down.t - g.t < 1500))) return 'swipe';
  if (down && t - down.t < 900) {
    if (down.ctl === 'sheetClose') return 'x';
    if (down.ctl === 'backdrop') return 'backdrop';
    if (down.ctl === 'back') return 'back';
    if (down.ctl === 'keyEnter') return 'enter';
    if (down.ctl === 'keyEscape') return 'escape';
    if (down.dialog === d) return 'action';
  }
  if (g && t - g.t < 900 && g.dialog === d && g.dir === 'down') return 'swipe';
  return 'app';
}

function noteScreenReady(top: Element, id: string, at: number): void {
  const anims = typeof (top as HTMLElement).getAnimations === 'function' ? (top as HTMLElement).getAnimations().filter((a) => a.playState === 'running') : [];
  if (!anims.length) return;
  void Promise.all(anims.map((a) => a.finished.catch(() => undefined))).then(
    safe(() => {
      if (s) push('panel.ready', { kind: 'screen', id, ms: r1(now() - at) });
    }),
  );
}

function checkWaits(): void {
  if (!r) return;
  const seen = new Set<Element>();
  document.querySelectorAll('.mantine-Loader-root, .skeleton-page').forEach((el) => {
    if (el.getClientRects().length === 0) return;
    seen.add(el);
    if (!r!.waits.has(el)) {
      const kind = el.matches('.skeleton-page') ? 'skeleton' : el.closest('button') ? 'busyButton' : 'loader';
      const id = idOf('o', el);
      r!.waits.set(el, { id, kind, t: now() });
      push('wait.start', { id, kind, zone: zoneOf(el), screen: screenOf(el) });
    }
  });
  for (const [el, x] of r.waits)
    if (!seen.has(el)) {
      r.waits.delete(el);
      push('wait.end', { id: x.id, kind: x.kind, ms: r0(now() - x.t) });
    }
}

function checkToasts(): void {
  if (!r) return;
  const seen = new Set<Element>();
  document.querySelectorAll('.mantine-Notification-root').forEach((el) => {
    seen.add(el);
    if (!r!.toasts.has(el)) {
      const id = idOf('o', el);
      r!.toasts.set(el, { id, t: now() });
      const action = Array.from(el.querySelectorAll('button')).some((b) => !b.matches('.mantine-Notification-closeButton, .mantine-CloseButton-root'));
      push('toast.show', { id, action, box: box(el) });
    }
  });
  for (const [el, x] of r.toasts)
    if (!seen.has(el)) {
      r.toasts.delete(el);
      push('toast.hide', { id: x.id, ms: r0(now() - x.t) });
    }
}

function checkDom() {
  if (!s || !r) return;
  r.domFrame = 0;
  const t = now();
  // Sheets and dialogs that came and went.
  const ds = new Set(outerDialogs());
  for (const d of ds)
    if (!r.dialogs.has(d)) {
      r.dialogs.set(d, { openedAt: t, taps: 0, typed: 0, ready: false });
      push('panel.open', { kind: 'sheet', name: sheetName(d), id: idOf('p', d), key: keyOfWords(d.querySelector('.mantine-Modal-title, .mantine-Drawer-title')?.textContent) });
      doing('panel');
      layoutSoon('panel');
      layoutLater('panelSettled', 520);
    }
  for (const [d, x] of r.dialogs)
    if (!ds.has(d)) {
      r.dialogs.delete(d);
      const un = unsavedIn(d);
      push('panel.close', { kind: 'sheet', name: sheetName(d), id: idOf('p', d), ms: r0(t - x.openedAt), taps: x.taps, typed: x.typed, unsaved: un.n, left: un.left, how: closeHow(d) });
      doing('panel');
      layoutSoon('panel');
    }
  // The screen in front.
  const top = topScreenEl();
  if (top) {
    if (top !== r.topScreen) {
      const again = hasId('p', top);
      const scroller = top.querySelector('.screen-scroll');
      r.topScreen = top;
      r.topName = screenOf(top);
      r.topTab = screenTab(location.hash);
      s.screen = r.topName;
      const id = idOf('p', top);
      push('panel.open', { kind: 'screen', name: r.topName, id, again, top: scroller ? Math.round(scroller.scrollTop) : null, tab: r.topTab });
      doing('panel');
      noteScreenReady(top, id, t);
      layoutSoon('panel');
      layoutLater('panelSettled', 520);
    } else {
      // The same screen, another of its own tabs (a swipe to the job's «История»): its list starts elsewhere.
      const tab = screenTab(location.hash);
      if (tab !== r.topTab) {
        r.topTab = tab;
        const scroller = top.querySelector('.screen-scroll');
        push('panel.tab', { screen: r.topName, id: idOf('p', top), tab, top: scroller ? Math.round(scroller.scrollTop) : null });
      }
    }
  } else {
    // A PC: no stack of screens — the window's address names the screen (only its pattern is noted).
    const name = screenName(location.hash.replace(/^#/, '') || '/');
    if (name !== r.topName) {
      r.topName = name;
      s.screen = name;
      push('panel.open', { kind: 'screen', name, id: null, again: false, top: Math.round(document.scrollingElement?.scrollTop ?? 0) });
      doing('panel');
    }
  }
  checkWaits();
  checkToasts();
  // What a save shows: a chip in «Добавить позицию», a new line on the job, a toast.
  const counts = {
    qa: document.querySelectorAll('.qa-added-name').length,
    lines: top ? top.querySelectorAll('.job-lines .list-row').length : document.querySelectorAll('.job-lines .list-row').length,
    toasts: document.querySelectorAll('.mantine-Notification-root').length,
  };
  const recent = r.lastSaveEnd && t - r.lastSaveEnd.t <= SHOWN_WITHIN_MS ? r.lastSaveEnd : null;
  if (recent) {
    const what: [keyof typeof counts, string][] = [
      ['qa', 'addedChip'],
      ['lines', 'jobLine'],
      ['toasts', 'toast'],
    ];
    for (const [k, name] of what)
      if (counts[k] > r.shown[k]) {
        push('save.shown', { what: name, n: counts[k], op: recent.op, sinceSave: r1(t - recent.t), sinceTap: r.lastClick ? r1(t - r.lastClick.t) : null });
        layoutSoon('shown');
      }
  }
  r.shown = counts;
}

/* ---------------- saves: the local database's writes ---------------- */

function noteWrite(table: string, trans: unknown) {
  if (!s || !r || !trans || isRemote(trans)) return;
  let root = trans as Trans;
  while (root.parent) root = root.parent;
  let w = r.writes.get(root);
  if (!w) {
    const t = now();
    w = { op: idOf('w', root), start: t, tables: new Set(), n: 0, done: false };
    r.writes.set(root, w);
    push('save.start', { op: w.op, table });
    doing('save');
    typedSaved();
    const write = w;
    const end = (result: 'success' | 'error') =>
      safe(() => {
        if (!s || !r || write.done) return;
        write.done = true;
        const at = now();
        push('save.end', { op: write.op, result, ms: r1(at - write.start), tables: [...write.tables], n: write.n });
        doing('save');
        if (result === 'success') r.lastSaveEnd = { t: at, op: write.op };
      });
    root.on('complete', end('success'));
    root.on('abort', end('error'));
    root.on('error', end('error'));
  }
  w.tables.add(table);
  w.n++;
}

function hookTables(): (() => void)[] {
  const off: (() => void)[] = [];
  for (const table of db.tables) {
    // Only tables the app already watches the same way (its sync hooks): a hook of ours changes nothing in how Dexie writes.
    if (LOCAL_TABLES.has(table.name)) continue;
    const name = table.name;
    const creating = function (_k: unknown, _o: unknown, trans: unknown) {
      safe(noteWrite)(name, trans);
    };
    const updating = function (_m: unknown, _k: unknown, _o: unknown, trans: unknown) {
      safe(noteWrite)(name, trans);
    };
    const deleting = function (_k: unknown, _o: unknown, trans: unknown) {
      safe(noteWrite)(name, trans);
    };
    table.hook('creating', creating);
    table.hook('updating', updating);
    table.hook('deleting', deleting);
    off.push(() => {
      table.hook('creating').unsubscribe(creating);
      table.hook('updating').unsubscribe(updating);
      table.hook('deleting').unsubscribe(deleting);
    });
  }
  return off;
}

/* ---------------- scroll ---------------- */

function onScroll(e: Event) {
  if (!s || !r) return;
  const target = e.target;
  let el: Element | Document;
  let kind: 'screen' | 'sheet' | 'page';
  let top: number;
  if (target === document || target === document.documentElement || target === document.body) {
    el = document;
    kind = 'page';
    top = document.scrollingElement?.scrollTop ?? window.scrollY;
  } else if (target instanceof Element && target.matches('.screen-scroll')) {
    el = target;
    kind = 'screen';
    top = target.scrollTop;
  } else if (target instanceof Element && dialogOf(target)) {
    el = target;
    kind = 'sheet';
    top = target.scrollTop;
  } else return;
  const t = now();
  s.scrolls++;
  doing('scroll');
  let st = r.scrolls.get(el);
  if (!st) {
    st = { at: -Infinity, top: Number.NaN, timer: 0, lastY: top, lastAt: -Infinity };
    r.scrolls.set(el, st);
  }
  const state = st;
  const where: Record<string, Value> =
    kind === 'screen' ? { screen: screenOf(el as Element) } : kind === 'sheet' ? { sheet: idOf('p', outerDialogOf(el as Element) ?? (el as Element)) } : {};
  const id = el === document ? null : idOf('l', el);
  // The list moved at once by itself — no finger, and not the last frames of a fling: the screen jumped.
  if (s.fingers === 0 && t - state.lastAt > 150 && Math.abs(top - state.lastY) >= SCROLL_JUMP_PX && Number.isFinite(state.lastAt))
    push('scroll.jump', { id, kind, ...where, from: Math.round(state.lastY), to: Math.round(top), by: Math.round(top - state.lastY), during: doingAt(t, 600) });
  state.lastY = top;
  state.lastAt = t;
  const note = (y: number) => {
    if (!s || Math.round(y) === Math.round(state.top)) return;
    state.top = y;
    state.at = now();
    push('scroll', { id, kind, ...where, top: Math.round(y) });
  };
  if (t - state.at >= SCROLL_GAP_MS) note(top);
  clearTimer(state.timer);
  state.timer = timer(() => {
    state.timer = 0;
    const y = el === document ? (document.scrollingElement?.scrollTop ?? window.scrollY) : (el as Element).scrollTop;
    note(y);
  }, SCROLL_END_MS);
}

/* ---------------- taps ---------------- */

/** The control nearest to a tap on nothing (8, 16, 24 px around): what the finger nearly hit. */
function nearControl(x: number, y: number): { name: string; dist: number } | null {
  for (const d of [8, 16, 24])
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const el = document.elementFromPoint(x + d * Math.cos(a), y + d * Math.sin(a));
      const c = controlOf(el);
      if (c && c.name !== 'backdrop') return { name: c.name, dist: d };
    }
  return null;
}

function onDown(e: Event) {
  if (!s || !r) return;
  const pe = e as PointerEvent;
  const target = pe.target instanceof Element ? pe.target : null;
  const c = controlOf(target);
  const f = c ? null : fieldOf(target);
  const at = c?.el ?? target;
  const el = c?.el ?? f;
  const ptr = pe.pointerType === 'touch' || pe.pointerType === 'mouse' || pe.pointerType === 'pen' ? pe.pointerType : 'other';
  const id = c ? idOf('c', c.el) : f ? idOf('f', f) : null;
  const ctl = c?.name ?? (f ? 'field' : 'none');
  const x = pe.clientX;
  const y = pe.clientY;
  const b = el ? box(el) : null;
  const edge = b ? Math.round(Math.min(x - b[0], b[0] + b[2] - x, y - b[1], b[1] + b[3] - y)) : null;
  const near = !el && pe.isPrimary ? nearControl(x, y) : null;
  const size = Math.max(pe.width || 0, pe.height || 0);
  push('tap.down', {
    id,
    ctl,
    zone: at ? zoneOf(at) : 'other',
    ptr,
    x: Math.round(x),
    y: Math.round(y),
    w: b ? b[2] : null,
    h: b ? b[3] : null,
    edge,
    sig: el ? sigOf(el) : null,
    key: c ? keyOfControl(c.el) : null,
    to: c ? routeOf(c.el) : null,
    disabled: c ? isDisabled(c.el) : false,
    ro: f ? fieldKind(f).readOnly : null,
    near: near?.name ?? null,
    nearDist: near?.dist ?? null,
    size: size > 1 ? Math.round(size) : null,
  });
  const t = now();
  const dialog = outerDialogOf(at);
  s.lastDown = { t, ctl, id, dialog };
  if (dialog) {
    const x2 = r.dialogs.get(dialog);
    if (x2) x2.taps++;
  }
  if (c) r.downs.set(c.el, t);
  if (pe.isPrimary) r.pointers.set(pe.pointerId, { t, x, y, id, ctl, el, box: b });
}

// The finger lifted (v1.40.3): how long it stayed, how far it went, and (v2) whether what it pressed moved under it.
function onUp(e: Event) {
  if (!s || !r) return;
  const pe = e as PointerEvent;
  const d = r.pointers.get(pe.pointerId);
  if (!d) return;
  r.pointers.delete(pe.pointerId);
  const cancel = e.type === 'pointercancel';
  const moved = Math.round(Math.hypot(pe.clientX - d.x, pe.clientY - d.y));
  let shift: number | null = null;
  let gone = false;
  if (d.el && d.box && !cancel) {
    const nb = box(d.el);
    if (!nb) gone = true;
    // v1.41.1: its middle — a pressed control shrinks (0.95–0.98) around it, its edges move by up to 18 px, it does not.
    else shift = Math.round(Math.hypot(nb[0] + nb[2] / 2 - (d.box[0] + d.box[2] / 2), nb[1] + nb[3] / 2 - (d.box[1] + d.box[3] / 2)));
  }
  const t = now();
  const ev = push('tap.up', { id: d.id, ctl: d.ctl, held: r1(t - d.t), moved, cancel, shift, gone });
  // A tap on nothing: did anything happen after it? (a control's tap is watched from its click)
  if (ev && d.ctl === 'none' && !cancel && moved < 10) watchResponse(ev, t);
}

function onClick(e: Event) {
  if (!s || !r || !e.isTrusted) return;
  const t = now();
  // The iPhone's haptic switch gets a click of its own after the label over a button: the button's is the tap — the
  // switch only says the phone ticked.
  if (e.target instanceof Element && e.target.id === 'mg-haptic') {
    r.hapticAt = t;
    if (r.lastClick?.ev && t - r.lastClick.t < 150) r.lastClick.ev.haptic = true;
    return;
  }
  const c = controlOf(e.target);
  if (!c) return;
  const down = r.downs.get(c.el);
  r.downs.delete(c.el);
  const ev = push('tap.click', {
    id: idOf('c', c.el),
    ctl: c.name,
    zone: zoneOf(c.el),
    fromDown: down !== undefined ? r1(t - down) : null,
    nextFrame: null,
    haptic: t - r.hapticAt < 150,
    sig: sigOf(c.el),
    to: routeOf(c.el),
  });
  r.lastClick = { t, ev };
  frame(() => {
    if (ev) ev.nextFrame = r1(now() - t);
  });
  if (ev) watchResponse(ev, t);
}

// The keyboard's return key in a field (how a part is added from the keyboard) and Escape: that they were pressed, never
// what was typed.
function onKey(e: Event) {
  if (!s || !r) return;
  const k = e as KeyboardEvent;
  if (k.isComposing || k.repeat) return;
  if (k.key === 'Escape') {
    const t = now();
    const el = document.activeElement instanceof Element ? document.activeElement : null;
    s.lastDown = { t, ctl: 'keyEscape', id: null, dialog: outerDialogOf(el) };
    push('tap.click', { id: null, ctl: 'keyEscape', zone: el ? zoneOf(el) : 'other', fromDown: null, nextFrame: null });
    return;
  }
  if (k.key !== 'Enter') return;
  const f = fieldOf(k.target);
  if (!f) return;
  const t = now();
  const ev = push('tap.click', { id: null, ctl: 'keyEnter', field: idOf('f', f), zone: zoneOf(f), fromDown: null, nextFrame: null });
  s.lastDown = { t, ctl: 'keyEnter', id: null, dialog: outerDialogOf(f) };
  r.lastClick = { t, ev };
  frame(() => {
    if (ev) ev.nextFrame = r1(now() - t);
  });
  if (ev) watchResponse(ev, t);
}

/* ---------------- keeping it on the device while it runs ---------------- */

function checkpoint(): void {
  if (!s || !r) return;
  const from = r.kept;
  const to = s.events.length;
  if (to <= from) return;
  r.kept = to;
  void keepPiece(r.piece++, s.events.slice(from, to));
}

/* ---------------- start, stop ---------------- */

export type ShakeState = 'on' | 'denied' | 'off' | 'unsupported';

export function startRecording(opts: { shake?: ShakeState } = {}): void {
  if (s) return;
  last = null;
  loaded = true;
  const shake = opts.shake ?? 'off';
  const env = { ...envInfo(), perf: perfTypes(), shake };
  if (!(env.perf ?? []).includes('event')) env.unsupported.push('eventTiming');
  if (!(env.perf ?? []).includes('long-animation-frame')) env.unsupported.push('longAnimationFrame');
  if (!(env.perf ?? []).includes('layout-shift')) env.unsupported.push('layoutShift');
  if (typeof TouchEvent === 'undefined') env.unsupported.push('touchEvents');
  if (shake !== 'on') env.unsupported.push('deviceMotion');
  const head: Head = { format: DIAG_FORMAT, v: DIAG_V, about: ABOUT, build: buildInfo(), env, limits: { maxMs: MAX_MS, maxEvents: MAX_EVENTS }, state: 'recording' };
  const core: Core = newCore(() => stopRecording('eventLimit'));
  setMax(MAX_EVENTS);
  setCore(core);
  r = {
    head,
    downs: new WeakMap(),
    writes: new WeakMap(),
    dialogs: new Map(),
    topScreen: null,
    topName: null,
    topTab: null,
    pointers: new Map(),
    scrolls: new WeakMap(),
    lastSaveEnd: null,
    lastClick: null,
    hapticAt: -Infinity,
    shown: { qa: 0, lines: 0, toasts: 0 },
    waits: new Map(),
    toasts: new Map(),
    selecting: false,
    viewport: '',
    vvSrc: new Set(),
    vvFrame: 0,
    domFrame: 0,
    layoutAt: -Infinity,
    layoutWait: 0,
    layoutWhy: 'start',
    lastLayout: '',
    later: new Map(),
    kept: 0,
    piece: 0,
    hold: null,
    appBlur: 0,
  };
  void beginKept(head);
  push('rec.start', { screen: screenOf(topScreenEl()), shake });

  const capture = { capture: true, passive: true };
  listen(document, 'pointerdown', onDown, capture);
  listen(document, 'pointerup', onUp, capture);
  listen(document, 'pointercancel', onUp, capture);
  listen(document, 'click', onClick, capture);
  listen(document, 'keydown', onKey, capture);
  listen(
    document,
    'focusin',
    (e) => {
      if (!s) return;
      const f = fieldOf(e.target);
      if (!f) return;
      const d = dialogOf(f);
      const kind = fieldKind(f);
      const t = now();
      // v1.41.1: a field that takes the focus from the keyboard holder — how long after it, and how many frames were drawn
      // between (WebKit tells the keyboard of a focus at the end of a frame: the field after the holder's frame, or in it).
      const hold = kind.type !== 'holder' && r?.hold && t - r.hold.t <= 1500 ? r.hold : null;
      if (kind.type === 'holder' && r) r.hold = { t, frames: frameCount() };
      const click = r?.lastClick && t - r.lastClick.t <= 2000 ? r.lastClick.t : null;
      push('field.focus', {
        id: idOf('f', f),
        ...kind,
        zone: zoneOf(f),
        sheet: d ? idOf('p', outerDialogOf(f) ?? d) : null,
        afterTap: click !== null ? r0(t - click) : null,
        afterHold: hold ? r0(t - hold.t) : null,
        framesAfterHold: hold ? frameCount() - hold.frames : null,
        // the app's camera still taken (closed a moment ago, kept — ui/camera.ts): the keyboard came, or not, with it
        cam: cameraKept(),
      });
      layoutSoon('focus');
      layoutLater('focusSettled', 480);
    },
    capture,
  );
  listen(
    document,
    'focusout',
    (e) => {
      if (!s) return;
      const f = fieldOf(e.target);
      if (!f) return;
      const rel = (e as FocusEvent).relatedTarget;
      const to = fieldOf(rel) ? 'field' : controlOf(rel) ? 'control' : 'none';
      // v1.41.1: who took it — the app (its blur()), the field gone or hidden, or from outside the page (the keyboard's own
      // «Готово» or ⌄, the phone): a blur no finger and no code made is the person's, not the app losing their typing.
      const ev = push('field.blur', { id: idOf('f', f), to, by: r && r.appBlur > 0 ? 'app' : null });
      if (ev && !ev.by)
        timer(() => {
          const gone = !f.isConnected || !(f.offsetWidth || f.offsetHeight || f.getClientRects().length);
          ev.by = gone ? 'gone' : to === 'none' ? 'outside' : 'moved';
        }, 0);
      layoutSoon('blur');
      layoutLater('blurSettled', 480);
    },
    capture,
  );
  listen(document, 'scroll', onScroll, capture);
  // The app's own blur() (v1.41.1): only counted while it runs — while recording; put back as it was at «Стоп».
  const ownBlur = HTMLElement.prototype.blur;
  const counted = function blur(this: HTMLElement) {
    if (r) r.appBlur++;
    try {
      ownBlur.call(this);
    } finally {
      if (r) r.appBlur = Math.max(0, r.appBlur - 1);
    }
  };
  HTMLElement.prototype.blur = counted;
  s!.off.push(() => {
    if (HTMLElement.prototype.blur === counted) HTMLElement.prototype.blur = ownBlur;
  });
  // A sheet's own animation ended: it is ready under the finger.
  listen(
    document,
    'transitionend',
    (e) => {
      if (!r || !(e.target instanceof Element) || !e.target.matches('.mantine-Modal-content, .mantine-Drawer-content')) return;
      const x = r.dialogs.get(e.target);
      if (!x || x.ready) return;
      x.ready = true;
      push('panel.ready', { kind: 'sheet', id: idOf('p', e.target), ms: r1(now() - x.openedAt) });
    },
    capture,
  );
  // Text selected outside a field — what a long press on words does by mistake.
  listen(
    document,
    'selectionchange',
    () => {
      if (!r) return;
      const sel = document.getSelection();
      const on = !!sel && !sel.isCollapsed && sel.rangeCount > 0 && !fieldOf(document.activeElement);
      if (on && !r.selecting) {
        const node = sel!.anchorNode;
        const el = node instanceof Element ? node : node?.parentElement ?? null;
        push('select', { zone: el ? zoneOf(el) : 'other', screen: screenOf(el) });
      }
      r.selecting = on;
    },
    { passive: true },
  );
  listen(
    document,
    'contextmenu',
    (e) => {
      const el = e.target instanceof Element ? e.target : null;
      push('menu', { zone: el ? zoneOf(el) : 'other', ctl: controlOf(el)?.name ?? (fieldOf(el) ? 'field' : 'none') });
    },
    capture,
  );
  const vvAsk = (src: string) => () => {
    if (!r) return;
    r.vvSrc.add(src);
    if (!r.vvFrame) r.vvFrame = frame(readViewport);
  };
  const vv = window.visualViewport;
  if (vv) {
    listen(vv, 'resize', vvAsk('vv.resize'), { passive: true });
    listen(vv, 'scroll', vvAsk('vv.scroll'), { passive: true });
  }
  listen(window, 'resize', vvAsk('win.resize'), { passive: true });
  const orient = () => push('rec.orientation', { o: screen.orientation?.type ?? (matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape') });
  if (screen.orientation) listen(screen.orientation, 'change', orient, { passive: true });
  else listen(window, 'orientationchange', orient, { passive: true });
  listen(
    document,
    'visibilitychange',
    () => {
      if (!s) return;
      if (document.visibilityState === 'hidden') {
        push('rec.hidden');
        // The app may be closed in the background: what was recorded so far is put on the device («прервана»).
        checkpoint();
      } else push('rec.visible');
    },
    { passive: true },
  );

  const mo = new MutationObserver(() => {
    if (r && !r.domFrame) r.domFrame = frame(checkDom);
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-role'] });
  core.off.push(() => mo.disconnect());
  core.off.push(...hookTables());

  listenTouch();
  listenTyping((field) => {
    const d = outerDialogOf(field);
    const x = d ? r?.dialogs.get(d) : null;
    if (x) x.typed++;
  });
  listenErrors();
  startNet();
  startFrames();
  if (shake === 'on') listenShake();

  timer(() => stopRecording('timeLimit'), MAX_MS);
  const keep = () => {
    checkpoint();
    timer(keep, CHECKPOINT_MS);
  };
  timer(keep, CHECKPOINT_MS);

  readViewport();
  checkDom();
  takeLayout('start');
  tell();
}

function fileOf(head: Head, events: DiagEvent[], state: DiagFile['state'], stop: DiagFile['stop']): DiagFile {
  const counts: Record<string, number> = {};
  for (const ev of events) counts[ev.e] = (counts[ev.e] ?? 0) + 1;
  const file: DiagFile = {
    ...head,
    state,
    stop,
    dropped: 0,
    counts,
    insights: insightsOf(events, head.env),
    events,
  };
  return cleanFile(file, new Set(db.tables.map((t) => t.name)));
}

export function stopRecording(reason: 'manual' | 'timeLimit' | 'eventLimit' = 'manual'): void {
  const x = s;
  const rx = r;
  if (!x || !rx) return;
  // What is still open is told first: the field being typed in, the last late frames, the requests, the console.
  safe(stopTyping)();
  safe(stopResponse)();
  safe(stopFrames)();
  safe(stopNet)();
  safe(stopErrors)();
  push('rec.stop', { reason, selfMs: r0(x.selfMs) });
  const stopAt = x.events[x.events.length - 1]?.t ?? 0;
  setCore(null);
  r = null;
  resetTouch();
  teardown(x);
  const file = fileOf(rx.head, x.events, 'stopped', { reason, t: stopAt });
  last = file;
  loaded = true;
  void keepFile(file);
  tell();
}

/** The finished recording, as known now (read it first with `loadLastRecording`). */
export function lastRecording(): DiagFile | null {
  return s ? null : last;
}

/** Reads the device's recording once (an app closed mid-recording leaves one «interrupted», made into a file here). */
export async function loadLastRecording(): Promise<DiagFile | null> {
  if (s) return null;
  if (loaded) return last;
  const got = await readKept();
  if (s || loaded) return last;
  loaded = true;
  if (!got) last = null;
  else if ('file' in got) last = cleanFile(got.file, new Set(db.tables.map((t) => t.name)));
  else last = fileOf(got.head, got.events, 'interrupted', { reason: 'interrupted', t: got.events[got.events.length - 1]?.t ?? 0 });
  tell();
  return last;
}

export function deleteRecording(): DiagFile | null {
  const was = lastRecording();
  last = null;
  loaded = true;
  void forgetKept();
  tell();
  return was;
}

/** «Отменить» of a deletion: the same recording back. */
export function restoreRecording(f: DiagFile): void {
  if (s) return;
  last = f;
  loaded = true;
  void keepFile(f);
  tell();
}
