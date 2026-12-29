/* The palettes of src/ui/theme.ts, read from the file. */
const src = require('fs').readFileSync(__dirname + '/../../src/ui/theme.ts', 'utf8');
const palette = {};
for (const m of src.matchAll(/^const (\w+): MantineColorsTuple = \[([^\]]*)\]/gm)) palette[m[1]] = [...m[2].matchAll(/#[0-9a-f]{6}/g)].map((x) => x[0]);
module.exports = { palette };
