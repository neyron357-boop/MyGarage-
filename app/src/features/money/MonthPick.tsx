import { Modal } from '@mantine/core';
import { IconCheck, IconChevronDown } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { monthKey, monthName } from '../../domain/dates';
import type { BookMonth } from '../../domain/ledger';
import { List, ListRow, Money } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';

/*
 * The book's month (v1.164, the owner: «Номер 38 вариант 1»): the first chip over the list instead of a row of arrows — a tap opens the months
 * that have operations, each with what came and went in it; one picked closes the sheet. What the black card said under its arrows — each way,
 * the cash at the month's start and end — is under the month that is open. On a PC the same lines stand under the month itself (LedgerTab.tsx).
 */

/** What came and went in a month by each way, and the cash box from its start to its end. */
export function MonthWays({ m }: { m: BookMonth }) {
  const { t } = useTranslation();
  // Money past the cash box (v0.27) — when the month has it.
  const ways = (['cash', 'card', 'outside'] as const).filter((p) => p !== 'outside' || m.totals.outside.inFils || m.totals.outside.outFils);
  return (
    <div className="month-ways">
      {ways.map((p) => (
        <div key={p} className="month-way" data-month-purse={p} data-in={m.totals[p].inFils} data-out={m.totals[p].outFils}>
          <span>{p === 'outside' ? t('ledger.outside') : t(`payment.method.${p}`)}</span>
          <Money fils={m.totals[p].inFils} signed bare c="green.7" />
          <Money fils={-m.totals[p].outFils} bare />
        </div>
      ))}
      <div className="month-way" data-month-box={`${m.startFils} ${m.endFils}`}>
        <span>{t('ledger.monthBox')}</span>
        <span className="month-box">
          <Money fils={m.startFils} bare fw={400} /> → <Money fils={m.endFils} bare />
        </span>
      </div>
    </div>
  );
}

const all = (m: BookMonth, side: 'inFils' | 'outFils') => m.totals.cash[side] + m.totals.card[side] + m.totals.outside[side];

export function MonthChip({ value, months, onChange }: { value: string; months: BookMonth[]; onChange: (month: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="chip" data-active={value !== monthKey()} aria-haspopup="dialog" aria-label={`${t('ledger.month')}: ${monthName(value, lang)}`} onClick={() => setOpen(true)} data-month-chip={value}>
        {monthName(value, lang)}
        <IconChevronDown size={16} stroke={2.2} className="chip-more" aria-hidden />
      </button>
      <LazySheet opened={open}>
        {(o) => (
          <Modal opened={o} onClose={() => setOpen(false)} title={t('ledger.month')} classNames={{ content: 'sheet-grouped' }}>
            <List>
              {months.map((m) => (
                <ListRow
                  key={m.month}
                  onClick={() => {
                    haptic('selection');
                    setOpen(false);
                    if (m.month !== value) onChange(m.month);
                  }}
                  title={
                    <span className="month-row-name" data-month-row={m.month} data-on={m.month === value || undefined}>
                      {monthName(m.month, lang)}
                      {m.month === value && <IconCheck size={18} stroke={2.4} aria-label={t('ledger.monthOpen')} />}
                    </span>
                  }
                  right={
                    <span className="month-sums">
                      <Money fils={all(m, 'inFils')} signed bare c="green.7" size="sm" />
                      <Money fils={-all(m, 'outFils')} bare size="sm" />
                    </span>
                  }
                  below={m.month === value ? <MonthWays m={m} /> : undefined}
                />
              ))}
            </List>
          </Modal>
        )}
      </LazySheet>
    </>
  );
}
