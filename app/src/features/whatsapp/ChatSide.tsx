/**
 * A PC's panel beside the chat (v1.58.1, the WhatsApp audit 08/12, package 4 — https://claude.ai/artifact/XDsEjWWHV2WboXoecu61mj;
 * the owner: «столько лет привык к ватсап веб»): as WhatsApp Web's right panel — the contact's card (М1) with the chat's photos,
 * documents and links (М3), or the chat's search (П1). The chat stays beside it and works; the panel stays open as another chat is
 * chosen. What it shows is asked of WhatsApp when shown and kept nowhere (the chat's words are never copied).
 */
import { Loader, Text } from '@mantine/core';
import { IconFile, IconLink, IconPhotoOff, IconPlayerPlayFilled, IconVideoOff, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { dayShort, dubaiDate, dubaiTime } from '../../domain/dates';
import { kindOf, plainWords, type WaMessage } from '../../domain/whatsapp';
import { chatJobs } from '../../services/chatJobs';
import { statusOf } from '../../services/flow';
import type { OrderBundle } from '../../services/orders';
import { chatMedia, searchWaMessages, waFileSrc } from '../../services/whatsapp';
import { List, ListRow, ScrollTabs, SearchField } from '../../ui/components';
import { useLang, useScreenLiveQuery } from '../../ui/hooks';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { openRoute } from '../../ui/openRoute';
import { StatusTag, statusTime } from '../job/phase';

export type SideMode = 'info' | 'search';

/** A message's moment as a chat's list says it: the time today, «Вчера», the day. */
export function useWhen() {
  const { t } = useTranslation();
  return useCallback(
    (ms: number) => {
      if (!ms) return '';
      const iso = new Date(ms).toISOString();
      if (dubaiDate(iso) === dubaiDate()) return dubaiTime(iso);
      const d = dayShort(iso);
      return d.word ? t(`common.${d.word}`) : d.text;
    },
    [t],
  );
}

const KEY = 'mygarage.waSide';
/** The panel open or not, and which — kept on this computer: as WhatsApp Web, it stays as another chat is opened. */
export function readSide(): SideMode | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'info' || v === 'search' ? v : null;
  } catch {
    return null;
  }
}
export function keepSide(v: SideMode | null) {
  try {
    if (v) localStorage.setItem(KEY, v);
    else localStorage.removeItem(KEY);
  } catch {
    // only this time
  }
}

/** A found message's words around the first place the search's words are, those words marked (v1.57.1, С4). */
export function FoundWords({ text: raw, q }: { text: string; q: string }) {
  const text = plainWords(raw);
  const words = q.trim();
  const at = words ? text.toLowerCase().indexOf(words.toLowerCase()) : -1;
  if (at < 0) return <>{text.slice(0, 120)}</>;
  const from = Math.max(0, at - 30);
  return (
    <>
      {from > 0 ? '…' : ''}
      {text.slice(from, at)}
      <mark className="wa-found-hit">{text.slice(at, at + words.length)}</mark>
      {text.slice(at + words.length, at + words.length + 90)}
    </>
  );
}

/** The panel's frame: its title bar with «×», its body scrolling on its own. */
export function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <aside className="wa-side" aria-label={title} data-wa-side>
      <div className="wa-side-bar">
        <button type="button" className="wa-icon-btn tap" aria-label={t('wa.pane.close')} onClick={onClose} data-wa-side-close>
          <IconX size={20} stroke={2} />
        </button>
        <span className="wa-side-title">{title}</span>
      </div>
      <div className="wa-side-body">{children}</div>
    </aside>
  );
}

/** П1: the chat's own search — WhatsApp's search of this chat; a match tapped — the chat goes to it and lights it. */
export function ChatSearch({ chatId, onJump }: { chatId: string; onJump: (m: WaMessage) => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ q: string; list: WaMessage[] } | null>(null);
  const when = useWhen();
  useEffect(() => {
    setQ('');
    setFound(null);
  }, [chatId]);
  useEffect(() => {
    const words = q.trim();
    if (words.length < 2) {
      setFound(null);
      return undefined;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      void searchWaMessages(words, chatId)
        .then((list) => live && setFound({ q: words, list }))
        .catch(() => live && setFound({ q: words, list: [] }));
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [q, chatId]);
  const busy = q.trim().length >= 2 && found?.q !== q.trim();
  return (
    <>
      <div className="wa-side-search">
        <SearchField key={chatId} value={q} onChange={setQ} placeholder={t('wa.pane.search')} autoFocus />
      </div>
      {busy ? (
        <div className="wa-side-wait">
          <Loader size="sm" />
        </div>
      ) : !found ? (
        <Text c="dimmed" size="sm" className="wa-side-hint">
          {t('wa.pane.searchHint')}
        </Text>
      ) : found.list.length ? (
        <List className="wa-found-list">
          {found.list.map((m) => (
            <ListRow
              key={m.id}
              onClick={() => onJump(m)}
              title={<span className="wa-found-day tnum">{when(m.t)}</span>}
              subtitle={
                <span className="wa-found-text" data-wa-side-hit={m.id}>
                  {m.me ? `${t('wa.you')}: ` : ''}
                  <FoundWords text={m.text} q={found.q} />
                </span>
              }
            />
          ))}
        </List>
      ) : (
        <Text c="dimmed" size="sm" className="wa-side-hint" data-wa-side-none>
          {t('wa.pane.none')}
        </Text>
      )}
    </>
  );
}

/** A job's one status with how long (red once late) — the bundle is read already. */
function JobTag({ b }: { b: OrderBundle }) {
  const { t } = useTranslation();
  const lang = useLang();
  const status = statusOf(b);
  const time = statusTime(status, lang, t, b.order.bookedFor);
  return <StatusTag status={status}>{time ? <span data-late={status.late || undefined}> · {time}</span> : null}</StatusTag>;
}

/** The customer's jobs worth a look (open, or still owed for) — a tap opens one (a right click, a new tab: `data-route`). */
export function ChatJobsBlock({ customerId, onOpen }: { customerId: string; /** A phone's sheet goes as the job opens. */ onOpen?: () => void }) {
  const { t } = useTranslation();
  const got = useScreenLiveQuery(() => chatJobs(customerId), [customerId]);
  if (!got?.jobs.length) return null;
  return (
    <section className="wa-side-part" data-wa-side-jobs>
      <h3 className="wa-side-head">{t('wa.pane.jobs')}</h3>
      <List>
        {got.jobs.map((b) => (
          <ListRow
            key={b.order.id}
            data-route={`/orders/${b.order.id}`}
            onClick={() => {
              onOpen?.();
              openRoute(`/orders/${b.order.id}`);
            }}
            title={`№${b.order.number} · ${[b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ')}`}
            right={<JobTag b={b} />}
          />
        ))}
      </List>
    </section>
  );
}

type MediaTab = 'media' | 'docs' | 'links';

/** Videos' first frames are the files themselves from the garage's server: a few at a time, the rest wait their turn. */
const FRAMES_AT_ONCE = 3;
let framesBusy = 0;
const framesWaiting: (() => void)[] = [];
function frameSlot(): Promise<() => void> {
  return new Promise((resolve) => {
    const go = () => {
      framesBusy++;
      let freed = false;
      resolve(() => {
        if (freed) return;
        freed = true;
        framesBusy--;
        framesWaiting.shift()?.();
      });
    };
    if (framesBusy < FRAMES_AT_ONCE) go();
    else framesWaiting.push(go);
  });
}

/**
 * One photo or video of the chat (v1.66.2, feedback #49, «превью фото и видео нормально не отображается»): WhatsApp Web keeps a small
 * preview of only some files (10/12 on the garage's account: 37 % of the photos, 55 % of the videos in its memory; the rest it fetches
 * when it draws them) — that preview, blurred, at once; the file itself over it once the tile is near the panel's sight, as a chat's
 * bubble does (a photo — the picture, a video — its first frame). A file WhatsApp no longer has — its mark, not an empty square.
 */
function MediaTile({ m, onOpen }: { m: WaMessage; onOpen: (m: WaMessage) => void }) {
  const { t } = useTranslation();
  const video = kindOf(m.type) === 'video';
  const src = waFileSrc(m.id);
  const thumb = m.file?.thumb ? `data:image/jpeg;base64,${m.file.thumb}` : undefined;
  const el = useRef<HTMLButtonElement>(null);
  const free = useRef<(() => void) | undefined>(undefined);
  const [near, setNear] = useState(false);
  const [slot, setSlot] = useState(false);
  const [shown, setShown] = useState(false);
  const [gone, setGone] = useState(false);
  // Near the panel's sight (its own scroll, a screen ahead): only then is the file asked for.
  useEffect(() => {
    const me = el.current;
    if (!me || near) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return undefined;
    }
    const io = new IntersectionObserver((seen) => seen.some((x) => x.isIntersecting) && setNear(true), { root: me.closest('.wa-side-body'), rootMargin: '400px 0px' });
    io.observe(me);
    return () => io.disconnect();
  }, [near]);
  useEffect(() => {
    if (!video || !near || !src || gone) return undefined;
    let alive = true;
    void frameSlot().then((f) => {
      if (!alive) return f();
      free.current = f;
      setSlot(true);
    });
    return () => {
      alive = false;
      free.current?.();
      free.current = undefined;
    };
  }, [video, near, src, gone]);
  const loaded = () => {
    setShown(true);
    free.current?.();
  };
  const fail = () => {
    setGone(true);
    free.current?.();
  };
  return (
    <button ref={el} type="button" className="wa-side-tile tap" aria-label={video ? t('wa.kind.video') : t('wa.kind.photo')} onClick={() => onOpen(m)} data-wa-side-tile={m.id}>
      {thumb && <img className="wa-side-thumb" src={thumb} alt="" aria-hidden />}
      {src && near && !gone && !video && <img src={src} alt="" decoding="async" onLoad={loaded} onError={fail} data-full data-shown={shown || undefined} />}
      {src && slot && !gone && video && <video src={`${src}#t=0.1`} muted playsInline preload="metadata" onLoadedData={loaded} onError={fail} data-full data-shown={shown || undefined} />}
      {(gone || !src) && !thumb && (
        <span className="wa-side-gone" aria-hidden data-wa-side-gone>
          {video ? <IconVideoOff size={22} stroke={1.6} /> : <IconPhotoOff size={22} stroke={1.6} />}
        </span>
      )}
      {video && (
        <span className="wa-side-play" aria-hidden>
          <IconPlayerPlayFilled size={16} />
        </span>
      )}
    </button>
  );
}
const LINK = /https?:\/\/[^\s<>"')\]]+/gi;

/** М3, М4: the chat's photos and videos (a tap — the viewer over all of them, ← →), documents, links. */
export function ChatMediaBlock({ chatId, onDoc, onVideo }: { chatId: string; onDoc: (m: WaMessage) => void; onVideo: (m: WaMessage) => void }) {
  const { t } = useTranslation();
  const when = useWhen();
  const [tab, setTab] = useState<MediaTab>('media');
  const [got, setGot] = useState<{ chat: string; list: WaMessage[] } | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setViewing(null);
    void chatMedia(chatId)
      .then((list) => live && setGot({ chat: chatId, list }))
      .catch(() => live && setGot({ chat: chatId, list: [] }));
    return () => {
      live = false;
    };
  }, [chatId]);
  const list = got?.chat === chatId ? got.list : null;
  const media = useMemo(() => (list ?? []).filter((m) => ['photo', 'video'].includes(kindOf(m.type))), [list]);
  const photos = useMemo(() => media.filter((m) => kindOf(m.type) === 'photo'), [media]);
  const docs = useMemo(() => (list ?? []).filter((m) => kindOf(m.type) === 'file'), [list]);
  const links = useMemo(() => (list ?? []).flatMap((m) => (kindOf(m.type) === 'text' ? [...new Set(m.text.match(LINK) ?? [])].map((href) => ({ m, href })) : [])), [list]);
  const tabs = [
    { value: 'media', label: t('wa.pane.media'), count: media.length },
    { value: 'docs', label: t('wa.pane.docs'), count: docs.length },
    { value: 'links', label: t('wa.pane.links'), count: links.length },
  ];
  return (
    <section className="wa-side-part" data-wa-side-media>
      <ScrollTabs value={tab} onChange={(v) => setTab(v as MediaTab)} items={tabs.map((x) => ({ value: x.value, label: x.count ? `${x.label} · ${x.count}` : x.label }))} segmented />
      {!list ? (
        <div className="wa-side-wait">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">
            {t('wa.pane.reading')}
          </Text>
        </div>
      ) : tab === 'media' ? (
        media.length ? (
          <div className="wa-side-grid">
            {media.map((m) => (
              <MediaTile key={m.id} m={m} onOpen={(x) => (kindOf(x.type) === 'video' ? onVideo(x) : setViewing(photos.findIndex((p) => p.id === x.id)))} />
            ))}
          </div>
        ) : (
          <Text size="sm" c="dimmed" className="wa-side-hint">
            {t('wa.pane.mediaNone')}
          </Text>
        )
      ) : tab === 'docs' ? (
        docs.length ? (
          <List>
            {docs.map((m) => (
              <ListRow
                key={m.id}
                onClick={() => onDoc(m)}
                left={
                  <span className="wa-side-ico">
                    <IconFile size={18} stroke={1.9} />
                  </span>
                }
                title={<span data-wa-side-doc>{m.file?.name || m.text || t('wa.kind.file')}</span>}
                subtitle={<span className="tnum">{when(m.t)}</span>}
              />
            ))}
          </List>
        ) : (
          <Text size="sm" c="dimmed" className="wa-side-hint">
            {t('wa.pane.docsNone')}
          </Text>
        )
      ) : links.length ? (
        <List>
          {links.map(({ m, href }) => (
            <ListRow
              key={`${m.id}:${href}`}
              onClick={() => window.open(href, '_blank', 'noopener')}
              left={
                <span className="wa-side-ico" data-link>
                  <IconLink size={18} stroke={1.9} />
                </span>
              }
              title={<span className="wa-side-link">{href.replace(/^https?:\/\//, '')}</span>}
              subtitle={<span className="tnum">{when(m.t)}</span>}
            />
          ))}
        </List>
      ) : (
        <Text size="sm" c="dimmed" className="wa-side-hint">
          {t('wa.pane.linksNone')}
        </Text>
      )}
      {viewing !== null && photos[viewing] && (
        <PhotoViewer
          items={photos.map((m) => ({ id: m.id, title: m.text, src: waFileSrc(m.id), thumb: m.file?.thumb ? `data:image/jpeg;base64,${m.file.thumb}` : undefined }))}
          index={viewing}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
        />
      )}
    </section>
  );
}
