import { Skeleton } from '@mantine/core';
import { IconChevronRight } from '@tabler/icons-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { Period } from '../../../domain/financeReport';
import { reportFor, type ReportRecords } from '../../../services/report';
import type { FinTone } from './charts';
import { plain, signedPlain } from './sheets';

/*
 * The net profit of the period (v1.115, the owner's note №134: «тут нигде не могу найти блока чистой прибыли с вычетом всех расходов»):
 * the figure large and under it what it is made of, a line each — the invoices given, less the parts and every expense. The same figure
 * as «Отчёт» says of the same days (services/report.ts), and a tap goes there. On the screen only: the files for the garage's owner say
 * where the money went, not what was earned (the rule of v1.90).
 */
export function ProfitCard({ records, period, onExpenses }: { records?: ReportRecords; period: Period; onExpenses: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const r = useMemo(() => (records ? reportFor(records, period.from, period.to) : undefined), [records, period.from, period.to]);
  if (!r)
    return (
      <div className="fin-card fin-profit" data-fin-profit-wait>
        <div className="fin-card-title">{t('fin.profit.title')}</div>
        <Skeleton height={34} width={180} radius="md" />
        <Skeleton height={132} mt={10} radius="md" />
      </div>
    );
  const rows: { key: string; label: string; fils: number; go?: () => void }[] = [
    { key: 'invoices', label: t('fin.profit.invoices'), fils: r.revenueGross },
    ...(r.oldInvoicesPaid ? [{ key: 'old', label: t('fin.profit.old'), fils: r.oldInvoicesPaid }] : []),
    ...(r.otherIncome ? [{ key: 'other', label: t('fin.profit.other'), fils: r.otherIncome }] : []),
    ...(r.writtenOffGross ? [{ key: 'waived', label: t('report.writtenOff'), fils: -r.writtenOffGross }] : []),
    ...(r.partsCostGross ? [{ key: 'parts', label: t('fin.profit.parts'), fils: -r.partsCostGross }] : []),
    { key: 'expenses', label: t('fin.profit.expenses'), fils: -r.expensesGross, go: onExpenses },
  ];
  // (By the sum's own sign: a month of credit notes alone is a minus.)
  const toneOf = (fils: number): FinTone | undefined => (fils > 0 ? 'in' : fils < 0 ? 'out' : undefined);
  const report = `/reports?from=${period.from}&to=${period.to}`;
  return (
    <div className="fin-card fin-profit" data-fin-profit={r.grossProfit}>
      <div className="fin-profit-head">
        <span className="fin-card-title">{t('fin.profit.title')}</span>
        <button type="button" className="fin-profit-more tap" onClick={() => navigate(report)} data-route={report} data-fin-profit-report>
          {t('fin.profit.more')}
          <IconChevronRight size={16} aria-hidden />
        </button>
      </div>
      <div className="fin-profit-sum tnum" data-tone={r.grossProfit < 0 ? 'bad' : r.grossProfit > 0 ? 'good' : undefined}>
        {plain(r.grossProfit)} <small>AED</small>
      </div>
      <div className="fin-profit-rows">
        {rows.map((x) => {
          const inside = (
            <>
              <span className="fin-profit-label">{x.label}</span>
              <span className="fin-profit-fils tnum" data-tone={toneOf(x.fils)}>
                {signedPlain(x.fils)}
              </span>
              {x.go ? <IconChevronRight size={16} className="fin-profit-go" aria-hidden /> : <span aria-hidden />}
            </>
          );
          return x.go ? (
            <button key={x.key} type="button" className="fin-profit-row tap" onClick={x.go} data-fin-profit-row={x.key}>
              {inside}
            </button>
          ) : (
            <div key={x.key} className="fin-profit-row" data-fin-profit-row={x.key}>
              {inside}
            </div>
          );
        })}
      </div>
      <div className="fin-profit-note">
        {t('fin.profit.vat')}
        {r.oldInvoicesPaid ? (
          <span data-fin-profit-without>
            {' · '}
            {t('fin.profit.withoutOld')} <span className="tnum fin-no">{plain(r.grossProfit - r.oldInvoicesPaid)}</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}
