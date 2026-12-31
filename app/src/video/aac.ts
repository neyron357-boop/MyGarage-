import { AudioBufferSource, canEncodeAudio, type EncodedPacket, Mp4OutputFormat, NullTarget, Output } from 'mediabunny';
import { RATE } from './sound';
import { firstOf, watched } from './watch';

/*
 * The video's sound as AAC, made apart from the picture: gone wrong, it alone is made again, not the frames.
 *
 * v1.143.1: the encoder that comes with the app (`@mediabunny/aac-encoder` 1.66.8, the last there is: ffmpeg's in WASM) never comes back from
 * some sounds — a voice beginning after perfect silence; a minute in ten of a made-up voice did it. A little quieter or another bitrate mostly
 * does not help; a noise as weak as the last bit of a CD does (no such minute of about ninety). So: the noise always, a watch over it, two
 * more ways after that.
 */

export interface SoundPacket {
  packet: EncodedPacket;
  meta?: EncodedAudioChunkMetadata;
}

export interface Way {
  gain: number;
  /** Not heard: the loudest it gets, 1 — the full scale. */
  noise: number;
  bitrate: number;
}

const BIT = 1 / 32768;
export const WAYS: readonly Way[] = [
  { gain: 1, noise: BIT, bitrate: 128_000 },
  { gain: 0.94, noise: 2 * BIT, bitrate: 128_000 },
  { gain: 0.8, noise: 4 * BIT, bitrate: 192_000 },
];

function dressed(b: AudioBuffer, { gain, noise }: Way): AudioBuffer {
  const out = new AudioBuffer({ length: b.length, numberOfChannels: 1, sampleRate: b.sampleRate });
  const d = Float32Array.from(b.getChannelData(0));
  for (let i = 0; i < d.length; i++) d[i] = d[i] * gain + (Math.random() * 2 - 1) * noise;
  out.copyToChannel(d, 0);
  return out;
}

/** `cancel` waits for the encoder's answer, which never comes: its worker is ended here, or it goes on at full speed until the app is closed. */
function endWorker(source: AudioBufferSource) {
  (source as unknown as { _encoder?: { customEncoder?: { close(): unknown } | null } })._encoder?.customEncoder?.close();
}

async function encodeOnce(sound: AudioBuffer, way: Way, signal?: AbortSignal): Promise<SoundPacket[]> {
  const got: SoundPacket[] = [];
  let alive = () => undefined as void;
  const source = new AudioBufferSource({
    codec: 'aac',
    bitrate: way.bitrate,
    onEncodedPacket: (packet, meta) => {
      alive();
      got.push({ packet, meta });
    },
  });
  const output = new Output({ format: new Mp4OutputFormat(), target: new NullTarget() });
  output.addAudioTrack(source);
  try {
    await watched(
      'sound',
      async (on) => {
        alive = on;
        await output.start();
        await source.add(dressed(sound, way));
        await output.finalize();
      },
      signal,
    );
  } catch (e) {
    endWorker(source);
    void output.cancel().catch(() => undefined);
    throw e;
  }
  return got;
}

export async function encodeSound(sound: AudioBuffer, signal?: AbortSignal, ways: readonly Way[] = WAYS): Promise<SoundPacket[]> {
  // An iPhone before iOS 26 makes no AAC itself: the encoder comes with the app (loaded only there).
  if (!(await canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: RATE, bitrate: 128_000 }))) (await import('@mediabunny/aac-encoder')).registerAacEncoder();
  return firstOf(ways, (way) => encodeOnce(sound, way, signal), signal);
}
