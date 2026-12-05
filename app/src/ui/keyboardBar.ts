/*
 * The keyboard's own bar blinking does not move the app (v1.53.1, the owner's iPhone recording of 05/12).
 *
 * In the customer's sheet the phone field was tapped nine times in six seconds and the sheet closed with nothing typed: after
 * every tap in a focused field the iPhone took the bar over its keyboard away for 70–80 ms and put it back (the visible area
 * 400 → 427 → 400 px). The app follows the visible area (ui/stack.tsx, `useViewportSync`), so the sheet went 27 px down and
 * up again with every tap — the field moved under the finger three times, the last tap missed it, and the menu iOS shows on a
 * held field (Paste) went with the move.
 *
 * Now a visible area a little taller (up to `BAR_PX`) for the same field, with the keyboard up for a while already, waits
 * `HOLD_MS` before the app follows it: back within that time — nothing moved; still taller after it — the app follows. A
 * shorter visible area (the keyboard taller: the app must not stay under it), a new field, the keyboard coming or going and
 * a moved visible area are followed at once.
 */

/** How much taller the visible area may get and still be the bar blinking (it was 27 px). */
export const BAR_PX = 48;
/** How long a little taller visible area waits (the bar was away 70–80 ms). */
export const HOLD_MS = 180;
/** The keyboard just came up: its first settling (its bar going away 100–200 ms later) is followed as it comes. */
export const SETTLE_MS = 600;

export interface Shown {
  /** The keyboard is up now / was up at the last placing. */
  kb: boolean;
  kbWas: boolean;
  /** The same field has the focus as at the last placing. */
  sameField: boolean;
  /** Where the app was put the last time (the visible area's top and height then). */
  top: number;
  h: number;
  /** The visible area now. */
  nextTop: number;
  nextH: number;
  /** When the keyboard came up, and since when the visible area has been a little taller (0 — it is not). */
  kbSince: number;
  tallerSince: number;
  now: number;
}

/** How long the app waits before it follows the visible area (0 — at once). */
export function waitToFollow(s: Shown): number {
  if (!s.kb || !s.kbWas || !s.sameField) return 0;
  if (Math.abs(s.nextTop - s.top) >= 1) return 0;
  const taller = s.nextH - s.h;
  if (taller <= 0 || taller > BAR_PX) return 0;
  if (s.now - s.kbSince < SETTLE_MS) return 0;
  const since = s.tallerSince || s.now;
  return Math.max(0, since + HOLD_MS - s.now);
}
