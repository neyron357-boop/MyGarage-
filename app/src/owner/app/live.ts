import { useSyncExternalStore } from 'react';
import type { FeedHead, FeedInvoice, FeedOp } from '../types';
import type { OwnerLang } from '../words';
import { buryKey, holdKey, installed, keyIn, takeKey } from './link';
import { motion } from './motion';
import { answer, forgetFiles, NoAnswer, type Me } from './net';

/*
 * The money on this phone (v1.109): what came last time is shown at once — with no internet too — and the garage's server is asked while
 * the app is on the screen: a question that waits there until something changes (25 s), then the next. Only the months that changed
 * come. What came since he looked last is `fresh`.
 */

export interface Live {
  key?: string;
  /** Nothing shown yet: the kept money is being read, the first is on its way. */
  state: 'opening' | 'ready' | 'no-link' | 'unknown' | 'off';
  head?: FeedHead;
  ops: Record<string, FeedOp[]>;
  /** The invoices by month (v1.112). */
  inv: Record<string, FeedInvoice[]>;
  /** The server answered, and answers now; not — since when (ms). */
  online: boolean;
  lostAt?: number;
  /** When the money was last the garage's own (ms). */
  asOf?: number;
  me?: Me;
  push?: string;
  /** Operations that came since the last time he looked. */
  fresh: ReadonlySet<string>;
  lang: OwnerLang;
}

const LANG = 'mg-owner.lang';
const langKept = (): OwnerLang => {
  try {
    return localStorage.getItem(LANG) === 'ru' ? 'ru' : 'en';
  } catch {
    return 'en';
  }
};

let state: Live = { state: 'opening', ops: {}, inv: {}, online: false, fresh: new Set(), lang: langKept() };
const listeners = new Set<() => void>();
const set = (next: Partial<Live>) => {
  state = { ...state, ...next };
  for (const fn of listeners) fn();
};
export const live = () => state;
const listen = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
export function useLive<T>(pick: (s: Live) => T): T {
  return useSyncExternalStore(listen, () => pick(state));
}

/* ---------------- Kept on the phone ---------------- */

interface Kept {
  key: string;
  ver: string;
  head: FeedHead;
  ops: Record<string, FeedOp[]>;
  inv?: Record<string, FeedInvoice[]>;
  at: number;
  me?: Me;
  push?: string;
}
let ver = '';
const open = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('mg-owner', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kept');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
async function kept<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await open();
    try {
      return await new Promise<T>((ok, no) => {
        const r = run(db.transaction('kept', mode).objectStore('kept'));
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return undefined;
  }
}
let saving: ReturnType<typeof setTimeout> | undefined;
/** Written down a moment later, and at once when he leaves. */
function save(now = false) {
  clearTimeout(saving);
  const write = () => {
    if (state.key && state.head) void kept('readwrite', (s) => s.put({ key: state.key, ver, head: state.head, ops: state.ops, inv: state.inv, at: state.asOf ?? Date.now(), me: state.me, push: state.push } as Kept, 'feed'));
  };
  if (now) write();
  else saving = setTimeout(write, 400);
}
async function forget() {
  ver = '';
  await Promise.all([kept('readwrite', (s) => s.delete('feed')), forgetFiles()]);
}

/* ---------------- Asking the garage ---------------- */

let running: AbortController | undefined;
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((ok) => {
    const t = setTimeout(end, ms);
    function end() {
      clearTimeout(t);
      signal.removeEventListener('abort', end);
      removeEventListener('online', end);
      ok();
    }
    signal.addEventListener('abort', end);
    addEventListener('online', end);
  });

async function run() {
  if (running || !state.key) return;
  const ctl = (running = new AbortController());
  const { signal } = ctl;
  let fails = 0;
  // The first question of a look does not wait: whether the garage is there is known at once.
  let first = true;
  while (!signal.aborted) {
    try {
      const asked: string = state.key ?? '';
      const have = Object.fromEntries((state.head?.months ?? []).filter((m) => state.ops[m.m]).map((m) => [m.m, m.h]));
      const inv = Object.fromEntries((state.head?.inv ?? []).filter((m) => state.inv[m.m]).map((m) => [m.m, m.h]));
      const r = await answer(asked, { do: 'feed', ver: ver || undefined, have, inv, wait: first ? 0 : 1, on: 1, app: installed(), lang: state.lang }, { ms: first ? 15_000 : 40_000, signal });
      // (every screen is drawn anew by it: not while one of them moves)
      await motion.still();
      if (signal.aborted || state.key !== asked) break;
      fails = 0;
      first = false;
      if (r.head && r.ops) take(r.head, r.ops, r.inv, r.ver, r.me, r.push);
      else set({ state: 'ready', online: true, lostAt: undefined, asOf: Date.now(), ...(r.me && (r.me.on !== state.me?.on || r.me.mode !== state.me?.mode) ? { me: r.me } : {}) });
      save();
    } catch (e) {
      if (signal.aborted) break;
      if (e instanceof NoAnswer && e.why !== 'net') {
        await forget();
        set({ state: e.why, head: undefined, ops: {}, inv: {}, online: false, fresh: new Set() });
        break;
      }
      fails++;
      first = true;
      set({ online: false, lostAt: state.lostAt ?? Date.now() });
      await pause([1000, 2000, 5000, 10_000][Math.min(fails - 1, 3)], signal);
    }
  }
  if (running === ctl) running = undefined;
}

function take(head: FeedHead, came: Record<string, FeedOp[]>, invoices: Record<string, FeedInvoice[]> | undefined, v: string, me?: Me, push?: string) {
  const ops: Record<string, FeedOp[]> = {};
  const fresh = new Set(state.fresh);
  const had = new Set(state.head ? Object.values(state.ops).flatMap((l) => l.map((o) => o.k)) : []);
  for (const m of head.months) {
    ops[m.m] = came[m.m] ?? state.ops[m.m] ?? [];
    if (state.head && came[m.m]) for (const o of came[m.m]) if (!had.has(o.k)) fresh.add(o.k);
  }
  const inv = Object.fromEntries((head.inv ?? []).map((m) => [m.m, invoices?.[m.m] ?? state.inv[m.m] ?? []]));
  ver = v;
  set({ state: 'ready', head, ops, inv, online: true, lostAt: undefined, asOf: Date.now(), fresh, ...(me ? { me } : {}), ...(push ? { push } : {}) });
}

const stop = () => {
  running?.abort();
  running = undefined;
};

export async function start() {
  // Another link opened in this very page: only the end of the address is new, and the browser does not load it again by itself.
  addEventListener('hashchange', () => {
    const k = keyIn(location.hash || '-');
    if (k && k !== state.key) location.reload();
  });
  const key = takeKey();
  if (!key) return set({ state: 'no-link' });
  const k = (await kept('readonly', (s) => s.get('feed') as IDBRequest<Kept | undefined>)) as Kept | undefined;
  if (k && k.key === key) {
    // (kept by the app of before v1.112: asked for whole, the invoices with it — the same `ver` would say «nothing new»)
    ver = k.inv ? k.ver : '';
    set({ key, state: 'ready', head: k.head, ops: k.ops, inv: k.inv ?? {}, asOf: k.at, me: k.me, push: k.push });
  } else {
    if (k) await forget();
    set({ key });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') return void run();
    stop();
    save(true);
    // Looked at: when he is back, only what came since is new — and until the garage answers, the money is of when it was.
    set({ fresh: new Set(), online: false });
  });
  addEventListener('pagehide', () => save(true));
  if (document.visibilityState === 'visible') void run();
}

/** The link pasted by hand. */
export async function pasteKey(key: string) {
  stop();
  await forget();
  buryKey(state.key, key);
  holdKey(key);
  set({ key, state: 'opening', head: undefined, ops: {}, inv: {}, me: undefined, fresh: new Set() });
  void run();
}

export function setLang(lang: OwnerLang) {
  try {
    localStorage.setItem(LANG, lang);
  } catch {
    // for this time
  }
  document.documentElement.lang = lang;
  set({ lang });
  // The notifications speak it too.
  if (state.key) void answer(state.key, { do: 'set', lang }).catch(() => undefined);
}
export const setMe = (me: Me | undefined) => set({ me });
