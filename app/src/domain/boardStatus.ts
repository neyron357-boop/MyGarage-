/*
 * The board's tabs (v1.52, the status audit 05/12 — «Чей ход»): by whose move it is — domain/jobStatus.ts `TurnTab` and
 * `jobStatus(...).tab`. The tabs put by hand of v0.70–v1.51 («В работе», «Ожидание», «Заявки», «Оплата») are gone: they never
 * left by themselves and hid the facts. What stays here — a customer's own tab. Pure.
 */

/**
 * v1.19 (the owner: «на главном экране, если у одного клиента больше одного заказа, — отдельная вкладка с заказами клиента»): the
 * customers with two jobs or more on the board, the most jobs first (then the freshest), each with its jobs' ids.
 */
export function customersWithMany<J>(jobs: J[], customerOf: (j: J) => string | undefined): { customerId: string; jobs: J[] }[] {
  const by = new Map<string, J[]>();
  for (const j of jobs) {
    const c = customerOf(j);
    if (!c) continue;
    by.set(c, [...(by.get(c) ?? []), j]);
  }
  return [...by.entries()].filter(([, list]) => list.length >= 2).map(([customerId, list]) => ({ customerId, jobs: list })).sort((a, b) => b.jobs.length - a.jobs.length);
}
