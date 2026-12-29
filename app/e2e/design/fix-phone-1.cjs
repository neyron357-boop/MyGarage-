/* Repairs of the areas board, job, jobout: the area's own capture script, changed on the fly (theirs stays as it is).
   node fix-phone-1.cjs <board|job|jobout> <part>…   (ONLY=name,name)   — into RAW (default tmp-fix1/raw) */
const fs = require('fs');
const path = require('path');
const Module = require('module');
process.env.RAW ||= path.join(__dirname, 'tmp-fix1/raw');
const [area, ...parts] = process.argv.slice(2);
process.argv = [process.argv[0], process.argv[1], ...parts];
const file = path.join(__dirname, `cap-${area}.cjs`);
let src = fs.readFileSync(file, 'utf8');
const P = require('./fix-phone-1.parts.cjs');
for (const [a, b] of P.patch[area] || []) {
  if (src.split(a).length !== 2) throw new Error(`not once (${src.split(a).length - 1}): ${a.slice(0, 90)}`);
  src = src.replace(a, () => b);
}
if (area === 'board') src = src.replace('/** The AI of the garage, played', () => `Object.assign(parts, require('./fix-phone-1.parts.cjs').board({ day, open }));\n/** The AI of the garage, played`);
else src += `\nObject.assign(PARTS, require('./fix-phone-1.parts.cjs').${area}({ HEAD, MAIN${area === 'job' ? ', DRAFT, SOLD' : ', X'}, TABS }));\n`;
// the other boards were taken in the evening of 25/12/2026: the same hour here (only Date is moved, timers run as they are)
const n = (src.match(/await open\(b, 'phone'\)/g) || []).length;
if (!n) throw new Error('no open');
src = src.replace(/await open\(b, 'phone'\)/g, process.env.REAL_DARK ? "require('./fix-phone-1.parts.cjs').really(await open(require('./fix-phone-1.parts.cjs').evening(b), 'phone'))" : "await open(require('./fix-phone-1.parts.cjs').evening(b), 'phone')");
// a sheet of a whole number of pixels: its rows then stand on the pixel grid in the app and on the board alike
if (area !== 'board') src = src.replace(/await p\.snap\(name, \{ title/, () => "await require('./fix-phone-1.parts.cjs').whole(p, o.h);\n        await p.snap(name, { title");
const m = new Module(file, module);
m.filename = file;
m.paths = Module._nodeModulePaths(__dirname);
m._compile(src, file);
