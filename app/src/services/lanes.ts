/**
 * v1.81 (the owner: «ускорить догон заявок и ответов поставщиков — по 2–3 чата одновременно»): work by key, a few at once.
 * Different keys — up to `max` together; the same key — never two at once (asked again while it runs — once more after it; asked
 * again while it still waits — that same wait). Taken in the order asked, past a key that is running. What two keys may both write
 * (the same job, the same car) is not this helper's business: the writes keep their own one-at-a-time (`oneAtATime`).
 */
export function keyedLanes(max: number, work: (key: string) => Promise<void>): (key: string) => Promise<void> {
  const waiting = new Map<string, { done: Promise<void>; go: () => void; fail: (e: unknown) => void }>();
  const busy = new Set<string>();
  function pump() {
    for (const [key, w] of waiting) {
      if (busy.size >= max) return;
      if (busy.has(key)) continue;
      waiting.delete(key);
      busy.add(key);
      // (started a moment later, as a promise's next step: the caller has its promise before the work begins)
      void Promise.resolve()
        .then(() => work(key))
        .then(w.go, w.fail)
        .finally(() => {
          busy.delete(key);
          pump();
        });
    }
  }
  return (key) => {
    const was = waiting.get(key);
    if (was) return was.done;
    let go!: () => void;
    let fail!: (e: unknown) => void;
    const done = new Promise<void>((res, rej) => {
      go = res;
      fail = rej;
    });
    waiting.set(key, { done, go, fail });
    pump();
    return done;
  };
}

/**
 * v1.89 (the server audit 17/12): a list worked through `max` at a time, in its order. One fails — no more are started, the
 * ones running end, and that first failure is thrown (the caller tries the rest again later, as after one at a time).
 */
export async function inLanes<T>(items: readonly T[], max: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failed: { e: unknown } | undefined;
  async function lane() {
    while (!failed && next < items.length) {
      const item = items[next++];
      try {
        await work(item);
      } catch (e) {
        failed ??= { e };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(max, items.length)) }, lane));
  if (failed) throw failed.e;
}
