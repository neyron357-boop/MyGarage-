const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * Opening a scan (v1.67.2, the owner: «при открытии файла скана приложение сильно зависает и тормозит, ускорь его»). A phone (390×844,
 * CPU ×SLOW): an expense with a photo of an A4 invoice the size a phone takes it (PHOTO=4032 — its long side); its scan kept (a PDF)
 * — then, after a reload (nothing in memory), its sheet in «Учёт», the tile tapped: the view up, the scan sharp. Then the same photo
 * with no kept scan (as one taken before v1.67.1 — made on this device). For each: the main thread's work from a Chrome trace (its
 * busiest task, all of it, tasks over 50 ms), the frames (the longest gap, those later than 50 ms), tap → the view's picture, tap →
 * the sharp page. PROFILE=1 — the functions by own time instead.
 *   BASE_URL=http://localhost:5173/ node e2e/scanopen.cjs        SLOW=4 PHOTO=4032 SETTLE=5000
 * Every name made up.
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const SLOW = Number(process.env.SLOW || 4);
const PHOTO = Number(process.env.PHOTO || 4032);
const SETTLE = Number(process.env.SETTLE || 5000);
const PROFILE = process.env.PROFILE === '1';
const TOP = Number(process.env.TOP || 25);

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** An A4 invoice on a desk, seen leaning back and turned (a camera's perspective), as a JPEG file. */
async function seed(page, PW, PH) {
  return page.evaluate(async ([PW, PH]) => {
    const { db } = await import('/src/db/db.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const { homography } = await import('/src/domain/paperScan.ts');
    // The flat sheet: A4, 1240 × 1754.
    const W = 1240;
    const H = 1754;
    const s = document.createElement('canvas');
    s.width = W;
    s.height = H;
    const g = s.getContext('2d');
    g.fillStyle = '#eee9dc';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#1d1d22';
    g.font = 'bold 64px Arial';
    g.fillText('AL TEST AUTO PARTS LLC', 90, 150);
    g.font = '40px Arial';
    g.fillText('TAX INVOICE   No. 71542', 90, 230);
    g.strokeStyle = '#26262b';
    g.lineWidth = 4;
    for (const y of [330, 410, 1300]) {
      g.beginPath();
      g.moveTo(60, y);
      g.lineTo(W - 60, y);
      g.stroke();
    }
    for (const x of [60, 700, 900, W - 60]) {
      g.beginPath();
      g.moveTo(x, 330);
      g.lineTo(x, 1300);
      g.stroke();
    }
    g.font = '36px Arial';
    for (let i = 0; i < 14; i++) {
      g.fillText(`SHOCK ABSORBER FRONT ${i + 1}`, 90, 480 + i * 56);
      g.fillText(`${(120 + i * 15).toFixed(2)}`, 930, 480 + i * 56);
    }
    g.font = 'bold 48px Arial';
    g.fillText('TOTAL AED 2,941.50', 640, 1420);
    g.strokeStyle = '#1f4fbf';
    g.lineWidth = 8;
    g.beginPath();
    g.arc(300, 1520, 110, 0, Math.PI * 2);
    g.stroke();
    const sheet = g.getImageData(0, 0, W, H).data;
    // Where its corners fall in a 1600 × 1200 photo: leaning back (the top narrower) and turned a little.
    // Through a camera: an A4 sheet (210 × 297 mm) leaning back, turned a little, the camera's focal length 1.3 × the photo's width.
    const cam = (p) => {
      const rot = ([x, y, z], ax, a) => {
        const c = Math.cos(a);
        const s = Math.sin(a);
        if (ax === 'x') return [x, y * c - z * s, y * s + z * c];
        if (ax === 'y') return [x * c + z * s, y, -x * s + z * c];
        return [x * c - y * s, x * s + y * c, z];
      };
      let r = rot([p[0] - 105, p[1] - 148.5, 0], 'z', 0.1);
      r = rot(r, 'x', 0.5);
      r = rot(r, 'y', 0.06);
      const z = r[2] + 680;
      return { x: PW / 2 + (PW * 1.3 * r[0]) / z, y: PH / 2 + (PW * 1.3 * r[1]) / z };
    };
    const q = [cam([0, 0]), cam([210, 0]), cam([210, 297]), cam([0, 297])];
    const m = homography(q, W, H);
    // Its inverse: photo → sheet.
    const A = [
      [m[0], m[1], m[2]],
      [m[3], m[4], m[5]],
      [m[6], m[7], 1],
    ];
    const det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
    const inv = [
      (A[1][1] * A[2][2] - A[1][2] * A[2][1]) / det,
      (A[0][2] * A[2][1] - A[0][1] * A[2][2]) / det,
      (A[0][1] * A[1][2] - A[0][2] * A[1][1]) / det,
      (A[1][2] * A[2][0] - A[1][0] * A[2][2]) / det,
      (A[0][0] * A[2][2] - A[0][2] * A[2][0]) / det,
      (A[0][2] * A[1][0] - A[0][0] * A[1][2]) / det,
      (A[1][0] * A[2][1] - A[1][1] * A[2][0]) / det,
      (A[0][1] * A[2][0] - A[0][0] * A[2][1]) / det,
      (A[0][0] * A[1][1] - A[0][1] * A[1][0]) / det,
    ];
        const c = document.createElement('canvas');
    c.width = PW;
    c.height = PH;
    const pg = c.getContext('2d');
    const img = pg.createImageData(PW, PH);
    const d = img.data;
    let seedN = 3;
    const rnd = () => ((seedN = (seedN * 16807) % 2147483647) / 2147483647 - 0.5) * 10;
    for (let y = 0; y < PH; y++)
      for (let x = 0; x < PW; x++) {
        const o = (y * PW + x) * 4;
        const z = inv[6] * x + inv[7] * y + inv[8];
        const u = (inv[0] * x + inv[1] * y + inv[2]) / z;
        const v = (inv[3] * x + inv[4] * y + inv[5]) / z;
        // The light falls off toward the right.
        const shade = 1 - 0.18 * (x / PW);
        let r;
        let gg;
        let b;
        if (u >= 0 && v >= 0 && u < W && v < H) {
          const j = (Math.floor(v) * W + Math.floor(u)) * 4;
          r = sheet[j];
          gg = sheet[j + 1];
          b = sheet[j + 2];
        } else {
          // A wooden desk: brown with darker grain.
          const grain = Math.sin(y * 0.09 + Math.sin(x * 0.01) * 3) * 12;
          r = 112 + grain;
          gg = 84 + grain;
          b = 60 + grain;
        }
        d[o] = r * shade + rnd();
        d[o + 1] = gg * shade + rnd();
        d[o + 2] = b * shade + rnd();
        d[o + 3] = 255;
      }
    pg.putImageData(img, 0, 0);
    const file = await new Promise((r) => c.toBlob((b) => r(new File([b], 'invoice.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.92));
    const parts = await db.expenseCategories.where('code').equals('parts').first();
    const exp = await addExpense({ date: new Date().toISOString().slice(0, 10), categoryId: parts.id, amountFils: 294150, vatFils: 14007, vendor: 'Al Test Auto Parts LLC', method: 'card', receipt: file });
    const expense = Array.isArray(exp) ? exp[0] : exp;
    const photo = (await db.media.where('ownerId').equals(expense.id).toArray()).find((x) => x.slot === 'receipt');
    return { expenseId: expense.id, photoId: photo.id };
  }, [PW, PH]);
}


function tally(profile) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = profile.timeDeltas;
  const name = (n) => `${n.callFrame.functionName || '(anon)'} ${path.basename(n.callFrame.url || '').replace(/\?.*$/, '')}:${n.callFrame.lineNumber + 1}`;
  for (let i = 0; i < profile.samples.length; i++) {
    const ms = (dt[i + 1] ?? dt[i] ?? 0) / 1000;
    const leaf = nodes.get(profile.samples[i]);
    if (leaf.callFrame.functionName === '(idle)' || leaf.callFrame.functionName === '(program)') continue;
    self.set(name(leaf), (self.get(name(leaf)) ?? 0) + ms);
  }
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([k, v]) => `${v.toFixed(1).padStart(8)}  ${k}`);
}

(async () => {
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'ru-RU', hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '#/');
  await page.waitForTimeout(1500);
  const s = await seed(page, PHOTO, Math.round((PHOTO * 3) / 4));
  // Its scan kept (from the camera's file).
  for (let i = 0; i < 120; i++) {
    const n = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.media.where('ownerId').equals(id).toArray()).filter((m) => m.slot === 'scan').length, s.photoId);
    if (n) break;
    await page.waitForTimeout(500);
  }
  const cdp = await ctx.newCDPSession(page);
  if (PROFILE) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  }
  const rows = [];
  const open = async (name) => {
    await page.reload();
    await page.waitForTimeout(2500);
    await page.goto(BASE + '#/money');
    await page.waitForTimeout(2000);
    await page.locator('.screen[data-role="top"] .list-row', { hasText: '2,941' }).first().click();
    const tile = page.locator('.mantine-Modal-content').last().locator('.strip-tile [data-scan="paper"], .strip-tile img').first();
    await tile.waitFor({ timeout: 30000 });
    await page.waitForTimeout(2500);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    await page.evaluate(() => {
      window.__frames = [];
      window.__marks = {};
      const t0 = performance.now();
      window.__t0 = t0;
      const tick = () => {
        window.__frames.push(performance.now());
        const im = document.querySelector('.viewer .viewer-img');
        if (im && im.complete && im.naturalWidth && window.__marks.shown === undefined) window.__marks.shown = performance.now() - t0;
        if (im && im.complete && Math.max(im.naturalWidth, im.naturalHeight) >= 1900 && window.__marks.sharp === undefined) window.__marks.sharp = performance.now() - t0;
        if (window.__frames.length < 2000) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    if (PROFILE) await cdp.send('Profiler.start');
    else await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
    await page.evaluate(() => (window.__t0 = performance.now()));
    await tile.click();
    await page.waitForTimeout(SETTLE);
    const mg = await page.evaluate(() => ({ frames: window.__frames.filter((t) => t >= window.__t0), marks: window.__marks }));
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    if (PROFILE) {
      const { profile } = await cdp.send('Profiler.stop');
      console.log(['', `=== ${name} (CPU ×${SLOW}) — own time, ms`, ...tally(profile)].join('\n'));
      return;
    }
    const events = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    const names = new Map();
    for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names.set(`${e.pid}:${e.tid}`, e.args.name);
    const mains = [...names.entries()].filter(([, n]) => n === 'CrRendererMain').map(([k]) => k);
    let best = { cpu: -1, tasks: [] };
    for (const k of mains) {
      const tasks = events.filter((e) => `${e.pid}:${e.tid}` === k && e.name === 'RunTask' && e.ph === 'X');
      const cpu = tasks.reduce((sum, e) => sum + (e.tdur || 0), 0);
      if (cpu > best.cpu) best = { cpu, tasks };
    }
    const workers = [...names.entries()].filter(([, n]) => /Worker/i.test(n)).map(([k]) => k);
    const wcpu = events.filter((e) => workers.includes(`${e.pid}:${e.tid}`) && e.name === 'RunTask' && e.ph === 'X').reduce((sum, e) => sum + (e.tdur || 0), 0);
    const big = [...best.tasks].sort((a, b) => (b.tdur || 0) - (a.tdur || 0))[0];
    const gaps = mg.frames.slice(1).map((t, i) => t - mg.frames[i]);
    rows.push({
      open: name,
      'busiest ms': +((big?.tdur || 0) / 1000).toFixed(1),
      'main cpu ms': Math.round(best.cpu / 1000),
      '>50ms': best.tasks.filter((e) => (e.tdur || 0) > 50000).length,
      'worker ms': Math.round(wcpu / 1000),
      'worst frame': Math.round(Math.max(0, ...gaps)),
      'late frames': gaps.filter((g) => g > 50).length,
      'tap→shown': mg.marks.shown === undefined ? '-' : Math.round(mg.marks.shown),
      'tap→sharp': mg.marks.sharp === undefined ? '-' : Math.round(mg.marks.sharp),
    });
  };
  await open('kept PDF');
  await open('kept PDF, again');
  // As a photo taken before v1.67.1: no kept scan, nothing made on this device yet.
  await page.evaluate(async (id) => {
    const { db } = await import('/src/db/db.ts');
    const recs = (await db.media.where('ownerId').equals(id).toArray()).filter((m) => m.slot === 'scan');
    for (const r of recs) {
      await db.media.delete(r.id);
      await db.mediaBlobs.delete(r.id);
    }
    await caches.delete('mygarage-scans');
    localStorage.setItem('mygarage.scan.not', '[]');
  }, s.photoId);
  await open('made here');
  if (!PROFILE) console.table(rows);
  if (errors.length) console.log('errors:', errors);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
