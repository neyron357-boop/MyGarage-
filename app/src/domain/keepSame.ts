/*
 * What was read again and did not change — the same object as before (v1.65, the owner 09/12: «глубокая оптимизация… добавления
 * позиции и управления карточкой заказа»). The database gives new objects at every read; a job's screen read again after each
 * write (adding a line writes the line, its labour charge, the journal, the stage — a dozen reads of the job) drew every line
 * again, though one had changed. Kept the same, a record that did not change is the same object: a line's row (memo) is not
 * drawn again, and a job read again with nothing changed is the same job — the screen is not drawn at all.
 *
 * Only for data as the database gives it (plain objects, arrays, strings, numbers, booleans, null, dates); anything else
 * (a Blob) is the same only when it is the very same object.
 */

/** Deep equality of data as the database gives it. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a !== a && b !== b; // NaN
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  const pa = Object.getPrototypeOf(a);
  // Not plain data (a Blob, a Map…): the same only as the same object (above).
  if ((pa !== Object.prototype && pa !== null) || Object.getPrototypeOf(b) !== pa) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

/**
 * A list read again: each record that did not change — the record of before (by its `id`, else its place); nothing changed,
 * in the same order — the list of before.
 */
export function keepList<T>(prev: readonly T[] | undefined, next: T[]): T[] {
  if (!prev) return next;
  const key = (r: T, k: number) => ((r as { id?: unknown } | null)?.id ?? k) as unknown;
  const before = new Map<unknown, T>();
  prev.forEach((r, k) => before.set(key(r, k), r));
  let all = prev.length === next.length;
  const out = next.map((r, k) => {
    const p = before.get(key(r, k));
    if (p !== undefined && same(p, r)) {
      if (all && prev[k] !== p) all = false;
      return p;
    }
    all = false;
    return r;
  });
  return all ? (prev as T[]) : out;
}

/**
 * A record of several parts read again (a job with its lines, journal, payments…): each part kept as `keepList` / `same` keep
 * it; nothing changed — the record of before.
 */
export function keepParts<T extends object>(prev: T | undefined, next: T): T {
  if (!prev) return next;
  const out = {} as Record<string, unknown>;
  const p = prev as Record<string, unknown>;
  let all = Object.keys(prev).length === Object.keys(next).length;
  for (const [k, n] of Object.entries(next)) {
    const was = p[k];
    const v = Array.isArray(n) ? keepList(Array.isArray(was) ? was : undefined, n) : same(was, n) ? was : n;
    if (v !== was || !(k in p)) all = false;
    out[k] = v;
  }
  return all ? prev : (out as T);
}
