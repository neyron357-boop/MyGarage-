import { haptic } from '../../ui/haptics';
import { listen, now, push, r0, s } from './core';
import { DIALOG_SELECTOR, fieldKind, fieldOf, sheetName } from './names';

/*
 * The person's own mark (v2): «здесь что-то не так» — what no sensor can tell. Two fingers held still on the screen
 * (touch.ts) or the phone shaken (here). Nothing is drawn: the phone answers with the app's own tick (a sound where the
 * interface's sounds are on, a vibration on Android); the section lists the marks after «Стоп».
 */

let lastMark = -Infinity;

export function markNow(how: 'twoFinger' | 'shake'): void {
  if (!s) return;
  const t = now();
  // One mark per moment: a shake shakes on for a second, two fingers may land twice.
  if (t - lastMark < 1500) return;
  lastMark = t;
  const ds = Array.from(document.querySelectorAll(DIALOG_SELECTOR)).filter((d) => !d.parentElement?.closest(DIALOG_SELECTOR));
  const top = ds[ds.length - 1];
  const f = fieldOf(document.activeElement);
  push('mark', {
    how,
    screen: s.screen,
    sheet: top ? sheetName(top) : null,
    field: f ? fieldKind(f).type : null,
    kb: s.cover >= 120,
    lastCtl: s.lastDown?.ctl ?? null,
    sinceTap: s.lastDown ? r0(t - s.lastDown.t) : null,
  });
  try {
    haptic('success');
  } catch {
    // no sound, no vibration — the mark is kept all the same
  }
}

type MotionAsk = { requestPermission?: () => Promise<'granted' | 'denied' | 'default'> };

/**
 * Asked in the tap of «Начать запись» (iOS lets a page ask for the motion sensor only in a tap): 'on' — shake marks work,
 * 'denied' — the phone said no, 'unsupported' — no motion sensor here.
 */
export async function askMotion(): Promise<'on' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') return 'unsupported';
  const ask = (DeviceMotionEvent as unknown as MotionAsk).requestPermission;
  if (typeof ask !== 'function') return 'on';
  try {
    return (await ask.call(DeviceMotionEvent)) === 'granted' ? 'on' : 'denied';
  } catch {
    return 'denied';
  }
}

/** A shake: three hard jolts (≥ 13 m/s², the phone's own weight left out) within 1.2 s. */
const JOLT = 13;
const JOLTS = 3;
const WITHIN = 1200;

export function listenShake(): void {
  const peaks: number[] = [];
  let above = false;
  listen(
    window,
    'devicemotion',
    (e) => {
      const m = e as DeviceMotionEvent;
      const a = m.acceleration;
      let mag: number;
      if (a && a.x !== null && a.y !== null && a.z !== null) mag = Math.hypot(a.x, a.y, a.z);
      else {
        const g = m.accelerationIncludingGravity;
        if (!g || g.x === null || g.y === null || g.z === null) return;
        mag = Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81);
      }
      // A jolt is counted once, when it begins.
      if (mag >= JOLT && !above) {
        above = true;
        const t = now();
        peaks.push(t);
        while (peaks.length && t - peaks[0] > WITHIN) peaks.shift();
        if (peaks.length >= JOLTS) {
          peaks.length = 0;
          markNow('shake');
        }
      } else if (mag < JOLT * 0.6) above = false;
    },
    { passive: true },
  );
}
