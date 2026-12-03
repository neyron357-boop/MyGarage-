import { clearTimer, frame, now, r1, s, timer } from './core';
import { RESPONSE_MAX_MS, RESPONSE_QUIET_MS, type DiagEvent } from './schema';

/*
 * How soon the screen answered a tap (v2) — what a person feels as «отзывчиво» or «нажал — ничего». From the tap, the page
 * is watched until it has been still for RESPONSE_QUIET_MS (at most RESPONSE_MAX_MS): the first change, the frame that
 * showed it, the last change, how many changes. Written into the tap's own event. Only the count of changes — what they
 * were is never read. One tap at a time: a new tap ends the watch of the one before.
 */

interface Watch {
  ev: DiagEvent;
  t0: number;
  mo: MutationObserver;
  first: number | null;
  last: number | null;
  changes: number;
  tick: number;
  cap: number;
}

let w: Watch | null = null;

function done(): void {
  const x = w;
  if (!x) return;
  w = null;
  x.mo.disconnect();
  clearTimer(x.tick);
  clearTimer(x.cap);
  x.ev.firstChange = x.first === null ? null : r1(x.first - x.t0);
  x.ev.settled = x.last === null ? null : r1(x.last - x.t0);
  x.ev.changes = x.changes;
  if (x.ev.paint === undefined) x.ev.paint = null;
}

/** Watch what the page does after this tap (`t0` — when it happened); the tap's event gets the answer. */
export function watchResponse(ev: DiagEvent, t0: number): void {
  if (!s || typeof MutationObserver === 'undefined') return;
  done();
  const mo = new MutationObserver((recs) => {
    if (!w || w.mo !== mo) return;
    const t = now();
    w.changes += recs.length;
    if (w.first === null) {
      w.first = t;
      const x = w;
      // The frame that put the first change on the screen.
      frame(() => {
        if (x.ev.paint === undefined || x.ev.paint === null) x.ev.paint = r1(now() - x.t0);
      });
    }
    w.last = t;
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
  const x: Watch = { ev, t0, mo, first: null, last: null, changes: 0, tick: 0, cap: 0 };
  w = x;
  const check = () => {
    if (w !== x) return;
    const t = now();
    const quietFrom = x.last ?? x.t0;
    // Nothing yet: the screen is given a second to begin answering.
    if (t - quietFrom >= RESPONSE_QUIET_MS && (x.first !== null || t - x.t0 >= 1000)) done();
    else x.tick = timer(check, 80);
  };
  x.tick = timer(check, 80);
  x.cap = timer(() => w === x && done(), RESPONSE_MAX_MS);
}

/** At «Стоп». */
export function stopResponse(): void {
  done();
}
