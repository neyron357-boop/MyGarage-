/*
 * The customers' pages of their cars — their own site (v1.46.1, the owner: «ссылка слишком длинная… если клиент удалит
 * последние строки ссылки, он может перейти на само приложение мастерской»): a folder of pages
 * for any address (product.json `pages.car`) holding only the page — the app is not there, a link is `<address>#<garage's code><link's id>`.
 *
 * And /owner/ — the owner's money app (v1.109, src/owner/app): a small app of its own, on the same site.
 * And /mechanic/ — the mechanic's page of the parts he confirms (v1.133, src/mechanic): one light page, no worker.
 *
 *   npm run site            — built into dist-site/ (index.html, its scripts and styles, the icon; owner/, mechanic/)
 *   npm run site:publish    — built and pushed to the repository SITE_REPO names (none is written here: nobody's live site is the default)
 *   node scripts/site.cjs --owner — only the owner's app, for its checks (e2e/owner.cjs)
 *   node scripts/site.cjs --mechanic — only the mechanic's page (e2e/mechanic.cjs)
 */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { product, fillJson } = require('./product.cjs');

const app = path.join(__dirname, '..');
const out = path.join(app, 'dist-site');
const REPO = process.env.SITE_REPO || '';
if (process.argv.includes('--publish') && !REPO) throw new Error('SITE_REPO: where to publish is not said');
const run = (cmd, args, cwd = app) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });

const only = process.argv.includes('--owner') ? 'owner' : process.argv.includes('--mechanic') ? 'mechanic' : '';
if (!only) {
  fs.rmSync(out, { recursive: true, force: true });
  run('npx', ['vite', 'build', '--mode', 'site']);
  fs.renameSync(path.join(out, 'car.html'), path.join(out, 'index.html'));
  // Any other address on the site (a link cut short, a typo) — the same page: it says the link is not complete.
  fs.writeFileSync(path.join(out, '404.html'), fs.readFileSync(path.join(out, 'index.html'), 'utf8').replace(/\.\/(assets|icon)/g, '/$1'));
  fs.copyFileSync(path.join(app, 'public', 'icon.svg'), path.join(out, 'icon.svg'));
}

// v1.133: the mechanic's page. (The whole site is pushed as it is built here: a page not built is a page taken off.)
if (only !== 'owner') {
  run('npx', ['vite', 'build', '--mode', 'mechanic']);
  const mech = path.join(out, 'mechanic');
  fs.renameSync(path.join(mech, 'mechanic.html'), path.join(mech, 'index.html'));
  fs.copyFileSync(path.join(app, 'public', 'icon.svg'), path.join(mech, 'icon.svg'));
}
if (only === 'mechanic') {
  console.log(`site built: ${path.join(out, 'mechanic')}`);
  return;
}

// v1.109: the owner's money app — /owner/ of the site: its page, its icons and manifests, its worker (what it keeps on the phone and its
// version, which is what the files are — the same files, the same version, and no phone takes them again).
run('npx', ['vite', 'build', '--mode', 'owner']);
const own = path.join(out, 'owner');
const page = path.join(own, 'index.html');
fs.writeFileSync(page, fs.readFileSync(path.join(own, 'owner.html'), 'utf8').replace(/\.\/owner\//g, './'));
fs.rmSync(path.join(own, 'owner.html'));
for (const f of fs.readdirSync(path.join(app, 'owner'))) {
  if (f === 'sw.js') continue;
  if (f.endsWith('.webmanifest')) fs.writeFileSync(path.join(own, f), fillJson(fs.readFileSync(path.join(app, 'owner', f), 'utf8')));
  else fs.copyFileSync(path.join(app, 'owner', f), path.join(own, f));
}
// (v1.112: what an invoice's PDF is drawn with — five megabytes — is brought by the first invoice opened, and kept from then on)
const assets = fs.readdirSync(path.join(own, 'assets')).map((f) => `assets/${f}`);
const later = assets.filter((f) => /\/(paper|pdf\.worker)[.-]|\.ttf$/.test(f));
const kept = ['./', ...assets.filter((f) => !later.includes(f)), 'icon.svg', 'icon-180.png', 'icon-192.png', 'badge.png'];
const ver = crypto.createHash('sha256');
const worker = fillJson(fs.readFileSync(path.join(app, 'owner', 'sw.js'), 'utf8'));
for (const f of kept) ver.update(fs.readFileSync(f === './' ? page : path.join(own, f)));
fs.writeFileSync(path.join(own, 'sw.js'), worker.replace('__VER__', ver.update(worker + later.join()).digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(kept)).replace('__LATER__', JSON.stringify(later)));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(out, 'README.md'), '# Pages\n\nThe customers’ pages of their cars (`app/src/client`) the owner’s money app (`app/src/owner`) and the mechanics’ page of the parts (`app/src/mechanic`), made by ' + product.name + ' (`npm run site:publish`). Nothing to edit here.\n');
console.log(`site built: ${out}`);
if (only) return;

if (process.argv.includes('--publish')) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-site-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'inherit' });
  git('init', '-q', '-b', 'main');
  fs.cpSync(out, dir, { recursive: true });
  git('add', '-A');
  const commit = (() => {
    try {
      return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: app }).toString().trim();
    } catch {
      return '';
    }
  })();
  git('-c', `user.name=${product.name}`, '-c', 'user.email=site@localhost', 'commit', '-q', '-m', `Car pages${commit ? ` (${product.name} ${commit})` : ''}`);
  // The site is only what is built now: its history is not kept.
  git('push', '-f', REPO, 'main');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('published');
}
