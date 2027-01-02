import { Kbd, MantineProvider, Popover, UnstyledButton } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { useHotkeys } from '@mantine/hooks';
import { notifications, Notifications } from '@mantine/notifications';
import {
  IconArrowRight,
  IconBell,
  IconBattery2,
  IconFolder,
  IconStethoscope,
  IconBrandWhatsapp, IconCalendarCheck,
  IconCash,
  IconExternalLink,
  IconInfoCircle,
  IconLayoutColumns,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLayoutKanban,
  IconPackage,
  IconPalette,
  IconPlus,
  IconSearch,
  IconSettings,
  IconTruck,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ContextType, type CSSProperties, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { HashRouter, Link, MemoryRouter, Navigate, Route, Routes, UNSAFE_LocationContext, UNSAFE_RouteContext, useLocation, useNavigate, useNavigationType, type Location } from 'react-router-dom';
import { ClaimPage } from './features/claims/ClaimPage';
import { setRouteOpener } from './ui/openRoute';
import { BoardPage } from './features/board/BoardPage';
import { CustomerAboutPage, CustomerPage } from './features/customers/CustomerPage';
import { CustomersPage } from './features/customers/CustomersPage';
import { VehiclePage } from './features/customers/VehiclePage';
import { ServicePlanPage } from './features/service/ServicePlanPage';
import { WarrantiesPage } from './features/warranty/WarrantiesPage';
import { DocsPage } from './features/docs/DocsPage';
import { DiagnosticPage } from './features/diagnostics/DiagnosticPage';
import { DiagnosticsPage } from './features/diagnostics/DiagnosticsPage';
import { InventoryPage } from './features/parts/Inventory';
import { MoneyPage } from './features/money/MoneyPage';
import { DebtPaymentsPage } from './features/money/DebtPayments';
import { MoneyTrackerPage } from './features/money/tracker/TrackerPage';
import { PapersPage } from './features/money/Papers';
import { CustomerMonthsPage } from './features/money/CustomerMonths';
import { StaffPage } from './features/money/StaffPage';
import { JobPage } from './features/job/JobPage';
import { MoreRoute } from './features/more/MoreRoute';
import { GarageNotesPage } from './features/more/GarageNotes';
import { TodoPage } from './features/todo/TodoPage';
import { ZamPage } from './features/zam/ZamPage';
import { NotifyPage } from './features/notify/NotifyPage';
import { NewOrderPage } from './features/orders/NewOrderPage';
import { PartsPage } from './features/parts/PartsPage';
import { SearchPage } from './features/search/SearchPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { WaAutoPage } from './features/whatsapp/WaAutoPage';
import { WaSetupPage } from './features/whatsapp/WaSetupPage';
import { WhatsAppPage } from './features/whatsapp/WhatsAppPage';
import { refreshWa, waNever } from './services/whatsapp';
import { WaCount } from './ui/WaCount';
import { AppearanceControls, useStatusBarColor } from './ui/Appearance';
import { useResolvedScheme } from './ui/scheme';
import { Celebration, Logo, Tip, undoLast } from './ui/components';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { useLang, usePhone, useSettings } from './ui/hooks';
import { PwaUpdater } from './ui/pwa';
import { useBackClosesSheets } from './ui/backCloses';
import { useKeyboardHarmony } from './ui/keyboardHarmony';
import { useEscapeClosesTopSheet } from './ui/escapeTop';
import { useSheetSwipe } from './ui/sheetSwipe';
import { NoteSections } from './ui/recentSections';
import { PhoneStack, useScreenTitle, useViewportSync } from './ui/stack';
import { DeskContext, DeskKeys, DeskMenu, DeskPaneContext, MOD_KEY, OWN_ARROWS, deskPage, deskScreenKey, setActivePane, sheetOpen, useDeskShell, useDeskWheel, type DeskPaneInfo } from './ui/desk';
import { DeskTips } from './ui/deskTips';
import { setDeskSideOpen, useDeskSideOpen } from './ui/deskRail';
import { SelectionTranslate } from './ui/SelectionTranslate';
import { bornAt, closeTab, DeskTabContext, deskTabs, focusTab, MAIN_TAB, moveTab, noteTab, openTab, scrollOfTab, useDeskTab, useDeskTabs, type DeskTab } from './ui/deskTabs';
import { clampTwinAt, closeTwin, forgetTwins, halfKey, handTwin, keepTwinPath, openBeside, openTwin, setTwinAt, twinNow, useHalfGo, useTwin, useTwinAt, whereIs } from './ui/deskTwin';
import { DeskPalette } from './features/search/DeskPalette';
import { TabBar } from './ui/tabBar';
import { UnsavedGuard } from './ui/unsaved';
import { cssResolver, themeFor } from './ui/theme';
import { useRestoreReport } from './features/settings/RestoreModal';
import { QuickNewButton, QuickPlus } from './features/quick/QuickActions';
// The developer's feedback tool (temporary): removed with src/devtools/feedback and this line and the one below.
import { FeedbackTool } from './devtools/feedback';
import { AiNotices } from './features/ai/AiNotices';
import { PartsStatsPage } from './features/parts/PartsStatsPage';
import { ZamSays } from './features/zam/ZamSays';
import { ZamSide } from './features/zam/ZamCorner';
import { PdfViewerHost } from './ui/PdfViewer';
import { WaConfirm } from './features/whatsapp/WaConfirm';
import { useWaDeskAlerts } from './features/whatsapp/waAlerts';
import { setWindowTitle } from './ui/windowTitle';
import { useClientLockGuard } from './ui/clientLock';
import { feature, PRODUCT } from './product';
import { GarageNameAsk } from './features/start/GarageNameAsk';
import { GarageStep, useGarageStep } from './features/start/GarageStep';

/** Every screen of the app, for a given location (the phone renders two at once while you go back). */
function AppRoutes({ location }: { location: Location }) {
  return (
    <Routes location={location}>
      <Route path="/" element={<BoardPage />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/orders/new" element={<NewOrderPage />} />
      <Route path="/orders/:id" element={<JobPage />} />
      {/* The check-in act's photo screen is gone (v0.21: the job card is the inspection): its address — a history
          entry, a page left open before the update — shows its job, as the invoice's does (no redirect: Back stays a
          plain step back). */}
      <Route path="/orders/:id/intake" element={<JobPage />} />
      <Route path="/orders/:id/invoice" element={<JobPage />} />
      <Route path="/orders/:id/claim" element={<ClaimPage />} />
      {/* v0.38–v0.81: the job's suppliers' screen; v0.82 (#21) — gone, its sheet is «Поставщики» under the lines: an old
          address shows the job. */}
      <Route path="/orders/:id/suppliers" element={<JobPage />} />
      <Route path="/customers" element={<CustomersPage />} />
      <Route path="/customers/:id" element={<CustomerPage />} />
      <Route path="/customers/:id/about" element={<CustomerAboutPage />} />
      <Route path="/vehicles/:id" element={<VehiclePage />} />
      {/* v1.16: the cars' regular services due — by customer, one message for a company's cars */}
      <Route path="/service" element={<ServicePlanPage />} />
      {/* v1.75: the batteries' warranty cards */}
      <Route path="/warranties" element={<WarrantiesPage />} />
      {/* v1.101: the customers' documents (note №99) */}
      <Route path="/docs" element={<DocsPage />} />
      {/* v1.102: the LAUNCH scanner's diagnostics */}
      <Route path="/diagnostics" element={<DiagnosticsPage />} />
      <Route path="/diagnostics/:id" element={<DiagnosticPage />} />
      <Route path="/parts" element={<PartsPage />} />
      {/* v1.133: the head's figures of the parts' confirmations, behind his PIN */}
      <Route path="/parts/checks" element={<PartsStatsPage />} />
      <Route path="/parts/count" element={<InventoryPage />} />
      <Route path="/money" element={<MoneyPage />} />
      <Route path="/money/payments" element={<DebtPaymentsPage />} />
      <Route path="/money/tracker" element={<MoneyTrackerPage />} />
      {/* v1.118: what a figure of its overview is made of — a screen over it, «Назад» comes back to the figure and its days. */}
      <Route path="/money/tracker/list" element={<MoneyTrackerPage list />} />
      {/* v0.22–v1.117: a report of its own; v1.118 (#138) — gone, all of it is in the Money Tracker: an old address (a PC's
          tab, a history entry) shows it on the same days. */}
      <Route path="/reports" element={<MoneyTrackerPage />} />
      <Route path="/money/papers" element={<PapersPage />} />
      <Route path="/money/months" element={<CustomerMonthsPage />} />
      <Route path="/money/staff/:id" element={<StaffPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      {/* v1.108–v1.155: a screen of all the sections; v1.156 (№31) — a menu over the board: an old address opens it there. */}
      <Route path="/more" element={<MoreRoute />} />
      <Route path="/notes" element={<GarageNotesPage />} />
      {/* v1.64: the day's things to do — from WhatsApp's messages (AI) and typed */}
      <Route path="/todo" element={<ZamPage />} />
      <Route path="/todo/all" element={<TodoPage />} />
      <Route path="/notify" element={<NotifyPage />} />
      {/* v0.78: the garage's WhatsApp — its chats, a chat, its setup (the server is a linked device of the account). */}
      <Route path="/whatsapp" element={waNever() ? <Navigate to="/" replace /> : <WhatsAppPage />} />
      <Route path="/whatsapp/chat/:id" element={waNever() ? <Navigate to="/" replace /> : <WhatsAppPage />} />
      <Route path="/whatsapp/setup" element={waNever() ? <Navigate to="/" replace /> : <WaSetupPage />} />
      <Route path="/whatsapp/auto" element={waNever() ? <Navigate to="/" replace /> : <WaAutoPage />} />
      <Route path="*" element={<BoardPage />} />
    </Routes>
  );
}

/* ---------------- PC ---------------- */

/**
 * The sidebar's search (v0.42): it looks like a field, a click — or Ctrl+K, or «/» from anywhere (by the keys' places, so
 * the Russian layout works too) — opens the search over the window (DeskPalette): a plate, a name, a phone, a VIN.
 */
function SideSearch() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useHotkeys([
    ['/', () => !sheetOpen() && setOpen(true), { preventDefault: true, usePhysicalKeys: true }],
    ['mod+K', () => setOpen((o) => !o), { preventDefault: true, usePhysicalKeys: true }],
  ]);
  return (
    <>
      <UnstyledButton className="desk-search-btn" aria-label={t('search.placeholder')} onClick={() => setOpen(true)}>
        <IconSearch size={16} stroke={2} aria-hidden />
        <span>{t('nav.search')}</span>
        <Kbd size="xs">{MOD_KEY} K</Kbd>
      </UnstyledButton>
      <DeskPalette opened={open} onClose={() => setOpen(false)} />
    </>
  );
}

const NAV_GROUPS = [
  {
    key: 'nav.groupWork',
    items: [
      { to: '/', icon: IconLayoutKanban, key: 'nav.board', end: true },
      { to: '/customers', icon: IconUsers, key: 'nav.customers' },
      // v1.16: the cars' regular services due
      { to: '/service', icon: IconCalendarCheck, key: 'service.title' },
      // v1.75: the batteries' warranty cards
      { to: '/warranties', icon: IconBattery2, key: 'warranty.title' },
      // v1.101: the customers' documents — a passing, an insurance… found again
      { to: '/docs', icon: IconFolder, key: 'docs.title' },
      // v1.102: the LAUNCH scanner's diagnostics
      ...(feature('launchScanner') ? [{ to: '/diagnostics', icon: IconStethoscope, key: 'scan.title' }] : []),
      { to: '/parts', icon: IconPackage, key: 'nav.parts' },
      { to: '/parts?tab=suppliers', icon: IconTruck, key: 'nav.suppliers' },
      // v1.88 (notes #72, #73): no «Заметки» and «Снимки» in the PC's menu — the garage's notes and the shots are reached from the
      // «＋» camera and Ctrl K; on a phone — not at all (v1.108).
      // The garage's WhatsApp (v0.78): its chats beside the work.
      { to: '/whatsapp', icon: IconBrandWhatsapp, key: 'nav.whatsapp' },
    ],
  },
  {
    key: 'nav.groupMoney',
    items: [
      { to: '/money', icon: IconCash, key: 'nav.money' },
    ],
  },
  {
    key: 'nav.groupSystem',
    items: [
      // What the phone is notified of, and the reminders (v0.74).
      { to: '/notify', icon: IconBell, key: 'notify.title' },
      { to: '/settings', icon: IconSettings, key: 'nav.settings' },
    ],
  },
];

/** The language, the theme, the accent: once set, rarely touched — behind one button at the sidebar's foot (v0.42). */
function AppearanceButton() {
  const { t } = useTranslation();
  return (
    <Popover position="right-end" offset={14} width={372} shadow="lg" radius="lg" withinPortal trapFocus returnFocus>
      <Popover.Target>
        <UnstyledButton className="desk-side-btn" aria-label={t('app.appearance')}>
          <IconPalette size={18} stroke={1.9} aria-hidden />
          <span>{t('app.appearance')}</span>
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown className="desk-appearance">
        <div className="desk-pop-title">{t('app.appearance')}</div>
        <AppearanceControls />
      </Popover.Dropdown>
    </Popover>
  );
}

/**
 * PC sidebar (v0.42): a panel floating at the window's left edge, as on a Mac — the garage (its logo and name),
 * search, «Новый заказ», the sections, and at the foot «Зам», the second screen and the appearance. No cash row (note #84,
 * 19/12: «зачем тут 2 кнопки денег, убери эту» — «Деньги» above it is the one way in).
 */
function SideNav() {
  const { t } = useTranslation();
  const location = useLocation();
  // Every tab splits its own window (v1.43): the button is the tab in front's.
  const tab = useDeskTab();
  const twinOpen = !!useTwin(tab);
  const settings = useSettings();
  // WhatsApp messages waiting to be read (v0.78): a number beside its item — its own component (v0.80.2): the menu does not
  // draw again at each message.
  // "Parts" and "Suppliers" share a route: highlight by the tab, not just the path.
  const isActive = (to: string, end?: boolean) => {
    const [path, query] = to.split('?');
    const at = placeOf(location.pathname);
    if (end ? at !== path : !at.startsWith(path)) return false;
    if (path === '/parts') return (query ?? '') === (location.search.includes('tab=suppliers') ? 'tab=suppliers' : '');
    return true;
  };
  return (
    <>
      <Link to="/" className="desk-brand" aria-label={t('nav.board')} data-route="/">
        {settings?.logoDataUrl ? (
          <>
            <span className="desk-brand-logo">
              <img src={settings.logoDataUrl} alt="" />
            </span>
            <span className="desk-brand-name">{settings.name || PRODUCT.name}</span>
          </>
        ) : (
          <Logo size={30} />
        )}
      </Link>
      <SideSearch />
      <QuickNewButton />
      <div className="desk-nav">
        {NAV_GROUPS.map((g) => (
          <div key={g.key} className="desk-nav-group">
            {/* (v1.118: «Деньги» is alone in its group — «Деньги» over «Деньги» says nothing.) */}
            {g.items.length > 1 && <div className="nav-group">{t(g.key)}</div>}
            {g.items.filter(({ to }) => to !== '/whatsapp' || !waNever()).map((s) => {
              const on = isActive(s.to, s.end);
              return (
                <Link key={s.to} to={s.to} className="desk-nav-item" data-active={on || undefined} aria-current={on ? 'page' : undefined} data-route={s.to}>
                  <s.icon size={18} stroke={1.9} aria-hidden />
                  <span>{t(s.key)}</span>
                  {s.to === '/whatsapp' && <WaCount className="desk-nav-count tnum" />}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      <div className="desk-side-foot">
        {/* v1.82: the garage's assistant — its stories, the day's things behind them */}
        <ZamSide active={location.pathname.startsWith('/todo')} />
        {/* A second screen beside this one (v0.80.3): opened from anywhere, closed by its own «×». */}
        <UnstyledButton className="desk-side-btn" onClick={() => (twinOpen ? closeTwin(tab) : openTwin(tab, '/'))} aria-pressed={twinOpen} data-twin-side>
          <IconLayoutColumns size={18} stroke={1.9} aria-hidden />
          <span>{t(twinOpen ? 'desk.twinClose' : 'desk.twin')}</span>
        </UnstyledButton>
        <AppearanceButton />
        <SideToggle />
      </div>
    </>
  );
}

/** The menu's own button (v1.88, note #68): the strip opened to its words, or back to the strip. Not over WhatsApp's chats — they keep the strip. */
function SideToggle() {
  const { t } = useTranslation();
  const open = useDeskSideOpen();
  const location = useLocation();
  if (/^\/whatsapp(\/chat\/[^/]+)?$/.test(location.pathname)) return null;
  const Icon = open ? IconLayoutSidebarLeftCollapse : IconLayoutSidebarLeftExpand;
  return (
    <UnstyledButton className="desk-side-btn" onClick={() => setDeskSideOpen(!open)} aria-label={t(open ? 'desk.sideClose' : 'desk.sideOpen')} aria-expanded={open} data-side-toggle>
      <Icon size={18} stroke={1.9} aria-hidden />
      <span>{t(open ? 'desk.sideClose' : 'desk.sideOpen')}</span>
    </UnstyledButton>
  );
}

/** Shown only in the single-file preview build, which runs inside a sandboxed frame. */
function PreviewNotice() {
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem('mygarage.previewNoticeHidden') === '1';
    } catch {
      return false;
    }
  });
  if (import.meta.env.MODE !== 'single' || hidden) return null;
  return (
    <Tip
      icon={IconInfoCircle}
      color="yellow"
      title={t('preview.title')}
      onClose={() => {
        setHidden(true);
        try {
          localStorage.setItem('mygarage.previewNoticeHidden', '1');
        } catch {
          // ignore
        }
      }}
    >
      {t('preview.text')}
    </Tip>
  );
}

/**
 * PC: new screens open at the top; "Back" returns to where the list was scrolled.
 * Also drops stale toasts queued on the previous screen.
 */
function ScrollManager({ active = true }: { /** The tab is in front (v0.89): a tab behind neither notes nor moves the window's scroll. */ active?: boolean }) {
  const location = useLocation();
  const type = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const current = useRef(location.key);
  const front = useRef(active);
  front.current = active;
  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => front.current && positions.current.set(current.current, window.scrollY));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);
  // The same screen on another address of its own (a tab, a filter — written in place of the last one): its place goes with it (v1.118: a car
  // opened from the tracker's «Инвойсы», «Назад» — the top of the list).
  const page = useRef(location.pathname);
  useEffect(() => {
    if (page.current !== location.pathname || current.current === location.key) return;
    if (front.current && type === 'REPLACE') positions.current.set(location.key, window.scrollY);
    current.current = location.key;
  }, [location.key, location.pathname, type]);
  useEffect(() => {
    page.current = location.pathname;
    current.current = location.key;
    if (!front.current) return undefined;
    notifications.cleanQueue();
    const saved = positions.current.get(location.key);
    if (type === 'POP' && saved !== undefined) {
      window.scrollTo(0, saved);
      // (a list still being read is not as tall yet: once more when it may be)
      const short = () => document.documentElement.scrollHeight - window.innerHeight < saved;
      const timers = [60, 220].map((ms) => window.setTimeout(() => window.scrollY !== saved && window.scrollTo(0, saved), ms));
      timers.push(
        window.setTimeout(() => {
          if (!short()) return;
          // (another tab in front meanwhile: the window is its)
          const wait = window.setInterval(() => (!front.current || !short()) && (window.clearInterval(wait), front.current && window.scrollTo(0, saved)), 80);
          timers.push(wait, window.setTimeout(() => window.clearInterval(wait), 1300));
        }, 240),
      );
      return () => timers.forEach(clearTimeout);
    }
    window.scrollTo(0, 0);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);
  return null;
}

/* ---------------- PC: a second tab beside the screen (v0.80, v0.80.3) ---------------- */

const MAIN_PANE: DeskPaneInfo = { id: 'main' };
/** The section an address belongs to: «Отчёты» are the Money Tracker's since v1.118 — a tab of the PC kept from before opens it at the old address. */
const placeOf = (pathname: string) => (pathname === '/reports' ? '/money/tracker' : pathname);
/** A half's id for its keys: the window's tab — 'main' and 'side' (as before v1.43); another tab — its id and `<id>:side`. */
const paneOf = (tab: string, side: boolean) => (tab === MAIN_TAB ? (side ? 'side' : 'main') : halfKey(tab, side));

/** A half's places, one click each (v0.80.3: «новая вкладка всего приложения… всё, что захочу»). */
const TWIN_PLACES = [
  { to: '/', icon: IconLayoutKanban, key: 'nav.board', end: true },
  { to: '/search', icon: IconSearch, key: 'nav.search' },
  { to: '/orders/new', icon: IconPlus, key: 'nav.newOrder' },
  { to: '/customers', icon: IconUsers, key: 'nav.customers' },
  { to: '/parts', icon: IconPackage, key: 'nav.parts' },
  { to: '/money', icon: IconCash, key: 'nav.money' },
  { to: '/whatsapp', icon: IconBrandWhatsapp, key: 'nav.whatsapp' },
];

/**
 * A half's own bar: its places and «×» (v0.80.3 — over the right half; v1.43 — over both, the owner's note #39: «при
 * разделении экрана оба экрана должны быть одинаковыми»: the two screens start at the same height and look alike). The
 * right half's × closes it; the left one's — the right one's screen takes the whole window. Nothing else closes them.
 */
function TwinBar({ tab, side }: { tab: string; side: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const close = () => {
    if (side) return closeTwin(tab);
    const to = twinNow(tab);
    closeTwin(tab);
    if (to) navigate(to);
  };
  return (
    <div className="desk-twin-bar" role="toolbar" aria-label={t(side ? 'desk.twinRight' : 'desk.twinLeft')}>
      {TWIN_PLACES.filter(({ to }) => to !== '/whatsapp' || !waNever()).map((pl) => {
        const on = pl.end ? pathname === pl.to : placeOf(pathname).startsWith(pl.to);
        return (
          // A symbol each (its name under the mouse — ui/deskTips.tsx): all of them and «×» fit half a window.
          <UnstyledButton key={pl.to} className="desk-twin-place" aria-label={t(pl.key)} data-active={on || undefined} aria-current={on ? 'page' : undefined} data-route={pl.to} onClick={() => navigate(pl.to)} data-twin-place={pl.to}>
            <pl.icon size={18} stroke={1.9} aria-hidden />
          </UnstyledButton>
        );
      })}
      <UnstyledButton className="desk-twin-close" aria-label={t('desk.closeHalf')} onClick={close} data-twin-close={side ? 'side' : 'main'}>
        <IconX size={18} stroke={2} aria-hidden />
      </UnstyledButton>
    </div>
  );
}

/** The screens of a tab's second screen, on its own address (kept for the next time it is opened). */
function SidePaneRoutes({ tab }: { tab: string }) {
  const location = useLocation();
  const type = useNavigationType();
  const navigate = useNavigate();
  // How deep in its own history (where its «Назад» leads): at the first screen «Назад» closes it.
  const [depth, setDepth] = useState(0);
  const last = useRef(location.key);
  useEffect(() => {
    if (last.current === location.key) return;
    last.current = location.key;
    setDepth((d) => (type === 'PUSH' ? d + 1 : type === 'POP' ? Math.max(0, d - 1) : d));
  }, [location.key, type]);
  useEffect(() => keepTwinPath(tab, location.pathname + location.search), [tab, location.pathname, location.search]);
  // «Открыть рядом» from the left half comes here.
  useHalfGo(halfKey(tab, true), navigate);
  const pane = useMemo<DeskPaneInfo>(() => ({ id: paneOf(tab, true), side: true, closes: depth === 0, back: () => (depth > 0 ? navigate(-1) : closeTwin(tab)) }), [tab, depth, navigate]);
  return (
    <DeskPaneContext.Provider value={pane}>
      <TwinBar tab={tab} side />
      <ErrorBoundary resetKey={deskScreenKey(location.pathname)}>
        <div key={deskScreenKey(location.pathname)} className="page-enter" data-pane-page={deskPage(location.pathname)}>
          <AppRoutes location={location} />
        </div>
      </ErrorBoundary>
    </DeskPaneContext.Provider>
  );
}

/**
 * A tab's second screen: a router of its own (its screens open and go back there, the tab's screen stays). React Router
 * keeps one router to a page — the tab's is left out of this one (its contexts cleared for it).
 */
function SidePane({ tab, start }: { tab: string; start: string }) {
  const [first] = useState(start);
  return (
    <UNSAFE_LocationContext.Provider value={null as unknown as ContextType<typeof UNSAFE_LocationContext>}>
      <UNSAFE_RouteContext.Provider value={{ outlet: null, matches: [], isDataRoute: false }}>
        <MemoryRouter initialEntries={[first]}>
          <SidePaneRoutes tab={tab} />
        </MemoryRouter>
      </UNSAFE_RouteContext.Provider>
    </UNSAFE_LocationContext.Provider>
  );
}

/**
 * The line between the two halves (v1.43, the owner's note #39: «между ними должна быть линия, которую можно было бы двигать,
 * меняя ширину»): dragged — the halves follow the mouse (the width written into the grid's style, not React's state, while it
 * moves), let go — kept on this computer for every split; a double click — half and half again; in focus — ← → move it.
 */
function TwinLine() {
  const { t } = useTranslation();
  const at = useTwinAt();
  const drag = useRef<{ id: number; grid: HTMLElement; box: DOMRect; now: number } | null>(null);
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    document.documentElement.removeAttribute('data-twin-resizing');
    e.currentTarget.removeAttribute('data-drag');
    setTwinAt(d.now);
  };
  return (
    <div
      className="desk-twin-line"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('desk.splitLine')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(at * 100)}
      tabIndex={0}
      data-twin-line
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const grid = e.currentTarget.parentElement;
        if (!grid) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.setAttribute('data-drag', '');
        document.documentElement.setAttribute('data-twin-resizing', '');
        drag.current = { id: e.pointerId, grid, box: grid.getBoundingClientRect(), now: at };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        d.now = clampTwinAt((e.clientX - d.box.left) / d.box.width, d.box.width);
        d.grid.style.setProperty('--twin-at', `${(d.now * 100).toFixed(3)}%`);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => setTwinAt(0.5)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const width = e.currentTarget.parentElement?.getBoundingClientRect().width ?? 0;
        setTwinAt(clampTwinAt(at + (e.key === 'ArrowLeft' ? -0.02 : 0.02), width));
      }}
    />
  );
}

/**
 * A tab's window: its own screen whole, or — its second screen open — the two halves side by side (v0.80; v1.43 — in every
 * tab). The tab's own screen stays mounted when the window splits or joins again (nothing typed or folded in it is lost,
 * its scroll goes with it): when whole, the halves' boxes are not drawn at all (`desk-solo`, display: contents).
 */
function TabWindow({ tab, start, own, ownPane }: { tab: string; start: string | null; own: ReactNode; ownPane: DeskPaneInfo | null }) {
  const { t } = useTranslation();
  const twin = !!start;
  const at = useTwinAt();
  const left = useRef<HTMLElement>(null);
  const leftY = useRef(0);
  const was = useRef(twin);
  useLayoutEffect(() => {
    if (was.current === twin) return;
    was.current = twin;
    if (deskTabs().active !== tab) return;
    // The window's scroll into the left half, and back when the window is whole again.
    if (twin && left.current) left.current.scrollTop = leftY.current = window.scrollY;
    else window.scrollTo(0, leftY.current);
  }, [twin, tab]);
  const leftId = paneOf(tab, false);
  const rightId = paneOf(tab, true);
  return (
    <div className={twin ? 'desk-twin' : 'desk-solo'} style={twin ? ({ '--twin-at': `${(at * 100).toFixed(3)}%` } as CSSProperties) : undefined}>
      <DeskPaneContext.Provider value={ownPane}>
        <section
          ref={left}
          className={twin ? 'desk-twin-pane' : 'desk-solo'}
          data-pane={twin ? 'main' : undefined}
          aria-label={twin ? t('desk.twinLeft') : undefined}
          onPointerDownCapture={twin ? () => setActivePane(leftId) : undefined}
          onFocusCapture={twin ? () => setActivePane(leftId) : undefined}
          onScroll={twin ? (e) => (leftY.current = e.currentTarget.scrollTop) : undefined}
        >
          {twin && <TwinBar tab={tab} side={false} />}
          {own}
        </section>
      </DeskPaneContext.Provider>
      {start && (
        <section className="desk-twin-pane" data-pane="side" aria-label={t('desk.twinRight')} onPointerDownCapture={() => setActivePane(rightId)} onFocusCapture={() => setActivePane(rightId)}>
          <SidePane key={start} tab={tab} start={start} />
        </section>
      )}
      {twin && <TwinLine />}
    </div>
  );
}

/**
 * The side menu and the window's keys belong to the tab in front (v0.89): drawn from inside its router into the menu's
 * place — a section clicked, «Новый заказ», the search, N — open in that tab, as a browser's address bar does.
 */
function FrontTabParts({ slot }: { slot: HTMLElement | null }) {
  if (!slot) return null;
  return createPortal(
    <>
      <SideNav />
      <DeskKeys />
    </>,
    slot,
  );
}

/** Another tab (v0.89): a router of its own in memory, its screens, its «Назад»; it stays as it was while behind. */
function TabPane({ tab, front, slot }: { tab: DeskTab; front: boolean; slot: HTMLElement | null }) {
  const [first] = useState(tab.path);
  return (
    <UNSAFE_LocationContext.Provider value={null as unknown as ContextType<typeof UNSAFE_LocationContext>}>
      <UNSAFE_RouteContext.Provider value={{ outlet: null, matches: [], isDataRoute: false }}>
        <MemoryRouter initialEntries={[first]}>
          <TabRoutes id={tab.id} front={front} slot={slot} />
        </MemoryRouter>
      </UNSAFE_RouteContext.Provider>
    </UNSAFE_LocationContext.Provider>
  );
}

function TabRoutes({ id, front, slot }: { id: string; front: boolean; slot: HTMLElement | null }) {
  const location = useLocation();
  const type = useNavigationType();
  const navigate = useNavigate();
  // How deep in its own history: at its first screen «Назад» closes the tab (×).
  const [depth, setDepth] = useState(0);
  const last = useRef(location.key);
  useEffect(() => {
    if (last.current === location.key) return;
    last.current = location.key;
    setDepth((d) => (type === 'PUSH' ? d + 1 : type === 'POP' ? Math.max(0, d - 1) : d));
  }, [location.key, type]);
  useEffect(() => noteTab(id, { path: location.pathname + location.search }), [id, location.pathname, location.search]);
  // «Открыть рядом» from the right half comes here (v1.43).
  useHalfGo(halfKey(id, false), navigate);
  // Its own second screen (v1.43: every tab may split its window).
  const side = useTwin(id);
  const pane = useMemo<DeskPaneInfo>(() => ({ id, closes: depth === 0, back: () => (depth > 0 ? navigate(-1) : void closeTab(id)) }), [id, depth, navigate]);
  return (
    <DeskTabContext.Provider value={id}>
      <ScrollManager active={front} />
      {/* (Outside the halves: the menu and N, ? act whichever half was clicked last.) */}
      {front && <FrontTabParts slot={slot} />}
      <div className="page-shell" data-page={side ? 'twin' : deskPage(location.pathname)}>
        <div className="desk-page">
          <TabWindow
            tab={id}
            start={side}
            ownPane={pane}
            own={
              <ErrorBoundary resetKey={deskScreenKey(location.pathname)}>
                <div key={deskScreenKey(location.pathname)} className="page-enter" data-pane-page={deskPage(location.pathname)}>
                  <AppRoutes location={location} />
                </div>
              </ErrorBoundary>
            }
          />
        </div>
      </div>
    </DeskTabContext.Provider>
  );
}

interface TabDrag {
  id: string;
  pointer: number;
  x0: number;
  /** Moved far enough to be a drag (not a click). */
  on: boolean;
  /** Where every tab stood when it began. */
  slots: { left: number; width: number }[];
  at: number;
  to: number;
}

/**
 * The tabs over the screens (v0.89), when there are two or more: a click — that tab; × or the wheel — closed; ＋ — a new one.
 * Dragged along the strip — put elsewhere, the others making way (v0.91, the owner's note #29: «добавить возможность
 * перетаскивать вкладки, менять местами»); Ctrl+Shift+← → moves the tab in focus.
 */
function DeskTabStrip({ onMainTo }: { onMainTo: (path: string) => void }) {
  const { t } = useTranslation();
  const tabs = useDeskTabs();
  const titleOf = useScreenTitle();
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<TabDrag | null>(null);
  const close = (id: string) => {
    const { mainTo, from } = closeTab(id);
    // Its second screen goes with it (the window's own tab takes the next one's screen — and its second screen).
    if (from) handTwin(from, MAIN_TAB);
    else closeTwin(id);
    if (mainTo) onMainTo(mainTo);
  };
  const chips = () => Array.from(strip.current?.querySelectorAll<HTMLElement>('[data-tab-chip]') ?? []);
  const onDown = (e: React.PointerEvent<HTMLDivElement>, id: string) => {
    if (e.button !== 0 || (e.target as Element).closest('.desk-tab-x')) return;
    const list = chips();
    const at = list.findIndex((el) => el.dataset.tabChip === id);
    if (at < 0) return;
    const slots = list.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, width: r.width };
    });
    drag.current = { id, pointer: e.pointerId, x0: e.clientX, on: false, slots, at, to: at };
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const dx = e.clientX - d.x0;
    if (!d.on) {
      if (Math.abs(dx) < 6) return;
      d.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      strip.current?.setAttribute('data-dragging', '');
      e.currentTarget.setAttribute('data-drag', '');
    }
    const me = d.slots[d.at];
    const first = d.slots[0];
    const last = d.slots[d.slots.length - 1];
    // Along the strip only, never past its first and last tab.
    const x = Math.max(first.left - me.left, Math.min(last.left + last.width - (me.left + me.width), dx));
    // Its leading edge past a neighbour's middle — they change places (as a browser's tabs do).
    const left = me.left + x;
    const right = left + me.width;
    const center = (k: number) => d.slots[k].left + d.slots[k].width / 2;
    let to = d.at;
    for (let k = d.at + 1; k < d.slots.length; k++) if (right > center(k)) to = k;
    for (let k = d.at - 1; k >= 0; k--) if (left < center(k)) to = k;
    d.to = to;
    // The others make way: by the dragged one's width and the gap between tabs.
    const step = me.width + (d.slots.length > 1 ? Math.max(0, d.slots[1].left - (d.slots[0].left + d.slots[0].width)) : 0);
    chips().forEach((el, k) => {
      if (k === d.at) el.style.transform = `translateX(${x}px)`;
      else el.style.transform = k > d.at && k <= to ? `translateX(${-step}px)` : k < d.at && k >= to ? `translateX(${step}px)` : '';
    });
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    if (!d.on) return;
    const el = e.currentTarget;
    const was = el.getBoundingClientRect().left;
    // The new order now, then the tab glides from where it was let go to its place.
    flushSync(() => moveTab(d.id, d.to));
    strip.current?.removeAttribute('data-dragging');
    el.removeAttribute('data-drag');
    for (const c of chips()) c.style.transform = '';
    const now = el.getBoundingClientRect().left;
    if (Math.abs(was - now) < 1) return;
    el.style.transition = 'none';
    el.style.transform = `translateX(${was - now}px)`;
    void el.offsetWidth;
    el.style.transition = '';
    el.style.transform = '';
  };
  return (
    <div ref={strip} className="desk-tabs" role="tablist" aria-label={t('desk.tabs')}>
      {tabs.tabs.map((tab, k) => {
        const on = tab.id === tabs.active;
        const name = tab.title || String(titleOf(tab.path.split('?')[0]) || PRODUCT.name);
        return (
          <div
            key={tab.id}
            className="desk-tab-chip"
            role="tab"
            tabIndex={0}
            aria-selected={on}
            data-active={on || undefined}
            // Just opened (behind, from a right click — v1.43): it shows itself a moment where it came.
            data-fresh={Date.now() - bornAt(tab.id) < 600 || undefined}
            data-tab-chip={tab.id}
            onClick={() => focusTab(tab.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                focusTab(tab.id);
              } else if (e.ctrlKey && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                e.preventDefault();
                moveTab(tab.id, k + (e.key === 'ArrowLeft' ? -1 : 1));
              }
            }}
            onPointerDown={(e) => onDown(e, tab.id)}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => e.button === 1 && (e.preventDefault(), close(tab.id))}
          >
            <span className="desk-tab-name dt-clip">{name}</span>
            <button
              type="button"
              className="desk-tab-x"
              aria-label={t('common.close')}
              onClick={(e) => {
                e.stopPropagation();
                close(tab.id);
              }}
            >
              <IconX size={14} stroke={2.2} aria-hidden />
            </button>
          </div>
        );
      })}
      <button type="button" className="desk-tab-new" aria-label={t('desk.newTab')} onClick={() => openTab('/', { front: true })} data-tab-new>
        <IconPlus size={16} stroke={2.2} aria-hidden />
      </button>
    </div>
  );
}

/**
 * A control that opens a screen (v0.89, the owner: «правая кнопка мыши по любой кнопке, которая ведёт в другой экран, —
 * открыть в новой вкладке, как в браузере»): its address is on it (`data-route`, or a link's own). A right click — «Открыть
 * в новой вкладке» (behind: the screen stays — v1.43, #38), «Открыть рядом» (the window split in two — v1.43: «так же как и
 * вкладки… открыть второй экран, разделив экран для мультиработы») and «Открыть»; the wheel or Ctrl+click — a new tab
 * behind, as a browser does. A control with a menu of its own (a job's card, a table's row) says it in that menu.
 */
function DeskRouteMenu() {
  const { t } = useTranslation();
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; to: string; el: HTMLElement } | null>(null);
  useEffect(() => {
    const routeOf = (target: EventTarget | null) => {
      const el = (target as Element | null)?.closest?.('[data-route], a[href^="#/"]') as HTMLElement | null;
      if (!el || el.closest('[data-no-tab]')) return null;
      const to = el.dataset.route ?? el.getAttribute('href')?.slice(1) ?? '';
      return to.startsWith('/') ? { el, to } : null;
    };
    const onMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const r = routeOf(e.target);
      if (!r) return;
      e.preventDefault();
      setMenu({ at: { x: e.clientX, y: e.clientY }, ...r });
    };
    // (The wheel pressed on it: no scrolling cross.)
    const onDown = (e: MouseEvent) => e.button === 1 && routeOf(e.target) && e.preventDefault();
    const onAux = (e: MouseEvent) => {
      if (e.button !== 1) return;
      const r = routeOf(e.target);
      if (!r) return;
      e.preventDefault();
      openTab(r.to, { front: false });
    };
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return;
      const r = routeOf(e.target);
      if (!r) return;
      e.preventDefault();
      e.stopPropagation();
      openTab(r.to, { front: false });
    };
    document.addEventListener('contextmenu', onMenu);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('auxclick', onAux, true);
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('contextmenu', onMenu);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('auxclick', onAux, true);
      document.removeEventListener('click', onClick, true);
    };
  }, []);
  return (
    <DeskMenu
      at={menu?.at ?? null}
      onClose={() => setMenu(null)}
      items={[
        { key: 'tab', label: t('desk.openInTab'), icon: IconExternalLink, onClick: () => menu && openTab(menu.to) },
        { key: 'beside', label: t('desk.openBeside'), icon: IconLayoutColumns, onClick: () => menu && openBeside(menu.to, whereIs(menu.el)) },
        { key: 'open', label: t('common.open'), icon: IconArrowRight, onClick: () => menu?.el.click() },
      ]}
    />
  );
}

/** The window's own tab: its address is the window's. */
function MainTab({ front, slot }: { front: boolean; slot: HTMLElement | null }) {
  const location = useLocation();
  const navigate = useNavigate();
  // Its second screen (v0.80.3): open beside whatever screen the window shows; closed only by a half's «×».
  const side = useTwin(MAIN_TAB);
  const twin = !!side;
  useEffect(() => {
    if (!twin && front) setActivePane('main');
  }, [twin, front]);
  useEffect(() => noteTab(MAIN_TAB, { path: location.pathname + location.search }), [location.pathname, location.search]);
  // «Открыть рядом» from the right half comes here (v1.43).
  useHalfGo(halfKey(MAIN_TAB, false), navigate);
  return (
    <>
      <ScrollManager active={front} />
      {front && <FrontTabParts slot={slot} />}
      {/* The screen decides its width (desk.css): the board the whole window, a job two columns, a form one. */}
      <div className="page-shell" data-page={twin ? 'twin' : deskPage(location.pathname)}>
        <div className="desk-page">
          <PreviewNotice />
          <TabWindow
            tab={MAIN_TAB}
            start={side}
            // Two halves: each scrolls by itself, the keys act in the one last clicked.
            ownPane={twin ? MAIN_PANE : null}
            own={
              <ErrorBoundary resetKey={deskScreenKey(location.pathname)}>
                <div key={deskScreenKey(location.pathname)} className="page-enter" data-pane-page={deskPage(location.pathname)}>
                  <AppRoutes location={location} />
                </div>
              </ErrorBoundary>
            }
          />
        </div>
      </div>
    </>
  );
}

/**
 * ← → on a PC — the tab beside (v1.43, the owner's note #38: «добавить горячую клавишу — стрелки на клавиатуре влево,
 * вправо — для перемещения между вкладками»): not in a field or anything that moves with ← → itself (`OWN_ARROWS`), not under a
 * sheet, a photo or the customer's lock, not when the key was already taken (a voice's seek). On the tabs' strip the focus
 * goes along with it.
 */
function useTabArrows() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest(OWN_ARROWS) || sheetOpen() || document.documentElement.hasAttribute('data-client-lock')) return;
      const { tabs, active } = deskTabs();
      if (tabs.length < 2) return;
      const next = tabs[tabs.findIndex((tab) => tab.id === active) + (e.key === 'ArrowLeft' ? -1 : 1)];
      if (!next) return;
      e.preventDefault();
      const onStrip = !!el?.closest('.desk-tab-chip');
      focusTab(next.id);
      if (onStrip) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-tab-chip="${next.id}"]`)?.focus());
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

/** A new message said on a PC — apart from the shell (v1.83): its count changed with every message, and the whole window (the menu, the
 *  board and its cards) was drawn again each time. */
function WaDeskAlerts() {
  const { t } = useTranslation();
  useWaDeskAlerts(t);
  return null;
}

function DesktopShell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const tabs = useDeskTabs();
  // The side menu's place: the tab in front draws its menu there (v0.89).
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // The computer's own layout (v0.41): every rule of it is under html.desk, which the phone never has.
  useDeskShell();
  useDeskWheel();
  const front = tabs.tabs.find((tab) => tab.id === tabs.active) ?? tabs.tabs[0];
  // The tab in front: its keys act (its own screen's, split or not), its scroll comes back, the window says its title.
  useLayoutEffect(() => {
    setActivePane(tabs.active === MAIN_TAB ? 'main' : tabs.active);
    window.scrollTo(0, scrollOfTab(tabs.active));
  }, [tabs.active]);
  // A tab gone (closed, or made room for a newer one): its second screen is not kept (v1.43).
  const ids = tabs.tabs.map((tab) => tab.id).join(',');
  useEffect(() => forgetTwins(ids.split(',')), [ids]);
  useTabArrows();
  useEffect(() => {
    if (front?.title) setWindowTitle(window.matchMedia('(display-mode: standalone)').matches ? front.title : `${front.title} — ${PRODUCT.name}`);
  }, [front?.title, tabs.active]);
  const many = tabs.tabs.length > 1;
  useEffect(() => {
    document.documentElement.toggleAttribute('data-tabs', many);
    return () => document.documentElement.removeAttribute('data-tabs');
  }, [many]);
  // WhatsApp's chats (v1.57, WhatsApp audit Р1 — was a button putting the menu away, v0.80): the menu is a strip of its icons,
  // as WhatsApp Web's own left strip; v1.60.1 (feedback #43) — it never opens over the chats, an icon's name is said beside it.
  // v1.88 (note #68: «оставить такой бар везде, свернутый по умолчанию»): the strip on every screen, opened to its words by its
  // own button (ui/deskRail.ts) — the chats keep the strip.
  const sideOpen = useDeskSideOpen();
  const chats = /^\/whatsapp(\/chat\/[^/]+)?$/.test((front?.path ?? '').split('?')[0]);
  const rail = chats || !sideOpen;
  return (
    <DeskContext.Provider value>
      <WaDeskAlerts />
      <div className="desk-shell" data-side-rail={rail || undefined}>
        <nav className="app-nav desk-side" aria-label={t('nav.menu')} ref={setSlot} />
        <main className="desk-main">
          {many && <DeskTabStrip onMainTo={(path) => navigate(path)} />}
          {/* The screens in the order they were opened — moving a tab on the strip does not move its screen (v0.91). */}
          {[...tabs.tabs].sort((a, b) => (a.id === b.id ? 0 : a.id === MAIN_TAB ? -1 : b.id === MAIN_TAB ? 1 : a.id < b.id ? -1 : 1)).map((tab) => {
            const on = tab.id === tabs.active;
            return (
              <div key={tab.id} className="desk-tab" data-tab={tab.id} style={on ? undefined : { display: 'none' }}>
                {tab.id === MAIN_TAB ? <MainTab front={on} slot={on ? slot : null} /> : <TabPane tab={tab} front={on} slot={on ? slot : null} />}
              </div>
            );
          })}
        </main>
        <DeskTips />
        <DeskRouteMenu />
        {/* v1.80 (note #59): text selected anywhere, right-clicked — copied or put into Russian */}
        <SelectionTranslate />
        <PwaUpdater />
        <UnsavedGuard />
      </div>
    </DeskContext.Provider>
  );
}

/* ---------------- Phone ---------------- */

function PhoneShell() {
  useViewportSync();
  // The document never scrolls on a phone: every screen scrolls itself (see ui/stack.tsx).
  useEffect(() => {
    document.documentElement.classList.add('phone-shell');
    return () => document.documentElement.classList.remove('phone-shell');
  }, []);
  const render = useCallback(
    (location: Location) => (
      <ErrorBoundary resetKey={location.pathname}>
        <AppRoutes location={location} />
      </ErrorBoundary>
    ),
    [],
  );
  return (
    <div className="app-root">
      <PhoneStack render={render} />
      <NoteSections />
      <TabBar plus={<QuickPlus />} />
      <PwaUpdater />
      <UnsavedGuard />
    </div>
  );
}

function Shell() {
  const mobile = usePhone();
  // A new garage with no name yet: its first step instead of the screens.
  const firstStep = useGarageStep();
  // A job shown to its customer (v0.67): the app's chrome hidden, every other address back to the job.
  useClientLockGuard();
  useSheetSwipe(mobile);
  useBackClosesSheets(mobile);
  // v1.19: the iPhone's keyboard goes with a closed sheet, a dragged list, a tap around the fields
  useKeyboardHarmony(mobile);
  useEscapeClosesTopSheet();
  useStatusBarColor();
  // The garage's WhatsApp (v0.78): whether it is linked and how many messages wait — asked once, a moment after the
  // start (the chats themselves are read when its screen is opened); the server's stream keeps it right after.
  useEffect(() => {
    const timer = window.setTimeout(() => void refreshWa(), 2500);
    return () => window.clearTimeout(timer);
  }, []);
  // Screens opened from outside the screens (a notification, a toast's button) go through the router (ui/openRoute.ts).
  const navigate = useNavigate();
  useEffect(() => {
    // (A PC's tabs, v0.89: such a screen opens in the window's own tab, brought to the front.)
    setRouteOpener((to) => {
      focusTab(MAIN_TAB);
      navigate(to);
    });
    return () => setRouteOpener(null);
  }, [navigate]);
  const { pathname } = useLocation();
  // Toasts of the previous screen do not follow onto the next one.
  useEffect(() => {
    notifications.cleanQueue();
  }, [pathname]);
  if (firstStep)
    return (
      <>
        <GarageStep wait={firstStep === 'wait'} />
        <PwaUpdater />
      </>
    );
  return mobile ? <PhoneShell /> : <DesktopShell />;
}

/**
 * A banner goes away as on the iPhone: a tap on it, or a flick up (not a tap on its own button — "Undo").
 * Only one is shown at a time, so putting it away clears them.
 */
function useBannerDismiss() {
  useEffect(() => {
    let startY: number | null = null;
    const banner = (t: EventTarget | null) => (t instanceof Element ? t.closest('.mantine-Notification-root') : null);
    const onClick = (e: MouseEvent) => {
      if (banner(e.target) && !(e.target as Element).closest('button, a')) notifications.clean();
    };
    const onStart = (e: TouchEvent) => {
      startY = banner(e.target) ? e.touches[0].clientY : null;
    };
    const onMove = (e: TouchEvent) => {
      // Flicked away from the edge it stands at: down at the bottom (v0.99), up at the top (with the keyboard).
      if (startY !== null && Math.abs(e.touches[0].clientY - startY) > 18) {
        startY = null;
        notifications.clean();
      }
    };
    document.addEventListener('click', onClick);
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
    };
  }, []);
}

function Providers({ children }: { children: React.ReactNode }) {
  const lang = useLang();
  const mobile = usePhone();
  useBannerDismiss();
  // A desk: Ctrl+Z is the last action's «Отменить» while its toast is up (v0.99, audit К7) — not in a field (its own undo).
  useEffect(() => {
    if (mobile) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== 'KeyZ') return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (undoLast()) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobile]);
  // After a restore and its reload: what came back.
  useRestoreReport();
  return (
    <DatesProvider settings={{ locale: lang, firstDayOfWeek: 1, weekendDays: [6, 0] }}>
      {/* v0.99 (audit О1): at the bottom, where the thumb is — at the top they covered «‹», the job's number and a
          sheet's sum, and «Отменить» was a reach across the whole screen. */}
      <Notifications position="bottom-center" limit={1} autoClose={3500} transitionDuration={260} />
      <Celebration />
      <FeedbackTool />
      <AiNotices />
      <ZamSays />
      <PdfViewerHost />
      <WaConfirm />
      <GarageNameAsk />
      {children}
    </DatesProvider>
  );
}

export function App() {
  const mobile = usePhone();
  const { t, i18n } = useTranslation();
  // v1.70 (PC audit Л1): the windows' «×» named in the app's language.
  const activeTheme = useMemo(() => themeFor(t('common.close'), mobile), [t, i18n.language, mobile]);
  // Light, dark, or by the sun in Dubai ("Auto") — the app decides, not the phone's dark mode.
  const scheme = useResolvedScheme();
  return (
    <MantineProvider theme={activeTheme} cssVariablesResolver={cssResolver} defaultColorScheme="light" forceColorScheme={scheme}>
      <Providers>
        <HashRouter>
          <Shell />
        </HashRouter>
      </Providers>
    </MantineProvider>
  );
}
