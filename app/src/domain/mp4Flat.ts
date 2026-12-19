/*
 * A fragmented MP4 made whole (v1.93, the owner: «видеокружки из заметок заказа — устранить зависание видео после отправки, проверить
 * корректность кодирования и воспроизведения на стороне получателя»). Safari's MediaRecorder writes every video as a *fragmented* MP4
 * — the circles of 05–15/12 on the garage's server all are: `moov` with no samples and no duration, the frames in `moof` fragments
 * after it. Browsers play it; WhatsApp's players on the phones show 0:00 and stop, stutter or freeze. Here the same frames and the
 * same sound are put in a plain MP4 — `moov` first with every sample's time, size, place and key frames, then one `mdat` — no
 * re-encoding: the picture and the sound are the bytes they were. Pure: bytes in, bytes out; not fragmented (or not understood) —
 * `null`, the file goes as it is. The server does the same to a video before WhatsApp (server/whatsapp/mp4.mjs — the same steps).
 *
 * A circle's frames on a steady beat (the owner's note #83, 19/12: «при пересылке кружка на ватсап… на некоторых кадрах зависает… фпс
 * низкий»). The circles on the garage's server have their frames at the canvas's moments, not the camera's: 32 · 35 · 33 ms, but also
 * 17 then 50, and 67 (a frame of the camera's never written), up to eleven times in a clip of 8 s — `steady` puts each frame on the
 * nearest place of a steady 30 (or 25, 60…) a second, the frame's order and bytes the same, never two on one place, none moved more
 * than a place and a half from its time (the sound stays with the picture); the last keeps the clip's end. A plain MP4 can be put so
 * too (`readPlain`): a circle recorded after v1.93 is plain already.
 */

interface Box {
  type: string;
  start: number;
  /** Where its content begins. */
  body: number;
  end: number;
}

interface Sample {
  offset: number;
  size: number;
  duration: number;
  sync: boolean;
  cto: number;
}

interface Track {
  id: number;
  trak: Box;
  timescale: number;
  /** A picture's track (`hdlr` «vide»). */
  video: boolean;
  samples: Sample[];
  /** The decode time of its first sample (`tfdt`), in its own timescale. */
  start?: number;
  defaults: { duration: number; size: number; flags: number; desc: number };
}

const u32 = (b: Uint8Array, p: number) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];
const i32 = (b: Uint8Array, p: number) => u32(b, p) | 0;
const u64 = (b: Uint8Array, p: number) => u32(b, p) * 2 ** 32 + u32(b, p + 4);
const type4 = (b: Uint8Array, p: number) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);

function boxes(b: Uint8Array, start: number, end: number): Box[] {
  const out: Box[] = [];
  let p = start;
  while (p + 8 <= end) {
    let size = u32(b, p);
    let head = 8;
    if (size === 1) {
      size = u64(b, p + 8);
      head = 16;
    } else if (size === 0) size = end - p;
    if (size < head || p + size > end) break;
    out.push({ type: type4(b, p + 4), start: p, body: p + head, end: p + size });
    p += size;
  }
  return out;
}
const child = (b: Uint8Array, box: Box, type: string) => boxes(b, box.body, box.end).find((x) => x.type === type);
const path = (b: Uint8Array, box: Box | undefined, ...types: string[]) => types.reduce<Box | undefined>((x, t) => (x ? child(b, x, t) : undefined), box);

/** Is it a fragmented MP4 (a `moof` among its boxes)? */
export function isFragmentedMp4(b: Uint8Array): boolean {
  const top = boxes(b, 0, b.length);
  return top.some((x) => x.type === 'moov') && top.some((x) => x.type === 'moof');
}

class Out {
  private parts: Uint8Array[] = [];
  length = 0;
  bytes(a: Uint8Array | number[]) {
    const x = a instanceof Uint8Array ? a : Uint8Array.from(a);
    this.parts.push(x);
    this.length += x.length;
  }
  u8(v: number) {
    this.bytes([v & 255]);
  }
  u16(v: number) {
    this.bytes([(v >>> 8) & 255, v & 255]);
  }
  u32(v: number) {
    this.bytes([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
  }
  u64(v: number) {
    this.u32(Math.floor(v / 2 ** 32));
    this.u32(v >>> 0);
  }
  str(s: string) {
    this.bytes([...s].map((c) => c.charCodeAt(0)));
  }
  done(): Uint8Array {
    const all = new Uint8Array(this.length);
    let p = 0;
    for (const x of this.parts) {
      all.set(x, p);
      p += x.length;
    }
    return all;
  }
}

/** A box of `type` around `body` (written by `fill`). */
function box(type: string, fill: (o: Out) => void): Uint8Array {
  const inner = new Out();
  fill(inner);
  const o = new Out();
  o.u32(inner.length + 8);
  o.str(type);
  o.bytes(inner.done());
  return o.done();
}
const full = (type: string, version: number, flags: number, fill: (o: Out) => void) =>
  box(type, (o) => {
    o.u8(version);
    o.bytes([(flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255]);
    fill(o);
  });

/** A box copied with its duration field written anew (mvhd · tkhd · mdhd: version 0 — 32 bits, 1 — 64 bits). */
function withDuration(b: Uint8Array, x: Box, duration: number, at0: number, at1: number): Uint8Array {
  const copy = b.slice(x.start, x.end);
  const v = b[x.body];
  const p = x.body - x.start + (v ? at1 : at0);
  if (v) {
    const hi = Math.floor(duration / 2 ** 32);
    const lo = duration >>> 0;
    copy.set([(hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255], p);
  } else {
    const d = Math.min(duration, 0xffffffff) >>> 0;
    copy.set([(d >>> 24) & 255, (d >>> 16) & 255, (d >>> 8) & 255, d & 255], p);
  }
  return copy;
}

/** The fragments' samples, track by track (ISO/IEC 14496-12: tfhd, tfdt, trun). */
function readFragments(b: Uint8Array, top: Box[], tracks: Map<number, Track>): boolean {
  for (const moof of top.filter((x) => x.type === 'moof')) {
    for (const traf of boxes(b, moof.body, moof.end).filter((x) => x.type === 'traf')) {
      const tfhd = child(b, traf, 'tfhd');
      if (!tfhd) return false;
      const flags = u32(b, tfhd.body) & 0xffffff;
      const t = tracks.get(u32(b, tfhd.body + 4));
      if (!t) return false;
      let q = tfhd.body + 8;
      let base = moof.start;
      if (flags & 0x1) {
        base = u64(b, q);
        q += 8;
      }
      let desc = t.defaults.desc;
      if (flags & 0x2) {
        desc = u32(b, q);
        q += 4;
      }
      if (desc !== 1) return false;
      let dDur = t.defaults.duration;
      if (flags & 0x8) {
        dDur = u32(b, q);
        q += 4;
      }
      let dSize = t.defaults.size;
      if (flags & 0x10) {
        dSize = u32(b, q);
        q += 4;
      }
      let dFlags = t.defaults.flags;
      if (flags & 0x20) dFlags = u32(b, q);
      const tfdt = child(b, traf, 'tfdt');
      if (tfdt && t.start === undefined) t.start = b[tfdt.body] ? u64(b, tfdt.body + 4) : u32(b, tfdt.body + 4);
      let next = base;
      for (const trun of boxes(b, traf.body, traf.end).filter((x) => x.type === 'trun')) {
        const v = b[trun.body];
        const tf = u32(b, trun.body) & 0xffffff;
        const n = u32(b, trun.body + 4);
        let r = trun.body + 8;
        let at = next;
        if (tf & 0x1) {
          at = base + i32(b, r);
          r += 4;
        }
        let first: number | undefined;
        if (tf & 0x4) {
          first = u32(b, r);
          r += 4;
        }
        for (let k = 0; k < n; k++) {
          let duration = dDur;
          let size = dSize;
          let sf = k === 0 && first !== undefined ? first : dFlags;
          let cto = 0;
          if (tf & 0x100) {
            duration = u32(b, r);
            r += 4;
          }
          if (tf & 0x200) {
            size = u32(b, r);
            r += 4;
          }
          if (tf & 0x400) {
            sf = u32(b, r);
            r += 4;
          }
          if (tf & 0x800) {
            cto = v ? i32(b, r) : u32(b, r);
            r += 4;
          }
          if (r > trun.end || at + size > b.length) return false;
          t.samples.push({ offset: at, size, duration, sync: !((sf >>> 16) & 1), cto });
          at += size;
        }
        next = at;
      }
    }
  }
  return true;
}

/** A plain MP4's samples, track by track, from its own tables (stts · ctts · stss · stsz · stsc · stco/co64). */
function readPlain(b: Uint8Array, tracks: Map<number, Track>): boolean {
  for (const t of tracks.values()) {
    const stbl = path(b, t.trak, 'mdia', 'minf', 'stbl');
    if (!stbl) return false;
    const stts = child(b, stbl, 'stts');
    const stsz = child(b, stbl, 'stsz');
    const stsc = child(b, stbl, 'stsc');
    const stco = child(b, stbl, 'stco');
    const co64 = child(b, stbl, 'co64');
    if (!stts || !stsz || !stsc || !(stco || co64)) return false;
    const fixed = u32(b, stsz.body + 4);
    const count = u32(b, stsz.body + 8);
    if (!count) continue;
    // More samples than any recording has (a broken table): not read.
    if (count > 2_000_000) return false;
    if (!fixed && stsz.body + 12 + count * 4 > stsz.end) return false;
    const sizeOf = (i: number) => fixed || u32(b, stsz.body + 12 + i * 4);
    const durations: number[] = [];
    for (let i = 0, n = u32(b, stts.body + 4); i < n && durations.length < count; i++) {
      const p = stts.body + 8 + i * 8;
      if (p + 8 > stts.end) return false;
      for (let k = 0, c = u32(b, p); k < c && durations.length < count; k++) durations.push(u32(b, p + 4));
    }
    if (durations.length !== count) return false;
    const ctts = child(b, stbl, 'ctts');
    const cto: number[] = [];
    if (ctts) {
      const v = b[ctts.body];
      for (let i = 0, n = u32(b, ctts.body + 4); i < n && cto.length < count; i++) {
        const p = ctts.body + 8 + i * 8;
        if (p + 8 > ctts.end) return false;
        for (let k = 0, c = u32(b, p); k < c && cto.length < count; k++) cto.push(v ? i32(b, p + 4) : u32(b, p + 4));
      }
    }
    const stss = child(b, stbl, 'stss');
    const keys = stss ? new Set(Array.from({ length: Math.min(u32(b, stss.body + 4), (stss.end - stss.body - 8) >> 2) }, (_, i) => u32(b, stss.body + 8 + i * 4))) : null;
    const chunks = stco
      ? Array.from({ length: Math.min(u32(b, stco.body + 4), (stco.end - stco.body - 8) >> 2) }, (_, i) => u32(b, stco.body + 8 + i * 4))
      : Array.from({ length: Math.min(u32(b, co64!.body + 4), (co64!.end - co64!.body - 8) >> 3) }, (_, i) => u64(b, co64!.body + 8 + i * 8));
    const runs: { first: number; per: number }[] = [];
    for (let i = 0, n = u32(b, stsc.body + 4); i < n; i++) {
      const p = stsc.body + 8 + i * 12;
      if (p + 12 > stsc.end || u32(b, p + 8) !== 1) return false;
      runs.push({ first: u32(b, p), per: u32(b, p + 4) });
    }
    let s = 0;
    for (let c = 0, r = 0; c < chunks.length && s < count; c++) {
      while (r + 1 < runs.length && runs[r + 1].first <= c + 1) r++;
      let at = chunks[c];
      for (let k = 0; k < (runs[r]?.per ?? 0) && s < count; k++, s++) {
        const size = sizeOf(s);
        if (at + size > b.length) return false;
        t.samples.push({ offset: at, size, duration: durations[s], sync: keys ? keys.has(s + 1) : true, cto: cto[s] ?? 0 });
        at += size;
      }
    }
    if (s !== count) return false;
  }
  return true;
}

/** The beats a camera films at (frames a second). */
const BEATS = [15, 24, 25, 30, 50, 60];

/**
 * A video's frame times on a steady beat (#83): `durations` of its frames in `timescale` → the same count of durations, each frame on
 * the nearest place of a camera's beat (`BEATS` — the one nearest the frames' usual length: 32 · 35 · 33 ms — 30 a second), never two
 * on one place, the last to the clip's end. Too few frames, a usual length near no beat (8 %), or a frame that would move more than a
 * place and a half from its time — the durations as they were.
 */
export function steadyDurations(durations: readonly number[], timescale: number): number[] {
  const n = durations.length;
  if (n < 3 || !(timescale > 0) || durations.some((d) => !(d >= 0))) return [...durations];
  // The usual length — the frames near the middle one (32 and 35 ms in turn are 30 a second; a frame missed or doubled is not usual).
  const middle = [...durations].sort((a, z) => a - z)[n >> 1];
  const usual = durations.filter((d) => d > middle * 0.6 && d < middle * 1.4);
  if (!(middle > 0) || !usual.length) return [...durations];
  const rate = timescale / (usual.reduce((s, d) => s + d, 0) / usual.length);
  const fps = BEATS.reduce((a, z) => (Math.abs(z - rate) < Math.abs(a - rate) ? z : a));
  if (Math.abs(rate - fps) > fps * 0.08) return [...durations];
  const step = timescale / fps;
  const end = durations.reduce((s, d) => s + d, 0);
  const at: number[] = [];
  let t = 0;
  let last = -1;
  for (const d of durations) {
    const place = Math.max(Math.round(t / step), last + 1);
    // A frame pushed more than a place and a half from its time (more frames than the beat has places) — the picture would leave the sound.
    if (Math.abs(place * step - t) > step * 1.5) return [...durations];
    at.push(Math.round(place * step));
    last = place;
    t += d;
  }
  return at.map((x, i) => (i < n - 1 ? at[i + 1] - x : Math.max(end - x, Math.round(step))));
}

/**
 * The same video as a plain MP4: `ftyp`, `moov` (every track's samples: stts · ctts · stss · stsc · stsz · stco), one `mdat` with the
 * samples track after track. `null` — not a fragmented MP4, or one these steps do not read (more than one sample description, a
 * fragment of an unknown track): it goes as it is. `steady` (#83, a circle): its picture's frames on a steady beat — a plain MP4 too;
 * a plain one whose frames are on the beat already — `null`.
 */
export function flatMp4(b: Uint8Array, { steady = false }: { steady?: boolean } = {}): Uint8Array | null {
  const top = boxes(b, 0, b.length);
  const moov = top.find((x) => x.type === 'moov');
  const fragmented = top.some((x) => x.type === 'moof');
  if (!moov || !(fragmented || steady)) return null;
  const mvhd = child(b, moov, 'mvhd');
  if (!mvhd) return null;
  const movieScale = u32(b, mvhd.body + (b[mvhd.body] ? 20 : 12));
  const trex = new Map<number, Track['defaults']>();
  const mvex = child(b, moov, 'mvex');
  for (const x of mvex ? boxes(b, mvex.body, mvex.end).filter((y) => y.type === 'trex') : []) trex.set(u32(b, x.body + 4), { desc: u32(b, x.body + 8), duration: u32(b, x.body + 12), size: u32(b, x.body + 16), flags: u32(b, x.body + 20) });
  const tracks = new Map<number, Track>();
  for (const trak of boxes(b, moov.body, moov.end).filter((x) => x.type === 'trak')) {
    const tkhd = child(b, trak, 'tkhd');
    const mdhd = path(b, trak, 'mdia', 'mdhd');
    if (!tkhd || !mdhd) return null;
    const id = u32(b, tkhd.body + (b[tkhd.body] ? 20 : 12));
    const timescale = u32(b, mdhd.body + (b[mdhd.body] ? 20 : 12));
    const hdlr = path(b, trak, 'mdia', 'hdlr');
    const video = !!hdlr && hdlr.body + 12 <= hdlr.end && type4(b, hdlr.body + 8) === 'vide';
    tracks.set(id, { id, trak, timescale, video, samples: [], defaults: trex.get(id) ?? { desc: 1, duration: 0, size: 0, flags: 0 } });
  }
  if (!tracks.size || !(fragmented ? readFragments(b, top, tracks) : readPlain(b, tracks))) return null;
  const list = [...tracks.values()].filter((t) => t.samples.length);
  if (!list.length) return null;
  let moved = false;
  if (steady) {
    // Frames shown in another order than they are decoded (ctts) are not put on a beat here: their times are not one line.
    for (const t of list.filter((x) => x.video && x.samples.every((s) => s.cto === 0))) {
      const beat = steadyDurations(
        t.samples.map((s) => s.duration),
        t.timescale,
      );
      t.samples.forEach((s, i) => {
        if (s.duration !== beat[i]) moved = true;
        s.duration = beat[i];
      });
    }
  }
  if (!fragmented && !moved) return null;

  const ftyp = box('ftyp', (o) => {
    o.str('isom');
    o.u32(0x200);
    o.str('isomiso2avc1mp41');
  });
  const durationOf = (t: Track) => t.samples.reduce((s, x) => s + x.duration, 0);
  const movieDur = Math.max(...list.map((t) => Math.round((durationOf(t) * movieScale) / t.timescale)));
  // The samples' bytes go track after track; each track one chunk (its place written once the moov's size is known).
  const sizeOf = (t: Track) => t.samples.reduce((s, x) => s + x.size, 0);
  const build = (chunkAt: number[]) => {
    const traks = list.map((t, k) => {
      const tkhd = child(b, t.trak, 'tkhd')!;
      const mdia = child(b, t.trak, 'mdia')!;
      const mdhd = child(b, mdia, 'mdhd')!;
      const hdlr = child(b, mdia, 'hdlr');
      const minf = child(b, mdia, 'minf')!;
      const stbl = child(b, minf, 'stbl')!;
      const stsd = child(b, stbl, 'stsd')!;
      const dur = durationOf(t);
      // stts: runs of the same duration
      const runs: [number, number][] = [];
      for (const s of t.samples) {
        const last = runs[runs.length - 1];
        if (last && last[1] === s.duration) last[0]++;
        else runs.push([1, s.duration]);
      }
      const stts = full('stts', 0, 0, (o) => {
        o.u32(runs.length);
        for (const [n, d] of runs) {
          o.u32(n);
          o.u32(d);
        }
      });
      const anyCto = t.samples.some((s) => s.cto !== 0);
      const ctts = anyCto
        ? full('ctts', t.samples.some((s) => s.cto < 0) ? 1 : 0, 0, (o) => {
            const cr: [number, number][] = [];
            for (const s of t.samples) {
              const last = cr[cr.length - 1];
              if (last && last[1] === s.cto) last[0]++;
              else cr.push([1, s.cto]);
            }
            o.u32(cr.length);
            for (const [n, c] of cr) {
              o.u32(n);
              o.u32(c >>> 0);
            }
          })
        : undefined;
      const keys = t.samples.map((s, i) => (s.sync ? i + 1 : 0)).filter((i) => i > 0);
      const stss =
        keys.length < t.samples.length
          ? full('stss', 0, 0, (o) => {
              o.u32(keys.length);
              keys.forEach((i) => o.u32(i));
            })
          : undefined;
      const stsc = full('stsc', 0, 0, (o) => {
        o.u32(1);
        o.u32(1);
        o.u32(t.samples.length);
        o.u32(1);
      });
      const stsz = full('stsz', 0, 0, (o) => {
        o.u32(0);
        o.u32(t.samples.length);
        t.samples.forEach((s) => o.u32(s.size));
      });
      const stco = full('stco', 0, 0, (o) => {
        o.u32(1);
        o.u32(chunkAt[k]);
      });
      const stblNew = box('stbl', (o) => {
        o.bytes(b.slice(stsd.start, stsd.end));
        o.bytes(stts);
        if (ctts) o.bytes(ctts);
        if (stss) o.bytes(stss);
        o.bytes(stsc);
        o.bytes(stsz);
        o.bytes(stco);
      });
      const minfNew = box('minf', (o) => {
        for (const x of boxes(b, minf.body, minf.end)) if (x.type !== 'stbl') o.bytes(b.slice(x.start, x.end));
        o.bytes(stblNew);
      });
      const mdiaNew = box('mdia', (o) => {
        o.bytes(withDuration(b, mdhd, dur, 16, 24));
        if (hdlr) o.bytes(b.slice(hdlr.start, hdlr.end));
        o.bytes(minfNew);
      });
      return box('trak', (o) => {
        o.bytes(withDuration(b, tkhd, Math.round((dur * movieScale) / t.timescale), 20, 28));
        // An edit list of a fragmented file (0 long — «to the end») would say «nothing» in a plain one: none, the track from its start.
        o.bytes(mdiaNew);
      });
    });
    return box('moov', (o) => {
      o.bytes(withDuration(b, mvhd, movieDur, 16, 24));
      traks.forEach((x) => o.bytes(x));
    });
  };
  // The moov's size does not depend on the chunks' places (stco — 32 bits each): made once to measure, then with them.
  const moovSize = build(list.map(() => 0)).length;
  const dataSize = list.reduce((s, t) => s + sizeOf(t), 0);
  const big = dataSize + 8 > 0xffffffff;
  const mdatHead = big ? 16 : 8;
  let at = ftyp.length + moovSize + mdatHead;
  const chunkAt = list.map((t) => {
    const here = at;
    at += sizeOf(t);
    return here;
  });
  if (at > 0xffffffff) return null;
  const moovNew = build(chunkAt);
  const o = new Out();
  o.bytes(ftyp);
  o.bytes(moovNew);
  if (big) {
    o.u32(1);
    o.str('mdat');
    o.u64(dataSize + 16);
  } else {
    o.u32(dataSize + 8);
    o.str('mdat');
  }
  for (const t of list) for (const s of t.samples) o.bytes(b.subarray(s.offset, s.offset + s.size));
  return o.done();
}

/** A recorded video made whole when it is a fragmented MP4 (Safari's); anything else — as it is. `steady` — a circle (#83). */
export async function wholeVideo(blob: Blob, { steady = false }: { steady?: boolean } = {}): Promise<Blob> {
  if (!/mp4|quicktime/.test(blob.type) || blob.size > 400 * 1024 * 1024) return blob;
  try {
    const flat = flatMp4(new Uint8Array(await blob.arrayBuffer()), { steady });
    return flat ? new Blob([flat as Uint8Array<ArrayBuffer>], { type: blob.type.split(';')[0] || 'video/mp4' }) : blob;
  } catch {
    return blob;
  }
}
