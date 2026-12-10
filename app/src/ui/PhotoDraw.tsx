import { Loader } from '@mantine/core';
import {
  IconArrowBackUp,
  IconArrowUpRight,
  IconCheck,
  IconCircle,
  IconCrop,
  IconMaximize,
  IconPencil,
  IconPhotoOff,
  IconRotate,
  IconSend,
  IconSquare,
  IconTypography,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  DRAW_COLORS,
  DRAW_TOOLS,
  dragBox,
  isWhole,
  labelRim,
  LABEL_FONT,
  markWidth,
  paintMarksIn,
  paintPhoto,
  textSize,
  tooSmall,
  turnBox,
  turnedSize,
  turnMarks,
  wholeBox,
  type Box,
  type DrawMark,
  type DrawTool,
  type Pt,
} from './drawMarks';
import { haptic } from './haptics';
import { useHistoryLayer } from './historyLayer';
import { holdKeyboard } from './keyboard';

const TOOL_ICON = { pen: IconPencil, arrow: IconArrowUpRight, oval: IconCircle, rect: IconSquare, text: IconTypography } as const;
/** The photo that goes: no longer side than this (a phone's camera photo is 4000 px; WhatsApp takes 1600–2560). */
const SENT_SIDE = 2560;
/** The cut box is never smaller than this on the screen (a finger's handles stay apart). */
const CROP_MIN_PX = 56;
const HANDLES = ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'] as const;

interface Pic {
  bitmap: ImageBitmap;
  w: number;
  h: number;
  /** The file's own kind: a PNG (a screenshot) goes as a PNG — its words stay sharp. */
  type: string;
}

/** What was done to the photo: the marks, the part kept, the quarter turns — one step back at a time («Отменить», Ctrl+Z). */
interface Ed {
  marks: DrawMark[];
  /** In the turned photo's pixels; none — the whole of it. */
  crop: Box | null;
  turns: number;
}
const NOTHING: Ed = { marks: [], crop: null, turns: 0 };
/** The whole photo turned `turns` quarters, as a box. */
const wholeOf = (p: Pic, turns: number): Box => {
  const s = turnedSize(p.w, p.h, turns);
  return wholeBox(s.w, s.h);
};

/**
 * Drawing on a photo, then sending it to the chat it came from (v1.60.1, feedback #46, the owner: «добавить для фотографий
 * возможность нарисовать, вставить отметку и отправить в текущем чате») — as WhatsApp's own editor before a photo goes: a pen, an
 * arrow, a circle in five colours, «Отменить» (Ctrl+Z), a caption, «Отправить». The marks are kept in the photo's pixels
 * (ui/drawMarks.ts): drawn on the screen scaled, into the sent copy at its size. Nothing goes without the «Отправить» pressed.
 * Over the photo's view (z-index above it); Back and Escape close only this.
 * v1.66.2 (feedback #48, «добавить тут обрезки и возможность рисовать марки и метки и тд» — a file picked on a PC, before it goes):
 * a box and a label of words too; «Обрезать» — the photo cut to a box (its corners and edges pulled, the box moved) and turned a
 * quarter; the photo itself is drawn on a canvas, cut and turned, the marks over it. With `onDone` (the files picked, not sent
 * yet) — no caption, «Готово» gives the changed photo back; with `onSend` — as before.
 */
export function PhotoDraw({
  load,
  title,
  name,
  start = 'draw',
  onClose,
  onSend,
  onDone,
}: {
  load: () => Promise<Blob | undefined>;
  title?: string;
  /** The file's name: the changed copy keeps it. */
  name?: string;
  start?: 'draw' | 'crop';
  onClose: () => void;
  onSend?: (file: File, caption: string) => Promise<unknown>;
  onDone?: (file: File) => void;
}) {
  const { t } = useTranslation();
  const [pic, setPic] = useState<Pic | 'failed' | null>(null);
  const [ed, setEd] = useState<Ed>(NOTHING);
  const [past, setPast] = useState<Ed[]>([]);
  const [mode, setMode] = useState<'draw' | 'crop'>(start);
  const [draft, setDraft] = useState<Box | null>(null);
  const [tool, setTool] = useState<DrawTool>('pen');
  const [color, setColor] = useState<string>(DRAW_COLORS[0].css);
  const [caption, setCaption] = useState('');
  const [typing, setTyping] = useState<{ p: Pt; size: number } | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [scale, setScale] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLCanvasElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textIn = useRef<HTMLInputElement>(null);
  const live = useRef<{ id: number; mark: DrawMark } | null>(null);
  const dragging = useRef<{ id: number; how: string; x: number; y: number; start: Box } | null>(null);
  const ended = useRef(0);
  const frame = useRef(0);
  const edRef = useRef(ed);
  edRef.current = ed;
  const pastRef = useRef(past);
  pastRef.current = past;
  const draftRef = useRef(draft);
  draftRef.current = draft;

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
        made = { bitmap, w: bitmap.width, h: bitmap.height, type: blob.type };
        if (alive) setPic(made);
        else bitmap.close();
      })
      .catch(() => alive && setPic('failed'));
    return () => {
      alive = false;
      made?.bitmap.close();
    };
  }, [load]);

  const ready = pic && pic !== 'failed' ? pic : null;
  const size = ready ? turnedSize(ready.w, ready.h, ed.turns) : { w: 1, h: 1 };
  const whole = wholeBox(size.w, size.h);
  const box = draft ?? ed.crop ?? whole;
  /** What the stage shows: the whole turned photo while cutting, else the part kept. */
  const view = mode === 'crop' ? whole : (ed.crop ?? whole);

  // The photo as large as the stage holds it.
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el || !ready) return undefined;
    const fit = () => {
      const cs = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setScale(Math.max(0, Math.min(w / view.w, h / view.h)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready, view.w, view.h]);

  /** A canvas the size of what is shown, in the screen's pixels: how many of them to a photo's pixel. */
  const fitCanvas = (c: HTMLCanvasElement | null): number => {
    if (!c) return 0;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(view.w * scale * dpr));
    const h = Math.max(1, Math.round(view.h * scale * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return scale * dpr;
  };

  // The photo: drawn again only when its part, its turn or the scale change (not with each mark).
  useLayoutEffect(() => {
    const c = photo.current;
    if (!c || !ready || !scale) return;
    const k = fitCanvas(c);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    paintPhoto(ctx, ready.bitmap, ready.w, ready.h, ed.turns, view, k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, scale, ed.turns, view.x, view.y, view.w, view.h]);

  const paint = useCallback(() => {
    const c = canvas.current;
    if (!c || !ready || !scale) return;
    const k = fitCanvas(c);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    paintMarksIn(ctx, live.current ? [...ed.marks, live.current.mark] : ed.marks, view, k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, scale, ed.marks, view.x, view.y, view.w, view.h]);
  useLayoutEffect(paint, [paint]);
  const paintSoon = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      paint();
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  /** A step that can be taken back. */
  const commit = useCallback((next: Ed) => {
    const was = edRef.current;
    // (Read at once by what follows in the same event — a label kept, then the photo made.)
    edRef.current = next;
    setPast((p) => [...p, was]);
    setEd(next);
  }, []);

  /* ---------- Marks and labels ---------- */

  /** Where the pointer is, in the turned photo's pixels. */
  const at = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: view.x + ((e.clientX - r.left) / r.width) * view.w, y: view.y + ((e.clientY - r.top) / r.height) * view.h };
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready || busy || mode !== 'draw' || tool === 'text' || live.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = at(e);
    live.current = { id: e.pointerId, mark: { tool, color, width: markWidth(size.w, size.h), pts: tool === 'pen' ? [p] : [p, p] } };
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
    commit({ ...edRef.current, marks: [...edRef.current.marks, l.mark] });
  };

  // A label: a click puts a field there (in the click — an iPhone gives the keyboard only to a field focused in a tap).
  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!ready || busy || mode !== 'draw' || tool !== 'text' || typing || performance.now() - ended.current < 350) return;
    holdKeyboard();
    setWords('');
    setTyping({ p: at(e), size: textSize(size.w, size.h) });
  };
  useLayoutEffect(() => {
    if (typing) textIn.current?.focus({ preventScroll: true });
  }, [typing]);
  const endTyping = (keep: boolean) => {
    const was = typing;
    if (!was) return;
    ended.current = performance.now();
    setTyping(null);
    const text = words.trim();
    if (!keep || !text) return;
    haptic('light');
    commit({ ...edRef.current, marks: [...edRef.current.marks, { tool: 'text', color, width: was.size, pts: [was.p], text }] });
  };
  const endTypingRef = useRef(endTyping);
  endTypingRef.current = endTyping;

  /* ---------- Cut and turn ---------- */

  const toCrop = () => {
    if (!ready || busy) return;
    endTypingRef.current(true);
    setDraft(null);
    setMode('crop');
  };
  /** The box as it is now: pulled, or the part kept before, or the whole photo. */
  const boxNow = useCallback((): Box | null => (ready ? (draftRef.current ?? edRef.current.crop ?? wholeOf(ready, edRef.current.turns)) : null), [ready]);
  /** The box pulled: kept (a box over the whole photo — nothing cut), back to drawing. */
  const applyCrop = useCallback(() => {
    const b = boxNow();
    if (!ready || !b) return;
    const now = edRef.current;
    const s = turnedSize(ready.w, ready.h, now.turns);
    const next = isWhole(b, s.w, s.h) ? null : b;
    const same = (next === null && now.crop === null) || (!!next && !!now.crop && (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(next[k] - now.crop![k]) < 0.5));
    if (!same) commit({ ...now, crop: next });
    setDraft(null);
    setMode('draw');
  }, [ready, boxNow, commit]);
  const cancelCrop = useCallback(() => {
    setDraft(null);
    setMode('draw');
  }, []);
  /** A quarter turn to the left: the marks and the box turn with the photo. */
  const turn = () => {
    if (!ready || busy) return;
    const now = edRef.current;
    const s = turnedSize(ready.w, ready.h, now.turns);
    haptic('selection');
    commit({ marks: turnMarks(now.marks, s.w), crop: now.crop ? turnBox(now.crop, s.w) : null, turns: (now.turns + 1) % 4 });
    const d = draftRef.current;
    if (d) setDraft(turnBox(d, s.w));
  };
  const onCropDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!ready || dragging.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = e.target as HTMLElement;
    const how = el.closest('[data-h]')?.getAttribute('data-h') ?? (el.closest('.pd-crop') ? 'move' : null);
    if (!how) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragging.current = { id: e.pointerId, how, x: e.clientX, y: e.clientY, start: box };
  };
  const onCropMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragging.current;
    if (!d || d.id !== e.pointerId || !scale) return;
    setDraft(dragBox(d.start, d.how, (e.clientX - d.x) / scale, (e.clientY - d.y) / scale, whole.w, whole.h, CROP_MIN_PX / scale));
  };
  const onCropUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging.current?.id === e.pointerId) dragging.current = null;
  };

  /* ---------- Back, done, send ---------- */

  const undo = useCallback(() => {
    const p = pastRef.current;
    if (live.current || typing || !p.length) return;
    const prev = p[p.length - 1];
    edRef.current = prev;
    setPast(p.slice(0, -1));
    setEd(prev);
    // Cutting: the box pulled goes too — the step taken back shows as it was.
    setDraft(null);
  }, [typing]);

  /** What goes: the box being pulled counts as kept. */
  const result = (): Ed => {
    const now = edRef.current;
    const b = mode === 'crop' ? boxNow() : null;
    if (!b || !ready) return now;
    const s = turnedSize(ready.w, ready.h, now.turns);
    return { ...now, crop: isWhole(b, s.w, s.h) ? null : b };
  };
  const changed = (e: Ed) => e.marks.length > 0 || e.turns % 4 !== 0 || !!e.crop;

  /** The changed photo, at its size (no longer than SENT_SIDE): the part kept, turned, the marks drawn into it. */
  const make = async (e: Ed): Promise<File> => {
    if (!ready) throw new Error('no photo');
    const s = turnedSize(ready.w, ready.h, e.turns);
    const part = e.crop ?? wholeBox(s.w, s.h);
    const k = Math.min(1, SENT_SIDE / Math.max(part.w, part.h));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(part.w * k));
    out.height = Math.max(1, Math.round(part.h * k));
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    paintPhoto(ctx, ready.bitmap, ready.w, ready.h, e.turns, part, k);
    paintMarksIn(ctx, e.marks, part, k);
    const png = ready.type === 'image/png';
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.9));
    if (!blob) throw new Error('no picture');
    const base = (name ?? '').replace(/\.[^.]+$/, '') || `photo-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
    return new File([blob], `${base}.${png ? 'png' : 'jpg'}`, { type: png ? 'image/png' : 'image/jpeg' });
  };

  const send = async () => {
    endTypingRef.current(true);
    const e = result();
    if (!ready || !changed(e) || busy || !onSend) return;
    setBusy(true);
    try {
      await onSend(await make(e), caption.trim());
      haptic('success');
      close();
    } catch {
      setBusy(false);
    }
  };
  /** The files picked, not sent yet: the changed photo takes the picked one's place; nothing changed — nothing to give back. */
  const done = async () => {
    if (!ready || busy || !onDone) return;
    endTypingRef.current(true);
    const e = result();
    if (!changed(e)) return close();
    setBusy(true);
    try {
      const file = await make(e);
      haptic('success');
      onDone(file);
      close();
    } catch {
      setBusy(false);
    }
  };
  const finishRef = useRef(onDone ? done : send);
  finishRef.current = onDone ? done : send;

  // Escape: a label being typed, then cutting, then this (the view under it waits); Ctrl+Z takes the last step back; Enter keeps
  // the box (cutting) or gives the photo back (`onDone`).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inField = e.target instanceof HTMLInputElement;
      // (Stopped here: the view under it, a sheet's Escape, the desk's Ctrl+Z «Отменить» of the last action are not this one's.)
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (typing) endTypingRef.current(false);
        else if (mode === 'crop') cancelCrop();
        else close();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && !(inField && (e.target as HTMLInputElement).value)) {
        e.preventDefault();
        e.stopPropagation();
        undo();
      } else if (e.key === 'Enter' && !inField && !e.isComposing) {
        if (mode === 'crop') {
          e.preventDefault();
          e.stopPropagation();
          applyCrop();
        } else if (onDone) {
          e.preventDefault();
          e.stopPropagation();
          void finishRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close, undo, typing, mode, cancelCrop, applyCrop, onDone]);

  const cropping = mode === 'crop';
  const shown = result();
  return createPortal(
    <div className="pd" role="dialog" aria-modal="true" aria-label={t('draw.title')} data-photo-draw data-mode={mode}>
      <div className="pd-top">
        <button type="button" className="cam-icon" onClick={close} aria-label={t('camera.close')}>
          <IconX size={22} />
        </button>
        <div className="pd-top-end">
          <button type="button" className="cam-icon" data-on={cropping} aria-pressed={cropping} onClick={() => (cropping ? applyCrop() : toCrop())} disabled={!ready || busy} aria-label={t('draw.crop')} data-draw-crop-open>
            <IconCrop size={21} stroke={2} />
          </button>
          <button type="button" className="cam-icon" onClick={undo} disabled={!past.length || busy} aria-label={t('draw.undo')} data-draw-undo>
            <IconArrowBackUp size={21} />
          </button>
        </div>
      </div>
      <div className="pd-stage" ref={stage}>
        {ready ? (
          <div className="pd-pic" style={{ width: view.w * scale, height: view.h * scale }} data-crop={cropping || undefined}>
            <canvas ref={photo} className="pd-photo" aria-hidden />
            <canvas
              ref={canvas}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onClick={onClick}
              data-tool={tool}
              data-draw-canvas
            />
            {typing && (
              <input
                ref={textIn}
                className="pd-text-in"
                value={words}
                onChange={(e) => setWords(e.currentTarget.value)}
                onBlur={() => endTypingRef.current(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    endTypingRef.current(true);
                  }
                }}
                enterKeyHint="done"
                autoComplete="off"
                aria-label={t('draw.text')}
                placeholder={t('draw.text')}
                style={
                  {
                    left: (typing.p.x - view.x) * scale,
                    top: (typing.p.y - view.y) * scale,
                    color,
                    '--rim': labelRim(color),
                    '--n': Math.max(4, words.length + 2),
                    font: LABEL_FONT.replace('{px}', String(Math.max(16, Math.round(typing.size * scale)))),
                  } as React.CSSProperties
                }
                data-draw-text-in
              />
            )}
            {cropping && (
              <div className="pd-crop-layer" onPointerDown={onCropDown} onPointerMove={onCropMove} onPointerUp={onCropUp} onPointerCancel={onCropUp}>
                <div className="pd-crop" style={{ left: box.x * scale, top: box.y * scale, width: box.w * scale, height: box.h * scale }} data-draw-crop>
                  {HANDLES.map((h) => (
                    <span key={h} className="pd-crop-h" data-h={h} />
                  ))}
                </div>
              </div>
            )}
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
      {cropping ? (
        <div className="pd-tools" data-draw-crop-tools>
          <button type="button" className="cam-icon" onClick={turn} disabled={!ready || busy} aria-label={t('draw.rotate')} data-draw-rotate>
            <IconRotate size={21} stroke={2} />
          </button>
          <button type="button" className="cam-icon" onClick={() => setDraft(whole)} disabled={!ready || isWhole(box, whole.w, whole.h)} aria-label={t('draw.whole')} data-draw-whole>
            <IconMaximize size={20} stroke={2} />
          </button>
          <button type="button" className="cam-icon" data-on="true" onClick={applyCrop} disabled={!ready} aria-label={t('draw.cropDone')} data-draw-crop-done>
            <IconCheck size={22} stroke={2.4} />
          </button>
        </div>
      ) : (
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
      )}
      <div className="pd-colors" role="radiogroup" aria-label={t('draw.title')} data-hidden={cropping || undefined}>
        {DRAW_COLORS.map((c) => (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={color === c.css}
            className="pd-color"
            data-on={color === c.css || undefined}
            style={{ '--sw': c.css } as React.CSSProperties}
            aria-label={t(`draw.colors.${c.key}`)}
            onClick={() => setColor(c.css)}
            tabIndex={cropping ? -1 : undefined}
            data-draw-color={c.key}
          />
        ))}
      </div>
      <div className="pd-foot" data-done={onDone ? true : undefined}>
        {onDone ? (
          <button type="button" className="pd-send" onClick={() => void done()} disabled={!ready || busy} aria-label={t('draw.done')} data-draw-done>
            {busy ? <Loader size={20} color="white" /> : <IconCheck size={24} stroke={2.4} />}
          </button>
        ) : (
          <>
            <input
              className="pd-caption"
              value={caption}
              onChange={(e) => setCaption(e.currentTarget.value)}
              placeholder={t('draw.caption')}
              enterKeyHint="send"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void finishRef.current();
                }
              }}
              data-draw-caption
            />
            <button type="button" className="pd-send" onClick={() => void send()} disabled={!ready || !changed(shown) || busy} aria-label={t('draw.send')} data-draw-send>
              {busy ? <Loader size={20} color="white" /> : <IconSend size={22} stroke={2.2} />}
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
