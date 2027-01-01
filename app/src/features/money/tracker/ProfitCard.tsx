import { Skeleton } from '@mantine/core';
import { IconAlertTriangle, IconChevronDown, IconChevronRight, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { monthLong } from '../../../domain/dates';
import { slotsOf, unsureOf, wholeOf } from '../../../domain/profitDays';
import type { ProfitStep, Report } from '../../../domain/reports';
import { loadReportCars } from '../../../services/report';
import { useCalmQuery } from '../../../ui/calmQuery';
import { Money } from '../../../ui/components';
import { Fold } from '../../../ui/Fold';
import { useLang } from '../../../ui/hooks';
import { ProfitBars } from './charts';
import { jobSays } from './Invoices';
import type { PeriodKind } from './PeriodPicker';
import { plain } from './sheets';
import './tracker.css';

/*
 * The net profit (v1.115, №134; v1.116 — 24/12: «…из них вот это расход, остаётся чистая прибыль из инвойсов, вот такая чистая прибыль от
 * других вещей, вот такая общая чистая прибыль, и общий расход за этот день такой, и показатель этого дня»; v1.117 — «неоплаченных не
 * отображать, не считать»: money that came in only). v1.162 (the owner, 01/01: №36 вариант 1 «Сначала дни»): on top — the figure and its days
 * in one card; a day touched — its figure there, its cars under it, the month stays; right under — the general expenses and what the day, the
 * week, the month came to, so one sum is seen becoming the other; what the profit is made of — folded.
 * Every figure that opens has its own list on the tracker's tabs, the same sum (v1.118, №138). The figures — domain/reports.ts. On the screen
 * only: the files for the garage's owner say where the money went, not what was earned (the rule of v1.90).
 */

export interface ProfitLinks {
  onInvoices: () => void;
  onOther: () => void;
  onGeneral: () => void;
  onCars: () => void;
  onOld: () => void;
  onPrepaid: () => void;
  /** What makes the profit unsure: invoices with parts of no purchase price, parts receipts put on no car. */
  onNoCost: () => void;
  onLoose: () => void;
  onJob: (orderId: string) => void;
}

type Row = { key: string; label: string; sub?: string; warn?: string; fils: number; signed?: boolean; tone?: 'good' | 'bad'; strong?: boolean; go?: () => void };

function Line({ x }: { x: Row }) {
  const inside: ReactNode = (
    <>
      <span className="fin-profit-label">
        {x.label}
        {x.sub ? <span className="fin-profit-sub tnum">{x.sub}</span> : null}
        {x.warn ? (
          <span className="fin-profit-sub" data-tone="warn">
            {x.warn}
          </span>
        ) : null}
      </span>
      <span className="fin-profit-fils tnum" data-tone={x.tone}>
        <Money fils={x.fils} bare signed={x.signed} fw={x.strong ? 700 : 600} />
      </span>
      {x.go ? <IconChevronRight size={18} className="fin-profit-go" aria-hidden /> : <span aria-hidden />}
    </>
  );
  const p = { 'data-strong': x.strong || undefined, 'data-fin-profit-row': x.key, 'data-fils': x.fils };
  return x.go ? (
    <button type="button" {...p} className="fin-profit-row tap" onClick={x.go}>
      {inside}
    </button>
  ) : (
    <div {...p} className="fin-profit-row">
      {inside}
    </div>
  );
}

/** A row that leads somewhere or unfolds: its words, a count, its arrow. */
export function GoRow({ label, count, icon, warn, open, onClick, ...data }: { label: ReactNode; count?: number; icon?: ReactNode; warn?: boolean; /** It unfolds (shut — false). */ open?: boolean; onClick: () => void } & Record<`data-${string}`, unknown>) {
  return (
    <button type="button" className="fin-go-row tap" data-tone={warn ? 'warn' : undefined} data-open={open || undefined} aria-expanded={open} onClick={onClick} {...data}>
      {icon}
      <span className="fin-go-label">{label}</span>
      {count ? <span className="fin-go-count tnum">{count}</span> : null}
      {open === undefined ? <IconChevronRight size={18} className="fin-profit-go" aria-hidden /> : <IconChevronDown size={18} className="fin-profit-go" aria-hidden />}
    </button>
  );
}

const toneOf = (fils: number) => (fils < 0 ? 'bad' : fils > 0 ? 'good' : undefined);

/** The figure on top and its days: of the whole time, or of the day picked — or the one under the finger. */
export function ProfitTop({ r, kind, period, steps, by, picked, onPick }: { r?: Report; kind: PeriodKind; period: { from: string; to: string }; steps?: ProfitStep[]; by: 'day' | 'month'; picked?: string; onPick: (at: string | undefined) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { from, to } = period;
  const slots = useMemo(() => (steps ? slotsOf(steps, by, from, by === 'day' ? wholeOf(kind, { from, to }) : to) : []), [steps, by, kind, from, to]);
  // (Under the finger now: a day; `null` — the finger went off the bars: the whole time again.)
  const [over, setOver] = useState<string | null>();
  useEffect(() => setOver(undefined), [picked, from, to]);
  if (!r)
    return (
      <div className="fin-card fin-top" data-fin-profit-wait>
        <div className="fin-top-label">{t('fin.profit.title')}</div>
        <Skeleton height={38} width={200} radius="md" mt={4} />
        <Skeleton height={158} mt={14} radius="md" />
      </div>
    );
  const at = over === undefined ? picked : (over ?? undefined);
  const day = at ? slots.find((s) => s.at === at) : undefined;
  const fils = day ? day.net : r.net;
  const title = t('fin.profit.title');
  const word = day ? (by === 'day' ? `${day.at.slice(8)}/${day.at.slice(5, 7)}` : `${day.at.slice(5)}/${day.at.slice(0, 4)}`) : '';
  return (
    <div className="fin-card fin-top" data-fin-top data-fin-top-at={day?.at}>
      <div className="fin-top-head">
        <div className="fin-top-fig" style={{ '--chars': plain(fils).length } as CSSProperties}>
          <div className="fin-top-label">{day ? `${word} · ${title.toLowerCase()}` : title}</div>
          <div className="fin-profit-sum tnum" data-tone={toneOf(fils)} data-fin-top-sum={fils}>
            <Money fils={fils} bare fw={700} />
          </div>
        </div>
        {day ? (
          // (Its place is kept while a day is only being read: the sum does not jump as it is picked.)
          <button type="button" className="fin-top-back tap" style={picked ? undefined : { visibility: 'hidden' }} aria-label={t('fin.profit.whole')} onClick={() => onPick(undefined)} data-fin-top-back>
            <IconX size={18} stroke={2.2} aria-hidden />
            <span>{kind === 'month' ? monthLong(from.slice(0, 7), lang).replace(/ \d{4}$/, '') : t(`fin.period.${kind}`)}</span>
          </button>
        ) : null}
      </div>
      {slots.length > 1 ? <ProfitBars slots={slots} by={by} to={to} week={kind === 'week'} at={day?.at} picked={picked} onOver={setOver} onPick={onPick} /> : null}
    </div>
  );
}

/** What a day came from: its cars, the other money, the general expenses — and its result. */
export function DayRows({ r, links }: { r: Report; links: ProfitLinks }) {
  const { t } = useTranslation();
  const ids = r.jobs.map((j) => j.orderId);
  const cars = useCalmQuery(['orders', 'vehicles'], () => loadReportCars(ids), [ids.join()], 1000);
  const loose = r.loose.ids.length;
  const rows: Row[] = [
    ...r.jobs.map((j) => ({
      key: 'car',
      label: cars ? cars.get(j.orderId)?.title || j.number : '…',
      sub: [`${plain(j.received)} − ${plain(j.spent)}`, ...jobSays(j, t)].join(' · '),
      warn: j.noCost ? t('report.flag.noCost') : undefined,
      fils: j.profit,
      signed: true,
      go: () => links.onJob(j.orderId),
    })),
    ...(r.oldInvoicesPaid ? [{ key: 'old', label: t('fin.profit.old'), sub: t('fin.profit.oldWhy'), fils: r.oldInvoicesPaid, signed: true, go: links.onOld }] : []),
    ...(r.otherIncome ? [{ key: 'other', label: t('fin.profit.other'), fils: r.otherIncome, signed: true, go: links.onOther }] : []),
    ...(r.general || r.generalByCategory.length ? [{ key: 'general', label: t('fin.profit.general'), warn: loose ? t('fin.profit.loose', { count: loose }) : undefined, fils: -r.general, signed: true, go: r.generalByCategory.length ? links.onGeneral : undefined }] : []),
  ];
  return (
    <div className="fin-card fin-sumup" data-fin-day-rows data-fin-result={r.result}>
      {rows.map((x, i) => (
        <Line key={`${x.key}${i}`} x={x} />
      ))}
      <Line x={{ key: 'result', label: t('fin.profit.result.day'), fils: r.result, strong: true, tone: toneOf(r.result) }} />
    </div>
  );
}

/** How the profit becomes the result of the week, the month: less what the garage spent on itself. `onDays` — a month of a long time, by its days. */
export function SumUp({ r, kind, links, onDays }: { r: Report; kind: PeriodKind; links: ProfitLinks; onDays?: { label: string; go: () => void } }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="fin-card fin-sumup">
        <Line x={{ key: 'general', label: t('fin.profit.general'), fils: -r.general, signed: true, go: r.generalByCategory.length ? links.onGeneral : undefined }} />
        <Line x={{ key: 'result', label: t(`fin.profit.result.${kind}`), fils: r.result, strong: true, tone: toneOf(r.result) }} />
      </div>
      {onDays ? (
        <div className="fin-card fin-go">
          <GoRow label={onDays.label} onClick={onDays.go} data-fin-open-month />
        </div>
      ) : null}
    </>
  );
}

/** «Из чего прибыль» — folded; what makes it unsure — right under it, `children` — what waits for a word. */
export function ProfitWhy({ r, links, desk, children }: { r: Report; links: ProfitLinks; desk: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(desk);
  const [list, setList] = useState(false);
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
  const unsure = unsureOf(r);
  const checks = [
    ...(unsure.noCost ? [{ key: 'noCost', text: t('fin.profit.noCost', { count: unsure.noCost }), go: links.onNoCost }] : []),
    ...(unsure.loose ? [{ key: 'loose', text: t('fin.profit.loose', { count: unsure.loose }), go: links.onLoose }] : []),
  ];
  const sign = <IconAlertTriangle size={20} aria-hidden />;
  return (
    <div className="fin-card fin-go" data-fin-why>
      <GoRow label={t('fin.profit.why')} open={open} onClick={() => setOpen((x) => !x)} data-fin-why-open />
      <Fold open={open}>
        <div className="fin-why">
          {made.map((x) => (
            <Line key={x.key} x={x} />
          ))}
          {outside.length > 0 && (
            <div className="fin-profit-out" data-fin-profit-out>
              <div className="fin-profit-outhead">{t('fin.profit.outside')}</div>
              {outside.map((x) => (
                <Line key={x.key} x={x} />
              ))}
            </div>
          )}
        </div>
      </Fold>
      {/* One thing — said as it is; two — their number, then each. */}
      {checks.length === 1 && <GoRow label={checks[0].text} icon={sign} warn onClick={checks[0].go} data-fin-profit-check={checks[0].key} />}
      {checks.length > 1 && (
        <>
          <GoRow label={t('fin.profit.unsure', { count: unsure.total })} icon={sign} warn open={list} onClick={() => setList((x) => !x)} data-fin-unsure={unsure.total} />
          <Fold open={list}>
            <div className="fin-unsure">
              {checks.map((c) => (
                <GoRow key={c.key} label={c.text} onClick={c.go} data-fin-profit-check={c.key} />
              ))}
            </div>
          </Fold>
        </>
      )}
      {children}
    </div>
  );
}
