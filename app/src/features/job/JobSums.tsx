import { Text } from '@mantine/core';
import { IconEye } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Profit } from '../../domain/profit';
import { Money } from '../../ui/components';
import { haptic } from '../../ui/haptics';

export interface SumsTotal {
  label: string;
  /** None — it stands elsewhere already (the foot of the board's job): only the groups here. */
  fils?: number;
  note?: string;
  /** The job's parts («Основные работы», «Дополнительные») — each its own sum, then the total of them. */
  groups?: { id: string; name: string; fils: number }[];
}

/**
 * The job's money in one block (v1.126, the owner's note №145: «переделать этот блок и добавить ещё расход, сколько составляет расход,
 * по себестоимостям»): the total with its groups, «Расход» — what the job costs the garage by its purchase prices, work outside and
 * expenses (domain/profit.ts, with VAT) — and «Прибыль». A PC — three side by side; a phone — the total, the two under it. The cost and
 * the profit are the manager's: an eye and dots until tapped, both at once (a customer at the screen). No cost known — the total alone.
 */
export function JobSums({ total, profit, whenPaid, shown, onShow, actions }: { total?: SumsTotal; profit: Profit; whenPaid?: boolean; shown: boolean; onShow: () => void; /** v1.158 (№41): «Скидка» and «Прибыль владельцу», under the total they are about (a phone). */ actions?: ReactNode }) {
  const { t } = useTranslation();
  const groups = total?.groups?.length ? total.groups : undefined;
  const top = total && (total.fils !== undefined || groups) ? total : undefined;
  if (!top && !profit.known && !actions) return null;
  const parts = [
    { k: 'parts', fils: profit.parts },
    { k: 'shelf', fils: profit.shelf },
    { k: 'outside', fils: profit.outside },
    { k: 'other', fils: profit.expenses },
  ].filter((x) => x.fils > 0);
  const pct = profit.revenue > 0 ? Math.round((profit.profit / profit.revenue) * 100) : undefined;
  const hidden = (
    <span className="profit-hidden">
      <IconEye size={18} stroke={1.8} aria-hidden />
      <span aria-hidden>•••</span>
    </span>
  );
  return (
    <div className="job-sums-box"><div className="job-sums" data-job-sums data-solo={!(top && profit.known) || undefined}>
      {top && (
        <div className="job-sums-total">
          {groups?.map((g) => (
            <div key={g.id} className="job-sums-line" data-group-sum={g.id}>
              <span>{g.name}</span>
              <Money fils={g.fils} />
            </div>
          ))}
          {top.fils !== undefined && (
            <div className="job-sums-main" data-job-total>
              <span>
                <span className="job-sums-name">{top.label}</span>
                {top.note && <span className="job-sums-note tnum">{top.note}</span>}
              </span>
              <Text span fz={24} lh={1.1}>
                <Money fils={top.fils} display roll />
              </Text>
            </div>
          )}
        </div>
      )}
      {actions && <div className="job-sums-acts">{actions}</div>}
      {profit.known && (
        <button
          type="button"
          className="job-sums-earn"
          aria-pressed={shown}
          aria-label={`${t('job.spent')} · ${t('job.profit')}`}
          onClick={() => {
            haptic('selection');
            onShow();
          }}
          data-job-earn
        >
          <span className="job-sums-cell" data-job-spent={shown ? profit.spent : ''}>
            <span className="job-sums-label">{t('job.spent')}</span>
            <span className="job-sums-sum">{shown ? <Money fils={profit.spent} /> : hidden}</span>
            {/* What it is made of — one kind only is the sum itself, its name is enough. */}
            {shown &&
              parts.map((x) => (
                <span key={x.k} className="job-sums-line">
                  <span>{t(`job.spentOf.${x.k}`)}</span>
                  {parts.length > 1 && <Money fils={x.fils} bare />}
                </span>
              ))}
            {shown && profit.noCost > 0 && (
              <span className="job-sums-warn" data-no-cost={profit.noCost}>
                {t('job.spentNoCost', { n: profit.noCost })}
              </span>
            )}
          </span>
          <span className="job-sums-cell">
            <span className="job-sums-label">{t('job.profit')}</span>
            <span className="job-sums-sum">
              {shown ? (
                <span className="profit-amount" data-shown>
                  <Money fils={profit.profit} c={profit.profit < 0 ? 'red.7' : 'green.7'} />
                </span>
              ) : (
                hidden
              )}
            </span>
            {((shown && pct !== undefined) || whenPaid) && <span className="job-sums-note tnum">{[shown && pct !== undefined ? `${pct}\u00a0%` : '', whenPaid ? t('job.profitWhenPaid') : ''].filter(Boolean).join(' · ')}</span>}
          </span>
        </button>
      )}
    </div></div>
  );
}
