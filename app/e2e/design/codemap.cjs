/* areas + raw → «экран → файл кода»: CODE.md for each canvas (sets) and one map for the repo */
const fs = require('fs');
const area = (a) => JSON.parse(fs.readFileSync(`areas/${a}.json`, 'utf8'));
function table(areas, main) { let s = ''; for (const a of areas) { const j = area(a); s += `\n## ${j.page}\n`; for (const r of j.rows) { s += `\n**${r.title}**\n\n`; for (const b of r.boards) { const d = j.docs?.[b]; const raw = d || (fs.existsSync(`raw/${b}.json`) ? JSON.parse(fs.readFileSync(`raw/${b}.json`, 'utf8')) : null); if (!raw) continue; s += `- \`${b === main ? 'Main' : b}\` ${raw.title} — ${String(raw.code || '').split(', ').map((x) => `\`${x.replace(/^src\//, '')}\``).join(', ')}\n`; } } } return s; }
module.exports = { table };
if (require.main === module) { const { SETS } = require('./sets.cjs'); let s = '# Экран на холсте → файл кода\n\nСобрано `app/e2e/design/codemap.cjs`. Пути — от `app/src/`. Имя в кавычках — имя доски на холсте (`<имя>.dc.html`).\n'; for (const [k, v] of Object.entries(SETS)) s += `\n# ${v.title}\n` + table(v.areas, v.main); fs.writeFileSync(__dirname + '/../../../docs/design/claude-design-map.md', s); console.log(s.length, s.split('\n').length); }
