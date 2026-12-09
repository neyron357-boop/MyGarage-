import { useMemo } from 'react';
import { db } from '../../db/db';
import { buildHistory } from '../../domain/jobHistory';
import { consentOf } from '../../domain/jobStatus';
import type { OrderBundle } from '../../services/orders';
import { shortSupplier } from '../../domain/suppliers';
import { useScreenLiveQuery } from '../../ui/hooks';
import { NotesChat } from './Notes';

/**
 * The job's «История» tab (v1.35; until then «Заметки»): the notes as they were — written, answered, picked, passed on — and
 * between them, in time, what happened on the job (domain/jobHistory.ts, rows — HistoryRows.tsx). Nothing is written for it.
 */
export function JobHistory({ b, editable }: { b: OrderBundle; editable: boolean }) {
  // The names the history says: the suppliers asked or put on a line, the mechanics put on the job.
  const ids = useMemo(() => {
    const suppliers = new Set<string>();
    const people = new Set<string>();
    for (const a of b.order.asks ?? []) suppliers.add(a.supplierId);
    for (const e of b.events) {
      const p = (e.payload ?? {}) as Record<string, unknown>;
      if (e.type === 'line_changed' && Array.isArray(p.supplier)) for (const s of p.supplier) if (typeof s === 'string') suppliers.add(s);
      if (e.type === 'mechanic' && Array.isArray(p.employeeIds)) for (const s of p.employeeIds) if (typeof s === 'string') people.add(s);
    }
    return { suppliers: [...suppliers].sort(), people: [...people].sort() };
  }, [b.order.asks, b.events]);
  const names = useScreenLiveQuery(
    async () => {
      const [suppliers, people] = await Promise.all([db.suppliers.bulkGet(ids.suppliers), db.employees.bulkGet(ids.people)]);
      return {
        suppliers: new Map(suppliers.filter((s) => !!s).map((s) => [s!.id, shortSupplier(s!.name)])),
        people: new Map(people.filter((p) => !!p).map((p) => [p!.id, p!.name])),
      };
    },
    [ids.suppliers.join(','), ids.people.join(',')],
  );
  const history = useMemo(
    () =>
      buildHistory({
        order: b.order,
        items: b.items,
        events: b.events,
        versions: b.versions,
        decisions: b.decisions,
        invoices: b.invoices,
        payments: b.payments,
        debts: b.debts,
        messages: b.messages,
        suppliers: names?.suppliers,
        people: names?.people,
        consent: consentOf(b.customer),
      }),
    [b.order, b.items, b.events, b.versions, b.decisions, b.invoices, b.payments, b.debts, b.messages, names, b.customer],
  );
  // v1.59: its round videos titled with its lines (as the customer's page names them — the documents' language).
  return <NotesChat orderId={b.order.id} notes={b.notes} editable={editable} history={history} suppliers={names?.suppliers} lines={b.items} docLang={b.order.docLanguage ?? 'en'} />;
}
