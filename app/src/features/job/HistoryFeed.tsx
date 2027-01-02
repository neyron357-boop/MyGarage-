import { Button, Text } from '@mantine/core';
import {
  IconBrandWhatsapp,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCircleDot,
  IconClock,
  IconFileTypePdf,
  IconHistory,
  IconMicrophone,
  IconNote,
  IconPhoto,
  IconPlayerPlayFilled,
  IconPlus,
  IconStar,
  IconTrash,
  IconVideo,
} from '@tabler/icons-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { circleTitle } from '../../domain/circleTitle';
import { dayHeading, dubaiTime } from '../../domain/dates';
import { FEED_KINDS, feedCounts, jobFeed, smallSums, type FeedItem, type FeedKind } from '../../domain/jobFeed';
import type { HistoryEntry } from '../../domain/jobHistory';
import { notDraft } from '../../domain/lineGroups';
import type { JobNote, OrderItem } from '../../domain/types';
import { galleryPdf, invoicePdf, openPdf, versionPdf, viewPdf } from '../../services/documents';
import { loadGallery } from '../../services/jobGallery';
import { mediaSrc } from '../../services/media';
import type { OrderBundle } from '../../services/orders';
import { MediaImage, Money, ScrollTabs } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { useLongPress } from '../../ui/longPress';
import { useMoreRows } from '../../ui/moreRows';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { clock } from '../../ui/recorder';
import type { VoiceRate } from '../../ui/voice';
import { AiMark } from '../ai/Ai';
import { GallerySheet } from './GallerySheet';
import { feedWords, HistoryRun, signOf } from './HistoryRows';
import { HeardWords, noteGist, Quote, useNotesKit, VoiceNote } from './Notes';
import { shownNotes } from '../../domain/noteWorth';

/*
 * A job's «История» (v1.108, the owner's note №121: «переделать дизайн истории, исходя из данных сервера, часто что туда попадает…
 * также хочу, чтобы была галерея медиафайлов»): one feed, the newest first, a white card a day (domain/jobFeed.ts says what stands in
 * a row and what is folded). Every row is built the same: its sign on the left, what it is, under it the time and the details, money
 * on the right. Over the days — the job's photos and videos; in a long history — chips: what it is about. The notes are written at
 * the bottom as before, a long press picks them (Notes.tsx `useNotesKit`).
 */

/** Tiles of the strip over the days; more of them — in the gallery. */
const STRIP = { phone: 5, desk: 10 };
/** So many rows before the chips are worth their place. */
const CHIPS_FROM = 12;
/** Pictures of one row; the rest are behind the last one. */
const SHOTS = 8;
/** Words this long are folded to their first lines. */
const LONG_CHARS = 170;
const LONG_LINES = 4;

type Suppliers = ReadonlyMap<string, string>;

/** A picture of the feed (a photo — on the whole screen by a tap; a video — plays, started in the tap itself). */
export const ShotTile = memo(function ShotTile({ id, video, round, seconds, label, onPhoto, onFilm, children }: { id: string; video?: boolean; round?: boolean; seconds?: number; label: string; onPhoto: (id: string) => void; onFilm: (id: string, url: string, round?: boolean) => void; children?: ReactNode }) {
  const [film, setFilm] = useState<{ url?: string; poster?: boolean }>({});
  const [len, setLen] = useState(seconds);
  useEffect(() => {
    if (!video) return;
    let alive = true;
    // Its address is known before the tap: an iPhone plays with sound only what starts in the tap.
    void Promise.all([mediaSrc(id), db.media.get(id)]).then(([url, m]) => alive && setFilm({ url, poster: !!m?.poster }));
    return () => {
      alive = false;
    };
  }, [id, video]);
  return (
    <button type="button" className="hf-tile" aria-label={label} data-round={round || undefined} data-shot={video ? 'video' : 'photo'} onClick={() => (video ? film.url && onFilm(id, film.url, round) : onPhoto(id))}>
      {!video || film.poster ? (
        <MediaImage id={id} h="100%" w="100%" radius="0" />
      ) : film.url ? (
        <video src={`${film.url}#t=0.001`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLen(e.currentTarget.duration)} />
      ) : null}
      {video && (
        <span className="hf-play" aria-hidden>
          <IconPlayerPlayFilled size={12} />
          {!!len && clock(len)}
        </span>
      )}
      {children}
    </button>
  );
});

/** The time and what else is said of a row, on its second line. */
function Meta({ at, waiting, children }: { at: ReactNode; waiting?: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <span className="hf-meta" data-note-waiting={waiting || undefined}>
      {/* v1.100.2: kept on this phone, goes to the server by itself when there is a connection */}
      {waiting && <IconClock size={12} stroke={2.4} className="note-wait" role="img" aria-label={t('notes.waiting')} />}
      <span className="hf-time">{at}</span>
      {children}
    </span>
  );
}

const EntryRow = memo(function EntryRow({ e, suppliers, onPdf, onShots }: { e: HistoryEntry; suppliers?: Suppliers; onPdf: (e: HistoryEntry) => void; onShots: (ids: string[]) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const w = feedWords(e, t, lang, suppliers);
  const { Sign, tone } = signOf(e);
  // A quote, an invoice, a credit note: a tap opens its PDF.
  const doc = e.what === 'quote' || e.what === 'invoice' || e.what === 'credit';
  // v1.111: a yes with its screenshot — a tap opens it.
  const shots = e.mediaIds?.length ? e.mediaIds : undefined;
  const inside = (
    <>
      <span className="hf-sign" aria-hidden>
        <Sign size={20} stroke={1.8} />
      </span>
      <span className="hf-main">
        <span className="hf-title">{w.main}</span>
        <Meta at={dubaiTime(e.at)}>{w.more && <span> · {w.more}</span>}</Meta>
        {/* His own words (v1.110, the calm-decisions audit, D4): what a dispute is settled by. */}
        {e.said && (
          <span className="hf-meta hf-said" data-hist-said>
            «{e.said}»
          </span>
        )}
      </span>
      {w.fils !== undefined && (
        <span className="hf-sum">
          <Money fils={w.fils} signed={w.signed} bare c={tone} />
        </span>
      )}
    </>
  );
  return (
    <li className="hf-row" data-hist={e.what} data-tone={tone}>
      {doc ? (
        <button type="button" className="hf-line" onClick={() => onPdf(e)}>
          {inside}
        </button>
      ) : shots ? (
        <button type="button" className="hf-line" onClick={() => onShots(shots)} data-hist-shots={shots.length}>
          {inside}
        </button>
      ) : (
        <div className="hf-line">{inside}</div>
      )}
    </li>
  );
});

/** A day's little changes: one row — what they come to; a tap opens them. */
const SmallRow = memo(function SmallRow({ list, suppliers }: { list: HistoryEntry[]; suppliers?: Suppliers }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const s = smallSums(list);
  const words = (['added', 'changed', 'done', 'other'] as const).filter((k) => s[k]).map((k) => t(`feed.${k}`, { n: s[k] }));
  return (
    <li className="hf-row hf-small" data-open={open || undefined} data-feed-small>
      <button type="button" className="hf-line" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="hf-sign" aria-hidden>
          <IconHistory size={20} stroke={1.8} />
        </span>
        <span className="hf-main">
          <span className="hf-title">{t('feed.small')}</span>
          <span className="hf-meta">{words.join(' · ')}</span>
        </span>
        <IconChevronDown size={18} className="hf-chev" aria-hidden />
      </button>
      <Fold open={open}>{open && <HistoryRun entries={list} suppliers={suppliers} />}</Fold>
    </li>
  );
});

interface NoteRowProps {
  n: JobNote;
  shots?: JobNote[];
  voice: { playing: boolean; pos: number } | null;
  rate: VoiceRate;
  quote?: JobNote | 'gone';
  picked: ReadonlySet<string> | null;
  title?: string;
  waiting: boolean;
  onPlay: (n: JobNote) => void;
  onSeek: (n: JobNote, frac: number) => void;
  onRate: () => void;
  onPhoto: (id: string) => void;
  onFilm: (id: string, url: string, round?: boolean) => void;
  onHold: (n: JobNote, also?: JobNote[]) => void;
  onPick: (n: JobNote) => void;
  onQuote: (id: string) => void;
  onTitle?: (n: JobNote) => void;
  /** v1.169 (№12): a recorded talk's point as words to copy or send. */
  onGist?: (n: JobNote) => void;
}

/** Whose words they are: its sign, and what the second line says of it. */
function sourceOf(n: JobNote, t: (k: string) => string): { sign: ReactNode; words: string[] } {
  if (n.ai) return { sign: <AiMark size={18} />, words: [t(n.ai.from === 'client' ? 'feed.client' : 'feed.work')] };
  if (n.said) return { sign: n.said.how ? <AiMark size={18} /> : <IconBrandWhatsapp size={20} stroke={1.8} />, words: [n.said.who, ...(n.said.how ? [t(`notes.heard.${n.said.how}`)] : [])] };
  if (n.rating) return { sign: <IconStar size={20} stroke={1.8} />, words: [t('notes.rating')] };
  if (n.kind === 'voice') return { sign: <IconMicrophone size={20} stroke={1.8} />, words: n.heard ? [t('notes.heardLines')] : [] };
  if (n.round) return { sign: <IconCircleDot size={20} stroke={1.8} />, words: [] };
  if (n.kind === 'video') return { sign: <IconVideo size={20} stroke={1.8} />, words: [] };
  if (n.kind === 'photo') return { sign: <IconPhoto size={20} stroke={1.8} />, words: [] };
  return { sign: <IconNote size={20} stroke={1.8} />, words: [] };
}

/** While picking: a tick over a picture, the whole tile a tap. */
const TilePick = ({ on }: { on: boolean }) => (
  <span className="hf-tick" data-on={on || undefined} aria-hidden>
    {on && <IconCheck size={14} stroke={3} />}
  </span>
);

const NoteRow = memo(function NoteRow({ n, shots, voice, rate, quote, picked, title, waiting, onPlay, onSeek, onRate, onPhoto, onFilm, onHold, onPick, onQuote, onTitle, onGist }: NoteRowProps) {
  const { t } = useTranslation();
  const press = useLongPress(() => onHold(n, shots));
  const [open, setOpen] = useState(false);
  const { sign, words } = sourceOf(n, t);
  const text = n.text?.trim() ?? '';
  const long = text.length > LONG_CHARS || text.split('\n').length > LONG_LINES;
  const picking = !!picked;
  const on = !!picked?.has(n.id);
  const tap = (f: () => void) => () => {
    if (!press.consumeClick()) f();
  };
  const photo = useCallback((id: string) => !press.consumeClick() && onPhoto(id), [press, onPhoto]);
  const film = useCallback((id: string, url: string, round?: boolean) => !press.consumeClick() && onFilm(id, url, round), [press, onFilm]);
  const media = (n.kind === 'photo' || n.kind === 'video') && n.mediaId ? [n] : [];
  const pictures = shots ?? (n.round ? [] : media);
  const meta = (
    <Meta at={n.ai?.span ?? dubaiTime(n.createdAt)} waiting={waiting}>
      {words.map((w, i) => (
        <span key={i} data-note-said={(!!n.said && i === 0) || undefined} data-note-heard={n.heard || undefined}>
          {' · '}
          {w}
        </span>
      ))}
    </Meta>
  );
  return (
    <li className="hf-row hf-note" data-note-id={n.id} data-picked={on || undefined} data-note-ai={n.ai?.from ?? (n.said ? 'supplier' : undefined)} {...press.handlers}>
      <div className="hf-line">
        <span className="hf-sign" aria-hidden>
          {picking ? <TilePick on={on} /> : sign}
        </span>
        <div className="hf-main">
          {quote && <Quote note={quote} onGo={onQuote} />}
          {n.round && n.mediaId ? (
            // A round video: round here too, its title beside it (v1.59: recorded first, titled later); played on the whole screen.
            <span className="hf-round">
              <ShotTile id={n.mediaId} video round seconds={n.seconds} label={t('notes.circle')} onPhoto={photo} onFilm={film} />
              <span className="hf-round-words">
                {onTitle ? (
                  <button type="button" className="hf-round-title" data-empty={!title || undefined} onClick={tap(() => onTitle(n))} data-circle-title>
                    {!title && <IconPlus size={16} stroke={2.2} aria-hidden />}
                    {title ?? t('circleTitle.add')}
                  </button>
                ) : (
                  title && <span className="hf-round-title">{title}</span>
                )}
                {meta}
              </span>
            </span>
          ) : null}
          {n.kind === 'voice' && (
            <>
              <VoiceNote n={n} voice={voice} rate={rate} onPlay={onPlay} onSeek={onSeek} onRate={onRate} consumeClick={press.consumeClick} held={press.held} time={null} />
              {/* v1.78: the talk recorded while lines were added — as the garage's AI wrote it down */}
              {n.heard && <HeardWords n={n} consumeClick={press.consumeClick} onGist={onGist} />}
            </>
          )}
          {!!text && (
            <span className="note-text" data-clamp={(long && !open) || undefined} onClick={long ? tap(() => setOpen(!open)) : undefined}>
              {text}
            </span>
          )}
          {pictures.length > 0 && (
            <span className="hf-shots" data-n={Math.min(pictures.length, 3)}>
              {pictures.map((p) => (
                <ShotTile key={p.id} id={p.mediaId!} video={p.kind === 'video'} seconds={p.seconds} label={p.text || t(p.kind === 'video' ? 'notes.video' : 'notes.photo')} onPhoto={photo} onFilm={film} />
              ))}
            </span>
          )}
          {!n.round && meta}
        </div>
        {long && (
          <button type="button" className="hf-more" data-open={open || undefined} aria-expanded={open} aria-label={t(open ? 'feed.less' : 'feed.more')} onClick={tap(() => setOpen(!open))}>
            <IconChevronDown size={18} />
          </button>
        )}
      </div>
      {/* While picking, the whole row is one tap: the note is picked or let go (its photo, its voice wait). */}
      {picking && <button type="button" className="note-pick" aria-pressed={on} aria-label={noteGist(n, t) || t('notes.title')} onClick={() => onPick(n)} />}
    </li>
  );
});

/** Photos and videos taken one after another: one row of pictures — each is a note of its own (held, it is picked). */
const ShotsRow = memo(function ShotsRow({ notes, picked, waiting, onPhoto, onFilm, onHold, onPick }: { notes: JobNote[]; picked: ReadonlySet<string> | null; waiting: boolean; onPhoto: (id: string) => void; onFilm: (id: string, url: string, round?: boolean) => void; onHold: (n: JobNote) => void; onPick: (n: JobNote) => void }) {
  const { t } = useTranslation();
  const picking = !!picked;
  const shown = picking || notes.length <= SHOTS ? notes : notes.slice(0, SHOTS);
  const rest = notes.length - shown.length;
  const first = dubaiTime(notes[0].createdAt);
  const last = dubaiTime(notes[notes.length - 1].createdAt);
  return (
    <li className="hf-row hf-note" data-feed-shots={notes.length}>
      <div className="hf-line">
        <span className="hf-sign" aria-hidden>
          {notes[0].ai ? <AiMark size={18} /> : <IconPhoto size={20} stroke={1.8} />}
        </span>
        <div className="hf-main">
          <span className="hf-shots" data-n={Math.min(notes.length, 3)}>
            {shown.map((n, i) => (
              <Shot key={n.id} n={n} picking={picking} picked={!!picked?.has(n.id)} onPhoto={onPhoto} onFilm={onFilm} onHold={onHold} onPick={onPick}>
                {rest > 0 && i === shown.length - 1 && <span className="hf-rest">+{rest}</span>}
              </Shot>
            ))}
          </span>
          <Meta at={first === last ? first : `${first}–${last}`} waiting={waiting}>
            {notes[0].ai && <span> · {t(notes[0].ai.from === 'client' ? 'feed.client' : 'feed.work')}</span>}
            {notes.length > 1 && <span> · {t('feed.shots', { n: notes.length })}</span>}
          </Meta>
        </div>
      </div>
    </li>
  );
});

function Shot({ n, picking, picked, onPhoto, onFilm, onHold, onPick, children }: { n: JobNote; picking: boolean; picked: boolean; onPhoto: (id: string) => void; onFilm: (id: string, url: string) => void; onHold: (n: JobNote) => void; onPick: (n: JobNote) => void; children?: ReactNode }) {
  const { t } = useTranslation();
  const press = useLongPress(() => onHold(n));
  return (
    <span className="hf-shot" data-note-id={n.id} data-picked={picked || undefined} {...press.handlers}>
      <ShotTile id={n.mediaId!} video={n.kind === 'video'} seconds={n.seconds} label={t(n.kind === 'video' ? 'notes.video' : 'notes.photo')} onPhoto={(id) => !press.consumeClick() && onPhoto(id)} onFilm={(id, url) => !press.consumeClick() && onFilm(id, url)}>
        {children}
        {picking && <TilePick on={picked} />}
      </ShotTile>
      {picking && <button type="button" className="note-pick" aria-pressed={picked} aria-label={t(n.kind === 'video' ? 'notes.video' : 'notes.photo')} onClick={() => onPick(n)} />}
    </span>
  );
}

export function HistoryFeed({ b, editable, history, suppliers }: { b: OrderBundle; editable: boolean; history: HistoryEntry[]; suppliers?: Suppliers }) {
  const { t } = useTranslation();
  const lang = useLang();
  const phone = usePhone();
  const { run } = useAction();
  const root = useRef<HTMLDivElement>(null);
  const docLang = b.order.docLanguage ?? 'en';
  const [only, setOnly] = useState<FeedKind>();
  const [gallery, setGallery] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);

  // What was just written or taken stands first: its day is brought under the tabs.
  const toNew = useCallback(() => {
    setOnly(undefined);
    window.setTimeout(() => root.current?.querySelector('.hf-day')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60);
  }, []);
  // (a round video is titled by a line of the job — not of the draft, which nobody else ever reads)
  // v1.140 (№34): the AI's notes that say nothing are left out.
  const notes = useMemo(() => shownNotes(b.notes), [b.notes]);
  const kit = useNotesKit({ orderId: b.order.id, notes, editable, lines: notDraft(b.order, b.items), docLang, root, onSent: toNew });
  const { player, openFilm } = kit;

  // The job's photos and videos: read again when the notes', the lines' or the car's change.
  const files = `${b.notes.length}|${b.media.length}|${b.items.map((i) => i.mediaIds?.join() ?? '').join(';')}|${b.notes.map((n) => n.titleLine ?? n.title ?? '').join(';')}`;
  const media = useScreenLiveQuery(() => loadGallery(b, docLang), [b.order.id, files, docLang]);
  const photos = useMemo(() => (media ?? []).filter((m) => !m.video), [media]);

  const counts = useMemo(() => feedCounts(notes, history), [notes, history]);
  const kinds = FEED_KINDS.filter((k) => counts.get(k));
  const all = useMemo(() => jobFeed(notes, history), [notes, history]);
  const days = useMemo(() => (only ? jobFeed(notes, history, only) : all), [notes, history, only, all]);
  const rows = all.reduce((n, d) => n + d.items.length, 0);
  const total = days.reduce((n, d) => n + d.items.length, 0);
  const { limit, more } = useMoreRows(total, only ?? '', 20, 0, 8);

  const onPhoto = useCallback((id: string) => setViewing(id), []);
  // The screenshots of one yes (v1.111): only they, side by side — not among the car's photos.
  const [yes, setYes] = useState<{ ids: string[]; at: number } | null>(null);
  const onShots = useCallback((ids: string[]) => setYes({ ids, at: 0 }), []);
  const at = useRef(new Map<string, string>());
  at.current = new Map(b.notes.flatMap((n) => (n.mediaId ? [[n.mediaId, n.createdAt] as const] : [])));
  const onFilm = useCallback((id: string, url: string, round?: boolean) => openFilm(id, at.current.get(id) ?? '', url, round), [openFilm]);
  const onPdf = useCallback((e: HistoryEntry) => void run(async () => openPdf(await (e.what === 'quote' ? versionPdf(e.id) : invoicePdf(e.id)))), [run]);

  const onGalleryPdf = () => {
    const file = galleryPdf(b.order.id);
    if (!viewPdf(file, `${t('feed.photos')} · ${b.order.number}`)) void run(async () => openPdf(await file));
  };

  const row = (it: FeedItem) => {
    if (it.k === 'entry') return <EntryRow key={it.id} e={it.e} suppliers={suppliers} onPdf={onPdf} onShots={onShots} />;
    if (it.k === 'small')
      return it.fold ? (
        <SmallRow key={it.id} list={it.list} suppliers={suppliers} />
      ) : (
        <li key={it.id} className="hf-row hf-small" data-few>
          <HistoryRun entries={it.list} suppliers={suppliers} />
        </li>
      );
    if (it.k === 'shots') return <ShotsRow key={it.id} notes={it.notes} picked={kit.picked} waiting={it.notes.some((n) => kit.waiting?.has(n.mediaId!))} onPhoto={onPhoto} onFilm={onFilm} onHold={kit.onHold} onPick={kit.onPick} />;
    const n = it.n;
    return (
      <NoteRow
        key={it.id}
        n={n}
        shots={it.shots}
        voice={player.cur?.id === n.id ? { playing: player.cur.playing, pos: player.pos } : null}
        rate={player.rate}
        quote={n.replyTo ? (kit.byId.get(n.replyTo) ?? 'gone') : undefined}
        picked={kit.picked}
        title={n.round ? circleTitle(n, b.items as OrderItem[], docLang) : undefined}
        waiting={!!n.mediaId && !!kit.waiting?.has(n.mediaId)}
        onPlay={player.toggle}
        onSeek={player.seek}
        onRate={player.cycleRate}
        onPhoto={onPhoto}
        onFilm={onFilm}
        onHold={kit.onHold}
        onPick={kit.onPick}
        onQuote={kit.onQuote}
        onTitle={n.round ? kit.onTitle : undefined}
        onGist={n.heardText ? kit.onGist : undefined}
      />
    );
  };

  const cols = phone ? STRIP.phone : STRIP.desk;
  const strip = (media ?? []).slice(0, cols);
  const rest = (media?.length ?? 0) - strip.length;
  let left = limit;
  return (
    <>
      <div className="hf" ref={root} aria-label={t('job.tab.notes')} data-picking={kit.picking || undefined}>
        {strip.length > 0 && (
          <section className="hf-media" data-feed-media={media!.length}>
            <div className="hf-media-head">
              <button type="button" className="hf-head hf-media-open" onClick={() => setGallery(true)} data-gallery-open>
                {t('feed.media')}
                <span className="hf-count">{media!.length}</span>
                <IconChevronRight size={16} stroke={2.2} aria-hidden />
              </button>
              {/* v1.135 (note №161): all the photos in one file */}
              {photos.length > 0 && (
                <button type="button" className="hf-head hf-media-pdf" aria-label={t('feed.pdf')} onClick={onGalleryPdf} data-gallery-pdf={photos.length}>
                  <IconFileTypePdf size={18} stroke={1.8} aria-hidden />
                  PDF
                </button>
              )}
            </div>
            <div className="hf-strip" style={{ '--cols': cols } as React.CSSProperties}>
              {strip.map((m, i) => {
                const lastOne = rest > 0 && i === strip.length - 1;
                return (
                  <ShotTile key={m.id} id={m.id} video={m.video} round={m.round} seconds={lastOne ? undefined : m.seconds} label={m.title || t(`feed.of.${m.kind}`)} onPhoto={lastOne ? () => setGallery(true) : onPhoto} onFilm={lastOne ? () => setGallery(true) : onFilm}>
                    {lastOne && <span className="hf-rest">+{rest + 1}</span>}
                  </ShotTile>
                );
              })}
            </div>
          </section>
        )}
        {/* (one of them picked — they stay, however few are left) */}
        {(only || (kinds.length > 1 && rows > CHIPS_FROM)) && (
          <div className="hf-kinds" data-feed-kinds>
            <ScrollTabs value={only ?? 'all'} onChange={(v) => setOnly(v === 'all' ? undefined : (v as FeedKind))} items={[{ value: 'all', label: t('feed.all') }, ...kinds.map((k) => ({ value: k, label: t(`feed.kind.${k}`) }))]} mb="0" />
          </div>
        )}
        {days.length === 0 && (
          <Text c="dimmed" ta="center" py="xl">
            {t('notes.empty')}
          </Text>
        )}
        {days.map((d) => {
          if (left <= 0) return null;
          const items = d.items.slice(0, left);
          left -= items.length;
          const head = dayHeading(d.day, lang);
          return (
            <section key={d.day} className="hf-day" data-feed-day={d.day}>
              <h2 className="hf-head">{head.word ? t(`common.${head.word}`) : head.text}</h2>
              <ol className="surface hf-card">{items.map(row)}</ol>
            </section>
          );
        })}
        {more()}
      </div>
      {kit.bar}
      {kit.layers}
      <LazySheet opened={gallery}>{(o) => <GallerySheet opened={o} onClose={() => setGallery(false)} items={media ?? []} onPhoto={onPhoto} onFilm={onFilm} />}</LazySheet>
      {yes && <PhotoViewer items={yes.ids.map((id) => ({ id }))} index={yes.at} onIndex={(at) => setYes({ ...yes, at })} onClose={() => setYes(null)} />}
      {viewing && (
        <PhotoViewer
          items={(photos.some((p) => p.id === viewing) ? photos : [{ id: viewing, title: undefined }]).map((p) => ({ id: p.id, title: p.title }))}
          index={Math.max(0, photos.findIndex((p) => p.id === viewing))}
          onIndex={(i) => setViewing(photos[i]?.id ?? null)}
          onClose={() => setViewing(null)}
          actions={(it) => {
            // A note's photo can be taken away from here (with «Отменить»); a line's, the car's — in their own places.
            const n = editable ? kit.sorted.find((x) => x.mediaId === it.id) : undefined;
            return n ? (
              <Button
                radius="xl"
                size="md"
                variant="light"
                color="red"
                leftSection={<IconTrash size={18} />}
                onClick={() => {
                  setViewing(null);
                  void kit.remove([n]);
                }}
              >
                {t('common.delete')}
              </Button>
            ) : null;
          }}
        />
      )}
    </>
  );
}
