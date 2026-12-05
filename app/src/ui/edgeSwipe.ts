/*
 * Which way the back swipe from the left edge went (v1.53.1, the owner's iPhone recording of 05/12).
 *
 * Eleven back swipes did nothing (the screen scrolled a little instead, or stayed): all of them clearly sideways in the
 * end — 120–180 px to the right, 4–35 px up — and all started 0–6 px from the edge. The thumb coming in from the side of
 * the phone goes up first and only then across, and the stack decided on its first 6 px: «more up than across» was a
 * scroll, the swipe gave up. Now the first few pixels decide only what is plain: across (as before) — the swipe; to the left,
 * or straight up or down — the screen's scroll. A start that is neither waits (the screen does not scroll yet) and is asked
 * again as the finger goes on.
 */

/** The finger's way from where it touched: `h` — the back swipe, `v` — not (the screen scrolls), `wait` — not plain yet
 *  (held: the screen does not scroll), `null` — it has hardly moved (nothing held). */
export type EdgeLock = 'h' | 'v' | 'wait' | null;

/** Hardly moved: nothing is decided and nothing held. */
export const EDGE_START = 6;
/** Up or down this far without going across — the screen's scroll after all. */
export const EDGE_GIVE_UP = 24;

export function edgeLock(mx: number, my: number): EdgeLock {
  const ax = Math.abs(mx);
  const ay = Math.abs(my);
  if (ax < EDGE_START && ay < EDGE_START) return null;
  // Across — as the stack always took it.
  if (mx > 0 && ax > ay * 1.2) return 'h';
  // To the left, steeply up or down, or far along without going across: the screen's own scroll.
  if (mx <= 0 || ay > ax * 2.5 || ay >= EDGE_GIVE_UP) return 'v';
  return 'wait';
}
