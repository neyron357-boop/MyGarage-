import { Button, Checkbox, Group, SegmentedControl, TextInput } from '@mantine/core';
import { IconBrandWhatsapp, IconCalendarMonth, IconCash, IconFileInvoice, IconFileZip, IconHandStop, IconLayoutGrid, IconReceipt, IconSearch, IconTable, IconUser, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { dubaiDate, formatDate, monthLong } from '../../domain/dates';
import { AGE_BUCKETS, agesOf, debtorMatches, EARLIER, gridCell, gridColumns, monthPick, passes, payPlan, pickedDue, toggleMonth, type DebtFilter, type DebtItem, type DebtorView } from '../../domain/debtDesk';
import { creditMonths, creditSince, spread, type Creditor } from '../../domain/debts';
import type { LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { expenseNoteLine } from '../../domain/paperLines';
import { formatPhone } from '../../domain/phone';
import { formatPlate } from '../../domain/plates';
import type { Customer, ExpenseMethod, PayMethod } from '../../domain/types';
import { loadCustomerDebtPays } from '../../services/account';
import { debtInvoicesZip } from '../../services/debtDocs';
import { loadDebtDesk, promiseOpen, restoreDebtPromise, setDebtPromise, type LastPay } from '../../services/debtDesk';
import { paySupplier, type CompanyDebt } from '../../services/debts';
import { addIncome } from '../../services/ledger';
import { removeEntry } from '../../services/entries';
import { updateCustomer } from '../../services/customers';
import { openWhatsApp } from '../../services/messages';
import { waReady } from '../../services/whatsapp';
import { DataTable, type Column } from '../../ui/DataTable';
import { AheadPill, DayPill } from '../../ui/DateFields';
import { EmptyState, Money, MoneyInput, PageSkeleton, PersonAvatar, undoToast } from '../../ui/components';
import { useDeskHotkeys } from '../../ui/desk';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { shareOrDownload } from '../../ui/share';
import { useWaSel } from '../../ui/waSel';
import { CreditSheet, customerName, payBy, remindDebt, undoCredit, useCategoryName } from './Debts';
import { EntryDetails, useCategoryLabel } from './LedgerTab';
import { PursePicker, wayLabel } from './MoneyEntry';
import { LenderSheet } from './OwedTo';
import { StatementSheet } from './Statement';

/*
 * «Долги» on a PC (v1.56, the debts audit 05/12 — https://claude.ai/artifact/L7hYHzCovAQEc1GB4s8gZc, packages Д1–Д3, Д7, Д8; the
 * owner: «хочется лёгкости анализа данных, финансов, редактирования, формирования отчётов… особенно на ПК»; «Делай все»): a work
 * place, not cards one under another. The two sides as a switch; for the debtors — the four figures (owed, past its term, collected
 * this month, what the garage owes), the debt by how long past its term as a bar (a part of it filters the table), the quick
 * filters, the table of debtors (its aging in columns, the last payment) or the grid «клиент × месяц»; the one picked opens in the
 * panel beside it — its months and invoices one under another with boxes to pick, its payments, its terms of payment (changed
 * there), a promise to pay, and the payment itself written there: what it pays and what it leaves, seen before it is written.
 * Whom the garage owes — a table and a panel the same way.
 *
 * What is owed and in what order a sum pays — the same as always (domain/debtDesk.ts over domain/debts.ts); money is written
 * only by the services («Оплата долга» — `addIncome` → `addDebtPayment`; a credit — `paySupplier`), with «Отменить».
 * The phone keeps its cards (Debts.tsx): nothing here is drawn on it.
 */

type Side = 'owed' | 'owe';
type View = 'table' | 'grid';
const FILTERS: DebtFilter[] = ['all', 'late', 'company', 'person', 'promised'];
const LOOSE = 'loose';

/** Days past its term, in words («20 д»). */
const lateWords = (t: (k: string, o?: Record<string, unknown>) => string, n: number) => (n > 0 ? t('debtDesk.days', { n }) : '');

/** The way a debt is paid offered first: as its last payment, else a company — a transfer, a person — cash. */
function firstWay(v: DebtorView, last?: LastPay): PayMethod {
  if (last && (last.method === 'cash' || last.method === 'card' || last.method === 'transfer')) return last.method;
  return v.company ? 'transfer' : 'cash';
}

/** A customer's terms of payment in a few words: on account by its pay day, or at once. */
export function termsWords(t: (k: string, o?: Record<string, unknown>) => string, v: Pick<DebtorView, 'company' | 'billing' | 'payDay'>): string {
  const who = t(v.company ? 'debtDesk.company' : 'debtDesk.person');
  const how = v.billing === 'month' ? (v.payDay >= 31 ? t('debtDesk.billingMonthLast') : t('debtDesk.billingMonth', { day: v.payDay })) : t('debtDesk.billingNow');
  return `${who} · ${how}`;
}

export function DebtsDesk() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const side: Side = params.get('side') === 'owe' ? 'owe' : 'owed';
  const view: View = params.get('view') === 'grid' ? 'grid' : 'table';
  const who = params.get('who') ?? '';
  const set = (patch: Record<string, string>) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
        return n;
      },
      { replace: true },
    );
  const today = dubaiDate();
  const data = useScreenLiveQuery(async () => {
    const [desk, cats] = await Promise.all([loadDebtDesk(today), db.expenseCategories.toArray()]);
    return { ...desk, cats };
  }, [today]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<DebtFilter>('all');
  const search = useRef<HTMLInputElement>(null);
  // F — the search of this screen («/» and Ctrl K are the search of the whole app).
  useDeskHotkeys([['f', () => search.current?.focus()]]);
  if (!data) return <PageSkeleton />;
  const owed = data.views.reduce((a, v) => a + v.totalFils, 0);
  const owe = data.creditors.reduce((a, c) => a + c.leftFils, 0) + data.loose.reduce((a, d) => a + d.leftFils, 0);
  const owing = data.creditors.length + (data.loose.length ? 1 : 0);
  return (
    <div className="ddesk" data-debts-desk={side}>
      <div className="ddesk-bar">
        <div className="ddesk-sides" role="tablist" aria-label={t('money.debts')}>
          {(
            [
              ['owed', t('debt.owed'), owed, data.views.length, 'red'],
              ['owe', t('debt.weOwe'), owe, owing, 'orange'],
            ] as const
          ).map(([key, label, fils, n, color]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={side === key}
              className="ddesk-side"
              data-active={side === key || undefined}
              data-side={key}
              onClick={() => {
                set({ side: key, who: '' });
                setQ('');
                setFilter('all');
              }}
            >
              <span className="ddesk-side-label">
                {label}
                {n > 0 && <span className="count">{n}</span>}
              </span>
              <Money fils={fils} c={fils > 0 ? (color === 'red' ? 'red' : 'orange.7') : undefined} fw={700} roll />
            </button>
          ))}
        </div>
        <TextInput
          ref={search}
          className="ddesk-search"
          leftSection={<IconSearch size={16} />}
          rightSection={<kbd className="ddesk-kbd">F</kbd>}
          rightSectionPointerEvents="none"
          placeholder={t(side === 'owed' ? 'debtDesk.search' : 'debtDesk.searchOwe')}
          aria-label={t(side === 'owed' ? 'debtDesk.search' : 'debtDesk.searchOwe')}
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') (setQ(''), e.currentTarget.blur());
            // ↓ from the search — into the table's rows.
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              document.querySelector<HTMLElement>('.ddesk-main tr[data-row]')?.focus();
            }
          }}
          autoComplete="off"
          data-debts-search
        />
        <Group gap={8} wrap="nowrap" className="ddesk-tools">
          <Button variant="default" leftSection={<IconReceipt size={17} />} data-route={`/money/payments?side=${side}`} onClick={() => navigate(`/money/payments?side=${side}`)} data-debt-payments>
            {t('debtPays.title')}
          </Button>
        </Group>
      </div>
      {side === 'owed' ? (
        <OwedDesk views={data.views} last={data.last} collected={data.collected} owe={owe} q={q} filter={filter} setFilter={setFilter} view={view} setView={(v) => set({ view: v === 'table' ? '' : v })} who={who} setWho={(id) => set({ who: id })} onOwe={() => set({ side: 'owe', who: '' })} />
      ) : (
        <OweDesk creditors={data.creditors} loose={data.loose} cats={data.cats} q={q} who={who} setWho={(id) => set({ who: id })} />
      )}
    </div>
  );
}

/* ---------------- Нам должны ---------------- */

function OwedDesk({
  views,
  last,
  collected,
  owe,
  q,
  filter,
  setFilter,
  view,
  setView,
  who,
  setWho,
  onOwe,
}: {
  views: DebtorView[];
  last: Map<string, LastPay>;
  collected: { fils: number; count: number; month: string };
  owe: number;
  q: string;
  filter: DebtFilter;
  setFilter: (f: DebtFilter) => void;
  view: View;
  setView: (v: View) => void;
  who: string;
  setWho: (id: string) => void;
  onOwe: () => void;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const [focusMonth, setFocusMonth] = useState<string | null>(null);
  const all = agesOf(views);
  const total = all.reduce((a, b) => a + b, 0);
  const late = all[1] + all[2] + all[3];
  const found = views.filter((v) => debtorMatches(v, q));
  const shown = found.filter((v) => passes(v, filter));
  // The one open in the panel: picked, else the first of the table (the longest past its term).
  const ordered = useMemo(() => [...shown].sort((a, b) => b.lateDays - a.lateDays || b.totalFils - a.totalFils), [shown]);
  const picked = ordered.find((v) => v.id === who) ?? views.find((v) => v.id === who) ?? ordered[0];
  // The first shown is the one picked from then on: a payment that makes another the longest past its term does not move the panel.
  useEffect(() => {
    if (picked && picked.id !== who) setWho(picked.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked?.id, who]);
  const promised = (v: DebtorView) => promiseOpen(v.customer.debtPromise, last.get(v.id));
  const count = (f: DebtFilter) => found.filter((v) => (f === 'promised' ? promised(v) : passes(v, f))).length;
  const pick = (id: string, month?: string) => {
    setWho(id);
    setFocusMonth(month ?? null);
    haptic('selection');
  };
  // Beside the panel the table has ~700 px: the name with how late and its terms under it, the three overdue ages, the total, the
  // last payment («В срок» is on the bar above; how many invoices — in the panel).
  const columns: Column<DebtorView>[] = [
    {
      key: 'who',
      label: t('debtDesk.col.who'),
      cell: (v) => (
        <div className="ddesk-who-text">
          <span className="ddesk-name">{customerName(v.customer) || t('customer.noName')}</span>
          <span className="ddesk-sub">
            {v.lateDays > 0 && (
              <span className="ddesk-late">
                {t('debt.lateDays', { n: v.lateDays })}
                {' · '}
              </span>
            )}
            {promised(v) ? (
              <span className="ddesk-promise" data-late={v.customer.debtPromise!.day < dubaiDate() || undefined}>
                {t('debtDesk.promiseOn', { date: formatDate(v.customer.debtPromise!.day).slice(0, 5) })}
              </span>
            ) : (
              termsWords(t, v)
            )}
          </span>
        </div>
      ),
      sort: (v) => v.lateDays * 1e12 + v.totalFils,
      desc: true,
    },
    ...([1, 2, 3] as const).map(
      (b): Column<DebtorView> => ({
        key: `age${b}`,
        label: t(`debtDesk.age${b}`),
        cell: (v) => (v.ages[b] ? <Money fils={v.ages[b]} bare c={b === 3 ? 'red' : b === 2 ? 'orange.7' : undefined} fw={b === 3 ? 600 : 500} /> : <span className="ddesk-nil">—</span>),
        sort: (v) => v.ages[b],
        desc: true,
        align: 'right',
        width: 96,
        nowrap: true,
      }),
    ),
    { key: 'total', label: t('debtDesk.col.total'), cell: (v) => <Money fils={v.totalFils} bare fw={700} c={v.lateFils ? 'red' : undefined} />, sort: (v) => v.totalFils, desc: true, align: 'right', width: 112, nowrap: true },
    {
      key: 'last',
      label: t('debtDesk.col.lastPay'),
      cell: (v) => {
        const l = last.get(v.id);
        return l ? (
          <span className="ddesk-last">
            {formatDate(l.date).slice(0, 5)} · {formatAed(l.amountFils, lang, false)}
          </span>
        ) : (
          <span className="ddesk-nil">—</span>
        );
      },
      sort: (v) => last.get(v.id)?.date ?? '',
      desc: true,
      align: 'right',
      width: 124,
      muted: true,
      nowrap: true,
    },
  ];
  return (
    <>
      {/* The four figures: what is owed, how much of it past its term, collected this month, what the garage owes. */}
      <div className="ddesk-kpis">
        <div className="ddesk-kpi">
          <span className="eyebrow">{t('debt.owed')}</span>
          <Money fils={total} fw={700} roll />
          <span className="ddesk-kpi-hint">{t('debt.clientsN', { count: views.length })}</span>
        </div>
        <button type="button" className="ddesk-kpi" data-active={filter === 'late' || undefined} onClick={() => setFilter(filter === 'late' ? 'all' : 'late')} data-kpi-late>
          <span className="eyebrow">{t('debtDesk.late')}</span>
          <Money fils={late} fw={700} c={late ? 'red' : undefined} roll />
          <span className="ddesk-kpi-hint">{total ? t('debtDesk.lateShare', { pct: Math.round((late / total) * 100) }) : ''}</span>
        </button>
        <button type="button" className="ddesk-kpi" data-route="/money/payments?side=owed" onClick={() => navigate('/money/payments?side=owed')} data-kpi-collected>
          <span className="eyebrow">{t('debtDesk.collected', { month: monthLong(collected.month, lang) })}</span>
          <Money fils={collected.fils} fw={700} c={collected.fils ? 'green.7' : undefined} roll />
          <span className="ddesk-kpi-hint">{t('debtPays.count', { count: collected.count })}</span>
        </button>
        <button type="button" className="ddesk-kpi" onClick={onOwe}>
          <span className="eyebrow">{t('debt.weOwe')}</span>
          <Money fils={owe} fw={700} c={owe ? 'orange.7' : undefined} roll />
          <span className="ddesk-kpi-hint">{t('debtDesk.toSide')}</span>
        </button>
      </div>
      {/* The debt by how long past its term: a part of the bar — only those who owe in it. */}
      {total > 0 && (
        <div className="ddesk-ages" role="group" aria-label={t('debtDesk.agesTitle')}>
          <div className="ddesk-ages-bar" aria-hidden>
            {AGE_BUCKETS.map((b) => (all[b] ? <span key={b} data-b={b} style={{ flexGrow: all[b] }} /> : null))}
          </div>
          <div className="ddesk-ages-legend">
            {AGE_BUCKETS.map((b) => (
              <button key={b} type="button" className="ddesk-age" data-b={b} data-active={filter === `age${b}` || undefined} disabled={!all[b]} onClick={() => setFilter(filter === `age${b}` ? 'all' : `age${b}`)} data-age={b}>
                <i aria-hidden />
                <span>{t(`debtDesk.age${b}`)}</span>
                <Money fils={all[b]} bare fw={600} />
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="ddesk-filters">
        <div className="ddesk-chips" role="radiogroup" aria-label={t('debtDesk.filterTitle')}>
          {FILTERS.map((f) => {
            const n = count(f);
            if (f !== 'all' && !n && filter !== f) return null;
            return (
              <button key={f} type="button" role="radio" aria-checked={filter === f} className="chip" data-active={filter === f} data-filter={f} onClick={() => setFilter(f)}>
                {t(`debtDesk.filter.${f}`)}
                <span className="chip-note">{n}</span>
              </button>
            );
          })}
          {filter.startsWith('age') && (
            <button type="button" role="radio" aria-checked className="chip" data-active onClick={() => setFilter('all')}>
              {t(`debtDesk.${filter}`)}
              <IconX size={14} aria-hidden />
            </button>
          )}
        </div>
        <SegmentedControl
          size="sm"
          value={view}
          onChange={(v) => setView(v as View)}
          data={[
            { value: 'table', label: <Group gap={6} wrap="nowrap"><IconTable size={16} />{t('debtDesk.view.table')}</Group> },
            { value: 'grid', label: <Group gap={6} wrap="nowrap"><IconLayoutGrid size={16} />{t('debtDesk.view.grid')}</Group> },
          ]}
          data-debts-view
        />
      </div>
      <div className="ddesk-split">
        <div className="ddesk-main">
          {view === 'table' ? (
            <DataTable
              rows={ordered}
              columns={columns}
              rowKey={(v) => v.id}
              onRow={(v) => pick(v.id)}
              rowOn={(v) => v.id === picked?.id}
              sortId="debts.desk"
              label={t('debt.owed')}
              empty={<EmptyState title={views.length ? t('debtDesk.noFound') : t('debt.none')} />}
            />
          ) : (
            <DebtGrid views={ordered} picked={picked?.id} onPick={pick} />
          )}
        </div>
        <aside className="ddesk-panel" aria-label={picked ? customerName(picked.customer) : undefined}>
          {picked ? <DebtorPanel key={picked.id} v={picked} last={last.get(picked.id)} focusMonth={focusMonth} /> : <EmptyState title={t('debt.none')}>{t('debt.noneHint')}</EmptyState>}
        </aside>
      </div>
    </>
  );
}

/** The customers by month (v1.56, Д1): a row a customer, a column a month — what it owes of that month, red once past its term. */
function DebtGrid({ views, picked, onPick }: { views: DebtorView[]; picked?: string; onPick: (id: string, month?: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const columns = gridColumns(views);
  const sums = columns.map((c) => views.reduce((a, v) => a + gridCell(v, c, columns).dueFils, 0));
  if (!views.length) return <EmptyState title={t('debtDesk.noFound')} />;
  return (
    <div className="dt ddesk-grid">
      <table aria-label={t('debtDesk.view.grid')}>
        <thead>
          <tr>
            <th scope="col">{t('debtDesk.col.who')}</th>
            {columns.map((c) => (
              <th key={c} scope="col" data-align="right">
                {c === EARLIER ? t('debtDesk.earlier') : monthLong(c, lang)}
              </th>
            ))}
            <th scope="col" data-align="right">
              {t('debtDesk.col.total')}
            </th>
          </tr>
        </thead>
        <tbody>
          {views.map((v) => (
            <tr key={v.id} data-row="" aria-selected={v.id === picked} tabIndex={0} onClick={() => onPick(v.id)} onKeyDown={(e) => e.key === 'Enter' && onPick(v.id)}>
              <td>
                <span className="ddesk-name">{customerName(v.customer) || t('customer.noName')}</span>
              </td>
              {columns.map((c) => {
                const cell = gridCell(v, c, columns);
                return (
                  <td key={c} data-align="right" data-nowrap>
                    {cell.dueFils ? (
                      <button
                        type="button"
                        className="ddesk-cell"
                        data-late={cell.late || undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          onPick(v.id, cell.months[cell.months.length - 1]);
                        }}
                      >
                        {formatAed(cell.dueFils, lang, false)}
                      </button>
                    ) : (
                      <span className="ddesk-nil">—</span>
                    )}
                  </td>
                );
              })}
              <td data-align="right" data-nowrap>
                <Money fils={v.totalFils} bare fw={700} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>{t('debtDesk.col.total')}</td>
            {sums.map((s, i) => (
              <td key={columns[i]} data-align="right" data-nowrap>
                {s ? formatAed(s, lang, false) : '—'}
              </td>
            ))}
            <td data-align="right" data-nowrap>
              <Money fils={sums.reduce((a, b) => a + b, 0)} bare fw={700} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ---------------- The debtor's panel ---------------- */

type PanelTab = 'invoices' | 'pays';

function DebtorPanel({ v, last, focusMonth }: { v: DebtorView; last?: LastPay; focusMonth: string | null }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const [tab, setTab] = useState<PanelTab>('invoices');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState(false);
  const [stating, setStating] = useState(false);
  const [terms, setTerms] = useState(false);
  const name = customerName(v.customer) || t('customer.noName');
  const waOn = useWaSel(waReady);
  const to = v.customer.whatsapp || v.customer.phone;
  const root = useRef<HTMLDivElement>(null);
  // A month tapped in the grid: brought into view.
  useEffect(() => {
    if (!focusMonth) return;
    root.current?.querySelector(`[data-panel-month="${focusMonth}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [focusMonth]);
  // What was picked and is paid off since (or gone) is let go.
  const keys = new Set(v.items.map((i) => i.key));
  const on = new Set([...picked].filter((k) => keys.has(k)));
  const pickedSum = pickedDue(v, on);
  const toggle = (key: string) => {
    const n = new Set(on);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    setPicked(n);
    haptic('selection');
  };
  const promise = promiseOpen(v.customer.debtPromise, last) ? v.customer.debtPromise : undefined;
  const today = dubaiDate();
  return (
    <div className="ddesk-p" ref={root} data-debtor-panel={v.id}>
      <div className="ddesk-p-head">
        <PersonAvatar name={name} company={v.company} size={44} />
        <div className="ddesk-p-id">
          <button type="button" className="ddesk-p-name" data-route={`/customers/${v.id}`} onClick={() => navigate(`/customers/${v.id}`)}>
            {name}
          </button>
          <span className="ddesk-sub">
            {[v.customer.phone ? formatPhone(v.customer.phone) : '', v.customer.trn ? `TRN ${v.customer.trn}` : ''].filter(Boolean).join(' · ')}
          </span>
        </div>
      </div>
      {/* What it owes: how much past its term, its last payment. */}
      <div className="ddesk-p-sum">
        <span className="eyebrow">{t('debtDesk.owes')}</span>
        <Money fils={v.totalFils} fw={700} c={v.lateFils ? 'red' : undefined} display roll />
        <span className="ddesk-sub">
          {[v.lateFils ? t('debtDesk.lateOf', { sum: formatAed(v.lateFils, lang) }) + (v.lateDays ? ` · ${lateWords(t, v.lateDays)}` : '') : '', last ? t('debtDesk.lastPay', { date: formatDate(last.date), sum: formatAed(last.amountFils, lang) }) : t('debtDesk.neverPaid')].filter(Boolean).join(' · ')}
        </span>
      </div>
      {/* Its terms of payment, changed here. */}
      <div className="ddesk-p-row">
        <span className="ddesk-p-label">{t('debtDesk.terms')}</span>
        <span className="ddesk-p-value" data-debtor-terms>
          {termsWords(t, v)}
        </span>
        <Button variant="subtle" size="compact-sm" onClick={() => setTerms((x) => !x)} aria-expanded={terms} data-terms-edit>
          {t('debtDesk.change')}
        </Button>
      </div>
      <Fold open={terms}>
        <TermsEditor c={v.customer} company={v.company} onDone={() => setTerms(false)} />
      </Fold>
      <PromiseRow c={v.customer} promise={promise} today={today} />
      <div className="ddesk-p-actions">
        <Button leftSection={<IconCash size={18} />} color="green" onClick={() => (setPaying(true), setTab('invoices'))} data-debtor-pay>
          {t('debt.take')}
        </Button>
        <Button variant="default" leftSection={<IconFileInvoice size={17} />} onClick={() => setStating(true)} data-debtor-statement>
          {t('debt.statement')}
        </Button>
        {waOn && to && (
          <Button variant="default" leftSection={<IconBrandWhatsapp size={17} />} loading={busy} onClick={() => void run(() => remindDebt(v.customer, v.totalFils, name))} data-debt-remind>
            {t('debt.remind')}
          </Button>
        )}
        <Button variant="default" leftSection={<IconCalendarMonth size={17} />} data-route={`/money/months?who=${v.id}`} onClick={() => navigate(`/money/months?who=${v.id}`)} data-debtor-months>
          {t('months.tile')}
        </Button>
        {v.items.some((i) => i.orderId) && (
          <Button variant="default" leftSection={<IconFileZip size={17} />} loading={busy} onClick={() => void run(async () => shareOrDownload(await debtInvoicesZip(v.id)))}>
            {t('debt.zip')}
          </Button>
        )}
      </div>
      {paying && <PayForm v={v} last={last} picked={[...on]} onDone={() => (setPaying(false), setPicked(new Set()))} onCancel={() => setPaying(false)} />}
      <SegmentedControl
        fullWidth
        size="sm"
        value={tab}
        onChange={(x) => setTab(x as PanelTab)}
        data={[
          { value: 'invoices', label: `${t('debtDesk.tabInvoices')} · ${v.count}` },
          { value: 'pays', label: t('debtDesk.tabPays') },
        ]}
        data-panel-tabs
      />
      {tab === 'invoices' ? (
        <>
          <div className="ddesk-months">
            {v.months.map((m) => {
              const state = monthPick(m, on);
              const behind = m.lateDays > 0;
              return (
                <div key={m.month} className="ddesk-month" data-panel-month={m.month} data-focus={focusMonth === m.month || undefined}>
                  <div className="ddesk-month-head">
                    <Checkbox
                      size="sm"
                      checked={state === 'all'}
                      indeterminate={state === 'some'}
                      onChange={() => (setPicked(toggleMonth(m, on)), haptic('selection'))}
                      aria-label={monthLong(m.month, lang)}
                      data-pick-month={m.month}
                    />
                    <span className="ddesk-month-name">{monthLong(m.month, lang)}</span>
                    {m.term ? (
                      <span className="ddesk-term" data-late={behind || undefined} data-debt-term={behind ? 'late' : 'due'}>
                        {behind ? t('debt.lateDays', { n: m.lateDays }) : t('debt.until', { date: formatDate(m.term).slice(0, 5) })}
                      </span>
                    ) : null}
                    <Money fils={m.dueFils} bare fw={600} c={behind ? 'red' : undefined} />
                  </div>
                  {m.items.map((i) => (
                    <InvoiceRow key={i.key} i={i} on={on.has(i.key)} onToggle={() => toggle(i.key)} showTerm={!m.term} />
                  ))}
                </div>
              );
            })}
          </div>
          {paying ? null : (
            <div className="ddesk-p-foot" data-picked={on.size || undefined}>
              {on.size ? (
                <>
                  <span className="ddesk-picked">
                    {t('debtDesk.picked', { n: on.size, sum: formatAed(pickedSum, lang) })}
                    <Button variant="subtle" size="compact-xs" onClick={() => setPicked(new Set())}>
                      {t('debtDesk.clear')}
                    </Button>
                  </span>
                  <Group gap={8} wrap="nowrap">
                    <Button variant="default" leftSection={<IconFileInvoice size={17} />} onClick={() => setStating(true)} data-picked-statement>
                      {t('debt.statement')}
                    </Button>
                    <Button color="green" leftSection={<IconCash size={18} />} onClick={() => setPaying(true)} data-picked-pay>
                      {t('debtDesk.payPicked')}
                    </Button>
                  </Group>
                </>
              ) : (
                <span className="ddesk-sub">{t('debtDesk.pickHint')}</span>
              )}
            </div>
          )}
        </>
      ) : (
        <DebtorPays customerId={v.id} />
      )}
      <LazySheet opened={stating}>{(o) => <StatementSheet customerId={v.id} opened={o} onClose={() => setStating(false)} keys={on.size ? [...on] : undefined} />}</LazySheet>
    </div>
  );
}

/** An invoice owed on: its day, number (a job — opened), car, what it came to, what was paid, what is left. */
function InvoiceRow({ i, on, onToggle, showTerm }: { i: DebtItem; on: boolean; onToggle: () => void; showTerm: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const car = i.vehicle ? [`${i.vehicle.make} ${i.vehicle.model}`.trim(), formatPlate(i.vehicle.plate, lang)].filter(Boolean).join(' · ') : (i.plateText ?? '');
  const number = i.number ?? (i.jobNo !== undefined ? `№${i.jobNo}` : '');
  const paid = i.totalFils - i.dueFils;
  return (
    <div className="ddesk-inv" data-on={on || undefined} data-invoice={i.key}>
      <Checkbox size="sm" checked={on} onChange={onToggle} aria-label={number || formatDate(i.date)} data-pick-invoice={i.key} />
      <span className="ddesk-inv-day">{formatDate(i.date).slice(0, 5)}</span>
      <span className="ddesk-inv-what">
        {i.orderId ? (
          <button type="button" className="ddesk-link" data-route={`/orders/${i.orderId}`} onClick={() => navigate(`/orders/${i.orderId}`)}>
            {number}
          </button>
        ) : (
          <span>{number}</span>
        )}
        <span className="ddesk-sub">
          {[car, !i.orderId ? t('months.before') : '', showTerm && i.term ? (i.lateDays ? t('debt.lateDays', { n: i.lateDays }) : t('debt.until', { date: formatDate(i.term).slice(0, 5) })) : ''].filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className="ddesk-inv-sum">
        <Money fils={i.dueFils} bare fw={600} c={i.lateDays ? 'red' : undefined} />
        {paid > 0 && <span className="ddesk-sub">{t('debt.ofTotal', { sum: formatAed(i.totalFils, lang, false) })}</span>}
      </span>
    </div>
  );
}

/**
 * A payment of the debt written in the panel (v1.56, Д3): the sum — the invoices picked, else all of it; the way — as last time;
 * the day; and before it is written, where it goes, what is left after, the months it closes. Enter writes it; «Отменить» after.
 */
function PayForm({ v, last, picked, onDone, onCancel }: { v: DebtorView; last?: LastPay; picked: string[]; onDone: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction({ exclusive: true });
  const offered = picked.length ? pickedDue(v, new Set(picked)) : v.totalFils;
  const [amount, setAmount] = useState<number | undefined>(offered);
  const [method, setMethod] = useState<ExpenseMethod>(firstWay(v, last));
  const [date, setDate] = useState(dubaiDate());
  // The invoices picked change — the sum follows while it is what they owe (a sum typed over it stays).
  const was = useRef(offered);
  useEffect(() => {
    if (amount === was.current) setAmount(offered);
    was.current = offered;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offered]);
  const plan = payPlan(v, amount ?? 0, picked);
  const way = method === 'credit' ? 'cash' : method;
  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (!amount || busy) return;
    void run(async () => {
      const inc = await addIncome({ date, category: 'debt', amountFils: amount, method: way, customerId: v.id, keys: picked.length ? picked : undefined });
      haptic('success');
      onDone();
      undoToast(`${t('debtDesk.saved', { sum: formatAed(amount, lang) })} · ${wayLabel(t, way, 'in')}`, t('common.undo'), () => void removeEntry({ source: 'income', id: inc.id }));
    });
  };
  const shown = plan.parts.slice(0, 6);
  return (
    <form className="ddesk-pay" onSubmit={save} data-debt-pay-form>
      <div className="ddesk-pay-head">
        <span className="group-title">{t('debt.take')}</span>
        <Button variant="subtle" size="compact-sm" onClick={onCancel} type="button">
          {t('common.cancel')}
        </Button>
      </div>
      <MoneyInput label={t('common.amount')} value={amount} onChange={setAmount} big autoFocus />
      {amount !== v.totalFils && (
        <Button variant="light" size="compact-sm" radius="xl" type="button" onClick={() => setAmount(v.totalFils)} data-pay-all className="ddesk-pay-all">
          {t('payment.fullDue')} · {formatAed(v.totalFils, lang)}
        </Button>
      )}
      <PursePicker value={method} onChange={setMethod} kind="in" />
      <Group gap="xs">
        <DayPill value={date} onChange={setDate} />
      </Group>
      {/* Where it goes, before it is written. */}
      {amount ? (
        <div className="ddesk-plan" data-pay-plan>
          <span className="ddesk-p-label">{t('debtDesk.plan')}</span>
          {shown.map((p) => (
            <div key={p.item.key} className="ddesk-plan-row" data-whole={p.whole || undefined}>
              <span>
                {p.item.number ?? (p.item.jobNo !== undefined ? `№${p.item.jobNo}` : formatDate(p.item.date))}
                <span className="ddesk-sub"> · {monthLong(p.item.month, lang)}</span>
              </span>
              <span>
                {formatAed(p.amountFils, lang, false)}
                {p.whole ? <span className="ddesk-closed"> ✓</span> : <span className="ddesk-sub"> {t('debt.ofTotal', { sum: formatAed(p.item.dueFils, lang, false) })}</span>}
              </span>
            </div>
          ))}
          {plan.parts.length > shown.length && <span className="ddesk-sub">+{plan.parts.length - shown.length}</span>}
          <div className="ddesk-plan-after">
            <span data-pay-after>{plan.leftFils ? t('debtDesk.after', { sum: formatAed(plan.leftFils, lang) }) : t('debtDesk.afterNone')}</span>
            {plan.closes.length > 0 && <span className="ddesk-sub">{t('debtDesk.closes', { months: plan.closes.map((m) => monthLong(m, lang)).join(', ') })}</span>}
            {plan.restFils > 0 && <span className="ddesk-over">{t('debtDesk.over', { sum: formatAed(plan.restFils, lang) })}</span>}
          </div>
        </div>
      ) : null}
      <Button type="submit" size="md" color="green" leftSection={<IconCash size={18} />} loading={busy} disabled={!amount} data-debt-pay-save>
        {payBy(t, way)}
        {amount ? ` · ${formatAed(amount, lang)}` : ''}
      </Button>
    </form>
  );
}

/** A customer's terms of payment (v1.53) changed in the panel: on account or at once, and the day of the month. With «Отменить». */
function TermsEditor({ c, company, onDone }: { c: Customer; company: boolean; onDone: () => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const billing = c.billing ?? (company ? 'month' : 'now');
  const payDay = c.payDay ?? 15;
  const save = (patch: Pick<Customer, 'billing' | 'payDay'>) =>
    void run(async () => {
      const before = { billing: c.billing, payDay: c.payDay };
      await updateCustomer(c.id, patch);
      haptic('selection');
      undoToast(t('debtDesk.termsSaved'), t('common.undo'), () => void updateCustomer(c.id, before));
    });
  return (
    <div className="ddesk-terms" data-terms-editor>
      <SegmentedControl
        size="sm"
        value={billing}
        onChange={(b) => save({ billing: b as Customer['billing'], payDay })}
        data={[
          { value: 'now', label: t('status.billingNow') },
          { value: 'month', label: t('status.billingMonth') },
        ]}
      />
      {billing === 'month' && (
        <div className="chip-row" role="radiogroup" aria-label={t('status.payDay')}>
          {[10, 15, 20, 25, 31].map((d) => (
            <button key={d} type="button" role="radio" aria-checked={payDay === d} className="chip" data-active={payDay === d} onClick={() => save({ billing, payDay: d })} data-pay-day={d}>
              {d === 31 ? t('status.payDayLast') : t('status.payDayN', { n: d })}
            </button>
          ))}
        </div>
      )}
      <Button variant="subtle" size="compact-sm" onClick={onDone}>
        {t('common.done')}
      </Button>
    </div>
  );
}

/**
 * «Обещал оплатить» (v1.56, Д8): the day the customer said it would pay, and a word of it. Only a note — it says itself in
 * «Сегодня» from that day while the debt is unpaid, and goes once a payment of the debt comes after it.
 */
function PromiseRow({ c, promise, today }: { c: Customer; promise?: Customer['debtPromise']; today: string }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const [note, setNote] = useState(promise?.note ?? '');
  useEffect(() => setNote(promise?.note ?? ''), [promise?.note]);
  const put = (p: { day: string; note?: string } | null, words: string) =>
    void run(async () => {
      const before = await setDebtPromise(c.id, p);
      haptic('selection');
      undoToast(words, t('common.undo'), () => void restoreDebtPromise(c.id, before));
    });
  const late = !!promise && promise.day < today;
  return (
    <div className="ddesk-p-row ddesk-promise-row" data-promise={promise ? (late ? 'late' : 'on') : undefined}>
      <span className="ddesk-p-label">
        <IconHandStop size={15} aria-hidden /> {t('debtDesk.promise')}
      </span>
      <AheadPill value={promise?.day} onChange={(day) => put({ day, note: promise?.note }, t('debtDesk.promiseSaved'))} label={t('debtDesk.promiseWhen')} placeholder={t('debtDesk.promiseSet')} state={promise ? (late ? 'past' : promise.day === today ? 'soon' : 'later') : undefined} />
      {promise && (
        <>
          <TextInput
            className="ddesk-promise-note"
            size="sm"
            placeholder={t('debtDesk.promiseNote')}
            aria-label={t('debtDesk.promiseNote')}
            value={note}
            onChange={(e) => setNote(e.currentTarget.value)}
            onBlur={() => note.trim() !== (promise.note ?? '') && put({ day: promise.day, note }, t('debtDesk.promiseSaved'))}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          <Button variant="subtle" color="gray" size="compact-sm" onClick={() => put(null, t('debtDesk.promiseRemoved'))} data-promise-remove>
            {t('debtDesk.promiseRemove')}
          </Button>
        </>
      )}
    </div>
  );
}

/** The customer's debt payments: when, how much, how, for which months, what was owed after; a click opens it in the book. */
function DebtorPays({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const data = useScreenLiveQuery(async () => {
    const [rows, cats] = await Promise.all([loadCustomerDebtPays(customerId), db.expenseCategories.toArray()]);
    return { rows, cats };
  }, [customerId]);
  const label = useCategoryLabel(data?.cats);
  const [open, setOpen] = useState<LedgerEntry | null>(null);
  if (!data) return <PageSkeleton variant="detail" />;
  if (!data.rows.length) return <EmptyState title={t('debtDesk.noPays')} />;
  return (
    <div className="ddesk-pays" data-debtor-pays>
      {data.rows.map((r) => (
        <button key={`${r.source}:${r.id}`} type="button" className="ddesk-pay-row" onClick={() => r.entry && setOpen(r.entry)} disabled={!r.entry}>
          <span className="ddesk-inv-day">{formatDate(r.date).slice(0, 5)}</span>
          <span className="ddesk-inv-what">
            <span>{r.months.map((m) => monthLong(m, lang)).join(', ') || t('debt.rest')}</span>
            <span className="ddesk-sub">
              {[wayLabel(t, r.method, 'in'), r.leftFils > 0 ? t('debtPays.leftSum', { sum: formatAed(r.leftFils, lang) }) : t('debtPays.settled')].join(' · ')}
            </span>
          </span>
          <Money fils={r.amountFils} bare fw={600} c="green.7" />
        </button>
      ))}
      <SheetFor value={open}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={data.cats} onClose={() => setOpen(null)} />}</SheetFor>
    </div>
  );
}

/* ---------------- Мы должны (Д7) ---------------- */

function OweDesk({ creditors, loose, cats, q, who, setWho }: { creditors: Creditor<CompanyDebt>[]; loose: CompanyDebt[]; cats?: import('../../domain/types').ExpenseCategory[]; q: string; who: string; setWho: (key: string) => void }) {
  const { t } = useTranslation();
  // A credit owed to nobody yet — together as one more row (its credits pay as any).
  const rows: Creditor<CompanyDebt>[] = [...creditors, ...(loose.length ? [{ key: LOOSE, name: t('debtDesk.loose'), credits: loose, leftFils: loose.reduce((a, d) => a + d.leftFils, 0), settled: [] }] : [])];
  const s = q.trim().toLowerCase();
  const digits = s.replace(/\D/g, '').replace(/^0+/, '');
  const shown = rows.filter((c) => !s || c.name.toLowerCase().includes(s) || (digits.length >= 3 && !!c.phone && c.phone.replace(/\D/g, '').includes(digits)) || c.credits.some((d) => (d.expense.vendor ?? '').toLowerCase().includes(s)));
  const picked = shown.find((c) => c.key === who) ?? rows.find((c) => c.key === who) ?? shown[0];
  useEffect(() => {
    if (picked && picked.key !== who) setWho(picked.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked?.key, who]);
  const columns: Column<Creditor<CompanyDebt>>[] = [
    {
      key: 'who',
      label: t('debtDesk.col.toWhom'),
      cell: (c) => (
        <div className="ddesk-who">
          <PersonAvatar name={c.key === LOOSE ? '' : c.name} company={!c.lender} size={32} />
          <div className="ddesk-who-text">
            <span className="ddesk-name">{c.name || '—'}</span>
            <span className="ddesk-sub">{c.phone ? formatPhone(c.phone) : c.lender ? t('debtDesk.lender') : ''}</span>
          </div>
        </div>
      ),
      sort: (c) => c.name,
    },
    { key: 'n', label: t('debtDesk.col.credits'), cell: (c) => c.credits.length, sort: (c) => c.credits.length, desc: true, align: 'right', width: 90, muted: true },
    { key: 'since', label: t('debtDesk.col.since'), cell: (c) => (c.credits[0] ? t('debtDesk.oweSince', { date: formatDate(c.credits[0].expense.date) }) : '—'), sort: (c) => c.credits[0]?.expense.date ?? '', align: 'right', width: 130, muted: true, nowrap: true },
    { key: 'total', label: t('debtDesk.col.total'), cell: (c) => <Money fils={c.leftFils} bare fw={700} c="orange.7" />, sort: (c) => c.leftFils, desc: true, align: 'right', width: 140, nowrap: true },
  ];
  return (
    <div className="ddesk-split">
      <div className="ddesk-main">
        <DataTable rows={shown} columns={columns} rowKey={(c) => c.key} onRow={(c) => (setWho(c.key), haptic('selection'))} rowOn={(c) => c.key === picked?.key} sortId="debts.desk.owe" label={t('debt.weOwe')} empty={<EmptyState title={rows.length ? t('debtDesk.noFound') : t('debt.companyNone')} />} />
      </div>
      <aside className="ddesk-panel">{picked ? <CreditorPanel key={picked.key} c={picked} cats={cats} /> : <EmptyState title={t('debt.companyNone')} />}</aside>
    </div>
  );
}

function CreditorPanel({ c, cats }: { c: Creditor<CompanyDebt>; cats?: import('../../domain/types').ExpenseCategory[] }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const catName = useCategoryName(cats);
  const months = creditMonths(c.credits);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState(false);
  const [past, setPast] = useState(false);
  const [credit, setCredit] = useState<string | null>(null);
  const [contact, setContact] = useState(false);
  const ids = new Set(c.credits.map((d) => d.expense.id));
  const on = new Set([...picked].filter((k) => ids.has(k)));
  const pickedSum = c.credits.reduce((a, d) => a + (on.has(d.expense.id) ? d.leftFils : 0), 0);
  const where = (d: CompanyDebt) => (c.lender ? (d.expense.vendor ?? '') : '');
  const asItems = (list: CompanyDebt[]) => ({ items: list.map((d) => ({ key: d.expense.id })) });
  const row = (d: CompanyDebt, settled?: boolean) => (
    <div key={d.expense.id} className="ddesk-inv" data-on={on.has(d.expense.id) || undefined} data-credit={d.expense.id} data-dim={settled || undefined}>
      {settled ? <span className="ddesk-check-gap" aria-hidden /> : <Checkbox size="sm" checked={on.has(d.expense.id)} onChange={() => (setPicked((p) => toggleKey(p, d.expense.id)), haptic('selection'))} aria-label={formatDate(d.expense.date)} />}
      <span className="ddesk-inv-day">{formatDate(d.expense.date).slice(0, 5)}</span>
      <span className="ddesk-inv-what">
        <button type="button" className="ddesk-link" onClick={() => setCredit(d.expense.id)}>
          {catName(d.expense.categoryId)}
        </button>
        <span className="ddesk-sub">{[where(d), expenseNoteLine(d.expense) ?? ''].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="ddesk-inv-sum">
        <Money fils={settled ? d.expense.amountFils : d.leftFils} bare fw={600} c={settled ? 'dimmed' : 'orange.7'} />
        {!settled && d.paid.length > 0 && <span className="ddesk-sub">{t('debt.ofTotal', { sum: formatAed(d.expense.amountFils, lang, false) })}</span>}
      </span>
    </div>
  );
  return (
    <div className="ddesk-p" data-creditor-panel={c.key}>
      <div className="ddesk-p-head">
        <PersonAvatar name={c.key === LOOSE ? '' : c.name} company={!c.lender} size={44} />
        <div className="ddesk-p-id">
          <span className="ddesk-p-name">{c.name || '—'}</span>
          <span className="ddesk-sub">{c.phone ? formatPhone(c.phone) : ''}</span>
        </div>
      </div>
      <div className="ddesk-p-sum">
        <span className="eyebrow">{t('debt.weOwe')}</span>
        <Money fils={c.leftFils} fw={700} c="orange.7" display roll />
        <span className="ddesk-sub">
          {t('debt.credits', { count: c.credits.length })}
          {c.credits[0] ? ` · ${t('debtDesk.oweSince', { date: formatDate(c.credits[0].expense.date) })}` : ''}
        </span>
      </div>
      <div className="ddesk-p-actions">
        <Button color="red" leftSection={<IconCash size={18} />} onClick={() => setPaying(true)} data-pay-supplier>
          {t('debt.pay')}
        </Button>
        {c.key !== LOOSE && (
          <Button variant="default" leftSection={<IconReceipt size={17} />} data-route={`/money/payments?side=owe&who=${encodeURIComponent(c.key)}`} onClick={() => navigate(`/money/payments?side=owe&who=${encodeURIComponent(c.key)}`)} data-creditor-payments>
            {t('debtPays.tile')}
          </Button>
        )}
        {c.phone && (
          <Button variant="default" leftSection={<IconBrandWhatsapp size={17} />} onClick={() => openWhatsApp(c.phone!)}>
            WhatsApp
          </Button>
        )}
        {c.lender && (
          <Button variant="default" leftSection={<IconUser size={17} />} onClick={() => setContact(true)} data-lender-contact>
            {t('owed.contact')}
          </Button>
        )}
      </div>
      {paying && <CreditPayForm c={c} picked={c.credits.filter((d) => on.has(d.expense.id)).map((d) => d.expense.id)} pickedSum={pickedSum} onDone={() => (setPaying(false), setPicked(new Set()))} onCancel={() => setPaying(false)} />}
      <div className="ddesk-months">
        {months.map((m) => {
          const state = monthPick(asItems(m.credits), on);
          return (
            <div key={m.month} className="ddesk-month" data-credit-month={m.month}>
              <div className="ddesk-month-head">
                <Checkbox size="sm" checked={state === 'all'} indeterminate={state === 'some'} onChange={() => (setPicked(toggleMonth(asItems(m.credits), on)), haptic('selection'))} aria-label={monthLong(m.month, lang)} />
                <span className="ddesk-month-name">{monthLong(m.month, lang)}</span>
                <Money fils={m.leftFils} bare fw={600} c="orange.7" />
              </div>
              {m.credits.map((d) => row(d))}
            </div>
          );
        })}
        {c.settled.length > 0 && (
          <>
            <button type="button" className="ddesk-settled" onClick={() => setPast((p) => !p)} aria-expanded={past} data-settled={c.settled.length}>
              {t('owed.settled', { count: c.settled.length })}
            </button>
            <Fold open={past}>{c.settled.map((d) => row(d, true))}</Fold>
          </>
        )}
      </div>
      {!paying && on.size ? (
        <div className="ddesk-p-foot" data-picked>
          <span className="ddesk-picked">
            {t('debtDesk.picked', { n: on.size, sum: formatAed(pickedSum, lang) })}
            <Button variant="subtle" size="compact-xs" onClick={() => setPicked(new Set())}>
              {t('debtDesk.clear')}
            </Button>
          </span>
          <Button color="red" leftSection={<IconCash size={18} />} onClick={() => setPaying(true)} data-picked-pay>
            {t('debtDesk.payPicked')}
          </Button>
        </div>
      ) : null}
      <SheetFor value={credit}>{(id, o) => <CreditSheet expenseId={id} opened={o} onClose={() => setCredit(null)} />}</SheetFor>
      <SheetFor value={contact ? c.lender : undefined}>{(l, o) => <LenderSheet lender={l} opened={o} onClose={() => setContact(false)} />}</SheetFor>
    </div>
  );
}

const toggleKey = (s: ReadonlySet<string>, k: string) => {
  const n = new Set(s);
  if (n.has(k)) n.delete(k);
  else n.add(k);
  return n;
};

/** One sum to whom the garage owes (Д7), in the panel: the credits picked first, then the oldest; nothing typed in by itself but them. */
function CreditPayForm({ c, picked, pickedSum, onDone, onCancel }: { c: Creditor<CompanyDebt>; picked: string[]; pickedSum: number; onDone: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction({ exclusive: true });
  const [amount, setAmount] = useState<number | undefined>(picked.length ? pickedSum : undefined);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [date, setDate] = useState(dubaiDate());
  const parts = spread(amount ?? 0, c.credits.map((d) => ({ key: d.expense.id, dueFils: d.leftFils, since: creditSince(d.expense) })), picked).parts;
  const over = (amount ?? 0) > c.leftFils;
  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (!amount || over || busy) return;
    void run(async () => {
      const paid = await paySupplier(
        c.credits.map((d) => d.expense.id),
        { amountFils: amount, method, date, first: picked },
      );
      haptic('success');
      onDone();
      undoCredit(t, paid.map((p) => p.id), amount, method);
    });
  };
  return (
    <form className="ddesk-pay" onSubmit={save} data-credit-pay-form>
      <div className="ddesk-pay-head">
        <span className="group-title">{t('debt.pay')}</span>
        <Button variant="subtle" size="compact-sm" onClick={onCancel} type="button">
          {t('common.cancel')}
        </Button>
      </div>
      <MoneyInput label={t('common.amount')} value={amount} onChange={setAmount} big autoFocus error={over ? t('debtDesk.creditOver') : undefined} />
      {amount !== c.leftFils && (
        <Button variant="light" size="compact-sm" radius="xl" type="button" onClick={() => setAmount(c.leftFils)} data-pay-all className="ddesk-pay-all">
          {t('payment.fullDue')} · {formatAed(c.leftFils, lang)}
        </Button>
      )}
      <PursePicker value={method} onChange={(m) => setMethod(m === 'credit' ? 'cash' : m)} kind="out" />
      <Group gap="xs">
        <DayPill value={date} onChange={setDate} />
      </Group>
      {parts.length > 0 && (
        <div className="ddesk-plan">
          <span className="ddesk-p-label">{t('debtDesk.plan')}</span>
          {parts.slice(0, 6).map((p) => {
            const d = c.credits.find((x) => x.expense.id === p.key)!;
            return (
              <div key={p.key} className="ddesk-plan-row" data-whole={p.amountFils >= d.leftFils || undefined}>
                <span>{formatDate(d.expense.date)}</span>
                <span>
                  {formatAed(p.amountFils, lang, false)}
                  {p.amountFils >= d.leftFils ? <span className="ddesk-closed"> ✓</span> : <span className="ddesk-sub"> {t('debt.ofTotal', { sum: formatAed(d.leftFils, lang, false) })}</span>}
                </span>
              </div>
            );
          })}
          <div className="ddesk-plan-after">
            <span>{c.leftFils - (amount ?? 0) > 0 ? t('debtDesk.afterOwe', { sum: formatAed(c.leftFils - (amount ?? 0), lang) }) : t('debtDesk.afterNone')}</span>
          </div>
        </div>
      )}
      <Button type="submit" size="md" color="red" leftSection={<IconCash size={18} />} loading={busy} disabled={!amount || over} data-pay-credit>
        {payBy(t, method)}
        {amount ? ` · ${formatAed(amount, lang)}` : ''}
      </Button>
    </form>
  );
}
