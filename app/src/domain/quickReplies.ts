/*
 * Quick replies on the PC (v1.93; the server counts the manager's phrases — server/src/myPhrases.mjs): which of his phrases to
 * show over the field of this chat now. His folder's phrases (the chat's kind); first those that answered words like the other
 * side's last message, then those in its script (his Russian to a Russian speaker, his English to an English one), then the most used.
 */

export interface Phrase {
  text: string;
  /** How many times, in how many chats. */
  n: number;
  chats: number;
  t: number;
  /** A few words of what the other side had said before it. */
  after: string[];
  score: number;
}

type Script = 'cyr' | 'arab' | 'lat' | '';
export function scriptOf(text: string | undefined): Script {
  const s = String(text ?? '');
  const cyr = (s.match(/[Ѐ-ӿ]/g) ?? []).length;
  const arab = (s.match(/[؀-ۿ]/g) ?? []).length;
  const lat = (s.match(/[A-Za-z]/g) ?? []).length;
  const most = Math.max(cyr, arab, lat);
  if (!most) return '';
  return most === cyr ? 'cyr' : most === arab ? 'arab' : 'lat';
}

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .replace(/ё/g, 'е')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3 && !/^\d+$/.test(w)),
  );

/** The few to show: `said` — the other side's last words (none — the most used of the folder), `n` buttons at most. */
export function pickReplies(list: Phrase[] | undefined, { said, n = 5 }: { said?: string; n?: number } = {}): Phrase[] {
  if (!list?.length) return [];
  const heard = said ? words(said) : new Set<string>();
  const script = scriptOf(said);
  const scored = list.map((p, i) => {
    const hits = heard.size ? p.after.filter((w) => heard.has(w)).length : 0;
    const own = scriptOf(p.text);
    const lang = !script || !own ? 0 : own === script ? 2 : -3;
    return { p, i, s: p.score + hits * 6 + lang };
  });
  return scored
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, n)
    .map((x) => x.p);
}
