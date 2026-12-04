import { labelRead, type AiPartLabel, type LabelRead } from '../domain/partLabel';
import { aiOn, askAi } from './ai';
import { picture } from './receipts';

/*
 * A stock part off its photo (v1.47.1, the owner's note #41: «сфоткать товар с названием товара и номерами деталей и бренд… чтобы
 * автовставились поля, также с фото; использовать ИИ мастерской»): the photo goes to the garage's server, its AI reads the box,
 * the label or the part (server/src/ai.mjs `label`); what the app takes of it — domain/partLabel.ts. Asked only by the manager's
 * own photo; each photo once on this device (and once ever on the server); no server, no key, no network — quietly nothing.
 */

/** The work the app shows the AI busy with while it reads a stock part's photo (`useAiWorking`). */
export const LABEL_WORK = 'label';

const asked = new WeakMap<Blob, Promise<LabelRead | undefined>>();

/** What the photo says of the part — nothing when there is no AI, the photo is not a part's, or it is not read surely. */
export function readPartLabel(file: Blob): Promise<LabelRead | undefined> {
  if (!aiOn() || !file.type.startsWith('image/')) return Promise.resolve(undefined);
  let p = asked.get(file);
  if (!p) {
    p = (async () => {
      try {
        // ~1600 px: a label's small print (its numbers) stays legible, a few hundred kilobytes
        return labelRead(await askAi<AiPartLabel>('label', { image: await picture(file) }, LABEL_WORK, 60_000));
      } catch {
        return undefined;
      }
    })();
    asked.set(file, p);
  }
  return p;
}
