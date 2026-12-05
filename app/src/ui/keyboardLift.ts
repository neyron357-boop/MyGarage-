import { TYPING } from './fieldFocus';

/*
 * A field low on the screen comes up over the keyboard by the screen's own scroll (v1.54.1, the owner's iPhone recording of
 * 05/12). In «Новый заказ» after «Фото номера» the plate's fields stand at y 500 (the photo above them): a tap there and the
 * iPhone scrolled the whole page up by 312 px to show the field over its keyboard — and with that page the phone froze for
 * 0.3–1.1 s, the keyboard came after 0.5–1.4 s instead of 0.3 (four times in the recording, every time there; the same page
 * scroll in a sheet cost 0.1–0.3 s). The page scrolled by iOS also shifts what the app measures and the app with it.
 *
 * So when a finger puts the focus into a field of a screen's list whose bottom would be under the keyboard, the list scrolls
 * it up at once, in the same tap — before WebKit tells the keyboard where the field is (at the end of the next rendering
 * update, see ui/keyboard.ts): the field is then over the keyboard already and iOS has nothing to scroll. Only a finger's
 * focus (a field focused by code — a sheet's, «Новый заказ» opening — is left as it was), only while no keyboard is up
 * (going from field to field it stays), only within a screen's list (sheets keep their own), only as far as the list goes.
 */

/** What the keyboard takes with the bar over it (369 + 27 px on the owner's iPhone), and a little air. */
export const KEYBOARD_ROOM = 420;
/** A finger's tap this recently on the field — its focus is the finger's. */
const TAP_MS = 700;

/** How far a list scrolls so a field's bottom stands over the keyboard (0 — it does already, or the list cannot go). */
export function liftBy(fieldBottom: number, windowH: number, left: number): number {
  const over = fieldBottom - (windowH - KEYBOARD_ROOM);
  if (over <= 8) return 0;
  return Math.max(0, Math.min(over, left));
}

let installed = false;

export function installKeyboardLift(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const html = document.documentElement;
  let tapped: { el: EventTarget | null; at: number } = { el: null, at: -Infinity };
  document.addEventListener('touchend', (e) => (tapped = { el: e.target, at: performance.now() }), { capture: true, passive: true });
  document.addEventListener(
    'focusin',
    (e) => {
      const f = e.target;
      if (!(f instanceof HTMLElement) || !f.matches(TYPING) || (f as HTMLInputElement).readOnly) return;
      // A phone's own screens only, and no keyboard up yet.
      if (!html.classList.contains('phone-shell') || html.classList.contains('kb')) return;
      // The finger's focus: its tap ended on this field (or on its label, its wrapper).
      const t = tapped.el;
      if (performance.now() - tapped.at > TAP_MS || !(t instanceof Node) || !(f === t || f.contains(t) || (t instanceof Element && !!t.closest('label, .mantine-Input-wrapper, .mantine-InputWrapper-root')?.contains(f)))) return;
      const list = f.closest<HTMLElement>('.screen[data-role="top"] .screen-scroll');
      if (!list || f.closest('.mantine-Modal-content, .mantine-Drawer-content')) return;
      const by = liftBy(f.getBoundingClientRect().bottom, window.innerHeight, list.scrollHeight - list.clientHeight - list.scrollTop);
      if (by > 0) list.scrollTop += by;
    },
    true,
  );
}
