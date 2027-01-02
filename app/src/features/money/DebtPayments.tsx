import { Box, Button, Group, Stack, Text } from '@mantine/core';
import { IconFileInvoice, IconFileTypePdf, IconReceipt } from '@tabler/icons-react';
import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { periodRange, type PaymentRow, type PeriodKind } from '../../domain/account';
import { dayHeading, dubaiDate, formatDate, monthKey, monthLong } from '../../domain/dates';
import type { LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { loadDebtPayments, type BoughtOn, type DebtSide, type PaidBy, type PayOwner } from '../../services/account';
import { DataTable, type Column } from '../../ui/DataTable';
import { DateField, MonthField } from '../../ui/DateFields';
import { EmptyState, Kpi, List, ListRow, Money, PageHeader, PageSkeleton, PersonAvatar, ScrollTabs } from '../../ui/components';
import { useDesk } from '../../ui/desk';
import { useLang, useScreenLiveQuery } from '../../ui/hooks';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { SimpleGrid } from '../../ui/SimpleGrid';
import { OwePaperSheet } from './OwePaper';
import { StatementSheet } from './Statement';
import { EntryDetails, useCategoryLabel } from './LedgerTab';
import { useOpenedEntry, type OpenedEntry } from './LinkedMoney';
import { wayLabel } from './MoneyEntry';

/*
 * «Платежи» (v0.62.2, the user: «после оплаты долга, например, за несколько месяцев — отдельная таблица этих платежей:
 * сколько заплатили, сколько осталось, с выбором периода»). The payments of debts of a period — customers' («Оплата
 * долга», a job paid after its car left) or the garage's (its credits paid): what was paid in it and what is owed now,
 * for everyone or one; each payment — the months it paid, how, and what was owed right after it; a tap opens it as an
 * operation of the money book. One customer — its statement of account of the period (PDF: pdf/statement.tsx).
 * v1.128 (the owner's note №149: «не полная картина… когда, для чего он дал в кредит, сколько за что, инвойсы»): the garage's side — each
 * payment says what it paid for, not its month; one creditor — what was bought on credit in these days, and all of it in one PDF with
 * the invoices (`OwePaperSheet` with the period).
 * Reached from «Деньги → Долги» (the side open there) and from a debtor's or a creditor's card (that one picked).
 */

const PERIODS: PeriodKind[] = ['month', 'year', 'all', 'custom'];

/** What was bought, and quieter under it — its invoice, shop, car. */
function TwoLines({ top, sub }: { top: string; sub: string }) {
  return (
    <>
      <Text span inherit display="block" c="var(--mantine-color-text)" lineClamp={2}>
        {top}
      </Text>
      {sub && (
        <Text size="xs" c="dimmed" lineClamp={1}>
          {sub}
        </Text>
      )}
    </>
  );
}

export function DebtPaymentsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const desk = useDesk();
  const [params, setParams] = useSearchParams();
  const side: DebtSide = params.get('side') === 'owe' ? 'owe' : 'owed';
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
  // v1.116: opened from the net profit («Оплачены инвойсы до приложения») — the payments made in those very days.
  const [asked] = useState(() => ({ from: params.get('from') ?? undefined, to: params.get('to') ?? undefined, by: params.get('by') === 'payment' ? ('payment' as PaidBy) : ('invoice' as PaidBy) }));
  const [kind, setKind] = useState<PeriodKind>(who ? 'all' : asked.from && asked.to ? 'custom' : 'month');
  const [month, setMonth] = useState(monthKey());
  const [custom, setCustom] = useState<{ from?: string; to?: string }>({ from: asked.from, to: asked.to });
  // v0.63 («оплата была сегодня»): the period's invoices and what paid them, whenever — or the payments made in it.
  const [by, setBy] = useState<PaidBy>(asked.by);
  const old = side === 'owed' && by === 'payment' && params.get('of') === 'old';
  const today = dubaiDate();
  const { from, to } = periodRange(kind, { month, ...custom }, today);
  const data = useScreenLiveQuery(async () => {
    const [view, cats] = await Promise.all([loadDebtPayments(side, from, to, by, old), db.expenseCategories.toArray()]);
    return { ...view, cats };
  }, [side, from, to, by, old]);
  const label = useCategoryLabel(data?.cats);
  const [opened, setOpen] = useState<OpenedEntry | null>(null);
  const open = useOpenedEntry(opened);
  const owners = data?.owners ?? [];
  const owner = owners.find((o) => o.key === who);
  const rows = (data?.rows ?? []).filter((r) => !who || r.owner === who);
  const paid = who ? (owner?.paidFils ?? 0) : owners.reduce((a, o) => a + o.paidFils, 0);
  const left = who ? (owner?.leftFils ?? 0) : owners.reduce((a, o) => a + o.leftFils, 0);
  const nameOf = (key: string) => owners.find((o) => o.key === key)?.name || t(side === 'owed' ? 'customer.noName' : 'debtPays.nobody');
  const months = (r: PaymentRow) => r.months.map((m) => monthLong(m, lang)).join(', ');
  const way = (r: PaymentRow) => r.voucher ? t('voucher.from') : wayLabel(t, r.method, side === 'owed' ? 'in' : 'out', r.ownerWay);
  // One customer's statement of the period (v1.36): its sheet, on these days.
  const [stating, setStating] = useState(false);
  // What was bought from one creditor in these days, with the invoices (v1.128).
  const [paper, setPaper] = useState(false);
  const bought = side === 'owe' && who ? (data?.bought ?? []).filter((b) => b.owner === who) : [];
  const category = (b: BoughtOn) => {
    const c = data?.cats.find((x) => x.id === b.expense.categoryId);
    return c ? (lang === 'ru' ? c.nameRu || c.nameEn : c.nameEn || c.nameRu) : t('ledger.out');
  };
  const whatOf = (b: BoughtOn) => b.what || category(b);
  // (a note may be a whole receipt)
  const short = (s: string) => ([...s].length > 60 ? `${[...s].slice(0, 59).join('').trimEnd()}…` : s);
  const forWhat = (r: PaymentRow & { bought?: BoughtOn }) => (r.bought ? whatOf(r.bought) : months(r) || (r.restFils > 0 ? t('debt.rest') : ''));
  const more = (b: BoughtOn, ...rest: (string | undefined)[]) => [b.number, b.shop, ...rest].filter(Boolean).join(' · ');
  // Money in is green, what is owed to the garage red; what the garage paid out — plain, what it still owes orange (as «Мы должны»).
  const paidC = side === 'owed' ? 'green.7' : undefined;
  const leftC = side === 'owed' ? 'red' : 'orange.7';

  const head = (
    <>
      {/* «‹» (v1.20.3, design audit 01/12, Р2): opened from «Долги» or a debtor's card. */}
      <PageHeader back title={t('debtPays.title')} subtitle={kind === 'all' ? t('debtPays.period.all') : `${formatDate(from)} – ${formatDate(to)}`} />
      <div className="payment-controls">
        <ScrollTabs
          segmented
          value={side}
          onChange={(v) => set({ side: v, who: '' })}
          items={[
            { value: 'owed', label: t('debt.owed') },
            { value: 'owe', label: t('debt.weOwe') },
          ]}
        />
        {/* One kind of switch on the screen (Ф8: segments, black chips, segments again). */}
        <ScrollTabs segmented value={kind} onChange={(v) => setKind(v as PeriodKind)} items={PERIODS.map((p) => ({ value: p, label: t(`debtPays.period.${p}`) }))} />
        <ScrollTabs
          segmented
          value={by}
          onChange={(v) => setBy(v as PaidBy)}
          items={[
            { value: 'invoice', label: t('debtPays.by.invoice') },
            { value: 'payment', label: t('debtPays.by.payment') },
          ]}
        />
        {/* v1.116: opened from the net profit's «Оплачены инвойсы до приложения» — only those; a tap — every payment. */}
        {old && (
          <div className="chip-row">
            <button type="button" className="chip" data-active="true" aria-pressed onClick={() => set({ of: '' })} data-pays-old>
              {t('fin.profit.old')} ×
            </button>
          </div>
        )}
        {kind === 'month' && (
          <Box mb="md">
            <MonthField value={month} onChange={setMonth} />
          </Box>
        )}
        {kind === 'custom' && (
          <SimpleGrid cols={2} mb="md">
            <DateField label={t('common.from')} value={custom.from} onChange={(d) => setCustom((c) => ({ ...c, from: d }))} maxDate={today} />
            <DateField label={t('common.to')} value={custom.to} onChange={(d) => setCustom((c) => ({ ...c, to: d }))} maxDate={today} />
          </SimpleGrid>
        )}
      </div>
    </>
  );
  if (!data) {
    return (
      <>
        {head}
        <PageSkeleton />
      </>
    );
  }
  // Whom to show: everyone, or one (those who paid in the period, or owe now — the one who paid most first).
  const chips = owner || !who ? owners : [...owners, { key: who, name: nameOf(who), paidFils: 0, count: 0, leftFils: 0 } as PayOwner];
  const boughtCols: Column<BoughtOn>[] = [
    { key: 'date', label: t('common.date'), cell: (b) => formatDate(b.expense.date), sort: (b) => `${b.expense.date} ${b.expense.createdAt}`, desc: true, width: 110, nowrap: true },
    { key: 'what', label: t('debtPays.what'), cell: (b) => <TwoLines top={whatOf(b)} sub={more(b)} /> },
    { key: 'car', label: t('debtPays.car'), cell: (b) => b.car ?? '', sort: (b) => b.car ?? '', width: '26%', muted: true },
    { key: 'sum', label: t('debtPays.amount'), cell: (b) => <Money fils={b.expense.amountFils} />, sort: (b) => b.expense.amountFils, align: 'right', width: 130, nowrap: true },
    { key: 'paid', label: t('debtPays.paid'), cell: (b) => <Money fils={b.paidFils} c={b.paidFils > 0 ? undefined : 'dimmed'} />, sort: (b) => b.paidFils, align: 'right', width: 130, nowrap: true },
    { key: 'left', label: t('debtPays.left'), cell: (b) => <Money fils={b.leftFils} c={b.leftFils > 0 ? leftC : 'dimmed'} />, sort: (b) => b.leftFils, align: 'right', width: 130, nowrap: true },
  ];
  const tableCols: Column<PaymentRow & { entry?: LedgerEntry; bought?: BoughtOn }>[] = [
    { key: 'date', label: t('common.date'), cell: (r) => formatDate(r.date), sort: (r) => r.at, desc: true, width: 110, nowrap: true },
    ...(who ? [] : [{ key: 'who', label: t(side === 'owed' ? 'debt.who' : 'owed.title'), cell: (r: PaymentRow) => nameOf(r.owner), sort: (r: PaymentRow) => nameOf(r.owner) }]),
    { key: 'what', label: t('debtPays.forWhat'), cell: (r) => (r.bought ? <TwoLines top={whatOf(r.bought)} sub={more(r.bought, r.bought.car, r.bought.expense.date !== r.date ? formatDate(r.bought.expense.date) : '')} /> : forWhat(r) || '—'), muted: true },
    { key: 'way', label: t('debtPays.way'), cell: (r) => way(r), width: 150, muted: true, nowrap: true },
    { key: 'paid', label: t('debtPays.paid'), cell: (r) => <Money fils={r.amountFils} c={paidC} />, sort: (r) => r.amountFils, align: 'right', width: 140, nowrap: true },
    { key: 'left', label: t('debtPays.leftAfter'), cell: (r) => <Money fils={r.leftFils} c={r.leftFils > 0 ? leftC : 'dimmed'} />, sort: (r) => r.leftFils, align: 'right', width: 150, nowrap: true },
  ];
  // Under the purchases — whose list this one is.
  const listTitle = bought.length > 0 && <div className="group-title" data-pays-list-title>{t('debtPays.list')}</div>;
  const days = new Map<string, typeof rows>();
  for (const r of rows) days.set(r.date, [...(days.get(r.date) ?? []), r]);
  return (
    <>
      {head}
      <Stack gap="lg">
        {/* Who: everyone, or one. */}
        {chips.length > 0 && (
          // A long name is cut inside its capsule, the whole of it on hover (v1.26.1, ZIP 02/12 #33: «тексты выпирают наружу
          // из капсулы» — the name was bare text, which a chip of a set width cannot cut).
          <div className="chip-row bleed pays-who" aria-label={t(side === 'owed' ? 'debt.who' : 'owed.title')}>
            <button type="button" className="chip" data-active={!who} data-pays-who="" onClick={() => set({ who: '' })}>
              {t('debtPays.all')}
            </button>
            {chips.map((o) => {
              const name = o.name || t(side === 'owed' ? 'customer.noName' : 'debtPays.nobody');
              return (
                <button key={o.key} type="button" className="chip chip-supplier" title={name} data-active={who === o.key} data-pays-who={o.key} onClick={() => set({ who: who === o.key ? '' : o.key })}>
                  <span className="chip-name">{name}</span>
                </button>
              );
            })}
          </div>
        )}
        {/* What was paid in the period; what is owed now. */}
        <SimpleGrid cols={2} spacing="sm" className="kpi-row" style={{ '--row-chars': Math.max(...[paid, left].map((x) => formatAed(x, undefined, false).length)) } as CSSProperties}>
          <Kpi label={t('debtPays.paid')} value={<Money fils={paid} roll />} color={side === 'owed' ? 'green' : undefined} hint={t('debtPays.count', { count: rows.length })} />
          <Kpi label={t('debtPays.left')} value={<Money fils={left} roll />} color={left > 0 ? (side === 'owed' ? 'red' : 'orange') : undefined} hint={t(by === 'invoice' ? 'debtPays.ofPeriod' : 'debtPays.now')} />
        </SimpleGrid>
        {side === 'owed' && who && (
          <Button variant="light" size="md" leftSection={<IconFileInvoice size={18} />} onClick={() => setStating(true)} data-pays-statement>
            {t('debtPays.statement')}
          </Button>
        )}
        {bought.length > 0 && (
          <Button variant="light" size="md" leftSection={<IconFileTypePdf size={18} />} onClick={() => setPaper(true)} data-pays-paper>
            {t('debtPays.pdf')}
          </Button>
        )}
        {/* One creditor: what was bought on credit — when, what for, how much, what is left of it; a tap — its operation with the invoice. */}
        {bought.length > 0 && (
          <Box data-pays-bought={bought.length}>
            <div className="group-title">
              {t('debtPays.bought')} · {formatAed(bought.reduce((a, b) => a + b.expense.amountFils, 0))}
            </div>
            {desk ? (
              <DataTable rows={bought} columns={boughtCols} rowKey={(b) => b.expense.id} onRow={(b) => b.entry && setOpen(b.entry)} initialSort={{ key: 'date', dir: -1 }} label={t('debtPays.bought')} />
            ) : (
              <List>
                {bought.map((b) => (
                  <ListRow
                    key={b.expense.id}
                    onClick={b.entry ? () => setOpen(b.entry!) : undefined}
                    title={
                      <Text span inherit fw={600} lineClamp={2} data-pays-purchase={b.expense.id}>
                        {whatOf(b)}
                      </Text>
                    }
                    subtitle={[formatDate(b.expense.date), more(b, b.car)].filter(Boolean).join(' · ')}
                    right={
                      <Stack gap={0} align="flex-end">
                        <Money fils={b.expense.amountFils} size="sm" fw={600} />
                        <Text size="xs" c={b.leftFils > 0 ? leftC : 'dimmed'} className="tnum">
                          {b.leftFils > 0 ? t('debtPays.leftSum', { sum: formatAed(b.leftFils) }) : t('debtPays.paid')}
                        </Text>
                      </Stack>
                    }
                  />
                ))}
              </List>
            )}
          </Box>
        )}
        {/* Everyone: one row each — paid in the period, owed now; a tap picks that one. */}
        {!who && owners.length > 0 && (
          <Box>
            <div className="group-title">{t(side === 'owed' ? 'debtPays.byCustomer' : 'debtPays.byCreditor')}</div>
            <List>
              {owners.map((o) => (
                <ListRow
                  key={o.key}
                  chevron
                  onClick={() => set({ who: o.key })}
                  left={<PersonAvatar name={o.name || '—'} company={side === 'owed' ? o.company : !o.person} size={36} />}
                  title={
                    <Text span inherit fw={600} lineClamp={2} data-pays-owner={o.key}>
                      {o.name || t(side === 'owed' ? 'customer.noName' : 'debtPays.nobody')}
                    </Text>
                  }
                  subtitle={t('debtPays.count', { count: o.count })}
                  right={
                    <Stack gap={0} align="flex-end">
                      <Money fils={o.paidFils} size="sm" c={o.paidFils ? paidC : 'dimmed'} />
                      {o.leftFils > 0 && (
                        <Text size="xs" c={leftC} className="tnum">
                          {t('debtPays.leftSum', { sum: formatAed(o.leftFils) })}
                        </Text>
                      )}
                    </Stack>
                  }
                />
              ))}
            </List>
          </Box>
        )}
        {/* The payments, by day; a tap opens the operation. */}
        {!rows.length ? (
          <EmptyState icon={IconReceipt} title={t('debtPays.none')} />
        ) : desk ? (
          <Box>
            {listTitle}
            <DataTable rows={rows} columns={tableCols} rowKey={(r) => `${r.source}:${r.id}`} onRow={(r) => r.entry && setOpen(r.entry)} initialSort={{ key: 'date', dir: -1 }} label={t('debtPays.list')} />
          </Box>
        ) : (
          [...days.entries()].map(([day, list], k) => {
            const h = dayHeading(day, lang);
            return (
              <Box key={day}>
                {k === 0 && listTitle}
                <Group justify="space-between" px={16} mb={6} wrap="nowrap">
                  <Text size="sm" fw={600} c="dimmed" className="day-head">
                    {h.word ? t(`common.${h.word}`) : h.text}
                  </Text>
                  <Text size="xs" fw={600} c={paidC ?? 'dimmed'} className="tnum">
                    {formatAed(list.reduce((a, r) => a + r.amountFils, 0))}
                  </Text>
                </Group>
                <List>
                  {list.map((r) => (
                    <ListRow
                      key={`${r.source}:${r.id}`}
                      onClick={r.entry ? () => setOpen(r.entry!) : undefined}
                      left={who ? undefined : <PersonAvatar name={nameOf(r.owner)} company={side === 'owed' ? owners.find((o) => o.key === r.owner)?.company : !owners.find((o) => o.key === r.owner)?.person} size={36} />}
                      title={
                        <Text span inherit fw={600} lineClamp={2} data-pays-row={r.id}>
                          {who ? forWhat(r) || way(r) : nameOf(r.owner)}
                        </Text>
                      }
                      subtitle={[r.bought ? (who ? more(r.bought, r.bought.car) : short(whatOf(r.bought))) : who ? '' : months(r), way(r), by === 'payment' && r.restFils > 0 && r.months.length ? t('debtPays.rest', { sum: formatAed(r.restFils) }) : ''].filter(Boolean).join(' · ')}
                      right={
                        <Stack gap={0} align="flex-end">
                          <Money fils={r.amountFils} size="sm" c={paidC} fw={600} />
                          {r.wholeFils !== undefined && r.wholeFils !== r.amountFils && (
                            <Text size="xs" c="dimmed" className="tnum">
                              {t('debt.ofTotal', { sum: formatAed(r.wholeFils) })}
                            </Text>
                          )}
                          <Text size="xs" c={r.leftFils > 0 ? leftC : 'dimmed'} className="tnum" data-left-after={r.leftFils}>
                            {r.leftFils > 0 ? t('debtPays.leftSum', { sum: formatAed(r.leftFils) }) : t('debtPays.settled')}
                          </Text>
                        </Stack>
                      }
                    />
                  ))}
                </List>
              </Box>
            );
          })
        )}
      </Stack>
      <SheetFor value={open}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={data.cats} onClose={() => setOpen(null)} />}</SheetFor>
      {side === 'owe' && who && <LazySheet opened={paper}>{(o) => <OwePaperSheet pick={{ key: who, period: { from, to, by } }} opened={o} onClose={() => setPaper(false)} />}</LazySheet>}
      {side === 'owed' && who && <LazySheet opened={stating}>{(o) => <StatementSheet customerId={who} period={{ from, to }} opened={o} onClose={() => setStating(false)} />}</LazySheet>}
    </>
  );
}
