import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { dubaiDate } from '../domain/dates';
import { PHONE_QUERY } from './hooks';
import { virtualHistoryOn } from './virtualHistory';

/**
 * The app opens where it was left (v1.21, the owner: «если свернул приложение, но не закрыл — при открытии сразу с того
 * же места»).
 *
 * An iPhone keeps a web app from the Home Screen in memory only as long as it likes: a while in the background and it is
 * unloaded, and the next open starts it again — at its first address (the board), or reloading the address it had with
 * the screens under it, their scroll and what a screen held gone. The app cannot make iOS keep it longer; it keeps its
 * place itself. The screens of the stack (address and history key), each one's scroll and a few things a screen held
 * (`useKeptState`: the board's tab and search) are written on the device as they change and when the app is put away.
 * Started again the same working day, it rebuilds the history the router reads — before the router is made (main.tsx) —
 * the phone's stack (ui/stack.tsx) starts with those screens, and their scroll comes back once their content is there.
 * A computer (an iPad on its side, the app on Windows) gets its window's screen back (its other tabs keep themselves:
 * ui/deskTabs.ts).
 *
 * Only the installed app: a browser tab keeps its own history and reloads it itself. `mygarage.place.on` in localStorage
 * — '1' on anywhere (tests), '0' off. A launch at another address (a notification tapped) opens that address, as before.
 */

export interface PlaceStep {
  pathname: string;
  search: string;
  hash: string;
  /** The router's key of this place in the history (the stack knows its screens by it). */
  key: string;
  /** How far the screen was scrolled (px). */
  scroll?: number;
}

export interface Place {
  v: 1;
  /** When it was written — the app last seen (ms). */
  at: number;
  /** Which layout wrote it: the phone's stack keeps every screen, a computer's window only its own. */
  shell: 'phone' | 'desk';
  steps: PlaceStep[];
  /** What the screens held (`useKeptState`). */
  aside?: Record<string, unknown>;
}

const KEY = 'mygarage.place';
const FLAG = 'mygarage.place.on';
/** Screens of the stack kept — the deepest go first. */
const MOST = 12;
/** Past midnight in Dubai the place still comes back this long after it was left. */
const GRACE_MS = 2 * 60 * 60 * 1000;

/**
 * Left the same day in Dubai, or less than two hours ago: the place comes back. A new working day starts on the board
 * (the night between: iOS has long unloaded the app, and the morning's work starts from «Сегодня»).
 */
export function placeFresh(at: number, now: number): boolean {
  if (!Number.isFinite(at) || at <= 0 || at > now + 60_000) return false;
  if (now - at < GRACE_MS) return true;
  return dubaiDate(new Date(at)) === dubaiDate(new Date(now));
}

const isStep = (s: unknown): s is PlaceStep => {
  const x = s as PlaceStep;
  return (
    !!x &&
    typeof x.pathname === 'string' &&
    x.pathname.startsWith('/') &&
    typeof x.search === 'string' &&
    (x.search === '' || x.search.startsWith('?')) &&
    typeof x.hash === 'string' &&
    typeof x.key === 'string' &&
    x.key.length > 0
  );
};

export const pathOf = (s: Pick<PlaceStep, 'pathname' | 'search' | 'hash'>) => `${s.pathname}${s.search}${s.hash}`;

/**
 * The screens to open again: the app opened at its first address (`/`) or at the very screen it was left on (iOS
 * reloading it), the place written the same working day. A phone gets its whole stack back; a computer — or a place
 * written by the other layout — only the screen in front.
 */
export function stepsToRestore(saved: unknown, here: string, phone: boolean, now: number): PlaceStep[] | null {
  const p = saved as Place | null;
  if (!p || p.v !== 1 || !Array.isArray(p.steps) || !placeFresh(p.at, now)) return null;
  const steps = p.steps.filter(isStep).slice(-MOST);
  if (!steps.length) return null;
  const top = steps[steps.length - 1];
  if (here !== '/' && here !== pathOf(top)) return null;
  return phone && p.shell === 'phone' ? steps : [top];
}

/* ---------------- On the device ---------------- */

const flag = (): string | null => {
  try {
    return localStorage.getItem(FLAG);
  } catch {
    return null;
  }
};

/** Is the place kept here: the installed app, or turned on for tests. */
export function placeWanted(): boolean {
  if (typeof window === 'undefined') return false;
  const f = flag();
  if (f === '1') return true;
  if (f === '0') return false;
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches;
}

function readSaved(): unknown {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}

/** The steps brought back at the start and what their screens held — until the first step somewhere else. */
let restored: { steps: PlaceStep[]; aside: Record<string, unknown> } | null = null;

const freshKey = () => Math.random().toString(36).slice(2, 10);

/**
 * At the start, before the router is made: the history of the place left (a phone — its screens one after another, the
 * one in front last). Returns whether it did.
 */
export function restorePlace(): boolean {
  if (typeof window === 'undefined' || !placeWanted()) return false;
  // A history of its own already (a browser tab reloaded keeps its pages): that is the place.
  if (!virtualHistoryOn() && window.history.length > 1) return false;
  const here = window.location.hash.replace(/^#/, '') || '/';
  const phone = !!window.matchMedia?.(PHONE_QUERY).matches;
  const saved = readSaved();
  const steps = stepsToRestore(saved, here, phone, Date.now());
  if (!steps) return false;
  const base = window.location.href.split('#')[0];
  // The first screen of a session has no key of its own ("default"): each place in the history gets one now.
  const kept = steps.map((s) => ({ ...s, key: s.key === 'default' ? freshKey() : s.key }));
  kept.forEach((s, i) => {
    const state = { usr: null, key: s.key, idx: i };
    const url = `${base}#${pathOf(s)}`;
    if (i === 0) window.history.replaceState(state, '', url);
    else window.history.pushState(state, '', url);
  });
  const aside = (saved as Place).aside;
  restored = { steps: kept, aside: aside && typeof aside === 'object' ? { ...aside } : {} };
  return true;
}

/** The phone's stack at the start: the screens brought back, when the one in front is the router's first place. */
export function restoredSteps(topKey: string): PlaceStep[] | null {
  const r = restored;
  return r && r.steps.length && r.steps[r.steps.length - 1].key === topKey ? r.steps : null;
}

/** The app went somewhere: what was brought back is no longer offered to screens opened from now on. */
export function forgetRestored(): void {
  restored = null;
}

/* ---------------- Written as it changes ---------------- */

let last: Omit<Place, 'at' | 'aside'> | null = null;
const aside: Record<string, unknown> = {};
let timer = 0;

function write(): void {
  window.clearTimeout(timer);
  timer = 0;
  if (!last) return;
  const place: Place = { ...last, at: Date.now(), aside: Object.keys(aside).length ? { ...aside } : undefined };
  try {
    localStorage.setItem(KEY, JSON.stringify(place));
  } catch {
    // storage full or blocked: the app just starts on the board
  }
}

const later = (ms: number) => {
  if (!timer) timer = window.setTimeout(write, ms);
};

/** The screens now, in front last (the phone's stack, a computer's window). `now`: written at once (the app put away). */
export function notePlace(shell: Place['shell'], steps: PlaceStep[], now = false): void {
  if (!placeWanted()) return;
  last = { v: 1, shell, steps: steps.slice(-MOST).map((s) => ({ pathname: s.pathname, search: s.search, hash: s.hash, key: s.key, scroll: s.scroll && s.scroll > 0 ? Math.round(s.scroll) : undefined })) };
  if (now) write();
  else later(250);
}

/** Write what is waiting now (the app is being put away). */
export function flushPlace(): void {
  if (timer) write();
}

/** What a screen holds, kept with the place (`undefined` — nothing to keep). */
export function keepAside(key: string, value: unknown): void {
  if (value === undefined) {
    if (!(key in aside)) return;
    delete aside[key];
  } else aside[key] = value;
  if (last && placeWanted()) later(400);
}

/** What the screen held when the place was left, if the place came back and the app has not gone anywhere since. */
export function asideOf<T>(key: string): T | undefined {
  return restored?.aside[key] as T | undefined;
}

/**
 * `useState` whose value comes back with the place (the board's tab, its search): kept while the screen is there, let go
 * with it. Not kept: the value it starts with.
 */
export function useKeptState<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, set] = useState<T>(() => {
    const was = asideOf<T>(key);
    return was === undefined ? initial : was;
  });
  useEffect(() => keepAside(key, Object.is(value, initial) ? undefined : value), [key, value, initial]);
  useEffect(() => () => keepAside(key, undefined), [key]);
  return [value, set];
}

/* ---------------- The scroll ---------------- */

/** Screens that place themselves (a chat opens at its newest message): their scroll is not brought back. */
export function scrollsItself(pathname: string, search: string): boolean {
  return /^\/(whatsapp\/chat\/|notes$|snaps$)/.test(pathname) || /[?&]tab=notes(&|$)/.test(search);
}

/**
 * Bring a screen back to where it was scrolled once its content is there: it reads the device first and a long list
 * comes in steps, so it is tried again for up to 3 s — given up as soon as a finger or the wheel takes the screen.
 * `settled` — it ended by itself (there, the time up, the finger); the returned stop (the screen gone) does not call it.
 */
export function bringScroll(el: HTMLElement, y: number, settled?: () => void): () => void {
  let timer = 0;
  let done = false;
  const opts = { passive: true } as const;
  const stop = () => {
    if (done) return false;
    done = true;
    window.clearTimeout(timer);
    el.removeEventListener('touchstart', end);
    el.removeEventListener('wheel', end);
    el.removeEventListener('pointerdown', end);
    return true;
  };
  const end = () => stop() && settled?.();
  el.addEventListener('touchstart', end, opts);
  el.addEventListener('wheel', end, opts);
  el.addEventListener('pointerdown', end, opts);
  const t0 = performance.now();
  // There is held for a moment: a part of the screen still loading may shorten it for a frame and leave it short.
  let there = 0;
  const tick = () => {
    if (done) return;
    const now = performance.now();
    const max = el.scrollHeight - el.clientHeight;
    if (max > 0 && Math.abs(el.scrollTop - Math.min(y, max)) > 1) el.scrollTop = Math.min(y, max);
    if (Math.abs(el.scrollTop - y) > 1) there = 0;
    else if (!there) there = now;
    if ((there && now - there > 700) || now - t0 > 3000) end();
    else timer = window.setTimeout(tick, 60);
  };
  tick();
  return () => void stop();
}
