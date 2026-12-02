import { Group, Text } from '@mantine/core';
import { IconBuildingStore } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { setExpenseSeller, undoExpenseSeller } from '../../services/expenseSeller';
import { undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { SupplierChips } from '../job/PartTools';

/*
 * «Поставщик» in an expense's sheet (v1.26.1, the owner's note, ZIP 02/12 #32: «иногда ИИ неправильно узнаёт
 * поставщика, нужно возможность, чтобы я мог менять потом вручную»): the supplier chips of a part's sheet — «Найти»
 * (a search, «＋ Новый поставщик»), the picked one lit, a tap on it — none; each change with «Отменить»
 * (services/expenseSeller.ts). Shown for parts and a contractor's work, and wherever a seller is set; on credit with
 * no person named, «Кому должны» is the seller already.
 */
export function ExpenseSeller({ expenseId }: { expenseId: string }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const data = useLiveQuery(async () => {
    const e = await db.expenses.get(expenseId);
    if (!e || e.voidedAt) return null;
    const [cat, car] = await Promise.all([db.expenseCategories.get(e.categoryId), e.vehicleId ? db.vehicles.get(e.vehicleId) : undefined]);
    return { supplierId: e.supplierId, code: cat?.code ?? '', owedHere: e.method === 'credit' && !e.lenderId, make: car?.make };
  }, [expenseId]);
  if (!data || data.owedHere) return null;
  if (!data.supplierId && data.code !== 'parts' && data.code !== 'subcontract') return null;
  const change = (id: string | undefined) =>
    run(async () => {
      const back = await setExpenseSeller(expenseId, id);
      if (!back) return;
      haptic('light');
      undoToast(back.now ? t('ledger.changedSeller', { name: back.now.name }) : t('ledger.sellerOff'), t('common.undo'), () => void run(() => undoExpenseSeller(back)));
    });
  return (
    <div data-expense-seller>
      <Group gap={6} mb={6} wrap="nowrap">
        <IconBuildingStore size={16} />
        <Text size="sm" fw={500}>
          {t('job.supplier')}
        </Text>
      </Group>
      <SupplierChips value={data.supplierId} onChange={change} make={data.make} service={data.code === 'subcontract' ? true : undefined} label={t('job.supplier')} />
    </div>
  );
}
