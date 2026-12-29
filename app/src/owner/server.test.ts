import { describe, expect, it } from 'vitest';

/* The rules on the garage's server are these ones (v1.109): its bundles are made from this code — behind, `npm run owner:server`. */
describe('server/src/gen', () => {
  it.each(['owner', 'place', 'parts'])('%s.mjs is the app’s code as it is now', async (name) => {
    const fs = await import('node:fs');
    const { createRequire } = await import('node:module');
    const path = decodeURIComponent(new URL('../../scripts/owner-server.cjs', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
    const { bundleOf, BUNDLES } = createRequire(import.meta.url)(path) as { bundleOf: (name: string) => Promise<string>; BUNDLES: Record<string, { out: string }> };
    const made = fs.readFileSync(BUNDLES[name].out, 'utf8').replace(/\r\n/g, '\n');
    expect(made === (await bundleOf(name)), `server/src/gen/${name}.mjs is behind the code: npm run owner:server`).toBe(true);
  }, 20_000);
});
