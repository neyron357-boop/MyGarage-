import { db } from '../db/db';
import { dubaiDate } from '../domain/dates';
import type { Quad } from '../domain/paperScan';
import { SCAN_PDF_HEAD, scanPdf, scanPdfImage, scanPdfPages, type ScanPage } from '../domain/scanPdf';
import type { Media } from '../domain/types';
import { claimOnce } from './claim';
import { addMedia, cardBlob, deleteMedia, mediaBlob, thumbBlob } from './media';
import { scanPicture, type Board, type ScanAsk, type ScanOut } from './paperScanDraw';
import { syncConfig } from './sync/config';
import { remoteMedia } from './sync/engine';

/*
 * Photos of paper shown as scans (v1.67, the owner's note №51: «после того как сфотографировал инвойсы расходов и тд, чтобы
 * отображались не как фото а как после сканирования в принтере, чтобы мог потом напечатать копии»). The photo itself never changes.
 *
 * v1.67.1 (the owner: «края скана — только края самого инвойса, а не фото… выровнялся по перспективе, из 3D превратился в 2D… после
 * печати не отличишь… чтобы они хранились как PDF в хорошем качестве»): the sheet is found by its own edges and laid flat at its true
 * proportions (domain/paperEdges.ts, domain/paperPage.ts), and its scan is kept in the garage's data — a PDF of its own beside the
 * photo (`Media` kind 'pdf', slot 'scan', owner — the photo; its page for the screen and a tile beside it): made from the camera's
 * file when the photo is taken (sharper than the photo kept), and for the photos taken before by one device at a time in the
 * background (`sweepScans`). The corners a person sets («Края») make it again and stay (`scan.hand`). Until a photo has its PDF, its
 * scan is made on this device from the photo and kept here (Cache Storage `mygarage-scans`), as in v1.67.
 */

export type PaperKind = 'sure' | 'maybe';

/** The scan's version: a kept one made by an older version (not set by a person) is made again. */
export const SCAN_V = 2;
const SCAN_SLOT = 'scan';
/** The kept page's long side at most (about 240 dpi on A4) and at least (170 dpi: print reads crisp), its screen copy's and its tile's. */
const PAGE_MAX = 2800;
const PAGE_LEAST = 2000;
const CARD = 1080;
const TILE = 240;

/**
 * Which photos are papers: one taken as a receipt (an expense's, a supplier's paper, a part's) — surely, the whole photo when no
 * sheet is seen; a proof of money (a slip, a screenshot, a part) — when a sheet is seen.
 */
export function paperKindOf(m: Pick<Media, 'kind' | 'slot'>): PaperKind | undefined {
  if (m.kind !== 'photo') return undefined;
  if (m.slot === 'receipt') return 'sure';
  // v1.75: a battery's warranty card — a paper always
  if (m.slot === 'warrantyCard') return 'sure';
  // v1.101: a customer's document (a passing, an insurance, a registration…) — a paper always
  if (m.slot === 'clientDoc') return 'sure';
  if (m.slot === 'proof') return 'maybe';
  return undefined;
}

/* ---------- Scan or photo, on this device ---------- */

export type ScanChoice = 'scan' | 'photo';
const CHOICE_KEY = 'mygarage.scan.v1';
let choices: Record<string, ScanChoice> | undefined;
const choiceListeners = new Set<() => void>();

function readChoices(): Record<string, ScanChoice> {
  if (choices) return choices;
  try {
    choices = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? '{}') as Record<string, ScanChoice>;
  } catch {
    choices = {};
  }
  return choices;
}

/** «Скан» or «Фото» picked for this photo on this device (none — as found). */
export const scanChoice = (id: string): ScanChoice | undefined => readChoices()[id];

export function setScanChoice(id: string, c: ScanChoice | undefined): void {
  const next = { ...readChoices() };
  if (c) next[id] = c;
  else delete next[id];
  choices = next;
  try {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(next));
  } catch {
    // kept for this visit
  }
  told();
}

function told() {
  choiceListeners.forEach((f) => f());
}

/** Told when a choice is made, or a scan is made or set here. */
export function onScanChoice(f: () => void): () => void {
  choiceListeners.add(f);
  return () => void choiceListeners.delete(f);
}

/** How it is to be looked at: as a scan surely (`s`), a scan if a sheet is seen (`m`), as the photo (none). */
function modeOf(id: string, kind: PaperKind | undefined): 's' | 'm' | undefined {
  const c = scanChoice(id);
  if (c === 'photo' || (!kind && c !== 'scan')) return undefined;
  return kind === 'sure' || c === 'scan' ? 's' : 'm';
}

/* ---------- Making them (a worker; the page where it cannot) ---------- */

let worker: Worker | null | undefined;
let seq = 0;
/** What the worker said: the scan made, nothing (failed), or that it cannot decode a file (`'decode'`). */
type Said = ScanOut | null | 'decode';
const waiting = new Map<number, (out: Said) => void>();
const WAIT_MS = 45_000;
/** The worker decodes the photo's file itself (v1.67.2) — until it says it cannot. */
let decodesThere = true;
/**
 * Made on the page only this small (v1.67.2, «при открытии файла скана приложение сильно зависает»): with no worker — or the
 * worker failing — a page of a few million pixels straightened on the page held the iPhone for seconds. Bigger: the photo is
 * shown, asked again next time.
 */
const ON_PAGE_MAX = 480;

function theWorker(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  try {
    const off = (globalThis as { OffscreenCanvas?: { prototype: { convertToBlob?: unknown } } }).OffscreenCanvas;
    if (typeof Worker === 'undefined' || !off || typeof off.prototype.convertToBlob !== 'function') return worker;
    const w = new Worker(new URL('./paperScan.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ id: number; out?: ScanOut; failed?: boolean; decode?: false }>) => {
      const done = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.decode === false) decodesThere = false;
      done?.(e.data.decode === false ? 'decode' : (e.data.out ?? null));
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

function inWorker(what: { file: Blob } | { bmp: ImageBitmap }, ask: ScanAsk): Promise<Said> {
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
      if ('bmp' in what) w.postMessage({ id, bmp: what.bmp, ask }, [what.bmp]);
      else w.postMessage({ id, file: what.file, ask });
    } catch {
      waiting.delete(id);
      clearTimeout(timer);
      resolve(null);
    }
  });
}

const pageBoard: Board = {
  make: (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  },
  jpeg: (c, q) => new Promise<Blob>((resolve, reject) => (c as HTMLCanvasElement).toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', q)),
};

/** Two at a time: a sheet of photos does not decode them all at once. */
let running = 0;
const queued: (() => void)[] = [];
async function turn<T>(job: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((r) => queued.push(r));
  running++;
  try {
    return await job();
  } finally {
    running--;
    queued.shift()?.();
  }
}

function make(file: Blob, ask: ScanAsk): Promise<ScanOut | null> {
  return turn(async () => {
    // The file to the worker as it is: decoded there, never on the page.
    if (decodesThere && theWorker()) {
      const said = await inWorker({ file }, ask);
      if (said !== 'decode') return said;
    }
    if (typeof createImageBitmap !== 'function') return null;
    const small = ask.max <= ON_PAGE_MAX;
    if (!theWorker() && (!small || typeof document === 'undefined')) return null;
    const bmp = await createImageBitmap(file).catch(() => undefined);
    if (!bmp) return null;
    if (theWorker()) {
      const said = await inWorker({ bmp }, ask);
      if (said && said !== 'decode') return said;
    }
    if (!small || typeof document === 'undefined') {
      bmp.close();
      return null;
    }
    // A small one on the page (no worker here): handed over and failed — decoded anew.
    const usable = bmp.width > 0 ? bmp : await createImageBitmap(file).catch(() => undefined);
    if (!usable) return null;
    try {
      return await scanPicture(usable, ask, pageBoard);
    } catch {
      return null;
    } finally {
      usable.close();
    }
  });
}

/* ---------- Kept in the garage's data: a PDF beside the photo ---------- */

const isScan = (m: Media) => m.slot === SCAN_SLOT && m.ownerType === 'media' && !!m.scan;
/** Made by this version, or set by a person. */
const current = (m: Media) => !!m.scan && (!!m.scan.hand || m.scan.v >= SCAN_V);
const toQuad = (q: [number, number][]): Quad => q.map(([x, y]) => ({ x, y })) as Quad;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/** The one to show of a photo's kept scans: set by a person first, then the newest. */
function bestScan(list: Media[]): Media | undefined {
  return [...list].sort((a, b) => Number(!!b.scan?.hand) - Number(!!a.scan?.hand) || b.createdAt.localeCompare(a.createdAt))[0];
}

/** Which kept scan each photo has (as last read — the screen draws at once). */
const scanIdOf = new Map<string, string | null>();

/** The photos' kept scans (made by this version or set by a person). */
export async function scansOf(photoIds: string[]): Promise<Map<string, Media>> {
  const out = new Map<string, Media>();
  if (!photoIds.length) return out;
  const all = (await db.media.where('ownerId').anyOf(photoIds).toArray()).filter(isScan);
  for (const id of photoIds) {
    const best = bestScan(all.filter((m) => m.ownerId === id && current(m)));
    scanIdOf.set(id, best?.id ?? null);
    if (best) out.set(id, best);
  }
  return out;
}

/** A photo's kept scan, if it has one. */
export async function scanOf(photoId: string): Promise<Media | undefined> {
  return (await scansOf([photoId])).get(photoId);
}

/** The name of a scan's PDF: what the paper is, its day, whose. */
async function scanTitle(photo: Media): Promise<string> {
  let day = dubaiDate(photo.takenAt ?? photo.createdAt);
  let who = '';
  let what = photo.slot === 'proof' ? 'Proof' : 'Receipt';
  if (photo.ownerType === 'expense') {
    const e = await db.expenses.get(photo.ownerId);
    if (e) {
      day = e.date;
      who = e.vendor ?? '';
    }
  } else if (photo.ownerType === 'paper') {
    const p = await db.papers.get(photo.ownerId);
    what = 'Invoice';
    if (p) {
      day = p.date ?? day;
      who = [p.vendor, p.invoiceNo].filter(Boolean).join(' ');
    }
  }
  return [what, day, who]
    .filter(Boolean)
    .join(' ')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/** Its scan's kept page made again, or made for the first time, or set by a person: one at a time. */
let keeping: Promise<unknown> = Promise.resolve();

/**
 * The photo's scan made and kept as a PDF (its old ones go): from `file` (the camera's own, when it is just taken), else the
 * photo's original (here or the server's). `quad` — the corners a person set (shares of the photo's sides): they stay; a found
 * scan never replaces them. Not a paper (a proof with no sheet seen) — nothing (`'not'`); could not be made here — undefined.
 */
export function keepScan(photoId: string, opts: { file?: Blob; quad?: Quad; auto?: boolean } = {}): Promise<Media | 'not' | undefined> {
  const job = keeping.then(async (): Promise<Media | 'not' | undefined> => {
    const photo = await db.media.get(photoId);
    if (!photo || photo.kind !== 'photo') return undefined;
    const old = (await db.media.where('ownerId').equals(photoId).toArray()).filter(isScan);
    const hand = !!opts.quad;
    // Found again — never over the corners a person set (unless «Сбросить» asked for it: `auto`).
    if (!hand && !opts.auto && old.some((m) => m.scan?.hand)) return bestScan(old);
    const kind = paperKindOf(photo);
    const file = opts.file ?? (await db.mediaBlobs.get(photoId))?.blob ?? (await remoteMedia(photoId, 'blob')) ?? (await cardBlob(photoId).catch(() => undefined));
    if (!file) return undefined;
    const out = await make(file, {
      sure: hand || kind === 'sure' || scanChoice(photoId) === 'scan',
      ...(opts.quad ? { quad: opts.quad, seen: true } : {}),
      max: PAGE_MAX,
      least: PAGE_LEAST,
      card: CARD,
      small: TILE,
      quality: 0.9,
    });
    if (!out) return undefined;
    if (!out.paper || !out.page || !out.quad || !out.w || !out.h) return 'not';
    const title = await scanTitle(photo);
    const pdf = scanPdf([{ jpeg: new Uint8Array(await out.page.arrayBuffer()), w: out.w, h: out.h }], title);
    // Gone meanwhile (deleted with its expense) — nothing kept.
    if (!(await db.media.get(photoId))) return undefined;
    const rec = await addMedia({
      ownerType: 'media',
      ownerId: photoId,
      slot: SCAN_SLOT,
      kind: 'pdf',
      file: new Blob([pdf as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }),
      compress: false,
      ...(out.small ? { thumb: out.small } : {}),
      ...(out.card ? { card: out.card } : {}),
      name: `${title}.pdf`,
      scan: {
        of: photoId,
        quad: out.quad.map((p) => [r4(p.x), r4(p.y)] as [number, number]),
        ratio: r4(out.ratio ?? out.w / out.h),
        ...(out.turn ? { turn: out.turn } : {}),
        ...(hand ? { hand: true as const } : {}),
        v: SCAN_V,
      },
    });
    for (const m of old) await deleteMedia(m.id).catch(() => undefined);
    forget(photoId);
    scanIdOf.set(photoId, rec.id);
    return rec;
  });
  keeping = job.catch(() => undefined);
  return job.finally(() => told());
}

/** The corners a person set taken off: the scan is found again (`keepScan` with `auto`). */
export const findScanAgain = (photoId: string) => keepScan(photoId, { auto: true });

/** A photo just taken: its scan made from the camera's own file (a moment later — the screen first). */
export function scanSoon(photoId: string, file: Blob): void {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    void keepScan(photoId, { file })
      .then((r) => r === 'not' && markNot(photoId))
      .catch(() => undefined);
  }, 1500);
}

/* ---------- The photos taken before: one device makes each ---------- */

const NOT_KEY = 'mygarage.scan.not';
let nots: Set<string> | undefined;
function notHere(): Set<string> {
  if (nots) return nots;
  try {
    nots = new Set(JSON.parse(localStorage.getItem(NOT_KEY) ?? '[]') as string[]);
  } catch {
    nots = new Set();
  }
  return nots;
}
function markNot(id: string) {
  const s = notHere();
  s.add(id);
  try {
    localStorage.setItem(NOT_KEY, JSON.stringify([...s].slice(-2000)));
  } catch {
    // kept for this visit
  }
}

/** The device that took a photo makes its scan from the camera's file: the others wait this long. */
const SETTLE_MS = 5 * 60_000;

/**
 * Up to `limit` photos of paper with no kept scan (or one an older version made) — newest first — get one. Each is claimed on the
 * garage's server first (one device makes it; another may try the next day if it could not). A phone makes only those whose photo
 * is here (no downloads on its data); the computer — all.
 */
export async function sweepScans(limit = 6, now = Date.now()): Promise<number> {
  // All the media at once (the browser's own read), then picked — not a cursor stepping through thousands of them on the page.
  const list = (await db.media.toArray()).filter((m) => (m.kind === 'photo' && !!paperKindOf(m)) || m.slot === SCAN_SLOT);
  const has = new Set(list.filter((m) => isScan(m) && current(m)).map((m) => m.ownerId));
  const skip = notHere();
  const phone = isPhone();
  const todo = list
    .filter((m) => m.kind === 'photo' && !has.has(m.id) && !skip.has(m.id) && now - Date.parse(m.createdAt) > SETTLE_MS)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const day = new Date(now).toISOString().slice(0, 10);
  let made = 0;
  for (const m of todo) {
    if (made >= limit) break;
    if (phone && !(await db.mediaBlobs.get(m.id))?.blob) continue;
    if (syncConfig() && !(await claimOnce(`scan:${m.id}:${SCAN_V}:${day}`))) continue;
    const r = await keepScan(m.id).catch(() => undefined);
    if (r === 'not') markNot(m.id);
    else if (r) made++;
  }
  return made;
}

const isPhone = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

let sweeping = false;
/**
 * The sweep a minute after the app opens, then every ten (only while it is in front) — on a computer (v1.67.2): a phone makes
 * its photo's scan from the camera's file as it takes it, and its photos leave for the server a moment later; reading all its
 * media every ten minutes for the few left only held it.
 */
export function startScanSweep(): void {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined' || isPhone()) return;
  const run = () => {
    if (sweeping || document.hidden) return;
    sweeping = true;
    void sweepScans()
      .catch(() => undefined)
      .finally(() => (sweeping = false));
  };
  window.setTimeout(run, 60_000);
  window.setInterval(run, 10 * 60_000);
}

/* ---------- Made here, until the photo has its PDF ---------- */

const CACHE = 'mygarage-scans';
const V = 2;
const keyOf = (id: string, mode: string, what: string) => `${typeof location === 'undefined' ? 'http://localhost' : location.origin}/__scan/v${V}/${encodeURIComponent(id)}/${mode}/${what}`;
const box = () => (typeof caches === 'undefined' ? Promise.resolve(undefined) : caches.open(CACHE).catch(() => undefined));

async function kept(key: string): Promise<Response | undefined> {
  return (await box())?.match(key).catch(() => undefined);
}
function keep(key: string, body: Blob | string, type: string): void {
  void box().then((b) => b?.put(key, new Response(body, { headers: { 'Content-Type': type } })).catch(() => undefined));
}

/** What a photo is: a paper (its corners, its tile — a small scan) or not. */
export interface PaperLook {
  paper: boolean;
  quad?: Quad;
  /** The page's width ÷ height. */
  ratio?: number;
  /** The print's slant the page is levelled by (degrees). */
  turn?: number;
  /** The small scan's address. */
  tile?: string;
  /** Its kept PDF (`Media` id) — none: made on this device only, for now. */
  scan?: string;
  /** Its corners set by a person. */
  hand?: boolean;
}

const looks = new Map<string, PaperLook>();
const lookJobs = new Map<string, Promise<PaperLook>>();
const pageUrls = new Map<string, string>();
const pageJobs = new Map<string, Promise<Blob | undefined>>();
const NOT: PaperLook = { paper: false };

/** The key of a look: by its kept scan when it has one, else made here. */
const lookKey = (id: string, mode: string) => {
  const rec = scanIdOf.get(id);
  return rec ? `${id}/${mode}/r:${rec}` : `${id}/${mode}`;
};

/** Everything kept in memory about a photo's scan (it was made again). */
function forget(id: string) {
  for (const m of [looks, lookJobs, pageUrls, pageJobs] as Map<string, unknown>[]) for (const k of [...m.keys()]) if (k.startsWith(`${id}/`)) m.delete(k);
}

/** What a photo is, if known already (a list drawn again shows the scan at once). */
export function cachedPaperLook(id: string, kind: PaperKind | undefined): PaperLook | undefined {
  const mode = modeOf(id, kind);
  if (!mode) return NOT;
  return looks.get(lookKey(id, mode));
}

/** A kept scan's tile (its small page): here, else the server's. */
async function recordLook(rec: Media): Promise<PaperLook> {
  const s = rec.scan!;
  const t = await thumbBlob(rec.id).catch(() => undefined);
  return {
    paper: true,
    quad: toQuad(s.quad),
    ratio: s.ratio,
    ...(s.turn ? { turn: s.turn } : {}),
    ...(t ? { tile: URL.createObjectURL(t) } : {}),
    scan: rec.id,
    ...(s.hand ? { hand: true } : {}),
  };
}

/**
 * Is the photo a paper, and its small scan: its kept PDF's (`rec` — read by the caller, else read here), else found once on this
 * device from the photo and kept here.
 */
export function paperLook(id: string, kind: PaperKind | undefined, rec?: Media | null): Promise<PaperLook> {
  const mode = modeOf(id, kind);
  if (!mode) return Promise.resolve(NOT);
  return (async () => {
    if (rec === undefined) rec = (await scanOf(id)) ?? null;
    else scanIdOf.set(id, rec?.id ?? null);
    const k = lookKey(id, mode);
    const known = looks.get(k);
    if (known) return known;
    let job = lookJobs.get(k);
    if (!job) {
      const record = rec;
      job = (async (): Promise<PaperLook> => {
        if (record) {
          const look = await recordLook(record);
          if (look.tile) return look;
        }
        const said = await kept(keyOf(id, mode, 'look'));
        if (said) {
          const look = (await said.json().catch(() => undefined)) as { paper: boolean; quad?: Quad; ratio?: number; turn?: number } | undefined;
          const tile = look?.paper ? await kept(keyOf(id, mode, 'tile')) : undefined;
          if (look && (!look.paper || tile)) return { ...look, ...(tile ? { tile: URL.createObjectURL(await tile.blob()) } : {}) };
        }
        const file = (await cardBlob(id).catch(() => undefined)) ?? (await thumbBlob(id).catch(() => undefined));
        if (!file) return NOT;
        // The tile and the screen's page in one go (v1.67.2: they were two — the photo decoded, its sheet found and straightened
        // twice); where only the page can make it (no worker) — the tile's size.
        const sure = mode === 's';
        const out = (await make(file, { sure, max: CARD, small: TILE })) ?? (await make(file, { sure, max: ON_PAGE_MAX, small: TILE }));
        // Could not be made here (no canvas) — the photo, this time; asked again next time.
        if (!out) return NOT;
        keep(
          keyOf(id, mode, 'look'),
          JSON.stringify({ paper: out.paper, ...(out.quad ? { quad: out.quad } : {}), ...(out.ratio ? { ratio: out.ratio } : {}), ...(out.turn ? { turn: out.turn } : {}) }),
          'application/json',
        );
        if (!out.paper || !out.small) return { paper: false };
        keep(keyOf(id, mode, 'tile'), out.small, 'image/jpeg');
        if (out.page && out.w && out.h && Math.max(out.w, out.h) >= CARD * 0.9) {
          keep(keyOf(id, mode, 'card'), out.page, 'image/jpeg');
          const page = out.page;
          pageJobs.set(`${k}/card`, Promise.resolve(page));
        }
        return { paper: true, quad: out.quad, ratio: out.ratio, ...(out.turn ? { turn: out.turn } : {}), tile: URL.createObjectURL(out.small) };
      })()
        .catch(() => NOT)
        .then((look) => {
          looks.set(k, look);
          lookJobs.delete(k);
          return look;
        });
      lookJobs.set(k, job);
    }
    return job;
  })();
}

/**
 * A kept PDF's page picture (the JPEG inside it): a slice of the file (v1.67.2) — found by its head, never read whole; the picture
 * element decodes it as any photo.
 */
async function pdfPage(recId: string): Promise<Blob | undefined> {
  const pdf = await mediaBlob(recId).catch(() => undefined);
  if (!pdf) return undefined;
  const at = scanPdfImage(new Uint8Array(await pdf.slice(0, SCAN_PDF_HEAD).arrayBuffer()), pdf.size);
  return at ? pdf.slice(at.start, at.start + at.length, 'image/jpeg') : undefined;
}

/** The scan at the screen's size (`card`) or the page's (`full`), as a file; none — not a paper here. */
export function paperPageBlob(id: string, kind: PaperKind | undefined, level: 'card' | 'full'): Promise<Blob | undefined> {
  const mode = modeOf(id, kind);
  if (!mode) return Promise.resolve(undefined);
  return (async () => {
    const look = await paperLook(id, kind);
    if (!look.paper || !look.quad) return undefined;
    const k = `${lookKey(id, mode)}/${level}`;
    let job = pageJobs.get(k);
    if (!job) {
      job = (async () => {
        if (look.scan) {
          const rec = await db.mediaBlobs.get(look.scan);
          const got = level === 'card' ? (rec?.card ?? (await remoteMedia(look.scan, 'card'))) : await pdfPage(look.scan);
          if (got) return got;
        }
        const said = await kept(keyOf(id, mode, level));
        if (said) return said.blob();
        const file = level === 'full' ? ((await mediaBlob(id).catch(() => undefined)) ?? (await cardBlob(id).catch(() => undefined))) : await cardBlob(id).catch(() => undefined);
        if (!file) return undefined;
        const out = await make(file, { quad: look.quad, ratio: look.ratio, turn: look.turn ?? 0, max: level === 'full' ? 2200 : CARD });
        if (!out?.page) return undefined;
        keep(keyOf(id, mode, level), out.page, 'image/jpeg');
        return out.page;
      })().catch(() => undefined);
      pageJobs.set(k, job);
      // Not made (no file here now): asked again next time.
      void job.then((b) => !b && pageJobs.delete(k));
    }
    return job;
  })();
}

/** The same, as an address for a picture. */
export async function paperPage(id: string, kind: PaperKind | undefined, level: 'card' | 'full'): Promise<string | undefined> {
  const mode = modeOf(id, kind);
  if (!mode) return undefined;
  const blob = await paperPageBlob(id, kind, level);
  if (!blob) return undefined;
  const k = `${lookKey(id, mode)}/${level}`;
  const made = pageUrls.get(k);
  if (made) return made;
  const url = URL.createObjectURL(blob);
  pageUrls.set(k, url);
  return url;
}

/** Made at once, if made before (the viewer opens on the sharpest it has). */
export const cachedPaperPage = (id: string, kind: PaperKind | undefined, level: 'card' | 'full'): string | undefined => {
  const mode = modeOf(id, kind);
  return mode ? pageUrls.get(`${lookKey(id, mode)}/${level}`) : undefined;
};

/** The scan's pages to print or share in one PDF: its kept PDF's, else its page made here. */
export async function paperPdfPages(id: string, kind: PaperKind | undefined): Promise<ScanPage[]> {
  const look = await paperLook(id, kind);
  if (!look.paper) return [];
  if (look.scan) {
    const pdf = await mediaBlob(look.scan).catch(() => undefined);
    const pages = pdf ? scanPdfPages(new Uint8Array(await pdf.arrayBuffer())) : [];
    if (pages.length) return pages;
  }
  const blob = await paperPageBlob(id, kind, 'full');
  if (!blob || typeof createImageBitmap !== 'function') return [];
  const bmp = await createImageBitmap(blob).catch(() => undefined);
  if (!bmp) return [];
  const page = { jpeg: new Uint8Array(await blob.arrayBuffer()), w: bmp.width, h: bmp.height };
  bmp.close();
  return [page];
}

/** The scan as a file to share: its kept PDF, else the page made here (a picture). */
export async function paperShareFile(id: string, kind: PaperKind | undefined): Promise<{ blob: Blob; ext: 'pdf' | 'jpg' } | undefined> {
  const look = await paperLook(id, kind);
  if (!look.paper) return undefined;
  if (look.scan) {
    const pdf = await mediaBlob(look.scan).catch(() => undefined);
    if (pdf) return { blob: pdf.type ? pdf : new Blob([pdf], { type: 'application/pdf' }), ext: 'pdf' };
  }
  const page = await paperPageBlob(id, kind, 'card');
  return page ? { blob: page, ext: 'jpg' } : undefined;
}
