import { makeCleaner } from './clean';
import { insightsOf } from './insights';
import { ABOUT, DIAG_FORMAT, DIAG_V, type DiagEvent, type DiagFile, type KeptRec } from './schema';
import { readRunning, type Head } from './store';

/*
 * The finished file (v1.42), made off the page (build.worker.ts; where a worker cannot be made — on it, step by step): the
 * pieces on the device become one list of events, what it means is read from it (insights.ts), every value goes through
 * the privacy check (clean.ts) event by event, and the JSON — one event per line — is packed into a ZIP as it is written
 * (deflate, the browser's own CompressionStream; stored where there is none). A whole day is ~10 MB of JSON, ~1.5 MB of ZIP.
 */

export interface BuildInput {
  state: DiagFile['state'];
  /** How it ended; null — the last event's moment, `interrupted`. */
  stop: DiagFile['stop'];
  /** The garage's table names and the app's own classes (the only such words a file may hold). */
  tables: string[];
  classes: string[];
  /** Given (tests, a recording of v1.41): the head and events; otherwise read from the device. */
  head?: Head;
  events?: DiagEvent[];
}

const p2 = (n: number) => String(n).padStart(2, '0');

/** The file's name: the time of the recording only (`mygarage-diag-20261203-0812.json` / `.zip`). */
export function fileStem(startedAt: string): string {
  const d = new Date(startedAt);
  const stamp = Number.isNaN(d.getTime()) ? 'recording' : `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
  return `mygarage-diag-${stamp}`;
}

/* ---------------- CRC-32 and a ZIP of one file ---------------- */

let CRC: Uint32Array | undefined;
export function crc32(data: Uint8Array, crc = 0): number {
  if (!CRC) {
    CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC[n] = c >>> 0;
    }
  }
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d: Date): { time: number; date: number } {
  if (Number.isNaN(d.getTime())) return { time: 0, date: (46 << 9) | (1 << 5) | 1 };
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

/** The ZIP around one file's data already packed (method 8 — deflate, 0 — stored). */
function zipAround(name: string, method: 0 | 8, crc: number, rawSize: number, data: Blob, when: Date): Blob {
  const nm = new TextEncoder().encode(name);
  const { time, date } = dosTime(when);
  const head = new DataView(new ArrayBuffer(30));
  head.setUint32(0, 0x04034b50, true);
  head.setUint16(4, 20, true);
  head.setUint16(6, 0x0800, true);
  head.setUint16(8, method, true);
  head.setUint16(10, time, true);
  head.setUint16(12, date, true);
  head.setUint32(14, crc, true);
  head.setUint32(18, data.size, true);
  head.setUint32(22, rawSize, true);
  head.setUint16(26, nm.length, true);
  const dir = new DataView(new ArrayBuffer(46));
  dir.setUint32(0, 0x02014b50, true);
  dir.setUint16(4, 20, true);
  dir.setUint16(6, 20, true);
  dir.setUint16(8, 0x0800, true);
  dir.setUint16(10, method, true);
  dir.setUint16(12, time, true);
  dir.setUint16(14, date, true);
  dir.setUint32(16, crc, true);
  dir.setUint32(20, data.size, true);
  dir.setUint32(24, rawSize, true);
  dir.setUint16(28, nm.length, true);
  dir.setUint32(42, 0, true);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, 1, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, 46 + nm.length, true);
  end.setUint32(16, 30 + nm.length + data.size, true);
  return new Blob([head.buffer, nm, data, dir.buffer, nm, end.buffer], { type: 'application/zip' });
}

/** Packs text as it comes: `add` each part, `end` — the ZIP. Deflated where the browser can, stored otherwise. */
export function zipWriter(name: string, when: Date): { add: (text: string) => Promise<void>; end: () => Promise<{ blob: Blob; rawSize: number }> } {
  const enc = new TextEncoder();
  let crc = 0;
  let rawSize = 0;
  let cs: CompressionStream | null = null;
  try {
    cs = typeof CompressionStream === 'function' ? new CompressionStream('deflate-raw' as CompressionFormat) : null;
  } catch {
    cs = null;
  }
  const stored: Uint8Array[] = [];
  const writer = cs?.writable.getWriter() ?? null;
  const packed = cs ? new Response(cs.readable).blob() : null;
  return {
    add: async (text: string) => {
      const bytes = enc.encode(text);
      crc = crc32(bytes, crc);
      rawSize += bytes.length;
      if (writer) await writer.write(bytes);
      else stored.push(bytes);
    },
    end: async () => {
      if (writer && packed) {
        await writer.close();
        return { blob: zipAround(name, 8, crc, rawSize, await packed, when), rawSize };
      }
      return { blob: zipAround(name, 0, crc, rawSize, new Blob(stored as BlobPart[]), when), rawSize };
    },
  };
}

/* ---------------- the file ---------------- */

const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));

/** The running recording on the device made into its finished file (null — nothing was there). */
export async function buildKept(input: BuildInput): Promise<KeptRec | null> {
  const running = input.head && input.events ? { head: input.head, events: input.events } : await readRunning();
  if (!running) return null;
  const { head } = running;
  let events = running.events;
  // In the order they happened (they are pieces in order; a tail put back after a restart is sorted in).
  for (let i = 1; i < events.length; i++)
    if (events[i].t < events[i - 1].t) {
      events = events.map((e, k) => [e, k] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map((x) => x[0]);
      break;
    }
  const lastT = events[events.length - 1]?.t ?? 0;
  const stop = input.stop ?? { reason: 'interrupted' as const, t: lastT };
  const counts: Record<string, number> = {};
  let segs = 1;
  for (const ev of events) {
    counts[ev.e] = (counts[ev.e] ?? 0) + 1;
    if (ev.e === 'rec.resume') segs++;
  }
  await yieldNow();
  const insights = insightsOf(events, head.env);
  await yieldNow();
  const clean = makeCleaner(new Set(input.tables), new Set(input.classes));
  const top = clean.value({
    build: head.build,
    env: head.env,
    limits: head.limits,
    state: input.state,
    stop,
    counts,
    insights,
  }) as Pick<KeptRec, 'build' | 'env' | 'limits' | 'state' | 'stop' | 'counts' | 'insights'>;
  const stem = fileStem(head.env.startedAt);
  const zip = zipWriter(`${stem}.json`, new Date(head.env.startedAt));
  // The head as an indented block, then one event per line — readable as text, valid as JSON; `dropped` (the privacy
  // check's count) at the end, once every event is through it.
  const text = JSON.stringify({ format: DIAG_FORMAT, v: head.v === 1 || head.v === 2 ? head.v : DIAG_V, about: ABOUT, ...top }, null, 2);
  await zip.add(`${text.slice(0, -2)},\n  "events": [\n`);
  const STEP = 2000;
  for (let i = 0; i < events.length; i += STEP) {
    const lines: string[] = [];
    for (let k = i; k < Math.min(events.length, i + STEP); k++) lines.push('    ' + JSON.stringify(clean.value(events[k])));
    await zip.add(lines.join(',\n') + (i + STEP < events.length ? ',\n' : '\n'));
  }
  const dropped = clean.dropped();
  await zip.add(`  ],\n  "dropped": ${dropped}\n}\n`);
  const { blob, rawSize } = await zip.end();
  return {
    id: head.env.startedAt,
    build: top.build,
    env: top.env,
    limits: top.limits,
    state: input.state,
    stop,
    counts,
    insights: top.insights,
    n: events.length,
    ms: lastT,
    segs,
    dropped,
    blob,
    size: blob.size,
    rawSize,
  };
}
