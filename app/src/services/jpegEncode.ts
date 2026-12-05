/*
 * A photo made smaller and written as JPEG off the page (v1.54.1, the owner's iPhone recording of 05/12: «Фото номера» → «Новый
 * заказ» → «Принять» held the phone 0.3–0.4 s at the shutter and again at «Принять» — the frame, the stored photo, its 400 px and
 * 1080 px copies were all drawn and written on the page). Decoding is off the page already (`createImageBitmap`); now the drawing
 * and the JPEG too — in services/jpegEncode.worker.ts, on an OffscreenCanvas. Where that cannot be (no OffscreenCanvas or
 * `convertToBlob`, the worker broken), on the page as before: the same sizes, the same quality.
 */

export interface JpegSize {
  w: number;
  h: number;
  /** JPEG quality, 0–1. */
  q: number;
}

/** A picture's size with its long side at most `max` (never larger than it is). */
export function fitSide(w: number, h: number, max: number): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, (out: Blob[] | null) => void>();
const WAIT_MS = 20_000;

function theWorker(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  try {
    const off = (globalThis as { OffscreenCanvas?: { prototype: { convertToBlob?: unknown } } }).OffscreenCanvas;
    if (typeof Worker === 'undefined' || !off || typeof off.prototype.convertToBlob !== 'function') return worker;
    const w = new Worker(new URL('./jpegEncode.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ id: number; out?: Blob[]; failed?: boolean }>) => {
      const done = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      // It could not (an OffscreenCanvas without 2D, say): from now on on the page.
      if (e.data.failed) broken();
      done?.(e.data.out ?? null);
    };
    w.onerror = () => broken();
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

function broken() {
  worker?.terminate();
  worker = null;
  for (const done of waiting.values()) done(null);
  waiting.clear();
}

function inWorker(bmp: ImageBitmap, sizes: JpegSize[]): Promise<Blob[] | null> {
  const w = theWorker();
  if (!w) return Promise.resolve(null);
  const id = ++seq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (!waiting.has(id)) return;
      waiting.delete(id);
      resolve(null);
    }, WAIT_MS);
    waiting.set(id, (out) => {
      clearTimeout(timer);
      resolve(out);
    });
    try {
      w.postMessage({ id, bmp, sizes }, [bmp]);
    } catch {
      waiting.delete(id);
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/** On the page: a canvas a size, emptied after (Safari keeps a canvas's memory until then). */
async function onPage(bmp: CanvasImageSource, sizes: JpegSize[]): Promise<Blob[]> {
  const out: Blob[] = [];
  for (const s of sizes) {
    const c = document.createElement('canvas');
    c.width = s.w;
    c.height = s.h;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, s.w, s.h);
    out.push(await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', s.q)));
    c.width = 0;
    c.height = 0;
  }
  return out;
}

/**
 * The picture at these sizes as JPEG files, in order. `bmp` is given away (closed); `again` makes it anew when the worker
 * could not and the page does it after all.
 */
export async function encodeJpegs(bmp: ImageBitmap, sizes: JpegSize[], again: () => Promise<ImageBitmap>): Promise<Blob[]> {
  const off = await inWorker(bmp, sizes);
  if (off && off.length === sizes.length) return off;
  // Not handed over (no worker): still ours. Handed over and failed: made anew.
  const usable = bmp.width > 0 ? bmp : await again();
  try {
    return await onPage(usable, sizes);
  } finally {
    usable.close();
  }
}
