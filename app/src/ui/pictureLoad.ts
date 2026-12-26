import { forgetMediaUrl } from '../services/media';

/** Does the picture at this address come? (A server out of reach, a file not there, an address gone dead: no.) */
export function loads(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im.naturalWidth > 0);
    im.onerror = () => resolve(false);
    im.src = src;
  });
}

/**
 * A photo's address that does show it (v1.126, note №147): one made here and dead by now is forgotten and asked for again (a copy
 * of the photo, else the server's). None — nothing to show; never an address that draws a broken picture.
 */
export async function soundUrl(get: () => Promise<string | undefined>, show: (src: string) => Promise<boolean> = loads): Promise<string | undefined> {
  for (let n = 0; n < 3; n++) {
    const url = await get();
    if (!url || (await show(url))) return url;
    if (!forgetMediaUrl(url)) return undefined;
  }
  return undefined;
}
