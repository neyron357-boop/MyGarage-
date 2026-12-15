/*
 * «Диагностика iPhone» — what a recording is made of.
 *
 * Only numbers, true/false and the fixed words below ever go into a recording: no text of a field, no VIN, plate,
 * phone, name, message, photo, address of a screen, token, request or HTML. Elements are named by what they are in the
 * app (a fixed word), and told apart inside one recording by a pseudo-id (c1, f2, p3…) that means nothing outside it,
 * or across recordings by a signature (`s` + 8 hex: a hash of the element's own classes and its parents' — never text).
 * `clean.ts` checks every string of a recording against these words before it is kept or saved.
 *
 * v2 (v1.41, 03/12, владелец: «чтобы абсолютно каждое касание, каждую мелочь он записывал… понимал мельчайшие
 * человеческие ощущения при пользовании»): the finger's whole way (gestures, where on the control, what moved under it,
 * what it nearly hit), how soon the screen answered, every dropped frame and what moved then, each letter's delay and
 * what the app changed in a field by itself, waits, toasts, how a sheet was closed, errors, slow requests (never their
 * address), the person's own marks (two fingers held, or a shake) — and, at «Стоп», what it all means (`insights.ts`).
 */

export const DIAG_FORMAT = 'mygarage-diag';
/** v3 (v1.42, «Смена»): a recording goes on over the app's restarts (segments), its time is the clock's; `ui.issue`, `stall`, `health`, `motion`. */
export const DIAG_V = 3;

/**
 * A recording runs until «Стоп» — a whole working day (v1.42, владелец: «целые рабочие дни… 12 часов»): it ends by itself
 * only after 14 hours by the clock or 500 000 events. The iPhone closing the app in between does not end it: it goes on when
 * the app is opened again (a new segment, `rec.resume`).
 */
export const MAX_MS = 14 * 3_600_000;
export const MAX_EVENTS = 500_000;
/** An event stays in memory this long before it is put on the device (what comes into it later — an answer, a frame — is in by then). */
export const SETTLE_MS = 6_000;
/** Frames are watched while something moves and this long after (v1.42: not every frame of a whole day). */
export const ACTIVE_MS = 2_500;
/** A second's check of the app itself, also when nothing moves: late by this much — the app was busy (`stall`). */
export const STALL_MS = 250;
/** How the app is doing over the day (`health`): every this many ms. */
export const HEALTH_MS = 5 * 60_000;
/** The finished recordings the device keeps (the newest first): a day not sent yet is not lost by starting the next. */
export const KEEP_FILES = 3;
/** Geometry is read at moments, never on every frame: at most one reading per this many ms. */
export const LAYOUT_GAP_MS = 60;
/** A list's scroll: at most one event per this many ms while it moves, and its last position when it stops. */
export const SCROLL_GAP_MS = 120;
export const SCROLL_END_MS = 160;
/** «Visible confirmation» counts only this soon after a save ended. */
export const SHOWN_WITHIN_MS = 3000;
/** A list moved by this many px at once with no finger on the screen — the screen jumped by itself. */
export const SCROLL_JUMP_PX = 60;
/** What the screen did after a tap is watched until it is quiet this long, at most RESPONSE_MAX_MS. */
export const RESPONSE_QUIET_MS = 200;
export const RESPONSE_MAX_MS = 3000;
/** Two fingers held still this long — the person's own mark («здесь что-то не так»). */
export const MARK_HOLD_MS = 700;
/** While recording, what was recorded is put on the device every this many ms (and when the app goes to the background). */
export const CHECKPOINT_MS = 5_000;

/** The events (and only these). */
export const EVENT_NAMES = [
  'rec.start',
  'rec.resume',
  'rec.stop',
  'rec.hidden',
  'rec.visible',
  'rec.orientation',
  'panel.open',
  'panel.ready',
  'panel.close',
  'panel.tab',
  'field.focus',
  'field.blur',
  'field.typed',
  'field.lag',
  'field.appChange',
  'viewport',
  'layout',
  'scroll',
  'scroll.jump',
  'tap.down',
  'tap.up',
  'tap.click',
  'gesture',
  'mark',
  'frames',
  'frames.sum',
  'input.slow',
  'loaf',
  'shift',
  'save.start',
  'save.end',
  'save.shown',
  'wait.start',
  'wait.end',
  'toast.show',
  'toast.hide',
  'select',
  'menu',
  'net',
  'net.sum',
  'net.online',
  'net.offline',
  'error.js',
  'error.promise',
  'error.load',
  'error.console',
  // v1.42
  'stall',
  'health',
  'motion',
  'ui.issue',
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

export const SCREENS = ['board', 'job', 'newOrder', 'search', 'settings', 'more', 'customers', 'customer', 'vehicle', 'parts', 'money', 'whatsapp', 'notes', 'service', 'notify', 'todo', 'other'] as const;
export type ScreenName = (typeof SCREENS)[number];

/** A screen's own tabs (its address's `tab`, v1.40.3): the job's «История», Money's pages, Settings' sections… */
export const SCREEN_TABS = ['main', 'notes', 'chat', 'book', 'cash', 'expenses', 'salaries', 'debts', 'needed', 'pickup', 'ordered', 'returns', 'suppliers', 'prices', 'stock', 'business', 'rules', 'texts', 'staff', 'lists', 'services', 'categories', 'data', 'diag', 'work', 'other'] as const;

export const SHEETS = ['quickAdd', 'lineSheet', 'priceSheet', 'customerSheet', 'buySheet', 'askSheet', 'confirm', 'sheet'] as const;

// v1.52: whose move it is (domain/jobStatus.ts) — the names before it kept for the recordings made then.
export const BOARD_TABS = ['all', 'me', 'client', 'supplier', 'mech', 'away', 'inwork', 'waiting', 'requests', 'booked', 'pay', 'archive', 'debts'] as const;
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
  'backdrop',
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
  'toastAction',
  'toastClose',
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
  'keyEscape',
  'none',
] as const;

/** Where on the screen. */
export const ZONES = ['sheet', 'nav', 'bottom', 'tabbar', 'screen', 'toast', 'other'] as const;
/** `holder` — the app's own hidden field that keeps the keyboard up while a sheet opens (ui/keyboard.ts). */
export const FIELD_TYPES = ['holder', 'text', 'search', 'tel', 'number', 'email', 'url', 'password', 'date', 'time', 'textarea', 'editable', 'select', 'other'] as const;
export const INPUT_MODES = ['none', 'text', 'decimal', 'numeric', 'tel', 'search', 'email', 'url', 'default'] as const;
export const BLUR_TO = ['field', 'control', 'none'] as const;
/** Who took a field's focus (v1.41.1): the app’s blur(), the field gone or hidden, the focus moved on, from outside the page. */
export const BLUR_BY = ['app', 'gone', 'moved', 'outside'] as const;
export const POINTERS = ['touch', 'mouse', 'pen', 'other'] as const;
export const VIEWPORT_SRC = ['start', 'vv.resize', 'vv.scroll', 'win.resize'] as const;
export const LAYOUT_WHY = ['start', 'panel', 'panelSettled', 'focus', 'focusSettled', 'blur', 'blurSettled', 'viewport', 'shown', 'mark'] as const;
export const SCROLL_KIND = ['screen', 'sheet', 'page'] as const;
export const SHOWN_WHAT = ['addedChip', 'jobLine', 'toast'] as const;
export const RESULTS = ['success', 'error'] as const;
export const STOP_REASONS = ['manual', 'timeLimit', 'eventLimit', 'interrupted'] as const;
export const STATES = ['recording', 'stopped', 'interrupted'] as const;
export const DISPLAY_MODES = ['standalone', 'fullscreen', 'minimal-ui', 'browser', 'unknown'] as const;
export const DEVICES = ['iPhone', 'iPad', 'Mac', 'Android', 'Windows', 'other'] as const;
export const ENGINES = ['webkit', 'blink', 'gecko', 'other'] as const;
export const ORIENTATIONS = ['portrait-primary', 'portrait-secondary', 'landscape-primary', 'landscape-secondary', 'portrait', 'landscape'] as const;

/** The finger's way (`gesture`): what it was, which way it went, from which edge of the screen. */
export const GESTURES = ['longPress', 'swipe', 'drag', 'scroll', 'pull', 'edgeBack', 'pinch', 'twoTap'] as const;
export const DIRECTIONS = ['left', 'right', 'up', 'down'] as const;
export const EDGES = ['left', 'right', 'top', 'bottom'] as const;
/** The person's own mark: two fingers held still, or the phone shaken. */
export const MARK_HOW = ['twoFinger', 'shake'] as const;
/** Shake marks on this recording: on, the phone said no, switched off, the device has no motion. */
export const SHAKE_STATES = ['on', 'denied', 'off', 'unsupported'] as const;
/** What was going on while frames were late. */
export const DURING = ['touch', 'scroll', 'panel', 'typing', 'keyboard', 'save', 'idle'] as const;
/** How a sheet went away. */
export const CLOSE_HOW = ['x', 'backdrop', 'back', 'swipe', 'enter', 'escape', 'action', 'app'] as const;
export const WAIT_KINDS = ['loader', 'busyButton', 'skeleton'] as const;
/** What the browser itself says about a slow interaction (Event Timing) — the DOM event's own name. */
export const INPUT_EVENTS = ['pointerdown', 'pointerup', 'pointercancel', 'click', 'keydown', 'keyup', 'keypress', 'input', 'beforeinput', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'dblclick', 'contextmenu', 'compositionend', 'other'] as const;
/** What a typing was (InputEvent.inputType) — the kind of change, never what changed. */
export const INPUT_TYPES = [
  'insertText',
  'insertReplacementText',
  'insertLineBreak',
  'insertParagraph',
  'insertFromPaste',
  'insertFromDrop',
  'insertFromYank',
  'insertTranspose',
  'insertCompositionText',
  'insertFromComposition',
  'insertFromDictation',
  'deleteContentBackward',
  'deleteContentForward',
  'deleteWordBackward',
  'deleteWordForward',
  'deleteSoftLineBackward',
  'deleteHardLineBackward',
  'deleteByCut',
  'deleteByDrag',
  'deleteCompositionText',
  'historyUndo',
  'historyRedo',
  'other',
] as const;
/**
 * What a request was for, never its address: the garage server's group (`sync.push`, `ai.lines`…), the app's own files,
 * a car photo, the reader's files, a font, the address relay, the VIN decoder, anything else.
 */
export const NET_KINDS = [
  'sync.push',
  'sync.pull',
  'sync.stream',
  'sync.numbers',
  'sync.replace',
  'sync',
  'wa.send',
  'wa.media',
  'wa.chats',
  'wa',
  'ai.lines',
  'ai.voice',
  'ai.vin',
  'ai.car',
  'ai.receipt',
  'ai',
  'media',
  'push',
  'status',
  'pair',
  'claim',
  'api',
  'asset',
  'car',
  'ocr',
  'font',
  'relay',
  'vin',
  'external',
] as const;
export const ERROR_NAMES = [
  'Error',
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'AbortError',
  'NotAllowedError',
  'QuotaExceededError',
  'DataError',
  'InvalidStateError',
  'NetworkError',
  'TimeoutError',
  'SecurityError',
  'NotFoundError',
  'DatabaseClosedError',
  'ConstraintError',
  'OpenFailedError',
  'ChunkLoadError',
  // Запись 08/12: две ошибки «other» сразу после возврата из фона — имена ошибок базы, чтобы следующая запись их назвала.
  'UnknownError',
  'TransactionInactiveError',
  'PrematureCommitError',
  'VersionError',
  'InvalidAccessError',
  'other',
] as const;
export const LOAD_TAGS = ['img', 'video', 'audio', 'script', 'link', 'source', 'iframe', 'other'] as const;
export const CONSOLE_LEVELS = ['error', 'warn'] as const;
/** What the browser can measure (PerformanceObserver), named by its own words. */
export const PERF_TYPES = ['event', 'first-input', 'long-animation-frame', 'longtask', 'layout-shift', 'resource', 'paint', 'largest-contentful-paint', 'navigation', 'element', 'measure', 'visibility-state'] as const;
/** The app's language at the start (env.prefs.lang). */
export const LANGS = ['ru', 'en', 'other'] as const;
/** How the page was opened (Navigation Timing) — a resumed segment's `nav`. */
export const NAV_TYPES = ['navigate', 'reload', 'back_forward', 'prerender', 'other'] as const;

/**
 * What the look of a screen got wrong (v1.42, `ui.issue`, look.ts) — found by itself when a screen or sheet settles,
 * from sizes and styles only, never from words:
 * clipped — a label or text cut by its box (… or cut off); clippedLines — text cut after its lines; offscreen — a control
 * or text partly off the screen with nothing to scroll it into view; overflowX — the screen wider than the phone;
 * covered — a control under something else (a tap there goes to the other); overlap — two texts on top of each other;
 * spill — text out of its box; tinyText — smaller than 11 px; offScale / offWeight — a size or weight not of the app's scale
 * (iOS: 11 · 12 · 13 · 15 · 16 · 17 · 20 · 22 · 28 · 34; 400 · 500 · 600 · 700 · 800); smallTarget — a control smaller than
 * 44 pt with no larger touch area; brokenImage — a picture that did not load; blank — a screen with nothing on it;
 * underKeyboard — the field being typed in hidden by the keyboard.
 */
export const ISSUE_KINDS = ['clipped', 'clippedLines', 'offscreen', 'overflowX', 'covered', 'overlap', 'spill', 'tinyText', 'offScale', 'offWeight', 'smallTarget', 'brokenImage', 'blank', 'underKeyboard'] as const;
export type IssueKind = (typeof ISSUE_KINDS)[number];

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
  'eventTiming',
  'longAnimationFrame',
  'layoutShift',
  'touchEvents',
  'deviceMotion',
] as const;

/** What the reading of a recording found (`insights.ts`): a moment the person most likely felt. */
export const SIGNALS = [
  'mark',
  'rageTap',
  'deadTap',
  'noClick',
  'nearMiss',
  'disabledTap',
  'readOnlyTap',
  'targetMoved',
  'eatenTap',
  'slowResponse',
  'busyTap',
  'slowInput',
  'jank',
  'freeze',
  'noKeyboard',
  'keyboardLate',
  'focusLost',
  'lettersLost',
  'letterLag',
  'typedLost',
  'scrollJump',
  'layoutShift',
  'zoom',
  'selectText',
  'swipeFailed',
  'quickClose',
  'backAgain',
  'undo',
  'longWait',
  'slowSave',
  'saveFailed',
  'slowNet',
  'netFailed',
  'offline',
  'error',
  'brokenMedia',
  'consoleError',
  'stuck',
  // v1.42: the look of the screens (each `ui.issue` kind is a signal of its own), the app busy by itself, a slow start,
  // the page growing over the day
  ...ISSUE_KINDS,
  'idleStall',
  'slowLaunch',
  'growingDom',
] as const;
export type SignalKind = (typeof SIGNALS)[number];

/** Fixed notes, the same in every file: how to read it. */
export const ABOUT = {
  time: 't — ms since the start of the recording (performance.now).',
  box: 'Boxes are [x, y, w, h] in CSS px from getBoundingClientRect, null when not on the screen.',
  gap: 'viewport.gap = innerHeight − (visualViewport.offsetTop + visualViewport.height): space of the layout viewport below the visible area. A signal (keyboard, bar), not a measured keyboard height. On an iPhone innerHeight follows the visible area once iOS scrolls the page for a field low on the screen — gap goes negative there; read cover.',
  cover: 'viewport.cover = documentElement.clientHeight − visualViewport.height: how much of the app’s height is not visible (the keyboard with its bar, or a zoom). The nearest to a keyboard height a web page gets.',
  appKb: 'viewport.appKb — the app itself treats the keyboard as up (html.kb).',
  tap: 'tap.down: x, y where the finger went down; w, h the control’s size; edge — px from the finger to the control’s nearest border (small — almost missed); near/nearDist — the control nearest to a tap on nothing; disabled, ro (a read-only field). tap.up: held ms, moved px, cancel (the browser took the touch), shift — px the control’s middle moved under the finger between down and up (a press shrinking it does not move its middle; before 1.41.1 — its edges). key — which of the app’s buttons, by the key of its words in the app’s dictionary (i18n), when its words are exactly one entry; never the words. tap.click: fromDown, nextFrame (ms to the next frame — the app’s own work), haptic (the phone ticked), firstChange / paint / settled — ms to the first change of the page, the frame that showed it, the last change; changes — how many. ctl keyEnter / keyEscape — keys in a field, no other key is noted.',
  gesture: 'gesture — the finger’s whole way when it was more than a tap: kind, fingers, ms, dx dy (px), path (px walked), speed / end (px per ms, fastest and at release), dir, edge (the screen edge it started at), x y (start), on (the control under it), scrolled (a list moved under it).',
  mark: 'mark — the person marked the moment themself: two fingers held still (twoFinger) or the phone shaken (shake), with what was on the screen.',
  frames: 'frames — late frames together: from, ms, frames, long (late ones), dropped (frames missed), worst (ms), worstAt (when the worst frame began) with worstDuring, during (touch · scroll · panel · typing · keyboard · save · idle). frames.sum — the whole recording; base — the usual frame (16.7 = 60 Hz).',
  perf: 'input.slow / loaf / shift — what the browser itself measured, where it can (Event Timing, Long Animation Frames, Layout Shift; not in Safari — env.perf lists what was there).',
  typing: 'field.typed — a field’s typing, at blur: inputs, ins / del (characters in and out, never which), types (InputEvent.inputType), latMid / latMax (ms from a key to the frame that showed it), appChanges, left (characters it held when left). field.focus: afterTap (ms since the last tap’s click), afterHold / framesAfterHold (after the keyboard holder’s focus — ui/keyboard.ts), cam (the app’s camera still taken, kept after it closed). field.blur: to, by (app — the app’s blur(); gone — the field removed or hidden; moved — the focus went to another; outside — none of these: the keyboard’s own button, the phone). field.lag — one late letter. field.appChange — the app changed the field’s text by itself: delta (characters), sinceInput, sinceTap, afterEnter (ms).',
  tab: 'panel.tab — the screen on top changed its own tab (its address’s tab, a fixed word): a swipe or a tap between the job and its «История», Money’s pages.',
  panel: 'panel.ready — its animation ended (ms after open). panel.close — ms it was open, taps in it, typed (inputs) and unsaved (inputs after the last save), left (characters the typed fields still held), how it went (x · backdrop · back · swipe · enter · escape · action · app).',
  save: 'save.* — one local database write (IndexedDB transaction): start at its first write, end at commit or error. Tables only, never the data.',
  shown: 'save.shown — what the screen showed after a save: a chip in «Добавить позицию», a new line on the job, a toast.',
  waits: 'wait.start / wait.end — a spinner, a busy button or a skeleton on the screen, and how long. toast.show / toast.hide — a message at the bottom (action: it had a button such as «Отменить»), ms it stayed.',
  net: 'net — a request that was slow (≥ 1 s) or failed: kind (what for — never the address), ms, size, status. net.sum — all requests of a kind. net.online / net.offline.',
  errors: 'error.js / error.promise — the error’s name only; error.load — a picture or file that did not load (tag); error.console — how many console errors and warnings (no text).',
  ids: 'c… controls, f… fields, p… panels, l… lists, w… saves, o… toasts and waits: pseudo-ids of this recording only. sig (s + 8 hex) — the same control in every recording: a hash of its classes.',
  insights: 'insights — what the recording means, made from the events when it stopped: signals (each a moment: t, kind, sev 1–3, screen, sheet, ctl…), and summary numbers.',
  clock: 'v3: t is the clock’s — the moment is env.startedAt + t (the garage’s time: Asia/Dubai, UTC+4), over the app’s restarts too.',
  segments: 'rec.resume — the app was opened again during the recording (the iPhone had closed it): seg (1, 2…), gap (ms since the last event before), nav (how the page was opened), boot (ms from the page’s start to the recording going on), fcp / dom (ms to the first paint and to the page parsed, where measured). Pseudo-ids go on from the segment before.',
  stall: 'stall — a second’s check of the app came late (ms) while it was visible: the app was busy; loop — frames were being watched then (false: nothing moved — the app busy by itself), during.',
  health: 'health — every 5 minutes: nodes (elements on the page), screens (in the phone’s stack), sheets, imgs, heap (MB, where the browser says), store (MB used by the app’s storage, where the browser says).',
  motion: 'motion — the phone itself, every minute while it was in use (with the motion sensor on): moving / flat (share of the time it moved / lay flat), jolts, n (readings).',
  look: 'ui.issue — what the look of a screen got wrong, found by itself when it settled (kinds: see ISSUE_KINDS in the source): screen, sheet, zone, ctl, key, sig, cls (the element’s classes — of the app’s own styles only, «.name»), box, n (px over, or how many; smallTarget — the smaller side, w / h its touch area), ell (clipped: cut with «…» — on purpose, quieter), size / weight (of the text), byZone / byCtl / byCls (what covers it), bCls (the other text of an overlap).',
  tap2: 'v3 tap.down: cls — the control’s classes (of the app’s styles only); force / r — the screen’s reading of the finger (pressure 0–1, radius px) where it gives one. gesture: scale (a pinch), force, r.',
} as const;

/** Which app made the file: the main build (GitHub Pages), the test app «MG Test» (`build:diag`), the dev server. */
export type BuildKind = 'main' | 'test' | 'dev';

/** Every fixed word a recording may hold. */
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
  ...BLUR_BY,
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
  ...GESTURES,
  ...DIRECTIONS,
  ...EDGES,
  ...MARK_HOW,
  ...SHAKE_STATES,
  ...DURING,
  ...CLOSE_HOW,
  ...WAIT_KINDS,
  ...INPUT_EVENTS,
  ...INPUT_TYPES,
  ...NET_KINDS,
  ...ERROR_NAMES,
  ...LOAD_TAGS,
  ...CONSOLE_LEVELS,
  ...PERF_TYPES,
  ...LANGS,
  ...SIGNALS,
  ...NAV_TYPES,
  ...ISSUE_KINDS,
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
  /** v2: what the browser can measure here (PerformanceObserver types). */
  perf?: string[];
  /** v2: the person's settings that change how the app feels (system and the app's own, on this device). */
  prefs?: {
    reducedMotion: boolean;
    reducedTransparency: boolean;
    moreContrast: boolean;
    dark: boolean;
    /** The system's text size, as the body font of the phone (17 — the usual iPhone size). */
    textPx: number | null;
    haptics: boolean;
    uiSounds: boolean;
    lang: 'ru' | 'en' | 'other';
  };
  /** v2: shake marks on this recording. */
  shake?: (typeof SHAKE_STATES)[number];
  /** v2: how many touch points the screen reports. */
  touchPoints?: number;
}

/** One moment the reading of a recording found. */
export interface Signal {
  t: number;
  kind: SignalKind;
  /** 1 — noticed, 2 — annoying, 3 — the person was stopped. */
  sev: 1 | 2 | 3;
  screen: string | null;
  sheet?: string | null;
  ctl?: string | null;
  id?: string | null;
  sig?: string | null;
  ms?: number | null;
  n?: number | null;
  /** Which of the app's buttons (uiKeys.ts), from the tap that made the signal. */
  key?: string | null;
  /** v1.42: the element's classes (of the app's own styles), from the tap or the look that made the signal. */
  cls?: string[] | null;
  /** For a mark: what the reading found in the 10 s before it. */
  before?: string[];
}

export interface Insights {
  v: 1 | 2;
  /** Length, ms. */
  ms: number;
  signals: Signal[];
  /** Signal kinds, the heaviest first (sum of severities). */
  top: string[];
  count: Record<string, number>;
  screens: { name: string; ms: number; visits: number; taps: number; signals: number }[];
  taps: { n: number; onControls: number; onNothing: number; small: number; edgeMid: number | null; fingerMid: number | null };
  response: { n: number; firstMid: number | null; firstP90: number | null; paintMid: number | null; paintMax: number | null; openMid: number | null; openMax: number | null };
  frames: { total: number; late: number; dropped: number; worst: number; base: number | null; smooth: number | null };
  keyboard: { opens: number; upMid: number | null; upMax: number | null };
  typing: { fields: number; inputs: number; deletes: number; lagMax: number | null; latMid: number | null };
  saves: { n: number; mid: number | null; max: number | null; errors: number };
  marks: number;
  /** v1.42 (v 2): the day by the hour (the garage's clock), where it went wrong (screen · sheet · control), the look's findings, starts, the app busy by itself, the page over the day. */
  hours?: { h: number; ms: number; taps: number; signals: number; heavy: number; dropped: number; stalls: number }[];
  places?: { screen: string | null; sheet: string | null; ctl: string | null; key: string | null; cls: string[] | null; kinds: string[]; n: number; weight: number }[];
  design?: { kind: string; sig: string | null; cls: string[] | null; key: string | null; ctl: string | null; screens: string[]; sheet: string | null; n: number; t: number; box: number[] | null; size: number | null }[];
  launches?: { n: number; mid: number | null; max: number | null };
  stalls?: { n: number; idle: number; max: number | null };
  health?: { nodesFirst: number | null; nodesMax: number | null; nodesLast: number | null; heapMax: number | null };
  segments?: number;
}

export interface DiagFile {
  format: typeof DIAG_FORMAT;
  v: 1 | 2 | 3;
  about: typeof ABOUT;
  build: { version: string; date: string; commit: string | null; mode: BuildKind };
  env: DiagEnv;
  limits: { maxMs: number; maxEvents: number };
  state: (typeof STATES)[number];
  stop: { reason: (typeof STOP_REASONS)[number]; t: number } | null;
  /** Strings dropped by the privacy check (0 — nothing unexpected was there). */
  dropped: number;
  counts: Record<string, number>;
  /** v2: what the recording means (made at «Стоп»; a v1 file has none). */
  insights?: Insights;
  events: DiagEvent[];
}

/**
 * A finished recording as the device keeps it (v1.42): what it means and how it ended, and the file itself — a ZIP of the
 * JSON, made off the page when it stopped (a whole day's events are never in the page's memory at once). A recording kept
 * by an earlier version (its JSON as it was) has `file` instead.
 */
export interface KeptRec {
  /** When it started (ISO) — also its key on the device. */
  id: string;
  build: DiagFile['build'];
  env: DiagEnv;
  limits: DiagFile['limits'];
  state: DiagFile['state'];
  stop: DiagFile['stop'];
  counts: Record<string, number>;
  insights?: Insights;
  /** Events, length (ms), segments. */
  n: number;
  ms: number;
  segs: number;
  dropped: number;
  /** The ZIP (application/zip) and its size in bytes; the JSON inside, uncompressed. */
  blob: Blob | null;
  size: number;
  rawSize: number;
  /** A recording of v1.41 kept as its JSON. */
  file?: DiagFile;
}
