import { db } from '../db/db';
import { dubaiDate, formatDate, nowIso, shiftDay } from '../domain/dates';
import { waAutoOf } from '../domain/waAuto';
import { DAY_LANG, dayText, loadDay } from './dayReport';
import { tFor } from '../i18n';
import { getSettings } from './settings';
import { syncConfig, syncState } from './sync/config';
import { queueWa } from './waOutbox';
import { waCan } from './whatsapp';

/*
 * The owner's summary of the day (audit 27/11; v1.90 — the day report, the user: «качественную систему ежедневного отчёта
 * денег для отправки в PDF владельцу… чтобы после отправки не задавал лишних вопросов»; v1.90.1 — English, the money as it went):
 * one message in the evening — the cash in hand, what came by each way — and the day report's PDF with it (services/dayReport.ts:
 * every money of the day in order with the cash after it and its receipts, the jobs, the debts). To the boss's chat, through
 * «Проверить и отправить» (nothing leaves by itself); once a day, by the main device only (two devices would ask twice); its key — the
 * day (the server sends a key once).
 * The PDF is made when it goes (`remake` 'day'): a close typed after the summary was queued is in it.
 */

/** The summary to the boss's chat — waiting in «Проверить и отправить». False: no boss chat set (or the summary off). */
export async function sendDailySummary(day = dubaiDate()): Promise<boolean> {
  const settings = await getSettings();
  const s = waAutoOf(settings.waAuto);
  if (!s.boss.on || !s.boss.daily || !s.boss.to) return false;
  const data = await loadDay(day);
  const name = `${tFor(DAY_LANG)('dayReport.pdf.file')} ${formatDate(day).replace(/\//g, '-')}.pdf`;
  await queueWa(
    [
      {
        key: `boss:daily:${day}`,
        chat: s.boss.to.chat,
        // v1.97: the money book in Excel with it, every day (the manager's note #82) — made when it goes, as the PDF.
        parts: [{ text: dayText(data) }, { name, mime: 'application/pdf', doc: true, remake: { kind: 'day', id: day } }, { name: bookName(day), mime: XLSX, doc: true, remake: { kind: 'book', id: day } }],
        title: s.boss.to.name,
      },
    ],
    { auto: true },
  );
  return true;
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** The workbook's name — the same as «Деньги → Excel → Выгрузить» makes. */
export const bookName = (day: string) => `Money Tracker — ${day}.xlsx`;

const LAST = 'mygarage.daily.at';
const isMain = () => {
  const cfg = syncConfig();
  const main = syncState().main;
  return !!cfg && !!main && main.id === cfg.deviceId;
};
/** The hour (Dubai) from which the day's summary is prepared — once the cash is counted. */
export const DAILY_HOUR = 20;
/** The hour from which it is prepared whether the cash is counted or not (the report says it was not). */
export const LATE_HOUR = 22;
/** Until this hour the next morning, a day nobody prepared (the app closed all evening) is prepared then. */
export const MORNING_HOUR = 12;

const hourIn = (iso: string) => Number(new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', hour12: false }));

/**
 * The day to prepare now, if any (v1.90): after 20:00 — today, once its cash is counted (from 22:00 — anyway); in the morning —
 * yesterday, if it was not prepared.
 */
export async function dayToSummarize(now = nowIso(), last = globalThis.localStorage?.getItem(LAST) ?? ''): Promise<string | undefined> {
  const hour = hourIn(now);
  const today = dubaiDate(now);
  const day = hour >= DAILY_HOUR ? today : hour < MORNING_HOUR ? shiftDay(today, -1) : undefined;
  if (!day || (last && last >= day)) return undefined;
  if (day === today && hour < LATE_HOUR && !(await db.cashClosings.where('date').equals(day).count())) return undefined;
  return day;
}

/** The day's report sent by hand (the sheet «Отчёт дня»): the evening's own summary of that day is not prepared again. */
export function markDaySent(day: string): void {
  const last = globalThis.localStorage?.getItem(LAST) ?? '';
  if (day > last) globalThis.localStorage?.setItem(LAST, day);
}

let timer: ReturnType<typeof setInterval> | undefined;
/** While the app is open on the main device: the day's summary prepared for a look, once a day. */
export function startDailySummary(): void {
  if (timer) return;
  const tick = async () => {
    if (!waCan() || !isMain()) return;
    const day = await dayToSummarize();
    if (!day) return;
    localStorage.setItem(LAST, day);
    void sendDailySummary(day).catch(() => localStorage.removeItem(LAST));
  };
  timer = setInterval(() => void tick(), 10 * 60_000);
  setTimeout(() => void tick(), 30_000);
}
