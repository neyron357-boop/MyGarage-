import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { haptic } from './haptics';

/*
 * Tabs of a row put in another order by hand (v1.108, the owner's note №111: «нажатие и удерживание на вкладки можно менять местами
 * перетаскивать»). A finger holds a tab — it lifts and follows, the others make way, the row's white pill goes with the chosen one;
 * let go — it settles, then `onMove` gets the new order. A mouse simply pulls the tab aside. Everything under the finger is written into
 * the tabs' style (transforms), not React state; the tabs stay where they were left until the row comes back in the new order.
 * A tab is a direct child of the row with `data-tab`.
 */

const HOLD = 320;
const STILL = 8;
const SETTLE = 200;
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

interface Drag {
  tabs: HTMLElement[];
  ids: string[];
  lefts: number[];
  widths: number[];
  gap: number;
  from: number;
  to: number;
  x0: number;
  pill: HTMLElement | null;
  /** The chosen tab's place in the row (the pill is under it). */
  on: number;
  /** It was led aside (held and let go in its place — a slow tap: the tab opens). */
  led: boolean;
}

export function useTabMove(row: RefObject<HTMLElement>, key: string, onMove?: (ids: string[]) => void) {
  const move = useRef(onMove);
  move.current = onMove;
  const pending = useRef<{ clear: () => void; timer: number } | null>(null);
  const enabled = !!onMove;
  // Back in the new order: the tabs stand there now, their offsets go.
  useLayoutEffect(() => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    window.clearTimeout(p.timer);
    p.clear();
  }, [key]);

  useEffect(() => {
    const root = row.current;
    if (!root || !enabled) return undefined;
    let drag: Drag | null = null;
    let timer = 0;
    let start: { x: number; y: number; tab: HTMLElement; mouse: boolean } | null = null;

    const tabOf = (t: EventTarget | null) => {
      const el = (t as Element | null)?.closest?.<HTMLElement>('[data-tab]') ?? null;
      return el && el.parentElement === root ? el : null;
    };
    const lift = (tab: HTMLElement, x: number) => {
      const tabs = [...root.querySelectorAll<HTMLElement>(':scope > [data-tab]')];
      if (tabs.length < 2) return;
      const lefts = tabs.map((t) => t.offsetLeft);
      const widths = tabs.map((t) => t.offsetWidth);
      drag = {
        tabs,
        ids: tabs.map((t) => t.dataset.tab!),
        lefts,
        widths,
        gap: Math.max(0, lefts[1] - lefts[0] - widths[0]),
        from: tabs.indexOf(tab),
        to: tabs.indexOf(tab),
        x0: x,
        pill: root.querySelector<HTMLElement>(':scope > .scroll-tabs-pill'),
        on: tabs.findIndex((t) => t.dataset.active === 'true'),
        led: false,
      };
      root.setAttribute('data-moving', '');
      tab.classList.add('tab-lift');
      haptic('medium');
    };
    /** How far each tab stands from its own place with the held one `dx` aside. */
    const offsets = (d: Drag, dx: number): number[] => {
      const last = d.tabs.length - 1;
      const w = d.widths[d.from] + d.gap;
      const min = d.lefts[0] - d.lefts[d.from];
      const max = d.lefts[last] + d.widths[last] - (d.lefts[d.from] + d.widths[d.from]);
      const own = Math.min(max, Math.max(min, dx));
      const left = d.lefts[d.from] + own;
      const right = left + d.widths[d.from];
      let to = d.from;
      const out = d.tabs.map((_, k) => {
        if (k === d.from) return own;
        const middle = d.lefts[k] + d.widths[k] / 2;
        if (k < d.from && left < middle) {
          to = Math.min(to, k);
          return w;
        }
        if (k > d.from && right > middle) {
          to = Math.max(to, k);
          return -w;
        }
        return 0;
      });
      if (to !== d.to) {
        d.to = to;
        haptic('selection');
      }
      return out;
    };
    const place = (d: Drag, off: number[], settling: boolean) => {
      const slide = `transform ${SETTLE}ms ${EASE}`;
      d.tabs.forEach((t, k) => {
        t.style.transition = k === d.from && !settling ? 'none' : slide;
        t.style.transform = off[k] ? `translate3d(${off[k]}px, 0, 0)` : '';
      });
      if (d.pill && d.on >= 0) {
        d.pill.style.transition = d.on === d.from && !settling ? 'none' : slide;
        d.pill.style.transform = `translateX(${d.lefts[d.on] + off[d.on]}px)`;
      }
    };
    const clear = (d: Drag) => {
      for (const t of d.tabs) {
        t.classList.remove('tab-lift');
        t.style.transition = 'none';
        t.style.transform = '';
      }
      const on = d.tabs[d.on];
      if (d.pill && on) {
        d.pill.style.transition = 'none';
        d.pill.style.transform = `translateX(${on.offsetLeft}px)`;
      }
      void root.offsetWidth;
      for (const t of d.tabs) t.style.transition = '';
      if (d.pill) d.pill.style.transition = '';
      root.removeAttribute('data-moving');
    };
    const drop = (keep: boolean) => {
      const d = drag;
      drag = null;
      if (!d) return;
      const settle = d.tabs.map(() => 0);
      const moved = keep && d.to !== d.from;
      if (moved) {
        const w = d.widths[d.from] + d.gap;
        for (let k = Math.min(d.from, d.to); k <= Math.max(d.from, d.to); k++) if (k !== d.from) settle[k] = d.to > d.from ? -w : w;
        settle[d.from] = d.to > d.from ? d.lefts[d.to] + d.widths[d.to] - d.widths[d.from] - d.lefts[d.from] : d.lefts[d.to] - d.lefts[d.from];
      }
      place(d, settle, true);
      const next = [...d.ids];
      if (moved) next.splice(d.to, 0, next.splice(d.from, 1)[0]);
      window.setTimeout(() => {
        if (!moved) return clear(d);
        // (should the row not come back in the new order — the tabs return to where they stand)
        pending.current = { clear: () => clear(d), timer: window.setTimeout(() => (pending.current = null, clear(d)), 1200) };
        move.current?.(next);
      }, SETTLE);
    };

    const onStart = (e: TouchEvent) => {
      window.clearTimeout(timer);
      start = null;
      const tab = e.touches.length === 1 ? tabOf(e.target) : null;
      if (!tab || drag) return;
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY, tab, mouse: false };
      timer = window.setTimeout(() => start && lift(start.tab, start.x), HOLD);
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || !start) return;
      if (drag) {
        // The page stays: the finger has a tab.
        if (e.cancelable) e.preventDefault();
        if (Math.abs(t.clientX - drag.x0) > STILL) drag.led = true;
        place(drag, offsets(drag, t.clientX - drag.x0), false);
      } else if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > STILL) {
        window.clearTimeout(timer);
        start = null;
      }
    };
    const onEnd = (e: TouchEvent) => {
      window.clearTimeout(timer);
      start = null;
      if (!drag) return;
      // A tab led and put down is not a tap on it.
      if (drag.led && e.cancelable) e.preventDefault();
      drop(e.type === 'touchend');
    };
    let swallow = false;
    const onDown = (e: MouseEvent) => {
      const tab = e.button === 0 && matchMedia('(hover: hover)').matches ? tabOf(e.target) : null;
      swallow = false;
      start = tab ? { x: e.clientX, y: e.clientY, tab, mouse: true } : null;
    };
    const onMouse = (e: MouseEvent) => {
      if (!start?.mouse) return;
      if (!drag && Math.abs(e.clientX - start.x) > STILL) lift(start.tab, start.x);
      if (drag) {
        e.preventDefault();
        place(drag, offsets(drag, e.clientX - drag.x0), false);
      }
    };
    const onUp = () => {
      if (!start?.mouse) return;
      start = null;
      if (!drag) return;
      swallow = true;
      drop(true);
    };
    const onClick = (e: MouseEvent) => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    };
    // Android's own long press opens a menu over the held tab.
    const onMenu = (e: Event) => (start || drag) && e.preventDefault();
    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    root.addEventListener('touchend', onEnd);
    root.addEventListener('touchcancel', onEnd);
    root.addEventListener('mousedown', onDown);
    root.addEventListener('click', onClick, true);
    root.addEventListener('contextmenu', onMenu);
    window.addEventListener('mousemove', onMouse);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.clearTimeout(timer);
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('touchend', onEnd);
      root.removeEventListener('touchcancel', onEnd);
      root.removeEventListener('mousedown', onDown);
      root.removeEventListener('click', onClick, true);
      root.removeEventListener('contextmenu', onMenu);
      window.removeEventListener('mousemove', onMouse);
      window.removeEventListener('mouseup', onUp);
    };
  }, [row, enabled]);
}
