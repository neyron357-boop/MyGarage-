import { Button, Group, Stack, Text } from '@mantine/core';
import { IconCopy } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { carOf, compareDiags, diagTime, diagTitle, dtcState, dtcText, mileageKm, mileageOf, type ScanComparison } from '../../domain/scanDiag';
import type { ScanDiag, ScanDtc } from '../../domain/types';
import { openPdf } from '../../services/documents';
import { getScannerPrefs, linkDiag, loadDiag, scanDiagPdf, settleScanDiags, takeMileageByHand, undoLink } from '../../services/scanDiags';
import { syncNow } from '../../services/sync/engine';
import { useCalmQuery } from '../../ui/calmQuery';
import { copyText } from '../../ui/clipboard';
import { EmptyState, FormRow, List, ListRow, PageHeader, PageSkeleton, RowGroup, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { usePhone } from '../../ui/hooks';
import { notifications } from '@mantine/notifications';

/*
 * One scanner diagnostic (v1.102): the car as LAUNCH and its VIN_INFO said it, the units checked and every code with LAUNCH's own
 * description and status; its job (linked by its VIN, or chosen here); the car's other sessions and a comparison Before → After.
 */

export function DiagnosticPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const phone = usePhone();
  const nav = useNavigate();
  const data = useCalmQuery(['scanDiags', 'scanLinks', 'vehicles', 'orders'], () => loadDiag(id), [id], 400);
  const prefs = useCalmQuery(['settings'], () => getScannerPrefs(), [], 600);
  const [pickJob, setPickJob] = useState(false);
  const [before, setBefore] = useState<string | null>(null);
  if (data === undefined) return <PageSkeleton />;
  if (!data) return <EmptyState title={t('err.notFound')} />;
  const { row, others, carJobs } = data;
  const d = row.d;
  const c = carOf(d);
  const unit = prefs?.unit ?? 'unknown';
  const m = mileageOf(d.vehicle?.mileage, unit);
  const km = mileageKm(m);
  const earlier = others.filter((o) => diagTime(o) <= diagTime(d));
  const beforeDiag = (before ? others.find((o) => o.id === before) : earlier[0]) ?? null;
  const toast = (key: string) => notifications.show({ message: t(key), autoClose: 2000 });

  const link = async (orderId?: string, vehicleId?: string) => {
    const was = await linkDiag(d.id, { orderId, vehicleId });
    setPickJob(false);
    haptic('success');
    undoToast(t('scan.linked'), t('common.undo'), () => void undoLink(d.id, was));
  };
  const share = async () => {
    const pdf = await scanDiagPdf(d.id);
    const text = dtcText(d);
    const nav2 = navigator as Navigator & { canShare?: (x: ShareData) => boolean };
    const file = pdf ? new File([pdf.blob], pdf.filename, { type: 'application/pdf' }) : undefined;
    if (file && nav2.canShare?.({ files: [file], text })) await navigator.share({ files: [file], text }).catch(() => undefined);
    else if (navigator.share) await navigator.share({ text }).catch(() => undefined);
    else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };

  return (
    <>
      <PageHeader back title={diagTitle(d)} eyebrow={d.startedRaw ?? undefined} />
      <Stack gap="sm" data-scan-diag={d.id}>
        <RowGroup mt={0}>
          <FormRow label="VIN">
            <span style={{ fontFamily: 'ui-monospace, monospace' }}>{d.vin ?? d.vehicle?.vin ?? t('scan.noVin')}</span>
            {d.vin && (
              <button type="button" className="chip" data-scan-copy-vin style={{ marginInlineStart: 8 }} onClick={() => void copyText(d.vin!).then(() => toast('scan.copied'))}>
                <IconCopy size={14} />
              </button>
            )}
          </FormRow>
          {!d.vin && d.vehicle?.vin?.trim() ? <FormRow label={t('scan.vinDoubt')}>{d.vehicle.vin}</FormRow> : null}
          <FormRow label={t('scan.make')}>{c.make || '—'}</FormRow>
          <FormRow label={t('scan.model')}>{c.model || '—'}</FormRow>
          <FormRow label={t('scan.year')}>{c.year.raw || '—'}{c.year.kind === 'range' || c.year.kind === 'from' ? ` · ${t('scan.yearRange')}` : ''}</FormRow>
          <FormRow label={t('scan.engine')}>{c.engine || '—'}</FormRow>
          <FormRow label={t('scan.displacement')}>{c.displacement || '—'}</FormRow>
          <FormRow label={t('scan.cylinders')}>{c.cylinders || '—'}</FormRow>
          <FormRow label={t('scan.mileage')}>
            {m.raw ? `${m.raw}${m.unit !== 'unknown' ? ` ${t(`scan.unit.${m.unit}`)}` : ''}` : '—'}
            {m.doubt && m.doubt !== 'empty' ? <Text span c="orange" fz={13}> · {t(`scan.doubt.${m.doubt}`)}</Text> : null}
          </FormRow>
          {c.plate ? <FormRow label={t('scan.plate')}>{c.plate}</FormRow> : null}
          <FormRow label={t('scan.date')}>{d.startedRaw ?? '—'}</FormRow>
          <FormRow label={t('scan.units')}>{d.systems.length}</FormRow>
          <FormRow label={t('scan.codesTitle')}>{d.dtcs.length}</FormRow>
        </RowGroup>

        <RowGroup title={t('scan.job')}>
          {row.job ? (
            <FormRow label={t('scan.jobNo', { no: row.job.number })} chevron onClick={() => nav(`/orders/${row.job!.id}`)}>
              {row.link?.by === 'auto' ? t('scan.byVin') : t('scan.byHand')}
            </FormRow>
          ) : (
            <FormRow label={row.car ? `${row.car.make} ${row.car.model}` : row.link?.newCar ? t('scan.newCar') : t('scan.unlinked')}>
              {row.link?.choose ? t('scan.chooseJob') : ''}
            </FormRow>
          )}
          {km !== undefined && row.job && row.link?.mileageTaken !== km && (
            <FormRow label={t('scan.takeMileage', { km })} chevron onClick={() => void takeMileageByHand(d.id, km).then(() => toast('scan.mileageTaken'))} />
          )}
        </RowGroup>
        <Group gap="xs" wrap="wrap" data-scan-actions>
          {row.car && (
            <Button variant="light" onClick={() => setPickJob((x) => !x)} data-scan-link>
              {t('scan.linkJob')}
            </Button>
          )}
          <Button variant="light" onClick={() => nav(row.car ? `/orders/new?vehicleId=${row.car.id}` : `/orders/new?scan=${d.id}`)} data-scan-new-job>
            {t('scan.newJob')}
          </Button>
          <Button variant="light" onClick={() => void scanDiagPdf(d.id).then((f) => f && openPdf(f))} data-scan-pdf>
            {t('scan.pdf')}
          </Button>
          <Button variant="light" onClick={() => void share()} data-scan-share>
            {t('scan.share')}
          </Button>
          <Button variant="light" onClick={() => void copyText(dtcText(d)).then(() => toast('scan.copied'))} data-scan-copy-dtc>
            {t('scan.copyDtc')}
          </Button>
          <Button variant="subtle" onClick={() => void syncNow().then(() => settleScanDiags()).then(() => toast('scan.refreshed'))} data-scan-refresh>
            {t('scan.refresh')}
          </Button>
        </Group>
        {pickJob && (
          <List>
            {carJobs.map((o) => (
              <ListRow key={o.id} title={t('scan.jobNo', { no: o.number })} subtitle={o.createdAt.slice(0, 10)} onClick={() => void link(o.id)} selected={row.link?.orderId === o.id} />
            ))}
            <ListRow title={t('scan.carOnly')} onClick={() => void link(undefined, row.car!.id)} />
          </List>
        )}

        <Units d={d} />

        {!!others.length && (
          <RowGroup title={t('scan.previous')}>
            {others.slice(0, 30).map((o) => (
              <FormRow key={o.id} label={o.startedRaw ?? '—'} chevron onClick={() => nav(`/diagnostics/${o.id}`)}>
                {t('scan.codes', { count: o.dtcs.length })}
              </FormRow>
            ))}
          </RowGroup>
        )}
        {!!others.length && (
          <Compare d={d} others={others} before={beforeDiag} setBefore={setBefore} phone={phone} />
        )}
      </Stack>
    </>
  );
}

function Units({ d }: { d: ScanDiag }) {
  const { t } = useTranslation();
  const by = new Map<number | null, ScanDtc[]>();
  for (const x of d.dtcs) if (!x.unknownSystem) by.set(x.systemId, [...(by.get(x.systemId) ?? []), x]);
  const unknown = d.dtcs.filter((x) => x.unknownSystem);
  return (
    <>
      {d.systems.map((s) => {
        const codes = by.get(s.id) ?? [];
        return (
          <RowGroup key={`${s.id}`} title={`${s.name ?? s.nameId ?? `#${s.id}`} · ${codes.length}`}>
            {codes.length ? codes.map((x) => <Code key={`${x.id}`} x={x} />) : <FormRow label={t('scan.unitClean')} />}
          </RowGroup>
        );
      })}
      {!!unknown.length && (
        <RowGroup title={t('scan.unknownSystem')}>
          {unknown.map((x) => (
            <Code key={`${x.id}`} x={x} sys />
          ))}
        </RowGroup>
      )}
    </>
  );
}

function Code({ x, sys }: { x: ScanDtc; sys?: boolean }) {
  const { t } = useTranslation();
  // LAUNCH writes "0" when it has no status: not shown as one
  const st = (x.status ?? '').trim() === '0' ? '' : (x.status ?? '').trim();
  const state = dtcState(st);
  return (
    <div className="ios-row" data-scan-code={x.code ?? ''} style={{ alignItems: 'flex-start' }}>
      <div style={{ minWidth: 0 }}>
        <Text fw={700} ff="monospace">{x.code}</Text>
        <Text fz={15}>{(x.description ?? '').trim() || '—'}</Text>
        <Text fz={13} c="dimmed">
          {[st ? st.replace(/\n/g, ' · ') : t('scan.noStatus'), state !== 'unknown' ? t(`scan.state.${state}`) : '', sys ? `SystemID ${x.systemId}` : ''].filter(Boolean).join(' · ')}
        </Text>
      </div>
    </div>
  );
}

function Compare({ d, others, before, setBefore }: { d: ScanDiag; others: ScanDiag[]; before: ScanDiag | null; setBefore: (id: string) => void; phone: boolean }) {
  const { t } = useTranslation();
  if (!before) return null;
  const [b, a] = diagTime(before) <= diagTime(d) ? [before, d] : [d, before];
  const cmp: ScanComparison = compareDiags(b, a);
  const rows: [string, string, string[]][] = [
    ['🔴', t('scan.cmp.new'), cmp.new.map((x) => `${x.code} — ${(x.description ?? '').trim()}`)],
    ['🟠', t('scan.cmp.persistent'), cmp.persistent.map((x) => `${x.code} — ${(x.description ?? '').trim()}`)],
    ['🔵', t('scan.cmp.status'), cmp.statusChanged.map((x) => `${x.after.code}: ${(x.before.status ?? '').trim() || '—'} → ${(x.after.status ?? '').trim() || '—'}`)],
    ['🟢', t('scan.cmp.gone'), cmp.noLongerDetected.map((x) => `${x.code} — ${(x.description ?? '').trim()}`)],
    ['⚪', t('scan.cmp.notTested'), [...cmp.notTested.map((x) => `${x.code} — ${(x.description ?? '').trim()}`), ...cmp.unitsNotTested.map((s) => `[${s.name ?? s.nameId}]`)]],
  ];
  return (
    <div data-scan-compare>
      <div className="group-title">{t('scan.compare')}</div>
      <div className="chip-row fade-row">
        {others.map((o) => (
          <button key={o.id} type="button" className="chip" data-active={o.id === before.id} onClick={() => setBefore(o.id)}>
            {o.startedRaw}
          </button>
        ))}
      </div>
      <Text fz={13} c="dimmed" mt={6}>
        {t('scan.cmpRange', { before: b.startedRaw, after: a.startedRaw })}
      </Text>
      {rows.map(([dot, title, items]) => (
        <RowGroup key={title} title={`${dot} ${title} · ${items.length}`} mt="sm">
          {items.length ? items.map((s, i) => <FormRow key={i} label={s} />) : <FormRow label="—" />}
        </RowGroup>
      ))}
      <Text fz={12} c="dimmed" mt={8}>
        {t('scan.cmpNote')}
      </Text>
    </div>
  );
}
