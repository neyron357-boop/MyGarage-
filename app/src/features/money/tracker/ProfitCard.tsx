import { IconChevronDown, IconChevronRight, IconCircleCheck, IconX } from '@tabler/icons-react';
import { Children, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { FinOp } from '../../../domain/finance';
import { monthLong } from '../../../domain/dates';
import type { GroupSum, InGroup, MoneyStep, MonthMoney, OutGroup, ToReturn } from '../../../domain/monthMoney';
import { slotsOf, wholeOf } from '../../../domain/profitDays';
import type { Report } from '../../../domain/reports';
import type { OpView } from '../../../services/financeDocs';
import { loadReportCars } from '../../../services/report';
import { useCalmQuery } from '../../../ui/calmQuery';
import { Money } from '../../../ui/components';
import { Fold } from '../../../ui/Fold';
import { useLang } from '../../../ui/hooks';
import { ProfitBars } from './charts';
import type { PeriodKind } from './PeriodPicker';
import { plain, signedPlain } from './sheets';
import './tracker.css';

/*
 * The net profit (v1.167, the owner's №6 — «Сейчас все ще тяжело понять… ДЕЛАЙ 1 ВАРИАНТ»): one subtraction — what came less what went is
 * what is left. One green sum on top, «Пришло» and «Ушло» under it, each with its bar; «Ушло» touched — what it went on, every line its own
 * list with the same sum. Under them the days (v1.162, «Сначала дни»): a day touched — its figures on top, its money under it, the month stays.
 * Then — what is still to come back from cars not paid for yet, and how the cash and the account changed: the same sum from the other side.
 * The sums — domain/monthMoney.ts. A car's own profit stays on «Инвойсы». On the screen only: the files for the garage's owner say where the
 * money went, not what was earned (the rule of v1.90).
 */

export interface MoneyLinks {
  onIn: () => void;
  onOut: (group: OutGroup) => void;
  onCash: () => void;
  onJob: (orderId: string) => void;
  onOp: (key: string) => void;
}

interface Row {
  key: string;
  label: string;
  sub?: string;
  fils: number;
  signed?: boolean;
  tone?: 'good' | 'bad' | 'warn';
  go?: () => void;
}

function Line({ x }: { x: Row }) {
  const inside: ReactNode = (
    <>
      <span className="fin-profit-label">
        {x.label}
        {x.sub ? <span className="fin-profit-sub tnum">{x.sub}</span> : null}
      </span>
      <span className="fin-profit-fils tnum" data-tone={x.tone}>
        <Money fils={x.fils} bare signed={x.signed} fw={600} />
      </span>
      {x.go ? <IconChevronRight size={18} className="fin-profit-go" aria-hidden /> : <span aria-hidden />}
    </>
  );
  const p = { 'data-fin-profit-row': x.key, 'data-fils': x.fils };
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
export function GoRow({ label, sub, count, sum, icon, warn, open, onClick, ...data }: { label: ReactNode; sub?: ReactNode; count?: number; /** A sum at its end. */ sum?: number; icon?: ReactNode; warn?: boolean; /** It unfolds (shut — false). */ open?: boolean; onClick: () => void } & Record<`data-${string}`, unknown>) {
  return (
    <button type="button" className="fin-go-row tap" data-tone={warn ? 'warn' : undefined} data-open={open || undefined} aria-expanded={open} onClick={onClick} {...data}>
      {icon}
      <span className="fin-go-label">
        {label}
        {sub ? <span className="fin-profit-sub tnum">{sub}</span> : null}
      </span>
      {count ? <span className="fin-go-count tnum">{count}</span> : null}
      {sum !== undefined ? <span className="fin-go-sum tnum">{plain(sum)}</span> : null}
      {open === undefined ? <IconChevronRight size={18} className="fin-profit-go" aria-hidden /> : <IconChevronDown size={18} className="fin-profit-go" aria-hidden />}
    </button>
  );
}

// («Ушло» as it was left: a computer makes the screen anew on the way back from a list of it.)
let unfolded = false;

const toneOf = (fils: number) => (fils < 0 ? 'bad' : fils > 0 ? 'good' : undefined);

/** The lines «Ушло» is made of. `back` — paid for cars not paid for yet: said at their line. */
function useOutRows(links: MoneyLinks, catName: (id: string) => string) {
  const { t } = useTranslation();
  return (out: GroupSum<OutGroup>[], back?: ToReturn['by']): Row[] =>
    out.map((g) => {
      const sub: string[] = [];
      const left = back?.[g.key];
      if (left) sub.push(t('fin.profit.waiting', { sum: plain(left) }));
      if (g.creditFils) sub.push(t('fin.profit.onCredit', { sum: plain(g.creditFils) }));
      if (g.key === 'rest') {
        const by = new Map<string, number>();
        for (const o of g.ops) if (o.categoryId) by.set(o.categoryId, (by.get(o.categoryId) ?? 0) + o.amountFils);
        const named = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => catName(id));
        if (named.length) sub.unshift(named.join(', '));
      }
      return { key: g.key, label: t(`fin.money.${g.key}`), sub: sub.join('\n') || undefined, fils: g.fils ? -g.fils : 0, signed: true, go: g.ops.length ? () => links.onOut(g.key) : undefined };
    });
}

/** «Пришло» or «Ушло»: its words, its sum, its bar — as long as it is beside the other. */
function Flow({ of, fils, max, go, open }: { of: 'in' | 'out'; fils: number; max: number; go?: () => void; /** It unfolds. */ open?: boolean }) {
  const { t } = useTranslation();
  const inside = (
    <>
      <span className="fin-flow-line">
        <span className="fin-flow-label">
          {t(`fin.profit.${of}`)}
          {go ? open === undefined ? <IconChevronRight size={18} className="fin-profit-go" aria-hidden /> : <IconChevronDown size={18} className="fin-profit-go" aria-hidden /> : null}
        </span>
        <span className="fin-flow-fils tnum">
          <Money fils={of === 'out' ? -fils : fils} bare fw={600} />
        </span>
      </span>
      <span className="fin-flow-track" aria-hidden>
        {fils > 0 ? <i data-of={of} style={{ width: `${(fils / max) * 100}%` }} /> : null}
      </span>
    </>
  );
  const p = { className: go ? 'fin-flow-row tap' : 'fin-flow-row', 'data-fin-money': of, 'data-fils': fils, 'data-open': open || undefined };
  return go ? (
    <button type="button" {...p} aria-expanded={open} onClick={go}>
      {inside}
    </button>
  ) : (
    <div {...p}>{inside}</div>
  );
}

/** The figure on top, what came and what went, and the days: of the whole time, or of the day picked — or the one under the finger. */
export function ProfitTop({
  money,
  part,
  kind,
  period,
  steps,
  by,
  picked,
  onPick,
  links,
  catName,
  back,
  under,
}: {
  money: MonthMoney;
  /** …of the day (the month of a long time) picked. */
  part?: MonthMoney;
  kind: PeriodKind;
  period: { from: string; to: string };
  steps: MoneyStep[];
  by: 'day' | 'month';
  picked?: string;
  onPick: (at: string | undefined) => void;
  links: MoneyLinks;
  catName: (id: string) => string;
  /** Paid for cars not paid for yet («Ещё вернётся»), by what for. */
  back?: ToReturn['by'];
  /** Its money stands in rows right under the card: nothing to unfold here. */
  under: boolean;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const { from, to } = period;
  const slots = useMemo(() => (from === to ? [] : slotsOf(steps, by, from, by === 'day' ? wholeOf(kind, { from, to }) : to)), [steps, by, kind, from, to]);
  // (Under the finger now: a day; `null` — the finger went off the bars: the whole time again.)
  const [over, setOver] = useState<string | null>();
  useEffect(() => setOver(undefined), [picked, from, to]);
  const [open, setOpen] = useState(unfolded);
  const rowsOf = useOutRows(links, catName);
  const at = over === undefined ? picked : (over ?? undefined);
  const day = at ? slots.find((s) => s.at === at) : undefined;
  const now = day ? { in: day.in, out: day.out } : { in: money.inFils, out: money.outFils };
  const fils = now.in - now.out;
  const max = Math.max(now.in, now.out);
  const month = monthLong(from.slice(0, 7), lang).replace(/ \d{4}$/, '');
  const word = day ? (by === 'day' ? `${day.at.slice(8)}/${day.at.slice(5, 7)}` : `${day.at.slice(5)}/${day.at.slice(0, 4)}`) : kind === 'month' ? (lang === 'ru' ? month.toLowerCase() : month) : '';
  const shown = part ?? money;
  return (
    <div className="fin-card fin-top" data-fin-top data-fin-top-at={day?.at}>
      <div className="fin-top-head">
        <div className="fin-top-fig" style={{ '--chars': plain(fils).length } as CSSProperties}>
          <div className="fin-top-label">{[t('fin.profit.title'), word].filter(Boolean).join(' · ')}</div>
          <div className="fin-profit-sum tnum" data-tone={toneOf(fils)} data-fin-top-sum={fils}>
            <Money fils={fils} bare fw={700} />
          </div>
        </div>
        {day ? (
          // (Its place is kept while a day is only being read: the sum does not jump as it is picked.)
          <button type="button" className="fin-top-back tap" style={picked ? undefined : { visibility: 'hidden' }} aria-label={t('fin.profit.whole')} onClick={() => onPick(undefined)} data-fin-top-back>
            <IconX size={18} stroke={2.2} aria-hidden />
            <span>{kind === 'month' ? month : t(`fin.period.${kind}`)}</span>
          </button>
        ) : null}
      </div>
      <div className="fin-flows">
        <Flow of="in" fils={now.in} max={max} go={!under && shown.in.length ? links.onIn : undefined} />
        <Flow of="out" fils={now.out} max={max} go={!under && shown.out.length ? () => setOpen((unfolded = !open)) : undefined} open={!under && shown.out.length ? open : undefined} />
        <Fold open={open && !under}>
          {/* (Another day under the finger: these are not its lines.) */}
          <div className="fin-flow-of" data-aside={(day && day.at !== picked) || undefined} data-fin-out-rows>
            {rowsOf(shown.out, part ? undefined : back).map((x) => (
              <Line key={x.key} x={x} />
            ))}
          </div>
        </Fold>
      </div>
      {slots.length > 1 ? <ProfitBars slots={slots} by={by} to={to} week={kind === 'week'} at={day?.at} picked={picked} onOver={setOver} onPick={onPick} /> : null}
    </div>
  );
}

/** A day's money: who paid — a car once, however many payments — then what it went on. `report` — what each car left (domain/reports.ts). */
export function DayRows({ money, report, words, links, catName }: { money: MonthMoney; report?: Report; words: Map<string, OpView>; links: MoneyLinks; catName: (id: string) => string }) {
  const { t } = useTranslation();
  const rowsOf = useOutRows(links, catName);
  const left = new Map(report?.jobs.map((j) => [j.orderId, j]));
  const came = new Map<string, { of: InGroup; ops: FinOp[]; fils: number }>();
  for (const g of money.in)
    for (const o of g.ops) {
      // (The customer's money: what a shop gave back for the same car stands apart.)
      const k = (g.key === 'paid' || g.key === 'prepaid') && o.orderId ? o.orderId : o.key;
      const had = came.get(k) ?? came.set(k, { of: g.key, ops: [], fils: 0 }).get(k)!;
      had.ops.push(o);
      had.fils += o.amountFils;
    }
  const rows: Row[] = [
    ...[...came.values()].map(({ of, ops, fils }) => {
      const o = ops[0];
      const x = words.get(o.key);
      const paid = of === 'paid' || of === 'prepaid';
      const job = paid && o.orderId ? left.get(o.orderId) : undefined;
      const car = o.orderId ? [x?.vehicle, x?.order].filter(Boolean).join(' ') : '';
      const sub = [(paid ? ops.every((y) => y.type === 'customer_deposit') : car || of === 'shopBack') ? t(`fin.money.${of}`) : '', job?.noCost ? t('report.flag.noCost') : job && job.profit !== fils ? t('fin.profit.carLeft', { sum: signedPlain(job.profit) }) : ''];
      return { key: 'came', label: car || x?.what || x?.type || '', sub: sub.filter(Boolean).join(' · ') || undefined, fils, signed: true, tone: 'good' as const, go: () => (o.orderId ? links.onJob(o.orderId) : links.onOp(o.key)) };
    }),
    ...rowsOf(money.out),
  ];
  if (!rows.length) return null;
  return (
    <div className="fin-card fin-sumup" data-fin-day-rows>
      {rows.map((x, i) => (
        <Line key={`${x.key}${i}`} x={x} />
      ))}
    </div>
  );
}

/** What is to come back yet, how the money itself changed, and — `children` — what waits for a word. */
export function ProfitNotes({ money, back, links, children }: { money: MonthMoney; /** None yet — still being read. */ back?: ToReturn; links: MoneyLinks; children?: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { purse, aside, past } = money;
  const ids = back?.jobs.map((j) => j.orderId) ?? [];
  const cars = useCalmQuery(['orders', 'vehicles'], () => loadReportCars(ids), [ids.join()], 1000);
  // (What moved besides what was earned and spent, said so that the sums meet. A count that found a difference: no «сходится».)
  const others = (['owner', 'returned', 'transfer', 'adjust', 'count'] as const).filter((k) => aside[k]).map((k) => `${t(`fin.profit.aside.${k}`)} ${signedPlain(aside[k]!)}`);
  const ties = !aside.adjust && !aside.count;
  const moved = purse.cash || purse.bank || money.inFils || money.outFils;
  const aloof = [past.tookFils ? t('fin.profit.took', { sum: plain(past.tookFils) }) : '', past.paidFils ? t('fin.profit.paidSelf', { sum: plain(past.paidFils) }) : ''].filter(Boolean);
  const rows = [
    back?.fils ? (
      <div key="back" data-fin-back={back.fils}>
        <GoRow label={t('fin.profit.back')} sub={t('fin.profit.backWhy', { count: back.jobs.length })} sum={back.fils} warn open={open} onClick={() => setOpen((x) => !x)} data-fin-back-open />
        <Fold open={open} lazy>
          <div className="fin-why">
            {back.jobs.map((j) => (
              <Line key={j.orderId} x={{ key: 'back', label: cars ? cars.get(j.orderId)?.title || '—' : '…', fils: j.fils, go: () => links.onJob(j.orderId) }} />
            ))}
          </div>
        </Fold>
      </div>
    ) : null,
    moved ? (
      <GoRow
        key="ties"
        icon={ties ? <IconCircleCheck size={20} className="fin-status-ok" aria-hidden /> : undefined}
        label={t(ties ? 'fin.profit.ties' : 'fin.profit.purses')}
        sub={
          <>
            {t('fin.profit.purse', { cash: signedPlain(purse.cash), bank: signedPlain(purse.bank) })}
            {others.length ? <span className="fin-profit-sub">{t('fin.profit.asideOf', { list: others.join(' · ') })}</span> : null}
          </>
        }
        onClick={links.onCash}
        data-fin-ties={ties ? 'yes' : 'no'}
      />
    ) : null,
    aloof.length ? (
      <div key="past" className="fin-go-row" data-fin-past>
        <span className="fin-go-label">
          {t('fin.profit.past')}
          <span className="fin-profit-sub tnum">{aloof.join(' · ')}</span>
        </span>
      </div>
    ) : null,
  ].filter(Boolean);
  // (`children` — a list of what may be: none of them there is nothing.)
  if (!rows.length && !Children.toArray(children).length) return null;
  return (
    <div className="fin-card fin-go" data-fin-notes>
      {rows}
      {children}
    </div>
  );
}
