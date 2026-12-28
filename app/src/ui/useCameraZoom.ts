import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { frameClip, stopOf, ZOOM_CROP_MAX, zoomRange, zoomStops, type ZoomRange } from '../domain/cameraZoom';
import { setCameraZoom, wideBackCamera } from './camera';
import { haptic } from './haptics';

/**
 * The zoom of the camera in the app (v1.132, note №155), as the phone's own: two fingers on the picture, and the buttons 0,5 · 1 · 2 · 3
 * (ui/LiveCamera.tsx). The camera's own zoom where it has one (a lens, the sensor — in the photo and in the video alike); none — the
 * middle of the picture closer, in photos only (`crop`). 0,5× of an iPhone is another camera of it: `toWide` changes to it once asked.
 */
export function useCameraZoom({ video, finder, crop, toWide }: { video: RefObject<HTMLVideoElement>; finder: RefObject<HTMLElement>; crop: boolean; toWide: (deviceId: string) => Promise<boolean> }) {
  const [shown, setShown] = useState(1);
  const [stops, setStops] = useState<number[]>([]);
  const r = useRef({ zoom: 1, track: undefined as MediaStreamTrack | undefined, own: undefined as ZoomRange | undefined, wide: undefined as string | undefined, busy: false, moving: false, ramp: 0, crop });
  r.current.crop = crop;
  const wideRef = useRef(toWide);
  wideRef.current = toWide;

  const range = () => r.current.own ?? { one: 1, min: 1, max: r.current.crop ? ZOOM_CROP_MAX : 1 };
  /** How many times closer the picture's middle is taken: 1 when the camera zooms itself. */
  const closer = () => (r.current.own ? 1 : r.current.zoom);
  const paint = useCallback(() => {
    const v = video.current;
    if (!v) return;
    const k = closer();
    v.style.transform = k > 1 ? `scale(${k})` : '';
    // Closer, it would fill the black beside the frame with what the photo will not have: only the frame is seen.
    v.style.clipPath = k > 1 ? frameClip(v.clientWidth, v.clientHeight, v.videoWidth, v.videoHeight, k) : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video]);
  const tellStops = useCallback(() => {
    const g = range();
    const list = zoomStops(g, !!r.current.wide);
    setStops(list.length > 1 ? list : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Asked of the camera one at a time; the newest is asked again when it answers. Refused — the picture's middle from now on. */
  const apply = useCallback(() => {
    const x = r.current;
    const { track, own } = x;
    if (!own || !track || x.busy) return;
    const want = x.zoom;
    x.busy = true;
    void setCameraZoom(track, want * own.one)
      .then(
        () => true,
        () => false,
      )
      .then((ok) => {
        if (r.current.track !== track) return;
        x.busy = false;
        if (!ok) {
          x.own = undefined;
          x.zoom = Math.min(Math.max(1, x.zoom), range().max);
          setShown(x.zoom);
          paint();
          tellStops();
        } else if (x.zoom !== want) apply();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paint, tellStops]);

  const put = useCallback(
    (z: number) => {
      const x = r.current;
      const g = range();
      const to = Math.min(g.max, Math.max(g.min, z));
      if (to === x.zoom) return;
      if (Math.floor(x.zoom + 0.001) !== Math.floor(to + 0.001)) haptic('selection');
      x.zoom = to;
      setShown(Math.round(to * 10) / 10);
      if (x.own) apply();
      else paint();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apply, paint],
  );

  /** A camera has come (or gone — none): what it can; at 1× again. */
  const attach = useCallback(
    (track?: MediaStreamTrack) => {
      const x = r.current;
      cancelAnimationFrame(x.ramp);
      x.track = track;
      x.busy = false;
      x.zoom = 1;
      x.wide = undefined;
      try {
        x.own = track && zoomRange(track.getCapabilities?.());
      } catch {
        x.own = undefined;
      }
      setShown(1);
      paint();
      if (!track) return setStops([]);
      // A camera kept from before may stand where it was left.
      const at = (track.getSettings?.() as { zoom?: number } | undefined)?.zoom;
      if (x.own && (typeof at === 'number' ? Math.abs(at - x.own.one) > 0.01 : x.own.min < 0.95)) apply();
      tellStops();
      if (range().min > 0.95)
        void wideBackCamera(track).then((id) => {
          if (r.current.track !== track || !id) return;
          x.wide = id;
          tellStops();
        });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apply, paint, tellStops],
  );

  // The picture's middle is for photos only: a video would be recorded whole — back to 1×.
  useEffect(() => {
    if (!crop && !r.current.own && r.current.zoom !== 1) {
      r.current.zoom = 1;
      setShown(1);
      paint();
    }
    if (r.current.track) tellStops();
  }, [crop, paint, tellStops]);

  const wider = useCallback(async () => {
    const x = r.current;
    if (!x.wide || x.moving) return;
    x.moving = true;
    const id = x.wide;
    try {
      // (the new camera's `attach` comes in it; then it is put as wide as it goes)
      if (await wideRef.current(id)) put(0.5);
    } finally {
      x.moving = false;
    }
  }, [put]);

  /** A button: there in a quarter of a second. */
  const go = useCallback(
    (to: number) => {
      const x = r.current;
      cancelAnimationFrame(x.ramp);
      haptic('selection');
      if (to < range().min - 0.01) return void wider();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return put(to);
      const from = x.zoom;
      const t0 = performance.now();
      const step = () => {
        const p = Math.min(1, (performance.now() - t0) / 240);
        put(p < 1 ? from * (to / from) ** (1 - (1 - p) ** 3) : to);
        if (p < 1) x.ramp = requestAnimationFrame(step);
      };
      x.ramp = requestAnimationFrame(step);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [put, wider],
  );

  // The phone turned: the frame seen is another.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const ro = new ResizeObserver(() => paint());
    ro.observe(v);
    v.addEventListener('resize', paint);
    return () => {
      ro.disconnect();
      v.removeEventListener('resize', paint);
    };
  }, [video, paint]);

  // Two fingers on the picture; the wheel on a PC.
  useEffect(() => {
    const el = finder.current;
    if (!el) return;
    const fingers = new Map<number, { x: number; y: number }>();
    let base = { span: 1, zoom: 1 };
    const span = () => {
      const [a, b] = [...fingers.values()];
      return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) {
        cancelAnimationFrame(r.current.ramp);
        base = { span: span(), zoom: r.current.zoom };
      }
    };
    const move = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size !== 2 || !r.current.track) return;
      const to = (base.zoom * span()) / base.span;
      // Pinched well under 1×: the wide camera, as its button.
      if (to < 0.8 && r.current.wide && range().min > 0.95) return void wider();
      put(to);
    };
    const up = (e: PointerEvent) => void fingers.delete(e.pointerId);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (r.current.track) put(r.current.zoom * 2 ** (-e.deltaY / 300));
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      cancelAnimationFrame(r.current.ramp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finder, put, wider]);

  /** A button that changes the camera itself (not while a video records). */
  const swaps = (stop: number) => stop < range().min - 0.01;
  return { zoom: shown, stops, on: stopOf(shown, stops), attach, go, closer, swaps };
}
