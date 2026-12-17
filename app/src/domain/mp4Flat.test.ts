import { describe, expect, it } from 'vitest';
import { flatMp4, isFragmentedMp4 } from './mp4Flat';

// A made-up fragmented MP4 the way Safari's MediaRecorder writes one: moov with empty sample tables and mvex/trex, then moof + mdat
// pairs (tfhd default-base-is-moof, tfdt, trun with a data offset, the first sample's flags and every sample's size).
const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const str = (s: string) => [...s].map((c) => c.charCodeAt(0));
const box = (type: string, ...body: number[][]) => {
  const inner = body.flat();
  return [...be32(inner.length + 8), ...str(type), ...inner];
};
const full = (type: string, version: number, flags: number, ...body: number[][]) => box(type, [version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255], ...body);
const zeros = (n: number) => new Array<number>(n).fill(0);

function fragmented(frames: number[][], perFragment: number): Uint8Array {
  const mvhd = full('mvhd', 0, 0, zeros(8), be32(1000), be32(0), zeros(80));
  const tkhd = full('tkhd', 0, 3, zeros(8), be32(1), zeros(4), be32(0), zeros(60));
  const mdhd = full('mdhd', 0, 0, zeros(8), be32(90000), be32(0), zeros(4));
  const hdlr = full('hdlr', 0, 0, zeros(4), str('vide'), zeros(12), [0]);
  const stsd = full('stsd', 0, 0, be32(1), box('avc1', zeros(78)));
  const empty = (t: string) => full(t, 0, 0, be32(0));
  const stbl = box('stbl', stsd, empty('stts'), empty('stsc'), full('stsz', 0, 0, be32(0), be32(0)), empty('stco'));
  const minf = box('minf', full('vmhd', 0, 1, zeros(8)), stbl);
  const trak = box('trak', tkhd, box('mdia', mdhd, hdlr, minf));
  const mvex = box('mvex', full('trex', 0, 0, be32(1), be32(1), be32(3000), be32(0), be32(0x10000)));
  const out: number[] = [...box('ftyp', str('iso5'), be32(1), str('isomiso5hlsf')), ...box('moov', mvhd, trak, mvex)];
  for (let i = 0, n = 1; i < frames.length; i += perFragment, n++) {
    const part = frames.slice(i, i + perFragment);
    const trunOf = (offset: number) => full('trun', 0, 0x1 | 0x4 | 0x200, be32(part.length), be32(offset), be32(i === 0 ? 0x2000000 : 0x10000), ...part.map((f) => be32(f.length)));
    const moofOf = (offset: number) => box('moof', full('mfhd', 0, 0, be32(n)), box('traf', full('tfhd', 0, 0x20000, be32(1)), full('tfdt', 1, 0, zeros(4), be32(i * 3000)), trunOf(offset)));
    const size = moofOf(0).length;
    out.push(...moofOf(size + 8), ...box('mdat', part.flat()));
  }
  return Uint8Array.from(out);
}

const u32 = (b: Uint8Array, p: number) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];
const top = (b: Uint8Array) => {
  const list: { type: string; at: number; size: number }[] = [];
  for (let p = 0; p + 8 <= b.length; ) {
    const size = u32(b, p);
    list.push({ type: String.fromCharCode(...b.subarray(p + 4, p + 8)), at: p, size });
    p += size;
  }
  return list;
};
const find = (b: Uint8Array, type: string) => {
  const at = Buffer.from(b).indexOf(type);
  return at - 4;
};

describe('flatMp4 (v1.93: circles WhatsApp phones play)', () => {
  const frames = [
    [1, 1, 1, 1, 1],
    [2, 2, 2],
    [3, 3, 3, 3],
    [4, 4],
    [5, 5, 5, 5, 5, 5],
  ];
  const frag = fragmented(frames, 2);

  it('reads the fragments and writes one plain MP4 — moov first, every sample in it, the same bytes in one mdat', () => {
    expect(isFragmentedMp4(frag)).toBe(true);
    const flat = flatMp4(frag)!;
    expect(flat).not.toBeNull();
    expect(isFragmentedMp4(flat)).toBe(false);
    expect(top(flat).map((x) => x.type)).toEqual(['ftyp', 'moov', 'mdat']);
    // stts: 5 samples of 3000 (90 kHz → 1/30 s)
    const stts = find(flat, 'stts');
    expect([u32(flat, stts + 12), u32(flat, stts + 16), u32(flat, stts + 20)]).toEqual([1, 5, 3000]);
    // stsz: each frame's size
    const stsz = find(flat, 'stsz');
    expect(u32(flat, stsz + 16)).toBe(5);
    expect(frames.map((_, i) => u32(flat, stsz + 20 + i * 4))).toEqual(frames.map((f) => f.length));
    // stss: only the first one is a key frame
    const stss = find(flat, 'stss');
    expect([u32(flat, stss + 12), u32(flat, stss + 16)]).toEqual([1, 1]);
    // stco: the chunk starts right after the mdat's head, and there are the frames one after another
    const stco = find(flat, 'stco');
    const chunk = u32(flat, stco + 16);
    const mdat = top(flat).find((x) => x.type === 'mdat')!;
    expect(chunk).toBe(mdat.at + 8);
    expect([...flat.subarray(chunk, chunk + frames.flat().length)]).toEqual(frames.flat());
    // durations: mdhd 15000 at 90 kHz, mvhd and tkhd 167 ms (1000 per s)
    const mdhd = find(flat, 'mdhd');
    expect(u32(flat, mdhd + 24)).toBe(15000);
    const mvhd = find(flat, 'mvhd');
    expect(u32(flat, mvhd + 24)).toBe(167);
    const tkhd = find(flat, 'tkhd');
    expect(u32(flat, tkhd + 28)).toBe(167);
    // no fragment boxes and no mvex left
    for (const t of ['moof', 'mvex', 'trex']) expect(Buffer.from(flat).indexOf(t)).toBe(-1);
  });

  it('leaves alone what is not fragmented', () => {
    const flat = flatMp4(frag)!;
    expect(flatMp4(flat)).toBeNull();
    expect(flatMp4(Uint8Array.from([0, 0, 0, 8, ...str('free')]))).toBeNull();
    expect(flatMp4(new Uint8Array(0))).toBeNull();
  });

  it('a fragment of a track the moov does not know — not understood, the file goes as it is', () => {
    const odd = frag.slice();
    const tfhd = find(odd, 'tfhd');
    odd.set(be32(7), tfhd + 12);
    expect(flatMp4(odd)).toBeNull();
  });
});
