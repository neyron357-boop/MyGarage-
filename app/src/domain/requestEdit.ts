import { editDistance } from './ai';

/*
 * A request to suppliers whose words the manager changed before it went (v1.157, №32: the text in the sheet may be put right). Its numbered
 * lines are the parts («1. FRONT BRAKE PADS»): an answer «2 — 350» is read by them, and a request in turn goes on only for what is still
 * missing. So his words stay, and only the numbered lines are taken out and counted again. Pure.
 */

const NUMBERED = /^(\s*)\d+([.)]\s+)/;

/**
 * The numbered lines counted from one again (v1.164.1): «1., 3.» after a line taken out — an answer «3 — 450» would be the third part's,
 * and there are two.
 */
export function countLines(text: string): string {
  let n = 0;
  return text
    .split('\n')
    .map((l) => l.replace(NUMBERED, (_, a: string, b: string) => `${a}${++n}${b}`))
    .join('\n');
}

/** His words with the lines of some parts only (`ids` — the parts of its numbered lines, in order). None — the lines are not the parts any more. */
export function narrowRequest(text: string, ids: string[], keep: ReadonlySet<string>): string | undefined {
  if (ids.every((id) => keep.has(id))) return text;
  const lines = text.split('\n');
  const at = lines.flatMap((l, k) => (NUMBERED.test(l) ? [k] : []));
  if (at.length !== ids.length || !ids.some((id) => keep.has(id))) return undefined;
  const out = new Set(at.filter((_, n) => !keep.has(ids[n])));
  return countLines(lines.filter((_, k) => !out.has(k)).join('\n'));
}

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const SAME: Record<string, string> = { lh: 'left', rh: 'right', disk: 'disc', disks: 'disc' };
const wordsOf = (s: string) =>
  key(s)
    .split(' ')
    .filter(Boolean)
    .map((w) => SAME[w] ?? w.replace(/(?<=(?:sh|ch|x))es$|(?<=\p{L}{2}[^s])s$/u, ''));
/** One word, a letter of a long one apart («RADIATR»); the first letter is its own («LOWER» is no «BLOWER»). */
const sameWord = (a: string, b: string) => a === b || (a[0] === b[0] && Math.min(a.length, b.length) >= 5 && Math.max(a.length, b.length) >= 6 && !/\d/.test(a + b) && editDistance(a, b) <= 1);
/** What he adds about a part, not which part it is. */
const ABOUT = /^(?:\d.*|x|pcs?|pieces?|org|orig|original|genuine|oem|copy|aftermarket|used|new|good|best|quality|only|please|pls|plz|need|urgent|price|for|the|and|or|with|set|kit)$/;
/** The words of a name that do not say what the part is: «SHOCK ABSORBER LEFT» is an absorber. */
const SIDE = /^(?:\d.*|front|rear|left|right|upper|lower|inner|outer|side|both|and|set|kit|pair|assy|assembly)$/;

const whole = (line: string, name: string) => !!key(name) && ` ${key(line)} `.includes(` ${key(name)} `);
/**
 * How well a line names a part: the part's words in it, and a little more when it has them all, in their order. None — it does not: a line may say less than the
 * name («FRONT PADS» — FRONT BRAKE PADS) or more, never another thing («AIR FILTER» is no OIL FILTER, «BRAKE FLUID» no pads).
 */
function fits(line: string, name: string): number {
  const said = wordsOf(line);
  const part = wordsOf(name);
  const has = (list: string[], w: string) => list.some((x) => sameWord(x, w));
  const both = part.filter((w) => has(said, w)).length;
  if (part.length && both === part.length) return both + (whole(line, name) ? 0.75 : 0.5);
  const head = part.filter((w) => !SIDE.test(w)).at(-1);
  return head && has(said, head) && said.every((w) => ABOUT.test(w) || has(part, w)) ? both : 0;
}

/** His words read: the parts of the numbered lines, in order; `unclear` — the line that is no one part of the list, nothing is guessed. */
export interface RequestRead<T> {
  parts: T[];
  unclear?: string;
}

/**
 * The parts his words ask about, in the order of the numbered lines: one he took out of the list is not asked about, two he swapped are
 * answered as he numbered them. A line put in his own words is the part whose name it says; as many lines as parts — the one in the same place.
 * Otherwise which part it is is not known (v1.164.1: with one line out and another reworded the whole list was asked — the second price fell
 * on the part taken out): the line is said back. No numbered lines at all — the list as it was.
 */
export function requestParts<T extends { id: string; name: string }>(text: string, parts: T[]): RequestRead<T> {
  const lines = text.split('\n').filter((l) => NUMBERED.test(l));
  if (!lines.length) return { parts };
  const names = lines.map((l) => l.replace(NUMBERED, ''));
  const free = new Set(lines.keys());
  const left = [...parts];
  const hit: T[] = [];
  const take = (k: number, p: T) => (left.splice(left.indexOf(p), 1), free.delete(k), (hit[k] = p));
  // The surest first: a line whose best is one name, and no other line says that name as well. Each found makes the rest plainer.
  const next = () =>
    [...free].some((k) => {
      const best = Math.max(0, ...left.map((p) => fits(names[k], p.name)));
      const his = best ? left.filter((p) => fits(names[k], p.name) === best) : [];
      if (!his.length || his.some((p) => key(p.name) !== key(his[0].name))) return false;
      if ([...free].filter((o) => fits(names[o], his[0].name) >= best).length > his.length) return false;
      return !!take(k, his[0]);
    });
  while (next());
  // as many lines as parts: a name of his own in the same place
  if (lines.length === parts.length) for (const k of [...free]) if (key(names[k]) && left.includes(parts[k])) take(k, parts[k]);
  // (two parts put in one line: one price for both — it is nobody's)
  for (const [k, p] of hit.entries()) if (p && left.some((x) => whole(names[k], x.name) && !whole(p.name, x.name))) free.add(k);
  return free.size ? { parts: hit.filter(Boolean), unclear: lines[Math.min(...free)].trim() } : { parts: hit };
}
