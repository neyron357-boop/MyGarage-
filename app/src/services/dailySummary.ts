import { db } from '../db/db';
import { boxDay } from '../domain/cash';
import { dubaiDate, formatDate, nowIso, shiftDay } from '../domain/dates';
import { waAutoOf } from '../domain/waAuto';
import { DAY_LANG, dayText, loadDay } from './dayReport';
import { cashState } from './money';
import { tFor } from '../i18n';
import { getSettings } from './settings';
import { syncConfig, syncState } from './sync/config';
import { doTodo, dropTodo, goingSelf, keepTodo, onTodo, say, stopSoon } from './waSelf';
import { waCan } from './whatsapp';

/*
 * The owner's summary of the day (audit 27/11; v1.90 — the day report, the user: «качественную систему ежедневного отчёта
 * денег для отправки в PDF владельцу… чтобы после отправки не задавал лишних вопросов»; v1.90.1 — English, the money as it went):
 * one message in the evening — the cash in hand, what came by each way — and the day report's PDF with it (services/dayReport.ts:
 * every money of the day in order with the cash after it and its receipts, the jobs, the debts). To the boss's chat, through
 * «Проверить и отправить» — or by itself, where it is set so (v1.122, services/waSelf.ts); once a day, by the main device only (two devices would ask twice); its key — the
 * day (the server sends a key once).
 * The PDF is made when it goes (`remake` 'day'): a close typed after the summary was queued is in it.
 */

/** The summary to the boss's chat — waiting in «Проверить и отправить». False: no boss chat set (or the summary off). */
export async function sendDailySummary(day = dubaiDate(), made?: number): Promise<boolean> {
  const settings = await getSettings();
  const s = waAutoOf(settings.waAuto);
  if (!s.boss.on || !s.boss.daily || !s.boss.to || byHand(day)) return false;
  const data = await loadDay(day);
  const name = `${tFor(DAY_LANG)('dayReport.pdf.file')} ${formatDate(day).replace(/\//g, '-')}.pdf`;
  await say(
    'boss.daily',
    {
      key: keyOf(day),
      chat: s.boss.to.chat,
      // v1.97: the money book in Excel with it, every day (the manager's note #82) — made when it goes, as the PDF.
      parts: [{ text: dayText(data) }, { name, mime: 'application/pdf', doc: true, remake: { kind: 'day', id: day } }, { name: bookName(day), mime: XLSX, doc: true, remake: { kind: 'book', id: day } }],
      title: s.boss.to.name,
    },
    { face: formatDate(day), made, still: () => Promise.resolve(!byHand(day)) },
  );
  return true;
}

const keyOf = (day: string) => `boss:daily:${day}`;
// (this evening's; another device's, stopped on this one by a pause: made anew here, for a look)
onTodo('daily', (day, _h, at) => sendDailySummary(day, at));

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** The workbook's name — the same as «Деньги → Excel → Выгрузить» makes. */
export const bookName = (day: string) => `Money Tracker — ${day}.xlsx`;

const LAST = 'mygarage.daily.at';
/** The last day whose report went by hand from here. */
const HAND = 'mygarage.daily.hand';
const byHand = (day: string) => globalThis.localStorage?.getItem(HAND) === day;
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
 * Is there nothing of today's cash left to count: a count is written on today, or no cash moved since the last one — «Касса» itself does not
 * ask then (`boxDay`; v1.154.1: a day of cards alone waited for a count nobody could make).
 */
async function boxCounted(today: string): Promise<boolean> {
  if (await db.cashClosings.where('date').equals(today).count()) return true;
  const st = await cashState();
  return boxDay(st.lines.map((l) => l.date), st.lastClosing, today).state === 'closed';
}

/**
 * The day to prepare now, if any (v1.90): after 20:00 — today, once its cash is counted (from 22:00 — anyway); in the morning —
 * yesterday, if it was not prepared.
 */
export async function dayToSummarize(now = nowIso(), last = globalThis.localStorage?.getItem(LAST) ?? ''): Promise<string | undefined> {
  const hour = hourIn(now);
  const today = dubaiDate(now);
  const day = hour >= DAILY_HOUR ? today : hour < MORNING_HOUR ? shiftDay(today, -1) : undefined;
  if (!day || (last && last >= day)) return undefined;
  if (day === today && hour < LATE_HOUR && !(await boxCounted(day))) return undefined;
  return day;
}

/**
 * The day's report sent by hand (the sheet «Отчёт дня»): the evening's own summary of that day is not prepared again — nor does the one
 * that waits to go by itself, or was not handed over for want of a connection, go after it (v1.122: he had two).
 */
export function markDaySent(day: string): void {
  const last = globalThis.localStorage?.getItem(LAST) ?? '';
  if (day > last) globalThis.localStorage?.setItem(LAST, day);
  globalThis.localStorage?.setItem(HAND, day);
  dropTodo(`daily:${day}`);
  void stopSoon(goingSelf((key) => key === keyOf(day)).map((m) => m.item.key));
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
    // Kept until it is said (v1.122): no connection, the app closed in the middle of it — said when it is back, not lost.
    keepTodo(`daily:${day}`);
    void doTodo(`daily:${day}`);
  };
  timer = setInterval(() => void tick(), 10 * 60_000);
  setTimeout(() => void tick(), 30_000);
}
