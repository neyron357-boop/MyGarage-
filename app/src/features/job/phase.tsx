import { Badge } from '@mantine/core';
import { IconArchive, IconArrowBackUp, IconBuildingStore, IconCalendarTime, IconCash, IconEye, IconHandFinger, IconHourglassHigh, IconKey, IconPlayerPause, IconSend, IconTag, IconTool, IconUser, IconX, type Icon } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import { useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { dueShort, hoursBetween, shortDuration } from '../../domain/dates';
import type { Phase } from '../../domain/flow';
import { statusSince, type JobStatus, type StatusKind, type TurnTab } from '../../domain/jobStatus';
import type { Lang, Stage } from '../../domain/types';
import { statusOf } from '../../services/flow';
import { loadOrderBundle } from '../../services/orders';
import { useScreenLiveQuery } from '../../ui/hooks';

type Meta = { color: string; glow: string; icon: Icon };

/**
 * «Чей ход» (v1.52, domain/jobStatus.ts): each status in one colour and symbol wherever it is shown — the board's card, the
 * job's head, the lists, the PC. The manager's move — grape, a supplier's — teal, the customer's — orange (an answer), green
 * (money), teal (to pick up); the mechanics' — indigo (they look), blue (work).
 */
export const STATUS_META: Record<StatusKind, Meta> = {
  coming: { color: 'gray', glow: 'gray', icon: IconCalendarTime },
  inspect: { color: 'indigo', glow: 'cyan', icon: IconEye },
  needPrice: { color: 'grape', glow: 'pink', icon: IconTag },
  waitPrice: { color: 'teal', glow: 'cyan', icon: IconBuildingStore },
  tellPrice: { color: 'grape', glow: 'pink', icon: IconSend },
  waitAnswer: { color: 'orange', glow: 'yellow', icon: IconHourglassHigh },
  work: { color: 'blue', glow: 'cyan', icon: IconTool },
  waitPay: { color: 'green', glow: 'teal', icon: IconCash },
  pickUp: { color: 'teal', glow: 'green', icon: IconKey },
  ready: { color: 'teal', glow: 'green', icon: IconKey },
  refused: { color: 'gray', glow: 'gray', icon: IconArrowBackUp },
  owes: { color: 'red', glow: 'orange', icon: IconCash },
  closed: { color: 'gray', glow: 'gray', icon: IconArchive },
  cancelled: { color: 'gray', glow: 'gray', icon: IconX },
};

/** «Стоит» said by hand — one look whatever the reason (its words say which). */
export const HOLD_META: Meta = { color: 'yellow', glow: 'orange', icon: IconPlayerPause };

/** The board's tabs by whose move it is (v1.52). */
export const TURN_META: Record<TurnTab, Meta> = {
  me: { color: 'grape', glow: 'pink', icon: IconHandFinger },
  client: { color: 'orange', glow: 'yellow', icon: IconUser },
  supplier: { color: 'teal', glow: 'cyan', icon: IconBuildingStore },
  mech: { color: 'blue', glow: 'cyan', icon: IconTool },
  away: { color: 'gray', glow: 'gray', icon: IconCalendarTime },
};

/** How a status looks: «Стоит» over the facts while it holds. */
export const metaOf = (s: JobStatus): Meta => (s.hold ? HOLD_META : STATUS_META[s.kind]);

/** What the facts say, in words (with how many: «Нужна цена · 2 строки», «Ждём цену · 1 из 3»). */
export function factWords(t: TFunction, s: JobStatus): string {
  const word = t(`status.kind.${s.kind}`);
  // «· 2» did not say two of what (v1.69, PC audit Д1): the lines whose price is missing, or not told to the customer.
  if ((s.kind === 'needPrice' || s.kind === 'tellPrice') && s.count) return `${word} · ${t('status.linesN', { count: s.count })}`;
  if (s.kind === 'waitPrice' && (s.of ?? 0) > 1) return `${word} · ${t('status.ofN', { n: s.count ?? 0, of: s.of })}`;
  // v1.54 (С7): a closed job says how — «Закрыт · оплачен / без оплаты / оплата у главного».
  if (s.kind === 'closed' && s.how) return `${word} · ${t(`status.closedHow.${s.how}`)}`;
  return word;
}

/** The status in words: «Стоит»'s reason while it holds, else the facts. */
export const statusWords = (t: TFunction, s: JobStatus): string => (s.hold ? t(`status.hold.${s.hold.reason}`) : factWords(t, s));

/** Since when, said short: «3 ч», «2 д»; a car to come — its time («пт 10:00»); a hold with a day — «до 12/12». */
export function statusTime(s: JobStatus, lang: Lang, t: TFunction, bookedFor?: string): string {
  if (s.hold?.until) return t('status.until', { day: `${s.hold.until.slice(8, 10)}/${s.hold.until.slice(5, 7)}` });
  if (!s.hold && s.kind === 'coming') return bookedFor ? dueShort(bookedFor, lang) : '';
  return shortDuration(hoursBetween(statusSince(s)), lang);
}

/**
 * How each step of a job looks: one colour of the iOS palette and one symbol — the board's filters and rows,
 * the job's pill, track and the glow over its screen (with a second, neighbouring hue `glow`). The colour
 * says where the car is before any word.
 */
export const PHASE_META: Record<Phase, { color: string; glow: string; icon: Icon }> = {
  booked: { color: 'gray', glow: 'gray', icon: IconCalendarTime },
  look: { color: 'indigo', glow: 'cyan', icon: IconEye },
  price: { color: 'grape', glow: 'pink', icon: IconTag },
  wait: { color: 'orange', glow: 'yellow', icon: IconHourglassHigh },
  work: { color: 'blue', glow: 'cyan', icon: IconTool },
  pay: { color: 'green', glow: 'teal', icon: IconCash },
  out: { color: 'teal', glow: 'green', icon: IconKey },
  debt: { color: 'red', glow: 'orange', icon: IconCash },
  closed: { color: 'gray', glow: 'gray', icon: IconArchive },
  cancelled: { color: 'gray', glow: 'gray', icon: IconX },
};

/**
 * The screen of a job glows in the colour of its step: the two hues go on the screen's own body (phone) or
 * the page (PC) as the variables its glow is painted with — a style write, no selector watching the page.
 */
export function usePhaseGlow(ref: React.RefObject<HTMLElement | null>, phase: Phase | undefined) {
  useLayoutEffect(() => {
    // The scroller on a phone (its still top tint takes the same colours, v0.83), the page on a PC.
    const host = ref.current?.closest<HTMLElement>('.screen-scroll, .page-shell');
    if (!host || !phase) return;
    const m = PHASE_META[phase];
    host.style.setProperty('--glow', `var(--mantine-color-${m.color}-6)`);
    host.style.setProperty('--glow-2', `var(--mantine-color-${m.glow}-6)`);
    return () => {
      host.style.removeProperty('--glow');
      host.style.removeProperty('--glow-2');
    };
  }, [ref, phase]);
}

/** The steps a car in the workshop goes through, in order (board filters, columns). */
export const BOARD_PHASES: Phase[] = ['look', 'price', 'wait', 'work', 'pay', 'out'];

/**
 * Where the job is on its way, at a glance: six short segments (look · price · wait · work · pay · out),
 * filled up to the step it is on, that one wider. When the job moves on, the fill runs to the next
 * segment. Not for appointments and closed jobs (they are not on the way).
 */
export function PhaseTrack({ phase }: { phase: Phase }) {
  const { t } = useTranslation();
  const at = BOARD_PHASES.indexOf(phase === 'debt' ? 'out' : phase);
  if (at < 0) return null;
  // v1.70 (PC audit З8): each step named under the mouse (ui/deskTips.tsx), the one now — and the next — said under it.
  const next = phase === 'debt' ? undefined : BOARD_PHASES[at + 1];
  return (
    <div className="phase-track-wrap">
    <div className="phase-track" role="img" aria-label={`${t(`job.phase.${phase}`)} · ${at + 1}/${BOARD_PHASES.length}`} style={{ '--phase': `var(--mantine-color-${PHASE_META[phase].color}-6)` } as React.CSSProperties}>
      {BOARD_PHASES.map((p, i) => (
        <span key={p} data-on={i <= at || undefined} data-now={i === at || undefined} data-tip={t(`job.phase.${p}`)} style={{ transitionDelay: `${i * 40}ms` }} />
      ))}
    </div>
    <div className="phase-track-now" data-phase-now>
      {next ? t('job.phaseNext', { now: t(`job.phase.${phase}`), next: t(`job.phase.${next}`) }) : t(`job.phase.${phase}`)}
    </div>
    </div>
  );
}

export function PhasePill({ phase, size = 'lg', filled }: { phase: Phase; size?: 'sm' | 'md' | 'lg'; /** Solid colour, white words (the job's own head). */ filled?: boolean }) {
  const { t } = useTranslation();
  const m = PHASE_META[phase];
  // The job's own head (v0.99, audit О5): what is true now, as a dot and words — a solid capsule with a symbol read as
  // a button that did nothing, and a green «Оплата» read as «paid».
  if (filled)
    return (
      <span className="phase-state" style={{ '--phase': `var(--mantine-color-${m.color}-6)` } as React.CSSProperties} data-phase={phase}>
        <m.icon size={12} stroke={2.4} aria-hidden />
        {t(`job.state.${phase}`)}
      </span>
    );
  return (
    <Badge color={m.color} variant={filled ? 'filled' : 'light'} size={size} className={filled ? 'phase-pill-filled' : undefined} leftSection={<m.icon size={size === 'sm' ? 12 : 15} stroke={2} />} style={{ flexShrink: 0 }}>
      {t(`job.phase.${phase}`)}
    </Badge>
  );
}

/**
 * Where a job stands, in the board's words wherever it is listed (search, a customer's or a car's
 * visits): its step, colour and symbol, while it is open; closed or cancelled as such.
 */
export function OrderStatus({ orderId, stage }: { orderId: string; stage: Stage }) {
  // v1.52: the job's one status (domain/jobStatus.ts) — the board's words, its colour and symbol.
  const status = useScreenLiveQuery(async () => {
    const b = await loadOrderBundle(orderId);
    return b ? statusOf(b) : null;
  }, [orderId, stage]);
  // The pill's room is kept while the status is read (no jump of the row).
  if (!status) return <span className="phase-pill-space" aria-hidden />;
  return <StatusTag status={status} />;
}

/** A job's status as a board row shows it (v1.52): a small capsule of its colour with its symbol (lists, search, chats). */
export function StatusTag({ status, children }: { status: JobStatus; /** After the words ("· 3 ч"). */ children?: React.ReactNode }) {
  const { t } = useTranslation();
  const m = metaOf(status);
  return (
    <span className="row-phase tnum" style={{ '--c': `var(--mantine-color-${m.color}-6)` } as React.CSSProperties} data-status={status.kind} data-hold={status.hold?.reason}>
      <m.icon size={13} stroke={2.4} aria-hidden />
      {statusWords(t, status)}
      {children}
    </span>
  );
}

/** The screen glows in a status's colours (v1.52) — as `usePhaseGlow` does for a step. */
export function useMetaGlow(ref: React.RefObject<HTMLElement | null>, m: Meta | undefined) {
  useLayoutEffect(() => {
    const host = ref.current?.closest<HTMLElement>('.screen-scroll, .page-shell');
    if (!host || !m) return;
    host.style.setProperty('--glow', `var(--mantine-color-${m.color}-6)`);
    host.style.setProperty('--glow-2', `var(--mantine-color-${m.glow}-6)`);
    return () => {
      host.style.removeProperty('--glow');
      host.style.removeProperty('--glow-2');
    };
  }, [ref, m?.color, m?.glow]);
}

/** A job's step as a board row shows it: a small capsule of its colour with its symbol (lists, search). */
export function PhaseTag({ phase, children }: { phase: Phase; /** After the name ("· 3 ч"). */ children?: React.ReactNode }) {
  const { t } = useTranslation();
  const m = PHASE_META[phase];
  return (
    // design/calm: the tint of the board's pill (calm.css «One status pill») — one form in every list.
    <span className="row-phase tnum" style={{ '--c': `var(--mantine-color-${m.color}-6)` } as React.CSSProperties}>
      <m.icon size={13} stroke={2.4} aria-hidden />
      {t(`job.phase.${phase}`)}
      {children}
    </span>
  );
}
