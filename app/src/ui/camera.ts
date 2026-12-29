import { zoomCrop } from '../domain/cameraZoom';
import { encodeJpegs } from '../services/jpegEncode';

/*
 * The camera inside the app (v0.31; the walk-around camera's, v0.4–v0.20, learned on the iPhone). It needs a secure
 * page (https or localhost); over plain http in the local network there is none — the phone's own camera then.
 */

export function liveCameraAvailable(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
}

/*
 * The camera kept a while after it closes (v0.50.2, the user: «каждый раз при открытии камеры запрашивается
 * разрешение — один раз нажал, и больше чтобы не мучило»). A web app on the iPhone's home screen asks for the camera
 * again once the camera has been let go for about a minute (and at every launch — no page can keep that); while it is
 * taken it does not ask. So a camera that closes is kept for a few minutes with its picture off (its tracks disabled),
 * and the next one in that time — the next receipt, the next plate — takes it back without a word. The app going away
 * (hidden, closed) lets it go at once.
 */
const KEEP_MS = 3 * 60_000;
let kept: { stream: MediaStream; timer: number } | undefined;

function dropKept() {
  if (!kept) return;
  window.clearTimeout(kept.timer);
  kept.stream.getTracks().forEach((t) => t.stop());
  kept = undefined;
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.hidden && dropKept());
  window.addEventListener('pagehide', dropKept);
}

/** The camera kept from the last time, if it is still there (live). */
function takeKept(): MediaStream | undefined {
  if (!kept) return undefined;
  const s = kept.stream;
  window.clearTimeout(kept.timer);
  kept = undefined;
  if (s.getVideoTracks().length && s.getVideoTracks().every((t) => t.readyState === 'live')) {
    s.getTracks().forEach((t) => (t.enabled = true));
    return s;
  }
  s.getTracks().forEach((t) => t.stop());
  return undefined;
}

/**
 * The camera let go: kept a few minutes with its picture off (the next camera takes it without asking again), or
 * stopped at once — `now`, or the app is away.
 */
export function releaseCamera(stream: MediaStream | null | undefined, now = false): void {
  if (!stream) return;
  if (kept?.stream === stream) return;
  const live = stream.getVideoTracks().some((t) => t.readyState === 'live');
  if (now || !live || typeof document === 'undefined' || document.hidden) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }
  dropKept();
  stream.getTracks().forEach((t) => (t.enabled = false));
  kept = { stream, timer: window.setTimeout(dropKept, KEEP_MS) };
}

/**
 * The camera is taken now — kept with its picture off after it closed (above). Only read by «Диагностика iPhone» (v1.41.1:
 * the receipt camera's × opened the expense sheet, its field had the focus and no keyboard came — with the camera kept).
 */
export function cameraKept(): boolean {
  return !!kept && kept.stream.getVideoTracks().some((t) => t.readyState === 'live');
}

/** The back camera, 4:3 (the whole sensor), up to 1920 px on the long side — as the walk-around camera took. */
export async function openBackCamera(): Promise<MediaStream> {
  const again = takeKept();
  if (again) return again;
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
    });
  } catch (e) {
    if ((e as Error).name !== 'OverconstrainedError') throw e;
    return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment' } });
  }
}

/**
 * The back camera that sees wider than 1× (v1.132, note №155): an iPhone gives a page its main lens alone («Back Camera», from 1×); the
 * lenses joined in one («Back Triple Camera», «Back Dual Wide Camera») go from 0.5×. Found by what it can, else by its name;
 * none — the phone has none (or does not say).
 */
export async function wideBackCamera(now?: MediaStreamTrack): Promise<string | undefined> {
  try {
    const mine = now?.getSettings().deviceId;
    const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId && d.deviceId !== mine);
    const can = all.find((d) => {
      const c = (d as InputDeviceInfo).getCapabilities?.() as (MediaTrackCapabilities & { zoom?: { min?: number } }) | undefined;
      return !!c?.facingMode?.includes('environment') && typeof c.zoom?.min === 'number' && c.zoom.min < 0.95;
    });
    // By its name only beside a camera that zooms: a phone that gives pages no zoom would open it at 1× all the same.
    const zooms = !!(now?.getCapabilities?.() as { zoom?: unknown } | undefined)?.zoom;
    return (can ?? all.find((d) => zooms && /back (triple|dual wide)|задн.*(тройн|двойн.*широк)/i.test(d.label)))?.deviceId;
  } catch {
    return undefined;
  }
}

/** Another camera of the phone in place of the one given up (an iPhone runs one at a time): `old` is stopped first. */
export async function openCamera(deviceId: string, old: MediaStream): Promise<MediaStream> {
  old.getTracks().forEach((t) => t.stop());
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
}

export async function setCameraZoom(track: MediaStreamTrack, zoom: number): Promise<void> {
  await track.applyConstraints({ advanced: [{ zoom } as MediaTrackConstraintSet] });
}

export type CameraError = 'denied' | 'none' | 'busy';

export function cameraErrorKind(e: unknown): CameraError {
  const name = (e as Error)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'none';
  return 'busy';
}

export function torchSupported(track?: MediaStreamTrack): boolean {
  const caps = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
  return !!caps?.torch;
}

export async function setTorch(track: MediaStreamTrack, on: boolean): Promise<void> {
  await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
}

const MIN_FRAME = 240;

/** Resolves when the video shows real frames (not the placeholder size a video has before the first one). */
export function waitForFrames(video: HTMLVideoElement, timeoutMs = 10000): Promise<void> {
  return new Promise((resolve, reject) => {
    const ok = () => video.videoWidth >= MIN_FRAME && video.videoHeight >= MIN_FRAME && video.readyState >= 2;
    if (ok()) return resolve();
    const events = ['loadeddata', 'resize', 'playing', 'canplay'] as const;
    const check = () => {
      if (!ok()) return;
      done();
      resolve();
    };
    const timer = window.setTimeout(() => {
      done();
      reject(new Error('camera_not_ready'));
    }, timeoutMs);
    const done = () => {
      window.clearTimeout(timer);
      for (const e of events) video.removeEventListener(e, check);
    };
    for (const e of events) video.addEventListener(e, check);
  });
}

/** The frame on screen now, whole (the finder shows all of it), as a JPEG photo; `closer` — its middle, that many times closer (v1.132). */
export async function captureFrame(video: HTMLVideoElement, closer = 1): Promise<File> {
  if (video.videoWidth < MIN_FRAME || video.videoHeight < MIN_FRAME) throw new Error('camera_not_ready');
  const { x, y, w, h } = zoomCrop(video.videoWidth, video.videoHeight, closer);
  const grab = () => (closer > 1 ? createImageBitmap(video, x, y, w, h) : createImageBitmap(video));
  const name = `photo-${Date.now()}.jpg`;
  // The frame taken as a bitmap and written as JPEG off the page (v1.54.1, the owner's recording of 05/12: the shutter's tap
  // held the phone 0.3 s — the frame drawn and written on the page in the tap); where that cannot be, on the page as before.
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await grab();
      const [b] = await encodeJpegs(bmp, [{ w, h, q: 0.9 }], grab);
      if (b?.size) return new File([b], name, { type: 'image/jpeg' });
    } catch {
      // the page's way, below
    }
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(video, x, y, w, h, 0, 0, w, h);
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(new File([b], name, { type: 'image/jpeg' })) : reject(new Error('camera_not_ready'))), 'image/jpeg', 0.9),
  );
}
