/*
 * Heavy work of many garages on the one thread, that nobody waits for: a piece at a time, and after each a breath three times as long —
 * it takes a quarter of the thread at most, however many garages have it. Late rather than in everybody's way.
 */
export function createTurns({ share = 3, least = 5, most = 3000 } = {}) {
  const waiting = [];
  let timer = null;
  let stopped = false;
  const next = (ms) => {
    timer = setTimeout(run, ms);
    timer.unref?.();
  };
  function run() {
    timer = null;
    const fn = waiting.shift();
    if (!fn || stopped) return;
    const began = performance.now();
    try {
      fn();
    } finally {
      next(Math.min(most, Math.max(least, (performance.now() - began) * share)));
    }
  }
  return {
    add(fn) {
      waiting.push(fn);
      if (!timer && !stopped) next(0);
    },
    size: () => waiting.length,
    stop() {
      stopped = true;
      clearTimeout(timer);
      waiting.length = 0;
    },
  };
}
