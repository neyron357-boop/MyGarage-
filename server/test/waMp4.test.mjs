import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { flatMp4, flatVideo, isFragmentedMp4, steadyDurations } from '../whatsapp/mp4.mjs';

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
  assert.match(send, /flatVideo\(bytes, \{ steady: round \}\)/);
});

// #83: a circle — its frames on a steady beat (the same rule as the app's src/domain/mp4Flat.ts, a copy of it).
function timed(durations) {
  const mvhd = full('mvhd', 0, 0, zeros(8), be32(1000), be32(0), zeros(80));
  const tkhd = full('tkhd', 0, 3, zeros(8), be32(1), zeros(4), be32(0), zeros(60));
  const mdhd = full('mdhd', 0, 0, zeros(8), be32(600), be32(0), zeros(4));
  const hdlr = full('hdlr', 0, 0, zeros(4), str('vide'), zeros(12), [0]);
  const stsd = full('stsd', 0, 0, be32(1), box('avc1', zeros(78)));
  const empty = (t) => full(t, 0, 0, be32(0));
  const stbl = box('stbl', stsd, empty('stts'), empty('stsc'), full('stsz', 0, 0, be32(0), be32(0)), empty('stco'));
  const trak = box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', full('vmhd', 0, 1, zeros(8)), stbl)));
  const mvex = box('mvex', full('trex', 0, 0, be32(1), be32(1), be32(20), be32(0), be32(0x10000)));
  const frames = durations.map((_, i) => [i & 255, 7]);
  const trunOf = (offset) => full('trun', 0, 0x1 | 0x4 | 0x100 | 0x200, be32(frames.length), be32(offset), be32(0x2000000), ...frames.map((f, i) => [...be32(durations[i]), ...be32(f.length)]));
  const moofOf = (offset) => box('moof', full('mfhd', 0, 0, be32(1)), box('traf', full('tfhd', 0, 0x20000, be32(1)), full('tfdt', 1, 0, zeros(8)), trunOf(offset)));
  return Buffer.from([...box('ftyp', str('iso5'), be32(1), str('isomiso5hlsf')), ...box('moov', mvhd, trak, mvex), ...moofOf(moofOf(0).length + 8), ...box('mdat', frames.flat())]);
}
const sttsOf = (b) => {
  const at = b.indexOf('stts') - 4;
  const out = [];
  for (let i = 0, n = b.readUInt32BE(at + 12); i < n; i++) out.push(...new Array(b.readUInt32BE(at + 16 + i * 8)).fill(b.readUInt32BE(at + 20 + i * 8)));
  return out;
};

test('#83 — a circle goes with its frames on a steady beat of 30 a second; any other video — its own times', () => {
  // 32 · 35 · 33 ms in turn, 17 then 50, a frame lost (40), as the server's circles were recorded
  const jitter = [21, 19, 21, 20, 19, 21, 10, 30, 21, 19, 40, 20, 21, 19, 20];
  const frag = timed(jitter);
  assert.deepEqual(sttsOf(flatVideo(frag)), jitter);
  const round = flatVideo(frag, { steady: true });
  assert.deepEqual(sttsOf(round), [20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 40, 20, 20, 20, 21]);
  // a plain circle kept before (flattened, still uneven) — on the beat too; one already on it — the very same bytes
  const plain = flatVideo(frag);
  assert.deepEqual(sttsOf(flatVideo(plain, { steady: true })), sttsOf(round));
  assert.equal(flatVideo(round, { steady: true }), round);
  assert.deepEqual(steadyDurations([20, 20, 60, 20, 3000], 600), [20, 20, 60, 20, 3000]);
});

test('#83 — a circle goes as WhatsApp’s round video message, and as an ordinary video when that is refused', () => {
  const src = fs.readFileSync(new URL('../whatsapp/bridge.mjs', import.meta.url), 'utf8');
  const send = src.slice(src.indexOf('async function sendFileNow'), src.indexOf('/* ---------- The door ---------- */'));
  // only a circle without a caption, not as a document
  assert.match(send, /const round = url\.searchParams\.get\('round'\) === '1' && url\.searchParams\.get\('doc'\) !== '1' && !caption;/);
  // 20/12: the file itself prepared as a circle (round.mjs) — «ptv» told to the message alone went out a plain video
  assert.match(send, /c\.pupPage\.evaluate\(PAGE_ROUND, name\)/);
  assert.match(send, /new MessageMedia\('video\/mp4', media\.data, name, media\.filesize\)/);
  // (№140: with the mark «Forwarded» of a circle passed on; the kind is said last — nothing takes its place)
  assert.match(send, /extra: \{ \.\.\.extra, type: 'ptv' \}/);
  assert.match(send, /PAGE_ROUND_DONE/);
  // a circle forwarded anew is a circle again
  assert.match(src, /m\.type === 'ptv' && .*sendRound\(c, to, media, null, extra\)/);
  assert.match(send, /waitUntilMsgSent: true/);
  // refused — an ordinary video, counted as a send of its own; no answer in time — an error, never a second copy
  assert.match(send, /if \(tried\) allow\(\);/);
  assert.match(send, /no answer in/);
});
