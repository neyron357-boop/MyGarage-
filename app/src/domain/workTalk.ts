import { saysSomething } from './clientNotes';
import type { WaMessage } from './whatsapp';

/*
 * The work group's talk worth the AI's look (v1.19.9, the owner: «доработать ИИ… по чтению WhatsApp-сообщений: быстро, точно,
 * качественно… максимальная точность и оптимизированный расход токенов»). Until now every new message of the group went to the AI
 * — «ok», 👍, a sticker, and the reports the app itself sends there («Job #412 · Car in», «Agreed — to do», «Ready»: the job
 * already has all of it). Now the group is read only when someone said something (a word of substance, a number, a voice, a
 * photo) that is not the app's own report; the rest moves «read up to» on without a question.
 */

/** «Job #412 · Car in» — the second line of the app's own work report (domain/waAuto.ts `workText`), in either language. */
const OWN_REPORT = /^(?:job|заказ)\s*#\d+(?:\s*·\s*(?:car in|agreed — to do|added|ready|машина принята|согласовано — к работе|добавлено|готово))?\s*$/im;

/** A message the app sent to the group itself (a report): the job has it already. */
export function ownReport(m: Pick<WaMessage, 'me' | 'text'>): boolean {
  if (!m.me) return false;
  const lines = (m.text ?? '').split('\n').map((l) => l.trim());
  return lines.slice(0, 3).some((l) => OWN_REPORT.test(l));
}

/** Something in these messages for a note: a word of substance, a number, a voice or a photo — not the app's own report. */
export function groupWorthNoting(msgs: Pick<WaMessage, 'me' | 'type' | 'text'>[]): boolean {
  return msgs.some((m) => !ownReport(m) && saysSomething(m));
}
