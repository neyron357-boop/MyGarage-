import { useLayoutEffect } from 'react';
import { TYPING } from './fieldFocus';

/*
 * The keyboard up at once for a sheet whose field is not on the page yet (v0.81, the quick «＋» sheet of a job: «фокус в
 * строке»). An iPhone opens its keyboard only for a field focused in the very tap; the sheet's field comes later (the sheet
 * is made when it opens). So the tap focuses a field of its own, out of sight — the keyboard comes up — and the sheet's
 * field takes the focus over as it mounts (focus moved from field to field keeps the keyboard up). Released by itself when
 * nothing took it over in a second.
 *
 * The takeover waits one frame (v1.40.4, the owner's second iPhone recording of 03/12: «Добавить позицию», «Расход» and the
 * pay of «Мы должны» — the field had the focus, the keyboard never came, each time the field was tapped by hand). WebKit
 * (WebPage::elementDidFocus) does not tell the keyboard about a focused field at once: it keeps it as pending and sends it
 * at the end of the next rendering update — with «the user is tapping» taken at the moment of the focus. Mantine mounts a
 * sheet's body in that very frame (its transition's requestAnimationFrame), and React's `autoFocus` (or the sheet's own
 * `focus()` in a frame) moved the focus to the field there: the holder's pending «focused in a tap» was dropped
 * (elementDidBlur) before it was sent, the field's went as «not in a tap», and the keyboard was refused
 * (WKContentView _elementDidFocus: not interacting, no field focused before). So while the hold's first frame is not
 * drawn, a field's `focus()` is kept and done right after it: the holder's focus has reached the keyboard by then, and the
 * move to the field is a change of focus — the keyboard stays.
 *
 * Who holds: a tap that opens such a sheet — `holdKeyboard()` in its handler, or, where a sheet opens from a value or a
 * state, `useKeyboardOnOpen(open)` (`SheetFor`/`LazySheet` `keyboard`): it holds only inside a tap (`inTap`), so a sheet
 * opened by code later never brings the keyboard up by itself. Phones and tablets only (a computer has no keyboard to
 * bring up, and its sheets give the focus back to what had it).
 */

let proxy: HTMLInputElement | null = null;
let timer: number | undefined;
/** The hold's first frame is not drawn yet: a field's `focus()` waits for it. */
let waiting = false;
let later: { el: HTMLElement; options?: FocusOptions } | null = null;
/** Inside the dispatch of a tap's click — the only time the hold can bring the keyboard (an action on a touchend holds it itself). */
let inTap = false;

const touchScreen = () => typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;

/** In the tap that opens the sheet, before it opens. */
export function holdKeyboard(): void {
  if (typeof document === 'undefined' || !touchScreen()) return;
  if (!proxy) {
    proxy = document.createElement('input');
    proxy.type = 'text';
    proxy.setAttribute('aria-hidden', 'true');
    proxy.tabIndex = -1;
    proxy.autocomplete = 'off';
    proxy.setAttribute('autocapitalize', 'characters');
    // 16 px: an iPhone does not zoom the page into it; at the top, out of sight, nothing scrolls to it.
    proxy.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;font-size:16px;border:0;padding:0;';
    document.body.appendChild(proxy);
  }
  // Held already (the tap's handler and its sheet both ask): the first one's frame is the one that counts.
  if (document.activeElement !== proxy) {
    later = null;
    waiting = true;
    proxy.focus({ preventScroll: true });
    requestAnimationFrame(() => window.setTimeout(release, 0));
  }
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (document.activeElement === proxy) proxy?.blur();
  }, 1200);
}

/** The hold's first frame is drawn: the field that asked for the focus meanwhile takes it. */
function release() {
  waiting = false;
  const next = later;
  later = null;
  if (!next || !next.el.isConnected) return;
  // A finger put the focus into a field meanwhile: that one stays.
  const now = document.activeElement;
  if (now && now !== proxy && now !== next.el && now.matches(TYPING)) return;
  next.el.focus(next.options);
}

/** Whether a `focus()` of `el` now waits for the hold's frame (exported for the tests). */
export function waitsForHold(el: Element, holder: Element | null, isWaiting: boolean): boolean {
  return isWaiting && el !== holder && el.matches(TYPING);
}

/**
 * A sheet that opens from a state or a value, with a field that takes the focus as it opens: holds the keyboard when
 * `open` turns on inside a tap (the sheet itself opens a frame or two later — out of the tap).
 */
export function useKeyboardOnOpen(open: boolean): void {
  useLayoutEffect(() => {
    if (open && inTap) holdKeyboard();
  }, [open]);
}

let installed = false;

/** Once at start: fields' `focus()` waits for a hold's first frame; taps are known while they are dispatched. */
export function installKeyboardHold(): void {
  if (installed || typeof document === 'undefined' || typeof HTMLElement === 'undefined') return;
  installed = true;
  const own = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function focus(this: HTMLElement, options?: FocusOptions) {
    if (waitsForHold(this, proxy, waiting)) {
      later = { el: this, options };
      return;
    }
    own.call(this, options);
  };
  const tap = (e: Event) => {
    if (!e.isTrusted || inTap) return;
    inTap = true;
    // Its handlers, React's render of them and its layout effects run before this.
    window.setTimeout(() => {
      inTap = false;
    }, 0);
  };
  // Clicks only: an action that runs on a touchend (the «＋» slide) holds the keyboard itself — no listener of the whole page
  // on every touch.
  document.addEventListener('click', tap, { capture: true, passive: true });
}
