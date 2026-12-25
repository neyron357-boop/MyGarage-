/* Pairs without a token over every capture. node left.cjs [min] */
const fs = require('fs');
const { page, RAW } = require('./build.cjs');
const stats = new Map();
let n = 0;
for (const f of fs.readdirSync(RAW).filter((x) => x.endsWith('.json'))) { stats.now = f.slice(0, -5); page(JSON.parse(fs.readFileSync(RAW + '/' + f)), { mode: 'tokens', assetUrl: () => '', stats }); n++; }
const min = +(process.argv[2] || 1);
const all = [...stats].sort((a, b) => b[1].n - a[1].n);
for (const [k, s] of all) if (s.n >= min) console.log(String(s.n).padStart(5), String(s.in.size).padStart(3) + ' экр', k, Object.entries(s.ctx).map((x) => x.join(':')).join(','), Object.keys(s.where).join('+'), [...s.in].slice(0, 2).join(' '));
console.log(n, 'boards; without a name:', all.length, 'pairs,', all.reduce((x, y) => x + y[1].n, 0), 'places');
