import { springPath } from '../../ui/fling';

/*
 * How a screen of the owner's app moves (v1.114, his iPhone: «переходы зависают, плавно не работают» — a screen left ninety pixels aside,
 * and nothing but opening the app again put it back). One place for it: a tap, «Back», a finger from the edge all move the same pair — the
 * screen in front and the one under it —, one at a time.
 *
 * What keeps it from ever standing half-way:
 * — the styles say where the screens END, an animation only how they get there: broken off, it leaves them in their places;
 * — an animation that does not say it is over (the page was hidden meanwhile) is over by the clock;
 * — after every change of the stack each screen that takes no part is swept clean (`tidy`): nothing of an old motion outlives it;
 * — a finger that is gone without a word is let go of (stack.tsx), and the app left behind — everything stands at its end (`finish`).
 *
 * What keeps it smooth on an iPhone (WebKit's own sources, 12/2026):
 * — from iOS 26 an animation's clock starts when it is made, not when it is first seen: a new screen is drawn first, off the glass, and only
 *   then moves — or drawing it eats the beginning of its way;
 * — `linear(…)` with points runs on the page's own thread: a finger's spring is given as places, point by point, and the phone moves it itself;
 * — the screen right under the front one stays drawn: uncovered, it is there — a hidden one is painted anew in the first frame of «Back»;
 * — few layers of their own (`will-change`, owner.css): past eight screens of them WebKit takes them all away for a while.
 */

/** How far the covered screen goes aside, of the width. */
const ASIDE = 0.28;
/** How dark it is then. */
const DARK = 0.16;
/** UIKit's own curve. */
const EASE = 'cubic-bezier(.32,.72,0,1)';
const IN_MS = 380;
const OUT_MS = 340;

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The screen in front, the one it uncovers; `rise` — it comes from below, and the one under it stays where it is. */
export interface Pair {
  top: HTMLElement;
  below: HTMLElement;
  rise: boolean;
}
/** A screen of the stack; `deep` — not the front one, nor the one right under it: not drawn. */
export interface Standing {
  el: HTMLElement;
  deep: boolean;
}

export function createMotion() {
  let pair: Pair | undefined;
  /** The way it has to go: the width, the height. */
  let size = 0;
  let going: 'in' | 'out' | 'held' | undefined;
  /** Where it stands, while no animation runs. */
  let at = 0;
  let anims: Animation[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let then: (() => void) | undefined;
  let all: Standing[] = [];
  const waiting = new Set<() => void>();

  const place = (x: number) => (pair!.rise ? `translate3d(0,${x}px,0)` : `translate3d(${x}px,0,0)`);
  const aside = (x: number) => `translate3d(${ASIDE * (x - size)}px,0,0)`;
  const dark = (x: number) => DARK * (1 - x / size);
  const shadeOf = (el: HTMLElement) => el.querySelector<HTMLElement>(':scope > .shade');
  /** The screens as they stand with the front one `x` off its place. */
  const put = (x: number) => {
    const { top, below, rise } = pair!;
    at = x;
    top.style.transform = x ? place(x) : '';
    if (!rise) below.style.transform = x < size ? aside(x) : '';
    const s = shadeOf(below);
    if (s) s.style.opacity = x < size ? String(dark(x)) : '';
  };
  const clean = (el: HTMLElement) => {
    if (el.style.transform) el.style.transform = '';
    if (el.hasAttribute('data-moving')) el.removeAttribute('data-moving');
    const s = shadeOf(el);
    if (s?.style.opacity) s.style.opacity = '';
  };
  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    for (const a of anims) {
      a.onfinish = null;
      a.cancel();
    }
    anims = [];
  };
  /** Every screen that takes no part stands in its place. One is taken off the drawing only while nothing moves. */
  const sweep = () => {
    for (const { el, deep } of all) {
      if (pair && (el === pair.top || el === pair.below)) continue;
      clean(el);
      if (el.hasAttribute('data-deep') !== deep && (!deep || !anims.length)) el.toggleAttribute('data-deep', deep);
    }
  };

  /** It is where it was going: the pair is let go of, and what waited for it follows. */
  const over = () => {
    if (!pair || going === 'held') return;
    const { top } = pair;
    const out = going === 'out';
    const f = then;
    stop();
    if (!out) put(0);
    pair = then = going = undefined;
    // (gone: it stands off the screen until the stack takes it out)
    if (out) all = all.filter((x) => x.el !== top);
    sweep();
    f?.();
    for (const go of [...waiting]) go();
    waiting.clear();
  };

  const begin = (p: Pair) => {
    if (pair && (pair.top !== p.top || pair.below !== p.below)) finish();
    pair = p;
    size = p.rise ? p.top.offsetHeight : p.top.offsetWidth;
    p.below.removeAttribute('data-deep');
    p.below.setAttribute('data-moving', '');
  };

  const play = (x0: number, to: number, v: number | undefined) => {
    const path = v === undefined ? undefined : springPath(x0, to, v, 0.36);
    // (turned round half-way: less of the way, less time)
    const ms = path?.ms ?? Math.max(180, (to ? OUT_MS : IN_MS) * Math.sqrt(Math.abs(to - x0) / size));
    const xs = path?.at ?? [x0, to];
    const { top, below, rise } = pair!;
    const run = (el: HTMLElement | null, of: (x: number) => Keyframe) => {
      if (el) anims.push(el.animate(xs.map((x) => (path ? of(x) : { ...of(x), easing: EASE })), { duration: ms }));
    };
    put(to);
    run(top, (x) => ({ transform: place(x) }));
    if (!rise) run(below, (x) => ({ transform: aside(x) }));
    run(shadeOf(below), (x) => ({ opacity: dark(x) }));
    anims[0].onfinish = over;
    timer = setTimeout(over, ms + 160);
  };

  /** From `from` to its place (`in`) or off the screen (`out`); let go of by a finger — `v`, its speed (px/ms), goes on. `fresh` — just made. */
  const run = (p: Pair, way: 'in' | 'out', from: number | undefined, v: number | undefined, after?: () => void) => {
    begin(p);
    stop();
    going = way;
    then = after;
    const to = way === 'in' ? 0 : size;
    const x0 = from ?? size - to;
    if (Math.abs(to - x0) < 0.5) return over();
    if (way === 'out' || from !== undefined) return play(x0, to, v);
    // Just made: it is drawn off the glass first, and goes in the frame after.
    put(x0);
    const go = () => {
      stop();
      play(x0, to, v);
    };
    frame = requestAnimationFrame(() => {
      clearTimeout(timer);
      timer = setTimeout(go);
    });
    timer = setTimeout(go, 90);
  };

  /** Where the front screen is now, on its way too. */
  const now = () => {
    if (!pair) return 0;
    if (!anims.length) return at;
    const m = new DOMMatrixReadOnly(getComputedStyle(pair.top).transform);
    return Math.min(size, Math.max(0, pair.rise ? m.m42 : m.m41));
  };

  /** What is on its way is there at once. */
  function finish() {
    if (!pair) return;
    if (going === 'held') going = 'in';
    over();
  }

  return {
    /** A new screen comes over the one before it (`from` — it was held there by a finger that let it go). */
    enter: (p: Pair, from?: number, v?: number) => run(p, 'in', from, v),
    /** The front one goes away, and then `after`. */
    leave: (p: Pair, from: number, v: number | undefined, after: () => void) => run(p, 'out', from, v, after),
    /** Taken by a finger where it is — on its way too; where that is. */
    hold(p: Pair): number {
      const x = pair?.top === p.top ? now() : 0;
      begin(p);
      stop();
      then = undefined;
      going = 'held';
      put(x);
      return x;
    },
    /** With the finger. */
    drag(x: number) {
      if (going === 'held') put(Math.min(size, Math.max(0, x)));
    },
    finish,
    now,
    size: () => size,
    /** Which way it is going. */
    way: () => going,
    /** The stack changed. */
    tidy(list: Standing[]) {
      all = list;
      sweep();
    },
    /** When nothing moves (at once, if nothing does): what may wait — new figures, a page drawn anew — waits for it. */
    still: () =>
      pair
        ? new Promise<void>((ok) => {
            const go = () => (clearTimeout(t), waiting.delete(go), ok());
            const t = setTimeout(go, 1500);
            waiting.add(go);
          })
        : Promise.resolve(),
    drop() {
      stop();
      pair = then = going = undefined;
      all = [];
      for (const go of [...waiting]) go();
    },
  };
}

/** The app has one stack, and one motion. */
export const motion = createMotion();
