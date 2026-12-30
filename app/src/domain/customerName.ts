import type { Customer, Plate } from './types';

/*
 * Whom a row of the customers is about (v1.140, the audit of 30/12/2026, №37): a customer without a name was an empty line, or
 * «Клиент без имени» one under another. The company or the name; else the number of the newest car that has one; else the phone; else —
 * nothing, and the screen says «Клиент без имени». For the app's own lists only: a paper or a message never calls a plate a name.
 */
export type CustomerFace = { name: string } | { plate: Plate } | { phone: string } | undefined;

export function customerFace(c: Pick<Customer, 'type' | 'name' | 'companyName' | 'phone'>, cars: { plate?: Plate; createdAt?: string }[]): CustomerFace {
  const name = ((c.type === 'company' && c.companyName?.trim()) || c.name).trim();
  if (name) return { name };
  const plate = [...cars].filter((v) => !!v.plate?.number).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0]?.plate;
  return plate ? { plate } : c.phone ? { phone: c.phone } : undefined;
}

/** Said by their number, not by names: a company of seventy cars took the screen. */
export const manyCars = (n: number): boolean => n > 2;
