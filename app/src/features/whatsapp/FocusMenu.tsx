import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DeskMenuItem } from '../../ui/desk';
import { afterStep, useHistoryLayer } from '../../ui/historyLayer';
import { ReactBar } from './ReactBar';

/**
 * A long press on a phone (v0.84, «удержание сообщения открывает меню рядом с ним»): the chat dims, the message lifts where
 * it was (moved only as far as needed to fit its menu on the screen) and its menu stands under it — «Ответить»,
 * «Скопировать», «Переслать»… as the iPhone's menus are: the words on the left, the symbol on the right. A tap outside,
 * «Назад» or Escape put it down.
 * v1.83: the six reactions stand over the message, what is done every day — a row of signs with a word under each — at the top of its
 * menu, the rest under them: nine lines in a column were half a screen, and «Переслать» was the sixth of them.
 * v1.108 (note №110): a chat's row of the list opens its menu the same way (`row`) — it was a sheet from the bottom; so does a row of
 * «Все дела».
 */
const QUICK_ACTS = ['reply', 'forward', 'copy', 'file', 'select'];
const ROW_ACTS = ['pin', 'mute', 'unread', 'archive'];
/** The bar of reactions over the message, with the room under it. */
const REACT_H = 58;
export function FocusMenu({ el, me = false, items, onClose, react, row }: { el: HTMLElement; me?: boolean; items: DeskMenuItem[]; onClose: () => void; react?: { mine?: string; onPick: (e: string) => void }; /** A row of a list, not a message: the classes its list has (its look comes with it). */ row?: string }) {
  const release = useHistoryLayer('mgWaMenu', onClose);
  const close = useCallback(() => {
    release();
    onClose();
  }, [release, onClose]);
  const msg = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const quick = (row ? ROW_ACTS : QUICK_ACTS).map((k) => items.find((a) => a.key === k)).filter((a): a is DeskMenuItem => !!a).slice(0, 4);
  const rest = items.filter((a) => !quick.includes(a));
  const [place, setPlace] = useState<{ top: number; left: number; width: number; shift: number; menuTop: number; max?: number } | null>(null);
  useLayoutEffect(() => {
    const box = msg.current;
    const m = menu.current;
    if (!box || !m) return;
    const r = el.getBoundingClientRect();
    const copy = el.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-wa-id');
    copy.removeAttribute('data-born');
    copy.removeAttribute('data-flash');
    copy.querySelectorAll('[style*="transform"]').forEach((x) => ((x as HTMLElement).style.transform = ''));
    box.replaceChildren(copy);
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const topSafe = react ? 56 + REACT_H : 56;
    // Its own height, not as drawn now: it comes in from 0.6 of its size (wa-menu-in) — measured so, a message low on the
    // screen was lifted too little and its menu went off the bottom (#61, 25/11).
    const menuH = m.offsetHeight;
    const max = Math.max(120, Math.min(vh * 0.5, vh - topSafe - menuH - 34));
    const h = Math.min(r.height, max);
    let top = r.top;
    if (top + h + 10 + menuH > vh - 24) top = vh - 24 - menuH - 10 - h;
    if (top < topSafe) top = topSafe;
    setPlace({ top, left: r.left, width: r.width, shift: top - r.top, menuTop: top + h + 10, max: r.height > max ? max : undefined });
    // Lifted — it is not in its place meanwhile, as on an iPhone (moved up for its menu, it stood there twice).
    el.setAttribute('data-lifted', '');
    return () => el.removeAttribute('data-lifted');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [close]);
  const run = (a: DeskMenuItem) => {
    // (another screen opened in the same moment was taken back with the menu's own step, where the history is the browser's)
    if (a.leaves) return afterStep(close, a.onClick);
    close();
    a.onClick();
  };
  const side = place && (me ? { right: Math.max(12, window.innerWidth - place.left - place.width + 4) } : { left: Math.max(12, place.left + 4) });
  return createPortal(
    <div className="wa-focus" onClick={close} data-wa-focus>
      <div className="wa-focus-shade" aria-hidden />
      {react && place && (
        <div className="wa-focus-react" data-me={me || undefined} style={{ top: place.top - REACT_H, ...side }} onClick={(e) => e.stopPropagation()}>
          <ReactBar
            mine={react.mine}
            onPick={(e) => {
              close();
              react.onPick(e);
            }}
          />
        </div>
      )}
      <div className={row ? `wa-focus-row ${row}` : 'wa-chat wa-focus-msg'} ref={msg} aria-hidden style={place ? ({ top: place.top, left: place.left, width: place.width, maxHeight: place.max, '--shift': `${place.shift}px` } as React.CSSProperties) : { visibility: 'hidden' }} />
      <div
        className="wa-focus-menu"
        ref={menu}
        role="menu"
        data-me={me || undefined}
        data-wa-menu
        style={place && side ? { top: place.menuTop, ...side } : { visibility: 'hidden', top: 0, left: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        {quick.length > 1 && (
          <span className="wa-focus-quick" style={{ gridTemplateColumns: `repeat(${quick.length}, minmax(0, 1fr))` }}>
            {quick.map((a) => (
              <button key={a.key} type="button" role="menuitem" className="wa-focus-act" data-wa-menu-item={a.key} onClick={() => run(a)}>
                {a.icon && <a.icon size={22} stroke={1.8} aria-hidden />}
                <span>{a.label}</span>
              </button>
            ))}
          </span>
        )}
        {(quick.length > 1 ? rest : items).map((a) => (
          <button key={a.key} type="button" role="menuitem" className="wa-focus-item" data-red={a.color === 'red' || undefined} data-wa-menu-item={a.key} onClick={() => run(a)}>
            <span>{a.label}</span>
            {a.icon && <a.icon size={20} stroke={1.8} aria-hidden />}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
