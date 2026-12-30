import { moveWords } from './closingWords';
import { ActionIcon, Alert, Badge, Box, Button, Group, Modal, Progress, Stack, Text, TextInput, ThemeIcon } from '@mantine/core';
import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconCashRegister,
  IconChartBar,
  IconFiles,
  IconLock,
  IconPaperclip,
  IconPlus,
  IconReceipt2,
  type Icon,
} from '@tabler/icons-react';
import { memo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { ZamCorner } from '../zam/ZamCorner';
import { MoreButton } from '../../ui/MoreButton';
import type { TFunction } from 'i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { dayShort, dubaiTime, formatDate, formatDateTime, monthKey } from '../../domain/dates';
import { expenseEntry, withEntries } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { keepGrade, keepTogether, NBSP } from '../../domain/nbsp';
import type { CashReason, Expense, ExpenseMethod } from '../../domain/types';
import { expenseNoteLine } from '../../domain/paperLines';
import { loadCredits } from '../../services/debts';
import { loadLedger } from '../../services/ledger';
import { owedNames } from '../../services/lenders';
import { addCashMovement, cashState, closeCashDay } from '../../services/money';
import { proofIndex } from '../../services/proofs';
import { removeEntry } from '../../services/entries';
import { EmptyState, List, ListRow, MediaImage, Money, MoneyInput, PageHeader, PageSkeleton, PlateText, ScrollTabs, Section, SelectCard, undoToast } from '../../ui/components';
import { MonthField } from '../../ui/DateFields';
import { useKeepTyped } from '../../ui/keepTyped';
import { useMoreRows } from '../../ui/moreRows';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { useKeyboardOnOpen } from '../../ui/keyboard';
import { stepMainTab } from '../../ui/mainSwipe';
import { hintNavigation } from '../../ui/stack';
import { useTabSwipe } from '../../ui/tabSwipe';
import { useTabScroll } from '../../ui/tabScroll';
import { DebtsOverview } from './Debts';
import { DayReportButton } from './DayReport';
import { EntryDetails, LedgerTab, useCategoryLabel } from './LedgerTab';
import { haptic } from '../../ui/haptics';
import { SimpleGrid } from '../../ui/SimpleGrid';
import { EntrySheet, PURSE_ICON, wayLabel } from './MoneyEntry';
import { MoneySheetActions } from './MoneySheetActions';
import { MoneyOverview } from './MoneyOverview';
import { OwedName } from './OwedTo';
import { SalariesTab } from './Salaries';
import { expenseCatName } from '../../domain/expenseCats';
import { limitWords } from '../../domain/overLimit';

const METHOD_ICON: Record<ExpenseMethod, Icon> = PURSE_ICON;

/** A moment as people say it (v0.99, audit Ф32): «Сегодня 20:28», «Вчера 09:10», «14/11 18:02». */
function whenSaid(t: TFunction, iso: string): string {
  const d = dayShort(iso);
  const day = d.word ? t(`common.${d.word}`) : d.text;
  return `${day} ${dubaiTime(iso)}`;
}

/** A day with no time to it, the same way: «Вчера», «23/12». */
function daySaid(t: TFunction, day: string): string {
  const d = dayShort(`${day}T08:00:00.000Z`);
  return d.word ? t(`common.${d.word}`) : d.text;
}

function CashTab() {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  // The cash box with the book: a movement opens as its line of the book (the job's payment, the income, the
  // expense or the movement itself), with its photos — the same sheet as in "Book".
  const data = useScreenLiveQuery(async () => {
    const [st, book, cats] = await Promise.all([cashState(), loadLedger(), db.expenseCategories.toArray()]);
    const lines = withEntries(st.lines, book.entries).reverse();
    return { st, lines, cats, photos: await proofIndex(lines.map((l) => l.entry.id)) };
  }, []);
  const closings = useScreenLiveQuery(async () => (await db.cashClosings.toArray()).sort((a, b) => b.closedAt.localeCompare(a.closedAt)).slice(0, 30), []);
  const label = useCategoryLabel(data?.cats);
  const [opened, setOpened] = useState<string | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  // Nothing picked when it opens (v1.18.3, audit Д12: «Расход · Сдал владельцу» was there, the last pick kept).
  const [dir, setDir] = useState<'in' | 'out'>();
  const [reason, setReason] = useState<CashReason>();
  const openMove = () => {
    setDir(undefined);
    setReason(undefined);
    setAmount(undefined);
    setNote('');
    setMoveOpen(true);
  };
  const [amount, setAmount] = useState<number>();
  const [note, setNote] = useState('');
  const [closeOpen, setCloseOpen] = useState(false);
  // The counted cash takes the keyboard as «Закрыть день» opens (ui/keyboard.ts, v1.40.5).
  useKeyboardOnOpen(closeOpen);
  const [actual, setActual] = useState<number>();
  const [comment, setComment] = useState('');
  // Typed and not saved — not lost to a stray tap (v1.18.3, audit Д11).
  const keepMove = useKeepTyped(moveOpen && (!!amount || !!note.trim()), () => setMoveOpen(false));
  const keepClose = useKeepTyped(closeOpen && actual !== undefined, () => setCloseOpen(false));
  // On a PC (v0.41): the box and its closings in a column, the movements beside them.
  const phone = usePhone();
  if (!data) return <PageSkeleton />;
  const { st } = data;
  // The sheet follows its entry as it changes; when the day is closed, the line is gone and the sheet with it.
  const open = opened ? data.lines.find((l) => l.m.id === opened)?.entry : undefined;
  const diff = actual !== undefined ? actual - st.expected : 0;
  // The button says what is still missing, as the expense sheet's does (v1.69, PC audit Ф1: every reason needs a comment, and
  // without one the sheet answered «Укажите причину» with a reason chosen).
  const moveMissing = !dir ? t('cash.pickDir') : !reason ? t('cash.pickReason') : !amount ? t('ledger.missing.amount') : !note.trim() ? t('cash.needComment') : undefined;
  const moveLabel = moveMissing ?? `${t(dir === 'in' ? 'cash.putIn' : 'cash.takeOut')} · ${formatAed(amount ?? 0)}`;
  const saveMove = () => {
    // The button already says what is missing: a tap on it only buzzes.
    if (moveMissing || !dir || !reason) return haptic('error');
    return run(async () => {
      const id = await addCashMovement({ direction: dir, amountFils: amount ?? 0, reason, note });
      setMoveOpen(false);
      setAmount(undefined);
      setNote('');
      undoToast(moveLabel, t('common.undo'), () => void removeEntry({ source: 'movement', id }));
    });
  };
  // The day's close says what it records (v1.18.3, audit Д15) and can be taken back.
  const closeLabel = actual === undefined ? t('cash.close') : `${t('cash.close')} · ${formatAed(actual)}${diff ? ` (${t('cash.diffShort', { sum: `${diff > 0 ? '+' : '−'}${formatAed(Math.abs(diff))}` })})` : ''}`;
  const saveClose = () =>
    run(async () => {
      const c = await closeCashDay(actual ?? 0, comment);
      setCloseOpen(false);
      setActual(undefined);
      setComment('');
      undoToast(t('cash.closed'), t('common.undo'), () => void removeEntry({ source: 'closing', id: c.id }));
    });
  return (
    <Stack gap="lg" className={phone ? undefined : 'desk-cash'}>
      <Box p="lg" className="surface">
        <div className="eyebrow">{t('cash.expected')}</div>
        <Text fz={40} lh={1.1} mt={4}>
          <Money fils={st.expected} display />
        </Text>
        {/* How the figure is made up: rows of "label — amount", as on an iPhone receipt. */}
        <div className="kv-rows">
          <div className="kv-row">
            {/* «После закрытия» read as what comes after the close (v1.69, PC audit Ф5): the balance the last close left. */}
            <span>{st.lastClosing ? t('cash.openingAt', { date: formatDate(st.lastClosing.closedAt).slice(0, 5) }) : t('cash.opening')}</span>
            <Money fils={st.opening} />
          </div>
          <div className="kv-row">
            <span>{t('cash.in')}</span>
            <Money fils={st.inFils} c="green.7" />
          </div>
          <div className="kv-row">
            <span>{t('cash.out')}</span>
            <Money fils={st.outFils} c="var(--cash-danger)" />
          </div>
        </div>
        <Stack mt="lg" gap="xs">
          <Button fullWidth leftSection={<IconLock size={18} />} onClick={() => setCloseOpen(true)}>
            {t('cash.closeDay')}
          </Button>
          <Button fullWidth variant="light" onClick={openMove}>
            {t('cash.addMovement')}
          </Button>
          {/* v1.90: after the count — the day's money for the owner. */}
          <DayReportButton plain />
        </Stack>
        {st.lastClosing && (
          <Text size="xs" c="dimmed" mt="sm">
            {t('cash.lastClosed', { date: formatDateTime(st.lastClosing.closedAt) })}
          </Text>
        )}
      </Box>
      <Section title={t('cash.movements')} mt={0}>
        {data.lines.length === 0 ? (
          <EmptyState icon={IconCashRegister}>{t('cash.noMovements')}</EmptyState>
        ) : (
          <List>
            {/* The newest first, each on its operation's own day (a sheet's row on its day, not the import's) and
                with what was in the box after it — as the money sheet's "Cash Balance". A tap opens it; one with
                photos has a paperclip, as in the book. */}
            {data.lines.map(({ m, date, timed, after, entry }) => (
              <ListRow
                key={m.id}
                onClick={() => setOpened(m.id)}
                left={
                  <ThemeIcon variant="light" color={m.direction === 'in' ? 'green' : 'red'} size={38} radius="md">
                    {m.direction === 'in' ? <IconArrowDownLeft size={19} /> : <IconArrowUpRight size={19} />}
                  </ThemeIcon>
                }
                title={
                  phone ? (
                    <Text span fz={16} fw={600} lineClamp={1}>
                      {t(`cashReason.${m.reason}`)}
                    </Text>
                  ) : (
                    t(`cashReason.${m.reason}`)
                  )
                }
                subtitle={
                  phone ? (
                    // As its line of the book (v1.123): whom, what, then when — no «·» hanging at an end.
                    <Stack gap={3} mt={1}>
                      {entry.owedTo && (
                        <Text span size="sm" lh={1.3} style={{ display: 'flex', minWidth: 0 }}>
                          <OwedName name={entry.owedTo} />
                        </Text>
                      )}
                      {m.note && m.note !== entry.owedTo && (
                        <Text span size="sm" c="var(--mantine-color-text)" lineClamp={2} lh={1.3}>
                          {keepGrade(m.note.replace(/ · /g, ` ·${NBSP}`))}
                        </Text>
                      )}
                      <Text span size="xs" c="dimmed">
                        {data.photos.has(entry.id) && <IconPaperclip size={13} className="inline-icon" aria-label={t('ledger.proof')} />}
                        {timed ? whenSaid(t, m.at) : daySaid(t, date)}
                      </Text>
                    </Stack>
                  ) : (
                  <>
                    {data.photos.has(entry.id) && <IconPaperclip size={13} className="inline-icon" aria-label={t('ledger.proof')} />}
                    {/* A credit paid: to whom (v0.61). */}
                    {entry.owedTo && (
                      <>
                        <OwedName name={entry.owedTo} />
                        {' · '}
                      </>
                    )}
                    {/* The note when it says more than whom (Ф4: «Al Futtaim Parts · Сегодня 21:34 · Al Futtaim Parts»). */}
                    {`${timed ? whenSaid(t, m.at) : formatDate(date)}${m.note && m.note !== entry.owedTo ? ` · ${m.note}` : ''}`}
                  </>
                  )
                }
                right={
                  <Stack gap={0} align="flex-end">
                    {phone ? (
                      <Money fils={m.direction === 'in' ? m.amountFils : -m.amountFils} c={m.direction === 'in' ? 'green.7' : undefined} fw={600} signed size="sm" />
                    ) : (
                      <Money fils={m.direction === 'in' ? m.amountFils : -m.amountFils} c={m.direction === 'in' ? 'green' : 'red'} size="sm" />
                    )}
                    <Text size="xs" c="dimmed" className="tnum" style={{ whiteSpace: 'nowrap' }}>
                      {t('ledger.cashShort')} {formatAed(after, undefined, !phone).replace(/^-/, '−')}
                    </Text>
                  </Stack>
                }
              />
            ))}
          </List>
        )}
      </Section>
      <SheetFor value={open}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={data.cats} onClose={() => setOpened(null)} />}</SheetFor>
      {!!closings?.length && (
        <Section title={t('cash.history')} mt={0}>
          <List>
            {closings.map((c) => (
              <ListRow
                key={c.id}
                title={closings.filter((x) => x.date === c.date).length > 1 ? formatDateTime(c.closedAt) : formatDate(c.date)}
                subtitle={`${t('cash.expected')} ${formatAed(c.expectedFils)} · ${t('cash.actual')} ${formatAed(c.actualFils)} · ${t('payment.method.card')} ${formatAed(c.cardTotalFils)}${c.comment ? ` · ${c.comment}` : ''}${moveWords(t, c.moved).map((w) => ` · ${w}`).join('')}`}
                right={c.diffFils !== 0 ? <Badge color={c.diffFils < 0 ? 'red' : 'orange'}>{`${c.diffFils > 0 ? '+' : '−'}${formatAed(Math.abs(c.diffFils))}`}</Badge> : <Badge color="green">{t('cash.matched')}</Badge>}
              />
            ))}
          </List>
        </Section>
      )}
      <Modal opened={moveOpen} onClose={keepMove.close} closeOnClickOutside={keepMove.outside} title={t('cash.addMovement')}>
        {keepMove.ask}
        <Stack>
          <SimpleGrid cols={2} spacing="xs">
            {(['in', 'out'] as const).map((d) => (
              <SelectCard key={d} active={dir === d} onClick={() => setDir(d)} data-cash-dir={d}>
                <Group gap={6}>
                  {d === 'in' ? <IconArrowDownLeft size={18} color="var(--mantine-color-green-6)" /> : <IconArrowUpRight size={18} color="var(--mantine-color-red-6)" />}
                  <Text fw={600} size="sm">
                    {t(`cash.${d}`)}
                  </Text>
                </Group>
              </SelectCard>
            ))}
          </SimpleGrid>
          <div className="chip-row wrap" role="radiogroup" aria-label={t('common.comment')} data-cash-reasons>
            {(['collection', 'adjustment', 'other'] as const).map((r) => (
              <button key={r} type="button" className="chip" role="radio" aria-checked={reason === r} data-active={reason === r} onClick={() => setReason(r)}>
                {t(`cash.reasonChip.${r}`)}
              </button>
            ))}
          </div>
          <MoneyInput label={t('common.amount')} value={amount} onChange={setAmount} />
          <TextInput label={t('common.comment')} value={note} onChange={(e) => setNote(e.currentTarget.value)} description={t('cash.commentHint')} />
          <Button loading={busy} color={dir === 'in' ? 'green' : dir === 'out' ? 'red' : undefined} onClick={saveMove} data-cash-move-save>
            {moveLabel}
          </Button>
        </Stack>
      </Modal>
      <Modal opened={closeOpen} onClose={keepClose.close} closeOnClickOutside={keepClose.outside} title={t('cash.closeDay')}>
        {keepClose.ask}
        <Stack>
          <Box className="surface-soft" p="md">
            <div className="eyebrow">{t('cash.shouldBe')}</div>
            <Text fz={28}>
              <Money fils={st.expected} display />
            </Text>
          </Box>
          <MoneyInput label={t('cash.counted')} value={actual} onChange={setActual} autoFocus />
          {actual !== undefined && diff === 0 && <Alert color="green">{t('cash.match')}</Alert>}
          {actual !== undefined && diff !== 0 && (
            <>
              <Alert color={diff < 0 ? 'red' : 'orange'} title={t(diff < 0 ? 'cash.short' : 'cash.over', { sum: formatAed(Math.abs(diff)) })} data-cash-diff={diff < 0 ? 'short' : 'over'} />
              <div className="chip-row wrap" data-diff-reasons>
                {(['change', 'unwritten', 'owner'] as const).map((r) => (
                  <button key={r} type="button" className="chip" data-active={comment === t(`cash.why.${r}`)} onClick={() => setComment(t(`cash.why.${r}`))}>
                    {t(`cash.why.${r}`)}
                  </button>
                ))}
              </div>
              <TextInput label={t('common.comment')} required value={comment} onChange={(e) => setComment(e.currentTarget.value)} />
            </>
          )}
          <Button loading={busy} disabled={actual === undefined} leftSection={<IconLock size={18} />} onClick={saveClose} data-cash-close>
            {closeLabel}
          </Button>
        </Stack>
      </Modal>
    </Stack>
  );
}

/** A month's expenses with their photos, whose they are and what is still owed on them. */
async function loadMonthExpenses(month: string) {
  const [list, cats, vehicles, credits] = await Promise.all([
    db.expenses.filter((e) => e.date.startsWith(month) && !e.voidedAt).reverse().sortBy('date'),
    db.expenseCategories.toArray(),
    db.vehicles.toArray(),
    loadCredits(),
  ]);
  // Another one than the seller (v0.61 — a person who paid for it, v1.111 — another supplier): named on its row, the shop in the title.
  const [photos, owedTo] = await Promise.all([proofIndex(list.map((e) => e.id)), owedNames(list)]);
  // On credit: what is still owed on each (counted as spent all the same — once, when it was taken).
  const owed = new Map(credits.map((c) => [c.expense.id, c.leftFils]));
  return { list, cats, photos, owed, owedTo, vehicles: new Map(vehicles.map((v) => [v.id, v])) };
}
type MonthExpenses = Awaited<ReturnType<typeof loadMonthExpenses>>;

const ExpenseRow = memo(function ExpenseRow({ e, data, onOpen }: { e: Expense; data: MonthExpenses; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const phone = usePhone();
  const c = data.cats.find((x) => x.id === e.categoryId);
  const I = METHOD_ICON[e.method];
  const owed = e.method === 'credit' ? data.owed.get(e.id) ?? 0 : 0;
  const title = `${c ? expenseCatName(c, lang) : ''}${e.vendor ? ` ·${NBSP}${e.vendor}` : ''}`;
  const plate = e.vehicleId ? data.vehicles.get(e.vehicleId)?.plate : undefined;
  const rest = [expenseNoteLine(e) ?? '', limitWords(e) ? `⚠ ${limitWords(e)}` : ''].filter(Boolean).join(` ·${NBSP}`);
  return (
    <ListRow
      onClick={() => onOpen(e.id)}
      left={
        data.photos.has(e.id) ? (
          <MediaImage id={data.photos.get(e.id)!} h={40} />
        ) : (
          <ThemeIcon variant="light" color={e.method === 'credit' ? 'orange' : 'gray'} size={40} radius="md">
            <I size={19} />
          </ThemeIcon>
        )
      }
      title={
        phone ? (
          <Text span fz={16} fw={600} lineClamp={2}>
            {title}
          </Text>
        ) : (
          title
        )
      }
      subtitle={
        phone ? (
          // v1.123 — a line each, as in the book: whom it is owed to · the car, when, how · what is left and what it was. (In one row
          // the name shrank to «Ка…», the plate stood between two lines, «осталось» lost its sum.)
          <Stack gap={2} mt={1}>
            {data.owedTo.get(e.id) && (
              <Text span size="sm" lh={1.3} style={{ display: 'flex', minWidth: 0 }}>
                <OwedName name={data.owedTo.get(e.id)!} />
              </Text>
            )}
            <Group gap={6} wrap="nowrap">
              {plate && <PlateText plate={plate} size="xs" />}
              <Text span size="xs" c="dimmed" lineClamp={1}>
                {[formatDate(e.date), wayLabel(t, e.method, 'out'), e.vatFils ? keepTogether(`VAT ${formatAed(e.vatFils, undefined, false)}`) : ''].filter(Boolean).join(` ·${NBSP}`)}
              </Text>
            </Group>
            {(owed > 0 || rest) && (
              <Text span size="xs" c="dimmed" lineClamp={1}>
                {owed > 0 && (
                  <Text span inherit c="orange.7" fw={600}>
                    {keepTogether(t('debt.leftSum', { sum: formatAed(owed, undefined, false) }))}
                  </Text>
                )}
                {owed > 0 && rest && ` ·${NBSP}`}
                {rest}
              </Text>
            )}
          </Stack>
        ) : (
        <Group gap={6} wrap="nowrap" mt={2}>
          {/* On credit — whom it is owed to; a debt given back (v1.61) — whom it was paid to. */}
          {data.owedTo.get(e.id) && (
            <Text span size="xs" style={{ display: 'flex', minWidth: 0, flexShrink: 1 }}>
              <OwedName name={data.owedTo.get(e.id)!} />
            </Text>
          )}
          {e.vehicleId && data.vehicles.get(e.vehicleId) && <PlateText plate={data.vehicles.get(e.vehicleId)!.plate} size="xs" />}
          <Text span size="xs" c="dimmed" lineClamp={2}>
            {`${formatDate(e.date)} · ${wayLabel(t, e.method, 'out')}`}
            {owed > 0 && (
              <Text span inherit c="orange.7" fw={600}>
                {` · ${t('debt.leftSum', { sum: formatAed(owed) })}`}
              </Text>
            )}
            {`${e.vatFils ? ` · VAT ${formatAed(e.vatFils)}` : ''}${expenseNoteLine(e) ? ` · ${expenseNoteLine(e)}` : ''}${limitWords(e) ? ` · ⚠ ${limitWords(e)}` : ''}`}
          </Text>
        </Group>
        )
      }
      right={<Money fils={e.amountFils} size="sm" />}
    />
  );
});

/** The month's expenses, drawn as they are scrolled (v1.108) — by themselves: the next ones come without those above being made again. */
const ExpenseRows = memo(function ExpenseRows({ data, asked, onOpen }: { data: MonthExpenses; asked: string; onOpen: (id: string) => void }) {
  const drawn = useMoreRows(data.list.length, asked, 14, 0, 6);
  return (
    <>
      <List>
        {data.list.slice(0, drawn.limit).map((e) => (
          <ExpenseRow key={e.id} e={e} data={data} onOpen={onOpen} />
        ))}
      </List>
      {drawn.more()}
    </>
  );
});

function ExpensesTab({ addOpen }: { addOpen: boolean }) {
  const { t } = useTranslation();
  const openPapers = useNavigate();
  const lang = useLang();
  const [open, setOpen] = useState(addOpen);
  const [shown, setShown] = useState<string | null>(null);
  const [month, setMonth] = useState(monthKey());
  const data = useScreenLiveQuery(() => loadMonthExpenses(month), [month]);
  // The open one is read by itself: moved to another month (v0.23), it stays open and follows; deleted — it closes.
  const opened = useScreenLiveQuery(async () => (shown ? ((await db.expenses.get(shown)) ?? null) : null), [shown]);
  const label = useCategoryLabel(data?.cats);
  // On a PC (v0.41): the month and its sums in a column, the expenses beside them.
  const phone = usePhone();
  if (!data) return <PageSkeleton />;
  const expense = opened && opened.id === shown && !opened.voidedAt ? opened : undefined;
  // Whom it is owed or paid to, when not the seller (v0.61, v1.61, v1.111): named in its sheet, as the book names him.
  const to = expense ? data.owedTo.get(expense.id) : undefined;
  const entry = expense ? { ...expenseEntry(expense), ...(to ? { owedTo: to } : {}), cashAfter: 0, cardAfter: 0 } : undefined;
  const byCat = (id: string) => data.list.filter((e) => e.categoryId === id).reduce((s, e) => s + e.amountFils, 0);
  const total = data.list.reduce((s, e) => s + e.amountFils, 0);
  const cats = data.cats.filter((c) => c.active && (byCat(c.id) > 0 || c.monthlyLimitFils > 0)).sort((a, b) => byCat(b.id) - byCat(a.id));
  return (
    <Stack gap="lg" className={phone ? undefined : 'desk-expenses'}>
      <MonthField value={month} onChange={setMonth} />
      <Button size="md" color="gray" variant="light" leftSection={<IconPlus size={20} />} onClick={() => setOpen(true)}>
        {t('expense.add')}
      </Button>
      {/* v1.05: the suppliers' paper invoices read in bulk — what they teach, not money. */}
      <Button size="md" variant="default" leftSection={<IconFiles size={20} />} onClick={() => openPapers('/money/papers')} data-route="/money/papers" data-open-papers>
        {t('papers.open')}
      </Button>
      <Box className="surface" p="md">
        <Group justify="space-between" mb="md">
          <div>
            <div className="eyebrow">{t('expense.monthTotal')}</div>
            <Text fz={28}>
              <Money fils={total} display />
            </Text>
          </div>
        </Group>
        <Stack gap="sm">
          {cats.map((c) => {
            const s = byCat(c.id);
            const pct = c.monthlyLimitFils ? (s / c.monthlyLimitFils) * 100 : 0;
            return (
              <div key={c.id}>
                <Group justify="space-between" mb={4} wrap="nowrap">
                  <Text size="sm" fw={500}>
                    {expenseCatName(c, lang)}
                  </Text>
                  <Text size="sm" className="tnum" c={pct > 100 ? 'red' : undefined} fw={600}>
                    <Money fils={s} />
                    {c.monthlyLimitFils ? (
                      <Text span c="dimmed" fw={400} size="xs">
                        {' '}
                        / {formatAed(c.monthlyLimitFils)}
                      </Text>
                    ) : null}
                  </Text>
                </Group>
                {/* Every category its bar (Ф5: «Запчасти» had none): against its limit, or — without one — its share of the month, grey. */}
                {c.monthlyLimitFils > 0 ? (
                  <Progress value={Math.min(100, pct)} color={pct > 100 ? 'red' : pct > 80 ? 'orange' : 'cobalt'} size="sm" />
                ) : (
                  <Progress value={total ? (s / total) * 100 : 0} color="gray" size="sm" />
                )}
              </div>
            );
          })}
        </Stack>
      </Box>
      {data.list.length === 0 ? (
        <EmptyState icon={IconReceipt2}>{t('expense.empty')}</EmptyState>
      ) : (
        <ExpenseRows data={data} asked={month} onOpen={setShown} />
      )}
      <EntrySheet opened={open} onClose={() => setOpen(false)} preset={OUT} />
      <SheetFor value={entry}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={data.cats} onClose={() => setShown(null)} />}</SheetFor>
    </Stack>
  );
}

const OUT = { kind: 'out' as const };

const MONEY_TABS = ['book', 'cash', 'expenses', 'salaries', 'debts'];

export function MoneyPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  // An old or mistyped link opens the book, not an empty screen.
  const asked = params.get('tab') ?? 'book';
  const tab = MONEY_TABS.includes(asked) ? asked : 'book';
  const navigate = useNavigate();
  // Past the book or the debts, the swipe goes on to the tab bar's places beside Money (v0.30).
  const mainEdge = (dir: 1 | -1) => void stepMainTab(navigate, hintNavigation, '/money', dir);
  const sw = useTabSwipe(MONEY_TABS, tab, (v) => setParams({ tab: v }, { replace: true }), mainEdge);
  // The debts' own pages (owed · we owe): past them, on to Money's tab beside — or past Money's, the tab bar's.
  const debtsEdge = (dir: 1 | -1) => {
    const to = MONEY_TABS[MONEY_TABS.indexOf('debts') + dir];
    if (to) setParams({ tab: to }, { replace: true });
    else mainEdge(dir);
  };
  const phone = usePhone();
  useTabScroll(tab, phone);
  // v1.88 (the owner's note #69: «когда прокручиваю на ПК эту область, только списки должны крутиться, дашборды должны остаться на
  // своих местах»): on a PC the glance and the tabs stay under the screen's bar, the lists scroll under them (desk.css «Money's
  // head stays»); its height — for what sticks under it (the tables' heads, the book's column).
  const head = useRef<HTMLDivElement>(null);
  const [headH, setHeadH] = useState(0);
  useLayoutEffect(() => {
    const el = head.current;
    if (phone || !el) return;
    const ro = new ResizeObserver(() => setHeadH(el.offsetHeight));
    ro.observe(el);
    setHeadH(el.offsetHeight);
    return () => ro.disconnect();
  }, [phone]);
  const tabs = (
      <ScrollTabs
        // v1.19.6: on a phone the five tabs as one segmented control — «Долги» was off the screen's edge
        segmented={phone}
        value={tab}
        onChange={(v) => setParams({ tab: v }, { replace: true })}
        items={[
          { value: 'book', label: t('money.book') },
          { value: 'cash', label: t('money.cash') },
          { value: 'expenses', label: t('money.expenses') },
          { value: 'salaries', label: t('money.salaries') },
          { value: 'debts', label: t('money.debts') },
        ]}
      />
  );
  return (
    <>
      <PageHeader
        title={t('nav.money')}
        corner={<ZamCorner />}
        right={
          <Group gap={8} wrap="nowrap">
            {/* v1.96: the owner's report — the Money Tracker (features/money/tracker). On a phone a round button: with its name the
                header had no room left for «Деньги». */}
            {phone ? (
              <ActionIcon variant="default" size={40} radius="xl" aria-label={t('fin.open')} onClick={() => navigate('/money/tracker')} data-route="/money/tracker" data-fin-open>
                <IconChartBar size={20} />
              </ActionIcon>
            ) : (
              <Button variant="default" radius="xl" size="compact-md" h={40} leftSection={<IconChartBar size={18} />} onClick={() => navigate('/money/tracker')} data-route="/money/tracker" data-fin-open>
                {t('fin.open')}
              </Button>
            )}
            <MoneySheetActions />
            {phone && <MoreButton />}
          </Group>
        }
      />
      {phone ? (
        <div data-zam-under>{tabs}</div>
      ) : (
        <div ref={head} className="money-head" data-money-head>
          {/* v1.19.6: the whole of the money at a glance on a PC — the cash, the month in and out, the debts both ways */}
          <MoneyOverview tab={tab} side={params.get('side') ?? undefined} onGo={(to, side) => setParams(side ? { tab: to, side } : { tab: to }, { replace: true })} />
          {tabs}
        </div>
      )}
      {/* The tabs move like pages: the page follows the finger sideways, the next one comes in beside it. */}
      <div key={tab} ref={sw.panel} className="tab-panel" style={phone ? undefined : ({ '--money-head-h': `${headH}px` } as CSSProperties)}>
        {tab === 'book' && <LedgerTab />}
        {tab === 'cash' && <CashTab />}
        {tab === 'expenses' && <ExpensesTab addOpen={params.get('add') === '1'} />}
        {tab === 'salaries' && <SalariesTab />}
        {tab === 'debts' && <DebtsOverview onEdge={debtsEdge} />}
      </div>
    </>
  );
}
