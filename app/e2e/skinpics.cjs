const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * The pictures of «Оформление» → «Тема» (src/skins/pics/*.webp): the phone's board of the made-up garage in every look, its top 3 : 4.
 * Taken again when a skin or the board changes:   node e2e/skinpics.cjs [base]
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'src', 'skins', 'pics');
const LOOKS = ['base', 'swiss', 'glass', 'clay', 'hazard', 'rally', 'arabesque', 'pixel', 'dash', 'comic', 'order'];
(async () => {
  const b = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ru-RU' });
  await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const p = await ctx.newPage();
  await p.goto(BASE);
  await p.waitForFunction(() => document.querySelector('.tab-bar'), null, { timeout: 90000 });
  await p.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  await p.waitForTimeout(2500);
  for (const s of LOOKS) {
    await p.evaluate(async (s) => (await import('/src/ui/skin.ts')).wearSkin(s), s);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(700);
    const png = (await p.screenshot({ clip: { x: 0, y: 0, width: 390, height: 520 } })).toString('base64');
    const webp = await p.evaluate(async (src) => {
      const i = new Image();
      i.src = src;
      await i.decode();
      const c = Object.assign(document.createElement('canvas'), { width: 234, height: 312 });
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(i, 0, 0, 234, 312);
      return c.toDataURL('image/webp', 0.8).split(',')[1];
    }, `data:image/png;base64,${png}`);
    fs.writeFileSync(path.join(OUT, `${s}.webp`), Buffer.from(webp, 'base64'));
  }
  await b.close();
  console.log('ok', LOOKS.map((s) => `${s} ${(fs.statSync(path.join(OUT, `${s}.webp`)).size / 1024).toFixed(1)}`).join(', '), 'KB');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
