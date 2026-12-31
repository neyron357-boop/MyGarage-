import { isFirstQuote, toldNow, unsaidIn } from '../../domain/wholeQuote';
import { freeLine, isToSend, liveLines, newLines, quoteToRemind } from '../../domain/flow';
import { activeInvoice } from '../../domain/invoice';
import { isAwaitingClient, itemAmounts } from '../../domain/items';
import { formatAed } from '../../domain/money';
import { qtyShort } from '../../domain/sides';
import type { EstimateVersion } from '../../domain/types';
import { invoicePdf, quotationPdf, versionPdf } from '../../services/documents';
import { previewVersion, quoteAgain, sendVersion } from '../../services/estimate';
import { phaseOf } from '../../services/flow';
import { invoiceSend, quoteReminder, simpleMessage, versionMessage, type MsgContext } from '../../services/messages';
import { bundleAmountDue, type OrderBundle } from '../../services/orders';
import type { SendRequest } from '../../ui/SendDialog';

/*
 * A job's documents for its customer, from outside the job's screen (v0.80: a chat's «＋») — the same messages as the
 * job's own buttons: «Клиенту» (a new estimate, frozen only once it really goes), the estimate waiting for the answer,
 * the invoice.
 */

export interface JobDocs {
  /** The estimate: the drafts as a new version (`fresh`), else the version the customer has not answered, else the last. */
  estimate?: { fresh: boolean; make: () => Promise<SendRequest>; /** v1.18.7 (Е13): not fresh — the version it repeats and its day. */ again?: { number: number; at: string } };
  /** A part short of its name (v0.70): looked at before a new estimate goes, as before «Клиенту». */
  qtyAsk: boolean;
  /** The invoice in force, its PDF with the words of «машина готова» (or «документы» when nothing is owed). */
  invoice?: () => SendRequest;
}

export function jobDocs(b: OrderBundle): JobDocs {
  const phase = phaseOf(b);
  const inv = activeInvoice(b.invoices);
  const live = liveLines(b.items);
  const lines = live.filter((i) => i.kind !== 'discount');
  const waiting = b.items.filter(isAwaitingClient);
  const unpriced = lines.filter((i) => i.approvalState === 'draft' && !freeLine(i) && itemAmounts(i).gross === 0);
  const ctx = { customer: b.customer, vehicle: b.vehicle, order: b.order, garageName: b.settings.name };
  const docLang = b.order.docLanguage;
  const oid = b.order.id;
  // Sent again: as the job is told now, its paper with the same sum (`againSend`).
  const sent = (v: EstimateVersion, photos: string[]): SendRequest => ({ ...againSend(b, v, versionMessage), photos });

  let estimate: JobDocs['estimate'];
  // (v1.154.1: with a quote waiting too, once there is something new, priced — as «Отправить» of the job; the old one went with its old sum)
  if (!inv && (phase === 'price' || (phase === 'wait' && newLines(b.items).length > 0)) && lines.length && !unpriced.length)
    estimate = {
      fresh: true,
      make: async () => {
        const opts = { via: 'whatsapp' as const };
        const preview = await previewVersion(oid, opts);
        let frozen: Promise<EstimateVersion> | undefined;
        const freeze = () => (frozen ??= sendVersion(oid, opts));
        return {
          text: versionMessage(ctx, preview),
          template: isFirstQuote(preview) ? 'estimate' : 'supplement',
          lang: preview.language,
          orderId: oid,
          pdf: async () => versionPdf((await freeze()).id),
          bossPdf: () => quotationPdf(oid),
          photos: b.items.filter(isToSend).flatMap((i) => i.mediaIds ?? []),
          onConfirm: async () => {
            await freeze();
          },
        };
      },
    };
  else {
    // (v1.118: not one taken back — a yes undone, its parts in the manager's draft again: the customer would get them with their prices)
    // (one taken back in part goes as the job is told now, `quoteAgain` — while there is anything told)
    const some = toldNow(b.items).some((i) => i.kind !== 'discount');
    const told = b.versions.filter((x) => x.status !== 'withdrawn' && (some || !unsaidIn(x, b.order, b.items, b.events).size));
    const v = waiting.length ? told.filter((x) => waiting.some((i) => i.lastVersionId === x.id)).pop() : told[told.length - 1];
    if (v) estimate = { fresh: false, again: { number: v.number, at: v.sentAt }, make: async () => sent(v, waiting.flatMap((i) => i.mediaIds ?? [])) };
  }

  const due = Math.max(0, bundleAmountDue(b));
  const invoice = inv
    ? (): SendRequest => ({
        ...invoiceSend(b.order.stage, due, ctx, docLang, inv, formatAed(due, docLang)),
        lang: docLang,
        orderId: oid,
        pdf: () => invoicePdf(inv.id),
      })
    : undefined;

  return { estimate, qtyAsk: !!estimate?.fresh && live.some((i) => qtyShort(i)), invoice };
}

/** A quote going to the customer again: the words and the paper made of one thing — the job as he is told it now (`quoteAgain`). */
function againSend(b: OrderBundle, v: EstimateVersion, words: (ctx: MsgContext, v: EstimateVersion) => string): SendRequest {
  const again = quoteAgain(v, b.items, b);
  return {
    text: words({ customer: b.customer, vehicle: b.vehicle, order: b.order, garageName: b.settings.name }, again),
    template: 'estimate',
    lang: v.language,
    orderId: b.order.id,
    pdf: () => versionPdf(v.id, again === v ? undefined : again.whole),
  };
}

/** The quote's short reminder with its PDF (v0.99, audit С7) — the version he has not answered; none — nothing to remind of (`quoteToRemind`). */
export function quoteReminderOf(b: OrderBundle): SendRequest | undefined {
  const v = quoteToRemind(b.items, b.versions);
  return v && againSend(b, v, quoteReminder);
}

/** Nothing left to pay, the car here: he is asked to come for it (v1.149, the customer's card). */
export function pickUpOf(b: OrderBundle): SendRequest {
  const lang = b.order.docLanguage;
  return { text: simpleMessage('pickUp', { customer: b.customer, vehicle: b.vehicle, order: b.order, garageName: b.settings.name }, lang), template: 'pickUp', lang, orderId: b.order.id };
}
