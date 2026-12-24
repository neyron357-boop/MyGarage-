import { fileURLToPath } from 'node:url';
import base from '../app/vite.config';

/**
 * The web app's own tests, not a letter of them changed, on the iPhone's database: `fake-indexeddb/auto` they ask for is test/auto.ts.
 *   cd app && npx vitest run --config ../mobile/vitest.app.config.mts
 */
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const own = (base as (env: { mode: string; command: string }) => Record<string, unknown>)({ mode: 'test', command: 'serve' });

export default {
  ...own,
  root: at('../app'),
  server: { fs: { strict: false } },
  resolve: { alias: [{ find: /^fake-indexeddb\/auto$/, replacement: at('./test/auto.ts') }] },
  test: { environment: 'node', include: ['src/**/*.test.ts'], globalSetup: at('./test/dir.ts') },
};
