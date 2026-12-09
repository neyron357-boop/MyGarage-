import { Loader } from '@mantine/core';
import { IconArrowBackUp, IconArrowUpRight, IconCircle, IconPencil, IconPhotoOff, IconSend, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { DRAW_COLORS, DRAW_TOOLS, markWidth, paintMarks, tooSmall, type DrawMark, type DrawTool, type Pt } from './drawMarks';
import { haptic } from './haptics';
import { useHistoryLayer } from './historyLayer';

const TOOL_ICON = { pen: IconPencil, arrow: IconArrowUpRight, oval: IconCircle } as const;
/** The photo that goes: no longer side than this (a phone's camera photo is 4000 px; WhatsApp takes 1600–2560). */
const SENT_SIDE = 2560;

interface Pic {
  url: string;
  bitmap: ImageBitmap;
  w: number;
  h: number;
}

/**
 * Drawing on a photo, then sending it to the chat it came from (v1.60.1, feedback #46, the owner: «добавить для фотографий
 * возможность нарисовать, вставить отметку и отправить в текущем чате») — as WhatsApp's own editor before a photo goes: a pen, an
 * arrow, a circle in five colours, «Отменить» (Ctrl+Z), a caption, «Отправить». The marks are kept in the photo's pixels
 * (ui/drawMarks.ts): drawn on the screen scaled, into the sent copy at its size. Nothing goes without the «Отправить» pressed.
 * Over the photo's view (z-index above it); Back and Escape close only this.
 */
export function PhotoDraw({ load, title, onClose, onSend }: { load: () => Promise<Blob | undefined>; title?: string; onClose: () => void; onSend: (file: File, caption: string) => Promise<unknown> }) {
  const { t } = useTranslation();
  const [pic, setPic] = useState<Pic | 'failed' | null>(null);
  const [marks, setMarks] = useState<DrawMark[]>([]);
  const [tool, setTool] = useState<DrawTool>('pen');
  const [color, setColor] = useState<string>(DRAW_COLORS[0].css);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [scale, setScale] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ id: number; mark: DrawMark } | null>(null);
  const frame = useRef(0);

  const release = useHistoryLayer('mgDraw', onClose);
  const close = useCallback(() => {
    release();
    onClose();
  }, [release, onClose]);

  // The photo itself, as a picture the canvas may read (a file's bytes, not the server's address: a picture from another
  // address could be drawn, never sent).
  useEffect(() => {
    let alive = true;
    let made: Pic | undefined;
    void load()
      .then(async (blob) => {
        if (!blob) throw new Error('no file');
        const bitmap = await createImageBitmap(blob);
        made = { url: URL.createObjectURL(blob), bitmap, w: bitmap.width, h: bitmap.height };
        if (alive) setPic(made);
        else {
          URL.revokeObjectURL(made.url);
          bitmap.close();
        }
      })
      .catch(() => alive && setPic('failed'));
    return () => {
      alive = false;
      if (made) {
        URL.revokeObjectURL(made.url);
        made.bitmap.close();
      }
    };
  }, [load]);

  // The photo as large as the stage holds it.
  const ready = pic && pic !== 'failed' ? pic : null;
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el || !ready) return undefined;
    const fit = () => {
      const cs = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setScale(Math.max(0, Math.min(w / ready.w, h / ready.h)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready]);

  const paint = useCallback(() => {
    const c = canvas.current;
    if (!c || !ready || !scale) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(ready.w * scale * dpr);
    const h = Math.round(ready.h * scale * dpr);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    paintMarks(ctx, live.current ? [...marks, live.current.mark] : marks, scale * dpr);
  }, [ready, scale, marks]);
  useLayoutEffect(paint, [paint]);
  const paintSoon = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      paint();
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  /** Where the pointer is, in the photo's pixels. */
  const at = (e: React.PointerEvent): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * (ready?.w ?? 0), y: ((e.clientY - r.top) / r.height) * (ready?.h ?? 0) };
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready || busy || live.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = at(e);
    live.current = { id: e.pointerId, mark: { tool, color, width: markWidth(ready.w, ready.h), pts: tool === 'pen' ? [p] : [p, p] } };
    paintSoon();
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    const p = at(e);
    const pts = l.mark.pts;
    if (l.mark.tool === 'pen') {
      const last = pts[pts.length - 1];
      // (Closer than a screen pixel to the last point: nothing new to draw.)
      if (Math.hypot(p.x - last.x, p.y - last.y) * scale < 1) return;
      pts.push(p);
    } else pts[1] = p;
    paintSoon();
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    live.current = null;
    if (e.type === 'pointercancel' || tooSmall(l.mark)) return paintSoon();
    haptic('light');
    setMarks((m) => [...m, l.mark]);
  };
  const undo = useCallback(() => {
    if (live.current) return;
    setMarks((m) => m.slice(0, -1));
  }, []);

  const send = async () => {
    if (!ready || !marks.length || busy) return;
    setBusy(true);
    try {
      const k = Math.min(1, SENT_SIDE / Math.max(ready.w, ready.h));
      const out = document.createElement('canvas');
      out.width = Math.round(ready.w * k);
      out.height = Math.round(ready.h * k);
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(ready.bitmap, 0, 0, out.width, out.height);
      paintMarks(ctx, marks, k);
      const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/jpeg', 0.9));
      if (!blob) throw new Error('no picture');
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      await onSend(new File([blob], `photo-${stamp}.jpg`, { type: 'image/jpeg' }), caption.trim());
      haptic('success');
      close();
    } catch {
      setBusy(false);
    }
  };
  const sendRef = useRef(send);
  sendRef.current = send;

  // Escape closes this (the view under it waits); Ctrl+Z takes the last mark back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // (Stopped here: the view under it, a sheet's Escape, the desk's Ctrl+Z «Отменить» of the last action are not this one's.)
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && !(e.target instanceof HTMLInputElement && e.target.value)) {
        e.preventDefault();
        e.stopPropagation();
        undo();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close, undo]);

  return createPortal(
    <div className="pd" role="dialog" aria-modal="true" aria-label={t('draw.title')} data-photo-draw>
      <div className="pd-top">
        <button type="button" className="cam-icon" onClick={close} aria-label={t('camera.close')}>
          <IconX size={22} />
        </button>
        <div className="pd-tools" role="radiogroup" aria-label={title || t('draw.title')}>
          {DRAW_TOOLS.map((k) => {
            const I = TOOL_ICON[k];
            return (
              <button key={k} type="button" role="radio" aria-checked={tool === k} className="cam-icon" data-on={tool === k} aria-label={t(`draw.${k}`)} onClick={() => setTool(k)} data-draw-tool={k}>
                <I size={21} stroke={2} />
              </button>
            );
          })}
        </div>
        <button type="button" className="cam-icon" onClick={undo} disabled={!marks.length} aria-label={t('draw.undo')} data-draw-undo>
          <IconArrowBackUp size={21} />
        </button>
      </div>
      <div className="pd-stage" ref={stage}>
        {ready ? (
          <div className="pd-pic" style={{ width: ready.w * scale, height: ready.h * scale }}>
            <img src={ready.url} alt="" draggable={false} />
            <canvas ref={canvas} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} data-draw-canvas />
          </div>
        ) : pic === 'failed' ? (
          <div className="pd-none" role="status">
            <IconPhotoOff size={40} stroke={1.5} aria-hidden />
            <span>{t('draw.loadFailed')}</span>
          </div>
        ) : (
          <Loader color="white" />
        )}
      </div>
      <div className="pd-colors" role="radiogroup" aria-label={t('draw.title')}>
        {DRAW_COLORS.map((c) => (
          <button key={c.key} type="button" role="radio" aria-checked={color === c.css} className="pd-color" data-on={color === c.css || undefined} style={{ '--sw': c.css } as React.CSSProperties} aria-label={t(`draw.colors.${c.key}`)} onClick={() => setColor(c.css)} data-draw-color={c.key} />
        ))}
      </div>
      <div className="pd-foot">
        <input
          className="pd-caption"
          value={caption}
          onChange={(e) => setCaption(e.currentTarget.value)}
          placeholder={t('draw.caption')}
          enterKeyHint="send"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void sendRef.current();
            }
          }}
          data-draw-caption
        />
        <button type="button" className="pd-send" onClick={() => void send()} disabled={!ready || !marks.length || busy} aria-label={t('draw.send')} data-draw-send>
          {busy ? <Loader size={20} color="white" /> : <IconSend size={22} stroke={2.2} />}
        </button>
      </div>
    </div>,
    document.body,
  );
}
