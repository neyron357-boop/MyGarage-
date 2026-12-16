import type { Debtor } from './debts';
import { formatPlate, hasPlate } from './plates';

/*
 * The debtors on one sheet (v1.88, the owner's note #76 on «Нам должны»: «добавить кнопку, при нажатии которой сформируется PDF со
 * списками должников — кто, какая машина и сумма, коротко (не инвойсы). И также не для клиентов компаний»): the private customers
 * who owe — a line a car (the customer's name and number on its first), what that car owes, since when; the companies left out
 * (they get their statements with invoices). The figures are «Долги»' own (`loadDebtors`): nothing counted here again.
 */

export interface DebtorLine {
  customerId: string;
  /** The first line of its customer (the name and the number are said there only). */
  first: boolean;
  who: string;
  phone: string;
  /** «Toyota Camry 2019» — empty for invoices from before the app of a car not in the base. */
  car: string;
  /** «Dubai A 12345», or the plate as an old invoice wrote it; empty — no plate. */
  plate: string;
  fils: number;
  /** YYYY-MM-DD: the oldest of its debts. */
  since: string;
}

export interface DebtorSheet {
  lines: DebtorLine[];
  /** How many customers. */
  people: number;
  totalFils: number;
}

const nameOf = (d: Debtor) => (d.customer.type === 'company' && d.customer.companyName ? d.customer.companyName : d.customer.name).trim();

/** The private customers who owe, a line a car, whoever owes most first (as «Долги»). */
export function privateDebtors(debtors: Debtor[]): DebtorSheet {
  const lines: DebtorLine[] = [];
  let people = 0;
  let totalFils = 0;
  for (const d of debtors) {
    if (d.customer.type === 'company' || d.totalFils <= 0) continue;
    const mine: Omit<DebtorLine, 'first'>[] = [];
    const byCar = new Map<string, Omit<DebtorLine, 'first'>>();
    const base = { customerId: d.customer.id, who: nameOf(d), phone: d.customer.phone ?? '' };
    for (const c of d.cars) {
      if (c.totalFils <= 0) continue;
      const line = {
        ...base,
        car: [c.vehicle.make, c.vehicle.model, c.vehicle.year].filter(Boolean).join(' '),
        plate: hasPlate(c.vehicle.plate) ? formatPlate(c.vehicle.plate) : '',
        fils: c.totalFils,
        since: c.jobs.filter((j) => j.dueFils > 0).reduce((m, j) => (!m || j.since < m ? j.since : m), '').slice(0, 10),
      };
      mine.push(line);
      byCar.set(c.vehicle.id, line);
    }
    // Its invoices from before the app: on the car they are of, else a line of their own by the plate they wrote.
    const byPlate = new Map<string, Omit<DebtorLine, 'first'>>();
    for (const m of d.history)
      for (const h of m.dues) {
        if (h.dueFils <= 0) continue;
        const at = byCar.get(h.vehicleId) ?? byPlate.get(h.plate);
        if (at) {
          at.fils += h.dueFils;
          if (h.date < at.since || !at.since) at.since = h.date;
          continue;
        }
        const line = { ...base, car: '', plate: h.plate ?? '', fils: h.dueFils, since: h.date };
        mine.push(line);
        byPlate.set(h.plate, line);
      }
    if (!mine.length) continue;
    mine.sort((a, b) => b.fils - a.fils);
    mine.forEach((l, i) => lines.push({ ...l, first: i === 0 }));
    people++;
    totalFils += mine.reduce((s, l) => s + l.fils, 0);
  }
  return { lines, people, totalFils };
}
