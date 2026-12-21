import { Button, Modal, Stack, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCheck, IconChevronDown, IconPlus } from '@tabler/icons-react';
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { comparisonCounts, diagInput, diagLangOf, inputHash, partKey, partPercent, type DiagInput, type DiagLang, type DiagPart, type DiagSummary, type PartStatus } from '../../domain/diagSummary';
import { compareDiags, diagTime, earlierOf, type MileageRead, type ScanComparison } from '../../domain/scanDiag';
import type { Order, ScanDiag } from '../../domain/types';
import { tFor } from '../../i18n';
import { aiOn } from '../../services/ai';
import { addDiagParts, diagJob, diagPartsOnJobs, diagTargets, holdDiagParts, undoDiagJob, undoDiagParts, type DiagPick } from '../../services/diagParts';
import { askSummary, knownSummary } from '../../services/diagSummary';
import { getScannerPrefs, saveScannerPrefs } from '../../services/scanDiags';
import { getSettings } from '../../services/settings';
import { useCalmQuery } from '../../ui/calmQuery';
import { MoneyInput, StickyBar, undoToast } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useErrorText, usePhone } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { QtyStepper } from '../../ui/QtyStepper';
import { AiMark } from '../ai/Ai';
import { useWhen } from './DiagParts';

/*
 * The AI Diagnostic Summary on a session's screen (v1.105, the owner: «интерфейс должен быть чистым и не выглядеть кашей: наверху
 * короткое резюме и счётчики сравнения, затем карточки деталей, ниже — сворачиваемые проверки и исходные коды. Минимум текста на
 * основном экране, крупные зоны нажатия»). On top: the AI's one sentence and the next step, the comparison as counted pills; the parts
 * as cards (the name left, the percentage — or N/A — right, the codes and a short status under it; a tap opens why, the other causes
 * and the checks; «В заказ» on each, several at once with «Выбрать»); the checks, the causes and the scanner's codes folded below.
 * The AI's words and its verdicts are in the report's language (English by default, the switch remembers Russian); the buttons — in the
 * app's.
 */

const tone = (c: string) => ({ '--c': `var(--mantine-color-${c}-6)` }) as CSSProperties;
export const STATUS_TONE: Record<PartStatus, string> = { checkFirst: 'blue', checkWiring: 'orange', mayReplace: 'red', noData: 'gray' };

/** The report's language: the scanner's settings (all devices), English until a person picks Russian. */
export function useDiagLang(): [DiagLang, (l: DiagLang) => void] {
  const prefs = useCalmQuery(['settings'], () => getScannerPrefs(), [], 600);
  const [mine, setMine] = useState<DiagLang>();
  const lang = mine ?? diagLangOf(prefs?.lang);
  return [
    lang,
    (l) => {
      haptic('selection');
      setMine(l);
      void saveScannerPrefs({ lang: l });
    },
  ];
}

export function LangSwitch({ lang, onChange }: { lang: DiagLang; onChange: (l: DiagLang) => void }) {
  const { t } = useTranslation();
  return (
    <span className="dsum-lang" role="radiogroup" aria-label={t('scan.sum.lang')} data-scan-lang={lang}>
      {(['en', 'ru'] as const).map((l) => (
        <button key={l} type="button" className="dsum-lang-btn" role="radio" aria-checked={lang === l} data-active={lang === l} onClick={() => lang !== l && onChange(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </span>
  );
}

/**
 * The summary of the session on the screen: what this device keeps — at once; else asked once its codes are explained (`ready`). The
 * AI compares with the nearest earlier scan; another one — only when a person asks (`askAbout`).
 */
export function useDiagSummary(d: ScanDiag | undefined, others: ScanDiag[], unit: MileageRead['unit'], lang: DiagLang, ready: boolean) {
  const [about, setAbout] = useState<string>();
  const [tries, setTries] = useState(0);
  const input = useMemo(() => (d ? diagInput(d, others, unit, about ? others.find((o) => o.id === about) : undefined) : undefined), [d?.id, d?.hash, others.map((o) => o.id + o.hash).join(), unit, about]);
  const [got, setGot] = useState<{ key: string; s?: DiagSummary; asking: boolean; failed: boolean }>({ key: '', asking: false, failed: false });
  const key = input ? `${lang}|${inputHash(input)}` : '';
  useEffect(() => {
    if (!input || !input.codes.length) return setGot({ key, asking: false, failed: false });
    const have = knownSummary(input, lang);
    if (have) return setGot({ key, s: have, asking: false, failed: false });
    if (!aiOn()) return setGot({ key, asking: false, failed: false });
    if (!ready) return setGot({ key, asking: true, failed: false });
    let alive = true;
    setGot({ key, asking: true, failed: false });
    askSummary(input, lang)
      .then((s) => alive && setGot({ key, s, asking: false, failed: !s }))
      .catch(() => alive && setGot({ key, asking: false, failed: true }));
    return () => {
      alive = false;
    };
  }, [key, ready, tries]);
  const now = got.key === key ? got : { key, asking: !!input?.codes.length && aiOn(), failed: false };
  return { input, summary: now.s, asking: now.asking, failed: now.failed, retry: () => setTries((n) => n + 1), about, askAbout: setAbout };
}

/** The AI's word on top: its one sentence and the next step; the rest of its picture and the dynamics under «Подробнее». */
export function SummaryCard({ sum, lang, onLang, aiAbout }: { sum: ReturnType<typeof useDiagSummary>; lang: DiagLang; onLang: (l: DiagLang) => void; aiAbout?: string }) {
  const { t } = useTranslation();
  const r = tFor(lang);
  const [more, setMore] = useState(false);
  const s = sum.summary;
  if (!sum.input?.codes.length) return null;
  return (
    <section className="dsum" data-scan-summary={s ? 'ready' : sum.asking ? 'asking' : sum.failed ? 'failed' : 'off'}>
      <div className="dsum-top">
        <AiMark size={20} busy={sum.asking} label={t('scan.sum.title')} />
        <span className="dsum-title">{t('scan.sum.title')}</span>
        <LangSwitch lang={lang} onChange={onLang} />
      </div>
      {s ? (
        <>
          <div className="dsum-headline" lang={lang}>{s.headline}</div>
          {s.next && (
            <div className="dsum-next" lang={lang}>
              <span className="dsum-label">{r('scan.rep.next')}</span> {s.next}
            </div>
          )}
          {(s.picture || s.dynamics) && (
            <>
              <button type="button" className="dsum-more" aria-expanded={more} data-scan-summary-more onClick={() => setMore((x) => !x)}>
                {t('scan.sum.details')}
                <IconChevronDown size={15} className="scan-fold" data-open={more || undefined} aria-hidden />
              </button>
              <Fold open={more}>
                <div className="dsum-detail" lang={lang}>
                  {s.picture && <p>{s.picture}</p>}
                  {s.dynamics && (
                    <p>
                      <span className="dsum-label">{r('scan.rep.dynamics')}</span> {s.dynamics}
                    </p>
                  )}
                  {aiAbout && <p className="dsum-note">{t('scan.sum.aiCmp', { when: aiAbout })}</p>}
                </div>
              </Fold>
            </>
          )}
        </>
      ) : sum.asking ? (
        <div className="dsum-wait" data-scan-summary-wait>
          {t('scan.sum.working')}
        </div>
      ) : sum.failed ? (
        <div className="dsum-wait">
          <span>{t('scan.sum.failed')}</span>
          <button type="button" className="dsum-more" data-scan-summary-retry onClick={sum.retry}>
            {t('scan.sum.retry')}
          </button>
        </div>
      ) : (
        <div className="dsum-wait">{t('scan.sum.off')}</div>
      )}
    </section>
  );
}

/** The comparison picked: the nearest earlier scan of the same VIN by default; `earlier` — the ones to pick from. */
export function usePickedCompare(d: ScanDiag | undefined, others: ScanDiag[]) {
  const [pick, setPick] = useState<string>();
  const earlier = useMemo(() => (d ? earlierOf(d, others) : []), [d?.id, others]);
  const before = earlier.find((o) => o.id === pick) ?? earlier[0];
  const cmp = useMemo(() => (d && before ? compareDiags(before, d, earlier) : undefined), [d, before, earlier]);
  return { earlier, before, cmp, pick: (id: string) => (haptic('selection'), setPick(id)) };
}

export const CMP_GROUPS = [
  { key: 'new', tone: 'red', of: (c: ScanComparison) => c.new.length },
  { key: 'persistent', tone: 'orange', of: (c: ScanComparison) => c.persistent.length },
  { key: 'returned', tone: 'violet', of: (c: ScanComparison) => c.returned.length },
  { key: 'status', tone: 'violet', of: (c: ScanComparison) => c.statusChanged.length },
  { key: 'gone', tone: 'green', of: (c: ScanComparison) => c.noLongerDetected.length },
  { key: 'notTested', tone: 'gray', of: (c: ScanComparison) => c.notTested.length + c.unitsNotTested.length },
  { key: 'firstRead', tone: 'gray', of: (c: ScanComparison) => c.firstRead.length },
] as const;

export const cmpWord = (t: (k: string) => string, key: string) => (key === 'returned' || key === 'firstRead' ? t(`scan.cmpMore.${key}`) : t(`scan.cmp.${key}`));

/** «Сравнение с 20/12, 07:22» and the counted pills (a tap — that group in the comparison below); the first scan — said so. */
export function CompareCounters({ d, pc, onOpen }: { d: ScanDiag; pc: ReturnType<typeof usePickedCompare>; onOpen: (group?: string) => void }) {
  const { t } = useTranslation();
  const when = useWhen();
  if (!pc.cmp || !pc.before) return <div className="dsum-cmp-none" data-scan-cmp-none>{d.vin ? t('scan.cmpFirst') : t('scan.cmpNoVin')}</div>;
  const counts = comparisonCounts(pc.cmp);
  return (
    <section className="dsum-cmp" data-scan-counters>
      <button type="button" className="dsum-cmp-vs" onClick={() => onOpen()} data-scan-cmp-vs>
        {t('scan.cmpVs', { when: when.full(pc.before) })}
        <IconChevronDown size={15} aria-hidden />
      </button>
      <div className="scan-cmp-sum">
        {CMP_GROUPS.filter((g) => g.key !== 'firstRead' || counts.firstRead).map((g) => {
          const n = g.of(pc.cmp!);
          return (
            <button key={g.key} type="button" className="job-mini-step tnum dsum-pill" style={tone(g.tone)} data-empty={!n || undefined} data-scan-cmp={g.key} onClick={() => onOpen(g.key)}>
              {cmpWord(t, g.key)} · {n}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---------- The parts ---------- */

const picksOf = (parts: DiagPart[], input: DiagInput): DiagPick[] => {
  const codes = new Map(input.codes.map((c) => [c.key, c.code]));
  return parts.map((p) => ({ name: p.name, qty: 1, codes: p.codes.map((k) => codes.get(k) ?? '').filter(Boolean), key: partKey(p.name) }));
};

/** «В заказ»: one open job — at once with «Отменить»; several — a choice; none — a job for the car's customer; no customer — «Новый заказ». */
export function useToJob(d: ScanDiag | undefined) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [sheet, setSheet] = useState<{ picks: DiagPick[]; targets: Awaited<ReturnType<typeof diagTargets>> }>();
  const added = (r: Awaited<ReturnType<typeof addDiagParts>>, no: number) => {
    if (r.added.length) {
      haptic('success');
      undoToast(`${t('scan.sum.added', { no, n: r.added.length })}${r.already.length ? ` · ${t('scan.sum.already', { names: r.already.join(', ') })}` : ''}`, t('common.undo'), () => void undoDiagParts(r));
    } else if (r.already.length) notifications.show({ message: t('scan.sum.already', { names: r.already.join(', ') }), autoClose: 3000 });
  };
  const errorText = useErrorText();
  const fail = (e: unknown) => notifications.show({ color: 'red', message: errorText(e) });
  const go = async (picks: DiagPick[], edit = false) => {
    if (!d) return;
    const targets = await diagTargets(d.id);
    if (!edit && targets.jobs.length === 1) {
      try {
        added(await addDiagParts(targets.jobs[0].id, d.id, picks), targets.jobs[0].number);
      } catch (e) {
        fail(e);
      }
      return;
    }
    if (!targets.jobs.length && !(targets.car && targets.customer)) {
      holdDiagParts(d.id, picks);
      nav(`/orders/new?scan=${d.id}${targets.car ? `&vehicleId=${targets.car.id}` : ''}`);
      return;
    }
    setSheet({ picks, targets });
  };
  const done = async (picks: DiagPick[], job?: Order) => {
    setSheet(undefined);
    if (!d) return;
    try {
      if (job) return added(await addDiagParts(job.id, d.id, picks), job.number);
      const r = await diagJob(d.id, picks);
      const o = await import('../../db/db').then((m) => m.db.orders.get(r.orderId));
      haptic('success');
      undoToast(t('scan.sum.madeJob', { no: o?.number ?? '', n: r.added.length }), t('common.undo'), () => void undoDiagJob(r));
    } catch (e) {
      fail(e);
    }
  };
  const element = (
    <LazySheet opened={!!sheet}>
      {(o) => <ToJobSheet opened={o} data={sheet} onClose={() => setSheet(undefined)} onDone={done} />}
    </LazySheet>
  );
  return { go, element };
}

function ToJobSheet({ opened, data, onClose, onDone }: { opened: boolean; data?: { picks: DiagPick[]; targets: Awaited<ReturnType<typeof diagTargets>> }; onClose: () => void; onDone: (picks: DiagPick[], job?: Order) => void }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<DiagPick[]>([]);
  const [job, setJob] = useState<string>();
  const settings = useCalmQuery(['settings'], () => getSettings(), [], 1000);
  useEffect(() => {
    if (!data) return;
    setRows(data.picks.map((p) => ({ ...p })));
    setJob(data.targets.jobs[0]?.id);
  }, [data]);
  if (!data) return null;
  const { targets } = data;
  const ok = rows.filter((r) => r.name.trim());
  const pickedJob = targets.jobs.find((j) => j.id === job);
  return (
    <Modal opened={opened} onClose={onClose} title={targets.jobs.length > 1 ? t('scan.sum.pickJob') : targets.jobs.length ? t('scan.sum.jobNo', { no: targets.jobs[0].number }) : t('scan.sum.newJob')}>
      <Stack gap="md" data-scan-tojob>
        {targets.jobs.length > 1 && (
          <div className="chip-row fade-row" data-scan-tojob-jobs>
            {targets.jobs.map((j) => (
              <button key={j.id} type="button" className="chip" data-active={j.id === job} onClick={() => (haptic('selection'), setJob(j.id))}>
                {t('scan.sum.jobNo', { no: j.number })}
              </button>
            ))}
          </div>
        )}
        {!targets.jobs.length && targets.customer && targets.car && (
          <div className="dsum-newjob" data-scan-tojob-new>
            <div className="dsum-newjob-who">{[targets.customer.name || targets.customer.companyName, [targets.car.make, targets.car.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</div>
            <div className="dsum-note">{t('scan.sum.newJobHint')}</div>
          </div>
        )}
        {rows.map((r, i) => (
          <div key={i} className="dsum-row" data-scan-tojob-row={i}>
            <TextInput label={t('scan.sum.name')} value={r.name} onChange={(e) => { const v = e.currentTarget.value; setRows((x) => x.map((y, k) => (k === i ? { ...y, name: v } : y))); }} />
            <div className="dsum-row-nums">
              <QtyStepper label={t('scan.sum.qty')} value={r.qty} onChange={(n) => setRows((x) => x.map((y, k) => (k === i ? { ...y, qty: n } : y)))} />
              <MoneyInput bare label={settings?.pricesIncludeVat ? t('scan.sum.priceVat') : t('scan.sum.price')} value={r.priceFils} onChange={(f) => setRows((x) => x.map((y, k) => (k === i ? { ...y, priceFils: f } : y)))} />
            </div>
            {!!r.codes.length && <div className="dsum-codes">{r.codes.join(' · ')}</div>}
          </div>
        ))}
        <Button size="lg" radius="xl" fullWidth disabled={!ok.length || (targets.jobs.length > 1 && !pickedJob)} data-scan-tojob-go onClick={() => onDone(ok, targets.jobs.length ? pickedJob : undefined)}>
          {targets.jobs.length ? t('scan.sum.add', { n: ok.length }) : `${t('scan.sum.newJob')} · ${ok.length}`}
        </Button>
      </Stack>
    </Modal>
  );
}

/** The parts the AI named: a card each, «Выбрать» for several at once. */
/**
 * The AI's parts as cards. «Выбрать» picks several: on the phone «В заказ · N» takes the bottom bar (the page gives its own button up —
 * `onPicking`), as the job's «Выбрать» does; on a PC it sticks under the cards.
 */
export function PartsBlock({ d, sum, lang, toJob, onPicking }: { d: ScanDiag; sum: DiagSummary; lang: DiagLang; toJob: ReturnType<typeof useToJob>; onPicking?: (on: boolean) => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const phone = usePhone();
  const r = tFor(lang);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string>();
  const onJobs = useCalmQuery(['items', 'scanLinks', 'orders'], () => diagPartsOnJobs(d.id), [d.id], 800);
  const barUp = picking && picked.size > 0;
  useEffect(() => {
    onPicking?.(barUp);
    return () => onPicking?.(false);
  }, [barUp]);
  if (!sum.parts.length) return null;
  const keyOf = (p: DiagPart) => partKey(p.name);
  const pickButton = (
    <Button size="lg" radius="xl" fullWidth leftSection={<IconPlus size={18} />} onClick={() => {
      // the ones already on a job are not added twice (addDiagParts would refuse them anyway)
      const ps = sum.parts.filter((p) => picked.has(keyOf(p)) && !onJobs?.has(keyOf(p)));
      setPicking(false);
      setPicked(new Set());
      if (ps.length) void toJob.go(partPicks(ps, d));
    }}>
      {t('scan.sum.toJobN', { n: picked.size })}
    </Button>
  );
  const flip = (k: string) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });
  return (
    <section data-scan-parts>
      <div className="dsum-section">
        <span className="group-title">
          {t('scan.sum.parts')} <span className="count tnum">{sum.parts.length}</span>
        </span>
        <button type="button" className="dsum-more" data-scan-pick onClick={() => (setPicking((x) => !x), setPicked(new Set()))}>
          {picking ? t('scan.sum.pickDone') : t('scan.sum.pick')}
        </button>
      </div>
      <div className="dpart-list">
        {sum.parts.map((p) => {
          const k = keyOf(p);
          const pct = partPercent(p);
          const on = onJobs?.get(k);
          const isOpen = open === k;
          return (
            <div key={k} className="dpart" data-scan-part={k} data-picked={picked.has(k) || undefined} data-open={isOpen || undefined}>
              <button
                type="button"
                className="dpart-main"
                aria-expanded={picking ? undefined : isOpen}
                aria-pressed={picking ? picked.has(k) : undefined}
                onClick={() => (picking ? (haptic('selection'), flip(k)) : setOpen((x) => (x === k ? undefined : k)))}
              >
                {picking && (
                  <span className="dpart-check" data-on={picked.has(k) || undefined} aria-hidden>
                    {picked.has(k) && <IconCheck size={14} stroke={3} />}
                  </span>
                )}
                <span className="dpart-name" lang={lang}>{p.name}</span>
                <span className="dpart-sure tnum" data-na={pct === null || undefined} data-scan-part-sure={pct ?? 'na'}>
                  {pct === null ? r('scan.rep.na') : `${pct} %`}
                </span>
                <span className="dpart-foot">
                  <span className="job-mini-step scan-state" style={tone(STATUS_TONE[p.status])} data-scan-part-status={p.status}>
                    {r(`scan.rep.status.${p.status}`)}
                  </span>
                  {!!p.codes.length && <span className="dpart-codes">{codeWords(p.codes, d)}</span>}
                </span>
              </button>
              {!picking && (
                on ? (
                  <button type="button" className="dpart-add" data-on-job data-route={`/orders/${on.orderId}`} onClick={() => nav(`/orders/${on.orderId}`)}>
                    <IconCheck size={16} stroke={2.6} aria-hidden />
                    {t('scan.sum.onJob', { no: on.number })}
                  </button>
                ) : (
                  <button type="button" className="dpart-add" data-scan-part-add onClick={() => void toJob.go(partPicks([p], d))}>
                    <IconPlus size={16} stroke={2.6} aria-hidden />
                    {t('scan.sum.toJob')}
                  </button>
                )
              )}
              <Fold open={isOpen && !picking}>
                <div className="dpart-detail" lang={lang}>
                  {p.why && <p>{p.why}</p>}
                  {!!p.alternatives.length && (
                    <div>
                      <div className="dsum-label">{r('scan.rep.alternatives')}</div>
                      <ul>{p.alternatives.map((a, i) => <li key={i}>{a}</li>)}</ul>
                    </div>
                  )}
                  {!!p.checks.length && (
                    <div>
                      <div className="dsum-label">{r('scan.rep.howCheck')}</div>
                      <ul>{p.checks.map((a, i) => <li key={i}>{a}</li>)}</ul>
                    </div>
                  )}
                  {!on && (
                    <button type="button" className="dsum-more" data-scan-part-edit onClick={() => void toJob.go(partPicks([p], d), true)}>
                      {t('scan.sum.edit')}
                    </button>
                  )}
                </div>
              </Fold>
            </div>
          );
        })}
      </div>
      <div className="dsum-note" lang={lang}>{r('scan.rep.hypothesis')}</div>
      {barUp &&
        (phone ? (
          <StickyBar full>
            <div className="dsum-pickbar-in" data-scan-pickbar>
              {pickButton}
            </div>
          </StickyBar>
        ) : (
          <div className="dsum-pickbar" data-scan-pickbar>
            {pickButton}
          </div>
        ))}
    </section>
  );
}

/** The codes of a card as LAUNCH wrote them (the session's own, by its keys). */
function codeWords(keys: string[], d: ScanDiag): string {
  const input = codesInput(d);
  const m = new Map(input.codes.map((c) => [c.key, c.code]));
  return keys.map((k) => m.get(k) ?? '').filter(Boolean).join(' · ');
}

const inputs = new WeakMap<ScanDiag, DiagInput>();
/** The session's codes with their keys (the same order as the question: c1… — the keys do not depend on the comparison). */
function codesInput(d: ScanDiag): DiagInput {
  let x = inputs.get(d);
  if (!x) inputs.set(d, (x = diagInput(d, [], 'unknown')));
  return x;
}

const partPicks = (parts: DiagPart[], d: ScanDiag) => picksOf(parts, codesInput(d));

/* ---------- Folded below ---------- */

/** A row that opens: its title and count, a chevron; what it holds under it. */
export function FoldRow({ title, count, open, onToggle, children, id }: { title: ReactNode; count?: number; open: boolean; onToggle: () => void; children: ReactNode; id: string }) {
  return (
    <div className="ios-group dsum-fold" data-scan-fold={id}>
      <button type="button" className="ios-row clickable scan-clean" aria-expanded={open} onClick={onToggle}>
        <span className="scan-clean-words">{title}</span>
        {count !== undefined && <span className="count tnum dsum-fold-n">{count}</span>}
        <IconChevronDown size={18} className="scan-fold" data-open={open || undefined} aria-hidden />
      </button>
      <Fold open={open}>{children}</Fold>
    </div>
  );
}

/** The checks in order: what, why, the codes; the area as a pill. */
export function ChecksList({ sum, d, lang }: { sum: DiagSummary; d: ScanDiag; lang: DiagLang }) {
  const r = tFor(lang);
  return (
    <ol className="dsum-checks" lang={lang} data-scan-checks>
      {sum.checks.map((c, i) => (
        <li key={i}>
          <div className="dsum-check-what">{c.what}</div>
          <div className="dsum-check-meta">
            <span className="job-mini-step scan-state" style={tone('gray')}>{r(`scan.rep.area.${c.area}`)}</span>
            {!!c.codes.length && <span className="dpart-codes">{codeWords(c.codes, d)}</span>}
          </div>
          {c.why && <div className="dsum-check-why">{c.why}</div>}
        </li>
      ))}
    </ol>
  );
}

/** The root causes, the links, what may follow, the faults on their own. */
export function CausesList({ sum, d, lang }: { sum: DiagSummary; d: ScanDiag; lang: DiagLang }) {
  const r = tFor(lang);
  const LIKE = { high: 'red', medium: 'orange', low: 'gray' } as const;
  return (
    <div className="dsum-causes" lang={lang} data-scan-causes>
      {!!sum.causes.length && (
        <div>
          <div className="dsum-label">{r('scan.rep.causes')}</div>
          {sum.causes.map((c, i) => (
            <div key={i} className="dsum-cause">
              <div className="dsum-check-what">{c.title}</div>
              <div className="dsum-check-meta">
                <span className="job-mini-step scan-state" style={tone(LIKE[c.likelihood])}>{r(`scan.rep.like.${c.likelihood}`)}</span>
                {!!c.codes.length && <span className="dpart-codes">{codeWords(c.codes, d)}</span>}
              </div>
              {c.why && <div className="dsum-check-why">{c.why}</div>}
            </div>
          ))}
        </div>
      )}
      {!!sum.links.length && (
        <div>
          <div className="dsum-label">{r('scan.rep.links')}</div>
          {sum.links.map((l, i) => (
            <div key={i} className="dsum-cause">
              <div className="dpart-codes">{codeWords(l.codes, d)}</div>
              <div className="dsum-check-why">{l.how}</div>
            </div>
          ))}
        </div>
      )}
      {!!sum.effects.length && (
        <div>
          <div className="dsum-label">{r('scan.rep.effects')}</div>
          <ul>{sum.effects.map((e, i) => <li key={i}>{e.what}</li>)}</ul>
        </div>
      )}
      {!!sum.separate.length && (
        <div>
          <div className="dsum-label">{r('scan.rep.separate')}</div>
          <ul>
            {sum.separate.map((s, i) => (
              <li key={i}>
                {s.title}
                {!!s.codes.length && <span className="dpart-codes"> · {codeWords(s.codes, d)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The time of a session as the comparison says it (for «ИИ сравнивал с …»). */
export function useAiAbout(d: ScanDiag | undefined, others: ScanDiag[], about: string | undefined): string | undefined {
  const when = useWhen();
  if (!d) return undefined;
  const e = earlierOf(d, others);
  const b = about ? e.find((o) => o.id === about) : e[0];
  return b && diagTime(b) ? when.full(b) : undefined;
}
