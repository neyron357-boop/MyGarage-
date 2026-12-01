import { Button, Modal, Stack, Switch, Text, TextInput } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { uid } from '../../db/db';
import { monthKey } from '../../domain/dates';
import { nameIn, renamed, roleFor, salaryFor, sinceOf, type Position } from '../../domain/payroll';
import type { Employee } from '../../domain/types';
import { addPosition, hidePosition, loadPositions, saveEmployee, savePosition, showPosition } from '../../services/payroll';
import { MoneyInput, undoToast } from '../../ui/components';
import { MonthField } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { useLongPress } from '../../ui/longPress';
import { useKeepTyped } from '../../ui/keepTyped';
import { SheetFor } from '../../ui/lazy';

/** Every position (the app's and the garage's own), live. */
export function usePositions(): Position[] {
  return useLiveQuery(() => loadPositions(), []) ?? [];
}

/** A new employee — working, a mechanic, counted from this month. */
export const newEmployee = (): Employee => ({
  id: uid(),
  name: '',
  role: 'mechanic',
  monthlySalaryFils: 0,
  active: true,
});

/**
 * An employee's card (v1.25): his name, his position (chips — a tap picks, a hold renames or takes it out, «＋» — a new
 * one), the salary, from which month a new position or salary holds (the months before keep theirs), phone, working or
 * let go, and the month the app counts him from. Opened from «Зарплаты», his page and Settings → Staff.
 */
export function EmployeeSheet({ opened, employee, onClose, onSaved }: { opened: boolean; employee: Employee; onClose: () => void; onSaved?: (e: Employee) => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [v, setV] = useState(employee);
  const [from, setFrom] = useState(monthKey());
  // Filled from him when it opens — not again while it is open (his page reads him anew when a position is added).
  useEffect(() => {
    if (!opened) return;
    setV(employee);
    setFrom(monthKey());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, employee.id]);
  const isNew = !employee.name;
  const thisMonth = monthKey();
  // A change of the position or the salary of someone there: from which month it holds.
  const stepped = !isNew && (v.role !== roleFor(employee, thisMonth) || v.monthlySalaryFils !== salaryFor(employee, thisMonth));
  const dirty = JSON.stringify(v) !== JSON.stringify(employee);
  const keep = useKeepTyped(opened && dirty, onClose);
  const save = () =>
    run(async () => {
      const saved = await saveEmployee(v, { from: stepped ? from : undefined });
      haptic('light');
      onSaved?.(saved);
      onClose();
    }, 'common.saved');
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={isNew ? t('settings.addEmployee') : t('settings.employee')}>
      {keep.ask}
      <Stack gap="md" data-employee-sheet>
        <TextInput
          label={t('customer.name')}
          value={v.name}
          onChange={(e) => {
            const name = e.currentTarget.value;
            setV((x) => ({ ...x, name }));
          }}
          data-autofocus={isNew || undefined}
          autoComplete="off"
        />
        <PositionChips value={v.role} onChange={(role) => setV((x) => ({ ...x, role }))} />
        <MoneyInput label={t('salary.salary')} value={v.monthlySalaryFils || undefined} onChange={(fils) => setV((x) => ({ ...x, monthlySalaryFils: fils ?? 0 }))} />
        {stepped && (
          <div data-salary-from>
            <Text size="sm" fw={500} mb={4}>
              {t('salary.from')}
            </Text>
            <MonthField value={from} onChange={setFrom} />
          </div>
        )}
        <TextInput
          label={t('customer.phone')}
          type="tel"
          inputMode="tel"
          value={v.phone ?? ''}
          onChange={(e) => {
            const phone = e.currentTarget.value;
            setV((x) => ({ ...x, phone }));
          }}
          autoComplete="off"
        />
        {!isNew && (
          <Switch
            label={t('salary.working')}
            checked={v.active}
            onChange={(e) => {
              const active = e.currentTarget.checked;
              setV((x) => ({ ...x, active }));
            }}
          />
        )}
        <div>
          <Text size="sm" fw={500} mb={4}>
            {t('salary.since')}
          </Text>
          <MonthField value={v.since ?? (isNew ? thisMonth : sinceOf(v))} onChange={(since) => setV((x) => ({ ...x, since }))} />
        </div>
      </Stack>
      <div className="sheet-footer">
        <Button size="lg" fullWidth loading={busy} disabled={!v.name.trim()} onClick={() => void save()} data-employee-save>
          {t('common.save')}
        </Button>
      </div>
    </Modal>
  );
}

/** The positions as chips: the ones offered (and his own, taken out since), «＋» a new one; a hold — its card. */
export function PositionChips({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const list = usePositions();
  const [edit, setEdit] = useState<Position | 'new' | null>(null);
  const shown = list.filter((p) => p.active || p.code === value);
  return (
    <div>
      <Text size="sm" fw={500} mb={6}>
        {t('salary.position')}
      </Text>
      <div className="chip-row wrap" aria-label={t('salary.position')} data-positions>
        {shown.map((p) => (
          <PositionChip key={p.code} label={nameIn(p, lang)} on={value === p.code} code={p.code} onTap={() => onChange(p.code)} onHold={() => setEdit(p)} />
        ))}
        <button type="button" className="chip" data-position-add aria-label={t('salary.newPosition')} onClick={() => setEdit('new')}>
          <IconPlus size={16} stroke={2.2} style={{ verticalAlign: -3 }} />
        </button>
      </div>
      <SheetFor value={edit}>{(e, o) => <PositionSheet opened={o} position={e === 'new' ? undefined : e} onClose={() => setEdit(null)} onAdded={onChange} />}</SheetFor>
    </div>
  );
}

function PositionChip({ label, on, code, onTap, onHold }: { label: string; on: boolean; code: string; onTap: () => void; onHold: () => void }) {
  const press = useLongPress(onHold);
  return (
    <button
      type="button"
      className="chip"
      data-active={on}
      data-position={code}
      {...press.handlers}
      onClick={() => !press.consumeClick() && onTap()}
      onContextMenu={(e) => (e.preventDefault(), onHold())}
    >
      {label}
    </button>
  );
}

/** A new position (picked at once), or one held: its name in this language, «works on cars», «Убрать» with «Отменить». */
function PositionSheet({ opened, position, onClose, onAdded }: { opened: boolean; position?: Position; onClose: () => void; onAdded: (code: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction();
  const was = position ? nameIn(position, lang) : '';
  const [name, setName] = useState(was);
  const [crew, setCrew] = useState(position?.crew ?? true);
  const save = () =>
    name.trim() &&
    run(async () => {
      if (!position) onAdded((await addPosition(name, crew)).code);
      else if (name.trim() !== was || crew !== position.crew)
        await savePosition(position.code, {
          ...renamed(position, name, lang),
          crew,
        });
      haptic('light');
      onClose();
    });
  const remove = () =>
    position &&
    run(async () => {
      await hidePosition(position.code);
      onClose();
      haptic('light');
      undoToast(t('salary.positionGone', { name: was }), t('common.undo'), () => void showPosition(position.code));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={position ? t('salary.position') : t('salary.newPosition')}>
      <Stack gap="md" data-position-sheet>
        <TextInput
          aria-label={t('settings.name')}
          placeholder={t('settings.name')}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
          data-autofocus={position ? undefined : true}
          autoComplete="off"
        />
        <Switch label={t('salary.crew')} checked={crew} onChange={(e) => setCrew(e.currentTarget.checked)} />
        <Button size="lg" loading={busy} disabled={!name.trim()} onClick={() => void save()}>
          {t('common.save')}
        </Button>
        {position && position.code !== 'other' && position.active && (
          <Button variant="subtle" color="red" onClick={() => void remove()}>
            {t('common.delete')}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}
