import { aiPlateReads, pickPlateRead, type AiPlateRead, type PlateChoice } from '../domain/platePick';
import { aiOn, askAi } from './ai';
import { shrinkPhoto } from './photoSize';
import type { PlateFound } from './plateReader';

/*
 * v1.99 (the owner: «точность только 4 из 10… мне нужно 10 из 10… в тех случаях, если не будет справляться само приложение,
 * подключать AI-агента»): the plate of a check-in photo read by the phone and by the garage's AI; what they agree on is the plate
 * (domain/platePick.ts).
 * v1.99.1 (the owner, after trying it: «пускай приложение само без ИИ распознает, а ИИ оставить по кнопке по желанию… если я считаю,
 * что неправильно приложение распознал, могу нажать на кнопку… минимизировать расходы токенов»): the phone reads alone, as it did
 * before v1.99; the AI only when the person taps «Проверить ИИ» — one of its stronger models (server `plate`, `one`), the photo at
 * ~1600 px (the plate a small part of it); one photo — one question (on the server a year by its bytes).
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

/** The AI's reading of a photo's plate — `[]` when it saw none; undefined when it was not asked or did not answer. */
export function aiPlateOf(file: Blob): Promise<AiPlateRead[] | undefined> {
  if (!aiOn() || !file.type.startsWith('image/')) return Promise.resolve(undefined);
  let p = asked.get(file);
  if (!p) {
    p = (async () => {
      try {
        const image = await pictureOf(file);
        if (!image) return undefined;
        const answer = await askAi<{ reads?: unknown }>('plate', { image, one: true }, PLATE_WORK, 40_000);
        // Not the plate question's answer (a server before v1.99, something else) — not an answer.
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

/** A choice as the form takes it; the ring on the photo only where the phone found the very number. */
function asFound(pick: PlateChoice | undefined, phone: PlateFound | undefined): PlateFound | undefined {
  if (!pick) return undefined;
  return {
    emirate: pick.emirate,
    code: pick.code,
    number: pick.number,
    sure: pick.sure,
    codeSure: pick.codeSure,
    by: pick.by,
    ...(phone?.box && phone.number === pick.number ? { box: phone.box } : {}),
  };
}

/** The phone's own reading of a check-in photo (or the camera's frames' — `held`), as sure as it says. */
export async function readPhonePlate(file: Blob, held?: PlateFound): Promise<PlateFound | undefined> {
  const phone = held ?? (await import('./plateReader').then(({ readPlate }) => readPlate(file)).catch(() => undefined));
  return asFound(pickPlateRead(phone, undefined), phone);
}

/**
 * «Проверить ИИ»: the AI's reading beside the phone's (`phone` — what the phone read, if it did) — what they give together (`found`
 * undefined: no plate read by either); undefined — the AI did not answer.
 */
export async function checkPlateByAi(file: Blob, phone: PlateFound | undefined): Promise<{ found?: PlateFound } | undefined> {
  const said = await aiPlateOf(file);
  if (!said) return undefined;
  return { found: asFound(pickPlateRead(phone, said), phone) };
}
