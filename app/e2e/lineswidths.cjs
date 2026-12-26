// The money block of a line (its card and «+ Цена», v1.95) at every phone width of the brief 18/12 — 320, 360, 375, 390, 393, 414,
// 430: no word or figure cut in its box, nothing past the card's edge. Two price sets: five digits (12,345.00 → 16,048.50 × 4) and six
// (123,456.78 → 160,493.81 × 1). Made-up data in the browser's own IndexedDB — the garage's server is never touched.
//   BASE_URL=http://localhost:5173/ node e2e/lineswidths.cjs            — Russian; LANG_UI=en — English
//   ONLY=320,390 — some widths; SETS=5 — one set. Shots — test-results/lineswidths/. Exit 1 when anything is cut.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

async function launchBrowser() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const LANG = process.env.LANG_UI || 'ru';
const OUT = path.join(__dirname, '..', 'test-results', 'lineswidths');
const SIZES = [
  [320, 568],
  [360, 800],
  [375, 667],
  [390, 844],
  [393, 852],
  [414, 896],
  [430, 932],
].filter(([w]) => !process.env.ONLY || process.env.ONLY.split(',').includes(String(w)));
const SETS = [
  { name: '5', qty: 4, cost: 1234500, price: 1604850 },
  { name: '6', qty: 1, cost: 12345678, price: 16049381 },
].filter((s) => !process.env.SETS || process.env.SETS.split(',').includes(s.name));

/** What is cut or past the edge in the open sheet. */
const scan = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('.mantine-Modal-content');
    const box = c.getBoundingClientRect();
    const cut = [
      ...c.querySelectorAll(
        '.price-block .line-sum-word, .price-block .line-sum-sub, .price-block .pb-res-label, .price-block .pb-res-value, .price-block input, .price-block .chip, .price-block .chip-note, .price-block .line-buy-vat > span, .price-chips-word',
      ),
    ]
      .filter((e) =>
        e.parentElement.matches('.line-buy-vat')
          ? e.getBoundingClientRect().right > e.parentElement.getBoundingClientRect().right - 2
          : e.scrollWidth > e.clientWidth + 1,
      )
      .map((e) => `${e.className.split(' ')[0] || e.tagName}「${(e.value ?? e.textContent).trim().slice(0, 18)}」${e.scrollWidth}>${e.clientWidth}`);
    // past the money block's own edge (the card's group), not only the sheet's
    const block = c.querySelector('.price-block').getBoundingClientRect();
    const out = [...c.querySelectorAll('.price-block *')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && (r.right > Math.min(block.right, box.right - 8) + 0.5 || r.left < Math.max(block.left, box.left + 8) - 0.5);
      })
      .map((e) => (e.className && typeof e.className === 'string' ? e.className.split(' ')[0] : e.tagName));
    // the header: its title whole, its tools («‹ 3/7 ›», «⋯») and its × inside the sheet, none over another (18/12: at 320 the ×
    // stood half past the sheet's edge)
    const head = c.querySelector(':scope > .mantine-Modal-header');
    const parts = head
      ? [
          head.querySelector('.mantine-Modal-title'),
          ...head.querySelectorAll('.sheet-head-tools .sheet-head-tool, .sheet-head-tools .line-step-pos'),
          head.querySelector('.mantine-Modal-close'),
        ].filter((e) => e && e.getBoundingClientRect().width > 1 && getComputedStyle(e).visibility !== 'hidden')
      : [];
    const named = (e) => (e.matches('.mantine-Modal-title') ? 'title' : e.matches('.mantine-Modal-close') ? '×' : e.getAttribute('aria-label') || e.textContent.trim() || 'tool');
    const rects = parts.map((e) => ({ e, r: e.getBoundingClientRect() })).sort((a, b) => a.r.left - b.r.left);
    const headBad = [];
    for (const { e, r } of rects) if (r.right > box.right - 8 + 0.5 || r.left < box.left + 8 - 0.5) headBad.push(named(e) + ' past the edge');
    for (let i = 1; i < rects.length; i++) if (rects[i].r.left < rects[i - 1].r.right - 0.5) headBad.push(named(rects[i - 1].e) + ' under ' + named(rects[i].e));
    const title = head?.querySelector('.mantine-Modal-title');
    if (title && title.scrollWidth > title.clientWidth + 1) headBad.push('title cut');
    out.push(...headBad.map((b) => 'HEAD ' + b));
    return { h: Math.round(box.height), cut, out: [...new Set(out)].slice(0, 8) };
  });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launchBrowser();
  let bad = 0;
  for (const set of SETS) {
    for (const [w, h] of SIZES) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
      await ctx.addInitScript((l) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.lang', l);
      }, LANG);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(BASE);
      await page.waitForTimeout(2000);
      const id = await page.evaluate(
        async ([qty, cost, price]) => {
          const { checkIn } = await import('/src/services/orders.ts');
          const { addItem } = await import('/src/services/estimate.ts');
          const o = await checkIn({
            plate: { emirate: 'DXB', code: 'W', number: String(10000 + Math.floor(Math.random() * 80000)) },
            make: 'Toyota',
            model: 'Camry',
            name: 'Width Test',
            phone: '',
            docLanguage: 'en',
            complaint: 'x',
            arrivedNow: true,
          });
          // ten lines before it: the card's «‹ 11/13 ›» in two digits, as wide as its header gets on a long job
          for (const name of ['AIR FILTER', 'OIL FILTER', 'CABIN FILTER', 'FUEL FILTER', 'WIPER BLADE', 'HEAD LAMP BULB', 'DRIVE BELT', 'RADIATOR HOSE', 'ENGINE MOUNT', 'DOOR HANDLE'])
            await addItem(o.id, { kind: 'part', block: 'A', titleEn: name });
          await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'SPARK PLUG', qty, costPriceFils: cost, unitPriceFils: price });
          await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'AIR FILTER' });
          return o.id;
        },
        [set.qty, set.cost, set.price],
      );
      await page.goto(BASE + '#/orders/' + id);
      const lines = page.locator('.screen[data-role="top"] .job-lines .list-row');
      await lines.first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(1200);
      // the priced line's card, then its «+ Цена»
      await lines.filter({ hasText: 'SPARK PLUG' }).first().locator('.title').tap();
      await page.locator('.mantine-Modal-content.line-sheet').waitFor();
      await page.waitForTimeout(700);
      const card = await scan(page);
      await page.screenshot({ path: path.join(OUT, `${LANG}-${set.name}-${w}-card.png`) });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
      await lines.filter({ hasText: 'SPARK PLUG' }).first().locator('.price-tap-row, .price-add').first().tap();
      if (await page.locator('.line-sheet [data-line-read]').waitFor({ timeout: 1500 }).then(() => true, () => false)) {
        // v1.126 (№144): a filled line opens to be read — its prices by «⋯»
        await page.locator('.line-sheet [data-line-more]').click();
        await page.locator('[data-line-price]').click();
      }
      await page.locator('.mantine-Modal-content.price-sheet').waitFor();
      await page.waitForTimeout(900);
      const price = await scan(page);
      await page.screenshot({ path: path.join(OUT, `${LANG}-${set.name}-${w}-price.png`) });
      const says = (s) => `${s.h}${s.cut.length ? ' CUT ' + s.cut.join(', ') : ''}${s.out.length ? ' EDGE ' + s.out.join(',') : ''}`;
      const fine = !card.cut.length && !card.out.length && !price.cut.length && !price.out.length && !errors.length;
      if (!fine) bad++;
      console.log(`${fine ? 'ok  ' : 'FAIL'} ${set.name} digits ${w}×${h}  card ${says(card)}  ·  price ${says(price)}${errors.length ? '  errors: ' + errors.join(' | ') : ''}`);
      await ctx.close();
    }
  }
  await browser.close();
  console.log(bad ? `\n${bad} width(s) cut` : '\nevery width: ok');
  process.exit(bad ? 1 : 0);
})();
