import { IconCar, IconPinnedFilled, IconStarFilled } from '@tabler/icons-react';
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ContextType, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { NavigationType, parsePath, Route, Router, Routes, UNSAFE_LocationContext, UNSAFE_RouteContext, useNavigate, type Navigator, type To } from 'react-router-dom';
import type { Phase } from '../../domain/flow';
import { prefetchBundle, type OrderBundle } from '../../services/orders';
import { onNewsHere, seeNewsOf } from '../../services/news';
import { clientLocked, useClientLock } from '../../ui/clientLock';
import { MediaImage, Money, PlateText } from '../../ui/components';
import { activePaneId, DeskPaneContext, OWN_ARROWS, sheetOpen, useDeskPane, type DeskPaneInfo } from '../../ui/desk';
import { carInFront } from '../../ui/deskBoard';
import { deskTabs, useDeskTab } from '../../ui/deskTabs';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { useLang } from '../../ui/hooks';
import { StockCar } from '../../ui/StockCar';
import { JobPage } from '../job/JobPage';
import { statusTime } from '../job/phase';
import { DueSign, MarkSigns, toneVars, whoOf, type DeskJob, type OnMenu } from './deskParts';
import { jobFacts } from './jobFacts';
import { QueueBadge } from './QueueSheet';

/*
 * «Список и машина» (v1.125 — the owner had three designs of the PC's board made and chose: «Вариант 1 / Перенесу список слева и заказ
 * справа; телефон не изменится»): the cars down the left, the chosen one's job at the right. To look at a car, to add a line, to send
 * the quote he no longer leaves the board: a click on a car, and its job is there.
 *
 * - The list: a line a car, three rows of its facts — the car and its sum; the plate, whose it is, what waits on it; where it stands
 *   and since when, what is being done, the time promised. A click (or ↑ ↓) — that car's job at the right; a double click, Enter on the
 *   chosen one — the job as a screen of its own; a right click — the same menu as a card's.
 * - The job is the job's own screen (JobPage) in a layout for this place (`DeskPaneInfo.panel`): every line, sheet, tab and button of
 *   it works here as there — nothing is written twice. It has a router of its own: its tab and its group of lines are its address;
 *   anywhere else it goes (the customer, a paper, the chat) opens in this window, as from the board.
 * - The board does not jump under the hand: a car looked at here is not put first (as one opened is), and a car whose turn has
 *   changed — the quote sent from «Мне» — leaves the list, its job stays at the right until another is chosen.
 * - Nothing acts on a car nobody chose: when the board itself puts the next one in place (the car before it handed over), its main
 *   button waits a moment — it stands where the finger has just pressed. «Отменить» — the car that went is at the right again.
 * - Half a window (< 1040 px): the list alone, a click opens the job. Not while a sheet of the job is open or a voice note is being
 *   recorded; and behind another tab nothing of it changes.
 */

/** Narrower than this there is no room for both (the lines' column, the total beside the main button): the list alone. */
const BOTH = 1040;
/** The next car came by itself: its main button waits this long (as a step of the job just changed — `useFreshStep`). */
const FRESH = 1200;
/** A car stood at the right this long — its news is read (↓ held passes by). */
const READ = 600;
/** A car that went and is back within this time was brought back by «Отменить» (the toast stands 8 s). */
const BACK = 15_000;

/** The car chosen in each window's board, and the tab it was seen on: kept while the app is open (back from a job — the same car). */
const chosen = new Map<string, { id: string; tab: string }>();

export function BoardSplit({
  jobs,
  board,
  tab,
  covers,
  tick,
  important,
  pinned,
  ranks,
  onMenu,
}: {
  /** The cars of the tab, in the board's order. */
  jobs: DeskJob[];
  /** Every car on the board: the chosen one stays at the right while it is here. */
  board: DeskJob[];
  tab: string;
  covers?: Map<string, string>;
  tick: number;
  important: string[];
  pinned: string[];
  ranks: Map<string, number>;
  onMenu: OnMenu;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const outer = useDeskPane();
  const deskTab = useDeskTab();
  const place = `${deskTab}:${outer?.side ? 'side' : ''}`;
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    let later = 0;
    const read = () => {
      window.clearTimeout(later);
      const w = Math.round(el.getBoundingClientRect().width);
      // (Another tab in front: this one is hidden, not narrow — its job stays, with what is typed and recorded in it.)
      if (!w) return;
      if (w < BOTH && (sheetOpen() || el.querySelector('.recording'))) return void (later = window.setTimeout(read, 400));
      setWide(w);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => (window.clearTimeout(later), ro.disconnect());
  }, []);
  // A job shown to its customer: its own screen, never one with the other cars beside it.
  const locked = useClientLock();
  const both = wide >= BOTH && !locked;

  const ids = jobs.map((j) => j.b.order.id);
  const onBoard = new Set(board.map((j) => j.b.order.id));
  const [want, setWant] = useState<string | undefined>(() => chosen.get(place)?.id);
  // (back by «Долги» or from the cards on another tab — as another tab)
  const [wasTab, setWasTab] = useState(() => chosen.get(place)?.tab ?? tab);
  /** Chosen, or touched at the right, by hand: its news is read; the car the board shows by itself is read by nobody yet. */
  const [hand, setHand] = useState<string>();
  /** The board has just put another car in place of one that went. */
  const [fresh, setFresh] = useState(false);
  // The list as it stood, and whether the car was on the board (a copy made a moment ago is not yet).
  const was = useRef<{ ids: string[]; met: boolean }>({ ids, met: true });
  const shown = carInFront({ want, met: was.current.met || (!!want && onBoard.has(want)), board: onBoard, list: ids, was: was.current.ids });
  // Another tab: its own first car, unless the chosen one is in it too.
  if (wasTab !== tab) {
    setWasTab(tab);
    if (ids.length && !(shown && ids.includes(shown))) setWant(ids[0]);
  }
  // Where the chosen car stood in the list last: once it has left it, ↑ ↓ go on from there.
  const lastAt = useRef(0);
  // The car that went from the board while it was at the right.
  const gone = useRef<{ id: string; tab: string; at: number }>();
  useEffect(() => {
    was.current = { ids, met: was.current.met || (!!shown && onBoard.has(shown)) };
    if (shown && ids.includes(shown)) lastAt.current = ids.indexOf(shown);
    if (shown) chosen.set(place, { id: shown, tab });
    else chosen.delete(place);
    const went = gone.current;
    if (went && onBoard.has(went.id)) {
      gone.current = undefined;
      if (went.id !== shown && went.tab === tab && Date.now() - went.at < BACK) return setFresh(true), setWant(went.id);
    }
    if (shown === want) return;
    if (want && !onBoard.has(want)) gone.current = { id: want, tab, at: Date.now() };
    if (want && shown) setFresh(true);
    setWant(shown);
  });
  useEffect(() => {
    if (!fresh) return;
    const wait = window.setTimeout(() => setFresh(false), FRESH);
    return () => window.clearTimeout(wait);
  }, [fresh, shown]);

  // The last click was in the job: ↑ ↓ scroll it.
  const inJob = useRef(false);
  /** `made` — a copy of a moment ago, the board has not read it yet. */
  const choose = useCallback(
    (id: string, made = false) => {
      // («Отменить» of a copy tapped when the board is not on the screen any more: the job it was made from, as its own screen)
      if (!box.current) return navigate(`/orders/${id}`, { replace: true });
      was.current = { ...was.current, met: !made };
      gone.current = undefined;
      inJob.current = false;
      setWant(id);
      setHand(id);
      setFresh(false);
    },
    [navigate],
  );
  const open = useCallback((id: string, search = '') => navigate(`/orders/${id}${search}`), [navigate]);
  const here = useRef(onBoard);
  here.current = onBoard;
  const now = useRef({ shown, both });
  now.current = { shown, both };
  const onRow = useCallback(
    (id: string, e: MouseEvent) => {
      // (Enter on the car already at the right: the job as its own screen — a click there changes nothing)
      if (!now.current.both || (e.detail === 0 && now.current.shown === id)) open(id);
      else if (now.current.shown !== id) choose(id);
      else (setHand(id), (inJob.current = false));
    },
    [choose, open],
  );
  const isHere = useCallback((id: string) => here.current.has(id), []);
  const onTwice = useCallback((id: string) => now.current.both && open(id), [open]);

  // ↑ ↓ along the list — from it, or from nowhere (in the job they are the job's: its lines scroll, its fields).
  const step = useRef<(by: 1 | -1) => boolean>(() => false);
  step.current = (by) => {
    if (!ids.length) return false;
    const at = shown ? ids.indexOf(shown) : -1;
    // (Gone from the list: ↓ — the car that took its place, ↑ — the one before.)
    const to = Math.min(ids.length - 1, Math.max(0, at >= 0 ? at + by : by > 0 ? lastAt.current : lastAt.current - 1));
    const row = list.current?.querySelector<HTMLElement>(`[data-row="${ids[to]}"]`);
    if (to !== at) {
      prefetchBundle(ids[to]);
      choose(ids[to]);
    }
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
    return true;
  };
  const pane = outer?.id;
  useEffect(() => {
    if (!both) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (deskTab !== deskTabs().active || (pane && pane !== activePaneId()) || sheetOpen() || clientLocked()) return;
      const el = document.activeElement;
      if (el && el !== document.body && !list.current?.contains(el) && (el.matches(OWN_ARROWS) || !!el.closest('.jp, [role="dialog"], [role="menu"]'))) return;
      // (The button clicked there is gone with its line's step, the focus with it: the job's still.)
      const lines = inJob.current && (!el || el === document.body) ? box.current?.querySelector<HTMLElement>('.jp-scroll') : null;
      if (lines) {
        lines.focus({ preventScroll: true });
        lines.scrollBy({ top: e.key === 'ArrowDown' ? 40 : -40 });
        return e.preventDefault();
      }
      if (step.current(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [both, deskTab, pane]);
  // The chosen car in sight when the board opens (back from another screen).
  useEffect(() => {
    if (both) list.current?.querySelector('[data-row][data-on]')?.scrollIntoView({ block: 'nearest' });
  }, [both]);

  // The line answers the click at once, the job follows (↓ held: the cars passed by are not drawn).
  const inPanel = useDeferredValue(both ? shown : undefined);
  // The news about the car at the right is known once a person has it there («Зам» does not say it again) — and what comes meanwhile.
  useEffect(() => {
    if (!inPanel || inPanel !== hand) return;
    const read = () => void seeNewsOf(inPanel).catch(() => undefined);
    const wait = window.setTimeout(read, READ);
    const off = onNewsHere((n) => n.url === `#/orders/${inPanel}` && deskTab === deskTabs().active && read());
    return () => (window.clearTimeout(wait), off());
  }, [inPanel, hand, deskTab]);
  // Pressed in the job itself (its sheets are its children in React only): a person has it — and the car that went is not waited for.
  const onPress = (e: ReactPointerEvent<HTMLElement>) => {
    if (fresh) return;
    setHand(inPanel);
    if (e.currentTarget.contains(e.target as Node)) gone.current = undefined;
  };
  // A click in it gives it the keys: ↑ ↓, PageDown, Space scroll its lines wherever the click was (a tab, the car's facts, the total).
  const onJob = (e: MouseEvent<HTMLElement>) => {
    const job = e.currentTarget;
    if (!e.detail || !job.contains(e.target as Node)) return;
    inJob.current = true;
    const el = document.activeElement;
    if (el && el !== document.body && (el.matches(OWN_ARROWS) || !job.contains(el))) return;
    job.querySelector<HTMLElement>('.jp-scroll')?.focus({ preventScroll: true });
  };
  const stars = useMemo(() => new Set(important), [important]);
  const pins = useMemo(() => new Set(pinned), [pinned]);
  return (
    <div className="dsplit" ref={box} data-both={both || undefined}>
      <div className="dsplit-list" ref={list} role="group" aria-label={t('deskBoard.cars')} data-split-list>
        {jobs.map((j) => {
          const id = j.b.order.id;
          return <SplitRow key={id} b={j.b} phase={j.phase} lang={lang} tick={tick} cover={covers?.get(id)} on={both && id === shown} important={stars.has(id)} pinned={pins.has(id)} queue={ranks.get(id)} onRow={onRow} onTwice={onTwice} onMenu={onMenu} />;
        })}
        {!jobs.length && <p className="dsplit-none">{t('deskBoard.empty')}</p>}
      </div>
      {both && (
        <section className="dsplit-job" aria-label={t('order.title')} data-split-job={inPanel} data-fresh={fresh || undefined} onPointerDownCapture={onPress} onClickCapture={onJob}>
          {inPanel && <JobPanel key={inPanel} id={inPanel} outer={outer} onOpen={open} onChoose={choose} onBoard={isHere} />}
        </section>
      )}
    </div>
  );
}

type RowProps = {
  b: OrderBundle;
  phase: Phase;
  lang: ReturnType<typeof useLang>;
  cover?: string;
  /** Changes every few minutes: "how long" and "late" move on. */
  tick: number;
  on: boolean;
  important: boolean;
  pinned: boolean;
  queue?: number;
  onRow: (id: string, e: MouseEvent) => void;
  onTwice: (id: string) => void;
  onMenu: OnMenu;
};

/** A car of the list. */
const SplitRow = memo(function SplitRow({ b, phase, lang, cover, on, important, pinned, queue, onRow, onTwice, onMenu }: RowProps) {
  const { t } = useTranslation();
  const f = jobFacts(b, phase, lang, t);
  const id = b.order.id;
  return (
    <button
      type="button"
      className="dsplit-row"
      data-row={id}
      data-on={on || undefined}
      aria-current={on || undefined}
      data-route={`/orders/${id}`}
      onPointerDown={() => prefetchBundle(id)}
      onClick={(e) => onRow(id, e)}
      onDoubleClick={() => onTwice(id)}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ b, phase, st: f.st }, { x: e.clientX, y: e.clientY });
      }}
    >
      <span className="dsplit-pic">
        {cover ? (
          <MediaImage id={cover} h={60} w={88} radius="0" />
        ) : (
          <>
            <IconCar size={28} stroke={1.5} aria-hidden />
            <StockCar make={b.vehicle.make} model={b.vehicle.model} />
          </>
        )}
        {queue ? <QueueBadge n={queue} className="dsplit-queue" /> : null}
      </span>
      <span className="dsplit-facts">
        <span className="dsplit-line">
          <span className="dsplit-name dt-clip">{f.name}</span>
          {f.amount > 0 && (
            <span className="dsplit-sum">
              <Money fils={f.amount} fw={600} />
            </span>
          )}
        </span>
        <span className="dsplit-line">
          <PlateText plate={b.vehicle.plate} size="xs" />
          <span className="dsplit-who dt-clip">{whoOf(b)}</span>
          <MarkSigns f={f} phase={phase} t={t} />
          {important && <IconStarFilled size={13} className="dsplit-star" role="img" aria-label={t('deskBoard.important')} />}
          {pinned && <IconPinnedFilled size={13} className="dsplit-pin" role="img" aria-label={t('deskBoard.pinned')} />}
        </span>
        <span className="dsplit-line">
          <span className="dsplit-step tnum" data-late={f.late || undefined} style={toneVars(f.tone)} data-status={f.st.kind}>
            <span className="dt-clip">{f.stepName}</span>
            <span className="dsplit-time"> · {statusTime(f.st, lang, t, f.booked)}</span>
          </span>
          <span className="dsplit-what">
            <span className="dt-clip">{f.what}</span>
          </span>
          <DueSign f={f} t={t} />
        </span>
      </span>
    </button>
  );
});

/**
 * The job at the right: its own screen with a router of its own. Its address is only its tab and its group of lines; whatever else it
 * goes to is this window's — but another car of the board, which is chosen in the list, and the board itself, which is here already.
 */
const JobPanel = memo(function JobPanel({
  id,
  outer,
  onOpen,
  onChoose,
  onBoard,
}: {
  id: string;
  outer: DeskPaneInfo | null;
  onOpen: (id: string, search?: string) => void;
  /** `made` — a copy of a moment ago, the board has not read it yet. */
  onChoose: (id: string, made?: boolean) => void;
  onBoard: (id: string) => boolean;
}) {
  const go = useNavigate();
  const [search, setSearch] = useState('');
  const query = useRef(search);
  query.current = search;
  // (an «Отменить» tapped when another car is at the right: the window goes there, as from any screen left behind)
  const here = useRef(true);
  useEffect(() => ((here.current = true), () => void (here.current = false)), []);
  const window_ = useRef(go);
  window_.current = go;
  const navigator = useMemo<Navigator>(() => {
    const path = (to: To) => (typeof to === 'string' ? parsePath(to) : to);
    const move = (to: To, state: unknown, replace: boolean) => {
      const { pathname = '/', search: q = '' } = path(to);
      const job = /^\/orders\/([^/]+)$/.exec(pathname)?.[1];
      if (here.current && job === id) return setSearch(q);
      if (here.current && pathname === '/') return;
      if (here.current && job && !q && onBoard(job)) return onChoose(job);
      window_.current(to, { state, replace: replace && !here.current });
    };
    return {
      createHref: (to) => {
        const p = path(to);
        return `#${p.pathname ?? ''}${p.search ?? ''}`;
      },
      go: () => undefined,
      push: (to, state) => move(to, state, false),
      replace: (to, state) => move(to, state, true),
    };
  }, [id, onChoose, onBoard]);
  const location = useMemo(() => ({ pathname: `/orders/${id}`, search, hash: '', state: null, key: `panel-${id}` }), [id, search]);
  // Its keys act with the board's: the same half of the window, the same tab (no half — '' asks nothing).
  const pane = useMemo<DeskPaneInfo>(() => ({ id: outer?.id ?? '', side: outer?.side, panel: { open: () => onOpen(id, query.current), choose: (other) => onChoose(other, true) } }), [outer?.id, outer?.side, id, onOpen, onChoose]);
  return (
      <DeskPaneContext.Provider value={pane}>
        <UNSAFE_LocationContext.Provider value={null as unknown as ContextType<typeof UNSAFE_LocationContext>}>
          <UNSAFE_RouteContext.Provider value={{ outlet: null, matches: [], isDataRoute: false }}>
            <Router location={location} navigator={navigator} navigationType={NavigationType.Replace}>
              <ErrorBoundary resetKey={id}>
                <Routes>
                  <Route path="/orders/:id" element={<JobPage />} />
                </Routes>
              </ErrorBoundary>
            </Router>
          </UNSAFE_RouteContext.Provider>
        </UNSAFE_LocationContext.Provider>
      </DeskPaneContext.Provider>
  );
});
