import { saysSomething } from './clientNotes';
import { appSigned } from './todos';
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

/** The work queue, the customer's group (`queueText`, `clientText`), and what the app writes to a customer about a job (i18n `msg.*`). */
const QUEUE = /^\*?(?:work queue|очередь работ)\*?$/i;
const JOB_NO = /^\*?(?:job no|№ заказа): \d+\*?$/i;
const ABOUT_JOB = /(?:\bjob no\. |заказу? №)\d+/i;
const APP_WORDS = /\b(?:quotation|invoice \S+|checked in at|expecting your|a prepayment of|is due|options for your|documents for|as agreed by phone)\b|смет[аые] |инвойс \S+|принят в|ждём ваш|нужна предоплата|об оплате|варианты по|документы по|договорились по телефону/i;
const APP_LETTER = /^(?:[Jj]ob no\. \d+ — (?:done|in progress)|[Зз]аказ №\d+ (?:готов|в работе) )|\bis ready! Amount due: |готов! К оплате: |\bis (?:now )?due(?: for payment)?\. The (?:full )?statement is attached|(?:Выписка|выписка)[^.]* — во вложении|attached the statement of account|(?:^|, )[Aa] reminder: your total balance due is |(?:^|, )[Нн]апоминаем: всего к оплате |(?:^|, )[Yy]our balance due is \S+ \S+\. Thank you!$|(?:^|, )[Пп]о счёту (?:к оплате: |всё оплачено, спасибо)|(?:^|, )[Yy]our account is settled — everything is paid/;

/** A text the app writes itself, word for word: a report to a group, a quote, an invoice, a reminder to a customer (v1.140, №34). */
export function copyOfApp(text: string | undefined): boolean {
  const lines = (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.slice(0, 3).some((l) => OWN_REPORT.test(l) || QUEUE.test(l) || JOB_NO.test(l))) return true;
  const head = lines[0] ?? '';
  return APP_LETTER.test(head) || (/^(?:hello |здравствуйте|[^,.:]{1,60},)/i.test(head) && ABOUT_JOB.test(head) && APP_WORDS.test(head)) || appSigned(text);
}

const REPORT_HEAD = /^(?:job|заказ)\s*#\d+\s*·\s*\S/i;
const REPORT_DATE = /^\*?(?:date|дата): /i;

/** Such a report word for word, by its own whole lines only (never by the likeness of a sentence, nor by a job's number over real words): what the AI wrote is judged by this. */
export function appReport(text: string | undefined): boolean {
  const lines = (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.slice(0, 3).some((l, k) => (OWN_REPORT.test(l) && (REPORT_HEAD.test(l) || lines.length === 1)) || QUEUE.test(l) || (JOB_NO.test(l) && (lines.length === 1 || REPORT_DATE.test(lines[k + 1] ?? '')))) || appSigned(text);
}

/** …sent from the garage's own number: the job has it already — the AI does not read it again. */
export const appMessage = (m: Pick<WaMessage, 'me' | 'text'>): boolean => m.me && copyOfApp(m.text);

/** Something in these messages for a note: a word of substance, a number, a voice or a photo — not the app's own report. */
export function groupWorthNoting(msgs: Pick<WaMessage, 'me' | 'type' | 'text'>[]): boolean {
  return msgs.some((m) => !ownReport(m) && saysSomething(m));
}
