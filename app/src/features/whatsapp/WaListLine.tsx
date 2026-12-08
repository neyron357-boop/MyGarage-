import { useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

/*
 * The line between the chats and the open chat on a PC (v1.57, WhatsApp audit Р4 — «как ватсап веб»): pulled with the mouse,
 * the list is as wide as the hand made it, remembered on this computer (not the garage's data); a double click — back to the
 * usual width; ← → on the focused line — 16 px a step. As the line between a tab's two screens (ui/deskTwin.ts, v1.43).
 */

const KEY = 'mygarage.waList';
/** Never narrower: a name, a time and two badges in a row. */
export const LIST_MIN = 300;
/** Never wider than this share of the chats' window: the chat keeps the most of it. */
const LIST_SHARE = 0.55;

export function readListW(): number | null {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isFinite(n) && n >= LIST_MIN ? n : null;
  } catch {
    return null;
  }
}

function keep(w: number | null) {
  try {
    if (w === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(Math.round(w)));
  } catch {
    // for this window only
  }
}

/** A width within the window of the chats: at least LIST_MIN, at most LIST_SHARE of it. */
export function clampListW(w: number, whole: number): number {
  return Math.round(Math.max(LIST_MIN, Math.min(w, Math.max(LIST_MIN, whole * LIST_SHARE))));
}

export function WaListLine({ box, width, onWidth }: { box: RefObject<HTMLDivElement | null>; width: number | null; onWidth: (w: number | null) => void }) {
  const { t } = useTranslation();
  const drag = useRef<{ x: number; w: number } | null>(null);
  const now = () => box.current?.querySelector<HTMLElement>('.wa-desk-list')?.getBoundingClientRect().width ?? width ?? 380;
  const whole = () => box.current?.getBoundingClientRect().width ?? 1200;
  const set = (w: number | null) => {
    const v = w === null ? null : clampListW(w, whole());
    onWidth(v);
    keep(v);
  };
  return (
    <div
      className="wa-list-line"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('wa.listWidth')}
      aria-valuenow={Math.round(width ?? now())}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, w: now() };
        document.documentElement.setAttribute('data-wa-resizing', '');
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        // Straight on the element while the hand moves (a render per frame would make the chat beside it jump).
        const w = clampListW(d.w + e.clientX - d.x, whole());
        box.current?.style.setProperty('--wa-list-w', `${w}px`);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d) return;
        drag.current = null;
        document.documentElement.removeAttribute('data-wa-resizing');
        set(d.w + e.clientX - d.x);
      }}
      onPointerCancel={() => {
        drag.current = null;
        document.documentElement.removeAttribute('data-wa-resizing');
      }}
      onDoubleClick={() => {
        box.current?.style.removeProperty('--wa-list-w');
        set(null);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        set(now() + (e.key === 'ArrowRight' ? 16 : -16));
      }}
      data-wa-list-line
    />
  );
}
