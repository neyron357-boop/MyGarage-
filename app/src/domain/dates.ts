import type { Lang } from './types';

export const TZ = 'Asia/Dubai';

let clockOffsetMs = 0;
let lastNow = 0;

export function nowIso(): string {
  if (clockOffsetMs !== 0) return new Date(Date.now() + clockOffsetMs).toISOString();
  // Strictly increasing: two records made within the same millisecond still keep their order
  // (the money book sorts same-day entries by the moment they were recorded).
  lastNow = Math.max(Date.now(), lastNow + 1);
  return new Date(lastNow).toISOString();
}

/** Tests only: forget the last moment given — a test may start its day earlier than the one before it ended. */
export function forgetLastNow(): void {
  lastNow = 0;
}

/**
 * Demo data only: run `fn` as if the current time were `at`, so sample jobs get realistic history
 * (sent three hours ago, closed last week). Normal work never shifts the clock.
 */
export async function runAt<T>(at: string, fn: () => Promise<T>): Promise<T> {
  const prev = clockOffsetMs;
  clockOffsetMs = new Date(at).getTime() - Date.now();
  try {
    return await fn();
  } finally {
    clockOffsetMs = prev;
  }
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Calendar date in Dubai as YYYY-MM-DD. */
export function dubaiDate(iso: string | Date = new Date()): string {
  return dayFmt.format(typeof iso === 'string' ? new Date(iso) : iso);
}

export function monthKey(iso: string | Date = new Date()): string {
  return dubaiDate(iso).slice(0, 7);
}

function parts(iso: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of partsFmt.formatToParts(new Date(iso))) out[p.type] = p.value;
  return out;
}

/** DD/MM/YYYY (Dubai time). Accepts ISO timestamps or YYYY-MM-DD. */
export function formatDate(iso?: string): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }
  const p = parts(iso);
  return `${p.day}/${p.month}/${p.year}`;
}

/**
 * Date on invoices and quotations: "08/11/2026, 09:30" — the same day format as everywhere in the documents, 24 hours, no
 * seconds (v1.40, design audit 02/12, Б1: "8 Nov 2026, 9:30:00 AM · GST" beside "Valid until 09/12/2026" in one quotation).
 */
export function formatDocDate(iso?: string): string {
  if (!iso) return '';
  const p = parts(iso);
  return `${p.day}/${p.month}/${p.year}, ${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '';
  const p = parts(iso);
  const hour = p.hour === '24' ? '00' : p.hour;
  return `${p.day}/${p.month}/${p.year} ${hour}:${p.minute}`;
}

/** The very moment, to the second, Dubai — «11/11/2026 · 19:45:19»: when something was written down. */
export function formatMoment(iso: string): string {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  return `${formatDate(iso)} · ${time}`;
}

export function addDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * 86400000).toISOString();
}

/** "HH:mm" in Dubai. */
export function dubaiTime(iso: string): string {
  const p = parts(iso);
  return `${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}

/**
 * The same moment of the day in Dubai, on another day: an operation moved to another date keeps its time (and so
 * its place among that day's operations).
 */
export function onDubaiDay(iso: string, day: string): string {
  const clock = new Date(new Date(iso).getTime() + 4 * 3600_000).toISOString().slice(10, 23);
  return new Date(`${day}${clock}+04:00`).toISOString();
}

/** A moment in Dubai (UTC+4 all year — no daylight saving): a day and a time. */
export function dubaiAt(day: string, hour: number, minute = 0): string {
  return new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+04:00`).toISOString();
}

/** So many ms are left of the day in Dubai (at midnight itself — a whole day). */
export function untilNextDay(now: Date = new Date()): number {
  return new Date(dubaiAt(shiftDay(dubaiDate(now), 1), 0)).getTime() - now.getTime();
}

/** A calendar day (YYYY-MM-DD) moved by whole days. */
export function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from one calendar day to another (YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86400000);
}

/**
 * A promised moment, short, for the screen: the day ('' — today; "завтра", "пт", "14/11") and the time.
 * The screens put them together ("сегодня к 18:00", "пт к 18:00").
 */
export function whenParts(iso: string, lang: Lang, now: string = nowIso()): { day: string; time: string; today: boolean } {
  const day = dubaiDate(iso);
  const today = dubaiDate(now);
  const time = dubaiTime(iso);
  const ru = lang === 'ru';
  const diff = daysBetween(today, day);
  if (diff === 0) return { day: '', time, today: true };
  if (diff === 1) return { day: ru ? 'завтра' : 'tomorrow', time, today: false };
  if (diff === -1) return { day: ru ? 'вчера' : 'yesterday', time, today: false };
  if (diff > 1 && diff < 7) return { day: weekdayShort(iso, lang), time, today: false };
  return { day: formatDate(day).slice(0, 5), time, today: false };
}

/*
 * Formatters are made once per language and kept: making an Intl formatter costs far more than using
 * one, and the board and the job ask for dates on every render.
 */
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(lang: Lang, key: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = `${lang}:${key}`;
  let f = fmtCache.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { timeZone: TZ, ...opts });
    fmtCache.set(k, f);
  }
  return f;
}

/** "пт", "Fri" — the weekday in Dubai, short. */
export function weekdayShort(iso: string, lang: Lang): string {
  return fmt(lang, 'wd', { weekday: 'short' }).format(new Date(iso)).replace('.', '');
}

/** "четверг, 12 ноября" — the day in words (the board's header). */
export function dayLong(iso: string | Date, lang: Lang): string {
  return fmt(lang, 'long', { weekday: 'long', day: 'numeric', month: 'long' }).format(typeof iso === 'string' ? new Date(iso) : iso);
}

/**
 * A day as a list heads it (money book): today and yesterday by word ('' — the screen says them in its
 * language), the days of this week by name, older days by date — "понедельник, 9 ноября".
 */
export function dayHeading(day: string, lang: Lang, now: string = nowIso(), opts: { weekday?: boolean } = {}): { word?: 'today' | 'yesterday'; text: string } {
  const diff = daysBetween(day, dubaiDate(now));
  if (diff === 0) return { word: 'today', text: '' };
  if (diff === 1) return { word: 'yesterday', text: '' };
  const at = new Date(`${day}T12:00:00+04:00`);
  // `weekday` — every day of this year by its name too (v1.69, PC audit Ф4: in «Учёт» «воскресенье, 6 декабря» stood beside «2 декабря»).
  const thisYear = day.slice(0, 4) === dubaiDate(now).slice(0, 4);
  if ((diff > 1 && diff < 7) || (opts.weekday && thisYear)) return { text: fmt(lang, 'wdl', { weekday: 'long', day: 'numeric', month: 'long' }).format(at) };
  if (day.slice(0, 4) === dubaiDate(now).slice(0, 4)) return { text: fmt(lang, 'dm', { day: 'numeric', month: 'long' }).format(at) };
  return { text: formatDate(day) };
}

/** On a board row: the time today, the weekday and the time on another day. */
export function dueShort(iso: string, lang: Lang, now: string = nowIso()): string {
  // Always with its day (Д4, the design audit of 02/12: «Запись · 22:49» did not say whether today or tomorrow):
  // «сегодня 22:49», «завтра 10:00», «пт 10:00» within the week, «14/12 10:00» further.
  const ru = lang === 'ru';
  const diff = daysBetween(dubaiDate(now), dubaiDate(iso));
  const time = dubaiTime(iso);
  if (diff === 0) return `${ru ? 'сегодня' : 'today'} ${time}`;
  if (diff === 1) return `${ru ? 'завтра' : 'tomorrow'} ${time}`;
  if (diff === -1) return `${ru ? 'вчера' : 'yesterday'} ${time}`;
  if (diff > 1 && diff < 7) return `${weekdayShort(iso, lang)} ${time}`;
  return `${formatDate(dubaiDate(iso)).slice(0, 5)} ${time}`;
}

export function hoursBetween(fromIso: string, toIso: string = nowIso()): number {
  return (new Date(toIso).getTime() - new Date(fromIso).getTime()) / 3600000;
}

/** Short human duration: "35 мин" / "5 ч" / "3 д". */
export function shortDuration(hours: number, lang: Lang): string {
  const ru = lang === 'ru';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} ${ru ? 'мин' : 'min'}`;
  if (hours < 48) return `${Math.floor(hours)} ${ru ? 'ч' : 'h'}`;
  return `${Math.floor(hours / 24)} ${ru ? 'д' : 'd'}`;
}

/** Inclusive date range check on YYYY-MM-DD strings. */
/** First and last day of a month "YYYY-MM" as "YYYY-MM-DD". */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${String(last).padStart(2, '0')}`];
}

/** A month inside a sentence: «декабрь» / «December» this year, «декабрь 2025» another (v1.69: «Выписка компании за декабрь»). */
export function monthWord(month: string, lang: Lang, now: string = nowIso()): string {
  const name = fmt(lang, 'mon', { month: 'long' }).format(new Date(`${month}-15T12:00:00.000Z`));
  return month.slice(0, 4) === dubaiDate(now).slice(0, 4) ? name : `${name} ${month.slice(0, 4)}`;
}

/** «ноябрь – декабрь», "November – December" (v1.136): months from … to; the same month or no first one — that month alone. */
export const monthSpan = (from: string | undefined, to: string, lang: Lang, now: string = nowIso()): string =>
  from && from < to ? `${monthWord(from, lang, now)}\u00a0– ${monthWord(to, lang, now)}` : monthWord(to, lang, now);

/** "Май 2026", "May 2026" — a month "YYYY-MM" in words. */
export function monthLong(month: string, lang: Lang): string {
  const name = fmt(lang, 'mon', { month: 'long' }).format(new Date(`${month}-15T12:00:00.000Z`));
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`;
}

/** «Ноябрь», «Ноябрь 2025» of another year (v1.154): a month as a row's name. */
export function monthName(month: string, lang: Lang, now: string = nowIso()): string {
  const name = monthWord(month, lang, now);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** «Ноя», «Nov», «Ноя 25» of another year (v1.154): a month on a chip. */
export function monthShort(month: string, lang: Lang, now: string = nowIso()): string {
  const name = monthLong(month, lang).slice(0, 3);
  return month.slice(0, 4) === dubaiDate(now).slice(0, 4) ? name : `${name} ${month.slice(2, 4)}`;
}

/** «декабря 2026» after «с» / «since» (Ф2, the design audit of 02/12: «Учёт с декабрь 2026»): the month in the genitive. */
export function monthSince(month: string, lang: Lang): string {
  if (lang !== 'ru') return monthLong(month, lang);
  // «1 декабря» — the day and the month in words give the genitive; the day is dropped.
  const name = fmt(lang, 'dmGen', { day: 'numeric', month: 'long' }).format(new Date(`${month}-15T12:00:00.000Z`)).replace(/^[0-9]+/, '').trim();
  return `${name} ${month.slice(0, 4)}`;
}

export function inRange(day: string, from: string, to: string): boolean {
  return day >= from && day <= to;
}

/**
 * A day on a row of a list (the archive): today and yesterday by word ('' — the screen says them in its
 * language), a day of this year as "14/11", an older one in full, "14/11/2025".
 */
export function dayShort(iso: string, now: string = nowIso()): { word?: 'today' | 'yesterday'; text: string } {
  const day = dubaiDate(iso);
  const diff = daysBetween(day, dubaiDate(now));
  if (diff === 0) return { word: 'today', text: '' };
  if (diff === 1) return { word: 'yesterday', text: '' };
  const full = formatDate(day);
  return { text: day.slice(0, 4) === dubaiDate(now).slice(0, 4) ? full.slice(0, 5) : full };
}
