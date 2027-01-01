import { Box, Button, Group, Modal, Stack, Text, TextInput, ThemeIcon } from '@mantine/core';
import { IconCash, IconCheck, IconChevronDown, IconGift, IconMinus, IconPlus, IconSignature, IconTrash, IconWallet, type Icon } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { cashLeft } from '../../domain/cash';
import { dubaiDate, formatDate, formatDateTime, monthWord } from '../../domain/dates';
import type { LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { needsSignature, positionName, roleFor, sinceOf, splitPayroll, toPay, type PayRow, type PayrollRow } from '../../domain/payroll';
import type { Employee, ExpenseMethod, Lang, SalaryPayment } from '../../domain/types';
import { removeEntry } from '../../services/entries';
import { cashToGive, paySalary } from '../../services/money';
import { addDeduction, loadPayroll, loadStaff, removeDeduction, restoreDeduction, salaryOfExpense, signSalary } from '../../services/payroll';
import { EmptyState, List, ListRow, MediaImage, Money, MoneyInput, PageSkeleton, PersonAvatar, undoToast } from '../../ui/components';
import { DayPill, MonthField } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { DataTable, type Column } from '../../ui/DataTable';
import { Fold } from '../../ui/Fold';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { useKeepTyped } from '../../ui/keepTyped';
import { SheetFor } from '../../ui/lazy';
import { SignatureBox, type SignatureHandle } from '../../ui/SignatureBox';
import { EmployeeSheet, newEmployee } from './Employee';
import { PursePicker, wayLabel } from './MoneyEntry';

/*
 * «Деньги → Зарплаты» (v1.25, the owner: «доскональный качественный учёт зарплат, авансов… подпись сотрудника, чтобы он
 * поставил во время того, когда получит»): the month of the staff. v1.161 (№35 «Одна цифра»): one sum — what is left to give — and
 * whether the cash box has it; under it a row a person (what earlier months left included), a tap — the money, those settled folded.
 * On a PC — the same sum over a table. His page — `StaffPage`.
 * Money given — `SalaryPaySheet`: the sum, for which month, the day, the way, and his signature (cash is not given
 * without it — «Подпишет позже» records it unsigned, orange until he signs). Held back — `DeductionSheet`.
 */

export type MoneyKind = Exclude<SalaryPayment['kind'], 'deduction'>;
export const MONEY_KINDS: MoneyKind[] = ['advance', 'salary', 'bonus'];

export const KIND_ICON: Record<SalaryPayment['kind'], Icon> = {
  advance: IconCash,
  salary: IconWallet,
  bonus: IconGift,
  deduction: IconMinus,
};
export const KIND_COLOR: Record<SalaryPayment['kind'], string> = {
  advance: 'orange',
  salary: 'green',
  bonus: 'violet',
  deduction: 'red',
};

/** «ноябрь», «November» — and the year, when it is not this one (one rule with the rest of the app: `domain/dates.ts`). */
export { monthWord };

/** What a salary's line of the book is called: «Аванс», «Зарплата за ноябрь» — the month when it is not the day's. */
export function salaryLabel(t: TFunction, lang: Lang, s: NonNullable<LedgerEntry['salary']>, day: string): string {
  const kind = t(`salary.kind.${s.kind}`);
  return s.month === day.slice(0, 7) ? kind : `${kind} ${t('salary.forMonth', { month: monthWord(s.month, lang) })}`;
}

// ---------- the tab ----------

/** How many faces «Рассчитаны» shows folded. */
const FACES = 3;

export function SalariesTab() {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const phone = usePhone();
  // None picked — the one it opened on (`payMonth`): the last one while it is owed for. It stays as the last of it is given.
  const [picked, setPicked] = useState<string>();
  const first = useRef<string>();
  const data = useScreenLiveQuery(async () => {
    const [roll, cashFils] = await Promise.all([loadPayroll(picked ?? first.current), cashToGive()]);
    if (!picked) first.current ??= roll.month;
    return { ...roll, ...splitPayroll(roll.rows), cashFils };
  }, [picked]);
  const [pay, setPay] = useState<{ employeeId: string; kind: MoneyKind } | null>(null);
  const [sign, setSign] = useState<{ row: PayRow; name: string } | null>(null);
  const [adding, setAdding] = useState<Employee | null>(null);
  const [done, setDone] = useState<boolean>();
  if (!data) return <PageSkeleton />;
  const { waiting, settled } = data;
  const month = picked ?? data.month;
  const route = (id: string) => `/money/staff/${id}?month=${month}`;
  const open = (id: string) => navigate(route(id));
  const roleOf = (e: Employee) => positionName(roleFor(e, month), data.positions, lang);
  const addButton = (
    <Button variant="light" leftSection={<IconPlus size={18} />} w="fit-content" onClick={() => setAdding(newEmployee())} data-staff-add>
      {t('salary.add')}
    </Button>
  );
  // On a PC the staff as a table (v1.25): a column a figure, the buttons at the row's end — «Зарплата» where there is some to give.
  const cols: Column<PayrollRow>[] = [
    {
      key: 'who',
      label: t('salary.staff'),
      sort: (r) => r.employee.name,
      cell: (r) => (
        <span className="dt-who">
          <PersonAvatar name={r.employee.name} size={34} muted={!r.employee.active} />
          <span style={{ minWidth: 0 }}>
            <span className="dt-main dt-clip">{r.employee.name}</span>
            <span className="dt-sub dt-clip">{[roleOf(r.employee), r.employee.active ? '' : t('salary.gone')].filter(Boolean).join(' · ')}</span>
          </span>
        </span>
      ),
    },
    {
      key: 'salary',
      label: t('salary.salary'),
      align: 'right',
      width: 130,
      sort: (r) => r.month.salaryFils,
      cell: (r) => <Money fils={r.month.salaryFils} size="sm" />,
    },
    {
      key: 'paid',
      label: t('salary.paid'),
      align: 'right',
      width: 130,
      sort: (r) => r.month.paidFils,
      cell: (r) => <Money fils={r.month.paidFils} size="sm" />,
    },
    {
      key: 'left',
      label: t('salary.toPay'),
      align: 'right',
      width: 140,
      sort: (r) => r.leftFils || Math.min(0, r.month.leftFils),
      desc: true,
      cell: (r) =>
        r.leftFils > 0 ? (
          <Money fils={r.leftFils} size="sm" fw={700} c="orange.7" />
        ) : r.month.leftFils < 0 ? (
          <span className="dt-sub" style={{ whiteSpace: 'nowrap' }}>
            {t('salary.tookAhead')} <Money fils={-r.month.leftFils} bare c="violet.7" />
          </span>
        ) : (
          <IconCheck size={18} color="var(--mantine-color-green-6)" aria-label={t('salary.allPaid')} />
        ),
    },
    {
      key: 'sign',
      label: t('salary.unsigned'),
      align: 'right',
      width: 130,
      sort: (r) => r.unsignedFils,
      desc: true,
      cell: (r) => (r.unsigned ? <Money fils={r.unsignedFils} size="sm" c="orange.7" /> : ''),
    },
    {
      key: 'do',
      label: '',
      align: 'right',
      width: 210,
      cell: (r) => (
        <Group gap={8} wrap="nowrap" onClick={(ev) => ev.stopPropagation()}>
          {r.employee.active && (
            <Button size="compact-md" variant="default" radius="xl" onClick={() => setPay({ employeeId: r.employee.id, kind: 'advance' })} data-pay-advance>
              {t('salary.kind.advance')}
            </Button>
          )}
          {r.leftFils > 0 && (
            <Button size="compact-md" radius="xl" onClick={() => setPay({ employeeId: r.employee.id, kind: 'salary' })} data-pay-salary>
              {t('salary.kind.salary')}
            </Button>
          )}
        </Group>
      ),
    },
  ];
  // A tap — the money: what is left already in; nothing left and not signed — his signature; settled — his page (an advance is there).
  // The face opens his page whatever the row does.
  const personRow = (r: PayrollRow) => {
    const e = r.employee;
    const unsigned = r.month.rows.find(needsSignature);
    const ahead = r.month.counted && r.month.leftFils < 0 ? -r.month.leftFils : 0;
    const words = [
      e.active ? null : <span key="gone">{t('salary.gone')}</span>,
      ahead ? (
        <span key="ahead" data-ahead>
          {t('salary.tookAhead')} <Money fils={ahead} fw={400} bare />
        </span>
      ) : null,
      e.active && !r.month.salaryFils && !r.month.rows.length && !r.leftFils ? <span key="none">{t('salary.noSalary')}</span> : null,
      unsigned ? (
        <span key="sign" className="pay-unsigned" data-unsigned>
          {t('salary.didNotSign')} <Money fils={r.unsignedFils} fw={400} bare />
        </span>
      ) : null,
    ].filter(Boolean);
    return (
      <ListRow
        key={e.id}
        onClick={() => (r.leftFils > 0 ? setPay({ employeeId: e.id, kind: 'salary' }) : unsigned ? setSign({ row: unsigned, name: e.name }) : open(e.id))}
        left={
          <button type="button" className="pay-face" aria-label={`${t('salary.page')} · ${e.name}`} onClick={(ev) => (ev.stopPropagation(), open(e.id))} data-pay-face>
            <PersonAvatar name={e.name} size={44} muted={!e.active} />
          </button>
        }
        title={e.name}
        titleClamp={2}
        subtitle={words.length ? <span className="pay-words">{words}</span> : undefined}
        right={
          r.leftFils > 0 ? (
            <span className="pay-left" data-pay-left={r.leftFils}>
              <Money fils={r.leftFils} fw={650} bare />
            </span>
          ) : r.month.paidFils > 0 ? (
            <Money fils={r.month.paidFils} size="sm" fw={400} c="dimmed" bare />
          ) : undefined
        }
      />
    );
  };
  const doneOpen = done ?? !waiting.length;
  return (
    <Stack gap="lg" data-salaries={month}>
      <MonthField value={month} onChange={setPicked} />
      {!data.rows.length ? (
        <EmptyState title={t('salary.noStaff')} action={phone ? addButton : undefined} />
      ) : !waiting.length && !settled.length ? (
        <Text c="dimmed" ta="center" size="sm" py="sm">
          {t('salary.monthEmpty')}
        </Text>
      ) : (
        <ToGive leftFils={data.leftFils} cashFils={data.cashFils} given={data.paidFils > 0}>
          {!phone && (
            // All it is made of: accrued − given + what the months before left + taken ahead is the sum beside it.
            <div className="pay-sums" data-payroll-totals>
              {(
                [
                  ['due', data.dueFils],
                  ['paid', data.paidFils],
                  ['carry', data.rows.reduce((s, r) => s + r.month.carryFils, 0)],
                  ['ahead', data.rows.reduce((s, r) => s + Math.max(0, r.month.counted ? -r.month.leftFils : 0), 0)],
                ] as const
              ).map(([k, fils]) =>
                fils || k === 'due' || k === 'paid' ? (
                  <span key={k}>
                    {t(`salary.${k}`)} <Money fils={fils} bare />
                  </span>
                ) : null,
              )}
            </div>
          )}
        </ToGive>
      )}
      {!phone ? (
        waiting.length + settled.length > 0 && (
          <DataTable
            rows={data.rows.filter((r) => waiting.includes(r) || settled.includes(r))}
            columns={cols}
            rowKey={(r) => r.employee.id}
            onRow={(r) => open(r.employee.id)}
            rowRoute={(r) => route(r.employee.id)}
            sortId="salaries"
            label={t('money.salaries')}
          />
        )
      ) : (
        <>
          {waiting.length > 0 && <List animate>{waiting.map(personRow)}</List>}
          {settled.length > 0 && (
            <List className="pay-done">
              <ListRow
                onClick={() => (haptic('selection'), setDone(!doneOpen))}
                handlers={{ 'aria-expanded': doneOpen }}
                left={
                  <span className="pay-faces" aria-hidden>
                    {settled.slice(0, FACES).map((r) => (
                      <PersonAvatar key={r.employee.id} name={r.employee.name} size={36} muted={!r.employee.active} />
                    ))}
                  </span>
                }
                title={`${t('salary.settled')} · ${settled.length}`}
                right={<IconChevronDown size={20} stroke={2.2} className="chevron" aria-hidden />}
              />
              <Fold open={doneOpen} lazy>
                {settled.map(personRow)}
              </Fold>
            </List>
          )}
        </>
      )}
      {!phone && addButton}
      <SheetFor value={pay} keyboard={(p) => p.kind !== 'salary'}>
        {(p, o) => <SalaryPaySheet opened={o} employeeId={p.employeeId} kind={p.kind} month={month} onClose={() => setPay(null)} onPerson={phone ? () => (setPay(null), open(p.employeeId)) : undefined} />}
      </SheetFor>
      <SheetFor value={sign}>{(s, o) => <SignSheet opened={o} paymentId={s.row.id} name={s.name} row={s.row} onClose={() => setSign(null)} />}</SheetFor>
      <SheetFor value={adding}>
        {/* (one counted from a later month is not in this one: the list goes to his) */}
        {(e, o) => <EmployeeSheet opened={o} employee={e} onClose={() => setAdding(null)} onSaved={(x) => sinceOf(x) > month && setPicked(sinceOf(x))} />}
      </SheetFor>
    </Stack>
  );
}

/**
 * «Осталось раздать» (v1.161, №35 «Одна цифра»): one sum — that of the rows under it — and whether the cash box has it. The cash is not
 * known (`cashToGive`) — not a word of it; all given — said so, the cash is nothing to ask about.
 */
function ToGive({ leftFils, cashFils, given, children }: { leftFils: number; cashFils?: number; given: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  const short = cashFils === undefined ? 0 : cashLeft(cashFils, leftFils).shortFils;
  return (
    <div className="pay-day" data-pay-day={leftFils}>
      <div className="pay-day-label">{t('salary.leftAll')}</div>
      <div className="pay-day-sum">
        <Money fils={leftFils} display bare roll />
      </div>
      {leftFils > 0 && cashFils !== undefined ? (
        <div className="pay-day-cash" data-pay-cash={short ? 'short' : 'enough'}>
          <span>
            <IconCash size={20} stroke={1.9} aria-hidden />
            {t('salary.inCash')} <Money fils={cashFils} fw={400} bare />
          </span>
          <b>{short ? <>{t('salary.cashShort')} <Money fils={short} fw={650} bare /></> : t('salary.cashEnough')}</b>
        </div>
      ) : leftFils === 0 && given ? (
        <div className="pay-day-cash" data-pay-cash="given">
          <b>
            <IconCheck size={18} stroke={2.6} aria-hidden /> {t('salary.allGiven')}
          </b>
        </div>
      ) : null}
      {children}
    </div>
  );
}

// ---------- money given ----------

/**
 * An advance, the salary or a bonus for a month: the sum (the salary — all that is left, carried included), for which
 * month, the day, the way, what for (a bonus), and the signature of the one who gets it. Cash — not without it: the button
 * says «Нужна подпись»; «Подпишет позже» records it unsigned (orange on his page until he signs).
 */
export function SalaryPaySheet({
  opened,
  employeeId,
  kind: kind0,
  month: month0,
  onClose,
  onPerson,
}: {
  opened: boolean;
  employeeId: string;
  kind: MoneyKind;
  month: string;
  onClose: () => void;
  /** From the list of «Зарплаты» (v1.161): who he is, what he got and did not sign — and his page. */
  onPerson?: () => void;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction({ exclusive: true });
  const [kind, setKind] = useState<MoneyKind>(kind0);
  const [month, setMonth] = useState(month0);
  const [amount, setAmount] = useState<number>();
  const [typed, setTyped] = useState(false);
  const [date, setDate] = useState(() => dubaiDate());
  const [method, setMethod] = useState<ExpenseMethod>('cash');
  const [note, setNote] = useState('');
  const [empty, setEmpty] = useState(true);
  // «Нужна подпись» tapped: the pad shakes once (and again on the next tap).
  const [want, setWant] = useState(false);
  useEffect(() => {
    if (!want) return;
    const id = window.setTimeout(() => setWant(false), 600);
    return () => window.clearTimeout(id);
  }, [want]);
  const sig = useRef<SignatureHandle>(null);
  const view = useLiveQuery(() => loadStaff(employeeId, month), [employeeId, month]);
  // The salary: all that is left of the month by its end (carried included) — until a sum is typed.
  const left = view ? toPay(view.month) : 0;
  useEffect(() => {
    if (typed) return;
    setAmount(kind === 'salary' && left > 0 ? left : undefined);
  }, [kind, left, typed]);
  const keep = useKeepTyped(opened && (typed || !empty || !!note), onClose);
  const cash = method === 'cash';
  const signNeeded = cash && empty;
  const name = view?.employee.name ?? '';
  const give = (unsigned = false) => {
    if (!amount) return;
    if (signNeeded && !unsigned) {
      haptic('warning');
      setWant(false);
      requestAnimationFrame(() => setWant(true));
      return;
    }
    return run(async () => {
      const signature = !empty && sig.current ? sig.current.toBlob() : undefined;
      const id = await paySalary({ employeeId, month, kind, amountFils: amount, method: method === 'credit' ? 'cash' : method, date, note, signature });
      haptic('success');
      onClose();
      undoToast(t(`salary.given.${kind}`, { sum: formatAed(amount) }), t('common.undo'), () => void removeEntry({ source: 'expense', id }));
    });
  };
  const label = !amount ? t('ledger.missing.amount') : signNeeded ? t('salary.needSign') : `${t('salary.give', { sum: formatAed(amount) })} · ${wayLabel(t, method, 'out')}`;
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={name ? `${t(`salary.kind.${kind}`)} · ${name}` : t(`salary.kind.${kind}`)}>
      {keep.ask}
      <Stack gap="md" data-salary-sheet>
        {onPerson && view && (
          <List className="pay-who">
            <ListRow
              chevron
              onClick={onPerson}
              left={<PersonAvatar name={name} size={32} muted={!view.employee.active} />}
              title={
                <span className="pay-words">
                  <span>{`${t('salary.salary')} ${formatAed(view.month.salaryFils, lang, false)}`}</span>
                  <span>{`${t('salary.paid')} ${formatAed(view.month.paidFils, lang, false)}`}</span>
                </span>
              }
            />
            {view.month.rows.filter(needsSignature).map((p) => (
              <UnsignedRow key={p.id} row={p} name={name} />
            ))}
          </List>
        )}
        <div className="chip-row" role="radiogroup" aria-label={t('salary.kind.salary')}>
          {MONEY_KINDS.map((k) => (
            <button key={k} type="button" className="chip" role="radio" aria-checked={kind === k} data-active={kind === k} data-kind={k} onClick={() => setKind(k)}>
              {t(`salary.kind.${k}`)}
            </button>
          ))}
        </div>
        <MoneyInput label={t('common.amount')} value={amount} onChange={(v) => (setTyped(true), setAmount(v))} autoFocus={kind !== 'salary' || !left} big />
        {kind === 'salary' && left > 0 && amount !== left && (
          <Group justify="center" mt={-6}>
            <Button size="compact-md" variant="light" radius="xl" onClick={() => (setTyped(true), setAmount(left))}>
              <span>{t('salary.toPay')}</span>
              <span style={{ margin: '0 6px', opacity: 0.6 }}>·</span>
              <Money fils={left} />
            </Button>
          </Group>
        )}
        {/* (on one line, v1.161: the signature stands in view under them) */}
        <div className="pay-when">
          <MonthField value={month} onChange={setMonth} />
          <DayPill value={date} onChange={setDate} />
        </div>
        <PursePicker value={method} onChange={setMethod} kind="out" />
        {kind === 'bonus' && <TextInput label={t('salary.why')} value={note} onChange={(e) => setNote(e.currentTarget.value)} autoComplete="off" />}
        <div className={want ? 'sig-want' : undefined} data-salary-pad>
          <Text size="sm" fw={600} mb={6}>
            {name ? `${t('salary.sign')} · ${name}` : t('salary.sign')}
          </Text>
          <SignatureBox ref={sig} height={150} onChange={setEmpty} />
        </div>
      </Stack>
      <div className="sheet-footer">
        <Stack gap={6}>
          <Button
            size="lg"
            fullWidth
            loading={busy}
            color={signNeeded && amount ? 'orange' : undefined}
            leftSection={signNeeded && amount ? <IconSignature size={20} /> : undefined}
            onClick={() => void give()}
            data-salary-give
          >
            {label}
          </Button>
          {signNeeded && !!amount && (
            <Button variant="subtle" color="gray" onClick={() => void give(true)} data-salary-later>
              {t('salary.later')}
            </Button>
          )}
        </Stack>
      </div>
    </Modal>
  );
}

// ---------- held back ----------

/** Held back of a month's salary (a fine, a damage): the sum, what for, the month and the day — no money moves. */
export function DeductionSheet({ opened, employeeId, month: month0, onClose }: { opened: boolean; employeeId: string; month: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const [amount, setAmount] = useState<number>();
  const [note, setNote] = useState('');
  const [month, setMonth] = useState(month0);
  const [date, setDate] = useState(() => dubaiDate());
  const keep = useKeepTyped(opened && (!!amount || !!note), onClose);
  const save = () =>
    amount &&
    run(async () => {
      const p = await addDeduction({
        employeeId,
        month,
        amountFils: amount,
        note,
        date,
      });
      haptic('light');
      onClose();
      undoToast(t('salary.held', { sum: formatAed(amount) }), t('common.undo'), () => void removeDeduction(p.id));
    });
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={t('salary.kind.deduction')}>
      {keep.ask}
      <Stack gap="md" data-deduction-sheet>
        <MoneyInput label={t('common.amount')} value={amount} onChange={setAmount} autoFocus big />
        <TextInput label={t('salary.why')} value={note} onChange={(e) => setNote(e.currentTarget.value)} autoComplete="off" />
        <MonthField value={month} onChange={setMonth} />
        <Group gap="xs">
          <DayPill value={date} onChange={setDate} />
        </Group>
      </Stack>
      <div className="sheet-footer">
        <Button size="lg" fullWidth color="red" loading={busy} onClick={() => void save()} disabled={!amount} data-deduction-save>
          {amount ? t('salary.hold', { sum: formatAed(amount) }) : t('ledger.missing.amount')}
        </Button>
      </div>
    </Modal>
  );
}

/** A deduction opened: what it was, its day; «Удалить» with «Отменить». */
export function DeductionDetails({ opened, row, onClose }: { opened: boolean; row: PayRow; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const remove = () =>
    run(async () => {
      const p = await removeDeduction(row.id);
      onClose();
      haptic('light');
      undoToast(t('salary.heldGone'), t('common.undo'), () => void restoreDeduction(p));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('salary.kind.deduction')}>
      <Stack gap="md">
        <Group justify="space-between" wrap="nowrap">
          <Text fz={28} lh={1.1} c="red.7">
            <Money fils={-row.amountFils} display />
          </Text>
          <Text size="sm" c="dimmed">
            {formatDate(row.day)}
          </Text>
        </Group>
        {row.note && <Text>{row.note}</Text>}
        <Group justify="flex-end">
          <Button variant="subtle" color="red" loading={busy} leftSection={<IconTrash size={18} />} onClick={() => void remove()}>
            {t('common.delete')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

// ---------- his signature ----------

/** Money he got and did not sign for, in the sheet that gives him more (v1.161): a tap — his signature. */
function UnsignedRow({ row, name }: { row: PayRow; name: string }) {
  const { t } = useTranslation();
  const [signing, setSigning] = useState(false);
  return (
    <>
      <ListRow
        onClick={() => setSigning(true)}
        left={
          <ThemeIcon variant="light" color="orange" size={32} radius="xl">
            <IconSignature size={18} />
          </ThemeIcon>
        }
        title={
          <span className="pay-unsigned" data-sign-now>
            {t('salary.didNotSignCap')} <Money fils={row.amountFils} bare />
          </span>
        }
        right={
          <Text span fw={600} size="sm">
            {t('salary.signNow')}
          </Text>
        }
      />
      <SheetFor value={signing && row}>{(r, o) => <SignSheet opened={o} paymentId={r.id} name={name} row={r} onClose={() => setSigning(false)} />}</SheetFor>
    </>
  );
}

/** His signature given later, for money given unsigned (once: a signed one stays as signed). `row` — what he signs for, when the sheet under it does not say. */
export function SignSheet({ opened, paymentId, name, row, onClose }: { opened: boolean; paymentId: string; name: string; row?: PayRow; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const sig = useRef<SignatureHandle>(null);
  const [empty, setEmpty] = useState(true);
  const keep = useKeepTyped(opened && !empty, onClose);
  const save = () =>
    run(async () => {
      if (!sig.current || sig.current.isEmpty()) return;
      await signSalary(paymentId, sig.current.toBlob());
      haptic('success');
      onClose();
    }, 'common.saved');
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={name ? `${t('salary.sign')} · ${name}` : t('salary.sign')}>
      {keep.ask}
      <Stack gap="md" data-sign-sheet>
        {row && (
          <Group justify="space-between" align="baseline" wrap="nowrap">
            <Text fz={28} lh={1.1}>
              <Money fils={row.amountFils} display />
            </Text>
            <Text size="sm" c="dimmed" ta="right">
              {`${t(`salary.kind.${row.kind}`)} · ${formatDate(row.day)}`}
            </Text>
          </Group>
        )}
        <SignatureBox ref={sig} height={180} onChange={setEmpty} />
      </Stack>
      <div className="sheet-footer">
        <Button size="lg" fullWidth loading={busy} disabled={empty} onClick={() => void save()} data-sign-save>
          {empty ? t('salary.needSign') : t('common.save')}
        </Button>
      </div>
    </Modal>
  );
}

/** The signature under money given, or «Без подписи · Подписать» (cash) / nothing asked (a transfer). */
export function SignatureLine({ pay, name }: { pay: Pick<SalaryPayment, 'id' | 'kind' | 'method' | 'signatureMediaId' | 'signedAt'>; name: string }) {
  const { t } = useTranslation();
  const [signing, setSigning] = useState(false);
  if (pay.kind === 'deduction') return null;
  if (pay.signatureMediaId)
    return (
      <Box className="sig-shown" data-signed>
        <MediaImage id={pay.signatureMediaId} thumb={false} h={72} w={180} radius="sm" />
        <Text size="xs" c="dimmed" mt={2}>
          {pay.signedAt ? `${t('salary.signed')} · ${formatDateTime(pay.signedAt)}` : t('salary.signed')}
        </Text>
      </Box>
    );
  return (
    <>
      <Group justify="space-between" wrap="nowrap" className="surface-soft" p="sm" data-unsigned>
        <Text size="sm" c={needsSignature(pay) ? 'orange.7' : 'dimmed'} fw={600}>
          {t('salary.unsigned')}
        </Text>
        <Button variant="light" color={needsSignature(pay) ? 'orange' : 'gray'} leftSection={<IconSignature size={18} />} onClick={() => setSigning(true)} data-sign-now>
          {t('salary.signNow')}
        </Button>
      </Group>
      <SheetFor value={signing && pay.id}>{(id, o) => <SignSheet opened={o} paymentId={id} name={name} onClose={() => setSigning(false)} />}</SheetFor>
    </>
  );
}

/** In an operation's sheet (v1.25): money given to an employee — whose, which kind, for which month, his signature. */
export function SalaryEntryBlock({ expenseId }: { expenseId: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const s = useLiveQuery(() => salaryOfExpense(expenseId), [expenseId]);
  if (!s) return null;
  const name = s.employee?.name ?? '';
  const role = s.employee ? positionName(roleFor(s.employee, s.pay.month), s.positions, lang) : '';
  const I = KIND_ICON[s.pay.kind];
  return (
    <Stack gap="sm" data-salary-entry>
      <List>
        <ListRow
          chevron={!!s.employee}
          data-route={s.employee ? `/money/staff/${s.employee.id}?month=${s.pay.month}` : undefined}
          onClick={s.employee ? () => navigate(`/money/staff/${s.employee!.id}?month=${s.pay.month}`) : undefined}
          left={
            <ThemeIcon variant="light" color={KIND_COLOR[s.pay.kind]} size={38} radius="md">
              <I size={19} />
            </ThemeIcon>
          }
          title={`${t(`salary.kind.${s.pay.kind}`)} ${t('salary.forMonth', { month: monthWord(s.pay.month, lang) })}`}
          subtitle={[name, role].filter(Boolean).join(' · ')}
        />
      </List>
      <SignatureLine pay={s.pay} name={name} />
    </Stack>
  );
}
