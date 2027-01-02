const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.47, as the owner sees it (a phone 390×844 and a PC 1440×900; every name and number is made up; the garage's AI played in the
 * page — nothing goes to the garage's server): «сверхумный подбор используя ИИ мастерской, самыми первыми чтобы максимально
 * подходящие» — a Toyota Corolla's radiator:
 * - the sheet opens in the rules' order and says «ИИ подбирает»; the AI's answer puts its picks first, in its order, its words
 *   under their names with its mark — the radiator shop the rules knew nothing of but its name first;
 * - «Не отвечает» stays last whatever the AI says; it is not even shown to it;
 * - opened again — no second question, its order at once;
 * - the list touched before the answer (a pick) — the rows do not move; the next opening has it;
 * - «Лучшие» picks the AI's best.
 * Screenshots — test-results/v147/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v147.cjs [address] (or BASE_URL).
 */
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v147');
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

async function seed(page) {
  await page.goto(BASE + '#/');
  await page.waitForTimeout(800);
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  await page.evaluate(async () => {
    const { db, uid } = await import('/src/db/db.ts');
    const at = new Date().toISOString();
    await db.suppliers.bulkAdd([
      { id: uid(), name: 'SHARJAH RADIATORS LLC', phone: '+971501470001', createdAt: at },
      { id: uid(), name: 'Sakura Spare Parts', phone: '+971501470002', makes: ['Toyota', 'Nissan'], createdAt: at },
      { id: uid(), name: 'Gulf General Trading', phone: '+971501470003', reliability: 5, createdAt: at },
      { id: uid(), name: 'Silent Motors', phone: '+971501470004', makes: ['Toyota'], mark: 'silent', createdAt: at },
    ]);
  });
  // The garage's AI, played: its picks by the lines it was given; a second and a half to answer.
  await page.evaluate(async () => {
    const { setAiTransport } = await import('/src/services/ai.ts');
    window.__aiAsked = [];
    setAiTransport(async (p, body) => {
      if (p !== 'suppliers') throw new Error('ai off');
      window.__aiAsked.push(body);
      await new Promise((r) => setTimeout(r, 1500));
      const key = (re) => body.list.find((c) => re.test(c.text))?.key;
      return {
        picks: [
          { id: key(/SHARJAH RADIATORS/), fit: 0.94, why: 'радиаторы, Toyota' },
          { id: key(/Sakura/), fit: 0.72, why: 'японские, Toyota' },
          { id: key(/Silent Motors/), fit: 1, why: 'не должен' },
        ].filter((x) => x.id),
      };
    });
  });
}

function newJob(page, plate, title) {
  return page.evaluate(
    async ({ plate, title }) => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: plate }, make: 'Toyota', model: 'Corolla', name: 'Test Car ' + plate, phone: '050 999 ' + plate.slice(-4), docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: title, unitPriceFils: 0 });
      return o.id;
    },
    { plate, title },
  );
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = () => page.locator('.screen[data-role="top"]');
    const shot = (name, p = page) => p.screenshot({ path: `${OUT}/${name}.png` });
    await seed(page);
    const names = async (sheet) => (await sheet.locator('[data-ask-supplier] .ask-row-name').allInnerTexts()).map((x) => x.trim());
    const open = async (job) => {
      await page.goto(BASE + `#/orders/${job}`);
      await top().locator('.list-row').first().waitFor({ timeout: 15000 });
      await top().locator('[data-line-act="suppliers"]').first().click();
      const sheet = page.getByRole('dialog');
      await sheet.locator('[data-ask-supplier]').first().waitFor({ timeout: 15000 });
      return sheet;
    };
    const close = async () => {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    };

    // 1. The first opening: the rules' order, «ИИ подбирает», then the AI's picks first
    const job = await newJob(page, '14701', 'RADIATOR');
    let sheet = await open(job);
    await sheet.locator('[data-ask-ai-busy]').waitFor({ timeout: 3000 });
    check(true, 'the sheet says «ИИ подбирает» while the AI weighs the list');
    const before = await names(sheet);
    await shot('phone-01-ai-picking');
    check(before[0] !== 'SHARJAH RADIATORS LLC', `before the answer — the rules' order (first: ${before[0]})`);
    await sheet.locator('[data-ask-supplier][data-ask-ai]').first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    const after = await names(sheet);
    check(after[0] === 'SHARJAH RADIATORS LLC' && after[1] === 'Sakura Spare Parts', `the AI's picks first, in its order (${after.slice(0, 3).join(', ')})`);
    const firstRow = await sheet.locator('[data-ask-supplier]').first().innerText();
    check(/радиаторы, Toyota/.test(firstRow), 'its words under the name');
    check((await sheet.locator('[data-ask-supplier]').first().locator('.ai-mark').count()) === 1, 'with the AI’s mark');
    check(after.at(-1) === 'Silent Motors', `«Не отвечает» stays last (${after.at(-1)})`);
    const asked = await page.evaluate(() => window.__aiAsked);
    check(asked.length === 1, `one question (${asked.length})`);
    check(!asked[0].list.some((c) => /Silent Motors/.test(c.text)), '«Не отвечает» not even shown to the AI');
    check(/Toyota Corolla \(a Japanese car\)/.test(asked[0].car) && asked[0].parts.includes('RADIATOR'), `the car and the part told (${asked[0].car}; ${asked[0].parts.join(', ')})`);
    check((await sheet.locator('[data-ask-ai-busy]').count()) === 0, '«ИИ подбирает» gone');
    await shot('phone-02-ai-picked');
    const best = sheet.locator('[data-ask-best]');
    if (await best.count()) {
      await best.click();
      await page.waitForTimeout(300);
      const picked = (await sheet.locator('[data-ask-supplier][aria-pressed="true"] .ask-row-name').allInnerTexts()).map((x) => x.trim());
      check(picked.length === 3 && !picked.includes('Silent Motors'), `«Частые» (v1.166, №7) — three the garage orders from, whatever the AI says (${picked.join(', ')})`);
      await shot('phone-03-best');
    } else check(false, '«Частые» is there');
    await close();

    // 2. Opened again: no second question, its order at once
    sheet = await open(job);
    await page.waitForTimeout(300);
    const again = await names(sheet);
    check(again[0] === 'SHARJAH RADIATORS LLC', `opened again — its order at once (${again[0]})`);
    check((await page.evaluate(() => window.__aiAsked.length)) === 1, 'opened again — no second question');
    check((await sheet.locator('[data-ask-ai-busy]').count()) === 0, 'opened again — nothing to wait for');
    await close();

    // 3. Touched before the answer: the rows do not move; the next opening has the AI's order
    const job2 = await newJob(page, '14702', 'RADIATOR HOSE');
    sheet = await open(job2);
    await sheet.locator('[data-ask-ai-busy]').waitFor({ timeout: 3000 });
    const still = await names(sheet);
    await sheet.locator('[data-ask-supplier]').nth(1).click();
    await page.waitForTimeout(2600);
    const touched = await names(sheet);
    check(JSON.stringify(touched) === JSON.stringify(still), `touched before the answer — the rows do not move (${touched.slice(0, 2).join(', ')})`);
    check((await page.evaluate(() => window.__aiAsked.length)) === 2, 'touched — asked all the same');
    await close();
    sheet = await open(job2);
    await page.waitForTimeout(300);
    check((await names(sheet))[0] === 'SHARJAH RADIATORS LLC', 'the next opening — the AI’s order');
    await close();
    await ctx.close();

    // 4. A PC: the same window
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await desk.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const p = await desk.newPage();
    p.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`pc console: ${m.text()}`));
    await seed(p);
    const dj = await newJob(p, '14703', 'RADIATOR');
    await p.goto(BASE + `#/orders/${dj}`);
    await p.locator('[data-line-act="suppliers"]').first().waitFor({ timeout: 30000 });
    await p.locator('[data-line-act="suppliers"]').first().click();
    const ds = p.getByRole('dialog');
    await ds.locator('[data-ask-supplier][data-ask-ai]').first().waitFor({ timeout: 10000 });
    await p.waitForTimeout(400);
    const rows = (await ds.locator('[data-ask-supplier] .ask-row-name').allInnerTexts()).map((x) => x.trim());
    check(rows[0] === 'SHARJAH RADIATORS LLC', `PC: the AI's pick first (${rows[0]})`);
    await shot('pc-01-ai-picked', p);
    await desk.close();
  } catch (e) {
    errors.push(String(e?.stack || e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.error(`\n${errors.length} problem(s):\n` + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
