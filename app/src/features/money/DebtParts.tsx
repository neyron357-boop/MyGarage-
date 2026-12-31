import { ActionIcon, Button, Menu, Text } from '@mantine/core';
import { IconCash, IconDots, IconFileInvoice } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { formatDate } from '../../domain/dates';
import { keepNumbers, keepTogether, NBSP } from '../../domain/nbsp';
import type { Plate } from '../../domain/types';
import { ListRow, Money, PlateText } from '../../ui/components';

/*
 * What a debtor's card («Долги») and a month («По месяцам») share since v1.154 (the owner: «Номер 27 вариант 1», «Номер 28 вариант 1») —
 * the term in words, the sum with it, the buttons under it, a work in one short row: one look and one meaning of red in both places.
 */

/** «просрочен 46 дн.» red, «до 15/01», «без срока»: one piece (`.debt-term`), and where a line is too narrow for it (320) the days go under the
    word whole — «просрочен / 46 дн.», never «46 д / н.». */
export function TermWords({ due, lateDays, none = true }: { due?: string; lateDays: number; /** With no day agreed — said, or nothing. */ none?: boolean }) {
  const { t } = useTranslation();
  if (!lateDays && !due && !none) return null;
  return (
    <Text span inherit className="debt-term" c={lateDays ? 'red' : undefined} data-debt-term={lateDays ? 'late' : due ? 'due' : 'none'}>
      {keepNumbers(termWords(t, due, lateDays))}
    </Text>
  );
}
const termWords = (t: TFunction, due: string | undefined, lateDays: number): string => (lateDays ? t('debt.lateDays', { n: lateDays }) : due ? t('debt.until', { date: formatDate(due).slice(0, 5) }) : t('debt.noTerm'));
export const termText = (t: TFunction, due: string | undefined, lateDays: number): string => keepTogether(termWords(t, due, lateDays));

/** The parts of a quiet line, «·» between them: a part never breaks inside, a line never ends with «·». */
export function Dots({ parts }: { parts: ReactNode[] }) {
  const said = parts.filter((p) => p !== null && p !== undefined && p !== false && p !== '');
  return (
    <>
      {said.map((p, i) => (
        <span key={i}>
          {i > 0 && ` ·${NBSP}`}
          {typeof p === 'string' ? keepTogether(p) : p}
        </span>
      ))}
    </>
  );
}

/** «Оплата» — the one black button, «Выписка», the rare ones under «⋯». */
export function DebtActions({ onPay, onStatement, menu, busy }: { /** Nothing owed — no button. */ onPay?: () => void; onStatement: () => void; menu: ReactNode; busy?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="debt-acts" data-debt-acts>
      {onPay && (
        <Button leftSection={<IconCash size={20} stroke={1.9} />} onClick={onPay} data-debt-pay>
          {t('debt.takeShort')}
        </Button>
      )}
      <Button variant="light" color="gray" leftSection={<IconFileInvoice size={20} stroke={1.9} />} onClick={onStatement} data-debtor-statement>
        {t('debt.statement')}
      </Button>
      <Menu position="bottom-end" width={264} shadow="md" radius="lg">
        <Menu.Target>
          <ActionIcon variant="light" color="gray" radius="xl" className="debt-more" aria-label={t('nav.more')} loading={busy} data-debt-more>
            <IconDots size={21} stroke={1.9} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>{menu}</Menu.Dropdown>
      </Menu>
    </div>
  );
}

/**
 * A work in one short row: its day on the left (its invoice's — the debt's day), the car, under it the plate, the number and what is worth
 * saying of it; its sum. The day and the plate were cut on the iPhone (three lines in a box of two): nothing here is clamped by lines.
 */
export function WorkLine({ day, car, plate, notes, status, fils, dim, note, route, onClick, mark }: { day: string; car: string; plate?: Plate; notes: ReactNode[]; status?: ReactNode; fils: number; dim?: boolean; /** Under the sum: its term, another day of the work, paid, what is left of it. */ note?: ReactNode; route?: string; onClick?: () => void; mark?: string }) {
  const navigate = useNavigate();
  return (
    <ListRow
      chevron
      data-route={route}
      onClick={route ? () => navigate(route) : onClick}
      left={
        <span className="work-day tnum" data-work-on={day}>
          {day}
        </span>
      }
      title={
        <Text span inherit lineClamp={1}>
          {car}
        </Text>
      }
      subtitle={
        <span className="work-under" data-work={mark}>
          {plate && <PlateText plate={plate} size="xs" />}
          {notes.some(Boolean) && (
            <span>
              <Dots parts={notes} />
            </span>
          )}
          {status}
        </span>
      }
      right={
        <span className="work-sum">
          <Money fils={fils} bare c={dim ? 'dimmed' : undefined} />
          {note}
        </span>
      }
    />
  );
}

/** Under a work's sum: «работа 30/10» — it was done on another day than its invoice; in another month — orange (v1.56.5, kept in v1.154). */
export function WorkedOn({ day, invoiced }: { day: string; invoiced: string }) {
  const { t } = useTranslation();
  if (day === invoiced) return null;
  return (
    <Text span size="xs" className="tnum" c={day.slice(0, 7) !== invoiced.slice(0, 7) ? 'orange.7' : 'dimmed'} data-work-day>
      {keepTogether(t('debt.workOn', { date: formatDate(day).slice(0, 5) }))}
    </Text>
  );
}
