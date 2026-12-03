import { Box, Button, Group, Modal, Progress, SimpleGrid, Stack, Text, TextInput, ThemeIcon } from '@mantine/core';
import { IconCash, IconCheck, IconGift, IconMinus, IconPlus, IconSignature, IconTrash, IconWallet, type Icon } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { dubaiDate, formatDate, formatDateTime, monthKey } from '../../domain/dates';
import type { LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { needsSignature, positionName, roleFor, toPay, type PayRow, type PayrollRow } from '../../domain/payroll';
import type { Employee, ExpenseMethod, Lang, SalaryPayment } from '../../domain/types';
import { removeEntry } from '../../services/entries';
import { paySalary } from '../../services/money';
import { addDeduction, loadPayroll, loadStaff, removeDeduction, restoreDeduction, salaryOfExpense, signSalary } from '../../services/payroll';
import { EmptyState, List, ListRow, MediaImage, Money, MoneyInput, PageSkeleton, PersonAvatar, undoToast } from '../../ui/components';
import { DayPill, MonthField } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { DataTable, type Column } from '../../ui/DataTable';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { useKeepTyped } from '../../ui/keepTyped';
import { SheetFor } from '../../ui/lazy';
import { SignatureBox, type SignatureHandle } from '../../ui/SignatureBox';
import { EmployeeSheet, newEmployee } from './Employee';
import { PursePicker, wayLabel } from './MoneyEntry';

/*
 * «Деньги → Зарплаты» (v1.25, the owner: «доскональный качественный учёт зарплат, авансов… подпись сотрудника, чтобы он
 * поставил во время того, когда получит»): the month of the staff — owed, given, to pay; each employee with what is left
 * of his month (what earlier months left included), an advance or the salary one tap away; his page — `StaffPage`.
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

/** «ноябрь», «November» — and the year, when it is not this one. */
export function monthWord(month: string, lang: Lang): string {
  const name = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${month}-15T12:00:00Z`));
  return month.slice(0, 4) === monthKey().slice(0, 4) ? name : `${name} ${month.slice(0, 4)}`;
}

/** What a salary's line of the book is called: «Аванс», «Зарплата за ноябрь» — the month when it is not the day's. */
export function salaryLabel(t: TFunction, lang: Lang, s: NonNullable<LedgerEntry['salary']>, day: string): string {
  const kind = t(`salary.kind.${s.kind}`);
  return s.month === day.slice(0, 7) ? kind : `${kind} ${t('salary.forMonth', { month: monthWord(s.month, lang) })}`;
}

// ---------- the tab ----------

export function SalariesTab() {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const [month, setMonth] = useState(monthKey());
  const data = useScreenLiveQuery(() => loadPayroll(month), [month]);
  const [pay, setPay] = useState<{
    employeeId: string;
    kind: MoneyKind;
  } | null>(null);
  const [adding, setAdding] = useState<Employee | null>(null);
  const phone = usePhone();
  if (!data) return <PageSkeleton />;
  const open = (id: string) => navigate(`/money/staff/${id}?month=${month}`);
  const roleOf = (e: Employee) => positionName(roleFor(e, month), data.positions, lang);
  const buttons = (e: Employee, left: number) =>
    e.active ? (
      <Group gap={8} wrap="nowrap" onClick={(ev) => ev.stopPropagation()}>
        <Button size="compact-md" variant="default" radius="xl" onClick={() => setPay({ employeeId: e.id, kind: 'advance' })} data-pay-advance>
          {t('salary.kind.advance')}
        </Button>
        <Button size="compact-md" radius="xl" variant={left > 0 ? 'filled' : 'default'} onClick={() => setPay({ employeeId: e.id, kind: 'salary' })} data-pay-salary>
          {t('salary.kind.salary')}
        </Button>
      </Group>
    ) : null;
  // On a PC the staff as a table (v1.25): a column a figure, the buttons at the row's end.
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
      sort: (r) => r.month.leftFils,
      desc: true,
      cell: (r) =>
        toPay(r.month) > 0 ? (
          <Money fils={toPay(r.month)} size="sm" fw={700} c="orange.7" />
        ) : r.month.leftFils < 0 ? (
          <Money fils={-r.month.leftFils} size="sm" c="violet.7" />
        ) : (
          <IconCheck size={18} color="var(--mantine-color-green-6)" aria-label={t('salary.allPaid')} />
        ),
    },
    {
      key: 'sign',
      label: t('salary.unsigned'),
      align: 'right',
      width: 120,
      sort: (r) => r.unsigned,
      desc: true,
      cell: (r) =>
        r.unsigned ? (
          <Text span size="sm" c="orange.7" fw={600}>
            {r.unsigned}
          </Text>
        ) : (
          ''
        ),
    },
    {
      key: 'do',
      label: '',
      align: 'right',
      width: 210,
      cell: (r) => buttons(r.employee, toPay(r.month)),
    },
  ];
  return (
    <Stack gap="lg" data-salaries>
      <MonthField value={month} onChange={setMonth} />
      {data.rows.length > 0 && (
        <SimpleGrid cols={3} spacing="xs" data-payroll-totals>
          <Kpi label={t('salary.due')} fils={data.dueFils} />
          <Kpi label={t('salary.paid')} fils={data.paidFils} />
          <Kpi label={t('salary.toPay')} fils={data.leftFils} c={data.leftFils > 0 ? 'orange.7' : 'green.7'} />
        </SimpleGrid>
      )}
      {data.rows.length && !phone ? (
        <DataTable
          rows={data.rows}
          columns={cols}
          rowKey={(r) => r.employee.id}
          onRow={(r) => open(r.employee.id)}
          rowRoute={(r) => `/money/staff/${r.employee.id}?month=${month}`}
          sortId="salaries"
          label={t('money.salaries')}
        />
      ) : data.rows.length ? (
        <List>
          {data.rows.map(({ employee: e, month: m, unsigned }) => {
            const left = toPay(m);
            const owed = m.carryFils + m.dueFils;
            const pct = owed > 0 ? Math.min(100, (m.paidFils / owed) * 100) : m.paidFils > 0 ? 100 : 0;
            const role = roleOf(e);
            return (
              <ListRow
                key={e.id}
                data-route={`/money/staff/${e.id}?month=${month}`}
                onClick={() => open(e.id)}
                left={<PersonAvatar name={e.name} muted={!e.active} />}
                title={e.name}
                subtitle={
                  <Stack gap={4}>
                    <span>
                      {[role, e.active ? '' : t('salary.gone'), m.salaryFils ? `${t('salary.salary')} ${formatAed(m.salaryFils, lang, false)}` : ''].filter(Boolean).join(' · ')}
                    </span>
                    {owed > 0 && <Progress value={pct} size="sm" radius="xl" color={left === 0 ? 'green' : 'cobalt'} maw={220} aria-hidden />}
                    {unsigned > 0 && (
                      <Text span size="sm" c="orange.7" fw={600} data-unsigned>
                        {t('salary.unsignedN', { count: unsigned })}
                      </Text>
                    )}
                  </Stack>
                }
                right={
                  <Stack gap={0} align="flex-end">
                    {left > 0 ? (
                      <Money fils={left} size="sm" fw={700} c="orange.7" />
                    ) : m.leftFils < 0 ? (
                      <Money fils={-m.leftFils} size="sm" c="violet.7" />
                    ) : (
                      <ThemeIcon size={26} radius="xl" color="green" variant="light" aria-label={t('salary.allPaid')}>
                        <IconCheck size={16} />
                      </ThemeIcon>
                    )}
                    <Text span size="xs" c="dimmed">
                      {left > 0 ? t('salary.toPay') : m.leftFils < 0 ? t('salary.ahead') : ''}
                    </Text>
                  </Stack>
                }
                below={e.active ? <Box mt={8}>{buttons(e, left)}</Box> : undefined}
              />
            );
          })}
        </List>
      ) : (
        <EmptyState title={t('salary.noStaff')} />
      )}
      <Button variant="light" leftSection={<IconPlus size={18} />} w="fit-content" onClick={() => setAdding(newEmployee())} data-staff-add>
        {t('salary.add')}
      </Button>
      <SheetFor value={pay} keyboard={(p) => p.kind !== 'salary'}>{(p, o) => <SalaryPaySheet opened={o} employeeId={p.employeeId} kind={p.kind} month={month} onClose={() => setPay(null)} />}</SheetFor>
      <SheetFor value={adding}>{(e, o) => <EmployeeSheet opened={o} employee={e} onClose={() => setAdding(null)} />}</SheetFor>
    </Stack>
  );
}

function Kpi({ label, fils, c }: { label: string; fils: number; c?: string }) {
  return (
    <div className="kpi">
      <span className="eyebrow">{label}</span>
      <Text span fz={17} fw={700} c={c} className="tnum">
        <Money fils={fils} bare roll />
      </Text>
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
}: {
  opened: boolean;
  employeeId: string;
  kind: MoneyKind;
  month: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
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
        <MonthField value={month} onChange={setMonth} />
        <Group gap="xs">
          <DayPill value={date} onChange={setDate} />
        </Group>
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

/** His signature given later, for money given unsigned (once: a signed one stays as signed). */
export function SignSheet({ opened, paymentId, name, onClose }: { opened: boolean; paymentId: string; name: string; onClose: () => void }) {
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
