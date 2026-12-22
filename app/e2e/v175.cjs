const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.75 — the batteries' warranty cards. The owner: «гарантийный талон на аккумуляторы… мы даем клиенту код гарантии. Один образец
 * мы себе оставляем… прописываем номер автомобиля, но хочется, чтобы хранение, нахождение в системе было продумано, чтобы не терять
 * эти карточки и быстро находить, когда придет время»; his answers: the cards lie on a shelf, the code is not given through the
 * app, batteries only. Every name, plate and code made up; the garage's AI is played in the page.
 * An iPhone 12 (390×844, touch) and a PC 1440×900:
 * - a job with BATTERY 75AH (agreed, done) and BATTERY TERMINAL: «Гарантия?» on the battery only; a tap — the card's sheet;
 * - the card's photo (the made-up card of server/ai-eval/media) — the AI fills the code, the battery, the term (its marks); saved —
 *   «Гарантия до …» on the line, «Отменить» takes it away and back;
 * - the car back (another job): «Аккумулятор на гарантии до …» under the car — a tap, the card;
 * - «Гарантии»: found by the plate, the code, the customer's name; another car's battery with no card under «Без карточки»;
 * - «Карточки с полки»: a card from before — its car found by the plate written on it;
 * - a PC: «Гарантии» and the job.
 * Screenshots — test-results/v175/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v175.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v175');
fs.mkdirSync(OUT, { recursive: true });
const CARD = path.join(__dirname, '..', '..', 'server', 'ai-eval', 'media', 'warranty-1.jpg');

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

/** Two cars of one customer and one of another; the battery's job, the car back, the other car's battery with no card. */
async function seed(page) {
  return page.evaluate(async () => {
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll, lineDone } = await import('/src/services/flow.ts');
    const n = () => String(10000 + Math.floor(Math.random() * 80000));
    const omar = await createCustomer({ name: 'V175 Omar', phone: '+971501112233', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const plate = n();
    const camry = await createVehicle(omar.id, { plate: { emirate: 'DXB', code: 'K', number: plate }, make: 'Toyota', model: 'Camry' });
    const job = await createOrder({ customerId: omar.id, vehicleId: camry.id, complaint: 'Battery weak', arrivedNow: true });
    const bat = await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'BATTERY 75AH', qty: 1, unitPriceFils: 38000 });
    await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'BATTERY TERMINAL', qty: 1, unitPriceFils: 2500 });
    await approveAll(job.id);
    await lineDone(bat.id, true);
    const back = await createOrder({ customerId: omar.id, vehicleId: camry.id, complaint: 'No start', arrivedNow: true });
    const ali = await createCustomer({ name: 'V175 Ali', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const patrol = await createVehicle(ali.id, { plate: { emirate: 'DXB', code: 'Q', number: '54321' }, make: 'Nissan', model: 'Patrol' });
    const other = await createOrder({ customerId: ali.id, vehicleId: patrol.id, complaint: '', arrivedNow: true });
    const bat2 = await addItem(other.id, { kind: 'part', block: 'A', titleEn: 'CAR BATTERY 100AH', qty: 1, unitPriceFils: 52000 });
    await approveAll(other.id);
    return { job: job.id, bat: bat.id, back: back.id, other: other.id, bat2: bat2.id, plate };
  });
}

/** The garage's AI played in the page: the card's photo read as the made-up card says (the plate — `plate`). */
const playAi = (page, plate) =>
  page.evaluate(async (plate) => {
    const { setAiTransport } = await import('/src/services/ai.ts');
    setAiTransport(async (p) => (p === 'warranty' ? { isCard: true, code: 'WX-4471-209', serial: '', brand: 'SAMPLECELL', size: 'D75L', months: 18, date: '12/12/2026', plate, confidence: 0.92 } : {}));
  }, plate);

const cardsOf = (page) =>
  page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    return (await db.warranties.toArray()).filter((w) => !w.goneAt);
  });

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
  };
  try {
    // ---------------- a phone
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.linesRec', '0');
    });
    const page = await ctx.newPage();
    watch(page);
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    await page.goto(BASE);
    await page.waitForTimeout(2500);
    const s = await seed(page);
    await playAi(page, '');

    // The battery's job: «Гарантия?» on the battery, not on its terminal.
    await page.goto(BASE + '#/orders/' + s.job);
    await top('[data-line-warranty]').first().waitFor({ timeout: 20000 });
    check((await top('[data-line-warranty]').count()) === 1, 'one line asks for its card — the battery, not its terminal');
    check((await top('[data-line-warranty="ask"]').count()) === 1, 'the battery says «Гарантия?» while no card is kept');
    await page.screenshot({ path: path.join(OUT, 'phone-job-ask.png') });

    // The card's sheet: the photo — the AI fills what it read.
    await top('[data-line-warranty]').first().tap();
    await sheet().locator('[data-warranty-sheet]').waitFor();
    check(/BATTERY 75AH/.test(await sheet().locator('[data-warranty-about]').innerText()), 'the sheet says which battery and which car');
    await page.screenshot({ path: path.join(OUT, 'phone-sheet-empty.png') });
    await sheet().locator('[data-camera-input]').setInputFiles(CARD);
    await page.waitForFunction(() => (document.querySelector('[data-warranty-code] input, input[data-warranty-code]')?.value ?? '') === 'WX-4471-209', null, { timeout: 10000 });
    check((await sheet().locator('input[data-warranty-brand]').inputValue()) === 'SAMPLECELL', 'the AI filled the battery’s maker');
    check((await sheet().locator('[data-months="18"][data-active="true"]').count()) === 1, 'the AI filled the term — 18 months');
    check((await sheet().locator('.ai-mark').count()) >= 3, 'the AI’s marks beside what it filled');
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, 'phone-sheet-read.png') });
    await sheet().locator('[data-warranty-save]').tap();
    await page.waitForTimeout(1200);
    let cards = await cardsOf(page);
    const card = cards.find((w) => w.itemId === s.bat);
    check(!!card && card.code === 'WX-4471-209' && card.months === 18 && (card.ai?.filled ?? []).includes('code'), 'the card kept: its code, its term, the AI’s marks');
    const photos = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.media.where('ownerId').equals(id).toArray()).map((m) => m.slot), card?.id);
    check(photos.length === 1 && photos[0] === 'warrantyCard', 'its photo kept with it — a paper (a scan to print)');
    await top('[data-line-warranty="active"]').first().waitFor({ timeout: 5000 });
    check(/до/.test(await top('[data-line-warranty]').first().innerText()), 'the line says until when');
    await page.screenshot({ path: path.join(OUT, 'phone-job-card.png') });

    // The car back: its battery under warranty, under the car.
    // (v1.108: the car's own — on its tab)
    await page.goto(BASE + '#/orders/' + s.back + '?tab=car');
    await top('[data-car-warranty]').first().waitFor({ timeout: 20000 });
    check(/гарантии до/.test(await top('[data-car-warranty]').first().innerText()), 'the car back: «Аккумулятор на гарантии до …» under the car');
    await page.screenshot({ path: path.join(OUT, 'phone-car-back.png') });
    await top('[data-car-warranty]').first().tap();
    await sheet().locator('[data-warranty-sheet]').waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('input[data-warranty-code]')].some((i) => i.value === 'WX-4471-209'), null, { timeout: 5000 }).catch(() => undefined);
    check((await sheet().locator('input[data-warranty-code]').inputValue()) === 'WX-4471-209', 'a tap — its card');
    // A warranty case: handed to the seller — with «Отменить».
    await sheet().locator('[data-claim="sent"]').tap();
    await page.waitForTimeout(800);
    cards = await cardsOf(page);
    check(cards.find((w) => w.id === card?.id)?.claims?.at(-1)?.result === 'sent', 'a warranty case: handed to the seller');
    await page.locator('.mantine-Notification-root button').filter({ hasText: /Отменить/ }).first().tap();
    await page.waitForTimeout(800);
    cards = await cardsOf(page);
    check(!cards.find((w) => w.id === card?.id)?.claims?.length, '«Отменить» — the case taken back');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // «Гарантии»: found by the plate, the code, the name; the other car's battery — «Без карточки».
    await page.goto(BASE + '#/warranties');
    await top('[data-warranties]').waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    check((await top(`[data-warranty-missing="${s.bat2}"]`).count()) === 1, 'the other car’s battery is under «Без карточки»');
    await page.screenshot({ path: path.join(OUT, 'phone-warranties.png') });
    const search = top('.search-field input');
    for (const [q, what] of [[`K ${s.plate}`, 'the plate'], ['WX4471', 'the code without dashes'], ['v175 omar', 'the customer'], ['0501112233', 'the phone as said here']]) {
      await search.fill(q);
      await page.waitForTimeout(300);
      check((await top('[data-warranty-row]').count()) === 1, `found by ${what}`);
    }
    await search.fill('');

    // «Карточки с полки»: a card from before — its car found by the plate written on it.
    await playAi(page, 'Q 54321 Dubai');
    await top('[data-camera-input]').setInputFiles(CARD);
    await sheet().locator('[data-warranty-sheet]').waitFor({ timeout: 10000 });
    cards = await cardsOf(page);
    const shelf = cards.find((w) => w.plate);
    check(!!shelf && shelf.itemId === s.bat2, 'a card from the shelf: its car and its battery line found by the plate written on it');
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, 'phone-shelf-card.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(800);
    check((await top('[data-warranty-missing-group]').count()) === 0, 'nothing left without a card');
    await ctx.close();

    // ---------------- a PC
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await pc.newPage();
    watch(desk);
    await desk.goto(BASE);
    await desk.waitForTimeout(2500);
    // its own browser — its own data: the jobs again, the battery's card kept, the other battery with none
    const d = await seed(desk);
    await desk.evaluate(async (itemId) => {
      const { keepCard } = await import('/src/services/warranties.ts');
      await keepCard({ itemId, fields: { code: 'WX-4471-209', brand: 'SAMPLECELL', size: 'D75L', months: 18 }, add: [], drop: [], aiFilled: [] });
    }, d.bat);
    await desk.goto(BASE + '#/warranties');
    await desk.locator('[data-warranties]').first().waitFor({ timeout: 20000 });
    await desk.waitForTimeout(1200);
    await desk.screenshot({ path: path.join(OUT, 'pc-warranties.png') });
    await desk.goto(BASE + '#/orders/' + d.job);
    await desk.locator('[data-line-warranty]').first().waitFor({ timeout: 20000 });
    await desk.waitForTimeout(800);
    await desk.screenshot({ path: path.join(OUT, 'pc-job.png') });
    await desk.locator('[data-line-warranty]').first().click();
    await desk.locator('[data-warranty-sheet]').waitFor();
    await desk.waitForTimeout(600);
    await desk.screenshot({ path: path.join(OUT, 'pc-sheet.png') });
    await pc.close();
  } catch (e) {
    errors.push(`script: ${e.message}`);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAIL:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
