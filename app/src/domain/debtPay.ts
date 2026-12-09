import { owedToOf, type Creditor, type OwedIndex } from './debts';
import { sameLender, type OwedPick } from './lenders';
import { normalizePhone } from './phone';
import type { Lender } from './types';

/*
 * A debt given back (v1.61, the owner: «иногда мне надо заплатить кому-то за долги… физическому лицу… если до этого не было
 * указано в системе, а долг есть фактически, то прямо из расходов можно указать категорию «Долги» и там же заплатить… и взять
 * у получателя подпись»). An expense of «Долги» names whom it is paid to. When the app already keeps a debt to him («Мы
 * должны»), the money pays it — the credit was counted as an expense when it was taken, a second expense would count it twice
 * and leave him owed; only what is over it is a new expense of «Долги» (a debt nobody wrote down). Pure: the lists come from
 * services/debtPay.ts.
 */

/** The expense category of debts given back — the app's own (seeded with this code). */
export const DEBTS_CODE = 'debts';

/** One app-made category id for every device: two devices seeding it make the same record, not two «Долги». */
export const DEBTS_CATEGORY_ID = 'cat:debts';

/**
 * Whose card in «Мы должны» the one picked is: a person or a supplier — his own; a seller by name — the one `owedToOf` names
 * (a supplier of that name, else the name); a new person typed — one of the list with this phone or this name (never two men
 * for one). None — the app keeps no debt to him.
 */
export function creditorOfPick<T>(pick: OwedPick, creditors: Creditor<T>[], lenders: Pick<Lender, 'id' | 'name' | 'phone'>[], idx: OwedIndex): Creditor<T> | undefined {
  const byKey = (key: string | undefined) => (key ? creditors.find((c) => c.key === key) : undefined);
  if (pick.kind === 'lender') return byKey(`l:${pick.id}`);
  if (pick.kind === 'supplier') return byKey(`s:${pick.id}`);
  if (pick.kind === 'seller') return byKey(owedToOf({ vendor: pick.name }, idx)?.key);
  const same = sameLender(lenders, { name: pick.name.replace(/\s+/g, ' ').trim(), phone: (pick.phone && normalizePhone(pick.phone)) || '' });
  return byKey(same ? `l:${same.id}` : undefined);
}

/** A sum given to one the app knows a debt to: what of it pays that debt, and what is over it (a debt not written down). */
export function debtSplit(amountFils: number, owedFils: number): { toCreditsFils: number; restFils: number } {
  const amount = Math.max(0, Math.round(amountFils));
  const toCreditsFils = Math.min(amount, Math.max(0, owedFils));
  return { toCreditsFils, restFils: amount - toCreditsFils };
}
