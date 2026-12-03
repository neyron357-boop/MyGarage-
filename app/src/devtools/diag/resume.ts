import { readOn } from './flag';

/*
 * At the app's start (main.tsx): a recording that was running when the iPhone closed the app goes on (v1.42). Without one —
 * one localStorage read, nothing else: the recorder is not even loaded.
 */
export function resumeDiag(): void {
  if (!readOn()) return;
  void import('./recorder').then((m) => m.resumeRecording()).catch(() => undefined);
}
