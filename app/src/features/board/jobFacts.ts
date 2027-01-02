import { dueShort, nowIso } from '../../domain/dates';
import type { Phase } from '../../domain/flow';
import { liveLines } from '../../domain/flow';
import { activeInvoice } from '../../domain/invoice';
import { agreedGross } from '../../domain/discount';
import { itemAmounts } from '../../domain/items';
import { quoteOut } from '../../domain/autopilot';
import { quoteReady, type JobStatus } from '../../domain/jobStatus';
import { jobSummary } from '../../domain/jobSummary';
import type { Lang } from '../../domain/types';
import { statusOf } from '../../services/flow';
import { bundleAmountDue, type OrderBundle } from '../../services/orders';
import { metaOf, statusWords } from '../job/phase';
import type { TFunction } from 'i18next';
import { orderFlags } from '../orders/flags';
import { mechanicWord } from '../account/mechanicWord';

/**
 * The steps of a car in the workshop in the order the day goes: cars to look at first. A car gone with money due
 * is not one of them — it is under "Debts", one card per customer.
 */
export const BOARD_STEPS: Phase[] = ['look', 'price', 'wait', 'work', 'pay', 'out', 'booked'];
export const isBoardStep = (k: string): k is Phase => (BOARD_STEPS as string[]).includes(k);

/** A quote ready to go to the customer (v1.139, №6) — not one whose options or groups are with them already. */
export const isReady = (j: { b: OrderBundle; st: JobStatus }): boolean => quoteReady(j.st) && !quoteOut(j.b.order, j.b.items);

/** What the job is worth now: the amount due on its invoice, or the total of its lines. */
export function jobAmount(b: OrderBundle): number {
  if (activeInvoice(b.invoices) || b.order.stage === 'delivered') return Math.max(0, bundleAmountDue(b));
  return liveLines(b.items).reduce((s, i) => s + itemAmounts(i).gross, 0);
}

/** What a job came to: its invoice (with VAT), or the lines the customer agreed to — a closed or cancelled job in the archive. */
export function jobTotal(b: OrderBundle): number {
  if (b.order.stage === 'cancelled') return 0;
  return activeInvoice(b.invoices)?.totalFils ?? agreedGross(b.items);
}

/**
 * What a job's card says, read off its facts — the same for the phone's card and row (`JobRow`) and the PC's card and
 * line (`DeskBoard`, v0.75): where it stands and since when, whether that is too long, what it is about, what it is
 * worth, what waits on it (parts to find, parts on their way, work outside, the time promised), its paper.
 */
export function jobFacts(b: OrderBundle, phase: Phase, lang: Lang, t: TFunction) {
  // v1.52 (the status audit 05/12): the card says the job's one status — what we wait for, from whom, since when
  // (domain/jobStatus.ts), «Стоит» over it while it holds; red after a day of the same wait (the owner: «один порог — 1 день»).
  const fact = statusOf(b);
  const said = mechanicWord(t, b.order, fact);
  const st = said?.st ?? fact;
  const m = metaOf(st);
  const { flags } = orderFlags(b);
  const stepName = said?.words ?? statusWords(t, st);
  // A car to come says when it is due (red once that time has passed), not how long it was booked.
  const booked = !st.hold && st.kind === 'coming' ? b.order.bookedFor : undefined;
  const late = st.late;
  const amount = jobAmount(b);
  const car = [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ');
  const working = phase === 'look' || phase === 'price' || phase === 'wait' || phase === 'work';
  // v1.52.1 (the status audit, С4): no «Ждём запчасть» / «Запчасти едут» — the parts come the same day, nobody marks them. Work
  // handed outside, the time promised to the customer.
  const outside = working && b.items.some((i) => i.outsource?.state === 'out' && i.approvalState !== 'declined' && i.approvalState !== 'cancelled');
  // A booked car with lines already (v1.126, №146): its status says the lines — when it comes stands where the promised time does.
  const comes = phase === 'booked' && !booked && !!b.order.bookedFor;
  const due = comes ? b.order.bookedFor : working && !st.left ? b.order.promisedReadyAt : undefined;
  const dueWord = t(comes ? 'job.state.booked' : 'job.due');
  const dueLate = !!due && due < nowIso();
  const dueText = due ? dueShort(due, lang) : '';
  // The step in its colour. v1.39 (design audit 02/12, Д2): a late one keeps it — only its time turns red (`late`); a red pill
  // («Ждём · 3 ч» in the debt's pink) read as a debt and differed from the same state on the job.
  const tone = m.color;
  const name = car || `№${b.order.number}`;
  // What the job is about, in a line (v0.30): its work and parts by name, else the complaint.
  const what = jobSummary(b.items, b.order.complaint, b.order.docLanguage);
  // Its paper, on the card (v0.30): the invoice once issued, else the quote of its lines.
  const inv = activeInvoice(b.invoices);
  // v1.54 (the status audit, С8): «Смета» only when there is one to show — a line with its price (lines without one made a quote of «0.00»).
  const doc: 'invoice' | 'quote' | null = inv ? 'invoice' : liveLines(b.items).some((i) => i.kind !== 'discount' && itemAmounts(i).gross > 0) ? 'quote' : null;
  // The customer's WhatsApp, when there is a number to write to.
  const wa = b.customer.whatsapp || b.customer.phone;
  // Whose it is (v0.81, the user's brief: «на карточке показать автомобиль, госномер и имя клиента, если оно указано»).
  const who = (b.customer.type === 'company' && b.customer.companyName) || b.customer.name.trim();
  return { st, m, stepName, flags, booked, late, amount, car, working, outside, due, dueLate, dueText, dueWord, tone, name, what, inv, doc, wa, who };
}

export type JobFacts = ReturnType<typeof jobFacts>;
