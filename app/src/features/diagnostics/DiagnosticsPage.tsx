import { Stack, Switch } from '@mantine/core';
import { IconStethoscope } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { dubaiDate } from '../../domain/dates';
import { diagMatches, diagTime, diagTitle, isHistory } from '../../domain/scanDiag';
import { getScannerPrefs, loadDiags, saveScannerPrefs, type DiagRow } from '../../services/scanDiags';
import type { ScannerPrefs } from '../../domain/types';
import { Fold } from '../../ui/Fold';
import { useCalmQuery } from '../../ui/calmQuery';
import { EmptyState, FormRow, List, ListRow, PageHeader, PageSkeleton, RowGroup, SearchField } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { usePhone } from '../../ui/hooks';
import { useMoreRows } from '../../ui/moreRows';

/*
 * «Диагностика» (v1.102): every session of the garage's LAUNCH scanner — found by VIN, plate, make and model or a fault code; with or
 * without codes; not linked to a car or job; by day. A session is opened as its own screen (car, units, codes, compare, job).
 */

type Filter = 'all' | 'codes' | 'clean' | 'unlinked' | 'today' | 'week';

export function DiagnosticsPage() {
  const { t } = useTranslation();
  const phone = usePhone();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const data = useCalmQuery(['scanDiags', 'scanLinks', 'vehicles', 'orders'], () => loadDiags(), [], 600);
  const prefs = useCalmQuery(['settings'], () => getScannerPrefs(), [], 600);
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filter>('all');
  const [setup, setSetup] = useState(false);
  useEffect(() => {
    const open = params.get('open');
    if (open) nav(`/diagnostics/${open}`, { replace: true });
  }, [params, nav]);
  const today = dubaiDate();
  const weekAgo = Date.now() - 7 * 86_400_000;
  const keep = (r: DiagRow) => {
    if (prefs && !prefs.history && isHistory(r.d)) return false;
    if (f === 'codes' && !r.d.dtcs.length) return false;
    if (f === 'clean' && r.d.dtcs.length) return false;
    if (f === 'unlinked' && (r.link?.orderId || (r.link?.vehicleId && !r.link.choose))) return false;
    if (f === 'today' && dubaiDate(new Date(diagTime(r.d)).toISOString()) !== today) return false;
    if (f === 'week' && diagTime(r.d) < weekAgo) return false;
    return diagMatches(r.d, q, r.plate);
  };
  const found = (data ?? []).filter(keep);
  const more = useMoreRows(found.length, `${q}|${f}`);
  if (!data) return <PageSkeleton />;
  const filters: Filter[] = ['all', 'codes', 'clean', 'unlinked', 'today', 'week'];
  return (
    <>
      <PageHeader back={phone} title={t('scan.title')} />
      <Stack gap="md" data-scan-page={data.length}>
        {!!data.length && <SearchField value={q} onChange={setQ} placeholder={t('scan.search')} />}
        {!!data.length && (
          <div className="chip-row fade-row" data-scan-filters>
            {filters.map((k) => (
              <button key={k} type="button" className="chip" data-active={f === k} data-scan-filter={k} onClick={() => (haptic('selection'), setF(k))}>
                {t(`scan.filter.${k}`)}
              </button>
            ))}
          </div>
        )}
        {!data.length && (
          <EmptyState icon={IconStethoscope} title={t('scan.none')}>
            {t('scan.noneHint')}
          </EmptyState>
        )}
        {!!data.length && !found.length && <EmptyState title={t('scan.nothingFound')} />}
        {!!found.length && (
          <List>
            {found.slice(0, more.limit).map((r) => (
              <ListRow
                key={r.d.id}
                data-route={`/diagnostics/${r.d.id}`}
                onClick={() => nav(`/diagnostics/${r.d.id}`)}
                title={diagTitle(r.d)}
                subtitle={[r.d.vin ?? t('scan.noVin'), r.d.startedRaw, r.job ? t('scan.jobNo', { no: r.job.number }) : r.link?.choose ? t('scan.chooseJob') : r.link?.newCar ? t('scan.newCar') : ''].filter(Boolean).join(' · ')}
                right={<span className={r.d.dtcs.length ? 'scan-count scan-count-bad' : 'scan-count'}>{r.d.dtcs.length ? t('scan.codes', { count: r.d.dtcs.length }) : t('scan.noCodes')}</span>}
                chevron
              />
            ))}
          </List>
        )}
        {more.more()}
        {prefs && (
          <RowGroup>
            <FormRow label={t('scan.prefs.title')} chevron onClick={() => setSetup((x) => !x)} />
            <Fold open={setup}>
              <Prefs p={prefs} />
            </Fold>
          </RowGroup>
        )}
      </Stack>
    </>
  );
}

const SWITCHES: (keyof Omit<ScannerPrefs, 'unit'>)[] = ['autoLink', 'drafts', 'autoMileage', 'autoJob', 'history', 'notify'];

function Prefs({ p }: { p: Required<ScannerPrefs> }) {
  const { t } = useTranslation();
  return (
    <div data-scan-prefs>
      {SWITCHES.map((k) => (
        <FormRow key={k} label={t(`scan.prefs.${k}`)}>
          <Switch checked={p[k]} onChange={(e) => void saveScannerPrefs({ [k]: e.currentTarget.checked })} aria-label={t(`scan.prefs.${k}`)} />
        </FormRow>
      ))}
      <FormRow label={t('scan.prefs.unit')}>
        <div className="chip-row">
          {(['km', 'mi', 'unknown'] as const).map((u) => (
            <button key={u} type="button" className="chip" data-active={p.unit === u} onClick={() => void saveScannerPrefs({ unit: u })}>
              {t(`scan.prefs.units.${u}`)}
            </button>
          ))}
        </div>
      </FormRow>
    </div>
  );
}
