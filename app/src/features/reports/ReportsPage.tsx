import { Box, Button, Group, Modal, Stack, Text, Tooltip } from '@mantine/core';
import { IconChartBar, IconChevronDown, IconDownload, IconFileTypePdf, IconShare } from '@tabler/icons-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { expenseEntry } from '../../domain/ledger';
import type { JobResult, OtherCar } from '../../domain/reports';
import type { Expense, ExpenseCategory } from '../../domain/types';
import { likelyJobsFor, type JobOption } from '../../services/receipts';
import { SheetFor } from '../../ui/lazy';
import { EntryDetails } from '../money/LedgerTab';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { owedIndex, owedSupplierIds, owedToOf } from '../../domain/debts';
import { invoiceBuyer } from '../../domain/invoice';
import { dubaiDate, formatDate } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import { expenseNoteLine } from '../../domain/paperLines';
import { downloadBlob, toCsv } from '../../services/backup';
import { openPdf } from '../../services/documents';
import { loadReportCars, loadReportRecords, REPORT_TABLES, reportFor, type ReportCar } from '../../services/report';
import { useCalmQuery } from '../../ui/calmQuery';
import { EmptyState, List, ListRow, Money, PageHeader, PageSkeleton } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { useMoreRows } from '../../ui/moreRows';
import { CarThumb } from '../job/CarCover';
import { useIncomeCategories, useIncomeLabel } from '../money/MoneyEntry';
import { CategoryBars, GeneralBack } from '../money/tracker/charts';
import { askedPeriod, PeriodPicker, periodQuery } from '../money/tracker/PeriodPicker';
import { ProfitCard } from '../money/tracker/ProfitCard';
import { plain, signedPlain } from '../money/tracker/sheets';
import '../money/tracker/tracker.css';

/*
 * «Отчёт»: the net profit and what each figure of it is made of (made over in v1.116 with the profit itself — the owner, 24/12). On top the
 * same card as on the Money Tracker, the same days; under it the invoices paid, one by one (v1.117: only those) — a car, what was paid, what it cost, what is left — then
 * the garage's own expenses by category, what was bought for other cars, other money in. Everything else the page ever said (work and parts of
 * the revenue, money by its ways, cars, the average ticket) is folded under «Другие показатели».
 */

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
/** «47 %» in Russian, as everywhere in the app (VAT «5 %»), «47%» in English (v1.69, PC audit Г10). */
const pctWord = (n: number, lang: string) => `${String(n).replace('-', '−')}${lang === 'ru' ? ' %' : '%'}`;

/** One whole split into parts (revenue by kind): segments with a 2px gap, details on hover and in the rows below. */
function SegmentedBar({ parts }: { parts: { key: string; label: string; value: number; color: string }[] }) {
  const lang = useLang();
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  const visible = parts.filter((p) => p.value > 0);
  return (
    <Box>
      <Box style={{ display: 'flex', gap: 2, height: 18 }} role="img" aria-label={visible.map((p) => `${p.label} ${formatAed(p.value, lang)} (${pctWord(pct(p.value, total), lang)})`).join(', ')}>
        {visible.map((p, i) => (
          <Tooltip key={p.key} label={`${p.label}: ${formatAed(p.value, lang)} · ${pctWord(pct(p.value, total), lang)}`}>
            <Box
              tabIndex={0}
              style={{
                flex: `${p.value} 1 0`,
                background: p.color,
                borderRadius: `${i === 0 ? 4 : 0}px ${i === visible.length - 1 ? 4 : 0}px ${i === visible.length - 1 ? 4 : 0}px ${i === 0 ? 4 : 0}px`,
                minWidth: 4,
              }}
            />
          </Tooltip>
        ))}
        {visible.length === 0 && <Box style={{ flex: 1, background: 'var(--app-hairline)', borderRadius: 4 }} />}
      </Box>
      <Stack gap={0} mt="sm">
        {parts.map((p) => (
          <Group key={p.key} justify="space-between" py={6} style={{ borderTop: '1px solid var(--app-hairline)' }} wrap="nowrap">
            <Group gap={8} wrap="nowrap">
              <span className="stage-dot" style={{ background: p.color, width: 10, height: 10, borderRadius: 3 }} />
              <Text size="sm">{p.label}</Text>
            </Group>
            <Group gap="md" wrap="nowrap">
              <Text size="xs" c="dimmed" className="tnum" w={40} ta="right">
                {pctWord(pct(p.value, total), lang)}
              </Text>
              <Money fils={p.value} size="sm" />
            </Group>
          </Group>
        ))}
      </Stack>
    </Box>
  );
}

/** A «Запчасти» expense with no job: its sheet (the job one tap among its likely ones), read live. */
function LooseExpense({ id, suggest, cats, label, opened, onClose }: { id: string; suggest: JobOption[]; cats: ExpenseCategory[]; label: string; opened: boolean; onClose: () => void }) {
  const e = useScreenLiveQuery(() => db.expenses.get(id), [id]);
  if (!e) return null;
  return <EntryDetails entry={{ ...expenseEntry(e), cashAfter: 0, cardAfter: 0 }} label={label} cats={cats} opened={opened} onClose={onClose} suggest={e.orderId ? [] : suggest} />;
}

type Only = 'all' | 'noCost' | 'loss';
const ONLY: Record<Only, (j: JobResult) => boolean> = {
  all: () => true,
  noCost: (j) => j.noCost > 0,
  loss: (j) => j.profit < 0,
};

const dm = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;

/** One invoice paid: the car, «23/12 · INV-2026-319», what was paid less what the car cost — and what is left of it. */
const JobLine = memo(function JobLine({ j, car, onOpen }: { j: JobResult; car?: ReportCar; onOpen: (orderId: string) => void }) {
  const { t } = useTranslation();
  const says = [j.part ? t('report.flag.part', { paid: plain(j.part.paid), of: plain(j.part.invoiced) }) : '', j.free ? t('report.flag.free') : '', j.toOwner ? t('report.flag.toOwner') : '', j.stock ? t('report.flag.stock', { sum: plain(j.stock) }) : ''].filter(Boolean);
  return (
    <button type="button" className="fin-job tap" onClick={() => onOpen(j.orderId)} data-route={`/orders/${j.orderId}`} data-report-job={j.orderId} data-fils={j.profit}>
      {car ? <CarThumb vehicleId={car.vehicleId} visit={car.visit} w={52} h={40} /> : <span className="car-thumb" style={{ width: 52, height: 40 }} />}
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

function Invoices({ jobs, cars, only, onOnly, onOpen }: { jobs: JobResult[]; cars?: Map<string, ReportCar>; only: Only; onOnly: (o: Only) => void; onOpen: (orderId: string) => void }) {
  const { t } = useTranslation();
  const chips = (['noCost', 'loss'] as const).map((k) => ({ k, n: jobs.filter(ONLY[k]).length })).filter((x) => x.n > 0);
  // (A chip whose last car was put right is gone — and the list is whole again.)
  const now: Only = only !== 'all' && !chips.some((x) => x.k === only) ? 'all' : only;
  const shown = now === 'all' ? jobs : jobs.filter(ONLY[now]);
  const [whole, setWhole] = useState(false);
  const FEW = 8;
  const { limit, more } = useMoreRows(shown.length, now, 24);
  const open = whole || now !== 'all' || shown.length <= FEW + 2;
  // The title is what its sum is: what the invoices left; under it — how it comes out of the figures above.
  const add = (f: (j: JobResult) => number) => shown.reduce((s, j) => s + f(j), 0);
  const sum = add((j) => j.profit);
  return (
    <div className="fin-card fin-jobs" data-report-invoices>
      <div className="fin-card-title fin-card-sum">
        {`${t('fin.profit.fromInvoices')}\u00a0·\u00a0${shown.length}`}
        <span className="tnum" data-tone={sum < 0 ? 'bad' : undefined} data-report-sum={sum}>
          {plain(sum)}
        </span>
      </div>
      <div className="fin-job-sub fin-jobs-how tnum" data-report-how>
        {plain(add((j) => j.received))} − {plain(add((j) => j.spent))}
      </div>
      {chips.length > 0 && (
        <div className="chip-row fade-row" data-own-swipe>
          {[{ k: 'all' as Only, n: 0 }, ...chips].map(({ k, n }) => (
            <button key={k} type="button" className="chip" data-active={now === k} aria-pressed={now === k} onClick={() => onOnly(k)} data-report-only={k}>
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
        <button type="button" className="fin-more tap" onClick={() => setWhole(true)} data-report-whole>
          {t('report.whole', { n: shown.length })}
        </button>
      )}
    </div>
  );
}

export function ReportsPage() {
  const phone = usePhone();
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction();
  const navigate = useNavigate();
  // The days are in the address (v1.116: any day, week, month — as on the Money Tracker, which opens it on its own).
  const [params, setParams] = useSearchParams();
  const [fromTracker] = useState(() => params.has('p'));
  const asked = askedPeriod(params);
  const { from: f, to: tt } = asked.period;
  const set = useCallback(
    (patch: Record<string, string | undefined>) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.delete('at');
          for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k);
          return n;
        },
        { replace: true },
      ),
    [setParams],
  );
  // «Запчасти» with no job (v0.99, audit Ф26): their list, then one of them with its likely jobs.
  const [looseOpen, setLooseOpen] = useState(false);
  const [loose, setLoose] = useState<{ e: Expense; suggest: JobOption[] } | null>(null);
  const [only, setOnly] = useState<Only>('all');
  const [others, setOthers] = useState(false);
  const data = useCalmQuery(REPORT_TABLES, loadReportRecords, [], 1000);
  const r = useMemo(() => (data ? reportFor(data, f, tt) : undefined), [data, f, tt]);
  const ids = useMemo(() => (r ? [...r.jobs.map((j) => j.orderId), ...r.otherCars.jobs.map((c) => c.orderId), ...r.prepaid.jobs.map((c) => c.orderId)] : []), [r]);
  const cars = useCalmQuery(['orders', 'vehicles'], () => loadReportCars(ids), [ids.join()], 1000);
  const incomeLabel = useIncomeLabel(useIncomeCategories());
  // (Its own cards: another tab of the computer may hold a report too.)
  const body = useRef<HTMLDivElement>(null);
  const show = useCallback((what: string) => {
    // (Drawn first — a filter chosen in the same tap changes the list's height.)
    requestAnimationFrame(() => body.current?.querySelector(`[data-report-${what}]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, []);
  const onNoCost = useCallback(() => {
    setOnly('noCost');
    show('invoices');
  }, [show]);
  // (All of them: a filter left on the list would say another sum than the figure tapped.)
  const onInvoices = useCallback(() => {
    setOnly('all');
    show('invoices');
  }, [show]);
  const openJob = useCallback((id: string) => navigate(`/orders/${id}`), [navigate]);
  // Opened from a line of the Money Tracker's card: at that line's own list — once: coming back to the report later is not asking again.
  const at = params.get('at');
  const ready = !!r;
  useEffect(() => {
    if (!ready || !at) return;
    const timer = window.setTimeout(() => {
      set({});
      if (at === 'noCost') onNoCost();
      else if (at === 'loose') setLooseOpen(true);
      else show(at);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [ready, at, onNoCost, show, set]);

  const head = (
    <>
      {/* «‹» on a phone (v1.20.3, design audit 01/12, Р2): it is opened from «Ещё», not a tab of the bar. */}
      <PageHeader back={fromTracker ? '/money/tracker' : phone ? '/more' : undefined} title={t('report.title')} subtitle={f === tt ? formatDate(f) : `${formatDate(f)} – ${formatDate(tt)}`} />
      <PeriodPicker asked={asked} onSet={set} />
    </>
  );
  if (!data || !r)
    return (
      <>
        {head}
        <PageSkeleton />
      </>
    );
  const catName = (id: string) => {
    const c = data.cats.find((x) => x.id === id);
    return c ? (lang === 'ru' ? c.nameRu : c.nameEn) : id;
  };
  const pdf = async () => {
    const { renderReport } = await import('../../pdf/documents');
    return { blob: await renderReport(r, f, tt, lang, data.cats, asked.kind), filename: `report-${f}-${tt}.pdf` };
  };
  const share = async () => {
    const file = await pdf();
    const fl = new File([file.blob], file.filename, { type: 'application/pdf' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    try {
      if (!nav.canShare?.({ files: [fl] })) throw new Error('share unavailable');
      await navigator.share({ files: [fl], text: `${t('report.title')} ${formatDate(f)} – ${formatDate(tt)}` });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      await downloadBlob(file.blob, file.filename);
    }
  };
  const exportCsv = async () => {
    const inv = data.invoices.filter((i) => dubaiDate(i.issuedAt) >= f && dubaiDate(i.issuedAt) <= tt);
    // The buyer as the invoice's PDF prints it (left blank on it — the job's customer now).
    const customers = new Map((await db.customers.toArray()).map((c) => [c.id, c]));
    const buyer = (i: (typeof inv)[number]) => invoiceBuyer(i.buyer, customers.get(data.orders.find((o) => o.id === i.orderId)?.customerId ?? ''));
    await downloadBlob(
      toCsv([
        ['number', 'type', 'date', 'buyer', 'buyer_trn', 'net_aed', 'vat_aed', 'total_aed', 'status'],
        ...inv.map((i) => [i.number, i.type, formatDate(i.issuedAt), buyer(i).name, i.buyer.trn, (i.subtotalFils / 100).toFixed(2), (i.vatFils / 100).toFixed(2), (i.totalFils / 100).toFixed(2), i.status]),
      ]),
      `invoices-${f}-${tt}.csv`,
    );
    const ex = data.expenses.filter((e) => e.date >= f && e.date <= tt);
    // On credit (v0.61): whom it is owed to — the person who paid for it, else the seller.
    const credit = ex.filter((e) => e.method === 'credit');
    const [lenders, sellers] = await Promise.all([credit.length ? db.lenders.toArray() : [], db.suppliers.bulkGet(owedSupplierIds(credit))]);
    const owed = owedIndex(sellers.filter((s) => !!s), lenders);
    await downloadBlob(
      toCsv([
        ['date', 'category', 'vendor', 'method', 'owed_to', 'gross_aed', 'vat_aed', 'note'],
        ...ex.map((e) => [formatDate(e.date), catName(e.categoryId), e.vendor, e.method, e.method === 'credit' ? owedToOf(e, owed)?.name : '', (e.amountFils / 100).toFixed(2), (e.vatFils / 100).toFixed(2), expenseNoteLine(e)]),
      ]),
      `expenses-${f}-${tt}.csv`,
    );
    const pays = data.payments.filter((p) => dubaiDate(p.receivedAt) >= f && dubaiDate(p.receivedAt) <= tt);
    await downloadBlob(
      toCsv([
        ['receipt', 'date', 'order', 'kind', 'method', 'amount_aed', 'reference'],
        ...pays.map((p) => [p.receiptNumber, formatDate(p.receivedAt), data.orders.find((o) => o.id === p.orderId)?.number, p.kind, p.method, (p.amountFils / 100).toFixed(2), p.reference]),
      ]),
      `payments-${f}-${tt}.csv`,
    );
  };
  const empty = !r.jobs.length && [r.oldInvoicesPaid, r.prepaid.gross, r.otherIncome, r.expensesGross, r.general, r.ordersReceived, r.ordersDelivered, r.cashDiffFils, ...Object.values(r.payments)].every((x) => x === 0);
  const tracker = (of: string, cat?: string) => navigate(`/money/tracker?${periodQuery(asked)}&tab=expenses&of=${of}${cat ? `&cat=${encodeURIComponent(cat)}` : ''}`);
  const general = r.generalByCategory.filter((c) => c.gross > 0);
  const card = (
    <ProfitCard
      r={r}
      kind={asked.kind}
      links={{ onInvoices, onOther: () => show('other'), onGeneral: () => show('general'), onCars: () => show('cars'), onOld: () => navigate(`/money/payments?by=payment&of=old&from=${f}&to=${tt}`), onPrepaid: () => show('prepaid'), onNoCost, onLoose: () => setLooseOpen(true) }}
    />
  );
  const invoices = r.jobs.length > 0 && <Invoices jobs={r.jobs} cars={cars} only={only} onOnly={setOnly} onOpen={openJob} />;
  const standing = (c: OtherCar) =>
    c.paidOn ? t('report.paidOn', { date: formatDate(c.paidOn) }) : c.free ? t('report.flag.free') : c.part ? t('report.flag.part', { paid: plain(c.part.paid), of: plain(c.part.invoiced) }) : t(c.invoiced ? 'report.notPaid' : 'report.noInvoice');
  // A car with a sum beside it: spent on one not paid yet, paid for one with no invoice yet.
  const carLine = (id: string, sum: number, sub: string, to: string) => {
    const car = cars?.get(id);
    return (
      <button key={id} type="button" className="fin-job tap" onClick={() => navigate(to)} data-route={to} data-report-car={id}>
        {car ? <CarThumb vehicleId={car.vehicleId} visit={car.visit} w={52} h={40} /> : <span className="car-thumb" style={{ width: 52, height: 40 }} />}
        <span className="fin-job-what">
          <span className="fin-job-line">
            <span className="fin-job-title">{car?.title || '—'}</span>
            <span className="fin-job-fils tnum">{plain(sum)}</span>
          </span>
          <span className="fin-job-sub">{sub}</span>
        </span>
      </button>
    );
  };
  const rest = (
    <>
      {(general.length > 0 || r.general !== 0) && (
        <div className="fin-card" data-report-general>
          <div className="fin-card-title fin-card-sum">
            {t('fin.profit.general')}
            <span className="tnum">{plain(r.general)}</span>
          </div>
          <CategoryBars bars={general.map((c) => ({ key: c.categoryId, label: catName(c.categoryId), fils: c.gross }))} onPick={(c) => tracker('general', c)} />
          <GeneralBack fils={r.generalBack} />
        </div>
      )}
      {r.otherCars.jobs.length > 0 && (
        <div className="fin-card fin-jobs" data-report-cars>
          <div className="fin-card-title fin-card-sum">
            {t('fin.profit.cars')}
            <span className="tnum">{plain(r.otherCars.gross)}</span>
          </div>
          {r.otherCars.jobs.map((c) => carLine(c.orderId, c.gross, standing(c), `/orders/${c.orderId}?tab=expenses`))}
        </div>
      )}
      {r.prepaid.jobs.length > 0 && (
        <div className="fin-card fin-jobs" data-report-prepaid>
          <div className="fin-card-title fin-card-sum">
            {t('fin.profit.prepaid')}
            <span className="tnum">{plain(r.prepaid.gross)}</span>
          </div>
          {r.prepaid.jobs.map((c) => carLine(c.orderId, c.fils, c.countsOn ? t('report.invoiceOf', { date: formatDate(c.countsOn) }) : t('report.noInvoice'), `/orders/${c.orderId}`))}
        </div>
      )}
      {r.otherIncomeBy.length > 0 && (
        <div className="fin-card" data-report-other>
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
    </>
  );
  const figure = (label: string, value: React.ReactNode) => (
    <div className="fin-profit-row">
      <span className="fin-profit-label">{label}</span>
      <span className="fin-profit-fils tnum">{value}</span>
    </div>
  );
  return (
    <>
      {head}
      {empty ? (
        <EmptyState icon={IconChartBar} title={t('report.emptyTitle')}>
          {t('report.emptyText')}
        </EmptyState>
      ) : (
        <div className="fin" data-report ref={body}>
          {phone ? (
            <Stack gap="lg">
              {card}
              {invoices}
              {rest}
            </Stack>
          ) : (
            <div className="fin-cols">
              <div className="fin-col">
                {card}
                {rest}
              </div>
              <div className="fin-col">{invoices}</div>
            </div>
          )}
          <div className="fin-status fin-others" data-open={others || undefined}>
            <button type="button" className="fin-status-line tap" aria-expanded={others} onClick={() => setOthers((x) => !x)} data-report-others>
              <span className="fin-status-cash">{t('report.others')}</span>
              <IconChevronDown size={18} className="fin-status-chev" aria-hidden />
            </button>
            <Fold open={others} lazy>
              <div className="fin-status-in fin-others-in" data-plain>
                {r.jobs.length > 0 && (
                  <div>
                    <div className="fin-profit-outhead">{t('report.revenueSplit')}</div>
                    <SegmentedBar
                      parts={[
                        { key: 'labor', label: t('item.kind.labor'), value: r.laborGross, color: 'var(--viz-1)' },
                        { key: 'parts', label: t('nav.parts'), value: r.partsGross, color: 'var(--viz-2)' },
                        { key: 'other', label: t('report.other'), value: r.otherGross, color: 'var(--viz-3)' },
                      ]}
                    />
                  </div>
                )}
                <div>
                  <div className="fin-profit-outhead">{t('report.paymentsTitle')}</div>
                  {figure(t('payment.method.cash'), plain(r.payments.cash))}
                  {figure(t('payment.method.card'), plain(r.payments.card))}
                  {figure(t('payment.method.transfer'), plain(r.payments.transfer))}
                  {r.payments.cheque !== 0 && figure(t('payment.method.cheque'), plain(r.payments.cheque))}
                  {r.payments.outside !== 0 && figure(t('payment.method.outside'), plain(r.payments.outside))}
                  {r.cashDiffFils !== 0 && figure(t('report.cashDiff'), signedPlain(r.cashDiffFils))}
                </div>
                <div>
                  <div className="fin-profit-outhead">{t('report.garage')}</div>
                  {figure(t('report.received'), r.ordersReceived)}
                  {figure(t('report.delivered'), r.ordersDelivered)}
                  {figure(t('report.avgTicket'), plain(r.averageTicketGross))}
                  {figure(t('report.allSpent'), plain(r.expensesGross))}
                </div>
              </div>
            </Fold>
          </div>
          <Text size="sm" c="dimmed" px={4} mt="xs">
            {t('report.vat')}
          </Text>
        </div>
      )}
      <Modal opened={looseOpen} onClose={() => setLooseOpen(false)} title={t('report.looseTitle')}>
        <Text size="sm" c="dimmed" mb="sm">
          {t(phone ? 'report.looseHint' : 'report.looseHintDesk')}
        </Text>
        <List>
          {data.expenses
            .filter((e) => r.loose.ids.includes(e.id))
            .map((e) => (
              <ListRow
                key={e.id}
                chevron
                onClick={() => void run(async () => setLoose({ e, suggest: await likelyJobsFor(e) }))}
                title={e.vendor || catName(e.categoryId)}
                subtitle={[formatDate(e.date), expenseNoteLine(e)].filter(Boolean).join(' · ')}
                right={<Money fils={e.amountFils} size="sm" />}
              />
            ))}
        </List>
      </Modal>
      <SheetFor value={loose}>
        {(l, o) => <LooseExpense id={l.e.id} suggest={l.suggest} cats={data.cats} label={catName(l.e.categoryId)} opened={o} onClose={() => setLoose(null)} />}
      </SheetFor>
      {/* The main one across, the two others side by side under it (Ф7: three buttons wrapped as a staircase). */}
      <Group mt="xl" gap="xs" className="report-actions">
        <Button leftSection={<IconShare size={18} />} loading={busy} onClick={() => run(share)}>
          {t('report.sendOwner')}
        </Button>
        <Button variant="default" leftSection={<IconFileTypePdf size={18} />} loading={busy} onClick={() => run(async () => openPdf(await pdf()))}>
          PDF
        </Button>
        <Button variant="default" leftSection={<IconDownload size={18} />} onClick={() => run(exportCsv)}>
          {t('report.exportAccountant')}
        </Button>
      </Group>
    </>
  );
}
