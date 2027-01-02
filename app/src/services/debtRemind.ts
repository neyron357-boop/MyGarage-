import { dubaiDate } from '../domain/dates';
import type { Debtor } from '../domain/debts';
import { withWords, type Solo } from '../domain/docMessage';
import { formatAed } from '../domain/money';
import { tFor } from '../i18n';
import { whoName } from './day';
import { statementFile } from './debtDocs';
import { loadDebtors } from './debts';
import { askToSend } from './waConfirm';
import type { OutItem, OutPart } from './waOutbox';
import { makeAhead } from './waRemake';

/*
 * A reminder of a debt (v0.99, audit Ф35; from v1.82 for several customers in one tap — «Зам»: «напоминает об долгах»): the
 * customer's words in their language, with the statement beside them — to «Проверить и отправить», where each is seen, put right or
 * taken off; nothing goes by itself (v0.84.4).
 *
 * v1.170 (notes №17–№18): the card is there at once — the statement (with every invoice after it, a hundred pages and more for a company) is
 * made meanwhile, off the page, and «Отправить» waits for it only when it goes; the sum is all that is owed («нужна общая сумма за все время
 * задолжности» — not only what its term has come for, as v1.136 had it); the words alone do not speak of a file.
 */

function wordsOf(d: Debtor): Solo {
  const c = d.customer;
  const lang = c.docLanguage ?? 'en';
  const vars = { name: c.name || c.companyName || '', amount: formatAed(d.totalFils, lang) };
  return { full: tFor(lang)('msg.debtReminder', vars).replace(/^, /, ''), plain: tFor(lang)('msg.debtReminderText', vars).replace(/^, /, '') };
}

/**
 * A reminder that waited while the debt changed (a payment came): its words and its statement as they are now — undefined when nothing
 * changed, nothing is owed any more, or the words were put right by hand.
 */
export async function reminderNow(p: OutPart): Promise<Partial<OutPart> | undefined> {
  if (p.remake?.kind !== 'statement' || !p.solo || p.caption !== p.solo.full || p.solo.said !== undefined) return undefined;
  const id = p.remake.id;
  const d = (await loadDebtors()).find((x) => x.customer.id === id);
  if (!d || d.totalFils <= 0) return undefined;
  const solo = wordsOf(d);
  return solo.full === p.solo.full ? undefined : { solo, caption: solo.full, name: (await statementFile(id)).filename, data: undefined, remake: { kind: 'statement', id } };
}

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
    const { filename } = await statementFile(c.id);
    const { full, plain } = wordsOf(d);
    items.push({
      key: `debt:${c.id}:${dubaiDate()}:${Date.now()}`,
      phone: to,
      title: whoName(c),
      parts: withWords(full, [{ name: filename, mime: 'application/pdf', doc: true, remake: { kind: 'statement' as const, id: c.id }, solo: { full, plain } }]),
      today: { kind: 'debt', customerId: c.id, vehicleId: '', template: 'debtReminder', lang, later: keys(c.id) },
    });
  }
  askToSend(items);
  for (const it of items) for (const p of it.parts) if (p.remake) void makeAhead(p).catch(() => undefined);
  return items.length;
}
