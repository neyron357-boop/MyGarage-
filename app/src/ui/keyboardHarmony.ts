import { useEffect } from 'react';

/*
 * The iPhone's keyboard and the app together (v1.19, the owner: «добавляю деталь — выходит клавиатура; нажимаю крестик —
 * блок закрывается, а клавиатура всё ещё стоит… нужно, чтобы гармонично работали»). The keyboard stayed because a sheet,
 * closing, gave the focus back to where it was before (Mantine's `returnFocus`): for «Добавить позицию» that is the field
 * which held the keyboard up while the sheet came (ui/keyboard.ts) — so the keyboard came back up over an empty screen. On
 * the phone now (`returnFocus` off in the phone's theme, and here), as a native app does:
 *   - a sheet closed — by ×, by the dim around it, by Back or Escape, by a pull down from its top — takes the keyboard down
 *     with it, at once (not after the sheet has gone);
 *   - a full-screen layer over a sheet (a photo, a PDF, the camera) — the keyboard goes;
 *   - a list dragged while typing (a sheet's or a screen's) — the keyboard goes, as iOS's lists do
 *     (`scrollDismissesKeyboard`); a tap in the empty space around the fields — too;
 *   - «Готово» on the keyboard (a field's `enterKeyHint="done"`) — the keyboard goes after the field's own Enter.
 * Nothing else moves the focus: a tap on a button, a chip, a suggestion keeps the keyboard where the sheet keeps it.
 */

const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=file]), textarea, [contenteditable="true"]';

/** The field being typed in now (the keyboard is up), or none. */
function typing(): HTMLElement | null {
  const el = document.activeElement as HTMLElement | null;
  return el && el !== document.body && el.matches?.(TYPING) ? el : null;
}

/** The keyboard down: the field typed in lets go of the focus. */
export function dropKeyboard(): void {
  typing()?.blur();
}

/** Where a tap is empty space (no control of its own): a sheet's or a screen's background, a stack or a row's gap. */
const EMPTY = '.mantine-Modal-body, .mantine-Modal-content, .mantine-Modal-header, .mantine-Modal-title, .screen-scroll, .screen-body, .page-shell, .mantine-Stack-root, .mantine-Group-root, .group-title, .eyebrow';

export function useKeyboardHarmony(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; scroller: Element | null; moved: boolean } | null = null;

    // The dim, a pull from a sheet's top: the keyboard goes with the sheet as the finger comes down. Not × (v1.41.1, the
    // owner's recording of 03/12: the keyboard, going on the finger's down, took the sheet 177 px lower — the × went from
    // under the finger, its tap never clicked, every × needed a second tap): × takes it down on its click, below.
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest || !typing()) return;
      if (t.closest('.mantine-Modal-overlay, .mantine-Drawer-overlay')) return dropKeyboard();
      // a sheet's top (its grab handle): the pull that closes it
      if (t.closest('.mg-sheet .mantine-Modal-header') && !t.closest('button, a, input, textarea, select')) return dropKeyboard();
    };
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.('.mantine-Modal-close, .mantine-Drawer-close, [data-sheet-close]')) dropKeyboard();
    };
    // Back and Escape close the top sheet (ui/backCloses.ts, ui/escapeTop.ts).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.querySelector('.mantine-Modal-content')) dropKeyboard();
      if (e.key === 'Enter' && !e.isComposing) {
        const field = typing();
        if (field?.getAttribute('enterkeyhint') === 'done' && field.tagName !== 'TEXTAREA') window.setTimeout(() => typing() === field && field.blur(), 0);
      }
    };
    // A list dragged while typing: the keyboard goes (the field itself dragged — not).
    const onTouchStart = (e: TouchEvent) => {
      const field = typing();
      const t = e.target as Element | null;
      if (!field || !t?.closest || e.touches.length !== 1 || t === field || field.contains(t)) {
        start = null;
        return;
      }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, scroller: t.closest('.mantine-Modal-body, .screen-scroll, .wa-pane-scroll, [data-scrolls]'), moved: false };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!start || start.moved || !start.scroller) return;
      const dy = Math.abs(e.touches[0].clientY - start.y);
      const dx = Math.abs(e.touches[0].clientX - start.x);
      if (dy > 12 && dy > dx * 1.5) {
        start.moved = true;
        // only a list that really scrolls (a short sheet does not move under the finger)
        const s = start.scroller as HTMLElement;
        if (s.scrollHeight > s.clientHeight + 4) dropKeyboard();
      }
    };
    // A tap in the empty space around the fields (not on a control): the keyboard goes.
    const onTouchEnd = (e: TouchEvent) => {
      const was = start;
      start = null;
      if (!was || was.moved) return;
      const t = e.target as Element | null;
      if (!t?.matches || !typing()) return;
      if (t.matches(EMPTY) && !t.closest('button, a, label, [role=button], [role=option], [role=menuitem], .mantine-Combobox-dropdown, .chip, .chip-row, [data-keeps-keyboard]')) dropKeyboard();
    };

    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    document.addEventListener('touchmove', onTouchMove, { capture: true, passive: true });
    document.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('touchstart', onTouchStart, true);
      document.removeEventListener('touchmove', onTouchMove, true);
      document.removeEventListener('touchend', onTouchEnd, true);
    };
  }, [enabled]);
}
