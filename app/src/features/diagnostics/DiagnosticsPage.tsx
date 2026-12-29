import { ActionIcon, Modal, SegmentedControl, Stack, Switch } from '@mantine/core';
import { IconAdjustmentsHorizontal, IconStethoscope } from '@tabler/icons-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { dubaiDate } from '../../domain/dates';
import { diagDay, diagMatches, diagTime, isHistory } from '../../domain/scanDiag';
import type { ScannerPrefs } from '../../domain/types';
import { getScannerPrefs, loadDiags, loadScanner, saveScannerPrefs, type DiagRow } from '../../services/scanDiags';
import { useCalmQuery } from '../../ui/calmQuery';
import { EmptyState, FormRow, List, PageHeader, PageSkeleton, RowGroup, SearchField } from '../../ui/components';
import { DataTable, type Column, type TableSection } from '../../ui/DataTable';
import { haptic } from '../../ui/haptics';
import { usePhone } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { useMoreRows } from '../../ui/moreRows';
import { DiagCarCell, DiagCodesCell, DiagJobCell, DiagRowView, useScannerLine, useWhen } from './DiagParts';

/*
 * «Диагностика» (v1.102; v1.103 — its design): every session of the garage's LAUNCH scanner. A phone — the board's rows by day
 * («Сегодня», «Вчера», …), each with the model's photo, the car and its time, the plate or the VIN's end, the codes as a pill and
 * its job; a PC (v1.135, the owner's note №159: «уродливый список, переделай») — the same by days in a table of three things a row: the
 * car (photo, plate, VIN), its codes by name, its job and customer; half a window — the phone's rows. Over them: the scanner's state, the search (VIN, plate, make, model, a code) and the filters with their
 * counts. The settings — a window from the head.
 */

type Filter = 'all' | 'codes' | 'clean' | 'unlinked' | 'today' | 'week';
const FILTERS: Filter[] = ['all', 'codes', 'unlinked', 'today', 'week', 'clean'];

export function DiagnosticsPage() {
  const { t } = useTranslation();
  const phone = usePhone();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const data = useCalmQuery(['scanDiags', 'scanLinks', 'vehicles', 'orders', 'customers'], () => loadDiags(), [], 600);
  const prefs = useCalmQuery(['settings'], () => getScannerPrefs(), [], 600);
  const scanner = useCalmQuery(['scanners'], () => loadScanner(), [], 2000);
  const scannerLine = useScannerLine();
  const when = useWhen();
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filter>('all');
  const [setup, setSetup] = useState(false);
  useEffect(() => {
    const open = params.get('open');
    if (open) nav(`/diagnostics/${open}`, { replace: true });
  }, [params, nav]);

  const shown = useMemo(() => (data ?? []).filter((r) => !prefs || prefs.history || !isHistory(r.d)), [data, prefs]);
  const today = dubaiDate();
  const weekAgo = Date.now() - 7 * 86_400_000;
  // «Без заказа» — a fresh scan with no job; history brought in later is not work waiting.
  const unlinked = (r: DiagRow) => !r.job && !isHistory(r.d);
  const is: Record<Filter, (r: DiagRow) => boolean> = {
    all: () => true,
    codes: (r) => r.d.dtcs.length > 0,
    clean: (r) => !r.d.dtcs.length,
    unlinked,
    today: (r) => diagDay(r.d) === today,
    week: (r) => diagTime(r.d) >= weekAgo,
  };
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((k) => [k, shown.filter(is[k]).length])) as Record<Filter, number>, [shown, today]);
  const found = useMemo(() => shown.filter((r) => is[f](r) && diagMatches(r.d, q, r.plate)), [shown, f, q, today]);
  const more = useMoreRows(found.length, `${q}|${f}`);
  if (!data) return <PageSkeleton />;

  const settings = (
    <ActionIcon variant="light" size="lg" radius="xl" aria-label={t('scan.prefs.title')} onClick={() => setSetup(true)} data-scan-settings>
      <IconAdjustmentsHorizontal size={20} />
    </ActionIcon>
  );
  const byDay = (list: DiagRow[]) => {
    const out: [string, DiagRow[]][] = [];
    for (const r of list) {
      const d = diagDay(r.d);
      if (out.at(-1)?.[0] === d) out.at(-1)![1].push(r);
      else out.push([d, [r]]);
    }
    return out;
  };
  const open = (r: DiagRow) => nav(`/diagnostics/${r.d.id}`);
  const head = (rows: DiagRow[]) => (
    <>
      <span>{when.day(rows[0].d)}</span>
      <span className="tnum">{rows.length}</span>
    </>
  );
  // The days of the rows drawn so far, in their order.
  const list = () => (
    <div className="scan-days">
      {byDay(found.slice(0, more.limit)).map(([day, rows]) => (
        <section key={day} data-scan-day={day}>
          <div className="scan-day-head">{head(rows)}</div>
          <List className="mini-list">
            {rows.map((r) => (
              <DiagRowView key={r.d.id} r={r} when={when.time(r.d)} onOpen={() => open(r)} />
            ))}
          </List>
        </section>
      ))}
      {more.more()}
    </div>
  );
  const table = () => {
    const cols: Column<DiagRow>[] = [
      { key: 'car', label: t('scan.col.car'), cell: (r) => <DiagCarCell r={r} />, width: '40%' },
      { key: 'codes', label: t('scan.codesTitle'), cell: (r) => <DiagCodesCell r={r} /> },
      { key: 'job', label: t('scan.job'), cell: (r) => <DiagJobCell r={r} />, width: '20%' },
      { key: 'when', label: t('scan.col.time'), cell: (r) => when.time(r.d), align: 'right', nowrap: true, muted: true, width: 88 },
    ];
    // (whole: the table draws them as it is scrolled, a day's count is of all of its rows)
    const sections: TableSection<DiagRow>[] = byDay(found).map(([day, rows]) => ({
      key: day,
      rows,
      head: (
        <span className="scan-day-line" data-scan-day={day}>
          {head(rows)}
        </span>
      ),
    }));
    // (another filter — another table: it starts from its first rows)
    return <DataTable key={`${q}|${f}`} sections={sections} columns={cols} rowKey={(r) => r.d.id} onRow={open} rowRoute={(r) => `/diagnostics/${r.d.id}`} label={t('scan.title')} page />;
  };
  const search = <SearchField value={q} onChange={setQ} placeholder={t('scan.search')} />;
  const chips = (
    <div className="chip-row fade-row" data-scan-filters>
      {FILTERS.map((k) => (
        <button key={k} type="button" className="chip" data-active={f === k} data-scan-filter={k} onClick={() => (haptic('selection'), setF(k))}>
          {t(`scan.filter.${k}`)}
          {k !== 'all' && <span className="chip-count tnum">{counts[k]}</span>}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <PageHeader back={phone} title={t('scan.title')} subtitle={scannerLine(scanner)} right={settings} />
      <Stack gap="sm" data-scan-page={data.length}>
        {!!shown.length &&
          (phone ? (
            <>
              {search}
              {chips}
            </>
          ) : (
            <div className="scan-tools">
              {search}
              {chips}
            </div>
          ))}
        {!shown.length && (
          <EmptyState icon={IconStethoscope} title={t('scan.none')}>
            {t('scan.noneHint')}
          </EmptyState>
        )}
        {!!shown.length && !found.length && <EmptyState title={t('scan.nothingFound')} />}
        {!!found.length && (phone ? list() : <ByWidth narrow={list} wide={table} />)}
      </Stack>
      <LazySheet opened={setup}>
        {(o) => (
          <Modal opened={o} onClose={() => setSetup(false)} title={t('scan.prefs.title')}>
            {prefs && <Prefs p={prefs} />}
          </Modal>
        )}
      </LazySheet>
    </>
  );
}

/** Half a window (the PC's twin screens, a small one): a table of four columns has no room there — the phone's rows. */
const TABLE_FROM = 900;
function ByWidth({ narrow, wide }: { narrow: () => ReactNode; wide: () => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [is, setIs] = useState<'narrow' | 'wide'>();
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // (no width — the PC's tab is behind: the list stays as it was, with its place)
    const see = (w: number) => w > 0 && setIs(w < TABLE_FROM ? 'narrow' : 'wide');
    see(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => see(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return <div ref={box}>{is && (is === 'narrow' ? narrow() : wide())}</div>;
}

const SWITCHES: (keyof Omit<ScannerPrefs, 'unit' | 'lang'>)[] = ['autoLink', 'drafts', 'autoMileage', 'autoJob', 'history', 'notify'];

function Prefs({ p }: { p: Required<ScannerPrefs> }) {
  const { t } = useTranslation();
  return (
    <Stack gap="md" data-scan-prefs>
      <RowGroup mt={0}>
        {SWITCHES.map((k) => (
          <FormRow key={k} label={t(`scan.prefs.${k}`)}>
            <Switch checked={p[k]} onChange={(e) => void saveScannerPrefs({ [k]: e.currentTarget.checked })} aria-label={t(`scan.prefs.${k}`)} data-scan-pref={k} />
          </FormRow>
        ))}
      </RowGroup>
      <div>
        <div className="group-title">{t('scan.prefs.unit')}</div>
        <SegmentedControl
          fullWidth
          value={p.unit}
          onChange={(v) => void saveScannerPrefs({ unit: v as ScannerPrefs['unit'] })}
          data={(['km', 'mi', 'unknown'] as const).map((u) => ({ value: u, label: t(`scan.prefs.units.${u}`) }))}
        />
      </div>
    </Stack>
  );
}
