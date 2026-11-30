import assert from 'node:assert/strict';
import { test } from 'node:test';
import { oggCrc, oggOpus, opusSamples, pageOpusCall, PRE_SKIP, shapeVoice } from '../whatsapp/voice.mjs';

// A 20 ms CELT frame (config 31, one frame) — what Chrome's encoder gives by default.
const frame = (n = 40) => Buffer.from([0xf8, ...Array.from({ length: n }, (_, i) => i % 251)]);

/** The pages of an Ogg file: their flags, positions, sequence numbers, checksums as written and as they should be. */
function pagesOf(buf) {
  const out = [];
  let at = 0;
  while (at < buf.length) {
    assert.equal(buf.toString('latin1', at, at + 4), 'OggS');
    const segs = buf[at + 26];
    const lacing = [...buf.subarray(at + 27, at + 27 + segs)];
    const size = 27 + segs + lacing.reduce((a, b) => a + b, 0);
    const pageBuf = Buffer.from(buf.subarray(at, at + size));
    const crc = pageBuf.readUInt32LE(22);
    pageBuf.writeUInt32LE(0, 22);
    out.push({ flags: buf[at + 5], granule: Number(buf.readBigInt64LE(at + 6)), seq: buf.readUInt32LE(at + 18), crc, ok: oggCrc(pageBuf) === crc, body: buf.subarray(at + 27 + segs, at + size) });
    at += size;
  }
  return out;
}

test('an Opus packet says how long it is by its first byte', () => {
  assert.equal(opusSamples(frame()), 960); // CELT 20 ms
  assert.equal(opusSamples(Buffer.from([8 << 3])), 480); // SILK config 8: 10 ms
  assert.equal(opusSamples(Buffer.from([(1 << 3) | 1])), 1920); // SILK 20 ms, two frames
  assert.equal(opusSamples(Buffer.from([(31 << 3) | 3, 3])), 2880); // CELT 20 ms, three frames
  assert.equal(opusSamples(Buffer.alloc(0)), 0);
});

test('a recording as Ogg Opus: its head, its tags, the sound — each page checked, the end where the voice ends', () => {
  const packets = Array.from({ length: 120 }, () => frame());
  const samples = 120 * 960 - 500;
  const pages = pagesOf(oggOpus(packets, { samples }));
  assert.equal(pages.length, 2 + 3); // head, tags, 50 + 50 + 20 packets
  assert.ok(pages.every((p) => p.ok));
  assert.deepEqual(pages.map((p) => p.seq), [0, 1, 2, 3, 4]);
  assert.equal(pages[0].flags, 2);
  assert.equal(pages[0].body.toString('latin1', 0, 8), 'OpusHead');
  assert.equal(pages[0].body[9], 1); // one channel
  assert.equal(pages[0].body.readUInt16LE(10), PRE_SKIP);
  assert.equal(pages[1].body.toString('latin1', 0, 8), 'OpusTags');
  assert.deepEqual(pages.slice(2).map((p) => p.granule), [50 * 960, 100 * 960, PRE_SKIP + samples]);
  assert.equal(pages[4].flags, 4);
});

test('a packet longer than 255 bytes is laced over segments; nothing to send — no file', () => {
  const big = frame(700);
  const pages = pagesOf(oggOpus([big, frame()], { samples: 1920 }));
  assert.equal(pages[2].body.length, big.length + frame().length);
  assert.ok(pages.every((p) => p.ok));
  assert.throws(() => oggOpus([]), /no sound/);
});

// v1.19: the owner's voice notes reached the other side at −56…−60 dB — nobody heard them.
const rms = (x) => 20 * Math.log10(Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length) || 1e-12);
const peakOf = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const tone = (amp, secs = 1, hz = 300, rate = 48000) => Float32Array.from({ length: secs * rate }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));

test('a quiet recording with a silent second channel comes out as loud as WhatsApp\'s own voice notes', () => {
  const voice = tone(0.0015); // ≈ −59 dB, as the iPhone's web recordings
  const silent = new Float32Array(voice.length);
  const out = shapeVoice([voice, silent]);
  assert.equal(out.length, voice.length);
  assert.ok(rms(out) > -22 && rms(out) < -15, `rms ${rms(out)}`);
  assert.ok(peakOf(out) <= 1);
});

test('the voice is never made quieter, silence stays silent, a click does not hold the level down, +40 dB at most', () => {
  const loud = tone(0.5);
  assert.ok(Math.abs(rms(shapeVoice([loud])) - rms(loud)) < 1.5);
  assert.equal(peakOf(shapeVoice([new Float32Array(48000)])), 0);
  const clicked = tone(0.003);
  clicked[100] = 0.9;
  assert.ok(rms(shapeVoice([clicked])) > -22);
  const whisper = tone(0.00002); // −97 dB: +40 dB leaves it −57
  assert.ok(rms(shapeVoice([whisper])) < -50);
  assert.ok(peakOf(shapeVoice([tone(0.01)])) <= 1);
});

test('the page gets the voice shaped by the same function, as one expression', () => {
  const call = pageOpusCall('QUJD');
  assert.ok(call.includes('"QUJD"'));
  assert.ok(call.includes('function shapeVoice('));
});
