import { IconArrowBackUp, IconCheck, IconPlayerPlayFilled } from '@tabler/icons-react';
import { memo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiTime } from '../../domain/dates';
import { clock, kindOf, type WaMessage } from '../../domain/whatsapp';
import { waFileSrc } from '../../services/whatsapp';
import { useLongPress } from '../../ui/longPress';
import { useSwipeReply } from '../../ui/swipeReply';
import { goingUp, PhotoLayers, Progress } from './MessageParts';
import { WaAvatar, Ticks } from './WaParts';

/*
 * Photos and videos sent one after another (v1.83, domain/whatsapp.ts `albumRows`): one block — two side by side, three as a large one
 * over two, four and more in a square with «+N» on the last — in the place where each took a screen of its own. A tap opens the photo
 * touched (the viewer goes through them all), a long press is that photo's own menu, a swipe answers it; picking messages puts a tick on
 * each. The time and the ticks once, in the corner (the ticks of the one least far).
 */

/** How many are drawn; the rest — «+N» over the last. */
const SHOWN = 4;

interface AlbumProps {
  ms: WaMessage[];
  tail: boolean;
  gap: boolean;
  author?: string;
  authorColor?: string;
  /** In a group: the writer's picture stands beside the last of their run. */
  face?: { id: string; name: string } | null;
  desk: boolean;
  onPhoto: (m: WaMessage) => void;
  onVideo: (m: WaMessage, url: string) => void;
  onReply: (m: WaMessage) => void;
  onMenu: (m: WaMessage, at?: { x: number; y: number }, el?: HTMLElement) => void;
  selecting: boolean;
  picked: Set<string>;
  onPick: (m: WaMessage) => void;
}

const same = (a: AlbumProps, b: AlbumProps): boolean =>
  a.ms.length === b.ms.length &&
  a.ms.every((m, i) => m === b.ms[i]) &&
  a.tail === b.tail &&
  a.gap === b.gap &&
  a.author === b.author &&
  a.face?.id === b.face?.id &&
  a.desk === b.desk &&
  a.selecting === b.selecting &&
  (!a.selecting || a.picked === b.picked) &&
  a.onPhoto === b.onPhoto &&
  a.onVideo === b.onVideo &&
  a.onReply === b.onReply &&
  a.onMenu === b.onMenu &&
  a.onPick === b.onPick;

export const Album = memo(function Album({ ms, tail, gap, author, authorColor, face, desk, onPhoto, onVideo, onReply, onMenu, selecting, picked, onPick }: AlbumProps) {
  const { t } = useTranslation();
  // Which photo the finger (or the pointer) is on: its menu, its answer.
  const on = useRef<{ m: WaMessage; el: HTMLElement } | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const find = (e: React.SyntheticEvent) => {
    const el = (e.target as Element).closest?.<HTMLElement>('[data-wa-cell]');
    const m = el && ms.find((x) => x.id === el.dataset.waId);
    on.current = m && el ? { m, el } : { m: ms[0], el: row.current! };
  };
  const press = useLongPress(() => on.current && onMenu(on.current.m, undefined, on.current.el));
  const swipe = useSwipeReply(() => onReply(on.current?.m ?? ms[0]), !ms.some((m) => m.pending));
  const last = ms[ms.length - 1];
  const least = ms.reduce((a, m) => ((m.pending ? -0.5 : m.ack) < (a.pending ? -0.5 : a.ack) ? m : a), last);
  const cells = ms.slice(0, SHOWN);
  const more = ms.length - SHOWN;
  const handlers = {
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      find(e);
      press.handlers.onTouchStart(e);
      swipe.onTouchStart(e);
    },
    onTouchMove: (e: React.TouchEvent<HTMLElement>) => {
      press.handlers.onTouchMove(e);
      swipe.onTouchMove(e);
    },
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
      press.handlers.onTouchEnd(e);
      swipe.onTouchEnd();
    },
    onTouchCancel: () => {
      press.handlers.onTouchCancel();
      swipe.onTouchCancel();
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      find(e);
      if (desk && (e.nativeEvent as PointerEvent).pointerType !== 'touch' && on.current) onMenu(on.current.m, { x: e.clientX, y: e.clientY }, on.current.el);
    },
  };
  return (
    <div ref={row} className="note-row wa-row" data-in={!last.me || undefined} data-gap={gap || undefined} data-face={face !== undefined || undefined} data-wa-album={ms.length} data-wa-ids={ms.map((m) => m.id).join(' ')}>
      {face && (
        <span className="wa-face" aria-hidden>
          <WaAvatar id={face.id} name={face.name} size={28} />
        </span>
      )}
      <div className="note-swipe" {...(selecting ? {} : handlers)}>
        <span className="note-reply-icon" aria-hidden>
          <IconArrowBackUp size={18} stroke={2.2} />
        </span>
        <div className="wa-bubble wa-album" data-tail={tail || undefined} data-media data-bare>
          {author && (
            <span className="wa-author" style={{ '--ac': authorColor } as React.CSSProperties}>
              {author}
            </span>
          )}
          <span className="wa-album-grid" data-n={Math.min(ms.length, SHOWN)}>
            {cells.map((m, i) => {
              const film = kindOf(m.type) === 'video';
              const hidden = i === SHOWN - 1 && more > 0;
              const sel = picked.has(m.id);
              const react = m.reacts?.[0];
              return (
                <span key={m.id} className="wa-pic wa-cell" data-wa-cell data-wa-id={m.id} data-selected={(selecting && sel) || undefined}>
                  <PhotoLayers m={m} still={film} />
                  <button
                    type="button"
                    className="wa-pic-open"
                    aria-label={t(`wa.kind.${kindOf(m.type)}`)}
                    onClick={() => {
                      if (selecting) return onPick(m);
                      const src = m.local ?? waFileSrc(m.id);
                      if (film) return void (src && onVideo(m, src));
                      onPhoto(m);
                    }}
                  />
                  {film && !hidden && (
                    <span className="wa-cell-film" aria-hidden>
                      <IconPlayerPlayFilled size={18} />
                      {!!m.file?.sec && <span className="tnum">{clock(m.file.sec)}</span>}
                    </span>
                  )}
                  {goingUp(m) && (
                    <span className="wa-pic-progress">
                      <Progress id={m.id} p={m.progress} size={40} />
                    </span>
                  )}
                  {hidden && (
                    <span className="wa-cell-more" aria-hidden>
                      +{more + 1}
                    </span>
                  )}
                  {react && !selecting && <span className="wa-cell-react">{react.e}</span>}
                  {selecting && (
                    <span className="wa-check" aria-hidden>
                      {sel && <IconCheck size={14} stroke={3} />}
                    </span>
                  )}
                </span>
              );
            })}
          </span>
          <span className="note-time wa-foot">
            {dubaiTime(new Date(last.t).toISOString())}
            {last.me && <Ticks m={least} size={16} />}
          </span>
        </div>
      </div>
    </div>
  );
}, same);
