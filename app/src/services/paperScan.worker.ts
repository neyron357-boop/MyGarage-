/// <reference lib="webworker" />

import { scanPicture, type ScanAsk } from './paperScanDraw';

/*
 * A photographed paper made a scan off the page (v1.67, services/paperScan.ts): finding the sheet, straightening it and whitening
 * a page of a few million pixels takes a moment — the phone's page stays free meanwhile.
 */

type Ask = { id: number; bmp: ImageBitmap; ask: ScanAsk };

self.onmessage = async (e: MessageEvent<Ask>) => {
  const { id, bmp, ask } = e.data;
  try {
    const out = await scanPicture(bmp, ask, {
      make: (w, h) => new OffscreenCanvas(w, h),
      jpeg: (c, q) => (c as OffscreenCanvas).convertToBlob({ type: 'image/jpeg', quality: q }),
    });
    (self as unknown as Worker).postMessage({ id, out });
  } catch {
    (self as unknown as Worker).postMessage({ id, failed: true });
  } finally {
    bmp.close();
  }
};
