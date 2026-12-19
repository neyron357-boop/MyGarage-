import { aiPlateReads, pickPlateRead, type AiPlateRead } from '../domain/platePick';
import { aiOn, askAi } from './ai';
import { shrinkPhoto } from './photoSize';
import type { PlateFound } from './plateReader';

/*
 * v1.99 (the owner: «точность только 4 из 10… мне нужно 10 из 10… в тех случаях, если не будет справляться само приложение,
 * подключать AI-агента»): the plate of a check-in photo read by the phone and by the garage's AI side by side — the phone's reading
 * shown at once, the AI's (two of its models, server `plate`) a few seconds later; what they agree on is the plate
 * (domain/platePick.ts). The photo goes at ~1600 px (the plate a small part of it); one photo — one question while the app is open,
 * a year on the server by its bytes. No server, no AI — the phone alone, to be checked (orange): it is too often sure and wrong.
 */

/** The work the app shows the AI busy with while it reads the plate (`useAiWorking`). */
export const PLATE_WORK = 'plate';
/** The long side of the picture sent. */
const SIDE = 1600;

/** The photo as the question takes it — or nothing (not a picture, too large). */
async function pictureOf(file: Blob): Promise<{ type: string; data: string } | undefined> {
  const small = (await shrinkPhoto(file, SIDE).catch(() => undefined)) ?? file;
  if (!/^image\/(jpeg|png|webp)$/.test(small.type) || small.size > 3_500_000) return undefined;
  const bytes = new Uint8Array(await small.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type: small.type, data: btoa(bin) };
}

const asked = new WeakMap<Blob, Promise<AiPlateRead[] | undefined>>();

/** The AI's readings of a photo's plate — `[]` when it saw none; undefined when it was not asked or did not answer. */
export function aiPlateOf(file: Blob): Promise<AiPlateRead[] | undefined> {
  if (!aiOn() || !file.type.startsWith('image/')) return Promise.resolve(undefined);
  let p = asked.get(file);
  if (!p) {
    p = (async () => {
      try {
        const image = await pictureOf(file);
        if (!image) return undefined;
        const answer = await askAi<{ reads?: unknown }>('plate', { image }, PLATE_WORK, 40_000);
        // Not the plate question's answer (a server before v1.99, something else) — not an answer: the phone alone.
        return Array.isArray(answer?.reads) ? aiPlateReads(answer) : undefined;
      } catch {
        return undefined;
      }
    })();
    asked.set(file, p);
    // Nothing came back (no network, the AI away): asked again next time.
    void p.then((r) => r === undefined && asked.delete(file));
  }
  return p;
}

/**
 * The plate of a check-in photo: the phone reads it (or the camera's frames already did — `held`) while the AI reads it too; `onPhone`
 * hears the phone's reading as soon as it is there (shown at once, the AI's word a few seconds later). What the two give together —
 * `by` says whose; the ring on the photo only where the phone found the very number.
 */
export async function readCarPlate(file: Blob, { held, onPhone }: { held?: PlateFound; onPhone?: (p: PlateFound | undefined) => void } = {}): Promise<PlateFound | undefined> {
  const ai = aiPlateOf(file);
  const phone = held ? Promise.resolve(held) : import('./plateReader').then(({ readPlate }) => readPlate(file)).catch(() => undefined);
  const mine = await phone;
  onPhone?.(mine);
  const said = await ai;
  const pick = pickPlateRead(mine, said);
  if (!pick) return undefined;
  return {
    emirate: pick.emirate,
    code: pick.code,
    number: pick.number,
    sure: pick.sure,
    codeSure: pick.codeSure,
    by: pick.by,
    ...(mine?.box && mine.number === pick.number ? { box: mine.box } : {}),
  };
}
