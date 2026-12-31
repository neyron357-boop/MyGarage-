import { moveWords, shiftWords } from './closingWords';
import type { ClosingShift } from '../../domain/closingMoves';
import { ActionIcon, Box, Button, Group, Modal, Stack, Text, TextInput, ThemeIcon, UnstyledButton } from '@mantine/core';
import { BossSend } from './BossSend';
import { DayReportButton } from './DayReport';
import { useLiveQuery } from 'dexie-react-hooks';
import { IconArrowDownLeft, IconArrowUpRight, IconBook2, IconCash, IconCheck, IconChevronDown, IconCreditCard, IconLock, IconMinus, IconPaperclip, IconPencil, IconPlus, IconReceipt, IconTrash, IconUserDollar } from '@tabler/icons-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { dayHeading, dubaiDate, formatDate, monthKey, monthLong, monthRange } from '../../domain/dates';
import { DEBTS_CODE } from '../../domain/debtPay';
import { moved, noteBesides, periodTotals, tillDay, type LedgerEntry, type Purse } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { keepGrade, NBSP } from '../../domain/nbsp';
import type { ExpenseCategory, ExpenseMethod } from '../../domain/types';
import { companyDebtOf, debtPaymentHistory, debtPaymentParts } from '../../services/debts';
import { debtReceiptPdf, receiptPdf, viewPdf } from '../../services/documents';
import { canSplitExpense, removeEntry, restoreEntry, updateEntry, type EntryPatch } from '../../services/entries';
import { linkSplit, loadLedger, setOpeningBalances, updateExpense, updateIncome, type Links } from '../../services/ledger';
import { proofIndex } from '../../services/proofs';
import { EmptyState, List, ListRow, Money, MoneyInput, PageSkeleton, PlateLine, PlateText, SearchField, undoToast } from '../../ui/components';
import { DayPill, MonthField } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { Fold } from '../../ui/Fold';
import { afterStep } from '../../ui/historyLayer';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { DataTable, type Column } from '../../ui/DataTable';
import { useMoreRows } from '../../ui/moreRows';
import { CreditSheet } from './Debts';
import { ShareEntryButton } from './ShareEntry';
import { PaperLines } from './PaperLines';
import { AiMark } from '../ai/Ai';
import { EntrySheet, expenseCatOrder, IncomeChips, PURSE_ICON, PursePicker, SplitExpense, SplitParts, useCompany, useIncomeCategories, useIncomeLabel, wayLabel, type EntryPreset } from './MoneyEntry';
import { LinkPicker } from './LinkPicker';
import { ExpenseOwedTo, OwedName } from './OwedTo';
import { PaidSignLine } from './PaidSign';
import { ExpenseSeller } from './ExpenseSeller';
import { MoneyTrailBlock } from './MoneyTrail';
import { Proofs } from './Proofs';
import { VoucherOffer, VoucherUses } from './Vouchers';
import { EntryWritten } from './WrittenAt';
import { SalaryEntryBlock, salaryLabel } from './Salaries';
import { SheetFor } from '../../ui/lazy';
import { ShelfIntake } from '../parts/ShelfIntake';
import { receiptSeen } from '../../domain/shelfRead';
import { expenseCatName } from '../../domain/expenseCats';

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

function OpeningSheet({ opened, onClose, cash, card, cashLocked }: { opened: boolean; onClose: () => void; cash: number; card: number; cashLocked: boolean }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [c, setC] = useState<number | undefined>(cash);
  return (
    <Modal opened={opened} onClose={onClose} title={t('ledger.opening')}>
      <Stack>
        <Text size="sm" c="dimmed">
          {t('ledger.openingHint')}
        </Text>
        {cashLocked ? (
          <Box className="amount-cell">
            <Text size="sm" fw={500}>
              {t('ledger.cashStart')}
            </Text>
            <Text fz={20} mt={4}>
              <Money fils={cash} display />
            </Text>
          </Box>
        ) : (
          <MoneyInput label={t('ledger.cashStart')} value={c} onChange={setC} />
        )}
        {cashLocked && (
          <Text size="xs" c="dimmed">
            {t('ledger.cashStartLocked')}
          </Text>
        )}
        <Button loading={busy} onClick={() => run(async () => { await setOpeningBalances(cashLocked ? cash : c ?? 0, card); onClose(); }, 'common.saved')}>
          {t('common.save')}
        </Button>
      </Stack>
    </Modal>
  );
}

/** A debt payment: the jobs it went to, with what each got, the invoices from before the app (v0.47), what no debt took. */
function DebtParts({ entry }: { entry: LedgerEntry }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const data = useLiveQuery(async () => {
    const [parts, months] = await Promise.all([debtPaymentParts(entry.id), debtPaymentHistory(entry.id)]);
    const orders = await db.orders.bulkGet(parts.map((p) => p.orderId));
    const vehicles = await db.vehicles.bulkGet(orders.map((o) => o?.vehicleId ?? ''));
    const customer = entry.customerId ? await db.customers.get(entry.customerId) : undefined;
    return { parts: parts.map((p, i) => ({ ...p, order: orders[i], vehicle: vehicles[i] })), months, customer };
  }, [entry.id, entry.customerId]);
  if (!data) return null;
  const rest = entry.amountFils - data.parts.reduce((s, p) => s + p.amountFils, 0) - data.months.reduce((s, m) => s + m.amountFils, 0);
  const who = data.customer ? (data.customer.type === 'company' && data.customer.companyName ? data.customer.companyName : data.customer.name) || t('customer.noName') : '';
  return (
    <Box>
      <div className="group-title">{who ? `${t('debt.wentTo')} · ${who}` : t('debt.wentTo')}</div>
      <List>
        {data.parts.map((p) => (
          <ListRow
            key={p.orderId}
            chevron
            data-route={`/orders/${p.orderId}`} onClick={() => navigate(`/orders/${p.orderId}`)}
            title={p.order ? `№${p.order.number}` : ''}
            subtitle={p.vehicle && <PlateLine plate={p.vehicle.plate}>{[p.vehicle.make, p.vehicle.model].filter(Boolean).join(' ')}</PlateLine>}
            right={<Money fils={p.amountFils} size="sm" />}
          />
        ))}
        {data.months.map((m) => (
          <ListRow
            key={m.month}
            chevron={!!data.customer}
            onClick={data.customer ? () => navigate(`/customers/${data.customer!.id}`) : undefined}
            title={m.month ? monthLong(m.month, lang) : ''}
            subtitle={t('history.count', { count: m.invoices })}
            right={<Money fils={m.amountFils} size="sm" />}
          />
        ))}
        {rest > 0 && <ListRow title={t('debt.rest')} right={<Money fils={rest} size="sm" c="dimmed" />} />}
      </List>
    </Box>
  );
}

/** v1.107: the expense's category is the AI's — being picked, or picked (a tap on another one below is the manager's word). */
function CatByAi({ expenseId }: { expenseId: string }) {
  const { t } = useTranslation();
  const by = useLiveQuery(async () => (await db.expenses.get(expenseId))?.catAi, [expenseId]);
  if (!by || by === 'off') return null;
  return (
    <Group gap={6} mb={-8} data-cat-by-ai={by === 'wait' ? 'wait' : 'done'}>
      <AiMark size={16} busy={by === 'wait'} />
      <Text size="sm" c="dimmed">
        {t(by === 'wait' ? 'ledger.catWaiting' : 'ledger.catByAi')}
      </Text>
    </Group>
  );
}

/** An expense on credit: what is still owed on it, and the way to pay it. */
function CreditLeft({ expenseId }: { expenseId: string }) {
  const { t } = useTranslation();
  const d = useLiveQuery(async () => (await companyDebtOf(expenseId)) ?? null, [expenseId]);
  const [open, setOpen] = useState(false);
  if (!d) return null;
  return (
    <>
      <Group justify="space-between" wrap="nowrap" className="surface-soft" p="sm">
        <Stack gap={0}>
          <Text size="sm" c="dimmed">
            {t('debt.left')}
          </Text>
          <Money fils={d.leftFils} c={d.leftFils > 0 ? 'orange.7' : 'green.7'} />
        </Stack>
        {d.leftFils > 0 && (
          <Button variant="light" color="gray" onClick={() => setOpen(true)}>
            {t('debt.payCredit')}
          </Button>
        )}
      </Group>
      <SheetFor value={open && expenseId}>{(id, o) => <CreditSheet expenseId={id} opened={o} onClose={() => setOpen(false)} />}</SheetFor>
    </>
  );
}

/** Whose an operation is, under its sum (v0.99, audit Ф20): the job's plate, number and customer; to whom a credit was paid. */
function EntryWho({ entry }: { entry: LedgerEntry }) {
  const { t } = useTranslation();
  const job = useScreenLiveQuery(async () => {
    if (!entry.orderId) return null;
    const o = await db.orders.get(entry.orderId);
    if (!o) return null;
    const [v, c] = await Promise.all([db.vehicles.get(o.vehicleId), db.customers.get(o.customerId)]);
    return { number: o.number, plate: v?.plate, car: [v?.make, v?.model].filter(Boolean).join(' '), who: c ? (c.type === 'company' && c.companyName) || c.name : '' };
  }, [entry.orderId]);
  if (job)
    return (
      <Group gap={8} wrap="nowrap" mt={-6} data-entry-who>
        {job.plate && <PlateText plate={job.plate} size="xs" />}
        <Text size="sm" c="dimmed" lineClamp={1}>
          {['№' + job.number, job.car, job.who || t('customer.noName')].filter(Boolean).join(' · ')}
        </Text>
      </Group>
    );
  if (entry.source === 'credit' && entry.owedTo)
    return (
      <Text size="sm" c="dimmed" mt={-6} data-entry-who>
        → {entry.owedTo}
      </Text>
    );
  return null;
}

/** A new sum for an operation: typed over the old one, saved with the check (or Enter); the same sum — nothing. */
function AmountEdit({ fils, onSave, onCancel }: { fils: number; onSave: (fils: number) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState<number | undefined>(fils);
  const save = () => (value && value !== fils ? onSave(value) : onCancel());
  return (
    <Group gap="sm" wrap="nowrap" className="rise-enter" style={{ flex: 1 }} onKeyDown={(e) => e.key === 'Enter' && save()}>
      <Box style={{ flex: 1, minWidth: 0 }}>
        <MoneyInput label={undefined} ariaLabel={t('ledger.changeAmount')} value={value} onChange={setValue} autoFocus />
      </Box>
      <ActionIcon size={44} radius="xl" variant="filled" disabled={!value} aria-label={t('common.save')} onClick={save}>
        <IconCheck size={22} />
      </ActionIcon>
    </Group>
  );
}

/**
 * An operation opened from the book, the cash box, the expenses or a debt — any of them (v0.23, the user's call): its sum
 * (a tap — a new one), its day (a tap — the calendar), its way (cash, card, transfer; an expense — on credit too), what
 * it was for, a note and proofs; «Удалить» takes it whole, with «Отменить» right after (services/entries.ts). A cancelled
 * operation (a pair the old «Отменить запись» left in the cash box) and a day closing are only deleted; a debt payment
 * keeps its sum and customer (it was spread over the jobs) — its day and way change. Opened for a value — `SheetFor`.
 */
export function EntryDetails({
  entry,
  label,
  onClose,
  cats,
  opened = true,
  suggest,
  onReport,
}: {
  /** What «В отчёте» closes — and «Отправить владельцу» put into the review (v1.143.6) — when it is more than this sheet (v1.118): the
   *  sheet it was opened from too. */
  onReport?: () => void;
  entry: LedgerEntry;
  label: string;
  onClose: () => void;
  cats?: ExpenseCategory[];
  opened?: boolean;
  /** Other jobs it may be for (v0.50.2: a receipt's likely jobs), a tap each. */
  suggest?: { orderId: string; vehicleId: string; customerId: string; number: number; car: string }[];
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const phone = usePhone();
  // The note saves on its own (on leaving the field): «Удалить» tapped right after it is not held up by that save.
  const noteSave = useAction();
  const [pricing, setPricing] = useState(false);
  /** The ways it is being split into (v1.132, №158); none — not being split. */
  const [ways, setWays] = useState<ExpenseMethod[]>();
  const splittable = useLiveQuery(async () => entry.source === 'expense' && !entry.cancelled && (await canSplitExpense(entry.id)), [entry.source, entry.id, entry.cancelled]) ?? false;
  const splitting = splittable ? ways : undefined;
  const ref = { source: entry.source, id: entry.id };
  const debt = entry.source === 'income' && entry.category === 'debt';
  const live = !entry.cancelled && entry.source !== 'closing';
  // What it was for (category, job, car, customer) — money in or out of its own; a debt payment keeps its customer.
  // A salary (v1.25) is for an employee, not a job or a category: whose and for which month — its own block.
  const salary = useLiveQuery(async () => (entry.source === 'expense' ? !!(await db.salaryPayments.filter((s) => s.expenseId === entry.id).count()) : false), [entry.source, entry.id]) ?? !!entry.salary;
  const relinkable = live && !salary && ((entry.source === 'income' && !debt) || entry.source === 'expense');
  // A debt given back (v1.61): an expense of «Долги» paid at once — whom it was paid to and his signature.
  const debtGiven =
    useLiveQuery(async () => (entry.source === 'expense' && entry.method !== 'credit' && entry.category ? (await db.expenseCategories.get(entry.category))?.code === DEBTS_CODE : false), [entry.source, entry.method, entry.category]) ?? false;
  const amountable = live && !debt;
  const wayable = live && entry.source !== 'movement';
  // Money in from a company may be a cheque (v1.71).
  const chequeOk = useCompany(entry.kind === 'in' ? entry.customerId : undefined);
  const noteable = live && entry.source !== 'credit';
  // An expense shows its vendor with the note; only the note itself is edited here.
  const typed = (entry.source === 'expense' ? entry.expenseNote : entry.note) ?? '';
  const [note, setNote] = useState(typed);
  const signedFils = entry.kind === 'in' ? entry.amountFils : -entry.amountFils;
  // Every change says what it did, with «Отменить» back to what it was (v0.99, audit Ф19): a dirty finger on «Карта»
  // while scrolling moved the money out of the cash, and «Сохранено» did not say so.
  // …and a day counted already: how its difference moved (v1.140, the audit of 30/12, №28).
  const withShift = (words: string, shifts: ClosingShift[] | undefined) => [words, ...shiftWords(t, shifts)].join(' · ');
  const undoable = (words: string, back: () => Promise<unknown>) => undoToast(words, t('common.undo'), () => void run(back));
  const change = (patch: EntryPatch) =>
    run(async () => {
      const moved = await updateEntry(ref, patch);
      if (patch.method) undoable(withShift(t('ledger.changedWay', { way: wayLabel(t, patch.method, entry.source === 'payment' ? 'in' : entry.kind) }), moved), () => updateEntry(ref, { method: entry.method ?? 'cash', ...(entry.wayAsk ? { wayAsk: true as const } : {}) }));
      else if (patch.date) undoable(withShift(t('ledger.changedDay', { day: formatDate(patch.date) }), moved), () => updateEntry(ref, { date: entry.date }));
    });
  const linkTo = (l: Links) =>
    entry.source === 'income' ? updateIncome(entry.id, { orderId: l.orderId, vehicleId: l.vehicleId, customerId: l.customerId }) : updateExpense(entry.id, { orderId: l.orderId, vehicleId: l.vehicleId, customerId: l.customerId });
  // Moved to another job or let go of it — with «Отменить» (v1.18.3, audit Д13: one tap moved an expense, nothing said).
  // (A likely job picked from the chips under it — a choice in sight, «Отвязать» beside it: no toast over the receipt's card.)
  // (v1.138: paid in parts — the likely job is of the whole purchase, every part of it)
  const relink = (l: Links, quiet = false) =>
    run(async () => {
      const was: Links = { orderId: entry.orderId, vehicleId: entry.vehicleId, customerId: entry.customerId };
      if (quiet && entry.source === 'expense' && entry.splitId) await linkSplit(entry.id, l);
      else await linkTo(l);
      if (!quiet) undoable(t(l.orderId || l.vehicleId || l.customerId ? 'ledger.changedLink' : 'ledger.unlinked'), () => linkTo(was));
    });
  const remove = () =>
    run(async () => {
      const removed = await removeEntry(ref);
      onClose();
      haptic('light');
      undoToast(withShift(t('ledger.removed'), removed.shifts), t('common.undo'), () => void restoreEntry(removed));
    });
  /** Its sheet right after the photo (the likely jobs are given): the way and the jobs go first. */
  const receipt = !!suggest;
  const wayNode = wayable && (
          // A job's refund leaves the card account (no "it does not reduce the card" note under it): passed as money in.
          <PursePicker value={entry.wayAsk ? undefined : (entry.method ?? 'cash')} onChange={(method) => !splitting && (method !== entry.method || entry.wayAsk) && change({ method })} kind={entry.source === 'payment' ? 'in' : entry.kind} credit={entry.source === 'expense' && !salary && !debtGiven} cheque={chequeOk} parts={splitting} onParts={splittable ? setWays : undefined} />
        );
  const splitNode = splitting && <SplitExpense id={entry.id} amountFils={entry.amountFils} method={entry.method ?? 'cash'} ways={splitting} onDone={() => setWays(undefined)} />;
  const jobsNode = relinkable && !!suggest?.length && (
    <div className="chip-row" aria-label={t('ledger.otherJobs')} data-suggest-jobs>
      {suggest.map((s) => (
        <button
          key={s.orderId}
          type="button"
          className="chip"
          aria-pressed={entry.orderId === s.orderId}
          data-active={entry.orderId === s.orderId}
          // (a second tap — off it again)
          onClick={() => relink(entry.orderId === s.orderId ? {} : { orderId: s.orderId, vehicleId: s.vehicleId, customerId: s.customerId }, true)}
        >
          №{s.number}
          {s.car && <span className="chip-note">{s.car}</span>}
        </button>
      ))}
    </div>
  );
  return (
    // Whom it was paid to is said once (Л18: «Al Futtaim Parts» in the title and again in the sheet's own row). v1.111 (№127): the shop
    // when another one paid for it.
    <Modal opened={opened} onClose={onClose} title={[label, entry.shop ?? (entry.owedTo ? undefined : entry.vendor)].filter(Boolean).join(' · ')}>
      <Stack gap="md">
        <Group justify="space-between" align="center" wrap="nowrap" gap="sm" mih={44}>
          {pricing ? (
            <AmountEdit
              fils={entry.amountFils}
              onCancel={() => setPricing(false)}
              onSave={(amountFils) =>
                run(async () => {
                  const moved = await updateEntry(ref, { amountFils });
                  haptic('light');
                  setPricing(false);
                  // v1.18.3, audit Д9: a new sum — with «Отменить», as the day and the way.
                  undoable(withShift(t('ledger.changedAmount', { sum: formatAed(amountFils) }), moved), () => updateEntry(ref, { amountFils: entry.amountFils }));
                })
              }
            />
          ) : amountable ? (
            <UnstyledButton className="tap price-tap" aria-label={t('ledger.changeAmount')} onClick={() => setPricing(true)}>
              <Text span fz={28} lh={1.1} c={entry.kind === 'in' ? 'green.7' : undefined}>
                <Money fils={signedFils} display signed roll />
              </Text>
              <IconPencil size={18} stroke={1.8} color="var(--app-label-3)" aria-hidden />
            </UnstyledButton>
          ) : (
            <Text fz={28} lh={1.1} c={entry.kind === 'in' ? 'green.7' : undefined}>
              <Money fils={signedFils} display signed />
            </Text>
          )}
          {!pricing &&
            (live ? (
              <DayPill value={entry.date} onChange={(date) => change({ date })} />
            ) : (
              <Text size="sm" c="dimmed">
                {formatDate(entry.date)}
              </Text>
            ))}
        </Group>
        {/* When it was written down (v1.115, №136) — whatever day it is said to be of. */}
        <EntryWritten entry={entry} />
        {/* Whose it is (v0.99, audit Ф20): a job's car, number and customer; a credit's payment — to whom. */}
        <EntryWho entry={entry} />
        {/* v1.141: money in — what went out of it since, what is left; its PDF for the owner. */}
        <MoneyTrailBlock entry={entry} />
        {/* v1.138 (the audit of 30/12, №3): a receipt just photographed — first how it was paid and which job, then its photo and the rest. */}
        {receipt && (
          <div className="receipt-ask" data-receipt-ask>
            {entry.wayAsk && (
              <Text size="sm" fw={600} c="orange.7" data-way-ask>
                {t('ledger.howPaid')}
              </Text>
            )}
            {wayNode}
            {splitNode}
            {jobsNode}
          </div>
        )}
        {salary && <SalaryEntryBlock expenseId={entry.id} />}
        {/* The receipt and the proofs on top (v0.77, the owner: «фотографии чеков — сверху»), what the paper lists under them. */}
        <Proofs entry={entry} />
        {entry.lines && <PaperLines lines={entry.lines} />}
        {/* v1.79: a receipt's oils and filters — onto the shelf by a tap */}
        {live && entry.source === 'expense' && entry.lines && <ShelfIntake seen={receiptSeen(entry.lines)} keyOf={(n) => `expense:${entry.splitId ?? entry.id}:${n}`} expenseId={entry.splitId ?? entry.id} />}
        {/* The receiver's signature (v1.61): a debt paid — taken with the money, or here later. */}
        {live && (entry.source === 'credit' || debtGiven) && <PaidSignLine owner={entry.source === 'credit' ? 'credit' : 'expense'} id={entry.id} name={entry.owedTo} />}
        {!receipt && wayNode}
        {!receipt && splitNode}
        {entry.source === 'expense' && entry.splitId && <SplitParts splitId={entry.splitId} current={entry.id} />}
        {/* v1.111 (№127): where it was bought, then whom the garage owes — the one who brought it is not always the one who paid. */}
        {entry.source === 'expense' && entry.method === 'credit' && live && (
          <>
            <ExpenseSeller expenseId={entry.id} credit />
            <ExpenseOwedTo expenseId={entry.id} />
          </>
        )}
        {debtGiven && live && <ExpenseOwedTo expenseId={entry.id} title={t('debtPay.to')} />}
        {entry.source === 'expense' && entry.method === 'credit' && <CreditLeft expenseId={entry.id} />}
        {/* v1.127: the shop keeps our money — this one paid from it (a scanned receipt too: it was written as cash). */}
        {entry.source === 'expense' && live && !salary && !debtGiven && <VoucherOffer expenseId={entry.id} onDone={onClose} />}
        {entry.voucher && <VoucherUses id={entry.id} />}
        {debt && <DebtParts entry={entry} />}
        {entry.closing && (
          <Text size="sm">
            {t('ledger.closingText', { actual: formatAed(entry.closing.actualFils), diff: formatAed(entry.closing.diffFils) })}
            {moveWords(t, entry.closing.moved).map((w, i) => (
              <Text key={i} span display="block" size="sm" c="dimmed" data-closing-moved>
                {w}
              </Text>
            ))}
          </Text>
        )}
        {relinkable && entry.source === 'income' && (
          <IncomeChips
            value={entry.category}
            onChange={(category) =>
              category !== entry.category &&
              run(async () => {
                const was = entry.category;
                await updateIncome(entry.id, { category });
                if (was) undoable(t('ledger.changedCategory'), () => updateIncome(entry.id, { category: was }));
              })
            }
          />
        )}
        {relinkable && entry.source === 'expense' && <CatByAi expenseId={entry.id} />}
        {relinkable && entry.source === 'expense' && (
          <div className="chip-row wrap">
            {(cats ?? []).filter((c) => c.active).sort(expenseCatOrder).map((c) => (
              <button
                key={c.id}
                type="button"
                className="chip"
                data-active={entry.category === c.id}
                onClick={() =>
                  entry.category !== c.id &&
                  run(async () => {
                    const was = entry.category;
                    await updateExpense(entry.id, { categoryId: c.id });
                    if (was) undoable(t('ledger.changedCategory'), () => updateExpense(entry.id, { categoryId: was }));
                  })
                }
              >
                {expenseCatName(c, lang)}
              </button>
            ))}
          </div>
        )}
        {/* Who sold it — put right by hand (v1.26.1, ZIP 02/12 #32: the AI may name the seller wrong). */}
        {relinkable && entry.source === 'expense' && <ExpenseSeller expenseId={entry.id} />}
        {relinkable && <LinkPicker value={{ orderId: entry.orderId, vehicleId: entry.vehicleId, customerId: entry.customerId }} onChange={relink} />}
        {noteable ? (
          // A receipt's positions go with its note (an old one kept them in it): from then on they are kept by themselves.
          <TextInput label={t('ledger.note')} value={note} onChange={(e) => setNote(e.currentTarget.value)} onBlur={() => note !== typed && noteSave.run(() => updateEntry(ref, entry.lines ? { note, lines: entry.lines } : { note }))} />
        ) : (
          // (the seller owed is named over it: not a second time — v1.123)
          noteBesides(entry) && <Text size="sm">{noteBesides(entry)}</Text>
        )}
        {/* To the boss's WhatsApp by hand (v0.81): an expense on a job — a scanned one only so. */}
        {/* (over another sheet — the day's report, «Чеки без заказа» — both go: `onReport`, v1.143.6) */}
        {live && entry.source === 'expense' && <BossSend expenseId={entry.id} onAsk={onReport ?? onClose} />}
        {/* To the owner (v0.68): what it was, its photos and — money for a job — the job's invoice. */}
        {/* A job's payment — its receipt beside it (v1.67, note №50: «добавить кнопку скачивания квитанции платежа (receipt)»): the
            PDF in the app's viewer — share, save, print. A debt payment too (v1.91, note №79: «печать пдф квитанции, для подтверждения
            что я получил деньги») — the invoices it paid and the debt left. */}
        {entry.source === 'payment' || (debt && live) ? (
          <Group grow gap="sm" wrap="nowrap">
            <Button
              variant="light"
              leftSection={<IconReceipt size={18} />}
              data-payment-receipt={entry.source === 'payment' || undefined}
              data-debt-receipt={debt || undefined}
              onClick={() => viewPdf(debt ? debtReceiptPdf(entry.id) : receiptPdf(entry.id))}
            >
              {t('ledger.receipt')}
            </Button>
            <ShareEntryButton entry={entry} label={label} />
          </Group>
        ) : (
          entry.source !== 'closing' && <ShareEntryButton entry={entry} label={label} />
        )}
        {/* v1.96: the operation in the owner's report — its type, what paid it, the cash after it (features/money/tracker). */}
        {!entry.cancelled && (
          <Button
            variant="subtle"
            color="gray"
            onClick={() => {
              const go = () => navigate(`/money/tracker?p=day&d=${entry.date}&tab=days&op=${encodeURIComponent(`${entry.source}:${entry.id}`)}`);
              // (a phone: the sheets' own steps of the history first — left under the new screen, one «Назад» later did nothing)
              if (phone) return afterStep(onReport ?? onClose, go);
              (onReport ?? onClose)();
              go();
            }}
            data-fin-from-entry
          >
            {t('fin.ui.inReport')}
          </Button>
        )}
        {/* Alone, «Удалить» stands in the middle under the buttons above (Л18: pushed to the right edge). */}
        <Group justify={entry.orderId ? 'space-between' : 'center'}>
          {entry.orderId && (
            <Button variant="light" data-route={`/orders/${entry.orderId}`} onClick={() => navigate(`/orders/${entry.orderId}`)}>
              {t('order.open')}
            </Button>
          )}
          <Button variant="subtle" color="red" loading={busy} leftSection={<IconTrash size={18} />} onClick={() => void remove()}>
            {t('common.delete')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/**
 * The money book, as the garage kept it in its money sheet: the cash balance with its opening amount, in/out
 * of the month, and every entry — a cash one with the cash after it; card money is only operations (no balance).
 */
/**
 * The month under the balance (v1.108, the owner's note №125: «почти никогда на них не обращаю внимание. Убрать или сделать
 * компактнее» — a tile for each way until then, v0.32): one line — what came in and what went out; a tap says it by the way. v1.140 (the audit of 30/12,
 * №17): the line is the till's own — it stands under the till's balance; the card and the money past the till — behind the tap.
 */
function MonthMoves({ totals, purses }: { totals: ReturnType<typeof periodTotals>; purses: readonly MonthPurse[] }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const came = totals.cash.inFils;
  const went = totals.cash.outFils;
  return (
    <div className="money-card-month">
      <button type="button" className="money-card-sum" aria-expanded={open} aria-label={`${t('ledger.in')} ${formatAed(came, lang)}, ${t('ledger.out')} ${formatAed(went, lang)}`} onClick={() => setOpen((v) => !v)} data-month-moves>
        <MonthFigure kind="in" fils={came} />
        <MonthFigure kind="out" fils={went} />
        <IconChevronDown size={18} stroke={2.2} aria-hidden />
      </button>
      <Fold open={open}>
        <div className="money-card-ways">
          <MonthWays totals={totals} purses={purses} />
        </div>
      </Fold>
    </div>
  );
}

type MonthPurse = 'cash' | 'card' | 'outside';

function MonthFigure({ kind, fils }: { kind: 'in' | 'out'; fils: number }) {
  return (
    <span className={`money-card-${kind}`} data-zero={fils === 0 || undefined}>
      {kind === 'in' ? <IconArrowDownLeft size={14} stroke={2.6} aria-hidden /> : <IconArrowUpRight size={14} stroke={2.6} aria-hidden />}
      <Money fils={fils} roll />
    </span>
  );
}

/** The month by the way it went. Money past the cash box (v0.27: paid with the owner's own, taken by the owner) — a line of its own, when the month has it. */
function MonthWays({ totals, purses }: { totals: ReturnType<typeof periodTotals>; purses: readonly MonthPurse[] }) {
  const { t } = useTranslation();
  const lang = useLang();
  const name = (p: MonthPurse) => (p === 'outside' ? t('ledger.outside') : t(`payment.method.${p}`));
  return purses.map((p) => (
    <div key={p} className="money-card-purse" role="group" data-month-purse={p} data-in={totals[p].inFils} data-out={totals[p].outFils} aria-label={`${name(p)}: ${t('ledger.in')} ${formatAed(totals[p].inFils, lang)}, ${t('ledger.out')} ${formatAed(totals[p].outFils, lang)}`}>
      <span className="money-card-purse-name">{name(p)}</span>
      <MonthFigure kind="in" fils={totals[p].inFils} />
      <MonthFigure kind="out" fils={totals[p].outFils} />
    </div>
  ));
}

/**
 * The top of the book on a phone (v1.145, the owner picked No. 2 of ten): one line — the cash and what today did to it, the day's report,
 * «＋» and «−» — in place of the ink card and its four buttons; the list starts at once. A tap on the sum unfolds what the card said: the
 * month by the way it went, and its start — the opening balances are behind that one, not behind the sum (set once, met at every slip).
 */
function TillLine({ cash, start, day, at, totals, purses, onStart, onAdd }: { cash: number; start: number; /** What today did to it (this month only). */ day: ReturnType<typeof tillDay>; /** A past month: the day the sum is of. */ at?: string; totals: ReturnType<typeof periodTotals>; purses: readonly MonthPurse[]; onStart: () => void; onAdd: (kind: 'in' | 'out') => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  return (
    <div className="till" data-till data-negative={cash < 0 || undefined}>
      <div className="till-row">
        <UnstyledButton className="till-sum tap" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-month-moves>
          <span className="till-figure" style={{ '--till-chars': formatAed(cash, lang, false).length } as React.CSSProperties}>
            <Money fils={cash} display roll />
          </span>
          <span className="till-day">
            <span>{t('ledger.cashBalance')}</span>
            {at ? (
              <span>{t('ledger.atDay', { day: at })}</span>
            ) : (
              <span data-till-day={day.moves ? day.netFils : 'quiet'}>
                {t('ledger.tillToday')} {day.moves ? <Money fils={day.netFils} c={day.netFils > 0 ? 'green.7' : undefined} signed bare /> : t('ledger.tillQuiet')}
              </span>
            )}
            <IconChevronDown size={14} stroke={2.4} aria-hidden />
          </span>
        </UnstyledButton>
        <Group gap={8} wrap="nowrap" className="till-acts">
          <DayReportButton icon />
          <ActionIcon size={44} radius="xl" variant="light" color="gray" aria-label={t('ledger.in')} onClick={() => onAdd('in')}>
            <IconPlus size={21} />
          </ActionIcon>
          <ActionIcon size={44} radius="xl" variant="filled" aria-label={t('ledger.out')} onClick={() => onAdd('out')}>
            <IconMinus size={21} />
          </ActionIcon>
        </Group>
      </div>
      {cash < 0 && (
        <span className="till-minus" data-cash-minus>
          {t('ledger.cashMinus')}
        </span>
      )}
      <Fold open={open}>
        <div className="till-month">
          <MonthWays totals={totals} purses={purses} />
          <button type="button" className="till-start" onClick={onStart} aria-label={`${t('ledger.start')} ${formatAed(start, lang)} · ${t('ledger.opening')}`} data-till-start>
            <span>{t('ledger.tillStart')}</span>
            <Money fils={start} bare />
            <IconPencil size={14} stroke={2.2} aria-hidden />
          </button>
        </div>
      </Fold>
    </div>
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
/** Bought and paid whole from the shop's voucher (v1.127): nothing on credit about it. */
const fullyFromVoucher = (e: LedgerEntry) => !!e.vouchers && e.vouchers.reduce((s, v) => s + v.fils, 0) >= e.amountFils;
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
  const sub = [e.method ? (fullyFromVoucher(e) ? t('voucher.from') : wayLabel(t, e.method, e.kind) + (e.wayAsk ? '?' : '')) : '', o ? `№${o.number}` : '', whoOf(e, book)]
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
  const [opening, setOpening] = useState(false);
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
  if (!data) return <PageSkeleton />;
  const { book } = data;
  // The sheet follows the entry as it changes (category, links); a cancelled one is gone.
  const open = opened ? book.entries.find((e) => e.id === opened.id && e.source === opened.source) : undefined;
  const totals = periodTotals(book.entries, from, to);
  // The month's tiles: cash, card, and past the cash box when the month has it (v0.27).
  const purses = (['cash', 'card', 'outside'] as const).filter((p) => p !== 'outside' || totals.outside.inFils || totals.outside.outFils);
  // v0.99 (audit Ф1): the card's figure is the cash at the end of the month shown (now, for this month) and the pill its
  // start — it was today's cash over any month, and «начало» the start of the whole book.
  const today = dubaiDate();
  const thisMonth = to >= today;
  const cashBy = (day: string, strict: boolean) => [...book.entries].reverse().find((e) => e.purse === 'cash' && (strict ? e.date < day : e.date <= day))?.cashAfter ?? book.cashStartFils;
  const endCash = thisMonth ? book.cash : cashBy(to, false);
  const startCash = cashBy(from, true);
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
          {fullyFromVoucher(e) ? t('voucher.from') : e.method ? wayLabel(t, e.method, e.kind) + (e.wayAsk ? '?' : '') : e.purse === 'outside' ? wayLabel(t, 'outside', e.kind) : t(`payment.method.${e.purse === 'credit' ? 'credit' : e.purse === 'cash' ? 'cash' : 'card'}`)}
        </span>
        {e.purse === 'credit' && (
          <span className="dt-sub dt-clip" style={{ color: e.leftFils ? 'var(--mantine-color-orange-7)' : undefined }}>
            {afterOf(e, t, true)}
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
      <Stack gap="sm" maw={560}>
        {/* The month the figures and the list below are for. */}
        <MonthField value={month} onChange={setMonth} />
        {phone ? (
          <TillLine cash={endCash} start={startCash} day={tillDay(book.entries, today)} at={thisMonth ? undefined : formatDate(to).slice(0, 5)} totals={totals} purses={purses} onStart={() => setOpening(true)} onAdd={(kind) => setSheet({ kind })} />
        ) : (
          <>
            {/* The cash, as a bank's card (v0.32, redrawn): its name and where it started (a pill — a tap on the card opens
                the opening balances), the balance large; under it the month in a line (MonthMoves). The card keeps no balance — its
                money is only operations, in the list below (the user's call, v0.17). */}
            <div className="money-card" data-purse="cash" data-negative={endCash < 0 || undefined}>
              <UnstyledButton className="money-card-main tap amount-cell" onClick={() => setOpening(true)} aria-label={`${t('ledger.cashBalance')}: ${formatAed(book.cash, lang)} · ${t('ledger.opening')}`}>
                <div className="money-card-head">
                  <span className="money-card-label">
                    <IconCash size={18} stroke={2} aria-hidden />
                    {t('ledger.cashBalance')}
                  </span>
                  <span className="money-card-start">
                    {t('ledger.start')} {formatAed(startCash, lang, false)}
                    <IconPencil size={12} stroke={2.2} aria-hidden />
                  </span>
                </div>
                <div className="money-card-balance">
                  <Money fils={endCash} display roll />
                </div>
                {!thisMonth && <span className="money-card-at">{t('ledger.atDay', { day: formatDate(to).slice(0, 5) })}</span>}
                {endCash < 0 && <span className="money-card-at" data-cash-minus>{t('ledger.cashMinus')}</span>}
              </UnstyledButton>
              <MonthMoves totals={totals} purses={purses} />
            </div>

            <Group gap="sm" grow>
              <Button size="md" color="gray" variant="light" leftSection={<IconArrowDownLeft size={20} color="var(--mantine-color-green-7)" />} onClick={() => setSheet({ kind: 'in' })}>
                {t('ledger.in')}
              </Button>
              <Button size="md" color="gray" variant="light" leftSection={<IconArrowUpRight size={20} color="var(--mantine-color-red-7)" />} onClick={() => setSheet({ kind: 'out' })}>
                {t('ledger.out')}
              </Button>
            </Group>
            {/* v1.90: the day's money for the owner — a PDF and its message. */}
            <DayReportButton />
          </>
        )}
      </Stack>

      {/* One row of filters — income or expenses, cash or card (a second tap takes one off) — and the search. */}
      <Stack gap="xs" maw={560}>
        <SearchField placeholder={t('ledger.search')} value={q} onChange={setQ} />
        <div className="chip-row bleed ledger-filters">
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
      <SheetFor value={opening}>{(_, o) => <OpeningSheet opened={o} onClose={() => setOpening(false)} cash={book.cashStartFils} card={book.cardStartFils} cashLocked={book.cashStartLocked} />}</SheetFor>
      <SheetFor value={open}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={data.cats} onClose={() => setOpen(null)} />}</SheetFor>
    </Stack>
  );
}

/** A money tab's left column on a PC (v1.88, note #69): one box, staying under Money's head while the list beside it scrolls; on a phone — nothing of its own. */
function MoneySide({ phone, children }: { phone: boolean; children: ReactNode }) {
  return phone ? <>{children}</> : <div className="money-side">{children}</div>;
}
