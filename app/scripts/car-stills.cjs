const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * The stills of the bodies for the job's «Машина» tab (v1.148): each body of domain/carBody.ts drawn once by the job card's own 3D car
 * (ui/car3d/scene.ts `carLayers`) — painted white over painted black, one under the other in one picture — into public/bodies/, and how a
 * point of the car lands on it into src/domain/carStills.gen.ts. Run again after the 3D car changes (the pictures are then the car as it is).
 *   npm run dev, then: node scripts/car-stills.cjs [base]
 */
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const ROOT = path.join(__dirname, '..');
const WIDTH = 660;

(async () => {
  const args = ['--enable-unsafe-swiftshader'];
  const browser = await chromium.launch({ args }).catch(() => chromium.launch({ args, executablePath: '/opt/pw-browsers/chromium' }));
  const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto(BASE);
  const out = await page.evaluate(async (width) => {
    const scene = await import('/src/ui/car3d/scene.ts');
    const { BODY_SHAPES } = await import('/src/domain/carBody.ts');
    const all = {};
    for (const shape of BODY_SHAPES) {
      const l = await scene.carLayers(shape, width);
      const c = document.createElement('canvas');
      c.width = l.w;
      c.height = l.h * 2;
      const g = c.getContext('2d');
      g.drawImage(l.light, 0, 0);
      g.drawImage(l.dark, 0, l.h);
      all[shape] = { w: l.w, h: l.h, m: l.m, eye: l.eye, url: c.toDataURL('image/webp', 0.76) };
    }
    return all;
  }, WIDTH);
  await browser.close();
  const dir = path.join(ROOT, 'public', 'bodies');
  fs.mkdirSync(dir, { recursive: true });
  const n = (v) => Number(v.toPrecision(6));
  let ts = "import type { BodyShape } from './carBody';\nimport type { Still } from './carStill';\n\n/* Made by scripts/car-stills.cjs from the 3D car — not by hand. */\nexport const STILLS: Record<BodyShape, Still> = {\n";
  for (const [shape, s] of Object.entries(out)) {
    const file = Buffer.from(s.url.split(',')[1], 'base64');
    fs.writeFileSync(path.join(dir, `${shape}.webp`), file);
    ts += `  ${shape}: { w: ${s.w}, h: ${s.h}, m: [${s.m.map(n).join(', ')}], eye: [${s.eye.map(n).join(', ')}] },\n`;
    console.log(shape, `${s.w}×${s.h}`, `${Math.round(file.length / 1024)} KB`);
  }
  fs.writeFileSync(path.join(ROOT, 'src', 'domain', 'carStills.gen.ts'), `${ts}};\n`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
