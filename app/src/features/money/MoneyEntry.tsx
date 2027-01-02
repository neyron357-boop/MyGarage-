import { ActionIcon, Box, Button, Group, Modal, SegmentedControl, Stack, Switch, Text, TextInput, UnstyledButton } from '@mantine/core';
import {
  IconArrowDownLeft,
  IconArrowsSplit2,
  IconArrowUpRight,
  IconBuildingBank,
  IconCalendarDollar,
  IconCar,
  IconCash,
  IconCashBanknoteEdit,
  IconChevronDown,
  IconClockDollar,
  IconCreditCard,
  IconFileText,
  IconPlus,
  IconTicket,
  IconTrash,
  IconUser,
  IconUserDollar,
  IconX,
} from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { notifications } from '@mantine/notifications';
import { db } from '../../db/db';
import { dubaiDate, formatDate, monthLong } from '../../domain/dates';
import { DEBTS_CODE } from '../../domain/debtPay';
import { byMonths, debtQueue, historyKey, monthKeys, spread, sumAfterPick, type DebtJob, type DebtMonth, type HistoryDue } from '../../domain/debts';
import { PART_WAYS, partRows, partsOf, partsRest, VAT_IN_CATEGORIES, vatInside } from '../../domain/expenseParts';
import { cashLeft } from '../../domain/cash';
import { guessCat, OTHER_CODE, saysSomething, expenseCatName } from '../../domain/expenseCats';
import { incomeCategoryName, KEPT_INCOME, renamedIn } from '../../domain/incomeCategories';
import { isPerson, pickKey, type OwedPick } from '../../domain/lenders';
import { formatAed } from '../../domain/money';
import type { ByOwner, ExpenseMethod, IncomeCategory, PaperLine, PayMethod } from '../../domain/types';
import { netFromGross, vatOf } from '../../domain/vat';
import { openCreditors, owedToPick, payDebtTo, undoDebtPaid } from '../../services/debtPay';
import { buyFromVoucher, holderKeyOf, loadVouchers } from '../../services/vouchers';
import { loadDebtors, paysWhat, type PaysWhat } from '../../services/debts';
import { aiOn } from '../../services/ai';
import { loadCatStats, sortSoon } from '../../services/expenseCats';
import { addIncomeCategory, loadIncomeCategories, removeIncomeCategory, restoreIncomeCategory, saveIncomeCategory } from '../../services/incomeCategories';
import { addIncome, type Links } from '../../services/ledger';
import { addExpense, addPayment, cashBoxFor, categoryMonthSpent } from '../../services/money';
import { removeEntry, removeSplit, splitExpense, undoSplitExpense, openDebtsOf, undoPaid } from '../../services/entries';
import { FormRow, Money, MoneyInput, PersonAvatar, PlateText, SelectCard, undoToast } from '../../ui/components';
import { useKeepTyped } from '../../ui/keepTyped';
import { DayPill } from '../../ui/DateFields';
import { Fold } from '../../ui/Fold';
import { bringFieldInSight } from '../../ui/fieldSight';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { useKeyboardOnOpen } from '../../ui/keyboard';
import { useLongPress } from '../../ui/longPress';
import { OwedToField, ShopField } from './OwedTo';
import { CategoryRow, EntryLine, ReceiptRow } from './EntryRows';
import { CarFinder, FindField, LinkPicker } from './LinkPicker';
import { SignField, type SignFieldHandle } from './PaidSign';
import { PaperLines } from './PaperLines';
import { shiftWords } from './closingWords';
import { expenseKeys, shiftsOf } from '../../services/cashDays';

/** The garage's income categories, in their order — taken out ones too (their entries show their names). */
export function useIncomeCategories(): IncomeCategory[] | undefined {
  return useScreenLiveQuery(loadIncomeCategories, []);
}

/**
 * The name of an income's category as the garage calls it now (one taken out too); a debt paid — and a code with no
 * category (read before the categories are) — as the app says it.
 */
export function useIncomeLabel(list: IncomeCategory[] | undefined) {
  const { t } = useTranslation();
  const lang = useLang();
  return useCallback(
    (code: string) => {
      const c = list?.find((x) => x.code === code);
      if (c) return incomeCategoryName(c, lang);
      return t(`income.category.${code}`, { defaultValue: list ? t('income.category.other') : '' });
    },
    [list, lang, t],
  );
}

/**
 * Income categories as chips (v0.26): a tap picks one; a hold (on a PC a right click) — its sheet: the name, «Удалить»
 * with «Отменить» (taken out of the chips; entries that have it keep it); «＋» — a new one, picked at once. One taken
 * out shows only where it is the one picked (an entry that has it). «Оплата долга» (`debt`) — a way of its own, last.
 */
export function IncomeChips({ value, onChange, debt }: { value: string; onChange: (code: string) => void; debt?: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  const list = useIncomeCategories();
  const [edit, setEdit] = useState<IncomeCategory | 'new' | null>(null);
  const shown = (list ?? []).filter((c) => c.active || c.code === value);
  return (
    <>
      <div className="chip-row wrap">
        {shown.map((c) => (
          <IncomeChip key={c.id} c={c} label={incomeCategoryName(c, lang)} on={value === c.code} onTap={() => onChange(c.code)} onHold={() => setEdit(c)} />
        ))}
        {debt && (
          <button type="button" className="chip" data-active={value === 'debt'} data-income="debt" onClick={() => onChange('debt')}>
            {t('income.category.debt')}
          </button>
        )}
        <button type="button" className="chip" data-income-add aria-label={t('income.newCategory')} onClick={() => setEdit('new')}>
          <IconPlus size={16} stroke={2.2} style={{ verticalAlign: -3 }} />
        </button>
      </div>
      <SheetFor value={edit}>{(e, o) => <IncomeCategorySheet opened={o} category={e === 'new' ? undefined : e} onClose={() => setEdit(null)} onAdded={onChange} />}</SheetFor>
    </>
  );
}

function IncomeChip({ c, label, on, onTap, onHold }: { c: IncomeCategory; label: string; on: boolean; onTap: () => void; onHold: () => void }) {
  const press = useLongPress(onHold);
  return (
    <button type="button" className="chip" data-active={on} data-income={c.code} {...press.handlers} onClick={() => !press.consumeClick() && onTap()}>
      {label}
    </button>
  );
}

/** A new income category (picked at once), or one held: its name in this language, «Удалить» with «Отменить». */
function IncomeCategorySheet({ opened, category, onClose, onAdded }: { opened: boolean; category?: IncomeCategory; onClose: () => void; onAdded: (code: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction();
  const was = category ? incomeCategoryName(category, lang) : '';
  const [name, setName] = useState(was);
  const save = () =>
    name.trim() &&
    run(async () => {
      if (!category) onAdded((await addIncomeCategory(name)).code);
      else if (name.trim() !== was) await saveIncomeCategory(renamedIn(category, name, lang));
      haptic('light');
      onClose();
    });
  const remove = () =>
    category &&
    run(async () => {
      const removed = await removeIncomeCategory(category.id);
      onClose();
      haptic('light');
      undoToast(t('income.categoryRemoved', { name: was }), t('common.undo'), () => void restoreIncomeCategory(removed));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={category ? t('expense.category') : t('income.newCategory')}>
      <Stack gap="md">
        <TextInput
          aria-label={t('settings.name')}
          placeholder={t('settings.name')}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
          data-autofocus={category ? undefined : true}
          autoComplete="off"
        />
        <Button size="lg" loading={busy} disabled={!name.trim()} onClick={() => void save()}>
          {category ? t('common.save') : t('common.add')}
        </Button>
        {category && category.code !== KEPT_INCOME && (
          <Button variant="subtle" color="red" leftSection={<IconTrash size={18} />} loading={busy} onClick={() => void remove()}>
            {t('common.delete')}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}

/**
 * Cash / Card / Bank transfer — for an expense also "On credit" (nothing is paid yet, the garage owes it) — and, v0.27,
 * money past the cash box (`outside`): an expense paid with other money — «Не из кассы» (the owner's own; not a debt),
 * money in the owner took — «Забрал владелец».
 */
export const PURSE_ICON: Record<ExpenseMethod, typeof IconCash> = { cash: IconCash, card: IconCreditCard, transfer: IconBuildingBank, cheque: IconCashBanknoteEdit, credit: IconClockDollar, outside: IconUserDollar };

/** Whether a customer is a company (v1.71: a company may pay by cheque); none — no. */
export function useCompany(customerId?: string): boolean {
  return !!useLiveQuery(async () => (customerId ? (await db.customers.get(customerId))?.type === 'company' : false), [customerId]);
}

/** How a way is said: money out past the cash box is «Не из кассы», money in — «Забрал владелец» (v1.163; «Владельцу» until then: it read as sending him something). */
export function wayLabel(t: TFunction, m: ExpenseMethod, kind: 'in' | 'out', ownerWay?: ByOwner['way']): string {
  // v1.168 (the manager: «типа мимо кассы, способ такой то»): written down by the owner himself.
  if (m === 'outside' && ownerWay) return t(`ledger.ownerWay.${ownerWay}`);
  if (m === 'outside') return kind === 'out' ? t('ledger.outsideOut') : t('payment.method.outside');
  return t(`payment.method.${m}`);
}

/** The same in a row of an entry's sheet: one's own money — «Свои» («не из кассы» under it). */
export const wayShort = (t: TFunction, m: ExpenseMethod, kind: 'in' | 'out', ownerWay?: ByOwner['way']): string => (m === 'outside' && kind === 'out' ? t('ledger.own') : wayLabel(t, m, kind, ownerWay));

/**
 * How money went: a way a chip. A new expense may be paid in parts (v0.58): «Частями» — and the chips pick several
 * ways (the sums under them — `SplitRows`); one way left — a way again.
 */
export function PursePicker({
  value,
  onChange,
  kind,
  credit,
  cheque,
  parts,
  onParts,
  grid,
}: {
  /** v1.163: unfolded from a row of a recorded operation (EntryDetails.tsx) — the ways in columns, by their short names. */
  grid?: boolean;
  /** Undefined (v1.138) — nobody picked it yet: no chip is lit. */
  value?: ExpenseMethod;
  onChange: (m: ExpenseMethod) => void;
  kind: 'in' | 'out';
  /** "On credit" offered too (a new expense). */
  credit?: boolean;
  /** «Чек» offered too (v1.71): money in from a company. */
  cheque?: boolean;
  /** Paid in parts: the ways picked; undefined — one way. */
  parts?: ExpenseMethod[];
  /** «Частями» offered (a new expense): the ways it starts with, or undefined — one way again. */
  onParts?: (ways: ExpenseMethod[] | undefined) => void;
}) {
  const { t } = useTranslation();
  const ways: ExpenseMethod[] = credit ? [...PART_WAYS] : ['cash', 'card', 'transfer', ...(cheque || value === 'cheque' ? (['cheque'] as const) : []), 'outside'];
  const tap = (m: ExpenseMethod) => {
    if (!parts || !onParts) return onChange(m);
    if (!parts.includes(m)) return onParts([...parts, m]);
    const left = parts.filter((w) => w !== m);
    if (left.length > 1) return onParts(left);
    // One way left: a way again.
    onParts(undefined);
    onChange(left[0] ?? m);
  };
  const toggle = () => {
    if (!onParts) return;
    if (parts) {
      onParts(undefined);
      onChange(parts[0]);
      // The usual case first (the user: «часть наличными, а часть в кредит остаётся»): the way picked and on credit.
    } else onParts(!value || value === 'credit' ? ['cash', 'credit'] : [value, 'credit']);
  };
  return (
    <Stack gap={4}>
      <div className={grid ? 'entry-pick' : 'chip-row wrap'} role={parts ? 'group' : 'radiogroup'}>
        {ways.map((m) => {
          const I = PURSE_ICON[m];
          const on = parts ? parts.includes(m) : value === m;
          return (
            <button key={m} type="button" className="chip" role={parts ? 'checkbox' : 'radio'} aria-checked={on} data-active={on} data-way={m} onClick={() => tap(m)}>
              {(!grid || (m === 'outside' && kind === 'in')) && <I size={17} stroke={2} aria-hidden />}
              {grid ? wayShort(t, m, kind) : m === 'transfer' ? t('ledger.transferFull') : wayLabel(t, m, kind)}
            </button>
          );
        })}
        {onParts && (
          <button type="button" className="chip" aria-pressed={!!parts} data-active={!!parts} data-way="parts" onClick={toggle}>
            {!grid && <IconArrowsSplit2 size={17} stroke={2} aria-hidden />}
            {t('expense.parts')}
          </button>
        )}
      </div>
      {/* (v0.99, audit Ф15: no sentence under the chips — the card has no balance since v0.17, nothing to warn of.) */}
    </Stack>
  );
}

/**
 * How it was paid, one row of the new entry (v1.147, №14 вариант 1 «Как в банке»): the way taken, under «Наличные» — what stays in the cash
 * box. A tap opens it in its place: the three ways side by side, the rare ones under them — on credit, own money, in parts (then the
 * ways are picked together, as in `PursePicker`). One way picked — the row is back.
 */
function WayRow({
  value,
  onChange,
  kind,
  credit,
  cheque,
  parts,
  onParts,
  box,
  open,
  onOpen,
}: Parameters<typeof PursePicker>[0] & { /** What is said of the cash box, and whether it is short. */ box?: { text: string; short: boolean }; open: boolean; onOpen: (open: boolean) => void }) {
  const { t } = useTranslation();
  const I = value ? PURSE_ICON[value] : IconCash;
  const say = (m: ExpenseMethod) => wayShort(t, m, kind);
  const rare: ExpenseMethod[] = [...(credit ? (['credit'] as const) : []), ...(cheque || value === 'cheque' ? (['cheque'] as const) : []), 'outside'];
  const pick = (m: ExpenseMethod) => {
    onChange(m);
    onOpen(false);
  };
  const boxNode = box && (
    <span className="entry-sub tnum" data-warn={box.short || undefined} data-box-left={box.short ? 'short' : 'ok'}>
      {box.text}
    </span>
  );
  return (
    <div className="entry-block" data-way-block={open ? 'open' : 'shut'}>
      <Fold open={!open}>
        <EntryLine
          icon={<I size={20} stroke={2} aria-hidden />}
          title={value ? say(value) : t('ledger.howPaid')}
          sub={value === 'cash' ? box?.text : value === 'outside' && kind === 'out' ? t('ledger.ownSub') : undefined}
          warn={value === 'cash' && box?.short}
          open={open}
          onClick={() => onOpen(true)}
          data-way-row={value ?? 'ask'}
        />
      </Fold>
      <Fold open={open} lazy>
        <div className="entry-ways">
          {parts ? (
            <>
              <PursePicker value={value} onChange={pick} kind={kind} credit={credit} parts={parts} onParts={(p) => (p ? onParts?.(p) : (onParts?.(undefined), onOpen(false)))} />
              {parts.includes('cash') && boxNode}
            </>
          ) : (
            <>
              <div className="entry-seg" role="radiogroup" aria-label={t('ledger.howPaid')}>
                {(['cash', 'card', 'transfer'] as const).map((m) => (
                  <button key={m} type="button" className="entry-way" role="radio" aria-checked={value === m} data-active={value === m} data-way={m} onClick={() => pick(m)}>
                    {say(m)}
                  </button>
                ))}
              </div>
              {value === 'cash' && boxNode}
              <div className="chip-row wrap" role="radiogroup" aria-label={t('ledger.howPaid')}>
                {rare.map((m) => (
                  <button key={m} type="button" className="chip" role="radio" aria-checked={value === m} data-active={value === m} data-way={m} onClick={() => pick(m)}>
                    {say(m)}
                  </button>
                ))}
                {onParts && (
                  // The usual case first (the user: «часть наличными, а часть в кредит остаётся»): the way picked and on credit.
                  <button type="button" className="chip" aria-pressed={false} data-active={false} data-way="parts" onClick={() => onParts(!value || value === 'credit' ? ['cash', 'credit'] : [value, 'credit'])}>
                    {t('expense.parts')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </Fold>
    </div>
  );
}

/**
 * The sums of an expense paid in parts (v0.58): a row a way — typed, but the last one: it takes what is left of the
 * whole (on credit, when it is one of them — what is not paid now is owed; domain/expenseParts.ts).
 */
function SplitRows({ amountFils, ways, typed, onTyped, keep }: { keep?: ExpenseMethod; amountFils: number | undefined; ways: ExpenseMethod[]; typed: Partial<Record<ExpenseMethod, number>>; onTyped: (typed: Partial<Record<ExpenseMethod, number>>) => void }) {
  const { t } = useTranslation();
  const rows = partRows(ways, keep);
  const rest = partsRest(amountFils, ways, typed, keep);
  return (
    <div className="ios-group" data-split-rows>
      {rows.map((w, i) => {
        const I = PURSE_ICON[w];
        const name = wayLabel(t, w, 'out');
        const label = (
          <Group gap={8} wrap="nowrap" component="span">
            <I size={18} stroke={2} aria-hidden style={{ flexShrink: 0 }} />
            {name}
          </Group>
        );
        return i < rows.length - 1 ? (
          <FormRow key={w} label={label}>
            <MoneyInput label={undefined} ariaLabel={name} value={typed[w]} onChange={(v) => onTyped({ ...typed, [w]: v })} />
          </FormRow>
        ) : (
          <FormRow key={w} label={label}>
            <Text span fw={600} c={rest <= 0 ? 'red.7' : w === 'credit' ? 'orange.7' : undefined} data-split-rest={w}>
              <Money fils={rest} />
            </Text>
          </FormRow>
        );
      })}
    </div>
  );
}

/**
 * An expense recorded already, split (v1.132, note №158: «20 дирхамов я не из кассы оплатил, а своего кармана… разделить как долг»): the
 * sum of the part paid another way is typed, what is left stays by the way it had; on credit — whom the garage owes is picked (nobody
 * is offered as picked: the seller has his money). «Разделить» — with «Отменить» (services/entries.ts `splitExpense`).
 */
export function SplitExpense({ id, amountFils, method, ways, onDone }: { id: string; amountFils: number; method: ExpenseMethod; ways: ExpenseMethod[]; onDone: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [typed, setTyped] = useState<Partial<Record<ExpenseMethod, number>>>({});
  const [owed, setOwed] = useState<OwedPick>();
  const parts = partsOf(amountFils, ways, typed, method);
  const credit = ways.includes('credit');
  return (
    <Stack gap="md" data-split-expense>
      <SplitRows amountFils={amountFils} ways={ways} typed={typed} onTyped={setTyped} keep={method} />
      {credit && <OwedToField value={owed} onChange={setOwed} missing={!owed} />}
      <Button
        size="lg"
        loading={busy}
        disabled={!parts || (credit && !owed)}
        leftSection={<IconArrowsSplit2 size={20} />}
        data-split-save
        onClick={() =>
          void run(async () => {
            const back = await splitExpense(id, parts!, credit ? owed : undefined);
            haptic('success');
            onDone();
            undoToast([`${t('expense.split')} · ${parts!.map((p) => formatAed(p.amountFils)).join(' + ')}`, ...shiftWords(t, back.shifts)].join(' · '), t('common.undo'), () => void run(() => undoSplitExpense(back)));
          })
        }
      >
        {t('expense.splitDo')}
      </Button>
    </Stack>
  );
}

/** An expense paid in parts, in its sheet (v0.58): all its parts — a way and a sum each, this one marked. */
export function SplitParts({ splitId, current }: { splitId: string; current: string }) {
  const { t } = useTranslation();
  const parts = useLiveQuery(async () => {
    const list = await db.expenses.filter((e) => e.splitId === splitId && !e.voidedAt).toArray();
    const order = partRows(list.map((e) => e.method));
    return list.sort((a, b) => order.indexOf(a.method) - order.indexOf(b.method));
  }, [splitId]);
  if (!parts || parts.length < 2) return null;
  return (
    <div>
      <Text size="sm" fw={500} mb={6}>
        {t('expense.parts')} · <Money fils={parts.reduce((s, p) => s + p.amountFils, 0)} />
      </Text>
      <div className="chip-row wrap" data-split-parts>
        {parts.map((p) => {
          const I = PURSE_ICON[p.method];
          return (
            <span key={p.id} className="chip" data-active={p.id === current} aria-current={p.id === current || undefined}>
              <I size={17} stroke={2} aria-label={wayLabel(t, p.method, 'out')} />
              <Money fils={p.amountFils} />
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Whose debt a "debt payment" is, and the job to pay off first — or (v0.62) the months to pay off first. */
export interface DebtPick {
  customerId?: string;
  orderId?: string;
  /** YYYY-MM */
  months?: string[];
  /** v0.63: the invoices picked one by one — their keys in the queue (a job's id, `h:` one from before the app). */
  keys?: string[];
}

/**
 * The customer of a "debt payment" — optional. Those who owe are offered at once (who owes most first), anyone
 * else is found in the finder (v1.111, LinkPicker.tsx: by a car, a name, a phone, a plate). A customer picked shows their debts and where this sum goes: the oldest
 * first; a tap on a job pays that one first. What nobody owes is shown as money in with no debt to it.
 *
 * v0.62: debts of two months or more (or invoices from before the app) — by month, each month a card with its jobs under
 * it: a tap on months picks them (they are paid first, the oldest of them first) and offers what they owe as the sum
 * (`onAmount` — the sheet's to take or not: a sum typed stays, whatever it is equal to — v1.154.1).
 *
 * v0.63 (the user: «возможность оплаты конкретного инвойса в конкретном месяце»): under each month — its invoices (the
 * jobs and those from before the app), each picked on its own; a month's card picks all of them (a part picked — «2 из
 * 5»); a long month (more than four) opens with ⌄. What is picked is paid first and its sum offered (`keys`).
 */
function DebtorField({ value, onChange, amountFils, onAmount }: { value: DebtPick; onChange: (v: DebtPick) => void; amountFils: number; /** What is picked owes this: the sum, unless a person put his own (v1.154.1, `ownSum` of the sheet). */ onAmount: (fils: number | undefined) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const debtors = useLiveQuery(loadDebtors, []);
  const picked = useLiveQuery(async () => (value.customerId ? (await db.customers.get(value.customerId)) ?? null : null), [value.customerId]);
  const [finding, setFinding] = useState(false);
  // The long months opened to pick their invoices one by one (v0.63).
  const [opened, setOpened] = useState<string[]>([]);
  const nameOf = (c: { type: string; companyName?: string; name: string }) => (c.type === 'company' && c.companyName ? c.companyName : c.name) || t('customer.noName');
  // (the finder beside either face of the field: one picked, its sheet slides away — it is not gone in a blink with the field it came from)
  const withFinder = (face: ReactNode) => (
    <>
      {face}
      <SheetFor value={finding}>
        {(_, o) => (
          <CarFinder
            opened={o}
            title={t('debt.who')}
            debtors={debtors}
            onClose={() => setFinding(false)}
            onPick={(f) => {
              setFinding(false);
              if (!('car' in f)) return onChange({ customerId: f.customerId });
              // Found by a car: its debt is the one to pay off first — the job found by its number, when it is owed for. Who owes is the
              // customer that job was made for, or who left on a debt with this car — its owner now may be another.
              const owes = (id?: string) => debtors?.find((d) => (!id || d.customer.id === id) && d.cars.some((c) => c.vehicle.id === f.car.id));
              const debtor = f.job ? owes(f.job.customerId) : (owes(f.car.car.customerId) ?? owes());
              const customerId = debtor?.customer.id ?? (f.job?.customerId || f.car.car.customerId);
              const jobs = debtor?.cars.find((c) => c.vehicle.id === f.car.id)?.jobs;
              const job = jobs?.find((j) => j.order.id === f.job?.id) ?? jobs?.[0];
              onChange({ customerId, orderId: job?.order.id });
              onAmount(job?.dueFils);
            }}
          />
        )}
      </SheetFor>
    </>
  );

  if (value.customerId) {
    const debtor = debtors?.find((d) => d.customer.id === value.customerId);
    const jobs = debtor ? debtor.cars.flatMap((c) => c.jobs) : [];
    const months = debtor?.months ?? [];
    const queue = debtQueue(jobs, debtor ? debtor.history.flatMap((m) => m.dues) : []);
    const dueOf = new Map(queue.map((q) => [q.key, q.dueFils]));
    // What is picked, as invoices: one by one (v0.63), else the months picked (v0.62), else the job picked.
    const chosen = value.keys ?? (value.months?.length ? monthKeys(months, value.months) : value.orderId ? [value.orderId] : []);
    const sumOf = (keys: string[]) => keys.reduce((a, k) => a + (dueOf.get(k) ?? 0), 0);
    // Spread as the payment will be: the jobs and (v0.47) the invoices from before the app, the oldest first — the ones
    // picked first.
    const plan = spread(amountFils, queue, chosen);
    const got = new Map(plan.parts.map((p) => [p.key, p.amountFils]));
    const c = debtor?.customer ?? picked ?? undefined;
    const pick = (next: string[]) => {
      onAmount(sumOf(next) || undefined);
      onChange({ customerId: value.customerId, keys: next.length ? next : undefined });
    };
    const toggle = (key: string) => pick(chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key]);
    const keysOf = (m: DebtMonth) => monthKeys([m], [m.month]);
    const toggleMonth = (m: DebtMonth) => {
      const ks = keysOf(m);
      pick(ks.every((k) => chosen.includes(k)) ? chosen.filter((k) => !ks.includes(k)) : [...chosen, ...ks.filter((k) => !chosen.includes(k))]);
    };
    const jobCard = (j: DebtJob) => {
      const part = got.get(j.order.id) ?? 0;
      return (
        <SelectCard key={j.order.id} active={chosen.includes(j.order.id)} onClick={() => toggle(j.order.id)}>
          <Group justify="space-between" wrap="nowrap" gap="sm" data-debt-job={j.order.number}>
            <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
              <PlateText plate={j.vehicle.plate} size="xs" />
              <Text size="sm" fw={600} lineClamp={1}>
                №{j.order.number}
                <Text span inherit fw={400} c="dimmed">
                  {[' ', j.vehicle.make, j.vehicle.model].filter(Boolean).join(' ')}
                </Text>
              </Text>
            </Group>
            <Stack gap={0} align="flex-end" style={{ flexShrink: 0 }}>
              <Money fils={j.dueFils} size="sm" />
              {part > 0 && <Money fils={-part} size="xs" c="green.7" />}
            </Stack>
          </Group>
        </SelectCard>
      );
    };
    // An invoice from before the app (v0.63): picked on its own — its number, day and plate, what it still owes.
    const historyCard = (h: HistoryDue) => {
      const key = historyKey(h.invoiceId);
      const part = got.get(key) ?? 0;
      return (
        <SelectCard key={key} active={chosen.includes(key)} onClick={() => toggle(key)}>
          <Group justify="space-between" wrap="nowrap" gap="sm" data-debt-invoice={h.number}>
            <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
              <IconFileText size={16} stroke={1.8} color="var(--mantine-color-grape-6)" aria-hidden />
              <Text size="sm" fw={600} lineClamp={1}>
                №{h.number}
                <Text span inherit fw={400} c="dimmed">
                  {` · ${formatDate(h.date).slice(0, 5)} · ${h.plate}`}
                </Text>
              </Text>
            </Group>
            <Stack gap={0} align="flex-end" style={{ flexShrink: 0 }}>
              <Money fils={h.dueFils} size="sm" />
              {part > 0 && <Money fils={-part} size="xs" c="green.7" />}
            </Stack>
          </Group>
        </SelectCard>
      );
    };
    return withFinder(
      <Stack gap={8} className="debt-pick">
        <Group justify="space-between" wrap="nowrap" gap="sm">
          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
            <PersonAvatar name={c ? nameOf(c) : ''} company={c?.type === 'company'} size={36} />
            <Box style={{ minWidth: 0 }}>
              <Text fw={600} lineClamp={1}>
                {c ? nameOf(c) : ''}
              </Text>
              {debtor ? (
                <Text size="sm" c="red" className="tnum">
                  {formatAed(debtor.totalFils)}
                </Text>
              ) : (
                debtors && (
                  <Text size="sm" c="dimmed">
                    {t('debt.noDebts')}
                  </Text>
                )
              )}
            </Box>
          </Group>
          <ActionIcon variant="subtle" color="gray" onClick={() => onChange({})} aria-label={t('ledger.unlink')}>
            <IconX size={18} />
          </ActionIcon>
        </Group>
        {byMonths(months)
          ? months.map((m) => {
              const ks = keysOf(m);
              const n = ks.filter((k) => chosen.includes(k)).length;
              const part = ks.reduce((a, k) => a + (got.get(k) ?? 0), 0);
              // A month of a few invoices shows them; a long one (a company's month) opens with ⌄.
              const long = ks.length > 4;
              const shown = !long || opened.includes(m.month);
              const some = n > 0 && n < ks.length;
              return (
                <Stack key={m.month} gap={6}>
                  <Group gap={4} wrap="nowrap" align="center">
                    <Box style={{ flex: 1, minWidth: 0 }}>
                      <SelectCard active={n === ks.length && n > 0} onClick={() => toggleMonth(m)}>
                        <Group justify="space-between" wrap="nowrap" gap="sm" data-debt-month={m.month}>
                          <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
                            <IconCalendarDollar size={18} stroke={1.8} color="var(--mantine-color-green-6)" aria-hidden />
                            <Text size="sm" fw={600} lineClamp={1}>
                              {monthLong(m.month, lang)}
                              <Text span inherit fw={400} c={some ? 'cobalt.6' : 'dimmed'}>
                                {some ? ` · ${t('debt.pickedOf', { n, of: ks.length })}` : m.history.length > 0 ? ` · ${t('history.count', { count: m.history.length })}` : ''}
                              </Text>
                            </Text>
                          </Group>
                          <Stack gap={0} align="flex-end" style={{ flexShrink: 0 }}>
                            <Money fils={m.dueFils} size="sm" />
                            {part > 0 && <Money fils={-part} size="xs" c="green.7" />}
                          </Stack>
                        </Group>
                      </SelectCard>
                    </Box>
                    {long && (
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        size={40}
                        radius="xl"
                        data-month-open={m.month}
                        aria-expanded={shown}
                        aria-label={t('debt.monthInvoices')}
                        onClick={() => setOpened((o) => (o.includes(m.month) ? o.filter((x) => x !== m.month) : [...o, m.month]))}
                      >
                        <IconChevronDown size={20} style={{ transform: shown ? 'rotate(180deg)' : undefined, transition: 'transform var(--dur-2) var(--ease-out)' }} />
                      </ActionIcon>
                    )}
                  </Group>
                  {shown && (
                    <Stack gap={6} pl={16} className={long ? 'rise-enter' : undefined}>
                      {m.jobs.map(jobCard)}
                      {m.history.map(historyCard)}
                    </Stack>
                  )}
                </Stack>
              );
            })
          : jobs.map(jobCard)}
        {amountFils > 0 && plan.restFils > 0 && (
          <Group justify="space-between" wrap="nowrap" px={4} data-debt-rest>
            <Text size="sm" c="dimmed">
              {t('debt.rest')}
            </Text>
            <Money fils={plan.restFils} size="sm" c="dimmed" />
          </Group>
        )}
      </Stack>
    );
  }
  return withFinder(
    <Stack gap={8}>
      {!!debtors?.length && (
        <div className="chip-row bleed" aria-label={t('money.debts')}>
          {debtors.slice(0, 12).map((d) => (
            <button key={d.customer.id} type="button" className="chip" data-debtor={d.customer.id} onClick={() => onChange({ customerId: d.customer.id })}>
              {nameOf(d.customer)}
              <span className="chip-note">{formatAed(d.totalFils)}</span>
            </button>
          ))}
        </div>
      )}
      <FindField label={t('debt.search')} onOpen={() => setFinding(true)} />
    </Stack>
  );
}

/** The expense categories in one fixed order (v0.99, audit Ф11): the usual ones first, the garage's own after them. */
const CAT_ORDER = ['parts', 'consumables', 'tools', 'salaries', 'rent', 'utilities', 'marketing', 'incidents', 'debts', 'other'];
export function expenseCatOrder(a: { code: string; nameRu: string; nameEn: string }, b: { code: string; nameRu: string; nameEn: string }): number {
  const rank = (code: string) => (CAT_ORDER.indexOf(code) < 0 ? 50 : CAT_ORDER.indexOf(code));
  return rank(a.code) - rank(b.code) || expenseCatName(a, 'ru').localeCompare(expenseCatName(b, 'ru'));
}

export interface EntryPreset {
  kind?: 'in' | 'out';
  link?: Links;
  /** Money in as a "debt payment" (of this customer, this job first). */
  debt?: DebtPick;
  /** The sum offered (v0.62: a month picked to pay — what it owes). */
  amountFils?: number;
  /** A receipt photographed before the sheet (v0.50): attached, and what was read off it filled in. */
  receipt?: File;
  /** What was read off the receipt; its positions (v0.77) — a list of their own, saved with the expense. */
  expense?: { amountFils?: number; vatFils?: number; vendor?: string; note?: string; lines?: PaperLine[]; date?: string; method?: ExpenseMethod; /** Its way is not on the paper (v1.138): no way lit, «Наличные?» in the book till picked. */ wayAsk?: boolean };
}

/**
 * One sheet for both ways money moves, like a row of the money sheet: in/out, amount, cash/card,
 * category, what it was for (job, car, customer), a note, the date. Expenses can carry a receipt and VAT —
 * and can be taken on credit: no money moves, the garage owes it ("Money → Debts → Company debts").
 * Money in can be a "debt payment": for a customer picked it is spread over their jobs (`DebtorField`).
 */
export function EntrySheet({ opened, onClose, preset }: { opened: boolean; onClose: () => void; preset?: EntryPreset }) {
  const { t } = useTranslation();
  // The amount takes the keyboard as the sheet opens: the tap that opened it holds it (ui/keyboard.ts, v1.40.5).
  useKeyboardOnOpen(opened);
  const lang = useLang();
  const { run, busy } = useAction();
  // One fixed order of the categories (v0.99, audit Ф11): by use they moved from one day to the next, and the hand could
  // not learn where «Запчасти» is. The same order in the operation's sheet (expenseCatOrder).
  const cats = useLiveQuery(async () => (await db.expenseCategories.filter((c) => c.active).toArray()).sort(expenseCatOrder), []);
  const [kind, setKindState] = useState<'in' | 'out'>('out');
  const [amount, setAmount] = useState<number>();
  const [method, setMethod] = useState<ExpenseMethod>('cash');
  const [wayAsk, setWayAsk] = useState(false);
  // Paid in parts (v0.58): the ways, and the sums typed for them (the last way takes the rest).
  const [parts, setParts] = useState<ExpenseMethod[]>();
  const [typed, setTyped] = useState<Partial<Record<ExpenseMethod, number>>>({});
  const [incomeCat, setIncomeCat] = useState('service');
  const incomeCats = useIncomeCategories();
  const [expenseCat, setExpenseCat] = useState<string>();
  // «ИИ сам» picked by hand (v1.147): nothing is offered over it.
  const [aiCat, setAiCat] = useState(false);
  // The rows opened in their place: how it was paid, the category.
  const [wayOpen, setWayOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const whatRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState<Links>({});
  const [debt, setDebt] = useState<DebtPick>({});
  const [note, setNote] = useState('');
  const [date, setDate] = useState(dubaiDate());
  const [more, setMore] = useState(false);
  const [vendor, setVendor] = useState('');
  const [vat, setVat] = useState<number>();
  const [vatAuto, setVatAuto] = useState(true);
  const [receipt, setReceipt] = useState<File>();
  const [over, setOver] = useState('');
  const [spent, setSpent] = useState(0);
  // The shop, a supplier of the base (v1.111, №127): picked by a chip on credit; its name is the seller's (`vendor`).
  const [shopId, setShopId] = useState<string>();
  // On credit (v0.61): whom the garage owes. v1.111: the shop, until another one is picked by hand — he stays whatever the shop.
  const [owed, setOwed] = useState<OwedPick>();
  const [owedByHand, setOwedByHand] = useState(false);
  // Owed to a supplier and no shop said: asked once — «Записать» again saves it so.
  const [shopAsked, setShopAsked] = useState(false);
  // A debt given back (v1.61, «Долги»): whom it is paid to, and his signature if the manager takes it (a new pad each time).
  const [paidTo, setPaidTo] = useState<OwedPick>();
  const sign = useRef<SignFieldHandle>(null);
  const [signed, setSigned] = useState(false);
  const [signKey, setSignKey] = useState(0);
  // v1.127: our money at a shop — whose voucher pays this one (a tap; `null` — none, by hand); given over a debt — a voucher or an expense.
  const [voucherKey, setVoucherKey] = useState<string | null>();
  const [overVoucher, setOverVoucher] = useState<boolean>();
  // A tap on «Записать» with something missing: what (v0.99, audit Ф12). A debt payment over the debt: the second tap.
  const [tried, setTried] = useState(false);
  const [overOk, setOverOk] = useState(false);
  // Money in for a car or a customer that owes (the audit of 30/11, Д1): what it really pays — the job's payment, or a debt
  // payment — and whether this income is that (the job's, by default; a switch for income that is not).
  const [pays, setPays] = useState<PaysWhat | null>(null);
  const [asJob, setAsJob] = useState(true);
  const debtors = useLiveQuery(() => (opened && kind === 'in' ? loadDebtors() : undefined), [opened, kind]);
  // v1.154.1: the sum is a person's (typed, read off a receipt) or the app's own offer of what is due. The offer is of what is picked: with
  // it come its months, another car or customer — another offer; a sum of a person's stays whatever is picked (`sumAfterPick`).
  const ownSum = useRef(false);
  const offer = (fils: number | undefined) => setAmount((was) => sumAfterPick({ fils: was, byHand: ownSum.current }, fils));
  const payDebt = (p: Extract<PaysWhat, { kind: 'debt' }>) => {
    setDebt({ customerId: p.customerId, orderId: p.orderId, ...(ownSum.current ? {} : { months: p.months }) });
    offer(p.dueFils);
  };
  // The switch of a job in the garage: on — its payment, the sum its own again (debts may have been picked meanwhile).
  const payJob = (p: Extract<PaysWhat, { kind: 'job' }>, on: boolean) => {
    setAsJob(on);
    if (!on) return;
    setDebt({});
    offer(p.dueFils);
  };
  // Money comes in by a way it can be counted: "on credit" is only a way to spend.
  const setKind = (k: 'in' | 'out') => {
    setKindState(k);
    if (k === 'in') {
      setMethod((m) => (m === 'credit' ? 'cash' : m));
      setParts(undefined);
    }
  };

  useEffect(() => {
    if (!opened) return;
    setKind(preset?.debt ? 'in' : preset?.kind ?? 'out');
    setLink(preset?.link ?? {});
    setDebt(preset?.debt ?? {});
    // Each time from the start (v0.99, audit Ф10): cash and the usual category — the card of the last purchase made the next
    // cash expense «Картой» silently, and the day's cash did not add up; «Оплата долга» stayed for the next income.
    setIncomeCat(preset?.debt ? 'debt' : 'service');
    setExpenseCat(undefined);
    setAiCat(false);
    setCatOpen(false);
    setWayOpen(!!preset?.expense?.wayAsk);
    // (what the paper of this very purchase printed — its way; nothing printed — asked)
    setMethod(preset?.expense?.method ?? 'cash');
    setWayAsk(!!preset?.expense?.wayAsk);
    setParts(undefined);
    setTyped({});
    setAmount(preset?.amountFils ?? preset?.expense?.amountFils);
    ownSum.current = preset?.expense?.amountFils !== undefined;
    setNote(preset?.expense?.note ?? '');
    setDate(preset?.expense?.date ?? dubaiDate());
    setVendor(preset?.expense?.vendor ?? '');
    setVat(preset?.expense?.vatFils);
    setVatAuto(true);
    setReceipt(preset?.receipt);
    setOver('');
    setShopId(undefined);
    setOwed(undefined);
    setOwedByHand(false);
    setShopAsked(false);
    setPaidTo(undefined);
    setVoucherKey(undefined);
    setOverVoucher(undefined);
    setSigned(false);
    setSignKey((k) => k + 1);
    setMore(!!preset?.expense?.vendor || !!preset?.expense?.vatFils);
    setTried(false);
    setOverOk(false);
    setPays(null);
    setAsJob(true);
  }, [opened, preset]);
  // A car or a customer picked for money in: a job with something due — its payment; a debt — «Оплата долга» with them.
  useEffect(() => {
    if (!opened || kind !== 'in' || (!link.orderId && !link.customerId)) return setPays(null);
    let alive = true;
    void paysWhat(link).then((p) => {
      if (!alive) return;
      setPays(p);
      setAsJob(true);
      if (!p) return;
      if (p.kind === 'debt') {
        setIncomeCat('debt');
        payDebt(p);
      } else {
        // (not a debt picked before: the sum is this job's)
        setIncomeCat((c) => (c === 'debt' ? 'service' : c));
        setDebt({});
        offer(p.dueFils);
      }
    });
    return () => {
      alive = false;
    };
    // (the link's ids, not the object: a new object with the same picks is the same question)
  }, [opened, kind, link.orderId, link.customerId]); // eslint-disable-line react-hooks/exhaustive-deps
  // The shop as the one owed: a supplier of the base, else the name typed. Nobody else picked — the garage owes the shop.
  const shop: OwedPick | undefined = !vendor.trim() ? undefined : shopId ? { kind: 'supplier', id: shopId, name: vendor.trim() } : { kind: 'seller', name: vendor.trim() };
  const owes = owedByHand ? owed : shop;
  const pickShop = async (id: string | undefined) => {
    const name = id ? (await db.suppliers.get(id))?.name : undefined;
    setShopId(name ? id : undefined);
    setVendor(name ?? '');
  };
  // The category picked was taken out of the chips (here, or before the sheet opened): the first one offered instead.
  // One not in the list yet (just added — the list follows a moment later) stays.
  useEffect(() => {
    if (incomeCats?.some((c) => c.code === incomeCat && !c.active)) setIncomeCat(incomeCats.find((c) => c.active)?.code ?? 'other');
  }, [incomeCats, incomeCat]);

  // v1.107 (the owner: «дай ИИ автоматически создавать категории расходов исходя из статистики и описания»): none picked by hand —
  // the one expenses with these words always had («как раньше»), as they are typed; none such — the garage's AI sorts it once it is
  // saved (it stands in «Прочее» till then), making a category when none fits.
  // v1.147 (the owner: «Номер 13 вариант 2»): by the sum alone too («60.00 обычно топливо», nothing said) — and the row always says why
  // this one (v1.18.3, audit Д5: «Запчасти» stood there by itself and silently — rent and fuel went as parts). A receipt read before the
  // sheet is a purchase of parts, as before; an expense opened from a job is not guessed by its sum.
  const stats = useLiveQuery(() => (opened && kind === 'out' ? loadCatStats() : undefined), [opened, kind]);
  const said = { note, vendor };
  const offered = kind !== 'out' || expenseCat || aiCat ? undefined : receipt && receipt === preset?.receipt ? ({ id: (cats?.find((c) => c.code === 'parts') ?? cats?.[0])?.id, by: 'receipt' } as const) : guessCat(stats?.words, preset?.link ? undefined : stats?.sums, said, amount);
  const cat = cats?.find((c) => c.id === (expenseCat ?? offered?.id));
  const other = cats?.find((c) => c.code === OTHER_CODE);
  const byAi = kind === 'out' && !cat && aiOn() && !!other;
  // «Долги» (v1.61): paid at once to someone — whom, what the app keeps owed to him (paid first), his signature.
  const debtOut = kind === 'out' && cat?.code === DEBTS_CODE;
  const owing = useLiveQuery(() => (opened && debtOut ? openCreditors(8) : undefined), [opened, debtOut]);
  const paidKey = paidTo ? pickKey(paidTo) : '';
  const known = useLiveQuery(async () => (debtOut && paidTo ? (await owedToPick(paidTo)) ?? null : null), [debtOut, paidKey]);
  // Over what the app keeps owed (v1.127): a shop whose debt is known keeps it as our voucher; a person, or no debt known — as before,
  // an expense of «Долги» (a debt nobody wrote down), until switched.
  const overKnown = debtOut && known !== undefined ? Math.max(0, (amount ?? 0) - (known?.leftFils ?? 0)) : 0;
  const asVoucher = overKnown > 0 && (overVoucher ?? (!!known && !!paidTo && !isPerson(paidTo)));
  // The VAT inside the sum (v1.18.3, audit Д6): typed — as typed; a supplier's category — 5 % of the sum by itself, off by a tap.
  const vatAutoOk = kind === 'out' && !!cat && VAT_IN_CATEGORIES.includes(cat.code ?? '') && vat === undefined;
  const vatShown = vat !== undefined ? vat : vatAutoOk && vatAuto ? vatInside(amount ?? 0) : 0;
  const catId = kind === 'out' ? cat?.id : undefined;
  useEffect(() => {
    if (catId) void categoryMonthSpent(catId, date.slice(0, 7)).then(setSpent);
  }, [catId, date]);
  const overLimit = kind === 'out' && !!cat && cat.monthlyLimitFils > 0 && spent + (amount ?? 0) > cat.monthlyLimitFils;
  const debtIn = kind === 'in' && incomeCat === 'debt';
  // The job's own payment (Д1): money in for a job in the garage with something due.
  const job = kind === 'in' && !debtIn && asJob && pays?.kind === 'job' ? pays : undefined;
  // A company pays by cheque too (v1.71): the customer the money comes from — of the debt, else the one picked (a job's — its own).
  const payer = useLiveQuery(
    async () => (kind !== 'in' ? undefined : debtIn ? debt.customerId : link.customerId ?? (link.orderId ? (await db.orders.get(link.orderId))?.customerId : undefined)),
    [kind, debtIn, debt.customerId, link.customerId, link.orderId],
  );
  const chequeOk = useCompany(payer ?? undefined);
  // The cheque is a way of a company only: another payer picked — cash again.
  useEffect(() => {
    if (!chequeOk) setMethod((m) => (m === 'cheque' ? 'cash' : m));
  }, [chequeOk]);
  // The shop keeps our money (v1.127): the shops that do are offered; the shop said already is one of them — its voucher pays by itself.
  const holders = useLiveQuery(async () => (opened && kind === 'out' ? (await loadVouchers()).filter((h) => !h.lender) : undefined), [opened, kind]);
  const shopKey = useLiveQuery(async () => (holders?.length && vendor.trim() ? holderKeyOf({ vendor: vendor.trim(), supplierId: shopId }) : undefined), [holders?.length, vendor, shopId]);
  const otherOwed = (parts ? parts.includes('credit') : method === 'credit') && owedByHand && !!owed && (!shop || pickKey(owed) !== pickKey(shop));
  const voucher = debtOut || otherOwed || voucherKey === null ? undefined : holders?.find((h) => h.key === shopKey);
  const fromVoucher = voucher ? Math.min(amount ?? 0, voucher.leftFils) : 0;
  const toPay = amount === undefined ? undefined : amount - fromVoucher;
  // (its voucher pays all of it: no way is asked)
  const covered = !!voucher && !!amount && toPay === 0;
  const split = kind === 'out' && parts && !covered ? partsOf(toPay, parts, typed) : undefined;
  // Something of it taken on credit: whom it is owed to is said before it is saved (v0.61).
  // What this entry takes out of the cash box, and what stays there (v1.147) — said before the button, not «Касса в минусе» after it.
  const cash = parts && !debtOut ? (typed.cash ?? 0) : ((debtOut ? amount : toPay) ?? 0);
  const box = useLiveQuery(() => (opened && kind === 'out' ? cashBoxFor(date, cash) : undefined), [opened, kind, date, cash]);
  const left = box === undefined ? undefined : cashLeft(box, cash);
  const boxSays = left && { short: left.shortFils > 0, text: t(left.shortFils ? 'ledger.boxShort' : cash ? 'ledger.boxLeft' : 'ledger.boxNow', { sum: formatAed(left.shortFils || left.leftFils, lang, false) }) };
  const onCredit = kind === 'out' && !debtOut && !covered && (parts ? parts.includes('credit') : method === 'credit');
  // What stops the button, said (v0.99, audit Ф12): a grey «Записать» did nothing and did not say why. A debt payment with
  // nobody picked (the audit of 30/11, Д2): it went in as plain income — the debt stayed, and it could not be set right later.
  const missing = !amount ? 'amount' : debtIn && !debt.customerId ? 'customer' : byAi && !saysSomething(said) ? 'catNote' : kind === 'out' && !cat && !byAi ? 'category' : debtOut && !paidTo ? 'paidTo' : kind === 'out' && !!parts && !covered && !split ? 'parts' : onCredit && !owes ? 'owed' : overLimit && !over.trim() ? 'over' : null;
  // v1.111 (№127): a supplier is owed and nobody said where it was bought — he may have paid for another shop, or be the shop himself.
  const noShop = !missing && onCredit && !!owes && !isPerson(owes) && !shop;
  // A debt payment more than all the customer owes (v0.99, audit Ф16): a typo 2500 for 250 is asked once more. A job's payment
  // over what it owes — the same.
  const owedAll = debtIn && debt.customerId ? debtors?.find((d) => d.customer.id === debt.customerId)?.totalFils : undefined;
  const overDebt = owedAll !== undefined && (amount ?? 0) > owedAll ? (amount ?? 0) - owedAll : job && (amount ?? 0) > job.dueFils ? (amount ?? 0) - job.dueFils : 0;
  const save = () => {
    if (missing) {
      setTried(true);
      haptic('warning');
      // (what is asked is right there: the field under the category, the categories themselves)
      if (missing === 'catNote') {
        whatRef.current?.focus();
        // (the words over the button come with it: once they are drawn, the field is over them)
        requestAnimationFrame(() => requestAnimationFrame(() => whatRef.current && bringFieldInSight(whatRef.current)));
      }
      if (missing === 'category') setCatOpen(true);
      return;
    }
    if (noShop && !shopAsked) {
      setShopAsked(true);
      haptic('warning');
      return;
    }
    if (overDebt && !overOk) {
      setOverOk(true);
      haptic('warning');
      return;
    }
    return run(async () => {
      let undo: (() => Promise<unknown>) | undefined;
      let keys: string[] = [];
      if (kind === 'in') {
        const way = method === 'credit' ? 'cash' : method;
        if (job) {
          const signed = await openDebtsOf(job.orderId);
          const p = await addPayment(job.orderId, { kind: job.payKind, method: way as PayMethod, amountFils: amount ?? 0, date, reference: note });
          haptic('success');
          onClose();
          undoToast([t('ledger.savedJob', { n: job.number }), formatAed(p.amountFils), ...shiftWords(t, await shiftsOf(`payment:${p.id}`))].join(' · '), t('common.undo'), () => void undoPaid(p, signed));
          return;
        }
        const inc = debtIn
          ? await addIncome({ date, category: 'debt', amountFils: amount ?? 0, method: way, note, customerId: debt.customerId, orderId: debt.orderId, months: debt.months, keys: debt.keys })
          : await addIncome({ date, category: incomeCat, amountFils: amount ?? 0, method: way, note, ...link });
        undo = () => removeEntry({ source: 'income', id: inc.id });
        keys = [`income:${inc.id}`];
      } else if (debtOut) {
        // A debt given back (v1.61): what the app keeps owed to him is paid first, what is over it — an expense of «Долги».
        const to = paidTo!;
        const paid = await payDebtTo({
          to,
          amountFils: amount ?? 0,
          method: method === 'credit' ? 'cash' : method,
          date,
          note,
          signature: sign.current?.blob(),
          receipt,
          asVoucher,
        });
        haptic('success');
        onClose();
        const moved = await shiftsOf(...paid.payments.map((p) => `credit:${p.id}`), ...(paid.expense ? [`expense:${paid.expense.id}`] : []));
        undoToast([t('debtPay.done', { sum: formatAed(amount ?? 0) }), to.name, ...shiftWords(t, moved)].join(' · '), t('common.undo'), () => void undoDebtPaid(paid));
        return;
      } else {
        const input = {
          date,
          categoryId: cat?.id ?? other!.id,
          // (nobody's word yet — the AI's; «Прочее» picked by hand — his, not sorted again)
          catAi: !cat ? ('wait' as const) : expenseCat && cat.code === OTHER_CODE ? ('off' as const) : undefined,
          amountFils: amount ?? 0,
          vatFils: vatShown,
          vendor,
          supplierId: shopId,
          note,
          lines: preset?.expense?.lines,
          overLimitComment: over,
          receipt,
          owedTo: onCredit ? owes : undefined,
          ...link,
        };
        // v1.127: from the shop's voucher — the rest, if any, by the way picked.
        const ex = fromVoucher ? await buyFromVoucher({ ...input, wayAsk: wayAsk && !split && method === 'cash' }, fromVoucher, toPay ? (split ?? [{ method, amountFils: toPay }]) : []) : await addExpense({ ...input, method, parts: split, wayAsk: wayAsk && !split && method === 'cash' });
        if (!cat) sortSoon();
        // Paid in parts — «Отменить» takes every part (v1.18.3, audit Д10).
        keys = await expenseKeys(ex);
        undo = ex.splitId ? () => removeSplit(ex.splitId!) : () => removeEntry({ source: 'expense', id: ex.id });
      }
      haptic('success');
      onClose();
      // «Отменить» right after (v0.99, audit Ф18): a slip was a search through «Учёт» and «Удалить».
      const words = [t(kind === 'in' ? 'ledger.savedIn' : 'ledger.savedOut'), ...(amount ? [formatAed(amount)] : []), ...shiftWords(t, await shiftsOf(...keys))].join(' · ');
      if (undo) undoToast(words, t('common.undo'), () => void undo!());
      else notifications.show({ color: 'green', message: words });
    });
  };

  // Typed and not saved — not lost to a stray tap (v1.18.3, audit Д11).
  const typedSomething = (amount ?? 0) !== (preset?.amountFils ?? preset?.expense?.amountFils ?? 0) || note !== (preset?.expense?.note ?? '') || vendor !== (preset?.expense?.vendor ?? '') || signed;
  const keep = useKeepTyped(opened && typedSomething, onClose);
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={t('ledger.entry')}>
      {keep.ask}
      {/* Ctrl+Enter (⌘+Enter) — «Записать» from any field (v0.99, audit К34: a PC). */}
      <Stack
        gap="md"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || busy) return;
          e.preventDefault();
          void save();
        }}
      >
        <SegmentedControl
          fullWidth
          value={kind}
          onChange={(v) => setKind(v as 'in' | 'out')}
          data={[
            { value: 'in', label: t('ledger.in') },
            { value: 'out', label: t('ledger.out') },
          ]}
        />
        <MoneyInput label={t('common.amount')} value={amount} onChange={(v) => (setOverOk(false), (ownSum.current = !!v), setAmount(v))} autoFocus big error={tried && missing === 'amount' ? t('ledger.missing.amount') : undefined} />
        {kind === 'out' && !debtOut && (
          <Group justify="center" gap="xs" mt={-8} data-expense-vat>
            <Text size="sm" c="dimmed">
              {t('expense.totalVat')}
            </Text>
            {vatAutoOk ? (
              <button type="button" className="chip" data-active={vatAuto} onClick={() => setVatAuto((v) => !v)} data-vat-auto={vatAuto}>
                {vatAuto ? t('expense.vatIn', { sum: formatAed(vatShown) }) : t('expense.noVat')}
              </button>
            ) : vatShown > 0 ? (
              <Text size="sm" fw={600}>
                {t('expense.vatIn', { sum: formatAed(vatShown) })}
              </Text>
            ) : null}
          </Group>
        )}
        {overDebt > 0 && (
          <Text size="sm" fw={600} c="orange" data-over-debt>
            {t(job ? 'ledger.overDue' : 'ledger.overDebt', { sum: formatAed(overDebt) })}
          </Text>
        )}
        {/* v1.127: our money at the shops — a tap: the shop and its voucher at once; again — not from it. */}
        {kind === 'out' && !debtOut && !otherOwed && !!holders?.length && (
          <div>
            <div className="chip-row wrap" data-voucher-chips>
              {holders.map((h) => (
                <button
                  key={h.key}
                  type="button"
                  className="chip"
                  style={{ display: 'inline-flex', alignItems: 'center', maxWidth: '100%' }}
                  aria-pressed={voucher?.key === h.key}
                  data-active={voucher?.key === h.key}
                  data-voucher-chip={h.name}
                  onClick={() => {
                    if (voucher?.key === h.key) return setVoucherKey(null);
                    setVoucherKey(h.key);
                    setShopId(h.supplier?.id);
                    setVendor(h.name);
                  }}
                >
                  <IconTicket size={17} stroke={2} aria-hidden />
                  <span className="chip-name" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{h.name}</span>
                  <span className="chip-note tnum">{formatAed(h.leftFils)}</span>
                </button>
              ))}
            </div>
            {fromVoucher > 0 && (
              <Group justify="space-between" gap="2px 8px" mt={8} style={{ whiteSpace: 'nowrap' }} data-voucher-takes={fromVoucher}>
                <Text size="sm" fw={600} c="green.7" className="tnum">
                  {t('voucher.done', { sum: formatAed(fromVoucher) })}
                </Text>
                <Text size="sm" fw={600} className="tnum" c={toPay ? undefined : 'dimmed'} data-voucher-rest={toPay}>
                  {toPay ? `${t('voucher.rest')} ${formatAed(toPay)}` : t('voucher.left', { sum: formatAed(voucher!.leftFils - fromVoucher) })}
                </Text>
              </Group>
            )}
          </div>
        )}
        {/* v1.147 (№13 вариант 2 «Одна строка», №14 вариант 1 «Как в банке»): the entry's questions as rows of one kind. */}
        <div className="entry-lines">
          <DayPill value={date} onChange={setDate} label={t('common.date')} row />
          {!covered && (
            <div>
              <WayRow
                value={wayAsk && kind === 'out' && method === 'cash' ? undefined : method}
                onChange={(m) => (setWayAsk(false), setMethod(m))}
                kind={kind}
                credit={kind === 'out' && !debtOut}
                cheque={kind === 'in' && chequeOk}
                parts={kind === 'out' && !debtOut ? parts : undefined}
                onParts={kind === 'out' && !debtOut ? (p) => (setWayAsk(false), setParts(p)) : undefined}
                box={boxSays}
                open={wayOpen}
                onOpen={setWayOpen}
              />
              {((kind === 'out' && !debtOut && parts) || onCredit) && (
                <Stack gap="md" pb="md">
                  {parts && <SplitRows amountFils={toPay} ways={parts} typed={typed} onTyped={setTyped} />}
                  {/* v1.111 (№127): on credit — where it was bought and whom the garage owes, one under the other: two different ones at times. */}
                  {onCredit && (
                    <>
                      <ShopField value={shopId} name={shopId ? undefined : vendor.trim() || undefined} onChange={(id) => void pickShop(id)} missing={noShop} />
                      <OwedToField
                        value={owes}
                        onChange={(p) => {
                          setOwed(p);
                          setOwedByHand(!shop || pickKey(p) !== pickKey(shop));
                        }}
                        seller={shop}
                        missing={!owes}
                      />
                    </>
                  )}
                </Stack>
              )}
            </div>
          )}
          {kind === 'out' && <ReceiptRow file={receipt} onChange={setReceipt} />}
          {kind === 'out' && (
            <CategoryRow
              cats={cats ?? []}
              cat={cat}
              why={offered?.by}
              said={said}
              amountFils={amount}
              ai={aiOn() && other ? { on: byAi, ready: saysSomething(said) } : undefined}
              open={catOpen}
              onOpen={setCatOpen}
              onPick={(c) => {
                setExpenseCat(c?.id);
                setAiCat(!c);
                // A debt is given back by a way money moves, whole (v1.61): not on credit, not in parts.
                if (c?.code === DEBTS_CODE) {
                  setMethod((m) => (m === 'credit' ? 'cash' : m));
                  setParts(undefined);
                  setWayOpen(false);
                }
              }}
            />
          )}
        </div>
        {/* What it was for — right under the category it decides (v1.147: at the foot of the sheet, «ИИ сам» asked for it and it was not seen). */}
        {kind === 'out' && !debtOut && (
          <TextInput ref={whatRef} aria-label={t('ledger.what')} placeholder={t('ledger.what')} value={note} onChange={(e) => setNote(e.currentTarget.value)} error={tried && missing === 'catNote'} autoComplete="off" data-entry-what />
        )}
        {/* The job's own payment (Д1): no category — it is the job's money. */}
        {kind === 'in' && (
          <div hidden={!!job}>
            <Text size="sm" fw={500} mb={6}>
              {t('expense.category')}
            </Text>
            <IncomeChips
              value={incomeCat}
              onChange={(c) => {
                setIncomeCat(c);
                // «Оплата долга» picked by hand (Д1): the customer already picked goes with it — not to be found again.
                if (c !== 'debt' || debt.customerId) return;
                if (pays?.kind === 'debt') return payDebt(pays);
                if (link.customerId) setDebt({ customerId: link.customerId });
                // (what the job in the garage owes was offered for it, not for the debts picked now)
                if (pays) offer(undefined);
              }}
              debt
            />
          </div>
        )}
        {debtOut ? (
          <Stack gap="sm" data-debt-out>
            <OwedToField value={paidTo} onChange={(p) => (setOverVoucher(undefined), setPaidTo(p))} title={t('debtPay.to')} owing={owing} missing={!paidTo} />
            {known && (
              <Group gap="xs" wrap="wrap" mt={-4} data-debt-known={known.leftFils}>
                <Text size="sm" fw={600}>
                  {t('debtPay.owed', { sum: formatAed(known.leftFils) })}
                </Text>
                {amount ? (
                  <Text size="sm" fw={amount > known.leftFils ? 600 : undefined} c={amount > known.leftFils ? 'orange.7' : 'dimmed'} data-debt-after>
                    {amount < known.leftFils
                      ? t('debtPay.left', { sum: formatAed(known.leftFils - amount) })
                      : amount === known.leftFils
                        ? t('debtPay.closes')
                        : t('debtPay.over', { sum: formatAed(amount - known.leftFils) })}
                  </Text>
                ) : (
                  <Button size="compact-sm" variant="light" radius="xl" onClick={() => ((ownSum.current = true), setAmount(known.leftFils))} data-debt-all>
                    {t('payment.fullDue')}
                  </Button>
                )}
              </Group>
            )}
            {/* More than is owed (v1.127): it stays there as ours — a voucher; off — a debt nobody wrote down, an expense. */}
            {paidTo && overKnown > 0 && (
              <Group justify="space-between" wrap="nowrap" gap="sm" data-debt-voucher>
                <Text size="sm" fw={600} c={asVoucher ? 'green.7' : 'dimmed'}>
                  {t('voucher.over', { sum: formatAed(overKnown) })}
                </Text>
                <Switch checked={asVoucher} onChange={(e) => setOverVoucher(e.currentTarget.checked)} aria-label={t('voucher.title')} />
              </Group>
            )}
            <SignField key={signKey} ref={sign} name={paidTo?.name} onChange={setSigned} />
          </Stack>
        ) : debtIn ? (
          <div>
            <Group gap={6} mb={6}>
              <IconUser size={16} />
              <Text size="sm" fw={500}>
                {t('debt.who')}
              </Text>
            </Group>
            <DebtorField value={debt} onChange={(v) => (v.customerId !== debt.customerId && offer(undefined), setDebt(v))} amountFils={amount ?? 0} onAmount={offer} />
          </div>
        ) : (
          <div>
            <Group gap={6} mb={6}>
              <IconCar size={16} />
              <Text size="sm" fw={500}>
                {t('ledger.forWhat')}
              </Text>
            </Group>
            <LinkPicker value={link} onChange={(v) => ((v.orderId !== link.orderId || v.customerId !== link.customerId) && offer(undefined), setLink(v))} />
            {kind === 'in' && pays?.kind === 'job' && (
              <Group justify="space-between" wrap="nowrap" gap="sm" mt={10} data-entry-pays-job>
                <Text size="sm" fw={600} c={asJob ? 'green.7' : 'dimmed'}>
                  {t('ledger.paysJob', { n: pays.number, sum: formatAed(pays.dueFils) })}
                </Text>
                <Switch checked={asJob} onChange={(e) => payJob(pays, e.currentTarget.checked)} aria-label={t('ledger.paysJobSwitch')} />
              </Group>
            )}
          </div>
        )}
        {kind === 'out' && preset?.expense?.lines && <PaperLines lines={preset.expense.lines} />}
        {(kind === 'in' || debtOut) && <TextInput label={t('ledger.note')} value={note} onChange={(e) => setNote(e.currentTarget.value)} />}
        {kind === 'out' && !debtOut && (
          <UnstyledButton onClick={() => setMore((m) => !m)}>
            <Group gap={4} c="cobalt.6">
              <Text size="sm" fw={600} c="cobalt.6">
                {t('ledger.vendorVat')}
              </Text>
              <IconChevronDown size={16} style={{ transform: more ? 'rotate(180deg)' : undefined, transition: 'transform var(--dur-2) var(--ease-out)' }} />
            </Group>
          </UnstyledButton>
        )}
        <Fold open={more && kind === 'out' && !debtOut}>
          <Stack gap="sm">
            {kind === 'out' && (
              <>
                <TextInput label={t('expense.vendor')} value={vendor} onChange={(e) => (setShopId(undefined), setVendor(e.currentTarget.value))} />
                <MoneyInput
                  label={t('expense.vat')}
                  value={vat ?? (vatShown || undefined)}
                  onChange={setVat}
                  description={
                    amount ? (
                      <Text span size="xs" c="cobalt.6" style={{ cursor: 'pointer' }} onClick={() => setVat(vatOf(netFromGross(amount, 500), 500))}>
                        {t('expense.vatFromGross')}
                      </Text>
                    ) : undefined
                  }
                />
              </>
            )}
          </Stack>
        </Fold>
        {overLimit && (
          <TextInput
            label={t('expense.overLimitComment')}
            required
            value={over}
            onChange={(e) => setOver(e.currentTarget.value)}
            description={t('expense.limitUsage', { spent: formatAed(spent + (amount ?? 0)), limit: formatAed(cat!.monthlyLimitFils) })}
          />
        )}
        {/* At the bottom in reach while the form scrolls (v0.99, audit Ф13); lit always — a tap says what is missing. */}
        <div className="sheet-footer" style={{ '--sheet-bg': 'var(--mantine-color-body)' } as React.CSSProperties}>
          {((tried && missing && missing !== 'amount') || (noShop && shopAsked)) && (
            <Text size="sm" c="orange" fw={600} ta="center" mb={8} data-entry-missing={missing ?? 'shop'}>
              {t(`ledger.missing.${missing ?? 'shop'}`)}
            </Text>
          )}
          <Button
            size="lg"
            fullWidth
            // The ink, as every main button (docs/design/DESIGN.md): red is for what destroys; orange still warns past the debt.
            color={overDebt && overOk ? 'orange' : undefined}
            leftSection={kind === 'in' ? <IconArrowDownLeft size={20} /> : <IconArrowUpRight size={20} />}
            loading={busy}
            onClick={() => void save()}
            data-entry-save
          >
            {job ? t('ledger.saveJob', { n: job.number }) : debtOut ? t('debtPay.save') : t(kind === 'in' ? 'ledger.saveIn' : 'ledger.saveOut')}
            {amount ? ' · ' + formatAed(amount) : ''}
          </Button>
        </div>
      </Stack>
    </Modal>
  );
}
