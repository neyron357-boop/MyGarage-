import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavigationType, UNSAFE_LocationContext as LocationContext, useLocation, useNavigate, useNavigationType, type Location } from 'react-router-dom';
import { project, springEase, Velocity } from './fling';
import { layers } from './historyLayer';
import { mainTabs, stepMainTab, watchMainSwipe } from './mainSwipe';
import { waitToFollow } from './keyboardBar';
import { edgeLock } from './edgeSwipe';
import { bringFieldInSight, coversOf } from './fieldSight';

/*
 * The phone's navigation stack, built like UINavigationController.
 *
 * Every screen is its own full-screen sheet with its own scroll view; the document itself never
 * scrolls, so the tab bar and navigation bars stay exactly where they are (no rubber band dragging
 * them, no Safari keyboard shift carrying them away). Opening a screen slides it in from the right
 * over the previous one, which steps back and dims; the previous screen stays mounted — with its
 * scroll position and state — so "Back" is instant and the swipe from the left edge shows the real
 * screen underneath, following the finger. Bottom-tab switches cross-fade; "New job" is presented
 * from the bottom like a new message.
 *
 * The browser history stays the source of truth: the stack follows it (push, replace, back,
 * forward) and asks it to go back when the user swipes or taps "Back".
 */

/** The screens of the bottom tab bar (WhatsApp's — while the garage has its server, v0.80: `ui/mainSwipe.ts`). */
const isTabRoot = (pathname: string) => mainTabs().includes(pathname);
/**
 * Work at the car gets the whole screen: no tab bar under its buttons. A WhatsApp chat too (v0.78): its composer sits
 * at the bottom edge, as in a messenger.
 */
const FOCUS_RE = /^\/(orders\/(new|[^/]+\/invoice)|whatsapp\/chat\/[^/]+|parts\/count|todo)$/;
/**
 * A job (v0.80, «карточка заказа должна открываться на полный экран… нижнее меню должно скрываться… кроме кнопки плюса»):
 * the tab capsule goes, «＋» stays. Its notes — the whole screen: their composer is at the bottom edge (its WhatsApp tab is
 * gone, v0.90: the customer's chat is «WhatsApp»'s own screen).
 */
const JOB_RE = /^\/orders\/(?!new$)[^/]+(\/intake)?$/;
/** Presented from the bottom (and dismissed down), like composing a new message; v1.82 — «Зам», who rises from its corner. */
const MODAL_RE = /^\/(orders\/new|todo)$/;

/** What stays at the bottom under a screen: the tab bar with «＋» ('true'), «＋» alone ('plus'), nothing ('false'). */
export function barOf(loc: Pick<Location, 'pathname' | 'search'>): 'true' | 'plus' | 'false' {
  if (FOCUS_RE.test(loc.pathname)) return 'false';
  // «＋» adds a line (v1.108): only on the job's own tab — not under its car, its history, its expenses.
  if (JOB_RE.test(loc.pathname)) return /[?&]tab=(notes|car|expenses)(&|$)/.test(loc.search) ? 'false' : 'plus';
  return 'true';
}
const isModal = (pathname: string) => MODAL_RE.test(pathname);

/** UIKit's navigation curve and timings. */
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const PUSH_MS = 460;
const PRESENT_MS = 500;
const DISMISS_MS = 360;
const FADE_MS = 140;
/** How far the covered screen steps back, and how dark it gets. */
const PARALLAX = -0.3;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------- How the next navigation should look ---------------- */

type Hint = 'tab' | 'pop' | 'tab-next' | 'tab-prev';
let hint: Hint | null = null;
/**
 * Tab bar: the next navigation is a tab switch (cross-fade). "pop": it should look like going back. "tab-next" /
 * "tab-prev" (v0.30): a tab switched by a swipe — the new tab slides in from its side, the old one out the other way.
 */
export function hintNavigation(h: Hint) {
  hint = h;
}

/* ---------------- Stack model ---------------- */

interface Entry {
  id: string;
  location: Location;
  /** Position in the browser history (react-router keeps it in history.state.idx). */
  idx: number;
}

/**
 * A step inside the screen in front (`navigate(…, { state: { inner: true } })` — a day open on the Money Tracker, v1.162; a section of
 * «Настройки» opened from their list, v1.164.1): Back and the swipe leave that step, not the screen. (Opened on it — a reload, a link — there
 * is no step under it.)
 */
const isInner = (e: Entry | undefined) => !!(e?.location.state as { inner?: boolean } | null)?.inner && historyIdx() > 0;

/**
 * A screen of its own even if that page stands under the one in front (`{ state: { over: true } }`, v1.164.1 — a section of «Настройки» opened
 * from the notifications, opened from «Настройки»): Back leads to where it was opened from.
 */
const isOver = (loc: Location) => !!(loc.state as { over?: boolean } | null)?.over;

type Kind = 'push' | 'pop' | 'present' | 'dismiss' | 'fade' | 'slide-next' | 'slide-prev';

interface Anim {
  seq: number;
  kind: Kind;
  inId: string;
  outId?: string;
  /** The back swipe already moved the screens to the end: just settle. */
  done?: boolean;
}

interface Model {
  entries: Entry[];
  /** A screen on its way out (popped, dismissed or replaced), kept until its animation ends. */
  out: Entry | null;
  anim: Anim | null;
}

let seq = 0;
const historyIdx = () => {
  const i = window.history.state?.idx;
  return typeof i === 'number' ? i : 0;
};

function next(model: Model, loc: Location, action: string, idx: number, h: Hint | null, gestureFrom: string | null): Model {
  const { entries } = model;
  const top = entries[entries.length - 1];
  const fresh = (): Entry => ({ id: `${loc.key || 'k'}-${++seq}`, location: loc, idx });
  if (!top) return { entries: [fresh()], out: null, anim: null };

  // Entries typed or linked into the address bar have no key of their own ("default"): not an identity.
  const sameKey = (a: Location, b: Location) => a.key !== 'default' && a.key === b.key;
  // Same screen: another tab inside it, a query, or the history step of a sheet.
  if (sameKey(loc, top.location) || loc.pathname === top.location.pathname) {
    return { ...model, entries: [...entries.slice(0, -1), { ...top, location: loc, idx }] };
  }

  // Bottom tabs: a fresh stack for the tab, a quick cross-fade.
  const tabSwitch = h === 'tab' || (isTabRoot(top.location.pathname) && isTabRoot(loc.pathname) && h !== 'pop');
  if (tabSwitch) {
    const e = fresh();
    // Swiped (v0.30): side by side — the old tab stays until it has slid out.
    if (h === 'tab-next' || h === 'tab-prev') return { entries: [e], out: top, anim: { seq: ++seq, kind: h === 'tab-next' ? 'slide-next' : 'slide-prev', inId: e.id, outId: top.id } };
    return { entries: [e], out: null, anim: { seq: ++seq, kind: 'fade', inId: e.id } };
  }

  // Back to a screen under this one: by the history (Back, swipe) or by opening it again (a flow
  // that ends on its job) — it comes back from underneath with its state.
  let k = -1;
  if (action === 'POP') {
    // The history entry itself; or (the first entry of a session has no key) its place in the history;
    // or, going back, the screen right under this one when it is the same page.
    k = entries.findIndex((e) => sameKey(e.location, loc));
    if (k < 0) k = entries.findIndex((e, i) => i < entries.length - 1 && e.idx === idx && e.location.pathname === loc.pathname);
    const under = entries.length - 2;
    if (k < 0 && under >= 0 && idx <= top.idx && entries[under].location.pathname === loc.pathname) k = under;
  }
  if (k < 0 && action !== 'POP' && !isOver(loc)) {
    for (let i = entries.length - 2; i >= 0; i--) {
      if (entries[i].location.pathname === loc.pathname) {
        k = i;
        break;
      }
    }
  }
  if (k >= 0 && k < entries.length - 1) {
    const target = { ...entries[k], location: loc, idx };
    return {
      entries: [...entries.slice(0, k), target],
      out: top,
      anim: { seq: ++seq, kind: isModal(top.location.pathname) ? 'dismiss' : 'pop', inId: target.id, outId: top.id, done: gestureFrom === top.id },
    };
  }

  const e = fresh();
  // Back past the start of the stack (a screen opened from a link), or "Back" with nothing behind.
  if ((action === 'POP' && idx < top.idx) || h === 'pop') {
    return {
      entries: action === 'PUSH' ? [...entries, e] : [e],
      out: top,
      anim: { seq: ++seq, kind: isModal(top.location.pathname) ? 'dismiss' : 'pop', inId: e.id, outId: top.id },
    };
  }
  const kind: Kind = isModal(loc.pathname) ? 'present' : 'push';
  // Replaced (a finished step leads on): the old screen is covered, then let go.
  if (action === 'REPLACE') return { entries: [...entries.slice(0, -1), e], out: top, anim: { seq: ++seq, kind, inId: e.id, outId: top.id } };
  return { entries: [...entries, e], out: null, anim: { seq: ++seq, kind, inId: e.id, outId: top.id } };
}

/* ---------------- Contexts ---------------- */

export interface ScreenInfo {
  /** The navigation bar of the screen is rendered here (outside its scroll view). */
  nav: HTMLElement;
  /** The action bar of the screen is rendered here (pinned to its bottom edge). */
  bottom: HTMLElement;
  scroller: React.RefObject<HTMLDivElement>;
  /** Presented from the bottom: its way out is "Cancel", not "‹ Back". */
  modal: boolean;
  /**
   * In front or not — without rendering the screen again when it steps back under another one:
   * `front()` tells it now, `wakes()` counts its returns to the front, `watch(cb)` hears each return.
   */
  front: () => boolean;
  wakes: () => number;
  watch: (cb: () => void) => () => void;
}

const ScreenContext = createContext<ScreenInfo | null>(null);
/** The phone screen this component is in (null on a PC). */
export function useScreen(): ScreenInfo | null {
  return useContext(ScreenContext);
}

interface StackInfo {
  /** The screen "Back" leads to, if there is one in the stack (a step inside the screen in front — the screen itself). */
  previous?: Location;
  back: (fallback?: string) => void;
}

const StackContext = createContext<StackInfo | null>(null);
export function useStack(): StackInfo | null {
  return useContext(StackContext);
}

const BackContext = createContext<StackInfo['back'] | null>(null);
/**
 * "Back" through the stack (null on a PC), and nothing else: it never changes, so a screen that only
 * needs to go back is not rendered again on every move of the stack (`useStack` is, for its label).
 */
export function useStackBack(): StackInfo['back'] | null {
  return useContext(BackContext);
}

/** Scroll the screen in front (or the page on a PC) to the top. */
export function scrollToTop(smooth = false) {
  const el = document.querySelector<HTMLElement>('.screen[data-role="top"] .screen-scroll');
  if (el) el.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  else window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
}

/** A short name of the screen for the back button ("‹ Board", "‹ Job"); long names become "Back". */
export function useScreenTitle() {
  const { t } = useTranslation();
  return useCallback(
    (pathname: string): string => {
      const map: [RegExp, string][] = [
        [/^\/$/, t('nav.board')],
        [/^\/search$/, t('nav.search')],
        [/^\/money$/, t('nav.money')],
        [/^\/money\/payments$/, t('debtPays.title')],
        [/^\/notes$/, t('notes.title')],
        [/^\/todo$/, t('zam.title')],
        [/^\/todo\/all$/, t('todo.all')],
        [/^\/notify$/, t('notify.title')],
        [/^\/whatsapp$/, 'WhatsApp'],
        [/^\/customers$/, t('nav.customers')],
        [/^\/parts$/, t('nav.parts')],
        [/^\/settings$/, t('nav.settings')],
        [/^\/orders\/[^/]+$/, t('order.title')],
        [/^\/customers\/[^/]+$/, t('nav.customers')],
      ];
      const hit = map.find(([re]) => re.test(pathname))?.[1];
      return hit && hit.length <= 12 ? hit : t('common.back');
    },
    [t],
  );
}

/* ---------------- Animation helpers ---------------- */

/*
 * The stack's own animations, by element (v1.54.1, the owner's iPhone recording of 05/12: «Фото номера» → «Новый заказ»
 * 0.3–0.4 s before the screen moved). Clearing a screen asked it for its animations (`getAnimations()`) — which brings its
 * style up to date first: the screen just made, the board under it, all of it, in the middle of starting the move. The
 * stack cancels only what it started itself, and knows that without asking.
 */
const running = new WeakMap<Element, Set<Animation>>();
function track(el: Element, a: Animation): Animation {
  let set = running.get(el);
  if (!set) running.set(el, (set = new Set()));
  set.add(a);
  const off = () => set!.delete(a);
  a.addEventListener('finish', off);
  a.addEventListener('cancel', off);
  return a;
}
/** What the stack started on this element, stopped (nothing is read from the page). */
function cancelOwn(el: Element | null | undefined): void {
  const set = el && running.get(el);
  if (!set) return;
  for (const a of [...set]) a.cancel();
  set.clear();
}

function slide(el: HTMLElement | null | undefined, from: string, to: string, ms: number, easing = EASE): Promise<void> {
  if (!el) return Promise.resolve();
  el.style.transform = from;
  const a = track(el, el.animate([{ transform: from }, { transform: to }], { duration: ms, easing, fill: 'forwards' }));
  return a.finished.then(
    () => {
      el.style.transform = to === 'none' ? '' : to;
      a.cancel();
    },
    () => undefined,
  );
}

function fade(el: Element | null | undefined, from: number, to: number, ms: number, easing = EASE): Promise<void> {
  if (!(el instanceof HTMLElement)) return Promise.resolve();
  el.style.opacity = String(from);
  const a = track(el, el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing, fill: 'forwards' }));
  return a.finished.then(
    () => {
      el.style.opacity = to ? String(to) : '';
      a.cancel();
    },
    () => undefined,
  );
}

const dimOf = (el: HTMLElement | null | undefined) => el?.querySelector<HTMLElement>(':scope > .screen-dim');

/** The new screen first reads the device database; it slides in once it has its content (briefly). */
function contentReady(el: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      if (!el.querySelector('.skeleton-page') || performance.now() - start > 160) resolve();
      else window.setTimeout(tick, 16);
    };
    window.setTimeout(tick, 16);
  });
}

/* ---------------- One screen ---------------- */

type Render = (location: Location, entryId: string) => ReactNode;

/*
 * A screen renders only when something in it changes. The stack moving — a screen pushed over it, the
 * end of an animation, the way back to it — leaves its content as it was (the same elements, so React
 * does not go into it), and stepping back under another screen is not a change either: what reads the
 * database rests (`useScreenLiveQuery`) and wakes when the screen is in front again.
 */
const Screen = memo(function Screen({ entry, role, render }: { entry: Entry; role: 'top' | 'below' | 'out'; render: Render }) {
  const [nav] = useState(() => {
    const d = document.createElement('div');
    d.className = 'screen-nav';
    return d;
  });
  const [bottom] = useState(() => {
    const d = document.createElement('div');
    d.className = 'screen-bottom';
    return d;
  });
  const ref = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.append(nav, bottom);
    return () => {
      nav.remove();
      bottom.remove();
    };
  }, [nav, bottom]);
  const front = useRef({ on: role === 'top', wakes: 0, subs: new Set<() => void>() });
  useLayoutEffect(() => {
    const f = front.current;
    const on = role === 'top';
    if (on === f.on) return;
    f.on = on;
    if (!on) {
      // A screen not in front cannot be reached: at rest it is hidden (styles.css), while it moves its dim takes the taps — not `inert`
      // (v1.108: set as the move begins, it restyled every element of the screen covered: the board's eight hundred, twice what the
      // job being opened took). A field typed in on it lets go, with its keyboard — unless the screen in front has taken the focus.
      const frame = requestAnimationFrame(() => {
        const at = document.activeElement;
        if (at instanceof HTMLElement && ref.current?.contains(at)) at.blur();
      });
      return () => cancelAnimationFrame(frame);
    }
    f.wakes += 1;
    f.subs.forEach((cb) => cb());
  }, [role]);
  const modal = isModal(entry.location.pathname);
  const info = useMemo<ScreenInfo>(
    () => ({
      nav,
      bottom,
      scroller,
      modal,
      front: () => front.current.on,
      wakes: () => front.current.wakes,
      watch: (cb) => {
        front.current.subs.add(cb);
        return () => {
          front.current.subs.delete(cb);
        };
      },
    }),
    [nav, bottom, modal],
  );
  // Made once per place in the history (its address and history key), not on every move of the stack.
  const { pathname, search, hash, key } = entry.location;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const content = useMemo(() => render(entry.location, entry.id), [render, entry.id, pathname, search, hash, key]);
  // Inside, the address is the screen's own: another screen opening changes the router's location, and
  // react-router's <Routes> reads that even when given its own — every screen of the stack would render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const where = useMemo(() => ({ location: entry.location, navigationType: NavigationType.Pop }), [pathname, search, hash, key]);
  return (
    // data-path (design/calm): which screen it is, for the look of a whole screen (calm.css: the plain white lists).
    <section ref={ref} className="screen" data-id={entry.id} data-role={role} data-path={entry.location.pathname} data-tabbar={barOf(entry.location)} data-modal={isModal(entry.location.pathname) || undefined}>
      <div className="screen-scroll" ref={scroller}>
        <div className="screen-body">
          <LocationContext.Provider value={where}>
            <ScreenContext.Provider value={info}>{content}</ScreenContext.Provider>
          </LocationContext.Provider>
        </div>
      </div>
      <div className="screen-dim" aria-hidden />
    </section>
  );
});

/* ---------------- The stack ---------------- */

/** Where the back swipe starts: a strip along the left edge, like the iPhone's. */
const EDGE = 24;

/**
 * Safari in a tab (not the installed app) has its own interactive back and forward swipe from the
 * screen edges, with a picture of the page it goes to: the app then neither starts its own swipe nor
 * plays a second animation once Safari's has brought the page.
 */
const browserSwipes = () => {
  const c = document.documentElement.classList;
  return c.contains('ios') && !c.contains('standalone');
};
let edgeSwipeAt = -Infinity;
function watchBrowserSwipes(): () => void {
  let edgeStart = -Infinity;
  let x0 = 0;
  const start = (e: TouchEvent) => {
    const t = e.touches[0];
    edgeStart = t && (t.clientX < 30 || t.clientX > window.innerWidth - 30) ? performance.now() : -Infinity;
    x0 = t?.clientX ?? 0;
  };
  // Safari's gesture takes the touch away (touchcancel), or it is a clear sideways drag from the edge.
  const cancel = () => {
    if (performance.now() - edgeStart < 1500) edgeSwipeAt = performance.now();
  };
  const move = (e: TouchEvent) => {
    const t = e.touches[0];
    if (t && performance.now() - edgeStart < 1500 && Math.abs(t.clientX - x0) > 24) edgeSwipeAt = performance.now();
  };
  const opts = { passive: true, capture: true } as const;
  document.addEventListener('touchstart', start, opts);
  document.addEventListener('touchmove', move, opts);
  document.addEventListener('touchcancel', cancel, opts);
  return () => {
    document.removeEventListener('touchstart', start, opts);
    document.removeEventListener('touchmove', move, opts);
    document.removeEventListener('touchcancel', cancel, opts);
  };
}

export function PhoneStack({ render, onTop }: { render: Render; onTop?: (location: Location) => void }) {
  const location = useLocation();
  const action = useNavigationType();
  const navigate = useNavigate();
  const [model, setModel] = useState<Model>(() => ({ entries: [{ id: `${location.key || 'k'}-0`, location, idx: historyIdx() }], out: null, anim: null }));
  const modelRef = useRef(model);
  modelRef.current = model;
  const rootRef = useRef<HTMLDivElement>(null);
  const gestureFrom = useRef<string | null>(null);

  // Follow the history.
  useLayoutEffect(() => {
    const h = hint;
    hint = null;
    const from = gestureFrom.current;
    gestureFrom.current = null;
    // Safari's own edge swipe already showed the way there: the screens just settle.
    const safariSwiped = action === 'POP' && browserSwipes() && performance.now() - edgeSwipeAt < 3000;
    setModel((m) => {
      const n = next(m, location, action, historyIdx(), h, from);
      return safariSwiped && n.anim ? { ...n, anim: { ...n.anim, done: true } } : n;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key, location.pathname, location.search, location.hash]);

  useEffect(() => (browserSwipes() ? watchBrowserSwipes() : undefined), []);

  const { entries, out, anim } = model;
  const top = entries[entries.length - 1];
  const below = entries.length > 1 ? entries[entries.length - 2] : undefined;
  // The screen under the one in front stays mounted, except right after a pop (it mounts once the animation ends).
  const mountBelow = below && (!anim || anim.outId === below.id);

  useEffect(() => onTop?.(top.location), [top.location, onTop]);

  const el = (id: string | undefined): HTMLElement | null => (id ? (rootRef.current?.querySelector<HTMLElement>(`:scope > .screen[data-id="${CSS.escape(id)}"]`) ?? null) : null);

  // Run the animation of the last navigation.
  useLayoutEffect(() => {
    if (!anim) return;
    const a = anim;
    const inEl = el(a.inId);
    const outEl = el(a.outId);
    // A screen that leaves the stack keeps its final place until it is unmounted (no flash back into view).
    const outLeaves = !!a.outId && !modelRef.current.entries.some((e) => e.id === a.outId);
    let cancelled = false;
    const clear = (s: HTMLElement) => {
      cancelOwn(s);
      s.style.visibility = '';
      s.style.transform = '';
      s.style.opacity = '';
      s.classList.remove('moving');
      const d = dimOf(s);
      if (d) {
        cancelOwn(d);
        d.style.opacity = '';
      }
    };
    // A navigation in the middle of another one starts from a clean state.
    rootRef.current?.querySelectorAll<HTMLElement>(':scope > .screen').forEach((s) => {
      if (s !== inEl && s !== outEl) clear(s);
    });
    const finish = () => {
      if (cancelled) return;
      if (inEl) clear(inEl);
      if (outEl) {
        if (outLeaves) outEl.style.visibility = 'hidden';
        else clear(outEl);
      }
      setModel((m) => (m.anim?.seq === a.seq ? { ...m, out: null, anim: null } : m));
    };
    // A hidden page does not animate (the next frame would only come when it is shown again).
    if (a.done || reducedMotion() || !inEl || document.hidden) {
      finish();
      return () => {
        cancelled = true;
      };
    }
    // Both screens take part: the one leaving or covered stays visible meanwhile.
    for (const s of [inEl, outEl]) if (s) s.style.visibility = 'visible';
    // The phone's stack is the window's width: not measured (`clientWidth` laid out the screen just made, mid-move — v1.54.1).
    const w = window.innerWidth;
    void (async () => {
      if (a.kind === 'push' || a.kind === 'present') {
        inEl.style.transform = a.kind === 'push' ? 'translate3d(100%,0,0)' : 'translate3d(0,100%,0)';
        await contentReady(inEl);
        if (cancelled) return;
        inEl.classList.add('moving');
        if (a.kind === 'push') {
          await Promise.all([
            slide(inEl, 'translate3d(100%,0,0)', 'none', PUSH_MS),
            slide(outEl, 'none', `translate3d(${PARALLAX * w}px,0,0)`, PUSH_MS),
            fade(dimOf(outEl), 0, 1, PUSH_MS),
          ]);
        } else {
          await Promise.all([slide(inEl, 'translate3d(0,100%,0)', 'none', PRESENT_MS), fade(dimOf(outEl), 0, 0.6, PRESENT_MS)]);
        }
      } else if (a.kind === 'pop') {
        outEl?.classList.add('moving');
        await Promise.all([
          slide(outEl, 'none', 'translate3d(100%,0,0)', PUSH_MS),
          slide(inEl, `translate3d(${PARALLAX * w}px,0,0)`, 'none', PUSH_MS),
          fade(dimOf(inEl), 1, 0, PUSH_MS),
        ]);
      } else if (a.kind === 'slide-next' || a.kind === 'slide-prev') {
        // A tab swiped to: in from its side, the old one out the other way — from where the finger left it.
        const d = a.kind === 'slide-next' ? 1 : -1;
        const from = outEl?.style.transform || 'none';
        inEl.style.transform = `translate3d(${d * 100}%,0,0)`;
        await contentReady(inEl);
        if (cancelled) return;
        inEl.classList.add('moving');
        outEl?.classList.add('moving');
        await Promise.all([slide(inEl, `translate3d(${d * 100}%,0,0)`, 'none', PUSH_MS), slide(outEl, from, `translate3d(${-d * 100}%,0,0)`, PUSH_MS)]);
      } else if (a.kind === 'dismiss') {
        await Promise.all([slide(outEl, 'none', 'translate3d(0,100%,0)', DISMISS_MS, 'cubic-bezier(0.4, 0, 1, 1)'), fade(dimOf(inEl), 0.6, 0, DISMISS_MS)]);
      } else {
        await fade(inEl, 0, 1, FADE_MS, 'ease-out');
      }
      finish();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anim?.seq]);

  // The router's navigate changes with every address; "Back" must not (the screens read it).
  const navRef = useRef(navigate);
  navRef.current = navigate;
  const back = useCallback((fallback?: string) => {
    const m = modelRef.current;
    const t = m.entries[m.entries.length - 1];
    const p = m.entries[m.entries.length - 2];
    // (A step inside the screen in front — `inner`, below: it alone is left.)
    if (isInner(t)) return void navRef.current(-1);
    if (p && t) {
      navRef.current(Math.min(-1, p.idx - t.idx));
      return;
    }
    hintNavigation('pop');
    navRef.current(fallback ?? '/', { replace: true });
  }, []);

  // The back swipe from the left edge.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let id = -1;
    let x0 = 0;
    let y0 = 0;
    let dx = 0;
    let lock: 'h' | 'v' | null = null;
    let topEl: HTMLElement | null = null;
    let prevEl: HTMLElement | null = null;
    // (A step inside the screen: no screen is uncovered under the finger.)
    let inner = false;
    const speed = new Velocity();
    const width = () => root.clientWidth || window.innerWidth;
    const finger = (e: TouchEvent) => Array.from(e.changedTouches).find((t) => t.identifier === id);
    const reset = () => {
      for (const s of [topEl, prevEl]) {
        if (!s) continue;
        s.style.transform = '';
        s.style.visibility = '';
        s.classList.remove('moving');
        const d = dimOf(s);
        if (d) d.style.opacity = '';
      }
      topEl = prevEl = null;
    };
    const place = (p: number) => {
      const w = width();
      if (topEl) topEl.style.transform = `translate3d(${Math.round(p * w)}px,0,0)`;
      if (prevEl) prevEl.style.transform = `translate3d(${Math.round(PARALLAX * w * (1 - p))}px,0,0)`;
      const d = dimOf(prevEl);
      if (d) d.style.opacity = String(1 - p);
    };

    const start = (e: TouchEvent) => {
      // In a Safari tab the edge belongs to Safari's own back swipe.
      if (id !== -1 || e.touches.length !== 1 || browserSwipes()) return;
      const m = modelRef.current;
      const t = e.touches[0];
      // A job shown to its customer (v0.67, the lock): no screen beneath to be uncovered.
      const topEntry = m.entries[m.entries.length - 1];
      if (t.clientX > EDGE || m.anim || (m.entries.length < 2 && !isInner(topEntry)) || document.documentElement.hasAttribute('data-client-lock')) return;
      if (isModal(topEntry.location.pathname) || layers.open > 0 || document.querySelector('.mantine-Modal-content, .mantine-Drawer-content')) return;
      // A signature, a slider or a drawing owns its strokes.
      if ((t.target as Element | null)?.closest?.('canvas, .sig-pad, input[type="range"], [data-no-swipe]')) return;
      inner = isInner(topEntry);
      id = t.identifier;
      x0 = t.clientX;
      y0 = t.clientY;
      dx = 0;
      lock = null;
      speed.reset(t.clientX, e.timeStamp);
    };
    const move = (e: TouchEvent) => {
      if (id === -1) return;
      const t = finger(e);
      if (!t) return;
      const mx = t.clientX - x0;
      const my = t.clientY - y0;
      if (!lock) {
        // v1.53.1: a thumb from the side goes up first, then across — only the plain cases decide at once (ui/edgeSwipe.ts).
        const way = edgeLock(mx, my);
        if (!way) return;
        if (way === 'wait') {
          if (e.cancelable) e.preventDefault();
          return;
        }
        lock = way;
        if (lock === 'v') {
          id = -1;
          return;
        }
        const m = modelRef.current;
        if (inner) {
          topEl = prevEl = null;
          if (e.cancelable) e.preventDefault();
          return;
        }
        topEl = el(m.entries[m.entries.length - 1]?.id);
        prevEl = el(m.entries[m.entries.length - 2]?.id);
        if (!topEl || !prevEl) {
          id = -1;
          lock = null;
          return;
        }
        prevEl.style.visibility = 'visible';
        topEl.classList.add('moving');
      }
      if (e.cancelable) e.preventDefault();
      speed.add(t.clientX, e.timeStamp);
      dx = Math.max(0, mx);
      place(dx / width());
    };
    const end = (e: TouchEvent) => {
      if (id === -1 || !finger(e)) return;
      id = -1;
      if (inner && lock === 'h') {
        lock = null;
        const w = width();
        if (e.type !== 'touchcancel' && speed.now(e.timeStamp) > -0.1 && (dx + project(speed.now(e.timeStamp))) / w > 0.5) back();
        return;
      }
      if (lock !== 'h' || !topEl || !prevEl) {
        lock = null;
        return;
      }
      lock = null;
      const w = width();
      const p = dx / w;
      // v0.57 (the Apple audit): the finger's speed as it lifts (not the whole drag's average), and where it was
      // taking the screen — past half of it, Back; a finger already going back, the screen stays. The screens go on
      // at that speed: one critically damped spring for both (and the dim), on the compositor (ui/fling.ts).
      const v = e.type === 'touchcancel' ? 0 : speed.now(e.timeStamp);
      const tEl = topEl;
      const pEl = prevEl;
      const commit = e.type !== 'touchcancel' && v > -0.1 && (dx + project(v)) / w > 0.5;
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const { easing, ms } = reduced ? { easing: EASE, ms: 160 } : springEase(dx, commit ? w : 0, v, 0.38, EASE);
      if (commit) {
        void Promise.all([
          slide(tEl, `translate3d(${Math.round(p * w)}px,0,0)`, 'translate3d(100%,0,0)', ms, easing),
          slide(pEl, `translate3d(${Math.round(PARALLAX * w * (1 - p))}px,0,0)`, 'none', ms, easing),
          fade(dimOf(pEl), 1 - p, 0, ms, easing),
        ]).then(() => {
          // The screens are already where going back leaves them; the history catches up.
          tEl.style.transform = 'translate3d(100%,0,0)';
          const m = modelRef.current;
          gestureFrom.current = m.entries[m.entries.length - 1]?.id ?? null;
          back();
          // Nothing to go back to after all: put the screen back.
          window.setTimeout(() => {
            if (gestureFrom.current) {
              gestureFrom.current = null;
              topEl = tEl;
              prevEl = pEl;
              reset();
            }
          }, 600);
        });
      } else {
        void Promise.all([
          slide(tEl, `translate3d(${Math.round(p * w)}px,0,0)`, 'none', ms, easing),
          slide(pEl, `translate3d(${Math.round(PARALLAX * w * (1 - p))}px,0,0)`, `translate3d(${PARALLAX * w}px,0,0)`, ms, easing),
          fade(dimOf(pEl), 1 - p, 1, ms, easing),
        ]).then(() => {
          topEl = tEl;
          prevEl = pEl;
          reset();
        });
      }
    };
    root.addEventListener('touchstart', start, { passive: true });
    root.addEventListener('touchmove', move, { passive: false });
    root.addEventListener('touchend', end);
    root.addEventListener('touchcancel', end);
    return () => {
      root.removeEventListener('touchstart', start);
      root.removeEventListener('touchmove', move);
      root.removeEventListener('touchend', end);
      root.removeEventListener('touchcancel', end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [back]);

  // A sideways swipe on a tab's own screen opens the tab beside it (v0.30, ui/mainSwipe.ts).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const topNow = () => {
      const m = modelRef.current;
      const t = m.entries[m.entries.length - 1];
      return { el: t && !m.anim ? el(t.id) : null, path: t?.location.pathname ?? '' };
    };
    return watchMainSwipe(root, topNow, (dir) => void stepMainTab(navRef.current, hintNavigation, topNow().path, dir));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const previous = isInner(top) ? top.location : below?.location;
  const stack = useMemo<StackInfo>(() => ({ previous, back }), [previous, back]);

  // Stable DOM order (bottom to top) keeps every screen's scroll position; z-index decides what is in front.
  const shown: { entry: Entry; role: 'top' | 'below' | 'out' }[] = [];
  if (mountBelow && below) shown.push({ entry: below, role: 'below' });
  shown.push({ entry: top, role: 'top' });
  if (out) shown.push({ entry: out, role: 'out' });
  const outAbove = anim && (anim.kind === 'pop' || anim.kind === 'dismiss');

  return (
    <BackContext.Provider value={back}>
      <StackContext.Provider value={stack}>
        <div className="stack" ref={rootRef} data-out={out ? (outAbove ? 'above' : 'below') : undefined}>
          {shown.map(({ entry, role }) => (
            <Screen key={entry.id} entry={entry} role={role} render={render} />
          ))}
        </div>
      </StackContext.Provider>
    </BackContext.Provider>
  );
}

/* ---------------- The visible area and the keyboard ---------------- */

/** A field that brings the keyboard. */
const editable = (a: EventTarget | Element | null): boolean => {
  if (!(a instanceof HTMLElement)) return false;
  if (a.isContentEditable || a.tagName === 'TEXTAREA') return true;
  if (a.tagName !== 'INPUT') return false;
  return !/^(checkbox|radio|button|submit|reset|range|color|file|image)$/i.test((a as HTMLInputElement).type);
};
const editableFocused = () => editable(document.activeElement);

/**
 * The app always covers exactly the visible part of the screen. While the keyboard is up the root
 * shrinks to the area above it (the action bar sits on the keyboard, the tab bar steps away, the
 * field stays in view); when it goes down everything returns.
 *
 * iPhone home-screen apps keep a short viewport after the keyboard until they are restarted (the
 * tab bar floats over a black band — WebKit, iOS 17–18), and iOS 26.0 leaves the visual viewport
 * offset: a forced re-layout of the full-screen root after the keyboard brings the full height back,
 * and the root follows the visual viewport whenever it is moved.
 *
 * Frame by frame while it moves (v1.40.3, the owner's iPhone recording of 03/12): for a field low on the screen
 * («Добавить позицию», the WhatsApp chat) iOS scrolls the whole page up by the keyboard's height (369 and 396 px), and
 * when the keyboard went down the visual viewport was back at 0 a frame before its events came — the app was drawn that
 * much lower until they did (the header at y 369 and 396 in the recording). After a field takes or lets go of the focus
 * and while the visible area moves, every frame (for `FOLLOW_MS`) reads where it is and puts the root there in the same
 * frame — not a frame after the events. A button taking the focus (a tab, a chip) moves no keyboard: no frames for it.
 */
const FOLLOW_MS = 900;

export function useViewportSync() {
  useEffect(() => {
    const html = document.documentElement;
    const vv = window.visualViewport;
    const standalone = html.classList.contains('standalone');
    let maxH = window.innerHeight;
    let width = window.innerWidth;
    let frame = 0;
    let healTimer = 0;
    let kbWas = false;
    let followFrame = 0;
    let followUntil = 0;
    let seen = '';
    // Where the root was put the last time, and for which field (v1.53.1: the keyboard's bar blinking — ui/keyboardBar.ts).
    let shownTop = 0;
    let shownH = 0;
    let shownFor: Element | null = null;
    let kbSince = 0;
    let tallerSince = 0;
    let holdTimer = 0;
    // Where the visible area is and what has the focus — what `apply` puts the root after.
    const geometry = () =>
      vv ? `${Math.round(vv.offsetTop)}|${Math.round(vv.height)}|${window.innerHeight}|${window.innerWidth}|${Math.round(window.scrollY)}|${editableFocused()}` : '';

    let showTimer = 0;
    let rose = false;
    const show = (up = false) => {
      rose ||= up;
      window.clearTimeout(showTimer);
      showTimer = window.setTimeout(() => {
        const a = document.activeElement;
        const first = rose;
        rose = false;
        if (!(a instanceof HTMLElement) || !editable(a)) return;
        if (!bringFieldInSight(a) && first) a.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 60);
    };
    // A text that grows as it is typed grows under the buttons too, and a bar may come with the first letter («Сохранить»): their sizes
    // are watched, not every key.
    const grows = typeof ResizeObserver === 'function' ? new ResizeObserver(() => kbWas && show()) : undefined;

    const apply = () => {
      frame = 0;
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        maxH = window.innerHeight;
      }
      // iPhone: the keyboard covers the page (visual viewport shrinks); Android: the page itself shrinks.
      const kb = editableFocused() && ((!!vv && window.innerHeight - vv.height > 100) || maxH - window.innerHeight > 150);
      const now = performance.now();
      if (kb && !kbWas) kbSince = now;
      // The bar over the keyboard away for a moment after a tap in the field: the root stays where it is (ui/keyboardBar.ts).
      if (vv) {
        const field = document.activeElement;
        const wait = waitToFollow({ kb, kbWas, sameField: field === shownFor, top: shownTop, h: shownH, nextTop: vv.offsetTop, nextH: vv.height, kbSince, tallerSince, now });
        if (wait > 0) {
          if (!tallerSince) tallerSince = now;
          window.clearTimeout(holdTimer);
          holdTimer = window.setTimeout(apply, wait + 4);
          seen = geometry();
          return;
        }
      }
      tallerSince = 0;
      window.clearTimeout(holdTimer);
      // The page back at the top first, then the root put where the visible area is now (v1.40.3): the other way round it
      // stayed where the scrolled page had it for a frame.
      if (!kb) {
        if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
        maxH = Math.max(maxH, window.innerHeight);
      }
      const shifted = !!vv && (kb || vv.offsetTop > 1);
      html.classList.toggle('kb', kb);
      html.classList.toggle('vv', shifted);
      if (shifted && vv) {
        html.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`);
        html.style.setProperty('--vv-h', `${Math.round(vv.height)}px`);
      } else {
        html.style.removeProperty('--vv-top');
        html.style.removeProperty('--vv-h');
      }
      // The field being typed into stays in sight: over the sheet's buttons, under its title (v1.135.1, ui/fieldSight.ts) — as the
      // keyboard comes, when it takes more of the screen, and from field to field.
      if (kb && (!kbWas || document.activeElement !== shownFor || (vv?.height ?? 0) < shownH - 1)) show(!kbWas);
      kbWas = kb;
      shownTop = vv?.offsetTop ?? 0;
      shownH = vv?.height ?? 0;
      shownFor = document.activeElement;
      seen = geometry();
    };
    const watch = () => {
      followFrame = 0;
      if (geometry() !== seen) apply();
      if (performance.now() < followUntil) followFrame = requestAnimationFrame(watch);
    };
    // Every frame for a while: the visible area is (or is about to be) on the move.
    const follow = () => {
      if (!vv) return;
      followUntil = performance.now() + FOLLOW_MS;
      if (!followFrame) followFrame = requestAnimationFrame(watch);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
      follow();
    };
    const heal = () => {
      if (!standalone || editableFocused() || maxH - window.innerHeight <= 4) return;
      const root = document.querySelector<HTMLElement>('.app-root');
      if (!root) return;
      const scrolls = Array.from(root.querySelectorAll<HTMLElement>('.screen-scroll, .scroll-tabs, .chip-row')).map((e) => [e, e.scrollTop, e.scrollLeft] as const);
      root.style.display = 'none';
      void root.offsetHeight;
      root.style.display = '';
      for (const [e, top, left] of scrolls) {
        e.scrollTop = top;
        e.scrollLeft = left;
      }
      schedule();
    };
    const onFocusIn = (e: FocusEvent) => {
      if (editable(e.target)) {
        grows?.disconnect();
        if (e.target instanceof HTMLTextAreaElement) grows?.observe(e.target);
        for (const c of coversOf(e.target as Element)) grows?.observe(c);
        schedule();
      } else if (!frame) frame = requestAnimationFrame(apply);
    };
    const onFocusOut = (e: FocusEvent) => {
      if (editable(e.target)) follow();
      window.clearTimeout(healTimer);
      healTimer = window.setTimeout(() => {
        apply();
        heal();
      }, 140);
    };
    // A long text in a sheet: the caret put into another line of it by a finger.
    const onCaret = () => {
      const a = document.activeElement;
      if (kbWas && a instanceof HTMLTextAreaElement && a.closest('.mantine-Modal-content')) show();
    };
    document.addEventListener('selectionchange', onCaret);
    vv?.addEventListener('resize', schedule);
    vv?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    apply();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(followFrame);
      window.clearTimeout(healTimer);
      window.clearTimeout(holdTimer);
      window.clearTimeout(showTimer);
      grows?.disconnect();
      document.removeEventListener('selectionchange', onCaret);
      vv?.removeEventListener('resize', schedule);
      vv?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      html.classList.remove('kb', 'vv');
    };
  }, []);
}
