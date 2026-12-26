import type { OrderItem } from './types';

/**
 * A line of the job with all its money in (v1.126, the owner's note №144: «после первого добавления цен закупки, продажи и
 * количества и всё остального поля должны быть не редактируемые, пока по три точки не нажму редактировать — чтобы избежать случайных
 * изменений»): its card opens to be read, not typed into. The customer's price — and, where the garage pays someone for it (a part, work
 * outside), what it costs. The customer's own part has no money of ours; a 0 typed by hand is a price; a labour price the app put by
 * itself (the price list's, an earlier job's, from a supplier's answer) is not — nobody has said it yet. `service` — it stands on the job as
 * a service (`lineKindOf`): what we pay for it is asked in its card too, though nobody to hand it to is written yet.
 */
export function lineFilled(i: Pick<OrderItem, 'kind' | 'customerSupplied' | 'unitPriceFils' | 'zeroByHand' | 'labourGuess' | 'outsource' | 'costPriceFils' | 'histPrice' | 'costBy'>, service = false): boolean {
  if (i.kind === 'discount') return false;
  if (i.customerSupplied) return true;
  const byApp = [i.labourGuess?.fils, i.histPrice?.fils, i.costBy?.price].includes(i.unitPriceFils);
  const priced = !!i.zeroByHand || (i.unitPriceFils > 0 && !byApp);
  return priced && (i.kind === 'part' || i.outsource || service ? i.costPriceFils !== undefined : true);
}
