import { ActionIcon } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowUp, IconCameraRotate, IconCircleDot, IconPlayerPlayFilled, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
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
 */

// v1.56.8 (the owner: «при пересылке кружка на ватсап качество ухудшает и видео зависает кадрами»): 640 px and 2 Mbit/s —
// WhatsApp compresses a forwarded video once more, and 480 px at 0.9 Mbit/s came out blurred; a minute ≈ 15 MB (a circle is
// mostly 10–20 s).
const SIZE = 640;
const MAX_S = 60;
const VIDEO_BITS = 2_000_000;
/** A finger held this long and let go sends; a shorter touch leaves it recording. */
const HOLD_MS = 450;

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

const camera = (facing: Facing): MediaTrackConstraints => ({ facingMode: { ideal: facing }, width: { ideal: 960 }, height: { ideal: 960 } });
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
  const r = useRef<{ stream?: MediaStream; video?: HTMLVideoElement; rec?: MediaRecorder; chunks: Blob[]; started: number; raf: number; vfc?: number; timer: number; send: boolean; facing: Facing; ring?: SVGCircleElement | null; poster?: Blob }>({
    chunks: [],
    started: 0,
    raf: 0,
    timer: 0,
    send: false,
    facing: 'environment',
  });
  const canvas = useRef<HTMLCanvasElement | null>(null);
  if (!canvas.current && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = SIZE;
    c.height = SIZE;
    c.className = 'circle-canvas';
    canvas.current = c;
  }

  const cleanup = () => {
    const x = r.current;
    cancelAnimationFrame(x.raf);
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

  /** The middle square of the camera's picture into the circle (the front camera as in a mirror). */
  const paint = () => {
    const x = r.current;
    const v = x.video;
    const ctx = canvas.current?.getContext('2d');
    if (v && ctx && v.videoWidth) {
      const side = Math.min(v.videoWidth, v.videoHeight);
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
    paint();
    x.vfc = v.requestVideoFrameCallback(onFrame);
  };
  const draw = () => {
    const x = r.current;
    if (!byFrames()) paint();
    if (x.rec && x.ring) {
      const p = Math.min(1, (performance.now() - x.started) / (MAX_S * 1000));
      x.ring.style.strokeDashoffset = String(1 - p);
    }
    x.raf = requestAnimationFrame(draw);
  };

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
      cleanup();
      haptic('error');
      notifications.show({ color: 'red', message: t('notes.circleNoCam') });
      return;
    }
    // × or «Назад» while the camera was asked: nothing more.
    if ((phaseNow.current as Phase) !== 'warming') {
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
    if ((phaseNow.current as Phase) !== 'warming') return;
    cancelAnimationFrame(x.raf);
    if (x.vfc !== undefined) v.cancelVideoFrameCallback?.(x.vfc);
    paint();
    if (byFrames()) x.vfc = v.requestVideoFrameCallback(onFrame);
    draw();
    const out = canvas.current!.captureStream(30);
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
      cleanup();
      if (!send) return;
      if (secs < 1 || !blob.size) {
        notifications.show({ color: 'orange', message: t('notes.circleShort') });
        return;
      }
      haptic('success');
      done.current({ blob, seconds: secs, poster: x.poster });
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
    haptic('light');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: camera(next), audio: false });
      const [track] = s.getVideoTracks();
      for (const old of x.stream.getVideoTracks()) {
        old.stop();
        x.stream.removeTrack(old);
      }
      x.stream.addTrack(track);
      x.video.srcObject = new MediaStream([track]);
      await x.video.play().catch(() => undefined);
      x.facing = next;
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

  return { phase, phaseNow, seconds, start, stop, flip, canvas, ring: (el: SVGCircleElement | null) => void (r.current.ring = el) };
}

/** The circle over the screen while it records: the picture, the minute running round it, × · ⟲ · ➤. */
function CircleLayer({ rec }: { rec: ReturnType<typeof useCircleRecorder> }) {
  const { t } = useTranslation();
  const frame = useRef<HTMLDivElement>(null);
  const { stop, canvas } = rec;
  // «Назад» of the phone (its own step of history) and Escape: nothing kept.
  const close = useHistoryLayer('mgCircle', () => stop(false));
  useEffect(() => {
    const c = canvas.current;
    if (c && frame.current && c.parentElement !== frame.current) frame.current.prepend(c);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && stop(false);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      close();
    };
  }, [stop, canvas, close]);
  return createPortal(
    <div className="circle-layer" role="dialog" aria-modal aria-label={t('notes.circleRec')} data-phase={rec.phase} data-hold-page>
      <div className="circle-frame" ref={frame}>
        <svg className="circle-ring" viewBox="0 0 100 100" aria-hidden>
          <circle className="circle-ring-track" cx="50" cy="50" r="49" pathLength={1} />
          <circle ref={rec.ring} className="circle-ring-run" cx="50" cy="50" r="49" pathLength={1} />
        </svg>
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
          void rec.start();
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
