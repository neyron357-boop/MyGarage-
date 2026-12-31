/** Said nothing for too long: given up on. */
export class Stalled extends Error {
  constructor(what: string) {
    super(`${what}: stalled`);
    this.name = 'Stalled';
  }
}

/**
 * Work that says `alive` as it goes: quiet for `QUIET` seconds together — `Stalled`; called off — over at once, whatever the work itself does.
 * Seconds are counted by ticks, not by the clock: an app put away and opened again has not been quiet all that time.
 */
export const QUIET = 8;
export function watched<T>(what: string, work: (alive: () => void) => Promise<T>, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((ok, no) => {
    if (signal?.aborted) return no(signal.reason);
    let quiet = 0;
    const over = () => {
      clearInterval(timer);
      signal?.removeEventListener('abort', off);
    };
    const fail = (e: unknown) => {
      over();
      no(e);
    };
    const off = () => fail(signal!.reason);
    const timer = setInterval(() => ++quiet >= QUIET && fail(new Stalled(what)), 1000);
    signal?.addEventListener('abort', off);
    work(() => (quiet = 0)).then((v) => {
      over();
      ok(v);
    }, fail);
  });
}

/** Each way in turn until one comes out; called off — no more of them. */
export async function firstOf<W, T>(ways: readonly W[], go: (way: W) => Promise<T>, signal?: AbortSignal): Promise<T> {
  let why: unknown;
  for (const way of ways) {
    signal?.throwIfAborted();
    try {
      return await go(way);
    } catch (e) {
      signal?.throwIfAborted();
      console.warn('video: once more', e);
      why = e;
    }
  }
  throw why;
}
