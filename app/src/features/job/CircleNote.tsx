import { ActionIcon } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowUp, IconCameraRotate, IconCircleDot, IconPlayerPlayFilled, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { wholeVideo } from '../../domain/mp4Flat';
import { db } from '../../db/db';
import { mediaSrc, mediaUrl } from '../../services/media';
import { haptic } from '../../ui/haptics';
import { useHistoryLayer } from '../../ui/historyLayer';
import { clock, letMicIn } from '../../ui/recorder';
import './circle.css';

/*
 * A round video («кружочек», v1.46 — the owner: «как в Телеграме запись кружочка, быстро и легко, одной кнопкой сразу на
 * основную камеру… без задержек… чтобы потом попадало по ссылке на веб для клиента»). The button beside the camera in a job's
 * «История»: touched — the back camera opens in a circle over the screen and records as soon as it has a picture (the camera
 * and the microphone asked in one go, no tap between). Held — it goes when the finger lets go; tapped — it records on until
 * ➤ (or a minute). × — nothing is kept; the app going away — nothing is sent. The circle is drawn into a square canvas (480 px,
 * the middle of the picture): the file is square and small, and the camera turns round (⟲) without stopping the recording.
 *
 * The zoom (v1.59.1 — the owner: «при съёмке видео кружочек не могу приблизить или отдалить зум»): two fingers anywhere, a finger
 * slid up or down on the circle, the button held and the finger slid up (as in Telegram), the wheel on a computer; «1×» on the
 * circle — 1× · 2× · 3× by a tap. The camera's own zoom where it gives one (a lens, the sensor — sharp; asked one at a time),
 * otherwise the middle of the picture taken closer (to 3×); what the circle shows is what is recorded. The other camera — 1× again.
 */

// v1.56.8 (the owner: «при пересылке кружка на ватсап качество ухудшает и видео зависает кадрами»): 640 px and 2 Mbit/s —
// WhatsApp compresses a forwarded video once more, and 480 px at 0.9 Mbit/s came out blurred; a minute ≈ 15 MB (a circle is
// mostly 10–20 s).
const SIZE = 640;
const MAX_S = 60;
const VIDEO_BITS = 2_000_000;
/** A finger held this long and let go sends; a shorter touch leaves it recording. */
const HOLD_MS = 450;
/** The closest: the camera's own zoom, the middle of the picture taken closer (more — too few of the camera's dots). */
const ZOOM_OWN_MAX = 8;
const ZOOM_CROP_MAX = 3;
/** A finger slid this far on the circle — twice as close (or as far). */
const DRAG_TWICE_PX = 160;
/** The button held: the finger slid up past this — closer; the screen's height × this — the closest. */
const SLIDE_DEAD_PX = 20;
const SLIDE_SPAN = 0.4;

/** «1×», «2.4×», «0.5×» — as the iPhone's camera says it. */
function zoomWords(z: number, lang: string): string {
  const n = z >= 1 && Math.abs(z - Math.round(z)) < 0.05 ? Math.round(z) : Math.round(z * 10) / 10;
  return `${new Intl.NumberFormat(lang.startsWith('ru') ? 'ru-RU' : 'en-US', { maximumFractionDigits: 1 }).format(n)}×`;
}

function pickMime(): string | undefined {
  const MR = typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined;
  if (!MR?.isTypeSupported) return undefined;
  return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MR.isTypeSupported(m));
}

export function canCircle(): boolean {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype && typeof window !== 'undefined' && window.isSecureContext;
}

type Phase = 'off' | 'warming' | 'rec';
type Facing = 'environment' | 'user';

// 30 a second asked (#83): the circle's frames are the camera's, and the file is put on a beat of 30 (domain/mp4Flat.ts `steady`).
const camera = (facing: Facing): MediaTrackConstraints => ({ facingMode: { ideal: facing }, width: { ideal: 960 }, height: { ideal: 960 }, frameRate: { ideal: 30 } });
const VOICE: MediaTrackConstraints = { channelCount: { ideal: 1 }, echoCancellation: false, noiseSuppression: true, autoGainControl: true };

/** The recorder: its canvas (the circle on the screen is the recording itself), its state, start · stop · flip. */
type Recorded = { blob: Blob; seconds: number; poster?: Blob };

function useCircleRecorder(onDone: (r: Recorded) => void) {
  const { t } = useTranslation();
  const [phase, setPhaseState] = useState<Phase>('off');
  const [seconds, setSeconds] = useState(0);
  const phaseNow = useRef<Phase>('off');
  const setPhase = (p: Phase) => {
    phaseNow.current = p;
    setPhaseState(p);
  };
  const done = useRef(onDone);
  done.current = onDone;
  const [zoom, setZoomShown] = useState(1);
  const r = useRef<{
    stream?: MediaStream;
    video?: HTMLVideoElement;
    rec?: MediaRecorder;
    chunks: Blob[];
    started: number;
    raf: number;
    vfc?: number;
    /** When the canvas was last painted (v1.93: the frames' watch). */
    painted: number;
    /** When the camera's frame callback last came (#83), and when it was last asked again by the watch. */
    heard: number;
    asked: number;
    timer: number;
    send: boolean;
    facing: Facing;
    ring?: SVGCircleElement | null;
    poster?: Blob;
    /** The zoom: now (1 — as the camera opened), its range, the camera's own (`z0` — its zoom at 1×) or the picture's middle. */
    zoom: number;
    z0: number;
    zMin: number;
    zMax: number;
    own: boolean;
    zBusy: boolean;
    zRamp: number;
  }>({
    chunks: [],
    started: 0,
    raf: 0,
    painted: 0,
    heard: 0,
    asked: 0,
    timer: 0,
    send: false,
    facing: 'environment',
    zoom: 1,
    z0: 1,
    zMin: 1,
    zMax: ZOOM_CROP_MAX,
    own: false,
    zBusy: false,
    zRamp: 0,
  });
  const canvas = useRef<HTMLCanvasElement | null>(null);
  if (!canvas.current && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = SIZE;
    c.height = SIZE;
    c.className = 'circle-canvas';
    canvas.current = c;
  }

  /** Each opening and closing counts (v1.135.1): a camera that comes after its circle was closed is let go, never left on. */
  const opening = useRef(0);
  const cleanup = () => {
    const x = r.current;
    opening.current++;
    cancelAnimationFrame(x.raf);
    cancelAnimationFrame(x.zRamp);
    if (x.vfc !== undefined) x.video?.cancelVideoFrameCallback?.(x.vfc);
    x.vfc = undefined;
    window.clearInterval(x.timer);
    x.stream?.getTracks().forEach((tr) => tr.stop());
    if (x.video) {
      x.video.srcObject = null;
      x.video.remove();
    }
    x.stream = undefined;
    x.video = undefined;
    x.rec = undefined;
    setPhase('off');
  };

  /** The middle square of the camera's picture into the circle (the front camera as in a mirror) — closer by the zoom, when it is not the camera's own. */
  const paint = () => {
    const x = r.current;
    const v = x.video;
    const ctx = canvas.current?.getContext('2d');
    x.painted = performance.now();
    if (v && ctx && v.videoWidth) {
      const side = Math.min(v.videoWidth, v.videoHeight) / (x.own ? 1 : x.zoom);
      const sx = (v.videoWidth - side) / 2;
      const sy = (v.videoHeight - side) / 2;
      ctx.save();
      if (x.facing === 'user') {
        ctx.translate(SIZE, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(v, sx, sy, side, side, 0, 0, SIZE, SIZE);
      ctx.restore();
    }
  };
  /**
   * v1.56.8: the canvas changes once per frame of the camera (`requestVideoFrameCallback`), not with the screen's frames — painted
   * by requestAnimationFrame, the recording got a frame twice, then none (the screen's frames are not the camera's, and the iPhone
   * skips them while it is busy): the video «froze» in places, most of all once WhatsApp made it a steady rate. Without it — as
   * before.
   */
  const byFrames = () => typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  const onFrame = () => {
    const x = r.current;
    const v = x.video;
    if (!v) return;
    x.heard = performance.now();
    // The next frame asked first (v1.93): a paint that throws once no longer ends the chain — the recording kept one frame for 21 s.
    x.vfc = v.requestVideoFrameCallback(onFrame);
    try {
      paint();
    } catch {
      // the next frame paints
    }
  };
  /**
   * v1.93 (the owner: «видеокружки… зависание видео»; on the server one circle's last frame lasts 21 s, another's 3 s — the picture
   * stopped while the sound went on): the camera's frames stopped coming (an iPhone stops a video's frame callbacks now and then), so
   * the canvas was not painted and the recording held its last picture. The screen's frames watch it: no camera frame for
   * `STALL_MS` — painted from here, and the camera's callback asked again.
   *
   * #83 (19/12, «ФПС низкий»): while the callback is silent the watch paints at the camera's own pace (`FRAME_MS`), not once per
   * `STALL_MS` (8 frames a second), asks the callback again not oftener than `STALL_MS`, and plays the camera's picture again if the
   * browser paused it. Without the callback (an old browser) — the screen's frames at the camera's pace too: each paint is a frame of
   * the recording now (`captureStream()` below), and a screen of 60 or 120 a second would only write the same picture twice.
   */
  const STALL_MS = 120;
  const FRAME_MS = 1000 / 30 - 4;
  const draw = () => {
    const x = r.current;
    const now = performance.now();
    if (!byFrames()) {
      if (now - x.painted >= FRAME_MS) paint();
    } else if (x.video && now - x.heard > STALL_MS && now - x.painted >= FRAME_MS) {
      try {
        paint();
      } catch {
        // the next screen frame tries again
      }
      if (x.video.paused) void x.video.play().catch(() => undefined);
      if (now - x.asked > STALL_MS) {
        x.asked = now;
        if (x.vfc !== undefined) x.video.cancelVideoFrameCallback?.(x.vfc);
        x.vfc = x.video.requestVideoFrameCallback(onFrame);
      }
    }
    if (x.rec && x.ring) {
      const p = Math.min(1, (performance.now() - x.started) / (MAX_S * 1000));
      x.ring.style.strokeDashoffset = String(1 - p);
    }
    x.raf = requestAnimationFrame(draw);
  };

  /** What this camera can do: its own zoom (a lens, the sensor — sharp), else the middle of the picture taken closer. Back to 1×. */
  const readZoom = (track?: MediaStreamTrack) => {
    const x = r.current;
    cancelAnimationFrame(x.zRamp);
    let range: { min?: number; max?: number } | undefined;
    let at: number | undefined;
    try {
      range = (track?.getCapabilities?.() as { zoom?: { min?: number; max?: number } } | undefined)?.zoom;
      at = (track?.getSettings?.() as { zoom?: number } | undefined)?.zoom;
    } catch {
      range = undefined;
    }
    const { min, max } = range ?? {};
    if (typeof min === 'number' && typeof max === 'number' && typeof at === 'number' && at > 0 && max / at > 1.1) {
      x.own = true;
      x.z0 = at;
      x.zMin = Math.min(1, Math.max(min / at, 0.5));
      x.zMax = Math.min(max / at, ZOOM_OWN_MAX);
    } else {
      x.own = false;
      x.z0 = 1;
      x.zMin = 1;
      x.zMax = ZOOM_CROP_MAX;
    }
    x.zBusy = false;
    x.zoom = 1;
    setZoomShown(1);
  };
  /** The camera's own zoom — one ask at a time, the newest asked again when it answers; refused — the picture's middle from now on. */
  const applyOwn = () => {
    const x = r.current;
    const track = x.stream?.getVideoTracks()[0];
    if (!x.own || !track || x.zBusy) return;
    const want = x.zoom * x.z0;
    x.zBusy = true;
    track
      .applyConstraints({ advanced: [{ zoom: want } as MediaTrackConstraintSet] })
      .catch(() => {
        if (x.stream?.getVideoTracks()[0] !== track) return;
        x.own = false;
        x.z0 = 1;
        x.zMin = 1;
        x.zMax = ZOOM_CROP_MAX;
        x.zoom = Math.min(Math.max(x.zoom, 1), ZOOM_CROP_MAX);
        setZoomShown(Math.round(x.zoom * 10) / 10);
      })
      .finally(() => {
        if (x.stream?.getVideoTracks()[0] !== track) return;
        x.zBusy = false;
        if (x.own && Math.abs(x.zoom * x.z0 - want) > 0.01) applyOwn();
      });
  };
  const putZoom = (z: number) => {
    const x = r.current;
    const before = x.zoom;
    if (Math.abs(z - before) < 0.002) return;
    x.zoom = z;
    // A tick at each whole step passed (1×, 2×…) — Android; the iPhone gives code none.
    if (Math.floor(before + 0.001) !== Math.floor(z + 0.001)) haptic('selection');
    setZoomShown(Math.round(z * 10) / 10);
    if (x.own) applyOwn();
  };
  /** The circle closer or further — a pinch, a finger slid, the wheel; `glide` — a tap on «1×» (a quarter of a second there). */
  const zoomTo = (z: number, glide = false) => {
    const x = r.current;
    if (!x.video || phaseNow.current === 'off') return;
    cancelAnimationFrame(x.zRamp);
    const to = Math.min(x.zMax, Math.max(x.zMin, z));
    if (!glide || matchMedia('(prefers-reduced-motion: reduce)').matches) return putZoom(to);
    const from = x.zoom;
    const t0 = performance.now();
    const step = () => {
      const p = Math.min(1, (performance.now() - t0) / 240);
      putZoom(from * (to / from) ** (1 - (1 - p) ** 3));
      if (p < 1) x.zRamp = requestAnimationFrame(step);
    };
    x.zRamp = requestAnimationFrame(step);
  };
  /** «1×» tapped: the next of (0.5× ·) 1× · 2× · 3×, after the last — the first. */
  const zoomStep = () => {
    const x = r.current;
    const steps = [...(x.zMin < 0.95 ? [x.zMin] : []), 1, 2, 3].filter((s) => s <= x.zMax + 0.01);
    zoomTo(steps.find((s) => s > x.zoom + 0.05) ?? steps[0], true);
  };
  const zoomNow = () => r.current.zoom;
  const zoomMax = () => r.current.zMax;

  const stop = useCallback((send: boolean) => {
    const x = r.current;
    x.send = send;
    if (x.rec && x.rec.state === 'recording') x.rec.stop();
    else cleanup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = useCallback(async () => {
    if (phaseNow.current !== 'off') return;
    const x = r.current;
    const mine = ++opening.current;
    x.send = false;
    x.chunks = [];
    x.facing = 'environment';
    setSeconds(0);
    setPhase('warming');
    haptic('light');
    letMicIn();
    let stream: MediaStream;
    try {
      // The camera and the microphone in one ask (one question on the iPhone); no microphone — a video without sound.
      stream = await navigator.mediaDevices
        .getUserMedia({ video: camera('environment'), audio: VOICE })
        .catch(() => navigator.mediaDevices.getUserMedia({ video: camera('environment'), audio: false }));
    } catch {
      if (mine !== opening.current) return;
      cleanup();
      haptic('error');
      notifications.show({ color: 'red', message: t('notes.circleNoCam') });
      return;
    }
    // × or «Назад» while the camera was asked: nothing more.
    if (mine !== opening.current) {
      stream.getTracks().forEach((tr) => tr.stop());
      return;
    }
    x.stream = stream;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.srcObject = new MediaStream(stream.getVideoTracks());
    // In the page (unseen): WebKit gives a video that is nowhere on the page no frames to draw from.
    v.className = 'circle-src';
    (canvas.current?.parentElement ?? document.body).append(v);
    x.video = v;
    await v.play().catch(() => undefined);
    // Its first real picture (never a black start).
    await new Promise<void>((resolve) => {
      const until = performance.now() + 3000;
      const tick = () => (v.videoWidth > 0 && v.readyState >= 2) || performance.now() > until ? resolve() : requestAnimationFrame(tick);
      tick();
    });
    if (mine !== opening.current) return;
    cancelAnimationFrame(x.raf);
    if (x.vfc !== undefined) v.cancelVideoFrameCallback?.(x.vfc);
    readZoom(stream.getVideoTracks()[0]);
    paint();
    x.heard = x.asked = performance.now();
    if (byFrames()) x.vfc = v.requestVideoFrameCallback(onFrame);
    draw();
    // #83: a frame of the recording for each paint — no rate given. With one (30 before), Safari takes a frame only after its own
    // timer of 1/30 s (WebKit's CanvasCaptureMediaStreamTrack), and the camera's 30 a second beat against it: a frame lost (67 ms on
    // the server's circles, up to 11 in 8 s), two 17 ms apart, then 50.
    const out = canvas.current!.captureStream();
    for (const a of stream.getAudioTracks()) out.addTrack(a);
    const mime = pickMime();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(out, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: VIDEO_BITS, audioBitsPerSecond: 96_000 });
    } catch {
      rec = new MediaRecorder(out, mime ? { mimeType: mime } : undefined);
    }
    x.rec = rec;
    rec.ondataavailable = (e) => e.data.size && x.chunks.push(e.data);
    rec.onstop = () => {
      const secs = (performance.now() - x.started) / 1000;
      const blob = new Blob(x.chunks, { type: (rec.mimeType || mime || 'video/mp4').split(';')[0] });
      const send = x.send;
      const poster = x.poster;
      cleanup();
      if (!send) return;
      if (secs < 1 || !blob.size) {
        notifications.show({ color: 'orange', message: t('notes.circleShort') });
        return;
      }
      haptic('success');
      // v1.93: Safari's fragmented MP4 made whole (domain/mp4Flat.ts) — WhatsApp's players stop on the fragmented one; #83: its frames
      // on a steady beat of 30 a second (a frame's time — the moment it was painted, never the camera's own).
      void wholeVideo(blob, { steady: true }).then((whole) => done.current({ blob: whole, seconds: secs, poster }));
    };
    x.started = performance.now();
    // v1.46.1: its first picture kept as its preview — the circle shows at once, its video comes when it plays.
    x.poster = undefined;
    window.setTimeout(() => canvas.current?.toBlob((b) => void (b && (x.poster = b)), 'image/jpeg', 0.8), 350);
    // v1.56.8: one whole file at the stop, not pieces of 0.5 s — Safari writes pieces as a fragmented MP4, which WhatsApp and
    // players re-encoding it read with stops.
    rec.start();
    setPhase('rec');
    x.timer = window.setInterval(() => {
      const s = (performance.now() - x.started) / 1000;
      setSeconds(Math.floor(s));
      if (s >= MAX_S) stop(true);
    }, 250);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The other camera, the recording going on (the circle keeps drawing; the sound is the same microphone's). */
  const flip = useCallback(async () => {
    const x = r.current;
    if (!x.stream || !x.video) return;
    const next: Facing = x.facing === 'environment' ? 'user' : 'environment';
    const mine = opening.current;
    haptic('light');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: camera(next), audio: false });
      if (mine !== opening.current) return s.getTracks().forEach((tr) => tr.stop());
      const [track] = s.getVideoTracks();
      for (const old of x.stream.getVideoTracks()) {
        old.stop();
        x.stream.removeTrack(old);
      }
      x.stream.addTrack(track);
      x.video.srcObject = new MediaStream([track]);
      await x.video.play().catch(() => undefined);
      if (mine !== opening.current) return;
      x.facing = next;
      readZoom(track);
      x.heard = x.asked = performance.now();
      if (byFrames()) {
        if (x.vfc !== undefined) x.video.cancelVideoFrameCallback?.(x.vfc);
        x.vfc = x.video.requestVideoFrameCallback(onFrame);
      }
    } catch {
      haptic('error');
    }
  }, []);

  // The app going away, the screen leaving: nothing is sent (as a voice note — never by itself).
  useEffect(() => {
    const away = () => document.hidden && phaseNow.current !== 'off' && stop(false);
    document.addEventListener('visibilitychange', away);
    return () => {
      document.removeEventListener('visibilitychange', away);
      if (phaseNow.current !== 'off') stop(false);
    };
  }, [stop]);

  return { phase, phaseNow, seconds, start, stop, flip, canvas, ring: (el: SVGCircleElement | null) => void (r.current.ring = el), zoom, zoomTo, zoomStep, zoomNow, zoomMax };
}

/** The circle over the screen while it records: the picture, the minute running round it, × · ⟲ · ➤. */
function CircleLayer({ rec }: { rec: ReturnType<typeof useCircleRecorder> }) {
  const { t, i18n } = useTranslation();
  const frame = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const { stop, canvas } = rec;
  const recNow = useRef(rec);
  recNow.current = rec;
  // «Назад» of the phone (its own step of history) and Escape: nothing kept.
  const close = useHistoryLayer('mgCircle', () => stop(false));
  useEffect(() => {
    const c = canvas.current;
    if (c && frame.current && c.parentElement !== frame.current) frame.current.prepend(c);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && stop(false);
    // The wheel on a computer — closer, further (the page under it not scrolled).
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const x = recNow.current;
      x.zoomTo(x.zoomNow() * 2 ** (-e.deltaY / 300));
    };
    const el = layer.current;
    window.addEventListener('keydown', key);
    el?.addEventListener('wheel', wheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', key);
      el?.removeEventListener('wheel', wheel);
      close();
    };
  }, [stop, canvas, close]);

  /* Two fingers — the pinch; one finger on the circle — slid up, closer, down, further. Buttons keep their touches. */
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ kind: 'none' | 'drag' | 'pinch'; base: number; span: number; y: number }>({ kind: 'none', base: 1, span: 1, y: 0 });
  const span = () => {
    const [a, b] = [...fingers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('button') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const n = fingers.current.size;
    if (n === 2) gesture.current = { kind: 'pinch', base: rec.zoomNow(), span: span() || 1, y: 0 };
    else if (n === 1) gesture.current = (e.target as Element).closest('.circle-frame') ? { kind: 'drag', base: rec.zoomNow(), span: 1, y: e.clientY } : { kind: 'none', base: 1, span: 1, y: 0 };
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const at = fingers.current.get(e.pointerId);
    if (!at) return;
    at.x = e.clientX;
    at.y = e.clientY;
    const g = gesture.current;
    if (g.kind === 'pinch' && fingers.current.size >= 2) rec.zoomTo((g.base * span()) / g.span);
    else if (g.kind === 'drag') rec.zoomTo(g.base * 2 ** ((g.y - e.clientY) / DRAG_TWICE_PX));
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.delete(e.pointerId)) return;
    // A pinch let go by one finger: the other does not take the zoom on by itself.
    if (gesture.current.kind === 'pinch' || !fingers.current.size) gesture.current = { kind: 'none', base: 1, span: 1, y: 0 };
  };

  return createPortal(
    <div
      ref={layer}
      className="circle-layer"
      role="dialog"
      aria-modal
      aria-label={t('notes.circleRec')}
      data-phase={rec.phase}
      data-zoom={rec.zoom}
      data-hold-page
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <div className="circle-frame" ref={frame}>
        <svg className="circle-ring" viewBox="0 0 100 100" aria-hidden>
          <circle className="circle-ring-track" cx="50" cy="50" r="49" pathLength={1} />
          <circle ref={rec.ring} className="circle-ring-run" cx="50" cy="50" r="49" pathLength={1} />
        </svg>
        <button type="button" className="circle-zoom" aria-label={t('notes.circleZoom')} onClick={rec.zoomStep} disabled={rec.phase !== 'rec'} data-circle-zoom>
          {zoomWords(rec.zoom, i18n.language)}
        </button>
      </div>
      <div className="circle-time" aria-live="off">
        <span className="rec-dot" aria-hidden />
        {clock(rec.seconds)}
      </div>
      <div className="circle-bar">
        <ActionIcon size={52} radius="xl" variant="default" className="circle-btn" aria-label={t('common.cancel')} onClick={() => rec.stop(false)}>
          <IconX size={24} />
        </ActionIcon>
        <ActionIcon size={52} radius="xl" variant="default" className="circle-btn" aria-label={t('notes.circleFlip')} onClick={() => void rec.flip()} disabled={rec.phase !== 'rec'}>
          <IconCameraRotate size={24} />
        </ActionIcon>
        <ActionIcon size={64} radius="xl" className="circle-send" aria-label={t('notes.circleSend')} onClick={() => rec.stop(true)} disabled={rec.phase !== 'rec'} data-circle-send>
          <IconArrowUp size={28} stroke={2.6} />
        </ActionIcon>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The circle's button in the composer: touched — it records at once; held and let go — sent; a short touch — it records on
 * until ➤. Its layer comes with it.
 */
export function CircleButton({ onRecorded }: { onRecorded: (r: Recorded) => void }) {
  const { t } = useTranslation();
  const rec = useCircleRecorder(onRecorded);
  const down = useRef(0);
  const fromY = useRef(0);
  return (
    <>
      <ActionIcon
        size={44}
        radius="xl"
        variant="default"
        className="notes-round glass circle-start"
        aria-label={t('notes.circle')}
        data-note-circle
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          down.current = performance.now();
          fromY.current = e.clientY;
          void rec.start();
        }}
        onPointerMove={(e) => {
          // Held and slid up — closer, as in Telegram (back down — 1× again); the circle is not under the finger.
          if (!down.current) return;
          const up = fromY.current - e.clientY - SLIDE_DEAD_PX;
          if (up > 0 || rec.zoomNow() > 1) rec.zoomTo(1 + (Math.max(0, up) / Math.max(160, window.innerHeight * SLIDE_SPAN)) * (rec.zoomMax() - 1));
        }}
        onPointerUp={() => {
          if (!down.current) return;
          const held = performance.now() - down.current;
          down.current = 0;
          if (held >= HOLD_MS && rec.phaseNow.current === 'rec') rec.stop(true);
        }}
        onPointerCancel={() => void (down.current = 0)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            void rec.start();
          }
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <IconCircleDot size={22} />
      </ActionIcon>
      {rec.phase !== 'off' && <CircleLayer rec={rec} />}
    </>
  );
}

/** A round video in the notes: its first frame in a circle, ▶ and its length; a tap plays it here with sound, again — pause. */
export function NoteCircle({ id, seconds, consumeClick }: { id: string; seconds?: number; consumeClick: () => boolean }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string>();
  const [poster, setPoster] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const [len, setLen] = useState<number | undefined>(seconds);
  const video = useRef<HTMLVideoElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  useEffect(() => {
    let alive = true;
    void mediaSrc(id).then((u) => alive && setUrl(u));
    // v1.46.1: its first frame as a picture (a circle recorded since) — the video is not loaded until it plays.
    void db.media.get(id).then((m) => m?.poster && mediaUrl(id, true).then((p) => alive && p && setPoster(p)));
    return () => {
      alive = false;
    };
  }, [id]);
  const follow = () => {
    const v = video.current;
    if (v && ring.current && v.duration) ring.current.style.strokeDashoffset = String(1 - v.currentTime / v.duration);
  };
  return (
    <button
      type="button"
      className="note-circle"
      data-playing={playing || undefined}
      aria-label={t('notes.circle')}
      onClick={() => {
        if (consumeClick()) return;
        const v = video.current;
        if (!v) return;
        if (v.paused) {
          v.muted = false;
          if (v.ended) v.currentTime = 0;
          void v.play().catch(() => undefined);
        } else v.pause();
      }}
    >
      {url ? (
        <video
          ref={video}
          src={poster ? url : `${url}#t=0.001`}
          poster={poster}
          playsInline
          preload={poster ? 'none' : 'metadata'}
          tabIndex={-1}
          aria-hidden
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLen(e.currentTarget.duration)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            if (ring.current) ring.current.style.strokeDashoffset = '1';
          }}
          onTimeUpdate={follow}
        />
      ) : (
        <span className="note-circle-blank" />
      )}
      <svg className="note-circle-ring" viewBox="0 0 100 100" aria-hidden>
        <circle ref={ring} cx="50" cy="50" r="48.5" pathLength={1} />
      </svg>
      {!playing && (
        <span className="note-circle-play" aria-hidden>
          <IconPlayerPlayFilled size={24} />
        </span>
      )}
      {len !== undefined && Number.isFinite(len) && (
        <span className="note-circle-len" aria-hidden>
          {clock(len)}
        </span>
      )}
    </button>
  );
}
