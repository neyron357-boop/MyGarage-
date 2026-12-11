/// <reference lib="webworker" />

import { scanPicture, type ScanAsk } from './paperScanDraw';

/*
 * A photographed paper made a scan off the page (v1.67, services/paperScan.ts): finding the sheet, straightening it and whitening
 * a page of a few million pixels takes a moment — the phone's page stays free meanwhile. v1.67.2 («при открытии файла скана
 * приложение сильно зависает»): the photo's file is decoded here too — a camera's 12 Mp photo decoded on the page held the
 * iPhone; only where this worker cannot decode (no `createImageBitmap` in a worker) the page hands it a decoded picture.
 */

type Ask = { id: number; file?: Blob; bmp?: ImageBitmap; ask: ScanAsk };

self.onmessage = async (e: MessageEvent<Ask>) => {
  const { id, file, ask } = e.data;
  let bmp = e.data.bmp;
  try {
    if (!bmp && file) {
      if (typeof createImageBitmap !== 'function') {
        (self as unknown as Worker).postMessage({ id, decode: false });
        return;
      }
      bmp = await createImageBitmap(file).catch(() => undefined);
      if (!bmp) {
        (self as unknown as Worker).postMessage({ id, failed: true });
        return;
      }
    }
    if (!bmp) throw new Error('no picture');
    const out = await scanPicture(bmp, ask, {
      make: (w, h) => new OffscreenCanvas(w, h),
      jpeg: (c, q) => (c as OffscreenCanvas).convertToBlob({ type: 'image/jpeg', quality: q }),
    });
    (self as unknown as Worker).postMessage({ id, out });
  } catch {
    (self as unknown as Worker).postMessage({ id, failed: true });
  } finally {
    bmp?.close();
  }
};
