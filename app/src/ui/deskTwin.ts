import { useContext, useEffect, useSyncExternalStore } from 'react';
import { DeskPaneContext } from './desk';
import { DeskTabContext, deskTabs, MAIN_TAB } from './deskTabs';

/*
 * The PC's second screen (v0.80.3, the owner: «при открытии новой вкладки — не обязательно новый заказ: новая вкладка всего
 * приложения, чтобы можно было поискать что-то, быстро посмотреть… всё, что захочу»): the window in two, the right half a
 * whole app of its own — its screens, its history — open while the left one goes where it likes. On this computer (not
 * the garage's data): open or not, and where the half last was, come back after a reload.
 *
 * v1.43 (the owner: «так же как и вкладки, при нажатии правой кнопки мыши можно было открыть второй экран, разделив экран
 * для мультиработы»): every tab splits its own window — a right click's «Открыть рядом» puts that screen in the other half
 * (`openBeside`): the right one opened if it is not, the screen beside changed if it is; from the right half — into the left.
 */

const KEY = 'mygarage.deskTwin';
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Open halves, by tab: where each starts (fixed while it is open — the half keeps its own history). */
let starts: Record<string, string> = read();
/** Where each open half is now (kept for the next start; the open half does not draw again for it). */
const now: Record<string, string> = { ...starts };

function read(): Record<string, string> {
  try {
    const v = localStorage.getItem(KEY);
    if (!v) return {};
    // Before v1.43: one half, beside the window's own tab — its address as it was.
    if (v.startsWith('/')) return { [MAIN_TAB]: v };
    const raw = JSON.parse(v) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [tab, path] of Object.entries(raw ?? {})) if (typeof path === 'string' && path.startsWith('/')) out[tab] = path;
    return out;
  } catch {
    return {};
  }
}
function keep() {
  try {
    if (Object.keys(now).length) localStorage.setItem(KEY, JSON.stringify(now));
    else localStorage.removeItem(KEY);
  } catch {
    // private mode: for this window only
  }
}

/** Open the tab's second screen (at `path`; the board by default); open already — nothing changes. */
export function openTwin(tab: string, path = '/') {
  if (starts[tab]) return;
  starts = { ...starts, [tab]: path };
  now[tab] = path;
  keep();
  emit();
}
export function closeTwin(tab: string) {
  if (!starts[tab]) return;
  const rest = { ...starts };
  delete rest[tab];
  starts = rest;
  delete now[tab];
  keep();
  emit();
}
/** Where the tab's half is now: kept for the next start. */
export function keepTwinPath(tab: string, path: string) {
  if (!starts[tab]) return;
  now[tab] = path;
  keep();
}
/** Where the tab's half is now; null — closed. */
export const twinNow = (tab: string): string | null => (starts[tab] ? (now[tab] ?? starts[tab]) : null);

/**
 * The window's own tab closed (it takes the next one's screen — deskTabs `closeTab`): the next one's second screen goes with
 * it, the window's own closes.
 */
export function handTwin(from: string, to: string) {
  const path = twinNow(from);
  const next = { ...starts };
  delete next[to];
  delete next[from];
  delete now[to];
  delete now[from];
  if (path) {
    next[to] = path;
    now[to] = path;
  }
  starts = next;
  keep();
  emit();
}
/** Tabs that are no longer open: their halves are forgotten (the kept list does not grow). */
export function forgetTwins(open: string[]) {
  const gone = Object.keys(starts).filter((tab) => !open.includes(tab));
  if (!gone.length) return;
  const next = { ...starts };
  for (const tab of gone) {
    delete next[tab];
    delete now[tab];
  }
  starts = next;
  keep();
  emit();
}

/** The tab's second screen: where it starts — null while it is closed. */
export function useTwin(tab: string): string | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => starts[tab] ?? null,
  );
}

/* ---------- The line between the halves (v1.43, the owner's note #39: «линия, которую можно двигать, меняя ширину») ---------- */

const AT_KEY = 'mygarage.deskTwin.at';
/** Narrower than this a half is no help (a job's lines, a list's names): the line stops there. */
export const HALF_MIN = 360;
const atSubs = new Set<() => void>();
/** Where the line stands: the left half's share of the window, the same for every split on this computer. */
let at = readAt();
function readAt(): number {
  try {
    const v = Number(localStorage.getItem(AT_KEY));
    return v > 0 && v < 1 ? v : 0.5;
  } catch {
    return 0.5;
  }
}
/** A share the line may stand at in a window this wide: each half at least `HALF_MIN` (a narrow window — the middle). */
export function clampTwinAt(r: number, width: number): number {
  if (!Number.isFinite(r)) return 0.5;
  if (!(width > 2 * HALF_MIN)) return 0.5;
  const min = HALF_MIN / width;
  return Math.min(1 - min, Math.max(min, r));
}
export function setTwinAt(r: number) {
  const next = Math.round(Math.min(0.95, Math.max(0.05, r)) * 1000) / 1000;
  if (next === at) return;
  at = next;
  try {
    if (at === 0.5) localStorage.removeItem(AT_KEY);
    else localStorage.setItem(AT_KEY, String(at));
  } catch {
    // for this window only
  }
  atSubs.forEach((f) => f());
}
export function useTwinAt(): number {
  return useSyncExternalStore(
    (f) => {
      atSubs.add(f);
      return () => atSubs.delete(f);
    },
    () => at,
  );
}

/* ---------- Each half goes where it is told (a right click's «Открыть рядом» in the other half) ---------- */

/** A half's key: the tab's own screen — the tab's id; its second screen — `<tab>:side`. */
export const halfKey = (tab: string, side: boolean) => (side ? `${tab}:side` : tab);
const halves = new Map<string, (to: string) => void>();

/** A half says how to go somewhere in it; the returned function takes that back. */
export function setHalfGo(key: string, go: (to: string) => void): () => void {
  halves.set(key, go);
  return () => {
    if (halves.get(key) === go) halves.delete(key);
  };
}
/** A half's router says how to go somewhere in it (while it is on the page). */
export function useHalfGo(key: string, go: (to: string) => void) {
  useEffect(() => setHalfGo(key, go), [key, go]);
}

/** Where a control is: its tab, and whether in the tab's second screen. */
export interface Where {
  tab: string;
  side: boolean;
}
export function whereIs(el: Element | null): Where {
  const tab = el?.closest<HTMLElement>('.desk-tab[data-tab]')?.dataset.tab ?? deskTabs().active;
  return { tab, side: !!el?.closest('.desk-twin-pane[data-pane="side"]') };
}

/**
 * «Открыть рядом»: the screen at `to` in the other half of its tab's window. From the tab's own screen — on the right (the
 * second screen opened at it, or the second screen goes there); from the second screen — on the left.
 */
export function openBeside(to: string, at: Where) {
  if (at.side) {
    halves.get(halfKey(at.tab, false))?.(to);
    return;
  }
  const go = starts[at.tab] ? halves.get(halfKey(at.tab, true)) : undefined;
  if (go) go(to);
  else openTwin(at.tab, to);
}

/** A screen's own menu (a job's card, a table's row): «Открыть рядом» from where the screen is. */
export function useOpenBeside(): (to: string) => void {
  const tab = useContext(DeskTabContext);
  const side = !!useContext(DeskPaneContext)?.side;
  return (to: string) => openBeside(to, { tab, side });
}
