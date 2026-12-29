import { owedToOf, type OwedIndex, type OwedTo } from './debts';
import type { CreditPayment } from './types';

/*
 * The garage's money kept at a shop — a «voucher» (v1.127, the owner: «должны были магазину 1200, а заплатили 1700 по оплате карты… у этого
 * магазина 500 дирхамов наших денег… на следующий заказ не платим, а с этой суммы минусуем»).
 *
 * The voucher is a payment to the shop of no purchase yet (`CreditPayment.voucher`): the money moves once — then, by the way it was paid —
 * and is not an expense. A purchase paid from it is an expense on credit, counted once, on its day; what is taken from the voucher is a
 * payment of that credit which moves no money (`CreditPayment.voucherId`). What is left is never kept, only counted from these records:
 * a purchase or a payment deleted gives its money back to the voucher by itself. Pure; written by services/vouchers.ts.
 */

/** Our money at a shop: a payment of no purchase yet. */
export const isVoucher = (p: Pick<CreditPayment, 'voucher' | 'voidedAt'>): boolean => !!p.voucher && !p.voidedAt;
/** A purchase paid from a voucher: no money moves — it went when the voucher was paid. */
export const fromVoucher = (p: Pick<CreditPayment, 'voucherId'>): boolean => !!p.voucherId;

/** What was taken from each voucher, by its id. */
export function takenBy(payments: readonly Pick<CreditPayment, 'voucherId' | 'amountFils' | 'voidedAt'>[]): Map<string, number> {
  const by = new Map<string, number>();
  for (const p of payments) if (p.voucherId && !p.voidedAt) by.set(p.voucherId, (by.get(p.voucherId) ?? 0) + p.amountFils);
  return by;
}

export interface VoucherLeft {
  payment: CreditPayment;
  leftFils: number;
}

/** One who keeps the garage's money: his vouchers with something left, the oldest first. */
export interface VoucherHolder extends OwedTo {
  leftFils: number;
  vouchers: VoucherLeft[];
}

/** Who keeps the garage's money now — keyed as «Мы должны» keys him (`owedToOf`); the one with most first. */
export function voucherHolders(payments: readonly CreditPayment[], idx: OwedIndex): VoucherHolder[] {
  const taken = takenBy(payments);
  const by = new Map<string, VoucherHolder>();
  for (const payment of payments) {
    if (!isVoucher(payment)) continue;
    const leftFils = payment.amountFils - (taken.get(payment.id) ?? 0);
    const to = owedToOf(payment.voucher!, idx);
    if (!to || leftFils <= 0) continue;
    const h = by.get(to.key) ?? by.set(to.key, { ...to, leftFils: 0, vouchers: [] }).get(to.key)!;
    h.leftFils += leftFils;
    h.vouchers.push({ payment, leftFils });
  }
  for (const h of by.values()) h.vouchers.sort((a, b) => a.payment.date.localeCompare(b.payment.date) || a.payment.paidAt.localeCompare(b.payment.paidAt));
  return [...by.values()].sort((a, b) => b.leftFils - a.leftFils || a.name.localeCompare(b.name));
}

export interface VoucherTake {
  expenseId: string;
  voucherId: string;
  amountFils: number;
}

/** What the debts take from the vouchers: the debts in their order, the oldest voucher first — never more than either has. */
export function takeVouchers(debts: readonly { expenseId: string; leftFils: number }[], vouchers: readonly VoucherLeft[], most = Infinity): VoucherTake[] {
  const left = vouchers.map((v) => ({ id: v.payment.id, fils: v.leftFils }));
  const out: VoucherTake[] = [];
  let rest = most;
  for (const d of debts) {
    let need = Math.min(d.leftFils, rest);
    for (const v of left) {
      const amountFils = Math.min(need, v.fils);
      if (amountFils <= 0) continue;
      out.push({ expenseId: d.expenseId, voucherId: v.id, amountFils });
      v.fils -= amountFils;
      need -= amountFils;
      rest -= amountFils;
    }
  }
  return out;
}
