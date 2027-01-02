// Interface text uses the phone's own system font; Oswald is kept only for the UAE number plate.
import '@fontsource/oswald/latin-600.css';
import { lookFirstStep } from './services/firstStart';
import { startScanDiags } from './services/scanDiags';
import '@mantine/core/styles.css';
import '@mantine/dates/styles.css';
import '@mantine/notifications/styles.css';
import 'dayjs/locale/ru';
import './styles.css';
// The computer's own layout (v0.41): every rule under html.desk — the PC shell's, never the phone's.
import './desk.css';
// The owner's calibrated look (docs/design/DESIGN.md, 01/12/2026): one graphite accent, nothing glowing — over both.
import './calm.css';
// WhatsApp's own look (v1.83) — the last word on the chats.
import './whatsapp.css';
import i18n from './i18n';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ensureSeed } from './services/seed';
import { applyAccent } from './ui/accent';
import { startSkin } from './ui/skin';
import { installHaptics, isApple } from './ui/haptics';
import { armSound } from './ui/sound';

armSound();
import { installTapGuard } from './ui/tapGuard';
import { installFieldFocusGuard } from './ui/fieldFocus';
import { installKeyboardHold } from './ui/keyboard';
import { installKeyboardLift } from './ui/keyboardLift';
import { installFadeRows } from './ui/fadeRows';
import { firstScreen } from './ui/firstScreen';
import { installVirtualHistory } from './ui/virtualHistory';
import { startNotifyPlan } from './services/notify';
import { startZam } from './services/zam';
import { startClientPages } from './services/clientPage';
import { startAutoDetails } from './services/autoDetail';
import { startPush } from './services/push';
import { startSync } from './services/sync/engine';
import { startWaAuto } from './services/waAuto';
import { startWaAsk, startWaAutomation } from './services/waStart';
import { startPaperReader } from './services/papers';
import { startReadingAhead } from './services/supplierRank';
import { startNameSweep } from './services/ai';
import { startExpenseCats } from './services/expenseCats';
import { startHeardNotes } from './services/heardNotes';
import { resumeDiag } from './devtools/diag/resume';
import { reopenForDb, watchDbOnReturn } from './ui/dbLost';
import { onBaseMoved, refilled, syncConfig, syncState } from './services/sync/config';
import { nameFromAccount, openAnewOnce, settleMove } from './services/sync/account';
import { isMechanic } from './services/sync/identity';
import { baseLost, keepBaseOpen, watchBaseLost } from './services/sync/lost';
import { feature, PRODUCT } from './product';

/** The Mini App owns vertical swipes inside its webview. Telegram's header still handles dismissal. */
function prepareTelegramGestures() {
  const bridge = (window as Window & { TelegramWebviewProxy?: { postEvent: (event: string, data: string) => void } }).TelegramWebviewProxy;
  if (typeof bridge?.postEvent !== 'function') return;
  const fragment = location.hash.slice(1);
  if (fragment.startsWith('tgWebApp')) {
    // Telegram launch parameters share the fragment with HashRouter. A launch without a route opens the board.
    history.replaceState(history.state, '', `${location.pathname}${location.search}#/`);
  }
  try {
    bridge.postEvent('web_app_setup_swipe_behavior', JSON.stringify({ allow_vertical_swipe: false }));
  } catch {
    // A client without this native event can still use the in-page gesture.
  }
}

/** An app, not a web page: iPhone Safari ignores `user-scalable=no`, so pinch-zoom is blocked here. */
function blockPinchZoom() {
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', stop);
  document.addEventListener('gesturechange', stop);
}

/**
 * A mechanic's device (services/sync/identity.ts): his own small app, and syncing. None of what works behind the screens for the garage —
 * the starter lists, numbers, AI, reports, plans, the customers' pages — runs here: the server takes none of it from him.
 */
async function startMechanic(dressed: Promise<unknown>) {
  await baseLost();
  const [{ MechanicApp }] = await Promise.all([import('./features/mechanic/MechanicApp'), dressed]);
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <MechanicApp />
    </React.StrictMode>,
  );
  watchDbOnReturn();
  keepBaseOpen();
  startSync();
}

async function start() {
  const html = document.documentElement;
  html.lang = i18n.language;
  // Platform hooks for the stylesheet: an installed app has its own chrome.
  html.classList.toggle('ios', isApple());
  html.classList.toggle('standalone', window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
  // The installed app on an iPhone: the browser's history stays at one page — no Safari swipe between pages (v0.83).
  installVirtualHistory();
  prepareTelegramGestures();
  blockPinchZoom();
  // The accent chosen on this device, before the first paint (no blue flash).
  applyAccent();
  // The skin chosen on this device (v1.165) comes while the base opens; the first screen waits for both.
  const dressed = startSkin();
  // iPhone shows the pressed state (:active) of buttons and rows only when the page listens to touches.
  document.addEventListener('touchstart', () => undefined, { passive: true });
  installHaptics();
  // A double tap whose second tap lands on what the first one put under the finger is dropped.
  installTapGuard();
  // A field a sheet focused keeps the focus when the sheet's focus trap opens (v1.40.3).
  installFieldFocusGuard();
  // The keyboard a tap holds up for a sheet's field: the field takes it a frame later (v1.40.5).
  installKeyboardHold();
  // A field low on a screen comes up over the keyboard by the screen's own scroll, not by iOS scrolling the page (v1.54.1).
  installKeyboardLift();
  // A sideways row of chips scrolled from its start fades at its left edge too (К8).
  installFadeRows();
  try {
    await navigator.storage?.persist?.();
  } catch {
    // not supported
  }
  let running = false;
  // The database dropped by the browser under a paired app (v1.133.1): the page opens again and takes everything from the server.
  watchBaseLost(() => {
    // (the write that opened it — a photo just taken — is finished first)
    if (running) setTimeout(reopenForDb, 2500);
  });
  // Another window handed this device's base over to another garage or person: this one opens anew, on theirs.
  onBaseMoved(openAnewOnce);
  try {
    await settleMove();
    if (isMechanic()) return await startMechanic(dressed);
    await ensureSeed(i18n.language === 'en' ? 'en' : 'ru');
    await lookFirstStep();
    running = true;
  } catch (e) {
    // IndexedDB is unavailable (private mode, blocked site data): the app cannot keep data.
    document.getElementById('root')!.innerHTML =
      '<div style="font-family:system-ui;padding:24px;max-width:520px;margin:auto">' +
      `<h2>${PRODUCT.name}</h2>` +
      '<p>Браузер не даёт сохранять данные (приватный режим или запрет хранения для сайта). ' +
      'Откройте приложение в обычном окне Chrome или Safari.</p>' +
      '<p>The browser does not allow storing data (private mode or blocked site data). Open the app in a normal Chrome or Safari window.</p>' +
      `<pre style="white-space:pre-wrap;color:#888">${String(e)}</pre></div>`;
    return;
  }
  await dressed;
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
  // «Диагностика iPhone» (v1.42, «Смена»): a recording that ran when the iPhone closed the app goes on. Without one — one
  // localStorage read; the recorder is not loaded.
  if (__DIAG__) resumeDiag();
  // Запись 08/12: the iPhone drops the database in the background — back in the app, it is asked first.
  watchDbOnReturn();
  keepBaseOpen();
  // A notification tapped opens its job: listened to from the first moment.
  startPush();
  // What this device writes is heard from the first moment (the reports to the groups and the boss, the customers' pages, a part's
  // description): these only listen.
  startWaAuto();
  startClientPages();
  startAutoDetails();
  // What works behind the screens begins once the first of them is there (v1.108 — ui/firstScreen.ts).
  await firstScreen();
  // Paired with the garage's server (v0.40): syncing runs by itself from now on.
  startSync();
  // The data being taken again after a loss: what works on it by itself waits for all of it (v1.133.1).
  if (syncState().refill) {
    await refilled();
    // (disconnected instead — a part of the data is here: nothing starter beside it)
    if (syncConfig() && !syncState().refill) {
      await ensureSeed(i18n.language === 'en' ? 'en' : 'ru', true);
      await nameFromAccount();
    }
  }
  // The garage's WhatsApp by itself (v0.79): reports, the outbox kept here, the suppliers' answers read.
  startWaAutomation();
  startWaAsk();
  // v1.05: the suppliers' paper invoices taken in are read on by themselves (the multi-scanner).
  startPaperReader();
  // v1.67.1: the photos of paper taken before get their scans kept as PDFs, a few at a time.
  void import('./services/paperScan').then((m) => m.startScanSweep()).catch(() => undefined);
  // v1.19: a line whose name the AI could not look at when it was added — looked at again later.
  startNameSweep();
  // v1.78: the talk recorded while a job's lines were added — written down by the garage's AI (none to make out — taken off).
  startHeardNotes();
  // v1.107: expenses with no category — sorted by the garage's AI, into the garage's categories or a new one.
  startExpenseCats();
  // v1.82: «Зам» — the day and the news made into a few stories, its corner, its bubble.
  startZam();
  // Notifications (v0.74): the plan of what to remind of follows the data.
  startNotifyPlan();
  // v1.102: the LAUNCH scanner's diagnostics linked to their cars and jobs as they arrive
  if (feature('launchScanner')) startScanDiags();
  // v1.108: the names of what was bought, a few at a time — a job's suppliers open at once
  startReadingAhead();
}

void start();
