import { aiCarLine, aiLine, aiShortlist, type AiJob, type AiPicks } from '../domain/supplierAi';
import type { Ranked } from '../domain/supplierRank';
import type { Lang } from '../domain/types';
import { aiOn, askAi } from './ai';

/*
 * The garage's AI picks the suppliers a job's request goes to first (v1.47, domain/supplierAi.ts): the question to the garage's
 * server (`/api/ai/suppliers` — a light model, kept there by what went in) and its answer kept on this device for the job and its
 * parts (half a day: the sheet opened again — no question, no tokens). Nothing is written to the garage's data. No server, no
 * key, no network — quietly nothing: the rules' order stays.
 */

const KEY = 'mygarage.supAi.v1';
const KEEP_MS = 12 * 60 * 60_000;
const KEEP_MAX = 40;
/** Not answered: not asked again for this long (the sheet opened again and again with the AI away). */
const QUIET_MS = 10 * 60_000;

type Kept = Record<string, { at: number; picks: [string, number, string][] }>;

function read(): Kept {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? (v as Kept) : {};
  } catch {
    return {};
  }
}

function write(k: Kept) {
  try {
    const now = Date.now();
    const rows = Object.entries(k)
      .filter(([, v]) => now - v.at < KEEP_MS)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, KEEP_MAX);
    globalThis.localStorage?.setItem(KEY, JSON.stringify(Object.fromEntries(rows)));
  } catch {
    // kept for this time only
  }
}

/** The job and its parts as one key: the same car and parts — the same answer. */
const sigOf = (orderId: string, job: AiJob, lang: Lang) => [orderId, job.make ?? '', job.model ?? '', job.year ?? '', [...job.parts].sort().join('|'), lang].join('#').toLowerCase();

const asPicks = (rows: [string, number, string][]): AiPicks => new Map(rows.map(([id, fit, why], n) => [id, { fit, why, n }]));

/** The answer kept on this device for this job and these parts, if any. */
export function aiPicksKept(orderId: string, job: AiJob, lang: Lang): AiPicks | undefined {
  const v = read()[sigOf(orderId, job, lang)];
  return v && Date.now() - v.at < KEEP_MS ? asPicks(v.picks) : undefined;
}

const quiet = new Map<string, number>();

/** The key the AI's work on a job's suppliers is shown by (`useAiWorking`). */
export const aiPickKey = (orderId: string) => `suppliers:${orderId}`;

/**
 * The AI's picks for this job's request: kept on this device, else asked (the rules' list `ranked` made short — aiShortlist).
 * `undefined` — nothing to ask, or not answered.
 */
export async function aiPickSuppliers(orderId: string, ranked: Ranked[], job: AiJob, lang: Lang): Promise<AiPicks | undefined> {
  if (!job.parts.length) return undefined;
  const sig = sigOf(orderId, job, lang);
  const kept = aiPicksKept(orderId, job, lang);
  if (kept) return kept;
  if (!aiOn() || (quiet.get(sig) ?? 0) > Date.now()) return undefined;
  const short = aiShortlist(ranked, job);
  if (short.length < 2) return undefined;
  const list = short.map((r, n) => ({ key: `s${n + 1}`, text: aiLine(r, job) }));
  const idOf = new Map(short.map((r, n) => [`s${n + 1}`, r.supplier.id]));
  try {
    const r = await askAi<{ picks?: { id: string; fit: number; why: string }[] }>('suppliers', { car: aiCarLine(job), parts: job.parts.slice(0, 25), list, lang }, aiPickKey(orderId), 45_000);
    const rows: [string, number, string][] = [];
    for (const p of r.picks ?? []) {
      const id = idOf.get(p.id);
      if (id && !rows.some((x) => x[0] === id)) rows.push([id, Math.max(0, Math.min(1, Number(p.fit) || 0)), String(p.why ?? '').slice(0, 60)]);
    }
    const all = read();
    all[sig] = { at: Date.now(), picks: rows };
    write(all);
    return asPicks(rows);
  } catch {
    quiet.set(sig, Date.now() + QUIET_MS);
    return undefined;
  }
}
