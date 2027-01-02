import { ActionIcon, Box, Button, Group, Menu, Modal, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { IconBrandWhatsapp, IconCalendarEvent, IconCar, IconCash, IconCategory, IconCheck, IconChevronRight, IconClockDollar, IconDots, IconFileTypePdf, IconMovie, IconNote, IconPencil, IconReceipt, IconReportMoney, IconShare2, IconTrash, IconUser } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { db } from '../../db/db';
import { awaitsArrival } from '../../domain/arrival';
import type { ClosingShift } from '../../domain/closingMoves';
import { formatDate, monthLong } from '../../domain/dates';
import { DEBTS_CODE } from '../../domain/debtPay';
import { fullyFromVoucher, noteBesides, type LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { receiptSeen } from '../../domain/shelfRead';
import type { ExpenseCategory, ExpenseMethod } from '../../domain/types';
import { companyDebtOf, debtPaymentHistory, debtPaymentParts } from '../../services/debts';
import { debtReceiptPdf, receiptPdf, viewPdf } from '../../services/documents';
import { canSplitExpense, markArrived, removeEntry, restoreEntry, updateEntry, type EntryPatch } from '../../services/entries';
import { linkSplit, updateExpense, updateIncome, type Links } from '../../services/ledger';
import { trailPdf } from '../../services/moneyTrail';
import { takesProofs } from '../../services/proofs';
import { waCan } from '../../services/whatsapp';
import { List, ListRow, Money, MoneyInput, PlateLine, PlateText, undoToast } from '../../ui/components';
import { DayPill, dayWord } from '../../ui/DateFields';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { afterStep } from '../../ui/historyLayer';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { AiMark } from '../ai/Ai';
import { ShelfIntake } from '../parts/ShelfIntake';
import { BossSend } from './BossSend';
import { moveWords, shiftWords } from './closingWords';
import { CreditSheet } from './Debts';
import { CategoryRow, EntryLine } from './EntryRows';
import { ExpenseSeller } from './ExpenseSeller';
import { LinkPicker } from './LinkPicker';
import { expenseCatOrder, IncomeChips, PURSE_ICON, PursePicker, SplitExpense, SplitParts, useCompany, useIncomeCategories, useIncomeLabel, wayLabel, wayShort } from './MoneyEntry';
import { MoneyTrailSheet, TrailLine, useMoneyTrail } from './MoneyTrail';
import { ExpenseOwedTo } from './OwedTo';
import { OwnerVideoSheet } from './OwnerVideo';
import { PaidSignLine } from './PaidSign';
import { PaperLines } from './PaperLines';
import { ProofCamera, Proofs } from './Proofs';
import { SalaryEntryBlock } from './Salaries';
import { useShareEntry } from './ShareEntry';
import { VoucherOffer, VoucherUses } from './Vouchers';
import { WrittenUnder } from './WrittenAt';

/*
 * An operation of the money book in its sheet — one for every screen that opens one. v1.163 (№37 вариант 2 «Как в банке»): the sum large, then
 * calm rows of one kind, as the new entry has them (EntryRows.tsx) — how it was paid, the day and when it was written down, the job, where the
 * money went, the category, the note; a row unfolds in its place, one at a time. At the foot one main button, the camera and «…».
 */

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

/** Under an expense's category (v1.107): it is the AI's — being picked, or picked (another one tapped is the manager's word). */
function useCatByAi(expenseId: string | undefined): ReactNode {
  const { t } = useTranslation();
  const by = useLiveQuery(async () => (expenseId ? (await db.expenses.get(expenseId))?.catAi : undefined), [expenseId]);
  if (!by || by === 'off') return undefined;
  return (
    <span className="entry-ai" data-cat-by-ai={by === 'wait' ? 'wait' : 'done'}>
      <AiMark size={15} busy={by === 'wait'} />
      {t(by === 'wait' ? 'ledger.catWaiting' : 'ledger.catByAi')}
    </span>
  );
}

/** An expense on credit: what is still owed on it, and the way to pay it. */
function CreditLeft({ expenseId }: { expenseId: string }) {
  const { t } = useTranslation();
  const d = useLiveQuery(async () => (await companyDebtOf(expenseId)) ?? null, [expenseId]);
  const [open, setOpen] = useState(false);
  if (!d) return null;
  return (
    <div className="entry-pair">
      <EntryLine icon={<IconClockDollar size={20} stroke={2} aria-hidden />} title={<Money fils={d.leftFils} c={d.leftFils > 0 ? 'orange.7' : 'green.7'} bare />} sub={t('debt.left')} data-credit-left={d.leftFils} />
      {d.leftFils > 0 && (
        <button type="button" className="entry-act" onClick={() => setOpen(true)} data-credit-pay>
          {t('debt.payCredit')}
        </button>
      )}
      <SheetFor value={open && expenseId}>{(id, o) => <CreditSheet expenseId={id} opened={o} onClose={() => setOpen(false)} />}</SheetFor>
    </div>
  );
}

/** Whose an operation is (v0.99, audit Ф20): the job with its car, or the car or the customer alone. */
function useWhose({ orderId, vehicleId, customerId }: Pick<LedgerEntry, 'orderId' | 'vehicleId' | 'customerId'>) {
  return useScreenLiveQuery(async () => {
    const o = orderId ? await db.orders.get(orderId) : undefined;
    const [v, c] = await Promise.all([db.vehicles.get(o?.vehicleId ?? vehicleId ?? ''), db.customers.get(o?.customerId ?? customerId ?? '')]);
    return { number: o?.number, plate: v?.plate, car: [v?.make, v?.model].filter(Boolean).join(' '), who: c ? (c.type === 'company' && c.companyName) || c.name : '' };
  }, [orderId, vehicleId, customerId]);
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

/** The rows that unfold, one at a time. */
type Row = 'way' | 'link' | 'cat' | 'trail' | 'note';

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
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const phone = usePhone();
  // The note saves on its own (on leaving the field): «Удалить» tapped right after it is not held up by that save.
  const noteSave = useAction();
  const [pricing, setPricing] = useState(false);
  /** Its sheet right after the photo (the likely jobs are given): the way and the jobs go first. */
  const receipt = !!suggest;
  const [row, setRow] = useState<Row | undefined>(receipt && entry.wayAsk ? 'way' : undefined);
  const toggle = (r: Row) => setRow((was) => (was === r ? undefined : r));
  /** The sheets its «…» opens over it. */
  const [over, setOver] = useState<'report' | 'video'>();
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
  const incomeName = useIncomeLabel(useIncomeCategories());
  const catByAi = useCatByAi(relinkable && entry.source === 'expense' ? entry.id : undefined);
  const whose = useWhose(entry);
  const went = useMoneyTrail(entry);
  const out = useShareEntry(entry, label);
  // An expense shows its vendor with the note; only the note itself is edited here.
  const typed = (entry.source === 'expense' ? entry.expenseNote : entry.note) ?? '';
  const [note, setNote] = useState(typed);
  const noteField = useRef<HTMLInputElement>(null);
  const signedFils = entry.kind === 'in' ? entry.amountFils : -entry.amountFils;
  // Every change says what it did, with «Отменить» back to what it was (v0.99, audit Ф19): a dirty finger on «Карта»
  // while scrolling moved the money out of the cash, and «Сохранено» did not say so.
  // …and a day counted already: how its difference moved (v1.140, the audit of 30/12, №28).
  const withShift = (words: string, shifts: ClosingShift[] | undefined) => [words, ...shiftWords(t, shifts)].join(' · ');
  const undoable = (words: string, back: () => Promise<unknown>) => undoToast(words, t('common.undo'), () => void run(back));
  const change = (patch: EntryPatch) =>
    run(async () => {
      const back = await updateEntry(ref, patch);
      if (patch.method) undoable(withShift(t('ledger.changedWay', { way: wayLabel(t, patch.method, entry.kind) }), back.shifts), () => restoreEntry(back));
      else if (patch.date) undoable(withShift(t('ledger.changedDay', { day: formatDate(patch.date) }), back.shifts), () => restoreEntry(back));
    });
  const arrived = () =>
    run(async () => {
      const back = await markArrived(ref);
      if (!back) return;
      haptic('success');
      undoable(t('ledger.arrivedDone'), back);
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
  const inReport = () => {
    // (Asked for on the tracker itself: a step of that very screen — «Назад» is its overview, not «Деньги».)
    const go = () => navigate(`/money/tracker?p=day&d=${entry.date}&tab=days&op=${encodeURIComponent(`${entry.source}:${entry.id}`)}`, { state: window.location.hash.startsWith('#/money/tracker?') || window.location.hash === '#/money/tracker' ? { inner: true } : null });
    // (a phone: the sheets' own steps of the history first — left under the new screen, one «Назад» later did nothing)
    if (phone) return afterStep(onReport ?? onClose, go);
    (onReport ?? onClose)();
    go();
  };

  /* ---------- The rows ---------- */
  const method = entry.method ?? 'cash';
  const WayIcon = PURSE_ICON[method];
  const byVoucher = fullyFromVoucher(entry);
  const asks = awaitsArrival(entry);
  const wayOpen = row === 'way';
  const waySub = entry.wayAsk
    ? `${wayShort(t, method, entry.kind)}?`
    : asks
      ? t('ledger.arrivedAsk')
      : method === 'transfer' && entry.arrived
        ? t('ledger.arrived')
        : method === 'outside'
          ? t(entry.ownerWay ? 'ledger.ownerSaid' : entry.kind === 'in' ? 'moneyTrail.atOwner' : 'ledger.ownSub')
          : undefined;
  const wayNode = wayable && (
    <div data-way-block={wayOpen ? 'open' : 'shut'}>
      <div className="entry-pair">
        <EntryLine
          icon={entry.wayAsk ? <IconCash size={20} stroke={2} aria-hidden /> : <WayIcon size={20} stroke={2} aria-hidden />}
          on={!entry.wayAsk}
          title={entry.wayAsk ? t('ledger.howPaid') : byVoucher ? t('voucher.from') : wayShort(t, method, entry.kind, entry.ownerWay)}
          sub={wayOpen ? undefined : waySub}
          warn={!!entry.wayAsk || asks}
          right={asks && !wayOpen ? <></> : undefined}
          open={wayOpen}
          onClick={() => toggle('way')}
          data-way-row={entry.wayAsk ? 'ask' : method}
          data-way-ask={entry.wayAsk ? '' : undefined}
          data-arrived={entry.arrived === undefined ? undefined : asks ? 'ask' : 'yes'}
          data-trail-owner={entry.kind === 'in' && method === 'outside' ? '' : undefined}
        />
        {/* «Перевод спрашивает: „Пришёл на счёт?“» (v1.163) — a word on it, no sum of the book reads it (domain/arrival.ts). */}
        {asks && !wayOpen && (
          <button type="button" className="entry-act" disabled={busy} aria-label={`${t('ledger.arrivedAsk')} ${t('common.yes')}`} onClick={() => void arrived()} data-arrived-yes>
            {t('common.yes')}
          </button>
        )}
      </div>
      <Fold open={wayOpen} lazy>
        <div className="entry-opened">
          <PursePicker
            grid
            value={entry.wayAsk ? undefined : method}
            onChange={(m) => {
              if (splitting) return;
              if (m !== entry.method || entry.wayAsk) void change({ method: m });
              setRow(undefined);
            }}
            kind={entry.kind}
            credit={entry.source === 'expense' && !salary && !debtGiven}
            cheque={chequeOk}
            parts={splitting}
            onParts={splittable ? setWays : undefined}
          />
          {splitting && (
            <SplitExpense
              id={entry.id}
              amountFils={entry.amountFils}
              method={method}
              ways={splitting}
              onDone={() => {
                setWays(undefined);
                setRow(undefined);
              }}
            />
          )}
        </div>
      </Fold>
    </div>
  );
  const dayNode = (
    <div className="entry-line entry-over">
      <span className="entry-ic">
        <IconCalendarEvent size={20} stroke={2} aria-hidden />
      </span>
      <span className="entry-words">
        <span className="entry-name">{dayWord(t, entry.date) ?? formatDate(entry.date)}</span>
        {/* When it was written down (v1.115, №136) — whatever day it is said to be of: never changes. */}
        <span className="entry-sub tnum">
          <WrittenUnder entry={entry} />
        </span>
      </span>
      {live && (
        <>
          <IconChevronRight className="entry-go" size={18} stroke={2} aria-hidden />
          <DayPill value={entry.date} onChange={(date) => void change({ date })} cover />
        </>
      )}
    </div>
  );
  const linked = !!(entry.orderId || entry.vehicleId || entry.customerId);
  const linkValue: Links = { orderId: entry.orderId, vehicleId: entry.vehicleId, customerId: entry.customerId };
  const number = entry.orderId && whose?.number ? t('payment.jobNo', { n: whose.number }) : '';
  const car = [number, whose?.car].filter(Boolean).join(' · ');
  const who = whose ? whose.who || (car ? t('customer.noName') : '') : '';
  const linkNode = linked && !debt && !salary && (
    <div>
      <div className="entry-pair">
        <EntryLine
          icon={whose && !car ? <IconUser size={20} stroke={2} aria-hidden /> : <IconCar size={20} stroke={2} aria-hidden />}
          title={car || who || '\u00a0'}
          sub={
            car ? (
              <span className="entry-plate">
                {whose?.plate && <PlateText plate={whose.plate} size="xs" />}
                <span>{who}</span>
              </span>
            ) : undefined
          }
          {...(entry.orderId
            ? { onClick: () => navigate(`/orders/${entry.orderId}`), 'data-route': `/orders/${entry.orderId}` }
            : relinkable
              ? { onClick: () => toggle('link'), open: row === 'link' }
              : {})}
          data-entry-who=""
        />
        {/* The job opens by the row; another one, or none — behind the pencil. */}
        {relinkable && entry.orderId && (
          <ActionIcon variant="subtle" color="gray" size={44} radius="xl" aria-label={t('ledger.linkChange')} aria-expanded={row === 'link'} onClick={() => toggle('link')} data-entry-relink>
            <IconPencil size={19} stroke={1.9} />
          </ActionIcon>
        )}
      </div>
      {relinkable && (
        <Fold open={row === 'link'} lazy>
          <div className="entry-opened">
            <LinkPicker value={linkValue} onChange={relink} />
          </div>
        </Fold>
      )}
    </div>
  );
  const catNode =
    relinkable &&
    (entry.source === 'income' ? (
      <div>
        <EntryLine icon={<IconCategory size={20} stroke={2} aria-hidden />} title={incomeName(entry.category)} sub={t('expense.category')} open={row === 'cat'} onClick={() => toggle('cat')} data-cat-row={entry.category} />
        <Fold open={row === 'cat'} lazy>
          <div className="entry-opened">
            <IncomeChips
              value={entry.category}
              onChange={(category) => {
                setRow(undefined);
                if (category !== entry.category)
                  void run(async () => {
                    const was = entry.category;
                    await updateIncome(entry.id, { category });
                    if (was) undoable(t('ledger.changedCategory'), () => updateIncome(entry.id, { category: was }));
                  });
              }}
            />
          </div>
        </Fold>
      </div>
    ) : (
      <CategoryRow
        cats={(cats ?? []).filter((c) => c.active).sort(expenseCatOrder)}
        cat={cats?.find((c) => c.id === entry.category)}
        sub={catByAi ?? null}
        open={row === 'cat'}
        onOpen={(o) => setRow(o ? 'cat' : undefined)}
        onPick={(c) =>
          c &&
          entry.category !== c.id &&
          void run(async () => {
            const was = entry.category;
            await updateExpense(entry.id, { categoryId: c.id });
            if (was) undoable(t('ledger.changedCategory'), () => updateExpense(entry.id, { categoryId: was }));
          })
        }
      />
    ));
  const saveNote = () => note !== typed && noteSave.run(() => updateEntry(ref, entry.lines ? { note, lines: entry.lines } : { note }));
  const noteNode = noteable && (
    <div>
      <EntryLine
        icon={<IconNote size={20} stroke={2} aria-hidden />}
        title={typed || t('ledger.note')}
        sub={typed ? t('ledger.note') : undefined}
        open={row === 'note'}
        onClick={() => {
          if (row === 'note') return setRow(undefined);
          // The field is there before the tap is over: an iPhone brings its keyboard only for a field focused in the tap itself.
          flushSync(() => setRow('note'));
          noteField.current?.focus({ preventScroll: true });
        }}
        data-entry-note={typed ? 'on' : 'off'}
      />
      <Fold open={row === 'note'} lazy>
        <div className="entry-opened">
          {/* A receipt's positions go with its note (an old one kept them in it): from then on they are kept by themselves. */}
          <TextInput
            ref={noteField}
            aria-label={t('ledger.note')}
            placeholder={t('ledger.note')}
            value={note}
            enterKeyHint="done"
            onChange={(e) => setNote(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.currentTarget.blur();
              setRow(undefined);
            }}
            onBlur={() => void saveNote()}
          />
        </div>
      </Fold>
    </div>
  );
  const rows = (
    <div className="entry-lines">
      {wayNode}
      {entry.source === 'expense' && entry.method === 'credit' && <CreditLeft expenseId={entry.id} />}
      {/* To whom a credit was paid (v0.99, audit Ф20). */}
      {entry.source === 'credit' && entry.owedTo && <EntryLine icon={<IconUser size={20} stroke={2} aria-hidden />} title={entry.owedTo} sub={t('debtPay.to')} data-entry-owed="" />}
      {dayNode}
      {catNode}
      {linkNode}
      {/* v1.141: money in — what went out of it since, what is left. (Deleted elsewhere while its sheet is open: the sheet says so itself.) */}
      {went !== null && <TrailLine got={went} open={row === 'trail'} onOpen={() => toggle('trail')} onReport={() => setOver('report')} />}
      {noteNode}
    </div>
  );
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
  const paid = entry.source === 'payment' || (debt && live);
  const boss = live && entry.source === 'expense' && waCan();
  const sharing = { leftSection: <IconShare2 size={20} stroke={1.9} />, onClick: out.share, 'data-share-entry': '' };
  return (
    // Whom it was paid to is said once (Л18: «Al Futtaim Parts» in the title and again in the sheet's own row). v1.111 (№127): the shop
    // when another one paid for it.
    <Modal opened={opened} onClose={onClose} title={[label, entry.shop ?? (entry.owedTo ? undefined : entry.vendor)].filter(Boolean).join(' · ')}>
      <Stack gap="md" data-entry-sheet={entry.source}>
        <Box mt={-8} className="entry-sum">
          {pricing ? (
            <AmountEdit
              fils={entry.amountFils}
              onCancel={() => setPricing(false)}
              onSave={(amountFils) =>
                run(async () => {
                  const back = await updateEntry(ref, { amountFils });
                  haptic('light');
                  setPricing(false);
                  // v1.18.3, audit Д9: a new sum — with «Отменить», as the day and the way.
                  undoable(withShift(t('ledger.changedAmount', { sum: formatAed(amountFils) }), back.shifts), () => restoreEntry(back));
                })
              }
            />
          ) : amountable ? (
            <UnstyledButton className="tap price-tap" aria-label={t('ledger.changeAmount')} onClick={() => setPricing(true)}>
              <Money fils={signedFils} c={entry.kind === 'in' ? 'green.7' : undefined} display signed roll bare />
            </UnstyledButton>
          ) : (
            <Money fils={signedFils} c={entry.kind === 'in' ? 'green.7' : undefined} display signed bare />
          )}
        </Box>
        {/* v1.138 (the audit of 30/12, №3): a receipt just photographed — first how it was paid and which job, then its photo and the rest. */}
        {receipt && (
          <div className="receipt-ask" data-receipt-ask>
            {rows}
            {jobsNode}
          </div>
        )}
        {salary && <SalaryEntryBlock expenseId={entry.id} />}
        {/* The receipt and the proofs on top (v0.77, the owner: «фотографии чеков — сверху»), what the paper lists under them. */}
        <Proofs entry={entry} shown />
        {entry.lines && <PaperLines lines={entry.lines} />}
        {/* v1.79: a receipt's oils and filters — onto the shelf by a tap */}
        {live && entry.source === 'expense' && entry.lines && <ShelfIntake seen={receiptSeen(entry.lines)} keyOf={(n) => `expense:${entry.splitId ?? entry.id}:${n}`} expenseId={entry.splitId ?? entry.id} />}
        {!receipt && rows}
        {relinkable && !linked && <LinkPicker value={linkValue} onChange={relink} />}
        {/* The receiver's signature (v1.61): a debt paid — taken with the money, or here later. */}
        {live && (entry.source === 'credit' || debtGiven) && <PaidSignLine owner={entry.source === 'credit' ? 'credit' : 'expense'} id={entry.id} name={entry.owedTo} />}
        {entry.source === 'expense' && entry.splitId && <SplitParts splitId={entry.splitId} current={entry.id} />}
        {/* v1.111 (№127): where it was bought, then whom the garage owes — the one who brought it is not always the one who paid. */}
        {entry.source === 'expense' && entry.method === 'credit' && live && (
          <>
            <ExpenseSeller expenseId={entry.id} credit />
            <ExpenseOwedTo expenseId={entry.id} />
          </>
        )}
        {debtGiven && live && <ExpenseOwedTo expenseId={entry.id} title={t('debtPay.to')} />}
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
        {/* Who sold it — put right by hand (v1.26.1, ZIP 02/12 #32: the AI may name the seller wrong). */}
        {relinkable && entry.source === 'expense' && <ExpenseSeller expenseId={entry.id} />}
        {/* (the seller owed is named over it: not a second time — v1.123) */}
        {!noteable && noteBesides(entry) && <Text size="sm">{noteBesides(entry)}</Text>}
        {/* To the boss's WhatsApp by hand (v0.81): an expense on a job — a scanned one only so. */}
        {/* (over another sheet — the day's report, «Чеки без заказа» — both go: `onReport`, v1.143.6) */}
        {live && entry.source === 'expense' && <BossSend expenseId={entry.id} onAsk={onReport ?? onClose} />}
        {/* v1.163 (№37): one main button — a payment's receipt (v1.67, note №50: «добавить кнопку скачивания квитанции платежа (receipt)»; a debt
            payment's — v1.91, №79: «для подтверждения что я получил деньги»), any other operation — to the owner (v0.68); the camera; the rest — «…». */}
        {!live ? (
          // (a day closing and a cancelled pair are only deleted)
          <>
            {entry.source !== 'closing' && (
              <Button variant="light" loading={!out.ready} {...sharing}>
                {t('common.share')}
              </Button>
            )}
            <Button variant="light" color="red" size="lg" loading={busy} leftSection={<IconTrash size={20} />} onClick={() => void remove()} data-entry-delete>
              {t('common.delete')}
            </Button>
          </>
        ) : (
          <div className="sheet-footer" style={{ '--sheet-bg': 'var(--mantine-color-body)' } as React.CSSProperties}>
            <div className="entry-foot">
              {paid ? (
                <Button
                  size="lg"
                  leftSection={<IconReceipt size={22} stroke={1.9} />}
                  data-payment-receipt={entry.source === 'payment' || undefined}
                  data-debt-receipt={debt || undefined}
                  onClick={() => viewPdf(debt ? debtReceiptPdf(entry.id) : receiptPdf(entry.id))}
                >
                  {t('ledger.receipt')}
                </Button>
              ) : (
                // (an expense with the garage's WhatsApp has its own main one over it: «Отправить владельцу»)
                <Button size="lg" {...(boss ? { variant: 'light' } : {})} loading={!out.ready} {...sharing}>
                  {t('common.share')}
                </Button>
              )}
              {takesProofs(entry) && <ProofCamera entry={entry} />}
              <Menu position="top-end" width={264} shadow="md" radius="lg" returnFocus={false}>
                <Menu.Target>
                  <ActionIcon size={52} radius="xl" variant="light" color="gray" aria-label={t('common.more')} data-entry-more>
                    <IconDots size={22} stroke={2} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown onKeyDown={(e) => e.key === 'Escape' && e.preventDefault()} data-entry-menu>
                  {paid && (
                    <Menu.Item disabled={!out.ready} {...sharing}>
                      {t('common.share')}
                    </Menu.Item>
                  )}
                  {went && (
                    <>
                      <Menu.Item leftSection={<IconBrandWhatsapp size={20} stroke={1.9} />} onClick={() => setOver('report')} data-trail-report>
                        {t('moneyTrail.toOwner1')}
                      </Menu.Item>
                      <Menu.Item leftSection={<IconFileTypePdf size={20} stroke={1.9} />} onClick={() => viewPdf(trailPdf(ref), t('moneyTrail.title'))} data-trail-pdf>
                        {t('moneyTrail.pdf1')}
                      </Menu.Item>
                      <Menu.Item leftSection={<IconMovie size={20} stroke={1.9} />} onClick={() => setOver('video')} data-owner-video>
                        {t('ownerVideo.button')}
                      </Menu.Item>
                    </>
                  )}
                  {amountable && (
                    <Menu.Item leftSection={<IconPencil size={20} stroke={1.9} />} onClick={() => setPricing(true)} data-entry-amount>
                      {t('ledger.changeAmount')}
                    </Menu.Item>
                  )}
                  {/* v1.96: the operation in the owner's report — its type, what paid it, the cash after it (features/money/tracker). */}
                  <Menu.Item leftSection={<IconReportMoney size={20} stroke={1.9} />} onClick={inReport} data-fin-from-entry>
                    {t('fin.ui.inReport')}
                  </Menu.Item>
                  <Menu.Item color="red" leftSection={<IconTrash size={20} stroke={1.9} />} disabled={busy} onClick={() => void remove()} data-entry-delete>
                    {t('common.delete')}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </div>
          </div>
        )}
      </Stack>
      <LazySheet opened={over === 'report'}>{(o) => <MoneyTrailSheet entry={entry} opened={o} onClose={() => setOver(undefined)} />}</LazySheet>
      <LazySheet opened={over === 'video'}>{(o) => <OwnerVideoSheet of={ref} opened={o} onClose={() => setOver(undefined)} />}</LazySheet>
    </Modal>
  );
}
