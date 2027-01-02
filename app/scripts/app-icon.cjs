/*
 * The app's icons: the brand's own files (docs/production/brand — the owner's logo, never drawn or changed here) under the names the
 * manifest and index.html ask for. Run from app/: node scripts/app-icon.cjs — then node scripts/splash.cjs for the launch screens.
 */
const fs = require('fs');
const path = require('path');
const brand = path.join(__dirname, '..', '..', 'docs', 'production', 'brand');
const out = path.join(__dirname, '..', 'public');
const FILES = { 'icon.svg': 'icon.svg', 'icon-192.png': 'icon-192.png', 'icon-512.png': 'icon-512.png', 'icon-maskable-512.png': 'icon-maskable-512.png', 'icon-180.png': 'apple-touch-icon.png' };
module.exports = { FILES, brand };
if (require.main === module) {
  for (const [from, to] of Object.entries(FILES)) fs.copyFileSync(path.join(brand, from), path.join(out, to));
  console.log('ok');
}
