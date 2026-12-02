const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * The job card's 3D car of every body (v1.31, domain/carBody.ts; v1.38 — in its colour, with its plate): each drawn from its sides by `carPictures` — the
 * pictures the job card's PDF gets — with a few points on it, into test-results/carbodies/ to look at.
 *   node e2e/carbodies.cjs [base] [shapes…]   (a running dev server: npm run dev)
 */
const BASE = process.argv[2] || 'http://localhost:5173/';
const ONLY = process.argv.slice(3);
const OUT = path.join(__dirname, '..', 'test-results', 'carbodies');
// v1.38: each body in a colour of its own, with a plate of another emirate (PAINT=black — all in one colour).
const P = process.env.PAINT;
const LOOKS = {
  sedan: { paint: P ?? 'pearl', plate: { emirate: 'DXB', code: 'J', number: '48213' } },
  hatch: { paint: P ?? 'red', plate: { emirate: 'SHJ', code: '3', number: '55120' } },
  suv: { paint: P ?? 'black', plate: { emirate: 'AUH', code: '16', number: '77451' } },
  mpv: { paint: P ?? 'silver', plate: { emirate: 'AJM', code: 'B', number: '20934' } },
  pickup: { paint: P ?? 'white', plate: { emirate: 'RAK', code: 'C', number: '61208' } },
  van: { paint: P ?? 'white', plate: { emirate: 'DXB', code: 'Q', number: '90311' } },
  bus: { paint: P ?? 'beige', plate: { emirate: 'UAQ', code: 'A', number: '1234' } },
  truck: { paint: P ?? 'blue', plate: { emirate: 'FUJ', code: 'D', number: '76543' } },
};

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? { args: ['--enable-unsafe-swiftshader'] } : { channel, args: ['--enable-unsafe-swiftshader'] });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
  page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto(BASE);
  const shapes = ONLY.length ? ONLY : ['sedan', 'hatch', 'suv', 'mpv', 'pickup', 'van', 'bus', 'truck'];
  for (const shape of shapes) {
    const look = LOOKS[shape];
    const shots = await page.evaluate(async ({ shape, look }) => {
      const scene = await import('/src/ui/car3d/scene.ts');
      const body = await import('/src/domain/carBody.ts');
      const { toDrawing } = await import('/src/domain/damage3d.ts');
      const spec = body.BODIES[shape];
      const d = body.dimsOf(shape);
      // A few points: the bonnet, the front left door, the rear bumper, the right mirror's side.
      const mk = (id, view, p, type) => ({ id, inspectionId: 'x', view, ...toDrawing(view, p, d), type, at: id });
      const marks = [
        mk('1', 'top', { x: 0.2, y: 2, z: spec.length / 2 - 0.5 }, 'dent'),
        mk('2', 'left', { x: 2, y: spec.height * 0.45, z: spec.sides.l[1].to + 0.3 }, 'scratch'),
        mk('3', 'rear', { x: -0.3, y: spec.bumpers.rear.y - 0.12, z: -9 }, 'crack'),
      ];
      const parts = marks.map((m) => body.partOfMark(shape, m));
      const pics = await scene.carPictures(shape, marks, ['front3', 'rear3', 'left', 'right', 'front', 'rear', 'top'], look);
      return { pics: Object.fromEntries(Object.entries(pics).map(([k, v]) => [k, v.url])), parts };
    }, { shape, look });
    console.log(shape, shots.parts.join(' | '));
    for (const [view, url] of Object.entries(shots.pics)) fs.writeFileSync(path.join(OUT, `${shape}-${view}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
