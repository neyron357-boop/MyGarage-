/* canvas.json the way the canvas's own page writes it: keys in order, two spaces. node index.cjs <canvas.json> */
const fs = require('fs');
const sort = (x) => Array.isArray(x) ? x.map(sort) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort(x[k])])) : x;
const write = (c) => { const { v, ...rest } = c; return JSON.stringify({ v, ...sort({ attachments: {}, ...rest }) }, null, 2); };
module.exports = { write };
if (require.main === module) { const f = process.argv[2]; const c = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, write(c)); console.log(f, fs.statSync(f).size); }
