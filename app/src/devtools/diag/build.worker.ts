import { buildKept, type BuildInput } from './build';

/* The finished file made off the page (build.ts): a whole day's events never hold the page up. */
self.onmessage = (e: MessageEvent<BuildInput & { id: number }>) => {
  const { id, ...input } = e.data;
  buildKept(input).then(
    (rec) => self.postMessage({ id, rec }),
    () => self.postMessage({ id, rec: null, failed: true }),
  );
};
