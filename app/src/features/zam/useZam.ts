import { useSyncExternalStore } from 'react';
import { subscribeZam, zamNow, type ZamState } from '../../services/zam';
import type { ZamMood } from './ZamFace';

/** The assistant's day as it is now (services/zam.ts). */
export const useZam = (): ZamState => useSyncExternalStore(subscribeZam, zamNow, zamNow);

/** How it feels in the corner: something late — alert; nothing to say — asleep. */
export function moodOf(s: Pick<ZamState, 'ready' | 'deck'>): ZamMood {
  if (!s.ready) return 'calm';
  if (!s.deck.length) return 'sleep';
  return s.deck.some((x) => x.late) ? 'alert' : 'calm';
}
