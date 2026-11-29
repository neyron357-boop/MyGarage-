/*
 * Part numbers (v1.07, the owner: «на многих инвойсах имеется item код… номера деталей… чтобы учитывалось, записывалось,
 * сохранялось… в каталогах номер появляется — скопировал, вбил в поиск у себя в приложении и находил по номерам деталей»).
 * The same number is written many ways — «90210-AB123», «90210AB123», «90210 AB123», with a seller's tail («55555-XYZ-100AM»),
 * two on one line («707070 / QQ-123ZZ(QQ-456YY)»): compared by its letters and digits only. Pure.
 */

/** A number's letters and digits, in capitals: «90210-ab123» — «90210AB123». */
export const pnKey = (s?: string): string => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** A code printed where there is none («12345», «0000», «1»): not a part's number. */
export function placeholderPn(key: string): boolean {
  if (key.length < 3) return true;
  if (/^(.)\1+$/.test(key)) return true;
  return ['123', '1234', '12345', '123456', '1234567', '12345678', 'NA', 'NIL', 'NONE', 'NOCODE'].includes(key);
}

/**
 * The numbers a field holds (each by its key): the whole of it, and each of several put together with «/», «,», brackets
 * («707070 / QQ-123ZZ(QQ-456YY)» — 707070, QQ123ZZ, QQ456YY, and all of it). None — a placeholder.
 */
export function pnKeys(s?: string): string[] {
  const raw = (s ?? '').trim();
  if (!raw) return [];
  const out = new Set<string>();
  const whole = pnKey(raw);
  if (!placeholderPn(whole)) out.add(whole);
  for (const piece of raw.split(/[/,;|()]+/)) {
    const k = pnKey(piece);
    if (k && !placeholderPn(k)) out.add(k);
  }
  return [...out];
}

/** A number kept as it was read, unless it is a placeholder (then none). */
export function cleanPn(s?: string): string | undefined {
  const t = (s ?? '').trim();
  return t && pnKeys(t).length ? t : undefined;
}

/**
 * What was typed looks like a part's number (to search the history by it): one code — five letters and digits at least, a
 * digit among them; not a year, a tyre's size or a phone number written as one.
 */
export function looksLikePn(q: string): boolean {
  const t = q.trim();
  if (!t || /\s{2,}/.test(t)) return false;
  // one code, maybe with dashes, dots or a space inside («90210 AB123»); not words
  if (t.split(/\s+/).length > 3) return false;
  const k = pnKey(t);
  if (k.length < 5 || !/\d/.test(k)) return false;
  if (/^(19|20)\d{2}$/.test(k)) return false;
  if (/^\d{3}\/\d{2}/.test(t)) return false;
  // a UAE phone typed as one («0501234567», «971501234567»)
  if (/^(00971|971|0)5\d{8}$/.test(k)) return false;
  // words with a figure («FILTER 2») are not a code: every piece has a digit or is short
  return t.split(/\s+/).every((w) => /\d/.test(w) || w.length <= 4);
}

/**
 * How well a number typed matches a number kept: 3 — the same; 2 — the kept one begins with it (a seller's tail after:
 * «55555XYZ100» in «55555XYZ100AM»); 1 — one inside the other (six letters and digits at least); 0 — not it.
 */
export function pnMatch(query: string, kept?: string): number {
  const q = pnKey(query);
  if (q.length < 4) return 0;
  let best = 0;
  for (const k of pnKeys(kept)) {
    if (k === q) return 3;
    if (k.startsWith(q) && q.length >= 5) best = Math.max(best, 2);
    else if (q.length >= 6 && (k.includes(q) || (k.length >= 6 && q.includes(k)))) best = Math.max(best, 1);
  }
  return best;
}

/** The same part by its number (both numbers known): the same key, or one with the other's seller's tail. */
export function samePn(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  return pnKeys(a).some((k) => pnMatch(k, b) >= 2) || pnKeys(b).some((k) => pnMatch(k, a) >= 2);
}
