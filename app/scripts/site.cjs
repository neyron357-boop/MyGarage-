/*
 * The customers' pages of their cars — their own site (v1.46.1, the owner: «ссылка слишком длинная… если клиент удалит
 * последние строки ссылки, он может перейти на само приложение мастерской»): the root of https://neyron357-boop.github.io/,
 * its repository (neyron357-boop/neyron357-boop.github.io) holding only the page — the app is not there, a link is
 * `https://neyron357-boop.github.io/#<garage's code><link's id>`.
 *
 *   npm run site            — built into dist-site/ (index.html, its scripts and styles, the icon)
 *   npm run site:publish    — built and pushed to that repository (GitHub Pages publishes its main branch by itself)
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const app = path.join(__dirname, '..');
const out = path.join(app, 'dist-site');
const REPO = 'https://github.com/neyron357-boop/neyron357-boop.github.io.git';
const run = (cmd, args, cwd = app) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });

fs.rmSync(out, { recursive: true, force: true });
run('npx', ['vite', 'build', '--mode', 'site']);
fs.renameSync(path.join(out, 'car.html'), path.join(out, 'index.html'));
// Any other address on the site (a link cut short, a typo) — the same page: it says the link is not complete.
fs.writeFileSync(path.join(out, '404.html'), fs.readFileSync(path.join(out, 'index.html'), 'utf8').replace(/\.\/(assets|icon)/g, '/$1'));
fs.copyFileSync(path.join(app, 'public', 'icon.svg'), path.join(out, 'icon.svg'));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(out, 'README.md'), '# Car pages\n\nThe customers’ pages of their cars, made by MyGarage (`app/src/client`, `npm run site:publish`). Nothing to edit here.\n');
console.log(`site built: ${out}`);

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
  git('-c', 'user.name=MyGarage', '-c', 'user.email=mygarage@users.noreply.github.com', 'commit', '-q', '-m', `Car pages${commit ? ` (MyGarage ${commit})` : ''}`);
  // The site is only what is built now: its history is not kept.
  git('push', '-f', REPO, 'main');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('published: https://neyron357-boop.github.io/');
}
