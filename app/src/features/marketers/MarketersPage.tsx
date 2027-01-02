import { ActionIcon, Button, Modal } from '@mantine/core';
import { IconChevronDown, IconPlus, IconSpeakerphone, IconUserPlus } from '@tabler/icons-react';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { customerFace } from '../../domain/customerName';
import { dubaiDate, formatDate, monthKey } from '../../domain/dates';
import type { Brought, BroughtCustomer } from '../../domain/marketers';
import { keepTogether } from '../../domain/nbsp';
import { formatPhone } from '../../domain/phone';
import type { CustomerSource, Marketer } from '../../domain/types';
import { freeCustomers, putMarketersBack, setMarketer, type FreeCustomer } from '../../services/marketers';
import { loadBrought, loadBroughtWho, type BroughtWho } from '../../services/marketerMoney';
import { REPORT_TABLES } from '../../services/report';
import { useCalmQuery } from '../../ui/calmQuery';
import { EmptyState, List, ListRow, Money, NotFound, PageHeader, PageSkeleton, PersonAvatar, PlateText, ScrollTabs, SearchField, undoToast } from '../../ui/components';
import { MonthField } from '../../ui/DateFields';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useScreenLiveQuery } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { useMoreRows } from '../../ui/moreRows';
import { MarketerEdit } from './Marketer';
import './marketers.css';

/*
 * «Маркетологи» in the money (v1.172, the owner, 02/01/2027: «в финансах чтобы мог посмотреть, сколько мои клиенты принесли прибыли»): each
 * one's customers' profit in a month, a year, all the time — and the garage's own beside them. A tap — the customers, a tap on one — the jobs
 * it came from. The profit is «Инвойсы»'s: what was paid less what the cars cost (domain/marketers.ts).
 */

type Span = 'month' | 'year' | 'all';
const SPANS: Span[] = ['month', 'year', 'all'];
const GARAGE = 'garage';

/** The days of the address: `p` — a month, its year, all the time; `m` — the month. */
function useSpan() {
  const [params, setParams] = useSearchParams();
  const today = dubaiDate();
  const p = params.get('p') as Span;
  const span: Span = SPANS.includes(p) ? p : 'month';
  const m = params.get('m') ?? '';
  const month = /^\d{4}-\d{2}$/.test(m) ? m : monthKey();
  const year = month.slice(0, 4);
  const [from, to] = span === 'month' ? [`${month}-01`, `${month}-31`] : span === 'year' ? [`${year}-01-01`, `${year}-12-31`] : ['2000-01-01', '2999-12-31'];
  const set = (patch: Record<string, string>) => setParams((q) => (Object.entries(patch).forEach(([k, v]) => q.set(k, v)), q), { replace: true, state: window.history.state?.usr });
  return { span, month, year, from, to, today, set, query: `?p=${span}&m=${month}` };
}
type SpanNow = ReturnType<typeof useSpan>;

function SpanPicker({ s }: { s: SpanNow }) {
  const { t } = useTranslation();
  return (
    <div className="mk-span" data-mk-span={s.span}>
      <ScrollTabs segmented mb="0" value={s.span} onChange={(p) => s.set({ p })} items={SPANS.map((k) => ({ value: k, label: k === 'year' ? s.year : t(`marketer.span.${k}`) }))} />
      {s.span === 'month' && <MonthField value={s.month} onChange={(m) => s.set({ m })} />}
    </div>
  );
}

const TABLES = [...REPORT_TABLES, 'customers', 'marketers'];
const useBrought = (s: SpanNow) => useCalmQuery(TABLES, () => loadBrought(s.from, s.to, s.today), [s.from, s.to, s.today], 1000);

const tone = (fils: number) => (fils < 0 ? 'red' : undefined);

function Waits({ fils }: { fils: number }) {
  const { t } = useTranslation();
  return fils > 0 ? (
    <span className="mk-sub tnum" data-mk-due={fils}>
      {t('marketer.waits')} <Money fils={fils} bare />
    </span>
  ) : null;
}

export function MarketersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const s = useSpan();
  const data = useBrought(s);
  const [adding, setAdding] = useState(false);
  const add = <MarketerEdit opened={adding} onClose={() => setAdding(false)} />;
  const head = (
    <PageHeader
      back="/money"
      title={t('marketer.title')}
      right={
        <ActionIcon variant="default" size={40} radius="xl" aria-label={t('marketer.add')} onClick={() => setAdding(true)} data-marketer-add>
          <IconPlus size={22} stroke={2.2} />
        </ActionIcon>
      }
    />
  );
  if (!data) return <>{head}<PageSkeleton /></>;
  if (!data.marketers.length)
    return (
      <>
        {head}
        <EmptyState icon={IconSpeakerphone} title={t('marketer.none')} action={<Button onClick={() => setAdding(true)}>{t('marketer.add')}</Button>} />
        {add}
      </>
    );
  const words = (r: Brought) => [t('debt.clientsN', { count: r.customers.length }), r.fresh ? t('marketer.fresh', { count: r.fresh }) : ''].filter(Boolean).map(keepTogether).join(' · ');
  return (
    <div className="mk" data-marketers>
      {head}
      <SpanPicker s={s} />
      <List>
        {data.rows.map((r) => {
          const name = r.id ? data.marketers.find((m) => m.id === r.id)!.name : t('marketer.garage');
          const to = `/money/marketers/${r.id ?? GARAGE}${s.query}`;
          return (
            <ListRow
              key={r.id ?? GARAGE}
              data-route={to}
              onClick={() => navigate(to)}
              chevron
              left={<PersonAvatar name={r.id ? name : ''} company={!r.id} muted={!r.id} size={44} />}
              title={name}
              subtitle={words(r)}
              right={
                <span className="mk-right" data-mk-row={r.id ?? GARAGE} data-fils={r.profit}>
                  <Money fils={r.profit} bare fw={600} c={tone(r.profit)} />
                  <Waits fils={r.due} />
                </span>
              }
            />
          );
        })}
      </List>
      {add}
    </div>
  );
}

/** A customer: who, how many jobs, what they left; open — those jobs. */
function CustomerRow({ x, who, open, onOpen }: { x: BroughtCustomer; who?: BroughtWho; open: boolean; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const c = who?.customers.get(x.customerId);
  const face = c && customerFace(c, who?.cars.get(c.id) ?? []);
  // (not read yet — nothing said, rather than «Без имени» for a moment)
  const title = !face ? (who?.asked.has(x.customerId) ? t('customer.noName') : '\u00a0') : 'name' in face ? face.name : 'plate' in face ? <PlateText plate={face.plate} size="sm" /> : formatPhone(face.phone);
  const sub = [x.jobs.length ? t('marketer.jobs', { count: x.jobs.length }) : '', c?.source ? t(`source.${c.source}`) : '', x.fresh ? t('marketer.isNew') : ''].filter(Boolean).join(' · ');
  return (
    <div className="mk-customer" data-open={open || undefined}>
      <button type="button" className="mk-row tap" aria-expanded={open} onClick={() => onOpen(x.customerId)} data-mk-customer={x.customerId} data-fils={x.profit}>
        <span className="mk-what">
          <span className="mk-name">{title}</span>
          {sub && <span className="mk-sub">{sub}</span>}
        </span>
        <span className="mk-right">
          {(x.jobs.length > 0 || !x.due) && <Money fils={x.profit} bare fw={600} c={tone(x.profit)} />}
          <Waits fils={x.due} />
        </span>
        <IconChevronDown size={18} className="mk-chev" aria-hidden />
      </button>
      <Fold open={open}>
        <div className="mk-jobs">
          {x.jobs.map((j) => (
            <button key={j.orderId} type="button" className="mk-job tap" data-route={`/orders/${j.orderId}`} onClick={() => navigate(`/orders/${j.orderId}`)} data-mk-job={j.orderId}>
              <span className="mk-what">
                <span>{who?.titles.get(j.orderId) || j.number}</span>
                <span className="mk-sub tnum">{`${formatDate(j.day)} · ${j.number}`}</span>
                {j.noCost > 0 && (
                  <span className="mk-sub" data-tone="warn">
                    {t('report.flag.noCost')}
                  </span>
                )}
              </span>
              <span className="mk-right">
                <Money fils={j.profit} bare fw={600} c={tone(j.profit)} />
                <span className="mk-sub tnum">
                  <Money fils={j.received} bare /> − <Money fils={j.spent} bare />
                </span>
              </span>
            </button>
          ))}
          <button type="button" className="mk-card tap" data-route={`/customers/${x.customerId}`} onClick={() => navigate(`/customers/${x.customerId}`)}>
            {t('job.carTab.page')}
          </button>
        </div>
      </Fold>
    </div>
  );
}

export function MarketerPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const s = useSpan();
  const data = useBrought(s);
  const row = data?.rows.find((r) => (r.id ?? GARAGE) === id);
  const marketer = data?.marketers.find((m) => m.id === id);
  const ids = useMemo(() => row?.customers.map((c) => c.customerId) ?? [], [row]);
  const jobIds = useMemo(() => row?.customers.flatMap((c) => c.jobs.map((j) => j.orderId)) ?? [], [row]);
  const who = useCalmQuery(['customers', 'vehicles', 'orders'], () => loadBroughtWho(ids, jobIds), [ids.join(), jobIds.join()], 1000);
  const [source, setSourceOnly] = useState<CustomerSource>();
  const [open, setOpen] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState(false);
  const toggle = useCallback((c: string) => setOpen((o) => (o === c ? undefined : c)), []);
  const sources = useMemo(() => {
    const n = new Map<CustomerSource, number>();
    for (const c of ids) {
      const x = who?.customers.get(c)?.source;
      if (x) n.set(x, (n.get(x) ?? 0) + 1);
    }
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [ids, who]);
  // (the chip gone with other days — the whole list again)
  const only = sources.some(([k]) => k === source) ? source : undefined;
  const shown = (row?.customers ?? []).filter((c) => !only || who?.customers.get(c.customerId)?.source === only);
  const drawn = useMoreRows(shown.length, `${id} ${s.query} ${only ?? ''}`, 20);
  if (!data) return <><PageHeader back="/money/marketers" title={t('marketer.title')} /><PageSkeleton /></>;
  // (one hidden with nothing in these days has no row — the page stays, empty)
  if (!marketer && id !== GARAGE) return data.marketers.length || data.whole ? <NotFound /> : <Navigate to="/money/marketers" replace />;
  const add = (f: (c: BroughtCustomer) => number) => shown.reduce((n, c) => n + f(c), 0);
  const profit = add((c) => c.profit);
  return (
    <div className="mk" data-marketer={id}>
      <PageHeader
        back={`/money/marketers${s.query}`}
        title={marketer?.name ?? t('marketer.garage')}
        right={
          marketer && (
            <Button variant="default" radius="xl" size="compact-md" h={40} leftSection={<IconUserPlus size={18} />} onClick={() => setPicking(true)} data-mk-pick>
              {t('marketer.clients')}
            </Button>
          )
        }
      />
      <SpanPicker s={s} />
      <div className="mk-total">
        <span className="mk-big" data-mk-total={profit}>
          <Money fils={profit} display bare c={tone(profit)} />
        </span>
        <span className="mk-sub tnum">
          <Money fils={add((c) => c.received)} bare /> − <Money fils={add((c) => c.spent)} bare />
        </span>
        <Waits fils={add((c) => c.due)} />
      </div>
      {sources.length > 0 && (
        <div className="chip-row fade-row" data-own-swipe>
          {sources.map(([k, n]) => (
            <button key={k} type="button" className="chip" data-active={only === k} aria-pressed={only === k} onClick={() => setSourceOnly(only === k ? undefined : k)} data-mk-source={k}>
              {`${t(`source.${k}`)} · ${n}`}
            </button>
          ))}
        </div>
      )}
      {shown.length ? (
        <div className="mk-list">
          {shown.slice(0, drawn.limit).map((c) => (
            <CustomerRow key={c.customerId} x={c} who={who} open={open === c.customerId} onOpen={toggle} />
          ))}
          {drawn.more()}
        </div>
      ) : (
        <EmptyState title={t('marketer.empty')} action={marketer && <Button onClick={() => setPicking(true)}>{t('marketer.mark')}</Button>} />
      )}
      {marketer && (
        <>
          <Button variant="subtle" color="gray" mt="md" onClick={() => setEditing(true)} data-mk-edit>
            {t('common.edit')}
          </Button>
          <MarketerEdit opened={editing} marketer={marketer} onClose={() => setEditing(false)} />
          <LazySheet opened={picking}>{(o) => <PickCustomers opened={o} marketer={marketer} onClose={() => setPicking(false)} />}</LazySheet>
        </>
      )}
    </div>
  );
}

/** The customers nobody is written down for: those of this marketer are ticked, all at once (the owner: «Отмечу списком»). */
function PickCustomers({ opened, marketer, onClose }: { opened: boolean; marketer: Marketer; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const all = useScreenLiveQuery(() => freeCustomers(), []);
  const [q, setQ] = useState('');
  const [on, setOn] = useState<ReadonlySet<string>>(new Set());
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return all ?? [];
    const digits = s.replace(/\D/g, '').replace(/^0+/, '');
    const hit = ({ c, cars }: FreeCustomer) =>
      [c.name, c.companyName ?? '', ...cars.flatMap((v) => [v.make, v.model])].some((x) => x.toLowerCase().includes(s)) || (digits.length >= 2 && (c.phone.includes(digits) || cars.some((v) => v.plate.number.includes(digits))));
    return (all ?? []).filter(hit);
  }, [all, q]);
  const drawn = useMoreRows(list.length, q, 20);
  // (marked meanwhile on another device — no longer here: not counted, not written over)
  const picked = (all ?? []).filter((x) => on.has(x.c.id)).map((x) => x.c.id);
  const toggle = (id: string) => {
    haptic('selection');
    setOn((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  const save = () =>
    run(async () => {
      const was = await setMarketer(picked, marketer.id, 'first');
      haptic('success');
      onClose();
      undoToast(`${marketer.name} · ${t('debt.clientsN', { count: was.length })}`, t('common.undo'), () => void putMarketersBack(was));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={marketer.name} size="lg">
      <div data-mk-picker>
        <SearchField value={q} onChange={setQ} placeholder={t('customer.searchPlaceholder')} />
        {all && !list.length && <EmptyState title={q ? t('search.noResults') : t('marketer.allMarked')} />}
        <List>
          {list.slice(0, drawn.limit).map(({ c, cars, visits }) => {
            const face = customerFace(c, cars);
            const yes = on.has(c.id);
            return (
              <ListRow
                key={c.id}
                onClick={() => toggle(c.id)}
                selected={yes}
                left={<span className="mk-tick" data-on={yes || undefined} role="checkbox" aria-checked={yes} data-mk-tick={c.id} />}
                title={!face ? t('customer.noName') : 'name' in face ? face.name : 'plate' in face ? <PlateText plate={face.plate} size="sm" /> : formatPhone(face.phone)}
                subtitle={[cars.slice(0, 2).map((v) => [v.make, v.model].filter(Boolean).join(' ')).filter(Boolean).join(', '), visits ? t('marketer.jobs', { count: visits }) : ''].filter(Boolean).join(' · ')}
              />
            );
          })}
        </List>
        {drawn.more()}
      </div>
      <div className="sheet-footer">
        <Button size="lg" fullWidth loading={busy} disabled={!picked.length} onClick={() => void save()} data-mk-save>
          {picked.length ? `${t('marketer.pin')} · ${picked.length}` : t('marketer.pin')}
        </Button>
      </div>
    </Modal>
  );
}
