import { ActionIcon, Box, Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { IconArrowBackUp, IconCash, IconPlus, IconTicket } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiDate, formatDate } from '../../domain/dates';
import { voucherEntry } from '../../domain/ledger';
import type { OwedPick } from '../../domain/lenders';
import { formatAed } from '../../domain/money';
import { keepTogether } from '../../domain/nbsp';
import { expenseNoteLine } from '../../domain/paperLines';
import type { PayMethod } from '../../domain/types';
import type { VoucherHolder, VoucherLeft } from '../../domain/voucher';
import { removeEntry, restoreEntry } from '../../services/entries';
import { addVoucher, payFromVoucher, undoPayments, voucherFor, voucherStory } from '../../services/vouchers';
import { List, ListRow, Money, MoneyInput, undoToast } from '../../ui/components';
import { DayPill } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { useKeepTyped } from '../../ui/keepTyped';
import { SheetFor } from '../../ui/lazy';
import { EntryDetails } from './LedgerTab';
import { PursePicker } from './MoneyEntry';
import { OwedToField } from './OwedTo';
import { SignField, type SignFieldHandle } from './PaidSign';

/*
 * Vouchers (v1.127, the owner: «у этого магазина 500 дирхамов есть наших денег, и мы можем потратить их»): who keeps the garage's money
 * and how much is left — over «Мы должны»; the expense's own «Списать с ваучера». What is written — services/vouchers.ts.
 */

const tile = (
  <span className="row-icon" style={{ background: 'var(--mantine-color-teal-6)' }} aria-hidden>
    <IconTicket size={19} stroke={2} />
  </span>
);

/** Our money at the shops: a row each; «＋» — money given to one ahead (or over a debt closed already). */
export function VoucherList({ holders }: { holders: VoucherHolder[] }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const [openId, setOpen] = useState<string | null>(null);
  // (as it is now: changed in its sheet, it says so there)
  const open: VoucherLeft | undefined = holders.flatMap((h) => h.vouchers).find((v) => v.payment.id === openId);
  return (
    <Box data-vouchers>
      <List>
        {holders.flatMap((h) =>
          h.vouchers.map((v) => (
            <ListRow
              key={v.payment.id}
              chevron
              onClick={() => setOpen(v.payment.id)}
              left={tile}
              title={
                <Text span inherit fw={600} lineClamp={2} data-voucher={h.name}>
                  {h.name}
                </Text>
              }
              subtitle={[t('voucher.title'), formatDate(v.payment.date), v.leftFils < v.payment.amountFils ? keepTogether(t('debt.ofTotal', { sum: formatAed(v.payment.amountFils, undefined, false) })) : ''].filter(Boolean).join(' · ')}
              right={<Money fils={v.leftFils} c="green.7" fw={700} roll />}
            />
          )),
        )}
        <ListRow
          onClick={() => setAdding(true)}
          left={
            <span className="row-icon" style={{ background: 'var(--mantine-color-gray-6)' }} aria-hidden>
              <IconPlus size={19} stroke={2} />
            </span>
          }
          title={
            <Text span inherit fw={600} data-voucher-add>
              {t('voucher.add')}
            </Text>
          }
        />
      </List>
      <SheetFor value={adding}>{(_, o) => <VoucherSheet opened={o} onClose={() => setAdding(false)} />}</SheetFor>
      <SheetFor value={open}>
        {(v, o) => <EntryDetails opened={o} entry={{ ...voucherEntry(v.payment), owedTo: holders.find((h) => h.vouchers.some((x) => x.payment.id === v.payment.id))?.name ?? v.payment.voucher?.vendor, cashAfter: 0, cardAfter: 0 }} label={t('voucher.title')} onClose={() => setOpen(null)} />}
      </SheetFor>
    </Box>
  );
}

/** A voucher written by hand: at whom, how much, how and when it was paid. */
function VoucherSheet({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [to, setTo] = useState<OwedPick>();
  const [amount, setAmount] = useState<number>();
  const [method, setMethod] = useState<PayMethod>('card');
  const [date, setDate] = useState(dubaiDate());
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const sign = useRef<SignFieldHandle>(null);
  const [signed, setSigned] = useState(false);
  const keep = useKeepTyped(opened && (!!amount || !!note || signed), onClose);
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={t('voucher.title')}>
      {keep.ask}
      <Stack gap="md" data-voucher-sheet>
        <MoneyInput label={t('common.amount')} value={amount} onChange={setAmount} big autoFocus error={tried && !amount ? t('ledger.missing.amount') : undefined} />
        <OwedToField value={to} onChange={setTo} title={t('voucher.who')} missing={!to} />
        <Group gap="xs">
          <DayPill value={date} onChange={setDate} />
        </Group>
        <PursePicker value={method} onChange={(m) => setMethod(m === 'credit' ? 'cash' : m)} kind="out" />
        <TextInput label={t('ledger.note')} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        <SignField ref={sign} name={to?.name} onChange={setSigned} />
        <Button
          size="lg"
          leftSection={<IconCash size={20} />}
          loading={busy}
          data-voucher-save
          onClick={() => {
            if (!amount || !to) {
              setTried(true);
              haptic('warning');
              return;
            }
            void run(async () => {
              const v = await addVoucher({ to, amountFils: amount, method, date, note, signature: sign.current?.blob() });
              haptic('success');
              onClose();
              undoToast(`${t('voucher.saved', { sum: formatAed(amount) })} · ${to.name}`, t('common.undo'), () => void undoPayments([v]));
            });
          }}
        >
          {t('common.save')}
          {amount ? ` · ${formatAed(amount)}` : ''}
        </Button>
      </Stack>
    </Modal>
  );
}

/** What a voucher was spent on and what is left of it — in its own sheet (the operation's). */
export function VoucherUses({ id }: { id: string }) {
  const { t } = useTranslation();
  const d = useLiveQuery(() => voucherStory(id), [id]);
  if (!d) return null;
  return (
    <div data-voucher-left={d.leftFils}>
      <Group justify="space-between" wrap="nowrap" className="surface-soft" p="sm">
        <Text size="sm" c="dimmed">
          {t('debt.left')}
        </Text>
        <Money fils={d.leftFils} c={d.leftFils > 0 ? 'green.7' : undefined} fw={600} roll />
      </Group>
      {d.uses.length > 0 && (
        <List>
          {d.uses.map(({ payment: p, expense: e }) => (
            <ListRow key={p.id} title={formatDate(p.date)} subtitle={e ? [e.vendor, expenseNoteLine(e)].filter(Boolean).join(' · ') || undefined : undefined} right={<Money fils={-p.amountFils} size="sm" />} />
          ))}
        </List>
      )}
    </div>
  );
}

/** What was paid from a voucher, in the purchase's sheet: the sum, and the voucher taken off it — with «Отменить». */
export function VoucherTaken({ p }: { p: { id: string; date: string; amountFils: number } }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  return (
    <ListRow
      title={formatDate(p.date)}
      subtitle={t('voucher.from')}
      right={
        <Group gap={6} wrap="nowrap">
          <Money fils={-p.amountFils} size="sm" />
          <ActionIcon
            size={44}
            variant="subtle"
            color="gray"
            loading={busy}
            aria-label={t('voucher.drop')}
            data-voucher-drop
            onClick={() =>
              void run(async () => {
                const gone = await removeEntry({ source: 'credit', id: p.id });
                haptic('light');
                undoToast(t('voucher.off'), t('common.undo'), () => void restoreEntry(gone));
              })
            }
          >
            <IconArrowBackUp size={18} />
          </ActionIcon>
        </Group>
      }
    />
  );
}

/** «Списать с ваучера»: the shop of this expense keeps our money — a tap pays it from there. Nothing kept — nothing here. */
export function VoucherOffer({ expenseId, onDone }: { expenseId: string; onDone?: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const can = useLiveQuery(async () => (await voucherFor(expenseId)) ?? null, [expenseId]);
  if (!can) return null;
  return (
    <Button
      variant="light"
      color="teal"
      fullWidth
      loading={busy}
      leftSection={<IconTicket size={19} />}
      data-voucher-offer={can.canFils}
      onClick={() =>
        void run(async () => {
          const undo = await payFromVoucher(expenseId);
          haptic('success');
          onDone?.();
          undoToast(t('voucher.done', { sum: formatAed(can.canFils) }), t('common.undo'), () => void undo());
        })
      }
    >
      {t('voucher.pay', { sum: formatAed(can.canFils) })}
    </Button>
  );
}
