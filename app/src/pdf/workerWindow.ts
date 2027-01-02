/*
 * Vite's dev server puts React's refresh into every screen file, and it asks the page for these: a worker has none (the build has no such
 * part). First of the worker's imports.
 */
if (import.meta.env.DEV) Object.assign(self, { window: self, $RefreshReg$: () => undefined, $RefreshSig$: () => (type: unknown) => type });
export {};
