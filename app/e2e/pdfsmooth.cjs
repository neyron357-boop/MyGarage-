const { chromium } = require('playwright');

/*
 * v1.132 (note №157: «Просмотр пдф файла не плавный. Тормозит, ничего не двигается»): how the PDF viewer moves under a finger WHILE its
 * pages are still being drawn — a paper of photos, the CPU slowed. Made-up photos (noise). Says: the longest wait of a finger for the
 * page to move, the frames longer than 50 ms, the pinch's frames, when the pages were drawn.
 *
 * Usage: BASE_URL=http://localhost:5181/ CPU=6 node e2e/pdfsmooth.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const CPU = Number(process.env.CPU || 6);

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome' });
  const made = await browser.newPage();
  await made.setContent('<style>@page{size:A4;margin:12mm}img{width:100%;display:block;break-after:page}</style>');
  await made.evaluate(async () => {
    for (let k = 0; k < 5; k++) {
      const c = new OffscreenCanvas(2400, 3200);
      const g = c.getContext('2d');
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = `hsl(${(i * 47 + k * 60) % 360} 60% ${30 + (i % 50)}%)`;
        g.fillRect((i * 733) % 2400, (i * 977) % 3200, 90, 60);
      }
      const img = new Image();
      img.src = URL.createObjectURL(await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 }));
      await img.decode();
      document.body.append(img);
    }
  });
  const pdf = (await made.pdf({ preferCSSPageSize: true, printBackground: true })).toString('base64');
  await made.close();

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  const bad = [];
  page.on('pageerror', (e) => bad.push(e.message));
  await page.goto(BASE + '#/');
  await page.waitForTimeout(2500);
  const cdp = await ctx.newCDPSession(page);
  // pdf.js already loaded, as after the first paper of the day: the viewer is measured, not the network
  await page.evaluate(async (b64) => {
    window.__pdf = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'application/pdf' });
    await (await import('/src/services/pdfText.ts')).loadPdfjs();
    window.__show = (await import('/src/services/documents.ts')).viewPdf;
  }, pdf);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await page.evaluate(() => {
    window.__f = [];
    window.__moves = [];
    let last = performance.now();
    const tick = (n) => {
      window.__f.push([n, n - last]);
      last = n;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__t0 = performance.now();
    window.__show({ blob: window.__pdf, filename: 'photos.pdf' }, 'Photos');
  });
  await page.locator('.pdfv-page').first().waitFor();
  await page.evaluate(() => {
    const el = document.querySelector('.pdfv-scroll');
    el.addEventListener('scroll', () => window.__moves.push(performance.now()), { passive: true });
    window.__open = performance.now();
  });
  // Nothing on the way of a finger may hold the browser's scrolling: every listener of its start and move is passive.
  for (const what of ["document.querySelector('.pdfv-scroll')", "document.querySelector('.pdfv')", 'document.body', 'document.documentElement', 'document', 'window']) {
    const { result } = await cdp.send('Runtime.evaluate', { expression: what });
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
    for (const l of listeners) if (/^touch(start|move)$/.test(l.type) && !l.passive) bad.push(`${what}: ${l.type} may hold the scrolling`);
  }
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  // Six short drags up, one after another, while the pages are drawn: each move's answer waited for (a blocked page holds it back).
  const waits = [];
  for (let d = 0; d < 6; d++) {
    await touch('touchStart', [[195, 700]]);
    for (let k = 1; k <= 12; k++) {
      const t = Date.now();
      await touch('touchMove', [[195, 700 - k * 22]]);
      waits.push(Date.now() - t);
      await page.waitForTimeout(12);
    }
    await touch('touchEnd', []);
  }
  const scroll = await page.evaluate(() => ({ top: document.querySelector('.pdfv-scroll').scrollTop, frames: window.__f.filter(([t]) => t > window.__open).map(([, d]) => Math.round(d)), drawn: document.querySelectorAll('.pdfv-page[data-drawn]').length }));
  await page.waitForFunction(() => {
    const v = document.querySelector('.pdfv-scroll').getBoundingClientRect();
    return [...document.querySelectorAll('.pdfv-page')].filter((p) => ((r) => r.bottom > v.top && r.top < v.bottom)(p.getBoundingClientRect())).every((p) => p.querySelector('canvas'));
  }, undefined, { timeout: 40000 });
  await page.waitForTimeout(1500);
  // A pinch, twenty steps out
  const from = await page.evaluate(() => performance.now());
  await touch('touchStart', [[175, 400], [215, 440]]);
  for (let k = 1; k <= 20; k++) await touch('touchMove', [[175 - k * 4, 400 - k * 4], [215 + k * 4, 440 + k * 4]]);
  const pinch = await page.evaluate((t0) => ({ frames: window.__f.filter(([t]) => t > t0).map(([, d]) => Math.round(d)), w: Math.round(document.querySelector('.pdfv-page').getBoundingClientRect().width) }), from);
  await touch('touchEnd', []);
  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => { const v = document.querySelector('.pdfv-scroll'); return { transform: document.querySelector('.pdfv-pages').style.transform, width: document.querySelector('.pdfv-page').offsetWidth, left: Math.round(v.scrollLeft) }; });
  if (after.transform) bad.push('the pinch left its transform');
  // A PC: a double click near the sheet's left edge — the last frame of the glide and the pages laid out are in one place.
  const pc = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  await pc.goto(BASE + '#/');
  await pc.waitForTimeout(2000);
  await pc.evaluate(async (b64) => (await import('/src/services/documents.ts')).viewPdf({ blob: new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'application/pdf' }), filename: 'photos.pdf' }, 'Photos'), pdf);
  await pc.locator('.pdfv-page canvas').first().waitFor();
  const box = await pc.locator('.pdfv-page').first().boundingBox();
  await pc.evaluate(() => {
    window.__left = [];
    const go = () => (window.__left.push([document.querySelector('.pdfv-pages').style.transform !== '', document.querySelector('.pdfv-page').getBoundingClientRect().left]), requestAnimationFrame(go));
    go();
  });
  await pc.mouse.dblclick(box.x + 20, 400);
  await pc.waitForTimeout(900);
  const left = await pc.evaluate(() => window.__left);
  const lastLive = left.map((x) => x[0]).lastIndexOf(true);
  const jump = lastLive < 0 ? NaN : Math.round(Math.abs(left.at(-1)[1] - left[lastLive][1]));
  if (!(jump <= 40)) bad.push(`PC: a jump of ${jump} px at the end of the zoom`);
  const sum = (f) => ({ worst: Math.max(...f), over50: f.filter((x) => x > 50).length, of: f.length });
  console.log(JSON.stringify({ cpu: CPU, finger: { worst: Math.max(...waits), over50: waits.filter((x) => x > 50).length, of: waits.length }, scroll: { top: Math.round(scroll.top), drawn: scroll.drawn, ...sum(scroll.frames) }, pinch: { width: pinch.w, ...sum(pinch.frames), after }, pc: { jump }, errors: bad }));
  await browser.close();
  process.exit(bad.length ? 1 : 0);
})();
