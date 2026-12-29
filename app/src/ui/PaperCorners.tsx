import { Loader } from '@mantine/core';
import { IconCheck, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { Pt, Quad } from '../domain/paperScan';
import { cardUrl } from '../services/media';
import { useHistoryLayer } from './historyLayer';
import { soundUrl } from './pictureLoad';

/*
 * «Края» (v1.67.1): the sheet's four corners on the photo, set by a person when the scan found them wrong (a white receipt on a white
 * desk, a shadow across it) — each corner dragged where the paper's corner is, a loupe above the finger shows it close; «Готово» makes
 * the scan again from them (services/paperScan.ts `keepScan` — the corners stay), «Найти сами» — found again (the way back from corners
 * set by hand), «Весь кадр» — the photo to its edges. The editor stays until the scan is made (a banner would lie under the photo's
 * view), and says there when it could not be. Corners are shares of the photo's sides: top-left, top-right, bottom-right, bottom-left.
 */

const FULL: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** The loupe: its size and how much closer it shows. */
const LOUPE = 120;
const ZOOM = 3;

export function PaperCorners({
  photoId,
  quad,
  onClose,
  onDone,
  onAgain,
}: {
  photoId: string;
  /** The corners now (shares of the photo's sides). */
  quad?: Quad;
  onClose: () => void;
  /** The scan made from the corners: true — made. */
  onDone: (q: Quad) => Promise<boolean>;
  /** «Найти сами»: the corners a person set are taken off. */
  onAgain?: () => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const release = useHistoryLayer('mgCorners', onClose);
  const close = useCallback(() => {
    release();
    onClose();
  }, [release, onClose]);
  const [src, setSrc] = useState<string>();
  const [size, setSize] = useState<{ w: number; h: number }>();
  const [q, setQ] = useState<Quad>(() => (quad ? (quad.map((p) => ({ x: clamp(p.x), y: clamp(p.y) })) as Quad) : FULL));
  const [held, setHeld] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Closed by Back or Escape while the scan is made: the scan is kept, nothing here is touched.
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);
  const run = async (job: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const ok = await job().catch(() => false);
    if (!live.current) return;
    setBusy(false);
    if (ok) close();
    else setFailed(true);
  };
  const stage = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    let alive = true;
    void soundUrl(() => cardUrl(photoId)).then((u) => alive && u && setSrc(u));
    return () => {
      alive = false;
    };
  }, [photoId]);

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close]);

  // The photo as large as the stage holds it, a margin for the corners' handles.
  const pad = 24;
  const k = size && box.w && box.h ? Math.min((box.w - pad * 2) / size.w, (box.h - pad * 2) / size.h) : 0;
  const pw = size ? size.w * k : 0;
  const ph = size ? size.h * k : 0;
  const ox = (box.w - pw) / 2;
  const oy = (box.h - ph) / 2;
  const at = (p: Pt) => ({ x: ox + p.x * pw, y: oy + p.y * ph });

  const move = (e: RPointerEvent<HTMLDivElement>) => {
    if (held === null || !pw || !ph) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = clamp((e.clientX - r.left - ox) / pw);
    const y = clamp((e.clientY - r.top - oy) / ph);
    setQ((cur) => cur.map((p, i) => (i === held ? { x, y } : p)) as Quad);
  };
  const down = (i: number) => (e: RPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setHeld(i);
  };
  const up = () => setHeld(null);

  const pts = q.map(at);
  const poly = pts.map((p) => `${p.x},${p.y}`).join(' ');
  const g = held !== null ? pts[held] : undefined;
  // The loupe away from the finger: the top corner on the other side.
  const loupeLeft = g && g.x < box.w / 2 ? box.w - LOUPE - 12 : 12;

  return createPortal(
    <div className="pd pc" role="dialog" aria-modal="true" aria-label={t('photos.cornersTitle')} data-paper-corners>
      <div className="pd-top">
        <button type="button" className="cam-icon" onClick={close} aria-label={t('camera.close')}>
          <IconX size={22} />
        </button>
        <div className="pc-title">{t('photos.cornersTitle')}</div>
        <span className="pc-gap" aria-hidden />
      </div>
      <div className="pd-stage pc-stage" ref={stage} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {src && (
          <img
            src={src}
            alt=""
            draggable={false}
            className="pc-photo"
            onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={size ? { left: ox, top: oy, width: pw, height: ph } : { opacity: 0 }}
          />
        )}
        {size && k > 0 && (
          <svg className="pc-lines" width={box.w} height={box.h} aria-hidden>
            <path d={`M${ox},${oy}h${pw}v${ph}h${-pw}z M${pts.map((p) => `${p.x},${p.y}`).join(' L')} z`} fillRule="evenodd" className="pc-shade" />
            <polygon points={poly} className="pc-edge" />
          </svg>
        )}
        {size &&
          k > 0 &&
          pts.map((p, i) => (
            <span
              key={i}
              className="pc-handle"
              data-corner={i}
              data-held={held === i || undefined}
              style={{ left: p.x, top: p.y }}
              onPointerDown={down(i)}
              role="slider"
              aria-label={`${t('photos.corners')} ${i + 1}`}
              aria-valuetext={`${Math.round(q[i].x * 100)}%, ${Math.round(q[i].y * 100)}%`}
            />
          ))}
        {g && src && (
          <span
            className="pc-loupe"
            aria-hidden
            style={{
              left: loupeLeft,
              backgroundImage: `url("${src}")`,
              backgroundSize: `${pw * ZOOM}px ${ph * ZOOM}px`,
              backgroundPosition: `${LOUPE / 2 - (g.x - ox) * ZOOM}px ${LOUPE / 2 - (g.y - oy) * ZOOM}px`,
            }}
          />
        )}
      </div>
      <div className="pd-tools pc-tools">
        <button type="button" className="viewer-pill pc-pill" onClick={() => setQ(FULL)} data-corners-whole>
          {t('photos.cornersWhole')}
        </button>
        {onAgain && (
          <button type="button" className="viewer-pill pc-pill" disabled={busy} onClick={() => void run(onAgain)} data-corners-again>
            {t('photos.cornersAgain')}
          </button>
        )}
      </div>
      {failed && (
        <div className="pc-failed" role="alert" data-corners-failed>
          {t('photos.cornersFailed')}
        </div>
      )}
      <div className="pd-foot" data-done>
        <button
          type="button"
          className="pd-send pc-done"
          disabled={!size || busy}
          aria-label={t('common.done')}
          aria-busy={busy || undefined}
          data-corners-done
          onClick={() => void run(() => onDone(q))}
        >
          {busy ? <Loader size={22} color="dark" /> : <IconCheck size={24} stroke={2.4} />}
        </button>
      </div>
    </div>,
    document.body,
  );
}
