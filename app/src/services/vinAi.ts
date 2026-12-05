import { aiVinReads, type VinRead } from '../domain/vin';
import { aiOn, askAi } from './ai';
import { mediaBlob } from './media';

/*
 * v1.55 (the owner: «обучал приложение считывать VIN-коды ещё точнее… каждый третий VIN-код считается неправильным… пару цифр,
 * пару букв ошибочно… комбинировано с ИИ мастерской… из фотографий, из мульки точный номер VIN-кода, чтобы прям на 100 % точно»):
 * the photo of a VIN — the plate, a label, the Mulkiya — goes to the garage's AI beside the phone's own reading; two of its models
 * read it apart (server `vinPhoto`), and the app proves a VIN only when the readers agree (domain/vin.ts `pickVin`: «both», «ai»).
 * The picture ~2400 px (the card's small print legible); one photo — one question (here while the app is open; on the server — a
 * year by its bytes). No server, no AI — the phone alone, as before.
 */

export interface AiVinPhoto {
  reads: VinRead[];
  years: number[];
}

/** The photo as the question takes it: at most 2400 px, JPEG — or as it is, where nothing can draw it (the tests). */
async function pictureOf(blob: Blob): Promise<{ type: string; data: string } | undefined> {
  if (typeof createImageBitmap !== 'undefined' && typeof document !== 'undefined') {
    const bmp = await createImageBitmap(blob).catch(() => undefined);
    if (bmp) {
      const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      const url = c.toDataURL('image/jpeg', 0.92);
      c.width = c.height = 0;
      const data = url.slice(url.indexOf(',') + 1);
      if (data.length > 1000) return { type: 'image/jpeg', data };
    }
  }
  if (!/^image\/(jpeg|png|webp)$/.test(blob.type) || blob.size > 4_000_000) return undefined;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type: blob.type, data: btoa(s) };
}

/**
 * The VIN on a photo as the garage's AI reads it — its readings for `pickVin` (on `source`, the photo), the printed year of a card.
 * `kind` — 'plate' (a VIN plate or label), 'card' (the Mulkiya), 'any' (a photo taken to scan a VIN: either). No AI — undefined.
 */
export async function aiVinOfPhoto(blob: Blob, source: string, kind: 'plate' | 'card' | 'any'): Promise<AiVinPhoto | undefined> {
  if (!aiOn()) return undefined;
  try {
    const image = await pictureOf(blob);
    if (!image) return undefined;
    const answer = await askAi<{ reads?: { vin?: string; unsure?: number[]; year?: number; model?: string }[] }>('vin-photo', { image, kind }, `vinPhoto:${source}`, 90_000);
    return aiVinReads(answer, source);
  } catch {
    return undefined;
  }
}

/** What the AI read off each of the car's photos — asked once while the app is open (a photo never changes). */
const asked = new Map<string, Promise<AiVinPhoto | undefined>>();

/** The AI's reading of a stored photo (a car's VIN plate or Mulkiya side). */
export function aiVinOfMedia(mediaId: string, kind: 'plate' | 'card'): Promise<AiVinPhoto | undefined> {
  if (!aiOn()) return Promise.resolve(undefined);
  const known = asked.get(mediaId);
  if (known) return known;
  const p = (async () => {
    const blob = await mediaBlob(mediaId);
    return blob ? aiVinOfPhoto(blob, mediaId, kind) : undefined;
  })();
  asked.set(mediaId, p);
  // Nothing came back (no network, the AI away): asked again next time.
  void p.then((r) => (r?.reads.length || r?.years.length ? undefined : asked.delete(mediaId)));
  if (asked.size > 24) asked.delete(asked.keys().next().value!);
  return p;
}
