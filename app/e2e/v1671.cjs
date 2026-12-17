const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.67.1 — the owner on the scans of v1.67: «сейчас скан просто делает фон белым и всё, нужно выравнивание по листу A4… края скана —
 * только края самого инвойса, а не фото… выровнялся по перспективе, из 3D превратился в 2D… чтобы они хранились как PDF в хорошем
 * качестве».
 * An expense with a photo of an A4 invoice seen at an angle (drawn through a camera's perspective, on a desk, with a ruled table) —
 * its scan is kept as a PDF of its own beside the photo: an A4 page, the sheet edge to edge at √2 (its corners — paper, not desk), a
 * sharp page from the camera's file; the tile and the view show it; «Края» — the corners by hand, the PDF made again (and
 * «Найти сами» back); «Поделиться» gives the PDF; a photo taken before (no scan) gets one from the sweep. Phone 390×844, then a PC.
 * Every name made up. Shots — test-results/v1671/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v1671.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1671');
fs.mkdirSync(OUT, { recursive: true });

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
async function seed(page) {
  return page.evaluate(async () => {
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
      return { x: 800 + (2080 * r[0]) / z, y: 600 + (2080 * r[1]) / z };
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
    const PW = 1600;
    const PH = 1200;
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
  });
}

/** The photo's kept scan (waits for it): its record, its PDF's text head, its page's size and corners. */
async function keptScan(page, photoId, want = () => true, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { scanPdfPages } = await import('/src/domain/scanPdf.ts');
      const recs = (await db.media.where('ownerId').equals(id).toArray()).filter((m) => m.slot === 'scan');
      if (!recs.length) return null;
      const rec = recs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      const blobs = await db.mediaBlobs.get(rec.id);
      const bytes = new Uint8Array(await blobs.blob.arrayBuffer());
      const head = new TextDecoder('latin1').decode(bytes.slice(0, 8));
      const text = new TextDecoder('latin1').decode(bytes);
      const pages = scanPdfPages(bytes);
      const pg = pages[0];
      const bmp = await createImageBitmap(new Blob([pg.jpeg], { type: 'image/jpeg' }));
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const g = c.getContext('2d');
      g.drawImage(bmp, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const at = (x, y) => {
        const j = (y * c.width + x) * 4;
        return Math.round((px[j] + px[j + 1] + px[j + 2]) / 3);
      };
      // Its print: the ruled table's top line runs level across the page (the perspective undone).
      const rowDark = (y) => {
        let n = 0;
        for (let x = Math.round(c.width * 0.1); x < c.width * 0.9; x++) if (at(x, y) < 110) n++;
        return n / (c.width * 0.8);
      };
      // The first row from the top that is a line across (the table's top).
      let bestRow = 0;
      let best = 0;
      for (let y = Math.round(c.height * 0.1); y < c.height * 0.3; y++) {
        const v = rowDark(y);
        if (v > 0.6) {
          best = v;
          bestRow = y;
          break;
        }
      }
      const pad = Math.round(c.width * 0.012);
      return {
        count: recs.length,
        kind: rec.kind,
        mime: rec.mime,
        name: rec.name,
        scan: rec.scan,
        head,
        a4: /\/MediaBox \[0 0 595\.28 841\.89\]/.test(text),
        fill: /q 595\.28 0 0 841\.89 0 0 cm/.test(text),
        thumb: !!blobs.thumb,
        card: !!blobs.card,
        w: pg.w,
        h: pg.h,
        corners: [at(pad, pad), at(c.width - pad, pad), at(pad, c.height - pad), at(c.width - pad, c.height - pad)],
        tableLine: Math.round(best * 100) / 100,
        tableAt: bestRow / c.height,
        size: bytes.length,
      };
    }, photoId);
    if (r && want(r)) return r;
    await page.waitForTimeout(700);
  }
  return null;
}

// Its seed is used by e2e/v168.cjs too: run only when called itself.
module.exports = { seed, launch };
if (require.main === module) (async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const phone of [true, false]) {
      const ctx = await browser.newContext(
        phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' },
      );
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
      const tag = phone ? 'phone' : 'pc';
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const sheet = () => page.locator('.mantine-Modal-content').last();
      await page.goto(BASE + '#/');
      await page.waitForTimeout(1500);
      const s = await seed(page);

      // Kept at once, from the camera's file: a PDF of its own beside the photo.
      const k = await keptScan(page, s.photoId);
      check(!!k, 'the photo of the invoice got its scan kept');
      if (k) {
        console.log('   ', JSON.stringify({ ...k, scan: { ...k.scan, quad: undefined } }));
        check(k.kind === 'pdf' && k.mime === 'application/pdf' && k.head.startsWith('%PDF-1.4'), `kept as a PDF (${k.mime}, «${k.head.trim()}»)`);
        check(/^Receipt \d{4}-\d{2}-\d{2} Al Test Auto Parts LLC\.pdf$/.test(k.name), `its name: ${k.name}`);
        check(k.a4 && k.fill, 'an A4 page, the sheet edge to edge (an A4 sheet)');
        check(Math.abs(k.w / k.h - 1 / Math.SQRT2) < 0.005, `its proportions √2 (${k.w}×${k.h})`);
        check(Math.max(k.w, k.h) >= 1900, `sharp: its long side ${Math.max(k.w, k.h)} px`);
        check(k.corners.every((v) => v > 200), `its corners are paper, not desk (${k.corners})`);
        check(k.tableLine > 0.6, `the table's top line runs level across the page (${k.tableLine} of it at ${k.tableAt.toFixed(3)})`);
        check(Math.abs(k.tableAt - 330 / 1754) < 0.03, `…where the invoice has it (${k.tableAt.toFixed(3)} of the page, the paper ${(330 / 1754).toFixed(3)})`);
        check(k.thumb && k.card, 'its tile and its page for the screen kept beside it');
        check(k.scan.v >= 2 && !k.scan.hand && k.scan.of === s.photoId && Math.abs(k.scan.ratio - 1 / Math.SQRT2) < 0.005, `its record: ${JSON.stringify({ v: k.scan.v, ratio: k.scan.ratio })}`);
      }

      // The money book: the expense's sheet — the tile is the photo, a paper (v1.91); the view — «Края».
      await page.goto(BASE + '#/money');
      await page.waitForTimeout(1500);
      const expRow = page.locator(phone ? '.screen[data-role="top"] .list-row' : 'tr:not(.dt-group), .list-row', { hasText: '2,941' }).first();
      await expRow.click();
      await sheet().waitFor({ timeout: 10000 });
      const tile = sheet().locator('.strip-tile[data-paper]').first();
      await tile.waitFor({ timeout: 20000 }).catch(() => undefined);
      check(await tile.isVisible(), 'expense sheet: the receipt found to be a paper (its photo shown — v1.91)');
      await page.waitForTimeout(500);
      await shot('1-tile');
      await tile.click();
      const corners = page.locator('.viewer [data-scan-corners]').first();
      await corners.waitFor({ timeout: 10000 });
      await page.waitForTimeout(1500);
      await shot('2-view');
      check(await corners.isVisible(), 'view: «Края»');
      await corners.click();
      const editor = page.locator('[data-paper-corners]');
      await editor.waitFor({ timeout: 10000 });
      await page.locator('.pc-photo').waitFor({ timeout: 10000 });
      await page.waitForTimeout(800);
      check((await page.locator('.pc-handle').count()) === 4, 'the editor: four corners on the photo');
      await shot('3-corners');
      // The top-left corner a little inward.
      const h0 = page.locator('.pc-handle[data-corner="0"]');
      const b0 = await h0.boundingBox();
      await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
      await page.mouse.down();
      await page.mouse.move(b0.x + b0.width / 2 + 25, b0.y + b0.height / 2 + 20, { steps: 6 });
      check(await page.locator('.pc-loupe').isVisible(), 'a loupe above the finger while a corner moves');
      await shot('4-corner-moving');
      await page.mouse.up();
      await page.locator('[data-corners-done]').click();
      // The editor stays until the scan is made (a banner would lie under the view), then goes.
      await editor.waitFor({ state: 'detached', timeout: 20000 }).catch(() => undefined);
      check(!(await editor.count()), '«Готово»: the editor goes once the scan is made');
      const hand = await keptScan(page, s.photoId, (r) => !!r.scan.hand);
      check(!!hand && hand.count === 1, `«Готово»: the scan made again from the corners set, kept (${hand && JSON.stringify({ count: hand.count, hand: hand.scan.hand })})`);
      await page.waitForTimeout(1200);
      await shot('5-corners-saved');
      // The way back: «Края» again — «Найти сами» (only for corners set by hand).
      await corners.click();
      await editor.waitFor({ timeout: 10000 });
      const again = page.locator('[data-corners-again]');
      check(await again.isVisible(), '«Найти сами» for corners set by hand');
      await again.click();
      await editor.waitFor({ state: 'detached', timeout: 20000 }).catch(() => undefined);
      const back = await keptScan(page, s.photoId, (r) => !r.scan.hand);
      check(!!back && back.count === 1, '«Найти сами»: found again, one scan');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);

      // «Поделиться» and «Печать» take the kept PDF.
      const share = await page.evaluate(async (id) => {
        const { paperShareFile, paperPdfPages } = await import('/src/services/paperScan.ts');
        const f = await paperShareFile(id, 'sure');
        const pages = await paperPdfPages(id, 'sure');
        return { ext: f?.ext, type: f?.blob.type, pages: pages.length, w: pages[0]?.w };
      }, s.photoId);
      check(share.ext === 'pdf' && share.type === 'application/pdf' && share.pages === 1, `share and print: the kept PDF (${JSON.stringify(share)})`);

      // A photo taken before (no scan): the sweep keeps one.
      const swept = await page.evaluate(async (expenseId) => {
        const { db } = await import('/src/db/db.ts');
        const { sweepScans } = await import('/src/services/paperScan.ts');
        const photo = (await db.media.where('ownerId').equals(expenseId).toArray()).find((x) => x.slot === 'receipt');
        const blob = (await db.mediaBlobs.get(photo.id)).blob;
        const id = `old-${Date.now()}`;
        const old = new Date(Date.now() - 3600_000).toISOString();
        await db.media.add({ ...photo, id, createdAt: old });
        await db.mediaBlobs.add({ id, blob, up: 1 });
        const made = await sweepScans(10, Date.now());
        const recs = (await db.media.where('ownerId').equals(id).toArray()).filter((m) => m.slot === 'scan');
        return { made, recs: recs.length, v: recs[0]?.scan?.v };
      }, s.expenseId);
      check(swept.made >= 1 && swept.recs === 1, `the sweep: a photo taken before got its scan (${JSON.stringify(swept)})`);
      await ctx.close();
    }
  } catch (e) {
    errors.push(`script: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
