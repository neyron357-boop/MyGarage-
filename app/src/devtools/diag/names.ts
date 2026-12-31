import { BOARD_TABS, QA_KINDS, SCREEN_TABS, type ScreenName } from './schema';

/*
 * What an element is, in fixed words — read from the app's own classes and data attributes, never from what is
 * written on or in it (a button may carry a customer's name, a chip a plate, a route an order's id).
 */

/** A screen by its path — only the pattern, never the path itself (it holds ids). */
export function screenName(path: string): ScreenName {
  const p = path.split('?')[0].replace(/\/+$/, '') || '/';
  if (p === '/') return 'board';
  if (p === '/orders/new') return 'newOrder';
  if (/^\/orders\/[^/]+(\/(intake|invoice|suppliers))?$/.test(p)) return 'job';
  if (p === '/search') return 'search';
  if (p === '/settings') return 'settings';
  if (p === '/more') return 'more';
  if (p === '/customers') return 'customers';
  if (/^\/customers\/[^/]+(\/about)?$/.test(p)) return 'customer';
  if (/^\/vehicles\/[^/]+$/.test(p)) return 'vehicle';
  if (p === '/parts') return 'parts';
  if (p === '/money' || p.startsWith('/money/')) return 'money';
  if (p === '/whatsapp' || p.startsWith('/whatsapp/')) return 'whatsapp';
  if (p === '/notes') return 'notes';
  if (p === '/service') return 'service';
  if (p === '/notify') return 'notify';
  if (p === '/todo' || p === '/todo/all') return 'todo';
  return 'other';
}

/** The screen an element is on (phone: the stack's screens carry their path; a PC: the window's address). */
export function screenOf(el: Element | null): ScreenName {
  const s = el?.closest('.screen');
  const path = s?.getAttribute('data-path');
  if (path) return screenName(path);
  return screenName(location.hash.replace(/^#/, '') || '/');
}

const SHEET_CLASSES: [string, string][] = [
  ['qa-sheet', 'quickAdd'],
  ['line-sheet', 'lineSheet'],
  ['price-sheet', 'priceSheet'],
  ['customer-sheet', 'customerSheet'],
  ['buy-sheet', 'buySheet'],
  ['ask-sheet', 'askSheet'],
];

export function sheetName(el: Element): string {
  for (const [cls, name] of SHEET_CLASSES) if (el.classList.contains(cls)) return name;
  // A question about one thing (ConfirmModal, v1.40): an alert in the middle, not a sheet.
  if (el.closest('.mg-alert')) return 'confirm';
  return 'sheet';
}

/** The open sheets and dialogs (Mantine's content element carries role="dialog"). */
export const DIALOG_SELECTOR = '.mantine-Modal-content, .mantine-Drawer-content, [role="dialog"]';

export function dialogOf(el: Element | null): Element | null {
  return el?.closest(DIALOG_SELECTOR) ?? null;
}

/** A screen's own tab from the window's address (`#/orders/…?tab=notes`): a fixed word, `other`, or none. */
export function screenTab(hash: string): string | null {
  const q = hash.indexOf('?');
  if (q < 0) return null;
  const tab = new URLSearchParams(hash.slice(q + 1)).get('tab');
  if (tab === null) return null;
  return (SCREEN_TABS as readonly string[]).includes(tab) ? tab : 'other';
}

export function zoneOf(el: Element): string {
  if (dialogOf(el)) return 'sheet';
  if (el.closest('.mantine-Notification-root, .mantine-Notifications-root')) return 'toast';
  if (el.closest('.screen-nav, .nav-bar')) return 'nav';
  if (el.closest('.tab-bar-wrap, .tab-bar, .tab-plus')) return 'tabbar';
  if (el.closest('.screen-bottom, .sticky-bar')) return 'bottom';
  if (el.closest('.screen, .page-shell')) return 'screen';
  return 'other';
}

export const CONTROL_SELECTOR = [
  'button',
  'a[href]',
  '[role="button"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="menuitem"]',
  'input[type="checkbox"]',
  'input[type="radio"]',
  '.list-row.clickable',
  'label.mantine-SegmentedControl-label',
  // v2: the dimmed space around a sheet (a tap there closes it).
  '.mantine-Modal-overlay',
  '.mantine-Drawer-overlay',
].join(', ');

const pick = <T extends string>(v: string | null, allowed: readonly T[]): T | null => (v && (allowed as readonly string[]).includes(v) ? (v as T) : null);

/** The control under a tap and its fixed name; `null` — the tap was not on a control. */
export function controlOf(target: EventTarget | null): { el: Element; name: string } | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest(CONTROL_SELECTOR);
  if (!el) return null;
  return { el, name: controlName(el) };
}

export function controlName(el: Element): string {
  if (el.matches('.mantine-Modal-overlay, .mantine-Drawer-overlay')) return 'backdrop';
  if (el.closest('.mantine-Notification-root')) return el.matches('.mantine-Notification-closeButton, .mantine-CloseButton-root') ? 'toastClose' : 'toastAction';
  if (el.matches('[data-add-line]')) return 'addLine';
  // v1.145: the board's lists — its title («boardTab»), and the menu it opens.
  if (el.matches('[data-board-lists]')) return 'boardTab';
  if (el.matches('[data-board-list]')) {
    const q = pick(el.getAttribute('data-board-list'), BOARD_TABS);
    return q ? `boardTab.${q}` : 'boardCustomer';
  }
  if (el.matches('.job-card-open') || el.closest('.job-card, .job-mini')) return 'jobCard';
  if (el.matches('.nav-back')) return 'back';
  if (el.matches('.mantine-Modal-close, .mantine-Drawer-close, [data-sheet-close]')) return 'sheetClose';
  if (el.matches('.qa-kind')) {
    const k = pick(el.getAttribute('data-qa-mode'), QA_KINDS);
    return k ? `qaKind.${k}` : 'radio';
  }
  if (el.matches('.qa-new')) return 'qaAddTyped';
  if (el.matches('.qa-row')) return 'qaSuggestion';
  if (el.matches('.qa-added-x')) return 'qaUndo';
  if (el.closest('.qa-field')) return el.hasAttribute('data-qa-voice') ? 'qaVoice' : 'qaAdd';
  if (el.closest('[data-qa-together], [data-qa-templates]')) return 'qaChip';
  if (el.closest('.tab-bar')) return 'tabBar';
  if (el.matches('.tab-plus') || el.closest('.tab-plus')) return 'plus';
  if (el.closest('.sticky-bar')) return 'stickyBar';
  if (el.closest('.sheet-footer')) return 'sheetFooter';
  if (el.matches('.action-tile')) return 'tile';
  if (el.matches('.chip')) return 'chip';
  if (el.matches('.list-row') || el.closest('.list-row')) return 'row';
  if (dialogOf(el) && el.matches('button')) return 'sheetButton';
  const role = el.getAttribute('role');
  if (role === 'tab' || role === 'radio' || role === 'option' || role === 'switch' || role === 'checkbox' || role === 'menuitem') return role;
  if (el.matches('input[type="checkbox"]')) return 'checkbox';
  if (el.matches('input[type="radio"], label.mantine-SegmentedControl-label')) return 'radio';
  if (el.matches('a[href]')) return 'link';
  return 'button';
}

/** A field that takes the keyboard (typing into it), or null. */
export function fieldOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  if (target.isContentEditable) return target;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return target;
  if (target instanceof HTMLInputElement && !/^(checkbox|radio|button|submit|reset|range|color|file|image|hidden)$/i.test(target.type)) return target;
  return null;
}

const FIELD_TYPES = ['text', 'search', 'tel', 'number', 'email', 'url', 'password', 'date', 'time'];
const MODES = ['none', 'text', 'decimal', 'numeric', 'tel', 'search', 'email', 'url'];

/** What kind of field (its type and keyboard), never its name, label, placeholder or value. */
export function fieldKind(el: HTMLElement): { type: string; mode: string; readOnly: boolean } {
  let type = 'other';
  // The app's keyboard holder (ui/keyboard.ts): a hidden field of the page itself, focused in the tap that opens a sheet.
  if (el instanceof HTMLInputElement && el.parentElement === document.body && el.getAttribute('aria-hidden') === 'true') type = 'holder';
  else if (el.isContentEditable) type = 'editable';
  else if (el instanceof HTMLTextAreaElement) type = 'textarea';
  else if (el instanceof HTMLSelectElement) type = 'select';
  else if (el instanceof HTMLInputElement) type = FIELD_TYPES.includes(el.type) ? el.type : 'other';
  const m = el.getAttribute('inputmode');
  const mode = m && MODES.includes(m) ? m : 'default';
  const readOnly = (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.readOnly;
  return { type, mode, readOnly };
}

/*
 * A control's signature (v2): the same control in every recording, never its words. A hash (FNV-1a, 32 bit) of the tag and
 * classes of the element and of its parents up to three that have classes (state classes left out: a selected chip is
 * the same chip), up to its screen or sheet. Run on the app in a browser (`sigOf` on each element) to find which it is.
 */
const STATE_CLASS = /^(active|selected|checked|open|opened|closed|loading|disabled|pressed|hover|hovered|focus|focused|dragging|sorting|visible|hidden|on|off|tap|haptic-hit)$|^is-|^has-|-(active|selected|open|on|off|pressed|loading)$/;

/**
 * The classes of the app's own styles, «.name» (v1.42) — read from its stylesheets once (again when more were added): an
 * element's class is told only if the app's styles have it (clean.ts lets only these through). Not read on a tap — warmed
 * a moment after the recording starts (`warmClasses`).
 */
let css: { set: Set<string>; sheets: number } | null = null;
const CLASS_RE = /\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g;

export function appClasses(): ReadonlySet<string> {
  if (typeof document === 'undefined') return new Set();
  const n = document.styleSheets.length;
  if (css && css.sheets === n) return css.set;
  const set = new Set<string>();
  const walk = (rules: CSSRuleList) => {
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      const sel = (rule as CSSStyleRule).selectorText;
      if (sel) for (const m of sel.matchAll(CLASS_RE)) set.add('.' + m[1]);
      const inner = (rule as CSSGroupingRule).cssRules;
      if (inner && inner.length) walk(inner);
    }
  };
  for (const sheet of Array.from(document.styleSheets))
    try {
      walk(sheet.cssRules);
    } catch {
      // another site's stylesheet: not the app's
    }
  css = { set, sheets: n };
  return set;
}

/** Reads the app's classes now (in a quiet moment), so that a tap never waits for it. */
export function warmClasses(): void {
  appClasses();
}

/** An element's classes of the app's styles (up to 3; none of its own — its nearest parent's), «.name»; null — none known yet. */
export function classesOf(el: Element | null): string[] | null {
  if (!css || !el) return null;
  const set = css.set;
  let e: Element | null = el;
  for (let up = 0; e && up < 4; e = e.parentElement, up++) {
    if (e === document.body) break;
    const own = Array.from(e.classList)
      .filter((c) => !STATE_CLASS.test(c))
      .map((c) => '.' + c)
      .filter((c) => set.has(c))
      .slice(0, 3);
    if (own.length) return own;
    if (e.matches('.screen') || e.matches(DIALOG_SELECTOR)) break;
  }
  return null;
}

export function sigOf(el: Element): string {
  const parts: string[] = [];
  let e: Element | null = el;
  for (let classed = 0, steps = 0; e && classed < 4 && steps < 10; e = e.parentElement, steps++) {
    if (e === document.body || e.matches('.screen')) break;
    const cls = Array.from(e.classList)
      .filter((c) => !STATE_CLASS.test(c))
      .sort()
      .join('.');
    if (cls || steps === 0) parts.push(e.tagName.toLowerCase() + (cls ? `.${cls}` : ''));
    if (cls) classed++;
    if (e.matches(DIALOG_SELECTOR)) break;
  }
  let h = 0x811c9dc5;
  const text = parts.join('>');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `s${h.toString(16).padStart(8, '0')}`;
}

/** Where a control leads (its `data-route` or `#/` link): the screen's fixed word, never the address. */
export function routeOf(el: Element): ScreenName | null {
  const r = el.getAttribute('data-route') ?? (el.matches('a[href^="#/"]') ? (el.getAttribute('href') ?? '').slice(1) : null);
  return r ? screenName(r) : null;
}

/** Whether the control could not be used when it was tapped. */
export function isDisabled(el: Element): boolean {
  return el.matches(':disabled, [data-disabled="true"], [data-disabled=""], [aria-disabled="true"]') || !!el.closest('fieldset:disabled');
}
