import { AudioBufferSource, BufferTarget, canEncodeAudio, canEncodeVideo, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';
import i500 from '@fontsource/inter/files/inter-latin-500-normal.woff2?url';
import i600 from '@fontsource/inter/files/inter-latin-600-normal.woff2?url';
import i700 from '@fontsource/inter/files/inter-latin-700-normal.woff2?url';
import { drawFrame, FPS, H, PAPER, W, type Pictures } from './draw';
import { mix, RATE, turnOf } from './sound';
import { leftWords, spokenLines, timeline, type Scene, type Story } from './story';

/*
 * The video made on the device: every frame drawn (draw.ts), the voice laid under it, packed as MP4 (H.264 + AAC — what WhatsApp and an
 * iPhone play) by the browser's own encoder. Nothing leaves the device for it.
 */

let fonts: Promise<unknown> | undefined;
export const loadFonts = () =>
  // (not had just now — asked again the next time)
  (fonts ??= Promise.all(
    ([[i500, '500'], [i600, '600'], [i700, '700']] as const).map(async ([src, weight]) => {
      const f = new FontFace('Inter Video', `url(${src})`, { weight });
      (document.fonts as unknown as { add(f: FontFace): void }).add(await f.load());
    }),
  ).catch((e: unknown) => {
    fonts = undefined;
    throw e;
  }));

export async function loadPictures(story: Story): Promise<Pictures> {
  const out = new Map<string, HTMLCanvasElement>();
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

/** No heavier than this: what WhatsApp takes for a video everywhere, what a phone's connection sends in a moment. */
const HEAVY = 18_000_000;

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
  // An iPhone before iOS 26 makes no AAC itself: the encoder comes with the app (loaded only there).
  if (!(await canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: RATE, bitrate: 128_000 }))) (await import('@mediabunny/aac-encoder')).registerAacEncoder();
  signal?.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d', { alpha: false })!;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate: Math.round(Math.min(2_200_000, (HEAVY * 8) / r.total - 128_000)), keyFrameInterval: 4 });
  const audio = new AudioBufferSource({ codec: 'aac', bitrate: 128_000 });
  output.addVideoTrack(video, { frameRate: FPS });
  output.addAudioTrack(audio);
  try {
    await output.start();
    const sound = audio.add(r.sound).then(() => audio.close());
    // (failed while the frames are still drawn: said by `await` below, not as an error of nobody's)
    sound.catch(() => undefined);
    const frames = Math.ceil(r.total * FPS);
    for (let i = 0; i < frames; i++) {
      drawFrame(c, r.story, r.scenes, r.total, i / FPS, r.pics);
      await video.add(i / FPS, 1 / FPS);
      if (i % 10) continue;
      onProgress(i / frames);
      await breathe();
      signal?.throwIfAborted();
    }
    video.close();
    await sound;
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    canvas.width = canvas.height = 0;
  }
  return new Blob([target.buffer!], { type: 'video/mp4' });
}
