/** A text no longer than `max`, cut between words with «…» (v1.140, the audit of 30/12, №44: a shop's words ended in the middle of one). */
export function cutWords(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const at = s.lastIndexOf(' ', max - 1);
  const head = at > 0 ? s.slice(0, at) : [...s].reduce((r, c) => ((r + c).length < max ? r + c : r), '');
  return `${head.replace(/[\s,;·–-]+$/u, '')}…`;
}
