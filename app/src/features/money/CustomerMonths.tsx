import { Button, Menu, Modal, Stack, Text } from '@mantine/core';
import { IconCalendarDollar, IconLock, IconLockOpen, IconPlus, IconReceipt, IconUser } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { dubaiDate, formatDate, monthLong, monthName, monthRange, monthShort, monthWord } from '../../domain/dates';
import { monthTerm } from '../../domain/debts';
import { formatAed } from '../../domain/money';
import type { HistoryInvoice } from '../../domain/types';
import { dayIn, lockAsk, monthOpen, type MonthWork, type WorkMonth } from '../../domain/workMonths';
import { setMonthLocked } from '../../services/monthLock';
import { loadWorkMonths, type WorkMonthsView } from '../../services/workMonths';
import { ConfirmModal, EmptyState, List, ListRow, Money, NotFound, PageHeader, PageSkeleton, undoToast } from '../../ui/components';
import { DeskSplit, useDesk } from '../../ui/desk';
import { FirstRows } from '../../ui/firstRows';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { useStuck } from '../../ui/sticky';
import { useTabScroll } from '../../ui/tabScroll';
import { useTabSwipe } from '../../ui/tabSwipe';
import { StatementSheet } from './Statement';
import { StatusTag } from '../job/phase';
import { DebtActions, Dots, TermWords, WorkedOn, WorkLine } from './DebtParts';
import { customerName } from './Debts';
import { EntrySheet, type EntryPreset } from './MoneyEntry';

/*
 * A customer's works by month (v0.69, the user: «удобное пространство для просмотра всех работ по месяцам, возможность
 * открыть каждую работу и редактировать; замок на месяцы, которые нельзя редактировать; каждый месяц — список, нажал —
 * открылись все работы по датам; плюс для быстрого добавления упущенных работ… это важно для финанса»). From «Долги»:
 * a customer's month. v1.154 (the owner, 31/12: «Номер 28 вариант 1» — «Месяцы сверху»): the months in a row that stays at the top, the
 * oldest first as in «Долги»; under it one month — what is left of it and its term, «Оплата», «Выписка», «⋯» (close it, its payments, the
 * customer), its works in short rows with the day on the left (a job — its screen; an invoice from before the app — its lines); a finger
 * sideways — the month beside. «＋ Заказ» puts a job into the month open. On a PC: the months in a column beside the month open.
 */

/** One work of a month: its day, the car, its number, what it came to — a tap opens it. */
function WorkRow({ w, view, onHistory }: { w: MonthWork; view: WorkMonthsView; onHistory: (h: HistoryInvoice) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const job = w.orderId ? view.jobs.get(w.orderId) : undefined;
  const h = w.historyId ? view.history.get(w.historyId) : undefined;
  const v = job?.vehicle;
  // An invoice from before the app of a job carried over: its job; else its lines.
  const jobId = w.orderId ?? h?.orderId;
  const status = w.kind === 'open' ? job?.status : undefined;
  return (
    <WorkLine
      mark={w.kind}
      day={String(Number(w.date.slice(8)))}
      car={(v ? [v.make, v.model].filter(Boolean).join(' ') : h ? h.vehicleText : w.label) || t('months.noCar')}
      plate={v?.plate}
      // (a job — on a PC a right click «Открыть в новой вкладке», the wheel or Ctrl+click a tab behind, v1.17.1)
      route={jobId ? `/orders/${jobId}` : undefined}
      onClick={h && (() => onHistory(h))}
      notes={[
        job ? `№${job.order.number}` : '',
        ...(h ? [h.plate, `№${h.number}`, t('months.before')] : []),
      ]}
      status={status && <StatusTag status={status} />}
      fils={w.totalFils}
      dim={w.kind === 'open'}
      // What is owed is said once, over the month: a row says only what is not so — paid, or a part of it left.
      note={
        w.kind !== 'open' && (
          <>
            {w.kind === 'job' && job && <WorkedOn day={dubaiDate(job.order.arrivedAt ?? job.order.createdAt)} invoiced={w.date} />}
            {w.leftFils < w.totalFils && (
              <Text span size="xs" c={w.leftFils > 0 ? 'dimmed' : 'green.7'} className="tnum">
                {w.leftFils > 0 ? t('months.left', { sum: formatAed(w.leftFils, lang, false) }) : w.paidOn ? t('months.paidOn', { date: formatDate(w.paidOn).slice(0, 5) }) : t('months.paid')}
              </Text>
            )}
          </>
        )
      }
    />
  );
}

/** The month open: what is left of it, its buttons, its works. */
function MonthView({ m, view, onPay, onHistory, onLock }: { m: WorkMonth; view: WorkMonthsView; onPay: (m: WorkMonth) => void; onHistory: (h: HistoryInvoice) => void; onLock: (m: WorkMonth) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const desk = useDesk();
  const navigate = useNavigate();
  const [from, to] = monthRange(m.month);
  const own = view.debtor ? monthTerm(view.debtor, m.month, dubaiDate()) : { lateDays: 0, late: false };
  const count = m.works.length - m.open;
  const c = view.customer.id;
  // The month's statement (v1.36): its sheet, on the month — the invoices picked, the charges, the invoices after it.
  const [stating, setStating] = useState(false);
  return (
    <>
      <div className="month-head">
        {desk && <span className="month-name">{monthLong(m.month, lang)}</span>}
        {m.totalFils > 0 && (
          <span className="debt-big" data-month-left={m.leftFils}>
            <Money fils={m.leftFils || m.totalFils} c={own.late ? 'red' : m.leftFils ? undefined : 'dimmed'} fw={700} bare roll />
          </span>
        )}
        <span className="debt-sum-word">
          <Dots
            parts={[
              m.leftFils > 0 ? <TermWords due={own.due} lateDays={own.lateDays} /> : m.totalFils > 0 ? <Text span inherit c="green.7">{t('debt.paidOff')}</Text> : '',
              m.leftFils > 0 && m.totalFils > m.leftFils ? t('debt.ofTotal', { sum: formatAed(m.totalFils, lang, false) }) : '',
              count ? t('months.works', { count }) : '',
              m.open ? t('months.inWork', { count: m.open }) : '',
            ]}
          />
        </span>
      </div>
      <DebtActions
        onPay={m.leftFils > 0 ? () => onPay(m) : undefined}
        onStatement={() => setStating(true)}
        menu={
          <>
            <Menu.Item leftSection={m.locked ? <IconLockOpen size={20} stroke={1.9} /> : <IconLock size={20} stroke={1.9} />} onClick={() => onLock(m)} data-month-lock={m.locked ? 'open' : 'close'}>
              {m.locked ? t('months.unlock') : t('months.lock')}
            </Menu.Item>
            <Menu.Item leftSection={<IconReceipt size={20} stroke={1.9} />} data-route={`/money/payments?side=owed&who=${c}`} onClick={() => navigate(`/money/payments?side=owed&who=${c}`)}>
              {t('debtPays.tile')}
            </Menu.Item>
            <Menu.Item leftSection={<IconUser size={20} stroke={1.9} />} data-route={`/customers/${c}`} onClick={() => navigate(`/customers/${c}`)}>
              {t('debt.customerCard')}
            </Menu.Item>
          </>
        }
      />
      {m.locked && (
        <div className="month-locked" data-month-locked>
          <IconLock size={16} stroke={2.2} aria-hidden />
          <span>{t('months.lockedNote')}</span>
        </div>
      )}
      {m.works.length ? (
        <List className="month-works">
          <FirstRows rows={m.works.map((w) => <WorkRow key={w.key} w={w} view={view} onHistory={onHistory} />)} />
        </List>
      ) : (
        <EmptyState icon={IconCalendarDollar} title={t('months.empty')} />
      )}
      <LazySheet opened={stating}>{(o) => <StatementSheet customerId={c} period={{ from, to }} opened={o} onClose={() => setStating(false)} />}</LazySheet>
    </>
  );
}

/** What is left of a month on its chip: the dirhams, no fils (they are under it). */
const whole = (fils: number, lang: 'ru' | 'en') => (fils < 100 ? formatAed(fils, lang, false) : formatAed(fils - (fils % 100), lang, false).replace(/[.,]00$/, ''));

/** The months side by side at the top of a phone: they stay there while the month under them scrolls; many go sideways, the open one in sight. */
function MonthStrip({ view, shown, onPick }: { view: WorkMonthsView; shown: string; onPick: (month: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const mark = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  useStuck(mark, bar);
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[data-active]');
    if (!row.current || !el) return;
    row.current.scrollTo({ left: el.offsetLeft - (row.current.clientWidth - el.offsetWidth) / 2, behavior: placed.current ? 'smooth' : 'auto' });
    placed.current = true;
  }, [shown]);
  const today = dubaiDate();
  return (
    <>
      <div ref={mark} aria-hidden />
      <div ref={bar} className="job-tabs month-strip-bar">
        <div ref={row} className="month-strip" role="tablist" aria-label={t('months.title')} data-own-swipe data-many={view.months.length > 4 || undefined}>
          {view.months.map((m) => {
            const late = !!view.debtor && monthTerm(view.debtor, m.month, today).late;
            return (
              <button key={m.month} type="button" role="tab" className="month-chip" aria-selected={m.month === shown} data-active={m.month === shown || undefined} data-late={late || undefined} data-work-month={m.month} onClick={() => onPick(m.month)}>
                <b>
                  {monthShort(m.month, lang)}
                  {m.locked && <IconLock size={13} stroke={2.4} className="month-lock" role="img" aria-label={t('months.closed')} />}
                </b>
                <span className="tnum">{m.leftFils > 0 ? whole(m.leftFils, lang) : m.totalFils > 0 ? t('debt.paidOff') : m.open ? t('months.open') : '—'}</span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

/** An invoice from before the app: as printed — its lines and sums (it is a document: looked at, not changed). */
function HistorySheet({ h, opened, onClose }: { h: HistoryInvoice; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal opened={opened} onClose={onClose} title={`${h.number} · ${formatDate(h.date)}`}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {[h.vehicleText, h.plate].filter(Boolean).join(' · ')}
        </Text>
        <List>
          {h.lines.map((l, i) => (
            <ListRow key={i} title={l.description} subtitle={l.qty !== 1 ? `${l.qty} × ${formatAed(l.unitNetFils)}` : undefined} right={<Money fils={l.grossFils} size="sm" />} />
          ))}
          <ListRow title={<Text span c="dimmed" inherit>VAT</Text>} right={<Money fils={h.vatFils} size="sm" c="dimmed" />} />
          <ListRow title={<Text span fw={700} inherit>{t('job.total')}</Text>} right={<Money fils={h.totalFils} fw={700} />} />
        </List>
      </Stack>
    </Modal>
  );
}

export function CustomerMonthsPage() {
  const [params] = useSearchParams();
  const who = params.get('who') ?? '';
  const view = useScreenLiveQuery(async () => (who ? ((await loadWorkMonths(who)) ?? null) : null), [who]);
  if (view === undefined) return <PageSkeleton />;
  if (view === null) return <NotFound />;
  return <CustomerMonths key={view.customer.id} view={view} />;
}

function CustomerMonths({ view }: { view: WorkMonthsView }) {
  const { t } = useTranslation();
  const lang = useLang();
  const desk = useDesk();
  const navigate = useNavigate();
  const { run } = useAction();
  const [params, setParams] = useSearchParams();
  const [pay, setPay] = useState<EntryPreset | null>(null);
  const [history, setHistory] = useState<HistoryInvoice | null>(null);
  // Closed or opened after a question: the month and what is asked of it (kept while the sheet slides away).
  const [asked, setAsked] = useState<{ m: WorkMonth; opened: boolean } | null>(null);
  const id = view.customer.id;
  const today = dubaiDate();
  const months = view.months;
  // One month is always open: the one asked for, else the newest (`monthOpen`) — and it stays open: closed from here, it does not
  // give way to the month going now (v1.154.1: its statement and payment are what is needed next).
  const entered = useRef<string | null>(null);
  const open = monthOpen(months, params.get('month') ?? entered.current, today);
  entered.current ??= open?.month ?? null;
  const shown = open?.month ?? '';
  const pick = (month: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set('month', month);
        return n;
      },
      { replace: true },
    );
  const tap = (month: string) => {
    haptic('selection');
    pick(month);
  };
  const sw = useTabSwipe(
    months.map((m) => m.month),
    shown,
    pick,
  );
  useTabScroll(shown, !desk);
  const setLocked = (month: string, locked: boolean) => setMonthLocked(id, month, locked);
  // v1.154: closing can be taken back (it closed at once, for good — and no invoice of its days could be issued after).
  const close = (m: WorkMonth) =>
    run(async () => {
      await setLocked(m.month, true);
      haptic('success');
      undoToast(`${t('months.closed')} · ${monthName(m.month, lang)}`, t('common.undo'), () => void run(() => setLocked(m.month, false)));
      return true;
    });
  const askOf = (m: WorkMonth) => lockAsk(m, today, (order) => view.jobs.get(order)?.order.vehicleId);
  const onLock = (m: WorkMonth) => (m.locked || askOf(m) ? setAsked({ m, opened: true }) : void close(m));
  const ask = asked && !asked.m.locked ? askOf(asked.m) : null;
  const month = open && (
    <MonthView m={open} view={view} onPay={(m) => setPay({ debt: { customerId: id, months: [m.month] }, amountFils: m.leftFils })} onHistory={setHistory} onLock={onLock} />
  );
  // A job forgotten: New job on this customer, on a day of the month open (not into a closed one).
  const add = `/orders/new?customerId=${id}&day=${open ? dayIn(open.month, today) : today}`;
  return (
    <>
      <PageHeader
        back
        eyebrow={customerName(view.customer) || t('customer.noName')}
        title={t('months.title')}
        right={
          <Button variant="light" leftSection={<IconPlus size={18} />} disabled={open?.locked} data-route={add} onClick={() => navigate(add)} data-months-add>
            {t('months.addShort')}
          </Button>
        }
      />
      {!open ? (
        <EmptyState icon={IconCalendarDollar} title={t('months.empty')} />
      ) : desk ? (
        <>
          <div className="months-total">
            <span>{t('months.owes')}</span>
            <Money fils={view.leftFils} c={view.leftFils > 0 ? undefined : 'teal'} fw={700} roll />
          </div>
          <DeskSplit
            desk
            className="months-split"
            side={
              <List className="months-list">
                {months.map((m) => {
                  const own = view.debtor ? monthTerm(view.debtor, m.month, today) : { lateDays: 0, late: false };
                  const count = m.works.length - m.open;
                  return (
                    <ListRow
                      key={m.month}
                      onClick={() => tap(m.month)}
                      selected={m.month === shown}
                      title={
                        <Text span inherit fw={600} data-work-month={m.month}>
                          {monthName(m.month, lang)}
                          {m.locked && <IconLock size={14} stroke={2.2} className="month-lock" role="img" aria-label={t('months.closed')} />}
                        </Text>
                      }
                      subtitle={<Dots parts={[own.due ? <TermWords due={own.due} lateDays={own.lateDays} /> : m.totalFils > 0 && !m.leftFils ? t('debt.paidOff') : '', count ? t('months.works', { count }) : '', m.open ? t('months.inWork', { count: m.open }) : '', m.works.length ? '' : t('months.empty')]} />}
                      right={m.totalFils > 0 && <Money fils={m.leftFils || m.totalFils} size="sm" c={own.late ? 'red' : m.leftFils ? undefined : 'dimmed'} fw={600} bare />}
                    />
                  );
                })}
              </List>
            }
            main={
              <div className="month-panel" data-month-panel={shown}>
                {month}
              </div>
            }
          />
        </>
      ) : (
        <>
          <MonthStrip view={view} shown={shown} onPick={tap} />
          <div key={shown} ref={sw.panel} className="month-panel" data-month-panel={shown}>
            {month}
          </div>
        </>
      )}
      <SheetFor value={pay} keyboard>{(p, o) => <EntrySheet opened={o} onClose={() => setPay(null)} preset={p} />}</SheetFor>
      <SheetFor value={history}>{(h, o) => <HistorySheet h={h} opened={o} onClose={() => setHistory(null)} />}</SheetFor>
      <ConfirmModal
        opened={!!asked?.opened}
        onClose={() => setAsked((a) => a && { ...a, opened: false })}
        title={asked ? t(asked.m.locked ? 'months.unlockTitle' : 'months.lockTitle', { month: monthWord(asked.m.month, lang) }) : ''}
        confirmLabel={t(asked?.m.locked ? 'months.unlock' : 'months.lock')}
        icon={asked?.m.locked ? <IconLockOpen size={20} /> : <IconLock size={20} />}
        onConfirm={async () => {
          if (!asked) return false;
          if (!asked.m.locked) return close(asked.m);
          return run(async () => {
            await setLocked(asked.m.month, false);
            haptic('light');
            return true;
          });
        }}
      >
        {asked?.m.locked ? (
          t('months.unlockText')
        ) : (
          <Stack gap={6} data-lock-ask={ask?.cars ?? 0}>
            {ask && ask.cars > 0 && <Text fw={600}>{t('months.lockCars', { count: ask.cars })}</Text>}
            {ask?.going && <Text fw={600}>{t('months.lockGoing')}</Text>}
            <Text c="dimmed">{t('months.lockAfter')}</Text>
          </Stack>
        )}
      </ConfirmModal>
    </>
  );
}
