import type { DiagFile } from './schema';

/*
 * The one recording of this device: localStorage, outside the garage's data (not in a backup, not synced).
 * Written when a recording stops, and while it runs only when the app goes to the background (so an app closed
 * mid-recording leaves what it had — «прервана»). Nothing is read or written at the app's start.
 */

const KEY = 'mygarage.diag.rec';

export function keptRecording(): DiagFile | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const f = JSON.parse(raw) as DiagFile;
    return f && f.format === 'mygarage-diag' && Array.isArray(f.events) ? f : null;
  } catch {
    return null;
  }
}

/** false — the device would not keep it (full, private mode): it stays in memory until the app closes. */
export function keepRecording(f: DiagFile): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(f));
    return true;
  } catch {
    return false;
  }
}

export function forgetRecording(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing kept
  }
}
