import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoicesOf } from '../invoices';
import { newestFirst } from '../sums';
import { AskPush, Begin, beginFirst, Langs, Paste } from './begin';
import { installed, isIos } from './link';
import { setLang, start, useLive, live } from './live';
import { Cash, DayPage } from './cash';
import { Client, Debts, Owed } from './debts';
import { History } from './history';
import { Got } from './got';
import { Home } from './home';
import { InvoicePage, Invoices } from './invoices';
import { MonthPage, Receipts } from './month';
import { OpPage, Slice } from './operation';
import { MoneyContext, Sign, type Money, type Route } from './parts';
import { placeKept, renewWhenBack } from './renew';
import { motion } from './motion';
import { checkPush, clearBadge, pushState, registerWorker } from './push';
import { Settings } from './settings';
import { Stack, useNav, type Nav, type Place } from './stack';
import { textOf } from './text';
import { PaperView, Viewer } from './viewer';
import './owner.css';

/*
 * The owner's money app (v1.109, the manager: «ссылка для владельца для отслеживания финансов… открывает в браузере, устанавливает на
 * главный экран как приложение… приходит оповещение по каждой операции… четко, чисто, качественно, профессионально, быстро»).
 * It shows; the one thing written from here (v1.168) — a customer paid him straight (got.tsx). v1.112 — made anew («куча текстов… какой-то документ открыл»), with the invoices
 * given to customers (docs/design/DESIGN.md, «Приложение владельца»).
 */

const page = (r: Route) => {
  switch (r.p) {
    case 'home':
      return <Home />;
    case 'cash':
      return <Cash />;
    case 'day':
      return <DayPage d={r.d} />;
    case 'month':
      return <MonthPage m={r.m} s={r.s} />;
    case 'slice':
      return <Slice title={r.title} cap={r.cap} pick={r.pick} />;
    case 'op':
      return <OpPage k={r.k} />;
    case 'debts':
      return <Debts />;
    case 'client':
      return <Client id={r.id} who={r.who} />;
    case 'owed':
      return <Owed id={r.id} />;
    case 'history':
      return <History />;
    case 'invoices':
      return <Invoices m={r.m} />;
    case 'invoice':
      return <InvoicePage id={r.id} />;
    case 'paper':
      return <PaperView id={r.id} />;
    case 'got':
      return <Got inv={r.inv} c={r.c} />;
    case 'receipts':
      return <Receipts m={r.m} />;
    case 'settings':
      return <Settings />;
    case 'begin':
      return <BeginPage />;
    case 'photo':
      return <Viewer ids={r.ids} at={r.at} titles={r.titles} />;
  }
};
function BeginPage() {
  const nav = useNav<Route>();
  const lang = useLive((s) => s.lang);
  return <Begin t={textOf(lang)} lang={lang} onLook={() => nav.back()} />;
}

/** What a notification opens: an operation, or a day. */
const routeOf = (open: string): Route | undefined => (/^day:\d{4}-\d{2}-\d{2}$/.test(open) ? { p: 'day', d: open.slice(4) } : /^[\w:.-]{3,80}$/.test(open) ? { p: 'op', k: open } : undefined);

const flag = (k: string, store: () => Storage) => ({
  get: () => {
    try {
      return !!store().getItem(k);
    } catch {
      return false;
    }
  },
  set: () => {
    try {
      store().setItem(k, '1');
    } catch {
      // asked again next time
    }
  },
});
const looked = flag('mg-owner.look', () => sessionStorage);
const asked = flag('mg-owner.asked', () => localStorage);

function App({ first }: { first?: Route }) {
  const state = useLive((s) => s.state);
  const head = useLive((s) => s.head);
  const months = useLive((s) => s.ops);
  const inv = useLive((s) => s.inv);
  const fresh = useLive((s) => s.fresh);
  const lang = useLive((s) => s.lang);
  const key = useLive((s) => s.key);
  const me = useLive((s) => s.me);
  const push = useLive((s) => s.push);
  const lost = useLive((s) => s.lostAt !== undefined);
  const [begin, setBegin] = useState(() => !first && beginFirst() && !looked.get());
  const [ask, setAsk] = useState(() => installed() && !asked.get());
  const t = textOf(lang);
  const all = useMemo(() => newestFirst(months), [months]);
  // (a garage's server from before the invoices — their place is not there)
  const withBills = !!head?.inv;
  const bills = useMemo(() => (withBills ? invoicesOf(inv) : undefined), [withBills, inv]);
  const money = useMemo<Money | undefined>(() => (head && key ? { head, all, bills, fresh, lang, t, fileKey: key } : undefined), [head, all, bills, fresh, lang, t, key]);
  const places = useMemo<Place<Route>[]>(
    () => [
      { id: 'home', route: { p: 'home' }, name: t.tabHome, sign: Sign.home },
      { id: 'history', route: { p: 'history' }, name: t.tabHistory, sign: Sign.history },
      ...(withBills ? [{ id: 'invoices', route: { p: 'invoices' } as Route, name: t.tabInvoices, sign: Sign.invoices }] : []),
      { id: 'month', route: { p: 'month' }, name: t.tabMonth, sign: Sign.month },
    ],
    [t, withBills],
  );
  const nav = useRef<Nav<Route>>();
  const toOpen = useRef(first);
  const show = useCallback(() => {
    const r = toOpen.current;
    if (!r || !nav.current) return;
    toOpen.current = undefined;
    if (JSON.stringify(nav.current.top()) !== JSON.stringify(r)) nav.current.open(r, { now: true });
  }, []);
  const gotNav = useCallback(
    (n: Nav<Route>) => {
      nav.current = n;
      navNow = n;
      show();
    },
    [show],
  );
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const said = (e: MessageEvent) => {
      const r = routeOf(String((e.data as { open?: string } | null)?.open ?? ''));
      if (!r) return;
      toOpen.current = r;
      show();
    };
    navigator.serviceWorker.addEventListener('message', said);
    return () => navigator.serviceWorker.removeEventListener('message', said);
  }, [show]);
  // Allowed before — still there (an iPhone loses it without a word).
  const told = me?.on;
  useEffect(() => void (push && checkPush()), [push, told, key]);

  if (state === 'no-link') return <Paste t={t} lang={lang} />;
  if (state === 'unknown' || state === 'off') return <Paste t={t} lang={lang} wrong={state} key={state} />;
  if (begin)
    return (
      <Begin
        t={t}
        lang={lang}
        onLook={() => {
          looked.set();
          setBegin(false);
        }}
      />
    );
  if (!money) return lost ? <Lost /> : <Opening />;
  if (ask && me && pushState() === 'can')
    return (
      <AskPush
        t={t}
        lang={lang}
        onDone={() => {
          asked.set();
          setAsk(false);
        }}
      />
    );
  return (
    <MoneyContext.Provider value={money}>
      <Stack<Route> places={places} render={page} onNav={gotNav} />
    </MoneyContext.Provider>
  );
}

/** The very first opening, the money on its way: the places of the first screen, still. */
function Opening() {
  return (
    <div className="page opening" aria-busy>
      <div className="bar" />
      <i className="w1" />
      <i className="w2" />
      <div>
        <i />
        <i />
      </div>
      <i className="w3" />
      <i className="w4" />
    </div>
  );
}
function Lost() {
  const lang = useLive((s) => s.lang);
  const t = textOf(lang);
  return (
    <div className="page">
      <header className="bar" data-root>
        <span className="end">
          <Langs lang={lang} />
        </span>
      </header>
      <div className="none">
        <span className="tile big">{Sign.globe}</span>
        <b>{t.cannotReach}</b>
        <p>{t.cannotReachSay}</p>
      </div>
    </div>
  );
}

/** The size of text he set on his iPhone (Settings → Display → Text Size): the whole app in it, within what the screens hold. */
function textSize() {
  if (!isIos()) return;
  const probe = document.createElement('span');
  probe.style.font = '-apple-system-body';
  document.body.append(probe);
  const px = parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  if (!(px > 10)) return;
  const size = Math.min(22, Math.max(16, px));
  document.documentElement.style.fontSize = `${size}px`;
  // (so large on so narrow a phone that a row no longer holds what it holds elsewhere: it takes one line more)
  document.documentElement.toggleAttribute('data-big', innerWidth / size < 18);
}

/**
 * The app on an iPhone's Home Screen keeps the page as short as the keyboard made it, after the keyboard is gone (WebKit; the garage's own
 * app met it, ui/stack.tsx): the bar stood over an empty band. Drawn anew, the page has its height back.
 */
function afterKeyboard() {
  if (!isIos() || !installed()) return;
  let w = 0;
  let h = 0;
  const size = () => {
    if (innerWidth !== w) h = 0;
    w = innerWidth;
    h = Math.max(h, innerHeight);
  };
  size();
  addEventListener('resize', size);
  const heal = async () => {
    // (drawn anew, a screen on its way would jump)
    await motion.still();
    if (document.activeElement?.matches('input')) return;
    scrollTo(0, 0);
    if (h - innerHeight <= 4) return;
    const app = document.getElementById('app')!;
    const at = [...app.querySelectorAll('.scroll')].map((e) => [e, e.scrollTop] as const);
    app.style.display = 'none';
    void app.offsetHeight;
    app.style.display = '';
    for (const [e, y] of at) e.scrollTop = y;
  };
  document.addEventListener('focusout', () => {
    setTimeout(() => void heal(), 140);
    setTimeout(() => void heal(), 600);
  });
}

/** Where he is: a new version of the app opens on the same screen. */
let navNow: Nav<Route> | undefined;

const open = routeOf(new URLSearchParams(location.search).get('open') ?? '') ?? placeKept();
document.documentElement.lang = live().lang;
if (!/^(en|ru)$/.test(live().lang)) setLang('en');
textSize();
afterKeyboard();
clearBadge();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  clearBadge();
  textSize();
});
// (two fingers would enlarge the page itself in Safari; a photo has its own way closer)
document.addEventListener('gesturestart', (e) => e.preventDefault());
void start();
void registerWorker();
renewWhenBack(() => navNow?.top());
createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <App first={open} />
  </StrictMode>,
);
