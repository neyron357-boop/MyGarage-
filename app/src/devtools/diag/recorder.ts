import { db } from '../../db/db';
import { isRemote, LOCAL_TABLES } from '../../db/syncHooks';
import { cleanFile } from './clean';
import { buildInfo, envInfo } from './env';
import { controlOf, DIALOG_SELECTOR, dialogOf, fieldKind, fieldOf, screenName, screenOf, screenTab, sheetName, zoneOf } from './names';
import {
  ABOUT,
  DIAG_FORMAT,
  DIAG_V,
  LAYOUT_GAP_MS,
  MAX_EVENTS,
  MAX_MS,
  SCROLL_END_MS,
  SCROLL_GAP_MS,
  SHOWN_WITHIN_MS,
  type Box,
  type DiagEvent,
  type DiagFile,
  type EventName,
  type Value,
} from './schema';
import { forgetRecording, keepRecording, keptRecording } from './store';

/*
 * The recorder. Nothing here runs until «Начать запись»: every listener, the observer and the database hooks are put
 * on at the start and all taken off at «Стоп» (or at the limits). While it runs it only notes what happens — it never
 * changes the page, writes the database or draws anything (no floating panel); geometry is read at moments (a panel,
 * a focus, a settled viewport, a confirmation), at most once per LAYOUT_GAP_MS, never every frame.
 */

type Trans = { parent?: Trans; on: (ev: 'complete' | 'abort' | 'error', fn: () => void) => void };

interface Write {
  op: string;
  start: number;
  tables: Set<string>;
  n: number;
  done: boolean;
}

interface Session {
  t0: number;
  events: DiagEvent[];
  env: DiagFile['env'];
  build: DiagFile['build'];
  off: (() => void)[];
  timers: Set<number>;
  frames: Set<number>;
  ids: Record<'c' | 'f' | 'p' | 'l' | 'w', WeakMap<object, string>>;
  next: Record<'c' | 'f' | 'p' | 'l' | 'w', number>;
  downs: WeakMap<Element, number>;
  writes: WeakMap<object, Write>;
  dialogs: Set<Element>;
  topScreen: Element | null;
  topName: string | null;
  /** The top screen's own tab (its address's `tab`), as noted last. */
  topTab: string | null;
  /** Fingers down now: where, when, on what (for `tap.up`). */
  pointers: Map<number, { t: number; x: number; y: number; id: string | null; ctl: string }>;
  scrolls: WeakMap<Element | Document, { at: number; top: number; timer: number }>;
  lastSaveEnd: { t: number; op: string } | null;
  lastClick: number | null;
  shown: { qa: number; lines: number; toasts: number };
  viewport: string;
  vvSrc: Set<string>;
  vvFrame: number;
  domFrame: number;
  layoutAt: number;
  layoutWait: number;
  layoutWhy: string;
  lastLayout: string;
  later: Map<string, number>;
}

let s: Session | null = null;
/** A finished recording not kept by the device (full storage): the file is still made from it until the app closes. */
let unkept: DiagFile | null = null;

export type RecState = { recording: false } | { recording: true; startedAt: string; events: number };
const subs = new Set<() => void>();
const tell = () => subs.forEach((fn) => fn());
export function subscribe(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
export function recState(): RecState {
  return s ? { recording: true, startedAt: s.env.startedAt, events: s.events.length } : { recording: false };
}

const now = () => performance.now();
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Diagnostics never take the app down: a failing handler is quiet. */
function safe<A extends unknown[]>(fn: (...a: A) => void): (...a: A) => void {
  return (...a: A) => {
    try {
      fn(...a);
    } catch (e) {
      if (import.meta.env.DEV) console.warn('diag:', e);
    }
  };
}

function push(e: EventName, fields: Record<string, Value> = {}): DiagEvent | null {
  if (!s) return null;
  const ev = { t: r1(now() - s.t0), e, ...fields } as DiagEvent;
  s.events.push(ev);
  if (s.events.length >= MAX_EVENTS) queueMicrotask(() => stopRecording('eventLimit'));
  return ev;
}

function idOf(kind: keyof Session['ids'], o: object): string {
  const map = s!.ids[kind];
  let id = map.get(o);
  if (!id) {
    id = `${kind}${++s!.next[kind]}`;
    map.set(o, id);
  }
  return id;
}

function timer(fn: () => void, ms: number): number {
  const id = window.setTimeout(() => {
    s?.timers.delete(id);
    fn();
  }, ms);
  s?.timers.add(id);
  return id;
}
function frame(fn: () => void): number {
  const id = requestAnimationFrame(() => {
    s?.frames.delete(id);
    fn();
  });
  s?.frames.add(id);
  return id;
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

function topScreenEl(): Element | null {
  return document.querySelector('.screen[data-role="top"]');
}

function takeLayout(why: string) {
  if (!s) return;
  const t = now();
  if (t - s.layoutAt < LAYOUT_GAP_MS) {
    // Asked again too soon: one reading at the end of the gap, for the latest reason.
    s.layoutWhy = why;
    if (!s.layoutWait) s.layoutWait = timer(() => {
      if (!s) return;
      s.layoutWait = 0;
      takeLayout(s.layoutWhy);
    }, LAYOUT_GAP_MS - (t - s.layoutAt));
    return;
  }
  s.layoutAt = t;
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
  if (key === s.lastLayout && why !== 'start') return;
  s.lastLayout = key;
  push('layout', { why, ...fields });
}

/** After the change is laid out and painted (two frames). */
function layoutSoon(why: string) {
  frame(() => frame(() => takeLayout(why)));
}
/** Once things settle (a sheet's animation, the keyboard): the reading is moved on by every new ask of the same kind. */
function layoutLater(why: string, ms: number) {
  if (!s) return;
  const was = s.later.get(why);
  if (was) {
    window.clearTimeout(was);
    s.timers.delete(was);
  }
  s.later.set(
    why,
    timer(() => {
      s?.later.delete(why);
      takeLayout(why);
    }, ms),
  );
}

/* ---------------- the viewport ---------------- */

function readViewport() {
  if (!s) return;
  s.vvFrame = 0;
  const vv = window.visualViewport;
  const ih = window.innerHeight;
  const fields: Record<string, Value> = {
    src: s.vvSrc.size ? [...s.vvSrc] : ['start'],
    vw: vv ? r1(vv.width) : null,
    vh: vv ? r1(vv.height) : null,
    vTop: vv ? r1(vv.offsetTop) : null,
    vLeft: vv ? r1(vv.offsetLeft) : null,
    pageTop: vv ? r1(vv.pageTop) : null,
    scale: vv ? Math.round(vv.scale * 1000) / 1000 : null,
    iw: window.innerWidth,
    ih,
    ch: document.documentElement.clientHeight,
    gap: vv ? r1(ih - (vv.offsetTop + vv.height)) : null,
    cover: vv ? r1(document.documentElement.clientHeight - vv.height) : null,
    appKb: document.documentElement.classList.contains('kb'),
  };
  s.vvSrc.clear();
  const { src: _src, ...values } = fields;
  const key = JSON.stringify(values);
  if (key === s.viewport) return;
  s.viewport = key;
  push('viewport', fields);
  layoutLater('viewport', 160);
}

/* ---------------- what the page shows ---------------- */

function checkDom() {
  if (!s) return;
  s.domFrame = 0;
  // Sheets and dialogs that came and went.
  const ds = new Set(outerDialogs());
  for (const d of ds)
    if (!s.dialogs.has(d)) {
      push('panel.open', { kind: 'sheet', name: sheetName(d), id: idOf('p', d) });
      layoutSoon('panel');
      layoutLater('panelSettled', 520);
    }
  for (const d of s.dialogs)
    if (!ds.has(d)) {
      push('panel.close', { kind: 'sheet', name: sheetName(d), id: idOf('p', d) });
      layoutSoon('panel');
    }
  s.dialogs = ds;
  // The screen in front.
  const top = topScreenEl();
  if (top) {
    if (top !== s.topScreen) {
      const again = s.ids.p.has(top);
      const scroller = top.querySelector('.screen-scroll');
      s.topScreen = top;
      s.topName = screenOf(top);
      s.topTab = screenTab(location.hash);
      push('panel.open', { kind: 'screen', name: s.topName, id: idOf('p', top), again, top: scroller ? Math.round(scroller.scrollTop) : null, tab: s.topTab });
      layoutSoon('panel');
      layoutLater('panelSettled', 520);
    } else {
      // The same screen, another of its own tabs (a swipe to the job's «История»): its list starts elsewhere.
      const tab = screenTab(location.hash);
      if (tab !== s.topTab) {
        s.topTab = tab;
        const scroller = top.querySelector('.screen-scroll');
        push('panel.tab', { screen: s.topName, id: idOf('p', top), tab, top: scroller ? Math.round(scroller.scrollTop) : null });
      }
    }
  } else {
    // A PC: no stack of screens — the window's address names the screen (only its pattern is noted).
    const name = screenName(location.hash.replace(/^#/, '') || '/');
    if (name !== s.topName) {
      s.topName = name;
      push('panel.open', { kind: 'screen', name, id: null, again: false, top: Math.round(document.scrollingElement?.scrollTop ?? 0) });
    }
  }
  // What a save shows: a chip in «Добавить позицию», a new line on the job, a toast.
  const counts = {
    qa: document.querySelectorAll('.qa-added-name').length,
    lines: top ? top.querySelectorAll('.job-lines .list-row').length : document.querySelectorAll('.job-lines .list-row').length,
    toasts: document.querySelectorAll('.mantine-Notification-root').length,
  };
  const t = now();
  const recent = s.lastSaveEnd && t - s.lastSaveEnd.t <= SHOWN_WITHIN_MS ? s.lastSaveEnd : null;
  if (recent) {
    const what: [keyof typeof counts, string][] = [
      ['qa', 'addedChip'],
      ['lines', 'jobLine'],
      ['toasts', 'toast'],
    ];
    for (const [k, name] of what)
      if (counts[k] > s.shown[k]) {
        push('save.shown', { what: name, n: counts[k], op: recent.op, sinceSave: r1(t - recent.t), sinceTap: s.lastClick !== null ? r1(t - s.lastClick) : null });
        layoutSoon('shown');
      }
  }
  s.shown = counts;
}

/* ---------------- saves: the local database's writes ---------------- */

function noteWrite(table: string, trans: unknown) {
  if (!s || !trans || isRemote(trans)) return;
  let root = trans as Trans;
  while (root.parent) root = root.parent;
  let w = s.writes.get(root);
  if (!w) {
    const t = now();
    w = { op: idOf('w', root), start: t, tables: new Set(), n: 0, done: false };
    s.writes.set(root, w);
    push('save.start', { op: w.op, table });
    const write = w;
    const end = (result: 'success' | 'error') =>
      safe(() => {
        if (!s || write.done) return;
        write.done = true;
        const at = now();
        push('save.end', { op: write.op, result, ms: r1(at - write.start), tables: [...write.tables], n: write.n });
        if (result === 'success') s.lastSaveEnd = { t: at, op: write.op };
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

/* ---------------- start, stop ---------------- */

function listen(target: EventTarget, type: string, fn: (e: Event) => void, opts: AddEventListenerOptions) {
  const h = safe(fn);
  target.addEventListener(type, h, opts);
  s!.off.push(() => target.removeEventListener(type, h, opts));
}

function onScroll(e: Event) {
  if (!s) return;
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
  const st = s.scrolls.get(el) ?? { at: -Infinity, top: Number.NaN, timer: 0 };
  s.scrolls.set(el, st);
  const note = (y: number) => {
    if (!s || Math.round(y) === Math.round(st.top)) return;
    st.top = y;
    st.at = now();
    const where: Record<string, Value> =
      kind === 'screen' ? { screen: screenOf(el as Element) } : kind === 'sheet' ? { sheet: idOf('p', dialogOf(el as Element)!) } : {};
    push('scroll', { id: el === document ? null : idOf('l', el), kind, ...where, top: Math.round(y) });
  };
  if (t - st.at >= SCROLL_GAP_MS) note(top);
  if (st.timer) {
    window.clearTimeout(st.timer);
    s.timers.delete(st.timer);
  }
  st.timer = timer(() => {
    st.timer = 0;
    const y = el === document ? (document.scrollingElement?.scrollTop ?? window.scrollY) : (el as Element).scrollTop;
    note(y);
  }, SCROLL_END_MS);
}

export function startRecording(): void {
  if (s) return;
  unkept = null;
  forgetRecording();
  s = {
    t0: now(),
    events: [],
    env: envInfo(),
    build: buildInfo(),
    off: [],
    timers: new Set(),
    frames: new Set(),
    ids: { c: new WeakMap(), f: new WeakMap(), p: new WeakMap(), l: new WeakMap(), w: new WeakMap() },
    next: { c: 0, f: 0, p: 0, l: 0, w: 0 },
    downs: new WeakMap(),
    writes: new WeakMap(),
    dialogs: new Set(),
    topScreen: null,
    topName: null,
    topTab: null,
    pointers: new Map(),
    scrolls: new WeakMap(),
    lastSaveEnd: null,
    lastClick: null,
    shown: { qa: 0, lines: 0, toasts: 0 },
    viewport: '',
    vvSrc: new Set(),
    vvFrame: 0,
    domFrame: 0,
    layoutAt: -Infinity,
    layoutWait: 0,
    layoutWhy: 'start',
    lastLayout: '',
    later: new Map(),
  };
  const session = s;
  push('rec.start', { screen: screenOf(topScreenEl()) });

  const capture = { capture: true, passive: true };
  listen(document, 'pointerdown', (e) => {
    if (!s) return;
    const pe = e as PointerEvent;
    const c = controlOf(pe.target);
    const f = c ? null : fieldOf(pe.target);
    const at = c?.el ?? (pe.target instanceof Element ? pe.target : null);
    const ptr = pe.pointerType === 'touch' || pe.pointerType === 'mouse' || pe.pointerType === 'pen' ? pe.pointerType : 'other';
    const id = c ? idOf('c', c.el) : f ? idOf('f', f) : null;
    const ctl = c?.name ?? (f ? 'field' : 'none');
    push('tap.down', { id, ctl, zone: at ? zoneOf(at) : 'other', ptr });
    if (c) s.downs.set(c.el, now());
    if (pe.isPrimary) s.pointers.set(pe.pointerId, { t: now(), x: pe.clientX, y: pe.clientY, id, ctl });
  }, capture);
  // The finger lifted (v1.40.3): how long it stayed and how far it went — a tap that did nothing, told from a swipe.
  const lifted = (e: Event) => {
    if (!s) return;
    const pe = e as PointerEvent;
    const d = s.pointers.get(pe.pointerId);
    if (!d) return;
    s.pointers.delete(pe.pointerId);
    push('tap.up', { id: d.id, ctl: d.ctl, held: r1(now() - d.t), moved: Math.round(Math.hypot(pe.clientX - d.x, pe.clientY - d.y)), cancel: e.type === 'pointercancel' });
  };
  listen(document, 'pointerup', lifted, capture);
  listen(document, 'pointercancel', lifted, capture);
  listen(document, 'click', (e) => {
    if (!s || !e.isTrusted) return;
    // The iPhone's haptic switch gets a click of its own after the label over a button: the button's is the tap.
    if (e.target instanceof Element && e.target.id === 'mg-haptic') return;
    const c = controlOf(e.target);
    if (!c) return;
    const t = now();
    const down = s.downs.get(c.el);
    s.downs.delete(c.el);
    const ev = push('tap.click', { id: idOf('c', c.el), ctl: c.name, zone: zoneOf(c.el), fromDown: down !== undefined ? r1(t - down) : null, nextFrame: null });
    s.lastClick = t;
    frame(() => {
      if (ev) ev.nextFrame = r1(now() - t);
    });
  }, capture);
  // The keyboard's return key in a field (how a part is added from the keyboard): that it was pressed, never what was typed.
  listen(document, 'keydown', (e) => {
    if (!s) return;
    const k = e as KeyboardEvent;
    if (k.key !== 'Enter' || k.isComposing || k.repeat) return;
    const f = fieldOf(k.target);
    if (!f) return;
    const t = now();
    const ev = push('tap.click', { id: null, ctl: 'keyEnter', field: idOf('f', f), zone: zoneOf(f), fromDown: null, nextFrame: null });
    s.lastClick = t;
    frame(() => {
      if (ev) ev.nextFrame = r1(now() - t);
    });
  }, capture);
  listen(document, 'focusin', (e) => {
    if (!s) return;
    const f = fieldOf(e.target);
    if (!f) return;
    const d = dialogOf(f);
    push('field.focus', { id: idOf('f', f), ...fieldKind(f), zone: zoneOf(f), sheet: d ? idOf('p', d) : null });
    layoutSoon('focus');
    layoutLater('focusSettled', 480);
  }, capture);
  listen(document, 'focusout', (e) => {
    if (!s) return;
    const f = fieldOf(e.target);
    if (!f) return;
    const rel = (e as FocusEvent).relatedTarget;
    const to = fieldOf(rel) ? 'field' : controlOf(rel) ? 'control' : 'none';
    push('field.blur', { id: idOf('f', f), to });
    layoutSoon('blur');
    layoutLater('blurSettled', 480);
  }, capture);
  listen(document, 'scroll', onScroll, capture);
  const vvAsk = (src: string) => () => {
    if (!s) return;
    s.vvSrc.add(src);
    if (!s.vvFrame) s.vvFrame = frame(readViewport);
  };
  const vv = window.visualViewport;
  if (vv) {
    listen(vv, 'resize', vvAsk('vv.resize'), { passive: true });
    listen(vv, 'scroll', vvAsk('vv.scroll'), { passive: true });
  }
  listen(window, 'resize', vvAsk('win.resize'), { passive: true });
  listen(document, 'visibilitychange', () => {
    if (!s) return;
    if (document.visibilityState === 'hidden') {
      push('rec.hidden');
      // The app may be closed in the background: what was recorded so far is kept («прервана» if it never comes back).
      keepRecording(fileOf(s, 'recording', null));
    } else push('rec.visible');
  }, { passive: true });

  const mo = new MutationObserver(() => {
    if (s && !s.domFrame) s.domFrame = frame(checkDom);
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-role'] });
  s.off.push(() => mo.disconnect());
  s.off.push(...hookTables());
  timer(() => stopRecording('timeLimit'), MAX_MS);

  readViewport();
  checkDom();
  takeLayout('start');
  if (session === s) tell();
}

function fileOf(x: Session, state: DiagFile['state'], stop: DiagFile['stop']): DiagFile {
  const counts: Record<string, number> = {};
  for (const ev of x.events) counts[ev.e] = (counts[ev.e] ?? 0) + 1;
  const file: DiagFile = {
    format: DIAG_FORMAT,
    v: DIAG_V,
    about: ABOUT,
    build: x.build,
    env: x.env,
    limits: { maxMs: MAX_MS, maxEvents: MAX_EVENTS },
    state,
    stop,
    dropped: 0,
    counts,
    events: x.events,
  };
  return cleanFile(file, new Set(db.tables.map((t) => t.name)));
}

export function stopRecording(reason: 'manual' | 'timeLimit' | 'eventLimit' = 'manual'): void {
  const x = s;
  if (!x) return;
  push('rec.stop', { reason });
  const stopAt = x.events[x.events.length - 1]?.t ?? 0;
  s = null;
  for (const off of x.off) safe(off)();
  for (const id of x.timers) window.clearTimeout(id);
  for (const id of x.frames) cancelAnimationFrame(id);
  const file = fileOf(x, 'stopped', { reason, t: stopAt });
  unkept = keepRecording(file) ? null : file;
  tell();
}

/** The finished recording (an app closed mid-recording leaves one «interrupted»). */
export function lastRecording(): DiagFile | null {
  if (s) return null;
  if (unkept) return unkept;
  const f = keptRecording();
  if (!f) return null;
  if (f.state === 'recording') return { ...f, state: 'interrupted', stop: { reason: 'interrupted', t: f.events[f.events.length - 1]?.t ?? 0 } };
  return f;
}

export function deleteRecording(): DiagFile | null {
  const was = lastRecording();
  unkept = null;
  forgetRecording();
  tell();
  return was;
}

/** «Отменить» of a deletion: the same recording back. */
export function restoreRecording(f: DiagFile): void {
  if (s) return;
  unkept = keepRecording(f) ? null : f;
  tell();
}
