import { itemTitle } from './items';
import { partName, partSimilarity } from './partMatch';
import type { Order, OrderItem, Vehicle } from './types';

/*
 * «Нет в наличии» remembered (v1.19.9, the owner: «автоотправку заявок поставщикам сделать умнее — придумай улучшения сам»).
 * A supplier who said a few days ago that it has no such part for such a car (its answer read on another job: the line's
 * variant «нет», or the AI's «no» of a request in turn) is asked again by habit — the sheet picked it by itself (it sold the
 * part for this model before), the queue gave it its 20 minutes. Now, for the days set (`ask.noDays`, 7 by default; 0 — off):
 * it stands low on the list with «нет в наличии · ДД/ММ», is not picked by the sheet, and the manager can still pick it.
 * Pure: the same part (`partSimilarity` ≥ 0.9, the same as «та же деталь» of v1.06), the same make, the same model when both say one.
 */

export interface NoSaid {
  supplierId: string;
  /** The line's name as asked. */
  part: string;
  /** When it was said (the answer read; else the request). */
  at: string;
  make?: string;
  model?: string;
}

const key = (s?: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9а-яё]/gi, '');

/** Every «нет» the jobs' requests heard: a line's variant marked «нет» by a supplier, or the AI's «no» of a request in turn. */
export function noesOf(jobs: { order: Pick<Order, 'asks'>; items: Pick<OrderItem, 'id' | 'titleRu' | 'titleEn' | 'offers'>[]; vehicle?: Pick<Vehicle, 'make' | 'model'> }[]): NoSaid[] {
  const out: NoSaid[] = [];
  for (const j of jobs) {
    const asks = j.order.asks ?? [];
    const car = { make: j.vehicle?.make, model: j.vehicle?.model };
    const seen = new Set<string>();
    const add = (supplierId: string, item: Pick<OrderItem, 'id' | 'titleRu' | 'titleEn'>, at: string) => {
      const k = `${supplierId}|${item.id}`;
      const part = itemTitle(item, 'en').trim();
      if (seen.has(k) || !part || !at) return;
      seen.add(k);
      out.push({ supplierId, part, at, ...car });
    };
    for (const i of j.items)
      for (const o of i.offers ?? []) {
        if (!o.na || !o.supplierId) continue;
        const ask = asks.filter((a) => a.supplierId === o.supplierId && a.items.includes(i.id)).at(-1);
        const at = ask?.replies?.at(-1)?.at ?? ask?.heard?.at ?? ask?.at;
        if (at) add(o.supplierId, i, at);
      }
    for (const a of asks)
      for (const [itemId, said] of Object.entries(a.heard?.parts ?? {})) {
        if (said !== 'no') continue;
        const i = j.items.find((x) => x.id === itemId);
        if (i) add(a.supplierId, i, a.heard!.at || a.at);
      }
  }
  return out;
}

/**
 * Those who said «нет» about one of this job's parts for this car within `days` (the newest said of each): supplier → the part and
 * when. Another make — not a «нет» for this one; another model — neither, when both name one.
 */
export function saidNoFor(noes: NoSaid[], job: { make?: string; model?: string; parts: string[] }, now: string, days: number): Map<string, { part: string; at: string }> {
  const out = new Map<string, { part: string; at: string }>();
  if (days <= 0 || !job.parts.length || !key(job.make)) return out;
  const since = Date.parse(now) - days * 86_400_000;
  const names = job.parts.map((p) => ({ p, n: partName(p) }));
  for (const x of noes) {
    if (Date.parse(x.at) < since || key(x.make) !== key(job.make)) continue;
    if (key(x.model) && key(job.model) && key(x.model) !== key(job.model)) continue;
    const n = partName(x.part);
    const hit = names.find((y) => partSimilarity(n, y.n) >= 0.9);
    if (!hit) continue;
    const was = out.get(x.supplierId);
    if (!was || was.at < x.at) out.set(x.supplierId, { part: hit.p, at: x.at });
  }
  return out;
}
