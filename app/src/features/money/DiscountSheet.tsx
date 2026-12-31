import { Box, Button, Group, Modal, NumberInput, SegmentedControl, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconEye } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { currentDiscount, discountBase, discountGross, discountLines, grossOf, roundTotals, type DiscountSpec } from '../../domain/discount';
import { activeInvoice, paidNet } from '../../domain/invoice';
import { liveLines } from '../../domain/flow';
import { isAwaitingClient } from '../../domain/items';
import { formatAed } from '../../domain/money';
import type { Profit } from '../../domain/profit';
import { setDiscount } from '../../services/discount';
import { discountInInvoice, discountIssuedInvoice } from '../../services/money';
import type { OrderBundle } from '../../services/orders';
import { ConfirmModal, Money, MoneyInput } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { holdKeyboard } from '../../ui/keyboard';
import { useAction, useLang } from '../../ui/hooks';

type Mode = 'aed' | 'pct' | 'total';
const PERCENTS = [5, 10, 15, 20];

const sameSpec = (a: DiscountSpec | null, b: DiscountSpec | null) =>
  a === b || (!!a && !!b && ('pctBp' in a ? 'pctBp' in b && a.pctBp === b.pctBp : 'grossFils' in b && a.grossFils === b.grossFils));

/**
 * The job's discount: an amount off (with one-tap round totals) or a percentage of the lines. Before
 * the invoice it changes the lines; once the invoice is out it is written into it (v1.107: its number and day stay), or — the
 * accountant's way — given with a credit note and a new invoice.
 */
export function DiscountSheet({ b, opened, onClose, profit }: { b: OrderBundle; opened: boolean; onClose: () => void; profit?: Profit }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction();
  const inv = activeInvoice(b.invoices);
  const now = currentDiscount(b.items);
  const [mode, setMode] = useState<Mode>('aed');
  const [amount, setAmount] = useState<number | undefined>();
  /** The total after the discount (v1.58.4, the owner: «2000 → 1500 с таксом внутри, скидка 500 сама»). */
  const [total, setTotal] = useState<number | undefined>();
  const [pct, setPct] = useState<number | string>('');
  const [confirm, setConfirm] = useState<DiscountSpec | null | false>(false);
  // v1.113 (the calm-decisions audit, D17): the profit, as it is and with this discount — behind the eye, as on the job.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!opened) return;
    setShown(false);
    const pctNow = now && 'pctBp' in now ? now.pctBp / 100 : undefined;
    setMode(pctNow ? 'pct' : 'aed');
    setPct(pctNow ?? '');
    setAmount(now && 'grossFils' in now ? now.grossFils : undefined);
    setTotal(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const before = grossOf(discountBase(b.items));
  const spec: DiscountSpec | null =
    mode === 'pct'
      ? Number(pct) > 0
        ? { pctBp: Math.round(Number(pct) * 100) }
        : null
      : mode === 'total'
        ? total !== undefined && total >= 0 && total < before
          ? { grossFils: before - total }
          : null
        : amount && amount > 0
          ? { grossFils: amount }
          : null;
  const off = spec ? discountGross(spec, before) : 0;
  const after = before - off;
  const paid = paidNet(b.payments);
  // (counted as the job counts it — `jobProfit`, with the discount it has now; a part whose cost is not known — no figure)
  const costs = liveLines(b.items).filter((i) => !i.customerSupplied && (i.kind === 'part' || !!i.outsource));
  const known = !!profit?.known && costs.every((i) => i.costPriceFils !== undefined || (i.shelf?.some((u) => u.out) && i.shelf.every((u) => !u.id || u.costFils !== undefined)));
  const profitAfter = known ? profit!.profit - grossOf(discountLines(b.items)) - off : undefined;
  const error = off > before || (mode === 'total' && total !== undefined && total > before) ? t('err.discountTooBig') : inv && after < paid ? t('err.discountOverPaid') : undefined;
  // (v1.151: a percentage told before a line was added — the same words, another sum: it can be put on the lines as they are now)
  const changed = !sameSpec(spec, now) || (!!now && off !== -grossOf(discountLines(b.items)));
  // v1.151: the quote he has not answered says another total: it stays as it went, the job's lines go to him in a new one.
  const asked = !inv && b.items.some(isAwaitingClient);

  /** Before the invoice: the lines change at once. */
  const save = (s: DiscountSpec | null) =>
    run(async () => {
      await setDiscount(b.order.id, s);
      haptic('light');
      onClose();
    }, s ? 'discount.saved' : 'discount.removed');
  /** After the invoice: into it — confirmed first. */
  const rewrite = async (s: DiscountSpec | null) => {
    const r = await run(() => discountInInvoice(b.order.id, s), s ? 'discount.saved' : 'discount.removed');
    if (!r) return false;
    haptic('success');
    onClose();
    return true;
  };
  /** The other way: a credit note and a new invoice. */
  const reissue = async (s: DiscountSpec | null) => {
    const r = await run(() => discountIssuedInvoice(b.order.id, s));
    if (!r) return false;
    haptic('success');
    notifications.show({ color: 'green', message: t('discount.reissued', { credit: r.credit.number, invoice: r.invoice.number }) });
    onClose();
    return true;
  };
  const submit = (s: DiscountSpec | null) => (inv ? setConfirm(s) : void save(s));

  return (
    <>
      <Modal opened={opened && confirm === false} onClose={onClose} title={t('discount.title')}>
        <Stack gap="md">
          <SegmentedControl
            fullWidth
            value={mode}
            onChange={(m) => {
              if (m === 'total') holdKeyboard();
              setMode(m as Mode);
            }}
            aria-label={t('discount.modeLabel')}
            data={[
              { value: 'aed', label: 'AED' },
              { value: 'pct', label: '%' },
              { value: 'total', label: t('discount.total') },
            ]}
          />
          {mode === 'total' ? (
            <MoneyInput label={t('discount.totalAmount')} description={t('discount.totalHint')} value={total} onChange={setTotal} autoFocus />
          ) : mode === 'aed' ? (
            <>
              {roundTotals(before).length > 0 && (
                <div className="chip-row">
                  {roundTotals(before).map((to) => (
                    <button key={to} type="button" className="chip" data-active={amount === before - to} onClick={() => setAmount(before - to)}>
                      {t('discount.payTo', { amount: formatAed(to, lang) })}
                    </button>
                  ))}
                </div>
              )}
              <MoneyInput label={t('discount.amount')} description={t('discount.hint')} value={amount} onChange={setAmount} />
            </>
          ) : (
            <>
              <div className="chip-row">
                {PERCENTS.map((p) => (
                  <button key={p} type="button" className="chip" data-active={Number(pct) === p} onClick={() => setPct(p)}>
                    {p} %
                  </button>
                ))}
              </div>
              <NumberInput label={t('discount.percent')} description={inv ? undefined : t('discount.pctHint')} value={pct} onChange={setPct} min={0} max={100} decimalScale={2} suffix=" %" inputMode="decimal" />
            </>
          )}
          <Box className="surface-soft" p="sm">
            <Stack gap={6}>
              <Group justify="space-between" wrap="nowrap">
                <Text size="sm" c="dimmed">
                  {t('discount.before')}
                </Text>
                <Money fils={before} size="sm" />
              </Group>
              <Group justify="space-between" wrap="nowrap">
                <Text size="sm" c="dimmed">
                  {t('discount.off')}
                </Text>
                <Money fils={-off} size="sm" c={off ? 'green.7' : undefined} />
              </Group>
              <Group justify="space-between" wrap="nowrap">
                <Text fw={700}>{t('discount.after')}</Text>
                <Money fils={after} fw={700} />
              </Group>
              {!!profit?.known && (
                <button type="button" className="discount-profit" aria-expanded={shown} onClick={() => setShown((s) => !s)} data-discount-profit>
                  <span>{t('discount.profit')}</span>
                  {shown ? (
                    known ? (
                      <span className="tnum" data-low={profitAfter! < 0 || undefined}>
                        {off || now ? `${formatAed(profit!.profit, lang, false)} → ` : ''}
                        <b>{formatAed(profitAfter!, lang)}</b>
                      </span>
                    ) : (
                      <span>{t('discount.noCost')}</span>
                    )
                  ) : (
                    <span className="profit-hidden">
                      <IconEye size={18} stroke={1.8} aria-hidden />
                      <span aria-hidden>•••</span>
                    </span>
                  )}
                </button>
              )}
            </Stack>
          </Box>
          {error && (
            <Text size="sm" c="red.7">
              {error}
            </Text>
          )}
          {asked && (
            <Text size="sm" c="dimmed" data-discount-asked>
              {t('discount.askedNote')}
            </Text>
          )}
          {inv && (
            <Text size="sm" c="dimmed">
              {t('discount.issuedNote', { number: inv.number })}
            </Text>
          )}
          <Button size="lg" loading={busy} disabled={!spec || !!error || !changed} onClick={() => submit(spec)}>
            {inv ? t('discount.apply') : t('common.save')}
          </Button>
          {now && (
            <Button variant="subtle" color="red" loading={busy} onClick={() => submit(null)}>
              {inv ? t('discount.applyRemove') : t('discount.remove')}
            </Button>
          )}
        </Stack>
      </Modal>
      {inv && (
        <ConfirmModal
          opened={confirm !== false}
          onClose={() => setConfirm(false)}
          title={t('discount.confirmTitle')}
          confirmLabel={confirm ? t('discount.apply') : t('discount.applyRemove')}
          onConfirm={() => rewrite(confirm === false ? null : confirm)}
          secondary={{ label: t('job.amendCredit'), color: 'gray', onClick: () => reissue(confirm === false ? null : confirm) }}
        >
          <Text size="sm">{t('discount.confirmText', { number: inv.number, was: formatAed(inv.totalFils, lang), amount: formatAed(confirm ? before - discountGross(confirm, before) : before, lang) })}</Text>
          {inv.type === 'tax_invoice' && (
            <Text size="sm" c="orange.7" mt={6}>
              {t('job.amendTrn')}
            </Text>
          )}
        </ConfirmModal>
      )}
    </>
  );
}
