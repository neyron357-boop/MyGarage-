import { dubaiDate } from '../domain/dates';
import { dueByNow } from '../domain/debts';
import { formatAed } from '../domain/money';
import { tFor } from '../i18n';
import { whoName } from './day';
import { statementPdf } from './debtDocs';
import { loadDebtors } from './debts';
import { askToSend } from './waConfirm';
import { blobBase64, type OutItem } from './waOutbox';

/*
 * A reminder of a debt (v0.99, audit Ф35; from v1.82 for several customers in one tap — «Зам»: «напоминает об долгах»): the
 * customer's words in their language, with the statement beside them — to «Проверить и отправить», where each is seen, put right or
 * taken off; nothing goes by itself (v0.84.4).
 */

/** The reminders of these customers made ready (those with a number and a debt); how many there are. `keys` — the things of the day
 * each is about: put off till the morning once its reminder really went. */
export async function remindDebtors(customerIds: string[], keys: (customerId: string) => string[] = () => []): Promise<number> {
  const wanted = new Set(customerIds);
  const items: OutItem[] = [];
  for (const d of (await loadDebtors()).filter((x) => wanted.has(x.customer.id) && x.totalFils > 0)) {
    const c = d.customer;
    const to = c.whatsapp || c.phone;
    if (!to) continue;
    const lang = c.docLanguage ?? 'en';
    const pdf = await statementPdf(c.id);
    // v1.136 (the audit 30/12, №10): what its term has come for — not all it owes (a month not due till the 15th was asked for with the
    // rest). Nothing due yet — all of it, as before. The statement beside it lists everything.
    const due = dueByNow(d, dubaiDate());
    const text = tFor(lang)(due > 0 && due < d.totalFils ? 'msg.debtReminderDue' : 'msg.debtReminder', { name: c.name || c.companyName || '', amount: formatAed(due > 0 ? due : d.totalFils, lang) }).replace(/^, /, '');
    items.push({
      key: `debt:${c.id}:${dubaiDate()}:${Date.now()}`,
      phone: to,
      title: whoName(c),
      parts: [{ text }, { data: await blobBase64(pdf.blob), name: pdf.filename, mime: 'application/pdf', remake: { kind: 'statement', id: c.id } }],
      today: { kind: 'debt', customerId: c.id, vehicleId: '', template: 'debtReminder', lang, later: keys(c.id) },
    });
  }
  askToSend(items);
  return items.length;
}
