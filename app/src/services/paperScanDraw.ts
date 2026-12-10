import { findPaper, paperSize, scanWorthy, skewOf, turnPage, warpPaper, whitenPaper, wholeQuad, type Quad } from '../domain/paperScan';

/*
 * A photo made a scan on a canvas (v1.67, domain/paperScan.ts): the same in the worker (services/paperScan.worker.ts, an
 * OffscreenCanvas) and on the page where a worker cannot (a document canvas) — the board is what differs.
 */

export interface ScanAsk {
  /** A receipt: with no sheet found the whole photo is the page. Anything else: no sheet — no scan. */
  sure?: boolean;
  /** The sheet's corners found before (shares of the photo's sides) — the same sheet at another size. */
  quad?: Quad;
  /** The print's slant found before (degrees, `skewOf`) — the same page at another size is turned the same. */
  turn?: number;
  /** The page's long side at most. */
  max: number;
  /** A small copy too, its long side. */
  small?: number;
}

export interface ScanOut {
  paper: boolean;
  /** The sheet's corners, shares of the photo's sides. */
  quad?: Quad;
  /** The print's slant the page was levelled by. */
  turn?: number;
  page?: Blob;
  small?: Blob;
}

type Canvas = OffscreenCanvas | HTMLCanvasElement;
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface Board {
  make(w: number, h: number): Canvas;
  jpeg(c: Canvas, q: number): Promise<Blob>;
}

/** The print levelled by at most this many degrees on a sheet found by its corners… */
const SKEW_SHEET = 3;
/** …and on a whole photo. */
const SKEW_WHOLE = 10;
/** The sheet is looked for on a picture this big. */
const FIND_SIDE = 480;

const ctxOf = (c: Canvas): Ctx => {
  const ctx = c.getContext('2d', { willReadFrequently: true } as CanvasRenderingContext2DSettings) as Ctx | null;
  if (!ctx) throw new Error('no 2d');
  return ctx;
};
/** Safari keeps a canvas's memory until it is emptied. */
const free = (c: Canvas) => {
  c.width = 0;
  c.height = 0;
};

export async function scanPicture(bmp: ImageBitmap, ask: ScanAsk, board: Board): Promise<ScanOut> {
  const W = bmp.width;
  const H = bmp.height;
  let quad = ask.quad;
  // A sheet found by its corners is straight already but for a little; only a whole photo (a desk of the paper's own white) a lot.
  let most = 0;
  if (!quad) {
    const k = Math.min(1, FIND_SIDE / Math.max(W, H));
    const sw = Math.max(1, Math.round(W * k));
    const sh = Math.max(1, Math.round(H * k));
    const c = board.make(sw, sh);
    const ctx = ctxOf(c);
    ctx.drawImage(bmp, 0, 0, sw, sh);
    const px = ctx.getImageData(0, 0, sw, sh);
    free(c);
    const found = findPaper({ data: px.data, width: sw, height: sh });
    if (!scanWorthy(found, !!ask.sure)) return { paper: false };
    most = found && !found.whole ? SKEW_SHEET : SKEW_WHOLE;
    const q = found?.quad ?? wholeQuad(sw, sh);
    quad = q.map((p) => ({ x: p.x / sw, y: p.y / sh })) as Quad;
  }
  // In this photo's pixels.
  const q = quad.map((p) => ({ x: p.x * W, y: p.y * H })) as Quad;
  const natural = paperSize(q, Infinity);
  const size = paperSize(q, ask.max);
  // Only the sheet's part of the photo is read, at about the page's own scale (never much smaller: no jagged print).
  const s = Math.min(1, (Math.max(size.w, size.h) * 1.15) / Math.max(natural.w, natural.h));
  const x0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.x))));
  const y0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.y))));
  const x1 = Math.min(W, Math.ceil(Math.max(...q.map((p) => p.x))));
  const y1 = Math.min(H, Math.ceil(Math.max(...q.map((p) => p.y))));
  const bw = Math.max(1, x1 - x0);
  const bh = Math.max(1, y1 - y0);
  const cw = Math.max(1, Math.round(bw * s));
  const ch = Math.max(1, Math.round(bh * s));
  const src = board.make(cw, ch);
  const sctx = ctxOf(src);
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(bmp, x0, y0, bw, bh, 0, 0, cw, ch);
  const raw = sctx.getImageData(0, 0, cw, ch);
  free(src);
  const local = q.map((p) => ({ x: ((p.x - x0) * cw) / bw, y: ((p.y - y0) * ch) / bh })) as Quad;
  let page = warpPaper({ data: raw.data, width: cw, height: ch }, local, size.w, size.h);
  whitenPaper(page);
  // Its print levelled (a receipt askew on a desk of its own white): found on the first, small page; the same on the others.
  const turn = ask.quad ? (ask.turn ?? 0) : skewOf(page, most);
  if (turn) page = turnPage(page, -turn);
  const out = board.make(size.w, size.h);
  ctxOf(out).putImageData(new ImageData(page.data as Uint8ClampedArray<ArrayBuffer>, size.w, size.h), 0, 0);
  const pageBlob = await board.jpeg(out, 0.86);
  let small: Blob | undefined;
  if (ask.small) {
    const k = Math.min(1, ask.small / Math.max(size.w, size.h));
    const tw = Math.max(1, Math.round(size.w * k));
    const th = Math.max(1, Math.round(size.h * k));
    const t = board.make(tw, th);
    const tctx = ctxOf(t);
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(out, 0, 0, tw, th);
    small = await board.jpeg(t, 0.8);
    free(t);
  }
  free(out);
  return { paper: true, quad, ...(turn ? { turn } : {}), page: pageBlob, ...(small ? { small } : {}) };
}
