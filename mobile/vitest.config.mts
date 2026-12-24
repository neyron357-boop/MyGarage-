import { fileURLToPath } from 'node:url';

/**
 * The native app's own tests. Until its Expo project is here (portion 2) the packages are those of the web app:
 *   cd app && npx vitest run --config ../mobile/vitest.config.mts
 */
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const pack = (name: string) => ({ find: new RegExp(`^${name}$`), replacement: at(`../app/node_modules/${name}`) });

export default {
  root: at('.'),
  resolve: { alias: [pack('dexie'), pack('fake-indexeddb')] },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
};
