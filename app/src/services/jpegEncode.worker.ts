/// <reference lib="webworker" />

/*
 * Photos made smaller and written as JPEG off the page (v1.54.1, services/jpegEncode.ts): drawn on an OffscreenCanvas and
 * written by `convertToBlob` — a phone's page stays free meanwhile (the shutter, «Новый заказ» opening, «Принять»).
 */

type Size = { w: number; h: number; q: number };
type Ask = { id: number; bmp: ImageBitmap; sizes: Size[] };

self.onmessage = async (e: MessageEvent<Ask>) => {
  const { id, bmp, sizes } = e.data;
  try {
    const out: Blob[] = [];
    for (const s of sizes) {
      const c = new OffscreenCanvas(s.w, s.h);
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no 2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, s.w, s.h);
      out.push(await c.convertToBlob({ type: 'image/jpeg', quality: s.q }));
    }
    (self as unknown as Worker).postMessage({ id, out });
  } catch {
    (self as unknown as Worker).postMessage({ id, failed: true });
  } finally {
    bmp.close();
  }
};
