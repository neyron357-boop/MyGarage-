import { Group, Text } from '@mantine/core';
import { IconBuildingStore } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { owedIndex, sellerOwed } from '../../domain/debts';
import { setExpenseSeller, undoExpenseSeller } from '../../services/expenseSeller';
import { undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { SupplierChips } from '../job/PartTools';
import { ShopField } from './OwedTo';

/*
 * «Поставщик» in an expense's sheet (v1.26.1, the owner's note, ZIP 02/12 #32: «иногда ИИ неправильно узнаёт
 * поставщика, нужно возможность, чтобы я мог менять потом вручную»): the supplier chips of a part's sheet — «Найти»
 * (a search, «＋ Новый поставщик»), the picked one lit, a tap on it — none; each change with «Отменить»
 * (services/expenseSeller.ts). Shown for parts and a contractor's work, and wherever a seller is set.
 * On credit (v1.110, note №127) — «Где купили», always, above «Кому должны» (`credit`): the shop and the one owed are two different ones
 * at times; the shop put right, the debt stays with whom it was owed to.
 */
export function ExpenseSeller({ expenseId, credit }: { expenseId: string; credit?: boolean }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const data = useLiveQuery(async () => {
    const e = await db.expenses.get(expenseId);
    if (!e || e.voidedAt) return null;
    const [cat, car, supplier] = await Promise.all([db.expenseCategories.get(e.categoryId), e.vehicleId ? db.vehicles.get(e.vehicleId) : undefined, e.supplierId ? db.suppliers.get(e.supplierId) : undefined]);
    // (a credit written before v1.110 may keep the payer as its supplier: the shop is the name on the paper then — domain/debts.ts)
    const shop = sellerOwed(e, owedIndex(supplier ? [supplier] : []));
    return { supplierId: supplier ? shop?.supplier?.id : e.supplierId, vendor: e.vendor, code: cat?.code ?? '', credit: e.method === 'credit', owed: !!(e.owedSupplierId || e.owedName), make: car?.make };
  }, [expenseId]);
  if (!data || data.credit !== !!credit) return null;
  if (!credit && !data.supplierId && data.code !== 'parts' && data.code !== 'subcontract') return null;
  const change = (id: string | undefined) =>
    run(async () => {
      const back = await setExpenseSeller(expenseId, id);
      if (!back) return;
      haptic('light');
      undoToast(back.now ? t('ledger.changedSeller', { name: back.now.name }) : t('ledger.sellerOff'), t('common.undo'), () => void run(() => undoExpenseSeller(back)));
    });
  const service = data.code === 'subcontract' ? true : undefined;
  if (credit)
    return (
      <div data-expense-seller>
        {/* (owed to a supplier and no shop said — asked in orange: he may be the shop, or have paid for another) */}
        <ShopField value={data.supplierId} name={data.supplierId ? undefined : data.vendor} onChange={change} make={data.make} service={service} missing={data.owed && !data.supplierId && !data.vendor} />
      </div>
    );
  return (
    <div data-expense-seller>
      <Group gap={6} mb={6} wrap="nowrap">
        <IconBuildingStore size={16} />
        <Text size="sm" fw={500}>
          {t('job.supplier')}
        </Text>
      </Group>
      <SupplierChips value={data.supplierId} onChange={change} make={data.make} service={service} label={t('job.supplier')} />
    </div>
  );
}
