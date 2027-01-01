import type { TFunction } from 'i18next';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { formatDate } from '../../../domain/dates';
import type { JobResult, OtherCar, Report } from '../../../domain/reports';
import { loadReportCars, type ReportCar } from '../../../services/report';
import { useCalmQuery } from '../../../ui/calmQuery';
import { EmptyState, PageSkeleton } from '../../../ui/components';
import { usePhone } from '../../../ui/hooks';
import { useMoreRows } from '../../../ui/moreRows';
import { useScreen } from '../../../ui/stack';
import { CarThumb } from '../../job/CarCover';
import { useIncomeCategories, useIncomeLabel } from '../MoneyEntry';
import { plain, signedPlain } from './sheets';

/*
 * «Инвойсы» — what the money of the net profit came from (v1.118, the owner's note №138: «можешь убрать эту кнопку и модуль, все отчеты
 * уже есть в разделе деньги»; the lists of the page «Отчёт» are here, on the tracker's own tab): the invoices paid, one by one (v1.117: only
 * those) — a car, what was paid, what it cost, what is left — then what of the period is not in it and why: the cars spent on that are paid for
 * on another day or not yet, the prepayments; the payments of invoices from before the app and the other money in by source. Each list's sum
 * is the card's own figure. The general expenses, each expense for other cars — on «Расходы».
 */

export type Only = 'all' | 'noCost' | 'loss';
const ONLY: Record<Only, (j: JobResult) => boolean> = {
  all: () => true,
  noCost: (j) => j.noCost > 0,
  loss: (j) => j.profit < 0,
};
export const onlyOf = (v: string | null): Only => (v === 'noCost' || v === 'loss' ? v : 'all');

/** The list a figure of the card asks for. */
export type InvoiceList = 'prepaid' | 'other';
export const invoiceListOf = (v: string | null): InvoiceList | undefined => (v === 'prepaid' || v === 'other' ? v : undefined);

const dm = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;

function Thumb({ car }: { car?: ReportCar }) {
  return car ? <CarThumb vehicleId={car.vehicleId} visit={car.visit} w={52} h={40} /> : <span className="car-thumb" style={{ width: 52, height: 40 }} />;
}

/** What else is to know of an invoice's money: paid in part, closed without a payment, paid to the owner, a part off the garage's own shelf. */
export const jobSays = (j: JobResult, t: TFunction): string[] =>
  [j.part ? t('report.flag.part', { paid: plain(j.part.paid), of: plain(j.part.invoiced) }) : '', j.free ? t('report.flag.free') : '', j.toOwner ? t('report.flag.toOwner') : '', j.stock ? t('report.flag.stock', { sum: plain(j.stock) }) : ''].filter(Boolean);

/** One invoice paid: the car, «23/12 · INV-2026-319», what was paid less what the car cost — and what is left of it. */
const JobLine = memo(function JobLine({ j, car, onOpen }: { j: JobResult; car?: ReportCar; onOpen: (orderId: string) => void }) {
  const { t } = useTranslation();
  const says = jobSays(j, t);
  return (
    <button type="button" className="fin-job tap" onClick={() => onOpen(j.orderId)} data-route={`/orders/${j.orderId}`} data-fin-job={j.orderId} data-fils={j.profit}>
      <Thumb car={car} />
      <span className="fin-job-what">
        <span className="fin-job-line">
          <span className="fin-job-title">{car?.title || j.number}</span>
          <span className="fin-job-fils tnum" data-tone={j.profit < 0 ? 'bad' : j.profit > 0 ? 'good' : undefined}>
            {signedPlain(j.profit)}
          </span>
        </span>
        <span className="fin-job-line fin-job-sub tnum">
          <span>{`${dm(j.day)} · ${j.number}`}</span>
          <span>
            {plain(j.received)} − {plain(j.spent)}
          </span>
        </span>
        {says.length ? <span className="fin-job-sub">{says.join(' · ')}</span> : null}
        {j.noCost ? (
          <span className="fin-job-sub" data-tone="warn">
            {t('report.flag.noCost')}
          </span>
        ) : null}
      </span>
    </button>
  );
});

/** `few` — other lists stand under this one: the first eight, the rest by a tap. */
function Invoices({ jobs, cars, only, onOnly, onOpen, few }: { jobs: JobResult[]; cars?: Map<string, ReportCar>; only: Only; onOnly: (o: Only) => void; onOpen: (orderId: string) => void; few: boolean }) {
  const { t } = useTranslation();
  const chips = (['noCost', 'loss'] as const).map((k) => ({ k, n: jobs.filter(ONLY[k]).length })).filter((x) => x.n > 0);
  // (A chip whose last car was put right is gone — and the list is whole again.)
  const now: Only = only !== 'all' && !chips.some((x) => x.k === only) ? 'all' : only;
  const shown = now === 'all' ? jobs : jobs.filter(ONLY[now]);
  const [whole, setWhole] = useState(false);
  const FEW = 8;
  const { limit, more } = useMoreRows(shown.length, now, 24);
  const open = !few || whole || now !== 'all' || shown.length <= FEW + 2;
  // The title is what its sum is: what the invoices left; under it — how it comes out of the figures of the card.
  const add = (f: (j: JobResult) => number) => shown.reduce((s, j) => s + f(j), 0);
  const sum = add((j) => j.profit);
  return (
    <div className="fin-card fin-jobs" data-fin-invoices>
      <div className="fin-card-title fin-card-sum">
        {`${t('fin.profit.fromInvoices')}\u00a0·\u00a0${shown.length}`}
        <span className="tnum" data-tone={sum < 0 ? 'bad' : undefined} data-fin-invoices-sum={sum}>
          {plain(sum)}
        </span>
      </div>
      <div className="fin-job-sub fin-jobs-how tnum">
        {plain(add((j) => j.received))} − {plain(add((j) => j.spent))}
      </div>
      {chips.length > 0 && (
        <div className="chip-row fade-row" data-own-swipe>
          {[{ k: 'all' as Only, n: 0 }, ...chips].map(({ k, n }) => (
            <button key={k} type="button" className="chip" data-active={now === k} aria-pressed={now === k} onClick={() => onOnly(k)} data-fin-only={k}>
              {t(`report.only.${k}`)}
              {n ? ` · ${n}` : ''}
            </button>
          ))}
        </div>
      )}
      {(open ? shown.slice(0, limit) : shown.slice(0, FEW)).map((j) => (
        <JobLine key={j.orderId} j={j} car={cars?.get(j.orderId)} onOpen={onOpen} />
      ))}
      {open ? (
        more()
      ) : (
        <button type="button" className="fin-more tap" onClick={() => setWhole(true)} data-fin-whole>
          {t('report.whole', { n: shown.length })}
        </button>
      )}
    </div>
  );
}

/** A car of a list: its photo and name, the sum, why it is there. */
function CarLine({ id, car, fils, why, onOpen, to }: { id: string; car?: ReportCar; fils: number; why: string; onOpen: (to: string) => void; to: string }) {
  return (
    <button type="button" className="fin-job tap" onClick={() => onOpen(to)} data-route={to} data-fin-car={id}>
      <Thumb car={car} />
      <span className="fin-job-what">
        <span className="fin-job-line">
          <span className="fin-job-title">{car?.title || '—'}</span>
          <span className="fin-job-fils tnum">{plain(fils)}</span>
        </span>
        <span className="fin-job-sub">{why}</span>
      </span>
    </button>
  );
}

/** `at` — opened by a figure of the card: at that figure's own list (once: `onShown`). */
export function InvoicesTab({ r, only, onOnly, at, onShown, onOld }: { r?: Report; only: Only; onOnly: (o: Only) => void; at?: InvoiceList; onShown: () => void; onOld: () => void }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const navigate = useNavigate();
  const go = useCallback((to: string) => navigate(to), [navigate]);
  const openJob = useCallback((id: string) => navigate(`/orders/${id}`), [navigate]);
  const incomeLabel = useIncomeLabel(useIncomeCategories());
  const ids = useMemo(() => (r ? [...r.jobs, ...r.otherCars.jobs, ...r.prepaid.jobs].map((j) => j.orderId) : []), [r]);
  const cars = useCalmQuery(['orders', 'vehicles'], () => loadReportCars(ids), [ids.join()], 1000);
  const root = useRef<HTMLDivElement>(null);
  const screen = useScreen();
  const ready = !!r;
  useEffect(() => {
    if (!ready || !at) return;
    // (Once the screen has slid in.)
    const timer = window.setTimeout(() => {
      // (a car opened, «Назад» meanwhile: the address is another screen's)
      if (screen?.front() === false) return;
      const el = root.current?.querySelector(`[data-fin-${at}]`);
      // (In sight already — a computer's right column, a short list: nothing moves.)
      if (el && el.getBoundingClientRect().bottom > window.innerHeight - 100) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onShown();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [ready, at, onShown, screen]);
  if (!r) return <PageSkeleton />;
  const rest = r.prepaid.jobs.length > 0 || r.otherIncomeBy.length > 0 || r.otherCars.jobs.length > 0 || r.oldInvoicesPaid !== 0;
  // Why a car's costs are not in the profit of these days.
  const standing = (c: OtherCar) =>
    c.paidOn ? t('report.paidOn', { date: formatDate(c.paidOn) }) : c.free ? t('report.flag.free') : c.part ? t('report.flag.part', { paid: plain(c.part.paid), of: plain(c.part.invoiced) }) : t(c.invoiced ? 'report.notPaid' : 'report.noInvoice');
  if (!r.jobs.length && !rest) return <EmptyState title={t('report.none')} />;
  return (
    <div className={r.jobs.length > 0 && rest ? 'fin-cols fin-lists' : 'fin-lists'} data-fin-lists ref={root}>
      {r.jobs.length > 0 && (
        <div className="fin-col">
          <Invoices jobs={r.jobs} cars={cars} only={only} onOnly={onOnly} onOpen={openJob} few={phone && rest} />
        </div>
      )}
      {rest && (
        <div className="fin-col">
          {r.prepaid.jobs.length > 0 && (
            <div className="fin-card fin-jobs" data-fin-prepaid>
              <div className="fin-card-title fin-card-sum">
                {t('fin.profit.prepaid')}
                <span className="tnum">{plain(r.prepaid.gross)}</span>
              </div>
              {/* A car paid for with no invoice yet. */}
              {r.prepaid.jobs.map((c) => (
                <CarLine key={c.orderId} id={c.orderId} car={cars?.get(c.orderId)} fils={c.fils} why={c.countsOn ? t('report.invoiceOf', { date: formatDate(c.countsOn) }) : t('report.noInvoice')} onOpen={go} to={`/orders/${c.orderId}`} />
              ))}
            </div>
          )}
          {r.otherCars.jobs.length > 0 && (
            <div className="fin-card fin-jobs" data-fin-other-cars>
              <div className="fin-card-title fin-card-sum">
                {t('fin.profit.cars')}
                <span className="tnum">{plain(r.otherCars.gross)}</span>
              </div>
              {r.otherCars.jobs.map((c) => (
                <CarLine key={c.orderId} id={c.orderId} car={cars?.get(c.orderId)} fils={c.gross} why={standing(c)} onOpen={go} to={`/orders/${c.orderId}?tab=expenses`} />
              ))}
            </div>
          )}
          {r.oldInvoicesPaid !== 0 && (
            <button type="button" className="fin-card fin-old tap" onClick={onOld} data-fin-old>
              <span className="fin-card-title fin-card-sum">
                {t('fin.profit.old')}
                <span className="tnum">{plain(r.oldInvoicesPaid)}</span>
              </span>
              <span className="fin-profit-sub">{t('fin.profit.oldWhy')}</span>
            </button>
          )}
          {r.otherIncomeBy.length > 0 && (
            <div className="fin-card" data-fin-other>
              <div className="fin-card-title fin-card-sum">
                {t('fin.profit.other')}
                <span className="tnum">{plain(r.otherIncome)}</span>
              </div>
              <div className="fin-profit-rows" data-plain>
                {r.otherIncomeBy.map((x) => (
                  <div key={x.category} className="fin-profit-row">
                    <span className="fin-profit-label">{x.category === 'kept' ? t('report.kept') : incomeLabel(x.category)}</span>
                    <span className="fin-profit-fils tnum">{plain(x.gross)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
