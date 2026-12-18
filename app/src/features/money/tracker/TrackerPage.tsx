import { ActionIcon, Box, Button, Group, Select, SimpleGrid, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconChevronLeft, IconChevronRight, IconCircleCheck, IconFileExport, IconPlus, IconReceiptOff } from '@tabler/icons-react';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { dubaiDate, monthKey, shiftDay } from '../../../domain/dates';
import { advanceNumbers, isAdvance, mayBeAdvance, type FinOp } from '../../../domain/finance';
import { advancesOf, expenseTotal, isExpenseOp, needsReceipt, unlinkedFils, type Advance, type DayFlow, type Period } from '../../../domain/financeReport';
import { loadFinance, reportOf, type FinanceData } from '../../../services/finance';
import { dmy, opView, reportView, type OpView, type ReportViewModel } from '../../../services/financeDocs';
import { DateField, DayPill, MonthField } from '../../../ui/DateFields';
import { EmptyState, PageHeader, PageSkeleton, ScrollTabs } from '../../../ui/components';
import { useLang, useScreenLiveQuery } from '../../../ui/hooks';
import { holdKeyboard } from '../../../ui/keyboard';
import { LazySheet, SheetFor } from '../../../ui/lazy';
import { EntryDetails, useCategoryLabel } from '../LedgerTab';
import { BalanceLine, CategoryBars, UsedBar, Waterfall, type FinTone, type WaterStep } from './charts';
import { AdvanceSheet, amountWords, ExportSheet, FinChip, OpSheet, OwnerSheet, plain, ReceiveSheet, signedPlain, toneOf } from './sheets';
import './tracker.css';

/*
 * The Money Tracker (v1.96, the owner: «полноценная, прозрачная система финансовой отчётности… чтобы владелец без объяснений
 * понимал, сколько денег передал администратору, когда и каким способом, на что потрачены, какой остаток после каждой операции
 * и каждого дня»). One report of a period — a day, a week, a month, any days, or one advance — on five tabs: the overview (eight
 * figures, the cash from opening to closing, the summary in sentences), the owner's money (each advance and what it paid), the
 * cash day by day (every operation and the cash after it), every expense, and the reconciliation (the counts, the records
 * changed). What waits for a person — a type proposed, an advance not confirmed, a difference not explained — is said on top
 * and decided with one tap, undone with one. The same report makes the PDF, the workbook and the WhatsApp text
 * (services/financePdf.ts): what the screen shows, they say.
 */

type Tab = 'overview' | 'owner' | 'days' | 'expenses' | 'count';
type Kind = 'day' | 'week' | 'month' | 'custom';
const TABS: Tab[] = ['overview', 'owner', 'days', 'expenses', 'count'];
const KINDS: Kind[] = ['day', 'week', 'month', 'custom'];

const weekStart = (d: string) => shiftDay(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));
const monthEnd = (m: string) => {
  const [y, mm] = m.split('-').map(Number);
  return `${m}-${String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, '0')}`;
};

/** The days a period choice means — never past today. */
export function periodFor(kind: Kind, q: { day: string; month: string; from?: string; to?: string }, today: string): Period {
  const upTo = (d: string) => (d < today ? d : today);
  switch (kind) {
    case 'day':
      return { from: upTo(q.day), to: upTo(q.day) };
    case 'week': {
      const from = weekStart(upTo(q.day));
      return { from, to: upTo(shiftDay(from, 6)) };
    }
    case 'month':
      return { from: `${q.month}-01` < today ? `${q.month}-01` : `${today.slice(0, 7)}-01`, to: upTo(monthEnd(q.month)) };
    default: {
      const from = q.from ?? `${today.slice(0, 7)}-01`;
      const to = upTo(q.to ?? today);
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

export function MoneyTrackerPage() {
  const { t } = useTranslation();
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
        { replace: true },
      ),
    [setParams],
  );
  const today = dubaiDate();
  const tab = (TABS as string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'overview';
  const kind = (KINDS as string[]).includes(params.get('p') ?? '') ? (params.get('p') as Kind) : 'month';
  const day = params.get('d') || today;
  const month = params.get('m') || monthKey();
  const adv = params.get('adv') || undefined;
  const asked = periodFor(kind, { day, month, from: params.get('from') || undefined, to: params.get('to') || undefined }, today);

  const data = useScreenLiveQuery(() => loadFinance(), []);
  const r = useMemo(() => (data ? reportOf(data, adv ? { ...asked, advance: adv } : asked) : undefined), [data, asked.from, asked.to, adv]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = useMemo(() => (data && r ? reportView(data, r, lang) : undefined), [data, r, lang]);
  // Every advance with its money left (an operation of the period may be paid from an older one); every number, as the report.
  const advances = useMemo(() => (data ? advancesOf(data.ops, data.tags, { cash: data.cashStartFils, bank: data.cardStartFils }) : []), [data]);
  const allNo = useMemo(() => (data ? advanceNumbers(data.ops.filter((o) => isAdvance(o) || mayBeAdvance(o))) : new Map<string, string>()), [data]);
  const cats = useMemo(() => (data ? [...data.lookups.expenseCats.values()] : undefined), [data]);
  const label = useCategoryLabel(cats);

  const [opOpen, setOpOpen] = useState<string | null>(() => params.get('op'));
  const [record, setRecord] = useState<FinOp | null>(null);
  const [advOpen, setAdvOpen] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [owning, setOwning] = useState(false);

  const viewOf = useCallback(
    (key: string): OpView | undefined => {
      if (!data || !r || !v) return undefined;
      const known = v.ops.get(key);
      if (known) return known;
      const op = data.ops.find((o) => o.key === key);
      return op ? opView(op, 0, data, r, lang, allNo) : undefined;
    },
    [data, r, v, lang, allNo],
  );
  const openOp = useCallback((key: string) => setOpOpen(key), []);

  const periodTabs = (
    <div className="fin-period" data-fin-period>
      <ScrollTabs segmented mb="0" value={kind} onChange={(k) => set({ p: k, adv: undefined })} items={KINDS.map((k) => ({ value: k, label: t(`fin.period.${k}`) }))} />
      <div className="fin-period-pick">
        {kind === 'day' && (
          <Stepper onPrev={() => set({ d: shiftDay(asked.from, -1) })} onNext={asked.to < today ? () => set({ d: shiftDay(asked.from, 1) }) : undefined}>
            <DayPill value={asked.from} onChange={(d) => set({ d })} max={today} />
          </Stepper>
        )}
        {kind === 'week' && (
          <Stepper onPrev={() => set({ d: shiftDay(asked.from, -7) })} onNext={asked.to < today ? () => set({ d: shiftDay(asked.from, 7) }) : undefined}>
            <span className="fin-period-words tnum">
              {dmy(asked.from)} – {dmy(asked.to)}
            </span>
          </Stepper>
        )}
        {kind === 'month' && <MonthField value={month} onChange={(m) => set({ m })} />}
        {kind === 'custom' && (
          <SimpleGrid cols={2} spacing="sm" w="100%">
            <DateField label={t('fin.period.from')} value={asked.from} onChange={(d) => set({ from: d })} maxDate={today} />
            <DateField label={t('fin.period.to')} value={asked.to} onChange={(d) => set({ to: d })} maxDate={today} />
          </SimpleGrid>
        )}
      </div>
    </div>
  );

  const head = (
    <PageHeader
      back
      title={t('fin.title')}
      subtitle={v ? v.periodLine : undefined}
      right={
        <Button variant="default" radius="xl" size="compact-md" h={40} leftSection={<IconFileExport size={18} />} onClick={() => setExporting(true)} disabled={!v} data-fin-export-open>
          {t('fin.ui.export')}
        </Button>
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
  const opNow = opOpen ? data.ops.find((o) => o.key === opOpen) : undefined;
  const opWords = opNow ? viewOf(opNow.key) : undefined;
  const advNow = advOpen ? advances.find((a) => a.key === advOpen) : undefined;
  const exportPeriod = adv ? { ...r.period, advance: adv } : r.period;

  return (
    <div className="fin" data-fin-tab={tab}>
      {head}
      {r.advance ? (
        <div className="fin-adv-mode" data-fin-adv-mode>
          <span>{t('fin.ui.advanceMode', { no: r.advance.no })}</span>
          <Button size="compact-sm" variant="default" onClick={() => set({ adv: undefined })}>
            {t('fin.ui.backToPeriod')}
          </Button>
        </div>
      ) : (
        periodTabs
      )}
      <ScrollTabs value={tab} onChange={(x) => set({ tab: x })} items={TABS.map((x) => ({ value: x, label: t(`fin.tab.${x}`), count: x === 'overview' ? r.summary.proposals.length || undefined : undefined }))} />
      {tab === 'overview' && <Overview v={v} data={data} onOp={openOp} onOwner={() => setOwning(true)} onTab={(x) => set({ tab: x })} />}
      {tab === 'owner' && (
        <OwnerTab
          v={v}
          data={data}
          onOp={openOp}
          onAdvance={setAdvOpen}
          onOwner={() => setOwning(true)}
          onReceive={() => {
            holdKeyboard();
            setReceiving(true);
          }}
        />
      )}
      {tab === 'days' && <DaysTab v={v} onOp={openOp} />}
      {tab === 'expenses' && <ExpensesTab v={v} data={data} onOp={openOp} />}
      {tab === 'count' && <CountTab v={v} onOp={openOp} />}

      <SheetFor value={opNow && opWords ? { op: opNow, x: opWords } : null}>
        {(it, o) => (
          <OpSheet
            opened={o}
            onClose={() => setOpOpen(null)}
            op={it.op}
            x={it.x}
            data={data}
            advances={advances}
            onRecord={
              it.op.entry
                ? () => {
                    setRecord(it.op);
                    setOpOpen(null);
                  }
                : undefined
            }
          />
        )}
      </SheetFor>
      <SheetFor value={record?.entry ?? null}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={cats} onClose={() => setRecord(null)} />}</SheetFor>
      <SheetFor value={advNow ?? null}>
        {(a, o) => (
          <AdvanceSheet
            opened={o}
            onClose={() => setAdvOpen(null)}
            a={a}
            lines={viewOf}
            onOp={(key) => {
              setAdvOpen(null);
              setOpOpen(key);
            }}
            onReport={() => {
              setAdvOpen(null);
              set({ adv: a.key, tab: 'owner' });
            }}
          />
        )}
      </SheetFor>
      <LazySheet opened={exporting}>{(o) => <ExportSheet opened={o} onClose={() => setExporting(false)} period={exportPeriod} data={data} />}</LazySheet>
      <LazySheet opened={receiving}>{(o) => <ReceiveSheet opened={o} onClose={() => setReceiving(false)} />}</LazySheet>
      <LazySheet opened={owning}>{(o) => <OwnerSheet opened={o} onClose={() => setOwning(false)} data={data} />}</LazySheet>
    </div>
  );
}

function Stepper({ onPrev, onNext, children }: { onPrev: () => void; onNext?: () => void; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <Group gap={6} wrap="nowrap" className="fin-stepper">
      <ActionIcon variant="default" radius="xl" size={40} aria-label={t('fin.ui.prev')} onClick={onPrev}>
        <IconChevronLeft size={18} />
      </ActionIcon>
      {children}
      <ActionIcon variant="default" radius="xl" size={40} aria-label={t('fin.ui.next')} onClick={onNext} disabled={!onNext}>
        <IconChevronRight size={18} />
      </ActionIcon>
    </Group>
  );
}

/* ---------------- Overview ---------------- */

function Overview({ v, data, onOp, onOwner, onTab }: { v: ReportViewModel; data: FinanceData; onOp: (key: string) => void; onOwner: () => void; onTab: (t: Tab) => void }) {
  const { t } = useTranslation();
  const r = v.r;
  const s = r.summary;
  const tiles: { label: string; fils: number; tone: FinTone; sub?: string; go?: Tab }[] = [
    { label: t('fin.sum.opening'), fils: s.openingFils, tone: 'ink' },
    { label: t('fin.sum.ownerFunds'), fils: s.ownerCashFils + s.ownerBankFils, tone: 'in', sub: s.ownerBankFils ? t('fin.sum.cashBank', { cash: plain(s.ownerCashFils), bank: plain(s.ownerBankFils) }) : undefined, go: 'owner' },
    { label: t('fin.sum.customerCash'), fils: s.customerCashFils, tone: 'in', go: 'days' },
    { label: t('fin.sum.spent'), fils: s.spentFils, tone: 'out', go: 'expenses' },
    { label: t('fin.sum.returned'), fils: s.returnedFils, tone: 'move', go: 'owner' },
    { label: t('fin.sum.remaining'), fils: s.closingFils, tone: s.closingFils < 0 ? 'bad' : 'ink', sub: s.finalCount ? t('fin.sum.countedAt', { date: dmy(s.finalCount.op.date) }) : t('fin.sum.bookFigure'), go: 'count' },
    { label: t('fin.sum.credit'), fils: s.outstandingCreditFils, tone: s.outstandingCreditFils ? 'warn' : 'ink' },
    { label: t('fin.sum.unreconciled'), fils: s.unexplainedFils, tone: s.unexplainedFils || !s.lastCount ? 'warn' : 'ink', sub: s.lastCount ? t('fin.sum.countedAt', { date: dmy(s.lastCount.op.date) }) : t('fin.status.not_counted'), go: 'count' },
  ];
  const also = [
    s.otherCashFils ? { label: t('fin.sum.otherCash'), text: `+${plain(s.otherCashFils)}`, tone: 'in' as FinTone } : null,
    s.toBankFils ? { label: t('fin.line.transfer_out'), text: `−${plain(s.toBankFils)}`, tone: 'move' as FinTone } : null,
    s.adjustFils ? { label: t('fin.line.adjust'), text: signedPlain(s.adjustFils), tone: 'warn' as FinTone } : null,
    s.countDiffFils ? { label: t('fin.line.count'), text: signedPlain(s.countDiffFils), tone: (s.countDiffFils < 0 ? 'bad' : 'warn') as FinTone } : null,
  ].filter(Boolean) as { label: string; text: string; tone: FinTone }[];
  // The arithmetic, said: opening + in − out ± corrections ± count differences = closing.
  const equation = [
    plain(s.openingFils),
    `+ ${plain(s.ownerCashFils)}`,
    `+ ${plain(s.customerCashFils)}`,
    s.otherCashFils ? `+ ${plain(s.otherCashFils)}` : '',
    `− ${plain(s.spentFils)}`,
    `− ${plain(s.returnedFils)}`,
    s.toBankFils ? `− ${plain(s.toBankFils)}` : '',
    s.adjustFils ? `${s.adjustFils < 0 ? '−' : '+'} ${plain(Math.abs(s.adjustFils))}` : '',
    s.countDiffFils ? `${s.countDiffFils < 0 ? '−' : '+'} ${plain(Math.abs(s.countDiffFils))}` : '',
    `= ${plain(s.closingFils)}`,
  ]
    .filter(Boolean)
    .join(' ');
  const steps: WaterStep[] = [
    { label: t('fin.sum.opening'), fils: s.openingFils, tone: 'ink', kind: 'total' },
    { label: t('fin.line.owner'), fils: s.ownerCashFils, tone: 'in', kind: 'up' },
    { label: t('fin.line.customers'), fils: s.customerCashFils, tone: 'in', kind: 'up' },
    ...(s.otherCashFils ? [{ label: t('fin.line.other_in'), fils: s.otherCashFils, tone: 'in' as FinTone, kind: 'up' as const }] : []),
    { label: t('fin.sum.spent'), fils: s.spentFils, tone: 'out', kind: 'down' },
    { label: t('fin.line.returned'), fils: s.returnedFils, tone: 'move', kind: 'down' },
    ...(s.toBankFils ? [{ label: t('fin.line.transfer_out'), fils: s.toBankFils, tone: 'move' as FinTone, kind: 'down' as const }] : []),
    ...(s.adjustFils ? [{ label: t('fin.line.adjust'), fils: Math.abs(s.adjustFils), tone: 'warn' as FinTone, kind: s.adjustFils < 0 ? ('down' as const) : ('up' as const) }] : []),
    ...(s.countDiffFils ? [{ label: t('fin.line.count'), fils: Math.abs(s.countDiffFils), tone: (s.countDiffFils < 0 ? 'bad' : 'warn') as FinTone, kind: s.countDiffFils < 0 ? ('down' as const) : ('up' as const) }] : []),
    { label: t('fin.sum.remaining'), fils: s.closingFils, tone: s.closingFils < 0 ? 'bad' : 'ink', kind: 'total' },
  ];
  const balance = r.flow.rows.map((row) => (row.kind === 'day' ? { label: dmy(row.day.date).slice(0, 5), fils: row.day.closingFils } : { label: dmy(row.to).slice(0, 5), fils: row.balanceFils }));
  const catName = (id: string) => {
    const c = data.lookups.expenseCats.get(id);
    return c ? (v.lang === 'ru' ? c.nameRu : c.nameEn) || c.nameEn : t('fin.line.workshop');
  };
  const bars = r.spend.slice(0, 8).map((c) => ({ label: catName(c.id), fils: c.fils }));
  const proposals = s.proposals;
  return (
    <Stack gap="lg" className="fin-cols" data-fin-overview>
      <div className="fin-col">
        <StatusLine v={v} />
        {!data.owner.confirmed && <OwnerQuestion data={data} onOwner={onOwner} />}
        {proposals.length > 0 && (
          <div className="fin-card" data-fin-proposals>
            <div className="fin-card-title">
              {t('fin.ui.needs')} · {proposals.length}
            </div>
            {proposals.slice(0, 6).map((o) => (
              <OpLine key={o.key} x={v.ops.get(o.key)!} onOp={onOp} when="day" note={t(`fin.why.${o.proposal!.why}`, { cat: v.ops.get(o.key)?.category ?? '' })} />
            ))}
          </div>
        )}
        <div className="fin-kpis" data-fin-kpis>
          {tiles.map((k) => (
            <button key={k.label} type="button" className="fin-kpi" data-tone={k.tone} onClick={k.go ? () => onTab(k.go!) : undefined} disabled={!k.go}>
              <span className="fin-kpi-label">{k.label}</span>
              <span className="fin-kpi-value tnum">{plain(k.fils)}</span>
              {k.sub ? <span className="fin-kpi-sub">{k.sub}</span> : null}
            </button>
          ))}
        </div>
        {also.length > 0 && (
          <div className="fin-also">
            <span className="fin-dim">{t('fin.doc.also')}</span>
            {also.map((a) => (
              <span key={a.label}>
                {a.label}{' '}
                <b className="tnum" data-tone={a.tone}>
                  {a.text}
                </b>
              </span>
            ))}
          </div>
        )}
        <div className="fin-equation tnum" aria-label={t('fin.ui.equation')}>
          <span className="fin-dim">{t('fin.ui.equation')}</span>
          <span>{equation}</span>
        </div>
        <div className="fin-card">
          <div className="fin-card-title">{t('fin.xl.story')}</div>
          <ul className="fin-story" data-fin-story>
            {v.story.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className="fin-col">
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
        {bars.length > 0 && (
          <div className="fin-card">
            <div className="fin-card-title">{t('fin.doc.byCategory')}</div>
            <CategoryBars bars={bars} />
          </div>
        )}
        <CreditBlock v={v} onOp={onOp} />
      </div>
    </Stack>
  );
}

function StatusLine({ v }: { v: ReportViewModel }) {
  const { t } = useTranslation();
  const s = v.r.summary;
  // Short: the verdict, then each reason on its own line.
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  return (
    <div className="fin-status" data-ok={s.fullyReconciled || undefined} data-fin-status>
      {s.fullyReconciled ? <IconCircleCheck size={20} aria-hidden /> : <IconAlertTriangle size={20} aria-hidden />}
      <div>
        <span>{s.fullyReconciled ? t('fin.status.fully') : t('fin.status.notFully')}</span>
        {!s.fullyReconciled && (
          <ul className="fin-status-why">
            {s.notReconciled.map((w) => (
              <li key={w}>{cap(t(`fin.fact.why.${w}`))}</li>
            ))}
          </ul>
        )}
      </div>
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

function CreditBlock({ v, onOp }: { v: ReportViewModel; onOp: (key: string) => void }) {
  const { t } = useTranslation();
  const cr = v.r.credit;
  if (!cr.creditors.length && !cr.ops.length) return null;
  return (
    <div className="fin-card" data-fin-credit>
      <div className="fin-card-title">{t('fin.ui.creditTitle')}</div>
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
  );
}

/* ---------------- One line of an operation ---------------- */

function OpLine({ x, onOp, when = 'time', note, after }: { x: OpView; onOp: (key: string) => void; when?: 'time' | 'day'; note?: string; after?: boolean }) {
  const { t } = useTranslation();
  const o = x.op;
  if (!x) return null;
  const sub = [x.type !== x.what ? x.type : '', o.method !== 'cash' && o.method !== 'none' ? x.method : '', [x.order, x.vehicle].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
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

function OwnerTab({ v, data, onOp, onAdvance, onOwner, onReceive }: { v: ReportViewModel; data: FinanceData; onOp: (key: string) => void; onAdvance: (key: string) => void; onOwner: () => void; onReceive: () => void }) {
  const { t } = useTranslation();
  const r = v.r;
  const confirmed = r.advances.filter((a) => a.confirmed);
  const unconfirmed = r.ops.filter(mayBeAdvance);
  const direct = r.ops.filter((o) => o.holder === 'owner');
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
          <div className="fin-card-title">{t('fin.doc.unconfirmedTitle')}</div>
          {unconfirmed.map((o) => (
            <OpLine key={o.key} x={v.ops.get(o.key)!} onOp={onOp} when="day" />
          ))}
        </div>
      )}
      <div>
        <div className="group-title">{t('fin.ui.advances')}</div>
        {confirmed.length ? (
          <div className="fin-advances">
            {confirmed.map((a) => (
              <AdvanceCard key={a.key} a={a} onOpen={() => onAdvance(a.key)} />
            ))}
          </div>
        ) : (
          <EmptyState title={t('fin.doc.noAdvances')} />
        )}
      </div>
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

function AdvanceCard({ a, onOpen }: { a: Advance; onOpen: () => void }) {
  const { t } = useTranslation();
  const tone = a.status === 'over' ? 'bad' : a.status === 'used' ? 'dim' : 'good';
  return (
    <button type="button" className="fin-adv" onClick={onOpen} data-fin-adv={a.no}>
      <span className="fin-adv-head">
        <b>{a.no}</b>
        <FinChip tone={tone}>{t(`fin.status.${a.status}`)}</FinChip>
      </span>
      <span className="fin-adv-sub">{[dmy(a.op.date), a.op.time, t(`fin.method.${a.op.method}`), a.purpose].filter(Boolean).join(' · ')}</span>
      <span className="fin-adv-figs">
        <span>
          <span className="fin-dim">{t('fin.col.amount')}</span>
          <b className="tnum" data-tone="in">
            {plain(a.amountFils)}
          </b>
        </span>
        <span>
          <span className="fin-dim">{t('fin.col.spent')}</span>
          <b className="tnum" data-tone="out">
            {plain(a.spentFils)}
          </b>
        </span>
        <span>
          <span className="fin-dim">{t('fin.col.returned')}</span>
          <b className="tnum" data-tone="move">
            {plain(a.returnedFils)}
          </b>
        </span>
        <span>
          <span className="fin-dim">{t('fin.col.left')}</span>
          <b className="tnum" data-tone={a.balanceFils < 0 ? 'bad' : undefined}>
            {plain(a.balanceFils)}
          </b>
        </span>
      </span>
      <UsedBar bp={a.usedBp} text={`${Math.round(a.usedBp / 100)}% ${t('fin.col.used').toLowerCase()}`} />
    </button>
  );
}

/* ---------------- Day by day ---------------- */

function DaysTab({ v, onOp }: { v: ReportViewModel; onOp: (key: string) => void }) {
  const { t } = useTranslation();
  const rows = v.r.flow.rows;
  if (!rows.length) return <EmptyState title={t('fin.ui.empty')} />;
  return (
    <Stack gap="md" data-fin-days>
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

/* ---------------- Every expense ---------------- */

type MethodFilter = 'all' | 'cash' | 'card' | 'transfer' | 'cheque' | 'owner' | 'credit';
type SourceFilter = 'all' | 'advance' | 'unallocated' | 'owner' | 'credit';

function ExpensesTab({ v, data, onOp }: { v: ReportViewModel; data: FinanceData; onOp: (key: string) => void }) {
  const { t } = useTranslation();
  const [method, setMethod] = useState<MethodFilter>('all');
  const [source, setSource] = useState<SourceFilter>('all');
  const [cat, setCat] = useState<string | null>(null);
  const [noReceipt, setNoReceipt] = useState(false);
  const outs = v.r.ops.filter(isExpenseOp);
  const methodOf = (o: FinOp): MethodFilter => (o.holder === 'owner' ? 'owner' : o.holder === 'none' ? 'credit' : o.method === 'card' || o.method === 'transfer' || o.method === 'cheque' ? o.method : 'cash');
  const sourceOf = (o: FinOp): SourceFilter => (o.holder === 'owner' ? 'owner' : o.holder === 'none' ? 'credit' : o.funds.length ? 'advance' : 'unallocated');
  const shown = outs.filter((o) => (method === 'all' || methodOf(o) === method) && (source === 'all' || sourceOf(o) === source) && (!cat || o.categoryId === cat) && (!noReceipt || (needsReceipt(o) && !o.receipt)));
  const methods = (['all', 'cash', 'card', 'transfer', 'cheque', 'owner', 'credit'] as MethodFilter[]).filter((m) => m === 'all' || outs.some((o) => methodOf(o) === m));
  const sources = (['all', 'advance', 'unallocated', 'owner', 'credit'] as SourceFilter[]).filter((x) => x === 'all' || outs.some((o) => sourceOf(o) === x));
  const catOptions = [...new Set(outs.map((o) => o.categoryId).filter(Boolean) as string[])].map((id) => {
    const c = data.lookups.expenseCats.get(id);
    return { value: id, label: c ? (v.lang === 'ru' ? c.nameRu : c.nameEn) || c.nameEn : id };
  });
  const missing = outs.filter((o) => needsReceipt(o) && !o.receipt).length;
  // Credit counted once: a repayment of a purchase on credit shown here too is not added again.
  const total = expenseTotal(shown);
  const methodWord = (m: MethodFilter) => (m === 'all' ? t('fin.ui.all') : m === 'owner' ? t('fin.holder.owner') : m === 'credit' ? t('fin.source.credit') : t(`fin.method.${m}`));
  const sourceWord = (x: SourceFilter) => (x === 'all' ? t('fin.ui.sourceAll') : x === 'advance' ? t('fin.ui.fromAdvances') : x === 'unallocated' ? t('fin.status.unallocated') : x === 'owner' ? t('fin.source.owner') : t('fin.source.credit'));
  if (!outs.length) return <EmptyState title={t('fin.doc.noExpenses')} />;
  return (
    <Stack gap="md" data-fin-expenses>
      <div className="fin-filters">
        <div className="chip-row fade-row" aria-label={t('fin.col.method')}>
          {methods.map((m) => (
            <button key={m} type="button" className="chip" data-active={method === m} onClick={() => setMethod(m)} data-fin-method={m}>
              {methodWord(m)}
            </button>
          ))}
        </div>
        <div className="chip-row fade-row" aria-label={t('fin.col.source')}>
          {sources.map((x) => (
            <button key={x} type="button" className="chip" data-active={source === x} onClick={() => setSource(x)} data-fin-source={x}>
              {sourceWord(x)}
            </button>
          ))}
          {missing > 0 && (
            <button type="button" className="chip" data-active={noReceipt} onClick={() => setNoReceipt((n) => !n)} data-fin-no-receipt>
              <IconReceiptOff size={15} aria-hidden /> {t('fin.ui.noReceiptOnly')} · {missing}
            </button>
          )}
        </div>
        {catOptions.length > 1 && <Select data={catOptions} value={cat} onChange={setCat} clearable placeholder={t('fin.ui.catAll')} aria-label={t('fin.col.category')} comboboxProps={{ withinPortal: true }} />}
      </div>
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
  const unlinked = o.holder === 'cash_box' || o.holder === 'bank' ? unlinkedFils(o) : 0;
  return (
    <button type="button" className="fin-op-row" onClick={() => onOp(o.key)} data-fin-expense={o.key}>
      <span className="fin-op-when tnum">
        {dmy(o.date).slice(0, 5)}
        {o.time ? <small>{o.time}</small> : null}
      </span>
      <span className="fin-op-what">
        <span className="fin-op-title">{x.what || x.type}</span>
        <span className="fin-op-sub">{[x.category, x.method, [x.order, x.vehicle].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</span>
        <span className="fin-op-sub" data-tone={o.funds.length ? undefined : unlinked && o.holder !== 'owner' ? 'warn' : undefined}>
          {x.source}
        </span>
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
