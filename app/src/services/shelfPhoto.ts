import { shelfRead, type AiShelf, type ShelfSeen } from '../domain/shelfRead';
import { aiOn, askAi } from './ai';
import { picture } from './receipts';

/*
 * A shelf off its photo (v1.79, the owner: «инвентаризацию… вначале весь остаток внести в приложение» — «фото полки + ИИ»; «фото
 * коробок при приёмке»): the photo goes to the garage's server, its AI counts the oils, fluids and filters on it
 * (server/src/ai.mjs `shelf`); what the app takes of it — domain/shelfRead.ts. Asked only by the manager's own photo; each photo
 * once on this device (and once ever on the server: its answer is cached by the picture). No server, no key, no network —
 * `undefined`: the manager counts by hand.
 */

/** The work the app shows the AI busy with while it counts a shelf (`useAiWorking`). */
export const SHELF_WORK = 'shelf';

const asked = new WeakMap<Blob, Promise<ShelfSeen[] | undefined>>();

/** What the photo holds — `undefined` when the AI did not answer (no AI, no network), `[]` when it saw nothing of the kind. */
export function readShelfPhoto(file: Blob): Promise<ShelfSeen[] | undefined> {
  if (!aiOn() || !file.type.startsWith('image/')) return Promise.resolve(undefined);
  let p = asked.get(file);
  if (!p) {
    p = (async () => {
      try {
        // ~2400 px: a shelf's small print (a grade, a filter's number) stays legible across a wide photo
        return shelfRead(await askAi<AiShelf>('shelf', { image: await picture(file, 2400) }, SHELF_WORK, 120_000));
      } catch {
        return undefined;
      }
    })();
    asked.set(file, p);
  }
  return p;
}
