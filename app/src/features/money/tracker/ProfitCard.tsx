import { Skeleton } from '@mantine/core';
import { IconAlertTriangle, IconChevronRight } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Report } from '../../../domain/reports';
import type { PeriodKind } from './PeriodPicker';
import { plain, signedPlain } from './sheets';
import './tracker.css';

/*
 * The net profit (v1.115, №134; made over in v1.116 — 24/12: «…из них вот это расход, остаётся чистая прибыль из инвойсов, вот такая чистая прибыль
 * от других вещей, вот такая общая чистая прибыль, и общий расход за этот день такой, и показатель этого дня»; v1.117 — «неоплаченных не отображать, не
 * считать»: money that came in only). Read from top to bottom, one line a step: the net profit large; what it is made of — paid on invoices, what
 * these very cars cost;
 * then the garage's own expenses and what the day, the week, the month came to. What is not in it is said under it, small, with why.
 * One card on the Money Tracker and on «Отчёт»; the figures — domain/reports.ts. On the screen only: the files for the garage's owner say
 * where the money went, not what was earned (the rule of v1.90).
 */

export interface ProfitLinks {
  onReport?: () => void;
  onInvoices: () => void;
  onOther?: () => void;
  onGeneral: () => void;
  onCars: () => void;
  onOld: () => void;
  onPrepaid: () => void;
  /** What makes the profit unsure: invoices with parts of no purchase price, parts receipts put on no car. */
  onNoCost: () => void;
  onLoose: () => void;
}

type Row = { key: string; label: string; sub?: string; subTone?: 'warn'; fils: number; signed?: boolean; tone?: 'good' | 'bad'; strong?: boolean; go?: () => void };

function Line({ x }: { x: Row }) {
  const inside: ReactNode = (
    <>
      <span className="fin-profit-label">
        {x.label}
        {x.sub ? (
          <span className="fin-profit-sub" data-tone={x.subTone}>
            {x.sub}
          </span>
        ) : null}
      </span>
      <span className="fin-profit-fils tnum" data-tone={x.tone}>
        {x.signed ? signedPlain(x.fils) : plain(x.fils)}
      </span>
      {x.go ? <IconChevronRight size={16} className="fin-profit-go" aria-hidden /> : <span aria-hidden />}
    </>
  );
  const p = { className: 'fin-profit-row', 'data-strong': x.strong || undefined, 'data-fin-profit-row': x.key, 'data-fils': x.fils };
  return x.go ? (
    <button type="button" {...p} className="fin-profit-row tap" onClick={x.go}>
      {inside}
    </button>
  ) : (
    <div {...p}>{inside}</div>
  );
}

const toneOf = (fils: number) => (fils < 0 ? 'bad' : fils > 0 ? 'good' : undefined);

export function ProfitCard({ r, kind, links }: { r?: Report; kind: PeriodKind; links: ProfitLinks }) {
  const { t } = useTranslation();
  if (!r)
    return (
      <div className="fin-card fin-profit" data-fin-profit-wait>
        <div className="fin-card-title">{t('fin.profit.title')}</div>
        <Skeleton height={38} width={200} radius="md" />
        <Skeleton height={150} mt={10} radius="md" />
      </div>
    );
  // (Invoices that brought money: one closed «Без оплаты» is in the list for what it cost.)
  const paid = r.jobs.filter((j) => j.received > 0).length;
  const made: Row[] = [
    {
      key: 'invoices',
      label: paid ? `${t('fin.profit.invoices')}\u00a0·\u00a0${paid}` : t('fin.profit.invoices'),
      fils: r.received,
      go: r.jobs.length ? links.onInvoices : undefined,
    },
    ...(r.jobs.length ? [{ key: 'costs', label: t('fin.profit.costs'), fils: -r.jobCosts.total, signed: true, go: r.jobCosts.total ? links.onInvoices : undefined }] : []),
    // (Said on its own only when something else is added to it: alone it is the figure on top.)
    ...(r.jobs.length && (r.otherIncome || r.oldInvoicesPaid) ? [{ key: 'fromInvoices', label: t('fin.profit.fromInvoices'), fils: r.invoicesProfit, strong: true }] : []),
    ...(r.oldInvoicesPaid ? [{ key: 'old', label: t('fin.profit.old'), sub: t('fin.profit.oldWhy'), fils: r.oldInvoicesPaid, signed: true, go: links.onOld }] : []),
    ...(r.otherIncome ? [{ key: 'other', label: t('fin.profit.other'), fils: r.otherIncome, signed: true, go: links.onOther }] : []),
  ];
  const outside: Row[] = [
    ...(r.otherCars.gross ? [{ key: 'cars', label: t('fin.profit.cars'), sub: t('fin.profit.carsWhy'), fils: r.otherCars.gross, go: links.onCars }] : []),
    ...(r.prepaid.jobs.length ? [{ key: 'prepaid', label: t('fin.profit.prepaid'), sub: t('fin.profit.prepaidWhy'), fils: r.prepaid.gross, go: links.onPrepaid }] : []),
  ];
  const noCost = r.jobs.filter((j) => j.noCost).length;
  const loose = r.loose.ids.length;
  const checks = [
    ...(noCost ? [{ key: 'noCost', text: t('fin.profit.noCost', { count: noCost }), go: links.onNoCost }] : []),
    ...(loose ? [{ key: 'loose', text: t('fin.profit.loose', { count: loose }), go: links.onLoose }] : []),
  ];
  // What of the money went on the cars and what stayed — one look before the figures.
  const whole = r.jobCosts.total + Math.max(0, r.invoicesProfit);
  const share = (f: number) => `${(Math.max(0, f) / whole) * 100}%`;
  return (
    <div className="fin-card fin-profit" data-fin-profit={r.net} data-fin-result={r.result}>
      <div className="fin-profit-head">
        <span className="fin-card-title">{t('fin.profit.title')}</span>
        {links.onReport ? (
          <button type="button" className="fin-profit-more tap" onClick={links.onReport} data-fin-profit-report>
            {t('fin.profit.more')}
            <IconChevronRight size={16} aria-hidden />
          </button>
        ) : null}
      </div>
      <div className="fin-profit-sum tnum" data-tone={toneOf(r.net)}>
        {plain(r.net)} <small>AED</small>
      </div>
      {r.jobs.length > 0 && whole > 0 ? (
        <div className="fin-split" aria-hidden data-fin-split>
          <span data-part="costs" style={{ width: share(r.jobCosts.total) }} />
          <span data-part="profit" style={{ width: share(r.invoicesProfit) }} />
        </div>
      ) : null}
      <div className="fin-profit-rows">
        {made.map((x) => (
          <Line key={x.key} x={x} />
        ))}
      </div>
      <div className="fin-profit-rows fin-profit-result">
        <Line x={{ key: 'general', label: t('fin.profit.general'), fils: -r.general, signed: true, go: r.generalByCategory.length ? links.onGeneral : undefined }} />
        <Line x={{ key: 'result', label: t(`fin.profit.result.${kind}`), fils: r.result, strong: true, tone: toneOf(r.result) }} />
      </div>
      {outside.length > 0 && (
        <div className="fin-profit-rows fin-profit-out" data-fin-profit-out>
          <div className="fin-profit-outhead">{t('fin.profit.outside')}</div>
          {outside.map((x) => (
            <Line key={x.key} x={x} />
          ))}
        </div>
      )}
      {checks.map((c) => (
        <button key={c.key} type="button" className="fin-profit-check tap" onClick={c.go} data-fin-profit-check={c.key}>
          <IconAlertTriangle size={18} aria-hidden />
          <span>{c.text}</span>
          <IconChevronRight size={16} className="fin-profit-go" aria-hidden />
        </button>
      ))}
    </div>
  );
}
