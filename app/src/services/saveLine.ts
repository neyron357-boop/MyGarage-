import { db } from '../db/db';
import type { OrderItem } from '../domain/types';
import { changeLines } from './discount';
import { saveLine } from './flow';
import { withUndo } from './jobUndo';
import { syncLabourNames } from './labourName';

/**
 * `saveLine` with its «Отменить»: what it brought (`more` — a renamed part's services) goes too, and the line waits, or is agreed, as he
 * was told it — also where the dictionary or the AI put its new words right meanwhile.
 */
export async function saveLineUndo(item: OrderItem, patch: Partial<OrderItem>, more: () => Promise<unknown>): Promise<{ went: 'draft' | 'kept' | 'again'; undo: () => Promise<void> }> {
  const { done: went, undo } = await withUndo(item.orderId, async () => {
    const r = await saveLine(item.id, patch);
    if (r !== 'kept') await more();
    return r;
  });
  return {
    went,
    undo: async () => {
      await undo();
      const now = await db.items.get(item.id);
      if (!now || now.approvalState !== item.approvalState || now.lastVersionId !== item.lastVersionId) return;
      const words = ['titleRu', 'titleEn', 'detail', 'autoDetail', 'aiDetail', 'aiName', 'qty', 'qtyByName'] as const;
      const back: Partial<OrderItem> = Object.fromEntries(words.filter((k) => JSON.stringify(now[k]) !== JSON.stringify(item[k])).map((k) => [k, item[k]]));
      if (Object.keys(back).length) await changeLines(item.orderId, () => db.items.update(item.id, back));
      await syncLabourNames(item.orderId);
    },
  };
}
