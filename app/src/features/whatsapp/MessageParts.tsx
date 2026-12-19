import { IconArrowDownLeft, IconArrowUpRight, IconDownload, IconMapPinFilled, IconPhoneFilled, IconPhoto, IconPlayerPlayFilled, IconX } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { clock, fileSize, kindOf, plainWords, type WaMessage } from '../../domain/whatsapp';
import { stopWaUpload, waFileSrc } from '../../services/whatsapp';
import { PersonAvatar } from '../../ui/components';
import { KIND_ICON } from './WaParts';

/*
 * What a message carries, drawn (v0.78, v0.84; rebuilt in v1.83 — the owner: «дизайн максимального качества, чтобы превзошёл настоящий
 * ватсап»): a photo, a video, a document with its first page, a place on a small map, a call with its way, a person's card, a link's
 * card, the message answered. Each is one block with the time in its own line — no second box in a box, no empty line under it.
 */

export const thumbSrc = (thumb: string | undefined) => (thumb ? `data:image/jpeg;base64,${thumb}` : undefined);

/**
 * A photo's or a video's frame: its own shape, kept within what a bubble may take — nothing moves as it loads. With words
 * under it (v0.87) a tall one is cut a little (its middle shown, as WhatsApp does): its words are read in a column as wide
 * as the picture, not a narrow strip.
 */
function frameOf(w: number | undefined, h: number | undefined, words = false): React.CSSProperties {
  const ratio = w && h ? Math.min(1.9, Math.max(words ? 0.86 : 0.7, w / h)) : 1;
  return { aspectRatio: String(ratio), width: `min(${ratio >= 1 ? 300 : Math.round((words ? 330 : 320) * ratio)}px, 74vw)` };
}

export const goingUp = (m: WaMessage): boolean => !!m.pending && !m.failed && !m.queued && m.progress !== undefined;

/**
 * A file going up (v0.84): a ring of how much of it went, «×» in it stops it (the message stays, not sent — «Повторить»).
 * Before the first part goes — a ring that turns.
 */
export function Progress({ id, p, size = 44 }: { id: string; p: number | undefined; size?: number }) {
  const { t } = useTranslation();
  const r = size / 2 - 3;
  const len = 2 * Math.PI * r;
  return (
    <button
      type="button"
      className="wa-progress"
      style={{ width: size, height: size }}
      aria-label={t('wa.stop')}
      data-spin={!p || undefined}
      onClick={(e) => {
        e.stopPropagation();
        stopWaUpload(id);
      }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} className="wa-progress-track" />
        <circle cx={size / 2} cy={size / 2} r={r} className="wa-progress-bar" strokeDasharray={len} strokeDashoffset={len * (1 - Math.max(0.06, p ?? 0.25))} />
      </svg>
      <IconX size={size * 0.4} stroke={2.4} aria-hidden />
    </button>
  );
}

/** A photo's picture: its small blurred preview at once (it came with the message), the photo itself over it when it is in. */
export function PhotoLayers({ m, onGone, still }: { m: WaMessage; onGone?: () => void; /** A video: only WhatsApp's own small picture of it. */ still?: boolean }) {
  const [shown, setShown] = useState(false);
  const [gone, setGone] = useState(false);
  const { t } = useTranslation();
  const src = still ? undefined : (m.local ?? waFileSrc(m.id));
  const thumb = thumbSrc(m.file?.thumb);
  return (
    <>
      {thumb ? <img className="wa-pic-thumb" src={thumb} alt="" aria-hidden /> : !shown && !goingUp(m) && <IconPhoto className="wa-pic-mark" size={34} stroke={1.5} aria-hidden />}
      {src && !gone && (
        <img
          className="wa-pic-full"
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          data-shown={shown || undefined}
          onLoad={() => setShown(true)}
          onError={() => {
            setGone(true);
            onGone?.();
          }}
        />
      )}
      {gone && <span className="wa-pic-gone">{t('wa.fileGone')}</span>}
    </>
  );
}

export function Picture({ m, onOpen }: { m: WaMessage; onOpen: (m: WaMessage) => void }) {
  const { t } = useTranslation();
  const [gone, setGone] = useState(false);
  return (
    <span className="wa-pic" style={frameOf(m.file?.w, m.file?.h, !!m.text)} data-gone={gone || undefined}>
      <button type="button" className="wa-pic-open" aria-label={t('wa.kind.photo')} onClick={() => !gone && onOpen(m)} />
      <PhotoLayers m={m} onGone={() => setGone(true)} />
      {goingUp(m) && (
        <span className="wa-pic-progress">
          <Progress id={m.id} p={m.progress} size={48} />
        </span>
      )}
    </span>
  );
}

export function Film({ m, onOpen, ask }: { m: WaMessage; onOpen: (m: WaMessage, url: string) => void; /** «Текст» — its speech written down. */ ask?: ReactNode }) {
  const { t } = useTranslation();
  const src = m.local ?? waFileSrc(m.id);
  const thumb = thumbSrc(m.file?.thumb);
  return (
    <span className="wa-pic wa-film" data-round={m.type === 'ptv' || undefined} style={m.type === 'ptv' ? frameOf(1, 1) : frameOf(m.file?.w, m.file?.h, !!m.text)}>
      <button type="button" className="wa-pic-open" aria-label={t('wa.kind.video')} onClick={() => src && onOpen(m, src)} />
      {thumb && <img className="wa-pic-thumb" src={thumb} alt="" aria-hidden />}
      {goingUp(m) ? (
        <span className="wa-pic-progress">
          <Progress id={m.id} p={m.progress} size={48} />
        </span>
      ) : (
        <span className="note-video-play" aria-hidden>
          <IconPlayerPlayFilled size={26} />
        </span>
      )}
      {(!!m.file?.sec || ask) && (
        <span className="wa-film-line">
          {!!m.file?.sec && <span className="wa-film-len tnum">{clock(m.file.sec)}</span>}
          {ask}
        </span>
      )}
    </span>
  );
}

/**
 * A document: its first page when WhatsApp sent one, its sign with the kind on it and its name — a tap opens it (a PDF in the app's own
 * viewer). How large — on the bubble's last line, beside the time (`DocMeta`).
 */
export function Doc({ m, onOpen }: { m: WaMessage; onOpen: (m: WaMessage) => void }) {
  const { t } = useTranslation();
  const ext = docExt(m);
  const page = thumbSrc(m.file?.thumb);
  return (
    <div className="wa-doc" data-page={page ? true : undefined}>
      {page && (
        <span className="wa-doc-page" aria-hidden>
          <img src={page} alt="" />
        </span>
      )}
      <span className="wa-doc-row">
        {goingUp(m) ? (
          <Progress id={m.id} p={m.progress} size={38} />
        ) : (
          <span className="wa-doc-icon" data-ext={ext.toLowerCase()} aria-hidden>
            {ext || '…'}
          </span>
        )}
        <span className="wa-doc-words">
          <span className="wa-doc-name">{m.file?.name || t('wa.kind.file')}</span>
          {!!m.text && <DocMeta m={m} />}
        </span>
        {!m.pending && <IconDownload size={18} stroke={2} aria-hidden className="wa-doc-get" />}
      </span>
      {/* (The whole block opens it; the ring of a file going up stays above.) */}
      <button type="button" className="wa-doc-body" onClick={() => onOpen(m)} aria-label={m.file?.name || t('wa.kind.file')} />
    </div>
  );
}
const docExt = (m: WaMessage): string => {
  const ext = (/\.([a-z0-9]{2,5})$/i.exec(m.file?.name ?? '')?.[1] ?? m.file?.mime?.split('/').pop() ?? '').toUpperCase();
  return ext.length <= 4 ? ext : '';
};
export function DocMeta({ m }: { m: WaMessage }) {
  const { t } = useTranslation();
  const size = fileSize(m.file?.size);
  return <span className="wa-doc-meta tnum">{[docExt(m), size ? `${size.n} ${t(`wa.unit.${size.unit}`)}` : ''].filter(Boolean).join(' · ')}</span>;
}

/** A place: a small drawn map with the pin (nothing is asked of a map service), its name; a tap — the map itself. */
export function Place({ m }: { m: WaMessage }) {
  const { t } = useTranslation();
  return (
    <a className="wa-place" href={`https://maps.google.com/?q=${m.place?.lat},${m.place?.lng}`} target="_blank" rel="noopener noreferrer">
      <span className="wa-place-map" aria-hidden>
        <svg viewBox="0 0 260 112" preserveAspectRatio="xMidYMid slice">
          <path className="wa-map-park" d="M0 0h74l-12 40L0 52zM176 70l84-18v60h-70z" />
          <path className="wa-map-water" d="M196 0h64v26c-24 8-46 2-64-26z" />
          <path className="wa-map-road" d="M-6 66 92 44l54 18 120-34M60-6l28 124M152-6l-10 70 22 54M-6 98l112-10 58 8 102-22" />
          <path className="wa-map-way" d="M-6 66 92 44l54 18 120-34" />
        </svg>
        <span className="wa-place-pin">
          <IconMapPinFilled size={34} />
        </span>
      </span>
      <span className="wa-place-name">{m.text || t('wa.kind.place')}</span>
    </a>
  );
}

/** A call: which way it went. */
export function Call({ m }: { m: WaMessage }) {
  const { t } = useTranslation();
  const Way = m.me ? IconArrowUpRight : IconArrowDownLeft;
  return (
    <span className="wa-call">
      <span className="wa-call-icon" aria-hidden>
        <IconPhoneFilled size={18} />
      </span>
      <span className="wa-call-text">
        {t(m.me ? 'wa.callOut' : 'wa.callIn')}
        <Way size={15} stroke={2.2} aria-hidden />
      </span>
    </span>
  );
}

/** A person's card sent in a chat: the name and the number — a tap opens their chat. */
export function PersonCard({ m, onCard }: { m: WaMessage; onCard: (phone: string) => void }) {
  const { t } = useTranslation();
  const name = m.card?.name || t('wa.kind.card');
  return (
    <button type="button" className="wa-person" disabled={!m.card?.phone} onClick={() => m.card?.phone && onCard(m.card.phone)}>
      <PersonAvatar name={name} size={40} />
      <span className="wa-person-text">
        <span className="wa-person-name">{name}</span>
        {m.card?.phone && <span className="wa-card-phone tnum">+{m.card.phone}</span>}
      </span>
    </button>
  );
}

/** The message answered, on top of the answer: a bar of its writer's colour, who, a line or two of it, its picture. */
export function Quoted({ q, onGo, name, color }: { q: NonNullable<WaMessage['quote']>; onGo: (id: string) => void; name: string; color: string }) {
  return (
    <button type="button" className="wa-quote" style={{ '--qc': color } as React.CSSProperties} onClick={() => q.id && onGo(q.id)}>
      <QuoteBody type={q.type} text={q.text} name={name} thumb={q.thumb} />
    </button>
  );
}
export function QuoteBody({ type, text, name, thumb }: { type: string; text: string; name: string; thumb?: string }) {
  const { t } = useTranslation();
  const kind = kindOf(type);
  const I = KIND_ICON[kind];
  const pic = thumbSrc(thumb);
  return (
    <>
      <span className="wa-quote-text">
        {name && <span className="wa-quote-who">{name}</span>}
        <span className="wa-quote-line">
          {I && <I size={14} stroke={2} aria-hidden />} {plainWords(text).replace(/\s*\n\s*/g, ' ') || (kind === 'text' ? '' : t(`wa.kind.${kind}`))}
        </span>
      </span>
      {pic && <img className="wa-quote-thumb" src={pic} alt="" />}
    </>
  );
}

/** A link's card over its words (v1.58.2, П6): what WhatsApp itself made of the link. */
export function LinkCard({ link }: { link: NonNullable<WaMessage['link']> }) {
  let host = '';
  try {
    host = link.url ? new URL(link.url).hostname.replace(/^www\./, '') : '';
  } catch {
    host = '';
  }
  const body = (
    <>
      {link.thumb && <img className="wa-link-pic" src={thumbSrc(link.thumb)} alt="" />}
      <span className="wa-link-words">
        {link.title && <span className="wa-link-title">{link.title}</span>}
        {link.desc && <span className="wa-link-desc">{link.desc}</span>}
        {host && <span className="wa-link-host">{host}</span>}
      </span>
    </>
  );
  return link.url ? (
    <a className="wa-link-card" href={link.url} target="_blank" rel="noopener noreferrer" data-wa-link-card>
      {body}
    </a>
  ) : (
    <span className="wa-link-card" data-wa-link-card>
      {body}
    </span>
  );
}
