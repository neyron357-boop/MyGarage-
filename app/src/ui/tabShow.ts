/*
 * Where a phone's row of tabs scrolls to show its open tab whole (v1.164.1): clear of the fades at the row's ends (calm.css К8 — 24 px at the
 * right, the same at the left once it is scrolled). Two signs beside a job's groups (v1.158) left the row little room: the open group stood
 * with its «⌄» under the fade. Pure; used by ScrollTabs (components.tsx).
 */

/** How wide the row fades at an end. */
export const TAB_FADE = 24;

export interface TabRow {
  /** Where the row is now, how much of it is seen, how long it is. */
  scroll: number;
  view: number;
  length: number;
}

/** The scroll that shows the tab (its place counted from the start of the row) — undefined: it is seen whole already, or nothing moves. */
export function tabShow(tab: { left: number; width: number }, row: TabRow): number | undefined {
  const last = Math.max(0, row.length - row.view);
  // (the start of the row does not fade — ui/fadeRows.ts)
  const from = row.scroll + (row.scroll > 4 ? TAB_FADE : 0);
  if (tab.left >= from && tab.left + tab.width <= row.scroll + row.view - TAB_FADE) return undefined;
  // Room for both fades — clear of the left one, the next tab in sight; less — in the middle; wider than the row — from its start.
  const gap = Math.max(0, Math.min(TAB_FADE, (row.view - tab.width) / 2));
  const to = Math.min(last, Math.max(0, tab.left - gap));
  return Math.abs(to - row.scroll) < 1 ? undefined : to;
}
