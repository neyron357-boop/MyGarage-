import { Button, Modal, SegmentedControl, Stack, TextInput } from '@mantine/core';
import { IconArrowBackUp } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OrderItem, SupplierReturn } from '../../domain/types';
import { syncStage } from '../../services/flow';
import { createReturn } from '../../services/parts';
import { FormRow, MoneyInput } from '../../ui/components';
import { useAction } from '../../ui/hooks';

/**
 * A part sent back to its seller (v1.54, the status audit, С8 · Д2 — the one way in since the purchase sheet left in v1.53): why, what
 * comes back and how. The return is then on the part's line («возвращена поставщику») and in «Запчасти → Возвраты» until the refund
 * comes — one fact, said the same in both.
 */
export function SupplierReturnSheet({ item, opened, onClose }: { item: OrderItem; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState<number | undefined>(item.costPriceFils ? Math.round(item.costPriceFils * item.qty) : undefined);
  const [type, setType] = useState<SupplierReturn['refundType']>('money');
  return (
    <Modal opened={opened} onClose={onClose} title={t('parts.return')}>
      <Stack gap="sm" data-supplier-return>
        <div className="ios-group">
          <div className="ios-row left">
            <TextInput aria-label={t('common.reason')} placeholder={t('parts.returnReasonHint')} value={reason} onChange={(e) => setReason(e.currentTarget.value)} w="100%" data-autofocus autoFocus />
          </div>
          <FormRow label={t('parts.refundShort')}>
            <MoneyInput label={undefined} ariaLabel={t('parts.expectedRefund')} value={amount} onChange={setAmount} />
          </FormRow>
          <div className="ios-row">
            <SegmentedControl fullWidth aria-label={t('parts.expectedRefund')} value={type} onChange={(v) => setType(v as SupplierReturn['refundType'])} data={(['money', 'replacement', 'credit'] as const).map((x) => ({ value: x, label: t(`refund.${x}`) }))} />
          </div>
        </div>
        <Button
          color="red"
          size="lg"
          leftSection={<IconArrowBackUp size={18} />}
          disabled={!reason.trim()}
          loading={busy}
          onClick={() =>
            run(async () => {
              await createReturn(item.id, { reason: reason.trim(), expectedRefundFils: amount ?? 0, refundType: type });
              await syncStage(item.orderId);
              onClose();
            }, 'common.saved')
          }
          data-create-return
        >
          {t('parts.createReturn')}
        </Button>
      </Stack>
    </Modal>
  );
}
