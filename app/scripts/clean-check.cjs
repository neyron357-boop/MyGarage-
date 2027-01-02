/*
 * The build holds nothing of the garage the app was first made for (scripts/clean-marks.cjs): `npm run clean:check [folder]` after
 * `npm run build`. Says only the file and the hash found.
 */
const fs = require('node:fs');
const path = require('node:path');
const { marksIn } = require('./clean-marks.cjs');

const DIST = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist'));
if (!fs.existsSync(DIST)) {
  console.error(`no build in ${DIST}: npm run build`);
  process.exit(2);
}
const walk = (at) => (fs.statSync(at).isDirectory() ? fs.readdirSync(at).flatMap((f) => walk(path.join(at, f))) : [at]);
const files = walk(DIST).filter((f) => /\.(m?js|css|html|json|svg|webmanifest|txt|map)$/.test(f));
let bad = 0;
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  // (other people's licences and code may have a person of such a name: the names — in the app's own pieces' strings only)
  const own = /licen[sc]e/i.test(path.basename(f)) ? [] : marksIn(text, { code: true });
  for (const h of [...marksIn(text), ...own]) {
    bad++;
    console.error(`${path.relative(DIST, f)}: ${h}`);
  }
}
console.log(`${files.length} files, ${bad} marks`);
process.exit(bad ? 1 : 0);
