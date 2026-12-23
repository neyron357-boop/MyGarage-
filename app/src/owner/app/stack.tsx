import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { edgeLock } from '../../ui/edgeSwipe';
import { project, Velocity } from '../../ui/fling';
import { installed, isIos } from './link';
import { motion, still } from './motion';

/*
 * The screens (v1.109): three places at the foot of the phone, each with its own screens one over another. A new one comes from the
 * right, the one under it stays as it was — its place, its scroll —, a finger from the left edge takes it back, as in every app of an
 * iPhone. A photo and the like (`rise`) comes from below, over the bar too. The place he is in tapped again — back to its first screen.
 *
 * In the app on an iPhone's Home Screen nothing goes into the browser's history (Safari's own swipe between pages would begin there —
 * ui/virtualHistory.ts); elsewhere each step is one of it, so the phone's and the browser's «Back» works: a step remembers what was
 * open, and coming to it shows that.
 *
 * What moves the screens is motion.ts (v1.114): here — only what is open, and the finger. A screen is made once: another one opened, a
 * place changed — the rest of them are not drawn anew.
 */

export interface Shown<R> {
  id: number;
  route: R;
  rise?: boolean;
}
export interface Nav<R> {
  /** `now` — there at once, without a motion (what a notification opens). */
  open(route: R, opts?: { rise?: boolean; now?: boolean }): void;
  /** `now` — gone already (a photo pulled off the screen by a finger). */
  back(opts?: { now?: boolean }): void;
  /** Another place, as he left it; the one he is in — its first screen, at its top. `route` — that place begun anew from it. */
  tab(id: string, route?: R): void;
  top(): R;
}
export interface Place<R> {
  id: string;
  route: R;
  name: string;
  sign: ReactNode;
}
interface State<R> {
  tab: string;
  stacks: Record<string, Shown<R>[]>;
}
const NavContext = createContext<Nav<unknown> | null>(null);
export const useNav = <R,>() => useContext(NavContext) as Nav<R>;
/** On top, not covered. */
const TopContext = createContext(true);
export const useOnTop = () => useContext(TopContext);
/** The first screen of its place: no way back from it. */
const RootContext = createContext(false);
export const useRoot = () => useContext(RootContext);

/** A list open from below over the screens: the phone's «Back» closes it. */
export const over: { close?: () => void } = {};

/** A second tap of the same finger comes within this (ms): it was for the screen that is gone. */
const TWICE = 300;
/** Its own steps in the browser's history. */
const steps = () => !(isIos() && installed());

export function Stack<R>({ places, render, onNav }: { places: Place<R>[]; render: (route: R) => ReactNode; onNav?: (nav: Nav<R>) => void }) {
  const [state, setState] = useState<State<R>>(() => ({ tab: places[0].id, stacks: Object.fromEntries(places.map((p, id) => [p.id, [{ id, route: p.route }]])) }));
  const now = useRef(state);
  const n = useRef(places.length);
  // (a place that was not there when the app opened: the garage's server learned the invoices meanwhile)
  const late = places.filter((p) => !state.stacks[p.id]);
  if (late.length) {
    const next = { ...state, stacks: { ...state.stacks, ...Object.fromEntries(late.map((p) => [p.id, [{ id: n.current++, route: p.route }]])) } };
    now.current = next;
    setState(next);
  }
  const els = useRef(new Map<number, HTMLElement>());
  /** The one that comes with a motion, and when it was asked for. */
  const coming = useRef<number>();
  const openedAt = useRef(-Infinity);
  /** The step back the browser is asked for is of a screen that is off already. */
  const gone = useRef(false);
  /** The steps of the browser's history, and which of them it is on. */
  const past = useRef<State<R>[]>([state]);
  const at = useRef(0);

  const put = useCallback((next: State<R>) => {
    now.current = next;
    setState(next);
  }, []);
  /** A step more in the history (from here on: what was forward is gone). */
  const step = useCallback((next: State<R>) => {
    if (!steps()) return;
    past.current = [...past.current.slice(0, at.current + 1), next];
    at.current = past.current.length - 1;
    history.pushState({ mg: at.current }, '');
  }, []);
  const popped = (s: State<R>): State<R> => ({ ...s, stacks: { ...s.stacks, [s.tab]: s.stacks[s.tab].slice(0, -1) } });

  /** The screen in front and the one under it. */
  const front = useCallback(() => {
    const l = now.current.stacks[now.current.tab];
    const s = l[l.length - 1];
    const top = els.current.get(s.id);
    const below = l.length > 1 ? els.current.get(l[l.length - 2].id) : undefined;
    return top && below ? { top, below, rise: !!s.rise } : undefined;
  }, []);
  /** The top screen goes, and `next` is what is shown; `from` — where it is by now, `v` — the speed a finger let it go with. */
  const leave = useCallback(
    (next: State<R>, from = 0, v?: number) => {
      const p = front();
      if (!p || still()) {
        motion.finish();
        return put(next);
      }
      // (taken out at once: new figures that waited for the end of the motion would draw the closed screen once more, in its place)
      motion.leave(p, from, v, () => flushSync(() => put(next)));
    },
    [front, put],
  );
  /** «Back» while a screen still comes: it turns round where it is. Anything else on its way is over. */
  const turn = () => {
    if (motion.way() === 'in') return motion.now();
    motion.finish();
    return 0;
  };

  const nav = useMemo<Nav<R>>(
    () => ({
      open(route, opts) {
        // (a second tap of the same finger, the first screen still on its way)
        if (!opts?.now && performance.now() - openedAt.current < TWICE) return;
        motion.finish();
        (document.activeElement as HTMLElement | null)?.blur?.();
        const s = now.current;
        const id = n.current++;
        coming.current = opts?.now || still() ? undefined : id;
        openedAt.current = coming.current === id ? performance.now() : -Infinity;
        const next: State<R> = { ...s, stacks: { ...s.stacks, [s.tab]: [...s.stacks[s.tab], { id, route, rise: opts?.rise }] } };
        step(next);
        put(next);
      },
      back(opts) {
        // (tapped twice in a row: the first one is over, the second goes on from there)
        const from = opts?.now ? (motion.finish(), 0) : turn();
        const s = now.current;
        if (s.stacks[s.tab].length < 2) return;
        const next = popped(s);
        const go = () => (opts?.now ? put(next) : leave(next, from));
        const before = past.current[at.current - 1];
        if (!steps()) return go();
        // The step before is this very screen's: the browser goes back to it (and says so — below).
        if (before?.tab === s.tab && before.stacks[s.tab].length === next.stacks[s.tab].length && before.stacks[s.tab].at(-1)?.id === next.stacks[s.tab].at(-1)?.id) {
          gone.current = !!opts?.now;
          return history.back();
        }
        step(next);
        go();
      },
      tab(id, route) {
        motion.finish();
        const s = now.current;
        if (route) {
          // (from a card that says what is there: this very thing, not what was left open in that place)
          (document.activeElement as HTMLElement | null)?.blur?.();
          const next: State<R> = { tab: id, stacks: { ...s.stacks, [id]: [{ id: n.current++, route }] } };
          step(next);
          return put(next);
        }
        if (s.tab === id && s.stacks[id].length < 2) return void els.current.get(s.stacks[id][0].id)?.querySelector('.scroll')?.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' });
        (document.activeElement as HTMLElement | null)?.blur?.();
        const first: State<R> = { ...s, stacks: { ...s.stacks, [id]: s.stacks[id].slice(0, 1) } };
        const next = s.tab === id ? first : { ...s, tab: id };
        step(next);
        // (one screen over the first — it goes as «Back» takes it; several — at once)
        if (s.tab === id && s.stacks[id].length === 2) return leave(next);
        put(next);
      },
      top: () => now.current.stacks[now.current.tab].at(-1)!.route,
    }),
    [front, leave, put, step],
  );
  useEffect(() => {
    if (!steps()) return;
    // (a page loaded again somewhere in its own history: it begins from the first screen)
    history.replaceState({ mg: 0 }, '');
    past.current = [now.current];
    at.current = 0;
    const pop = (e: PopStateEvent) => {
      const to = Number((e.state as { mg?: number } | null)?.mg ?? 0);
      const next = past.current[to];
      if (!next) return;
      if (over.close && to === at.current - 1) {
        history.pushState({ mg: at.current }, '');
        return over.close();
      }
      at.current = to;
      const off = gone.current || !!(e as { hasUAVisualTransition?: boolean }).hasUAVisualTransition;
      gone.current = false;
      const from = off ? 0 : turn();
      const s = now.current;
      const a = s.stacks[s.tab];
      const b = next.stacks[next.tab];
      // One screen back, as it goes away; anything else, and what Safari's own swipe has shown already — at once.
      if (next.tab === s.tab && b.length === a.length - 1 && b.at(-1)?.id === a.at(-2)?.id && !off) return leave(next, from);
      motion.finish();
      put(next);
    };
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, [leave, put]);
  // (after the history has begun: a notification opens its day at once — a step of it, so «Back» shows the first screen)
  useEffect(() => onNav?.(nav), [nav, onNav]);
  // Escape, on a computer.
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && nav.back();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [nav]);
  // The other places are made once the first one stands (or when he goes there): the app opens with one screen, not with three.
  const [rest, setRest] = useState(false);
  const been = useRef(new Set<string>());
  been.current.add(state.tab);
  useEffect(() => {
    const t = setTimeout(() => setRest(true), 700);
    return () => clearTimeout(t);
  }, []);
  // Once drawn: the new screen comes over the one before it; all that take no part stand in their places.
  useLayoutEffect(() => {
    const l = state.stacks[state.tab];
    const p = coming.current === l[l.length - 1].id ? front() : undefined;
    if (p) {
      coming.current = undefined;
      motion.enter(p);
    }
    motion.tidy(
      Object.values(state.stacks).flatMap((list) =>
        list.flatMap((x, i) => {
          const el = els.current.get(x.id);
          return el ? [{ el, deep: i < list.length - 2 }] : [];
        }),
      ),
    );
  });
  useEffect(() => {
    // The app left in the middle of a motion: it is over when he is back.
    const left = () => document.visibilityState === 'hidden' && motion.finish();
    document.addEventListener('visibilitychange', left);
    addEventListener('pagehide', motion.finish);
    return () => {
      document.removeEventListener('visibilitychange', left);
      removeEventListener('pagehide', motion.finish);
      motion.drop();
    };
  }, []);
  const deep = state.stacks[state.tab].length > 1;
  useEdge(deep && !steps(), front, (from, v) => leave(popped(now.current), from, v));

  return (
    <NavContext.Provider value={nav as Nav<unknown>}>
      {places.map((p) => (
        <div key={p.id} className="place" data-off={state.tab !== p.id || undefined}>
          {((rest || been.current.has(p.id)) ? (state.stacks[p.id] ?? []) : []).map((s, i, l) => (
            <Screen key={s.id} s={s} depth={i} top={i === l.length - 1 && state.tab === p.id} els={els.current} render={render} />
          ))}
        </div>
      ))}
      <nav className="places">
        {places.map((p) => (
          <button key={p.id} aria-current={state.tab === p.id ? 'page' : undefined} onClick={() => nav.tab(p.id)} data-place={p.id}>
            {p.sign}
            <span>{p.name}</span>
          </button>
        ))}
      </nav>
    </NavContext.Provider>
  );
}

interface ScreenProps<R> {
  s: Shown<R>;
  depth: number;
  top: boolean;
  els: Map<number, HTMLElement>;
  render: (route: R) => ReactNode;
}
const Screen = memo(function Screen<R>({ s, depth, top, els, render }: ScreenProps<R>) {
  const hold = useCallback((el: HTMLDivElement | null) => void (el ? els.set(s.id, el) : els.delete(s.id)), [els, s.id]);
  // (made once: what is in it is drawn anew by its own figures, not by the screens round it)
  const body = useMemo(() => render(s.route), [render, s.route]);
  return (
    <TopContext.Provider value={top}>
      <RootContext.Provider value={depth === 0}>
        {/* (a computer's Tab does not walk through the covered one; on the Home Screen of an iPhone it is not asked: it would draw it anew) */}
        <div className="page" ref={hold} data-rise={s.rise || undefined} aria-hidden={!top || undefined} {...(!top && steps() ? { inert: '' } : {})}>
          {body}
          <i className="shade" aria-hidden />
        </div>
      </RootContext.Provider>
    </TopContext.Provider>
  );
}) as <R>(p: ScreenProps<R>) => ReactNode;

/** How near to the edge the finger begins. */
const EDGE = 20;
/**
 * «Back» from the left edge: the screen goes with the finger, the one under it is seen; let go — by where it was going. A screen on its way
 * is caught where it is.
 *
 * A finger is said to be gone only to what it touched: a row drawn anew under it, and the page never hears of the end — so the rest of a
 * touch is listened to on the very thing it began on, and by the window too (WebKit has it both ways). The second finger is nobody's; a
 * touch that is no longer on the glass — a call, the app switcher took it — is let go of by the next one, and when the app is left.
 */
function useEdge(on: boolean, front: () => { top: HTMLElement; below: HTMLElement; rise: boolean } | undefined, onLeave: (from: number, v: number) => void) {
  const cb = useRef({ front, onLeave });
  cb.current = { front, onLeave };
  useEffect(() => {
    if (!on) return;
    let id = -1;
    let what: EventTarget | null = null;
    let x0 = 0;
    let y0 = 0;
    let going = false;
    let base = 0;
    let dx = 0;
    let seen: Event | undefined;
    const speed = new Velocity();
    /** This finger, if the event is of it and is heard for the first time. */
    const mine = (e: TouchEvent) => {
      if (e === seen) return undefined;
      seen = e;
      return [...e.changedTouches].find((t) => t.identifier === id);
    };
    const drop = () => {
      what?.removeEventListener('touchmove', move as EventListener);
      what?.removeEventListener('touchend', end as EventListener);
      what?.removeEventListener('touchcancel', end as EventListener);
      what = null;
      id = -1;
      going = false;
    };
    /** Not «Back» after all: the screen returns to its place. */
    const stay = (v: number) => {
      const p = cb.current.front();
      if (!p || still()) motion.finish();
      else motion.enter(p, dx, v);
    };
    const lost = () => {
      if (id < 0) return;
      const was = going;
      drop();
      if (was) stay(0);
    };
    const start = (e: TouchEvent) => {
      if (id >= 0) {
        if ([...e.touches].some((t) => t.identifier === id)) return;
        lost();
      }
      if (e.touches.length > 1) return;
      const t = e.changedTouches[0];
      const p = cb.current.front();
      if (!p || p.rise) return;
      const left = p.top.parentElement!.getBoundingClientRect().left;
      if (t.clientX < left || t.clientX >= left + EDGE || (e.target as Element).closest?.('.places, .sheet')) return;
      id = t.identifier;
      x0 = t.clientX;
      y0 = t.clientY;
      what = e.target;
      what!.addEventListener('touchmove', move as EventListener, { passive: false });
      what!.addEventListener('touchend', end as EventListener);
      what!.addEventListener('touchcancel', end as EventListener);
    };
    const move = (e: TouchEvent) => {
      const t = mine(e);
      if (!t) return;
      if (!going) {
        // (the thumb comes from the side of the phone: up first, only then across — ui/edgeSwipe.ts)
        const way = edgeLock(t.clientX - x0, t.clientY - y0);
        if (way === 'v') return drop();
        if (way === 'wait' && e.cancelable) e.preventDefault();
        if (way !== 'h') return;
        const p = e.cancelable ? cb.current.front() : undefined;
        if (!p || p.rise) return drop();
        going = true;
        x0 = t.clientX;
        dx = base = motion.hold(p);
        speed.reset(dx, e.timeStamp);
      }
      e.preventDefault();
      // (something else took the screens: a notification opened)
      if (motion.way() !== 'held') return drop();
      dx = Math.min(motion.size(), Math.max(0, base + t.clientX - x0));
      speed.add(dx, e.timeStamp);
      motion.drag(dx);
    };
    const end = (e: TouchEvent) => {
      if (!mine(e)) return;
      const was = going;
      const v = e.type === 'touchcancel' ? 0 : speed.now(e.timeStamp);
      drop();
      if (!was || motion.way() !== 'held') return;
      if (e.type !== 'touchcancel' && dx + project(v) > motion.size() / 2) cb.current.onLeave(dx, v);
      else stay(v);
    };
    const left = () => document.visibilityState === 'hidden' && lost();
    window.addEventListener('touchstart', start, { passive: true });
    // (it says to the phone, too, that a list may be held: asked for in the middle of a touch, it is too late)
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    window.addEventListener('blur', lost);
    document.addEventListener('visibilitychange', left);
    return () => {
      if (going) motion.finish();
      drop();
      window.removeEventListener('touchstart', start);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
      window.removeEventListener('blur', lost);
      document.removeEventListener('visibilitychange', left);
    };
  }, [on]);
}
