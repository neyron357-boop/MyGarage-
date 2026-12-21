import { ActionIcon, Box, Button, Group, Modal, Stack } from '@mantine/core';
import { IconAdjustmentsHorizontal, IconArchive, IconArrowBackUp, IconArrowRight, IconCheck, IconChevronRight, IconFilter, IconFilterFilled, IconLayoutGrid, IconX, IconCar, IconExternalLink, IconLayoutColumns, IconLayoutKanban, IconListNumbers, IconPlus, IconUserDollar } from '@tabler/icons-react';
import { boardMatches } from '../../domain/boardSearch';
import { jobOpenedAt } from '../../ui/recentJobs';
import { SearchResults } from '../search/SearchPage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { stepMainTab } from '../../ui/mainSwipe';
import { hintNavigation } from '../../ui/stack';
import { useTabSwipe } from '../../ui/tabSwipe';
import { pinnedFirst, useDeskBoard } from '../../ui/deskBoard';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { dayLong, dayShort } from '../../domain/dates';
import { lastChange, leftBoardAt, type Phase } from '../../domain/flow';
import { customersWithMany } from '../../domain/boardStatus';
import { HOLD_REASONS, TURN_TABS, type HoldReason, type JobStatus, type TurnTab } from '../../domain/jobStatus';
import { nowIso } from '../../domain/dates';
import { haptic } from '../../ui/haptics';
import { notifications } from '@mantine/notifications';
import { formatPhone } from '../../domain/phone';
import { coverIndex } from '../../services/cover';
import { loadDebtors } from '../../services/debts';
import { archiveJob, phaseOf, setBoardStatus, setHold, statusOf } from '../../services/flow';
import { bundleAmountDue, loadOrderBundles, loadRowBundles, prefetchBundle, type OrderBundle } from '../../services/orders';
import { useBoardView, type BoardTab } from '../../ui/boardView';
import { EmptyState, List, ListRow, MediaImage, Money, PageHeader, PersonAvatar, PageSkeleton, PlateText, SearchField, StickyBar, undoToast, type TabItem } from '../../ui/components';
import { StockCar } from '../../ui/StockCar';
import { DataTable, type Column } from '../../ui/DataTable';
import { DeskMenu, type DeskMenuItem } from '../../ui/desk';
import { openTab } from '../../ui/deskTabs';
import { useOpenBeside } from '../../ui/deskTwin';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { checkForUpdate } from '../../ui/pwa';
import { usePullRefresh } from '../../ui/pullRefresh';
import { HOLD_META, PHASE_META, StatusTag, TURN_META, useMetaGlow } from '../job/phase';
import { DebtorList } from '../money/Debts';
import { InsecureWarning } from './BoardNotices';
import { BoardViewSheet } from './BoardViewSheet';
import { DeskBoard } from './DeskBoard';
import { jobAmount, jobTotal } from './jobFacts';
import { JobRow, type RowSwipe } from './JobRow';
import { QueueSheet } from './QueueSheet';
import { queueFirst, queueRanks } from '../../domain/workQueue';
import { useMoreRows } from '../../ui/moreRows';
import { ZamCorner } from '../zam/ZamCorner';

/** The board as it was read last: coming back to it shows the cars at once, the live read follows. */
let lastBoard: { bundles: OrderBundle[]; covers: Map<string, string> } | undefined;

/*
 * A job that did not change keeps the very bundle the board already shows, so its row is not rendered
 * again (`JobRow` compares bundles by identity). What the row reads of the settings is part of it; the
 * rest of them (the logo…) is not.
 */
const kept = new Map<string, { sig: string; b: OrderBundle }>();
const signature = ({ settings, ...rest }: OrderBundle) => JSON.stringify([rest, settings.boardWarnHours ?? null]);
function keep(b: OrderBundle): OrderBundle {
  const sig = signature(b);
  const had = kept.get(b.order.id);
  if (had && had.sig === sig) return had.b;
  kept.set(b.order.id, { sig, b });
  return b;
}

async function loadBoard(showArchive: boolean) {
  // The jobs not closed, by the stage's index (v0.37: the closed history is not read).
  const orders = await db.orders.where('stage').noneOf(['closed', 'cancelled']).toArray();
  // v1.13: all of them at once, a table at a time (each as its own read gives it, kept to open it at once)
  const [open, closed] = await Promise.all([loadOrderBundles(orders), showArchive ? loadClosed() : undefined]);
  const bundles = open.filter((b): b is OrderBundle => !!b).map(keep);
  const covers = await coverIndex([...bundles, ...(closed ?? [])].map((b) => b.vehicle.id));
  const ids = new Set(orders.map((o) => o.id));
  for (const id of kept.keys()) if (!ids.has(id)) kept.delete(id);
  lastBoard = { bundles, covers };
  return { ...lastBoard, closed };
}

/**
 * The archive's second part: the latest closed jobs of the app (not the history carried over), the newest by the
 * day they left the board (`leftBoardAt` — the date on their row). A job closed with money still due is not
 * there — it is under "Debts" until it is paid, then back here as any other.
 */
async function loadClosed() {
  const orders = (await db.orders.filter((o) => (o.stage === 'closed' || o.stage === 'cancelled') && !o.imported?.history).toArray())
    .sort((a, b) => leftBoardAt(b).localeCompare(leftBoardAt(a)))
    .slice(0, 60);
  // As their rows show them (v0.37: not their journals, notes and photos — the most of a job).
  return ((await loadRowBundles(orders)).filter(Boolean) as OrderBundle[]).filter((b) => !(bundleAmountDue(b) > 0));
}

/** v1.19: a customer's own tab (`c:<id>`) — the customer with two jobs or more on the board. */
type Filter = 'all' | 'archive' | 'debts' | TurnTab | `c:${string}`;
const customerTab = (f: string): string | undefined => (f.startsWith('c:') ? f.slice(2) : undefined);
const isTurnTab = (k: string): k is TurnTab => (TURN_TABS as string[]).includes(k);
/*
 * v1.52 (the status audit 05/12 — «Чей ход»; the owner: «чего ждём и от кого», «заявка и запись — одно: машины ещё нет»): on
 * top of a phone's board — «Все» (every car but those awaiting their money — v1.19: «если заказы ждут оплаты — не показывать их
 * во «Все»»), whose move it is «Мне · Клиент · Поставщик · Механики · Машины нет» (domain/jobStatus.ts: each job in exactly one;
 * «Поставщик» while it has cars), «Архив» last. v1.30: the customers with two jobs or more — a row of their own under them.
 */
const QUICK_TABS: Filter[] = ['all', ...TURN_TABS, 'archive'];

type Job = { b: OrderBundle; phase: Phase; st: JobStatus };

/**
 * The archive on a PC (v0.41): one table — the day each job left the board, its number, the car, its customer, where
 * it stands, what it came to; a click on a head sorts (the latest first). A job taken off by hand goes back with ↩ or
 * from its right click's menu.
 */
function DeskArchive({ jobs, byHand, covers, onBack }: { jobs: Job[]; byHand: Set<string>; covers?: Map<string, string>; onBack: (b: OrderBundle) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; j: Job } | null>(null);
  // v1.43: the job in the other half of the window — the archive stays.
  const beside = useOpenBeside();
  const open = (j: Job) => navigate(`/orders/${j.b.order.id}`);
  const name = (j: Job) => [j.b.vehicle.make, j.b.vehicle.model].filter(Boolean).join(' ') || `№${j.b.order.number}`;
  const who = (j: Job) => {
    const c = j.b.customer;
    return (c.type === 'company' && c.companyName ? c.companyName : c.name) || (c.phone ? formatPhone(c.phone) : '');
  };
  // What it came to (a closed one owes nothing), or what is left of it (one taken off by hand).
  const amount = (j: Job) => (j.phase === 'closed' || j.phase === 'cancelled' ? jobTotal(j.b) : jobAmount(j.b));
  const day = (j: Job) => {
    const d = dayShort(leftBoardAt(j.b.order));
    return d.word ? t(`common.${d.word}`) : d.text;
  };
  const cols: Column<Job>[] = [
    { key: 'left', label: t('desk.col.left'), cell: day, sort: (j) => leftBoardAt(j.b.order), desc: true, muted: true, nowrap: true, width: 112 },
    { key: 'number', label: t('desk.col.number'), cell: (j) => j.b.order.number, sort: (j) => j.b.order.number, desc: true, muted: true, width: 84 },
    {
      key: 'car',
      label: t('desk.col.car'),
      sort: name,
      cell: (j) => {
        const cover = covers?.get(j.b.vehicle.id);
        return (
          <span className="dt-who">
            <span className="dt-thumb">
              {cover ? (
                <MediaImage id={cover} h={40} w={40} radius="0" />
              ) : (
                <>
                  <IconCar size={22} stroke={1.6} aria-hidden />
                  <StockCar make={j.b.vehicle.make} model={j.b.vehicle.model} />
                </>
              )}
            </span>
            <span className="dt-main dt-clip">{name(j)}</span>
          </span>
        );
      },
    },
    { key: 'plate', label: t('desk.col.plate'), cell: (j) => <PlateText plate={j.b.vehicle.plate} size="xs" />, width: 150 },
    { key: 'customer', label: t('desk.col.customer'), cell: (j) => <span className="dt-clip">{who(j)}</span>, sort: who },
    { key: 'step', label: t('desk.col.step'), cell: (j) => <StatusTag status={j.st} />, sort: (j) => t(`status.kind.${j.st.kind}`), width: 150 },
    { key: 'amount', label: t('desk.col.amount'), cell: (j) => (amount(j) > 0 ? <Money fils={amount(j)} fw={600} /> : null), sort: amount, desc: true, align: 'right', nowrap: true, width: 150 },
    {
      key: 'back',
      label: '',
      width: 64,
      align: 'right',
      cell: (j) =>
        byHand.has(j.b.order.id) ? (
          <ActionIcon
            variant="light"
            size={34}
            radius="xl"
            aria-label={t('board.unarchive')}
            onClick={(e) => {
              e.stopPropagation();
              onBack(j.b);
            }}
          >
            <IconArrowBackUp size={18} />
          </ActionIcon>
        ) : null,
    },
  ];
  const items: DeskMenuItem[] = menu
    ? [
        { key: 'open', label: t('common.open'), icon: IconArrowRight, onClick: () => open(menu.j) },
        // The PC's own tabs (v0.89).
        { key: 'tab', label: t('desk.openInTab'), icon: IconExternalLink, onClick: () => void openTab(`/orders/${menu.j.b.order.id}`) },
        { key: 'beside', label: t('desk.openBeside'), icon: IconLayoutColumns, onClick: () => beside(`/orders/${menu.j.b.order.id}`) },
        ...(byHand.has(menu.j.b.order.id) ? [{ key: 'back', label: t('board.unarchive'), icon: IconArrowBackUp, onClick: () => onBack(menu.j.b) }] : []),
      ]
    : [];
  return (
    <>
      <DataTable
        rows={jobs}
        columns={cols}
        rowKey={(j) => j.b.order.id}
        onRow={(j) => {
          prefetchBundle(j.b.order.id);
          open(j);
        }}
        onRowMenu={(j, at) => setMenu({ j, at })}
        initialSort={{ key: 'left', dir: -1 }}
        sortId="archive"
        label={t('board.archive')}
      />
      <DeskMenu at={menu?.at ?? null} items={items} onClose={() => setMenu(null)} />
    </>
  );
}

/**
 * The board's filters on a phone (v0.81, the user's brief: ««В работе», «В ожидании», «Заявки» и «Архив» доступны через
 * «Фильтры»… для обычного просмотра выбор статуса не требуется»): a sheet of them — each with its cars' count, the one
 * shown ticked — and «Вид» at its foot.
 */
function FilterSheet({ opened, onClose, tabs, value, onPick, onView }: { opened: boolean; onClose: () => void; tabs: TabItem[]; value: string; onPick: (v: string) => void; onView: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal opened={opened} onClose={onClose} title={t('board.filters')} classNames={{ content: 'sheet-grouped' }}>
      <List>
        {tabs.map((x) => {
          const I = x.icon ?? IconLayoutGrid;
          return (
            <ListRow
              key={x.value}
              left={
                <span className="row-icon board-filter-icon" style={{ '--c': x.color ? `var(--mantine-color-${x.color}-6)` : 'var(--mantine-color-gray-6)' } as React.CSSProperties}>
                  <I size={17} stroke={2.1} aria-hidden />
                </span>
              }
              title={x.label}
              right={
                <Group gap={10} wrap="nowrap">
                  {x.count !== undefined && <span className="filter-count tnum">{x.count}</span>}
                  {x.value === value ? <IconCheck size={20} stroke={2.4} color="var(--mantine-color-cobalt-6)" aria-label={t('board.filterOn')} /> : <span style={{ width: 20 }} />}
                </Group>
              }
              onClick={() => {
                onPick(x.value);
                onClose();
              }}
            />
          );
        })}
      </List>
      <Button mt="md" variant="subtle" fullWidth leftSection={<IconAdjustmentsHorizontal size={18} />} onClick={onView}>
        {t('board.view')}
      </Button>
    </Modal>
  );
}

/**
 * The workshop at a glance: every car as one card, newest activity first. The chips
 * on top count the cars on each step (look, price, wait, work, pay…) and filter the list.
 */
export function BoardPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run } = useAction();
  const mobile = usePhone();
  // v1.82: a notification of before («#/?today=1») — «Зам», with the board under it.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('today') !== '1') return;
    setParams((p) => (p.delete('today'), p), { replace: true });
    navigate('/todo');
  }, [params, setParams, navigate]);
  // «Все» — every car but those awaiting their money (v1.19).
  const home: Filter = 'all';
  const [filter, setFilter] = useState<Filter>(home);
  // The board's own search (v0.81): a plate, a name, a phone — the board's cars first, the rest of the base under them.
  const [q, setQ] = useState('');
  const finding = q.trim().length > 0;
  const [filtersOpen, setFiltersOpen] = useState(false);
  // v1.106 (the owner's note №107): the queue of cars to finish — its sheet.
  const [queueAt, setQueueAt] = useState(false);
  // How the board looks on this device: large cards or rows, the tabs' order and the steps left out («Вид»).
  const view = useBoardView();
  // Cars pinned to the top on this phone (v0.73): first in every tab, the one pinned last on top.
  const pins = useDeskBoard().pinned;
  const [viewOpen, setViewOpen] = useState(false);
  const compact = view.size === 'compact';
  // Pull to refresh (the phone): the board read again, and a new version of the app looked for — it shows
  // its "Update" bar when there is one.
  const [refresh, setRefresh] = useState(0);
  const pull = usePullRefresh(() => {
    setRefresh((n) => n + 1);
    return checkForUpdate();
  });
  const archive = filter === 'archive';
  const debtsTab = filter === 'debts';
  const live = useScreenLiveQuery(() => loadBoard(archive), [archive, refresh]);
  const data = live ?? lastBoard;
  // Who owes: one card per customer — the same cards and sums as "Money → Debts". Read once the board's cars are (the
  // cars first — v0.37), and back on the board a moment after them.
  const debtors = useScreenLiveQuery(() => (data ? loadDebtors() : undefined), [refresh, !!data], 300);
  // Every five minutes the rows' "how long" moves on (a row is not rendered again otherwise).
  const tick = Math.floor(Date.now() / 300_000);
  // The freshest first: the job something last happened on — or opened last on this device (v0.81) — is on top.
  const recency = (j: Job) => {
    const changed = lastChange(j.b);
    const seen = jobOpenedAt(j.b.order.id);
    return seen && seen > changed ? seen : changed;
  };
  const fresh = (x: Job, y: Job) => recency(y).localeCompare(recency(x));
  // v1.52: each job with its one status (domain/jobStatus.ts) — on the board while it has a tab (gone with money, closed — not).
  const now = nowIso();
  const all: Job[] = (data?.bundles ?? []).map((b) => ({ b, phase: phaseOf(b), st: statusOf(b, now) })).filter((j) => !!j.st.tab);
  const jobs = all.filter((j) => !j.b.order.archivedAt).sort(fresh);
  // v1.106 (the owner's note №107): the queue of cars to finish — each car's place, the queue first on the board.
  const ranks = queueRanks(jobs, (j) => j.b.order, (j) => j.phase);
  // The archive: the jobs taken off by hand, the latest taken off first.
  const archived = all.filter((j) => !!j.b.order.archivedAt).sort((x, y) => leftBoardAt(y.b.order).localeCompare(leftBoardAt(x.b.order)));
  const hidden = new Set<string>(view.hidden);
  // Whose move it is (v1.52): a tab each, left out in «Вид» when not wanted; «Поставщик» shows while it has cars.
  const tabCount = (k: TurnTab) => jobs.filter((j) => j.st.tab === k).length;
  const lateCount = (k: TurnTab) => jobs.filter((j) => j.st.tab === k && j.st.late).length;
  const turnShown = (k: TurnTab) => !hidden.has(k) && (k !== 'supplier' || tabCount(k) > 0);
  const turnTab = isTurnTab(filter) && !hidden.has(filter) ? filter : undefined;
  // «Все» (v1.19): without the jobs awaiting their money — they are the customer's move, under «Клиент».
  const inAll = (j: Job) => j.st.kind !== 'waitPay';
  // v1.19: the customers with two jobs or more — a tab each (no name nor phone — not a customer to group by).
  const many = customersWithMany(jobs, (j) => (j.b.customer.name.trim() || j.b.customer.companyName?.trim() || j.b.customer.phone ? j.b.order.customerId : undefined));
  const customerNow = customerTab(filter);
  const customerJobs = customerNow ? many.find((c) => c.customerId === customerNow)?.jobs : undefined;
  // Picking jobs (v0.70; v1.52 — to say why they stand, or that the car is not here): «Выбрать» in a card's menu, then the foot.
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [holdOpen, setHoldOpen] = useState(false);
  const pick = useCallback((id: string) => {
    haptic('selection');
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  // «Выбрать несколько» from a card's menu (v0.99, audit Д1): the head's checklist button looked like «Сегодня» and put the
  // board into picking by surprise.
  const startPick = useCallback(
    (id: string) => {
      setPicking(true);
      pick(id);
    },
    [pick],
  );
  const endPick = () => {
    setPicking(false);
    setPicked(new Set());
  };
  const holdAll = (reason: HoldReason) =>
    void run(async () => {
      setHoldOpen(false);
      for (const id of picked) await setHold(id, reason);
      haptic('success');
      notifications.show({ color: 'green', message: t('status.holdMany', { n: picked.size, why: t(`status.hold.${reason}`) }) });
      endPick();
    });
  const awayAll = () =>
    void run(async () => {
      const n = await setBoardStatus([...picked], 'request');
      haptic('success');
      notifications.show({ color: 'green', message: t('board.movedTo', { n, tab: t('status.turn.away') }) });
      endPick();
    });
  // Its tab left out in «Вид», or the customer's last job gone: the board is back on «Все».
  const lost = !!data && ((isTurnTab(filter) && !turnTab) || (!!customerNow && !customerJobs));
  useEffect(() => {
    if (lost) setFilter(home);
  }, [lost, home]);
  // A tab picked: the screen glows in its colours (debts — in red).
  const glowRef = useRef<HTMLSpanElement>(null);
  useMetaGlow(glowRef, debtsTab ? PHASE_META.debt : turnTab ? TURN_META[turnTab] : undefined);
  // The tabs are pages (v0.68, the user: «свайпы должны быть между этими вкладками»): a sideways swipe — the next tab, in
  // the strip's order; past the first or the last — the tab bar's place beside the board (as Money's pages). A card's
  // own swipes stay at its edges.
  const tabOrder = view.order.filter((k) => k === 'all' || k === 'archive' || (k === 'debts' && !hidden.has(k)) || (isTurnTab(k) && turnShown(k)));
  const tabNow = archive ? 'archive' : debtsTab ? 'debts' : customerJobs ? filter : (turnTab ?? 'all');
  // v0.81: the filters are a sheet, not a strip — a sideways swipe on the board is the tab bar's (Money beside it).
  const sw = useTabSwipe(mobile ? [tabNow] : tabOrder, tabNow, (v) => setFilter(v as Filter), (dir) => void stepMainTab(navigate, hintNavigation, '/', dir));
  // v1.13 (the garage's board: 69 cars): on a phone the cards in sight first, the next ones as the end comes near — all of
  // them made and laid out before the first frame were most of the app's start.
  const inTab = customerJobs ? customerJobs.length : turnTab ? tabCount(turnTab) : jobs.filter(inAll).length;
  const rows = useMoreRows(inTab, `${tabNow}|${compact}`, compact ? 24 : 10);
  // The tab picked is seen in its row (v1.20.3, design audit 01/12, Д3): «Архив» — the row's last — picked from «Фильтры» sat
  // past the screen's edge, and nothing on the board said where one was. Its row slides to it (sideways only).
  // v1.46.3: looked at when the tab changes (and when the board first comes) — not with every change of the board's data, and
  // a frame later: measured right after the board was built, the rows made the browser lay the whole board out at once (~165 ms
  // of the start on a slow phone, again at every sync). The first chip of a row that was never slid needs no look.
  const hasData = !!data;
  const slid = useRef(false);
  useEffect(() => {
    if (!mobile || !hasData) return;
    const frame = requestAnimationFrame(() => {
      // (v1.30: and the customers' row under it)
      for (const row of document.querySelectorAll<HTMLElement>('.screen[data-role="top"] :is([data-board-quick], [data-board-people])')) {
        const chip = row.querySelector<HTMLElement>('.chip[data-active="true"]');
        if (!chip || (!slid.current && chip === row.querySelector('.chip'))) continue;
        slid.current = true;
        const left = chip.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
        // (the row's last 28 px fade out — a chip under them is not in sight)
        if (left >= row.scrollLeft && left + chip.offsetWidth <= row.scrollLeft + row.clientWidth - 28) continue;
        row.scrollTo({ left: Math.max(0, left - (row.clientWidth - chip.offsetWidth) / 2), behavior: 'smooth' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [tabNow, mobile, hasData]);
  if (!data) return <PageSkeleton />;
  const { covers } = data;
  const closed = live?.closed;
  const done: Job[] = (closed ?? []).map((b) => ({ b, phase: phaseOf(b), st: statusOf(b, now) }));

  // A swipe left: off the board (with Undo), or — in the archive — back on it.
  const toArchive = (b: OrderBundle): RowSwipe => ({
    label: t('board.toArchive'),
    icon: IconArchive,
    color: 'grape',
    onCommit: () =>
      void run(async () => {
        await archiveJob(b.order.id, true);
        undoToast(t('board.archived', { n: b.order.number }), t('common.undo'), () => void archiveJob(b.order.id, false));
      }),
  });
  const back = (b: OrderBundle): RowSwipe => ({
    label: t('board.unarchive'),
    icon: IconArrowBackUp,
    color: 'cobalt',
    onCommit: () => void run(() => archiveJob(b.order.id, false), 'board.unarchived'),
  });

  const dateLabel = dayLong(new Date(), lang);
  const owing = debtors?.length ?? 0;
  // The board's lists in the order of «Вид»: «Все», the manager's tabs, the steps that have cars and are not left out,
  // «Долги», «Архив» — a PC's bar, a phone's «Фильтры» (v0.81: no strip on a phone).
  const tabItem = (k: BoardTab): TabItem | null => {
    // (v1.19: without the jobs awaiting their money — they are under «Оплата»)
    if (k === 'all') return { value: 'all', label: t('board.all'), count: jobs.filter(inAll).length };
    if (k === 'debts') return hidden.has('debts') ? null : { value: 'debts', label: t('board.tabDebts'), count: owing || undefined, color: PHASE_META.debt.color, icon: IconUserDollar };
    if (isTurnTab(k)) {
      if (!turnShown(k)) return null;
      const m = TURN_META[k];
      return { value: k, label: t(`status.turn.${k}`), count: tabCount(k) || undefined, color: m.color, icon: m.icon };
    }
    if (k === 'archive') return { value: 'archive', label: t('board.archive'), count: archived.length || undefined, icon: IconArchive };
    return null;
  };
  const filterTabs = () => view.order.map(tabItem).filter((x): x is TabItem => !!x);
  // «Вид»: a round glass button in the head (phone), after «Долги» and «Архив» (PC).
  const viewButton = (
    <ActionIcon variant="default" size={40} radius="xl" aria-label={t('board.view')} onClick={() => setViewOpen(true)}>
      <IconAdjustmentsHorizontal size={22} stroke={2} />
    </ActionIcon>
  );
  const header = (
    <>
      {pull}
      <PageHeader
        // Picking jobs for a tab (v0.70): how many in place of the date. The phone's compact header (design/calm) has no
        // date: the owner chose the bar alone over the large title with the day over it.
        eyebrow={picking ? (picked.size ? t('board.picked', { n: picked.size }) : t('board.pickHint')) : mobile ? undefined : dateLabel}
        title={t('board.title')}
        corner={<ZamCorner />}
        right={
          mobile ? (
            <Group gap="xs" wrap="nowrap">
              {/* Several jobs into a tab at once (v0.70). */}
              {picking && (
                <ActionIcon variant="filled" size={40} radius="xl" aria-label={t('common.cancel')} onClick={endPick} data-board-pick>
                  <IconX size={22} stroke={2} />
                </ActionIcon>
              )}
              {/* «Фильтры» (v0.81): «Все» unless one is picked — then it is lit. */}
              <ActionIcon variant={!QUICK_TABS.includes(filter) && !customerNow ? 'filled' : 'default'} size={40} radius="xl" aria-label={t('board.filters')} onClick={() => setFiltersOpen(true)} data-board-filters>
                {!QUICK_TABS.includes(filter) && !customerNow ? <IconFilterFilled size={20} /> : <IconFilter size={22} stroke={2} />}
              </ActionIcon>
            </Group>
          ) : (
            // (v0.75: «Долги» and «Архив» are tabs of the board's own bar on a PC.)
            viewButton
          )
        }
      />
      <LazySheet opened={viewOpen}>{(o) => <BoardViewSheet opened={o} onClose={() => setViewOpen(false)} />}</LazySheet>
      {mobile && <LazySheet opened={queueAt}>{(o) => <QueueSheet jobs={jobs} opened={o} onClose={() => setQueueAt(false)} />}</LazySheet>}
      {mobile && (
        <LazySheet opened={filtersOpen}>
          {(o) => (
            <FilterSheet
              opened={o}
              onClose={() => setFiltersOpen(false)}
              tabs={filterTabs()}
              value={tabNow}
              onPick={(v) => {
                setFilter(v as Filter);
                haptic('selection');
              }}
              onView={() => {
                setFiltersOpen(false);
                setViewOpen(true);
              }}
            />
          )}
        </LazySheet>
      )}
    </>
  );
  // The search on top of the board (a phone): a plate, a name, a phone.
  const findBar = mobile ? (
    <Box mb="md" className="board-find">
      <SearchField value={q} onChange={setQ} placeholder={t('board.findPlaceholder')} />
    </Box>
  ) : null;

  const debtList = !debtors ? <PageSkeleton /> : debtors.length ? <DebtorList debtors={debtors} /> : <EmptyState icon={IconUserDollar} title={t('debt.none')} />;

  // The archive (v0.22): smaller rows with their date — on top the jobs taken off the board by hand (a swipe
  // puts one back), under them the closed ones; each part the latest first.
  const archiveList =
    archived.length + done.length > 0 ? (
      <Stack gap="lg">
        {archived.length > 0 && (
          <div>
          <div className="group-title">
            {t('board.byHand')} <span className="count">{archived.length}</span>
          </div>
          <List animate className="mini-list">
            {archived.map((j) => (
              <JobRow key={j.b.order.id} b={j.b} phase={j.phase} cover={covers?.get(j.b.vehicle.id)} tick={tick} swipe={back(j.b)} variant="row" dated />
            ))}
          </List>
          </div>
        )}
        {done.length > 0 && (
          <div>
          {archived.length > 0 && <div className="group-title">{t('board.closedOnes')}</div>}
          <List animate className="mini-list">
            {done.map((j) => (
              <JobRow key={j.b.order.id} b={j.b} phase={j.phase} cover={covers?.get(j.b.vehicle.id)} tick={tick} variant="row" dated />
            ))}
          </List>
          </div>
        )}
      </Stack>
    ) : closed ? (
      <EmptyState icon={IconArchive} title={t('board.archiveEmpty')} />
    ) : (
      <PageSkeleton />
    );

  if (jobs.length === 0 && archived.length === 0 && !archive && !debtsTab && !finding)
    return (
      <>
        {header}
        <InsecureWarning />
        {findBar}
        <Box mt="xl">
          <EmptyState
            icon={IconLayoutKanban}
            title={t('board.emptyTitle')}
            action={
              <Group justify="center">
                <Button leftSection={<IconPlus size={18} />} data-route={'/orders/new'} onClick={() => navigate('/orders/new')}>
                  {t('nav.newOrder')}
                </Button>
                <Button variant="default" data-route={'/settings?tab=data'} onClick={() => navigate('/settings?tab=data')}>
                  {t('board.tryDemo')}
                </Button>
              </Group>
            }
          />
        </Box>
        {mobile && (
          <Group justify="center" mt="md">
            {owing > 0 && (
              <Button variant="subtle" color="red" leftSection={<IconUserDollar size={18} />} onClick={() => setFilter('debts')}>
                {t('board.tabDebts')} · {owing}
              </Button>
            )}
            <Button variant="subtle" leftSection={<IconArchive size={18} />} onClick={() => setFilter('archive')}>
              {t('board.archive')}
            </Button>
          </Group>
        )}
      </>
    );

  // v1.19 (п. 11): the jobs awaiting their money are under «Оплата» only — not in «Все» (a PC's) either.
  const shown = pinnedFirst(
    queueFirst(customerJobs ?? (turnTab ? jobs.filter((j) => j.st.tab === turnTab) : jobs.filter(inAll)), (j) => j.b.order.id, ranks),
    (j) => j.b.order.id,
    mobile ? pins : [],
  );
  const pinnedIds = new Set(mobile ? pins : []);
  // Searching (v0.81): the board's cars that match — whatever the filter, those taken off the board too — freshest first.
  const found = finding
    ? [...jobs, ...archived].filter((j) =>
        boardMatches(
          { number: j.b.order.number, plate: j.b.vehicle.plate, make: j.b.vehicle.make, model: j.b.vehicle.model, name: j.b.customer.name, company: j.b.customer.companyName, phone: j.b.customer.phone, driver: j.b.order.driver?.name },
          q,
        ),
      )
    : [];
  const foundIds = new Set(found.map((j) => j.b.order.id));
  const picked1 = filter !== 'all' && !customerNow ? filterTabs().find((x) => x.value === tabNow) : undefined;
  const customerName = (b: OrderBundle) => ((b.customer.type === 'company' && b.customer.companyName?.trim()) || b.customer.name.trim() || (b.customer.phone ? formatPhone(b.customer.phone) : '')).trim();
  return (
    <>
      <span ref={glowRef} hidden />
      {header}
      <InsecureWarning />
      {mobile ? (
        <>
          {findBar}
          {/* v1.19: «Все» (but those awaiting their money), the places, «Архив» — one tap; v1.30: the customers — their own row */}
          {!finding && !picking && (
            <div className="chip-row fade-row board-quick" role="tablist" aria-label={t('board.filters')} data-board-quick>
              <button type="button" role="tab" aria-selected={tabNow === 'all'} className="chip" data-active={tabNow === 'all'} data-quick="all" onClick={() => (setFilter('all'), haptic('selection'))}>
                {t('board.all')}
                <span className="chip-count">{jobs.filter(inAll).length}</span>
              </button>
              {TURN_TABS.map((tab) => {
                const n = tabCount(tab);
                const on = tabNow === tab;
                if (!on && !turnShown(tab)) return null;
                const m = TURN_META[tab];
                // (v1.52: how many wait longer than a day — said by the count turning red, the one threshold)
                const late = lateCount(tab) > 0;
                return (
                  <button key={tab} type="button" role="tab" aria-selected={on} className="chip" data-active={on} data-quick={tab} onClick={() => (setFilter(on ? home : tab), haptic('selection'))}>
                    <span className="board-quick-dot" style={{ background: `var(--mantine-color-${m.color}-6)` }} aria-hidden />
                    {t(`status.turn.${tab}`)}
                    {n > 0 && (
                      <span className="chip-count" data-late={late || undefined}>
                        {n}
                      </span>
                    )}
                  </button>
                );
              })}
              {/* v1.106: the queue of cars to finish — its sheet (not a tab: the board has the queue's cars first anyway) */}
              <button type="button" className="chip board-queue-chip" onClick={() => (setQueueAt(true), haptic('selection'))} data-board-queue>
                <IconListNumbers size={15} stroke={2} aria-hidden />
                {t('queue.title')}
                {ranks.size > 0 && <span className="chip-count">{ranks.size}</span>}
              </button>
              <button type="button" role="tab" aria-selected={archive} className="chip" data-active={archive} data-quick="archive" onClick={() => (setFilter(archive ? home : 'archive'), haptic('selection'))}>
                {t('board.archive')}
              </button>
            </div>
          )}
          {/* v1.30: the customers with two jobs or more — a row of their own, each a person */}
          {!finding && !picking && many.length > 0 && (
            <div className="chip-row fade-row board-people" role="tablist" aria-label={t('nav.customers')} data-board-people>
              {many.map((c) => {
                const tab: Filter = `c:${c.customerId}`;
                const on = filter === tab;
                const b = c.jobs[0].b;
                return (
                  <button key={tab} type="button" role="tab" aria-selected={on} className="chip board-quick-customer" data-active={on} data-quick-customer={c.customerId} onClick={() => (setFilter(on ? home : tab), haptic('selection'))}>
                    <PersonAvatar name={customerName(b)} company={b.customer.type === 'company'} size={24} />
                    <span className="board-quick-name">{customerName(b)}</span>
                    <span className="chip-count">{c.jobs.length}</span>
                  </button>
                );
              })}
            </div>
          )}
          {/* v1.19: a customer's tab — who, how many, what is due, their card one tap away */}
          {customerJobs && !finding && (
            <button type="button" className="board-customer-head rise-enter" data-route={`/customers/${customerNow}`} onClick={() => navigate(`/customers/${customerNow}`)} data-board-customer>
              <span className="board-customer-name">{customerName(customerJobs[0].b)}</span>
              <span className="board-customer-sub">
                {t('board.customerJobs', { count: customerJobs.length })}
                {customerJobs.some((j) => j.st.kind === 'waitPay') && (
                  <>
                    {' · '}
                    {t('board.customerDue')} <Money fils={customerJobs.filter((j) => j.st.kind === 'waitPay').reduce((s, j) => s + jobAmount(j.b), 0)} bare />
                  </>
                )}
              </span>
              <IconChevronRight size={18} stroke={2} aria-hidden />
            </button>
          )}
          {/* A filter picked (v0.81): said under the search, × — back to «Все» (one of the tabs on top — said by them). */}
          {picked1 && !finding && !QUICK_TABS.includes(filter) && (
            <div className="board-filter-on rise-enter">
              <button type="button" className="chip" data-active="true" onClick={() => setFiltersOpen(true)}>
                {picked1.label}
                {picked1.count !== undefined && <span className="chip-count">{picked1.count}</span>}
              </button>
              <ActionIcon size={32} radius="xl" variant="subtle" color="gray" aria-label={t('board.filterOff')} onClick={() => (setFilter('all'), haptic('selection'))}>
                <IconX size={18} />
              </ActionIcon>
            </div>
          )}
          {finding ? (
            // The board's cars that match, then the rest of the base (closed jobs, cars, customers, suppliers).
            <div className="tab-panel board-found">
              {found.length > 0 && (
                <List animate className="mini-list">
                  {found.map((j) => (
                    <JobRow key={j.b.order.id} b={j.b} phase={j.phase} cover={covers?.get(j.b.vehicle.id)} tick={tick} variant="row" holdable />
                  ))}
                </List>
              )}
              <Box mt={found.length ? 'xl' : 0}>
                <SearchResults q={q} exclude={foundIds} quiet={found.length > 0} />
              </Box>
            </div>
          ) : (
          <div key={tabNow} ref={sw.panel} className="tab-panel">
            {debtsTab ? (
              debtList
            ) : archive ? (
              archiveList
            ) : shown.length ? (
              <>
                <List animate className={compact ? 'mini-list' : 'board-cards'}>
                  {(mobile ? shown.slice(0, rows.limit) : shown).map((j) => (
                    <JobRow key={j.b.order.id} b={j.b} phase={j.phase} cover={covers?.get(j.b.vehicle.id)} tick={tick} swipe={picking ? undefined : toArchive(j.b)} variant={compact ? 'row' : 'card'} picking={picking} picked={picked.has(j.b.order.id)} onPick={pick} onStartPick={startPick} holdable pinned={pinnedIds.has(j.b.order.id) || undefined} queue={ranks.get(j.b.order.id)} />
                  ))}
                </List>
                {mobile && rows.more()}
              </>
            ) : (
              <EmptyState icon={IconLayoutKanban} title={t('board.emptyTitle')} />
            )}
          </div>
          )}
          {picking && (
            // The jobs picked (v0.70; v1.52): «Стоит» with a reason for them all, or «Машины нет» (how many — in the head).
            <StickyBar>
              <Group gap={8} grow wrap="nowrap" data-board-put>
                <Button color={HOLD_META.color} disabled={!picked.size} leftSection={<HOLD_META.icon size={18} />} onClick={() => setHoldOpen(true)} data-put="hold">
                  {t('status.holdTitle')}
                </Button>
                <Button color={TURN_META.away.color} disabled={!picked.size} leftSection={<TURN_META.away.icon size={18} />} onClick={awayAll} data-put="away">
                  {t('status.turn.away')}
                </Button>
              </Group>
            </StickyBar>
          )}
          <Modal opened={holdOpen} onClose={() => setHoldOpen(false)} title={t('status.holdTitle')} classNames={{ content: 'sheet-grouped' }}>
            <List>
              {HOLD_REASONS.map((r) => (
                <ListRow key={r} title={t(`status.hold.${r}`)} left={<HOLD_META.icon size={20} stroke={1.8} color={`var(--mantine-color-${HOLD_META.color}-7)`} />} onClick={() => holdAll(r)} data-hold-all={r} />
              ))}
            </List>
          </Modal>
        </>
      ) : (
        // A PC (v0.75, DeskBoard.tsx): one bar — the steps, «Долги», «Архив» — and under it the cars, or one of those lists.
        <DeskBoard jobs={jobs} covers={covers} archive={toArchive} tick={tick} order={view.order} tab={debtsTab ? 'debts' : archive ? 'archive' : (turnTab ?? 'all')} onTab={setFilter} owing={owing} archived={archived.length}>
          {debtsTab ? (
            <Box maw={920}>{debtList}</Box>
          ) : archive ? (
            // On a PC the archive is a table (v0.41): every job one line, sorted by a click on a head.
            archived.length + done.length > 0 ? (
              <DeskArchive jobs={[...archived, ...done]} byHand={new Set(archived.map((j) => j.b.order.id))} covers={covers} onBack={(b) => back(b).onCommit()} />
            ) : (
              <Box maw={720}>{archiveList}</Box>
            )
          ) : null}
        </DeskBoard>
      )}
    </>
  );
}
