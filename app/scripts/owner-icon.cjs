/* The owner's app icon in its sizes, from owner/icon.svg: node scripts/owner-icon.cjs */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const dir = path.join(__dirname, '..', 'owner');
const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
(async () => {
  const b = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const shot = async (name, size, html, bare) => {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${html}`);
    await p.screenshot({ path: path.join(dir, name), omitBackground: !!bare });
    await p.close();
  };
  await shot('icon-180.png', 180, svg);
  await shot('icon-192.png', 192, svg.replace('<rect width="512" height="512"', '<rect width="512" height="512" rx="112"'), true);
  await shot('icon-512.png', 512, svg.replace('<rect width="512" height="512"', '<rect width="512" height="512" rx="112"'), true);
  // Android cuts its own shape out of it: the lines a little smaller.
  await shot('icon-mask.png', 512, svg.replace('<g fill="#fff">', '<g fill="#fff" transform="translate(51 51) scale(.8)">'));
  // Its small sign in Android's status bar: the lines alone.
  await shot('badge.png', 96, svg.replace(/<rect width="512" height="512"[^>]*>/, '').replace('<g fill="#fff">', '<g fill="#fff" transform="translate(-77 -77) scale(1.3)">'), true);
  await b.close();
})();
