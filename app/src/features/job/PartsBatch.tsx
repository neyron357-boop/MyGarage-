import { Button, Modal, Stack, Text } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OrderItem, Vehicle } from '../../domain/types';
import { setPartsBatch } from '../../services/parts';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { SupplierChips } from './PartTools';


/**
 * The parts picked on a job, all at once (v0.29): one supplier for them (the chips of the car's make, «＋» — a new one),
 * set on every picked part (not the customer's own). v1.52.1: where they stand is not set any more (the parts come the same day).
 */
export function PartsBatchSheet({ parts, vehicle, opened, onClose, onDone }: { parts: OrderItem[]; vehicle: Vehicle; opened: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [supplierId, setSupplierId] = useState<string>();
  useEffect(() => {
    if (!opened) return;
    // The supplier they all share already, if they do.
    const same = new Set(parts.map((p) => p.supplierId ?? ''));
    setSupplierId(same.size === 1 ? [...same][0] || undefined : undefined);
  }, [opened, parts]);
  const save = async () => {
    return run(async () => {
      const n = await setPartsBatch(
        parts.map((p) => p.id),
        { supplierId: supplierId ?? undefined },
      );
      haptic('success');
      onDone();
      return n;
    }, 'job.partsSet');
  };
  return (
    <Modal opened={opened} onClose={onClose} title={t('job.partsN', { n: parts.length })}>
      <Stack gap="lg">
        <div>
          <Text size="sm" fw={600} mb={8}>
            {t('job.supplier')}
          </Text>
          <SupplierChips value={supplierId} onChange={setSupplierId} make={vehicle.make} />
        </div>
        {/* v1.52.1 (С4): no «Ищем · Заказано · Есть» for them — the supplier is what is set. */}
        <Button size="lg" leftSection={<IconCheck size={20} />} loading={busy} disabled={!supplierId} onClick={() => void save()}>
          {t('job.applyN', { n: parts.length })}
        </Button>
      </Stack>
    </Modal>
  );
}
