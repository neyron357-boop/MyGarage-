import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { flatMp4, flatVideo, isFragmentedMp4 } from '../whatsapp/mp4.mjs';

// A made-up fragmented MP4 the way Safari's MediaRecorder writes one (the app's src/domain/mp4Flat.test.ts makes the same).
const be32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const str = (s) => [...s].map((c) => c.charCodeAt(0));
const box = (type, ...body) => {
  const inner = body.flat();
  return [...be32(inner.length + 8), ...str(type), ...inner];
};
const full = (type, version, flags, ...body) => box(type, [version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255], ...body);
const zeros = (n) => new Array(n).fill(0);

function fragmented(frames, perFragment) {
  const mvhd = full('mvhd', 0, 0, zeros(8), be32(1000), be32(0), zeros(80));
  const tkhd = full('tkhd', 0, 3, zeros(8), be32(1), zeros(4), be32(0), zeros(60));
  const mdhd = full('mdhd', 0, 0, zeros(8), be32(90000), be32(0), zeros(4));
  const hdlr = full('hdlr', 0, 0, zeros(4), str('vide'), zeros(12), [0]);
  const stsd = full('stsd', 0, 0, be32(1), box('avc1', zeros(78)));
  const empty = (t) => full(t, 0, 0, be32(0));
  const stbl = box('stbl', stsd, empty('stts'), empty('stsc'), full('stsz', 0, 0, be32(0), be32(0)), empty('stco'));
  const trak = box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', full('vmhd', 0, 1, zeros(8)), stbl)));
  const mvex = box('mvex', full('trex', 0, 0, be32(1), be32(1), be32(3000), be32(0), be32(0x10000)));
  const out = [...box('ftyp', str('iso5'), be32(1), str('isomiso5hlsf')), ...box('moov', mvhd, trak, mvex)];
  for (let i = 0, n = 1; i < frames.length; i += perFragment, n++) {
    const part = frames.slice(i, i + perFragment);
    const moofOf = (offset) =>
      box('moof', full('mfhd', 0, 0, be32(n)), box('traf', full('tfhd', 0, 0x20000, be32(1)), full('tfdt', 1, 0, zeros(4), be32(i * 3000)), full('trun', 0, 0x1 | 0x4 | 0x200, be32(part.length), be32(offset), be32(i === 0 ? 0x2000000 : 0x10000), ...part.map((f) => be32(f.length)))));
    out.push(...moofOf(moofOf(0).length + 8), ...box('mdat', part.flat()));
  }
  return Buffer.from(out);
}

test('v1.93 — a fragmented MP4 goes to WhatsApp as a plain one with the same frames', () => {
  const frames = [[1, 1, 1], [2, 2], [3, 3, 3, 3], [4]];
  const frag = fragmented(frames, 2);
  assert.equal(isFragmentedMp4(frag), true);
  const flat = flatVideo(frag);
  assert.ok(Buffer.isBuffer(flat));
  assert.notEqual(flat, frag);
  assert.equal(isFragmentedMp4(flat), false);
  assert.equal(flat.toString('latin1', 4, 8), 'ftyp');
  const moovAt = flat.readUInt32BE(0);
  assert.equal(flat.toString('latin1', moovAt + 4, moovAt + 8), 'moov');
  const mdatAt = moovAt + flat.readUInt32BE(moovAt);
  assert.equal(flat.toString('latin1', mdatAt + 4, mdatAt + 8), 'mdat');
  assert.deepEqual([...flat.subarray(mdatAt + 8)], frames.flat());
  // What is not fragmented — the very same bytes.
  assert.equal(flatVideo(flat), flat);
  const text = Buffer.from('not a video');
  assert.equal(flatVideo(text), text);
  assert.equal(flatMp4(new Uint8Array(0)), null);
});

test('v1.93 — the bridge flattens a video before WhatsApp', () => {
  const src = fs.readFileSync(new URL('../whatsapp/bridge.mjs', import.meta.url), 'utf8');
  const send = src.slice(src.indexOf('async function sendFileNow'), src.indexOf('new MessageMedia(mime', src.indexOf('async function sendFileNow')));
  assert.match(send, /flatVideo\(bytes\)/);
});
