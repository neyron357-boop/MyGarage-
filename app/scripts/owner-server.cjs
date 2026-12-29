/*
 * The rules the garage's server takes from the app, bundled into server/src/gen — the server has no dependencies and no copy of them:
 * these files are made, not written; change the app's code and run `npm run owner:server` (a test says when one is behind).
 *   owner.mjs — the owner's money app (v1.109, src/owner/server.ts): the feed from the records, what to tell and in which words;
 *   place.mjs — the garage's place as «/» sends it (v1.120, src/domain/garagePlace.ts): the server answers «send location» with it.
 *   parts.mjs — a part's story told by its events (v1.133, src/domain/parts/server.ts): what may be done, what it makes, what is missing.
 */
const path = require('path');
const { build } = require('esbuild');

const app = path.join(__dirname, '..');
const gen = (file) => path.join(app, '..', 'server', 'src', 'gen', file);
const BUNDLES = {
  owner: { entry: 'src/owner/server.ts', out: gen('owner.mjs') },
  place: { entry: 'src/domain/garagePlace.ts', out: gen('place.mjs') },
  parts: { entry: 'src/domain/parts/server.ts', out: gen('parts.mjs') },
};

/** A bundle's text (what its file has to be). */
async function bundleOf(name) {
  const { entry } = BUNDLES[name];
  const r = await build({
    entryPoints: [path.join(app, entry)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'node22',
    charset: 'utf8',
    legalComments: 'none',
    absWorkingDir: app,
    banner: { js: `// Made by app/scripts/owner-server.cjs from app/${entry} (\`npm run owner:server\`). Not edited by hand.` },
  });
  return r.outputFiles[0].text.replace(/\r\n/g, '\n');
}

module.exports = { bundleOf, BUNDLES };
if (require.main === module) {
  const fs = require('fs');
  for (const [name, { out }] of Object.entries(BUNDLES))
    bundleOf(name).then((text) => {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, text);
      console.log(`${path.relative(process.cwd(), out)}: ${Math.round(text.length / 1024)} KB`);
    });
}
