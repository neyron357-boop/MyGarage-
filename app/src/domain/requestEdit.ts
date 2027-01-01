/*
 * A request to suppliers whose words the manager changed before it went (v1.157, №32: the text in the sheet may be put right). Its numbered
 * lines are the parts («1. FRONT BRAKE PADS»): an answer «2 — 350» is read by them, and a request in turn goes on only for what is still
 * missing. So his words stay, and only the numbered lines are taken out and counted again. Pure.
 */

const NUMBERED = /^(\s*)\d+([.)]\s+)/;

/** His words with the lines of some parts only (`ids` — the parts of its numbered lines, in order). None — the lines are not the parts any more. */
export function narrowRequest(text: string, ids: string[], keep: ReadonlySet<string>): string | undefined {
  if (ids.every((id) => keep.has(id))) return text;
  const lines = text.split('\n');
  const at = lines.flatMap((l, k) => (NUMBERED.test(l) ? [k] : []));
  if (at.length !== ids.length || !ids.some((id) => keep.has(id))) return undefined;
  const out = new Set(at.filter((_, n) => !keep.has(ids[n])));
  let n = 0;
  return lines
    .filter((_, k) => !out.has(k))
    .map((l) => (NUMBERED.test(l) ? l.replace(NUMBERED, (_, a: string, b: string) => `${a}${++n}${b}`) : l))
    .join('\n');
}

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The parts his words ask about, in the order of the numbered lines: one he took out of the list is not asked about, two he swapped are
 * answered as he numbered them. A line that names none of them — the list as it was (its name put right in the same place).
 */
export function requestParts<T extends { id: string; name: string }>(text: string, parts: T[]): T[] {
  const lines = text.split('\n').filter((l) => NUMBERED.test(l)).map((l) => key(l.replace(NUMBERED, '')));
  const left = [...parts];
  const out: T[] = [];
  for (const l of lines) {
    // (the longest name first: «OIL» is in «OIL FILTER» too)
    const hit = left.filter((p) => !!key(p.name) && ` ${l} `.includes(` ${key(p.name)} `)).sort((a, b) => b.name.length - a.name.length)[0];
    if (!hit) return parts;
    left.splice(left.indexOf(hit), 1);
    out.push(hit);
  }
  return out.length ? out : parts;
}
