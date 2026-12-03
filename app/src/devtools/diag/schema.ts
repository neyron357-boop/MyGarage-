/*
 * «Диагностика iPhone» — what a recording is made of (the test build only: `npm run build:diag`).
 *
 * Only numbers, true/false and the fixed words below ever go into a recording: no text of a field, no VIN, plate,
 * phone, name, message, photo, address of a screen, token, request or HTML. Elements are named by what they are in the
 * app (a fixed word), and told apart inside one recording by a pseudo-id (c1, f2, p3…) that means nothing outside it.
 * `clean.ts` checks every string of a recording against these words before it is kept or saved.
 */

export const DIAG_FORMAT = 'mygarage-diag';
export const DIAG_V = 1;

/** A recording ends by itself after 10 minutes or 4000 events (the scenario takes one or two minutes). */
export const MAX_MS = 10 * 60_000;
export const MAX_EVENTS = 4000;
/** Geometry is read at moments, never on every frame: at most one reading per this many ms. */
export const LAYOUT_GAP_MS = 60;
/** A list's scroll: at most one event per this many ms while it moves, and its last position when it stops. */
export const SCROLL_GAP_MS = 120;
export const SCROLL_END_MS = 160;
/** «Visible confirmation» counts only this soon after a save ended. */
export const SHOWN_WITHIN_MS = 3000;

/** The events (and only these). */
export const EVENT_NAMES = [
  'rec.start',
  'rec.stop',
  'rec.hidden',
  'rec.visible',
  'panel.open',
  'panel.close',
  'panel.tab',
  'field.focus',
  'field.blur',
  'viewport',
  'layout',
  'scroll',
  'tap.down',
  'tap.up',
  'tap.click',
  'save.start',
  'save.end',
  'save.shown',
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

/** A box on the screen, CSS px, rounded: x, y (top), w, h. `null` — not on the screen (absent or hidden). */
export type Box = [number, number, number, number] | null;

export type Value = number | string | boolean | null | Box | string[];
export interface DiagEvent {
  /** ms from the start of the recording (performance.now), 0.1 ms. */
  t: number;
  e: EventName;
  [field: string]: Value;
}

export const SCREENS = ['board', 'job', 'newOrder', 'search', 'settings', 'more', 'customers', 'customer', 'vehicle', 'parts', 'money', 'whatsapp', 'notes', 'other'] as const;
export type ScreenName = (typeof SCREENS)[number];

/** A screen's own tabs (its address's `tab`, v1.40.2): the job's «История», Money's pages, Settings' sections… */
export const SCREEN_TABS = ['main', 'notes', 'chat', 'book', 'cash', 'expenses', 'salaries', 'debts', 'needed', 'pickup', 'ordered', 'returns', 'suppliers', 'prices', 'stock', 'business', 'rules', 'texts', 'staff', 'lists', 'services', 'categories', 'data', 'diag', 'work', 'other'] as const;

export const SHEETS = ['quickAdd', 'lineSheet', 'priceSheet', 'customerSheet', 'buySheet', 'askSheet', 'sheet'] as const;

export const BOARD_TABS = ['all', 'inwork', 'waiting', 'requests', 'booked', 'pay', 'archive', 'debts'] as const;
export const QA_KINDS = ['auto', 'part', 'labor', 'service'] as const;

/** What a tapped thing is. */
export const CONTROLS = [
  'addLine',
  ...BOARD_TABS.map((x) => `boardTab.${x}`),
  'boardTab',
  'boardCustomer',
  'boardFilters',
  'jobCard',
  'back',
  'sheetClose',
  ...QA_KINDS.map((x) => `qaKind.${x}`),
  'qaSuggestion',
  'qaAddTyped',
  'qaUndo',
  'qaAdd',
  'qaVoice',
  'qaChip',
  'tabBar',
  'plus',
  'stickyBar',
  'sheetFooter',
  'sheetButton',
  'tile',
  'row',
  'chip',
  'button',
  'link',
  'tab',
  'radio',
  'option',
  'switch',
  'checkbox',
  'menuitem',
  /** A field touched (the keyboard's way in) and the keyboard's return key («Далее», «Готово», Enter) — never which other key. */
  'field',
  'keyEnter',
  'none',
] as const;

/** Where on the screen. */
export const ZONES = ['sheet', 'nav', 'bottom', 'tabbar', 'screen', 'toast', 'other'] as const;
/** `holder` — the app's own hidden field that keeps the keyboard up while a sheet opens (ui/keyboard.ts). */
export const FIELD_TYPES = ['holder', 'text', 'search', 'tel', 'number', 'email', 'url', 'password', 'date', 'time', 'textarea', 'editable', 'select', 'other'] as const;
export const INPUT_MODES = ['none', 'text', 'decimal', 'numeric', 'tel', 'search', 'email', 'url', 'default'] as const;
export const BLUR_TO = ['field', 'control', 'none'] as const;
export const POINTERS = ['touch', 'mouse', 'pen', 'other'] as const;
export const VIEWPORT_SRC = ['start', 'vv.resize', 'vv.scroll', 'win.resize'] as const;
export const LAYOUT_WHY = ['start', 'panel', 'panelSettled', 'focus', 'focusSettled', 'blur', 'blurSettled', 'viewport', 'shown'] as const;
export const SCROLL_KIND = ['screen', 'sheet', 'page'] as const;
export const SHOWN_WHAT = ['addedChip', 'jobLine', 'toast'] as const;
export const RESULTS = ['success', 'error'] as const;
export const STOP_REASONS = ['manual', 'timeLimit', 'eventLimit', 'interrupted'] as const;
export const STATES = ['recording', 'stopped', 'interrupted'] as const;
export const DISPLAY_MODES = ['standalone', 'fullscreen', 'minimal-ui', 'browser', 'unknown'] as const;
export const DEVICES = ['iPhone', 'iPad', 'Mac', 'Android', 'Windows', 'other'] as const;
export const ENGINES = ['webkit', 'blink', 'gecko', 'other'] as const;
export const ORIENTATIONS = ['portrait-primary', 'portrait-secondary', 'landscape-primary', 'landscape-secondary', 'portrait', 'landscape'] as const;
/** What a recording could not measure on this device (always listed: there is no keyboard height in WebKit). */
export const MEASURES = [
  'keyboardHeight',
  'visualViewport',
  'navigator.standalone',
  'display-mode',
  'screen.orientation',
  'safeArea',
  'webShareFiles',
  'buildCommit',
] as const;

/** Fixed notes, the same in every file: how to read it. */
export const ABOUT = {
  time: 't — ms since the start of the recording (performance.now).',
  box: 'Boxes are [x, y, w, h] in CSS px from getBoundingClientRect, null when not on the screen.',
  gap: 'viewport.gap = innerHeight − (visualViewport.offsetTop + visualViewport.height): space of the layout viewport below the visible area. A signal (keyboard, bar), not a measured keyboard height. On an iPhone innerHeight follows the visible area once iOS scrolls the page for a field low on the screen — gap goes negative there; read cover.',
  cover: 'viewport.cover = documentElement.clientHeight − visualViewport.height: how much of the app’s height is not visible (the keyboard with its bar, or a zoom). The nearest to a keyboard height a web page gets.',
  appKb: 'viewport.appKb — the app itself treats the keyboard as up (html.kb).',
  tap: 'tap.click.fromDown — ms from the finger down to the click (includes how long the finger stayed); nextFrame — ms from the click to the next animation frame (the app’s own work in between). ctl keyEnter — the keyboard’s return key in a field (no other key is noted). tap.up — the finger lifted: held ms, moved px from where it went down, cancel — the browser took the touch (a scroll or a swipe began).',
  tab: 'panel.tab — the screen on top changed its own tab (its address’s tab, a fixed word): a swipe or a tap between the job and its «История», Money’s pages.',
  save: 'save.* — one local database write (IndexedDB transaction): start at its first write, end at commit or error. Tables only, never the data.',
  shown: 'save.shown — what the screen showed after a save: a chip in «Добавить позицию», a new line on the job, a toast.',
  ids: 'c… controls, f… fields, p… panels, l… lists, w… saves: pseudo-ids of this recording only.',
} as const;

/** Every fixed word a recording may hold. */
/** Which app made the file: the main build (GitHub Pages), the test app «MG Test» (`build:diag`), the dev server. */
export type BuildKind = 'main' | 'test' | 'dev';

export const TOKENS: ReadonlySet<string> = new Set<string>([
  DIAG_FORMAT,
  'main',
  'test',
  'dev',
  ...EVENT_NAMES,
  ...SCREENS,
  ...SCREEN_TABS,
  ...SHEETS,
  ...CONTROLS,
  ...ZONES,
  ...FIELD_TYPES,
  ...INPUT_MODES,
  ...BLUR_TO,
  ...POINTERS,
  ...VIEWPORT_SRC,
  ...LAYOUT_WHY,
  ...SCROLL_KIND,
  ...SHOWN_WHAT,
  ...RESULTS,
  ...STOP_REASONS,
  ...STATES,
  ...DISPLAY_MODES,
  ...DEVICES,
  ...ENGINES,
  ...ORIENTATIONS,
  ...MEASURES,
]);

export interface DiagEnv {
  startedAt: string;
  display: (typeof DISPLAY_MODES)[number];
  /** iPhone's own flag of a home-screen app; null where the browser does not have it. */
  navigatorStandalone: boolean | null;
  secure: boolean;
  device: (typeof DEVICES)[number];
  engine: (typeof ENGINES)[number];
  /** The OS version the browser reports (iOS 26 may report a frozen one). */
  osReported: string | null;
  screen: { w: number; h: number; dpr: number; orientation: string | null };
  window: { iw: number; ih: number; cw: number; ch: number };
  visualViewport: { w: number; h: number; top: number; scale: number } | null;
  safeArea: { top: number; right: number; bottom: number; left: number } | null;
  share: { files: boolean };
  unsupported: string[];
}

export interface DiagFile {
  format: typeof DIAG_FORMAT;
  v: typeof DIAG_V;
  about: typeof ABOUT;
  build: { version: string; date: string; commit: string | null; mode: BuildKind };
  env: DiagEnv;
  limits: { maxMs: number; maxEvents: number };
  state: (typeof STATES)[number];
  stop: { reason: (typeof STOP_REASONS)[number]; t: number } | null;
  /** Strings dropped by the privacy check (0 — nothing unexpected was there). */
  dropped: number;
  counts: Record<string, number>;
  events: DiagEvent[];
}
