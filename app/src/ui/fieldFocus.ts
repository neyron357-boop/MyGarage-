/*
 * A field a sheet has focused keeps the focus (v1.40.3, the owner's iPhone recording of 03/12). As a sheet opens, Mantine's
 * focus trap moves the focus to its `[data-autofocus]` element or, without one, to its first control — the ×. A field the
 * sheet had focused itself (React's `autoFocus`, a sheet's own `focus()`) lost it in the same millisecond, and the keyboard
 * never came: in the recording «+ Цена», the amount of «Деньги» and a sheet opened by a chip on the job — each time the
 * field had to be tapped by hand. Fields that focus themselves mark it (`data-autofocus`, MoneyInput); this catches the
 * rest: the focus moved by code (no finger and no key just now) from a field of a sheet to a control of the same sheet
 * goes back to the field. A tap or a key moves it as before (Tab, a button, a chip that takes the focus).
 */

export const TYPING =
  'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=reset]):not([type=file]):not([type=hidden]), textarea, [contenteditable="true"]';
const SHEET = '.mantine-Modal-content, .mantine-Drawer-content';
/** A finger or a key this recently moved the focus itself. */
const OWN_MS = 400;

let touched = -Infinity;

const touch = () => {
  touched = performance.now();
};

/** Whether the move from `from` to `to` is a sheet's own focus taking a field's away (exported for the tests). */
export function takenFromField(from: Element | null, to: Element | null, sinceInput: number): boolean {
  if (!from?.matches || !to?.matches || sinceInput < OWN_MS) return false;
  if (!from.matches(TYPING) || to.matches(TYPING)) return false;
  const sheet = from.closest(SHEET);
  return !!sheet && to.closest(SHEET) === sheet && from.isConnected;
}

function onFocusIn(e: FocusEvent) {
  const from = e.relatedTarget as HTMLElement | null;
  if (takenFromField(from, e.target as Element | null, performance.now() - touched)) from!.focus({ preventScroll: true });
}

/*
 * A window opened on a PC (v1.70, PC audit Л1): Mantine's focus trap puts the focus on its first control — the «×» — when
 * nothing in it asks for it (`data-autofocus`); Enter or Space right after it opened closed it. The «×» reached that way
 * (not by Tab, not by the mouse) gives the focus to the window's first field, else to the window itself.
 */
let tabbed = -Infinity;
const tabKey = (e: KeyboardEvent) => {
  if (e.key === 'Tab') tabbed = performance.now();
};

function onDeskClose(e: FocusEvent) {
  const close = e.target as HTMLElement | null;
  if (!close?.matches?.('.mantine-Modal-close') || !document.documentElement.classList.contains('desk')) return;
  if (performance.now() - tabbed < OWN_MS || close.matches(':hover')) return;
  const sheet = close.closest<HTMLElement>(SHEET);
  if (!sheet) return;
  const field = sheet.querySelector<HTMLElement>(`.mantine-Modal-body :is(${TYPING}):not([disabled]):not([readonly])`);
  if (field) return void field.focus({ preventScroll: true });
  if (!sheet.hasAttribute('tabindex')) sheet.setAttribute('tabindex', '-1');
  sheet.focus({ preventScroll: true });
}

export function installFieldFocusGuard(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('pointerdown', touch, { capture: true, passive: true });
  document.addEventListener('keydown', touch, { capture: true, passive: true });
  document.addEventListener('keydown', tabKey, { capture: true, passive: true });
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusin', onDeskClose, true);
}
