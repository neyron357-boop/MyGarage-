import { IconAlertCircle, IconBan, IconChartBar, IconCheck, IconChecks, IconClock, IconFile, IconMapPin, IconMicrophone, IconMusic, IconPhone, IconPhoto, IconSticker, IconUser, IconVideo, type Icon } from '@tabler/icons-react';
import { memo, useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { sharesOf, type ChatSeen } from '../../domain/chatStudy';
import { formatDate } from '../../domain/dates';
import { chatPath, marks, previewOf, ticksOf, type WaKind, type WaLast, type WaMent, type WaMessage, type WaTag, type Who, type WhoKind } from '../../domain/whatsapp';
import { chatOfPhone, loadPeople, waNoPicture, waPicture, waPictureNow } from '../../services/whatsapp';
import { PersonAvatar } from '../../ui/components';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { useCalmQuery } from '../../ui/calmQuery';

/*
 * The small pieces every WhatsApp screen draws (v0.78): a chat's picture, a message's ticks, a kind's symbol, a
 * message's words with WhatsApp's marks, whose chat it is.
 */

/** Where the garage's people are written (`loadPeople`). */
export const PEOPLE_TABLES = ['customers', 'suppliers', 'employees', 'drivers'];
/** The garage's people by their numbers, read while the screen is in front (a customer added — his chat is named at once). */
export function useWaPeople(): Map<string, Who> {
  return useCalmQuery(PEOPLE_TABLES, () => loadPeople(), [], 500) ?? EMPTY_PEOPLE;
}
const EMPTY_PEOPLE = new Map<string, Who>();

/**
 * A chat's picture on the whole screen (v0.91.7, the owner: «при касании на лого контакта открылась на полный экран лого
 * ватсапа»): the one WhatsApp shows (kept here, else from the server) in the app's photo viewer — pinch, share, save.
 * None — nothing opens.
 */
export function useWaPictureView(): [(chat: { id: string }, title: string) => void, ReactNode] {
  const [pic, setPic] = useState<{ id: string; url: string; title: string } | null>(null);
  const open = useCallback((chat: { id: string }, title: string) => {
    if (noPicture.has(chat.id)) return;
    const now = waPictureNow(chat.id);
    if (now) return setPic({ id: chat.id, url: now, title });
    void waPicture(chat.id).then((url) => url && setPic({ id: chat.id, url, title }));
  }, []);
  const view = pic ? <PhotoViewer items={[{ id: `wa-pic-${pic.id}`, title: pic.title, src: pic.url }]} index={0} onIndex={() => undefined} onClose={() => setPic(null)} /> : null;
  return [open, view];
}

/** Pictures that did not load (no picture set, hidden from strangers): not asked again while the app is open. */
const noPicture = new Set<string>();

/**
 * A chat's picture, as WhatsApp shows it — over the person's initials, which stay when there is none. A group is a
 * rounded square, as a company is. Kept on this device (v0.88, services/whatsapp.ts `waPicture`): one already here is
 * drawn at once, as it is — only one that has just come from the server fades in over the initials.
 */
export const WaAvatar = memo(function WaAvatar({ id, name, group, size = 48 }: { id: string; name: string; group?: boolean; size?: number }) {
  const [src, setSrc] = useState(() => (noPicture.has(id) ? undefined : waPictureNow(id)));
  // Here when drawn (or a moment after — taken out of this device's keeping): no fade.
  const [atOnce, setAtOnce] = useState(() => !!src);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let alive = true;
    const now = noPicture.has(id) ? undefined : waPictureNow(id);
    setSrc(now);
    setAtOnce(!!now);
    setShown(false);
    if (!now && !noPicture.has(id) && !waNoPicture(id)) {
      const asked = Date.now();
      void waPicture(id).then((url) => {
        if (!alive || !url) return;
        setAtOnce(Date.now() - asked < 120);
        setSrc(url);
      });
    }
    return () => {
      alive = false;
    };
  }, [id]);
  // A chat known only by its number has no initials: a figure (not «+9»). Brackets are not initials either.
  const letters = /\p{L}/u.test(name) ? name.replace(/[^\p{L}\p{N}\s]/gu, ' ') : '';
  return (
    <span className="wa-avatar" data-group={group || undefined} style={{ width: size, height: size }}>
      <PersonAvatar name={letters} company={group} size={size} />
      {src && (
        <img
          src={src}
          alt=""
          decoding="async"
          data-shown={shown || atOnce || undefined}
          data-at-once={atOnce || undefined}
          onLoad={() => setShown(true)}
          onError={(e) => {
            noPicture.add(id);
            e.currentTarget.remove();
          }}
        />
      )}
    </span>
  );
});

/**
 * A chat's head (v0.84, the brief: «в переписке главным ориентиром служит получатель»): its picture, its name and a line
 * under it — whose it is, the number — in WhatsApp's bar on a phone and over the chat on a PC; a tap opens its card.
 */
export function ChatHead({ id, name, group, line, onOpen, size = 36, live }: { id: string; name: string; group?: boolean; line?: string; onOpen?: () => void; size?: number; /** «печатает…» — green. */ live?: boolean }) {
  return (
    <button type="button" className="wa-head tap" onClick={onOpen} aria-label={name} data-wa-head data-wa-info-btn>
      <WaAvatar id={id} name={name} group={group} size={size} />
      <span className="wa-head-text">
        <span className="wa-head-name">{name}</span>
        {line && <span className="wa-head-line tnum" data-live={live || undefined}>{line}</span>}
      </span>
    </button>
  );
}

const TICK: Record<ReturnType<typeof ticksOf>, Icon> = { failed: IconAlertCircle, queued: IconClock, checking: IconClock, wait: IconClock, sent: IconCheck, got: IconChecks, read: IconChecks };

/** One's own message's ticks: a clock while it goes (or waits), one tick sent, two delivered, two blue read. */
export function Ticks({ m, size = 16 }: { m: Pick<WaMessage, 'ack' | 'pending' | 'failed' | 'queued' | 'checking'>; size?: number }) {
  const { t } = useTranslation();
  const state = ticksOf(m);
  const I = TICK[state];
  return (
    <span className="wa-ticks" data-state={state} role="img" aria-label={t(`wa.ticks.${state}`)}>
      <I size={size} stroke={2.2} aria-hidden />
    </span>
  );
}

export const KIND_ICON: Record<WaKind, Icon | undefined> = {
  text: undefined,
  photo: IconPhoto,
  video: IconVideo,
  voice: IconMicrophone,
  audio: IconMusic,
  file: IconFile,
  sticker: IconSticker,
  place: IconMapPin,
  card: IconUser,
  call: IconPhone,
  gone: IconBan,
  poll: IconChartBar,
  other: undefined,
};

/** A chat's last message in its line: whose (ticks, or who in a group), the kind's symbol, the words. */
export function LastLine({ last, group }: { last: WaLast; group: boolean }) {
  const { t } = useTranslation();
  const p = previewOf(last);
  const I = KIND_ICON[p.kind];
  const words = p.words || (p.kind === 'text' ? '' : t(`wa.kind.${p.kind}`));
  return (
    <span className="wa-last">
      {last.me && p.kind !== 'gone' && p.kind !== 'call' && <Ticks m={last} size={15} />}
      {!last.me && group && last.from && <span className="wa-last-from">{last.from}:</span>}
      {I && <I size={15} stroke={2} aria-hidden className="wa-last-icon" />}
      <span className="wa-last-words">{words}</span>
    </span>
  );
}

/** A message's words: bold, italic, struck and mono as WhatsApp marks them, links opening in a new window. */
export const Marked = memo(function Marked({ text, ments }: { text: string; ments?: WaMent[] }) {
  return (
    <>
      {marks(text, ments).map((p, i) => {
        if (p.who) return <Named key={i} who={p.who} />;
        if (p.href)
          return (
            <a key={i} href={p.href} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => e.stopPropagation()}>
              {p.t}
            </a>
          );
        if (p.b) return <b key={i}>{p.t}</b>;
        if (p.i) return <i key={i}>{p.t}</i>;
        if (p.s) return <s key={i}>{p.t}</s>;
        if (p.m) return <code key={i}>{p.t}</code>;
        return p.t;
      })}
    </>
  );
});

/** A person named with «@» (v1.107): their name in WhatsApp's colour, ours — on a tint; a tap — the chat with them. */
function Named({ who }: { who: WaMent }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  if (who.me)
    return (
      <span className="wa-at" data-me data-wa-at={who.id}>
        @{who.name}
      </span>
    );
  // The chat with them as the list has it (WhatsApp keeps a person under two ids), else by the id it named.
  const go = () => navigate(chatPath((who.phone && chatOfPhone(`+${who.phone}`)?.id) || who.id));
  return (
    // (a span, not a button: a long name breaks between lines with the words around it)
    <span
      role="link"
      tabIndex={0}
      className="wa-at"
      title={t('wa.atOpen', { name: who.name })}
      onClick={(e) => {
        e.stopPropagation();
        go();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        e.stopPropagation();
        go();
      }}
      data-wa-at={who.id}
    >
      @{who.name}
    </span>
  );
}

const WHO_COLOR: Record<WhoKind | WaTag, string> = { customer: 'blue', supplier: 'cyan', employee: 'violet', driver: 'grape', service: 'teal', work: 'orange' };

/** Whose chat it is in the garage — a small tag in the kind's colour. */
export function WhoTag({ kind }: { kind: WhoKind | WaTag }) {
  const { t } = useTranslation();
  return (
    <span className="wa-who" style={{ '--c': `var(--mantine-color-${WHO_COLOR[kind]}-6)` } as React.CSSProperties}>
      {t(`wa.who.${kind}`)}
    </span>
  );
}

/** «12 мин», «3 ч», «2 д» — how long a supplier takes to answer. */
export function replyTime(t: (k: string, o?: Record<string, unknown>) => string, min: number): string {
  if (min < 60) return t('wa.know.min', { n: min });
  if (min < 48 * 60) return t('wa.know.hours', { n: Math.round(min / 60) });
  return t('wa.know.days', { n: Math.round(min / 1440) });
}

/** «03/2024» — a month of a supplier's history. */
const monthOf = (ms: number) => formatDate(new Date(ms).toISOString()).slice(3);
const DAY_MS = 86_400_000;

/**
 * What a supplier is, by its whole history with the garage (v0.91.6, the owner: «тщательно анализировать, для какого авто
 * они продают в основном и т. д.»): the makes it answered for, the kinds of parts asked of it, what it offers (original, copy,
 * used) — each in shares; since when and when last («давно» — over two months). The app's own count, every request.
 */
export function SupplierProfile({ seen }: { seen: ChatSeen }) {
  const { t } = useTranslation();
  const makes = sharesOf(seen.makes);
  const kinds = sharesOf(seen.kinds, 3);
  const offers = sharesOf({ original: seen.offers.o, copy: seen.offers.a, used: seen.offers.u }, 3);
  const long = !!seen.lastAt && Date.now() - seen.lastAt > 60 * DAY_MS;
  if (!makes.length && !kinds.length && !offers.length && !seen.firstAt) return null;
  const row = (key: string, label: string, value: string, warn?: boolean) => (
    <span className="wa-profile-row" data-wa-profile={key}>
      <span className="wa-profile-label">{label}</span>
      <span className="wa-profile-value tnum" data-warn={warn || undefined}>
        {value}
      </span>
    </span>
  );
  return (
    <span className="wa-profile">
      {makes.length > 0 && row('makes', t('wa.profile.makes'), makes.map((s) => `${s.key} ${s.pct} %`).join(' · '))}
      {kinds.length > 0 && row('parts', t('wa.profile.parts'), kinds.map((s) => `${t(`suppliers.kinds.${s.key}`)} ${s.pct} %`).join(' · '))}
      {offers.length > 0 && row('offers', t('wa.profile.offers'), offers.map((s) => `${t(`wa.profile.${s.key}`)} ${s.pct} %`).join(' · '))}
      {!!seen.firstAt &&
        row(
          'when',
          t('wa.profile.when'),
          [t('wa.profile.since', { date: monthOf(seen.firstAt) }), seen.lastAt ? t(long ? 'wa.profile.long' : 'wa.profile.last', { date: monthOf(seen.lastAt) }) : ''].filter(Boolean).join(' · '),
          long,
        )}
    </span>
  );
}
