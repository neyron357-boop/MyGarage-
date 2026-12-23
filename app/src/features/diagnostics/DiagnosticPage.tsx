import { Button, Modal, Stack } from '@mantine/core';
import { IconCar, IconChevronDown, IconClipboardList, IconCopy, IconFileTypePdf, IconLink, IconRefresh, IconShare } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { formatKm } from '../../domain/odometer';
import { carOf, cleanUnits, diagCar, dtcState, dtcText, mileageKm, mileageOf, statusWords, unitsWithCodes, type ScanComparison } from '../../domain/scanDiag';
import type { ScanDiag, ScanDtc } from '../../domain/types';
import { DTC_SURE, type DtcExplain } from '../../domain/dtcAi';
import { explainDiag, knownExplains, rowKey } from '../../services/dtcAi';
import { aiOn } from '../../services/ai';
import { AiMark } from '../ai/Ai';
import { openPdf } from '../../services/documents';
import { getScannerPrefs, linkDiag, loadDiag, scanDiagPdf, settleScanDiags, takeMileageByHand, undoLink } from '../../services/scanDiags';
import { syncNow } from '../../services/sync/engine';
import { useCalmQuery } from '../../ui/calmQuery';
import { copyText } from '../../ui/clipboard';
import { EmptyState, FormRow, List, ListRow, PageHeader, PageSkeleton, PlateText, RowGroup, StickyBar, undoToast } from '../../ui/components';
import { DeskSplit } from '../../ui/desk';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { usePhone } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { notifications } from '@mantine/notifications';
import { ToolTile } from '../job/PartTools';
import { CodesPill, DiagThumb, StatePill, useWhen } from './DiagParts';
import { CausesList, ChecksList, cmpWord, CompareCounters, FoldRow, PartsBlock, SummaryCard, useAiAbout, useDiagLang, useDiagSummary, usePickedCompare, useToJob } from './DiagSummary';

/*
 * One scanner diagnostic (v1.102; v1.103 — its design; v1.105 — the AI summary on top: its sentence and next step, the comparison
 * counted, the parts as cards with «В заказ», the checks, the causes, the comparison and the codes folded under them). On top the car as the job's car row: the model's photo, its name and year,
 * the VIN (a tap copies it), the codes as a pill and in how many units. Then its job in one row (a tap — the job; a pick — a window
 * by the centre), the tools as the line card's tiles (PDF, share, copy the codes, refresh), the codes unit by unit — each code, its
 * state as a pill, LAUNCH's words; the units without codes folded into one row. Then the car's facts (only what LAUNCH said), its
 * other sessions and the comparison. One main button: the job's next step — open it, pick it, or make it. A PC — two columns.
 */

export function DiagnosticPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const phone = usePhone();
  const nav = useNavigate();
  const when = useWhen();
  const data = useCalmQuery(['scanDiags', 'scanLinks', 'vehicles', 'orders'], () => loadDiag(id), [id], 400);
  const prefs = useCalmQuery(['settings'], () => getScannerPrefs(), [], 600);
  const [pickJob, setPickJob] = useState(false);
  const [cleanOpen, setCleanOpen] = useState(false);
  const [lang, setLang] = useDiagLang();
  const [pickBar, setPickBar] = useState(false);
  const [fold, setFold] = useState<Record<string, boolean>>({});
  const d0 = data ? data.row.d : undefined;
  const others0 = data?.others ?? NONE;
  const ai = useDtcExplains(d0, lang);
  const pc = usePickedCompare(d0, others0);
  const sum = useDiagSummary(d0, others0, prefs?.unit ?? 'unknown', lang, !ai.asking);
  const aiAbout = useAiAbout(d0, others0, sum.about);
  const toJob = useToJob(d0);
  if (data === undefined) return <PageSkeleton />;
  if (!data) return <EmptyState title={t('err.notFound')} />;
  const { row, others, carJobs } = data;
  const d = row.d;
  const s = sum.summary;
  // the codes are the screen while the AI has nothing to say (off, failed, no answer yet) — folded once it has
  const isOpen = (k: string, byDefault = false) => fold[k] ?? byDefault;
  const flip = (k: string, byDefault = false) => setFold((x) => ({ ...x, [k]: !(x[k] ?? byDefault) }));
  const codesByDefault = !s && !sum.asking;
  const openCompare = (group?: string) => {
    setFold((x) => ({ ...x, compare: true }));
    requestAnimationFrame(() => document.querySelector(group ? `[data-scan-cmp-group="${group}"]` : '[data-scan-fold="compare"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };
  const aiBefore = sum.about ?? pc.earlier[0]?.id;
  const car = diagCar(d);
  const raw = carOf(d);
  const m = mileageOf(d.vehicle?.mileage, prefs?.unit ?? 'unknown');
  const km = mileageKm(m);
  const units = unitsWithCodes(d);
  const clean = cleanUnits(d);
  const toast = (key: string) => notifications.show({ message: t(key), autoClose: 2000 });

  const link = async (orderId?: string, vehicleId?: string) => {
    const was = await linkDiag(d.id, { orderId, vehicleId });
    setPickJob(false);
    haptic('success');
    undoToast(t('scan.linked'), t('common.undo'), () => void undoLink(d.id, was));
  };
  const pdfNow = () => scanDiagPdf(d.id, { lang, beforeId: pc.before?.id });
  const share = async () => {
    const pdf = await pdfNow();
    const text = dtcText(d, (x) => ai.of(x)?.title);
    const nv = navigator as Navigator & { canShare?: (x: ShareData) => boolean };
    const file = pdf ? new File([pdf.blob], pdf.filename, { type: 'application/pdf' }) : undefined;
    if (file && nv.canShare?.({ files: [file], text })) await navigator.share({ files: [file], text }).catch(() => undefined);
    else if (navigator.share) await navigator.share({ text }).catch(() => undefined);
    else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  const newJob = () => nav(row.car ? `/orders/new?vehicleId=${row.car.id}` : `/orders/new?scan=${d.id}`);

  // The main button: the job's next step.
  const main = row.job
    ? { label: t('scan.openJob', { no: row.job.number }), run: () => nav(`/orders/${row.job!.id}`), key: 'open' }
    : row.car && carJobs.some((o) => !['closed', 'cancelled'].includes(o.stage))
      ? { label: t('scan.linkJob'), run: () => setPickJob(true), key: 'link' }
      : { label: t('scan.newJob'), run: newJob, key: 'new' };

  const mainButton = (
    <Button size="lg" radius="xl" fullWidth onClick={main.run} data-scan-main={main.key}>
      {main.label}
    </Button>
  );

  const head = (
    <div className="scan-head" data-scan-head>
      <DiagThumb d={d} size="head" />
      <div className="scan-head-body">
        <div className="scan-head-name">{car.name}</div>
        <div className="scan-head-sub">{[car.year, raw.engine || raw.displacement].filter(Boolean).join(' · ') || t('scan.noYear')}</div>
        {d.vin ? (
          <button type="button" className="scan-vin-btn" data-scan-copy-vin onClick={() => void copyText(d.vin!).then(() => toast('scan.vinCopied'))} aria-label={t('scan.copyVin')}>
            <span className="scan-vin">{d.vin}</span>
            <IconCopy size={14} stroke={2} aria-hidden />
          </button>
        ) : (
          <div className="scan-head-sub">{t('scan.noVin')}</div>
        )}
        <div className="scan-head-pills">
          <CodesPill n={d.dtcs.length} />
          {ai.urgent > 0 && (
            <span className="job-mini-step tnum" style={{ '--c': 'var(--mantine-color-red-6)' } as React.CSSProperties} data-scan-urgent={ai.urgent}>
              <AiMark size={14} />
              {t('scan.ai.urgentN', { count: ai.urgent })}
            </span>
          )}
          <span className="scan-head-note">{d.dtcs.length ? t('scan.inUnits', { n: units.length, of: d.systems.length }) : t('scan.unitsChecked', { count: d.systems.length })}</span>
        </div>
      </div>
    </div>
  );

  const jobRow = (
    <List>
      {row.job ? (
        <ListRow
          left={<span className="row-icon" style={{ background: 'var(--mantine-color-orange-6)' }}><IconClipboardList size={18} /></span>}
          title={t('scan.jobNo', { no: row.job.number })}
          subtitle={row.car ? <PlateText plate={row.car.plate} size="xs" /> : undefined}
          right={<span className="dim">{row.link?.by === 'hand' ? t('scan.byHand') : t('scan.byVin')}</span>}
          onClick={() => nav(`/orders/${row.job!.id}`)}
          chevron
        />
      ) : (
        <ListRow
          left={<span className="row-icon" style={{ background: 'var(--mantine-color-gray-6)' }}><IconCar size={18} /></span>}
          title={row.car ? `${row.car.make} ${row.car.model}` : row.link?.newCar ? t('scan.newCar') : t('scan.unlinked')}
          subtitle={row.car ? <PlateText plate={row.car.plate} size="xs" /> : row.link?.newCar ? t('scan.newCarHint') : undefined}
          right={row.link?.choose ? <span className="scan-warn">{t('scan.chooseJob')}</span> : undefined}
          onClick={row.car ? () => nav(`/vehicles/${row.car!.id}`) : undefined}
          chevron={!!row.car}
        />
      )}
      {/* v1.115 (№133: «не спрашивать, а сразу добавить»): written by itself — asked only where that is switched off. */}
      {km !== undefined && row.job && prefs && !prefs.autoMileage && row.link?.mileageTaken !== km && row.job.mileageKm !== km && (
        <ListRow
          left={<span className="row-icon" style={{ background: 'var(--mantine-color-teal-6)' }}><IconRefresh size={18} /></span>}
          title={t('scan.takeMileage', { km: formatKm(km) })}
          onClick={() => void takeMileageByHand(d.id, km).then(() => toast('scan.mileageTaken'))}
          chevron
        />
      )}
    </List>
  );

  const tools = (
    <div className="line-tools" data-scan-actions>
      <ToolTile icon={IconFileTypePdf} label={t('scan.pdf')} data-scan-pdf onClick={() => void pdfNow().then((f) => f && openPdf(f))} />
      <ToolTile icon={IconShare} label={t('scan.share')} data-scan-share onClick={() => void share()} />
      <ToolTile icon={IconCopy} label={t('scan.copyShort')} aria={t('scan.copyDtc')} data-scan-copy-dtc onClick={() => void copyText(dtcText(d, (x) => ai.of(x)?.title)).then(() => toast('scan.copied'))} />
      {row.car && main.key !== 'link' ? (
        <ToolTile icon={IconLink} label={t('scan.linkShort')} data-scan-link onClick={() => setPickJob(true)} />
      ) : (
        <ToolTile icon={IconRefresh} label={t('scan.refresh')} data-scan-refresh onClick={() => void syncNow().then(() => settleScanDiags()).then(() => toast('scan.refreshed'))} />
      )}
    </div>
  );

  const codesList = (
    <div data-scan-units>
      {units.map((u, i) => (
        <RowGroup key={u.unit ? `${u.unit.id}` : `?${i}`} title={<UnitTitle name={u.unit ? u.unit.name ?? u.unit.nameId ?? `#${u.unit.id}` : t('scan.unknownSystem')} n={u.codes.length} />} mt={i ? 'md' : 0}>
          {u.codes.map((x) => (
            <CodeRow key={`${x.id}`} x={x} sys={!u.unit} explain={ai.of(x)} asking={ai.asking} />
          ))}
        </RowGroup>
      ))}
      {!!clean.length && (
        <RowGroup mt={units.length ? 'md' : 0}>
          <button type="button" className="ios-row clickable scan-clean" data-scan-clean aria-expanded={cleanOpen} onClick={() => setCleanOpen((x) => !x)}>
            <span className="row-icon" style={{ background: 'var(--mantine-color-green-6)' }}>
              <IconCheckMark />
            </span>
            <span className="scan-clean-words">{t('scan.cleanUnits', { count: clean.length })}</span>
            <IconChevronDown size={18} className="scan-fold" data-open={cleanOpen || undefined} aria-hidden />
          </button>
          <Fold open={cleanOpen}>
            {clean.map((s) => (
              <FormRow key={`${s.id}`} label={s.name ?? s.nameId ?? `#${s.id}`} />
            ))}
          </Fold>
        </RowGroup>
      )}
    </div>
  );

  // The scanner's mileage is the job's (v1.115): written there by itself.
  const onJob = km !== undefined && row.job?.mileageKm === km;
  const facts: [string, string | undefined, string?][] = [
    [t('scan.year'), raw.year.raw ? `${raw.year.raw}${raw.year.kind === 'range' || raw.year.kind === 'from' ? ` · ${t('scan.yearRange')}` : ''}` : undefined],
    [t('scan.engine'), raw.engine || undefined],
    [t('scan.displacement'), raw.displacement || undefined],
    [t('scan.cylinders'), raw.cylinders || undefined],
    [t('scan.trans'), d.vinInfo?.trans?.trim() || undefined],
    [t('scan.mileage'), m.raw ? `${m.value !== undefined ? formatKm(m.value) : m.raw}${m.unit !== 'unknown' ? ` ${t(`scan.unit.${m.unit}`)}` : ''}${onJob ? ` · ${t('scan.onJob')}` : ''}` : undefined, m.doubt && m.doubt !== 'empty' ? t(`scan.doubt.${m.doubt}`) : undefined],
    // …and the job's own, when it is another one.
    [t('scan.mileageJob'), row.job?.mileageKm !== undefined && !onJob ? `${formatKm(row.job.mileageKm)} ${t('scan.unit.km')}` : undefined],
    [t('scan.plate'), raw.plate || undefined],
    [t('scan.launchTime'), d.startedRaw ?? undefined],
    [t('scan.scannerName'), d.scannerName ?? undefined],
  ];
  const carFacts = (
    <RowGroup title={t('scan.carSection')}>
      {facts
        .filter((f) => f[1])
        .map(([k, v, warn]) => (
          <FormRow key={k} label={k}>
            <span className="tnum">{v}</span>
            {warn && <span className="scan-warn"> · {warn}</span>}
          </FormRow>
        ))}
    </RowGroup>
  );

  const prevList = (
    <div>
      {others.slice(0, 20).map((o) => (
        <button key={o.id} type="button" className="ios-row clickable scan-prev" data-route={`/diagnostics/${o.id}`} onClick={() => nav(`/diagnostics/${o.id}`)}>
          <span className="scan-prev-when">{when.full(o)}</span>
          <CodesPill n={o.dtcs.length} />
        </button>
      ))}
    </div>
  );

  // The AI's word, the comparison counted, the parts — the screen; the rest folded under them.
  const top = (
    <Stack gap="md">
      <SummaryCard sum={sum} lang={lang} onLang={setLang} aiAbout={aiAbout} />
      <CompareCounters d={d} pc={pc} onOpen={openCompare} />
      {s && <PartsBlock d={d} sum={s} lang={lang} toJob={toJob} onPicking={setPickBar} />}
    </Stack>
  );
  const folds = (
    <Stack gap="sm" data-scan-folds>
      {s && !!s.checks.length && (
        <FoldRow id="checks" title={t('scan.sum.checks')} count={s.checks.length} open={isOpen('checks')} onToggle={() => flip('checks')}>
          <ChecksList sum={s} d={d} lang={lang} />
        </FoldRow>
      )}
      {s && (s.causes.length > 0 || s.links.length > 0 || s.separate.length > 0) && (
        <FoldRow id="causes" title={t('scan.sum.causes')} count={s.causes.length} open={isOpen('causes')} onToggle={() => flip('causes')}>
          <CausesList sum={s} d={d} lang={lang} />
        </FoldRow>
      )}
      {pc.cmp && pc.before && (
        <FoldRow id="compare" title={t('scan.compare')} open={isOpen('compare')} onToggle={() => flip('compare')}>
          <Compare pc={pc} titleOf={(x) => ai.of(x)?.title} askAi={pc.before.id !== aiBefore && !!d.dtcs.length && aiOn() ? () => sum.askAbout(pc.before!.id) : undefined} />
        </FoldRow>
      )}
      {!!d.dtcs.length && (
        <FoldRow id="codes" title={t('scan.sum.codes')} count={d.dtcs.length} open={isOpen('codes', codesByDefault)} onToggle={() => flip('codes', codesByDefault)}>
          <div className="dsum-fold-body">{codesList}</div>
        </FoldRow>
      )}
      {!d.dtcs.length && codesList}
      {!!others.length && (
        <FoldRow id="prev" title={t('scan.previous')} count={others.length} open={isOpen('prev')} onToggle={() => flip('prev')}>
          {prevList}
        </FoldRow>
      )}
    </Stack>
  );

  return (
    <>
      <PageHeader back title={t('scan.title')} subtitle={when.full(d)} />
      <DeskSplit
        desk={!phone}
        className="scan-split"
        side={
          <Stack gap="md" data-scan-diag={d.id}>
            {head}
            {jobRow}
            {tools}
            {!phone && mainButton}
            {!phone && carFacts}
          </Stack>
        }
        main={
          <Stack gap="md" mt={phone ? 'md' : 0}>
            {top}
            {folds}
            {phone && carFacts}
          </Stack>
        }
      />
      {phone && !pickBar && <StickyBar>{mainButton}</StickyBar>}
      {toJob.element}
      <LazySheet opened={pickJob}>
        {(o) => (
          <Modal opened={o} onClose={() => setPickJob(false)} title={t('scan.linkJob')}>
            <List>
              {carJobs.map((j) => (
                <ListRow key={j.id} title={t('scan.jobNo', { no: j.number })} subtitle={`${j.createdAt.slice(8, 10)}/${j.createdAt.slice(5, 7)}/${j.createdAt.slice(0, 4)}`} onClick={() => void link(j.id)} selected={row.link?.orderId === j.id} />
              ))}
              {row.car && <ListRow title={t('scan.carOnly')} onClick={() => void link(undefined, row.car!.id)} />}
            </List>
          </Modal>
        )}
      </LazySheet>
    </>
  );
}

function IconCheckMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

function UnitTitle({ name, n }: { name: string; n: number }) {
  return (
    <span className="scan-unit-title">
      <span>{name}</span>
      <span className="count tnum">{n}</span>
    </span>
  );
}

/** A code: the code and its state on one line, LAUNCH's words under it; a status the app cannot read — its words, quieter. */
function CodeRow({ x, sys, plain, note, explain, asking, brief }: { x: ScanDtc; sys?: boolean; plain?: boolean; note?: string; explain?: DtcExplain; asking?: boolean; brief?: string }) {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  // LAUNCH's own status words — only when the app cannot say them as a state («Not Run…», a code of its own)
  const words = note ?? (dtcState(x.status) === 'unknown' ? statusWords(x.status) : '');
  return (
    <div className="scan-code" data-scan-code={x.code ?? ''}>
      <div className="scan-code-top">
        <span className="scan-code-id">{x.code || '—'}</span>
        {!plain && <StatePill status={x.status} />}
      </div>
      <div className="scan-code-text">{(x.description ?? '').trim() || t('scan.noDescription')}</div>
      {(words || sys) && <div className="scan-code-raw">{[words, sys ? `SystemID ${x.systemId}` : ''].filter(Boolean).join(' · ')}</div>}
      {brief && (
        <div className="scan-ai-brief">
          <AiMark size={14} />
          <span>{brief}</span>
        </div>
      )}
      {explain ? (
        <div className="scan-ai" data-scan-ai={x.code ?? ''}>
          <div className="scan-ai-head">
            <AiMark size={18} label={t('scan.ai.mark')} />
            <span className="scan-ai-title">{explain.title}</span>
          </div>
          {explain.meaning && <div className="scan-ai-text">{explain.meaning}</div>}
          <div className="scan-ai-foot">
            <span className="job-mini-step scan-state" style={{ '--c': `var(--mantine-color-${SEV_TONE[explain.severity]}-6)` } as React.CSSProperties} data-scan-severity={explain.severity}>
              {t(`scan.ai.sev.${explain.severity}`)}
            </span>
            {explain.sure < DTC_SURE && <span className="scan-warn scan-ai-unsure">{t('scan.ai.unsure')}</span>}
            {(explain.causes.length > 0 || explain.check) && (
              <button type="button" className="scan-ai-more" aria-expanded={more} data-scan-ai-more onClick={() => setMore((v) => !v)}>
                {t('scan.ai.causes')}
                <IconChevronDown size={15} className="scan-fold" data-open={more || undefined} aria-hidden />
              </button>
            )}
          </div>
          <Fold open={more}>
            <div className="scan-ai-detail">
              {explain.causes.length > 0 && (
                <ol className="scan-ai-causes">
                  {explain.causes.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ol>
              )}
              {explain.check && (
                <div className="scan-ai-check">
                  <span className="scan-ai-label">{t('scan.ai.check')}</span> {explain.check}
                </div>
              )}
            </div>
          </Fold>
        </div>
      ) : asking ? (
        <div className="scan-ai scan-ai-wait" data-scan-ai-wait>
          <AiMark size={18} busy />
          <span>{t('scan.ai.working')}</span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Before → after (v1.105: driven by the pick of the counters on top — the nearest earlier scan of the VIN by default, any earlier one
 * by a chip): every group, the empty ones only counted; a code's state change as «before → after»; the units not read again listed.
 * The AI compares with the nearest earlier scan; another one picked — «Спросить ИИ об этом сравнении».
 */
function Compare({ pc, titleOf, askAi }: { pc: { earlier: ScanDiag[]; before?: ScanDiag; cmp?: ScanComparison; pick: (id: string) => void }; titleOf: (x: ScanDtc) => string | undefined; askAi?: () => void }) {
  const { t } = useTranslation();
  const when = useWhen();
  if (!pc.cmp || !pc.before) return null;
  const cmp = pc.cmp;
  const groups: { key: string; codes: ScanDtc[]; changed?: { before: ScanDtc; after: ScanDtc }[]; units?: string[] }[] = [
    { key: 'new', codes: cmp.new },
    { key: 'persistent', codes: cmp.persistent },
    { key: 'returned', codes: cmp.returned },
    { key: 'status', codes: cmp.statusChanged.map((x) => x.after), changed: cmp.statusChanged },
    { key: 'gone', codes: cmp.noLongerDetected },
    { key: 'notTested', codes: cmp.notTested, units: cmp.unitsNotTested.map((s) => s.name ?? s.nameId ?? `#${s.id}`) },
    { key: 'firstRead', codes: cmp.firstRead },
  ];
  const count = (g: (typeof groups)[number]) => g.codes.length + (g.units?.length ?? 0);
  return (
    <section data-scan-compare className="dsum-fold-body">
      {pc.earlier.length > 1 && (
        <>
          <div className="dsum-label">{t('scan.cmpPick')}</div>
          <div className="chip-row fade-row" data-scan-before>
            {pc.earlier.map((o) => (
              <button key={o.id} type="button" className="chip" data-active={o.id === pc.before!.id} onClick={() => pc.pick(o.id)}>
                {when.full(o)}
              </button>
            ))}
          </div>
        </>
      )}
      {askAi && (
        <button type="button" className="dsum-more dsum-ask" data-scan-ask-cmp onClick={askAi}>
          <AiMark size={16} />
          {t('scan.sum.askCmp')}
        </button>
      )}
      {groups
        .filter((g) => count(g))
        .map((g) => (
          <div key={g.key} data-scan-cmp-group={g.key}>
            <CmpGroup title={`${cmpWord(t, g.key)} · ${count(g)}`}>
              {g.codes.map((x, i) => (
                <CodeRow key={`c${i}`} x={x} plain brief={titleOf(x)} note={g.changed ? `${statusWords(g.changed[i].before.status) || '—'} → ${statusWords(g.changed[i].after.status) || '—'}` : undefined} />
              ))}
              {g.units?.map((u) => <FormRow key={u} label={u} />)}
            </CmpGroup>
          </div>
        ))}
      <div className="scan-cmp-note">{t('scan.cmpNote2')}</div>
    </section>
  );
}

/** A group of the comparison: the first five, the rest under «Ещё N». */
function CmpGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const items = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean) as React.ReactNode[];
  const first = items.slice(0, 5);
  const rest = items.slice(5);
  return (
    <RowGroup title={title} mt="sm">
      {first}
      {!!rest.length && (
        <>
          <Fold open={all}>{rest}</Fold>
          <button type="button" className="ios-row clickable scan-more" aria-expanded={all} onClick={() => setAll((x) => !x)}>
            {all ? t('scan.less') : t('scan.more', { n: rest.length })}
          </button>
        </>
      )}
    </RowGroup>
  );
}

const SEV_TONE = { high: 'red', medium: 'orange', low: 'gray' } as const;

/**
 * v1.104: the codes of the session on the screen explained by the garage's AI — asked when it is opened (never before, never for the
 * list): what this device knows at once, the rest after one question.
 */
function useDtcExplains(d: ScanDiag | undefined, lang: 'en' | 'ru') {
  const [got, setGot] = useState<Map<string, DtcExplain>>(new Map());
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!d || !d.dtcs.length) return;
    let alive = true;
    setGot(knownExplains(d, lang));
    if (!aiOn()) return;
    setAsking(true);
    explainDiag(d, lang)
      .then((r) => alive && setGot(r.got))
      .catch(() => undefined)
      .finally(() => alive && setAsking(false));
    return () => {
      alive = false;
    };
    // the same session (its id and its contents) is asked once
  }, [d?.id, d?.hash, lang]);
  const of = (x: ScanDtc) => got.get(rowKey(x.code, x.description));
  const urgent = d ? d.dtcs.filter((x) => of(x)?.severity === 'high').length : 0;
  return { of, asking, urgent };
}

const NONE: ScanDiag[] = [];
