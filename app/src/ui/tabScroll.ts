import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Each tab of a phone screen keeps its own scroll (v1.20.3, design audit 01/12, Р1): a tab swiped to used to open at the
 * scroll of the one before it — «Касса» or «Долги» half under the bar, their own head and total out of sight, and a gap of
 * nothing under them. A tab seen before comes back where it was left; a tab seen for the first time opens at its top.
 * The phone's screen scrolls itself (`.screen-scroll` of the screen on top); on a PC the tabs sit at the top of the window
 * and nothing is done.
 */
export function useTabScroll(tab: string, on = true): void {
  const kept = useRef(new Map<string, number>());
  const shown = useRef(tab);
  const scroller = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!on) return;
    const el = document.querySelector<HTMLElement>('.screen[data-role="top"] .screen-scroll');
    scroller.current = el;
    if (!el) return;
    const keep = () => kept.current.set(shown.current, el.scrollTop);
    el.addEventListener('scroll', keep, { passive: true });
    return () => el.removeEventListener('scroll', keep);
  }, [on]);
  // Before the new tab is painted: it is never seen at the old tab's place first.
  useLayoutEffect(() => {
    if (shown.current === tab) return;
    shown.current = tab;
    const el = scroller.current;
    if (!on || !el || !el.isConnected) return;
    el.scrollTop = kept.current.get(tab) ?? 0;
  }, [tab, on]);
}
