import { IconAlertTriangle, IconCar, IconCircleCheck } from '@tabler/icons-react';
import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { dayHeading, dubaiTime } from '../../domain/dates';
import { codesInRow, diagCar, diagDay, diagTime, dtcState, STATE_TONE } from '../../domain/scanDiag';
import type { ScanDiag, ScannerState } from '../../domain/types';
import type { DiagRow } from '../../services/scanDiags';
import { PlateText } from '../../ui/components';
import { StockCar } from '../../ui/StockCar';

/*
 * The diagnostics' own pieces (v1.103) — built of the app's one row, one pill, one photo (DESIGN.md: no new look for one screen):
 * the board's three-line row with the model's 88×60 photo, the tinted pill (red — codes, green — none), the code's state as the
 * same pill, quieter.
 */

const tone = (c: string) => ({ '--c': `var(--mantine-color-${c}-6)` }) as CSSProperties;

/** «7 ошибок» on red, «Без ошибок» on green — the pill of the board's row. */
export function CodesPill({ n }: { n: number }) {
  const { t } = useTranslation();
  const I = n ? IconAlertTriangle : IconCircleCheck;
  return (
    <span className="job-mini-step tnum" style={tone(n ? 'red' : 'green')} data-scan-codes={n}>
      <I size={13} stroke={2.4} aria-hidden />
      {n ? t('scan.codes', { count: n }) : t('scan.noCodes')}
    </span>
  );
}

/** A code's state as LAUNCH said it, as a pill: active red, pending orange, stored grey; nothing said — nothing drawn. */
export function StatePill({ status }: { status?: string | null }) {
  const { t } = useTranslation();
  const s = dtcState(status);
  if (s === 'unknown') return null;
  return (
    <span className="job-mini-step scan-state" style={tone(STATE_TONE[s])} data-scan-state={s}>
      {t(`scan.state.${s}`)}
    </span>
  );
}

/** «Сегодня, 08:03», «Вчера, 18:40», «пятница, 18 декабря, 09:12» — in Dubai. */
export function useWhen() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'ru';
  const day = (d: ScanDiag) => {
    const h = dayHeading(diagDay(d), lang);
    return h.word ? t(`common.${h.word}`) : h.text;
  };
  const time = (d: ScanDiag) => (diagTime(d) ? dubaiTime(new Date(diagTime(d)).toISOString()) : '');
  return { day, time, full: (d: ScanDiag) => [day(d), time(d)].filter(Boolean).join(', ') };
}

/** The model's photo (DESIGN.md: the reference photo, not a symbol), the car symbol under it while it loads or without one. */
export function DiagThumb({ d, size = 'row' }: { d: ScanDiag; size?: 'row' | 'head' }) {
  const c = diagCar(d);
  return (
    <span className={size === 'row' ? 'job-mini-pic' : 'job-mini-pic scan-head-pic'}>
      <span className="car-thumb">
        <IconCar size={28} stroke={1.6} aria-hidden />
        <StockCar make={c.make} model={c.model} />
      </span>
    </span>
  );
}

/** What a session is linked to, in a few words: the job, a pick to make, a car not in the base. */
export function LinkWords({ r }: { r: DiagRow }) {
  const { t } = useTranslation();
  if (r.job) return <span className="job-mini-who">{t('scan.jobNo', { no: r.job.number })}</span>;
  if (r.link?.choose) return <span className="job-mini-who scan-warn">{t('scan.chooseJob')}</span>;
  if (r.link?.newCar) return <span className="job-mini-who">{t('scan.notInBase')}</span>;
  return null;
}

/** One session as the board's row: the photo, the car and the time; the plate (or the VIN's end) and the year; the codes. */
export function DiagRowView({ r, onOpen, when }: { r: DiagRow; onOpen: () => void; when: string }) {
  const { t } = useTranslation();
  const c = diagCar(r.d);
  const vin = r.d.vin;
  return (
    <div className="job-row job-mini scan-row" data-scan-row={r.d.id}>
      <button type="button" className="job-card-open" data-route={`/diagnostics/${r.d.id}`} onClick={onOpen}>
        <DiagThumb d={r.d} />
        <span className="job-mini-body" data-three>
          <span className="job-mini-line">
            <span className="job-mini-name">{c.name}</span>
            <span className="job-mini-amount scan-time tnum">{when}</span>
          </span>
          <span className="job-mini-line">
            {r.car ? <PlateText plate={r.car.plate} size="xs" /> : vin ? <span className="job-mini-who scan-vin">{`VIN …${vin.slice(-6)}`}</span> : <span className="job-mini-who">{t('scan.noVin')}</span>}
            {c.year && <span className="job-mini-who">{c.year}</span>}
          </span>
          <span className="job-mini-line">
            <CodesPill n={r.d.dtcs.length} />
            <LinkWords r={r} />
          </span>
        </span>
      </button>
    </div>
  );
}

/** The car of a PC's row (v1.135, note №159): the model's photo, the name and the year, the plate and the VIN under it. */
export function DiagCarCell({ r }: { r: DiagRow }) {
  const { t } = useTranslation();
  const c = diagCar(r.d);
  return (
    <span className="scan-cell-car" data-scan-row={r.d.id}>
      <DiagThumb d={r.d} />
      <span className="scan-cell">
        <span className="scan-cell-name dt-clip">
          {c.name}
          {c.year && <span className="dim"> {c.year}</span>}
        </span>
        <span className="scan-cell-sub">
          {r.car && <PlateText plate={r.car.plate} size="xs" />}
          <span className="dt-clip">{r.d.vin ?? t('scan.noVin')}</span>
        </span>
      </span>
    </span>
  );
}

/** How many codes, and which: those on now first. */
export function DiagCodesCell({ r }: { r: DiagRow }) {
  const { codes, more } = codesInRow(r.d, 8);
  return (
    <span className="scan-cell">
      <span>
        <CodesPill n={r.d.dtcs.length} />
      </span>
      {!!codes.length && (
        <span className="scan-cell-sub" data-scan-names>
          <span className="dt-clip">{codes.join(' · ')}</span>
          {!!more && <span>+{more}</span>}
        </span>
      )}
    </span>
  );
}

/** Its job and whose car it is. */
export function DiagJobCell({ r }: { r: DiagRow }) {
  const { t } = useTranslation();
  return (
    <span className="scan-cell">
      {r.job ? <span className="dt-clip">{t('scan.jobNo', { no: r.job.number })}</span> : <LinkWords r={r} />}
      {r.who && <span className="scan-cell-sub dt-clip">{r.who}</span>}
    </span>
  );
}

/** «Сканер на связи · 2 мин назад» — from its last word to the server (heartbeat or a batch). */
export function useScannerLine(): (s: ScannerState | undefined) => ReactNode {
  const { t } = useTranslation();
  return (s) => {
    if (!s?.lastSeenAt) return null;
    const min = Math.max(0, Math.round((Date.now() - Date.parse(s.lastSeenAt)) / 60_000));
    const ago = min < 1 ? t('scan.ago.now') : min < 60 ? t('scan.ago.min', { n: min }) : min < 48 * 60 ? t('scan.ago.h', { n: Math.round(min / 60) }) : t('scan.ago.d', { n: Math.round(min / 1440) });
    const on = min <= 15;
    return (
      <span className="scan-scanner" data-on={on || undefined} data-scan-scanner={on ? 'on' : 'off'}>
        {t(on ? 'scan.scanner.on' : 'scan.scanner.off', { ago })}
        {!!s.pending && ` · ${t('scan.scanner.queue', { n: s.pending })}`}
      </span>
    );
  };
}
