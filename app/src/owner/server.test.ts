import { describe, expect, it } from 'vitest';

/* The rules on the garage's server are these ones (v1.109): its bundle is made from this code — behind, `npm run owner:server`. */
describe('server/src/gen/owner.mjs', () => {
  it('is the code of src/owner and src/domain as it is now', async () => {
    const fs = await import('node:fs');
    const { createRequire } = await import('node:module');
    const path = decodeURIComponent(new URL('../../scripts/owner-server.cjs', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
    const { ownerBundle, OUT } = createRequire(import.meta.url)(path) as { ownerBundle: () => Promise<string>; OUT: string };
    const made = fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n');
    expect(made === (await ownerBundle()), 'server/src/gen/owner.mjs is behind the code: npm run owner:server').toBe(true);
  }, 20_000);
});
