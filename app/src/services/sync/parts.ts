import { SyncError } from './error';

/*
 * A file to the garage's server in parts (v1.19 — a video over a tunnel that takes no request over 100 MB; v1.141.1 — any file
 * the line does not take at once, the owner: «большие файлы не получается отправить по ватсапу, очень долгая загрузка и не идет»).
 * A whole file had one time limit and began again from nothing each time it ran out or the line broke: on a slow line it never
 * ended. Now a part that did not go costs that part; the next one is smaller, and begins where the server's copy ends.
 *
 * How big a part goes is learnt from the line: quick — twice as big (the garage's own computer sends as before), slow — half.
 */
const KB = 1024;
export const PART_FIRST = 2 * KB * KB;
export const PART_LEAST = 256 * KB;
export const PART_MOST = 16 * KB * KB;

let size = PART_FIRST;
/** How much the line takes at once now. */
export const partSize = (): number => size;
export function resetPartSize() {
  size = PART_FIRST;
}
/** `bytes` went in `ms`: a full part (or near it) tells of the line, a small file does not. */
export function partWent(bytes: number, ms: number) {
  if (ms > 20_000) size = Math.max(PART_LEAST, Math.min(size, bytes) / 2);
  else if (ms < 5000 && bytes >= size / 2) size = Math.min(PART_MOST, size * 2);
  size = Math.round(size);
}
/** `bytes` did not go at all: the next ones are a quarter of it. */
export function partLost(bytes: number) {
  size = Math.round(Math.max(PART_LEAST, Math.min(size, bytes / 4)));
}

/** No answer, or the road's own «not now» (a tunnel's 52x among them): the same again may go. */
export const lineFault = (e: unknown): boolean => e instanceof SyncError && (e.status === 0 || (e.status >= 502 && e.status <= 504) || (e.status >= 520 && e.status <= 530));

/** A part's answer: how much of the file the server has now (`moved` — the part was not in its place, nothing was taken); `done` — all is said. */
export interface PartAnswer<T> {
  have: number;
  moved?: boolean;
  done?: T;
}

/**
 * The file's parts one after another from `from`; `null` — all of it is there (or `done`, when the server says so of the last
 * part). `have` — told of what is there after every part. A lost part is sent again `tries` times without a step forward.
 */
export async function sendParts<T>(
  blob: Blob,
  put: (part: Blob, at: number) => Promise<PartAnswer<T>>,
  opts: { from?: number; tries: number; have?: (at: number) => void; wait?: (ms: number) => Promise<void> },
): Promise<T | null> {
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let at = opts.from ?? 0;
  let best = at;
  let bad = 0;
  let moves = 0;
  // Something was cut off: how much of it came is asked first (a part of nothing) — not found out by sending it all again.
  let ask = false;
  while (at < blob.size) {
    // (its own slice: the last one never a crumb of a few bytes on its own trip)
    const left = blob.size - at;
    const part = ask ? blob.slice(at, at) : blob.slice(at, at + (left < size * 1.25 && left <= PART_MOST * 1.25 ? left : size));
    const began = Date.now();
    let got: PartAnswer<T>;
    try {
      got = await put(part, at);
    } catch (e) {
      if (!lineFault(e)) throw e;
      if (!ask) partLost(part.size);
      ask = true;
      if (++bad > opts.tries) throw e;
      await wait(1000 * bad);
      continue;
    }
    if (!Number.isSafeInteger(got.have) || got.have < 0 || got.have > blob.size) throw new SyncError(500, 'bad part');
    if (got.done !== undefined) return got.done;
    if (ask && !got.moved && got.have === at) {
      ask = false;
      continue;
    }
    ask = false;
    if (got.moved) {
      if (++moves > 12) throw new SyncError(500, 'too many parts');
    } else {
      if (got.have <= at) throw new SyncError(500, 'bad part');
      partWent(part.size, Date.now() - began);
    }
    at = got.have;
    if (at > best) {
      best = at;
      bad = 0;
      moves = 0;
    }
    opts.have?.(at);
  }
  return null;
}
