/*
 * `async` functions of ours as generators over the global `Promise`. Dexie knows which transaction a line belongs to after an `await` by
 * counting the microtasks of the engine's own await (V8, Safari); Hermes spends another number of them, and the rest of a transaction ran
 * outside of it — written for good before the rollback, «Transaction committed too early» (seen in the simulator, src/check/dbCheck.ts).
 * Written so, each await goes through the global `Promise`, which inside a transaction is Dexie's own: nothing to count.
 */
module.exports = (api) => {
  api.cache(true);
  return {
    presets: [require.resolve('babel-preset-expo', { paths: [require.resolve('expo/package.json')] })],
    plugins: ['@babel/plugin-transform-async-to-generator'],
  };
};
