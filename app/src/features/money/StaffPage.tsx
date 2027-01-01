import { ActionIcon, Box, Button, Group, Stack, Text, ThemeIcon } from '@mantine/core';
import { IconFileText, IconPencil, IconSignature } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { dayShort, formatDate, monthKey, monthLong, monthSince } from '../../domain/dates';
import { expenseEntry, salaryOf, type LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { needsSignature, positionName, roleFor, toPay, type PayRow, type Position, type StaffMonth } from '../../domain/payroll';
import type { Employee, Expense } from '../../domain/types';
import { openPdf, viewPdf } from '../../services/documents';
import { loadStaff, payslipPdf } from '../../services/payroll';
import { EmptyState, List, ListRow, MediaImage, Money, PageHeader, PageSkeleton, PersonAvatar, RowGroup, FormRow } from '../../ui/components';
import { MonthField } from '../../ui/DateFields';
import { Fold } from '../../ui/Fold';
import { DeskSplit } from '../../ui/desk';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { SimpleGrid } from '../../ui/SimpleGrid';
import { EmployeeSheet } from './Employee';
import { EntryDetails } from './LedgerTab';
import { wayLabel } from './MoneyEntry';
import { DeductionDetails, DeductionSheet, KIND_COLOR, KIND_ICON, SalaryPaySheet, salaryLabel, type MoneyKind } from './Salaries';

/*
 * An employee's page (v1.25, `/money/staff/:id?month=`): his month — the salary, what earlier months left (owed to him, or
 * paid ahead), bonuses, deductions, what was given, what is still to pay; an advance, the salary, a bonus or a deduction a
 * tap; what was given that month, each with his signature (cash not signed — orange, «Подписать» in its sheet); his
 * payslip (PDF); his months; what changed in his position and salary.
 */
export function StaffPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month')! : monthKey();
  const setMonth = (m: string) => setParams((p) => (p.set('month', m), p), { replace: true });
  const { run, busy } = useAction();
  const phone = usePhone();
  const data = useScreenLiveQuery(async () => {
    const view = await loadStaff(id, month);
    if (!view) return null;
    const ids = view.month.rows.map((r) => r.expenseId).filter((x): x is string => !!x);
    const exps = new Map((await db.expenses.bulkGet(ids)).filter((e): e is Expense => !!e).map((e) => [e.id, e]));
    return { ...view, exps };
  }, [id, month]);
  const [pay, setPay] = useState<MoneyKind | null>(null);
  const [holding, setHolding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [opened, setOpened] = useState<{ entry: LedgerEntry } | { row: PayRow } | null>(null);
  if (data === undefined) return <PageSkeleton />;
  if (!data)
    return (
      <>
        <PageHeader back title={t('salary.staff')} />
        <EmptyState title={t('salary.noStaff')} />
      </>
    );
  const e = data.employee;
  const m = data.month;
  const role = positionName(roleFor(e, month), data.positions, lang);
  const entryOf = (r: PayRow): LedgerEntry | undefined => {
    const x = r.expenseId ? data.exps.get(r.expenseId) : undefined;
    return x ? { ...expenseEntry(x), salary: salaryOf(r), cashAfter: 0, cardAfter: 0 } : undefined;
  };
  const open = (r: PayRow) => {
    if (r.kind === 'deduction') return setOpened({ row: r });
    const entry = entryOf(r);
    if (entry) setOpened({ entry });
  };
  // His payslip in the app's own viewer (made while it opens); where there is none — the device's way.
  const slip = () =>
    run(async () => {
      if (viewPdf(payslipPdf(e.id, month), `${t('salary.payslip')} · ${e.name}`)) return;
      await openPdf(await payslipPdf(e.id, month));
    });
  return (
    <>
      <PageHeader
        back
        title={e.name}
        eyebrow={[role || t('salary.noRole'), e.active ? '' : t('salary.gone')].filter(Boolean).join(' · ')}
        right={
          <ActionIcon size={44} radius="xl" variant="default" className="glass" aria-label={t('salary.edit')} onClick={() => setEditing(true)} data-staff-edit>
            <IconPencil size={20} />
          </ActionIcon>
        }
      />
      <Stack gap="lg" data-staff-page>
        <MonthField value={month} onChange={setMonth} />
        {/* On a PC (v1.25): the month and its buttons beside what was given — one look, no stretched buttons. */}
        <DeskSplit
          desk={!phone}
          side={
            <Stack gap="lg">
              <MonthCard m={m} />
              {!e.active && m.counted && toPay(m) > 0 && (
                // Let go with something owed (v1.161): it is given from here as from the list.
                <Button size="md" onClick={() => setPay('salary')} data-pay-salary>
                  {t('salary.kind.salary')}
                </Button>
              )}
              {e.active && (
                <SimpleGrid cols={2} spacing="xs" data-staff-actions>
                  <Button size="md" variant="default" onClick={() => setPay('advance')} data-pay-advance>
                    {t('salary.kind.advance')}
                  </Button>
                  <Button size="md" variant={toPay(m) > 0 ? 'filled' : 'default'} onClick={() => setPay('salary')} data-pay-salary>
                    {t('salary.kind.salary')}
                  </Button>
                  <Button size="md" variant="default" onClick={() => setPay('bonus')} data-pay-bonus>
                    {t('salary.kind.bonus')}
                  </Button>
                  <Button size="md" variant="default" color="red" onClick={() => setHolding(true)} data-pay-deduction>
                    {t('salary.kind.deduction')}
                  </Button>
                </SimpleGrid>
              )}
            </Stack>
          }
          main={
            <Stack gap="lg">
              {m.rows.length ? (
                <List>
                  {m.rows.map((r) => {
                    const I = KIND_ICON[r.kind];
                    const unsigned = needsSignature(r);
                    return (
                      <ListRow
                        key={r.id}
                        onClick={() => open(r)}
                        left={
                          <ThemeIcon variant="light" color={KIND_COLOR[r.kind]} size={38} radius="md">
                            <I size={19} />
                          </ThemeIcon>
                        }
                        title={t(`salary.kind.${r.kind}`)}
                        subtitle={
                          <Stack gap={2}>
                            <span>{[dayWord(t, r.day), r.kind === 'deduction' ? '' : wayLabel(t, r.method, 'out'), r.note ?? ''].filter(Boolean).join(' · ')}</span>
                            {unsigned && (
                              <Text span size="sm" c="orange.7" fw={600}>
                                <IconSignature size={14} style={{ verticalAlign: -2, marginRight: 4 }} />
                                {t('salary.unsigned')}
                              </Text>
                            )}
                          </Stack>
                        }
                        right={
                          <Group gap="xs" wrap="nowrap">
                            {r.signatureMediaId && (
                              <Box className="sig-thumb" aria-label={t('salary.signed')}>
                                <MediaImage id={r.signatureMediaId} thumb={false} h={28} w={56} radius="sm" />
                              </Box>
                            )}
                            <Money fils={r.kind === 'deduction' ? -r.amountFils : r.amountFils} size="sm" c={r.kind === 'deduction' ? 'red.7' : undefined} />
                          </Group>
                        }
                      />
                    );
                  })}
                </List>
              ) : (
                <Text c="dimmed" ta="center" size="sm" py="sm">
                  {t('salary.monthEmpty')}
                </Text>
              )}
              <Button variant="light" leftSection={<IconFileText size={18} />} loading={busy} onClick={() => void slip()} data-payslip>
                {t('salary.payslip')}
              </Button>
              {data.months.length > 1 && (
                <RowGroup title={t('salary.months')} mt={0}>
                  {data.months.map((x) => (
                    <FormRow key={x.month} label={monthLong(x.month, lang)} onClick={x.month === month ? undefined : () => setMonth(x.month)} chevron={x.month !== month}>
                      <MonthTail m={x} />
                    </FormRow>
                  ))}
                </RowGroup>
              )}
              <History e={e} positions={data.positions} />
              <Group gap="sm" wrap="nowrap" c="dimmed">
                <PersonAvatar name={e.name} size={28} muted={!e.active} />
                <Text size="sm" c="dimmed">
                  {[e.phone, `${t('salary.since')} ${monthSince(e.since ?? m.month, lang)}`].filter(Boolean).join(' · ')}
                </Text>
              </Group>
            </Stack>
          }
        />
      </Stack>
      <SheetFor value={pay} keyboard={(k) => k !== 'salary'}>{(k, o) => <SalaryPaySheet opened={o} employeeId={e.id} kind={k} month={month} onClose={() => setPay(null)} />}</SheetFor>
      <SheetFor value={holding && e.id} keyboard>{(eid, o) => <DeductionSheet opened={o} employeeId={eid} month={month} onClose={() => setHolding(false)} />}</SheetFor>
      <SheetFor value={editing && e}>{(emp, o) => <EmployeeSheet opened={o} employee={emp} onClose={() => setEditing(false)} />}</SheetFor>
      <SheetFor value={opened && 'entry' in opened ? opened.entry : null}>
        {(entry, o) => (
          <EntryDetails opened={o} entry={entry} label={entry.salary ? salaryLabel(t, lang, entry.salary, entry.date) : t('salary.kind.salary')} onClose={() => setOpened(null)} />
        )}
      </SheetFor>
      <SheetFor value={opened && 'row' in opened ? opened.row : null}>{(row, o) => <DeductionDetails opened={o} row={row} onClose={() => setOpened(null)} />}</SheetFor>
    </>
  );
}

const dayWord = (t: (k: string) => string, day: string) => {
  const d = dayShort(`${day}T08:00:00.000Z`);
  return d.word ? t(`common.${d.word}`) : d.text;
};

/** The month in figures: the salary, carried, bonuses, deductions, given — and what is still to pay. */
function MonthCard({ m }: { m: StaffMonth }) {
  const { t } = useTranslation();
  const left = toPay(m);
  return (
    <RowGroup mt={0}>
      <FormRow label={t('salary.salary')}>
        <Money fils={m.salaryFils} />
      </FormRow>
      {m.carryFils !== 0 && (
        <FormRow label={m.carryFils > 0 ? t('salary.carry') : t('salary.ahead')}>
          <Money fils={m.carryFils > 0 ? m.carryFils : -m.carryFils} c={m.carryFils > 0 ? 'orange.7' : 'violet.7'} />
        </FormRow>
      )}
      {m.bonusFils > 0 && (
        <FormRow label={t('salary.kind.bonus')}>
          <Money fils={m.bonusFils} />
        </FormRow>
      )}
      {m.deductionFils > 0 && (
        <FormRow label={t('salary.kind.deduction')}>
          <Money fils={-m.deductionFils} c="red.7" />
        </FormRow>
      )}
      <FormRow label={t('salary.paid')}>
        <Money fils={m.paidFils} roll />
      </FormRow>
      <FormRow label={<b>{m.leftFils < 0 ? t('salary.ahead') : t('salary.toPay')}</b>}>
        <Text span fz={20} fw={700} c={left > 0 ? 'orange.7' : m.leftFils < 0 ? 'violet.7' : 'green.7'} data-staff-left>
          <Money fils={m.leftFils < 0 ? -m.leftFils : left} roll />
        </Text>
      </FormRow>
    </RowGroup>
  );
}

function MonthTail({ m }: { m: StaffMonth }) {
  const { t } = useTranslation();
  const left = toPay(m);
  return (
    <Stack gap={0} align="flex-end">
      <Money fils={m.paidFils} size="sm" />
      <Text span size="xs" c={left > 0 ? 'orange.7' : 'dimmed'}>
        {left > 0 ? `${t('salary.toPay')} ${formatAed(left)}` : m.leftFils < 0 ? `${t('salary.ahead')} ${formatAed(-m.leftFils)}` : t('salary.allPaid')}
      </Text>
    </Stack>
  );
}

/** What changed in his position and salary, newest first (folded). */
function History({ e, positions }: { e: Employee; positions: Position[] }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const steps = [...(e.history ?? [])].sort((a, b) => b.from.localeCompare(a.from) || b.at.localeCompare(a.at));
  if (steps.length < 2) return null;
  return (
    <Box data-staff-history>
      <Button variant="subtle" color="gray" onClick={() => setOpen((o) => !o)} px={0}>
        {t('salary.history')} · {steps.length}
      </Button>
      <Fold open={open}>
        <RowGroup mt={4}>
          {steps.map((s) => (
            <FormRow key={`${s.from}${s.at}`} label={monthLong(s.from, lang)}>
              <Stack gap={0} align="flex-end">
                <Text span size="sm" fw={600}>
                  {positionName(s.role, positions, lang) || t('salary.noRole')}
                </Text>
                <Text span size="xs" c="dimmed">
                  {`${formatAed(s.salaryFils)} · ${formatDate(s.at)}`}
                </Text>
              </Stack>
            </FormRow>
          ))}
        </RowGroup>
      </Fold>
    </Box>
  );
}
