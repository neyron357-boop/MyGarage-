const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.16.1, as the owner sees it (a phone 390×844 and a PC 1440×900; every name and number is made up): the car's country first
 * in a request's suppliers — «если авто китайская, нужны поставщики, занимающиеся китайскими автозапчастями»:
 * - an MG ZS's brake pads: the Chinese shops (by name, by makes) first, said «Китайские»; the manager's good Japanese shop and
 *   the American one after every shop nothing is known of; «Лучшие» picks the Chinese ones;
 * - the same MG's tyres: any shop's — no country, the good one first as before;
 * - a Toyota's brake pads: the other way round — the good Japanese shop first, the Chinese ones after the rest.
 * Screenshots — test-results/v1161/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v1161.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1161');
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
      {
        id: uid(),
        name: 'DRAGON CHINESE AUTO PARTS',
        phone: '+971501120001',
        createdAt: at,
      },
      {
        id: uid(),
        name: 'Tiggo Parts Centre',
        phone: '+971501120002',
        makes: ['Chery', 'MG'],
        createdAt: at,
      },
      // the manager's good one — a Japanese shop by its makes
      {
        id: uid(),
        name: 'Sakura Spare Parts',
        phone: '+971501120003',
        makes: ['Toyota', 'Nissan'],
        mark: 'good',
        createdAt: at,
      },
      {
        id: uid(),
        name: 'Desert American Parts',
        phone: '+971501120004',
        createdAt: at,
      },
      {
        id: uid(),
        name: 'Gulf General Trading',
        phone: '+971501120005',
        createdAt: at,
      },
    ]);
  });
}

function newJob(page, make, model, plate, title) {
  return page.evaluate(
    async ({ make, model, plate, title }) => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const o = await checkIn({
        plate: { emirate: 'DXB', code: 'K', number: plate },
        make,
        model,
        name: 'Test Car ' + plate,
        phone: '050 999 ' + plate.slice(-4),
        docLanguage: 'en',
        complaint: '',
        arrivedNow: true,
      });
      await addItem(o.id, {
        kind: 'part',
        block: 'A',
        titleEn: title,
        unitPriceFils: 0,
      });
      return o.id;
    },
    { make, model, plate, title },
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
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      locale: 'ru-RU',
      hasTouch: true,
      isMobile: true,
    });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = () => page.locator('.screen[data-role="top"]');
    const shot = (name, p = page) => p.screenshot({ path: `${OUT}/${name}.png` });
    await seed(page);
    const jobOf = (make, model, plate, title) => newJob(page, make, model, plate, title);
    const sheetRows = async (job) => {
      await page.goto(BASE + `#/orders/${job}`);
      await top().locator('.list-row').first().waitFor({ timeout: 15000 });
      await top().getByRole('button', { name: 'Поставщики' }).first().click();
      const sheet = page.getByRole('dialog');
      await sheet.locator('[data-ask-supplier]').first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(600);
      return {
        sheet,
        rows: await sheet.locator('[data-ask-supplier]').allInnerTexts(),
      };
    };
    const at = (rows, re) => rows.findIndex((x) => re.test(x));

    // 1. An MG ZS's brake pads — the Chinese shops first
    const mg = await jobOf('MG', 'ZS', '71531', 'FRONT BRAKE PADS');
    const a = await sheetRows(mg);
    const dragon = at(a.rows, /DRAGON CHINESE/);
    const tiggo = at(a.rows, /Tiggo Parts/);
    const sakura = at(a.rows, /Sakura/);
    const american = at(a.rows, /Desert American/);
    const plain = at(a.rows, /Gulf General/);
    check(Math.max(dragon, tiggo) === 1 && Math.min(dragon, tiggo) === 0, `an MG: the two Chinese shops first (${dragon}, ${tiggo})`);
    check(/Китайские/.test(a.rows[dragon] ?? ''), 'an MG: the Chinese shop by its name says «Китайские»');
    check(
      sakura > plain && american > plain,
      `an MG: the good Japanese shop and the American one after a shop nothing is known of (${sakura}, ${american} > ${plain})`,
    );
    check(sakura === a.rows.length - 1 || american === a.rows.length - 1, `an MG: a shop of other countries last (${sakura}, ${american} of ${a.rows.length})`);
    await shot('phone-01-mg-brake-pads');
    const best = a.sheet.locator('[data-ask-best]');
    if (await best.count()) {
      await best.click();
      await page.waitForTimeout(300);
      const picked = await a.sheet.locator('[data-ask-supplier][aria-pressed="true"]').allInnerTexts();
      check(
        picked.some((x) => /DRAGON CHINESE/.test(x)) && picked.some((x) => /Tiggo Parts/.test(x)) && !picked.some((x) => /Sakura/.test(x)),
        `an MG: «Лучшие» picks the Chinese shops (${picked.map((x) => x.split('\n')[0]).join(', ')})`,
      );
      await shot('phone-02-mg-best-picked');
    } else check(false, 'an MG: «Лучшие» is there');
    await page.keyboard.press('Escape');

    // 2. The same make's tyres — any shop's: the good one first, as before
    const tyres = await jobOf('MG', 'ZS', '71532', 'TYRE 205/55R16');
    const b = await sheetRows(tyres);
    check(at(b.rows, /Sakura/) === 0, `MG tyres: no country — the good one first (${at(b.rows, /Sakura/)})`);
    await page.keyboard.press('Escape');

    // 3. A Toyota's brake pads — the other way round
    const toyota = await jobOf('Toyota', 'Camry', '71533', 'FRONT BRAKE PADS');
    const c = await sheetRows(toyota);
    check(at(c.rows, /Sakura/) === 0, `a Toyota: the good Japanese shop first (${at(c.rows, /Sakura/)})`);
    check(
      at(c.rows, /DRAGON CHINESE/) > at(c.rows, /Gulf General/),
      `a Toyota: the Chinese shop after a shop nothing is known of (${at(c.rows, /DRAGON CHINESE/)} > ${at(c.rows, /Gulf General/)})`,
    );
    await shot('phone-03-toyota-brake-pads');
    await ctx.close();

    // 4. A PC: the same request window
    const desk = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'ru-RU',
    });
    await desk.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const p = await desk.newPage();
    p.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await seed(p);
    const mgDesk = await newJob(p, 'MG', 'ZS', '71531', 'FRONT BRAKE PADS');
    await p.goto(BASE + `#/orders/${mgDesk}`);
    await p.getByRole('button', { name: 'Поставщики' }).first().waitFor({ timeout: 30000 });
    await p.getByRole('button', { name: 'Поставщики' }).first().click();
    const sheet = p.getByRole('dialog');
    await sheet.locator('[data-ask-supplier]').first().waitFor({ timeout: 15000 });
    await p.waitForTimeout(600);
    const rows = await sheet.locator('[data-ask-supplier]').allInnerTexts();
    check(/DRAGON CHINESE|Tiggo Parts/.test(rows[0] ?? '') && /DRAGON CHINESE|Tiggo Parts/.test(rows[1] ?? ''), 'PC: an MG — the Chinese shops first');
    await shot('pc-01-mg-brake-pads', p);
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
