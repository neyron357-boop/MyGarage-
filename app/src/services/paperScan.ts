import type { Quad } from '../domain/paperScan';
import type { Media } from '../domain/types';
import { cardBlob, mediaBlob, thumbBlob } from './media';
import { scanPicture, type Board, type ScanAsk, type ScanOut } from './paperScanDraw';

/*
 * Photos of paper shown as scans (v1.67, the owner's note №51: «после того как сфотографировал инвойсы расходов и тд, чтобы
 * отображались не как фото а как после сканирования в принтере, чтобы мог потом напечатать копии»). The photo itself is kept as it
 * was (the scan is made from it on this device and kept here — Cache Storage `mygarage-scans` — not in the garage's data, not sent
 * anywhere): a wrong sheet costs nothing, «Фото» shows the photo again. Three sizes: a tile (the sheet is looked for on the photo's
 * small preview — always here), the card (the screen) and the page (from the original — the viewer's sharp picture, printing,
 * sharing), all from the same corners.
 */

export type PaperKind = 'sure' | 'maybe';

/**
 * Which photos are papers: one taken as a receipt (an expense's, a supplier's paper, a part's) — surely, the whole photo when no
 * sheet is seen; a proof of money (a slip, a screenshot, a part) — when a sheet is seen.
 */
export function paperKindOf(m: Pick<Media, 'kind' | 'slot'>): PaperKind | undefined {
  if (m.kind !== 'photo') return undefined;
  if (m.slot === 'receipt') return 'sure';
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
  choiceListeners.forEach((f) => f());
}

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
const waiting = new Map<number, (out: ScanOut | null) => void>();
const WAIT_MS = 30_000;

function theWorker(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  try {
    const off = (globalThis as { OffscreenCanvas?: { prototype: { convertToBlob?: unknown } } }).OffscreenCanvas;
    if (typeof Worker === 'undefined' || !off || typeof off.prototype.convertToBlob !== 'function') return worker;
    const w = new Worker(new URL('./paperScan.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ id: number; out?: ScanOut; failed?: boolean }>) => {
      const done = waiting.get(e.data.id);
      waiting.delete(e.data.id);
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

function inWorker(bmp: ImageBitmap, ask: ScanAsk): Promise<ScanOut | null> {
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
      w.postMessage({ id, bmp, ask }, [bmp]);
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
    if (typeof createImageBitmap !== 'function') return null;
    const bmp = await createImageBitmap(file).catch(() => undefined);
    if (!bmp) return null;
    const off = await inWorker(bmp, ask);
    if (off) return off;
    if (typeof document === 'undefined') return null;
    // Not handed over (no worker) — still ours; handed over and failed — decoded anew.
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

/* ---------- Kept here ---------- */

const CACHE = 'mygarage-scans';
const V = 1;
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
  /** The print's slant the page is levelled by (degrees). */
  turn?: number;
  /** The small scan's address. */
  tile?: string;
}

const looks = new Map<string, PaperLook>();
const lookJobs = new Map<string, Promise<PaperLook>>();
const pageUrls = new Map<string, string>();
const pageJobs = new Map<string, Promise<Blob | undefined>>();
const NOT: PaperLook = { paper: false };

/** What a photo is, if known already (a list drawn again shows the scan at once). */
export function cachedPaperLook(id: string, kind: PaperKind | undefined): PaperLook | undefined {
  const mode = modeOf(id, kind);
  if (!mode) return NOT;
  return looks.get(`${id}/${mode}`);
}

/** Is the photo a paper, and its small scan — found once on this device and kept. */
export function paperLook(id: string, kind: PaperKind | undefined): Promise<PaperLook> {
  const mode = modeOf(id, kind);
  if (!mode) return Promise.resolve(NOT);
  const k = `${id}/${mode}`;
  const known = looks.get(k);
  if (known) return Promise.resolve(known);
  let job = lookJobs.get(k);
  if (!job) {
    job = (async (): Promise<PaperLook> => {
      const said = await kept(keyOf(id, mode, 'look'));
      if (said) {
        const look = (await said.json().catch(() => undefined)) as { paper: boolean; quad?: Quad; turn?: number } | undefined;
        const tile = look?.paper ? await kept(keyOf(id, mode, 'tile')) : undefined;
        if (look && (!look.paper || tile)) return { ...look, ...(tile ? { tile: URL.createObjectURL(await tile.blob()) } : {}) };
      }
      const file = (await thumbBlob(id).catch(() => undefined)) ?? (await cardBlob(id).catch(() => undefined));
      if (!file) return NOT;
      const out = await make(file, { sure: mode === 's', max: 480, small: 240 });
      // Could not be made here (no canvas) — the photo, this time; asked again next time.
      if (!out) return NOT;
      keep(keyOf(id, mode, 'look'), JSON.stringify({ paper: out.paper, ...(out.quad ? { quad: out.quad } : {}), ...(out.turn ? { turn: out.turn } : {}) }), 'application/json');
      if (!out.paper || !out.small) return { paper: false };
      keep(keyOf(id, mode, 'tile'), out.small, 'image/jpeg');
      return { paper: true, quad: out.quad, ...(out.turn ? { turn: out.turn } : {}), tile: URL.createObjectURL(out.small) };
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
}

/** The scan at the screen's size (`card`) or the page's (`full`, from the original), as a file; none — not a paper here. */
export function paperPageBlob(id: string, kind: PaperKind | undefined, level: 'card' | 'full'): Promise<Blob | undefined> {
  const mode = modeOf(id, kind);
  if (!mode) return Promise.resolve(undefined);
  const k = `${id}/${mode}/${level}`;
  let job = pageJobs.get(k);
  if (!job) {
    job = (async () => {
      const look = await paperLook(id, kind);
      if (!look.paper || !look.quad) return undefined;
      const said = await kept(keyOf(id, mode, level));
      if (said) return said.blob();
      const file = level === 'full' ? ((await mediaBlob(id).catch(() => undefined)) ?? (await cardBlob(id).catch(() => undefined))) : await cardBlob(id).catch(() => undefined);
      if (!file) return undefined;
      const out = await make(file, { quad: look.quad, turn: look.turn ?? 0, max: level === 'full' ? 2200 : 1080 });
      if (!out?.page) return undefined;
      keep(keyOf(id, mode, level), out.page, 'image/jpeg');
      return out.page;
    })().catch(() => undefined);
    pageJobs.set(k, job);
    // Not made (no file here now): asked again next time.
    void job.then((b) => !b && pageJobs.delete(k));
  }
  return job;
}

/** The same, as an address for a picture. */
export async function paperPage(id: string, kind: PaperKind | undefined, level: 'card' | 'full'): Promise<string | undefined> {
  const mode = modeOf(id, kind);
  if (!mode) return undefined;
  const k = `${id}/${mode}/${level}`;
  const made = pageUrls.get(k);
  if (made) return made;
  const blob = await paperPageBlob(id, kind, level);
  if (!blob) return undefined;
  const url = pageUrls.get(k) ?? URL.createObjectURL(blob);
  pageUrls.set(k, url);
  return url;
}

/** Made at once, if made before (the viewer opens on the sharpest it has). */
export const cachedPaperPage = (id: string, kind: PaperKind | undefined, level: 'card' | 'full'): string | undefined => {
  const mode = modeOf(id, kind);
  return mode ? pageUrls.get(`${id}/${mode}/${level}`) : undefined;
};
