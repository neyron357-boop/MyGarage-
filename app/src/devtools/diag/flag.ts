/*
 * A recording running over the app's restarts (v1.42, «Смена»): the one thing the app reads at its start — one key of
 * localStorage. While a recording runs it says when it began, its segment and piece, its last moment and the pseudo-ids
 * given so far (kept every few seconds); with no recording there is no key, and nothing of the tool runs or loads.
 * The events not yet on the device when the app went to the background wait in a second key (`tail`) — written at once,
 * where IndexedDB may not finish before the iPhone closes the app.
 */

export const ON_KEY = 'mygarage.diag.on';
export const TAIL_KEY = 'mygarage.diag.tail';

export interface OnFlag {
  /** When the recording began (ISO) and the clock's ms then. */
  startedAt: string;
  start: number;
  /** The segment being recorded and its next piece. */
  seg: number;
  piece: number;
  /** The last moment recorded (ms since the start). */
  lastT: number;
  /** The pseudo-ids given so far (they go on in the next segment). */
  next: Record<string, number>;
  /** Shake marks: as at «Начать запись». */
  shake: string;
  /** The recorder's own time so far (ms), all segments. */
  self: number;
  /** Events so far, all segments (the event limit is the whole recording's). */
  count?: number;
  /** «Стоп» was pressed and the file is being made: how it ended (the app closed before it was made — it is made at the next start). */
  stopped?: { reason: 'manual' | 'timeLimit' | 'eventLimit'; t: number };
}

export function readOn(): OnFlag | null {
  try {
    const raw = localStorage.getItem(ON_KEY);
    if (!raw) return null;
    const f = JSON.parse(raw) as OnFlag;
    return f && typeof f.start === 'number' && typeof f.startedAt === 'string' ? f : null;
  } catch {
    return null;
  }
}

export function writeOn(f: OnFlag | null): void {
  try {
    if (f) localStorage.setItem(ON_KEY, JSON.stringify(f));
    else localStorage.removeItem(ON_KEY);
  } catch {
    // full or blocked: the recording goes on, only not over a restart
  }
}
