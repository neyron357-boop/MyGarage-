import { db } from '../db/db';
import type { CheckInput } from '../domain/lineCheck';
import type { Lang } from '../domain/types';
import { aiOn, askAi } from './ai';

/*
 * The garage's AI looks at a job's lines (v1.106, the owner's note №105: «чтобы ИИ находил дубли и ошибки в позициях… не логичность»):
 * asked for the lines as they are once they stand still on the job's screen (and at «Клиенту» when not yet), one question for all
 * of them — the same lines, the same answer: kept on this device by what was asked (`CheckInput.sig`), a year on the garage's server.
 * What of the answer is said — domain/lineCheck.ts `aiIssuesOf`. Nothing is changed by it: the manager takes a line off, puts a
 * quantity, or says «Всё верно» (kept on the job — every device).
 */

type Kept = unknown | 'failed';
const KEPT = 'mygarage.lineCheck';
const MAX_KEPT = 60;
let answers: Map<string, Kept> | undefined;
const pending = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const told = () => listeners.forEach((f) => f());

function kept(): Map<string, Kept> {
  if (answers) return answers;
  try {
    answers = new Map(Object.entries(JSON.parse(globalThis.localStorage?.getItem(KEPT) ?? '{}') as Record<string, unknown>));
  } catch {
    answers = new Map();
  }
  return answers;
}
function keep(sig: string, a: Kept) {
  const m = kept();
  m.delete(sig);
  m.set(sig, a);
  while (m.size > MAX_KEPT) m.delete(m.keys().next().value!);
  if (a === 'failed') return;
  try {
    const saved = Object.fromEntries([...m].filter(([, v]) => v !== 'failed'));
    globalThis.localStorage?.setItem(KEPT, JSON.stringify(saved));
  } catch {
    // (full or private — kept while the app is open)
  }
}

/** Told when an answer came (the job's screen and the sheet show it). */
export function onLineCheck(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** The AI's answer for these lines: none yet, the answer, or «failed» (asked, no answer — quiet). */
export const lineCheckAnswer = (sig: string): Kept | undefined => kept().get(sig);
export const lineCheckBusy = (sig: string): boolean => pending.has(sig);
/** Worth asking: the AI is there, two lines or more, not asked of these lines yet. */
export const lineCheckWanted = (input: Pick<CheckInput, 'sig' | 'lines'>): boolean => aiOn() && input.lines.length >= 2 && !kept().has(input.sig) && !pending.has(input.sig);

/** One question for these lines (in the manager's language — the words of the issues are his). */
export function askLineCheck(input: CheckInput, lang: Lang): Promise<void> {
  const was = pending.get(input.sig);
  if (was) return was;
  // answered already (a failed look is asked again)
  const had = kept().get(input.sig);
  if (had !== undefined && had !== 'failed') return Promise.resolve();
  const p = (async () => {
    try {
      const r = await askAi<unknown>('line-check', { lang, car: input.car, complaint: input.complaint, lines: input.lines }, `lineCheck:${input.sig}`, 60_000);
      keep(input.sig, r ?? { issues: [] });
    } catch {
      keep(input.sig, 'failed');
    } finally {
      pending.delete(input.sig);
      told();
    }
  })();
  pending.set(input.sig, p);
  told();
  return p;
}

/** For tests: forget the answers. */
export function forgetLineChecks() {
  answers = new Map();
  pending.clear();
}

/** «Всё верно»: the issue is not said on this job again (its key kept on the job, the newest 40). */
export async function lineCheckOk(orderId: string, key: string): Promise<void> {
  const o = await db.orders.get(orderId);
  if (!o || o.lineCheckOk?.includes(key)) return;
  await db.orders.update(orderId, { lineCheckOk: [...(o.lineCheckOk ?? []), key].slice(-40) });
}
/** «Отменить» of «Всё верно». */
export async function undoLineCheckOk(orderId: string, key: string): Promise<void> {
  const o = await db.orders.get(orderId);
  if (!o?.lineCheckOk?.includes(key)) return;
  await db.orders.update(orderId, { lineCheckOk: o.lineCheckOk.filter((k) => k !== key) });
}
