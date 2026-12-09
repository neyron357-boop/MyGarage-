import { useLayoutEffect } from 'react';
import { TYPING } from './fieldFocus';

/*
 * The keyboard up at once for a sheet whose field is not on the page yet (v0.81, the quick «＋» sheet of a job: «фокус в
 * строке»). An iPhone opens its keyboard only for a field focused in the very tap; the sheet's field comes later (the sheet
 * is made when it opens). So the tap focuses a field of its own, out of sight — the keyboard comes up — and the sheet's
 * field takes the focus over as it mounts (focus moved from field to field keeps the keyboard up). Released by itself when
 * nothing took it over in a second.
 *
 * The takeover waits one frame (v1.40.5, the owner's second iPhone recording of 03/12: «Добавить позицию», «Расход» and the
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
 * One frame was not enough (v1.61.1, the owner's shift recording of 09/12, iOS 18.7): of 11 holds the keyboard came 4 times —
 * each time the field took over 148–169 ms after the holder (and once at 62); it never came the 7 times it took over 26–103 ms
 * after («Добавить позицию» twice, «+ Цена», «Аванс», «Расход», the line's «Сумма» twice) — each then tapped by hand, and that
 * tap froze the phone 0.35–0.54 s as the keyboard came. The holder's focus reaches the keyboard later than the end of the
 * first frame. So the field takes over when the keyboard is seen coming for the holder (the visible area shrinks —
 * `keyboardRose`), or, when it does not, after `NO_KEYBOARD_MS`; with the keyboard up already (field to field) — after the
 * first frame, as before. Meanwhile the holder takes the field's keyboard kind (`inputMode`, `enterKeyHint`), so the
 * keyboard that comes is the field's: digits for an amount, not letters turning into digits.
 *
 * Who holds: a tap that opens such a sheet — `holdKeyboard()` in its handler, or, where a sheet opens from a value or a
 * state, `useKeyboardOnOpen(open)` (`SheetFor`/`LazySheet` `keyboard`): it holds only inside a tap (`inTap`), so a sheet
 * opened by code later never brings the keyboard up by itself. Phones and tablets only (a computer has no keyboard to
 * bring up, and its sheets give the focus back to what had it).
 */

let proxy: HTMLInputElement | null = null;
let timer: number | undefined;
/** The keyboard for the hold is not seen yet (v1.40.5: its first frame not drawn): a field's `focus()` waits for it. */
let waiting = false;
let later: { el: HTMLElement; options?: FocusOptions } | null = null;
/** The hold now (a newer one ends the wait of an older). */
let hold = 0;
let stopWaiting: (() => void) | null = null;

/** Less than this between the visible area and the window — no keyboard (a bar, a rounding). */
const KEYBOARD_PX = 100;
/** No keyboard for the holder by then — it is not coming (a hardware keyboard, a refused focus): the field takes over anyway. */
export const NO_KEYBOARD_MS = 600;

/**
 * The visible area shrank by a keyboard since `base` (no base — whether it is a keyboard short of the window now). An iPhone
 * shrinks `innerHeight` with it at times (797 → 401 both in the recording): the base is what tells.
 */
export function keyboardRose(base: number | undefined, now: number, windowHeight: number): boolean {
  return (base !== undefined && base - now > KEYBOARD_PX) || windowHeight - now > KEYBOARD_PX;
}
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
    stopWaiting?.();
    const me = ++hold;
    const vv = window.visualViewport;
    const base = vv?.height ?? window.innerHeight;
    // Up already (from another field): the move is a change of focus — the keyboard stays; the first frame is enough.
    const was = document.activeElement;
    const up = (!!was && was !== proxy && !!was.matches?.(TYPING)) || (!!vv && keyboardRose(undefined, vv.height, window.innerHeight));
    proxy.inputMode = '';
    proxy.removeAttribute('enterkeyhint');
    proxy.focus({ preventScroll: true });
    requestAnimationFrame(() =>
      window.setTimeout(() => {
        if (me !== hold) return;
        if (up || !vv || keyboardRose(base, vv.height, window.innerHeight)) return release();
        const seen = () => {
          if (keyboardRose(base, vv.height, window.innerHeight)) done();
        };
        const done = () => {
          stopWaiting?.();
          if (me === hold) window.setTimeout(release, 0);
        };
        const cap = window.setTimeout(done, NO_KEYBOARD_MS);
        vv.addEventListener('resize', seen);
        stopWaiting = () => {
          window.clearTimeout(cap);
          vv.removeEventListener('resize', seen);
          stopWaiting = null;
        };
      }, 0),
    );
  }
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (document.activeElement === proxy) proxy?.blur();
  }, 1200);
}

/** The keyboard is coming for the holder (or will not): the field that asked for the focus meanwhile takes it. */
function release() {
  stopWaiting?.();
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

/** Once at start: fields' `focus()` waits for the hold's keyboard; taps are known while they are dispatched. */
export function installKeyboardHold(): void {
  if (installed || typeof document === 'undefined' || typeof HTMLElement === 'undefined') return;
  installed = true;
  const own = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function focus(this: HTMLElement, options?: FocusOptions) {
    if (waitsForHold(this, proxy, waiting)) {
      later = { el: this, options };
      // The keyboard that comes for the holder — the field's own kind.
      if (proxy && document.activeElement === proxy) {
        proxy.inputMode = this.inputMode || (this instanceof HTMLInputElement && ['tel', 'email', 'url', 'number'].includes(this.type) ? (this.type === 'number' ? 'decimal' : this.type) : '');
        const hint = this.getAttribute('enterkeyhint');
        if (hint) proxy.setAttribute('enterkeyhint', hint);
        else proxy.removeAttribute('enterkeyhint');
      }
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
