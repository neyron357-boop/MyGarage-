import { getSettings, saveSettings } from './settings';
import { recordsFresh } from './sync/engine';
import type { OutItem } from './waOutbox';

/*
 * Which day's report went to the owner (v1.164, №38: the dot on «Отчёт дня» is there until today's went). By hand — known on this device at
 * once (services/dailySummary.ts `markDaySent`, after WhatsApp took the files); the evening's own — by «sent» of the garage's server
 * (`OutItem.day`, services/waSentMarks.ts). Both are kept with the garage's settings, so the other devices know it too.
 */

/** The last day whose report went by hand from here. */
const HAND = 'mygarage.daily.hand';
export const sentByHand = (): string | undefined => globalThis.localStorage?.getItem(HAND) ?? undefined;

/** For every device: only forward — yesterday's sent after today's does not put the dot back. */
export async function keepDaySent(day: string): Promise<void> {
  if (((await getSettings()).dayReportSent ?? '') < day) await saveSettings({ dayReportSent: day });
}

/** Sent by hand, just now. (The settings go to the server whole: said there only when they are as the other devices left them.) */
export function noteSentByHand(day: string): void {
  globalThis.localStorage?.setItem(HAND, day);
  void recordsFresh()
    .then((fresh) => (fresh ? keepDaySent(day) : undefined))
    .catch(() => undefined);
}

/** The evening's reports the server says went. */
export async function keepSentDays(items: OutItem[]): Promise<void> {
  for (const it of items) if (it.day) await keepDaySent(it.day);
}
