import { Button, Loader, Modal, Text, Textarea } from '@mantine/core';
import { useNavigate } from 'react-router-dom';
import { notifications } from '@mantine/notifications';
import {
  IconAlertCircle,
  IconLanguage,
  IconTextCaption,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconBan,
  IconBrandWhatsapp,
  IconCamera,
  IconChevronDown,
  IconChevronLeft,
  IconChevronUp,
  IconCopy,
  IconCursorText,
  IconMoodSmile,
  IconPhoto,
  IconSearch,
  IconPencil,
  IconSquareCheck,
  IconCheck,
  IconDownload,
  IconFolder,
  IconFile,
  IconLock,
  IconMessage2,
  IconMicrophone,
  IconPaperclip,
  IconPlayerStopFilled,
  IconPlus,
  IconRefresh,
  IconShare2,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { dayHeading, dubaiTime } from '../../domain/dates';
import { albumRows, clock, emojiOnly, firstUnread, groupDays, kindOf, msgKey, plainWords, sendKind, type WaMessage, type Who } from '../../domain/whatsapp';
import {
  canRetryWa,
  canEditWa,
  deleteWaForMe,
  editWa,
  reactWa,
  groupPeople,
  type WaPerson,
  QUICK_REACTS,
  inChat,
  deleteWaForAll,
  dropFailed,
  forwardWa,
  loadMessages,
  moreMessages,
  reachMessage,
  retryWa,
  seenWa,
  sendWaFile,
  sendWaText,
  sendWaVoice,
  setWaDraft,
  setWaReply,
  setWaVoiceDraft,
  showingChat,
  useWaPrefs,
  waDraft,
  waFileBlob,
  waFileSrc,
  waReady,
  waReplyOf,
  waVoiceDraft,
  type VoiceDraft,
} from '../../services/whatsapp';
import { setUnreadMark } from '../../services/waMarks';
import { aiDictate, aiOn } from '../../services/ai';
import { jobFromPhoto } from '../../services/waRequest';
import { ClientDocSheet, type DocTarget } from '../docs/ClientDocs';
import { replyOutcome, writeMyReply, type MyReplies } from '../../services/myReply';
import { AiMark } from '../ai/Ai';
import { canRecord, useRecorder } from '../../ui/recorder';
import { copyText } from '../../ui/clipboard';
import { ConfirmModal, StickyBar, undoToast } from '../../ui/components';
import { laterCan, retryWaTextAt, sendWaTextAt, unsendWaTextAt, type LaterMsg } from '../../services/waLater';
import { SendLaterSheet } from '../job/SendLater';
import { LaterMsgs, laterWhen } from './LaterMsgs';
import { DeskMenu, type DeskMenuItem } from '../../ui/desk';
import { haptic } from '../../ui/haptics';
import { useHistoryLayer } from '../../ui/historyLayer';
import { useErrorText, useLang } from '../../ui/hooks';
import { foreignScript, translateMessage, useWaExtra, voiceMessageText, type WaExtra } from './waExtra';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { useLongPress } from '../../ui/longPress';
import { PhotoDraw } from '../../ui/PhotoDraw';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { showPdf } from '../../ui/PdfViewer';
import { downloadFile, shareOrDownload } from '../../ui/share';
import { useScreen } from '../../ui/stack';
import { useWaSel } from '../../ui/waSel';
import { useSwipeReply } from '../../ui/swipeReply';
import { startVideo, VideoPlayer } from '../../ui/VideoPlayer';
import { ChatQuick, type QuickFor } from './ChatQuick';
import { EMOJI, findEmoji, noteEmoji, recentEmoji, tokenBefore, wrapMark } from './emoji';
import { ChatPicker } from './ChatPicker';
import { forwardNote } from './forwardNote';
import { Album } from './Album';
import { FilesSheet, pickedDrafts, type Picked } from './Files';
import { SendPlane } from './icons';
import { Call, Doc, DocMeta, Film, goingUp, LinkCard, PersonCard, Picture, Place, Progress, QuoteBody, Quoted } from './MessageParts';
import { Sound } from './Voice';
import { ReactorsSheet } from './Reactors';
import { QuickReplyRow } from './QuickReplies';
import { GaragePlaceSheet } from './GaragePlace';
import { slashOf } from '../../domain/garagePlace';
import { Marked, Ticks, WaAvatar } from './WaParts';
import { takeJump } from '../../ui/waJump';

/*
 * A chat of the garage's WhatsApp (v0.78; v0.84 — the brief «полировка встроенного WhatsApp», the owner: «интерфейс на 99 %
 * схож с настоящим ватсапом»): its messages by day over the chat's own wallpaper — the other side on the left in white,
 * one's own on the right in WhatsApp's pale green, the time and the ticks in the bubble's corner, a tail on the last of a
 * run; the day floats at the top while it scrolls; «N непрочитанных» where the unread begin. Below, WhatsApp's bar: «＋»,
 * the words (up to four lines), the camera and the microphone (held — it records; slid left — thrown away; slid up —
 * locked, no hands). A swipe to the right answers a message, a long press lifts it with its menu (a right click on a PC).
 *
 * The same chat in «WhatsApp» and on a job's tab: one store (services/whatsapp.ts), one draft, one message being answered,
 * one recording kept. What is sent is in the chat at once with its state — «В очереди» without a network (it goes by
 * itself), a ring while a file goes up, «Ошибка отправки» with why, «Повторить» and «Удалить».
 */

/** Messages of one side closer than this are one run (the tail on its last). */
const RUN_MS = 5 * 60_000;
/** Drawn with the chat at once (the rest a frame later): more than a phone's screen holds above the field. */
const FIRST_ROWS = 14;
const fineMouse = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
/** A group's writer's own colour (as WhatsApp gives each one) — the same person, the same colour. */
const AUTHOR_HUES = ['#1f7aec', '#d0571c', '#0f9d58', '#a43ad8', '#c88a04', '#0a93b0', '#d43a3a', '#5b5bd6', '#13976f', '#cf3a8a'];
function authorColor(id: string | undefined): string {
  let h = 0;
  for (const ch of id ?? '') h = (h * 31 + ch.charCodeAt(0)) | 0;
  return AUTHOR_HUES[Math.abs(h) % AUTHOR_HUES.length];
}

/* ---------- A message's translation, a voice message's words (audit 27/11) ---------- */

/** A voice of any kind (v1.58.2, the owner: «свои голосовые тоже… транскрибция аудио из видео»). */
const speaks = (kind: string) => kind === 'voice' || kind === 'audio' || kind === 'video';

/**
 * «Текст» (a voice message, a video's speech), «Перевести» (Arabic, Urdu, Hindi, Tajik…) — asked by a tap; gone once it is asked (its
 * words stand under the message). v1.83: in the voice's own line, over the video's corner — not a row of its own.
 */
function AskWords({ m, kind }: { m: WaMessage; kind: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const x = useWaExtra(m.id);
  if (x && x.state !== 'failed') return null;
  const voice = speaks(kind);
  if (m.me && !voice) return null;
  if (m.pending || (!voice && !(m.text && foreignScript(m.text)))) return null;
  return (
    <button type="button" className="wa-extra-ask" onClick={(e) => (e.stopPropagation(), void (voice ? voiceMessageText(m.id, lang) : translateMessage(m.id, m.text, lang)))} data-wa-extra-ask>
      {t(voice ? 'wa.voiceText' : 'wa.translate')}
    </button>
  );
}

/** Under a message: the translation or the voice's words once asked (kept in memory only). */
function ExtraLine({ m }: { m: WaMessage }) {
  const { t } = useTranslation();
  const x = useWaExtra(m.id);
  if (x?.state === 'busy')
    return (
      <span className="wa-extra" data-wa-extra="busy">
        <Loader size={10} color="currentColor" /> {t(x.kind === 'voice' ? 'wa.voiceTextBusy' : 'wa.translating')}
      </span>
    );
  if (x?.state === 'failed') return <span className="wa-extra" data-wa-extra="failed">{t('wa.extraFailed')}</span>;
  if (x?.state !== 'done') return null;
  return x.kind === 'voice' ? (
    <VoiceWords x={x} />
  ) : (
    <span className="wa-extra" data-wa-extra="done">
      {x.text}
      {x.also && <span className="wa-extra-also">{x.also}</span>}
    </span>
  );
}

/**
 * A voice message written down (v1.58.2, the owner: «текст более читабельным… из длинного текста — короче, самые важные моменты»):
 * a long one's point first («Суть»), the words made easy to read under «Весь текст»; «Дословно» — as said.
 */
function VoiceWords({ x }: { x: WaExtra }) {
  const { t } = useTranslation();
  const [full, setFull] = useState(false);
  const [asSaid, setAsSaid] = useState(false);
  const words = asSaid || !x.clean ? x.text : x.clean;
  const showWords = !x.brief || full;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <span className="wa-extra wa-voice-words" data-wa-extra="done" onClick={stop}>
      {x.brief && (
        <span className="wa-voice-brief" data-wa-voice-brief>
          <span className="wa-voice-brief-head">{t('wa.voiceBrief')}</span>
          {x.brief.split('\n').map((l, i) => <span key={i} className="wa-voice-brief-line">{l}</span>)}
        </span>
      )}
      {showWords && <span className="wa-voice-text selectable" data-wa-voice-text>{words}</span>}
      {showWords && x.also && <span className="wa-extra-also">{x.also}</span>}
      <span className="wa-voice-tools">
        {x.brief && (
          <button type="button" className="wa-extra-link" onClick={() => setFull(!full)} data-wa-voice-full>
            {t(full ? 'wa.voiceShort' : 'wa.voiceFull')}
          </button>
        )}
        {showWords && x.clean && x.clean !== x.text && (
          <button type="button" className="wa-extra-link" onClick={() => setAsSaid(!asSaid)} data-wa-voice-said>
            {t(asSaid ? 'wa.voiceReadable' : 'wa.voiceAsSaid')}
          </button>
        )}
      </span>
    </span>
  );
}

/* ---------- A message ---------- */

interface BubbleProps {
  m: WaMessage;
  tail: boolean;
  gap: boolean;
  /** In a group: who wrote it, over the first of a run — the garage's name for the person, when it knows one. */
  author?: string;
  /** Whose the quoted message was, as the chat names them, and (a group) their colour. */
  quoteName: string;
  quoteColor?: string;
  /** In a group: the writer's picture beside the last of their run (v1.83); null — its place kept; undefined — not a group's. */
  face?: { id: string; name: string } | null;
  desk: boolean;
  onPhoto: (m: WaMessage) => void;
  onVideo: (m: WaMessage, url: string) => void;
  onDoc: (m: WaMessage) => void;
  onReply: (m: WaMessage) => void;
  onMenu: (m: WaMessage, at?: { x: number; y: number }, el?: HTMLElement) => void;
  onQuote: (id: string) => void;
  onAgain: (m: WaMessage) => void;
  onDrop: (m: WaMessage) => void;
  onCard: (phone: string) => void;
  /** v1.58.2 (the WhatsApp audit П4, П5): a reaction by a click; picking messages with ticks. */
  onReact: (m: WaMessage, e: string) => void;
  /** v1.93: a reaction under a message — who put it (nothing is put by that tap). */
  onWho: (m: WaMessage) => void;
  selecting: boolean;
  selected: boolean;
  onPick: (m: WaMessage) => void;
}

/** The six reactions in a row (a PC's smiley beside a bubble, the phone's lifted message). */
function ReactBar({ mine, onPick }: { mine?: string; onPick: (e: string) => void }) {
  const { t } = useTranslation();
  return (
    <span className="wa-react-bar" role="group" aria-label={t('wa.react')} data-wa-react-bar>
      {QUICK_REACTS.map((e) => (
        <button key={e} type="button" className="wa-react-pick" data-on={mine === e || undefined} onClick={() => onPick(e)} data-wa-react={e}>
          {e}
        </button>
      ))}
    </span>
  );
}

const Bubble = memo(function Bubble({ m, tail, gap, author, quoteName, quoteColor, face, desk, onPhoto, onVideo, onDoc, onReply, onMenu, onQuote, onAgain, onDrop, onCard, onReact, onWho, selecting, selected, onPick }: BubbleProps) {
  const [reacting, setReacting] = useState(false);
  const { t } = useTranslation();
  const kind = kindOf(m.type);
  // Just said (v1.83): a message that comes while the chat is open rises into its place; one's own — as it leaves the field, not again
  // when the server gives it its name.
  const [born] = useState(() => Date.now() - m.t < 5000 && (!m.me || !!m.pending));
  const row = useRef<HTMLDivElement>(null);
  const press = useLongPress(() => onMenu(m, undefined, row.current ?? undefined));
  const swipe = useSwipeReply(() => onReply(m), !m.pending && !m.failed);
  // A finger (a phone, an iPad in the PC's layout): a long press lifts the message with its menu, a swipe answers; a mouse
  // on a PC: the right click — its menu where the pointer is.
  const handlers = {
        onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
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
          // (A touch's own long press is the one above; a mouse's right click — the PC's menu at the pointer.)
          if (desk && (e.nativeEvent as PointerEvent).pointerType !== 'touch') onMenu(m, { x: e.clientX, y: e.clientY }, row.current ?? undefined);
        },
      };
  const foot = (
    <span className="note-time wa-foot">
      {m.star && <span className="wa-star" aria-hidden>★</span>}
      {m.edited && <span className="wa-edited">{t('wa.edited')}</span>}
      {dubaiTime(new Date(m.t).toISOString())}
      {m.me && <Ticks m={m} size={16} />}
    </span>
  );
  const quote = m.quote ? <Quoted q={m.quote} onGo={onQuote} name={m.quote.me ? t('wa.you') : quoteName} color={m.quote.me ? 'var(--wa-quote-me)' : (quoteColor ?? 'var(--wa-quote-other)')} /> : null;
  const who = author ? (
    <span className="wa-author" style={{ '--ac': authorColor(m.from?.id) } as React.CSSProperties}>
      {author}
    </span>
  ) : null;
  const fwd = m.fwd ? (
    <span className="wa-fwd">
      <IconArrowForwardUp size={14} stroke={2} aria-hidden /> {t('wa.forwarded')}
    </span>
  ) : null;
  const words = m.text ? (
    <span className="note-text">
      <Marked text={m.text} />
    </span>
  ) : null;
  const picture = kind === 'photo' || kind === 'video' || kind === 'sticker';
  const sound = kind === 'voice' || kind === 'audio';
  // One to three emoji and nothing else: large, without a bubble.
  const emoji = kind === 'text' && !m.quote && !m.link && !m.fwd ? emojiOnly(m.text) : 0;

  let inner: ReactNode;
  if (picture) inner = kind === 'video' ? <Film m={m} onOpen={onVideo} ask={<AskWords m={m} kind={kind} />} /> : <Picture m={m} onOpen={onPhoto} />;
  else if (sound)
    inner = (
      <Sound
        m={m}
        busy={goingUp(m) ? <Progress id={m.id} p={m.progress} size={40} /> : undefined}
        line={
          <>
            <AskWords m={m} kind={kind} />
            {foot}
          </>
        }
      />
    );
  else if (kind === 'file') inner = <Doc m={m} onOpen={onDoc} />;
  else if (kind === 'place') inner = <Place m={m} />;
  else if (kind === 'card') inner = <PersonCard m={m} onCard={onCard} />;
  else if (kind === 'call') inner = <Call m={m} />;
  else if (kind === 'gone')
    inner = (
      <span className="wa-line wa-dim">
        <IconBan size={17} stroke={2} aria-hidden /> {t('wa.kind.gone')}
      </span>
    );
  else if (kind === 'other')
    inner = (
      <span className="wa-line wa-dim">
        <IconBrandWhatsapp size={17} stroke={2} aria-hidden /> {t('wa.kind.other')}
      </span>
    );

  // A picture without words: the time over its corner (as WhatsApp); with words — under them, as in any bubble.
  const bare = picture && !m.text;
  const state = m.pending && !m.failed && (m.queued || m.checking) ? (m.queued ? 'queued' : 'checking') : null;

  return (
    <div
      ref={row}
      className="note-row wa-row"
      data-in={!m.me || undefined}
      data-gap={gap || undefined}
      data-wa-id={m.id}
      data-failed={m.failed || undefined}
      data-pending={m.pending || undefined}
      data-reacted={!!m.reacts?.length || undefined}
      data-selecting={selecting || undefined}
      data-selected={selected || undefined}
      data-face={face !== undefined || undefined}
      data-born={born || undefined}
      onClickCapture={
        selecting
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!m.pending) onPick(m);
            }
          : undefined
      }
    >
      {selecting && (
        <span className="wa-check" aria-hidden>
          {selected && <IconCheck size={14} stroke={3} />}
        </span>
      )}
      {face && (
        <button type="button" className="wa-face" aria-label={face.name} onClick={() => m.from?.phone && onCard(m.from.phone)}>
          <WaAvatar id={face.id} name={face.name} size={28} />
        </button>
      )}
      <div className="note-swipe" {...(selecting ? {} : handlers)}>
        <span className="note-reply-icon" aria-hidden>
          <IconArrowBackUp size={18} stroke={2.2} />
        </span>
        <div className="wa-bubble" data-tail={tail || undefined} data-kind={kind} data-media={picture || undefined} data-bare={bare || undefined} data-sticker={kind === 'sticker' || undefined} data-emoji={emoji || undefined} data-words={m.text ? true : undefined}>
          {who}
          {fwd}
          {quote}
          {inner}
          {m.link && <LinkCard link={m.link} />}
          {kind === 'place' ? null : words}
          {/* Audit 27/11: its translation or a voice message's words (asked by a tap, kept in memory only). */}
          <ExtraLine m={m} />
          {!sound && !(picture && kind === 'video') && <AskWords m={m} kind={kind} />}
          {kind === 'file' && !m.text && <DocMeta m={m} />}
          {!sound && foot}
          {/* A PC (v0.87, as WhatsApp's own window): ⌄ in the corner while the pointer is over it — the message's menu. */}
          {desk && (
            <button
              type="button"
              className="wa-more"
              aria-label={t('wa.msgMenu')}
              onClick={(e) => {
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                onMenu(m, { x: Math.round(r.left), y: Math.round(r.bottom + 4) }, row.current ?? undefined);
              }}
              data-wa-more
            >
              <IconChevronDown size={18} stroke={2.2} aria-hidden />
            </button>
          )}
        </div>
        {/* A PC (v1.58.2, П4): a smiley beside the bubble under the pointer — six reactions by one click. */}
        {desk && !selecting && !m.pending && !m.failed && kindOf(m.type) !== 'gone' && (
          <span className="wa-react-at" data-open={reacting || undefined} onMouseLeave={() => setReacting(false)}>
            <button type="button" className="wa-react-btn" aria-label={t('wa.react')} onClick={() => setReacting((v) => !v)} data-wa-react-btn>
              <IconMoodSmile size={18} stroke={1.9} />
            </button>
            {reacting && (
              <ReactBar
                mine={m.reacts?.find((r) => r.mine)?.e}
                onPick={(e) => {
                  setReacting(false);
                  onReact(m, e);
                }}
              />
            )}
          </span>
        )}
        {!!m.reacts?.length && (
          <span className="wa-reacts" data-wa-reacts>
            {m.reacts.map((r) => (
              <button key={r.e} type="button" className="wa-react-chip tap" data-mine={r.mine || undefined} onClick={() => onWho(m)} aria-label={`${r.e} ${r.n}`} data-wa-react-chip>
                <span>{r.e}</span>
                {r.n > 1 && <span className="wa-react-n">{r.n}</span>}
              </button>
            ))}
          </span>
        )}
        {state && (
          <span className="wa-state-line" role="status">
            {state === 'queued' ? <IconRefresh size={13} stroke={2.2} aria-hidden /> : <Loader size={10} color="currentColor" />}
            {t(`wa.ticks.${state}`)}
          </span>
        )}
        {m.failed && (
          <span className="wa-failed" role="alert">
            <span className="wa-failed-why">
              <IconAlertCircle size={15} stroke={2.2} aria-hidden />
              <span>
                {t('wa.ticks.failed')}
                {m.err && m.err !== 'wa.err.failed' ? ` · ${t(m.err)}` : ''}
              </span>
            </span>
            <span className="wa-failed-acts">
              {canRetryWa(m.id) && (
                <button type="button" className="wa-failed-btn tap" onClick={() => onAgain(m)} data-wa-retry>
                  <IconRefresh size={15} stroke={2.2} aria-hidden /> {t('wa.retry')}
                </button>
              )}
              <button type="button" className="wa-failed-btn tap" data-red onClick={() => onDrop(m)} data-wa-drop>
                <IconTrash size={15} stroke={2} aria-hidden /> {t('common.delete')}
              </button>
            </span>
          </span>
        )}
      </div>
    </div>
  );
});

/* ---------- The microphone (v0.81, v0.84) ---------- */

/** Slid this far to the left while held: the recording is thrown away. */
const CANCEL_PX = 100;
/** Slid this far up while held: locked — it records on without the finger. */
const LOCK_PX = 70;
/** Shorter than this: no voice message (a tap, not a hold) — the hint instead. */
const SHORTEST_S = 0.6;
/** A recording stopped by something else is offered back only if it says something. */
const KEEP_S = 1;

/**
 * The microphone's own little bars while it records (v0.84, «индикатор сигнала»): the level of the last moments, read from
 * the microphone itself; drawn straight into the page, a few times a second — not React, not every frame.
 */
function LiveBars({ stream, n = 28 }: { stream: () => MediaStream | null; n?: number }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const s = stream();
    const el = box.current;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!s || !el || !AC) return undefined;
    let ctx: AudioContext;
    try {
      ctx = new AC();
    } catch {
      return undefined;
    }
    const src = ctx.createMediaStreamSource(s);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    const levels = Array.from({ length: n }, () => 0.06);
    const bars = [...el.children] as HTMLElement[];
    let peak = 0;
    let last = 0;
    let frame = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      peak = Math.max(peak, Math.sqrt(sum / buf.length));
      if (now - last < 90) return;
      last = now;
      levels.shift();
      levels.push(Math.min(1, 0.06 + peak * 3.2));
      peak = 0;
      for (let i = 0; i < bars.length; i++) bars[i].style.transform = `scaleY(${levels[i].toFixed(3)})`;
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      src.disconnect();
      void ctx.close().catch(() => undefined);
    };
  }, [stream, n]);
  return (
    <span className="wa-live" ref={box} aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

type MicPhase = 'idle' | 'hold' | 'locked';
type Note = 'hint' | 'denied' | 'interrupted' | 'allowed' | null;

/**
 * The chat's microphone (v0.81; v0.84, the brief: «удержание микрофона начинает запись, отпускание отправляет… таймер и
 * индикатор сигнала… отменить до отправки… запись и отправка отдельными нажатиями… при звонке, сворачивании, смене чата
 * или потере доступа — без случайной отправки; пригодную запись — прослушать, отправить или удалить»):
 * held — it records (the red dot, the seconds, «‹ отмена»); let go — sent; slid left — thrown away; slid up — locked: it
 * records on, «■» stops it to be listened to, ➤ sends it, 🗑 throws it away. A keyboard (Enter) or «Записать» under the
 * hint starts it locked at once. The app put away, a call, the microphone lost, another chat opened — it stops and its
 * chat keeps it («Прослушать · Отправить · Удалить»), a moment's recording is only said to be interrupted.
 */
function useMic(chatId: string, answering: () => WaMessage | undefined, onSent: () => void, say: (e: unknown) => void, desk = false) {
  const rec = useRecorder({ keep: true });
  const [phase, setPhase] = useState<MicPhase>('idle');
  const [slide, setSlide] = useState({ x: 0, y: 0 });
  const [note, setNote] = useState<Note>(null);
  const [asking, setAsking] = useState(false);
  // The gesture now: where it began, and what its recording is for when it ends.
  const g = useRef<{ x0: number; y0: number; mode: 'send' | 'cancel' | 'keep' | 'stopped' | null; locked: boolean; began: number } | null>(null);
  const dropOnStart = useRef(false);
  const lastType = useRef('');
  const noteTimer = useRef<number>();
  const showNote = useCallback((n: Note, ms = 4000) => {
    window.clearTimeout(noteTimer.current);
    setNote(n);
    if (n && ms) noteTimer.current = window.setTimeout(() => setNote(null), ms);
  }, []);
  useEffect(() => () => window.clearTimeout(noteTimer.current), []);

  const finish = (mode: 'send' | 'cancel' | 'keep' | 'stopped') => {
    const cur = g.current;
    if (!cur) return;
    cur.mode = mode;
    g.current = null;
    setPhase('idle');
    setSlide({ x: 0, y: 0 });
    if (rec.recording) {
      if (mode === 'cancel') rec.cancel();
      else rec.stop();
    } else {
      // Not begun yet (the microphone still being asked for): what begins is thrown away.
      dropOnStart.current = true;
    }
  };
  // Let go before the recording began: stopped as soon as it begins.
  useEffect(() => {
    if (rec.recording && dropOnStart.current) {
      dropOnStart.current = false;
      rec.cancel();
    }
  }, [rec.recording, rec]);

  const start = (locked: boolean, x = 0, y = 0) => {
    if (g.current) return;
    const cur = { x0: x, y0: y, mode: null as 'send' | 'cancel' | 'keep' | 'stopped' | null, locked, began: performance.now() };
    g.current = cur;
    dropOnStart.current = false;
    setSlide({ x: 0, y: 0 });
    setPhase(locked ? 'locked' : 'hold');
    showNote(null);
    haptic('light');
    const askedAt = window.setTimeout(() => setAsking(true), 250);
    void rec
      .start()
      .then((r) => {
        if (!r) return;
        const mode = cur.mode;
        if (mode === 'cancel' || mode === null) return;
        if (mode === 'send') {
          if (r.seconds < SHORTEST_S) {
            showNote('hint');
            return;
          }
          haptic('success');
          const q = answering();
          void sendWaVoice(chatId, r.blob, r.seconds, q).catch(say);
          onSent();
          return;
        }
        // Kept for its chat: stopped by hand (to listen first), or by something else.
        if (mode === 'keep' && r.seconds < KEEP_S) {
          showNote('interrupted');
          return;
        }
        setWaVoiceDraft(chatId, { blob: r.blob, seconds: r.seconds, url: URL.createObjectURL(r.blob), how: mode === 'stopped' ? 'stopped' : 'interrupted' });
      })
      .catch((err: unknown) => {
        g.current = null;
        setPhase('idle');
        const name = (err as Error)?.name;
        if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotFoundError') showNote('denied', 6000);
        else say(err);
      })
      .finally(() => {
        window.clearTimeout(askedAt);
        setAsking(false);
      });
    // Asked for the first time, let go while the phone asked: the next hold records.
    void navigator.permissions?.query?.({ name: 'microphone' as PermissionName }).then(
      (p) => {
        if (p.state === 'prompt')
          p.onchange = () => {
            if (p.state === 'granted' && !g.current) showNote('allowed');
          };
      },
      () => undefined,
    );
  };

  // Interrupted (the app put away, the microphone taken by a call): stopped, kept for its chat — never sent by itself.
  useEffect(() => {
    if (phase === 'idle') return undefined;
    const away = () => document.visibilityState === 'hidden' && finish('keep');
    document.addEventListener('visibilitychange', away);
    const track = rec.recording ? rec.stream()?.getAudioTracks()[0] : undefined;
    const lost = () => finish('keep');
    track?.addEventListener('ended', lost);
    return () => {
      document.removeEventListener('visibilitychange', away);
      track?.removeEventListener('ended', lost);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, rec.recording]);
  // Another chat opened, the screen left: the same.
  useEffect(
    () => () => {
      if (g.current) g.current.mode = 'keep';
    },
    [],
  );

  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      lastType.current = e.pointerType;
      if (e.button !== 0 || g.current) return;
      // A PC's mouse (v1.58.2, the WhatsApp audit В4): a click records at once, locked — 🗑 · ■ · ➤; no holding.
      if (desk && e.pointerType === 'mouse') return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // the finger is followed all the same
      }
      start(false, e.clientX, e.clientY);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const cur = g.current;
      if (!cur || cur.locked) return;
      const dx = Math.min(0, e.clientX - cur.x0);
      const dy = Math.min(0, e.clientY - cur.y0);
      setSlide({ x: dx, y: dy });
      if (dx < -CANCEL_PX) {
        haptic('warning');
        finish('cancel');
      } else if (dy < -LOCK_PX) {
        cur.locked = true;
        haptic('success');
        setPhase('locked');
        setSlide({ x: 0, y: 0 });
      }
    },
    onPointerUp: () => {
      const cur = g.current;
      if (!cur || cur.locked) return;
      // A tap, not a hold: nothing recorded — how to (and «Записать» for one who cannot hold).
      if (performance.now() - cur.began < 350 && rec.seconds < 1) {
        finish('cancel');
        showNote('hint');
        return;
      }
      finish('send');
    },
    // The phone took the touch (a call, a system sheet): kept, not sent.
    onPointerCancel: () => {
      const cur = g.current;
      if (cur && !cur.locked) finish('keep');
    },
    onClick: (e: React.MouseEvent) => {
      // A keyboard's Enter or a screen reader's double tap (no pointer): locked at once — record, then «Отправить».
      if ((e.detail === 0 || (desk && lastType.current === 'mouse')) && !g.current) start(true);
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
  return {
    phase,
    seconds: rec.seconds,
    recording: rec.recording,
    asking,
    slide,
    note,
    showNote,
    stream: rec.stream,
    handlers,
    startLocked: () => start(true),
    send: () => finish('send'),
    stop: () => finish('stopped'),
    cancel: () => finish('cancel'),
  };
}

/** A recording stopped before it went: listened to, sent or thrown away (v0.84). */
function VoiceReview({ chatId, v, onSend, onText, writing }: { chatId: string; v: VoiceDraft; onSend: () => void; onText: () => void; writing: boolean }) {
  const { t } = useTranslation();
  const m = useMemo<WaMessage>(() => ({ id: `draft:${v.url}`, chat: chatId, t: 0, me: true, type: 'ptt', text: '', ack: 0, local: v.url, file: { here: true, sec: Math.max(1, Math.round(v.seconds)), mime: v.blob.type } }), [chatId, v]);
  return (
    <div className="wa-voice-review" data-wa-voice-review>
      {v.how === 'interrupted' && <span className="wa-voice-review-note">{t('wa.voice.interrupted')}</span>}
      <div className="wa-voice-review-row">
        <button type="button" className="wa-icon-btn tap" data-red aria-label={t('common.delete')} onClick={() => setWaVoiceDraft(chatId, null)} data-wa-voice-drop>
          <IconTrash size={22} stroke={1.9} />
        </button>
        <div className="wa-voice-review-player">
          <Sound m={m} />
        </div>
        {/* «Текстом» (v1.58.2): the recording rewritten by the garage's AI — clean, in the field; it goes only by «Отправить». */}
        {aiOn() && (
          <button type="button" className="wa-as-text tap" onClick={onText} disabled={writing} data-wa-voice-text>
            {writing ? <Loader size={14} color="currentColor" /> : <IconCursorText size={18} stroke={2} aria-hidden />}
            <span>{writing ? t('wa.asTextBusy') : t('wa.asText')}</span>
          </button>
        )}
        <button type="button" className="wa-send-btn tap" aria-label={t('wa.send')} onClick={onSend} disabled={writing} data-wa-voice-send>
          <SendPlane size={20} />
        </button>
      </div>
    </div>
  );
}

/* ---------- The bottom: «＋», the words, the camera, the microphone ---------- */

interface ComposerProps {
  chatId: string;
  title: string;
  job?: string;
  reply: WaMessage | null;
  replyName: string;
  /** A group: the colour of the one answered. */
  replyColor?: string;
  onReplyDone: () => void;
  onSent: () => void;
  field: React.RefObject<HTMLTextAreaElement>;
  quick?: QuickFor;
  desk: boolean;
  /** v1.58.2: our message being edited (В3); a group (its «@»); our last message that can still be edited (↑ in an empty field). */
  editing: WaMessage | null;
  onEdit: (m: WaMessage | null) => void;
  group: boolean;
  lastMine: () => WaMessage | null;
  /** v1.93: whose numbers are whose — the quick replies of this chat's kind (a PC). */
  people?: Map<string, Who>;
}

/** A PC's emoji panel (v1.58.2, the WhatsApp audit В1): recent, search, groups; a click puts it where the cursor is. */
function EmojiPanel({ onPick, onClose }: { onPick: (e: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [recent] = useState(recentEmoji);
  const found = q.trim() ? findEmoji(q, 80) : null;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      if (box.current?.contains(el) || el.closest('[data-wa-emoji]')) return;
      onClose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [onClose]);
  const cell = (e: string) => (
    <button key={e} type="button" className="wa-emoji-cell" onClick={() => onPick(e)} data-wa-emoji-cell={e}>
      {e}
    </button>
  );
  return (
    <div className="wa-emoji-panel" ref={box} role="dialog" aria-label={t('wa.emoji.title')} data-wa-emoji-panel>
      <label className="wa-emoji-search">
        <IconSearch size={16} stroke={2} aria-hidden />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
            if (e.key === 'Enter' && found?.[0]) {
              e.preventDefault();
              onPick(found[0]);
            }
          }}
          placeholder={t('wa.emoji.search')}
          aria-label={t('wa.emoji.search')}
          data-wa-emoji-q
        />
      </label>
      <div className="wa-emoji-scroll">
        {found ? (
          found.length ? <div className="wa-emoji-grid">{found.map(cell)}</div> : <div className="wa-emoji-none">{t('wa.emoji.none')}</div>
        ) : (
          <>
            {recent.length > 0 && (
              <>
                <div className="wa-emoji-head">{t('wa.emoji.recent')}</div>
                <div className="wa-emoji-grid">{recent.map(cell)}</div>
              </>
            )}
            {EMOJI.map((g) => (
              <section key={g.key}>
                <div className="wa-emoji-head">{t(`wa.emoji.${g.key}`)}</div>
                <div className="wa-emoji-grid">{g.list.map(([e]) => cell(e))}</div>
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function Composer({ chatId, title, job, reply, replyName, replyColor, onReplyDone, onSent, field, quick, desk, editing, onEdit, group, lastMine, people }: ComposerProps) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const [text, setTextState] = useState(() => waDraft(chatId));
  const voiceHint = useRef<string | null>(null);
  const clearVoiceHint = () => {
    if (voiceHint.current) notifications.hide(voiceHint.current);
    voiceHint.current = null;
  };
  useEffect(() => clearVoiceHint, [chatId]);
  // v1.58.2 (В1, В6): the emoji panel; «@» and «:» — what the word before the cursor could be.
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [caret, setCaret] = useState(0);
  const [folk, setFolk] = useState<WaPerson[]>([]);
  const named = useRef(new Map<string, string>());
  useEffect(() => {
    named.current = new Map();
    setFolk([]);
    if (group) void groupPeople(chatId).then(setFolk);
  }, [chatId, group]);
  // Editing (В3): the message's words in the field; done or dropped — the draft back.
  useEffect(() => {
    if (editing) {
      setTextState(editing.text);
      window.setTimeout(() => {
        const el = field.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }, 30);
    } else setTextState(waDraft(chatId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);
  const kept = pickedDrafts.get(chatId);
  const [picked, setPicked] = useState<Picked[] | null>(null);
  const [caption, setCaption] = useState(kept?.caption ?? '');
  const [keptN, setKeptN] = useState(kept?.files.length ?? 0);
  const voice = useWaSel((s) => waVoiceDraft(chatId, s));
  // «＋» of a customer's chat (v0.80): what can be done for them at once; anyone else's — a file, as before.
  const [quickAt, setQuickAt] = useState<{ x: number; y: number } | null>(null);
  const [attachAt, setAttachAt] = useState<{ x: number; y: number } | null>(null);
  const media = useRef<HTMLInputElement>(null);
  // The chat head's «Заказы» (a PC, v1.58.2): the same quick actions, opened under it.
  useEffect(() => {
    if (!desk) return undefined;
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ chat: string; x: number; y: number }>).detail;
      if (d?.chat === chatId) setQuickAt({ x: d.x, y: d.y });
    };
    window.addEventListener('mg-wa-quick', on);
    return () => window.removeEventListener('mg-wa-quick', on);
  }, [desk, chatId]);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  // v1.60 «Ответ как я»: the reply he would send, shown as his bubbles over the field (services/myReply.ts); `fromMine` — the words
  // a variant put in the field («Изменить»): sent as they were — taken, changed — edited, cleared — undone (services/aiTrust.ts).
  const [mine, setMine] = useState<{ busy: boolean; got?: MyReplies; at: number; shown: string[][] } | null>(null);
  const fromMine = useRef<string | null>(null);
  const chatNow = useRef(chatId);
  chatNow.current = chatId;
  useEffect(() => setMine(null), [chatId]);
  const setText = (v: string) => {
    setTextState(v);
    if (!editing) setWaDraft(chatId, v);
    if (fromMine.current !== null && !v.trim()) {
      replyOutcome('closed');
      fromMine.current = null;
    }
  };
  /** Put words where the cursor is (an emoji, a person's «@»), replacing `from`…cursor. */
  const putAt = (words: string, from?: number) => {
    const el = field.current;
    const end = el ? el.selectionEnd : text.length;
    const start = from ?? (el ? el.selectionStart : text.length);
    const next = text.slice(0, start) + words + text.slice(end);
    setText(next);
    const at = start + words.length;
    setCaret(at);
    window.setTimeout(() => {
      field.current?.focus();
      field.current?.setSelectionRange(at, at);
    }, 0);
  };
  const mentionTok = group && !editing ? tokenBefore(text, caret, '@') : null;
  const mentionList = mentionTok
    ? folk
        .filter((p) => {
          const w = mentionTok.word.toLowerCase();
          return !w || p.name.toLowerCase().split(/\s+/).some((x) => x.startsWith(w)) || p.id.startsWith(w);
        })
        .slice(0, 8)
    : [];
  // v1.93: «/» at the start of the field — the garage's commands (its place now): picked, the field is empty again and the place's
  // window opens (nothing goes from here by itself).
  const slash = editing ? null : slashOf(text);
  const [placeOpen, setPlaceOpen] = useState(false);
  const pickSlash = () => {
    setText('');
    haptic('selection');
    setPlaceOpen(true);
  };
  const colonTok = desk ? tokenBefore(text, caret, ':') : null;
  const colonList = colonTok && colonTok.word.length >= 2 ? findEmoji(colonTok.word, 8) : [];
  const pickPerson = (p: WaPerson) => {
    if (!mentionTok) return;
    const user = p.id.split('@')[0];
    named.current.set(user, p.id);
    putAt(`@${user} `, mentionTok.at);
  };
  const pickColon = (e: string) => {
    if (!colonTok) return;
    noteEmoji(e);
    putAt(e, colonTok.at);
  };
  const say = useCallback(
    (e: unknown) => {
      haptic('error');
      // A message in the chat says itself why it did not go (v0.84): a toast only for what never got into it.
      if (inChat(e)) return;
      notifications.show({ color: 'red', message: errorText(e) });
    },
    [errorText],
  );
  const replyRef = useRef(reply);
  replyRef.current = reply;
  const takeReply = () => {
    const q = replyRef.current ?? undefined;
    if (q) onReplyDone();
    return q;
  };
  // Whether the field had the keyboard when «Отправить» was pressed (v1.61.1, the owner's shift of 09/12: sent with the keyboard
  // down, it came up for a second and went — WhatsApp leaves it as it was).
  const sendKeeps = useRef(false);
  const send = () => {
    clearVoiceHint();
    const words = text.trim();
    if (!words) return;
    if (editing) {
      const m = editing;
      onEdit(null);
      haptic('light');
      if (words !== m.text.trim()) void editWa(m, words).catch(say);
      return;
    }
    if (fromMine.current !== null) {
      replyOutcome(words === fromMine.current.trim() ? 'sent' : 'edited');
      fromMine.current = null;
    }
    // «@» (В6): the people named by their number in the words.
    const mentions = [...named.current.entries()].filter(([user]) => words.includes(`@${user}`)).map(([, id]) => id);
    // Gone from the field at once: the message is in the chat, on its way (waiting for the network if there is none).
    setText('');
    const answered = takeReply();
    haptic('light');
    void sendWaText(chatId, words, answered, { queue: true, mentions }).catch(say);
    named.current = new Map();
    onSent();
    if (desk || sendKeeps.current || document.activeElement === field.current) field.current?.focus();
    sendKeeps.current = false;
  };
  // v1.104.1 (замечание №103: «правая кнопка мыши отправка по времени»): a right click on «Отправить» (a hold on a phone, as
  // «Отправить · N» to suppliers) — «Отправить позже», the time picked; the garage's server sends the words then (services/waLater.ts).
  const [laterOpen, setLaterOpen] = useState(false);
  const laterHold = useLongPress(() => {
    if (editing || !text.trim()) return;
    if (!laterCan()) return void notifications.show({ color: 'orange', message: t('later.oldServer') });
    setLaterOpen(true);
  });
  const sendLater = (at: number) => {
    const words = text.trim();
    setLaterOpen(false);
    if (!words) return;
    clearVoiceHint();
    // The words alone go later (the server sends no quote and no «@»): the quote is let go, as by «Отправить».
    takeReply();
    named.current = new Map();
    setText('');
    void sendWaTextAt(chatId, words, at).then(
      (m) => {
        haptic('success');
        undoToast(t('wa.laterMsg.queued', { when: laterWhen(t, at) }), t('common.undo'), () => takeLaterBack(m));
      },
      (e) => {
        // Not handed over: the words back where they were typed.
        if (chatNow.current === chatId && !(field.current?.value ?? '').trim()) setText(words);
        else if (!waDraft(chatId).trim()) setWaDraft(chatId, words);
        say(e);
      },
    );
  };
  /** Taken back before its time: off the server's queue, the words back in the field (when it is empty). */
  const takeLaterBack = (m: LaterMsg) =>
    void unsendWaTextAt(m.key).then((ok) => {
      if (!ok) return void notifications.show({ color: 'orange', message: t('wa.confirm.notBack') });
      haptic('light');
      if (chatNow.current === m.chat && !(field.current?.value ?? '').trim()) {
        setText(m.text);
        field.current?.focus();
      } else if (chatNow.current !== m.chat && !waDraft(m.chat).trim()) setWaDraft(m.chat, m.text);
    }, say);
  /** «Ответ как я»: written (another one — «Ещё»: the next variant, then new ones, never the same again). */
  const askMine = (more = false, force = false) => {
    if (mine?.busy) return;
    haptic('light');
    if (more && mine?.got && mine.at + 1 < mine.got.variants.length) return setMine({ ...mine, at: mine.at + 1 });
    const shown = [...(mine?.shown ?? []), ...(more && mine?.got ? mine.got.variants.map((v) => v.messages) : [])];
    if (mine?.got?.variants.length && !more) replyOutcome('closed');
    // v1.86 (the AI audit К2): «Ответ сейчас не нужен» — and he wants one anyway: the AI was wrong
    else if (force && mine?.got?.need === 'none' && !mine.got.variants.length) replyOutcome('closed');
    setMine({ busy: true, at: 0, shown });
    const asked = chatId;
    // v1.80 (note #60): «Ещё» and «Всё равно предложить» — a message even when the AI found none is needed
    void writeMyReply(asked, shown, { force: force || more, ui: i18n.language === 'en' ? 'en' : 'ru' }).then((got) => {
      if (chatNow.current !== asked) return;
      if (!got) {
        haptic('error');
        notifications.show({ color: 'orange', message: t('wa.mine.none') });
        return setMine(null);
      }
      haptic('success');
      setMine({ busy: false, got, at: 0, shown });
    });
  };
  const mineNow = mine?.got?.variants[mine.at];
  /** Sent as his separate messages, in order — by his tap only (v0.84.4). */
  const sendMine = () => {
    clearVoiceHint();
    if (!mineNow) return;
    setMine(null);
    replyOutcome('sent');
    const answered = takeReply();
    haptic('light');
    let going: Promise<unknown> = Promise.resolve();
    mineNow.messages.forEach((m, i) => {
      going = going.then(() => sendWaText(chatId, m, i === 0 ? answered : undefined, { queue: true }));
    });
    going.catch(say);
    onSent();
  };
  /** «Изменить»: the reply in the field, one message a line — he changes it and sends it himself. */
  const editMine = () => {
    if (!mineNow) return;
    const words = mineNow.messages.join('\n');
    setMine(null);
    setText(words);
    fromMine.current = words;
    window.setTimeout(() => {
      const el = field.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }, 30);
  };
  const closeMine = () => {
    // v1.86 (the AI audit К2): «Ответ сейчас не нужен» closed — he agrees, the AI was right (until v1.86 counted as undone)
    if (mine?.got) replyOutcome(mine.got.need === 'none' && !mine.got.variants.length ? 'agreed' : 'closed');
    setMine(null);
  };
  const mic = useMic(chatId, takeReply, onSent, say, desk);
  // «Текстом»: what was said, rewritten clean by the garage's AI, put in the field — never sent by itself.
  const [writing, setWriting] = useState(false);
  const wantText = useRef(false);
  const asText = (v: VoiceDraft) => {
    if (writing) return;
    setWriting(true);
    void aiDictate(v.blob)
      .then((r) => {
        const words = r?.message.trim();
        if (!words) {
          haptic('error');
          notifications.show({ color: 'orange', message: t('wa.asTextFailed') });
          return;
        }
        setWaVoiceDraft(chatId, null);
        const was = waDraft(chatId).trim();
        setText(was ? `${was}\n${words}` : words);
        haptic('success');
        clearVoiceHint();
        voiceHint.current = notifications.show({ message: t('wa.asTextHint') });
        window.setTimeout(() => field.current?.focus(), 60);
      })
      .catch(() => notifications.show({ color: 'orange', message: t('wa.asTextFailed') }))
      .finally(() => setWriting(false));
  };
  // Locked recording → «Текстом»: stopped first, then written.
  useEffect(() => {
    if (voice && wantText.current) {
      wantText.current = false;
      asText(voice);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice]);
  const sendDraftVoice = () => {
    clearVoiceHint();
    if (!voice) return;
    const v = voice;
    setWaVoiceDraft(chatId, null);
    haptic('success');
    void sendWaVoice(chatId, v.blob, v.seconds, takeReply()).catch(say);
    onSent();
  };
  const pick = (list: File[]) => {
    if (!list.length) return;
    const was = pickedDrafts.get(chatId)?.files ?? [];
    const files = [...was, ...list.map((file) => ({ file, url: ['photo', 'video'].includes(sendKind(file)) ? URL.createObjectURL(file) : undefined }))];
    pickedDrafts.set(chatId, { files, caption });
    setKeptN(files.length);
    setPicked(files);
  };
  // Closed without sending: kept with the chat (the field's «📎 N» opens it again).
  const closePicked = () => {
    if (picked) pickedDrafts.set(chatId, { files: picked, caption });
    setPicked(null);
  };
  const dropPicked = () => {
    (picked ?? pickedDrafts.get(chatId)?.files ?? []).forEach((p) => p.url && URL.revokeObjectURL(p.url));
    pickedDrafts.delete(chatId);
    setKeptN(0);
    setCaption('');
    setPicked(null);
  };
  const sendFiles = () => {
    clearVoiceHint();
    const list = picked ?? [];
    const words = caption;
    const answered = takeReply();
    pickedDrafts.delete(chatId);
    setKeptN(0);
    setCaption('');
    setPicked(null);
    haptic('light');
    window.setTimeout(() => list.forEach((p) => p.url && URL.revokeObjectURL(p.url)), 1500);
    // One after another, in the order picked; the caption — and the answer — with the first.
    let before: Promise<unknown> | undefined;
    list.forEach((p, i) => {
      const going = sendWaFile(chatId, p.file, { name: p.file.name || 'file', caption: i === 0 ? words : '', quote: i === 0 ? answered : undefined, queue: true, after: before });
      going.catch(say);
      before = going;
    });
    onSent();
  };
  const input = (ref: React.RefObject<HTMLInputElement>, attrs: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input
      ref={ref}
      type="file"
      hidden
      {...attrs}
      onChange={(e) => {
        const list = [...(e.currentTarget.files ?? [])];
        e.currentTarget.value = '';
        pick(list);
      }}
    />
  );
  const typed = !!text.trim();
  const holding = mic.phase === 'hold';
  const locked = mic.phase === 'locked';
  const noteText = mic.note === 'hint' ? t('wa.voice.hold') : mic.note === 'denied' ? t(desk ? 'wa.voice.deniedDesk' : 'wa.voice.denied') : mic.note === 'interrupted' ? t('wa.voice.interrupted') : mic.note === 'allowed' ? t(desk ? 'wa.voice.allowedDesk' : 'wa.voice.allowed') : '';

  // What is being answered or changed: the top of the field's own capsule (v1.83); over the recording — by itself.
  const above = editing ? (
    <div className="wa-replying" role="group" aria-label={t('wa.edit.title')} data-wa-editing>
      <span className="wa-replying-body" style={{ '--qc': 'var(--wa-quote-me)' } as React.CSSProperties}>
        <span className="wa-quote-text">
          <span className="wa-quote-who">
            <IconPencil size={14} stroke={2} aria-hidden /> {t('wa.edit.title')}
          </span>
          <span className="wa-quote-line">{plainWords(editing.text)}</span>
        </span>
      </span>
      <button type="button" className="wa-icon-btn tap" aria-label={t('common.cancel')} onClick={() => onEdit(null)} data-wa-edit-x>
        <IconX size={18} stroke={2.2} />
      </button>
    </div>
  ) : reply ? (
    <div className="wa-replying" role="group" aria-label={t('wa.reply')} data-wa-replying>
      <span className="wa-replying-body" style={{ '--qc': reply.me ? 'var(--wa-quote-me)' : (replyColor ?? 'var(--wa-quote-other)') } as React.CSSProperties}>
        <QuoteBody type={reply.type} text={reply.text} name={reply.me ? t('wa.you') : replyName} thumb={reply.file?.thumb} />
      </span>
      <button type="button" className="wa-icon-btn tap" aria-label={t('common.cancel')} onClick={onReplyDone} data-wa-reply-x>
        <IconX size={18} stroke={2.2} />
      </button>
    </div>
  ) : null;
  const reviewing = !!voice && !locked && !holding;

  return (
    <div className="wa-composer" data-wa-composer-box>
      {mentionList.length > 0 && (
        <div className="wa-suggest" role="listbox" aria-label={t('wa.mention')} data-wa-mentions>
          {mentionList.map((p) => (
            <button key={p.id} type="button" role="option" aria-selected={false} className="wa-suggest-row" onMouseDown={(e) => e.preventDefault()} onClick={() => pickPerson(p)} data-wa-mention={p.id}>
              <span className="wa-suggest-name">{p.name || `+${p.id.split('@')[0]}`}</span>
              {p.name && p.id.endsWith('@c.us') && <span className="wa-suggest-sub">+{p.id.split('@')[0]}</span>}
            </button>
          ))}
        </div>
      )}
      {slash && (
        <div className="wa-suggest" role="listbox" aria-label={t('wa.slash.title')} data-wa-slash>
          <button type="button" role="option" aria-selected className="wa-suggest-row" onMouseDown={(e) => e.preventDefault()} onClick={pickSlash} data-wa-slash-place>
            <span className="wa-suggest-name">📍 {t('wa.slash.place')}</span>
            <span className="wa-suggest-sub">{t('wa.slash.placeSub')}</span>
          </button>
        </div>
      )}
      {colonList.length > 0 && (
        <div className="wa-suggest wa-suggest-row-emoji" role="listbox" aria-label={t('wa.emoji.title')} data-wa-colon>
          {colonList.map((e) => (
            <button key={e} type="button" className="wa-emoji-cell" onMouseDown={(ev) => ev.preventDefault()} onClick={() => pickColon(e)} data-wa-colon-pick={e}>
              {e}
            </button>
          ))}
        </div>
      )}
      {emojiOpen && (
        <EmojiPanel
          onClose={() => setEmojiOpen(false)}
          onPick={(e) => {
            noteEmoji(e);
            putAt(e);
          }}
        />
      )}
      {mine && (
        <div className="wa-mine" role="group" aria-label={t('wa.mine.title')} aria-busy={mine.busy} data-wa-mine={mine.busy ? 'busy' : 'ready'}>
          <div className="wa-mine-head">
            <AiMark size={18} busy={mine.busy} />
            <span className="wa-mine-title">{mine.busy ? t('wa.mine.writing') : t('wa.mine.title')}</span>
            {!!mine.got && mine.got.variants.length > 1 && (
              <span className="wa-mine-count tnum">
                {mine.at + 1}/{mine.got.variants.length}
              </span>
            )}
            <button type="button" className="wa-icon-btn tap" aria-label={t('common.close')} onClick={closeMine} data-wa-mine-x>
              <IconX size={20} stroke={2} />
            </button>
          </div>
          {!mineNow && mine.got?.need === 'none' ? (
            // v1.80 (note #60): he already said everything and nothing new happened — said why; one anyway at a tap
            <>
              <div className="wa-mine-none" data-wa-mine-none>
                <span className="wa-mine-none-title">{t('wa.mine.notNeeded')}</span>
                {mine.got.why && (
                  <span className="wa-mine-why" dir="auto">
                    {mine.got.why}
                  </span>
                )}
              </div>
              <div className="wa-mine-actions">
                <button type="button" className="wa-mine-act tap" onClick={() => askMine(false, true)} data-wa-mine-anyway>
                  {t('wa.mine.anyway')}
                </button>
              </div>
            </>
          ) : mineNow ? (
            <>
              <div className="wa-mine-bubbles" data-wa-mine-bubbles>
                {mineNow.messages.map((m, i) => (
                  <div key={i} className="wa-mine-bubble" dir="auto">
                    {m}
                  </div>
                ))}
              </div>
              <div className="wa-mine-actions">
                <button type="button" className="wa-mine-act tap" onClick={() => askMine(true)} data-wa-mine-more>
                  {t('wa.mine.more')}
                </button>
                <button type="button" className="wa-mine-act tap" onClick={editMine} data-wa-mine-edit>
                  {t('wa.mine.edit')}
                </button>
                <button type="button" className="wa-mine-send tap" onClick={sendMine} data-wa-mine-send>
                  <SendPlane size={18} />
                  <span>{mineNow.messages.length > 1 ? t('wa.mine.sendN', { n: mineNow.messages.length }) : t('wa.send')}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="wa-mine-wait" aria-hidden>
              <span />
              <span />
            </div>
          )}
        </div>
      )}
      <LaterMsgs chatId={chatId} onBack={takeLaterBack} onRetry={(m) => void retryWaTextAt(m.key).catch(say)} />
      {keptN > 0 && !picked && (
        <div className="wa-kept-files">
          <button type="button" className="wa-kept-open tap" onClick={() => setPicked(pickedDrafts.get(chatId)?.files ?? null)} data-wa-kept>
            <IconPaperclip size={16} stroke={2} aria-hidden /> {t('wa.keptFiles', { count: keptN })}
          </button>
          <button type="button" className="wa-icon-btn tap" aria-label={t('common.delete')} onClick={dropPicked}>
            <IconX size={18} stroke={2} />
          </button>
        </div>
      )}
      {noteText && (
        <div className="wa-mic-note" role="status" data-wa-mic-note={mic.note}>
          <span>{noteText}</span>
          {mic.note === 'hint' && (
            <button type="button" className="wa-mic-note-btn tap" onClick={() => mic.startLocked()} data-wa-rec-start>
              {t('wa.voice.start')}
            </button>
          )}
        </div>
      )}
      {(reviewing || locked || holding) && above}
      {reviewing && voice ? (
        <VoiceReview chatId={chatId} v={voice} onSend={sendDraftVoice} onText={() => asText(voice)} writing={writing} />
      ) : locked ? (
        // Locked (v0.84): it records on without the finger — the seconds and the signal; 🗑 · ■ (to listen first) · ➤.
        <div className="wa-rec-locked" data-wa-rec-locked>
          <div className="wa-rec-locked-top">
            <span className="wa-rec-dot" aria-hidden />
            <span className="wa-rec-time tnum" role="timer" aria-live="off">
              {mic.asking && !mic.recording ? t('wa.voice.asking') : clock(mic.seconds)}
            </span>
            {mic.recording && <LiveBars stream={mic.stream} />}
          </div>
          <div className="wa-rec-locked-row">
            <button type="button" className="wa-icon-btn tap" data-red aria-label={t('common.delete')} onClick={() => mic.cancel()} data-wa-rec-drop>
              <IconTrash size={24} stroke={1.9} />
            </button>
            <button type="button" className="wa-rec-stop tap" aria-label={t('wa.voice.stop')} onClick={() => mic.stop()} disabled={!mic.recording} data-wa-rec-stop>
              <IconPlayerStopFilled size={18} />
            </button>
            {aiOn() && <button
              type="button"
              className="wa-as-text tap"
              onClick={() => {
                wantText.current = true;
                mic.stop();
              }}
              disabled={!mic.recording}
              data-wa-rec-text
            >
              <IconCursorText size={18} stroke={2} aria-hidden />
              <span>{t('wa.asText')}</span>
            </button>}
            <button type="button" className="wa-send-btn tap" aria-label={t('wa.send')} onClick={() => mic.send()} disabled={!mic.recording} data-wa-rec-send>
              <SendPlane size={20} />
            </button>
          </div>
        </div>
      ) : (
        <>
        {desk && people && !typed && !editing && !mine && !voice && (
          <QuickReplyRow
            chatId={chatId}
            people={people}
            onSend={(words) => {
              haptic('light');
              void sendWaText(chatId, words, takeReply(), { queue: true }).catch(say);
              onSent();
            }}
            onPut={(words) => {
              setText(words);
              window.setTimeout(() => {
                field.current?.focus();
                field.current?.setSelectionRange(words.length, words.length);
              }, 0);
            }}
          />
        )}
        <div className="wa-input-row" data-wa-composer>
          {desk && (
            <button type="button" className="wa-icon-btn tap" aria-label={t('wa.emoji.title')} aria-expanded={emojiOpen} onClick={() => setEmojiOpen((v) => !v)} data-wa-emoji hidden={holding}>
              <IconMoodSmile size={25} stroke={1.8} />
            </button>
          )}
          <button
            type="button"
            className="wa-icon-btn tap"
            aria-label={desk ? t('wa.addFile.title') : t('wa.quick.title')}
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              // A PC (v1.58.2, В2): «＋» — only what is attached; the job's actions — the head's own button.
              if (desk) setAttachAt({ x: Math.round(r.left), y: Math.round(r.top - 4) });
              else setQuickAt({ x: r.left, y: r.top - 4 });
            }}
            data-wa-plus
            hidden={holding}
          >
            <IconPlus size={26} stroke={1.8} />
          </button>
          {holding ? (
            // Held (v0.81): in the field's place — the red dot and the seconds; slide left to throw it away, up to lock.
            <div className="wa-rec" role="status" aria-live="polite" data-wa-rec>
              <span className="wa-rec-dot" aria-hidden />
              <span className="wa-rec-time tnum">{mic.asking && !mic.recording ? t('wa.voice.asking') : clock(mic.seconds)}</span>
              <span className="wa-rec-cancel" style={{ transform: `translateX(${Math.max(-CANCEL_PX, mic.slide.x)}px)`, opacity: 1 - Math.min(1, -mic.slide.x / CANCEL_PX) * 0.7 }}>
                <IconChevronLeft size={16} stroke={2.2} aria-hidden /> {t('wa.voice.slide')}
              </span>
            </div>
          ) : (
            <div className="wa-input" data-mine-btn={(!typed && !editing && !mine && aiOn()) || undefined} data-above={above ? true : undefined}>
              {above}
              {!typed && !editing && !mine && aiOn() && (
                <button type="button" className="wa-mine-btn tap" aria-label={t('wa.mine.button')} onClick={() => askMine()} data-wa-mine-btn>
                  <AiMark size={20} />
                </button>
              )}
              <Textarea
                ref={field}
                aria-label={t('wa.message')}
                placeholder={t('wa.message')}
                autosize
                minRows={1}
                maxRows={6}
                value={text}
                onChange={(e) => {
                  setText(e.currentTarget.value);
                  setCaret(e.currentTarget.selectionStart ?? 0);
                }}
                onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
                onKeyDown={(e) => {
                  const el = e.currentTarget;
                  // «@» and «:» lists: Tab or Enter — the first.
                  if ((e.key === 'Tab' || e.key === 'Enter') && !e.shiftKey && slash) {
                    e.preventDefault();
                    pickSlash();
                    return;
                  }
                  if ((e.key === 'Tab' || e.key === 'Enter') && !e.shiftKey && (mentionList.length || colonList.length)) {
                    e.preventDefault();
                    if (mentionList.length) pickPerson(mentionList[0]);
                    else pickColon(colonList[0]);
                    return;
                  }
                  // Ctrl+B · I · Shift+X (В7): as WhatsApp marks words.
                  const mark = e.ctrlKey && !e.altKey ? (e.code === 'KeyB' && !e.shiftKey ? '*' : e.code === 'KeyI' && !e.shiftKey ? '_' : e.code === 'KeyX' && e.shiftKey ? '~' : '') : '';
                  if (mark) {
                    e.preventDefault();
                    const w = wrapMark(text, el.selectionStart, el.selectionEnd, mark);
                    setText(w.text);
                    window.setTimeout(() => field.current?.setSelectionRange(w.from, w.to), 0);
                    return;
                  }
                  // ↑ in an empty field (В3): our last message — edited.
                  if (e.key === 'ArrowUp' && !text && !editing && fineMouse()) {
                    const m = lastMine();
                    if (m) {
                      e.preventDefault();
                      onEdit(m);
                    }
                    return;
                  }
                  if (e.key === 'Escape' && editing) {
                    e.preventDefault();
                    e.stopPropagation();
                    onEdit(null);
                    return;
                  }
                  if (fineMouse() && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault();
                    send();
                  }
                }}
                onPaste={(e) => {
                  // A screenshot pasted on a PC is a photo to send.
                  const list = [...(e.clipboardData?.files ?? [])];
                  if (list.length) {
                    e.preventDefault();
                    pick(list);
                  }
                }}
                data-wa-field
              />
            </div>
          )}
          {typed || editing ? (
            <button
              type="button"
              className="wa-send-btn tap"
              aria-label={editing ? t('wa.edit.save') : t('wa.send')}
              {...laterHold.handlers}
              onPointerDown={(e) => {
                laterHold.handlers.onPointerDown(e);
                sendKeeps.current = document.activeElement === field.current;
              }}
              onClick={() => {
                // A hold (a right click) opened «Отправить позже»: the click after it is not «Отправить».
                if (laterHold.consumeClick()) return;
                send();
              }}
              data-wa-send
            >
              {editing ? <IconCheck size={22} stroke={2.4} /> : <SendPlane size={20} />}
            </button>
          ) : (
            <>
              {!holding && !desk && (
                <button type="button" className="wa-icon-btn tap" aria-label={t('wa.camera')} onClick={() => camera.current?.click()} data-wa-camera>
                  <IconCamera size={25} stroke={1.8} />
                </button>
              )}
              {/* The microphone: held — it records; let go — sent; slid left — thrown away; up — locked. */}
              {canRecord() && (
                <span className="wa-mic-wrap">
                  {holding && (
                    <span className="wa-lock" style={{ transform: `translateY(${Math.max(-LOCK_PX, mic.slide.y)}px)` }} aria-hidden>
                      <IconLock size={18} stroke={2} />
                      <IconChevronUp size={16} stroke={2.2} />
                    </span>
                  )}
                  <button type="button" className="wa-mic" data-rec={holding || undefined} aria-label={t('wa.voice.mic')} {...mic.handlers} data-wa-mic>
                    <IconMicrophone size={25} stroke={1.8} />
                  </button>
                </span>
              )}
            </>
          )}
        </div>
        </>
      )}
      {input(gallery, { multiple: true, 'data-wa-file': '' } as React.InputHTMLAttributes<HTMLInputElement>)}
      {input(camera, { accept: 'image/*,video/*', capture: 'environment' })}
      {input(media, { multiple: true, accept: 'image/*,video/*' })}
      {desk && (
        <DeskMenu
          at={attachAt}
          items={
            attachAt
              ? [
                  { key: 'doc', label: t('wa.addFile.doc'), icon: IconFile, onClick: () => gallery.current?.click() },
                  { key: 'media', label: t('wa.addFile.media'), icon: IconPhoto, onClick: () => media.current?.click() },
                ]
              : []
          }
          onClose={() => setAttachAt(null)}
        />
      )}
      <SheetFor value={picked}>
        {(list, o) => (
          <FilesSheet
            files={list}
            to={title}
            job={job}
            opened={o}
            caption={caption}
            onCaption={(c) => {
              setCaption(c);
              const k = pickedDrafts.get(chatId);
              if (k) k.caption = c;
            }}
            onClose={closePicked}
            onSend={sendFiles}
            onDrop={dropPicked}
            desk={desk}
            onMore={() => gallery.current?.click()}
            onAdd={pick}
            onRemove={(i) => {
              const all = picked ?? [];
              const gone = all[i];
              if (gone?.url) URL.revokeObjectURL(gone.url);
              const files = all.filter((_, k) => k !== i);
              pickedDrafts.set(chatId, { files, caption });
              setKeptN(files.length);
              setPicked(files);
            }}
            onReplace={(i, file) => {
              const all = picked ?? [];
              const was = all[i];
              if (!was) return;
              if (was.url) URL.revokeObjectURL(was.url);
              const files = all.map((p, k) => (k === i ? { file, url: URL.createObjectURL(file) } : p));
              pickedDrafts.set(chatId, { files, caption });
              setPicked(files);
            }}
          />
        )}
      </SheetFor>
      {/* «＋» (v0.80.3): a customer's chat — their jobs; any other — any job found, and files as ever. */}
      {placeOpen && <GaragePlaceSheet chatId={chatId} to={title} opened={placeOpen} onClose={() => setPlaceOpen(false)} />}
      <LazySheet opened={laterOpen}>{(o) => <SendLaterSheet opened={o} onClose={() => setLaterOpen(false)} onPick={sendLater} />}</LazySheet>
      <ChatQuick chatId={chatId} quick={quick ?? {}} desk={desk} at={quickAt} opened={!!quickAt} onClose={() => setQuickAt(null)} onFiles={() => gallery.current?.click()} />
    </div>
  );
}

/* ---------- A message lifted with its menu (v0.84) ---------- */

/**
 * A long press on a phone (v0.84, «удержание сообщения открывает меню рядом с ним»): the chat dims, the message lifts where
 * it was (moved only as far as needed to fit its menu on the screen) and its menu stands under it — «Ответить»,
 * «Скопировать», «Переслать»… as the iPhone's menus are: the words on the left, the symbol on the right. A tap outside,
 * «Назад» or Escape put it down.
 * v1.83: the six reactions stand over the message, what is done every day — a row of signs with a word under each — at the top of its
 * menu, the rest under them: nine lines in a column were half a screen, and «Переслать» was the sixth of them.
 */
const QUICK_ACTS = ['reply', 'forward', 'copy', 'file', 'select'];
/** The bar of reactions over the message, with the room under it. */
const REACT_H = 58;
function MessageFocus({ el, me, items, onClose, react }: { el: HTMLElement; me: boolean; items: DeskMenuItem[]; onClose: () => void; react?: { mine?: string; onPick: (e: string) => void } }) {
  const release = useHistoryLayer('mgWaMenu', onClose);
  const close = useCallback(() => {
    release();
    onClose();
  }, [release, onClose]);
  const msg = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const quick = QUICK_ACTS.map((k) => items.find((a) => a.key === k)).filter((a): a is DeskMenuItem => !!a).slice(0, 4);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [close]);
  const run = (a: DeskMenuItem) => {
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
      <div className="wa-chat wa-focus-msg" ref={msg} aria-hidden style={place ? ({ top: place.top, left: place.left, width: place.width, maxHeight: place.max, '--shift': `${place.shift}px` } as React.CSSProperties) : { visibility: 'hidden' }} />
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

/* ---------- The chat ---------- */

/** Where the chat scrolls: the phone screen's own scroll view, or the pane of the PC's window. */
function useScroller(pane: React.RefObject<HTMLDivElement>) {
  const screen = useScreen();
  return useCallback(() => screen?.scroller.current ?? pane.current, [screen, pane]);
}

export function ChatThread({
  chatId,
  title,
  group,
  people,
  desk,
  quick,
  who,
  phone,
  job,
  top: head,
}: {
  chatId: string;
  title: string;
  group: boolean;
  people: Map<string, Who>;
  desk: boolean;
  /** Whose chat it is, for «＋»'s quick actions (v0.80). */ quick?: QuickFor;
  /** Who the chat is with, and their number: a customer's message forwarded says whose it is (v0.80.3). */ who?: Who;
  phone?: string;
  /** The job the chat is opened on (v0.84): said in a file's preview. */ job?: string;
  /** Over the messages, in the pane (a PC's chat head). */ top?: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useLang();
  const errorText = useErrorText();
  // Only this chat's part of the store (v0.80.2): a message in another chat does not draw this one again.
  const prefs = useWaPrefs();
  const screen = useScreen();
  const ready = useWaSel(waReady);
  const list = useWaSel((s) => s.messages[chatId]);
  const meta = useWaSel((s) => s.meta[chatId]);
  const unread = useWaSel((s) => s.chats.find((c) => c.id === chatId)?.unread ?? 0);
  const pane = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const scroller = useScroller(pane);
  // The message being answered — the chat's own (v0.84): it stays with it when another job or chat is opened meanwhile.
  const [reply, setReplyState] = useState<WaMessage | null>(() => waReplyOf(chatId));
  const setReply = useCallback(
    (m: WaMessage | null) => {
      setReplyState(m);
      setWaReply(chatId, m);
    },
    [chatId],
  );
  // `sel` (v1.58.2, the owner: «не могу копировать кусочек текста — сразу копируется всё»): the words picked in the message when
  // its menu opened (a PC's mouse) — «Скопировать выделенное» copies them.
  const [menu, setMenu] = useState<{ m: WaMessage; at?: { x: number; y: number }; el?: HTMLElement; sel?: string } | null>(null);
  // «Выбрать текст»: the message's words where the phone's own selection works (a long press there picks words, not the menu).
  const [picking, setPicking] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  // A photo being drawn on, to go back to this chat (v1.60.1, feedback #46).
  const [drawing, setDrawing] = useState<WaMessage | null>(null);
  // «Создать заказ» on a photo (v1.78, note #54): the photo being asked of the garage's AI.
  const [photoJob, setPhotoJob] = useState<string | null>(null);
  const [film, setFilm] = useState<{ el: HTMLVideoElement; m: WaMessage } | null>(null);
  const [down, setDown] = useState(false);
  // The newest message when the end went out of sight (v0.84): what came after it is counted on the way down.
  const [awayAt, setAwayAt] = useState<string | null>(null);
  const lastId = useRef<string | undefined>(undefined);
  // A message being forwarded: the chat it goes to is picked (v0.80.3).
  const [forwarding, setForwarding] = useState<WaMessage[] | null>(null);
  // v1.101 (the owner's note №99): a customer's file kept as their document (an insurance policy, a passing) — its sheet.
  const [toDoc, setToDoc] = useState<DocTarget | null>(null);
  // «Удалить у всех» (v0.83): asked first — it cannot be taken back.
  const [delAll, setDelAll] = useState<WaMessage | null>(null);
  // v1.58.2 (the WhatsApp audit П3, П5, В3): messages picked with ticks; «Удалить у себя» asked first; our message being edited;
  // a PC's reactions opened from the message's menu.
  const [picked, setPickedIds] = useState<Set<string>>(() => new Set());
  const [delMe, setDelMe] = useState<WaMessage[] | null>(null);
  const [editing, setEditing] = useState<WaMessage | null>(null);
  const [reactAt, setReactAt] = useState<{ m: WaMessage; at: { x: number; y: number } } | null>(null);
  const selecting = picked.size > 0;
  useEffect(() => {
    setPickedIds(new Set());
    setEditing(null);
  }, [chatId]);
  useEffect(() => {
    if (!selecting) return undefined;
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setPickedIds(new Set());
      }
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [selecting]);
  // How many waited when the chat was opened: «N непрочитанных» stays where they began until the chat is left.
  const [unreadAtOpen] = useState(unread);

  // Read when the chat is opened, and again when WhatsApp is back.
  useEffect(() => {
    if (ready) void loadMessages(chatId);
  }, [chatId, ready]);
  // On a screen (v0.87): read again after a gap — what WhatsApp said while this device did not hear it comes in.
  useEffect(() => showingChat(chatId), [chatId]);

  // Seen: the chat is in front, the app in sight — its unread goes, here and on the phone.
  // v0.99 (audit W6): after two seconds on the screen — a chat opened for a moment keeps its unread (and the customer sees no
  // blue ticks yet). The device's own «Непрочитано» mark goes as the chat is opened.
  useEffect(() => setUnreadMark(chatId, false), [chatId]);
  // A PC (v1.57, WhatsApp audit К7): a chat opened — the cursor in its message field, as WhatsApp Web; not while the chats'
  // search is being used (its ↑ ↓ open chat after chat, the hand stays in it).
  useEffect(() => {
    if (!desk || !fineMouse()) return;
    const was = document.activeElement;
    if (was instanceof HTMLInputElement && was.closest('.wa-list-head')) return;
    field.current?.focus({ preventScroll: true });
  }, [chatId, desk]);
  useEffect(() => {
    if (!prefs.seen || !unread || !list) return;
    if (document.visibilityState !== 'visible' || (screen && !screen.front())) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === 'visible' && (!screen || screen.front())) void seenWa(chatId);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [chatId, unread, prefs.seen, list, screen]);

  // A phone (v0.84): the chat's wallpaper over the whole screen, the bar under it WhatsApp's; its height kept for the list.
  useLayoutEffect(() => {
    const el = screen?.scroller.current?.closest<HTMLElement>('.screen');
    if (!el || desk) return undefined;
    el.setAttribute('data-wa-wall', '');
    return () => el.removeAttribute('data-wa-wall');
  }, [screen, desk]);

  /* ----- Where the chat stands ----- */
  const atEnd = useRef(true);
  const toEnd = useCallback(
    (smooth: boolean) => {
      const el = scroller();
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
    },
    [scroller],
  );
  // The day of what is at the top, floating over the chat while it scrolls (v0.84, as WhatsApp): gone a moment after. Written to its
  // own element (v1.83): as the chat's state it drew every message again at each day's edge.
  const floatDay = useRef<HTMLDivElement>(null);
  const floatTimer = useRef<number>();
  useEffect(() => {
    const el = scroller();
    if (!el) return undefined;
    let frame = 0;
    const on = () => {
      frame = 0;
      const far = el.scrollHeight - el.scrollTop - el.clientHeight;
      const end = far < 140;
      if (end !== atEnd.current) setAwayAt(end ? null : (lastId.current ?? null));
      atEnd.current = end;
      setDown(far > 400);
      // Which day is under the top edge: the last day section that begins above it.
      const days = fill.current?.querySelectorAll<HTMLElement>('.wa-day');
      if (days?.length) {
        const edge = el.getBoundingClientRect().top + (screen ? screen.nav.getBoundingClientRect().height : 0) + 8;
        let day = '';
        // (A day's own pill in sight just under the edge — it begins its section: no floating one over it, any day's.)
        let own = false;
        for (const d of days) {
          const at = d.getBoundingClientRect().top;
          if (at > edge - 46 && at < edge + 22) own = true;
          if (at > edge) break;
          day = d.dataset.day ?? '';
        }
        const box = floatDay.current;
        // (Its text node is written to, not replaced: a node added makes the browser look at the whole screen's style again.)
        const words = box?.firstElementChild?.firstChild;
        if (box && words) {
          if (day && words.nodeValue !== day) words.nodeValue = day;
          box.toggleAttribute('data-on', !!day && !own);
          window.clearTimeout(floatTimer.current);
          floatTimer.current = window.setTimeout(() => box.removeAttribute('data-on'), 1200);
        }
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(on);
    };
    el.addEventListener('scroll', schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(floatTimer.current);
      el.removeEventListener('scroll', schedule);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scroller, chatId]);
  // The bar's height (it grows with the words, a reply, a recording): the messages end just above it; at the end — kept there.
  useLayoutEffect(() => {
    const b = bottom.current?.closest<HTMLElement>('.sticky-bar') ?? bottom.current;
    const sc = screen?.scroller.current?.closest<HTMLElement>('.screen');
    if (!b || !sc || desk) return undefined;
    const ro = new ResizeObserver(() => {
      sc.style.setProperty('--wa-foot', `${Math.ceil(b.getBoundingClientRect().height)}px`);
      if (atEnd.current) toEnd(false);
    });
    ro.observe(b);
    return () => {
      ro.disconnect();
      sc.style.removeProperty('--wa-foot');
    };
  }, [screen, desk, toEnd, ready]);
  // (A PC: the pane gets shorter as the field grows — a reply, long words, a recording; at the end it stays at the end, v1.83.)
  useLayoutEffect(() => {
    const el = pane.current;
    if (!desk || !el) return undefined;
    const ro = new ResizeObserver(() => {
      if (atEnd.current) toEnd(false);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [desk, toEnd, ready]);
  // On a phone the chat reaches down to the composer: a few messages sit just above it (as in a messenger).
  useLayoutEffect(() => {
    const el = fill.current;
    const sc = screen?.scroller.current;
    if (!el || !sc) return undefined;
    const update = () => {
      const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
      const body = el.closest('.screen-body');
      const below = body ? parseFloat(getComputedStyle(body).paddingBottom) || 0 : 120;
      el.style.minHeight = `${Math.max(0, Math.floor(sc.clientHeight - top - below))}px`;
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(sc);
    return () => ro.disconnect();
  }, [screen, chatId]);
  // Opened: at the first unread (its line near the top), else at the newest. A new message: brought into sight if the end
  // was in sight, or it is one's own; otherwise counted on the way down. Older ones put on top: what was in sight stays.
  const seen = useRef<{ chat: string; first?: string; last?: string; height: number }>({ chat: '', height: 0 });
  const [whole, setWhole] = useState(false);
  const hasList = !!list;
  useEffect(() => {
    if (!hasList || whole) return undefined;
    let frame = requestAnimationFrame(() => {
      frame = window.setTimeout(() => setWhole(true), 0) as unknown as number;
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(frame);
    };
  }, [hasList, whole]);
  const shown = useMemo(() => (!list || whole || list.length <= FIRST_ROWS || unreadAtOpen >= FIRST_ROWS - 2 ? list : list.slice(-FIRST_ROWS)), [list, whole, unreadAtOpen]);
  const firstId = shown?.[0]?.id;
  const last = shown?.[shown.length - 1];
  lastId.current = last?.id;
  const fresh = useMemo(() => {
    if (!awayAt || !list) return 0;
    const at = list.findIndex((m) => m.id === awayAt);
    return at < 0 ? 0 : list.slice(at + 1).filter((m) => !m.me).length;
  }, [awayAt, list]);
  useLayoutEffect(() => {
    const el = scroller();
    if (!el || !list) return;
    const was = seen.current;
    if (was.chat !== chatId || !was.last) {
      const line = fill.current?.querySelector<HTMLElement>('[data-wa-unread-line]');
      if (line) {
        const navH = screen ? screen.nav.getBoundingClientRect().height : 0;
        el.scrollTop += line.getBoundingClientRect().top - el.getBoundingClientRect().top - navH - 56;
        const far = el.scrollHeight - el.scrollTop - el.clientHeight;
        atEnd.current = far < 140;
      } else toEnd(false);
    } else if (last && last.id !== was.last) {
      if (atEnd.current || last.me) toEnd(was.chat === chatId);
    } else if (firstId !== was.first) el.scrollTop += el.scrollHeight - was.height;
    seen.current = { chat: chatId, first: firstId, last: last?.id, height: el.scrollHeight };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, firstId, last?.id, shown?.length]);

  // At the end, it stays at the end (v0.84): whatever grows there — a picture coming in, «Ошибка отправки» under a message.
  useEffect(() => {
    const el = fill.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let h = el.getBoundingClientRect().height;
    const ro = new ResizeObserver((entries) => {
      const now = entries[0]?.contentRect.height ?? h;
      if (now > h && atEnd.current) toEnd(false);
      h = now;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [toEnd, chatId]);

  // Older messages: asked for when the top comes near.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = top.current;
    if (!el || !meta?.more || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && !atEnd.current && void moreMessages(chatId), { root: desk ? pane.current : (screen?.scroller.current ?? null), rootMargin: '300px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [chatId, meta?.more, meta?.limit, desk, screen]);

  /* ----- What a message does ----- */
  const onReply = useCallback(
    (m: WaMessage) => {
      setReply(m);
      field.current?.focus();
    },
    [setReply],
  );
  const onMenu = useCallback((m: WaMessage, at?: { x: number; y: number }, el?: HTMLElement) => {
    const s = window.getSelection();
    const picked = s && !s.isCollapsed && el && s.anchorNode && el.contains(s.anchorNode) ? s.toString().trim() : '';
    setMenu({ m, at, el, sel: picked && picked !== m.text.trim() ? picked : undefined });
  }, []);
  const onPhoto = useCallback((m: WaMessage) => setViewing(m.id), []);
  const drawLoad = useCallback(() => (drawing ? waFileBlob(drawing) : Promise.resolve(undefined)), [drawing]);
  /** The view of the photos closed once the editor over it has gone (its own step of history first — then the view's). */
  const leaveViewer = useCallback(() => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      window.removeEventListener('popstate', go);
      window.setTimeout(() => setViewing(null), 0);
    };
    window.addEventListener('popstate', go);
    window.setTimeout(go, 700);
  }, []);
  /** «Создать заказ» (v1.78, note #54): the garage's AI reads the photo and the talk around it, the job is made — and opened, the view gone first. */
  const makePhotoJob = useCallback(
    (m: WaMessage) => {
      if (photoJob) return;
      setPhotoJob(m.id);
      jobFromPhoto(chatId, m.id)
        .then((r) => {
          if ('none' in r) {
            notifications.show({ color: 'orange', message: t(r.none === 'car' ? 'wa.photoJobNone' : 'wa.photoJobFail') });
            return;
          }
          haptic('success');
          setViewing(null);
          let done = false;
          const go = () => {
            if (done) return;
            done = true;
            window.removeEventListener('popstate', go);
            window.setTimeout(() => navigate(`/orders/${r.orderId}`), 0);
          };
          window.addEventListener('popstate', go);
          window.setTimeout(go, 500);
        })
        .catch(() => notifications.show({ color: 'orange', message: t('wa.photoJobFail') }))
        .finally(() => setPhotoJob(null));
    },
    [chatId, navigate, photoJob, t],
  );
  const onVideo = useCallback((m: WaMessage, url: string) => setFilm({ el: startVideo(url), m }), []);
  const fileOf = useCallback(
    async (m: WaMessage) => {
      const f = await waFileBlob(m).catch(() => undefined);
      if (!f) notifications.show({ color: 'orange', message: t('wa.fileGone') });
      return f;
    },
    [t],
  );
  const onDoc = useCallback(
    (m: WaMessage) => {
      // A PDF — in the app's own viewer (v0.90), shown at once and filled when the file is here; a picture on a PC opens
      // beside the app; anything else is handed over (the phone's share sheet) or saved.
      if (/pdf/i.test(m.file?.mime ?? '') || /\.pdf$/i.test(m.file?.name ?? '')) {
        showPdf(fileOf(m).then((f) => (f ? { blob: f, filename: f.name || 'document.pdf' } : undefined)), m.file?.name?.replace(/\.pdf$/i, ''));
        return;
      }
      const src = waFileSrc(m.id);
      if (desk && src && /^image\//.test(m.file?.mime ?? '')) {
        window.open(src, '_blank', 'noopener');
        return;
      }
      void fileOf(m).then((f) => f && (desk ? downloadFile(f) : shareOrDownload(f)));
    },
    [desk, fileOf],
  );
  const onQuote = useCallback((id: string) => {
    const row = [...(fill.current?.querySelectorAll<HTMLElement>('[data-wa-id]') ?? [])].find((el) => el.dataset.waId?.endsWith(`_${id}`) || el.dataset.waId === id) ?? [...(fill.current?.querySelectorAll<HTMLElement>('[data-wa-ids]') ?? [])].find((el) => el.dataset.waIds?.split(' ').some((x) => x === id || x.endsWith(`_${id}`)));
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    row.removeAttribute('data-flash');
    void row.offsetWidth;
    row.setAttribute('data-flash', '');
    window.setTimeout(() => row.removeAttribute('data-flash'), 1300);
  }, []);
  // A match of the chat's search (a PC's panel, v1.58.1, П1): its older messages read until it is here, then gone to and lit.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ chat: string; id: string; t: number }>).detail;
      if (d?.chat !== chatId) return;
      void reachMessage(chatId, d.t).then((ok) => {
        if (!ok) {
          notifications.show({ color: 'orange', message: t('wa.pane.far') });
          return;
        }
        // (Drawn a frame or two later: the chat's second step.)
        let tries = 0;
        const find = () => {
          const here = fill.current?.querySelector(`[data-wa-id="${CSS.escape(d.id)}"], [data-wa-ids~="${CSS.escape(d.id)}"]`);
          if (here || tries++ > 8) onQuote(d.id);
          else window.setTimeout(find, 120);
        };
        find();
      });
    };
    window.addEventListener('mg-wa-jump', on);
    // v1.64: opened from a thing to do — at the message it came from (ui/waJump.ts), once the chat has its first messages.
    // (Taken when the timer fires, not when the screen mounts: a screen mounted twice — React's StrictMode, a remount — took it
    // at the first mount, lost its timer, and the second found nothing; v1.93, an offer's message.)
    const timer = window.setTimeout(() => {
      const left = takeJump(chatId);
      if (left) on(new CustomEvent('mg-wa-jump', { detail: left }));
    }, 600);
    return () => (window.removeEventListener('mg-wa-jump', on), window.clearTimeout(timer));
  }, [chatId, onQuote, t]);
  const onAgain = useCallback(
    (m: WaMessage) => {
      // Not sent: the same message once more, under the same key — it does not go twice.
      haptic('light');
      void retryWa(chatId, m.id)?.catch((e) => notifications.show({ color: 'red', message: errorText(e) }));
    },
    [chatId, errorText],
  );
  const onDrop = useCallback((m: WaMessage) => dropFailed(chatId, m.id), [chatId]);
  const onReact = useCallback(
    (m: WaMessage, e: string) => {
      haptic('light');
      void reactWa(m, e).catch((err) => notifications.show({ color: 'red', message: errorText(err) }));
    },
    [errorText],
  );
  const [reactedAt, setReactedAt] = useState<WaMessage | null>(null);
  const onWho = useCallback((m: WaMessage) => {
    haptic('light');
    setReactedAt(m);
  }, []);
  const onPick = useCallback(
    (m: WaMessage) =>
      setPickedIds((s) => {
        const n = new Set(s);
        if (n.has(m.id)) n.delete(m.id);
        else n.add(m.id);
        return n;
      }),
    [],
  );
  const onCard = useCallback((ph: string) => window.dispatchEvent(new CustomEvent('mg-wa-open', { detail: ph })), []);

  const photos = useMemo(() => (list ?? []).filter((m) => kindOf(m.type) === 'photo' && (m.local || waFileSrc(m.id))), [list]);
  // Where the unread begin, as they were when the chat was opened.
  const unreadFrom = useMemo(() => {
    if (!list || !unreadAtOpen) return undefined;
    const i = firstUnread(list, unreadAtOpen);
    return i >= 0 ? list[i].id : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!list, unreadAtOpen]);
  const nameOf = useCallback((m: WaMessage) => (m.from ? (m.from.phone && people.get(m.from.phone)?.name) || m.from.name || (m.from.phone ? `+${m.from.phone}` : '') : ''), [people]);
  // The messages by day, photos in a row as one album (not over «N непрочитанных»).
  const days = useMemo(() => groupDays(shown ?? []).map(([day, msgs]) => [day, albumRows(msgs, unreadFrom)] as const), [shown, unreadFrom]);
  // A group: a quoted message's own writer (the quote itself says only that it was not us), each writer's picture.
  const byKey = useMemo(() => new Map(group ? (list ?? []).map((m) => [msgKey(m.id), m]) : []), [group, list]);
  const faces = useRef(new Map<string, { id: string; name: string }>());
  const faceOf = (m: WaMessage): { id: string; name: string } | null => {
    const id = m.from?.id;
    if (!id) return null;
    const name = nameOf(m);
    const was = faces.current.get(id);
    if (was && was.name === name) return was;
    const now = { id, name };
    faces.current.set(id, now);
    return now;
  };

  const copied = (text: string) => void copyText(text).then((ok) => ok && notifications.show({ color: 'green', message: t('common.copied') }));
  const actions = (m: WaMessage, sel?: string): DeskMenuItem[] => {
    const hasFile = !!m.file && !m.pending;
    return [
      ...(sel ? [{ key: 'copyPart', label: t('wa.copyPart'), icon: IconCopy, onClick: () => copied(sel) }] : []),
      ...(!m.pending && !m.failed ? [{ key: 'reply', label: t('wa.reply'), icon: IconArrowBackUp, onClick: () => onReply(m) }] : []),
      // v1.80 (note #59: «автоперевод текста на русский язык, любого сообщения и текста»): any message, the garage's own too — into
      // Russian; the part selected, when there is one. Audit 27/11: in the manager's language, when that is not Russian.
      ...(m.text?.trim() ? [{ key: 'translateRu', label: t(sel ? 'wa.translateRuPart' : 'wa.translateRu'), icon: IconLanguage, onClick: () => void translateMessage(m.id, sel || m.text, 'ru') }] : []),
      ...(lang !== 'ru' && !m.me && m.text?.trim() ? [{ key: 'translate', label: t('wa.translate'), icon: IconLanguage, onClick: () => void translateMessage(m.id, m.text, lang) }] : []),
      ...(['voice', 'audio', 'video'].includes(kindOf(m.type)) && !m.pending ? [{ key: 'voiceText', label: t('wa.voiceText'), icon: IconTextCaption, onClick: () => void voiceMessageText(m.id, lang) }] : []),
      ...(m.text ? [{ key: 'copy', label: t('wa.copy'), icon: IconCopy, onClick: () => copied(m.text) }] : []),
      ...(m.text && m.text.trim().length > 3 ? [{ key: 'pickText', label: t('wa.pickText'), icon: IconCursorText, onClick: () => setPicking(m.text) }] : []),
      ...(desk && !m.pending && !m.failed && kindOf(m.type) !== 'gone' ? [{ key: 'react', label: t('wa.react'), icon: IconMoodSmile, onClick: () => menu?.at && setReactAt({ m, at: menu.at }) }] : []),
      ...(canEditWa(m) ? [{ key: 'edit', label: t('wa.edit.action'), icon: IconPencil, onClick: () => setEditing(m) }] : []),
      ...(!m.pending && !m.failed ? [{ key: 'forward', label: t('wa.forward'), icon: IconArrowForwardUp, onClick: () => setForwarding([m]) }] : []),
      ...(!m.pending ? [{ key: 'select', label: t('wa.select.action'), icon: IconSquareCheck, onClick: () => setPickedIds(new Set([m.id])) }] : []),
      // v1.101 (note №99): a customer's photo or PDF — into their documents (whose: the chat's customer), looked over before it is kept.
      ...(hasFile && quick?.customerId && (kindOf(m.type) === 'photo' || kindOf(m.type) === 'file')
        ? [{ key: 'toDocs', label: t('docs.fromChat'), icon: IconFolder, onClick: () => void fileOf(m).then((f) => f && setToDoc({ customerId: quick.customerId, files: [f] })) }]
        : []),
      ...(hasFile ? [{ key: 'file', label: t(desk ? 'wa.save' : 'wa.share'), icon: desk ? IconDownload : IconShare2, onClick: () => void fileOf(m).then((f) => f && (desk ? downloadFile(f) : shareOrDownload(f))) }] : []),
      ...(m.failed && canRetryWa(m.id) ? [{ key: 'retry', label: t('wa.retry'), icon: IconRefresh, onClick: () => onAgain(m) }] : []),
      ...(m.failed || m.queued ? [{ key: 'drop', label: t('common.delete'), icon: IconTrash, color: 'red', onClick: () => dropFailed(chatId, m.id) }] : []),
      // Ours, on WhatsApp, not taken back yet (v0.83): for everyone — while WhatsApp allows it (the server asks it).
      ...(m.me && !m.pending && !m.failed && kindOf(m.type) !== 'gone' ? [{ key: 'delAll', label: t('wa.delAll.action'), icon: IconTrash, color: 'red', onClick: () => setDelAll(m) }] : []),
      ...(!m.pending && !m.failed ? [{ key: 'delMe', label: t('wa.delMe.action'), icon: IconTrash, color: 'red', onClick: () => setDelMe([m]) }] : []),
    ];
  };

  const body = !list ? (
    <div className="notes-empty">{meta?.failed ? <Button variant="light" onClick={() => void loadMessages(chatId)}>{t('wa.gate.retry')}</Button> : <Loader size="sm" />}</div>
  ) : list.length === 0 ? (
    <div className="notes-empty">
      <span className="wa-empty-chat">
        <IconMessage2 size={26} stroke={1.8} aria-hidden />
        {t('wa.noMessages')}
      </span>
    </div>
  ) : (
    <div className="notes-list wa-list" data-wa-list>
      <div ref={top} className="wa-top">
        {meta?.loading && list.length > 0 && <Loader size="xs" />}
      </div>
      {days.map(([day, rows]) => {
        const head = dayHeading(day, lang);
        return (
          // A day: its date floats at the top while the day is in sight (v0.84).
          <section key={`d-${day}`} className="wa-day" data-day={head.word ? t(`common.${head.word}`) : head.text}>
            <div className="note-day wa-day-pill">
              <span>{head.word ? t(`common.${head.word}`) : head.text}</span>
            </div>
            {rows.map((r, i) => {
              // An album is drawn as one; what stands before and after it is its first and its last.
              const m = Array.isArray(r) ? r[0] : r;
              const end = Array.isArray(r) ? r[r.length - 1] : r;
              const before = rows[i - 1];
              const after = rows[i + 1];
              const prev = Array.isArray(before) ? before[before.length - 1] : before;
              const next = Array.isArray(after) ? after[0] : after;
              const sameAsPrev = !!prev && prev.me === m.me && prev.from?.id === m.from?.id && m.t - prev.t <= RUN_MS;
              const sameAsNext = !!next && next.me === m.me && next.from?.id === m.from?.id && next.t - end.t <= RUN_MS;
              const gap = !!prev && (!sameAsPrev || m.id === unreadFrom);
              const tail = !sameAsNext || next?.id === unreadFrom;
              const author = group && !m.me && (!sameAsPrev || m.id === unreadFrom) ? nameOf(m) : undefined;
              const face = group && !m.me ? (tail ? faceOf(m) : null) : undefined;
              const asked = m.quote?.id && group && !m.quote.me ? byKey.get(m.quote.id) : undefined;
              const bubble = Array.isArray(r) ? (
                <Album
                  key={`a-${m.id}`}
                  ms={r}
                  desk={desk}
                  gap={gap}
                  tail={tail}
                  author={author}
                  authorColor={authorColor(m.from?.id)}
                  face={face}
                  onPhoto={onPhoto}
                  onVideo={onVideo}
                  onReply={onReply}
                  onMenu={onMenu}
                  selecting={selecting}
                  picked={picked}
                  onPick={onPick}
                />
              ) : (
                <Bubble
                  key={m.id}
                  m={m}
                  desk={desk}
                  gap={gap}
                  tail={tail}
                  author={author}
                  face={face}
                  quoteName={group ? (asked ? nameOf(asked) : '') : title}
                  quoteColor={asked ? authorColor(asked.from?.id) : undefined}
                  onPhoto={onPhoto}
                  onVideo={onVideo}
                  onDoc={onDoc}
                  onReply={onReply}
                  onMenu={onMenu}
                  onQuote={onQuote}
                  onAgain={onAgain}
                  onDrop={onDrop}
                  onCard={onCard}
                  onReact={onReact}
                  onWho={onWho}
                  selecting={selecting}
                  selected={picked.has(m.id)}
                  onPick={onPick}
                />
              );
              return m.id === unreadFrom
                ? [
                    <div key="unread-line" className="wa-unread-line" data-wa-unread-line>
                      <span>{t('wa.unreadLine', { count: unreadAtOpen })}</span>
                    </div>,
                    bubble,
                  ]
                : bubble;
            })}
          </section>
        );
      })}
    </div>
  );

  const replyName = reply ? (group ? nameOf(reply) : title) : '';
  const replyColor = reply && group ? authorColor(reply.from?.id) : undefined;
  const floating = (
    <div ref={floatDay} className="wa-float-day" aria-hidden>
      <span>{'\u00a0'}</span>
    </div>
  );
  const pickedList = (list ?? []).filter((m) => picked.has(m.id));
  const copyPicked = () => {
    const lines = pickedList.map((m) => `[${dubaiTime(new Date(m.t).toISOString())}] ${m.me ? t('wa.you') : group ? nameOf(m) : title}: ${m.text || t(`wa.kind.${kindOf(m.type)}`)}`);
    copied(lines.join('\n'));
    setPickedIds(new Set());
  };
  const selectBar = selecting ? (
    <div className="wa-select-bar" role="toolbar" data-wa-select-bar>
      <button type="button" className="wa-icon-btn tap" aria-label={t('common.cancel')} onClick={() => setPickedIds(new Set())} data-wa-select-x>
        <IconX size={22} stroke={2} />
      </button>
      <span className="wa-select-n">{t('wa.select.n', { count: picked.size })}</span>
      <button type="button" className="wa-select-act tap" onClick={copyPicked} data-wa-select-copy>
        <IconCopy size={20} stroke={1.9} aria-hidden />
        <span>{t('wa.copy')}</span>
      </button>
      <button type="button" className="wa-select-act tap" onClick={() => setForwarding(pickedList.filter((m) => !m.failed))} data-wa-select-forward>
        <IconArrowForwardUp size={20} stroke={1.9} aria-hidden />
        <span>{t('wa.forward')}</span>
      </button>
      <button type="button" className="wa-select-act tap" data-red onClick={() => setDelMe(pickedList.filter((m) => !m.failed))} data-wa-select-del>
        <IconTrash size={20} stroke={1.9} aria-hidden />
        <span>{t('common.delete')}</span>
      </button>
    </div>
  ) : null;
  const composer = selectBar ?? (ready ? (
    <Composer
      editing={editing}
      onEdit={setEditing}
      group={group}
      lastMine={() => [...(list ?? [])].reverse().find((m) => canEditWa(m)) ?? null}
      chatId={chatId}
      title={title}
      job={job}
      reply={reply}
      replyName={replyName}
      replyColor={replyColor}
      onReplyDone={() => setReply(null)}
      onSent={() => window.setTimeout(() => toEnd(true), 30)}
      field={field}
      quick={quick}
      desk={desk}
      people={people}
    />
  ) : null);
  const jump = down ? (
    <button
      type="button"
      className="wa-jump tap"
      aria-label={fresh ? t('wa.newMessages', { count: fresh }) : t('wa.toEnd')}
      onClick={() => toEnd(true)}
      data-wa-jump
    >
      <IconChevronDown size={24} stroke={2} />
      {(fresh > 0 || unread > 0) && <span className="wa-badge">{fresh || unread}</span>}
    </button>
  ) : null;

  return (
    <>
      {desk ? (
        // A PC: the chat is a pane of the window — its messages scroll in it, the composer stays at its foot. A file
        // dropped on it is a file to send.
        <div
          className="wa-pane"
          onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
          onDrop={(e) => {
            const dropped = [...e.dataTransfer.files];
            if (!dropped.length) return;
            e.preventDefault();
            const input = pane.current?.parentElement?.querySelector<HTMLInputElement>('[data-wa-file]');
            if (!input) return;
            const dt = new DataTransfer();
            dropped.forEach((f) => dt.items.add(f));
            input.files = dt.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
          }}
        >
          {head}
          {floating}
          <div className="wa-pane-scroll wa-wall" ref={pane}>
            <div className="notes-chat wa-chat" ref={fill} data-wa aria-label={title}>
              {body}
            </div>
          </div>
          <div className="wa-pane-foot wa-bottom" ref={bottom}>
            {jump}
            {composer}
          </div>
        </div>
      ) : (
        <>
          {head}
          {floating}
          <div className="notes-chat wa-chat" ref={fill} data-wa aria-label={title}>
            {body}
          </div>
          {composer && (
            <StickyBar>
              <div className="wa-bottom" ref={bottom}>
                {jump}
                {composer}
              </div>
            </StickyBar>
          )}
        </>
      )}
      {desk && <DeskMenu at={menu?.at ?? null} items={menu?.at ? actions(menu.m, menu.sel) : []} onClose={() => setMenu(null)} />}
      {desk && (
        <DeskMenu
          at={reactAt?.at ?? null}
          items={reactAt ? QUICK_REACTS.map((e) => ({ key: `r${e}`, label: e, onClick: () => onReact(reactAt.m, e) })) : []}
          onClose={() => setReactAt(null)}
        />
      )}
      <SheetFor value={reactedAt}>{(m, opened) => <ReactorsSheet m={(list ?? []).find((x) => x.id === m.id) ?? m} opened={opened} onClose={() => setReactedAt(null)} people={people} onTakeBack={onReact} />}</SheetFor>
      <SheetFor value={picking}>
        {(text, opened) => (
          <Modal opened={opened} onClose={() => setPicking(null)} title={t('wa.pickText')}>
            {/* A field of its own: the phone's long press there selects words and offers «Скопировать». */}
            <Textarea value={text} readOnly autosize minRows={3} maxRows={14} className="wa-pick-text" data-wa-pick-text />
            <Button fullWidth mt="md" variant="light" leftSection={<IconCopy size={18} />} onClick={() => copied(text)}>
              {t('wa.copy')}
            </Button>
          </Modal>
        )}
      </SheetFor>
      {menu?.el && !menu.at && (
        <MessageFocus
          key={menu.m.id}
          el={menu.el}
          me={menu.m.me}
          items={actions(menu.m)}
          onClose={() => setMenu(null)}
          react={!menu.m.pending && !menu.m.failed && kindOf(menu.m.type) !== 'gone' ? { mine: menu.m.reacts?.find((r) => r.mine)?.e, onPick: (e) => onReact(menu.m, e) } : undefined}
        />
      )}
      <ConfirmModal
        opened={!!delMe}
        onClose={() => setDelMe(null)}
        title={t('wa.delMe.title', { count: delMe?.length ?? 1 })}
        confirmLabel={t('wa.delMe.action')}
        color="red"
        onConfirm={async () => {
          const ms = delMe ?? [];
          setPickedIds(new Set());
          // One at a time, as WhatsApp does them.
          for (const m of ms) {
            try {
              await deleteWaForMe(m);
            } catch (e) {
              notifications.show({ color: 'red', message: errorText(e) });
              break;
            }
          }
          return true;
        }}
      >
        <Text size="sm">{t('wa.delMe.text')}</Text>
      </ConfirmModal>
      <ConfirmModal
        opened={!!delAll}
        onClose={() => setDelAll(null)}
        title={t('wa.delAll.title')}
        confirmLabel={t('wa.delAll.action')}
        color="red"
        onConfirm={async () => {
          const m = delAll;
          if (!m) return true;
          try {
            await deleteWaForAll(m);
            haptic('success');
            notifications.show({ color: 'green', message: t('wa.delAll.done') });
          } catch (e) {
            notifications.show({ color: 'red', message: errorText(e) });
          }
          return true;
        }}
      >
        <Text size="sm">{t('wa.delAll.text')}</Text>
      </ConfirmModal>
      <ClientDocSheet target={toDoc} onClose={() => setToDoc(null)} />
      {forwarding && (
        <ChatPicker
          opened={!!forwarding}
          onClose={() => setForwarding(null)}
          kind="person"
          title={t('wa.forwardTo')}
          confirmLabel={t('wa.forward')}
          onPick={(to) => {
            const ms = forwarding;
            const m = ms[0];
            setForwarding(null);
            setPickedIds(new Set());
            // A customer's message says whose it is (the chat's customer, or in a group the customer who wrote it) — to a
            // supplier without the customer's number (v1.18.7, stress audit Е4).
            const from = m.me ? undefined : group ? (m.from?.phone ? people.get(m.from.phone) : undefined) : who;
            const fromPhone = group ? m.from?.phone : phone;
            const toSupplier = people.get(to.chat.split('@')[0])?.kind === 'supplier';
            void forwardNote(from?.kind === 'customer' ? { name: from.name, phone: toSupplier ? undefined : fromPhone } : undefined)
              .then(async (note) => {
                // Several (v1.58.2, П5): one after another, in the chat's order; the note before the first.
                for (const [i, x] of ms.entries()) await forwardWa(x, to.chat, i === 0 ? note : undefined);
              })
              .then(() => {
                haptic('success');
                notifications.show({ color: 'green', message: t('wa.forwarded2', { name: to.name }) });
              })
              .catch((e) => notifications.show({ color: 'red', message: errorText(e) }));
          }}
        />
      )}
      {film && <VideoPlayer video={film.el} file={() => waFileBlob(film.m)} onClose={() => setFilm(null)} />}
      {viewing && (
        <PhotoViewer
          items={photos.map((m) => ({ id: m.id, title: m.text, src: m.local ?? waFileSrc(m.id), thumb: m.file?.thumb ? `data:image/jpeg;base64,${m.file.thumb}` : undefined }))}
          index={Math.max(0, photos.findIndex((m) => m.id === viewing))}
          onIndex={(i) => setViewing(photos[i]?.id ?? null)}
          onClose={() => setViewing(null)}
          paused={!!drawing}
          // «Нарисовать» (v1.60.1, feedback #46, the owner: «нарисовать, вставить отметку и отправить в текущем чате»): the photo
          // with the marks goes to this chat — only by «Отправить» in the editor.
          actions={(it) => {
            const m = photos.find((x) => x.id === it.id);
            return m && !m.pending ? (
              <>
                {/* «Создать заказ» (v1.78, note #54): a Mulkiya, a VIN plate, the car — the garage's AI reads it and the job is made. */}
                {aiOn() && (
                  <Button radius="xl" size="md" variant="default" className="viewer-pill" leftSection={<AiMark size={18} busy={photoJob === m.id} />} loading={photoJob === m.id} loaderProps={{ type: 'dots' }} onClick={() => makePhotoJob(m)} data-photo-job>
                    {t('wa.photoJob')}
                  </Button>
                )}
                <Button radius="xl" size="md" variant="default" className="viewer-pill" leftSection={<IconPencil size={18} />} onClick={() => setDrawing(m)} data-photo-draw-open>
                  {t('photos.draw')}
                </Button>
              </>
            ) : null;
          }}
        />
      )}
      {drawing && (
        <PhotoDraw
          load={drawLoad}
          title={title}
          onClose={() => setDrawing(null)}
          onSend={async (file, words) => {
            // It goes as the chat's own files go (in the chat at once, its progress there); the editor closes, then the view —
            // the chat in front again, as WhatsApp after its editor's «Отправить».
            void sendWaFile(chatId, file, { name: file.name, caption: words, queue: true }).catch((e) => notifications.show({ color: 'red', message: errorText(e) }));
            leaveViewer();
          }}
        />
      )}
    </>
  );
}
