import { ActionIcon, Group } from '@mantine/core';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { dubaiDate, monthKey, shiftDay } from '../../../domain/dates';
import type { Period } from '../../../domain/financeReport';
import { dmy } from '../../../services/financeDocs';
import { DateField, DayPill, MonthField } from '../../../ui/DateFields';
import { ScrollTabs } from '../../../ui/components';
import { SimpleGrid } from '../../../ui/SimpleGrid';
import './tracker.css';

/*
 * The days a money screen is of — a day, a week, a month, any days — with the step to the one before and after it. One picker for the
 * Money Tracker and «Отчёт» (v1.116: the report had only today, the last 7 days and this month — no way to look at last month or
 * yesterday but by typing two dates). It lives in the address, so a figure tapped on one opens the other on the same days.
 */

export type PeriodKind = 'day' | 'week' | 'month' | 'custom';
const KINDS: PeriodKind[] = ['day', 'week', 'month', 'custom'];

const weekStart = (d: string) => shiftDay(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));
const monthEnd = (m: string) => {
  const [y, mm] = m.split('-').map(Number);
  return `${m}-${String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, '0')}`;
};

/** The days a period choice means — never past today. */
export function periodFor(kind: PeriodKind, q: { day: string; month: string; from?: string; to?: string }, today: string): Period {
  const upTo = (d: string) => (d < today ? d : today);
  switch (kind) {
    case 'day':
      return { from: upTo(q.day), to: upTo(q.day) };
    case 'week': {
      const from = weekStart(upTo(q.day));
      return { from, to: upTo(shiftDay(from, 6)) };
    }
    case 'month':
      return { from: `${q.month}-01` < today ? `${q.month}-01` : `${today.slice(0, 7)}-01`, to: upTo(monthEnd(q.month)) };
    default: {
      const from = q.from ?? `${today.slice(0, 7)}-01`;
      const to = upTo(q.to ?? today);
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

const dayParam = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const monthParam = (v: string | null) => (v && /^\d{4}-\d{2}$/.test(v) ? v : undefined);

export interface AskedPeriod {
  kind: PeriodKind;
  month: string;
  period: Period;
  today: string;
}

/** The period the address asks for (this month when it says none). */
export function askedPeriod(params: URLSearchParams): AskedPeriod {
  const today = dubaiDate();
  const kind = (KINDS as string[]).includes(params.get('p') ?? '') ? (params.get('p') as PeriodKind) : 'month';
  const month = monthParam(params.get('m')) ?? monthKey();
  return { kind, month, today, period: periodFor(kind, { day: dayParam(params.get('d')) ?? today, month, from: dayParam(params.get('from')), to: dayParam(params.get('to')) }, today) };
}

/** The same period in the address of another money screen. */
export function periodQuery({ kind, month, period }: Pick<AskedPeriod, 'kind' | 'month' | 'period'>): string {
  const q: Record<string, string> = kind === 'month' ? { p: kind, m: month } : kind === 'custom' ? { p: kind, from: period.from, to: period.to } : { p: kind, d: period.from };
  return new URLSearchParams(q).toString();
}

export function PeriodPicker({ asked, onSet }: { asked: AskedPeriod; onSet: (patch: Record<string, string | undefined>) => void }) {
  const { t } = useTranslation();
  const { kind, month, period, today } = asked;
  return (
    <div className="fin-period" data-fin-period>
      <ScrollTabs segmented mb="0" value={kind} onChange={(k) => onSet({ p: k })} items={KINDS.map((k) => ({ value: k, label: t(`fin.period.${k}`) }))} />
      <div className="fin-period-pick">
        {kind === 'day' && (
          <Stepper onPrev={() => onSet({ d: shiftDay(period.from, -1) })} onNext={period.to < today ? () => onSet({ d: shiftDay(period.from, 1) }) : undefined}>
            <DayPill value={period.from} onChange={(d) => onSet({ d })} max={today} />
          </Stepper>
        )}
        {kind === 'week' && (
          <Stepper onPrev={() => onSet({ d: shiftDay(period.from, -7) })} onNext={period.to < today ? () => onSet({ d: shiftDay(period.from, 7) }) : undefined}>
            <span className="fin-period-words tnum">
              {dmy(period.from)} – {dmy(period.to)}
            </span>
          </Stepper>
        )}
        {kind === 'month' && <MonthField value={month} onChange={(m) => onSet({ m })} />}
        {kind === 'custom' && (
          <SimpleGrid cols={2} spacing="sm" w="100%">
            <DateField label={t('fin.period.from')} value={period.from} onChange={(d) => onSet({ from: d, to: period.to })} maxDate={today} />
            <DateField label={t('fin.period.to')} value={period.to} onChange={(d) => onSet({ from: period.from, to: d })} maxDate={today} />
          </SimpleGrid>
        )}
      </div>
    </div>
  );
}

function Stepper({ onPrev, onNext, children }: { onPrev: () => void; onNext?: () => void; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <Group gap={6} wrap="nowrap" className="fin-stepper">
      <ActionIcon variant="default" radius="xl" size={40} aria-label={t('fin.ui.prev')} onClick={onPrev}>
        <IconChevronLeft size={18} />
      </ActionIcon>
      {children}
      <ActionIcon variant="default" radius="xl" size={40} aria-label={t('fin.ui.next')} onClick={onNext} disabled={!onNext}>
        <IconChevronRight size={18} />
      </ActionIcon>
    </Group>
  );
}
