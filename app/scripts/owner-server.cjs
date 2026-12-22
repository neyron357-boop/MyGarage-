/*
 * The owner's money app on the server (v1.109): the rules it is made by (src/owner/server.ts — the feed from the records, what to tell
 * and in which words) bundled into server/src/gen/owner.mjs. The server has no dependencies and no copy of the money's rules: this
 * file is made, not written — change src/owner or src/domain and run `npm run owner:server` (a test says when it is behind).
 */
const path = require('path');
const { build } = require('esbuild');

const app = path.join(__dirname, '..');
const OUT = path.join(app, '..', 'server', 'src', 'gen', 'owner.mjs');

/** The bundle's text (what the file has to be). */
async function ownerBundle() {
  const r = await build({
    entryPoints: [path.join(app, 'src', 'owner', 'server.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'node22',
    charset: 'utf8',
    legalComments: 'none',
    absWorkingDir: app,
    banner: { js: '// Made by app/scripts/owner-server.cjs from app/src/owner/server.ts (`npm run owner:server`). Not edited by hand.' },
  });
  return r.outputFiles[0].text.replace(/\r\n/g, '\n');
}

module.exports = { ownerBundle, OUT };
if (require.main === module) {
  const fs = require('fs');
  ownerBundle().then((text) => {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, text);
    console.log(`${path.relative(process.cwd(), OUT)}: ${Math.round(text.length / 1024)} KB`);
  });
}
