import { useSyncExternalStore } from 'react';
import { uiSound, type UiSound } from './sound';

/**
 * Tactile feedback.
 *
 * iPhone (iOS 18+): WebKit has no vibration API. The one haptic a page gets is the system tap of a
 * switch control (`<input type="checkbox" switch>`), and since iOS 26.5 only for a trusted click —
 * the user's own tap, not a script's `click()` (WebKit: CheckboxInputType::willDispatchClick needs
 * `state.trusted`; a label forwards trust from the tap, Element::dispatchSimulatedClick). So every
 * control that should tick gets a transparent `<label for="mg-haptic">` laid over it: the finger
 * lands on the label, the click bubbles to the control as usual (its handler runs), and the label
 * forwards a trusted click to one hidden switch, which plays the tap. Labels do not catch scrolling
 * and only click on a real tap. Mantine's own check boxes and switches become switch controls
 * themselves. Segments of a segmented control (labels already) get a switch laid over them that
 * selects the segment.
 *
 * Android: `navigator.vibrate` with short patterns, from the same taps.
 * Everything else: silent. Switched off in "More → Appearance" (kept per device).
 */
export type Haptic = 'selection' | 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error';

const KEY = 'mygarage.haptics';
/** Dev aid: lay the labels in any browser (to check that controls still work under them). */
const FORCE_LABELS_KEY = 'mygarage.hapticLabels';
const SWITCH_ID = 'mg-haptic';

/** Android vibration patterns (ms on, ms off, …). */
const PATTERNS: Record<Haptic, number[]> = {
  selection: [5],
  light: [10],
  medium: [18],
  heavy: [28],
  success: [10, 70, 16],
  warning: [18, 90, 18],
  error: [24, 60, 24, 60, 24],
};

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

let enabled = read();
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

export function hapticsEnabled(): boolean {
  return enabled;
}

export function setHapticsEnabled(on: boolean) {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // ignore
  }
  document.documentElement.classList.toggle('no-haptics', !on);
  subs.forEach((f) => f());
  scheduleScan();
  if (on) haptic('selection');
}

export function useHaptics(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, hapticsEnabled), setHapticsEnabled];
}

/** iPhone, iPad (also the ones that call themselves a Mac). */
export function isApple(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/**
 * iOS major.minor from the user agent, only good for "older than 18" (iOS 26 reports a frozen 18.x;
 * iPads that present themselves as a Mac report none).
 */
export function iosVersion(): number | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const m = /OS (\d+)[_.](\d+)/.exec(navigator.userAgent);
  return m ? Number(m[1]) + Number(m[2]) / 100 : undefined;
}

function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && !isApple();
}

function supportsSwitch(): boolean {
  if (typeof document === 'undefined') return false;
  const probe = document.createElement('input');
  probe.type = 'checkbox';
  return 'switch' in probe;
}

function forcedLabels(): boolean {
  try {
    return localStorage.getItem(FORCE_LABELS_KEY) === '1';
  } catch {
    return false;
  }
}

/** Taps get their haptic from labels over the controls (iPhone; or forced for a check in another browser). */
function usesLabels(): boolean {
  return (isApple() && supportsSwitch()) || forcedLabels();
}

/** Whether this device can answer a tap at all (the setting is shown only then). */
export function hapticsAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  if (isApple()) {
    // The switch control exists since iOS 17.4; it taps since iOS 18.
    const v = iosVersion();
    return supportsSwitch() && (v === undefined || v >= 18);
  }
  return canVibrate();
}

/**
 * Whether a switch under a held finger can tick as the finger slides (v0.68, iPhone only). WebKit follows a finger held
 * on a switch control (200 ms after it lands) and plays the switch's own haptic each time the thumb's side flips
 * (CheckboxSwitch::updateIsSwitchVisuallyOnFromAbsoluteLocation → performSwitchHapticFeedback, PointerTracking) — so a
 * hidden switch under the finger, moved so the finger is on its other side, ticks once per move (the «＋» quick actions).
 */
export function slideTicksAvailable(): boolean {
  return enabled && isApple() && hapticsAvailable();
}

/**
 * A haptic started by the app itself (after a payment is saved, a photo taken). Android only: on an
 * iPhone a page cannot start one — there the user's taps tick through the labels.
 */
/** v1.19.7: each kind's sound (ui/sound.ts) — every `haptic()` of the app sounds, on the iPhone too (it does not vibrate). */
const SOUND: Record<Haptic, UiSound> = { selection: 'tick', light: 'tap', medium: 'thunk', heavy: 'thunk', success: 'success', warning: 'warning', error: 'error' };

export function haptic(kind: Haptic = 'light') {
  uiSound(SOUND[kind]);
  if (!enabled || !canVibrate()) return;
  try {
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    // not supported
  }
}

/* ---------------- Labels over the controls ---------------- */

/** Controls that tick: buttons of every kind, chips, tabs, the tab bar, photo and viewer buttons. */
const TAPPABLE = [
  'button.mantine-Button-root:not([type="submit"])',
  'button.mantine-ActionIcon-root:not([type="submit"])',
  'button.mantine-CloseButton-root',
  'button.mantine-UnstyledButton-root.choice-card',
  'button.chip',
  'button.price-tap',
  // «Все дела» (v1.108): what folds, a row's tick, its main button; a thing's sheet — the message it came from
  'button.day-fold',
  'button.day-all',
  'button.day-tick',
  'button.day-main',
  'button.todo-from',
  // v1.75: a battery line's warranty, the card's camera
  'button.line-warranty',
  'button.warranty-shoot',
  // v1.133: the mechanic's word on a line
  'button.line-pc',
  // v1.79: the shelf — a job's use of it, «Готово»'s rows, a product picked, the camera of a stocktaking
  'button.shelf-chip',
  'button.shelf-out-row',
  'button.shelf-pick',
  'button.shelf-start',
  'button.shelf-shoot',
  // v1.82: «Зам» — its corner, its bubble, a story's things
  'button.zam-corner',
  'button.zam-says-body',
  'button.zam-face-btn',
  'button.zam-about',
  'button.zam-more',
  'button.zam-after-row',
  // v1.19: a job's state (its tab on the board) and a customer's tab head on the board
  'button.phase-state-button',
  'button.board-customer-head',
  // v1.19.8: the parts' tiles and a job's head
  'button.parts-sum-tile',
  'button.parts-job-head',
  // v1.44: the part card's tools and its offers' add tile
  'button.line-tool',
  'button.line-offer-add',
  // v1.24: the stock's job under a part, a part to find the shelf has
  'button.stock-job-main',
  'button.parts-in-stock',
  // v1.05: the multi-scanner's paper (its seller, its photo) and a supplier's invoices on its card
  'button.papers-seller',
  'button.papers-photo',
  'button.supplier-papers',
  // v1.06.1: a price of the book in «+ Цена»
  'button.price-hint-row',
  // v1.111: what a money entry is for — the finder's field, a car of the strip, the car picked
  'button.find-field',
  'button.car-tile',
  'button.link-card-open',
  // v0.81: a draft line's «+ Цена» and its price; the quick sheet's kinds, hints and «×».
  'button.price-add',
  'button.price-tap-row',
  'button.qa-kind',
  'button.qa-row',
  'button.qa-added-x',
  // the line-items rework (18/12): the kind by the field, the count's − +
  'button.qa-kind-pill',
  'button.qa-qty-btn',
  'button.ask-row',
  'button.day-pill-input',
  // v1.147: the rows of a new entry — the day, the way, the category; the three ways side by side
  'button.entry-line',
  'button.entry-day-input',
  'button.entry-way',
  'button.accent-swatch',
  'button.garage-card',
  'button.money-card-main',
  'button.money-card-sum',
  'button.job-card-open',
  'button.action-tile',
  // v1.115: the model's example photo and the camera on it
  'button.job-cover-view',
  'button.job-cover-take',
  // …another car's plate on a photo's sheet; the tracker's folded status, the net profit's lines
  'button.plate-taken',
  'button.fin-status-line',
  'button.fin-profit-row',
  'button.fin-go-row',
  '.scroll-tabs > button',
  '.tab-bar button',
  'button.tab-plus',
  'button.quick-item',
  'button.car-shot-img',
  // v1.107: «Проверить ИИ» on it — its own label, as every control over another one needs
  'button.car-shot-ai',
  'button.car-shot-x',
  'button.part-thumb',
  // v0.52: a line's pictures on top of its sheet (its own and the AI's).
  'button.line-media-tile',
  // v1.160: a part's card — its shops, the line under its name
  'button.shop-tile',
  'button.part-words',
  'button.job-card-doc',
  'button.debt-side',
  'button.month-chip',
  // v0.99: the settings' sections on a phone; the WhatsApp «Перевести» / «Текст».
  'button.settings-tab',
  'button.wa-extra-ask',
  // v1.60: «Ответ как я» — its button in the field and the reply's own buttons
  'button.wa-mine-btn',
  'button.wa-mine-act',
  'button.wa-mine-send',
  'button.suggest',
  'button.swipe-btn',
  'button.search-cancel',
  'button.voice-rate',
  'button.note-pick',
  'button.jc-pin',
  'button.note-quote',
  '.viewer button',
  '.cam button',
  // v0.38: the round "‹" and "×" of a screen's head, the search's ×, a row of a list, the job's own lines (its
  // complaint, the last visit), a notice's "Undo", a note's photo and video, and every plain button.
  'button.nav-back',
  'button.nav-close',
  'button.search-clear',
  'button.mantine-UnstyledButton-root',
  'button.note-photo',
  'button.note-video',
  'button.vp-big',
  'button.plate-scan-pill',
  '.list-row.clickable:not(.swipe-row)',
  'button.star-btn',
  // v0.70: a line's «×2?».
  'button.qty-short',
  // v0.71: the VIN under the car's name.
  'button.vin-line',
  // v0.89: the photo-or-VIN question under the car's name.
  'button.car-check-pill',
].join(',');
/** Real check boxes and switches: they become switch controls and tick by themselves. */
const CHECKABLE = '.mantine-Switch-input, .mantine-Checkbox-input, .mantine-Chip-input';
/** Segments are labels of radio buttons already: a switch laid over each selects its radio. */
const SEGMENT = '.mantine-SegmentedControl-control';

let switchEl: HTMLInputElement | null = null;

function ensureSwitch(): HTMLInputElement {
  if (switchEl?.isConnected) return switchEl;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.id = SWITCH_ID;
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  // No box: it is never focused (a label click must not take the keyboard away) and never shown.
  input.style.display = 'none';
  document.body.appendChild(input);
  switchEl = input;
  return input;
}

function addLabel(el: Element) {
  for (const c of Array.from(el.children)) if (c.classList.contains('haptic-hit')) return;
  const label = document.createElement('label');
  label.className = 'haptic-hit';
  label.htmlFor = SWITCH_ID;
  label.setAttribute('aria-hidden', 'true');
  el.appendChild(label);
}

function addSegmentSwitch(control: Element) {
  for (const c of Array.from(control.children)) if (c.classList.contains('haptic-switch')) return;
  const radio = control.querySelector<HTMLInputElement>('input[type="radio"]');
  if (!radio) return;
  const sw = document.createElement('input');
  sw.type = 'checkbox';
  sw.setAttribute('switch', '');
  sw.className = 'haptic-switch';
  sw.tabIndex = -1;
  sw.setAttribute('aria-hidden', 'true');
  // The finger lands on the switch (it ticks); the segment is then chosen as if its label was tapped.
  sw.addEventListener('click', () => {
    if (!radio.checked && !radio.disabled) radio.click();
  });
  control.appendChild(sw);
}

let frame = 0;
/** What changed since the last frame: the scan looks there only (`null` — everything, as at start or on the setting). */
let changed: Set<Element> | null = null;

/** Labels, segment switches and switch controls for what is in `root` (and `root` itself). */
function scanIn(root: Element | Document, on: boolean) {
  const each = (sel: string, f: (el: Element) => void) => {
    if (root instanceof Element && root.matches(sel)) f(root);
    root.querySelectorAll(sel).forEach(f);
  };
  if (on) {
    each(TAPPABLE, addLabel);
    each(SEGMENT, addSegmentSwitch);
  }
  each(CHECKABLE, (el) => {
    const input = el as HTMLInputElement;
    if (on && !input.hasAttribute('switch')) input.setAttribute('switch', '');
    else if (!on && input.hasAttribute('switch')) input.removeAttribute('switch');
  });
}

/**
 * Once a frame: only where the page changed — not the whole app (every screen kept under the one in front) on each
 * change: a scan of everything on every key typed kept the iPhone busy enough to lose the keys.
 */
function scan() {
  frame = 0;
  if (typeof document === 'undefined') return;
  const on = enabled && usesLabels();
  if (on) ensureSwitch();
  const roots = changed;
  changed = new Set();
  if (!roots) return scanIn(document, on);
  for (const el of roots) if (el.isConnected) scanIn(el, on);
}

/** A scan of everything, next frame (at start; the setting turned on or off). */
function scheduleScan() {
  changed = null;
  if (!frame && typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(scan);
}

/** What the page added (and where it took something away — a button whose words changed loses its label). */
function onMutations(records: MutationRecord[]) {
  if (changed)
    for (const r of records) {
      if (r.target.nodeType === 1) changed.add(r.target as Element);
      r.addedNodes.forEach((n) => n.nodeType === 1 && changed!.add(n as Element));
    }
  if (!frame && typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(scan);
}

/** Selectors for the Android vibration (taps on the same controls). */
const SELECTION = '.tab-bar button, .scroll-tabs button, .chip, .mantine-SegmentedControl-label, .mantine-Switch-track, .mantine-Switch-input, .mantine-Checkbox-input, .mantine-Chip-label, .choice-card';
const LIGHT = '.mantine-Button-root, .mantine-ActionIcon-root, .tab-plus, .suggest, .voice-rate';

/**
 * Called once at start: lays the labels over controls as they appear (one observer for the whole
 * app, so no screen has to ask), and vibrates on Android.
 */
export function installHaptics() {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('no-haptics', !enabled);
  if (usesLabels()) {
    document.documentElement.classList.add('haptic-labels');
    new MutationObserver(onMutations).observe(document.body, { childList: true, subtree: true });
    scheduleScan();
  }
  if (canVibrate()) {
    document.addEventListener(
      'click',
      (e) => {
        const t = e.target as Element | null;
        if (!e.isTrusted || !t || typeof t.closest !== 'function') return;
        if (t.closest('.viewer')) return;
        if (t.closest(LIGHT)) haptic('light');
        else if (t.closest(SELECTION)) haptic('selection');
      },
      { capture: true, passive: true },
    );
  }
}
