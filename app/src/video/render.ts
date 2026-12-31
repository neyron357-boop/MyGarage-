import { BufferTarget, canEncodeVideo, CanvasSource, EncodedAudioPacketSource, Mp4OutputFormat, Output, Quality } from 'mediabunny';
import i500 from '@fontsource/inter/files/inter-latin-500-normal.woff2?url';
import i600 from '@fontsource/inter/files/inter-latin-600-normal.woff2?url';
import i700 from '@fontsource/inter/files/inter-latin-700-normal.woff2?url';
import oswald from '@fontsource/oswald/files/oswald-latin-600-normal.woff2?url';
import { encodeSound } from './aac';
import { CAR, drawFrame, FPS, H, heroKey, PAPER, TILE, tileKey, W, type Pictures } from './draw';
import { mix, RATE, turnOf } from './sound';
import { carsIn, leftWords, spokenLines, timeline, type Scene, type Story } from './story';

/*
 * The video made on the device: every frame drawn (draw.ts), the voice laid under it, packed as MP4 (H.264 + AAC — what WhatsApp and an
 * iPhone play) by the browser's own encoder. Nothing leaves the device for it.
 */

let fonts: Promise<unknown> | undefined;
export const loadFonts = () =>
  // (not had just now — asked again the next time)
  (fonts ??= Promise.all(
    ([[i500, '500', 'Inter Video'], [i600, '600', 'Inter Video'], [i700, '700', 'Inter Video'], [oswald, '600', 'Oswald Video']] as const).map(async ([src, weight, name]) => {
      const f = new FontFace(name, `url(${src})`, { weight });
      (document.fonts as unknown as { add(f: FontFace): void }).add(await f.load());
    }),
  ).catch((e: unknown) => {
    fonts = undefined;
    throw e;
  }));

/** A photo cut to a shape, its middle kept (a car stands a little under the middle of its photo). */
function cover(img: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const [sw, sh] = [w / k, h / k];
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) * 0.54, sw, sh, 0, 0, w, h);
  return c;
}

/** Smaller than this across, a photo is not stretched over the screen: only beside a line. */
const CAR_LEAST = 640;

export async function loadPictures(story: Story): Promise<Pictures> {
  const out = new Map<string, HTMLCanvasElement>();
  const wide = new Set([story.car, ...story.steps.filter((s) => !s.docs.length && !s.many).map((s) => s.car)].flatMap((c) => c?.photo ?? []));
  for (const src of new Set([...wide, ...carsIn(story.steps).flatMap((c) => c?.photo ?? [])])) {
    const img = new Image();
    img.src = src;
    if (!(await img.decode().then(() => true, () => false))) continue;
    if (wide.has(src) && img.naturalWidth >= CAR_LEAST && img.naturalHeight >= CAR_LEAST * 0.6) out.set(heroKey(src), cover(img, CAR.w, CAR.h));
    out.set(tileKey(src), cover(img, TILE, TILE));
    img.src = '';
  }
  for (const src of new Set(story.steps.flatMap((s) => s.docs))) {
    const img = new Image();
    img.src = src;
    await img.decode().then(
      () => {
        // As large as it is shown: twenty receipts straight from a camera are more than a phone holds.
        const k = Math.min(1, PAPER.w / img.naturalWidth, PAPER.h / img.naturalHeight);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const x = c.getContext('2d')!;
        x.fillStyle = '#FFFFFF';
        x.fillRect(0, 0, c.width, c.height);
        x.imageSmoothingQuality = 'high';
        x.drawImage(img, 0, 0, c.width, c.height);
        out.set(src, c);
      },
      () => undefined,
    );
    img.src = '';
  }
  return out;
}

export interface Reel {
  story: Story;
  scenes: Scene[];
  total: number;
  sound: AudioBuffer;
  pics: Pictures;
}

/** Silence as long as each line takes to read: the video without a voice. */
export const silent = (lines: string[]): AudioBuffer[] => lines.map((l) => new AudioBuffer({ length: Math.round(RATE * Math.max(1.6, l.length / 17)), numberOfChannels: 1, sampleRate: RATE }));

/** Everything ready to be drawn; `clips` — a clip for each of `spokenLines`. */
export async function reelOf(story: Story, clips: AudioBuffer[]): Promise<Reel> {
  await loadFonts();
  if (clips.length !== spokenLines(story).length) throw new Error('the voice does not fit its words');
  const { scenes, total } = timeline(
    story,
    clips.map((b, i) => {
      const step = story.steps[i - 1];
      const left = step ? leftWords(step, i - 1, story.purse) : '';
      const said = step ? step.say.length + (step.when ? step.when.length + 2 : 0) : 0;
      return { dur: b.duration, turn: step && left ? turnOf(b, said / (said + 1 + left.length)) : undefined };
    }),
  );
  return { story, scenes, total, sound: await mix(story, scenes, total, clips), pics: await loadPictures(story) };
}

/** Can this device make it at all? */
export const canMakeVideo = async (): Promise<boolean> => typeof VideoEncoder !== 'undefined' && (await canEncodeVideo('avc', { width: W, height: H, bitrate: 1_500_000 }).catch(() => false));

/**
 * No heavier than this: a phone's connection sends it in parts, WhatsApp takes up to 64 MB. (v1.143: 18 MB were enough for figures; the
 * cars' photos and the small print of the receipts lost their sharpness.)
 */
const HEAVY = 25_000_000;
/** Over its share by this much — the picture a little coarser, until it is back (twenty steps of densely printed papers came to 100 MB). */
const SLACK = 2_000_000;

/** A turn for the page itself (a tap, the bar): not `setTimeout` — in a tab behind it comes once a second. */
const breathe = () =>
  new Promise<void>((ok) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      ok();
    };
    port2.postMessage(0);
  });

export async function renderVideo(r: Reel, onProgress: (p: number) => void = () => undefined, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d', { alpha: false })!;
  // The same sharpness in every frame, from the first (it is the video's picture in the chat): by a bitrate alone it began in blocks, a car's
  // photo came sharp only seconds later. A browser that cannot (Safari) — by the bitrate.
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const fine = r.total > 120 ? 24 : 22;
  let bytes = 0;
  const video = new CanvasSource(canvas, { codec: 'avc', onEncodedPacket: (q) => void (bytes += q.byteLength), quality: new Quality({ quantizer: fine, bitrate: Math.round(Math.min(2_400_000, (HEAVY * 8) / r.total - 128_000)) }), keyFrameInterval: 6 });
  const audio = new EncodedAudioPacketSource('aac');
  output.addVideoTrack(video, { frameRate: FPS });
  output.addAudioTrack(audio);
  // (called off, or the picture gone wrong: the sound stops too)
  const stop = new AbortController();
  const off = () => stop.abort(signal!.reason);
  signal?.addEventListener('abort', off);
  try {
    await output.start();
    const sound = encodeSound(r.sound, stop.signal).then(async (packets) => {
      for (const { packet, meta } of packets) await audio.add(packet, meta);
      audio.close();
    });
    // Failed while the frames are still drawn: no more of them.
    let mute: { why: unknown } | undefined;
    sound.catch((why: unknown) => (mute = { why }));
    const frames = Math.ceil(r.total * FPS);
    for (let i = 0; i < frames; i++) {
      drawFrame(c, r.story, r.scenes, r.total, i / FPS, r.pics);
      const over = bytes - (HEAVY - r.total * 16_000) * (i / frames) - SLACK;
      await video.add(i / FPS, 1 / FPS, over > 0 ? { avc: { quantizer: Math.min(40, fine + Math.ceil(over / 250_000)) } } : undefined);
      if (i % 10) continue;
      onProgress(i / frames);
      await breathe();
      signal?.throwIfAborted();
      if (mute) throw mute.why;
    }
    video.close();
    await sound;
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    signal?.removeEventListener('abort', off);
    stop.abort();
    canvas.width = canvas.height = 0;
  }
  return new Blob([target.buffer!], { type: 'video/mp4' });
}
