import { buildKept, type BuildInput } from './build';
import type { KeptRec } from './schema';

/*
 * The file made in a worker (v1.42): reading a day's pieces, reading what it means, the privacy check and the ZIP — none of
 * it on the page. Where a worker cannot be made or fails (an old browser, the tests), on the page, step by step.
 */
export function buildOffPage(input: BuildInput): Promise<KeptRec | null> {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  if (!worker) return buildKept(input);
  const w = worker;
  return new Promise((resolve) => {
    let done = false;
    const onPage = () => {
      if (done) return;
      done = true;
      w.terminate();
      resolve(buildKept(input));
    };
    w.onmessage = (e: MessageEvent<{ rec: KeptRec | null; failed?: boolean }>) => {
      if (done) return;
      if (e.data.failed) return onPage();
      done = true;
      w.terminate();
      resolve(e.data.rec);
    };
    w.onerror = () => onPage();
    w.postMessage({ ...input, id: 1 });
  });
}
