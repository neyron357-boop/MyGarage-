import { encodeJpegs } from './jpegEncode';

/**
 * A photo with its long side at `side` px (decoded off the main thread); none when it is that small already, or the
 * browser cannot read it. Used for a card's photo (1080 px — sharp across a phone, a third of the original's bytes):
 * made where the photo is, kept beside it, and sent to the garage's server with it (v0.41.3).
 */
export async function shrinkPhoto(blob: Blob, side: number): Promise<Blob | undefined> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined' || !blob.type.startsWith('image/')) return undefined;
  try {
    const bmp = await createImageBitmap(blob);
    const scale = side / Math.max(bmp.width, bmp.height);
    if (scale >= 0.85) {
      bmp.close();
      return undefined;
    }
    // Drawn and written off the page where the browser can (v1.54.1, services/jpegEncode.ts).
    const [out] = await encodeJpegs(bmp, [{ w: Math.round(bmp.width * scale), h: Math.round(bmp.height * scale), q: 0.82 }], () => createImageBitmap(blob));
    return out;
  } catch {
    return undefined;
  }
}

/** The side of a card's photo. */
export const CARD_SIDE = 1080;

/**
 * A photo's card to send with it: made at the card's size; a small photo is its own card (made again it would only
 * grow); none when it cannot be read and is large (the server or another device makes one).
 */
export async function cardOf(blob: Blob): Promise<Blob | undefined> {
  return (await shrinkPhoto(blob, CARD_SIDE)) ?? (blob.size <= 400 * 1024 ? blob : undefined);
}
