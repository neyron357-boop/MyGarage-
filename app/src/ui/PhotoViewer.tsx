import { Loader, Menu } from '@mantine/core';
import { IconCamera, IconChevronLeft, IconChevronRight, IconDots, IconDownload, IconMinus, IconPhoto, IconPhotoOff, IconPlus, IconRotate, IconRotateClockwise, IconShare2, IconTrash, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../db/db';
import { formatDateTime } from '../domain/dates';
import { cardUrl, forgetMediaUrl, mediaBlob, mediaSrc, mediaUrl } from '../services/media';
import { usePhone } from './hooks';
import { useHistoryLayer, useLockScroll } from './historyLayer';
import { useLongPress } from './longPress';
import type { usePhotoPick } from './photoPick';
import { soundUrl } from './pictureLoad';
import { canShareFile, shareOrDownload } from './share';
import { PRODUCT_FILE } from '../product';

export interface ViewerItem {
  id: string;
  title?: string;
  caption?: ReactNode;
  /** A photo not stored yet (picked, not saved): shown from this address instead of the media store. */
  src?: string;
  /** Its small preview (a WhatsApp photo's own): a PC's strip of the photos under the view (v1.58.1, the WhatsApp audit М4). */
  thumb?: string;
  /** Not a photo of the garage — the model's example (v1.115, №129): only looked at, never shared or saved from here. */
  example?: boolean;
}

/** What the phone's row at the foot can do with the photo shown (v1.155, `hand`). */
export interface ViewerHand {
  /** Taken again: a tap — the camera, a hold — the phone's photos (the same are a word in «…»). None — only looked at. */
  pick?: ReturnType<typeof usePhotoPick>;
  /** Nothing of the garage's own here yet (the model's example): «Снять», not «Переснять». */
  first?: boolean;
  /** «Удалить» in «…»; none — it is not taken off here. */
  onDelete?: () => void;
}

/** The photo as a file, read ahead: sharing must start right in the tap (iOS refuses it after a wait). */
function usePhotoFile(item?: ViewerItem) {
  const [file, setFile] = useState<File>();
  useEffect(() => {
    let alive = true;
    setFile(undefined);
    if (!item) return;
    // Запись 08/12: «Поделиться» у фото машины было серым, пока оригинал шёл с сервера (3–4 с через туннель) — 10 касаний в
    // пустую кнопку. Карточка (1080), что уже на телефоне, — файл сразу; оригинал заменит её, когда придёт.
    if (!item.src)
      void db.mediaBlobs
        .get(item.id)
        .then((rec) => {
          if (!alive || !rec?.card || rec.blob) return;
          setFile((f) => f ?? new File([rec.card!], `${PRODUCT_FILE}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}-${item.id.slice(0, 4)}.jpg`, { type: rec.card!.type || 'image/jpeg' }));
        })
        .catch(() => undefined);
    // After the photo itself (v0.42.3): the copy to share does not take its bandwidth — and by then it is mostly in the
    // browser's cache already.
    const wait = new Promise((r) => window.setTimeout(r, 1200));
    const load = wait.then(() => (alive ? (item.src ? fetch(item.src).then((r) => r.blob()) : mediaBlob(item.id)) : undefined));
    void load
      .then((blob) => {
        if (!alive || !blob) return;
        const ext = blob.type === 'image/png' ? 'png' : blob.type === 'application/pdf' ? 'pdf' : blob.type.startsWith('video/') ? 'mp4' : 'jpg';
        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
        setFile(new File([blob], `${PRODUCT_FILE}-${stamp}-${item.id.slice(0, 4)}.${ext}`, { type: blob.type || 'image/jpeg' }));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [item?.id, item?.src]);
  return file;
}

/**
 * Share or save the photo shown: the phone's share sheet (on an iPhone it has "Save Image" — to the
 * Photos app — and WhatsApp, Telegram, AirDrop…); where files cannot be shared, the file is downloaded.
 */
function ShareButton({ item }: { item?: ViewerItem }) {
  const { t } = useTranslation();
  const file = usePhotoFile(item);
  const canShare = canShareFile(file);
  return (
    <button
      type="button"
      className="cam-icon"
      disabled={!file}
      aria-label={canShare ? t('photos.share') : t('photos.save')}
      onClick={() => file && shareOrDownload(file)}
    >
      {canShare || !file ? <IconShare2 size={21} /> : <IconDownload size={21} />}
    </button>
  );
}

/**
 * The address of a stored photo: the small picture first (instant), the full one as soon as it is read. Until
 * a new photo is read, the one before is still given (with its id) — the viewer decides whether to show it. No address
 * (`url` empty) when none of them could be had. Every address is tried before it is shown (v1.126, note №147) — one made here too:
 * a broken picture never comes on the screen. `failed` — one that broke while shown: read again, twice at most.
 */
function useFullUrl(id?: string) {
  const [shown, setShown] = useState<{ id: string; url?: string; rank: number }>();
  const [again, setAgain] = useState(0);
  const tries = useRef({ id, n: 0 });
  if (tries.current.id !== id) tries.current = { id, n: 0 };
  const failed = (url: string) => {
    forgetMediaUrl(url);
    const more = !!id && ++tries.current.n <= 2;
    setShown((s) => (s?.url !== url ? s : more ? undefined : { id: s.id, rank: -1 }));
    if (more) setAgain((n) => n + 1);
  };
  useEffect(() => {
    let alive = true;
    if (!id) return;
    let got = false;
    // Only ever sharper: the preview (0), the card (1), the original (2) — whichever comes first.
    const better = (u: string | undefined, rank: number) => {
      if (!alive || !u) return;
      got = true;
      setShown((s) => (s?.id === id && s.url && s.rank >= rank ? s : { id, url: u, rank }));
    };
    const small = soundUrl(() => mediaUrl(id, true)).then((u) => better(u, 0));
    // v0.41.3: the card (1080 px — about the screen's own) next, then the original once it is in — never a frame
    // emptied while it comes.
    const card = soundUrl(() => cardUrl(id)).then((u) => better(u, 1));
    // v0.59.4 (the user's screenshot: a broken «?» on the whole screen): the server's original only once it has come —
    // with the server out of reach the viewer had put its address over the card this phone keeps.
    const sharp = soundUrl(() => mediaSrc(id)).then((u) => better(u, 2));
    void Promise.allSettled([small, card, sharp]).then(() => {
      if (alive && !got) setShown({ id, rank: -1 });
    });
    return () => {
      alive = false;
    };
  }, [id, again]);
  return { shown, failed };
}

/**
 * When the photo was taken (v0.88, the owner: «зафиксируйте дату фотографии — фактическую дату, когда я фотографирую
 * автомобиль»): its own moment (its Exif, kept with it — services/media.ts), else when it was added. None for a picture
 * not stored yet.
 */
function usePhotoMoment(id: string | undefined, stored: boolean): string | undefined {
  const [at, setAt] = useState<{ id: string; at?: string }>();
  useEffect(() => {
    if (!id || !stored) return undefined;
    let alive = true;
    void db.media
      .get(id)
      .then((m) => alive && setAt({ id, at: m?.takenAt ?? m?.createdAt }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, stored]);
  return at && at.id === id ? at.at : undefined;
}

/** A photo turned on screen while its turned copy is being saved: by how much, scaled to fit as it will. */
interface Turn {
  id: string;
  deg: number;
  fit: number;
}

type Pt = { x: number; y: number };
type View = { scale: number; x: number; y: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const SLIDE_MS = 220;
/** How close a photo comes (v1.98: an invoice's small print on a PC — six times its fitted size). */
const MAX_ZOOM = 6;
/** One step of «＋» / «−» and of the keys. */
const ZOOM_STEP = 1.25;

/**
 * Full-screen photo viewer, like the phone's gallery: swipe between photos, pinch or double-tap to
 * zoom, drag down to close, tap to hide the bars. Back closes it too. With `onRotate` the photo can be
 * turned (a quarter to the left a tap, as in the phone's Photos): it turns at once, and its turned copy —
 * a new photo in its place — takes over when it is saved.
 *
 * v1.155 (the owner's choice of №29, «Одна рука»): with `hand`, on a phone all of it is at the foot, under the thumb — close, turn (a tap —
 * left, a hold — right), the camera, share, «…» — and the top only says what the photo is. A PC keeps its bar and `actions`.
 */
export function PhotoViewer({
  items,
  index,
  onIndex,
  onClose,
  actions,
  hand: handOf,
  note,
  onRotate,
  paused: pausedByLayer,
  typing,
}: {
  items: ViewerItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  actions?: (item: ViewerItem) => ReactNode;
  /** A phone: these at the foot in one row, in place of `actions` and the top's buttons. */
  hand?: (item: ViewerItem) => ViewerHand;
  /** What was just done to the photo, with its way back («Фото заменено · Вернуть») — over the foot. */
  note?: ReactNode;
  /** Saves the photo turned a quarter (−90 — to the left); the item then comes back as a new photo (a new id). */
  onRotate?: (item: ViewerItem, turn: 90 | -90) => Promise<unknown>;
  /** A layer over the viewer has the keys (v0.64: outlining a diagram) — Escape and the arrows are its. */
  paused?: boolean;
  /**
   * A field of the view's own is being typed into (v0.73: the VIN by hand, looking at the photo): the view keeps within
   * what the phone's keyboard leaves (the photo above the field), its bars stay, a drag down does not close it, and its
   * keys are the field's.
   */
  typing?: boolean;
}) {
  const { t } = useTranslation();
  const [menu, setMenu] = useState(false);
  // (The Escape that closes «…» is not the view's too: it reaches the window when the menu has gone already.)
  const menuShut = useRef(0);
  const paused = pausedByLayer || typing || menu;
  const item = items[index];
  const phone = usePhone();
  // (Typing the VIN: the bar at the top as it was — its × is what closes the view over the keyboard.)
  const hand = phone && !typing && item ? handOf?.(item) : undefined;
  const strip = items.length > 1 && items.length <= 300 && items.every((it) => !!it.thumb) && document.documentElement.classList.contains('desk');
  const { shown: stored, failed } = useFullUrl(item?.src ? undefined : item?.id);
  const moment = usePhotoMoment(item?.id, !item?.src);
  const [turn, setTurn] = useState<Turn | null>(null);
  // The photo being turned: the button waits until its turned copy is here (a new id in its place).
  const [turning, setTurning] = useState<string | null>(null);
  // This photo; or, while it is being turned, the one before it (turned on screen) until the new one is read.
  const pic = item?.src
    ? { id: item.id, url: item.src }
    : stored && (stored.id === item?.id || (turn && stored.id === turn.id && turning === turn.id))
      ? stored
      : undefined;
  const [broken, setBroken] = useState<string>();
  const url = broken && pic?.url === broken ? undefined : pic?.url;
  // Neither here nor on the server (out of reach): a quiet mark, not a broken picture or a spinner for ever.
  const none = !!pic && !url;
  const turned = turn && pic && turn.id === pic.id ? turn : null;
  const stage = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [slide, setSlide] = useState({ x: 0, y: 0, animate: true });
  const [chrome, setChrome] = useState(true);
  const pointers = useRef(new Map<number, Pt>());
  const gesture = useRef<{ start: Pt; view: View; pinch?: { d: number; mid: Pt }; axis?: 'x' | 'y'; moved: boolean; t: number } | null>(null);
  const lastTap = useRef(0);
  const busy = useRef(false);
  // v1.98 (the owner's note #92, a PC: «добавить способ увеличить изображения»): the wheel (and a touchpad's pinch) brings the photo
  // closer where the mouse is, «− 100 % ＋» under it, the keys + − 0; dragged when closer. While the wheel turns — no easing.
  const desk = document.documentElement.classList.contains('desk');
  const [wheeling, setWheeling] = useState(false);
  const wheelEnd = useRef(0);

  // Page underneath stays put; Back and Escape close the viewer.
  useLockScroll();
  const release = useHistoryLayer('mgViewer', onClose);
  const close = useCallback(() => {
    release();
    onClose();
  }, [release, onClose]);
  const closeRef = useRef(close);
  closeRef.current = close;

  // Photos removed while open: stay on the nearest one, close when none is left.
  useEffect(() => {
    if (items.length === 0) closeRef.current();
    else if (index >= items.length) onIndex(items.length - 1);
  }, [items.length, index, onIndex]);

  /** Slide the current photo out and the next one in from the other side. */
  const go = useCallback(
    (d: 1 | -1) => {
      const n = index + d;
      if (busy.current || n < 0 || n >= items.length) return;
      busy.current = true;
      const w = stage.current?.clientWidth ?? window.innerWidth;
      setSlide({ x: -d * w, y: 0, animate: true });
      window.setTimeout(() => {
        setView({ scale: 1, x: 0, y: 0 });
        onIndex(n);
        setSlide({ x: d * w * 0.35, y: 0, animate: false });
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            setSlide({ x: 0, y: 0, animate: true });
            busy.current = false;
          }),
        );
      }, SLIDE_MS * 0.7);
    },
    [index, items.length, onIndex],
  );

  useEffect(() => {
    if (paused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || performance.now() - menuShut.current < 100) return;
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
      // v1.98 (#92): + − 0 on a PC — closer, further, the whole photo (Ctrl with them is the browser's own)
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === '+' || e.key === '=') zoomRef.current((sc) => sc * ZOOM_STEP);
        else if (e.key === '-' || e.key === '_') zoomRef.current((sc) => sc / ZOOM_STEP);
        else if (e.key === '0') setView({ scale: 1, x: 0, y: 0 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, paused]);

  // The turned copy is here and read: the button may turn it again.
  useEffect(() => {
    if (turning && item?.id !== turning && stored?.id === item?.id) setTurning(null);
  }, [turning, item?.id, stored?.id]);

  /** A quarter at once — to the left, or to the right (scaled to fit as the turned copy will be), the copy saved meanwhile. */
  const rotate = (by: 90 | -90 = -90) => {
    if (!onRotate || !item || item.src || turning) return;
    const id = item.id;
    const deg = (turn?.id === id ? turn.deg : 0) + by;
    const el = img.current;
    const box = stage.current;
    const quarter = Math.abs(deg / 90) % 2 === 1;
    const fit = quarter && el?.offsetWidth && el.offsetHeight && box ? Math.min(box.clientWidth / el.offsetHeight, box.clientHeight / el.offsetWidth) : 1;
    setView({ scale: 1, x: 0, y: 0 });
    setTurn({ id, deg, fit });
    setTurning(id);
    onRotate(item, by).then(
      // Should the photo not come back as a new one, the button is not kept waiting.
      () => window.setTimeout(() => setTurning((x) => (x === id ? null : x)), 4000),
      () => {
        setTurning(null);
        setTurn(null);
      },
    );
  };

  const turnHold = useLongPress(() => rotate(90));

  const clampView = (v: View): View => {
    const box = stage.current?.getBoundingClientRect();
    if (!box || v.scale <= 1.01) return { scale: 1, x: 0, y: 0 };
    const scale = Math.min(MAX_ZOOM, v.scale);
    // v1.98: by the photo's own size — a tall photo in a wide window is not dragged off the screen sideways (the stage's size let it)
    const w = img.current?.offsetWidth || box.width;
    const h = img.current?.offsetHeight || box.height;
    const mx = Math.max(0, (w * scale - box.width) / 2);
    const my = Math.max(0, (h * scale - box.height) / 2);
    return { scale, x: Math.max(-mx, Math.min(mx, v.x)), y: Math.max(-my, Math.min(my, v.y)) };
  };
  /** Closer or further, the point under the mouse staying under it (none — the middle). */
  const zoomAt = (to: (scale: number) => number, at?: Pt) =>
    setView((v) => {
      const box = stage.current?.getBoundingClientRect();
      if (!box) return v;
      const scale = Math.max(1, Math.min(MAX_ZOOM, to(v.scale)));
      const px = at ? at.x - (box.left + box.width / 2) : 0;
      const py = at ? at.y - (box.top + box.height / 2) : 0;
      return clampView({ scale, x: px - (scale * (px - v.x)) / v.scale, y: py - (scale * (py - v.y)) / v.scale });
    });
  const zoomRef = useRef(zoomAt);
  zoomRef.current = zoomAt;
  const has = !!item;
  useEffect(() => {
    const el = stage.current;
    if (!el || paused) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      // a touchpad's pinch comes as a wheel with Ctrl, in small steps
      const k = e.ctrlKey ? 0.01 : 0.0015;
      const by = Math.exp(-e.deltaY * unit * k);
      setWheeling(true);
      window.clearTimeout(wheelEnd.current);
      wheelEnd.current = window.setTimeout(() => setWheeling(false), 160);
      zoomRef.current((sc) => sc * by, { x: e.clientX, y: e.clientY });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      window.clearTimeout(wheelEnd.current);
    };
  }, [paused, has]);

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('button, .viewer-zoom')) return;
    stage.current?.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      gesture.current = { start: pts[0], view, pinch: { d: dist(pts[0], pts[1]), mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 } }, moved: true, t: Date.now() };
      setSlide({ x: 0, y: 0, animate: true });
    } else if (pts.length === 1) {
      gesture.current = { start: pts[0], view, moved: false, t: Date.now() };
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g || busy.current) return;
    const pts = [...pointers.current.values()];
    if (g.pinch && pts.length >= 2) {
      const d = dist(pts[0], pts[1]);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const scale = Math.max(1, Math.min(MAX_ZOOM, (g.view.scale * d) / g.pinch.d));
      setView(clampView({ scale, x: g.view.x + (mid.x - g.pinch.mid.x), y: g.view.y + (mid.y - g.pinch.mid.y) }));
      return;
    }
    const dx = e.clientX - g.start.x;
    const dy = e.clientY - g.start.y;
    if (!g.moved && Math.hypot(dx, dy) > 8) g.moved = true;
    if (!g.moved) return;
    if (g.view.scale > 1) {
      setView(clampView({ scale: g.view.scale, x: g.view.x + dx, y: g.view.y + dy }));
      return;
    }
    if (!g.axis) g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (g.axis === 'x') {
      // Resistance past the first and the last photo.
      const edge = (dx > 0 && index === 0) || (dx < 0 && index === items.length - 1) ? 0.3 : 1;
      setSlide({ x: dx * edge, y: 0, animate: false });
    } else {
      setSlide({ x: 0, y: dy > 0 ? dy : dy * 0.25, animate: false });
    }
  };

  const onUp = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) {
      // One finger left after a pinch: carry on as a pan from here.
      const rest = [...pointers.current.values()][0];
      gesture.current = { start: rest, view, moved: true, t: Date.now() };
      return;
    }
    gesture.current = null;
    if (!g) return;
    if (!g.moved) {
      const now = Date.now();
      if (now - lastTap.current < 300) {
        // Double tap: zoom in where tapped, or back to the whole photo.
        lastTap.current = 0;
        const box = stage.current?.getBoundingClientRect();
        if (view.scale > 1 || !box) setView({ scale: 1, x: 0, y: 0 });
        else setView(clampView({ scale: 2.5, x: (box.left + box.width / 2 - e.clientX) * 1.5, y: (box.top + box.height / 2 - e.clientY) * 1.5 }));
      } else {
        lastTap.current = now;
        window.setTimeout(() => {
          if (lastTap.current === now) setChrome((c) => !c);
        }, 300);
      }
      return;
    }
    if (g.view.scale > 1) return;
    const fast = Date.now() - g.t < 260;
    if (g.axis === 'y') {
      // (Typing the VIN: a drag down only pulls the photo, it does not throw what was typed away.)
      if (!typing && (slide.y > 140 || (fast && slide.y > 50))) return close();
      setSlide({ x: 0, y: 0, animate: true });
      return;
    }
    const w = stage.current?.clientWidth ?? window.innerWidth;
    const limit = fast ? 30 : w * 0.22;
    const dir = slide.x < -limit ? 1 : slide.x > limit ? -1 : 0;
    if (dir && index + dir >= 0 && index + dir < items.length) go(dir as 1 | -1);
    else setSlide({ x: 0, y: 0, animate: true });
  };

  if (!item) return null;
  const acts = actions?.(item);
  const fade = slide.y > 0 ? Math.max(0.3, 1 - slide.y / 420) : 1;
  const shrink = slide.y > 0 ? Math.max(0.82, 1 - slide.y / 1400) : 1;
  return createPortal(
    <div className="viewer" role="dialog" aria-modal="true" aria-label={item.title} style={{ background: `rgba(0, 0, 0, ${fade})` }} data-chrome={(chrome || !!typing) && slide.y === 0} data-typing={typing || undefined}>
      <div className="viewer-top" data-hand={!!hand || undefined}>
        {/* Both sides as wide, so the title stays in the middle. */}
        {!hand && (
          <div className="viewer-side">
            <button type="button" className="cam-icon" onClick={() => close()} aria-label={t('camera.close')}>
              <IconX size={22} />
            </button>
            {onRotate && <span className="cam-icon-spacer" aria-hidden />}
            {onRotate && !phone && <span className="cam-icon-spacer" aria-hidden />}
          </div>
        )}
        <div className="cam-title">
          {item.title && <div className="cam-title-main">{item.title}</div>}
          {(items.length > 1 || moment) && (
            <div className="cam-title-sub tnum" data-photo-moment={moment}>
              {[moment ? formatDateTime(moment) : '', items.length > 1 ? t('camera.of', { n: index + 1, total: items.length }) : ''].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
        {!hand && (
          <div className="viewer-side">
            {onRotate && (
              <button type="button" className="cam-icon viewer-turn" onClick={() => rotate()} disabled={!!turning || !!item.src} aria-label={t('photos.rotate')}>
                <IconRotate size={21} />
              </button>
            )}
            {/* v1.155: to the right too — a PC has no hold to hide it under */}
            {onRotate && !phone && (
              <button type="button" className="cam-icon viewer-turn" onClick={() => rotate(90)} disabled={!!turning || !!item.src} aria-label={t('photos.rotateRight')} data-turn-right>
                <IconRotateClockwise size={21} />
              </button>
            )}
            {item.example ? <span className="cam-icon-spacer" aria-hidden /> : <ShareButton item={item} />}
          </div>
        )}
      </div>
      <div className="viewer-stage" ref={stage} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} data-zoomed={view.scale > 1 || undefined}>
        <div className="viewer-slide" data-animate={slide.animate} style={{ transform: `translate3d(${slide.x}px, ${slide.y}px, 0) scale(${shrink})` }}>
          {url ? (
            <img
              key={pic?.id}
              ref={img}
              src={url}
              alt=""
              draggable={false}
              className="viewer-img"
              data-given={item.src ? '' : undefined}
              onError={() => (item.src ? setBroken(item.src) : failed(url))}
              data-animate={!gesture.current && !wheeling}
              style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale * (turned?.fit ?? 1)}) rotate(${turned?.deg ?? 0}deg)` }}
            />
          ) : none ? (
            <IconPhotoOff size={44} stroke={1.5} className="viewer-none" aria-hidden />
          ) : (
            <Loader color="white" className="viewer-wait" />
          )}
        </div>
        {index > 0 && (
          <button type="button" className="viewer-nav prev" onClick={() => go(-1)} aria-label={t('common.back')}>
            <IconChevronLeft size={26} />
          </button>
        )}
        {index < items.length - 1 && (
          <button type="button" className="viewer-nav next" onClick={() => go(1)} aria-label={t('common.next')}>
            <IconChevronRight size={26} />
          </button>
        )}
        {/* v1.98 (#92): a PC — closer and further by the mouse, as the PDF view's own */}
        {desk && url && (
          <div className="pdfv-zoom viewer-zoom" data-viewer-zoom>
            <button type="button" className="cam-icon" onClick={() => zoomAt((sc) => sc / ZOOM_STEP)} disabled={view.scale <= 1.001} aria-label={t('pdfView.further')}>
              <IconMinus size={18} />
            </button>
            <button type="button" className="pdfv-zoom-n tnum" onClick={() => setView({ scale: 1, x: 0, y: 0 })} aria-label={t('photos.zoomFit')} data-viewer-zoom-n>
              {Math.round(view.scale * 100)} %
            </button>
            <button type="button" className="cam-icon" onClick={() => zoomAt((sc) => sc * ZOOM_STEP)} disabled={view.scale >= MAX_ZOOM - 0.001} aria-label={t('pdfView.closer')}>
              <IconPlus size={18} />
            </button>
          </div>
        )}
      </div>
      {/* A PC (v1.58.1, М4): the photos in a strip under the view, as WhatsApp Web's — a click, that photo; ← → as before. */}
      {strip && (
        <div className="viewer-strip" data-viewer-strip>
          {items.map((it, i) => (
            <button key={it.id} type="button" className="viewer-strip-tile" data-active={i === index} ref={i === index ? (el) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) : undefined} aria-label={String(i + 1)} onClick={() => i !== index && onIndex(i)}>
              <img src={it.thumb} alt="" />
            </button>
          ))}
        </div>
      )}
      {(item.caption || actions || hand) && (
        <div className="viewer-bottom" data-hand={!!hand || undefined} data-bare={(!!hand && !item.caption && !acts) || undefined}>
          {note && !typing && <div className="viewer-note">{note}</div>}
          {item.caption && <div className="viewer-caption">{item.caption}</div>}
          {/* Typing in the view's own field (v0.73): the field alone at the foot. */}
          {acts && !typing && <div className="viewer-actions">{acts}</div>}
          {hand && (
            <div className="viewer-hand" data-viewer-hand>
              <button type="button" className="cam-icon" onClick={() => close()} aria-label={t('camera.close')}>
                <IconX size={22} />
              </button>
              {onRotate ? (
                <button type="button" className="cam-icon viewer-turn" {...turnHold.handlers} onClick={() => !turnHold.consumeClick() && rotate()} disabled={!!turning || !!item.src} aria-label={t('photos.rotate')}>
                  <IconRotate size={22} />
                </button>
              ) : (
                <span className="viewer-hand-gap" aria-hidden />
              )}
              {hand.pick ? (
                <button type="button" className="viewer-shot" {...hand.pick.handlers} onClick={() => !hand.pick!.consumeClick() && hand.pick!.camera()} aria-label={t(hand.first ? 'job.takePhoto' : 'job.retakePhoto')} data-viewer-shot>
                  <IconCamera size={30} stroke={1.9} />
                </button>
              ) : (
                <span className="viewer-hand-gap" aria-hidden />
              )}
              {item.example ? <span className="viewer-hand-gap" aria-hidden /> : <ShareButton item={item} />}
              {hand.pick || hand.onDelete ? (
                // What a hold hides is a word here: nothing is found only by holding.
                <Menu opened={menu} onChange={(on) => { if (!on) menuShut.current = performance.now(); setMenu(on); }} position="top-end" offset={20} width={236} shadow="md" radius="lg" zIndex={420}>
                  <Menu.Target>
                    <button type="button" className="cam-icon" aria-label={t('nav.more')} data-viewer-more>
                      <IconDots size={22} />
                    </button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    {hand.pick && (
                      <Menu.Item leftSection={<IconPhoto size={20} stroke={1.9} />} onClick={hand.pick.gallery} data-viewer-gallery>
                        {t('job.fromPhotos')}
                      </Menu.Item>
                    )}
                    {onRotate && (
                      <Menu.Item leftSection={<IconRotateClockwise size={20} stroke={1.9} />} onClick={() => rotate(90)} disabled={!!turning} data-viewer-right>
                        {t('photos.rotateRight')}
                      </Menu.Item>
                    )}
                    {hand.onDelete && (
                      <Menu.Item color="red" leftSection={<IconTrash size={20} stroke={1.9} />} onClick={hand.onDelete} data-viewer-delete>
                        {t('common.delete')}
                      </Menu.Item>
                    )}
                  </Menu.Dropdown>
                </Menu>
              ) : (
                <span className="viewer-hand-gap" aria-hidden />
              )}
            </div>
          )}
        </div>
      )}
      {/* «…» is open: a tap anywhere on the view only closes it. */}
      {menu && <div className="viewer-veil" aria-hidden />}
    </div>,
    document.body,
  );
}
