import { ActionIcon, Box, Button, Group, Select, Stack, Text } from '@mantine/core';
import { IconChevronDown, IconCircleCheck, IconDeviceMobile, IconFileExport, IconPlus, IconReceiptOff, IconSpeakerphone } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { isAdvance, mayBeAdvance, type FinOp } from '../../../domain/finance';
import { cashFixes, expenseTotal, isExpenseOp, needsReceipt, type DayFlow } from '../../../domain/financeReport';
import { dubaiDate, monthLong } from '../../../domain/dates';
import { groupOf, IN_GROUPS, moneyOf, moneySteps, OUT_GROUPS, stepBy, toReturn, type CarCategories, type MoneyGroup } from '../../../domain/monthMoney';
import { costCategories } from '../../../domain/profit';
import type { Report } from '../../../domain/reports';
import { loadOwing, OWING_TABLES } from '../../../services/debts';
import { loadFinance, reportOf, type FinanceData } from '../../../services/finance';
import { cashStatus, countReason, dmy, opView, reportView, type OpView, type ReportViewModel } from '../../../services/financeDocs';
import { loadReportRecords, REPORT_TABLES, reportFor, unpaidOf, type ReportRecords } from '../../../services/report';
import { useCalmQuery } from '../../../ui/calmQuery';
import { EmptyState, PageHeader, PageSkeleton, ScrollTabs } from '../../../ui/components';
import { Fold } from '../../../ui/Fold';
import { useLang, usePhone, useScreenLiveQuery } from '../../../ui/hooks';
import { holdKeyboard } from '../../../ui/keyboard';
import { afterStep } from '../../../ui/historyLayer';
import { LazySheet, SheetFor } from '../../../ui/lazy';
import { ownerAppOn } from '../../../services/ownerApp';
import { EntryDetails, useCategoryLabel } from '../LedgerTab';
import { OwnerAppSheet } from '../OwnerApp';
import { BalanceLine, CategoryBars, Waterfall, type FinTone, type WaterStep } from './charts';
import { InvoicesTab, onlyOf, type Only } from './Invoices';
import { LooseSheet } from './Loose';
import { askedPeriod, periodFor, PeriodPicker, type AskedPeriod } from './PeriodPicker';
import { DayRows, GoRow, ProfitNotes, ProfitTop, type MoneyLinks } from './ProfitCard';
import { amountWords, ExportSheet, FinChip, OpSheet, OwnerSheet, plain, ReceiveSheet, signedPlain, toneOf } from './sheets';
import './tracker.css';
import { expenseCatName } from '../../../domain/expenseCats';

/*
 * The Money Tracker (v1.96, the owner: «полноценная, прозрачная система финансовой отчётности… чтобы владелец без объяснений
 * понимал, сколько денег передал администратору, когда и каким способом, на что потрачены, какой остаток после каждой операции
 * и каждого дня»). One report of a period — a day, a week, a month, any days — on its tabs: the overview, the owner's money (what
 * he gave, what he got or paid himself; v1.97 — no advances, the manager's note #85: «не понял этих блоков… проще убрать»), the cash
 * day by day (from opening to closing, every operation and the cash after it), every expense, and the reconciliation (the counts, the
 * records changed). The same report makes the PDF, the workbook and the WhatsApp text (services/financePdf.ts).
 *
 * v1.116 (the owner, 24/12: «главные вещи, показатели понятны одним взглядом… не так, чтобы кучу информации залил»): the overview is what
 * the garage earned (ProfitCard), its days, the cash, who owes whom, what the garage spent on itself. What only said the cash again — eight
 * tiles, the arithmetic, the summary in sentences, the steps from opening to closing — is on «По дням» or in the files.
 *
 * v1.118 (the owner's note №138: «можешь убрать эту кнопку и модуль, все отчеты уже есть в разделе деньги»): the page «Отчёт» is gone, what
 * the net profit is made of is here — «Инвойсы» (Invoices.tsx: the invoices paid, the prepayments, the other money in), the receipts with no
 * job (Loose.tsx). A figure of the overview opens its own list as a screen over it (`list`, /money/tracker/list — the tab alone, without the
 * row of tabs): «Назад» comes back to the figure, on its days and where it was scrolled to.
 *
 * v1.162 (the owner, 01/01: №36 вариант 1 «Сначала дни»): the days first. A day touched on the bars is open right here (`on` of the address, a
 * step of its own: «Назад», the swipe from the edge and «×» close it, the month never went). On a phone the row of tabs is the rows at the end;
 * the cash and the debts — on «По дням», «Сверка» and «Деньги», where they always were. A PC keeps its tabs and its second column.
 */

type Tab = 'overview' | 'owner' | 'days' | 'invoices' | 'expenses' | 'count' | 'income';
const TABS: Tab[] = ['overview', 'owner', 'days', 'invoices', 'expenses', 'count'];
/** «Пришло» (v1.167) — a list of its own, opened by its figure: no tab. */
const LISTS: Tab[] = [...TABS, 'income'];
/** What a tab was asked to show of itself — of that tab only. */
type Asked = { of?: MoneyGroup; cat?: string; only?: Only };
const NOTHING = { of: undefined, cat: undefined, only: undefined };
/** The days of the address (tracker/PeriodPicker.tsx). */
const DAYS = ['p', 'd', 'm', 'from', 'to'];
/** The rows that were the tabs, on a phone. */
const REST: Tab[] = ['invoices', 'expenses', 'days', 'owner', 'count'];

export function MoneyTrackerPage({ list }: { list?: boolean } = {}) {
  const { t } = useTranslation();
  const phone = usePhone();
  const navigate = useNavigate();
  const location = useLocation();
  const lang = useLang();
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (patch: Record<string, string | undefined>) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          for (const [k, val] of Object.entries(patch)) (val ? n.set(k, val) : n.delete(k));
          return n;
        },
        // (The step of the history says what it was: a day open stays a step of its own — `inner`, ui/stack.tsx.)
        { replace: true, state: window.history.state?.usr },
      ),
    [setParams],
  );
  const askedNow = askedPeriod(params);
  const { today, period: asked } = askedNow;
  // The day (of a long time — the month) open under the bars.
  const on = params.get('on') ?? '';
  const picked = asked.from !== asked.to && /^\d{4}-\d{2}(-\d{2})?$/.test(on) && on >= asked.from.slice(0, on.length) && on <= asked.to.slice(0, on.length) ? on : undefined;
  // (A step of the history of its own — left by a step back; an address opened on a day has none.)
  const stepped = !!(location.state as { inner?: boolean } | null)?.inner && (window.history.state?.idx ?? 0) > 0;
  const pickDay = (at: string | undefined) => {
    if (at === picked) return;
    if (!at) return stepped ? navigate(-1) : set({ on: undefined });
    const q = new URLSearchParams(params);
    q.set('on', at);
    navigate({ search: `?${q}` }, { replace: !!picked, state: picked ? location.state : { inner: true } });
  };
  // Other days asked for: the day open goes first, with its step — «Назад» from the new ones is not the old month.
  const setDays = (patch: Record<string, string | undefined>) => {
    // («День», «Неделя» with a day open — of that very day.)
    const q = { ...(picked?.length === 10 && (patch.p === 'day' || patch.p === 'week') ? { d: picked } : {}), ...patch, on: undefined };
    if (picked && stepped) afterStep(() => navigate(-1), () => set(q));
    else set(q);
  };
  const tabIn = (LISTS as string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'overview';
  const tab = list && tabIn === 'overview' ? 'invoices' : tabIn;
  // (A phone has no row of tabs: one asked for by the address is a screen of its own.)
  const alone = list || tab === 'income' || (phone && tab !== 'overview');
  const data = useScreenLiveQuery(() => loadFinance(), []);
  // The net profit (v1.115): of every job, not of the money book — read beside it, the page does not wait for it.
  const records = useCalmQuery(REPORT_TABLES, loadReportRecords, [], 1000);
  const profit = useMemo(() => (records ? reportFor(records, asked.from, asked.to) : undefined), [records, asked.from, asked.to]);
  const r = useMemo(() => (data ? reportOf(data, asked) : undefined), [data, asked.from, asked.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = useMemo(() => (data && r ? reportView(data, r, lang) : undefined), [data, r, lang]);
  const cats = useMemo(() => (data ? [...data.lookups.expenseCats.values()] : undefined), [data]);
  const label = useCategoryLabel(cats);

  const [opOpen, setOpOpen] = useState<string | null>(null);
  // «В отчёте» of an operation's own sheet: asked for by the address — of this very screen too (v1.118: a receipt with no job opened on it) —
  // and out of it at once, before the sheet has a step of its own: asked again, it opens again; come back to, it does not.
  const opAsked = params.get('op');
  useEffect(() => {
    if (!opAsked) return;
    setOpOpen(opAsked);
    set({ op: undefined });
  }, [opAsked, set]);
  // (by its key, read from the money as it is now: «Да», another way or day is seen in the sheet at once — v1.164.1)
  const [record, setRecord] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [owning, setOwning] = useState(false);
  // (the operations waiting for a word, asked for from the owner app's sheet: opened, brought into sight once)
  const [toAsk, setToAsk] = useState(false);
  const askShown = useCallback(() => setToAsk(false), []);
  // v1.109: the owner's own app — «?app=1» opens it straight away.
  const [appOpen, setAppOpen] = useState(() => params.get('app') === '1');
  // (the address changes once the sheet's own step of the history is gone: written on it, «Назад» would first come back to this screen)
  // (a PC's window has no such step: at once — later it would be written over a screen opened meanwhile)
  const closeApp = (go: () => void = () => params.get('app') && set({ app: undefined })) => {
    const close = () => setAppOpen(false);
    if (phone) return afterStep(close, go);
    close();
    go();
  };

  const viewOf = useCallback(
    (key: string): OpView | undefined => {
      if (!data || !r || !v) return undefined;
      const known = v.ops.get(key);
      if (known) return known;
      const op = data.ops.find((o) => o.key === key);
      return op ? opView(op, 0, data, r, lang) : undefined;
    },
    [data, r, v, lang],
  );
  const openOp = useCallback((key: string) => setOpOpen(key), []);

  const periodTabs = <PeriodPicker asked={askedNow} onSet={setDays} />;

  // (A line of «Ушло» opened: the list is named by it — its chip may stand past the edge of the row.)
  const group = tab === 'expenses' ? OUT_GROUPS.find((k) => k === params.get('of')) : undefined;
  const head = (
    <PageHeader
      back
      title={t(alone ? (group ? `fin.money.${group}` : `fin.tab.${tab}`) : 'fin.title')}
      subtitle={v && !phone ? v.periodLine : undefined}
      right={
        alone ? undefined : <Group gap={8} wrap="nowrap">
          {!phone && (
            <Button variant="default" radius="xl" size="compact-md" h={40} leftSection={<IconSpeakerphone size={18} />} onClick={() => navigate('/money/marketers')} data-route="/money/marketers" data-fin-marketers>
              {t('marketer.title')}
            </Button>
          )}
          {ownerAppOn() && <OwnerAppButton onClick={() => setAppOpen(true)} />}
          <Button variant="default" radius="xl" size="compact-md" h={40} leftSection={<IconFileExport size={18} />} onClick={() => setExporting(true)} disabled={!v} aria-label={t('fin.ui.export')} data-fin-export-open>
            {t('fin.ui.export')}
          </Button>
        </Group>
      }
    />
  );
  if (!data || !r || !v) {
    return (
      <>
        {head}
        {periodTabs}
        <PageSkeleton />
      </>
    );
  }
  // (With a day open — of that day: what opens says the same sum.)
  const openDays = picked ? (picked.length === 7 ? monthWithin(picked, asked, today) : { p: 'day', d: picked }) : undefined;
  const openTab = (x: Tab, more?: Asked) => {
    const q = new URLSearchParams(openDays ? Object.entries(openDays).flatMap(([k, d]) => (d ? [[k, d]] : [])) : [...params].filter(([k]) => DAYS.includes(k)));
    for (const [k, val] of Object.entries({ tab: x, ...more })) if (val) q.set(k, val);
    navigate(`/money/tracker/list?${q}`);
  };
  const opNow = opOpen ? data.ops.find((o) => o.key === opOpen) : undefined;
  const opWords = opNow ? viewOf(opNow.key) : undefined;
  const exportPeriod = r.period;

  return (
    <div className="fin" data-fin-tab={tab}>
      {head}
      {periodTabs}
      {!alone && !phone && <ScrollTabs value={tab} onChange={(x) => set({ ...NOTHING, tab: x })} items={TABS.map((x) => ({ value: x, label: t(`fin.tab.${x}`), count: x === 'overview' ? r.summary.proposals.length || undefined : undefined }))} />}
      {tab === 'overview' && <Overview v={v} data={data} records={records} profit={profit} asked={askedNow} picked={picked} onPick={pickDay} ask={toAsk} onAsk={askShown} onOp={openOp} onOwner={() => setOwning(true)} onTab={openTab} onMonth={(m) => setDays(monthWithin(m, asked, today))} />}
      {tab === 'owner' && (
        <OwnerTab
          v={v}
          data={data}
          onOp={openOp}
          onOwner={() => setOwning(true)}
          onReceive={() => {
            holdKeyboard();
            setReceiving(true);
          }}
        />
      )}
      {tab === 'days' && <DaysTab v={v} onOp={openOp} />}
      {tab === 'invoices' && <InvoicesTab r={profit} only={onlyOf(params.get('only'))} onOnly={(k) => set({ only: k === 'all' ? undefined : k })} onOld={() => navigate(`/money/payments?by=payment&of=old&from=${asked.from}&to=${asked.to}`)} />}
      {tab === 'income' && <IncomeTab v={v} cats={carCats(data)} onOp={openOp} of={params.get('of')} onOf={(of) => set({ of })} />}
      {tab === 'expenses' && <ExpensesTab v={v} data={data} onOp={openOp} of={params.get('of')} onOf={(of) => set(of && of !== 'rest' ? { of, cat: undefined } : { of })} cat={params.get('cat')} onCat={(cat) => set({ cat })} />}
      {tab === 'count' && <CountTab v={v} onOp={openOp} />}

      <SheetFor value={opNow && opWords ? { op: opNow, x: opWords } : null}>
        {(it, o) => (
          <OpSheet
            opened={o}
            onClose={() => setOpOpen(null)}
            op={it.op}
            x={it.x}
            data={data}
            onRecord={
              it.op.entry
                ? () => {
                    setRecord(it.op.key);
                    setOpOpen(null);
                  }
                : undefined
            }
          />
        )}
      </SheetFor>
      <SheetFor value={record ? data.ops.find((o) => o.key === record)?.entry : null}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={cats} onClose={() => setRecord(null)} />}</SheetFor>
      <LazySheet opened={appOpen}>{(o) => <OwnerAppSheet opened={o} data={data} onClose={() => closeApp()} onCheck={(from) => (setToAsk(true), closeApp(() => setDays({ app: undefined, tab: 'overview', p: 'custom', from, to: today })))} />}</LazySheet>
      <LazySheet opened={exporting}>{(o) => <ExportSheet opened={o} onClose={() => setExporting(false)} period={exportPeriod} data={data} />}</LazySheet>
      <LazySheet opened={receiving}>{(o) => <ReceiveSheet opened={o} onClose={() => setReceiving(false)} />}</LazySheet>
      <LazySheet opened={owning}>{(o) => <OwnerSheet opened={o} onClose={() => setOwning(false)} data={data} />}</LazySheet>
    </div>
  );
}

/** The owner's own app (v1.109) — with its words on a PC, a sign beside «Отчёт» on a phone. */
function OwnerAppButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  const phone = usePhone();
  return phone ? (
    <ActionIcon variant="default" radius="xl" size={40} aria-label={t('ownerApp.title')} onClick={onClick} data-owner-app-open>
      <IconDeviceMobile size={20} />
    </ActionIcon>
  ) : (
    <Button variant="default" radius="xl" size="compact-md" h={40} leftSection={<IconDeviceMobile size={18} />} onClick={onClick} data-owner-app-open>
      {t('ownerApp.title')}
    </Button>
  );
}

/* ---------------- Overview ---------------- */

/** The expense categories of the cars: «Запчасти», the work outside. */
const carCats = (data: FinanceData): CarCategories => costCategories([...data.lookups.expenseCats.values()]);

function Overview({
  v,
  data,
  records,
  profit,
  asked,
  picked,
  onPick,
  ask,
  onAsk,
  onOp,
  onOwner,
  onTab,
  onMonth,
}: {
  v: ReportViewModel;
  data: FinanceData;
  records?: ReportRecords;
  profit?: Report;
  asked: AskedPeriod;
  picked?: string;
  onPick: (at: string | undefined) => void;
  /** The operations waiting for a word — asked for: opened and brought into sight, then `onAsk`. */
  ask: boolean;
  onAsk: () => void;
  onOp: (key: string) => void;
  onOwner: () => void;
  onTab: (t: Tab, more?: Asked) => void;
  onMonth: (month: string) => void;
}) {
  const { t } = useTranslation();
  const phone = usePhone();
  const navigate = useNavigate();
  const [loose, setLoose] = useState(false);
  const [asking, setAsking] = useState(false);
  const askRef = useRef<HTMLDivElement>(null);
  const proposals = v.r.summary.proposals;
  // (with a day open they are not there: asked for, they wait till it is closed — v1.164.1)
  const askable = ask && !picked && proposals.length > 0;
  useEffect(() => {
    if (!askable) return;
    setAsking(true);
    const at = window.setTimeout(() => {
      askRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      onAsk();
    }, 450);
    return () => window.clearTimeout(at);
  }, [askable, onAsk]);
  const { from, to } = asked.period;
  const cats = useMemo(() => carCats(data), [data]);
  const ops = v.r.ops;
  const money = useMemo(() => moneyOf(ops, cats, to), [ops, cats, to]);
  const by = stepBy(from, to);
  const steps = useMemo(() => moneySteps(ops, cats, by), [ops, cats, by]);
  const back = useMemo(() => (records ? toReturn(data.ops, cats, unpaidOf(records), from, to) : undefined), [records, data, cats, from, to]);
  // The day open, or a month of a long time — no wider than the days asked.
  const part = useMemo(() => (!picked ? undefined : picked.length === 7 ? within(picked, asked.period, asked.today) : { from: picked, to: picked }), [picked, from, to, asked.today]); // eslint-disable-line react-hooks/exhaustive-deps
  const partMoney = useMemo(() => (part ? moneyOf(ops.filter((o) => o.date >= part.from && o.date <= part.to), cats, part.to) : undefined), [ops, cats, part]);
  const dayReport = useMemo(() => (records && part && part.from === part.to ? reportFor(records, part.from, part.to) : undefined), [records, part]);
  const catName = (id: string) => {
    const c = data.lookups.expenseCats.get(id);
    return c ? expenseCatName(c, v.lang) : t('fin.line.workshop');
  };
  const links: MoneyLinks = {
    onIn: () => onTab('income'),
    onOut: (group) => onTab('expenses', { of: group }),
    onCash: () => onTab('days'),
    onJob: (id) => navigate(`/orders/${id}`),
    onOp,
  };
  // (A day — the one picked, or asked for alone: its money in rows.)
  const oneDay = picked?.length === 10 || from === to;
  const looseIds = profit?.loose.ids ?? [];
  const toCheck = phone ? v.checks.length : 0;
  return (
    <Stack gap="lg" className="fin-cols" data-fin-overview>
      <div className="fin-col">
        <div className="fin-profit" data-fin-profit={money.net}>
          <ProfitTop money={money} part={partMoney} kind={asked.kind} period={asked.period} steps={steps} by={by} picked={picked} onPick={onPick} links={links} catName={catName} back={back?.by} under={oneDay} />
          {oneDay ? <DayRows money={partMoney ?? money} report={picked ? dayReport : profit} words={v.ops} links={links} catName={catName} /> : null}
          {picked?.length === 7 ? (
            <div className="fin-card fin-go">
              <GoRow label={t('fin.profit.byDaysOf', { month: monthLong(picked, v.lang) })} onClick={() => onMonth(picked)} data-fin-open-month />
            </div>
          ) : null}
          {!picked ? (
            <ProfitNotes money={money} back={back} links={links}>
              {looseIds.length > 0 && <GoRow label={t('fin.profit.loose', { count: looseIds.length })} onClick={() => setLoose(true)} data-fin-loose-open />}
              {proposals.length > 0 && (
                <div ref={askRef} data-fin-proposals>
                  <GoRow label={t('fin.ui.needs')} count={proposals.length} open={asking} onClick={() => setAsking((x) => !x)} data-fin-proposals-open />
                  <Fold open={asking} lazy>
                    <div className="fin-why">
                      {proposals.map((o) => (
                        <OpLine key={o.key} x={v.ops.get(o.key)!} onOp={onOp} when="day" note={t(`fin.why.${o.proposal!.why}`, { cat: v.ops.get(o.key)?.category ?? '' })} />
                      ))}
                    </div>
                  </Fold>
                </div>
              )}
            </ProfitNotes>
          ) : null}
        </div>
        {!picked && !data.owner.confirmed && <OwnerQuestion data={data} onOwner={onOwner} />}
        {phone && (
          <div className="fin-card fin-go" data-fin-rest>
            {REST.map((x) => (
              <GoRow key={x} label={t(`fin.tab.${x}`)} count={x === 'count' ? toCheck : undefined} onClick={() => onTab(x)} data-fin-rest-row={x} />
            ))}
            {/* v1.172: what each marketer's customers brought — pages of their own */}
            <GoRow label={t('marketer.title')} onClick={() => navigate('/money/marketers')} data-fin-rest-row="marketers" />
          </div>
        )}
      </div>
      {!phone && (
        <div className="fin-col">
          <CashCard v={v} onTab={onTab} onOp={onOp} />
          <OwingTiles v={v} onTab={onTab} />
          <StatusLine v={v} checksOnly />
        </div>
      )}
      <LazySheet opened={loose}>{(o) => <LooseSheet opened={o} onClose={() => setLoose(false)} expenses={records?.expenses.filter((e) => looseIds.includes(e.id)) ?? []} cats={records?.cats ?? []} catName={catName} />}</LazySheet>
    </Stack>
  );
}

/** A month of a long time, no wider than the days asked. */
function within(month: string, asked: { from: string; to: string }, today: string): { from: string; to: string; whole: boolean } {
  const whole = periodFor('month', { day: today, month }, today);
  const from = whole.from < asked.from ? asked.from : whole.from;
  const to = whole.to > asked.to ? asked.to : whole.to;
  return { from, to, whole: from === whole.from && to === whole.to };
}

/** The address of it: a cut month opens as its own days, with the figures just read. */
function monthWithin(month: string, asked: { from: string; to: string }, today: string): Record<string, string | undefined> {
  const { from, to, whole } = within(month, asked, today);
  return whole ? { p: 'month', m: month } : { p: 'custom', from, to };
}

/** The cash of the period in one card (v1.116; eight tiles and a line of arithmetic before): what there is, what came, what went. */
function CashCard({ v, onTab, onOp }: { v: ReportViewModel; onTab: (t: Tab) => void; onOp: (key: string) => void }) {
  const { t } = useTranslation();
  const [from, setFrom] = useState(false);
  const s = v.r.summary;
  const cash = cashStatus(v);
  const why = countReason(v);
  const fixes = cashFixes(v.r.flow);
  const fix = s.adjustFils + s.countDiffFils;
  const cells: { key: string; label: string; text: string; tone?: FinTone }[] = [
    { key: 'was', label: t('fin.ui.cashWas'), text: plain(s.openingFils) },
    { key: 'in', label: t('fin.ui.cashIn'), text: signedPlain(s.ownerCashFils + s.customerCashFils + s.otherCashFils), tone: 'in' },
    { key: 'out', label: t('fin.ui.cashOut'), text: signedPlain(-(s.spentFils + s.returnedFils + s.toBankFils)), tone: 'out' },
    ...(fix ? [{ key: 'fix', label: t(fixes.every((x) => x.op.count) ? 'fin.ui.cashCounts' : 'fin.ui.cashFix'), text: signedPlain(fix), tone: 'warn' as FinTone }] : []),
  ];
  return (
    <div className="fin-card" data-fin-cash-card>
      <button type="button" className="fin-cash" onClick={() => onTab('days')} data-fin-cash={s.closingFils}>
        <span className="fin-cash-head">
          <span className="fin-card-title">{t('fin.ui.cashTitle')}</span>
          <FinChip tone={cash.tone}>{cash.text}</FinChip>
        </span>
        <span className="fin-cash-sum tnum" data-tone={s.closingFils < 0 ? 'bad' : undefined}>
          {plain(s.closingFils)} <small>AED</small>
        </span>
        <span className="fin-cash-cells">
          {cells.map((c) => (
            <span key={c.key} className="fin-cash-cell" data-fin-cash-cell={c.key}>
              <span className="fin-cash-label">{c.label}</span>
              <span className="fin-cash-fils tnum" data-tone={c.tone}>
                {c.text}
              </span>
            </span>
          ))}
        </span>
        {why ? <span className="fin-cash-why">{why}</span> : null}
      </button>
      {/* v1.169 (№16, the owner: «это откуда взялось непонятно»): each difference found at a count and each correction, by its day */}
      {fixes.length > 0 && (
        <>
          <button type="button" className="fin-cash-from" onClick={() => setFrom((x) => !x)} aria-expanded={from} data-fin-cash-from>
            {fix ? t('fin.ui.cashFrom', { amount: signedPlain(fix) }) : t('fin.ui.cashCounts')}
            <IconChevronDown size={16} stroke={2.2} aria-hidden />
          </button>
          <Fold open={from}>
            {fixes.map(({ op, date, fils }) => (
              <button key={op.key} type="button" className="fin-cash-fix" onClick={() => onOp(op.key)} data-fin-cash-fix={fils}>
                <span className="fin-cash-fix-day tnum">{dmy(date).slice(0, 5)}</span>
                <span className="fin-cash-fix-body">
                  <span>{op.count ? t('fin.ui.cashCounted', { book: plain(op.count.expectedFils), real: plain(op.count.actualFils) }) : v.ops.get(op.key)?.what || t('fin.ui.cashFix')}</span>
                  {op.count ? <span className="fin-cash-label" data-none={!op.count.why?.trim() || undefined}>{op.count.why?.trim() || t('fin.ui.cashNoWhy')}</span> : null}
                </span>
                <span className="fin-cash-fils tnum" data-tone={fils < 0 ? 'out' : 'in'}>
                  {signedPlain(fils)}
                </span>
              </button>
            ))}
          </Fold>
        </>
      )}
    </div>
  );
}

/** Who owes whom now, and the owner's money of the period — a tap away from its own screen. */
function OwingTiles({ v, onTab }: { v: ReportViewModel; onTab: (t: Tab) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const owing = useCalmQuery(OWING_TABLES, loadOwing, []);
  const s = v.r.summary;
  const given = s.ownerCashFils + s.ownerBankFils;
  // Debts are said as they are now; days gone by — so it is said too.
  const now = v.r.period.to < dubaiDate() ? t('fin.ui.now') : '';
  const tiles: { key: string; label: string; text: string; sub?: string; tone?: FinTone; go: () => void }[] = [
    { key: 'owed', label: t('debt.owed'), text: owing ? plain(owing.owed) : '…', sub: [owing?.owedWho ? t('fin.ui.who', { count: owing.owedWho }) : '', now].filter(Boolean).join(' · ') || undefined, go: () => navigate('/money?tab=debts') },
    { key: 'owe', label: t('debt.weOwe'), text: owing ? plain(owing.owe) : '…', sub: now || undefined, tone: owing?.owe ? 'warn' : undefined, go: () => navigate('/money?tab=debts&side=owe') },
    ...(given ? [{ key: 'given', label: t('fin.sum.ownerFunds'), text: plain(given), sub: s.ownerBankFils ? t('fin.sum.cashBank', { cash: plain(s.ownerCashFils), bank: plain(s.ownerBankFils) }) : undefined, go: () => onTab('owner') }] : []),
    ...(s.returnedFils ? [{ key: 'back', label: t('fin.sum.returned'), text: plain(s.returnedFils), go: () => onTab('owner') }] : []),
  ];
  return (
    <div className="fin-kpis" data-fin-kpis>
      {tiles.map((k) => (
        <button key={k.key} type="button" className="fin-kpi" data-tone={k.tone} onClick={k.go} data-fin-tile={k.key}>
          <span className="fin-kpi-label">{k.label}</span>
          <span className="fin-kpi-value tnum">{k.text}</span>
          {k.sub ? <span className="fin-kpi-sub">{k.sub}</span> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * The cash of the period in one word and, folded under it, what the manager looks at before he sends the report (v1.115, the owner's note
 * №135: «этот сильно выделяется, скрой под список» — it stood open, orange, taller than the figures). One quiet line, closed at every opening.
 */
function StatusLine({ v, checksOnly }: { v: ReportViewModel; checksOnly?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const s = v.r.summary;
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  // v1.97: on top — the cash in one word, as the owner's PDF says it; under it — what the manager fixes before he sends (a type,
  // a receipt, a reason, the book cash below zero, operations after the last count). Not «Not fully reconciled».
  const cash = cashStatus(v);
  const checks = [...v.checks, ...(s.notReconciled.includes('counted_before_end') ? [cap(t('fin.fact.why.counted_before_end'))] : [])];
  const ok = cash.tone === 'good' && !checks.length;
  if (checksOnly && !checks.length) return null;
  const line = (
    <>
      {ok ? <IconCircleCheck size={20} className="fin-status-ok" aria-hidden /> : null}
      <span className="fin-status-cash">{checksOnly ? t('fin.status.notFully') : cash.text}</span>
      {checks.length > 0 ? (
        <>
          <span className="fin-status-n">
            {checksOnly ? null : <>{t('fin.status.toCheck')} · </>}
            <span className="tnum">{checks.length}</span>
          </span>
          <IconChevronDown size={18} className="fin-status-chev" aria-hidden />
        </>
      ) : null}
    </>
  );
  return (
    <div className="fin-status" data-ok={ok || undefined} data-open={open || undefined} data-fin-status>
      {checks.length > 0 ? (
        <button type="button" className="fin-status-line tap" aria-expanded={open} onClick={() => setOpen((x) => !x)} data-fin-checks-open>
          {line}
        </button>
      ) : (
        <div className="fin-status-line">{line}</div>
      )}
      {checks.length > 0 && (
        <Fold open={open}>
          {checksOnly ? null : <div className="fin-status-head">{t('fin.status.notFully')}</div>}
          <ul className="fin-status-why" data-fin-checks>
            {checks.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

function OwnerQuestion({ data, onOwner }: { data: FinanceData; onOwner: () => void }) {
  const { t } = useTranslation();
  const cats = data.owner.categories.map((c) => data.lookups.incomeCats.get(c)?.nameEn ?? c).join(', ');
  return (
    <div className="fin-card fin-ask" data-fin-owner-ask>
      <div className="fin-card-title">{t('fin.ui.ownerSetup')}</div>
      <Text size="sm">{cats ? t('fin.ui.ownerAsk', { cat: cats }) : t('fin.ui.ownerAskNone')}</Text>
      <Button mt={10} onClick={onOwner} data-fin-owner-open>
        {t('fin.ui.ownerEdit')}
      </Button>
    </div>
  );
}

/** Bought on credit and paid back — folded on «Расходы» (v1.116: it stood open at the end of the overview). */
function CreditBlock({ v, onOp }: { v: ReportViewModel; onOp: (key: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const cr = v.r.credit;
  if (!cr.creditors.length && !cr.ops.length) return null;
  return (
    <div className="fin-status" data-open={open || undefined} data-fin-credit>
      <button type="button" className="fin-status-line tap" aria-expanded={open} onClick={() => setOpen((x) => !x)} data-fin-credit-open>
        <span className="fin-status-cash">{t('fin.ui.creditTitle')}</span>
        <span className="fin-status-n tnum">{plain(cr.outstandingFils)}</span>
        <IconChevronDown size={18} className="fin-status-chev" aria-hidden />
      </button>
      <Fold open={open} lazy>
        <div className="fin-status-in">
      <div className="fin-table" role="table">
        <div className="fin-tr fin-th" role="row">
          <span role="columnheader">{t('fin.col.creditor')}</span>
          <span role="columnheader">{t('fin.col.taken')}</span>
          <span role="columnheader">{t('fin.col.repaid')}</span>
          <span role="columnheader">{t('fin.col.left')}</span>
        </div>
        {cr.creditors.map((c) => (
          <div key={c.name} className="fin-tr" role="row">
            <span role="cell" className="fin-wrap">
              {c.name || '—'}
            </span>
            <span role="cell" className="tnum" data-tone="warn">
              {plain(c.takenFils)}
            </span>
            <span role="cell" className="tnum">
              {plain(c.repaidFils)}
            </span>
            <span role="cell" className="tnum fin-strong">
              {plain(c.leftFils)}
            </span>
          </div>
        ))}
      </div>
      <Text size="sm" c="dimmed" mt={6}>
        {t('fin.sum.creditTaken')}: {plain(cr.takenFils)} · {t('fin.sum.creditRepaid')}: {plain(cr.repaidFils)} · {t('fin.sum.credit')}: {plain(cr.outstandingFils)}
      </Text>
      {cr.ops.slice(-6).map((o) => (
        <OpLine key={o.key} x={v.ops.get(o.key)!} onOp={onOp} when="day" />
      ))}
        </div>
      </Fold>
    </div>
  );
}

/* ---------------- One line of an operation ---------------- */

function OpLine({ x, onOp, when = 'time', note, after }: { x: OpView; onOp: (key: string) => void; when?: 'time' | 'day'; note?: string; after?: boolean }) {
  const { t } = useTranslation();
  const o = x.op;
  if (!x) return null;
  const sub = [x.type !== x.what ? x.type : '', o.method !== 'cash' && o.method !== 'none' ? x.method : '', x.sides, [x.order, x.vehicle].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  const flag = x.flags.find((f) => f !== t('fin.status.timeUnknown'));
  return (
    <button type="button" className="fin-op-row" data-shade={!!o.count || undefined} onClick={() => onOp(o.key)} data-fin-row={o.key}>
      <span className="fin-op-when tnum">{when === 'day' ? dmy(o.date).slice(0, 5) : (o.time ?? '—')}</span>
      <span className="fin-op-what">
        <span className="fin-op-title">{x.what || x.type}</span>
        {sub ? <span className="fin-op-sub">{sub}</span> : null}
        {note ? <span className="fin-op-sub">{note}</span> : null}
        {flag ? (
          <span className="fin-op-flag" data-tone="warn">
            {flag}
          </span>
        ) : null}
      </span>
      <span className="fin-op-right">
        <span className="fin-op-sum tnum" data-tone={o.count ? (o.count.diffFils ? 'warn' : 'ink') : toneOf(o)}>
          {amountWords(o)}
        </span>
        {after && x.afterFils !== undefined ? (
          <span className="fin-op-after tnum" data-tone={x.afterFils < 0 ? 'bad' : undefined}>
            {plain(x.afterFils)}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/* ---------------- The owner's money ---------------- */

function OwnerTab({ v, data, onOp, onOwner, onReceive }: { v: ReportViewModel; data: FinanceData; onOp: (key: string) => void; onOwner: () => void; onReceive: () => void }) {
  const { t } = useTranslation();
  const r = v.r;
  const given = r.ops.filter(isAdvance);
  const givenFils = given.reduce((x, o) => x + o.amountFils, 0);
  const unconfirmed = r.ops.filter(mayBeAdvance);
  const direct = r.ops.filter((o) => o.holder === 'owner');
  const back = r.ops.filter((o) => o.type === 'cash_returned_to_owner');
  const cats = data.owner.categories.map((c) => data.lookups.incomeCats.get(c)?.nameEn ?? c).join(', ');
  return (
    <Stack gap="lg" data-fin-owner>
      <div className="fin-card">
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Box style={{ minWidth: 0 }}>
            <div className="fin-card-title">{t('fin.ui.ownerWho')}</div>
            <Text size="sm">{data.owner.confirmed ? [data.owner.name, data.owner.categories.length ? t('fin.ui.ownerRule', { cats }) : t('fin.ui.ownerNone')].filter(Boolean).join(' · ') : t('fin.ui.ownerUnset')}</Text>
          </Box>
          <Button size="compact-md" variant="default" onClick={onOwner} data-fin-owner-edit>
            {t('fin.ui.ownerEdit')}
          </Button>
        </Group>
        {data.owner.confirmed && data.owner.categories.length > 0 ? (
          <Button mt={12} fullWidth size="md" leftSection={<IconPlus size={18} />} onClick={onReceive} data-fin-receive-open>
            {t('fin.ui.receive')}
          </Button>
        ) : (
          <Text size="sm" c="dimmed" mt={8}>
            {t('fin.ui.receiveNeedsOwner')}
          </Text>
        )}
      </div>
      {unconfirmed.length > 0 && (
        <div className="fin-card fin-ask" data-fin-unconfirmed>
          <div className="fin-card-title">{t('fin.ui.maybeOwner')}</div>
          {unconfirmed.map((o) => (
            <OpLine key={o.key} x={v.ops.get(o.key)!} onOp={onOp} when="day" />
          ))}
        </div>
      )}
      {given.length ? (
        <div className="fin-card" data-fin-given>
          <div className="fin-card-title">
            {t('fin.doc.s2')} · <span className="tnum">{plain(givenFils)}</span>
          </div>
          {given.map((o) => (
            <OpLine key={o.key} x={v.ops.get(o.key)!} onOp={onOp} when="day" />
          ))}
        </div>
      ) : back.length ? null : (
        <EmptyState title={t('fin.doc.noAdvances')} />
      )}
      {back.length > 0 && (
        <div className="fin-card" data-fin-returned>
          <div className="fin-card-title">
            {t('fin.sum.returned')} · <span className="tnum">{plain(back.reduce((x, o) => x + o.amountFils, 0))}</span>
          </div>
          {back.map((o) => (
            <OpLine key={o.key} x={v.ops.get(o.key)!} onOp={onOp} when="day" />
          ))}
        </div>
      )}
      {direct.length > 0 && (
        <div className="fin-card" data-fin-direct>
          <div className="fin-card-title">{t('fin.doc.ownerDirectTitle')}</div>
          {direct.map((o) => (
            <OpLine key={o.key} x={v.ops.get(o.key)!} onOp={onOp} when="day" />
          ))}
        </div>
      )}
    </Stack>
  );
}

/* ---------------- Day by day ---------------- */

function DaysTab({ v, onOp }: { v: ReportViewModel; onOp: (key: string) => void }) {
  const { t } = useTranslation();
  const rows = v.r.flow.rows;
  if (!rows.length) return <EmptyState title={t('fin.ui.empty')} />;
  return (
    <Stack gap="md" data-fin-days>
      <CashFlow v={v} />
      {[...rows].reverse().map((row) =>
        row.kind === 'quiet' ? (
          <div key={`q${row.from}`} className="fin-quiet">
            <span>{row.days > 1 ? t('fin.doc.quietDays', { from: dmy(row.from), to: dmy(row.to) }) : `${dmy(row.from)} · ${t('fin.doc.quiet')}`}</span>
            <b className="tnum">{plain(row.balanceFils)}</b>
          </div>
        ) : (
          <DayCard key={row.day.date} d={row.day} v={v} onOp={onOp} />
        ),
      )}
    </Stack>
  );
}

/** The cash of the period from opening to closing, and at the end of each day (v1.116 — here, on its own tab; it stood on the overview). */
function CashFlow({ v }: { v: ReportViewModel }) {
  const { t } = useTranslation();
  const s = v.r.summary;
  const steps: WaterStep[] = [
    { label: t('fin.sum.opening'), fils: s.openingFils, tone: 'ink', kind: 'total' },
    ...(s.ownerCashFils ? [{ label: t('fin.line.owner'), fils: s.ownerCashFils, tone: 'in' as FinTone, kind: 'up' as const }] : []),
    ...(s.customerCashFils ? [{ label: t('fin.line.customers'), fils: s.customerCashFils, tone: 'in' as FinTone, kind: 'up' as const }] : []),
    ...(s.otherCashFils ? [{ label: t('fin.line.other_in'), fils: s.otherCashFils, tone: 'in' as FinTone, kind: 'up' as const }] : []),
    ...(s.spentFils ? [{ label: t('fin.sum.spent'), fils: s.spentFils, tone: 'out' as FinTone, kind: 'down' as const }] : []),
    ...(s.returnedFils ? [{ label: t('fin.line.returned'), fils: s.returnedFils, tone: 'move' as FinTone, kind: 'down' as const }] : []),
    ...(s.toBankFils ? [{ label: t('fin.line.transfer_out'), fils: s.toBankFils, tone: 'move' as FinTone, kind: 'down' as const }] : []),
    ...(s.adjustFils ? [{ label: t('fin.line.adjust'), fils: Math.abs(s.adjustFils), tone: 'warn' as FinTone, kind: s.adjustFils < 0 ? ('down' as const) : ('up' as const) }] : []),
    ...(s.countDiffFils ? [{ label: t('fin.line.count'), fils: Math.abs(s.countDiffFils), tone: (s.countDiffFils < 0 ? 'bad' : 'warn') as FinTone, kind: s.countDiffFils < 0 ? ('down' as const) : ('up' as const) }] : []),
    { label: t('fin.sum.remaining'), fils: s.closingFils, tone: s.closingFils < 0 ? 'bad' : 'ink', kind: 'total' },
  ];
  const balance = v.r.flow.rows.map((row) => (row.kind === 'day' ? { label: dmy(row.day.date).slice(0, 5), fils: row.day.closingFils } : { label: dmy(row.to).slice(0, 5), fils: row.balanceFils }));
  return (
    <div className="fin-cols fin-flow">
      <div className="fin-card">
        <div className="fin-card-title">{t('fin.doc.waterfall')}</div>
        <Waterfall steps={steps} />
      </div>
      {balance.length > 1 && (
        <div className="fin-card">
          <div className="fin-card-title">{t('fin.doc.balanceChart')}</div>
          <BalanceLine points={balance} />
        </div>
      )}
    </div>
  );
}

const IN_LINES = ['owner', 'customers', 'other_in', 'transfer_in'] as const;
const LINE_ORDER = ['owner', 'customers', 'other_in', 'transfer_in', 'parts', 'staff', 'workshop', 'credit_repay', 'returned', 'refunds', 'transfer_out'] as const;

function DayCard({ d, v, onOp }: { d: DayFlow; v: ReportViewModel; onOp: (key: string) => void }) {
  const { t } = useTranslation();
  const lang = v.lang;
  const weekday = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${d.date}T12:00:00Z`));
  const diff = d.counts.reduce((s, c) => s + c.diffFils, 0);
  const tone = d.status === 'reconciled' ? 'good' : d.status === 'shortage' ? 'bad' : d.status === 'not_counted' ? 'dim' : 'warn';
  // Closing — what the records say should be there; Actual and Difference — the count after the day's last operation.
  const final = d.final;
  return (
    <div className="fin-card fin-day" data-fin-day={d.date}>
      <div className="fin-day-head">
        <span className="fin-day-title">
          {dmy(d.date)} · {weekday}
        </span>
        <FinChip tone={tone}>
          {t(`fin.status.${d.status}`)}
          {diff ? ` ${signedPlain(diff)}` : ''}
        </FinChip>
      </div>
      <div className="fin-day-flow tnum">
        <span>
          {t('fin.col.opening')} <b>{plain(d.openingFils)}</b>
        </span>
        <span>
          {t('fin.col.closing')} <b data-tone={d.expectedFils < 0 ? 'bad' : undefined}>{plain(d.expectedFils)}</b>
        </span>
        {final ? (
          <span>
            {t('fin.col.actual')} <b>{plain(final.actualFils)}</b>
          </span>
        ) : null}
        {final?.diffFils ? (
          <span>
            {t('fin.col.difference')} <b data-tone={final.diffFils < 0 ? 'bad' : 'warn'}>{signedPlain(final.diffFils)}</b>
          </span>
        ) : null}
      </div>
      <div className="fin-day-lines">
        {LINE_ORDER.filter((l) => d.lines[l]).map((l) => (
          <div key={l} className="fin-day-line">
            <span>{t(`fin.line.${l}`)}</span>
            <b className="tnum" data-tone={(IN_LINES as readonly string[]).includes(l) ? 'in' : l === 'returned' || l === 'transfer_out' ? 'move' : 'out'}>
              {(IN_LINES as readonly string[]).includes(l) ? `+${plain(d.lines[l])}` : `−${plain(d.lines[l])}`}
            </b>
          </div>
        ))}
        {d.adjustFils ? (
          <div className="fin-day-line">
            <span>{t('fin.line.adjust')}</span>
            <b className="tnum" data-tone="warn">
              {signedPlain(d.adjustFils)}
            </b>
          </div>
        ) : null}
      </div>
      {d.lowFils !== undefined && (
        <div className="fin-day-note" data-tone="bad">
          {t('fin.fact.negative', { date: dmy(d.date), amount: signedPlain(d.lowFils) })}
        </div>
      )}
      <div className="fin-day-ops">
        {d.ops.map((x) => {
          const words = v.ops.get(x.op.key);
          return words ? <OpLine key={x.op.key} x={words} onOp={onOp} after /> : null;
        })}
      </div>
    </div>
  );
}

/* ---------------- What came in ---------------- */

/** «Пришло» (v1.167): every sum of it, by what it is — the card's own figure. */
function IncomeTab({ v, cats, onOp, of, onOf }: { v: ReportViewModel; cats: CarCategories; onOp: (key: string) => void; of: string | null; onOf: (of: MoneyGroup | undefined) => void }) {
  const { t } = useTranslation();
  const money = moneyOf(v.r.ops, cats);
  if (!money.in.length) return <EmptyState title={t('fin.ui.noOps')} />;
  const group = money.in.length > 1 ? money.in.find((g) => g.key === of) : undefined;
  const shown = v.r.ops.filter((o) => {
    const k = groupOf(o, cats);
    return group ? k === group.key : (IN_GROUPS as readonly string[]).includes(k ?? '');
  });
  return (
    <Stack gap="md" data-fin-income>
      {money.in.length > 1 && (
        <div className="chip-row fade-row">
          <button type="button" className="chip" data-active={!group} aria-pressed={!group} onClick={() => onOf(undefined)}>
            {t('fin.ui.all')}
          </button>
          {money.in.map((g) => (
            <button key={g.key} type="button" className="chip" data-active={group === g} aria-pressed={group === g} onClick={() => onOf(group === g ? undefined : g.key)} data-fin-of={g.key}>
              {t(`fin.money.${g.key}`)}
            </button>
          ))}
        </div>
      )}
      <div className="fin-total">
        <span>{t('fin.ui.incomeCount', { count: shown.length })}</span>
        <b className="tnum" data-tone="in">
          {plain(group ? group.fils : money.inFils)}
        </b>
      </div>
      <div className="fin-card fin-list">
        {shown.map((o) => {
          const x = v.ops.get(o.key)!;
          const car = [x.vehicle, x.order].filter(Boolean).join(' ');
          // (Its car first: «Оплата клиента» is every second line here.)
          const type = groupOf(o, cats) === 'shopBack' ? t('fin.money.shopBack') : x.type;
          return <OpLine key={o.key} x={car ? { ...x, type, what: car, vehicle: '', order: '' } : { ...x, type }} onOp={onOp} when="day" />;
        })}
      </div>
    </Stack>
  );
}

/* ---------------- Every expense ---------------- */

type MethodFilter = 'all' | 'cash' | 'card' | 'transfer' | 'cheque' | 'owner' | 'credit';

/**
 * `of` (v1.167) — one line of «Ушло», the same sum: money that went from the cash or the account (domain/monthMoney.ts `groupOf`). «Все» has more in
 * it — bought on credit, paid by the owner himself.
 */
function ExpensesTab({
  v,
  data,
  onOp,
  of,
  onOf,
  cat: askedCat,
  onCat,
}: {
  v: ReportViewModel;
  data: FinanceData;
  onOp: (key: string) => void;
  of: string | null;
  onOf: (of: MoneyGroup | undefined) => void;
  cat: string | null;
  onCat: (cat: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const [method, setMethod] = useState<MethodFilter>('all');
  const [noReceipt, setNoReceipt] = useState(false);
  const outs = v.r.ops.filter(isExpenseOp);
  const methodOf = (o: FinOp): MethodFilter => (o.holder === 'owner' ? 'owner' : o.holder === 'none' ? 'credit' : o.method === 'card' || o.method === 'transfer' || o.method === 'cheque' ? o.method : 'cash');
  const carsOf = useMemo(() => carCats(data), [data]);
  const isOf = (o: FinOp, k: MoneyGroup) => groupOf(o, carsOf) === k;
  const part = OUT_GROUPS.find((k) => k === of);
  // (The one asked for stands there in a month without it too: its zero is its own, not the month's.)
  const parts = OUT_GROUPS.filter((k) => k === part || outs.some((o) => isOf(o, k)));
  const within = part ? outs.filter((o) => isOf(o, part)) : outs;
  // (A category is a choice within «Все» or «Остальное»: in no other group is it seen.)
  const cat = askedCat && (!part || part === 'rest') && within.some((o) => o.categoryId === askedCat) ? askedCat : null;
  const shown = within.filter((o) => (method === 'all' || methodOf(o) === method) && (!cat || o.categoryId === cat) && (!noReceipt || (needsReceipt(o) && !o.receipt)));
  const methods = (['all', 'cash', 'card', 'transfer', 'cheque', 'owner', 'credit'] as MethodFilter[]).filter((m) => m === 'all' || m === method || within.some((o) => methodOf(o) === m));
  const catOptions = [...new Set(within.map((o) => o.categoryId).filter(Boolean) as string[])].map((id) => {
    const c = data.lookups.expenseCats.get(id);
    return { value: id, label: c ? expenseCatName(c, v.lang) : id };
  });
  const missing = within.filter((o) => needsReceipt(o) && !o.receipt).length;
  // Credit counted once: a repayment of a purchase on credit shown here too is not added again.
  // (A group holds only money that went: nothing in it is there twice — a voucher too.)
  const total = part ? { fils: shown.reduce((s, o) => s + o.amountFils, 0), repeatFils: 0 } : expenseTotal(shown);
  // What «Остальное» went on — over its list.
  const by = new Map<string, number>();
  if (part === 'rest' && method === 'all' && !cat && !noReceipt) for (const o of shown) if (o.categoryId) by.set(o.categoryId, (by.get(o.categoryId) ?? 0) + o.amountFils);
  const general = [...by].sort((a, b) => b[1] - a[1]);
  const methodWord = (m: MethodFilter) => (m === 'all' ? t('fin.ui.all') : m === 'owner' ? t('fin.holder.owner') : m === 'credit' ? t('fin.source.credit') : t(`fin.method.${m}`));
  if (!outs.length) return <EmptyState title={t('fin.doc.noExpenses')} />;
  return (
    <Stack gap="md" data-fin-expenses>
      <div className="fin-filters">
        <div className="chip-row fade-row" aria-label={t('fin.col.method')}>
          {methods.flatMap((m) => {
            const chip = (
              <button
                key={m}
                type="button"
                className="chip"
                data-active={method === m && !(part && m === 'all')}
                onClick={() => {
                  setMethod(m);
                  if (m === 'all') onOf(undefined);
                }}
                data-fin-method={m}
              >
                {methodWord(m)}
              </button>
            );
            if (m !== 'all') return [chip];
            return [
              chip,
              ...parts.map((k) => (
                <button key={k} type="button" className="chip" data-active={part === k} aria-pressed={part === k} onClick={() => {
                    // (A group of its own ways of paying, its own receipts: a choice made in another is not carried into it.)
                    setMethod('all');
                    setNoReceipt(false);
                    onOf(part === k ? undefined : k);
                  }} data-fin-of={k}>
                  {t(`fin.money.${k}`)}
                </button>
              )),
            ];
          })}
          {(missing > 0 || noReceipt) && (
            <button type="button" className="chip" data-active={noReceipt} onClick={() => setNoReceipt((n) => !n)} data-fin-no-receipt>
              <IconReceiptOff size={15} aria-hidden /> {t('fin.ui.noReceiptOnly')} · {missing}
            </button>
          )}
        </div>
        {catOptions.length > 1 && (!part || part === 'rest') && <Select data={catOptions} value={cat} onChange={(c) => onCat(c ?? undefined)} clearable placeholder={t('fin.ui.catAll')} aria-label={t('fin.col.category')} comboboxProps={{ withinPortal: true }} />}
      </div>
      {part ? null : <CreditBlock v={v} onOp={onOp} />}
      <div className="fin-total">
        <span>{t('fin.ui.expensesCount', { count: shown.length })}</span>
        <b className="tnum" data-tone="out">
          {plain(total.fils)}
        </b>
      </div>
      {total.repeatFils ? (
        <Text size="sm" c="dimmed" mt={-8} data-fin-credit-once>
          {t('fin.ui.creditOnce', { amount: plain(total.repeatFils) })}
        </Text>
      ) : null}
      {general.length > 1 && (
        <div className="fin-card" data-fin-general>
          <CategoryBars bars={general.map(([id, fils]) => ({ key: id, label: catOptions.find((x) => x.value === id)?.label ?? t('fin.line.workshop'), fils }))} onPick={onCat} />
        </div>
      )}
      <div className="fin-card fin-list">
        {shown.map((o) => {
          const x = v.ops.get(o.key)!;
          return <ExpenseLine key={o.key} x={x} onOp={onOp} />;
        })}
        {!shown.length && (
          <Text size="sm" c="dimmed" p="md">
            {t('fin.ui.noOps')}
          </Text>
        )}
      </div>
    </Stack>
  );
}

function ExpenseLine({ x, onOp }: { x: OpView; onOp: (key: string) => void }) {
  const { t } = useTranslation();
  const o = x.op;
  const missing = needsReceipt(o) && !o.receipt;
  return (
    <button type="button" className="fin-op-row" onClick={() => onOp(o.key)} data-fin-expense={o.key}>
      <span className="fin-op-when tnum">
        {dmy(o.date).slice(0, 5)}
        {o.time ? <small>{o.time}</small> : null}
      </span>
      <span className="fin-op-what">
        <span className="fin-op-title">{x.what || x.type}</span>
        <span className="fin-op-sub">{[x.category, x.method, [x.order, x.vehicle].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</span>
        {missing ? (
          <span className="fin-op-flag" data-tone="warn">
            {t('fin.status.noReceipt')}
          </span>
        ) : null}
      </span>
      <span className="fin-op-right">
        <span className="fin-op-sum tnum" data-tone={toneOf(o)}>
          −{plain(o.amountFils)}
        </span>
        {x.afterFils !== undefined ? <span className="fin-op-after tnum">{plain(x.afterFils)}</span> : null}
      </span>
    </button>
  );
}

/* ---------------- Reconciliation ---------------- */

function CountTab({ v, onOp }: { v: ReportViewModel; onOp: (key: string) => void }) {
  const { t } = useTranslation();
  const s = v.r.summary;
  const last = s.lastCount;
  const final = s.finalCount;
  // The end of the period: what the records say should be there, the count after the last operation, the difference.
  return (
    <Stack gap="lg" data-fin-count>
      <StatusLine v={v} />
      <div className="fin-kpis">
        <div className="fin-kpi" data-tone={s.expectedFils < 0 ? 'bad' : 'ink'} data-fin-expected>
          <span className="fin-kpi-label">{t('fin.sum.expected')}</span>
          <span className="fin-kpi-value tnum">{plain(s.expectedFils)}</span>
          <span className="fin-kpi-sub">{t('fin.sum.bookFigure')}</span>
        </div>
        <div className="fin-kpi" data-tone={final ? 'ink' : 'warn'} data-fin-actual>
          <span className="fin-kpi-label">{t('fin.sum.actual')}</span>
          <span className="fin-kpi-value tnum">{final ? plain(final.actualFils) : '—'}</span>
          <span className="fin-kpi-sub">{last ? t('fin.ui.counted', { when: `${dmy(last.op.date)} ${last.op.time ?? ''}`.trim() }) : t('fin.status.not_counted')}</span>
        </div>
        <div className="fin-kpi" data-tone={!final ? 'ink' : final.diffFils < 0 ? 'bad' : final.diffFils > 0 ? 'warn' : 'good'} data-fin-diff>
          <span className="fin-kpi-label">{t('fin.sum.diff')}</span>
          <span className="fin-kpi-value tnum">{final ? signedPlain(final.diffFils) : '—'}</span>
          {s.earlierCountFils ? <span className="fin-kpi-sub">{`${t('fin.wa.earlier')}: ${signedPlain(s.earlierCountFils)}`}</span> : null}
        </div>
        <div className="fin-kpi" data-tone={s.unexplainedFils ? 'warn' : 'ink'}>
          <span className="fin-kpi-label">{t('fin.sum.unreconciled')}</span>
          <span className="fin-kpi-value tnum">{plain(s.unexplainedFils)}</span>
        </div>
      </div>
      <div className="fin-card" data-fin-counts>
        <div className="fin-card-title">{t('fin.doc.counts')}</div>
        {v.r.counts.length ? (
          [...v.r.counts].reverse().map((c) => {
            const tone = c.status === 'reconciled' ? 'good' : c.status === 'shortage' ? 'bad' : c.status === 'surplus' ? 'warn' : 'warn';
            return (
              <button key={c.op.key} type="button" className="fin-count" onClick={() => onOp(c.op.key)} data-fin-count-row={c.op.key}>
                <span className="fin-count-head">
                  <span className="tnum">{`${dmy(c.op.date)} ${c.op.time ?? ''}`.trim()}</span>
                  <FinChip tone={tone}>{t(`fin.status.${c.status}`)}</FinChip>
                </span>
                <span className="fin-count-figs tnum">
                  <span>
                    {t('fin.col.expected')} <b>{plain(c.expectedFils)}</b>
                  </span>
                  <span>
                    {t('fin.col.actual')} <b>{plain(c.actualFils)}</b>
                  </span>
                  <span>
                    {t('fin.col.difference')}{' '}
                    <b data-tone={c.diffFils < 0 ? 'bad' : c.diffFils > 0 ? 'warn' : undefined}>{signedPlain(c.diffFils)}</b>
                  </span>
                </span>
                {c.why ? <span className="fin-op-sub">{c.why}</span> : c.status === 'explain' ? <span className="fin-op-flag" data-tone="warn">{t('fin.ui.explain')}</span> : null}
                {c.later ? (
                  <span className="fin-op-flag" data-tone="warn">
                    {t('fin.fact.countedLater', { count: c.later })}
                  </span>
                ) : null}
              </button>
            );
          })
        ) : (
          <Text size="sm" c="orange.8">
            {t('fin.doc.noCounts')}
          </Text>
        )}
      </div>
      {s.negative.length > 0 && (
        <div className="fin-card" data-fin-negative>
          <div className="fin-card-title" data-tone="bad">
            {t('fin.doc.negativeTitle')}
          </div>
          {s.negative.map((n) => (
            <div key={n.date} className="fin-day-line">
              <span>{dmy(n.date)}</span>
              <b className="tnum" data-tone="bad">
                {signedPlain(n.lowFils)}
              </b>
            </div>
          ))}
        </div>
      )}
      <div className="fin-card" data-fin-changes>
        <div className="fin-card-title">{t('fin.doc.changes')}</div>
        <Text size="xs" c="dimmed" mb={6}>
          {t('fin.doc.changesNote')}
        </Text>
        {v.changes.length ? (
          v.changes
            .slice()
            .reverse()
            .map((c) => (
              <div key={c.row.id} className="fin-change" data-fin-change={c.row.act}>
                <span className="fin-change-head">
                  <span className="tnum fin-dim">
                    {c.day} {c.time}
                  </span>
                  <FinChip tone={c.tone === 'bad' ? 'bad' : c.tone === 'warn' ? 'warn' : 'dim'}>{c.act}</FinChip>
                </span>
                <span className="fin-change-what">{c.record}</span>
                {c.detail ? <span className="fin-op-sub">{c.detail}</span> : null}
              </div>
            ))
        ) : (
          <Text size="sm" c="dimmed">
            {t('fin.doc.noChanges')}
          </Text>
        )}
      </div>
    </Stack>
  );
}
