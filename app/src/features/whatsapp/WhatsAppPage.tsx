import { ActionIcon, Button, Group, Kbd, Loader, Menu, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { allowWaNotices, setWaAlerts, useWaAlerts } from './waAlerts';
import { IconBrandWhatsapp, IconBriefcase, IconCar, IconHome, IconPinFilled, IconPinnedOff, IconChevronLeft, IconCircle, IconCircleCheckFilled, IconCloudOff, IconListCheck, IconSearch, IconStarFilled, IconTag, IconTool, IconArchive, IconBell, IconCopy, IconDotsVertical, IconExternalLink, IconLayoutColumns, IconVolume, IconMessageCircle, IconMessagePlus, IconPhone, IconPin, IconPlus, IconScreenshot, IconServer, IconSettings, IconTruck, IconUser, IconUserPlus, IconUsers, IconVolumeOff, IconX, type Icon } from '@tabler/icons-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { ZamCorner } from '../zam/ZamCorner';
import { useNavigate, useParams } from 'react-router-dom';
import { dubaiTime } from '../../domain/dates';
import { isPictureType } from '../../domain/fileKind';
import { downloadFile } from '../../ui/share';
import { CAR_MAKES, POPULAR_MAKES } from '../../domain/carCatalog';
import { formatPhone } from '../../domain/phone';
import { aiRoleOf, chatFound, orderChats, chatPath, chatRole, chatTitle, filterChats, folderChats, folderCounts, NO_ROLES, personalChats, sideCounts, WA_TAGS, waDigits, whoOf, type DeskFolder, type WaChat, type WaTag, type Who, type WhoKind } from '../../domain/whatsapp';
import type { Supplier } from '../../domain/types';
import { db } from '../../db/db';
import { whatsappUrl } from '../../services/messages';
import { chatOp, chatPresence, groupPeople, type WaPerson, waFileBlob, waFileSrc, type WaPresence, loadChatRoles, loadChats, loadPeople, loadSearchWords, numberOnWa, refreshWa, searchWaMessages, tagChats, waCan, waDrafts, waReady, type WaChatOp, type WaStore } from '../../services/whatsapp';
import type { WaMessage } from '../../domain/whatsapp';
import { useOpenBeside } from '../../ui/deskTwin';
import { openTab } from '../../ui/deskTabs';
import { setUnreadMark, useUnreadMarks } from '../../services/waMarks';
import { chatKnow, chatsMakes, onStudyProgress, setChatMakes, setChatPin, studyProgress } from '../../services/chatStudy';
import { loadTop, NO_TOP, TOP_TABLES } from '../../services/supplierRank';
import { CHAT_INDEX_TABLES, loadChatIndex } from '../../services/chatIndex';
import { useCalmQuery } from '../../ui/calmQuery';
import { jumpWhenOpen } from '../../ui/waJump';
import { AiMark } from '../ai/Ai';
import { haptic } from '../../ui/haptics';
import { useWaSel, useWaStatus } from '../../ui/waSel';
import { startVideo, VideoPlayer } from '../../ui/VideoPlayer';
import { copyText } from '../../ui/clipboard';
import { EmptyState, List, ListRow, PageHeader, ScrollTabs, SearchField, StickyBar, undoToast } from '../../ui/components';
import { useLongPress } from '../../ui/longPress';
import { DeskMenu, useDesk, useDeskPane, type DeskMenuItem } from '../../ui/desk';
import { useAction, useErrorText, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { customerLineText, useCustomerLine } from '../customers/CustomerLine';
import { lineIsEmpty } from '../../domain/customerLine';
import { chatJobs } from '../../services/chatJobs';
import { CHAT_CARS_TABLES, loadChatCars } from '../../services/chatCars';
import { metaOf, statusTime } from '../job/phase';
import { showPdf } from '../../ui/PdfViewer';
import { CustomerLineOf } from '../customers/CustomerLine';
import { customerOfGroup } from '../../services/chatJobs';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { MoreButton } from '../more/MoreButton';
import { useMoreRows } from '../../ui/moreRows';
import { useScreen } from '../../ui/stack';
import { waTab } from '../../ui/tabBar';
import { useTabMove } from '../../ui/tabMove';
import { setWaFolders, useWaFolders } from '../../ui/waTabs';
import { CustomerModal } from '../customers/forms';
import { SupplierSheet } from '../parts/Suppliers';
import { askShot } from './ChatQuick';
import { ChatThread } from './ChatThread';
import type { QuickFor } from './ChatQuick';
import { dropDeskList, keepDeskList, useWaDeskKeys } from './waKeys';
import { readListW, WaListLine } from './WaListLine';
import { ChatJobsBlock, ChatMediaBlock, ChatSearch, FoundWords, keepSide, readSide, SidePanel, useWhen, type SideMode } from './ChatSide';
import { FocusMenu } from './FocusMenu';
import { ChatHead, LastLine, PEOPLE_TABLES, replyTime, SupplierProfile, useWaPeople, useWaPictureView, WaAvatar, WhoTag } from './WaParts';

/*
 * «WhatsApp» (v0.78): the garage's chats in the app. A phone: the list, a chat on its own screen. A PC: the list and
 * the open chat side by side, as WhatsApp's own window. Whose chat it is — a customer's, a supplier's — is known by the
 * number: the garage's own name for the person, a tag, a tab of their chats. «＋» writes to anyone the garage knows,
 * or to a number.
 */

/** When a chat last spoke: the time today, «Вчера», the date before that. */
/* ---------- What stands in the way ---------- */

/** Not ready: what it is, in a line, and its one button — none when WhatsApp is linked and working. */
export function WaGate({ s }: { s: WaStore }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const box = (icon: Icon, title: string, hint?: string, action?: React.ReactNode) => (
    <EmptyState icon={icon} title={title} action={action}>
      {hint}
    </EmptyState>
  );
  if (!waCan())
    return box(
      IconServer,
      t('wa.gate.server'),
      t('wa.gate.serverHint'),
      <Button data-route={'/settings?tab=data'} onClick={() => navigate('/settings?tab=data', { state: { over: true } })} data-wa-gate="server">
        {t('wa.gate.connect')}
      </Button>,
    );
  if (s.old) return box(IconServer, t('wa.gate.old'), t('wa.gate.oldHint'));
  const st = s.status;
  if (!st)
    return s.away ? (
      box(
        IconCloudOff,
        t('wa.gate.away'),
        undefined,
        <Button variant="light" onClick={() => void refreshWa()}>
          {t('wa.gate.retry')}
        </Button>,
      )
    ) : (
      <Group justify="center" py="xl">
        <Loader size="sm" />
      </Group>
    );
  if (!st.installed) return box(IconServer, t('wa.gate.install'), t('wa.gate.installHint'));
  if (!st.browser) return box(IconServer, t('wa.gate.browser'));
  if (st.phase === 'ready') return null;
  if (st.phase === 'off')
    return box(
      IconBrandWhatsapp,
      t('wa.gate.off'),
      t('wa.gate.offHint'),
      <Button color="green" leftSection={<IconBrandWhatsapp size={20} />} data-route={'/whatsapp/setup'} onClick={() => navigate('/whatsapp/setup')} data-wa-gate="link">
        {t('wa.gate.link')}
      </Button>,
    );
  // On its way: linking is finished on the setup screen; back after a break — it comes by itself.
  return box(
    IconBrandWhatsapp,
    t(`wa.state.${st.phase}`),
    st.phase === 'loading' && st.loading ? `${st.loading} %` : undefined,
    st.phase === 'qr' ? (
      <Button color="green" data-route={'/whatsapp/setup'} onClick={() => navigate('/whatsapp/setup')}>
        {t('wa.setup')}
      </Button>
    ) : (
      <Loader size="sm" />
    ),
  );
}

/* ---------- The list ---------- */

/** What the garage knows of a chat, under its last words (v1.83): the customer's car and its job's status, a supplier's makes. */
interface RowNote {
  words: string;
  /** The status's colour — a dot before the words. */
  color?: string;
  /** How long, once it is late — red, as everywhere (only the time is). */
  late?: string;
  /** The makes as the AI said them (dimmer). */
  ai?: boolean;
  /** Their other cars here. */
  more?: number;
}

interface ChatRowProps {
  c: WaChat;
  who?: Who;
  role?: WhoKind | WaTag;
  byAi?: boolean;
  note?: RowNote;
  top?: boolean;
  when: string;
  active: boolean;
  desk: boolean;
  onOpen: (c: WaChat) => void;
  onPicture?: (c: WaChat, title: string) => void;
  picking?: boolean;
  picked?: boolean;
  marked?: boolean;
  /** What is typed in it and not sent (a PC v1.57.1, a phone v1.83). */
  draft?: string;
  /** The chat's own menu: a PC's right click (v1.57.1), a phone's long press (v1.83; v1.108 — over the row itself, `el`). */
  onMenu: (c: WaChat, at: { x: number; y: number }, el?: HTMLElement) => void;
  onArchive?: (c: WaChat) => void;
}

/**
 * A chat's row (v1.83): the name and when on the first line, the last words on the second — on two, when the garage has nothing to add —
 * and the garage's own line under them: the customer's car with its job's status, a supplier's makes. One height whatever it says.
 */
const ChatRow = memo(function ChatRow({ c, who, role, byAi, note, top, when, active, desk, onOpen, onPicture, picking, picked, marked, draft, onMenu, onArchive }: ChatRowProps) {
  const { t } = useTranslation();
  const title = c.self ? t('wa.self') : chatTitle(c, who);
  // v0.99 (audit W5, W6): a swipe to the right as in WhatsApp — «Непрочитано» (this device's mark until the chat is opened)
  // or «Прочитано» (the mark off). v1.83: to the left — into the archive.
  const unreadNow = c.unread > 0 || !!marked;
  const mark = useRef<HTMLSpanElement>(null);
  const press = useLongPress(() => onMenu(c, { x: 0, y: 0 }, mark.current?.closest<HTMLElement>('.list-row') ?? undefined));
  const size = desk ? 48 : 52;
  return (
    <ListRow
      leading={picking || c.unread > 0 ? undefined : { label: marked ? t('wa.markRead') : t('wa.markUnread'), icon: IconMessageCircle, color: 'cobalt', onCommit: () => setUnreadMark(c.id, !marked) }}
      trailing={picking || desk || !onArchive ? undefined : { label: t(c.archived ? 'wa.menu.unarchive' : 'wa.menu.archive'), icon: IconArchive, color: 'gray', onCommit: () => onArchive(c) }}
      selected={active || picked}
      // The chat in a tab of its own (v0.89, the PC's right click, the wheel, Ctrl+click) — not while picking chats.
      data-route={picking ? undefined : chatPath(c.id)}
      onClick={() => !press.consumeClick() && onOpen(c)}
      handlers={
        picking
          ? undefined
          : desk
            ? {
                onContextMenu: (e) => {
                  e.preventDefault();
                  onMenu(c, { x: e.clientX, y: e.clientY });
                },
              }
            : press.handlers
      }
      left={
        <span className="wa-row-left">
          {picking && (
            <span className="wa-pick" aria-hidden>
              {picked ? <IconCircleCheckFilled size={24} color="var(--mantine-color-cobalt-6)" /> : <IconCircle size={24} stroke={1.6} color="var(--app-label-3)" />}
            </span>
          )}
          {onPicture && !picking ? (
            <button
              type="button"
              className="wa-avatar-btn"
              aria-label={t('wa.picture')}
              onClick={(e) => {
                e.stopPropagation();
                onPicture(c, title);
              }}
              data-wa-pic={c.id}
            >
              <WaAvatar id={c.id} name={title} group={c.group} size={size} />
            </button>
          ) : (
            <WaAvatar id={c.id} name={title} group={c.group} size={size} />
          )}
        </span>
      }
      titleClamp={1}
      title={
        <span className="wa-row-title" ref={mark} data-wa-chat={c.id} data-wa-picked={picked || undefined}>
          <span className="wa-row-name">{title}</span>
          {role && <WhoTag kind={role} />}
          {/* The status said by the AI (v0.86) — a status set by hand takes its place. */}
          {byAi && <AiMark size={13} label={t('ai.chatByAi')} />}
        </span>
      }
      subtitle={
        <span className="wa-row-body" data-note={note ? true : undefined}>
          {/* v1.57.1 (the WhatsApp audit С6): typed and not sent — said instead of the last message, as WhatsApp Web does. */}
          {draft ? (
            <span className="wa-last" data-wa-draft>
              <span className="wa-last-words">
                <b className="wa-row-draft">{t('wa.draft')}</b> {draft}
              </span>
            </span>
          ) : (
            c.last && <LastLine last={c.last} group={c.group} />
          )}
          {note && (
            <span className="wa-row-note tnum" data-ai={note.ai || undefined} data-wa-note={note.color ? 'car' : 'makes'}>
              {note.color && <i aria-hidden style={{ '--c': `var(--mantine-color-${note.color}-6)` } as React.CSSProperties} />}
              <span>{note.words}</span>
              {note.late && <em>{note.late}</em>}
              {!!note.more && <small>+{note.more}</small>}
            </span>
          )}
        </span>
      }
      right={
        <span className="wa-row-side">
          <span className="wa-row-when tnum" data-unread={unreadNow || undefined}>
            {when}
          </span>
          <span className="wa-row-marks">
            {c.muted && <IconVolumeOff size={15} stroke={2} aria-hidden />}
            {/* v0.91.6: a main supplier — pinned on top by the app (whatever WhatsApp says). */}
            {top ? <IconPinFilled size={15} className="wa-row-top" aria-label={t('wa.top.label')} data-wa-top /> : c.pinned && <IconPin size={15} stroke={2} aria-hidden />}
            {/* v1.107: we are named in what is not read — WhatsApp's own «@» by the count (in a muted chat too). */}
            {c.at && c.unread > 0 && (
              <span className="wa-badge" aria-label={t('wa.atMe')} data-wa-at-me>
                @
              </span>
            )}
            {c.unread > 0 ? (
              <span className="wa-badge" data-muted={c.muted || undefined}>
                {c.unread > 99 ? '99+' : c.unread}
              </span>
            ) : (
              marked && <span className="wa-badge wa-badge-dot" aria-label={t('wa.markUnread')} data-wa-marked />
            )}
          </span>
        </span>
      }
    />
  );
});

/** The statuses a chat can be given by hand, each with its symbol (v0.81). */
const TAG_ICON: Record<WaTag, Icon> = { customer: IconUser, supplier: IconTruck, service: IconTool, work: IconBriefcase };

/**
 * The statuses for the chats picked (v0.81, the user's brief: «отметить несколько чатов и одним действием присвоить им общий
 * статус»): one tap — all of them, over the base's own (v0.91.7); «Не относится к гаражу» (v0.91.2) takes the hand-given one off
 * and the AI's too, for good — the base's own too (v0.91.7: the chat shows none; the person stays in the base).
 */
function TagSheet({ opened, onClose, n, onTag }: { opened: boolean; onClose: () => void; n: number; onTag: (tag: WaTag | null) => void }) {
  const { t } = useTranslation();
  return (
    <Modal opened={opened} onClose={onClose} title={t('wa.tags.title', { n })} classNames={{ content: 'sheet-grouped' }}>
      <List>
        {WA_TAGS.map((tag) => {
          const I = TAG_ICON[tag];
          return (
            <ListRow key={tag} left={<I size={20} stroke={1.9} color="var(--mantine-color-cobalt-6)" aria-hidden />} title={t(`wa.who.${tag}`)} onClick={() => onTag(tag)} chevron />
          );
        })}
        {/* «Личный» (02/12/2026): nothing to the garage — the chat goes to «Личные» (was «Не относится к гаражу»). */}
        <ListRow left={<IconHome size={20} stroke={1.9} color="var(--mantine-color-dimmed)" aria-hidden />} title={<Text span inherit c="dimmed">{t('wa.tags.none')}</Text>} onClick={() => onTag(null)} data-wa-tag-none />
      </List>
    </Modal>
  );
}

/**
 * Makes for the chats picked (v0.91, the owner: «выбрать несколько чатов, например поставщики Тойота, и присвоить им марку
 * Тойота, чтобы при поиске деталей первыми отображались»): the makes they all have are on; one only some of them have is
 * marked so (it stays as it is unless tapped); a tap — on or off; «Сохранить» — to each (services/chatStudy.ts).
 */
function MakeSheet({ opened, onClose, onDone, chats }: { opened: boolean; onClose: () => void; onDone: () => void; chats: WaChat[] }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const had = useCalmQuery([...PEOPLE_TABLES, 'chatFacts'], async () => (opened ? chatsMakes(chats) : undefined), [opened, chats.map((c) => c.id).join()], 500);
  const [on, setOn] = useState<Set<string> | null>(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!opened) return;
    setOn(null);
    setQuery('');
  }, [opened]);
  const chosen = on ?? new Set(had?.common ?? []);
  const some = new Set((had?.all ?? []).filter((m) => !(had?.common ?? []).includes(m)));
  const q = query.trim().toLowerCase();
  const list = q ? CAR_MAKES.filter((m) => m.toLowerCase().includes(q)) : [...new Set([...(had?.all ?? []), ...POPULAR_MAKES, ...CAR_MAKES])];
  const toggle = (m: string) => {
    haptic('selection');
    setOn(() => {
      const n = new Set(chosen);
      if (n.has(m)) n.delete(m);
      else n.add(m);
      return n;
    });
  };
  const save = () =>
    void run(async () => {
      const n = await setChatMakes(chats, [...chosen], had?.common ?? []);
      haptic('success');
      notifications.show({ color: 'green', message: t('wa.makes.done', { count: n }) });
      onDone();
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('wa.makes.title', { n: chats.filter((c) => !c.group).length })} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md">
        <SearchField value={query} onChange={setQuery} placeholder={t('wa.makes.search')} />
        <div className="chip-row wrap" data-wa-make-list>
          {list.map((m) => (
            <button key={m} type="button" className="chip" data-active={chosen.has(m) ? 'true' : undefined} data-some={!chosen.has(m) && some.has(m) ? true : undefined} aria-pressed={chosen.has(m)} onClick={() => toggle(m)} data-wa-make={m}>
              {m}
            </button>
          ))}
        </div>
        <div className="sheet-footer">
          <Button fullWidth size="lg" loading={busy} disabled={!had} onClick={save} data-wa-make-save>
            {t('common.save')}
          </Button>
        </div>
      </Stack>
    </Modal>
  );
}

/** What a chat taught the garage (v0.91), on its card: the stars its answers earned, how it answers, its makes. */
function ChatKnowBlock({ id, phone, name }: { id: string; phone: string; name: string }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const k = useCalmQuery([...PEOPLE_TABLES, 'chatFacts'], () => chatKnow(id, phone), [id, phone], 1000);
  const top = useCalmQuery(TOP_TABLES, loadTop, []) ?? NO_TOP;
  const isTop = top.chats.has(id);
  if (!k && !isTop) return null;
  const s = k?.seen;
  const counts = !!s && s.turns + s.open > 0;
  const pin = () =>
    void run(async () => {
      await setChatPin([{ id, phone, name }], isTop ? 'off' : 'on');
      haptic('success');
      notifications.show({ color: 'green', message: t(isTop ? 'wa.top.unpinned' : 'wa.top.pinned', { count: 1 }) });
    });
  return (
    <div className="wa-know" data-wa-know>
      {/* v0.91.6: one of the garage's main suppliers — on top of WhatsApp and of every list. */}
      {isTop && (
        <span className="wa-top-badge" data-wa-top-badge>
          <IconPinFilled size={13} aria-hidden />
          {t('wa.top.label')}
        </span>
      )}
      {k?.rating && (
        <span className="stars-pill tnum" data-auto aria-label={`★ ${k.rating.stars}`}>
          <IconStarFilled size={12} aria-hidden />
          {k.rating.stars}
        </span>
      )}
      {counts && s && (
        <span className="wa-know-line">
          {[
            t('wa.know.asked', { count: s.turns + s.open }),
            t('wa.know.answered', { n: s.answered }),
            s.priced ? t('wa.know.priced', { n: s.priced }) : '',
            s.na ? t('wa.know.na', { n: s.na }) : '',
            s.replyMin !== undefined ? t('wa.know.reply', { time: replyTime(t, s.replyMin) }) : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      )}
      {!!k?.makes.length && (
        <span className="wa-know-makes">
          {k.makes.map((m) => (
            <span key={m.make} className="wa-know-make" data-by={m.by}>
              {m.make}
              {m.by === 'seen' && m.n ? <span className="tnum"> · {m.n}</span> : null}
              {m.by === 'ai' && <AiMark size={11} label={t('wa.know.byAi')} />}
            </span>
          ))}
        </span>
      )}
      {/* What it is by its whole history (v0.91.6): makes, parts, original / copy / used, since when. */}
      {s && <SupplierProfile seen={s} />}
      <Button size="compact-md" variant={isTop ? 'subtle' : 'light'} leftSection={isTop ? <IconPinnedOff size={16} /> : <IconPinFilled size={16} />} onClick={pin} data-wa-pin-one>
        {t(isTop ? 'wa.top.unpin' : 'wa.top.pin')}
      </Button>
    </div>
  );
}

/**
 * The list as it was left (v0.84, the brief: «при возврате из чата сохраняй поиск, фильтр и позицию в списке в рамках
 * текущей сессии… при следующем запуске снова включай рабочий фильтр»): the tab, the search, «Только гараж», how far it was
 * scrolled and how many rows were drawn — kept while the app is open; «Только гараж» is on again at each start.
 */
// design/calm (the owner's series 5–6): two folders, «Клиенты» first. v1.60.1 (feedback #44): «Клиенты · Поставщики · Личные · Работа» on
// a PC; v1.83 — the same four on the phone (it had «Гараж · Личные», a row of the own chats and the folders — three rows over the chats).
/** What the search's known words are read from (v1.93). */
const SEARCH_WORDS_TABLES = ['customers', 'vehicles', 'suppliers'];
const view = { folder: undefined as DeskFolder | undefined, archive: false, query: '', scroll: 0, shown: 0 };

function ChatList({ s, people, active, onOpen, onNew, top: above }: { s: WaStore; people: Map<string, Who>; active?: string; onOpen: (c: WaChat) => void; onNew?: () => void; /** Over the chats: the connection coming back. */ top?: React.ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const when = useWhen();
  const desk = useDesk();
  // A contact's picture on the whole screen (v0.91.7): its picture tapped in the list — on a phone, as WhatsApp does.
  const [openPicture, pictureView] = useWaPictureView();
  const screen = useScreen();
  const { run } = useAction();
  const lang = useLang();
  const [query, setQueryState] = useState(view.query);
  const setQuery = (v: string) => setQueryState((view.query = v));
  const [archive, setArchiveState] = useState(view.archive);
  const setArchive = (v: boolean) => setArchiveState((view.archive = v));
  // v1.108 (note №111): the tabs in the order they were put on this device; the chats open on the first of them.
  const folders = useWaFolders();
  const [folder, setFolderState] = useState<DeskFolder>(view.folder ?? folders[0]);
  // Who the chats are, what their requests came to (studied by services/chatStudy.ts as the app runs, v0.91), the garage's
  // main suppliers (v0.91.6) — one read, kept calm (v0.91.7: three reads on each chat studied made the list stutter).
  const index = useCalmQuery(CHAT_INDEX_TABLES, loadChatIndex, []);
  const roles = index?.roles ?? NO_ROLES;
  const makes = index?.makes;
  const top = index?.top ?? NO_TOP;
  const study = useSyncExternalStore(onStudyProgress, studyProgress);
  const marks = useUnreadMarks();
  // The customers' cars on the board now (v1.83): a moment after the list itself — the chats never wait for it.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), 300);
    return () => window.clearTimeout(timer);
  }, []);
  const cars = useCalmQuery(CHAT_CARS_TABLES, async () => (settled ? loadChatCars() : undefined), [settled]);
  // A folder's chats; a search — every chat, the garage's first (audit W7: a name that is there is found); the archive.
  const searching = !!query.trim();
  // v1.93: what the garage knows of each chat's person (company, cars, plates, VIN) — read once a search begins.
  const extra = useCalmQuery(SEARCH_WORDS_TABLES, async () => (searching ? loadSearchWords() : undefined), [searching]);
  const rows = useMemo(() => {
    const opts = { people, roles, top: top.chats, marked: marks, extra };
    if (searching) return [...filterChats(s.chats, { tab: 'all', query, ...opts, side: 'garage' }), ...filterChats(s.chats, { tab: 'all', query, ...opts, side: 'personal' })];
    if (archive) return orderChats(s.chats.filter((c) => c.archived));
    return folder === 'personal' ? personalChats(s.chats, people, roles) : folderChats(s.chats, { folder, ...opts });
  }, [s.chats, query, searching, people, roles, top, marks, archive, folder, extra]);
  // v1.93: the garage's people whose number has no chat yet — found by name, number, company, car; a tap — a new chat with them.
  const contacts = useMemo(() => {
    if (!searching) return [];
    const have = new Set(s.chats.map((c) => c.phone).filter(Boolean));
    const out: { phone: string; who: Who }[] = [];
    for (const [phone, who] of people) {
      if (have.has(phone)) continue;
      if (chatFound(query, { id: `${phone}@c.us`, name: '', phone, group: false }, who, extra)) out.push({ phone, who });
      if (out.length >= 8) break;
    }
    return out;
  }, [searching, s.chats, people, query, extra]);
  const [archivedN, archivedNew] = useMemo(() => {
    const list = s.chats.filter((c) => c.archived);
    return [list.length, list.filter((c) => c.unread > 0 && !c.muted).length];
  }, [s.chats]);
  // What is typed and not sent in each chat (С6) — read again as another chat is opened (not at each letter typed).
  const drafts = useMemo(() => ({ ...waDrafts() }), [active, s.chats]);
  // The messages' words (С4): asked of WhatsApp a moment after the typing stops.
  const [found, setFound] = useState<{ q: string; list: WaMessage[] } | null>(null);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setFound(null);
      return undefined;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      void searchWaMessages(q)
        .then((list) => live && setFound({ q, list }))
        .catch(() => live && setFound({ q, list: [] }));
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query]);
  const foundNow = found && found.q === query.trim() ? found.list : [];
  const chatById = useMemo(() => new Map(s.chats.map((c) => [c.id, c])), [s.chats]);
  const counts = useMemo(() => ({ ...folderCounts(s.chats, people, roles), personal: sideCounts(s.chats, people, roles).personal }), [s.chats, people, roles]);
  const { limit, more } = useMoreRows(rows.length, `${folder}|${query}|${archive}`, undefined, view.shown);
  // A PC (v1.57): the keys go through the chats as the list shows them (Alt+↑ ↓), the search is theirs (Ctrl+Alt+/).
  const headRef = useRef<HTMLDivElement>(null);
  // (Each half of a split window its own list — v1.70.1.)
  const pane = useDeskPane()?.id ?? 'main';
  useEffect(() => {
    if (!desk) return;
    keepDeskList(pane, {
      ids: rows.map((c) => c.id),
      search: headRef.current?.querySelector<HTMLInputElement>('.search-field input') ?? null,
      setQuery: (v: string) => setQueryState((view.query = v)),
    });
  });
  useEffect(() => () => dropDeskList(pane), [pane]);
  view.shown = Math.min(limit, rows.length);
  // A phone (v0.84): the list on the screen's plain colour, as WhatsApp's (no group card, no glow).
  useLayoutEffect(() => {
    const el = desk ? null : screen?.scroller.current?.closest<HTMLElement>('.screen');
    if (!el) return undefined;
    el.setAttribute('data-wa-list', '');
    return () => el.removeAttribute('data-wa-list');
  }, [desk, screen]);
  // Back where it was: the list's own scroll (a phone) — kept as it scrolls, put back when the list is drawn again.
  const restored = useRef(false);
  useLayoutEffect(() => {
    const el = desk ? null : screen?.scroller.current;
    if (!el || restored.current || !rows.length) return;
    restored.current = true;
    if (view.scroll > 0) el.scrollTop = view.scroll;
  }, [desk, screen, rows.length]);
  useEffect(() => {
    const el = desk ? null : screen?.scroller.current;
    if (!el) return undefined;
    const on = () => {
      if (screen?.front()) view.scroll = el.scrollTop;
    };
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, [desk, screen]);
  // «Выбрать» (v0.81): several picked, one status to all of them.
  const alertsNow = useWaAlerts();
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [tagging, setTagging] = useState(false);
  const [making, setMaking] = useState(false);
  const pickedChats = useMemo(() => s.chats.filter((c) => picked.has(c.id)), [s.chats, picked]);
  const allTop = pickedChats.length > 0 && pickedChats.filter((c) => !c.group).every((c) => top.chats.has(c.id));
  const endPick = () => {
    setPicking(false);
    setPicked(new Set());
  };
  const tap = useCallback(
    (c: WaChat) => {
      if (!picking) return onOpen(c);
      haptic('selection');
      setPicked((p) => {
        const n = new Set(p);
        if (n.has(c.id)) n.delete(c.id);
        else n.add(c.id);
        return n;
      });
    },
    [picking, onOpen],
  );
  const pinPicked = () =>
    void run(async () => {
      const n = await setChatPin(
        pickedChats.filter((c) => !c.group),
        allTop ? 'off' : 'on',
      );
      haptic('success');
      endPick();
      notifications.show({ color: 'green', message: t(allTop ? 'wa.top.unpinned' : 'wa.top.pinned', { count: n }) });
    });
  const tag = (to: WaTag | null) =>
    void run(async () => {
      const n = picked.size;
      await tagChats([...picked], to);
      haptic('success');
      setTagging(false);
      endPick();
      notifications.show({ color: 'green', message: to ? t('wa.tags.updated', { count: n }) : t('wa.tags.cleared', { n }) });
    });
  // The garage's line of a row (v1.83): the customer's car and its job's status, a supplier's makes (its card's first, else what its chat
  // taught) — the same object while it says the same, so a row (memo) is not drawn again each time something is read.
  const kept = useRef(new Map<string, RowNote>());
  const rowNote = (c: WaChat, who: Who | undefined): RowNote | undefined => {
    let now: RowNote | undefined;
    const car = c.group ? cars?.byChat.get(c.id) : who?.kind === 'customer' ? cars?.byCustomer.get(who.id) : undefined;
    if (car) {
      const said = car.status.hold ? t(`status.hold.${car.status.hold.reason}`) : t(`status.kind.${car.status.kind}`);
      now = { words: `${car.name} · ${said}`, color: metaOf(car.status).color, late: car.status.late ? statusTime(car.status, lang, t) : undefined, more: car.more };
    } else if (!c.group && makes) {
      const role = chatRole(c, people, roles);
      const list = role === 'supplier' || role === 'service' ? (makes.byPhone.get(c.phone) ?? makes.byChat.get(c.id)) : undefined;
      if (list?.length) now = { words: `${list.slice(0, 4).map((m) => m.make).join(' · ')}${list.length > 4 ? ` · +${list.length - 4}` : ''}`, ai: list.every((m) => m.by === 'ai') };
    }
    if (!now) return undefined;
    const was = kept.current.get(c.id);
    if (was && was.words === now.words && was.color === now.color && was.late === now.late && was.ai === now.ai && was.more === now.more) return was;
    kept.current.set(c.id, now);
    return now;
  };
  const failed = !!s.chatsFailed && !s.chatsLoading;
  const pickFolder = (k: DeskFolder) => {
    if (k !== folder || archive) haptic('selection');
    setArchive(false);
    setFolderState((view.folder = k));
    // Another folder — from its first chat (a phone's list keeps how far it was scrolled); the same one tapped — back to the top.
    if (!desk) screen?.scroller.current?.scrollTo({ top: 0, behavior: k === folder ? 'smooth' : 'auto' });
  };
  const openArchive = (on: boolean) => {
    setArchive(on);
    if (!desk) screen?.scroller.current?.scrollTo({ top: 0 });
  };
  const study$ = study.running && study.total > 0;
  // The phone's head (v1.83): the bar — the screen's name, «＋», «Ещё» (v1.108; until then «⋯»: the archive is a row over the chats now,
  // picking — in a chat's own menu, the setup — in «Настройки»), the search, one row of the four folders that stays under the bar while the
  // chats scroll (held, a folder is moved).
  const head = (
    <>
      {picking ? (
        <PageHeader
          title={<span data-wa-picked-n>{t('wa.pickedN', { n: picked.size })}</span>}
          right={
            <Button variant="subtle" size="compact-md" onClick={endPick} data-wa-pick>
              {t('common.cancel')}
            </Button>
          }
        />
      ) : archive ? (
        <PageHeader
          title={t('wa.archive')}
          corner={
            <ActionIcon variant="default" size={40} radius="xl" aria-label={t('common.back')} onClick={() => openArchive(false)} data-wa-archive="back">
              <IconChevronLeft size={24} stroke={2} />
            </ActionIcon>
          }
        />
      ) : (
        <PageHeader
          title="WhatsApp"
          back={waTab() ? undefined : '/settings'}
          corner={<ZamCorner />}
          right={
            <Group gap="xs" wrap="nowrap">
              {onNew && (
                <ActionIcon variant="default" size={40} radius="xl" aria-label={t('wa.newChat')} onClick={onNew} data-wa-new-btn>
                  <IconPlus size={22} stroke={2} />
                </ActionIcon>
              )}
              <MoreButton />
            </Group>
          }
        />
      )}
      {above}
      {!archive && (
        <>
          <div className="wa-search" data-zam-under>
            <SearchField value={query} onChange={setQuery} placeholder={t('wa.search')} />
          </div>
          {/* The AI going through the chats (v0.91): how far — once at the start, then a chat at a time, unseen. */}
          {study$ && (
            <div className="wa-study" role="status" data-wa-study>
              <AiMark size={14} />
              <span>{t(study.kind === 'phone' ? 'wa.study.phone' : 'wa.study.going', { done: study.done, total: study.total })}</span>
            </div>
          )}
          {/* A search goes through every chat, so the folders step aside for it. */}
          {!searching && (
            <div className="wa-tabs" data-wa-tabs={folder} data-zam-under>
              <ScrollTabs segmented mb="0" value={folder} onChange={(v) => pickFolder(v as DeskFolder)} onReorder={setWaFolders} items={folders.map((k) => ({ value: k, label: t(`wa.tab.${k}`), count: counts[k] || undefined }))} />
            </div>
          )}
        </>
      )}
    </>
  );
  // A PC (v1.57, WhatsApp audit Р2, Р5, С2, С7 — «как ватсап веб»): one bar as the chat's own — the title, the AI's count in a
  // place of its own (the list never jumps), «＋» and «⋮»; the search; one row of chips. v1.60.1 (feedback #44, the owner:
  // «оставить вкладки клиент, поставщик и личные, работа. Во вкладку «Работа» перенести все чаты со статусом «Работа»»): four
  // tabs — «Клиенты · Поставщики · Личные · Работа»; the own chats are the «Работа» tab's, no chips of them, no «Непрочитанные».
  // The chat's own menu (С3): WhatsApp Web's — pin, mute, unread, archive; the garage's status; then where to open it.
  const [rowMenu, setRowMenu] = useState<{ id: string; at: { x: number; y: number }; el?: HTMLElement } | null>(null);
  const [tagOne, setTagOne] = useState<string | null>(null);
  const openRowMenu = useCallback((c: WaChat, at: { x: number; y: number }, el?: HTMLElement) => setRowMenu({ id: c.id, at, el }), []);
  const menuChat = rowMenu ? chatById.get(rowMenu.id) : undefined;
  const menuTitle = menuChat ? (menuChat.self ? t('wa.self') : chatTitle(menuChat, whoOf(menuChat, people))) : undefined;
  const beside = useOpenBeside();
  const op = (c: WaChat, what: WaChatOp) =>
    void run(async () => {
      const r = await chatOp(c.id, what);
      if (!r.ok) notifications.show({ color: 'orange', message: t(r.why === 'pins' ? 'wa.menu.pins' : 'wa.menu.failed') });
    });
  // A swipe to the left (v1.83, as WhatsApp's own): into the archive or out of it — with «Отменить».
  const archiveOne = useCallback(
    (c: WaChat) =>
      void run(async () => {
        const r = await chatOp(c.id, c.archived ? 'unarchive' : 'archive');
        if (!r.ok) notifications.show({ color: 'orange', message: t('wa.menu.failed') });
        else undoToast(t(c.archived ? 'wa.menu.unarchived' : 'wa.menu.archived'), t('common.undo'), () => void chatOp(c.id, c.archived ? 'archive' : 'unarchive'));
      }),
    [run, t],
  );
  const menuItems = (c: WaChat): DeskMenuItem[] => {
    const marked = marks.has(c.id);
    return [
      { key: 'pin', label: t(c.pinned ? 'wa.menu.unpin' : 'wa.menu.pin'), icon: c.pinned ? IconPinnedOff : IconPin, onClick: () => op(c, c.pinned ? 'unpin' : 'pin') },
      { key: 'mute', label: t(c.muted ? 'wa.menu.unmute' : 'wa.menu.mute'), icon: c.muted ? IconVolume : IconVolumeOff, onClick: () => op(c, c.muted ? 'unmute' : 'mute') },
      ...(c.unread > 0 ? [] : [{ key: 'unread', label: t(marked ? 'wa.markRead' : 'wa.markUnread'), icon: IconMessageCircle, onClick: () => setUnreadMark(c.id, !marked) }]),
      { key: 'archive', label: t(c.archived ? 'wa.menu.unarchive' : 'wa.menu.archive'), icon: IconArchive, onClick: () => op(c, c.archived ? 'unarchive' : 'archive') },
      ...(c.group ? [] : [{ key: 'status', label: t('wa.tags.one'), icon: IconTag, onClick: () => setTagOne(c.id) }]),
      ...(desk
        ? [
            { key: 'tab', label: t('desk.openInTab'), icon: IconExternalLink, onClick: () => openTab(chatPath(c.id)), divided: true },
            { key: 'beside', label: t('desk.openBeside'), icon: IconLayoutColumns, onClick: () => beside(chatPath(c.id)) },
          ]
        : [{ key: 'pick', label: t('wa.tags.pick'), icon: IconListCheck, onClick: () => (setPicking(true), setPicked(new Set([c.id]))) }]),
    ];
  };
  const tagChat = (to: WaTag | null) =>
    void run(async () => {
      if (!tagOne) return;
      await tagChats([tagOne], to);
      setTagOne(null);
      notifications.show({ color: 'green', message: to ? t('wa.tags.updated', { count: 1 }) : t('wa.tags.cleared', { n: 1 }) });
    });
  // (a PC pulls a chip aside with the mouse — the same order as the phone's tabs keep)
  const chips = useRef<HTMLDivElement>(null);
  useTabMove(chips, folders.join('|'), desk && !searching ? setWaFolders : undefined);
  const deskHead = (
    <>
      <div className="wa-list-bar">
        {picking ? (
          <>
            <span className="wa-list-title" data-wa-picked-n>
              {t('wa.pickedN', { n: picked.size })}
            </span>
            <Button variant="subtle" size="compact-md" ml="auto" onClick={endPick} data-wa-pick>
              {t('common.cancel')}
            </Button>
          </>
        ) : (
          <>
            <span className="wa-list-title">WhatsApp</span>
            {study.running && study.total > 0 && (
              <span className="wa-list-study tnum" role="status" data-tip={t(study.kind === 'phone' ? 'wa.study.phone' : 'wa.study.going', { done: study.done, total: study.total })} data-wa-study>
                <AiMark size={14} />
                {study.done}/{study.total}
              </span>
            )}
            <span className="wa-list-tools-end">
              {onNew && (
                <ActionIcon variant="subtle" color="gray" size={36} radius="xl" aria-label={t('wa.newChat')} data-tip={`${t('wa.newChat')} · Ctrl+Alt+N`} onClick={onNew} data-wa-new-btn>
                  <IconPlus size={21} stroke={2} />
                </ActionIcon>
              )}
              <Menu position="bottom-end" width={220} shadow="md">
                <Menu.Target>
                  <ActionIcon variant="subtle" color="gray" size={36} radius="xl" aria-label={t('nav.more')} data-wa-list-menu>
                    <IconDotsVertical size={20} stroke={2} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconListCheck size={18} />} onClick={() => setPicking(true)} data-wa-pick>
                    {t('wa.tags.pick')}
                  </Menu.Item>
                  <Menu.Item leftSection={<IconSettings size={18} />} data-route={'/whatsapp/setup'} onClick={() => navigate('/whatsapp/setup')} data-wa-setup-btn>
                    {t('wa.setup')}
                  </Menu.Item>
                  {/* М2 (v1.58.2): on this computer — a sound, a Windows notification of customers and suppliers while the window is away. */}
                  <Menu.Divider />
                  <Menu.Item leftSection={alertsNow.sound ? <IconVolume size={18} /> : <IconVolumeOff size={18} />} onClick={() => setWaAlerts({ sound: !alertsNow.sound })} data-wa-alert-sound>
                    {alertsNow.sound ? t('wa.alerts.soundOff') : t('wa.alerts.soundOn')}
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<IconBell size={18} />}
                    onClick={() => {
                      if (alertsNow.notice) setWaAlerts({ notice: false });
                      else void allowWaNotices().then((ok) => !ok && notifications.show({ color: 'orange', message: t('wa.alerts.denied') }));
                    }}
                    data-wa-alert-notice
                  >
                    {alertsNow.notice ? t('wa.alerts.noticeOff') : t('wa.alerts.noticeOn')}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </span>
          </>
        )}
      </div>
      <div className="wa-list-search">
        <SearchField value={query} onChange={setQuery} placeholder={t('wa.search')} />
      </div>
      {!searching && (
        <div className="wa-chips fade-row" ref={chips} data-own-swipe data-wa-chips>
          {folders.map((k) => (
            <button key={k} type="button" className="chip wa-chip" data-tab={k} data-active={!archive && folder === k ? 'true' : undefined} aria-pressed={!archive && folder === k} onClick={() => pickFolder(k)} data-wa-tab={k}>
              {t(`wa.tab.${k}`)}
              {counts[k] > 0 && <span className="wa-filter-n tnum">{counts[k]}</span>}
            </button>
          ))}
        </div>
      )}
    </>
  );
  return (
    <>
      {/* A PC (v0.87): the search and the chips stay over the chats as they scroll (the phone's own list as it was). */}
      {desk ? (
        <div className="wa-list-head" ref={headRef}>
          {deskHead}
          {above}
        </div>
      ) : (
        head
      )}
      {failed && s.chats.length > 0 && (
        <div className="wa-list-note" role="status" data-wa-list-note>
          <IconCloudOff size={16} stroke={2} aria-hidden />
          <span>{s.chatsAt || s.chatsKept ? t('wa.staleAt', { time: dubaiTime(new Date(s.chatsAt || s.chatsKept!).toISOString()) }) : t('wa.loadFailed')}</span>
          <Button variant="subtle" size="compact-sm" onClick={() => void loadChats(true)}>
            {t('wa.gate.retry')}
          </Button>
        </div>
      )}
      {/* WhatsApp's archive — a row on top while something is in it (a PC v1.57.1, a phone v1.108: note №110, «добавить архив»); in
          it — back (a phone has «‹» in its bar). How many chats wait there — in green, else how many there are. */}
      {!searching && !picking && (archive ? desk : archivedN > 0) && (
        <div className="wa-archive-row" data-wa-archive={archive ? 'back' : 'open'}>
          <List className="wa-chats">
            <ListRow
              left={<span className="wa-archive-icon">{archive ? <IconChevronLeft size={22} stroke={2} /> : <IconArchive size={20} stroke={1.9} />}</span>}
              title={t('wa.archive')}
              right={
                archive ? undefined : (
                  <span className="wa-row-when tnum" data-unread={archivedNew > 0 || undefined}>
                    {archivedNew || archivedN}
                  </span>
                )
              }
              onClick={() => openArchive(!archive)}
            />
          </List>
        </div>
      )}
      {rows.length === 0 && !foundNow.length && !contacts.length ? (
        s.chatsLoading && !s.chatsAt ? (
          <Group justify="center" py="xl">
            <Loader size="sm" />
          </Group>
        ) : failed && !s.chats.length ? (
          <EmptyState
            icon={IconCloudOff}
            title={t('wa.loadFailed')}
            action={
              <Button variant="light" onClick={() => void loadChats(true)} data-wa-reload>
                {t('wa.gate.retry')}
              </Button>
            }
          />
        ) : query ? (
          <EmptyState
            icon={IconSearch}
            title={t('wa.noFound')}
            action={
              <Button variant="subtle" onClick={() => setQuery('')} data-wa-clear>
                {t('wa.clearSearch')}
              </Button>
            }
          />
        ) : (
          <EmptyState icon={IconBrandWhatsapp} title={t(s.chats.length ? 'wa.emptyTab' : 'wa.empty')} />
        )
      ) : (
        <>
          <List className={searching ? 'wa-chats' : 'wa-chats wa-in-folder'}>
            {rows.slice(0, limit).map((c) => {
              const who = whoOf(c, people);
              return (
                <ChatRow
                  key={c.id}
                  c={c}
                  who={who}
                  role={chatRole(c, people, roles)}
                  byAi={!!aiRoleOf(c, people, roles)}
                  note={rowNote(c, who)}
                  top={top.chats.has(c.id)}
                  when={when(c.t)}
                  active={!picking && c.id === active}
                  desk={desk}
                  onOpen={tap}
                  onPicture={desk ? undefined : openPicture}
                  picking={picking}
                  picked={picked.has(c.id)}
                  marked={marks.has(c.id)}
                  draft={!picking && c.id !== active ? drafts[c.id] : undefined}
                  onMenu={openRowMenu}
                  onArchive={desk ? undefined : archiveOne}
                />
              );
            })}
            {more()}
          </List>
          {/* v1.93: the garage's people without a chat — a new chat with them. */}
          {searching && contacts.length > 0 && (
            <div className="wa-found" data-wa-found-people>
              <div className="wa-found-title">{t('wa.foundPeople')}</div>
              <List className="wa-chats">
                {contacts.map(({ phone, who }) => (
                  <ListRow
                    key={phone}
                    onClick={() => onOpen({ id: `${phone}@c.us`, name: who.name, phone, group: false } as WaChat)}
                    data-route={chatPath(`${phone}@c.us`)}
                    title={<span className="wa-row-name">{who.name || `+${phone}`}</span>}
                    subtitle={`${t(`wa.who.${who.kind}`)} · ${formatPhone(`+${phone}`)}`}
                  />
                ))}
              </List>
            </div>
          )}
          {/* The messages with the words (a PC v1.57.1, the WhatsApp audit С4; a phone v1.83), under the chats — a tap, their chat. */}
          {searching && foundNow.length > 0 && (
            <div className="wa-found" data-wa-found>
              <div className="wa-found-title">{t('wa.found')}</div>
              <List className="wa-chats">
                {foundNow.map((m) => {
                  const c = chatById.get(m.chat);
                  const group = m.chat.endsWith('@g.us');
                  const title = c ? (c.self ? t('wa.self') : chatTitle(c, whoOf(c, people))) : chatTitle({ name: '', phone: m.chat.endsWith('@c.us') ? m.chat.split('@')[0] : '', group }, undefined);
                  return (
                    <ListRow
                      key={m.id}
                      onClick={() => {
                        // v1.93: the chat opened at this message, lit (as a thing to do opens it — ui/waJump.ts); already open — gone to.
                        const at = { chat: m.chat, id: m.id, t: m.t };
                        if (active === m.chat) window.dispatchEvent(new CustomEvent('mg-wa-jump', { detail: at }));
                        else jumpWhenOpen(at);
                        onOpen(c ?? ({ id: m.chat } as WaChat));
                      }}
                      data-route={chatPath(m.chat)}
                      title={
                        <span className="wa-row-title" data-wa-found-chat={m.chat}>
                          <span className="wa-row-name">{title || 'WhatsApp'}</span>
                        </span>
                      }
                      subtitle={
                        <span className="wa-found-text">
                          {m.me ? `${t('wa.you')}: ` : ''}
                          <FoundWords text={m.text} q={query} />
                        </span>
                      }
                      right={<span className="wa-row-when tnum">{when(m.t)}</span>}
                    />
                  );
                })}
              </List>
            </div>
          )}
        </>
      )}
      {picking && (
        <StickyBar>
          <Group gap={6} wrap="nowrap" grow>
            <Button px={8} disabled={!picked.size} leftSection={<IconTag size={16} />} onClick={() => setTagging(true)} data-wa-tag-picked>
              {t('wa.tags.short')}
            </Button>
            {/* v0.91: makes to all of them («поставщики Тойота — марку Тойота»). */}
            <Button px={8} variant="light" disabled={!pickedChats.some((c) => !c.group)} leftSection={<IconCar size={16} />} onClick={() => setMaking(true)} data-wa-make-picked>
              {t('wa.makes.assign')}
            </Button>
            {/* v0.91.6: pinned on top by the app — main suppliers whatever their counts (or taken off). */}
            <Button px={8} variant="light" disabled={!pickedChats.some((c) => !c.group)} leftSection={allTop ? <IconPinnedOff size={16} /> : <IconPinFilled size={16} />} onClick={pinPicked} data-wa-pin-picked>
              {t(allTop ? 'wa.top.unpinShort' : 'wa.top.pinShort')}
            </Button>
          </Group>
        </StickyBar>
      )}
      <LazySheet opened={tagging}>{(o) => <TagSheet opened={o} onClose={() => setTagging(false)} n={picked.size} onTag={tag} />}</LazySheet>
      <LazySheet opened={!!tagOne}>{(o) => <TagSheet opened={o} onClose={() => setTagOne(null)} n={1} onTag={tagChat} />}</LazySheet>
      {/* The chat as it is now (not as it was at the right click): pinned, muted, archived meanwhile. */}
      {desk ? (
        <DeskMenu at={menuChat ? rowMenu!.at : null} items={menuChat ? menuItems(menuChat) : []} onClose={() => setRowMenu(null)} label={menuTitle} />
      ) : (
        // A phone (v1.108): the chat lifts where it stands, its menu under it — as a message's.
        menuChat && rowMenu?.el && <FocusMenu key={rowMenu.id} el={rowMenu.el} row="wa-chats wa-in-folder" items={menuItems(menuChat)} onClose={() => setRowMenu(null)} />
      )}
      <LazySheet opened={making}>
        {(o) => (
          <MakeSheet
            opened={o}
            chats={pickedChats}
            onClose={() => setMaking(false)}
            onDone={() => {
              setMaking(false);
              endPick();
            }}
          />
        )}
      </LazySheet>
      {pictureView}
    </>
  );
}

/* ---------- A new chat ---------- */

const KIND_ICON: Record<WhoKind, Icon> = { customer: IconUser, supplier: IconTruck, employee: IconUsers, driver: IconUser };

/** «＋»: anyone the garage knows by a number — a customer, a supplier, a mechanic, a driver — or a number typed. */
function NewChatSheet({ opened, onClose, people, onOpen }: { opened: boolean; onClose: () => void; people: Map<string, Who>; onOpen: (phone: string) => Promise<void> }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const { run, busy } = useAction({ exclusive: true });
  const q = query.trim().toLowerCase().replace(/ё/g, 'е');
  const digits = waDigits(query);
  const found = useMemo(() => {
    const qd = q.replace(/\D/g, '').replace(/^0+/, '');
    const out: { phone: string; who: Who }[] = [];
    for (const [phone, who] of people) {
      if (q && !who.name.toLowerCase().replace(/ё/g, 'е').includes(q) && !(qd.length >= 3 && phone.includes(qd))) continue;
      out.push({ phone, who });
      if (out.length >= 40) break;
    }
    return out.sort((a, b) => a.who.name.localeCompare(b.who.name));
  }, [people, q]);
  const open = (phone: string) => void run(() => onOpen(phone));
  return (
    <Modal opened={opened} onClose={onClose} title={t('wa.newChat')}>
      <Stack gap="sm" data-wa-new>
        <SearchField value={query} onChange={setQuery} placeholder={t('wa.search')} autoFocus />
        {digits && !people.has(digits) && (
          <Button variant="light" color="green" fullWidth size="md" loading={busy} leftSection={<IconMessagePlus size={20} />} onClick={() => open(digits)} data-wa-new-number>
            {t('wa.newNumber', { phone: formatPhone(`+${digits}`) })}
          </Button>
        )}
        <List>
          {found.map(({ phone, who }) => {
            const I = KIND_ICON[who.kind];
            return (
              <ListRow
                key={phone}
                onClick={() => open(phone)}
                left={
                  <span className="row-icon" style={{ background: 'var(--mantine-color-green-6)' }} aria-hidden>
                    <I size={19} stroke={2} />
                  </span>
                }
                title={who.name || formatPhone(`+${phone}`)}
                subtitle={`${t(`wa.who.${who.kind}`)} · ${formatPhone(`+${phone}`)}`}
              />
            );
          })}
        </List>
        {found.length === 0 && !digits && (
          <Text c="dimmed" ta="center" py="md">
            {t('wa.noFound')}
          </Text>
        )}
      </Stack>
    </Modal>
  );
}

/* ---------- A chat: whose it is ---------- */

/** The chat's card: the person, the number, and where they are in the garage — or a way to add them. */
function ChatInfoSheet({ c, who, title, opened, onClose, customerId, onJump, onDoc }: { c: Pick<WaChat, 'id' | 'phone' | 'group' | 'name'>; who?: Who; title: string; opened: boolean; onClose: () => void; customerId?: string; onJump: (m: WaMessage) => void; onDoc: (m: WaMessage) => void }) {
  const { t } = useTranslation();
  // v1.83: as a PC's panel — what they owe, their cars here, the chat's photos, documents, links, and its own search.
  const [searching, setSearching] = useState(false);
  const [film, setFilm] = useState<{ el: HTMLVideoElement; m: WaMessage } | null>(null);
  const close = () => {
    setSearching(false);
    onClose();
  };
  return (
    <>
      <Modal opened={opened} onClose={close} title={searching ? t('wa.pane.search') : title}>
        {searching ? (
          <ChatSearch
            chatId={c.id}
            onJump={(m) => {
              close();
              onJump(m);
            }}
          />
        ) : (
          <ChatInfoBody
            c={c}
            who={who}
            title={title}
            onDone={close}
            onSearch={() => setSearching(true)}
            more={
              <>
                {customerId && (
                  <section className="wa-side-part" data-wa-side-line>
                    <CustomerLineOf customerId={customerId} debt />
                  </section>
                )}
                {customerId && <ChatJobsBlock customerId={customerId} onOpen={close} />}
                <ChatMediaBlock chatId={c.id} onDoc={onDoc} onVideo={(m) => { const src = waFileSrc(m.id); if (src) setFilm({ el: startVideo(src), m }); }} />
              </>
            }
          />
        )}
      </Modal>
      {film && <VideoPlayer video={film.el} title={film.m.text} onClose={() => setFilm(null)} />}
    </>
  );
}

/**
 * A chat's card: its picture, whose it is, what the garage knows of it, what can be done. On a phone — a sheet; on a PC — the
 * panel beside the chat (v1.58.1, the WhatsApp audit М1: «писать и смотреть на неё одновременно»), with `more` under it.
 */
function ChatInfoBody({ c, who, title, onDone, onSearch, more }: { c: Pick<WaChat, 'id' | 'phone' | 'group' | 'name'>; who?: Who; title: string; onDone: () => void; /** The chat's own search (a phone: the PC has it in the head). */ onSearch?: () => void; more?: React.ReactNode }) {
  const onClose = onDone;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { run } = useAction();
  const [openPicture, pictureView] = useWaPictureView();
  // What the chat is to the garage — the status given by hand first (v0.91.7), as the list says it.
  const role = useCalmQuery(
    ['chatFacts', 'settings', 'customers', 'suppliers', 'employees'],
    async () => {
      const [people, roles] = await Promise.all([loadPeople(), loadChatRoles()]);
      return chatRole(c, people, roles) ?? null;
    },
    [c.id, c.phone, c.group],
  );
  const [tagging, setTagging] = useState(false);
  const tagOne = (to: WaTag | null) =>
    void run(async () => {
      await tagChats([c.id], to);
      haptic('success');
      setTagging(false);
      notifications.show({ color: 'green', message: to ? t('wa.tags.updated', { count: 1 }) : t('wa.tags.cleared', { n: 1 }) });
    });
  const phone = c.phone ? `+${c.phone}` : '';
  // Someone the garage does not know yet: into its customers or its suppliers, the number and the name filled in.
  const [adding, setAdding] = useState<'customer' | 'supplier' | null>(null);
  // v1.100 (note #95: «при нажатии на эту кнопку нужно чтобы сразу открылся карточка поставщика. сейчас оно ведёт на общую базу
  // поставщиков, где нужно искать сначала»): «Поставщик» opens its own card here — not the list of all suppliers.
  const [card, setCard] = useState<Supplier | null>(null);
  const openSupplier = (id: string) =>
    void run(async () => {
      const s = await db.suppliers.get(id);
      if (s) setCard(s);
      else go('/parts?tab=suppliers');
    });
  const shownName = /^[+\d\s()-]+$/.test(c.name) ? '' : c.name;
  const go = (to: string) => {
    onClose();
    navigate(to);
  };
  // (a phone: four in a row, small — as «…» of a job, v1.108)
  const desk = useDesk();
  const tile = (key: string, icon: Icon, color: string, label: string, onClick: () => void) => (
    <button key={key} type="button" className={desk ? 'action-tile' : 'action-tile job-act'} onClick={onClick} data-wa-info={key}>
      <span className="tile-icon" style={{ '--c': `var(--mantine-color-${color}-6)` } as React.CSSProperties}>
        {(() => {
          const I = icon;
          return <I size={23} stroke={1.9} aria-hidden />;
        })()}
      </span>
      <span>{label}</span>
    </button>
  );
  return (
    <>
      <Stack gap="md" align="center">
        <button type="button" className="wa-avatar-btn" aria-label={t('wa.picture')} onClick={() => openPicture(c, title)} data-wa-card-pic>
          <WaAvatar id={c.id} name={title} group={c.group} size={84} />
        </button>
        <Stack gap={2} align="center">
          {role ? <WhoTag kind={role} /> : who && role === undefined && <WhoTag kind={who.kind} />}
          {phone && (
            <Text className="tnum selectable" c="dimmed">
              {formatPhone(phone)}
            </Text>
          )}
          {c.name && c.name !== title && (
            <Text size="sm" c="dimmed">
              {c.name}
            </Text>
          )}
        </Stack>
        {!c.group && <ChatKnowBlock id={c.id} phone={c.phone} name={c.name} />}
        <div className={desk ? 'action-tiles' : 'job-acts-card wa-card-acts'} style={{ alignSelf: 'stretch' }}>
          {who?.kind === 'customer' && tile('customer', IconUser, 'blue', t('wa.who.customer'), () => go(`/customers/${who.id}`))}
          {who?.kind === 'supplier' && tile('supplier', IconTruck, 'cyan', t('wa.who.supplier'), () => openSupplier(who.id))}
          {!who && phone && tile('addCustomer', IconUserPlus, 'blue', t('wa.addCustomer'), () => setAdding('customer'))}
          {!who && phone && tile('addSupplier', IconTruck, 'cyan', t('wa.addSupplier'), () => setAdding('supplier'))}
          {!c.group && tile('status', IconTag, 'indigo', t('wa.tags.one'), () => setTagging(true))}
          {onSearch && tile('search', IconSearch, 'gray', t('wa.pane.search'), onSearch)}
          {phone && tile('call', IconPhone, 'green', t('wa.call'), () => (window.location.href = `tel:${phone}`))}
          {phone &&
            tile('copy', IconCopy, 'gray', t('wa.copyNumber'), () => {
              void copyText(phone).then((ok) => ok && notifications.show({ color: 'green', message: t('common.copied') }));
              onClose();
            })}
          {phone && tile('app', IconExternalLink, 'teal', t('wa.openApp'), () => window.open(whatsappUrl(phone, ''), '_blank', 'noopener'))}
        </div>
      </Stack>
      {more}
      <CustomerModal opened={adding === 'customer'} onClose={() => setAdding(null)} initial={{ name: shownName, phone, whatsapp: phone }} onSaved={(saved) => go(`/customers/${saved.id}`)} onPick={(found) => go(`/customers/${found.id}`)} />
      <SheetFor value={card}>{(s, o) => <SupplierSheet opened={o} supplier={s} onClose={() => setCard(null)} onExisting={setCard} />}</SheetFor>
      <SupplierSheet opened={adding === 'supplier'} supplier={adding === 'supplier' ? ({ name: shownName, phone } as Partial<Supplier>) : null} onClose={() => setAdding(null)} onSaved={() => setAdding(null)} onExisting={() => setAdding(null)} />
      <LazySheet opened={tagging}>{(o) => <TagSheet opened={o} onClose={() => setTagging(false)} n={1} onTag={tagOne} />}</LazySheet>
      {pictureView}
    </>
  );
}

/**
 * П7: «печатает…» or «в сети» of the chat on the screen — asked while it is in front: a PC every 3 s (since v1.89 only while its
 * window has the focus), a phone every 6 s (v1.83).
 */
function usePresence(chatId: string | undefined, on: boolean, desk: boolean): WaPresence | null {
  const screen = useScreen();
  const [p, setP] = useState<{ chat: string; at: WaPresence } | null>(null);
  useEffect(() => {
    if (!on || !chatId) return undefined;
    let live = true;
    let timer = 0;
    const ask = () => {
      // (a PC's window behind another one is not looked at: not asked — v1.89, the server audit 17/12)
      if (document.visibilityState === 'visible' && (!desk || document.hasFocus()) && (!screen || screen.front()))
        void chatPresence(chatId)
          .then((at) => live && setP(at ? { chat: chatId, at } : null))
          .catch(() => live && setP(null));
      timer = window.setTimeout(ask, desk ? 3000 : 6000);
    };
    ask();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [chatId, on, desk, screen]);
  return p && p.chat === chatId ? p.at : null;
}

/** Who is in a group, as WhatsApp says it under its name: the garage's own names first (a person's first word is enough in a line). */
function useGroupFolk(chatId: string | undefined, ready: boolean, people: Map<string, Who>): string {
  const { t } = useTranslation();
  const [got, setGot] = useState<{ chat: string; folk: WaPerson[] } | null>(null);
  const group = !!chatId?.endsWith('@g.us');
  useEffect(() => {
    if (!group || !ready || !chatId) return undefined;
    let live = true;
    void groupPeople(chatId).then((folk) => live && setGot({ chat: chatId, folk }));
    return () => {
      live = false;
    };
  }, [chatId, group, ready]);
  return useMemo(() => {
    if (!group || !got || got.chat !== chatId || !got.folk.length) return '';
    const names = got.folk.map((p) => (people.get(p.id.split('@')[0])?.name || p.name).trim().split(/\s+/)[0]).filter(Boolean);
    return [t('wa.groupN', { count: got.folk.length }), names.join(', ')].filter(Boolean).join(' · ');
  }, [group, got, chatId, people, t]);
}
/** How many other chats have something unread — beside «‹», as on the phone's own WhatsApp (v1.83). */
function OthersUnread({ chatId }: { chatId: string }) {
  const n = useWaSel((s) => s.chats.reduce((sum, c) => sum + (c.id !== chatId && c.unread > 0 && !c.muted && !c.archived ? 1 : 0), 0));
  return n ? (
    <span className="wa-back-n tnum" aria-hidden data-wa-back-n>
      {n > 99 ? '99+' : n}
    </span>
  ) : null;
}

/** A chat's name and who it is, however it was opened: from the list, or by a number that has no chat yet. */
function useChatFace(s: WaStore, people: Map<string, Who>, chatId: string | undefined) {
  const { t } = useTranslation();
  return useMemo(() => {
    if (!chatId) return undefined;
    const row = s.chats.find((c) => c.id === chatId);
    const phone = row?.phone || (/^\d+@c\.us$/.test(chatId) ? chatId.split('@')[0] : '');
    const c = row ?? { id: chatId, name: '', phone, group: chatId.endsWith('@g.us') };
    const who = whoOf({ phone, group: c.group }, people);
    return { c, who, title: row?.self ? t('wa.self') : chatTitle({ name: c.name, phone, group: c.group }, who) || 'WhatsApp' };
  }, [s.chats, people, chatId, t]);
}

/* ---------- The screens ---------- */

function HeaderButtons({ onNew, ready }: { onNew: () => void; ready: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Group gap="xs" wrap="nowrap">
      {ready && (
        <ActionIcon variant="default" size={40} radius="xl" aria-label={t('wa.newChat')} onClick={onNew} data-wa-new-btn>
          <IconPlus size={22} stroke={2} />
        </ActionIcon>
      )}
      <ActionIcon variant="default" size={40} radius="xl" aria-label={t('wa.setup')} data-route={'/whatsapp/setup'} onClick={() => navigate('/whatsapp/setup')} data-wa-setup-btn>
        <IconSettings size={21} stroke={1.9} />
      </ActionIcon>
    </Group>
  );
}

export function WhatsAppPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const desk = useDesk();
  // The right half of a split window (v1.70.1, the owner's note #52: «при разделении экрана двух чатов в ватсапе, у правого экрана
  // не должно быть бокового списка чатов»): the list or the chat, one at a time — a chat there is the whole half, the list stays
  // the left half's; «‹» in the chat's head — the list there again.
  const half = !!useDeskPane()?.side;
  const navigate = useNavigate();
  const errorText = useErrorText();
  const screen = useScreen();
  const params = useParams();
  const chatId = params.id ? decodeURIComponent(params.id) : undefined;
  const s = useWaStatus();
  const people = useWaPeople();
  const ready = waReady(s);
  const face = useChatFace(s, people, chatId);
  // «＋» of the chat (v0.80): the customer's quick actions — by their number, or a company's own group (no prices).
  const groupOwner = useScreenLiveQuery(async () => (chatId?.endsWith('@g.us') ? ((await customerOfGroup(chatId)) ?? null) : null), [chatId]);
  const quick = useMemo<QuickFor | undefined>(
    () => (face?.who?.kind === 'customer' ? { customerId: face.who.id } : groupOwner ? { customerId: groupOwner.id, group: true } : undefined),
    [face?.who?.kind, face?.who?.id, groupOwner],
  );
  const [adding, setAdding] = useState(false);
  const [info, setInfo] = useState(false);
  // A PC's panel beside the chat (v1.58.1): the contact's card or the chat's search — it stays as another chat is chosen.
  const [side, setSideState] = useState<SideMode | null>(() => (desk ? readSide() : null));
  const setSide = (v: SideMode | null) => {
    keepSide(v);
    setSideState(v);
  };
  const sideRef = useRef(side);
  sideRef.current = side;
  const openInfo = () => (desk ? setSide(sideRef.current === 'info' ? null : 'info') : setInfo(true));
  const presence = usePresence(chatId, ready && !!chatId && !chatId.endsWith('@broadcast'), desk);
  const folk = useGroupFolk(chatId, ready, people);
  // П2: a customer's newest job — «Заказ №…» in the chat's head, one click.
  const topJob = useScreenLiveQuery(async () => (quick?.customerId ? ((await chatJobs(quick.customerId)).jobs[0]?.order ?? null) : null), [quick?.customerId]);
  const [muting, setMuting] = useState(false);

  // The chats: read when WhatsApp is ready, and again whenever this screen comes back to the front.
  useEffect(() => {
    if (ready) void loadChats();
  }, [ready]);
  useEffect(() => screen?.watch(() => void refreshWa().then(() => loadChats())), [screen]);

  // On a PC choosing another chat is not a step of history («Назад» leaves WhatsApp, not the last chat).
  // (The same function whichever chat is open — v0.89: the list's rows are not drawn again on every other chat.)
  // React Router's navigate is a new function at every address, so it is read from a ref too.
  const chatRef = useRef(chatId);
  chatRef.current = chatId;
  const inChat = useRef(!!chatId);
  inChat.current = !!chatId;
  const go = useRef(navigate);
  go.current = navigate;
  const openChat = useCallback((c: Pick<WaChat, 'id'>) => go.current(chatPath(c.id), { replace: desk && inChat.current }), [desk]);
  const openNumber = useCallback(
    async (phone: string) => {
      const r = await numberOnWa(phone);
      if (!r.ok) {
        notifications.show({ color: 'orange', message: t('wa.notOnWa') });
        return;
      }
      setAdding(false);
      openChat({ id: r.chat });
    },
    [openChat, t],
  );
  // A contact card in a chat: its number's chat.
  useEffect(() => {
    const on = (e: Event) => void openNumber(String((e as CustomEvent).detail)).catch((err) => notifications.show({ color: 'red', message: errorText(err) }));
    window.addEventListener('mg-wa-open', on);
    return () => window.removeEventListener('mg-wa-open', on);
  }, [openNumber, errorText]);

  // The chats kept on this device (v0.88) while the server is asked: shown at once, not a spinner.
  // v0.99 (audit W32): reconnecting, loading or away for a moment — the list and the chat stay, a line over them says it
  // (the whole screen was a spinner with no button); after half a minute — «Перезапустить».
  const passing = !s.status || s.status.phase === 'starting' || s.status.phase === 'loading' || s.status.phase === 'offline';
  const kept = !s.old && waCan() && s.chats.length > 0 && passing;
  const gate = ready || kept ? null : <WaGate s={s} />;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (ready || !kept || !s.status) return;
    const timer = window.setTimeout(() => setSlow(true), 30_000);
    return () => window.clearTimeout(timer);
  }, [ready, kept, s.status?.phase]);
  const reconnect = !ready && kept && s.status ? (
    <div className="wa-reconnect" role="status" data-wa-reconnect>
      <Loader size={14} color="orange" />
      <span>{t('wa.reconnecting')}</span>
      {slow && (
        <Button size="compact-sm" variant="light" color="orange" radius="xl" data-route="/whatsapp/setup" onClick={() => navigate('/whatsapp/setup')}>
          {t('wa.restartShort')}
        </Button>
      )}
    </div>
  ) : null;
  // Under the chat's name: whose it is in the garage and the number (a group — who is in it, v1.83).
  const plainLine = face ? (face.c.group ? folk || t('wa.groupLine') : [face.who ? t(`wa.who.${face.who.kind}`) : '', face.c.phone ? formatPhone(`+${face.c.phone}`) : ''].filter(Boolean).join(' · ')) : '';
  // v1.54 (the status audit, С6): a customer's chat (their number, or a company's own group) — their line: what they owe and for which
  // month, their cars here and what we wait for; nothing to say — whose chat and the number, as before.
  const cline = useCustomerLine(quick?.customerId);
  const baseLine = cline && !lineIsEmpty(cline) ? customerLineText(cline, lang, t, !desk) : plainLine;
  // П7: «печатает…» over the line while WhatsApp says so; «в сети» before it.
  const headLine = presence?.typing ? t(`wa.pane.${presence.typing}`) : presence?.online ? [t('wa.pane.online'), baseLine].filter(Boolean).join(' · ') : baseLine;
  const eyebrow = s.status?.me && ready ? formatPhone(`+${s.status.me.phone}`) : undefined;
  // A PC (v1.57, WhatsApp audit Р4): the list as wide as the hand made it — the line between it and the chat is pulled.
  const deskRef = useRef<HTMLDivElement>(null);
  const [listW, setListW] = useState<number | null>(() => readListW());
  // WhatsApp Web's keys (v1.57, package 3): only on a PC, only with the chats on the screen.
  useWaDeskKeys(desk && !gate, {
    chat: () => chatRef.current,
    open: (id) => openChat({ id }),
    close: () => navigate('/whatsapp', { replace: true }),
    newChat: () => ready && setAdding(true),
    markUnread: (id) => {
      setUnreadMark(id, true);
      navigate('/whatsapp', { replace: true });
    },
    searchChat: () => setSide('search'),
    closeSide: () => {
      if (!sideRef.current) return false;
      setSide(null);
      return true;
    },
    root: () => deskRef.current,
  });
  const row = face && chatId ? s.chats.find((c) => c.id === chatId) : undefined;
  const mute = () =>
    void (async () => {
      if (!row || muting) return;
      setMuting(true);
      const r = await chatOp(row.id, row.muted ? 'unmute' : 'mute').finally(() => setMuting(false));
      if (!r.ok) notifications.show({ color: 'orange', message: t('wa.menu.failed') });
    })();
  // A document of the panel's: a PDF in the app's own viewer, a picture beside the app, anything else saved (v1.143.5, the audit Б-05:
  // a page or an SVG opened by its address would run at the garage's server).
  const openDoc = (m: WaMessage) => {
    if (/pdf/i.test(m.file?.mime ?? '') || /\.pdf$/i.test(m.file?.name ?? '')) {
      showPdf(waFileBlob(m).then((f) => (f ? { blob: f, filename: f.name || 'document.pdf' } : undefined)), m.file?.name?.replace(/\.pdf$/i, ''));
      return;
    }
    const src = waFileSrc(m.id);
    if (src && isPictureType(m.file?.mime)) {
      window.open(src, '_blank', 'noopener');
      return;
    }
    void waFileBlob(m)
      .catch(() => undefined)
      .then((f) => (f ? downloadFile(f) : notifications.show({ color: 'orange', message: t('wa.fileGone') })));
  };
  // Its films — in the app's player (v1.143.5): never by their address, the type of one is its sender's word.
  const [film, setFilm] = useState<{ el: HTMLVideoElement; m: WaMessage } | null>(null);
  const jump = (m: WaMessage) => window.dispatchEvent(new CustomEvent('mg-wa-jump', { detail: { chat: m.chat, id: m.id, t: m.t } }));
  const sheets = (
    <>
      {film && <VideoPlayer video={film.el} file={() => waFileBlob(film.m)} onClose={() => setFilm(null)} />}
      <LazySheet opened={adding}>{(o) => <NewChatSheet opened={o} onClose={() => setAdding(false)} people={people} onOpen={openNumber} />}</LazySheet>
      {face && <LazySheet opened={info}>{(o) => <ChatInfoSheet c={face.c} who={face.who} title={face.title} opened={o} onClose={() => setInfo(false)} customerId={quick?.customerId} onJump={jump} onDoc={openDoc} />}</LazySheet>}
    </>
  );

  if (desk) {
    return (
      <>
        {/* v1.57 (WhatsApp audit Р2): the screen's own bar is not shown over the chats — it still names the window and the tab. */}
        <PageHeader title="WhatsApp" eyebrow={eyebrow} right={gate ? <HeaderButtons ready={ready} onNew={() => setAdding(true)} /> : undefined} />
        {gate ? reconnect : null}
        {gate ?? (
          // Narrow (an iPad upright, v0.84): the list or the chat, one at a time — «‹» in the chat's head back to the list.
          <div
            className="wa-desk"
            data-open={chatId ? true : undefined}
            data-side={side && chatId ? side : undefined}
            data-half={half || undefined}
            ref={deskRef}
            style={listW && !half ? ({ '--wa-list-w': `${listW}px` } as React.CSSProperties) : undefined}
          >
            {!(half && chatId) && (
              <div className="wa-desk-list">
                <ChatList s={s} people={people} active={chatId} onOpen={openChat} onNew={ready ? () => setAdding(true) : undefined} top={reconnect} />
              </div>
            )}
            {!half && <WaListLine box={deskRef} width={listW} onWidth={setListW} />}
            <div className="wa-desk-chat">
              {face && chatId ? (
                <>
                  <div className="wa-chat-col">
                    <div className="wa-chat-head">
                      <button type="button" className="wa-icon-btn wa-desk-back tap" aria-label={t('common.back')} data-route={'/whatsapp'} onClick={() => navigate('/whatsapp')} data-wa-desk-back>
                        <IconChevronLeft size={24} stroke={2} />
                      </button>
                      {/* Whose it is — in the line under the name, as on the phone (v0.87: not said twice). */}
                      <ChatHead id={chatId} name={face.title} group={face.c.group} line={headLine} onOpen={openInfo} size={40} live={!!presence?.typing} />
                      {/* П2: the head's own actions, as WhatsApp Web's — a customer's job, the chat's search, «⋮». */}
                      <div className="wa-head-tools" data-wa-head-tools>
                        {topJob && (
                          <Button size="compact-sm" variant="default" radius="xl" data-route={`/orders/${topJob.id}`} onClick={() => navigate(`/orders/${topJob.id}`)} data-wa-head-job>
                            {t('wa.pane.job', { n: topJob.number })}
                          </Button>
                        )}
                        {/* В2 (v1.58.2): the job's actions (estimate, invoice, a new job) — their own button, not «＋»'s files. */}
                        <button
                          type="button"
                          className="wa-icon-btn tap"
                          aria-label={t('wa.quick.title')}
                          aria-haspopup="menu"
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            window.dispatchEvent(new CustomEvent('mg-wa-quick', { detail: { chat: chatId, x: Math.round(r.right - 260), y: Math.round(r.bottom + 4) } }));
                          }}
                          data-wa-head-quick
                        >
                          <IconCar size={21} stroke={1.9} />
                        </button>
                        {ready && s.status?.shot && (
                          <button type="button" className="wa-icon-btn tap" aria-label={t('wa.shot.title')} title={t('wa.shot.title')} onClick={() => askShot(chatId)} data-wa-head-shot>
                            <IconScreenshot size={21} stroke={1.9} />
                          </button>
                        )}
                        <button type="button" className="wa-icon-btn tap" aria-label={t('wa.pane.search')} data-active={side === 'search' || undefined} onClick={() => setSide(side === 'search' ? null : 'search')} data-wa-head-search>
                          <IconSearch size={20} stroke={2} />
                        </button>
                        <Menu position="bottom-end" width={220} withinPortal>
                          <Menu.Target>
                            <button type="button" className="wa-icon-btn tap" aria-label={t('nav.more')} data-wa-head-more>
                              <IconDotsVertical size={20} stroke={2} />
                            </button>
                          </Menu.Target>
                          <Menu.Dropdown>
                            <Menu.Item leftSection={<IconUser size={18} />} onClick={() => setSide('info')}>
                              {t('wa.pane.info')}
                            </Menu.Item>
                            <Menu.Item leftSection={<IconSearch size={18} />} onClick={() => setSide('search')}>
                              {t('wa.pane.search')}
                            </Menu.Item>
                            {row && (
                              <Menu.Item leftSection={row.muted ? <IconVolume size={18} /> : <IconVolumeOff size={18} />} onClick={mute}>
                                {t(row.muted ? 'wa.menu.unmute' : 'wa.menu.mute')}
                              </Menu.Item>
                            )}
                            <Menu.Divider />
                            <Menu.Item leftSection={<IconX size={18} />} onClick={() => navigate('/whatsapp', { replace: true })}>
                              {t('wa.pane.closeChat')}
                            </Menu.Item>
                          </Menu.Dropdown>
                        </Menu>
                      </div>
                    </div>
                    <ChatThread key={chatId} chatId={chatId} title={face.title} group={face.c.group} people={people} desk quick={quick} who={face.who} phone={face.c.phone} />
                  </div>
                  {side === 'info' && (
                    <SidePanel title={t('wa.pane.info')} onClose={() => setSide(null)}>
                      <ChatInfoBody
                        key={chatId}
                        c={face.c}
                        who={face.who}
                        title={face.title}
                        onDone={() => undefined}
                        more={
                          <>
                            {quick?.customerId && (
                              <section className="wa-side-part" data-wa-side-line>
                                <CustomerLineOf customerId={quick.customerId} debt />
                              </section>
                            )}
                            {quick?.customerId && <ChatJobsBlock customerId={quick.customerId} />}
                            <ChatMediaBlock chatId={chatId} onDoc={openDoc} onVideo={(m) => { const src = waFileSrc(m.id); if (src) setFilm({ el: startVideo(src), m }); }} />
                          </>
                        }
                      />
                    </SidePanel>
                  )}
                  {side === 'search' && (
                    <SidePanel title={t('wa.pane.search')} onClose={() => setSide(null)}>
                      <ChatSearch chatId={chatId} onJump={jump} />
                    </SidePanel>
                  )}
                </>
              ) : (
                // v1.57 (WhatsApp audit Р6): no chat open — the chat's own wall, and the keys that reach a chat.
                <div className="wa-desk-none" data-wa-none>
                  <span className="empty-icon" aria-hidden>
                    <IconBrandWhatsapp size={30} stroke={1.8} />
                  </span>
                  <Text c="dimmed">{t('wa.pick')}</Text>
                  <div className="wa-none-keys">
                    <span>
                      <span className="wa-none-combo">
                        <Kbd>Ctrl</Kbd>+<Kbd>Alt</Kbd>+<Kbd>/</Kbd>
                      </span>
                      {t('wa.keys.search')}
                    </span>
                    <span>
                      <span className="wa-none-combo">
                        <Kbd>Alt</Kbd>+<Kbd>↑</Kbd> <Kbd>↓</Kbd>
                      </span>
                      {t('wa.keys.chats')}
                    </span>
                    <span>
                      <span className="wa-none-combo">
                        <Kbd>Ctrl</Kbd>+<Kbd>Alt</Kbd>+<Kbd>N</Kbd>
                      </span>
                      {t('wa.newChat')}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        {sheets}
      </>
    );
  }

  // A phone: the list, or a chat on a screen of its own.
  if (chatId && face) {
    return (
      <>
        {/* WhatsApp's bar (v0.84): «‹», the picture, the name and whose it is — a tap, the chat's card; the call at the end. */}
        <PageHeader
          title={face.title}
          inline
          lead={
            <>
              <OthersUnread chatId={chatId} />
              <ChatHead id={chatId} name={face.title} group={face.c.group} line={headLine} onOpen={() => setInfo(true)} live={!!presence?.typing} />
            </>
          }
          back="/whatsapp"
          right={
            face.c.phone || topJob ? (
              <Group gap={6} wrap="nowrap">
                {/* v1.83: the customer's job one tap away, as in a PC's head. */}
                {topJob && (
                  <ActionIcon variant="default" size={40} radius="xl" aria-label={t('wa.pane.job', { n: topJob.number })} onClick={() => navigate(`/orders/${topJob.id}`)} data-wa-head-job>
                    <IconCar size={22} stroke={1.8} />
                  </ActionIcon>
                )}
                {face.c.phone && (
                  <ActionIcon variant="default" size={40} radius="xl" aria-label={t('wa.call')} component="a" href={`tel:+${face.c.phone}`} data-wa-call>
                    <IconPhone size={21} stroke={1.9} />
                  </ActionIcon>
                )}
              </Group>
            ) : undefined
          }
        />
        {reconnect}
        {gate ?? (
          <div className="notes-page">
            <ChatThread key={chatId} chatId={chatId} title={face.title} group={face.c.group} people={people} desk={false} quick={quick} who={face.who} phone={face.c.phone} />
          </div>
        )}
        {sheets}
      </>
    );
  }
  return (
    <>
      {/* A tab of its own on the phone (v0.80) — a root, no «Назад»; without the server it is reached from «Настройки». */}
      {gate && <PageHeader title="WhatsApp" back={waTab() ? undefined : '/settings'} corner={<ZamCorner />} right={<HeaderButtons ready={ready} onNew={() => setAdding(true)} />} />}
      {gate ?? <ChatList s={s} people={people} onOpen={openChat} onNew={ready ? () => setAdding(true) : undefined} top={reconnect} />}
      {sheets}
    </>
  );
}
