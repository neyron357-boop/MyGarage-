/*
 * A pure answer about some words, kept (v1.108, the speed audit on the garage's own data: a part's name was read for its car — an edit
 * distance to four hundred models — anew for each pair of a line and a stock part, at every look at a job, the prices, the stock).
 *
 * Only for a function of its words alone. What it gives is shared by everyone who asks: never changed by them (frozen, so a mistake is
 * heard at once). `forget` — when what it goes by has changed (the garage's own models).
 */
export type Remembered<R> = ((words: string) => R) & { forget(): void };

export function remembered<R>(read: (words: string) => R, most = 4000): Remembered<R> {
  const kept = new Map<string, R>();
  const ask = (words: string): R => {
    const had = kept.get(words);
    if (had !== undefined) return had;
    const answer = read(words);
    // (the oldest half goes: a list walked round and round does not throw out what it asks next)
    if (kept.size >= most) for (const k of [...kept.keys()].slice(0, most / 2)) kept.delete(k);
    kept.set(words, deepFreeze(answer));
    return answer;
  };
  return Object.assign(ask, { forget: () => kept.clear() });
}

/** No one changes it any more — nor anything in it: a try is an error, not another reader's data gone wrong. */
export function deepFreeze<T>(x: T): T {
  if (typeof x !== 'object' || x === null || Object.isFrozen(x)) return x;
  Object.freeze(x);
  for (const v of Object.values(x)) deepFreeze(v);
  return x;
}
