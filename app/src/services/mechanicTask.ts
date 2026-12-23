import { mechanicsOf } from '../domain/crew';
import { liveLines } from '../domain/flow';
import { itemTitle } from '../domain/items';
import type { Employee, JobNote } from '../domain/types';
import { mechanicText } from './messages';
import type { OrderBundle } from './orders';

/**
 * A note for the mechanics (v1.110, the calm-decisions audit, E13: a supplier's answer copied into the job's notes — v1.28 — went
 * into their task with his prices): the manager's own words and the mechanics' own talk. Not a supplier's answer, not what the AI
 * took out of the customer's chat, not the customer's rating.
 */
const forMechanics = (n: JobNote): boolean => !n.said && !n.rating && (!n.ai || n.ai.from === 'work');

/**
 * What the mechanics are to do on this job, in English: the agreed lines not done yet, who does each, the notes;
 * to the job's mechanics, in the order they were put on it.
 */
export function mechanicTask(b: OrderBundle, staff: Employee[]): { text: string; photos: string[]; to: Employee[] } {
  const who = (id?: string) => staff.find((e) => e.id === id)?.name;
  const todo = liveLines(b.items).filter((i) => (i.kind === 'labor' || i.kind === 'part') && i.approvalState === 'approved' && !i.done);
  const lines = todo.map((i) => {
    // (v1.52.1, С4: no «to find / ordered / here» — nobody keeps it; the customer's own part is a fact)
    const part = i.kind === 'part' && i.customerSupplied ? " (customer's part)" : '';
    return { title: `${itemTitle(i, 'en')}${i.kind === 'part' && i.qty !== 1 ? ` × ${i.qty}` : ''}${part}`, who: who(i.employeeId) };
  });
  const theirs = b.notes.filter(forMechanics);
  const notes = theirs.filter((n) => n.kind === 'text' && n.text).map((n) => n.text!.replace(/\s+/g, ' '));
  const photos = [...todo.flatMap((i) => i.mediaIds ?? []), ...theirs.filter((n) => n.kind === 'photo' && n.mediaId).map((n) => n.mediaId!)];
  const to = mechanicsOf(b.order)
    .map((id) => staff.find((e) => e.id === id))
    .filter((e): e is Employee => !!e);
  return { text: mechanicText(b.vehicle, b.order, lines, notes), photos, to };
}
