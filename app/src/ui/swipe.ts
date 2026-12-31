import type { Icon } from '@tabler/icons-react';
import { useEffect, useRef, useState, type CSSProperties, type TouchEvent } from 'react';
import { project, rubber, Velocity } from './fling';
import { haptic } from './haptics';

/** What a swipe on a row does: the button it uncovers (icon, one word, colour) and its action. */
export interface SwipeSpec {
  label: string;
  icon: Icon;
  color: string;
  onCommit: () => void;
  /** A long swipe does it at once (default). `false` — the swipe only uncovers the button (no way back after it). */
  full?: boolean;
  /** The ground of the button, when it is not the colour's own (v1.145, several side by side: graphite, lighter and lighter). */
  ground?: string;
}

/** One action or several side by side (v1.145, the owner's №22 and №26: «ведёте влево и видите три дела»): several only uncover — a long swipe has no one of them to do. */
export type SwipeSide = SwipeSpec | SwipeSpec[];
export const swipeSpecs = (side?: SwipeSide): SwipeSpec[] => (side ? (Array.isArray(side) ? side : [side]) : []);
/** How far a row opens: one button — 88 px, several — 76 px each (a tap needs 44). */
export const swipeWidth = (n: number): number => (n > 1 ? n * 76 : 88);
/** What the finger's hook needs of a side: several — no action of a long swipe. */
export const swipeEnd = (side?: SwipeSide): SwipeEnd | undefined => {
  const list = swipeSpecs(side);
  return list.length ? { onCommit: list[0].onCommit, full: list.length > 1 ? false : list[0].full, width: swipeWidth(list.length) } : undefined;
};
type SwipeEnd = Pick<SwipeSpec, 'onCommit' | 'full'> & { width?: number };

/*
 * Swipe a row, like the iPhone's lists. To the left it uncovers the trailing action, to the right the
 * leading one: a short swipe leaves the button open, a long one (past half the row) does the action at
 * once — with a tick of the haptic engine as the finger crosses the line. The direction is decided by
 * the first few points of the move, so scrolling the list is not disturbed. A tap on an open row only
 * closes it.
 *
 * The row sets `style` (the offset as --swipe), `data-swiping` and `data-past`; its children slide
 * (CSS, `.swipe-row`), the action layers under them (`.swipe-action`) grow from their edge.
 *
 * Under the finger the offset is written straight to the row (its --swipe), frame by frame: the row is
 * not rendered again while it follows the finger — only when it starts, crosses the line and comes to rest.
 *
 * `edge` (v0.36, the board's cards — a whole card under the thumb, a scroll that drifts sideways sent cars to the
 * archive): the row swipes only when the finger starts at its edge, within `edge` px of it — from the right edge to
 * the left, from the left edge to the right; a swipe begun anywhere else does nothing (an open row still closes).
 */
/**
 * The left edge's strip belongs to "Back" — the stack's swipe where there is a screen to go back to, Safari's in one of
 * its tabs. On a tab's own screen in the installed app (the board) nothing goes back: a row swipes from the very edge.
 */
function backEdgeTaken(): boolean {
  const c = document.documentElement.classList;
  if (c.contains('ios') && !c.contains('standalone')) return true;
  return !!document.querySelector('.stack > .screen[data-role="below"]');
}

/**
 * What under a touch takes a sideways drag itself (`selector` — what does), for the page's own swipes (`ui/tabSwipe`,
 * `ui/mainSwipe`): a row that swipes only from its edges (`data-swipe-edge`, v0.38 — the board's cards) takes it only
 * there, or while its button is open — begun in its middle, the drag is the page's: the tab beside.
 */
export function ownsSideways(target: EventTarget | null, x: number, selector: string): Element | null {
  let el = (target as Element | null)?.closest?.(selector) ?? null;
  while (el) {
    const edge = Number((el as HTMLElement).dataset?.swipeEdge || 0);
    if (!edge) return el;
    const open = parseFloat((el as HTMLElement).style.getPropertyValue('--swipe') || '0') !== 0;
    const box = el.getBoundingClientRect();
    if (open || x - box.left <= edge || box.right - x <= edge) return el;
    el = el.parentElement?.closest(selector) ?? null;
  }
  return null;
}

export function useSwipeRow(
  spec: { trailing?: SwipeEnd; leading?: SwipeEnd },
  actionWidth = 88,
  opts: { edge?: number } = {},
) {
  // Where the row rests (shut, a button open, flown out) — a render; where the finger has it — no render.
  const [rest, setRest] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [past, setPast] = useState(false);
  const off = useRef(0);
  const row = useRef<HTMLElement | null>(null);
  const start = useRef<{ x: number; y: number; base: number; w: number; axis?: 'x' | 'y'; past?: boolean; from?: 'left' | 'right' } | null>(null);
  const swiped = useRef(false);
  const speed = useRef(new Velocity());
  const live = useRef(spec);
  live.current = spec;
  const follow = (v: number) => {
    off.current = v;
    row.current?.style.setProperty('--swipe', `${v}px`);
  };
  // To a place of rest: it eases there (the finger's "no transition" is lifted in the same frame).
  const setDx = (v: number) => {
    row.current?.removeAttribute('data-swiping');
    follow(v);
    setRest(v);
  };
  const sideOf = (v: number) => (v < 0 ? live.current.trailing : v > 0 ? live.current.leading : undefined);
  const commit = (to: number) => {
    const side = sideOf(to);
    setDragging(false);
    setDx(to);
    haptic('light');
    window.setTimeout(() => {
      side?.onCommit();
      setPast(false);
      setDx(0);
    }, 180);
  };
  const handlers = {
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      swiped.current = false;
      start.current = null;
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      // The strip along the left edge belongs to "Back" (ui/stack): a touch there never swipes a row; nor does one
      // on the row's grip (≡, ui/sortable) — that moves the row up and down.
      if ((t.clientX < 28 && backEdgeTaken()) || (e.target as Element).closest?.('[data-sort-id]')) return;
      // Only from the row's edge, when it asks for that (an open row is moved back from anywhere).
      let from: 'left' | 'right' | undefined;
      if (opts.edge && off.current === 0) {
        const box = e.currentTarget.getBoundingClientRect();
        if (t.clientX - box.left <= opts.edge) from = 'left';
        else if (box.right - t.clientX <= opts.edge) from = 'right';
        else return;
      }
      row.current = e.currentTarget;
      start.current = { x: t.clientX, y: t.clientY, base: off.current, w: e.currentTarget.offsetWidth, from };
      speed.current.reset(t.clientX, e.timeStamp);
    },
    onTouchMove: (e: TouchEvent<HTMLElement>) => {
      const s = start.current;
      const t = e.touches[0];
      if (!s || !t) return;
      const mx = t.clientX - s.x;
      const my = t.clientY - s.y;
      if (!s.axis) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        s.axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
        // From an edge, only away from it: from the right edge to the left, from the left edge to the right.
        if (s.axis === 'x' && s.from && (s.from === 'right') !== mx < 0) {
          start.current = null;
          return;
        }
      }
      if (s.axis !== 'x') return;
      speed.current.add(t.clientX, e.timeStamp);
      let v = s.base + mx;
      // Only the sides that have an action move; the other way, and past the row's width, it gives way less and
      // less (UIScrollView's rubber band, v0.57 — it was a fixed share of the finger).
      if (v < 0 && !live.current.trailing) v = rubber(v, 48);
      if (v > 0 && !live.current.leading) v = rubber(v, 48);
      if (Math.abs(v) > s.w) v = Math.sign(v) * (s.w + rubber(Math.abs(v) - s.w, s.w / 2));
      swiped.current = true;
      if (!dragging) row.current?.setAttribute('data-swiping', 'true');
      setDragging(true);
      const side = sideOf(v);
      const isPast = !!side && side.full !== false && Math.abs(v) > s.w * 0.5;
      if (isPast !== !!s.past) {
        s.past = isPast;
        setPast(isPast);
        haptic('selection');
      }
      follow(v);
    },
    onTouchEnd: (e?: TouchEvent<HTMLElement>) => {
      const s = start.current;
      start.current = null;
      if (!s || s.axis !== 'x') return;
      setDragging(false);
      const v = off.current;
      const side = sideOf(v);
      if (!side) return setDx(0);
      // Where the finger was taking the row (v0.57, the Apple audit): a flick opens the button from a short way, a
      // finger already going back shuts it. The action itself still needs the row past half — or a flick from a
      // quarter of it that would carry it past three quarters.
      const fling = speed.current.now(e?.timeStamp ?? performance.now());
      const ahead = v + project(fling, 0.99);
      const back = Math.sign(fling) === -Math.sign(v) && Math.abs(fling) > 0.1;
      const far = Math.abs(v) > s.w * 0.5 || (Math.abs(v) > s.w * 0.25 && Math.abs(ahead) > s.w * 0.75 && Math.sign(ahead) === Math.sign(v));
      if (side.full !== false && far && !back) commit(Math.sign(v) * s.w);
      else {
        setPast(false);
        const wide = side.width ?? actionWidth;
        setDx(!back && Math.abs(ahead) > wide / 2 && Math.sign(ahead) === Math.sign(v) ? Math.sign(v) * wide : 0);
      }
    },
    onTouchCancel: () => {
      start.current = null;
      setDragging(false);
      setPast(false);
      setDx(0);
    },
  };
  return {
    handlers,
    style: { '--swipe': `${rest}px` } as CSSProperties,
    dragging,
    past,
    /** Which side's button is uncovered. */
    open: rest < 0 ? ('trailing' as const) : rest > 0 ? ('leading' as const) : undefined,
    close: () => setDx(0),
    /** The click that ends a swipe, or a tap on an open row, is not a tap on the row. */
    consumeClick: () => {
      if (swiped.current) {
        swiped.current = false;
        return true;
      }
      if (off.current !== 0) {
        setDx(0);
        return true;
      }
      return false;
    },
  };
}

const HINT_KEY = 'mygarage.swipeHint';

/**
 * Once on a device, the first row that can be swiped shows it: it slides a little to the left — the
 * action peeks out — and comes back (the way iOS hints at a swipe, instead of a line of text). Only
 * under a finger (a touch screen), never with reduced motion.
 */
export function useSwipeHint(ready: boolean) {
  useEffect(() => {
    if (!ready || typeof matchMedia !== 'function') return;
    if (!matchMedia('(pointer: coarse)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    try {
      if (localStorage.getItem(HINT_KEY)) return;
    } catch {
      return;
    }
    let back = 0;
    const show = window.setTimeout(() => {
      // v1.20.2 (design audit 01/12, З3): the action that is there — a job's lines lost their left swipe in v0.83, and the
      // hint slid the first line left onto nothing (its square cut by the card's edge). Now the first row with a leading
      // action slides right and shows it; a row with a trailing one only — left, as before.
      const rows = [...document.querySelectorAll<HTMLElement>('.screen[data-role="top"] .list-row.swipe-row')];
      const lead = rows.find((r) => r.querySelector(':scope > .swipe-action.lead'));
      const trail = rows.find((r) => r.querySelector(':scope > .swipe-action:not(.lead)'));
      const row = lead ?? trail;
      if (!row) return;
      // The whole button peeks out (60 px cut its word: «Не подт»).
      const btn = row.querySelector<HTMLElement>(`:scope > .swipe-action${lead ? '.lead' : ':not(.lead)'} .swipe-btn`);
      // v1.40 (design audit 02/12, З1): shorter and smaller — the button and no more, back sooner (the line's price left the
      // screen while it showed).
      const w = Math.min(Math.max(btn?.offsetWidth ?? 60, 60), 88);
      row.style.setProperty('--swipe', `${lead ? w : -w}px`);
      back = window.setTimeout(() => row.style.setProperty('--swipe', '0px'), 480);
      try {
        localStorage.setItem(HINT_KEY, '1');
      } catch {
        // the hint simply shows again next time
      }
    }, 1100);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(back);
    };
  }, [ready]);
}

/** A row swiped to the left only (the board's "to the archive"). */
export function useSwipeAction(onCommit: () => void, actionWidth = 92) {
  const sw = useSwipeRow({ trailing: { onCommit } }, actionWidth);
  return { ...sw, open: sw.open === 'trailing' };
}
