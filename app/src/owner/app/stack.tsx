import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { edgeLock } from '../../ui/edgeSwipe';
import { project, springEase, Velocity } from '../../ui/fling';
import { installed, isIos } from './link';

/*
 * The screens (v1.109): three places at the foot of the phone, each with its own screens one over another. A new one comes from the
 * right, the one under it stays as it was — its place, its scroll —, a finger from the left edge takes it back, as in every app of an
 * iPhone. A photo and the like (`rise`) comes from below, over the bar too. The place he is in tapped again — back to its first screen.
 *
 * In the app on an iPhone's Home Screen nothing goes into the browser's history (Safari's own swipe between pages would begin there —
 * ui/virtualHistory.ts); elsewhere each step is one of it, so the phone's and the browser's «Back» works: a step remembers what was
 * open, and coming to it shows that.
 */

export interface Shown<R> {
  id: number;
  route: R;
  rise?: boolean;
}
export interface Nav<R> {
  /** `now` — there at once, without a motion (what a notification opens). */
  open(route: R, opts?: { rise?: boolean; now?: boolean }): void;
  back(): void;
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

const EASE = 'cubic-bezier(.32,.72,0,1)';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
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
  /** Those that come with a motion. */
  const coming = useRef(new Set<number>());
  /** A motion on its way: what ends it at once. `in` — a screen coming. */
  const moving = useRef<{ in: boolean; end: () => void }>();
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

  /** The top screen goes, and `next` is what is shown; `from` — where the finger left it, `v` — its speed. */
  const leave = useCallback(
    (next: State<R>, from = 0, v = 0) => {
      moving.current?.end();
      const l = now.current.stacks[now.current.tab];
      if (l.length < 2) return;
      const top = l[l.length - 1];
      const el = els.current.get(top.id);
      const below = els.current.get(l[l.length - 2].id);
      if (!el || still()) return put(next);
      below?.removeAttribute('data-under');
      const size = top.rise ? el.offsetHeight : el.offsetWidth;
      const pos = (x: number) => (top.rise ? `translate3d(0,${x}px,0)` : `translate3d(${x}px,0,0)`);
      const s = v ? springEase(from, size, v, 0.36) : { easing: EASE, ms: 320 };
      const under = top.rise ? undefined : below?.animate([{ transform: `translate3d(${-0.28 * (size - from)}px,0,0)` }, { transform: 'none' }], { duration: s.ms, easing: s.easing });
      const go = el.animate([{ transform: pos(from) }, { transform: pos(size) }], { duration: s.ms, easing: s.easing, fill: 'forwards' });
      const end = () => {
        if (moving.current?.end !== end) return;
        moving.current = undefined;
        go.onfinish = null;
        under?.cancel();
        put(next);
      };
      moving.current = { in: false, end };
      go.onfinish = end;
    },
    [put],
  );

  const nav = useMemo<Nav<R>>(
    () => ({
      open(route, opts) {
        // (a second tap of the same finger, the first screen still on its way)
        if (moving.current?.in && !opts?.now) return;
        moving.current?.end();
        (document.activeElement as HTMLElement | null)?.blur?.();
        const s = now.current;
        const id = n.current++;
        if (!opts?.now && !still()) coming.current.add(id);
        const next: State<R> = { ...s, stacks: { ...s.stacks, [s.tab]: [...s.stacks[s.tab], { id, route, rise: opts?.rise }] } };
        step(next);
        put(next);
      },
      back() {
        // (tapped twice in a row: the first one is over, the second goes on from there)
        moving.current?.end();
        const s = now.current;
        if (s.stacks[s.tab].length < 2) return;
        const next = popped(s);
        const before = past.current[at.current - 1];
        if (!steps()) return leave(next);
        // The step before is this very screen's: the browser goes back to it (and says so — below).
        if (before?.tab === s.tab && before.stacks[s.tab].length === next.stacks[s.tab].length && before.stacks[s.tab].at(-1)?.id === next.stacks[s.tab].at(-1)?.id) return history.back();
        step(next);
        leave(next);
      },
      tab(id, route) {
        moving.current?.end();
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
        const next = s.tab === id ? { ...s, stacks: { ...s.stacks, [id]: s.stacks[id].slice(0, 1) } } : { ...s, tab: id };
        step(next);
        put(next);
      },
      top: () => now.current.stacks[now.current.tab].at(-1)!.route,
    }),
    [leave, put, step],
  );
  useEffect(() => onNav?.(nav), [nav, onNav]);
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
      moving.current?.end();
      const s = now.current;
      const a = s.stacks[s.tab];
      const b = next.stacks[next.tab];
      // One screen back, as it goes away; anything else, and what Safari's own swipe has shown already — at once.
      if (next.tab === s.tab && b.length === a.length - 1 && b.at(-1)?.id === a.at(-2)?.id && !(e as { hasUAVisualTransition?: boolean }).hasUAVisualTransition) leave(next);
      else put(next);
    };
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, [leave, put]);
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
  const pulled = useCallback((from: number, v: number) => leave(popped(now.current), from, v), [leave]);

  return (
    <NavContext.Provider value={nav as Nav<unknown>}>
      {places.map((p) => (
        <div key={p.id} className="place" data-off={state.tab !== p.id || undefined}>
          {((rest || been.current.has(p.id)) ? (state.stacks[p.id] ?? []) : []).map((s, i, l) => (
            <Screen key={s.id} s={s} depth={i} top={i === l.length - 1 && state.tab === p.id} covered={i < l.length - 1} els={els.current} coming={coming.current} moving={moving} onLeave={steps() ? undefined : pulled}>
              {render(s.route)}
            </Screen>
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
  covered: boolean;
  els: Map<number, HTMLElement>;
  coming: Set<number>;
  moving: { current?: { in: boolean; end: () => void } };
  onLeave?: (from: number, v: number) => void;
  children: ReactNode;
}
const Screen = memo(function Screen<R>({ s, depth, top, covered, els, coming, moving, onLeave, children }: ScreenProps<R>) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    els.set(s.id, el);
    const below = depth > 0 ? (el.previousElementSibling as HTMLElement | null) : null;
    if (coming.delete(s.id)) {
      const size = s.rise ? el.offsetHeight : el.offsetWidth;
      const under = s.rise ? undefined : below?.animate([{ transform: 'none' }, { transform: `translate3d(${-0.28 * size}px,0,0)` }], { duration: 360, easing: EASE });
      const go = el.animate([{ transform: s.rise ? `translate3d(0,${size}px,0)` : `translate3d(${size}px,0,0)` }, { transform: 'none' }], { duration: 360, easing: EASE });
      const end = () => {
        if (moving.current?.end !== end) return;
        moving.current = undefined;
        go.cancel();
        under?.cancel();
        below?.setAttribute('data-under', '');
      };
      moving.current = { in: true, end };
      go.onfinish = end;
    } else below?.setAttribute('data-under', '');
    return () => void els.delete(s.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Uncovered: seen again (the one over it may have left without a motion).
  useLayoutEffect(() => {
    if (!covered) ref.current?.removeAttribute('data-under');
  }, [covered]);
  return (
    <TopContext.Provider value={top}>
      <RootContext.Provider value={depth === 0}>
        <div className="page" ref={ref} data-rise={s.rise || undefined} aria-hidden={!top || undefined}>
          {children}
          {depth > 0 && top && !s.rise && onLeave && <Edge page={ref} moving={moving} onLeave={onLeave} />}
        </div>
      </RootContext.Provider>
    </TopContext.Provider>
  );
}) as <R>(p: ScreenProps<R>) => ReactNode;

/** How near to the edge the finger begins. */
const EDGE = 18;
/** «Back» from the left edge: the screen goes with the finger, the one under it is seen; let go — by where it was going. */
function Edge({ page, moving, onLeave }: { page: { current: HTMLDivElement | null }; moving: ScreenProps<unknown>['moving']; onLeave: (from: number, v: number) => void }) {
  const cb = useRef(onLeave);
  cb.current = onLeave;
  useEffect(() => {
    // (the whole window listens, not a strip laid over the list: the list scrolls and its rows are tapped at the very edge too — and a
    // finger half off the glass, over the page's empty margin, is said by some browsers to be over nothing at all)
    let id = -1;
    let x0 = 0;
    let y0 = 0;
    let going = false;
    let dx = 0;
    const speed = new Velocity();
    const under = () => page.current?.previousElementSibling as HTMLElement | null;
    const start = (e: TouchEvent) => {
      id = -1;
      if (moving.current || e.touches.length > 1) return;
      const t = e.changedTouches[0];
      const left = page.current?.getBoundingClientRect().left ?? 0;
      if (t.clientX < left || t.clientX >= left + EDGE || (e.target as Element).closest?.('.bar, .places, .sheet')) return;
      id = t.identifier;
      x0 = t.clientX;
      y0 = t.clientY;
      dx = 0;
      speed.reset(0, e.timeStamp);
    };
    const move = (e: TouchEvent) => {
      const t = [...e.changedTouches].find((x) => x.identifier === id);
      const el = page.current;
      if (!t || !el) return;
      const x = t.clientX - x0;
      if (!going) {
        // (the thumb comes from the side of the phone: up first, only then across — ui/edgeSwipe.ts)
        const way = edgeLock(x, t.clientY - y0);
        if (way === 'v') return void (id = -1);
        if (way === 'wait' && e.cancelable) e.preventDefault();
        if (way !== 'h') return;
        if (!e.cancelable) return void (id = -1);
        going = true;
        x0 = t.clientX;
        under()?.removeAttribute('data-under');
      }
      e.preventDefault();
      dx = Math.max(0, t.clientX - x0);
      speed.add(dx, e.timeStamp);
      el.style.transform = `translate3d(${dx}px,0,0)`;
      const u = under();
      if (u) u.style.transform = `translate3d(${-0.28 * (el.offsetWidth - dx)}px,0,0)`;
    };
    const end = (e: TouchEvent) => {
      if (id < 0 || ![...e.changedTouches].some((x) => x.identifier === id)) return;
      id = -1;
      const el = page.current;
      const u = under();
      if (!going || !el) return;
      going = false;
      const v = speed.now(e.timeStamp);
      el.style.transform = '';
      if (u) u.style.transform = '';
      if (e.type !== 'touchcancel' && dx + project(v) > el.offsetWidth / 2) return cb.current(dx, v);
      const s = springEase(dx, 0, v, 0.32);
      const a = u?.animate([{ transform: `translate3d(${-0.28 * (el.offsetWidth - dx)}px,0,0)` }, { transform: `translate3d(${-0.28 * el.offsetWidth}px,0,0)` }], { duration: s.ms, easing: s.easing });
      const b = el.animate([{ transform: `translate3d(${dx}px,0,0)` }, { transform: 'none' }], { duration: s.ms, easing: s.easing });
      const done = () => {
        if (moving.current?.end !== done) return;
        moving.current = undefined;
        a?.cancel();
        b.cancel();
        u?.setAttribute('data-under', '');
      };
      moving.current = { in: false, end: done };
      b.onfinish = done;
    };
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    return () => {
      window.removeEventListener('touchstart', start);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
    };
  }, [page, moving]);
  return null;
}
