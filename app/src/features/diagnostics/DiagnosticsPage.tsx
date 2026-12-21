import { ActionIcon, Modal, SegmentedControl, Stack, Switch } from '@mantine/core';
import { IconAdjustmentsHorizontal, IconStethoscope } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { dubaiDate } from '../../domain/dates';
import { diagCar, diagDay, diagMatches, diagTime, isHistory } from '../../domain/scanDiag';
import type { ScannerPrefs } from '../../domain/types';
import { getScannerPrefs, loadDiags, loadScanner, saveScannerPrefs, type DiagRow } from '../../services/scanDiags';
import { useCalmQuery } from '../../ui/calmQuery';
import { EmptyState, FormRow, List, PageHeader, PageSkeleton, RowGroup, SearchField } from '../../ui/components';
import { DataTable, type Column } from '../../ui/DataTable';
import { haptic } from '../../ui/haptics';
import { usePhone } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { useMoreRows } from '../../ui/moreRows';
import { CodesPill, DiagRowView, LinkWords, useScannerLine, useWhen } from './DiagParts';

/*
 * «Диагностика» (v1.102; v1.103 — its design): every session of the garage's LAUNCH scanner. A phone — the board's rows by day
 * («Сегодня», «Вчера», …), each with the model's photo, the car and its time, the plate or the VIN's end, the codes as a pill and
 * its job; a PC — one table. Over them: the scanner's state, the search (VIN, plate, make, model, a code) and the filters with their
 * counts. The settings — a window from the head.
 */

type Filter = 'all' | 'codes' | 'clean' | 'unlinked' | 'today' | 'week';
const FILTERS: Filter[] = ['all', 'codes', 'unlinked', 'today', 'week', 'clean'];

export function DiagnosticsPage() {
  const { t } = useTranslation();
  const phone = usePhone();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const data = useCalmQuery(['scanDiags', 'scanLinks', 'vehicles', 'orders'], () => loadDiags(), [], 600);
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
  // The days of the rows drawn so far, in their order.
  const days: [string, DiagRow[]][] = [];
  for (const r of found.slice(0, more.limit)) {
    const d = diagDay(r.d);
    if (days.at(-1)?.[0] === d) days.at(-1)![1].push(r);
    else days.push([d, [r]]);
  }
  const cols: Column<DiagRow>[] = [
    { key: 'when', label: t('scan.col.when'), cell: (r) => when.full(r.d), sort: (r) => diagTime(r.d), desc: true, nowrap: true, muted: true, width: 190 },
    { key: 'car', label: t('scan.col.car'), cell: (r) => <span className="scan-cell-car">{diagCar(r.d).name}{diagCar(r.d).year ? <span className="dim"> · {diagCar(r.d).year}</span> : null}</span>, sort: (r) => diagCar(r.d).name },
    { key: 'vin', label: 'VIN', cell: (r) => <span className="scan-vin">{r.d.vin ?? '—'}</span>, sort: (r) => r.d.vin ?? '', nowrap: true, width: 210 },
    { key: 'codes', label: t('scan.codesTitle'), cell: (r) => <CodesPill n={r.d.dtcs.length} />, sort: (r) => r.d.dtcs.length, desc: true, width: 140, nowrap: true },
    { key: 'job', label: t('scan.job'), cell: (r) => <LinkWords r={r} />, sort: (r) => r.job?.number ?? 0, desc: true, width: 160, nowrap: true },
  ];

  return (
    <>
      <PageHeader back={phone} title={t('scan.title')} subtitle={scannerLine(scanner)} right={settings} />
      <Stack gap="sm" data-scan-page={data.length}>
        {!!shown.length && (
          <>
            <SearchField value={q} onChange={setQ} placeholder={t('scan.search')} />
            <div className="chip-row fade-row" data-scan-filters>
              {FILTERS.map((k) => (
                <button key={k} type="button" className="chip" data-active={f === k} data-scan-filter={k} onClick={() => (haptic('selection'), setF(k))}>
                  {t(`scan.filter.${k}`)}
                  {k !== 'all' && <span className="chip-count tnum">{counts[k]}</span>}
                </button>
              ))}
            </div>
          </>
        )}
        {!shown.length && (
          <EmptyState icon={IconStethoscope} title={t('scan.none')}>
            {t('scan.noneHint')}
          </EmptyState>
        )}
        {!!shown.length && !found.length && <EmptyState title={t('scan.nothingFound')} />}
        {!!found.length &&
          (phone ? (
            <div className="scan-days">
              {days.map(([day, rows]) => (
                <section key={day} data-scan-day={day}>
                  <div className="scan-day-head">
                    <span>{when.day(rows[0].d)}</span>
                    <span className="tnum">{rows.length}</span>
                  </div>
                  <List className="mini-list">
                    {rows.map((r) => (
                      <DiagRowView key={r.d.id} r={r} when={when.time(r.d)} onOpen={() => nav(`/diagnostics/${r.d.id}`)} />
                    ))}
                  </List>
                </section>
              ))}
              {more.more()}
            </div>
          ) : (
            <DataTable rows={found} columns={cols} rowKey={(r) => r.d.id} onRow={(r) => nav(`/diagnostics/${r.d.id}`)} rowRoute={(r) => `/diagnostics/${r.d.id}`} initialSort={{ key: 'when', dir: -1 }} sortId="scanDiags" label={t('scan.title')} page />
          ))}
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
