import { Button, Group, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { orderLocked } from '../../domain/orderLock';
import { useTranslation } from 'react-i18next';
import { isToSend, isUnconfirmed, jobLines, liveLines } from '../../domain/flow';
import { dubaiDate } from '../../domain/dates';
import { roundChoices } from '../../domain/discount';
import { toInvoice } from '../../domain/oldDiscount';
import { amendingInvoice, chooseInvoiceType, paidNet } from '../../domain/invoice';
import { isAwaitingClient, itemAmounts, itemTitle } from '../../domain/items';
import { jobDay } from '../../domain/jobDay';
import { isApart } from '../../domain/lineGroups';
import { lineLoss } from '../../domain/lineFigures';
import { extraTwins, lineTwins } from '../../domain/lineTwins';
import { LineCheckList, useLineCheck } from './LineCheck';
import { formatAed } from '../../domain/money';
import { qtyShort } from '../../domain/sides';
import { sumAmounts } from '../../domain/vat';
import { removeLines, setUnconfirmed } from '../../services/flow';
import { withUndo } from '../../services/jobUndo';
import type { OrderBundle } from '../../services/orders';
import { DayPill } from '../../ui/DateFields';
import { Money, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { QtyCheckList } from './QtyCheck';
import { ShelfOutBlock } from './ShelfUse';

/*
 * What «Выписать инвойс?» says before the invoice (`quickInvoice`): the parts short of their names, the unconfirmed lines
 * left out, the lines at 0 AED, whom it bills, its lines and sum, its day. One window wherever an invoice is issued — the
 * job's «Готово» and the statement's job with no invoice in force (v1.40.2, feedback #35: «в пдф один инвойс, а у этого
 * клиента 2» — the other's invoice was cancelled by a credit note and the new one never issued).
 */

/**
 * The lines `quickInvoice` will put on the invoice (agreed, or agreed on the way) and the sum it comes to (`toInvoice`; v1.154.1: not one
 * still waiting for his answer — it was in the window, and not on the invoice).
 */
export function invoiceToBe(b: Pick<OrderBundle, 'items' | 'versions' | 'decisions'>) {
  const going = toInvoice(b);
  const ids = new Set(going.map((i) => i.id));
  const live = liveLines(b.items);
  return { live, lines: live.filter((i) => i.kind !== 'discount' && ids.has(i.id)), sum: sumAmounts(going.map(itemAmounts)) };
}

/**
 * v1.138 (the audit of 30/12, №5: an invoice rounded by hand after it was out — opened again, a discount, saved): the sum picked in the
 * window, for these very lines — another sum of theirs (a line in or out, a price), and it is no more picked. Written only by «Выписать»
 * (`quickInvoice` `total`): the window closed leaves nothing on the job.
 */
export function useRoundTotal(b: Pick<OrderBundle, 'items' | 'order' | 'versions' | 'decisions'> | null | undefined, opened: boolean) {
  const key = b && opened ? `${b.order.id}:${invoiceToBe(b).sum.gross}` : '';
  const [picked, setPicked] = useState<{ key: string; to: number }>();
  useEffect(() => {
    if (!opened) setPicked(undefined);
  }, [opened]);
  const total = key && picked?.key === key ? picked.to : undefined;
  return { total, onTotal: (to?: number) => setPicked(to === undefined ? undefined : { key, to }) };
}

export function InvoiceConfirmBody({ b, day, onDay, total, onTotal, agreeing, onAddTrn }: {
  b: OrderBundle;
  /** The invoice's day (empty — not offered). */
  day: string;
  onDay: (day: string) => void;
  /** «Округлить» (`useRoundTotal`). */
  total?: number;
  onTotal: (to?: number) => void;
  /** On «Цена»: the lines not sent yet are agreed in person on the way — said. */
  agreeing?: boolean;
  /** «Добавить TRN» for a company without one (where the customer's card can be opened). */
  onAddTrn?: () => void;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction();
  const docLang = b.order.docLanguage;
  const c = b.customer;
  // v1.107: the invoice open for changes is saved, not a new one made — what it said before beside what it will.
  const was = amendingInvoice(b.invoices);
  const { live, lines: invoiceLinesShown, sum } = invoiceToBe(b);
  // (Not those archived in the recommendations or the manager's draft: brought back, they are out of the invoice all the same.)
  const unconfirmed = jobLines(b.items).filter((i) => i.kind !== 'discount' && isUnconfirmed(i) && !isApart(b.order, i.group));
  // What «Готово» agrees in person on the way (v0.99, audit С16).
  const toAgree = live.filter((i) => i.kind !== 'discount' && isToSend(i)).length;
  // Lines at 0 AED going into the invoice (the audit of 30/11, В1): a warranty line may be free, a part agreed before its
  // price was typed must not be.
  // v1.101 (the owner's note №100: «защита от случайных дублей»; job №546 went out with «RTA PASSING» twice): the lines the invoice
  // would bill twice — said first; the extra drafts off in one tap, into the job's bin, with «Отменить».
  const twinsOf = lineTwins(b.order, b.items);
  const twinNames = [...new Set(live.filter((i) => twinsOf.has(i.id)).map((i) => itemTitle(i, docLang)))];
  const extra = extraTwins(twinsOf, b.items);
  const dropExtra = () =>
    run(async () => {
      const { done: removed, undo } = await withUndo(b.order.id, () => removeLines(extra.map((i) => i.id)));
      haptic('light');
      if (removed.length) undoToast(t('job.twin.removed', { count: removed.length }), t('common.undo'), () => void run(undo));
    });
  const freeLines = live.filter((i) => i.kind !== 'discount' && !i.customerSupplied && !i.zeroByHand && (i.approvalState === 'approved' || isToSend(i)) && itemAmounts(i).gross === 0);
  // v1.106 (the owner's note №105): the rest of what the rules and the garage's AI found in the lines (the same line twice — above).
  const check = useLineCheck(b);
  const issues = check.issues.filter((x) => x.kind !== 'twice');
  // v1.137 (the audit of 30/12, №22): sold under their cost — the last look before the invoice.
  // v1.138: down to a round sum by a tap — not while a line waits for the customer (the discount does not count it yet).
  // (nor on a locked job: its discount is not changed)
  const rounds = orderLocked(b.order) || live.some(isAwaitingClient) ? [] : roundChoices(sum.gross, Math.max(0, paidNet(b.payments)));
  const off = total === undefined ? 0 : sum.gross - total;
  const losses = invoiceLinesShown.filter((i) => lineLoss(i) > 0);
  return (
    <>
      {issues.length > 0 && (
        <div className="invoice-issues" data-invoice-issues>
          <LineCheckList b={b} issues={issues} />
        </div>
      )}
      {twinNames.length > 0 && (
        <div className="invoice-twins" data-invoice-twins>
          <Text size="sm" c="orange.7" fw={600}>
            {t('job.twin.twice', { names: twinNames.join(', ') })}
          </Text>
          {extra.length > 0 && (
            <Button size="compact-md" variant="light" color="orange" loading={busy} onClick={dropExtra} style={{ flexShrink: 0 }} data-twin-remove>
              {t('job.twin.remove', { n: extra.length })}
            </Button>
          )}
        </div>
      )}
      {/* The parts short of their names (v0.70): the last look before the invoice. */}
      <QtyCheckList items={live} lang={docLang} />
      {/* In the archive (v0.88; v1.72, note #53): they stay on the job, not on the invoice — or back, with it. */}
      {unconfirmed.length > 0 && (
        <Group gap="sm" wrap="nowrap" justify="space-between" mb="xs">
          <Text size="sm" c="dimmed" fw={600} data-archived-out>
            {t('job.archive.out', { count: unconfirmed.length })}
          </Text>
          <Button size="compact-md" variant="light" color="gray" loading={busy} onClick={() => run(async () => (await setUnconfirmed(unconfirmed.map((i) => i.id), false), haptic('success')))} style={{ flexShrink: 0 }} data-archive-back>
            {t('job.archive.backN', { n: unconfirmed.length })}
          </Button>
        </Group>
      )}
      {freeLines.length > 0 && (
        <Text size="sm" c="orange.7" fw={600} mb="xs" data-free-lines>
          {t('job.freeLines', { names: freeLines.map((i) => itemTitle(i, lang)).join(', ') })}
        </Text>
      )}
      {losses.length > 0 && (
        <Text size="sm" c="red.7" fw={600} mb="xs" data-invoice-loss>
          {t('job.belowCost', { names: losses.map((i) => itemTitle(i, docLang)).join(', '), sum: formatAed(losses.reduce((n, i) => n + lineLoss(i), 0), lang) })}
        </Text>
      )}
      {agreeing && toAgree > 0 && (
        <Text size="sm" c="dimmed" mb="xs" data-agree-on-done>
          {t('job.agreeOnDone', { count: toAgree })}
        </Text>
      )}
      <Text size="sm" fw={600} mt={live.some((i) => qtyShort(i)) ? 'sm' : undefined} data-invoice-who>
        {[c.name || t('customer.noName'), t(b.settings.trn.trim() ? `invoice.type.${chooseInvoiceType(c)}` : 'invoice.plain')].join(' · ')}
      </Text>
      {c.type === 'company' && !c.trn && (
        <Group gap="sm" wrap="nowrap" justify="space-between" mt={6}>
          <Text size="sm" c="orange.7" fw={600}>
            {t('invoice.noTrnShort')}
          </Text>
          {onAddTrn && (
            <Button size="compact-md" variant="light" color="orange" onClick={onAddTrn} style={{ flexShrink: 0 }} data-add-trn>
              {t('invoice.addTrn')}
            </Button>
          )}
        </Group>
      )}
      {/* What goes on it (v1.18.5, stress audit В6: the window said only the sum): up to six lines, «ещё N». */}
      <Stack gap={2} mt="sm" ta="left" data-invoice-lines>
        {invoiceLinesShown.slice(0, 6).map((i) => (
          <Group key={i.id} justify="space-between" wrap="nowrap" gap="sm">
            <Text size="sm" lineClamp={1}>
              {itemTitle(i, docLang)}
            </Text>
            <Text size="sm" className="tnum" c={lineLoss(i) ? 'red.7' : undefined} style={{ flexShrink: 0 }}>
              {formatAed(itemAmounts(i).gross, lang)}
            </Text>
          </Group>
        ))}
        {invoiceLinesShown.length > 6 && (
          <Text size="sm" c="dimmed">
            {t('invoice.moreLines', { n: invoiceLinesShown.length - 6 })}
          </Text>
        )}
      </Stack>
      <Group mt="sm" justify="space-between" wrap="nowrap" gap="sm">
        <Text fw={700} fz={20} ta="left" component="div">
          <Money fils={total ?? sum.gross} display />
          {off > 0 && (
            <Text size="sm" fw={400} c="dimmed" data-invoice-off>
              {t('job.roundOff', { sum: formatAed(off, lang) })}
            </Text>
          )}
          {was && was.totalFils !== (total ?? sum.gross) && (
            <Text size="sm" fw={400} c="dimmed" data-invoice-was>
              {t('job.invoiceWas', { amount: formatAed(was.totalFils, lang) })}
            </Text>
          )}
        </Text>
        {/* Its day (v0.53): today, or an earlier one — not before the job's own. */}
        {day && <DayPill value={day} min={was && dubaiDate(was.issuedAt) < jobDay(b.order) ? dubaiDate(was.issuedAt) : jobDay(b.order)} onChange={onDay} label={t('invoice.day')} />}
      </Group>
      {rounds.length > 0 && (
        <div className="chip-row" role="group" aria-label={t('price.round')} style={{ marginTop: 10 }} data-invoice-round>
          {rounds.map((to) => (
            <button key={to} type="button" className="chip tnum" data-active={total === to} aria-pressed={total === to} onClick={() => (haptic('light'), onTotal(total === to ? undefined : to))}>
              {formatAed(to, lang)}
            </button>
          ))}
        </div>
      )}
      {/* v1.79: what the invoice takes off the standing stock — the oil and the filters, how much is left after; a tap — another */}
      <ShelfOutBlock orderId={b.order.id} items={b.items} lineIds={new Set(invoiceLinesShown.map((i) => i.id))} />
    </>
  );
}
