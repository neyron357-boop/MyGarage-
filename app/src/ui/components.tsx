import { ActionIcon, Badge, Box, Button, Group, Modal, Stack, Text, TextInput, Title, Tooltip, UnstyledButton } from '@mantine/core';
import {
  IconAlertTriangle,
  IconArchive,
  IconBrandTelegram,
  IconBrandWhatsapp,
  IconCalendarTime,
  IconCash,
  IconChecklist,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconCircleCheck,
  IconClipboardList,
  IconHourglassHigh,
  IconKey,
  IconPackage,
  IconParking,
  IconPhone,
  IconRepeat,
  IconSearch,
  IconStethoscope,
  IconTool,
  IconUser,
  IconX,
  type Icon,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useEffect, useRef, useState, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { formatAed, parseAed } from '../domain/money';
import { keepNumbers, keepShort } from '../domain/nbsp';
import { minutesOf } from '../domain/notify';
import { normalizePlate, PLATE_NAME } from '../domain/plates';
import type { Emirate, Plate, Stage } from '../domain/types';
import { cachedCardUrl, cachedMediaUrl, cardUrl, forgetMediaUrl, mediaSrc, mediaUrl } from '../services/media';
import { LazySheet } from './lazy';
import { useLongPress } from './longPress';
import { useTabMove } from './tabMove';
import { tabShow } from './tabShow';
import { actionStart, tapSettled } from './tapGuard';
import { telegramChatUrl, whatsappUrl } from '../services/messages';
import { useLang, usePhone } from './hooks';
import { useScreen, useScreenTitle, useStack } from './stack';
import { swipeEnd, swipeSpecs, useSwipeRow, type SwipeSide, type SwipeSpec } from './swipe';
import { useDesk, useDeskHotkeys, useDeskPane } from './desk';
import { deskTabs, noteTab, useDeskTab } from './deskTabs';
import { onCelebrate, useAutoAnimate, useRolling } from './motion';
import { createPortal } from 'react-dom';
import { setWindowTitle } from './windowTitle';
import { SimpleGrid } from './SimpleGrid';

/* ---------------- Toasts ---------------- */

/** How long an «Отменить» stays (v0.99, audit О1: 5 s was gone before a tired thumb got there). */
export const UNDO_MS = 8000;

/** The undo of the last action while its toast is up — Ctrl+Z on a desk (`undoLast`). */
let lastUndo: { id: string; until: number; run: () => void } | null = null;

/** Ctrl+Z on a desk: the last action's «Отменить», while its toast is still up. */
export function undoLast(): boolean {
  const u = lastUndo;
  if (!u || Date.now() > u.until) return false;
  u.run();
  return true;
}

/**
 * An action whose «Отменить» stands where it was done (the day closed — «Касса», v1.153): no toast says it a second time. It is the last
 * action all the same — for Ctrl+Z, and an older toast's «Отменить» goes, as with a new toast.
 */
export function undoHere(onUndo: () => void) {
  notifications.clean();
  const id = `undo-${Date.now()}`;
  const run = () => {
    if (lastUndo?.id !== id) return;
    lastUndo = null;
    onUndo();
  };
  lastUndo = { id, until: Date.now() + UNDO_MS, run };
}

/** A toast with an "Undo" button (for deletions that can be reverted). */
export function undoToast(message: ReactNode, undoLabel: string, onUndo: () => void, { replace = true, undo = true }: { replace?: boolean; /** `false` — an action, not an undo (Ctrl+Z does not take it). */ undo?: boolean } = {}): () => void {
  // Only the last action can be undone, at once (v0.23): one toast at a time otherwise queues it behind the one before
  // — whose «Отменить» would undo an older action over a newer one. A result that came by itself (`replace: false`)
  // waits its turn instead: it must not take away the undo of what the user just did.
  if (replace) notifications.clean();
  const id = `undo-${Date.now()}`;
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    if (lastUndo?.id === id) lastUndo = null;
    onUndo();
    notifications.hide(id);
  };
  if (undo && (replace || !lastUndo || Date.now() > lastUndo.until)) lastUndo = { id, until: Date.now() + UNDO_MS, run };
  notifications.show({
    id,
    color: 'dark',
    autoClose: UNDO_MS,
    className: 'undo-toast',
    message: (
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <Text size="sm" style={{ minWidth: 0 }}>
          {message}
        </Text>
        <UnstyledButton className="undo-btn" onClick={run}>
          {undoLabel}
        </UnstyledButton>
      </Group>
    ),
  });
  // (v1.160: what it undid is no longer on the screen — the toast goes, its «Отменить» with it)
  return () => {
    done = true;
    if (lastUndo?.id === id) lastUndo = null;
    notifications.hide(id);
  };
}

/* ---------------- Money ---------------- */

export function Money({ fils, size, fw, c, display, roll, signed, bare }: { fils: number; size?: string; fw?: number; c?: string; display?: boolean; /** Runs to a new value instead of blinking to it (totals, balances). */ roll?: boolean; /** Money in: "+" before it (a book of ins and outs). */ signed?: boolean; /** v1.06.1: without «AED» — a column of the job's lines, a chip (the room is the name's). */ bare?: boolean }) {
  const lang = useLang();
  const shown = useRolling(fils, !!roll);
  // Sized by the final figure, so the cell does not twitch while the digits run.
  // v1.39 (design audit 02/12, С14): nothing is zero but zero — no «−0.00», and no green or red on it («К выплате 0.00» green).
  const zero = Math.round(fils) === 0;
  const s = formatAed(zero ? 0 : fils, lang, false);
  // How long the figure is: in a tile or a figure cell it is sized to fit (styles.css, "fit to cell").
  return (
    <Text span size={size} fz={size ? undefined : 'inherit'} fw={fw ?? (display ? undefined : 600)} c={zero ? undefined : c} className={display ? 'money display' : 'money'} data-zero={zero || undefined} data-tint={(c && !zero) || undefined} style={{ '--chars': s.length } as React.CSSProperties}>
      {signed && fils > 0 && '+'}
      <Figure text={roll ? formatAed(shown, lang, false) : s} />
      {!bare && <span className="cur">AED</span>}
    </Text>
  );
}

/**
 * A figure the way a bank app sets it: a real minus (−, not a hyphen), the dirhams in full and the fils
 * a step quieter — the eye reads the whole number first.
 */
function Figure({ text }: { text: string }) {
  const m = /^(-?)(.*?)([.,]\d+)?$/.exec(text);
  if (!m) return <>{text}</>;
  return (
    <>
      {/* v1.39 (design audit 02/12, С5): the minus close to its figure — at a digit's width it stood apart («− 170.43»). */}
      {m[1] && <span className="minus">−</span>}
      {m[2]}
      {m[3] && <span className="frac">{m[3]}</span>}
    </>
  );
}

/* ---------------- Person ---------------- */

const AVATAR_HUES = ['blue', 'indigo', 'grape', 'pink', 'orange', 'green', 'teal', 'cyan', 'red'] as const;

/** Two letters of a name ("Ahmed Al Mansoori" → "AA"). */
export function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.match(/[\p{L}\p{N}]\p{M}*/u)?.[0]?.toUpperCase())
    .join('');
}

/**
 * A person (or a company) as the phone's contacts show one: the initials, white on a gradient of a colour
 * of their own — the same name always gets the same colour, so a regular is known by it before the name
 * is read. A company is a rounded square; without a name, a figure.
 */
export function PersonAvatar({ name, company, size = 40, muted }: { name: string; company?: boolean; size?: number; /** Off the team (a past employee): grey. */ muted?: boolean }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = muted ? 'gray' : AVATAR_HUES[h % AVATAR_HUES.length];
  const text = initialsOf(name);
  return (
    <span
      className="person-avatar"
      data-company={company || undefined}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4), '--c': `var(--mantine-color-${hue}-5)`, '--c2': `var(--mantine-color-${hue}-7)` } as React.CSSProperties}
      aria-hidden
    >
      {text || <IconUser size={Math.round(size * 0.5)} stroke={2} />}
    </span>
  );
}

/* ---------------- Plate ---------------- */

const EMIRATE_ON_PLATE: Record<Emirate, string> = {
  DXB: 'Dubai',
  AUH: 'Abu Dhabi',
  SHJ: 'Sharjah',
  AJM: 'Ajman',
  RAK: 'RAK',
  UAQ: 'UAQ',
  FUJ: 'Fujairah',
};

/**
 * A UAE number plate as it looks on the car, in the layout of its emirate (no emblems):
 * Dubai — "DUBAI" over the code letter; Abu Dhabi — the code in a red box, then the name;
 * Ras Al Khaimah — the name first; the others — code, the name in Arabic over Latin, number.
 */
/** Sizes: xs–lg in lists and headers, `card` — the job card (widest plate + step still fit a phone), xl — typing it. */
export function PlateText({ plate, size = 'sm' }: { plate: Plate; size?: 'xs' | 'sm' | 'md' | 'lg' | 'card' | 'xl' }) {
  const p = normalizePlate(plate);
  // A car without a plate (v1.22): said in words, not drawn as a plate.
  if (!p.number) return <NoPlate size={size} />;
  const e = PLATE_NAME[p.emirate] ? p.emirate : 'DXB';
  const code = p.code ? <span className="code">{p.code}</span> : null;
  const name = (
    <span className="pl-name" aria-hidden="true">
      <span className="ar" lang="ar" dir="rtl">
        {PLATE_NAME[e].ar}
      </span>
      <span className="lat">{PLATE_NAME[e].lat}</span>
    </span>
  );
  return (
    <span className={`plate ${size} pl-${e.toLowerCase()}`} aria-label={`${EMIRATE_ON_PLATE[e]} ${p.code} ${p.number}`}>
      {e === 'DXB' ? (
        <span className="pl-side">
          <span className="pl-word" aria-hidden="true">
            DUBAI
          </span>
          {code}
        </span>
      ) : e === 'RAK' ? (
        <>
          {name}
          {code}
        </>
      ) : (
        <>
          {code}
          {name}
        </>
      )}
      <span className="num">{p.number}</span>
    </span>
  );
}

/** «Без номера» where the plate would be (v1.22): a quiet dashed pill of the plate's size. */
function NoPlate({ size }: { size: string }) {
  const { t } = useTranslation();
  return (
    <span className={`plate plate-none ${size}`} data-no-plate>
      <span>{t('vehicle.noPlate')}</span>
    </span>
  );
}

/**
 * A small plate and a line of text after it, for the line under a row's title (the way the board
 * lists cars): the title keeps the whole width instead of sharing it with a plate column.
 */
export function PlateLine({ plate, children, c }: { plate?: Plate; children?: ReactNode; c?: string }) {
  return (
    <Group gap={6} wrap="nowrap" style={{ maxWidth: '100%' }}>
      {plate && <PlateText plate={plate} size="xs" />}
      {children && (
        <Text span inherit c={c} lineClamp={1} style={{ minWidth: 0 }}>
          {children}
        </Text>
      )}
    </Group>
  );
}

/* ---------------- Stage ---------------- */

export const STAGE_META: Record<Stage, { color: string; icon: Icon; step: number }> = {
  booked: { color: 'gray', icon: IconCalendarTime, step: 0 },
  intake: { color: 'indigo', icon: IconClipboardList, step: 1 },
  diagnostics: { color: 'violet', icon: IconStethoscope, step: 2 },
  awaiting_approval: { color: 'yellow', icon: IconHourglassHigh, step: 3 },
  awaiting_parts: { color: 'orange', icon: IconPackage, step: 4 },
  in_progress: { color: 'cobalt', icon: IconTool, step: 5 },
  quality_check: { color: 'cyan', icon: IconChecklist, step: 6 },
  ready: { color: 'green', icon: IconCircleCheck, step: 7 },
  delivered: { color: 'teal', icon: IconKey, step: 8 },
  closed: { color: 'gray', icon: IconArchive, step: 8 },
  cancelled: { color: 'red', icon: IconX, step: 0 },
};

export function StageBadge({ stage, size = 'md', chevron }: { stage: Stage; size?: 'sm' | 'md' | 'lg'; chevron?: boolean }) {
  const { t } = useTranslation();
  const m = STAGE_META[stage];
  return (
    <Badge color={m.color} size={size} leftSection={<m.icon size={size === 'lg' ? 15 : 13} stroke={2} />} rightSection={chevron ? <IconChevronDown size={14} stroke={2.2} /> : undefined}>
      {t(`stage.${stage}`)}
    </Badge>
  );
}

/** Eight-segment progress of a job from check-in to handover (all green once the car is handed over). */
export function StageTrack({ stage }: { stage: Stage }) {
  const step = STAGE_META[stage].step;
  const complete = stage === 'delivered' || stage === 'closed';
  return (
    <div className={`stage-track${complete ? ' complete' : stage === 'cancelled' ? ' cancelled' : ''}`} aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <span key={i} className={complete || i + 1 < step ? 'done' : i + 1 === step ? 'now' : ''} />
      ))}
    </div>
  );
}

/* ---------------- Flags ---------------- */

export interface FlagInfo {
  waitingClientSince?: string;
  waitingParts?: boolean;
  debt?: boolean;
  incident?: boolean;
  warranty?: boolean;
  storageDays?: number;
}

export function Flags({ flags, hours, warnHours = 2, alertHours = 24 }: { flags: FlagInfo; hours?: number; warnHours?: number; alertHours?: number }) {
  const { t } = useTranslation();
  const lang = useLang();
  const items: ReactNode[] = [];
  const color = hours === undefined ? 'yellow' : hours >= alertHours ? 'red' : hours >= warnHours ? 'orange' : 'yellow';
  const dur = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} ${lang === 'ru' ? 'мин' : 'min'}` : h < 48 ? `${Math.floor(h)} ${lang === 'ru' ? 'ч' : 'h'}` : `${Math.floor(h / 24)} ${lang === 'ru' ? 'д' : 'd'}`);
  if (flags.waitingClientSince)
    items.push(
      <Badge key="w" color={color} leftSection={<IconHourglassHigh size={13} />}>
        {t('flags.waitingClient')}
        {hours !== undefined ? ` · ${dur(hours)}` : ''}
      </Badge>,
    );
  if (flags.waitingParts)
    items.push(
      <Badge key="p" color="orange" leftSection={<IconPackage size={13} />}>
        {t('flags.waitingParts')}
      </Badge>,
    );
  if (flags.debt)
    items.push(
      <Badge key="d" color="red" leftSection={<IconCash size={13} />}>
        {t('flags.debt')}
      </Badge>,
    );
  if (flags.incident)
    items.push(
      <Badge key="i" color="red" variant="outline" leftSection={<IconAlertTriangle size={13} />}>
        {t('flags.incident')}
      </Badge>,
    );
  if (flags.warranty)
    items.push(
      <Badge key="r" color="grape" leftSection={<IconRepeat size={13} />}>
        {t('flags.warranty')}
      </Badge>,
    );
  if (flags.storageDays)
    items.push(
      <Badge key="s" color="red" leftSection={<IconParking size={13} />}>
        {t('flags.storage', { days: flags.storageDays })}
      </Badge>,
    );
  if (!items.length) return null;
  return <Group gap={6}>{items}</Group>;
}

/* ---------------- Page structure ---------------- */

/**
 * iOS back button. On a phone it is the round glass button of iOS 26 with the back chevron (the screen
 * it leads to is its accessible name); a screen presented from the bottom is closed with a round "×".
 * It goes back through the stack (the previous screen returns as it was); with nothing behind (a
 * screen opened from a link) it goes to `to`, or the board. On a PC: chevron + the screen's name.
 */
export function BackButton({ to, label }: { to?: string; label?: ReactNode }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const stack = useStack();
  const screen = useScreen();
  const title = useScreenTitle();
  const go = () => {
    if (stack) return stack.back(to);
    if ((window.history.state?.idx ?? 0) > 0) return navigate(-1);
    navigate(to ?? '/');
  };
  const name = label ?? (stack?.previous ? title(stack.previous.pathname) : to ? title(to) : t('common.back'));
  const aria = typeof name === 'string' ? name : t('common.back');
  if (screen?.modal)
    return (
      <button type="button" className="nav-glass nav-close" onClick={go} aria-label={typeof label === 'string' ? label : t('common.cancel')}>
        <IconX size={22} stroke={2.3} aria-hidden />
      </button>
    );
  if (screen)
    return (
      <button type="button" className="nav-glass nav-back" onClick={go} aria-label={aria}>
        <IconChevronLeft size={26} stroke={2.4} style={{ marginLeft: -2 }} aria-hidden />
      </button>
    );
  return (
    <button type="button" className="nav-back" onClick={go} aria-label={aria}>
      <IconChevronLeft size={28} stroke={2.4} style={{ marginLeft: -4, marginRight: -3, flexShrink: 0 }} />
      <span className="nav-back-label">{name}</span>
    </button>
  );
}

type HeaderProps = {
  title: ReactNode;
  back?: string | boolean;
  /** What the phone's back (or ×) is called when the screen it leads to says it wrong («Закрыть» of «Зам», not «Отмена»). */
  backLabel?: string;
  right?: ReactNode;
  subtitle?: ReactNode;
  eyebrow?: ReactNode;
  /** A phone: the title in the bar only, no large title under it (v0.81: a job's chat — the room is the messages'). */
  inline?: boolean;
  /**
   * A phone, with `inline` (v0.84, a WhatsApp chat): the bar's own head right after «‹» — a picture, the name and a line
   * under it, as a messenger's bar — instead of the small title in the middle.
   */
  lead?: ReactNode;
  /** A phone (v1.82): what stands in the bar's left corner before the title — «Зам» on the tab bar's screens. */
  corner?: ReactNode;
  /** A phone (v1.108): a small line under the title, in the bar itself (a job's number and day). */
  under?: ReactNode;
};

/**
 * A screen's head. Phone: the iOS navigation bar and the large title under it. PC (v0.42): the window's toolbar — one
 * row at the top of the screen, back, the title with its small line under it, the screen's buttons at the end.
 */
export function PageHeader(props: HeaderProps) {
  const desk = useDesk();
  return desk ? <DeskBar {...props} /> : <PhoneHeader {...props} />;
}

/** The PC's toolbar (v0.42): sticky at the top of the window; a hairline under it once the screen scrolls under it. */
function DeskBar({ title, back, right, subtitle, eyebrow }: HeaderProps) {
  const ref = useRef<HTMLElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const tab = useDeskTab();
  const inSide = !!useDeskPane()?.side;
  // The window's own title follows the screen (v0.72): the task bar, Alt+Tab and a second window say which screen it
  // is — «Honda Accord 2017», not «MyGarage» five times. The installed app's window puts its name before it itself.
  // The PC's tabs (v0.89): the screen names its tab; the window says the tab in front's (the job beside — not its).
  useEffect(() => {
    if (inSide) return;
    const text = head.current?.textContent?.replace(/\s+/g, ' ').trim();
    if (text) noteTab(tab, { title: text });
    if (deskTabs().active !== tab) return;
    const alone = window.matchMedia('(display-mode: standalone)').matches;
    const next = text ? (alone ? text : `${text} — MyGarage`) : 'MyGarage';
    setWindowTitle(next);
  });
  useEffect(() => {
    let shown = '';
    // Two jobs side by side (v0.80): each pane scrolls itself — the bar follows its own pane, not the window.
    const pane = ref.current?.closest<HTMLElement>('.desk-twin-pane') ?? null;
    const update = () => {
      const now = String((pane ? pane.scrollTop : window.scrollY) > 2);
      if (now !== shown && ref.current) ref.current.dataset.scrolled = shown = now;
    };
    update();
    const target: HTMLElement | Window = pane ?? window;
    target.addEventListener('scroll', update, { passive: true });
    return () => target.removeEventListener('scroll', update);
  }, []);
  const sub = [eyebrow, subtitle].filter((x) => x !== undefined && x !== null && x !== false && x !== '');
  return (
    <header className="desk-bar" ref={ref}>
      {back && <DeskBack to={typeof back === 'string' ? back : undefined} />}
      <div className="desk-bar-head">
        <h1 className="desk-title" ref={head}>
          {title}
        </h1>
        {sub.length > 0 && (
          <div className="desk-bar-sub">
            {sub.map((s, i) => (
              <span key={i}>{s}</span>
            ))}
          </div>
        )}
      </div>
      {right && <div className="desk-bar-right">{right}</div>}
    </header>
  );
}

/**
 * Back on a PC: a round button; where it goes — its name, shown under the mouse (ui/deskTips.tsx). Backspace outside a field
 * is the same button (v1.43, the owner's note #37: «горячая клавиша… назад — кнопка, которая стирает текст»): in the tab in
 * front and the half last clicked only, never under a sheet or a photo (`useDeskHotkeys`), never as an × (a tab or a half
 * is closed only by the mouse).
 */
function DeskBack({ to }: { to?: string }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const title = useScreenTitle();
  const button = useRef<HTMLButtonElement>(null);
  // The job beside the main one (v0.80): «Назад» goes back in its own pane — and at its first screen closes it (×).
  const pane = useDeskPane();
  const back = pane?.back;
  // (An × closes a tab or a half: Backspace never does — only a step back.)
  useDeskHotkeys([['backspace', () => button.current?.click()]], !pane?.closes);
  if (back)
    return (
      <button ref={button} type="button" className="desk-back" aria-label={t(pane.closes ? 'common.close' : 'common.back')} onClick={back} data-pane-back>
        {pane.closes ? <IconX size={20} stroke={2.2} aria-hidden /> : <IconChevronLeft size={20} stroke={2.2} aria-hidden />}
      </button>
    );
  const name = to ? title(to) : t('common.back');
  const label = typeof name === 'string' && name ? name : t('common.back');
  return (
    <button ref={button} type="button" className="desk-back" aria-label={label} onClick={() => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate(to ?? '/'))}>
      <IconChevronLeft size={20} stroke={2.2} aria-hidden />
    </button>
  );
}

/**
 * The phone's screen header (design/calm, the owner's calibration 01/12/2026: «компактная строка», not the 34-pt large
 * title — docs/design/DESIGN.md): one bar — back, the screen's name at the left, its buttons at the right. What stood over
 * and under the large title (the job's number and day, its VIN) is a small line right under the bar. The bar lives
 * outside the screen's scroll view, so it never moves when the content bounces; once content scrolls under it, its
 * canvas shows. `inline` (WhatsApp's chat head) and `lead` keep their own bar, the title in it as before.
 */
function PhoneHeader({ title, back, backLabel, right, subtitle, eyebrow, inline, lead, corner, under }: HeaderProps) {
  const screen = useScreen();
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target: HTMLElement | Window = screen?.scroller.current ?? window;
    let frame = 0;
    // Written only when it changes: a scroll far below the top touches no style at all.
    let shownScrolled = '';
    const update = () => {
      frame = 0;
      const bar = barRef.current;
      // Content under the bar: its canvas shows.
      const y = target instanceof Window ? target.scrollY : target.scrollTop;
      const scrolled = String(y > 2);
      if (bar && scrolled !== shownScrolled) {
        shownScrolled = scrolled;
        bar.dataset.scrolled = scrolled;
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    // The first look a frame later, not while the screen is being built (v1.46.3: reading the scroll there made the browser lay
    // the whole new screen out at once — ~170 ms of the start on a slow phone).
    schedule();
    target.addEventListener('scroll', schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      target.removeEventListener('scroll', schedule);
    };
  }, [screen]);
  const calm = !inline && !lead;
  // v1.123: the small line of any screen — who, how many, which days — stands in the bar under its name, as a job's does (it hung 40 pt
  // below the title and pushed the content down). Not a line of words (a claim's plate) — under the bar, as before.
  const said = [eyebrow, subtitle].filter((x): x is string => typeof x === 'string' && !!x);
  const line = under ?? (said.length ? said.join(' · ') : undefined);
  const over = typeof eyebrow === 'string' ? undefined : eyebrow;
  const below = typeof subtitle === 'string' ? undefined : subtitle;
  const bar = (
    <div className="nav-bar" data-compact={!!inline} data-calm={calm || undefined} data-inline={inline || undefined} data-lead={lead ? true : undefined} data-left={back || corner ? true : undefined} ref={barRef}>
      <div className="nav-left" style={{ minWidth: 0 }}>
        {back && <BackButton to={typeof back === 'string' ? back : undefined} label={backLabel} />}
        {!back && corner}
        {lead}
      </div>
      {calm && line ? (
        // v1.108 (a job): its name and, small under it, its number and day — both in the bar.
        <div className="nav-title nav-heading" data-page={under ? undefined : true}>
          <h1 className="large-title">{title}</h1>
          <div className="page-eyebrow">{line}</div>
        </div>
      ) : calm ? (
        // The screen's heading itself (it was the large title's): «.large-title» kept for the checks that read it.
        <h1 className="nav-title large-title">{title}</h1>
      ) : (
        !lead && (
          <div className="nav-title" aria-hidden>
            {title}
          </div>
        )
      )}
      <div className="nav-right">{right}</div>
    </div>
  );
  return (
    <>
      {screen ? createPortal(bar, screen.nav) : bar}
      {calm && (over || below) && (
      <header className="page-head" data-calm>
        {over && (
          <div className="page-eyebrow">{over}</div>
        )}
        {below && (
          <Text size="sm" c="dimmed" component="div" mt={2}>
            {below}
          </Text>
        )}
      </header>
      )}
    </>
  );
}

export function Section({ title, description, action, children, mt = 'xl' }: { title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; mt?: string | number }) {
  return (
    <Box mt={mt}>
      <Group justify="space-between" align="flex-end" mb={8} wrap="nowrap" gap="sm" px={2} className="section-head">
        <Box style={{ minWidth: 0 }}>
          <Title order={5} fz={20} lh={1.25} style={{ letterSpacing: '-0.015em' }}>
            {title}
          </Title>
          {description && (
            <Text size="sm" c="dimmed" mt={2} lh={1.35}>
              {description}
            </Text>
          )}
        </Box>
        {action && <Box style={{ flexShrink: 0 }}>{action}</Box>}
      </Group>
      {children}
    </Box>
  );
}

/** iOS inset group: an optional small caption above, white rounded block, optional note below. */
export function RowGroup({ title, note, children, mt = 'lg' }: { title?: ReactNode; note?: ReactNode; children: ReactNode; mt?: string | number }) {
  return (
    <Box mt={mt}>
      {title && <div className="group-title">{title}</div>}
      <div className="ios-group">{children}</div>
      {note && <div className="group-note">{note}</div>}
    </Box>
  );
}

/**
 * A time of the day kept in the settings («22:00», v1.122): written once — on leaving the field, Enter, the page or the app left — not at
 * each digit: the value comes back from the base a moment later, and typed on a PC «2330» became 15:00.
 */
export function TimeField({ value, onSave, ...rest }: { value: string; onSave: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'type' | 'onChange'>) {
  const [draft, setDraft] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  const now = useRef({ draft, value, onSave });
  now.current = { draft, value, onSave };
  const save = () => {
    const x = now.current;
    if (x.draft === undefined || x.draft === x.value) return;
    if (minutesOf(x.draft) === undefined) return setDraft(undefined);
    x.value = x.draft;
    x.onSave(x.draft);
  };
  useEffect(() => {
    if (document.activeElement !== field.current) setDraft(undefined);
  }, [value]);
  useEffect(() => {
    const hide = () => document.visibilityState === 'hidden' && save();
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      const x = now.current;
      if (x.draft !== undefined && x.draft !== x.value && minutesOf(x.draft) !== undefined) x.onSave(x.draft);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <input ref={field} type="time" className="time-input" value={draft ?? value} onChange={(e) => setDraft(e.currentTarget.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} {...rest} />;
}

/** A row of an iOS group: label on the left, value or field on the right. */
export function FormRow({ label, children, onClick, align = 'right', chevron }: { label?: ReactNode; children?: ReactNode; onClick?: () => void; align?: 'left' | 'right'; chevron?: boolean }) {
  return (
    <div
      className={`ios-row${align === 'left' ? ' left' : ''}${onClick ? ' clickable' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick()) : undefined}
    >
      {label !== undefined && <span className="label">{label}</span>}
      <div className="value" style={align === 'right' ? { display: 'flex', justifyContent: 'flex-end', textAlign: 'right' } : undefined}>
        {children}
      </div>
      {chevron && <IconChevronRight size={18} color="var(--mantine-color-gray-4)" style={{ flexShrink: 0, marginRight: -4 }} />}
    </div>
  );
}

/** An inset group of rows. With `animate` the rows come, go and change places with motion (ui/motion). */
export function List({ children, animate, className }: { children: ReactNode; animate?: boolean; className?: string }) {
  const ref = useAutoAnimate<HTMLDivElement>(!!animate);
  return (
    <div className={className ? `list ${className}` : 'list'} ref={ref}>
      {children}
    </div>
  );
}

export function ListRow({
  left,
  title,
  subtitle,
  right,
  onClick,
  chevron,
  handlers,
  selected,
  trailing,
  leading,
  dim,
  grip,
  titleClamp = 3,
  below,
  'data-route': route,
}: {
  left?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  /** More pointer handlers on the row (a long press). */
  handlers?: HTMLAttributes<HTMLDivElement>;
  /** Picked in a selection (the row is tinted). */
  selected?: boolean;
  /** What a swipe to the left uncovers (delete, take off), as in the iPhone's lists; several — side by side (v1.145). */
  trailing?: SwipeSide;
  /** What a swipe to the right uncovers (done, agreed). */
  leading?: SwipeSide;
  /** Finished with (work done): the row steps back so what is left stands out. */
  dim?: boolean;
  /** The handle that moves the row in edit mode (≡, `ui/sortable.ts`), at its very end. */
  grip?: ReactNode;
  /** How many lines the title may take (0 — all: a job's line, its whole name — v1.06.1). */
  titleClamp?: number;
  /** A block of its own under the title and subtitle (v1.06.1: the history's prices of a job's part). */
  below?: ReactNode;
  /** The screen the row opens (v0.89): on a PC a right click opens it in a new tab (App.tsx `DeskRouteMenu`). */
  'data-route'?: string;
}) {
  const sw = useSwipeRow({ trailing: swipeEnd(trailing), leading: swipeEnd(leading) });
  // On a PC (v0.41) there is no finger to swipe with: the same actions are buttons that show under the mouse.
  const desk = useDesk();
  const swipes = swipeSpecs(trailing).length + swipeSpecs(leading).length > 0;
  // A long press and a swipe on the same row: both see the finger.
  const h = handlers as Partial<Record<'onTouchStart' | 'onTouchMove' | 'onTouchEnd' | 'onTouchCancel', (e: React.TouchEvent<HTMLDivElement>) => void>> | undefined;
  const touch = swipes
    ? {
        onTouchStart: (e: React.TouchEvent<HTMLDivElement>) => (h?.onTouchStart?.(e), sw.handlers.onTouchStart(e)),
        onTouchMove: (e: React.TouchEvent<HTMLDivElement>) => (h?.onTouchMove?.(e), sw.handlers.onTouchMove(e)),
        onTouchEnd: (e: React.TouchEvent<HTMLDivElement>) => (h?.onTouchEnd?.(e), sw.handlers.onTouchEnd(e)),
        onTouchCancel: (e: React.TouchEvent<HTMLDivElement>) => (h?.onTouchCancel?.(e), sw.handlers.onTouchCancel()),
      }
    : undefined;
  const ground = (s: SwipeSpec) => s.ground ?? `var(--mantine-color-${s.color}-${s.color === 'green' ? 'filled' : '6'})`;
  const action = (side: SwipeSide, lead: boolean) => {
    const list = swipeSpecs(side);
    const open = sw.open === (lead ? 'leading' : 'trailing');
    if (!list.length) return null;
    return (
      <span className={`swipe-action${lead ? ' lead' : ''}${list.length > 1 ? ' many' : ''}`} style={{ background: ground(list[lead ? list.length - 1 : 0]) }} aria-hidden={!open}>
        {list.map((s) => (
          <button
            key={s.label}
            type="button"
            className="swipe-btn"
            style={list.length > 1 ? { background: ground(s) } : undefined}
            tabIndex={open ? 0 : -1}
            onClick={(e) => {
              e.stopPropagation();
              sw.close();
              s.onCommit();
            }}
          >
            <s.icon size={22} stroke={1.9} aria-hidden />
            <span>{s.label}</span>
          </button>
        ))}
      </span>
    );
  };
  const click = onClick && (() => !(swipes && sw.consumeClick()) && onClick());
  // PC (v0.63.3, the owner: «часто случайно нажимаю и удаляется»): an action the phone does only by a tap on the button its
  // swipe uncovered (`full: false` — deleting a line, dropping it) takes a second click here — the first one turns the
  // button into «Удалить?»; the mouse leaving the row, or four seconds, let it go.
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(null), 4000);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return (
    <div
      {...handlers}
      {...touch}
      onMouseLeave={(e) => {
        handlers?.onMouseLeave?.(e);
        if (armed) setArmed(null);
      }}
      data-selected={selected || undefined}
      data-done={dim || undefined}
      data-below={below ? true : undefined}
      data-route={route}
      aria-pressed={selected}
      className={`list-row${onClick ? ' clickable' : ''}${swipes ? ' swipe-row' : ''}`}
      style={swipes ? sw.style : undefined}
      data-swiping={(swipes && sw.dragging) || undefined}
      data-past={(swipes && sw.past) || undefined}
      onClick={click || (swipes ? () => void sw.consumeClick() : undefined)}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      // The row's own key only (v1.95): Enter on a button inside it («+ Цена» on a job's line) is that button's — the row took it
      // and opened its card instead.
      onKeyDown={onClick ? (e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick()) : undefined}
    >
      {trailing && action(trailing, false)}
      {leading && action(leading, true)}
      {left}
      <div className="body">
        <Text className="title" lineClamp={titleClamp || undefined} component="div">
          {typeof title === 'string' ? keepNumbers(title) : title}
        </Text>
        {/* v1.39 (design audit 02/12, С6): a number does not break from what it counts («90 / 000 км», «1 / машина»). */}
        {subtitle && (
          <Text className="subtitle" component="div">
            {typeof subtitle === 'string' ? keepNumbers(subtitle) : subtitle}
          </Text>
        )}
      </div>
      {right}
      {chevron && <IconChevronRight size={18} stroke={2.4} className="chevron" aria-hidden />}
      {grip}
      {below && <div className="row-below">{below}</div>}
      {desk && swipes && (
        <span className="row-hover">
          {[...swipeSpecs(leading), ...swipeSpecs(trailing)].map((s) => (
              <button
                key={s.label}
                type="button"
                className="row-hover-btn"
                data-armed={armed === s.label || undefined}
                style={{ '--c': `var(--mantine-color-${s.color}-6)`, '--c-ink': `var(--mantine-color-${s.color}-light-color)` } as React.CSSProperties}
                onClick={(e) => {
                  e.stopPropagation();
                  if (s.full === false && armed !== s.label) return setArmed(s.label);
                  setArmed(null);
                  s.onCommit();
                }}
              >
                <s.icon size={16} stroke={2} aria-hidden />
                {armed === s.label ? `${s.label}?` : s.label}
              </button>
            ))}
        </span>
      )}
    </div>
  );
}

/**
 * The iOS search bar: a grey rounded field with a magnifier, a clear button once there is text and,
 * on a phone, "Cancel" while it is in use.
 */
export function SearchField({
  value,
  onChange,
  placeholder,
  autoFocus,
  onSubmit,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  onSubmit?: () => void;
}) {
  const { t } = useTranslation();
  const phone = usePhone();
  const ref = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState(false);
  return (
    <div className="search-bar">
      <label className="search-field">
        <IconSearch size={18} stroke={2.2} aria-hidden />
        <input
          ref={ref}
          type="search"
          enterKeyHint="search"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          autoComplete="off"
          placeholder={placeholder}
          aria-label={placeholder}
          autoFocus={autoFocus}
          data-autofocus={autoFocus || undefined}
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              onSubmit?.();
              if (phone) ref.current?.blur();
            }
            if (e.key === 'Escape') {
              onChange('');
              ref.current?.blur();
            }
          }}
        />
        {value && (
          <button
            type="button"
            className="search-clear"
            aria-label={t('common.clear')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange('');
              ref.current?.focus();
            }}
          >
            <IconX size={13} stroke={3} />
          </button>
        )}
      </label>
      {phone && (focus || value) && (
        <button
          type="button"
          className="search-cancel"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange('');
            ref.current?.blur();
          }}
        >
          {t('common.cancel')}
        </button>
      )}
    </div>
  );
}

/** An address of something that is not there any more (deleted on another device, an old link): the bar with «‹», and the word. */
export function NotFound() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader back title="" />
      <EmptyState icon={IconSearch} title={t('err.notFound')} />
    </>
  );
}

export function Kpi({ label, value, hint, color, onClick }: { label: ReactNode; value: ReactNode; hint?: ReactNode; color?: string; onClick?: () => void }) {
  return (
    <div
      className={`kpi${onClick ? ' tap' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick()) : undefined}
    >
      <span className="eyebrow">{label}</span>
      <span className="value" style={color ? { color: `var(--mantine-color-${color}-text, var(--mantine-color-${color}-6))` } : undefined}>
        {value}
      </span>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </div>
  );
}

export function EmptyState({ icon: I, title, children, action }: { icon?: Icon; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <Stack align="center" gap={8} px="md" ta="center" className="empty-state">
      {I && (
        <span className="empty-icon" aria-hidden>
          <I size={30} stroke={1.8} />
        </span>
      )}
      {title && (
        <Text fw={700} fz={20} lh={1.25}>
          {title}
        </Text>
      )}
      {children && (
        <Text size="sm" c="dimmed" maw={360}>
          {children}
        </Text>
      )}
      {action && <Box mt={6}>{action}</Box>}
    </Stack>
  );
}

/**
 * An inline tip like iOS TipKit: a tinted symbol, a title and a message; its actions are tinted
 * words under a hairline (the message keeps the whole width instead of sharing it with a button).
 */
export function Tip({
  icon: I,
  color = 'cobalt',
  title,
  children,
  actions,
  onClose,
}: {
  icon: Icon;
  color?: string;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  onClose?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="tip surface rise-enter">
      <div className="tip-main">
        <span className="tip-icon" style={{ color: `var(--mantine-color-${color}-6)` }} aria-hidden>
          <I size={30} stroke={1.6} />
        </span>
        <div className="tip-text">
          <div className="tip-title">{title}</div>
          {children && <div className="tip-body">{children}</div>}
        </div>
        {onClose && (
          <ActionIcon variant="subtle" color="gray" size={30} className="tip-close" aria-label={t('common.close')} onClick={onClose}>
            <IconX size={16} stroke={2.4} />
          </ActionIcon>
        )}
      </div>
      {actions && <div className="tip-actions">{actions}</div>}
    </div>
  );
}

/** Animated green check for "signed" / "paid" moments. */
export function SuccessMark({ size = 64 }: { size?: number }) {
  return (
    <span className="success-mark" style={{ width: size, height: size, flexShrink: 0 }} aria-hidden>
      <svg width={size} height={size} viewBox="0 0 64 64">
        <circle className="circle" cx="32" cy="32" r="32" fill="var(--mantine-color-green-6)" />
        <path className="tick" d="M19 33.5l8.5 8.5L45.5 24" fill="none" stroke="#fff" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/**
 * The mark of a moment done — the car handed over, the job paid (ui/motion `celebrate`): a green tick
 * drawn on a glass disc in the middle of the screen, a word under it, gone in a second. It takes no
 * taps and blocks nothing.
 */
export function Celebration() {
  const [mark, setMark] = useState<{ label: string; n: number } | null>(null);
  useEffect(() => {
    let timer = 0;
    const off = onCelebrate((label) => {
      window.clearTimeout(timer);
      setMark((m) => ({ label, n: (m?.n ?? 0) + 1 }));
      timer = window.setTimeout(() => setMark(null), 1500);
    });
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, []);
  if (!mark) return null;
  return createPortal(
    <div className="celebration" key={mark.n} role="status" aria-live="polite">
      <div className="celebration-disc glass">
        <SuccessMark size={72} />
        <span>{mark.label}</span>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Primary actions pinned to the bottom of the screen (above the phone tab bar, or on the keyboard
 * while typing). On a phone the bar belongs to its screen but sits outside its scroll view, so it is
 * at the very bottom from the first frame and moves with the screen; on a PC it closes the content.
 */
/** `full` — a mode of its own (picking lines): the bar takes the whole width, the job's «＋» steps aside (v0.99). */
export function StickyBar({ children, full }: { children: ReactNode; full?: boolean }) {
  const screen = useScreen();
  const bar = (
    <div className="sticky-bar no-print" data-full={full || undefined}>
      {children}
    </div>
  );
  return screen ? createPortal(bar, screen.bottom) : bar;
}

export interface TabItem {
  value: string;
  label: ReactNode;
  count?: number;
  /** A colour of the theme (a job's step): its symbol is tinted, and the pill takes the colour once chosen. */
  color?: string;
  icon?: Icon;
  /** Something behind the tab asks for a look: a small orange dot by its word; the text says so to a screen reader. */
  dot?: string;
}

/**
 * Horizontal pill tabs that scroll instead of wrapping. The dark pill slides from the old tab to the
 * new one (like the thumb of a segmented control), in the tab's own colour when it has one; the active
 * tab is always scrolled into view.
 */
export function ScrollTabs({
  value,
  onChange,
  items,
  mb = 'md',
  onHold,
  onReorder,
  segmented,
}: {
  value: string;
  onChange: (v: string) => void;
  items: TabItem[];
  mb?: string;
  /** A long press on a tab (right click on a PC) — the board opens its «Вид» there; the tap after it is not a tap. */
  onHold?: () => void;
  /** The tabs put in another order by hand (v1.108): held and pulled aside — ui/tabMove.ts; gets their new order. */
  onReorder?: (values: string[]) => void;
  /**
   * Two or three views of one thing (the job and its notes): the iPhone's segmented control — a grey track, the
   * chosen one white, the parts equal (v0.57). Without it, a row of capsules (the board's steps, the money's pages).
   */
  segmented?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const ready = useRef(false);
  const hold = useLongPress(() => onHold?.());
  const desktop = !usePhone();
  const hasSelection = desktop && items.some((tab) => tab.value === value);
  // Tabs in another order (the board's «Вид»): the pill goes to where its tab is now.
  const order = items.map((it) => it.value).join('|');
  useTabMove(ref, order, onReorder);
  useEffect(() => {
    const root = ref.current;
    const el = root?.querySelector<HTMLElement>('[data-active="true"]');
    const p = pill.current;
    if (!root || !p) return;
    const place = () => {
      const active = root.querySelector<HTMLElement>('[data-active="true"]');
      if (!active) {
        p.style.opacity = '0';
        return;
      }
      p.style.opacity = '1';
      p.style.setProperty('--pill', active.dataset.tint ? `var(--mantine-color-${active.dataset.tint}-filled)` : 'var(--app-pill)');
      p.style.transform = `translateX(${active.offsetLeft}px)`;
      p.style.width = `${active.offsetWidth}px`;
      p.style.height = `${active.offsetHeight}px`;
    };
    place();
    // The first placement happens before paint and must not slide in from nowhere.
    if (!ready.current) {
      ready.current = true;
      requestAnimationFrame(() => root.setAttribute('data-ready', 'true'));
    }
    // The row, and each tab: a count that appears (or grows) widens its tab, the pill follows.
    const ro = new ResizeObserver(place);
    ro.observe(root);
    root.querySelectorAll(':scope > button').forEach((b) => ro.observe(b));
    if (!el) return () => ro.disconnect();
    // (The strip is the tabs' own offset parent: their place is in it already — with its own taken off, the tab just chosen at the end of a
    // long strip went out of sight. A phone's — clear of the fades at its ends, v1.164.1.)
    const left = el.offsetLeft;
    if (desktop) {
      if (left < root.scrollLeft + 8 || left + el.offsetWidth > root.scrollLeft + root.clientWidth - 8) root.scrollTo({ left: Math.max(0, left - 24), behavior: 'smooth' });
    } else {
      const to = tabShow({ left, width: el.offsetWidth }, { scroll: root.scrollLeft, view: root.clientWidth, length: root.scrollWidth });
      if (to !== undefined) root.scrollTo({ left: to, behavior: 'smooth' });
    }
    return () => ro.disconnect();
  }, [value, order]);
  return (
    <Box mb={mb} className="scroll-tabs" role="tablist" ref={ref} data-segmented={segmented || undefined} {...(onHold ? hold.handlers : {})}>
      <span className="scroll-tabs-pill" ref={pill} aria-hidden />
      {items.map((it) => (
        <button
          key={it.value}
          type="button"
          role="tab"
          data-tab={it.value}
          data-active={it.value === value}
          data-tint={it.color}
          aria-selected={it.value === value}
          tabIndex={hasSelection && it.value !== value ? -1 : undefined}
          onKeyDown={(e) => {
            if (!desktop || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>(':scope > button') ?? []);
            const i = buttons.indexOf(e.currentTarget);
            if (i < 0) return;
            const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1
              : e.key === 'ArrowRight' ? (i + 1) % buttons.length
              : e.key === 'ArrowLeft' ? (i + buttons.length - 1) % buttons.length : -1;
            if (next < 0) return;
            e.preventDefault();
            e.stopPropagation();
            buttons[next].focus();
            if (next !== i) onChange(items[next].value);
          }}
          onClick={() => {
            if (onHold && hold.consumeClick()) return;
            onChange(it.value);
          }}
          style={it.color ? ({ '--c': `var(--mantine-color-${it.color}-light-color)`, '--cf': `var(--mantine-color-${it.color}-filled)` } as React.CSSProperties) : undefined}
        >
          {it.icon && <it.icon size={16} stroke={2.3} className="tab-icon" aria-hidden />}
          {it.label}
          {it.dot && <span className="tab-dot" role="img" aria-label={it.dot} />}
          {it.count !== undefined && <span className="count">{it.count}</span>}
        </button>
      ))}
    </Box>
  );
}

/** Placeholder while a screen loads from the device database (fades in only if loading is slow). */
export function PageSkeleton({ variant = 'list' }: { variant?: 'list' | 'detail' }) {
  return (
    <div className="skeleton-page" aria-busy="true">
      <Box className="skeleton" h={12} w={120} mb={10} />
      <Box className="skeleton" h={26} w="55%" mb={24} />
      {variant === 'detail' ? (
        <>
          <Box className="skeleton" h={150} mb={14} style={{ borderRadius: 'var(--mantine-radius-lg)' }} />
          <Box className="skeleton" h={90} mb={24} style={{ borderRadius: 'var(--mantine-radius-lg)' }} />
          <Group gap={8} mb={16}>
            {[90, 80, 110, 70].map((w, i) => (
              <Box key={i} className="skeleton" h={36} w={w} style={{ borderRadius: 999 }} />
            ))}
          </Group>
        </>
      ) : (
        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm" mb={24}>
          {[0, 1, 2, 3].map((i) => (
            <Box key={i} className="skeleton" h={84} style={{ borderRadius: 'var(--mantine-radius-lg)' }} />
          ))}
        </SimpleGrid>
      )}
      <Stack gap="sm">
        {[0, 1, 2].map((i) => (
          <Box key={i} className="skeleton" h={96} style={{ borderRadius: 'var(--mantine-radius-lg)' }} />
        ))}
      </Stack>
    </div>
  );
}

/** Round contact buttons: WhatsApp, Telegram, call (nothing while the customer has no phone yet). */
/**
 * The action tiles of an iPhone contact card: WhatsApp, Telegram and a call, an icon over a word, in
 * equal tiles under the name. Only what the customer can be reached by (no `tel:` without a number).
 */
export function ContactTiles({ phone, whatsapp, telegram, whatsappHref, children }: { /** Tiles of its own after these (v1.149: «Новый заказ» on the customer's card). */ children?: ReactNode; phone: string; whatsapp?: string; telegram?: string; /** A chat link of its own (a supplier's from the workbook). */ whatsappHref?: string }) {
  const { t } = useTranslation();
  const tiles: { href: string; icon: Icon; label: string; color: string; external: boolean }[] = [];
  if (whatsappHref || whatsapp || phone) tiles.push({ href: whatsappHref ?? whatsappUrl(whatsapp || phone, ''), icon: IconBrandWhatsapp, label: 'WhatsApp', color: 'green', external: true });
  // Telegram only when it is written down (v0.99, audit Ч22): in the UAE a number is WhatsApp, rarely Telegram.
  if (telegram) tiles.push({ href: telegramChatUrl(phone, telegram), icon: IconBrandTelegram, label: 'Telegram', color: 'cobalt', external: true });
  if (phone) tiles.push({ href: `tel:${phone}`, icon: IconPhone, label: t('customer.call'), color: 'green', external: false });
  if (!tiles.length && !children) return null;
  return (
    <div className="contact-tiles">
      {tiles.map((x) => (
        <a key={x.label} className="contact-tile" href={x.href} target={x.external ? '_blank' : undefined} rel={x.external ? 'noopener' : undefined}>
          <x.icon size={24} stroke={1.8} style={{ color: `var(--mantine-color-${x.color}-6)` }} aria-hidden />
          <span>{x.label}</span>
        </a>
      ))}
      {children}
    </div>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <Group gap={9} wrap="nowrap">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#1C1C1E" />
        <path d="M6.5 19.5l2.2-5.6a3 3 0 012.8-1.9h9a3 3 0 012.8 1.9l2.2 5.6v4.2a1 1 0 01-1 1h-2a1 1 0 01-1-1v-1H10.5v1a1 1 0 01-1 1h-2a1 1 0 01-1-1z" fill="#fff" />
        <path d="M9.6 17.2l1.5-3.4a1 1 0 01.9-.6h8a1 1 0 01.9.6l1.5 3.4z" fill="#1C1C1E" />
        <circle cx="11" cy="20.3" r="1.4" fill="#1C1C1E" />
        <circle cx="21" cy="20.3" r="1.4" fill="#1C1C1E" />
      </svg>
      <span style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: size * 0.64, letterSpacing: '-0.01em' }}>MyGarage</span>
    </Group>
  );
}

/* ---------------- Inputs & media ---------------- */

/** Amount input in AED that stores fils. */
export function MoneyInput({
  label,
  value,
  onChange,
  required,
  description,
  error,
  autoFocus,
  size = 'md',
  ariaLabel,
  leftSection,
  big,
  readOnly,
  bare,
}: {
  label: ReactNode;
  /** v1.06.2: without «AED» after it — a sheet where every figure is in dirhams (a line's prices). */
  bare?: boolean;
  /** Shown, not typed in (the sum a sheet acts on as it is). */
  readOnly?: boolean;
  /** In a row whose label is beside it: the field's name for screen readers (and tests). */
  ariaLabel?: string;
  /** Before the amount (a quantity: "4 ×" — the price is per unit). */
  leftSection?: ReactNode;
  value: number | undefined;
  onChange: (fils: number | undefined) => void;
  required?: boolean;
  description?: ReactNode;
  error?: ReactNode;
  autoFocus?: boolean;
  size?: 'xs' | 'sm' | 'md';
  /** The sum is what the sheet is about (money in or out): large rounded figures, the name only for screen readers. */
  big?: boolean;
}) {
  // A filled-in amount reads as the app writes amounts: "31.50" in both languages (design/calm: the UAE's way).
  // Two figures after the point, always (v1.06.2, the design audit: «45» in the field, «47.25» in the sums under it); a tap
  // selects the figure, so typing replaces it.
  const asText = (fils: number | undefined) => {
    // none — the grey «0» of an empty field (not a black «0,00»)
    if (fils === undefined || fils === 0) return '';
    return formatAed(fils, undefined, false);
  };
  const [text, setText] = useState(() => asText(value));
  useEffect(() => {
    const parsed = parseAed(text);
    if ((parsed ?? undefined) !== value) setText(asText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <TextInput
      label={big ? undefined : label}
      aria-label={big && typeof label === 'string' ? label : ariaLabel}
      className={big ? 'money-big' : undefined}
      style={big ? ({ '--amount-chars': Math.max(1, text.length) } as React.CSSProperties) : undefined}
      description={description}
      required={required}
      inputMode="decimal"
      enterKeyHint="done"
      size={size}
      leftSection={
        leftSection && (
          <Text size="sm" c="dimmed" fw={600} style={{ whiteSpace: 'nowrap' }}>
            {leftSection}
          </Text>
        )
      }
      leftSectionWidth={leftSection ? 52 : undefined}
      rightSection={
        bare ? undefined : (
          <Text size="xs" c="dimmed" fw={600}>
            AED
          </Text>
        )
      }
      rightSectionWidth={bare ? undefined : 48}
      value={text}
      readOnly={readOnly}
      // In a form row (no label above) an empty amount still reads as a field: "0" in grey.
      placeholder={label === undefined || big ? '0' : undefined}
      // Not an amount (v1.18.3, audit Д3: «12.3456», «1,25,0») — the field says so, nothing is rounded.
      error={error ?? (text.trim() && parseAed(text) === null ? true : undefined)}
      data-money-bad={text.trim() && parseAed(text) === null ? 'true' : undefined}
      autoFocus={autoFocus}
      // In a sheet, the sheet's own first focus goes here too (v1.40.3, the iPhone recording of 03/12: without it Mantine's
      // focus trap moved the focus from the amount to the sheet's ×, and the keyboard never came — «+ Цена», «Расход»).
      data-autofocus={autoFocus || undefined}
      // Tapping a filled amount selects it, so typing replaces the old price instead of appending.
      onFocus={(e) => e.currentTarget.select()}
      // Typed «45» reads «45,00» once the finger is off it.
      onBlur={() => setText((x) => (x.trim() ? asText(parseAed(x) ?? undefined) || x : x))}
      styles={{ input: { fontVariantNumeric: 'tabular-nums' } }}
      onChange={(e) => {
        setText(e.currentTarget.value);
        const f = parseAed(e.currentTarget.value);
        onChange(f ?? undefined);
      }}
    />
  );
}

/**
 * A picture that fades in once it is decoded (`.media-pic`); one known before (`at`) is there at once. `onIn` — once
 * it is fully in (its fade over): the preview under it may go. One that does not load is never drawn (v1.126, note №147: no broken
 * «?») — `onBroken` says so.
 */
function RevealImg({ src, at, onIn, onBroken }: { src: string; at: boolean; onIn?: () => void; onBroken?: () => void }) {
  const [shown, setShown] = useState(at);
  useEffect(() => {
    if (!shown || at || !onIn) return;
    // The fade is --dur-3 (300 ms); without motion (reduced) there is no fade to wait for — the same moment then.
    const t = setTimeout(onIn, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);
  return (
    <img
      src={src}
      alt=""
      decoding="async"
      draggable={false}
      className="media-pic"
      data-in={shown || undefined}
      onError={() => {
        setShown(false);
        onBroken?.();
      }}
      onLoad={(e) => {
        if (shown) return;
        const img = e.currentTarget;
        // Decoded first, then faded in: no half-drawn frame.
        void (img.decode ? img.decode().catch(() => undefined) : Promise.resolve()).then(() => setShown(true));
      }}
    />
  );
}

/**
 * A stored photo: the thumbnail (400 px, lists), the card size (`card`, 1080 px — a card across the
 * phone) or the photo itself. One shown before is drawn at once (a list coming back, a row rendered
 * again). A new one (v0.41.3, the user: «сначала чёрный фон, потом резко появляется»): the small preview at once
 * (it is here, or 30 KB from the server), the sharp one fading in over it as it comes; no spinner per photo.
 */
export function MediaImage({ id, thumb = true, card, h = 90, w, radius = 'md', onClick }: { id: string; thumb?: boolean; card?: boolean; h?: number | string; w?: number | string; radius?: string; onClick?: () => void }) {
  const sharp = !!card || !thumb;
  const bigKey = `${id}:${card ? 'c' : 'f'}`;
  const knownBig = () => (card ? cachedCardUrl(id) : thumb ? undefined : cachedMediaUrl(id, false));
  // What was there when this photo first showed: drawn at once, not faded in.
  const [atMount] = useState(() => ({ small: cachedMediaUrl(id, true), big: knownBig() }));
  const [small, setSmall] = useState<{ id: string; url?: string }>();
  const [big, setBig] = useState<{ key: string; url?: string }>();
  // The sharp one faded in over the preview: the preview goes (one picture in the frame, not two).
  const [covered, setCovered] = useState<string>();
  // An address made here that died (v1.126): forgotten, the photo read again — twice at most.
  const [again, setAgain] = useState(0);
  const heal = (url: string) => {
    if (!forgetMediaUrl(url)) return;
    setSmall((s) => (s?.url === url ? undefined : s));
    setBig((s) => (s?.url === url ? undefined : s));
    setAgain((n) => Math.min(2, n + 1));
  };
  const bigUrl = sharp ? (knownBig() ?? (big?.key === bigKey ? big.url : undefined)) : undefined;
  const smallUrl = cachedMediaUrl(id, true) ?? (small?.id === id ? small.url : undefined);
  useEffect(() => {
    let alive = true;
    // The sharp one known: nothing else is needed.
    if (sharp && knownBig()) return;
    if (!cachedMediaUrl(id, true)) void mediaUrl(id, true).then((u) => alive && setSmall({ id, url: u }));
    if (sharp) void (card ? cardUrl(id) : mediaSrc(id)).then((u) => alive && setBig({ key: bigKey, url: u }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bigKey, sharp, again]);
  return (
    <Box
      h={h}
      w={w ?? h}
      className="surface-soft media-reveal"
      onClick={onClick}
      style={{ borderRadius: radius === '0' ? 0 : `var(--mantine-radius-${radius})`, flexShrink: 0, cursor: onClick ? 'zoom-in' : undefined }}
    >
      {smallUrl && !(sharp && bigUrl && (bigUrl === atMount.big || bigUrl === covered)) && <RevealImg key={`s:${smallUrl}`} src={smallUrl} at={smallUrl === atMount.small} onBroken={() => heal(smallUrl)} />}
      {bigUrl && <RevealImg key={`b:${bigUrl}`} src={bigUrl} at={bigUrl === atMount.big} onIn={() => setCovered(bigUrl)} onBroken={() => heal(bigUrl)} />}
    </Box>
  );
}

export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip label={label} multiline w={240}>
      <span>{children}</span>
    </Tooltip>
  );
}

/** Label/value pair for detail panels. */
export function Field({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Box style={{ minWidth: 0 }} className={className}>
      <div className="eyebrow">{label}</div>
      <Text size="sm" fw={500} mt={2} component="div">
        {children}
      </Text>
    </Box>
  );
}

/**
 * Confirmation for actions that cannot be undone (issuing an invoice, approving by the no-call limit).
 * The confirm button shows progress; the sheet closes only when `onConfirm` resolves to a truthy value
 * (use `run(async () => { ...; return true; })`, which resolves to undefined on error).
 */
type ConfirmProps = {
  opened: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  confirmLabel: ReactNode;
  color?: string;
  icon?: ReactNode;
  onConfirm: () => Promise<unknown>;
  /** A second way to go (an action sheet of two): both full width, the sheet's × is the way back. */
  secondary?: { label: ReactNode; color?: string; onClick: () => Promise<unknown> };
  /** Not yet (a word to type first, v0.99): the action stays off. */
  waiting?: boolean;
};

/* Made only once it is first asked for (a job keeps several of these, mostly never opened). */
export function ConfirmModal(props: ConfirmProps) {
  return <LazySheet opened={props.opened}>{(o) => <ConfirmSheet {...props} opened={o} />}</LazySheet>;
}

function ConfirmSheet({
  opened,
  onClose,
  title,
  children,
  confirmLabel,
  color,
  icon,
  onConfirm,
  secondary,
  waiting,
}: ConfirmProps) {
  const { t } = useTranslation();
  const phone = usePhone();
  const [busy, setBusy] = useState<false | 'main' | 'second'>(false);
  // Running now (set at once — a second tap in the same frame does nothing), whatever the sheet does meanwhile;
  // and done — after a success the button stays busy while the sheet slides out (an invoice issued twice →
  // a false error), until the sheet is opened anew.
  const running = useRef(false);
  const done = useRef(false);
  useEffect(() => {
    if (!opened) return;
    done.current = false;
    if (!running.current) setBusy(false);
  }, [opened]);
  const go = async (which: 'main' | 'second', fn: () => Promise<unknown>) => {
    if (running.current || done.current) return;
    running.current = true;
    setBusy(which);
    const started = actionStart();
    let ok = false;
    try {
      ok = !!(await fn());
      if (ok) {
        done.current = true;
        onClose();
      }
    } catch {
      // the action reports its own error
    } finally {
      running.current = false;
      if (!ok) setBusy(false);
      tapSettled(started);
    }
  };
  if (secondary)
    return (
      <Modal opened={opened} onClose={onClose} title={title}>
        <Stack gap="md">
          <Box>{children}</Box>
          <Stack gap="xs">
            <Button size="lg" color={color} leftSection={icon} loading={busy === 'main'} disabled={busy === 'second'} onClick={() => void go('main', onConfirm)}>
              {confirmLabel}
            </Button>
            <Button size="lg" variant="light" color={secondary.color} loading={busy === 'second'} disabled={busy === 'main'} onClick={() => void go('second', secondary.onClick)}>
              {secondary.label}
            </Button>
          </Stack>
        </Stack>
      </Modal>
    );
  // A question about one thing (v1.40, design audit 02/12, Л12): a window in the middle on a phone too, as an iPhone asks —
  // no ×, «Отмена» under the action; its words keep a short word with the next one.
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={title}
      withCloseButton={false}
      classNames={{ root: 'mg-alert' }}
      transitionProps={phone ? { transition: 'pop', duration: 200, timingFunction: 'cubic-bezier(0.2, 0.9, 0.3, 1)' } : undefined}
    >
      <Stack gap="md">
        <Box>{typeof children === 'string' ? keepShort(children) : children}</Box>
        {/* As an iPhone asks: the action across the window; cancel quietly under it. */}
        <Stack gap={6}>
          {/* The focus on «Отмена», not on the action (v1.18.8, stress audit Ж2: Enter on a PC issued the invoice). */}
          <Button size="lg" color={color} leftSection={icon} loading={busy === 'main'} disabled={waiting} onClick={() => void go('main', onConfirm)}>
            {confirmLabel}
          </Button>
          <Button size="lg" variant="subtle" color="gray" className="confirm-cancel" onClick={onClose} disabled={!!busy} data-autofocus>
            {t('common.cancel')}
          </Button>
        </Stack>
      </Stack>
    </Modal>
  );
}

export function SelectCard({ active, onClick, children, ...rest }: { active: boolean; onClick: () => void; children: ReactNode } & { [k: `data-${string}`]: string | undefined }) {
  return (
    <UnstyledButton className="choice-card" data-active={active} onClick={onClick} {...rest}>
      {children}
    </UnstyledButton>
  );
}
