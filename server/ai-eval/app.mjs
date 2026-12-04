import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

/*
 * The app's own rules of what it takes from the AI (v1.48, the AI audit У2) — app/src/domain, bundled for this check by the
 * app's esbuild: the AI is judged by what would land in the garage's data, not by its raw words (a VIN's model under another
 * maker, a photo's guess not sure enough, a name changed beyond its typos — the app does not take them).
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, '..', '..', 'app');

export async function appRules() {
  const domain = path.join(app, 'src', 'domain');
  if (!fs.existsSync(path.join(app, 'node_modules', 'esbuild'))) return undefined;
  const esbuild = createRequire(path.join(app, 'package.json'))('esbuild');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-ai-rules-'));
  const entry = path.join(dir, 'entry.ts');
  const p = (f) => JSON.stringify(path.join(domain, f).replace(/\\/g, '/'));
  fs.writeFileSync(
    entry,
    [
      `export { vinFill, nameFix, onlyTypos, editDistance, sameModel } from ${p('ai.ts')};`,
      `export { photoCar, photoFill } from ${p('carPhoto.ts')};`,
      `export { receiptExpense } from ${p('receipt.ts')};`,
      `export { canonicalMake } from ${p('carCatalog.ts')};`,
    ].join('\n'),
  );
  const out = path.join(dir, 'rules.mjs');
  esbuild.buildSync({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
  const rules = await import(pathToFileURL(out).href);
  fs.rmSync(dir, { recursive: true, force: true });
  return rules;
}
