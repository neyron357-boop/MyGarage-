import { Button, Loader } from '@mantine/core';
import { IconBolt, IconBoltOff, IconCameraOff, IconPhoto, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { cameraErrorKind, captureFrame, openBackCamera, releaseCamera, setTorch, torchSupported, waitForFrames, type CameraError } from './camera';
import { haptic } from './haptics';
import { useHistoryLayer, useLockScroll } from './historyLayer';
import { letMicIn } from './recorder';

/**
 * The camera inside the app (v0.31). «Фото номера» runs where a finger that slid onto it lets go — and the iPhone opens
 * its own camera (a file picker) only for a tap, never at the end of a slide; so the app shows a camera itself, at
 * once. One tap on the shutter and the photo goes on (no "Use photo" step after it). Beside the shutter — the phone's
 * photos; no access to the camera — the phone's own camera, a tap away. Back and × close it.
 */
export function LiveCamera({
  label,
  onShot,
  onClose,
  overlay,
  burst,
  video: withVideo,
  accept,
}: {
  label: string;
  /** The photo (taken here, or picked from the phone): the camera has gone and its step in the history with it. */
  onShot: (file: File) => void;
  onClose: () => void;
  /** What is shown over the picture while it is live (v0.33: the plate read off the frames) — and the shutter for it. */
  overlay?: (video: HTMLVideoElement | null, live: boolean, shoot: () => void) => ReactNode;
  /**
   * One after another (v1.05, the suppliers' paper invoices): each shot goes to `onShot` and the camera stays; the phone's
   * photos — many at once; «Готово» (with how many so far) closes it.
   */
  burst?: {
    count: number;
    /** v1.74 (a business card — its front, its back): this many taken — the camera closes by itself. */
    max?: number;
    /** What «Готово» says (v1.74: «Без оборота» once the front is taken). */
    doneLabel?: string;
  };
  /**
   * «Фото · Видео» (v1.22, the owner: «быстрые снимки… мультиснимок, а также видео»): the shutter records a video with its sound
   * (the microphone asked when the first one starts; refused — a video without sound), a tap again stops it; each video goes to
   * `onShot` as a file, as the photos. Where the phone cannot record, there is no switch.
   */
  video?: boolean;
  /** What the phone's photos may give (by default photos; the papers' camera — PDF too). */
  accept?: string;
}) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const system = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const closing = useRef(false);
  const [phase, setPhase] = useState<'starting' | 'live' | 'error'>('starting');
  const [error, setError] = useState<CameraError>('busy');
  const [torch, setTorchOn] = useState(false);
  const [canTorch, setCanTorch] = useState(false);
  const [flash, setFlash] = useState(0);
  const [busy, setBusy] = useState(false);
  const canRecord = !!withVideo && recordingAvailable();
  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  /** When the video being recorded started (its clock counts from it). */
  const [rec, setRec] = useState<number | null>(null);
  const [, tick] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const mic = useRef<MediaStream | null>(null);
  /** What runs once the video being recorded is kept (the camera closed while it recorded). */
  const afterRec = useRef<(() => void) | null>(null);
  const onShotRef = useRef(onShot);
  onShotRef.current = onShot;

  /** Each opening counts: a camera that comes after it was let go (stopped, closed, opened again) is let go at once. */
  const opening = useRef(0);
  // Let go (v0.50.2): kept a few minutes, its picture and torch off, for the next camera (ui/camera.ts) — the app away: at once.
  const stop = useCallback(() => {
    opening.current++;
    // A video being recorded is kept as it is (the app put away, the camera closed): its file goes on when the recorder ends.
    const r = recorder.current;
    if (r && r.state !== 'inactive') r.stop();
    const s = stream.current;
    stream.current = null;
    const track = s?.getVideoTracks()[0];
    if (track && torchSupported(track)) void setTorch(track, false).catch(() => undefined);
    releaseCamera(s);
    setTorchOn(false);
  }, []);

  const start = useCallback(async () => {
    const mine = ++opening.current;
    const stale = () => mine !== opening.current || closing.current;
    setPhase('starting');
    try {
      const s = await openBackCamera();
      if (stale()) {
        releaseCamera(s);
        return;
      }
      stream.current = s;
      setCanTorch(torchSupported(s.getVideoTracks()[0]));
      const v = video.current;
      if (v) {
        v.srcObject = s;
        // Not awaited: a browser may hold play() back; what matters is that real frames arrive.
        void v.play().catch(() => undefined);
        await waitForFrames(v);
      }
      if (!stale()) setPhase('live');
    } catch (e) {
      if (stale()) return;
      releaseCamera(stream.current, true);
      stream.current = null;
      setError(cameraErrorKind(e));
      setPhase('error');
    }
  }, []);

  // The camera is let go while the app is away (the phone takes it anyway) and taken again when it is back.
  useEffect(() => {
    // Mounted again (React's double mount in development): open again.
    closing.current = false;
    void start();
    const onVis = () => {
      if (document.hidden) stop();
      else if (!stream.current && !closing.current) void start();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      closing.current = true;
      document.removeEventListener('visibilitychange', onVis);
      stop();
    };
  }, [start, stop]);

  useLockScroll();
  const finishRef = useRef<(popped?: boolean) => void>(() => undefined);
  const release = useHistoryLayer('mgCamera', () => finishRef.current(true));
  const finish = useCallback(
    (popped = false) => {
      if (closing.current) return;
      closing.current = true;
      const done = () => {
        if (!popped) release();
        onClose();
      };
      // Closed while a video records: the video is kept first, then the camera goes.
      if (recorder.current && recorder.current.state !== 'inactive') afterRec.current = done;
      stop();
      if (!afterRec.current) done();
    },
    [onClose, stop, release],
  );
  finishRef.current = finish;
  // v1.74: as many as asked for — gone by itself, the last flash seen first.
  const full = !!burst?.max && burst.count >= burst.max;
  useEffect(() => {
    if (!full) return;
    const id = window.setTimeout(() => finishRef.current(), 260);
    return () => window.clearTimeout(id);
  }, [full]);

  /**
   * Gone with a photo: the camera's step in the history first (Back from what comes next is the screen under it, not
   * this camera's leftover step), then the photo on — once the step is popped (a moment; at most 400 ms).
   */
  const leave = (file: File) => {
    closing.current = true;
    stop();
    if (!history.state?.mgCamera) return onShot(file);
    let timer = 0;
    const go = () => {
      window.removeEventListener('popstate', go);
      window.clearTimeout(timer);
      onShot(file);
    };
    window.addEventListener('popstate', go);
    timer = window.setTimeout(go, 400);
    release();
  };
  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    if (burst) return files.forEach((f) => onShot(f));
    if (files[0]) leave(files[0]);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && finishRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const shoot = async () => {
    const v = video.current;
    if (phase !== 'live' || busy || !v) return;
    setBusy(true);
    haptic('medium');
    setFlash((n) => n + 1);
    try {
      const file = await captureFrame(v);
      if (!burst) return leave(file);
      onShot(file);
      // the next sheet a moment later (the shutter does not take two of one)
      window.setTimeout(() => setBusy(false), 350);
    } catch {
      setBusy(false);
    }
  };

  /** The video: the camera's picture and the microphone's sound, recorded on the phone; a tap again — kept. */
  const record = async () => {
    const s = stream.current;
    if (phase !== 'live' || !s) return;
    const going = recorder.current;
    if (going) {
      if (going.state !== 'inactive') going.stop();
      haptic('medium');
      return;
    }
    setBusy(true);
    try {
      if (!mic.current) letMicIn();
      if (!mic.current) mic.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch(() => null);
    } finally {
      setBusy(false);
    }
    // Gone while the microphone was asked for: nothing.
    if (stream.current !== s || closing.current) return;
    const type = recordType();
    let r: MediaRecorder;
    try {
      r = new MediaRecorder(new MediaStream([...s.getVideoTracks(), ...(mic.current?.getAudioTracks() ?? [])]), { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 3_000_000 });
    } catch {
      return;
    }
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    r.onstop = () => {
      recorder.current = null;
      setRec(null);
      mic.current?.getTracks().forEach((x) => x.stop());
      mic.current = null;
      const kind = (r.mimeType || type || 'video/mp4').split(';')[0];
      const blob = new Blob(chunks, { type: kind });
      if (blob.size) onShotRef.current(new File([blob], `video-${Date.now()}.${/webm/.test(kind) ? 'webm' : /quicktime/.test(kind) ? 'mov' : 'mp4'}`, { type: kind }));
      const after = afterRec.current;
      afterRec.current = null;
      after?.();
    };
    r.start(1000);
    recorder.current = r;
    setRec(Date.now());
    haptic('medium');
  };
  // The clock of the video being recorded; at the longest a video may be (`MAX_REC_MS`) — kept by itself.
  useEffect(() => {
    if (rec === null) return;
    const id = window.setInterval(() => {
      tick((n) => n + 1);
      if (Date.now() - rec >= MAX_REC_MS && recorder.current?.state === 'recording') recorder.current.stop();
    }, 500);
    return () => window.clearInterval(id);
  }, [rec]);
  // The microphone is never kept past the camera.
  useEffect(
    () => () => {
      mic.current?.getTracks().forEach((x) => x.stop());
      mic.current = null;
    },
    [],
  );
  const recording = rec !== null;
  const secs = recording ? Math.max(0, Math.floor((Date.now() - rec) / 1000)) : 0;

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await setTorch(track, !torch);
      setTorchOn(!torch);
    } catch {
      setCanTorch(false);
    }
  };

  return createPortal(
    <div className="cam" role="dialog" aria-modal="true" aria-label={label} data-phase={phase} data-modes={canRecord || undefined} data-recording={recording || undefined}>
      <input ref={photos} type="file" accept={accept ?? (burst ? 'image/*,application/pdf' : 'image/*')} multiple={!!burst} hidden data-cam-photos onChange={picked} />
      <input ref={system} type="file" accept={withVideo ? 'image/*,video/*' : 'image/*'} capture="environment" hidden data-cam-system onChange={picked} />
      <div className="cam-top">
        <button type="button" className="cam-icon" onClick={() => finish()} aria-label={t('camera.close')}>
          <IconX size={22} />
        </button>
        {recording && (
          <span className="cam-rec tnum" role="timer" data-cam-rec>
            {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
          </span>
        )}
        {canTorch ? (
          <button type="button" className="cam-icon" data-on={torch} onClick={() => void toggleTorch()} aria-label={t('camera.torch')} aria-pressed={torch}>
            {torch ? <IconBolt size={21} /> : <IconBoltOff size={21} />}
          </button>
        ) : (
          <span className="cam-icon-spacer" />
        )}
      </div>
      <div className="cam-finder">
        <video ref={video} playsInline muted autoPlay className="cam-video" />
        {overlay?.(video.current, phase === 'live' && !busy, () => void shoot())}
        {flash > 0 && <div className="cam-flash" key={flash} aria-hidden />}
        {phase === 'starting' && (
          <div className="cam-center">
            <Loader color="white" size="sm" />
          </div>
        )}
        {phase === 'error' && (
          <div className="cam-center">
            <div className="cam-card rise-enter">
              <IconCameraOff size={30} />
              <div className="cam-card-title">{t(error === 'denied' ? 'camera.noAccess' : 'camera.noCamera')}</div>
              <Button mt="sm" radius="xl" size="md" fullWidth onClick={() => system.current?.click()}>
                {t('camera.system')}
              </Button>
              {error !== 'denied' && (
                <Button mt={6} variant="subtle" color="gray" radius="xl" fullWidth onClick={() => void start()}>
                  {t('camera.retry')}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      {canRecord && (
        <div className="cam-modes" role="radiogroup" aria-label={t('camera.mode')} data-hidden={recording || undefined}>
          {(['photo', 'video'] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} data-active={mode === m} data-cam-mode={m} disabled={recording} onClick={() => (haptic('selection'), setMode(m))}>
              {t(m === 'photo' ? 'camera.photo' : 'camera.video')}
            </button>
          ))}
        </div>
      )}
      <div className="cam-controls">
        <div className="cam-side">
          {!recording && (
            <button type="button" className="cam-icon cam-photos" onClick={() => photos.current?.click()} aria-label={t('camera.photos')}>
              <IconPhoto size={22} />
            </button>
          )}
        </div>
        {mode === 'video' ? (
          <button
            type="button"
            className="cam-shutter"
            data-mode="video"
            data-on={recording || undefined}
            onClick={() => void record()}
            disabled={phase !== 'live' || busy}
            aria-label={t(recording ? 'camera.stopVideo' : 'camera.startVideo')}
            aria-pressed={recording}
          >
            <span />
          </button>
        ) : (
          <button type="button" className="cam-shutter" onClick={() => void shoot()} disabled={phase !== 'live' || busy} aria-label={t('camera.shoot')}>
            <span />
          </button>
        )}
        <div className="cam-side cam-side-end">
          {/* v1.74: a set number to take (a card's two sides) — nothing taken yet, only × closes */}
          {burst && !(burst.max && !burst.count) && (
            <button type="button" className="cam-done" onClick={() => finish()} data-cam-done={burst.count}>
              {burst.doneLabel ?? t('camera.done')}
              {burst.count > 0 && !burst.doneLabel && <span className="cam-done-n tnum">{burst.count}</span>}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** The longest video the camera records at once: five minutes (about 110 MB — under what a note keeps, services/media.ts). */
const MAX_REC_MS = 5 * 60_000;
const REC_TYPES = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
/** The phone records video itself (MediaRecorder): the iPhone since iOS 14.3, Android, a PC. */
export function recordingAvailable(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof MediaStream !== 'undefined';
}
/** The kind of video the phone records best: MP4 on the iPhone (it plays everywhere), else WebM. */
function recordType(): string | undefined {
  return REC_TYPES.find((x) => MediaRecorder.isTypeSupported?.(x));
}
