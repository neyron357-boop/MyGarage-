import { ActionIcon } from '@mantine/core';
import { DatePickerInput, DateTimePicker, MonthPickerInput } from '@mantine/dates';
import { useMediaQuery } from '@mantine/hooks';
import { IconCalendar, IconCalendarEvent, IconCalendarTime, IconChevronDown, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { dayShort, dubaiDate, formatDate, monthKey, shiftDay } from '../domain/dates';

const pad = (n: number) => String(n).padStart(2, '0');
const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromDay = (s?: string) => {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

function useDropdown() {
  const mobile = useMediaQuery('(max-width: 48em)', true, { getInitialValueInEffect: false });
  return mobile ? ('modal' as const) : ('popover' as const);
}

/**
 * A day ahead as a pill (audit 27/11: the Mulkiya's expiry) — like `DayPill`, but the days to come are the point; none
 * yet — its placeholder. Saved at once.
 */
export function AheadPill({ value, onChange, label, placeholder, state }: { value?: string; onChange: (day: string) => void; label: string; placeholder: string; state?: 'past' | 'soon' | 'later' }) {
  const today = dubaiDate();
  return (
    <DatePickerInput
      aria-label={label}
      value={fromDay(value)}
      onChange={(d) => {
        if (d && toDay(d) !== value) onChange(toDay(d));
      }}
      valueFormatter={() => (value ? `${label} ${formatDate(value)}` : placeholder)}
      placeholder={placeholder}
      minDate={fromDay(shiftDay(today, -400)) ?? undefined}
      maxDate={fromDay(shiftDay(today, 3 * 366)) ?? undefined}
      dropdownType={useDropdown()}
      variant="unstyled"
      leftSection={<IconCalendar size={17} stroke={2} />}
      leftSectionPointerEvents="none"
      classNames={{ root: 'day-pill', input: 'day-pill-input', section: 'day-pill-icon' }}
      // (the capsule inline: the theme writes a field's 12-pt corners inline — v1.123)
      styles={{ input: { fontSize: 15, borderRadius: 999 } }}
      size="md"
      data-due={state}
    />
  );
}

/** Date and time; stores an ISO timestamp. */
export function DateTimeField({ label, value, onChange, description, disabled, placeholder }: { label: ReactNode; value?: string; onChange: (iso: string | undefined) => void; description?: ReactNode; disabled?: boolean; placeholder?: string }) {
  return (
    <DateTimePicker
      label={label}
      description={description}
      disabled={disabled}
      value={value ? new Date(value) : null}
      onChange={(d) => onChange(d ? d.toISOString() : undefined)}
      valueFormat="DD/MM/YYYY HH:mm"
      placeholder={placeholder}
      clearable
      dropdownType={useDropdown()}
      leftSection={<IconCalendarTime size={18} />}
      size="md"
      timeInputProps={{ 'aria-label': 'time' }}
      submitButtonProps={{ 'aria-label': 'ok' }}
    />
  );
}

/** Calendar date; stores YYYY-MM-DD. */
export function DateField({ label, value, onChange, description, required, maxDate }: { label: ReactNode; value?: string; onChange: (day: string) => void; description?: ReactNode; required?: boolean; /** No day after this one (YYYY-MM-DD). */ maxDate?: string }) {
  return (
    <DatePickerInput
      maxDate={maxDate ? fromDay(maxDate) ?? undefined : undefined}
      label={label}
      description={description}
      required={required}
      value={fromDay(value)}
      onChange={(d) => d && onChange(toDay(d))}
      valueFormat="DD/MM/YYYY"
      dropdownType={useDropdown()}
      leftSection={<IconCalendar size={18} />}
      size="md"
    />
  );
}

/** Today and yesterday by word; another day — none. */
export const dayWord = (t: TFunction, day: string): string | undefined => (day === dubaiDate() ? t('common.today') : day === shiftDay(dubaiDate(), -1) ? t('common.yesterday') : undefined);

/**
 * An operation's day as a pill (v0.23): a tap opens the calendar (on the phone — a sheet), the day picked is saved at
 * once. Today and yesterday by word; no day after today. `word` (v1.146) — in a line of words, not a capsule: «Сегодня ⌄» in the head of
 * «Отчёт дня»; a day of this year without the year. `row` (v1.147) — the same as a line of the new entry's sheet. `cover` (v1.163) — unseen,
 * over a line that says the day itself (an operation's row: its day and when it was written down): the line is the button.
 */
export function DayPill({ value, onChange, label, min, max, word: inLine, row, cover }: { value: string; onChange: (day: string) => void; label?: string; min?: string; max?: string; word?: boolean; row?: boolean; cover?: boolean }) {
  const { t } = useTranslation();
  const dropdownType = useDropdown();
  const today = dubaiDate();
  const word = dayWord(t, value) ?? (inLine ? dayShort(`${value}T08:00:00.000Z`).text : formatDate(value));
  return (
    <DatePickerInput
      aria-label={label ?? t('common.date')}
      value={fromDay(value)}
      onChange={(d) => {
        if (d && toDay(d) !== value) onChange(toDay(d));
      }}
      valueFormatter={() => word}
      maxDate={fromDay(max && max < today ? max : today) ?? undefined}
      minDate={min ? (fromDay(min) ?? undefined) : undefined}
      dropdownType={dropdownType}
      variant="unstyled"
      {...(inLine || cover ? {} : { leftSection: row ? <IconCalendarEvent size={20} stroke={2} /> : <IconCalendar size={17} stroke={2} />, leftSectionPointerEvents: 'none' as const })}
      {...(inLine || row ? { rightSection: inLine ? <IconChevronDown size={16} stroke={2.2} /> : <IconChevronRight size={18} stroke={2} />, rightSectionPointerEvents: 'none' as const } : {})}
      classNames={cover ? { root: 'entry-cover' } : row ? { root: 'entry-day', input: 'entry-day-input', section: 'entry-day-icon' } : { root: inLine ? 'day-pill day-pill-word' : 'day-pill', input: 'day-pill-input', section: 'day-pill-icon' }}
      // The size of a chip's words (a field's 17 pt on a touch screen is for typing; this is a button).
      styles={{ input: row ? { fontSize: 17 } : { fontSize: 15, borderRadius: 999 } }}
      size="md"
      data-day={value}
    />
  );
}

/**
 * Month; stores YYYY-MM. The month in the middle (a tap picks any), the one before and after one tap
 * away on each side — the way a banking app pages through its statements. No month after this one.
 */
export function MonthField({ value, onChange, label }: { value: string; onChange: (month: string) => void; label?: ReactNode }) {
  const { t } = useTranslation();
  const dropdownType = useDropdown();
  const step = (n: number) => {
    const [y, m] = value.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    onChange(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };
  const last = value >= monthKey();
  return (
    <div className="month-field">
      <ActionIcon variant="subtle" size={40} radius="xl" aria-label={t('common.prevMonth')} onClick={() => step(-1)}>
        <IconChevronLeft size={22} stroke={2.2} />
      </ActionIcon>
      <MonthPickerInput
        label={label}
        value={fromDay(`${value}-01`)}
        onChange={(d) => d && onChange(toDay(d).slice(0, 7))}
        valueFormat="MMMM YYYY"
        maxDate={new Date()}
        dropdownType={dropdownType}
        size="md"
        variant="unstyled"
        classNames={{ input: 'month-field-input' }}
      />
      <ActionIcon variant="subtle" size={40} radius="xl" aria-label={t('common.nextMonth')} onClick={() => step(1)} disabled={last}>
        <IconChevronRight size={22} stroke={2.2} />
      </ActionIcon>
    </div>
  );
}
