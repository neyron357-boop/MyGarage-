import { useTranslation } from 'react-i18next';
import { itemTitle } from '../../domain/items';
import { canMarkOwnStock } from '../../domain/stock';
import type { OrderItem } from '../../domain/types';
import { dropOwnStock, takeOwnStock, undoDropOwnStock, undoOwnStock } from '../../services/stock';
import { undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';

/**
 * v1.98 (the owner's note #91: «добавить возможность отметить из нашего стока, то есть в гараже в наличии было его и использовали»):
 * «Со склада» — the part came off the garage's own shelf (a part of the shelf's list that fits it, else one made of the line:
 * services/stock.ts `takeOwnStock`); on — tapped again, it is not (`dropOwnStock`). At once, with «Отменить», as «Взять» under the
 * line. `cost` — the cost typed in the sheet (a part made of the line costs it).
 * v1.160 (№39): the first of the list behind the lupa (it was a chip before the shops); taken — a tile of their row.
 * None — not this line's (a new one, one of the customer's).
 */
export function useOwnStock(item: OrderItem | undefined, cost: number | undefined): { on: boolean; busy: boolean; tap: () => void } | undefined {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const on = !!item?.fromStock;
  if (!item || (!on && !canMarkOwnStock(item))) return undefined;
  const name = itemTitle(item, 'en');
  const tap = () =>
    void run(async () => {
      if (on) {
        const d = await dropOwnStock(item.id);
        haptic('light');
        undoToast(t('stock.ownOff', { name }), t('common.undo'), () => void run(() => undoDropOwnStock(d)));
      } else {
        const d = await takeOwnStock(item.id, cost);
        haptic('success');
        undoToast(t('stock.took', { name, n: d.took }), t('common.undo'), () => void run(() => undoOwnStock(d)));
      }
    });
  return { on, busy, tap };
}
