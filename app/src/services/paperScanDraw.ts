import { findSheet } from '../domain/paperEdges';
import { pageRatio, pageSize, squareCut } from '../domain/paperPage';
import { crispPaper, findPaper, scanWorthy, skewOf, turnPage, warpPaper, whitenPaper, wholeQuad, type Quad } from '../domain/paperScan';

/*
 * A photo made a scan on a canvas (v1.67, domain/paperScan.ts; v1.67.1 — the sheet by its own edges, domain/paperEdges.ts, and
 * flat at its true proportions, domain/paperPage.ts): the same in the worker (services/paperScan.worker.ts, an OffscreenCanvas) and
 * on the page where a worker cannot (a document canvas) — the board is what differs.
 */

export interface ScanAsk {
  /** A receipt: with no sheet found the whole photo is the page. Anything else: no sheet — no scan. */
  sure?: boolean;
  /** The sheet's corners found or set before (shares of the photo's sides) — the same sheet at another size. */
  quad?: Quad;
  /** The page's width ÷ height found before. */
  ratio?: number;
  /** The corners set (`quad`) are the sheet's own four (a person put them there): its proportions read through the perspective. */
  seen?: boolean;
  /** The print's slant found before (degrees, `skewOf`) — the same page at another size is turned the same. */
  turn?: number;
  /** The page's long side at most… */
  max: number;
  /** …and at least (made larger than the photo shows it, to print). */
  least?: number;
  /** A small copy too, its long side. */
  small?: number;
  /** A copy for the screen too, its long side. */
  card?: number;
  /** The page's JPEG quality (0.86 — to look at; more to keep). */
  quality?: number;
}

export interface ScanOut {
  paper: boolean;
  /** The sheet's corners, shares of the photo's sides. */
  quad?: Quad;
  /** The page's width ÷ height. */
  ratio?: number;
  /** The print's slant the page was levelled by. */
  turn?: number;
  /** No sheet found: the photo is the page. */
  whole?: boolean;
  page?: Blob;
  /** The page's size in pixels. */
  w?: number;
  h?: number;
  small?: Blob;
  card?: Blob;
}

type Canvas = OffscreenCanvas | HTMLCanvasElement;
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface Board {
  make(w: number, h: number): Canvas;
  jpeg(c: Canvas, q: number): Promise<Blob>;
}

/** The print levelled by at most this many degrees on a sheet found by its edges… */
const SKEW_SHEET = 3;
/** …and on a whole photo. */
const SKEW_WHOLE = 10;
/** The sheet's edges are looked for on a picture this big… */
const FIND_SIDE = 640;
/** …its bright patch on one this big (findPaper). */
const PATCH_SIDE = 480;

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

/** Where the sheet is in a photo (shares of its sides), its page's proportions — or not a paper. */
function findOn(bmp: ImageBitmap, sure: boolean, board: Board): { quad: Quad; ratio: number; whole: boolean } | null {
  const W = bmp.width;
  const H = bmp.height;
  const k = Math.min(1, FIND_SIDE / Math.max(W, H));
  const sw = Math.max(1, Math.round(W * k));
  const sh = Math.max(1, Math.round(H * k));
  const c = board.make(sw, sh);
  const ctx = ctxOf(c);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, sw, sh);
  const px = ctx.getImageData(0, 0, sw, sh);
  const k2 = Math.min(1, PATCH_SIDE / Math.max(sw, sh));
  const pw = Math.max(1, Math.round(sw * k2));
  const ph = Math.max(1, Math.round(sh * k2));
  const c2 = board.make(pw, ph);
  const ctx2 = ctxOf(c2);
  ctx2.drawImage(c as CanvasImageSource, 0, 0, pw, ph);
  const small = ctx2.getImageData(0, 0, pw, ph);
  free(c2);
  free(c);
  const patch = findPaper({ data: small.data, width: pw, height: ph });
  const sheet = findSheet(
    { data: px.data, width: sw, height: sh },
    patch && !patch.whole ? (patch.quad.map((p) => ({ x: (p.x * sw) / pw, y: (p.y * sh) / ph })) as Quad) : undefined,
  );
  const share = (q: Quad) => q.map((p) => ({ x: p.x / sw, y: p.y / sh })) as Quad;
  if (sheet) {
    const q = squareCut(sheet.quad, sheet.frame, sw, sh);
    return { quad: share(q), ratio: pageRatio(q, sw, sh, !sheet.frame.some(Boolean)), whole: false };
  }
  // No sheet by its edges: the photo is the page — if it is a paper at all (a receipt surely; a proof when it looks printed).
  if (!scanWorthy(patch && !patch.whole ? { ...patch, whole: true } : patch, sure)) return null;
  return { quad: share(wholeQuad(sw, sh)), ratio: W / H, whole: true };
}

export async function scanPicture(bmp: ImageBitmap, ask: ScanAsk, board: Board): Promise<ScanOut> {
  const W = bmp.width;
  const H = bmp.height;
  let quad = ask.quad;
  let ratio = ask.ratio;
  let whole = false;
  // A sheet found by its edges is straight already but for a little; only a whole photo (a desk of the paper's own white) a lot.
  let most = 0;
  if (!quad) {
    const found = findOn(bmp, !!ask.sure, board);
    if (!found) return { paper: false };
    quad = found.quad;
    ratio = found.ratio;
    whole = found.whole;
    most = whole ? SKEW_WHOLE : SKEW_SHEET;
  }
  // In this photo's pixels.
  const q = quad.map((p) => ({ x: p.x * W, y: p.y * H })) as Quad;
  const r = ratio ?? pageRatio(q, W, H, !!ask.seen);
  const size = pageSize(q, r, ask.max, ask.least);
  // Only the sheet's part of the photo is read, at about the page's own scale (never much smaller: no jagged print).
  const shown = pageSize(q, r, Infinity);
  const s = Math.min(1, (Math.max(size.w, size.h) * 1.15) / Math.max(shown.w, shown.h));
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
  crispPaper(page);
  // Its print levelled (a receipt askew on a desk of its own white): found on the first page; the same on the others.
  const turn = ask.quad ? (ask.turn ?? 0) : skewOf(page, most);
  if (turn) page = turnPage(page, -turn);
  const out = board.make(size.w, size.h);
  ctxOf(out).putImageData(new ImageData(page.data as Uint8ClampedArray<ArrayBuffer>, size.w, size.h), 0, 0);
  const pageBlob = await board.jpeg(out, ask.quality ?? 0.86);
  const copy = async (side: number | undefined, q: number) => {
    if (!side) return undefined;
    const k = Math.min(1, side / Math.max(size.w, size.h));
    const tw = Math.max(1, Math.round(size.w * k));
    const th = Math.max(1, Math.round(size.h * k));
    const t = board.make(tw, th);
    const tctx = ctxOf(t);
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(out as CanvasImageSource, 0, 0, tw, th);
    const b = await board.jpeg(t, q);
    free(t);
    return b;
  };
  const card = await copy(ask.card, 0.86);
  const small = await copy(ask.small, 0.8);
  free(out);
  return { paper: true, quad, ratio: r, ...(turn ? { turn } : {}), ...(whole ? { whole } : {}), page: pageBlob, w: size.w, h: size.h, ...(small ? { small } : {}), ...(card ? { card } : {}) };
}
