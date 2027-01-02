import { Box, Button, Group, Stack, Text, ThemeIcon } from '@mantine/core';
import { DayReportButton } from './DayReport';
import { IconArrowDownLeft, IconArrowUpRight, IconBook2, IconCash, IconCreditCard, IconLock, IconPaperclip, IconUserDollar } from '@tabler/icons-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { dayHeading, monthKey, monthRange } from '../../domain/dates';
import { bookMonths, fullyFromVoucher, moved, noteBesides, type LedgerEntry, type Purse } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { keepGrade, NBSP } from '../../domain/nbsp';
import type { ExpenseCategory } from '../../domain/types';
import { loadLedger } from '../../services/ledger';
import { proofIndex } from '../../services/proofs';
import { EmptyState, List, ListRow, Money, PageSkeleton, PlateText, SearchField } from '../../ui/components';
import { MonthField } from '../../ui/DateFields';
import { useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { DataTable, type Column } from '../../ui/DataTable';
import { useMoreRows } from '../../ui/moreRows';
import { EntrySheet, PURSE_ICON, useIncomeCategories, useIncomeLabel, wayLabel, type EntryPreset } from './MoneyEntry';
import { MonthChip, MonthWays } from './MonthPick';
import { OwedName } from './OwedTo';
import { salaryLabel } from './Salaries';
import { SheetFor } from '../../ui/lazy';
import { expenseCatName } from '../../domain/expenseCats';
import { awaitsArrival } from '../../domain/arrival';
import { EntryDetails } from './EntryDetails';

// An operation's sheet — its own file since v1.163; the screens that open one take it from the book, as before.
export { EntryDetails };

type KindFilter = 'all' | 'in' | 'out';

/** Label of an entry's category, whatever its source. */
export function useCategoryLabel(cats: ExpenseCategory[] | undefined) {
  const { t } = useTranslation();
  const lang = useLang();
  const income = useIncomeLabel(useIncomeCategories());
  // (the same as long as what it says is: the rows drawn with it are not made anew with every look at their screen)
  return useCallback(
    (e: LedgerEntry) => {
      // Money given to an employee (v1.25): «Аванс», «Зарплата за ноябрь» — his name is the line's note.
      if (e.salary) return salaryLabel(t, lang, e.salary, e.date);
      if (e.source === 'payment') return t(e.category === 'refund' ? 'cashReason.refund' : e.category === 'prepayment' ? 'cashReason.prepayment' : 'ledger.cat.order');
      if (e.source === 'income') return income(e.category);
      if (e.source === 'credit') return t(e.voucher ? 'voucher.paid' : 'cashReason.credit_payment');
      if (e.source === 'closing') return t('ledger.cat.closing');
      if (e.source === 'movement') return t(`cashReason.${e.category}`);
      const c = cats?.find((x) => x.id === e.category);
      return c ? expenseCatName(c, lang) : t('ledger.out');
    },
    [t, lang, income, cats],
  );
}

/** The book, with the photos of its entries and whose they are. */
async function loadBook() {
  const [book, cats, vehicles, customers, orders] = await Promise.all([loadLedger(), db.expenseCategories.toArray(), db.vehicles.toArray(), db.customers.toArray(), db.orders.toArray()]);
  const photos = await proofIndex(book.entries.map((e) => e.id));
  return { book, cats, photos, vehicles: new Map(vehicles.map((v) => [v.id, v])), customers: new Map(customers.map((c) => [c.id, c])), orders: new Map(orders.map((o) => [o.id, o])) };
}
type Book = Awaited<ReturnType<typeof loadBook>>;

/** A day's sum: the money that moved (an expense taken on credit is a line of it, its sum is not — v0.58). */
const netOf = (list: LedgerEntry[]) => list.filter(moved).reduce((s, e) => s + (e.kind === 'in' ? e.amountFils : -e.amountFils), 0);
/**
 * Under a line's sum: the cash after it; past the cash box — how it went; on credit — what is still owed on it. One meaning (Ф3): the
 * cash after it, or what is still owed; a card or the owner's money is said on the left.
 */
const afterOf = (e: LedgerEntry, t: TFunction, bare = false): string =>
  e.purse === 'cash' ? `${t('ledger.cashShort')} ${formatAed(e.cashAfter, undefined, !bare).replace(/^-/, '−')}` : e.purse === 'credit' ? (e.leftFils ? t('debt.leftSum', { sum: formatAed(e.leftFils, undefined, !bare) }) : t('payment.paidFull')) : '';
/** A line's mark: in — green, out — red, out on credit — orange (as in the expenses), a day closing — grey. */
const markColor = (e: LedgerEntry) => (e.kind === 'in' ? 'green' : e.purse === 'credit' ? 'orange' : 'red');
const whoOf = (e: LedgerEntry, book: Book): string => {
  const c = e.customerId ? book.customers.get(e.customerId) : undefined;
  return c ? (c.type === 'company' && c.companyName ? c.companyName : c.name) : '';
};

interface LineProps {
  e: LedgerEntry;
  book: Book;
  label: (e: LedgerEntry) => string;
  onOpen: (e: LedgerEntry) => void;
}

/** A line of the book on a phone. */
const BookLine = memo(function BookLine({ e, book, label, onOpen }: LineProps) {
  const { t } = useTranslation();
  const v = e.vehicleId ? book.vehicles.get(e.vehicleId) : undefined;
  const o = e.orderId ? book.orders.get(e.orderId) : undefined;
  const sub = [e.method ? (fullyFromVoucher(e) ? t('voucher.from') : wayLabel(t, e.method, e.kind, e.ownerWay) + (e.wayAsk ? '?' : '')) : '', o ? `№${o.number}` : '', whoOf(e, book)]
    .filter(Boolean)
    // («·» goes with what follows it: a cut line ended «Наличные ·…»; «AED» stands once a row, at the sum — v1.123)
    .join(` ·${NBSP}`);
  const after = afterOf(e, t, true);
  return (
    <ListRow
      onClick={() => onOpen(e)}
      left={
        e.source === 'closing' ? (
          <ThemeIcon variant="light" color="gray" size={38} radius="md">
            <IconLock size={18} />
          </ThemeIcon>
        ) : (
          <ThemeIcon variant="light" color={markColor(e)} size={38} radius="md">
            {e.kind === 'in' ? <IconArrowDownLeft size={19} /> : <IconArrowUpRight size={19} />}
          </ThemeIcon>
        )
      }
      title={
        // What it was, read first — as a bank app sets the merchant's name.
        <Text span fz={16} fw={600} lineClamp={1}>
          {label(e)}
        </Text>
      }
      subtitle={
        <Stack gap={3} mt={1}>
          {/* On credit, and what is paid towards it: whom the garage owes (v0.61) — first, as it matters. */}
          {e.owedTo && (
            <Text span size="sm" lh={1.3} style={{ display: 'flex', minWidth: 0 }}>
              <OwedName name={e.owedTo} />
            </Text>
          )}
          {/* The note is what the row is about (the "Notes" of the money sheet): shown in full — the seller
              owed is named once. */}
          {noteBesides(e) && (
            <Text span size="sm" c="var(--mantine-color-text)" lineClamp={2} lh={1.3}>
              {keepGrade(noteBesides(e)!.replace(/ · /g, ` ·${NBSP}`))}
            </Text>
          )}
          <Group gap={6} wrap="nowrap">
            {book.photos.has(e.id) && <IconPaperclip size={14} color="var(--mantine-color-dimmed)" aria-label={t('ledger.proof')} style={{ flexShrink: 0 }} />}
            {v && <PlateText plate={v.plate} size="xs" />}
            <Text span size="xs" c="dimmed" lineClamp={1}>
              {sub}
            </Text>
          </Group>
        </Stack>
      }
      right={
        <Stack gap={0} align="flex-end">
          {/* As a bank shows it: money in green with a plus, money out in the text's colour with a minus. */}
          <Money fils={e.kind === 'in' ? e.amountFils : -e.amountFils} c={e.kind === 'in' ? 'green.7' : undefined} fw={600} signed size="sm" />
          {after && (
            <Text size="xs" c={e.purse === 'credit' && e.leftFils ? 'orange.7' : 'dimmed'} fw={e.purse === 'credit' && e.leftFils ? 600 : undefined} className="tnum" style={{ whiteSpace: 'nowrap' }}>
              {after}
            </Text>
          )}
          {/* v1.163 (№37): a transfer nobody said has come — a promise is not taken for money that came. */}
          {awaitsArrival(e) && (
            <Text size="xs" c="orange.7" fw={600} style={{ whiteSpace: 'nowrap' }} data-arrive-mark>
              {t('ledger.arrivedMark')}
            </Text>
          )}
        </Stack>
      }
    />
  );
});

/**
 * The book on a phone — a day a group, drawn as it is scrolled (v1.108: a month of the garage's money is 150–200 lines, all of them at
 * once held a phone for a second). By itself, and its lines remembered: the next ones come without those above them, and the card and
 * the filters over them, being made again.
 */
const PhoneBook = memo(function PhoneBook({ days, total, asked, book, label, onOpen }: { days: Map<string, LedgerEntry[]>; total: number; asked: string } & Omit<LineProps, 'e'>) {
  const { t } = useTranslation();
  const lang = useLang();
  // (a few at a time: a row is a name, a note, a plate, two sums — fourteen of them were a late frame of the scroll)
  const drawn = useMoreRows(total, asked, 14, 0, 5);
  let room = drawn.limit;
  return (
    <>
      {[...days.entries()].map(([day, list]) => {
        if (room <= 0) return null;
        // (the days as far as they are drawn; a day's own sum is of all of it)
        const part = list.slice(0, room);
        room -= list.length;
        const net = netOf(list);
        const head = dayHeading(day, lang, undefined, { weekday: true });
        return (
          <Box key={day}>
            {/* (on the words and the sums of the card under it — v1.123) */}
            <Group justify="space-between" px={16} mb={6} wrap="nowrap">
              <Text size="sm" fw={600} c="dimmed" className="day-head">
                {head.word ? t(`common.${head.word}`) : head.text}
              </Text>
              <Text size="xs" fw={600} c={net >= 0 ? 'green.7' : 'dimmed'} className="tnum">
                {net >= 0 ? '+' : '−'}
                {formatAed(Math.abs(net))}
              </Text>
            </Group>
            <List>
              {part.map((e) => (
                <BookLine key={`${e.source}-${e.id}`} e={e} book={book} label={label} onOpen={onOpen} />
              ))}
            </List>
          </Box>
        );
      })}
      {drawn.more()}
    </>
  );
});

/**
 * «Учёт» (v1.164, the owner: «Номер 38 вариант 1» — «Касса в заголовке»): the cash stands in the screen's head (MoneyTill.tsx), not in a black
 * card here; under the tabs one row — «Расход», «Приход», the day's report —, then the search and the filters, the month the first of them
 * (MonthPick.tsx), and the operations almost at once.
 */
export function LedgerTab() {
  const { t } = useTranslation();
  const lang = useLang();
  // The month asked in the address (a money sheet just brought in lands there), else this month.
  const [params] = useSearchParams();
  const asked = params.get('month');
  const [month, setMonth] = useState(() => (asked && /^\d{4}-\d{2}$/.test(asked) ? asked : monthKey()));
  useEffect(() => {
    if (asked && /^\d{4}-\d{2}$/.test(asked)) setMonth(asked);
  }, [asked]);
  const [kind, setKind] = useState<KindFilter>('all');
  const [purse, setPurse] = useState<'all' | Purse>('all');
  const [q, setQ] = useState('');
  const [sheet, setSheet] = useState<EntryPreset | null>(null);
  const [opened, setOpen] = useState<Pick<LedgerEntry, 'id' | 'source'> | null>(null);
  const view = `${month}-${kind}-${purse}`;
  const firstView = useRef(view);
  // On a PC (v0.41): the card and the filters in a column, the book beside them as a table.
  const phone = usePhone();
  const data = useScreenLiveQuery(loadBook, []);
  const label = useCategoryLabel(data?.cats);
  const [from, to] = monthRange(month);
  const rows = useMemo(() => {
    if (!data) return [];
    const query = q.trim().toLowerCase();
    // v0.99 (audit Ф4): a sum as the keyboard types it — «90,72», «1 240» — is the same «90.72».
    const sumQuery = /^[\d\s.,]+$/.test(query) ? query.replace(/\s/g, '').replace(',', '.') : '';
    return data.book.entries
      .filter((e) => e.date >= from && e.date <= to)
      .filter((e) => kind === 'all' || e.kind === kind)
      .filter((e) => purse === 'all' || e.purse === purse)
      .filter((e) => {
        if (!query) return true;
        const v = e.vehicleId ? data.vehicles.get(e.vehicleId) : undefined;
        const c = e.customerId ? data.customers.get(e.customerId) : undefined;
        const o = e.orderId ? data.orders.get(e.orderId) : undefined;
        if (sumQuery && (e.amountFils / 100).toFixed(2).includes(sumQuery)) return true;
        return [label(e), e.note, e.owedTo, v?.plateSearch, v?.make, v?.model, c?.name, c?.companyName, o ? `№${o.number}` : '', (e.amountFils / 100).toFixed(2)].some((s) => s?.toLowerCase().includes(query));
      })
      .reverse();
  }, [data, from, to, kind, purse, q, label]);
  const days = useMemo(() => {
    const by = new Map<string, LedgerEntry[]>();
    for (const r of rows) by.set(r.date, [...(by.get(r.date) ?? []), r]);
    return by;
  }, [rows]);
  const months = useMemo(() => (data ? bookMonths(data.book, [monthKey(), month]) : []), [data, month]);
  if (!data) return <PageSkeleton />;
  const { book } = data;
  // The sheet follows the entry as it changes (category, links); a cancelled one is gone.
  const open = opened ? book.entries.find((e) => e.id === opened.id && e.source === opened.source) : undefined;
  const shown = months.find((m) => m.month === month)!;
  const { totals } = shown;
  // v0.99 (audit Ф3): a list filtered or searched says how many and what they come to.
  const filtered = kind !== 'all' || purse !== 'all' || !!q.trim();
  const foundSum = rows.filter(moved).reduce((s, e) => s + (e.kind === 'in' ? e.amountFils : -e.amountFils), 0);
  const dayHead = (day: string, list: LedgerEntry[]) => {
    const net = netOf(list);
    const head = dayHeading(day, lang, undefined, { weekday: true });
    return { net, text: head.word ? t(`common.${head.word}`) : head.text };
  };
  // The book on a PC: a line an entry, the days as groups (their net beside them), the newest first.
  const cols: Column<LedgerEntry>[] = [
    {
      key: 'what',
      label: t('desk.col.what'),
      cell: (e) => (
        <span className="dt-who">
          {e.source === 'closing' ? (
            <ThemeIcon variant="light" color="gray" size={32} radius="md">
              <IconLock size={16} />
            </ThemeIcon>
          ) : (
            <ThemeIcon variant="light" color={markColor(e)} size={32} radius="md">
              {e.kind === 'in' ? <IconArrowDownLeft size={17} /> : <IconArrowUpRight size={17} />}
            </ThemeIcon>
          )}
          <span style={{ minWidth: 0 }}>
            <span className="dt-main dt-clip">
              {data.photos.has(e.id) && <IconPaperclip size={14} className="inline-icon" aria-label={t('ledger.proof')} />}
              {label(e)}
            </span>
            {(e.note || e.owedTo) && (
              <span className="dt-sub dt-clip">
                {/* On credit, and what is paid towards it: whom the garage owes (v0.61), before the note. */}
                {e.owedTo && <OwedName name={e.owedTo} />}
                {e.owedTo && noteBesides(e) ? ' · ' : ''}
                {noteBesides(e)}
              </span>
            )}
          </span>
        </span>
      ),
    },
    {
      key: 'car',
      label: t('desk.col.job'),
      cell: (e) => {
        const v = e.vehicleId ? data.vehicles.get(e.vehicleId) : undefined;
        const o = e.orderId ? data.orders.get(e.orderId) : undefined;
        const who = whoOf(e, data);
        if (!v && !o && !who) return null;
        return (
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            {v && <PlateText plate={v.plate} size="xs" />}
            <span className="dt-sub dt-clip" style={{ marginTop: 0 }}>
              {[o ? `№${o.number}` : '', who].filter(Boolean).join(' · ')}
            </span>
          </span>
        );
      },
    },
    {
      key: 'amount',
      label: t('desk.col.amount'),
      align: 'right',
      nowrap: true,
      width: 136,
      // As a bank shows it: money in green with a plus, money out with a minus.
      cell: (e) => <Money fils={e.kind === 'in' ? e.amountFils : -e.amountFils} c={e.kind === 'in' ? 'green.7' : undefined} fw={600} signed />,
    },
    // Two columns, one meaning each (v1.69, PC audit Ф3: «Касса» held the cash left on one line and «Карта» on the next).
    {
      key: 'way',
      label: t('desk.col.way'),
      nowrap: true,
      muted: true,
      width: 136,
      // How it went; an expense on credit — and what is still owed (v0.58), under it: on one line it was cut to «В кредит · ост…» (v1.123).
      cell: (e) => (
        <>
        <span className="dt-clip">
          {fullyFromVoucher(e) ? t('voucher.from') : e.ownerWay ? t(`payment.method.${e.ownerWay}`) : e.method ? wayLabel(t, e.method, e.kind) + (e.wayAsk ? '?' : '') : e.purse === 'outside' ? wayLabel(t, 'outside', e.kind) : t(`payment.method.${e.purse === 'credit' ? 'credit' : e.purse === 'cash' ? 'cash' : 'card'}`)}
        </span>
        {/* (v1.168: paid to the owner, by his own word — «Перевод» and under it «Мимо кассы»: on one line it was cut) */}
        {e.ownerWay && (
          <span className="dt-sub dt-clip" data-owner-way>
            {t('ledger.outside')}
          </span>
        )}
        {e.purse === 'credit' && (
          <span className="dt-sub dt-clip" style={{ color: e.leftFils ? 'var(--mantine-color-orange-7)' : undefined }}>
            {afterOf(e, t, true)}
          </span>
        )}
        {awaitsArrival(e) && (
          <span className="dt-sub dt-clip" style={{ color: 'var(--mantine-color-orange-7)' }} data-arrive-mark>
            {t('ledger.arrivedAsk')}
          </span>
        )}
        </>
      ),
    },
    {
      key: 'cash',
      label: t('desk.col.cash'),
      align: 'right',
      nowrap: true,
      muted: true,
      width: 124,
      // The cash after it, as the money sheet's «Cash Balance»; nothing past the cash box.
      cell: (e) => (e.purse === 'cash' ? formatAed(e.cashAfter).replace(/^-/, '−') : null),
    },
  ];
  const deskBook = (
    <DataTable
      sections={[...days.entries()].map(([day, list]) => {
        const h = dayHead(day, list);
        return {
          key: day,
          rows: list,
          head: (
            <span className="dt-group-head">
              <span className="day-head">{h.text}</span>
              <span className="tnum" style={{ color: h.net >= 0 ? 'var(--mantine-color-green-7)' : undefined }}>
                {h.net >= 0 ? '+' : '−'}
                {formatAed(Math.abs(h.net))}
              </span>
            </span>
          ),
        };
      })}
      // No job on any line of the month — no «Заказ» column; «Что» takes its room (П4: an empty column, «Что» cut).
      columns={rows.some((e) => e.vehicleId || e.orderId || whoOf(e, data)) ? cols : cols.filter((c) => c.key !== 'car')}
      rowKey={(e) => `${e.source}-${e.id}`}
      onRow={setOpen}
      label={t('money.book')}
      page
    />
  );

  return (
    <Stack gap="lg" className={phone ? undefined : 'desk-ledger'}>
      <MoneySide phone={phone}>
      {/* On a PC the month stands over the column with what came and went in it; on a phone it is the first of the filters. */}
      {!phone && (
        <div className="surface ledger-month">
          <MonthField value={month} onChange={setMonth} />
          <MonthWays m={shown} />
        </div>
      )}
      <div className="ledger-adds">
        <Button size="lg" leftSection={<IconArrowUpRight size={20} stroke={2} />} onClick={() => setSheet({ kind: 'out' })} data-add="out">
          {t('ledger.out')}
        </Button>
        <Button size="lg" color="gray" variant="light" leftSection={<IconArrowDownLeft size={20} stroke={2} />} onClick={() => setSheet({ kind: 'in' })} data-add="in">
          {t('ledger.in')}
        </Button>
        <DayReportButton entries={book.entries} />
      </div>

      {/* One row of filters — income or expenses, cash or card (a second tap takes one off) — and the search. */}
      <Stack gap="xs" maw={560}>
        <SearchField placeholder={t('ledger.search')} value={q} onChange={setQ} />
        <div className="chip-row bleed ledger-filters">
          {phone && <MonthChip value={month} months={months} onChange={setMonth} />}
          {(['in', 'out'] as const).map((k) => (
            <button key={k} type="button" className="chip" data-active={kind === k} aria-pressed={kind === k} onClick={() => setKind(kind === k ? 'all' : k)} style={{ '--chip-on': `var(--mantine-color-${k === 'in' ? 'green' : 'red'}-filled)`, '--chip-ink': `var(--mantine-color-${k === 'in' ? 'green' : 'red'}-6)` } as React.CSSProperties}>
              {k === 'in' ? <IconArrowDownLeft size={17} stroke={2.2} aria-hidden /> : <IconArrowUpRight size={17} stroke={2.2} aria-hidden />}
              {k === 'in' ? t('ledger.ins') : t('ledger.outs')}
            </button>
          ))}
          {(['cash', 'card', 'outside', 'credit'] as const).filter((p) => (p !== 'outside' && p !== 'credit') || purse === p || totals[p].inFils || totals[p].outFils).map((p) => {
            const I = p === 'credit' ? PURSE_ICON.credit : p === 'cash' ? IconCash : p === 'outside' ? IconUserDollar : IconCreditCard;
            return (
              <button key={p} type="button" className="chip" data-active={purse === p} aria-pressed={purse === p} data-purse={p} onClick={() => setPurse(purse === p ? 'all' : p)}>
                <I size={17} stroke={2} aria-hidden />
                {p === 'outside' ? t('ledger.outside') : t(`payment.method.${p}`)}
              </button>
            );
          })}
        </div>
        {filtered && rows.length > 0 && (
          <Text size="sm" fw={600} c="dimmed" className="tnum" data-ledger-found>
            {t('ledger.found', { n: rows.length })} · <Money fils={foundSum} signed />
          </Text>
        )}
      </Stack>
      </MoneySide>

      {rows.length === 0 ? (
        <EmptyState icon={IconBook2} title={t('ledger.empty')}>
          {t('ledger.emptyHint')}
        </EmptyState>
      ) : !phone ? (
        <div key={view} className={view === firstView.current ? undefined : 'fade-enter'}>
          {deskBook}
        </div>
      ) : (
        // Another month or filter: the list comes in with a soft fade (the old one does not just blink away);
        // not when the tab opens — the book is simply there.
        <Stack gap="lg" key={view} className={view === firstView.current ? undefined : 'fade-enter'}>
          <PhoneBook days={days} total={rows.length} asked={q} book={data} label={label} onOpen={setOpen} />
        </Stack>
      )}

      <EntrySheet opened={!!sheet} onClose={() => setSheet(null)} preset={sheet ?? undefined} />
      <SheetFor value={open}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={data.cats} onClose={() => setOpen(null)} />}</SheetFor>
    </Stack>
  );
}

/** A money tab's left column on a PC (v1.88, note #69): one box, staying under Money's head while the list beside it scrolls; on a phone — nothing of its own. */
function MoneySide({ phone, children }: { phone: boolean; children: ReactNode }) {
  return phone ? <>{children}</> : <div className="money-side">{children}</div>;
}
