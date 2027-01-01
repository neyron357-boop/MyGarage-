import { VisuallyHidden } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { dubaiDate } from '../../domain/dates';
import { cashToday } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { loadLedger } from '../../services/ledger';
import { keptRead } from '../../services/tableCache';
import { useCalmQuery } from '../../ui/calmQuery';
import { Money } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';

/** What the book is made of (services/ledger.ts `loadLedgerWith`). */
const BOOK = ['settings', 'payments', 'incomes', 'expenses', 'cashMovements', 'cashClosings', 'orders', 'creditPayments', 'salaryPayments', 'lenders', 'suppliers'];

type Till = ReturnType<typeof cashToday>;
/** As it was last seen: «Деньги» opened again has its sum at once. */
let seen: (Till & { day: string }) | undefined;

/**
 * «Деньги» on a phone (v1.164, the owner: «Номер 38 вариант 1» — «Касса в заголовке»): the screen's name is the cash itself, under it by how
 * much it changed since the morning; a tap — «Касса». One head over all five tabs, so it does not jump as they turn; on «Касса» itself the sum
 * is in its card already — the name stands in its place, the change stays. Not changed today — the line is silent; below zero — red.
 */
export function MoneyTill({ here, onOpen }: { here: boolean; onOpen: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const day = dubaiDate();
  const till =
    useCalmQuery(
      BOOK,
      () =>
        keptRead(`till ${day}`, BOOK, async () => cashToday(await loadLedger(), day)).then((x) => {
          seen = { ...x, day };
          return x;
        }),
      [day],
      300,
    ) ?? (seen?.day === day ? seen : undefined);
  const since = till?.sinceFils ?? 0;
  const change = since !== 0 && (
    <span className="money-till-day">
      <span>{t('money.sinceMorning')}</span>
      <Money fils={since} signed bare c={since > 0 ? 'green.7' : undefined} />
    </span>
  );
  if (here)
    return (
      <span className="money-till" data-money-till="here">
        <span className="money-till-name">{t('nav.money')}</span>
        {change}
      </span>
    );
  return (
    <button
      type="button"
      className="money-till"
      data-money-till={till?.nowFils ?? ''}
      data-since={since}
      data-negative={(till && till.nowFils < 0) || undefined}
      aria-label={till ? `${t('glance.box')}: ${formatAed(till.nowFils, lang)}${since ? `, ${t('money.sinceMorning')} ${since > 0 ? '+' : ''}${formatAed(since, lang)}` : ''}` : t('nav.money')}
      onClick={() => (haptic('selection'), onOpen())}
    >
      <VisuallyHidden>{t('nav.money')}</VisuallyHidden>
      <span className="money-till-sum">{till ? <Money fils={till.nowFils} display bare roll /> : ' '}</span>
      {change}
    </button>
  );
}
