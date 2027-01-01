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
 * v1.164.1: the card has a side of its own (a shop touched takes the mark off, «Со склада» — the shop): `back` — the card as it was, with
 * «Отменить»; `failed` — nothing was written.
 * None — not this line's (a new one, one of the customer's).
 */
export interface StockMove {
  cost?: number;
  back?: () => void;
  failed?: () => void;
}
export function useOwnStock(item: OrderItem | undefined): { busy: boolean; move: (x: StockMove) => void } | undefined {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const on = !!item?.fromStock;
  if (!item || (!on && !canMarkOwnStock(item))) return undefined;
  const name = itemTitle(item, 'en');
  const undo = (x: StockMove, go: () => Promise<void>) => () => (x.back?.(), void run(go));
  const move = (x: StockMove) =>
    void run(async () => {
      if (on) {
        const d = await dropOwnStock(item.id);
        haptic('light');
        undoToast(t('stock.ownOff', { name }), t('common.undo'), undo(x, () => undoDropOwnStock(d)));
      } else {
        const d = await takeOwnStock(item.id, x.cost);
        haptic('success');
        undoToast(t('stock.took', { name, n: d.took }), t('common.undo'), undo(x, () => undoOwnStock(d)));
      }
      return true;
    }).then((ok) => ok || x.failed?.());
  return { busy, move };
}
