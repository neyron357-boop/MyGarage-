/*
 * Launch screens for the installed iPhone app: iOS shows a plain white page while a web app starts unless it finds a picture for the
 * exact screen size. Each is the canvas colour with the product's sign (docs/production/brand: sign-light on white, sign-dark on
 * black), one per iPhone size, light and dark. Run from app/: node scripts/splash.cjs
 * Output: public/splash/*.png, plus the <link> lines for index.html (scripts/splash-links.html).
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const out = path.join(__dirname, '..', 'public', 'splash');
const brand = path.join(__dirname, '..', '..', 'docs', 'production', 'brand');
// CSS width x height at the device pixel ratio (portrait).
const SIZES = [
  [440, 956, 3], // iPhone 16 Pro Max
  [402, 874, 3], // iPhone 16 Pro
  [430, 932, 3], // iPhone 16 Plus, 15 Plus, 15 Pro Max, 14 Pro Max
  [393, 852, 3], // iPhone 16, 15, 15 Pro, 14 Pro
  [428, 926, 3], // iPhone 14 Plus, 13 Pro Max, 12 Pro Max
  [390, 844, 3], // iPhone 14, 13, 13 Pro, 12, 12 Pro
  [375, 812, 3], // iPhone 13 mini, 12 mini, 11 Pro, XS, X
  [414, 896, 3], // iPhone 11 Pro Max, XS Max
  [414, 896, 2], // iPhone 11, XR
  [414, 736, 3], // iPhone 8 Plus
  [375, 667, 2], // iPhone 8, SE (2nd, 3rd)
];
const SCHEMES = { light: '#ffffff', dark: '#000000' };
/** The sign's width, pt; its middle a little above the screen's — where a native launch screen puts its mark. */
const WIDE = 120;
const AT = 0.44;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch().catch(() => chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }));
  const links = [];
  for (const [w, h, r] of SIZES) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: r });
    for (const [name, ground] of Object.entries(SCHEMES)) {
      const sign = fs.readFileSync(path.join(brand, `sign-${name}.svg`)).toString('base64');
      await page.setContent(
        `<body style="margin:0;background:${ground}"><img src="data:image/svg+xml;base64,${sign}" style="position:absolute;left:50%;top:${AT * 100}%;width:${WIDE}px;transform:translate(-50%,-50%)"></body>`,
        { waitUntil: 'load' },
      );
      const file = `splash-${w}x${h}@${r}x-${name}.png`;
      await page.screenshot({ path: path.join(out, file) });
      const media = `screen and (device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait) and (prefers-color-scheme: ${name})`;
      links.push(`    <link rel="apple-touch-startup-image" media="${media}" href="./splash/${file}" />`);
    }
    await page.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(__dirname, 'splash-links.html'), `${links.join('\n')}\n`);
  console.log(`${links.length} launch screens: ${out}`);
})();
