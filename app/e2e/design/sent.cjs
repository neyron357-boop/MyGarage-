/* node sent.cjs <set> list|mark|live <saved list_files answer> — which files of the packed canvas differ from what was sent last (sent/<set>.json: sha256, as list_files gives them — a file whose hash on the canvas is another one was edited there by the owner: `live` names them. The canvas's own editor tidies what it opens — a doubled attribute dropped, `w` on the notes, the design system's link —
   so read such a file and compare past that before calling it an edit) */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const [, , set, cmd, answer] = process.argv; const root = path.join(__dirname, 'o', set);
const now = {}; (function w(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? w(p) : (now[path.relative(root, p).replace(/\\/g, '/')] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')); } })(root);
fs.mkdirSync('sent', { recursive: true }); const F = `sent/${set}.json`; const was = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F)) : {};
if (cmd === 'mark') { fs.writeFileSync(F, JSON.stringify(now)); console.log('marked', Object.keys(now).length); }
else if (cmd === 'live') {
  const t = fs.readFileSync(answer, 'utf8'); const o = JSON.parse(t.slice(t.indexOf('{"'), t.lastIndexOf('}') + 1));
  const live = Object.fromEntries(o.files.filter((x) => !x.of_type).map((x) => [x.path, x.sha256]));
  console.log(set, o.version, '\nedited there:', Object.keys(was).filter((k) => live[k] && live[k] !== was[k]).join(' ') || '—', '\nonly there:', Object.keys(live).filter((k) => !was[k]).join(' ') || '—', '\nmissing there:', Object.keys(was).filter((k) => !live[k]).join(' ') || '—');
}
else { const ch = Object.keys(now).filter((k) => was[k] !== now[k]); const gone = Object.keys(was).filter((k) => !now[k]); console.log('changed', ch.length, 'gone', gone.length); console.log(ch.join('\n')); if (gone.length) console.log('GONE\n' + gone.join('\n')); }
