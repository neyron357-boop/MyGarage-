import { editDistance } from './ai';

/**
 * Two names of one person — the second put right or completed (v1.69, the job's customer card: a name typed over the customer's
 * is a fix of theirs, or another person for the job): the same letters but for a mistake or two, or the same words with one more
 * or one less («Ahmed» → «Ahmed Ali»). An empty one — being filled in, the same person.
 */
export function nameNear(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const x = norm(a);
  const y = norm(b);
  if (!x || !y || x === y) return true;
  const xs = x.split(' ');
  const ys = y.split(' ');
  if (xs.every((w) => ys.includes(w)) || ys.every((w) => xs.includes(w))) return true;
  return editDistance(x, y) <= Math.max(2, Math.floor(Math.min(x.length, y.length) / 4));
}
