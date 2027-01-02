const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.16, as the manager sees it (a phone 390×844 and a PC; every name, number and line is made up):
 * - «Сервис по графику» (Ещё → it, /service): a company's vans due for their oil and brake pads, each with when, and «Сообщить»;
 * - «Сегодня»: the company's vans as one line («Sand Dune Transport: 2 машины — пора на сервис»), opening its plan;
 * - a car's card: its whole plan (each service, when last, how often — its own way, the company's, the usual);
 * - a customer's card: «Сервис по графику · 2 машины»;
 * - without the garage's WhatsApp, «Сообщить» opens the phone's own send sheet with the message.
 * Screenshots — test-results/v116/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v116.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v116');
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

/** The demo, and a company of three vans and their visits (in the page). */
async function seed(page) {
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  return page.evaluate(async () => {
    const { db, uid } = await import('/src/db/db.ts');
    const ago = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
    const fleet = { id: uid(), name: 'Ali', phone: '+971501112233', docLanguage: 'en', preferredChannel: 'whatsapp', type: 'company', companyName: 'Sand Dune Transport LLC', createdAt: ago(400) };
    await db.customers.add(fleet);
    const car = async (number, make, model) => {
      const id = uid();
      await db.vehicles.add({ id, customerId: fleet.id, plate: { emirate: 'DXB', code: 'W', number }, plateSearch: `W${number}`, make, model, createdAt: ago(400) });
      return id;
    };
    let n = 7000;
    const visit = async (vehicleId, days, lines) => {
      const id = uid();
      await db.orders.add({ id, number: n++, customerId: fleet.id, vehicleId, stage: 'closed', outcome: 'completed', arrivedAt: ago(days), createdAt: ago(days), closedAt: ago(days - 1), updatedAt: ago(days - 1) });
      await db.items.bulkAdd(lines.map((titleEn, k) => ({ id: uid(), orderId: id, kind: 'part', block: 'A', titleEn, qty: 1, unitPriceFils: 10000, vatRateBp: 500, approvalState: 'approved', createdAt: ago(days), position: k })));
    };
    const a = await car('11111', 'Toyota', 'Hiace');
    const b = await car('22222', 'Toyota', 'Hiace');
    const c = await car('33333', 'Nissan', 'Urvan');
    await visit(a, 200, ['CHANGE OIL & FILTER']);
    await visit(a, 110, ['CHANGE OIL & FILTER']);
    await visit(a, 20, ['CHANGE OIL & FILTER', 'AC GAS']);
    await visit(b, 100, ['CHANGE OIL']);
    await visit(c, 88, ['ENGINE OIL 5W30', 'OIL FILTER']);
    await visit(c, 400, ['FRONT BRAKE PADS', 'AIR FILTER']);
    return { fleet: fleet.id, a, b, c };
  });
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
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    await page.goto(BASE + '#/');
    await page.waitForTimeout(800);
    const g = await seed(page);

    // 1. «Сервис по графику»
    await page.goto(BASE + '#/more');
    await page.locator('.more-menu [data-more-row="service"]').first().waitFor({ timeout: 15000 });
    check(true, 'the menu of «≡»: «Сервис»');
    await page.locator('.more-menu [data-more-row="service"]').first().click();
    const company = top().locator(`[data-service-customer="${g.fleet}"]`);
    await company.waitFor({ timeout: 15000 });
    const text = (await company.innerText()).replace(/\s+/g, ' ');
    check(/Sand Dune Transport LLC/.test(text), 'the plan: the company by its name');
    check(/22222/.test(text) && /33333/.test(text) && !/11111/.test(text), 'the plan: the two vans due, not the one done 20 days ago');
    check((await company.locator('[data-service="brakes"][data-state="due"]').count()) === 1, 'the plan: the brake pads past their year — red');
    check((await company.locator('[data-service="oil"][data-state="soon"]').count()) === 1, 'the plan: the oil in two days — soon');
    await page.waitForTimeout(400);
    await shot('phone-01-service-plan');
    await top().locator('[data-mode="all"]').click();
    await page.waitForTimeout(500);
    check(/11111/.test(await top().locator(`[data-service-customer="${g.fleet}"]`).innerText()), 'the plan: «Все» — the van done 20 days ago too');
    await shot('phone-02-service-all');
    await top().locator('[data-mode="due"]').click();
    await page.waitForTimeout(300);

    // 2. «Сообщить» without the garage's WhatsApp — the send sheet with the message
    await company.locator('[data-service-tell]').click();
    const sheet = page.getByRole('dialog');
    await sheet.waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    // the message is the sheet's own field (it can be corrected before it goes)
    const said = await sheet.evaluate((el) => [el.innerText, ...[...el.querySelectorAll('textarea')].map((x) => x.value)].join('\n'));
    // (v1.19: when it was last done with us and «It may be due», not «(overdue)» — the garage does not know what was done elsewhere.)
    check(/Dear Sand Dune Transport LLC/.test(said) && /Brake pads — last done with us \d{2}\/\d{2}\/\d{4}/.test(said) && /It may be due/.test(said), `the message: to the company, in its language, what each van is due for («${said.replace(/\s+/g, ' ').slice(0, 500)}»)`);
    await page.waitForTimeout(500);
    await shot('phone-03-service-message');
    await page.keyboard.press('Escape');
    await page.goBack();
    await page.waitForTimeout(500);

    // 3. A car's card: its plan
    await page.goto(BASE + `#/vehicles/${g.c}`);
    await top().locator('[data-service-row="oil"]').waitFor({ timeout: 15000 });
    const rowOf = async (key) => (await top().locator('.list-row', { has: page.locator(`[data-service-row="${key}"]`) }).innerText()).replace(/\s+/g, ' ');
    const brakes = await rowOf('brakes');
    check(/обычный срок — раз в год/.test(brakes) && /просрочено на \d+ д/.test(brakes), `the car: the brake pads — once a year, the usual; overdue («${brakes}»)`);
    const oil = await rowOf('oil');
    check(/раз в 3 мес\. · как у машин компании/.test(oil) && /(завтра|через \d+ дн)/.test(oil), `the car: the oil — every three months as the company's vans; soon («${oil}»)`);
    await top().locator('[data-service-row="oil"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot('phone-04-car-plan');

    // 4. The customer's card
    await page.goto(BASE + `#/customers/${g.fleet}`);
    const line = top().locator(`[data-route="/service?customer=${g.fleet}"]`);
    await line.waitFor({ timeout: 15000 });
    // (The plan is read after the card: the line may show before both vans are counted.)
    let lineText = '';
    for (let k = 0; k < 20 && !/2 машины/.test(lineText); k++) {
      if (k) await page.waitForTimeout(250);
      lineText = (await line.innerText()).replace(/\s+/g, ' ');
    }
    check(/2 машины/.test(lineText), `the customer: «Сервис по графику · 2 машины» («${lineText}»)`);
    await line.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot('phone-05-customer');

    // 5. «Сегодня»: the company as one line, opening its plan
    await page.goto(BASE + '#/todo/all');
    // (v1.108: the messages to customers — one row, who is in it under its title; a tap unfolds a line a customer)
    const calls = page.locator('[data-day-row="calls"]');
    await calls.waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    check(/Sand Dune Transport/.test(await calls.locator('.subtitle').first().innerText()), `«Все дела»: who is to be written to, before it is unfolded («${(await calls.innerText()).replace(/\s+/g, ' ')}»)`);
    // (v1.169: «Как машина?» is a row of its own — the company may be alone in this one: a tap opens its plan at once)
    const alone = !(await calls.locator('[data-day-count]').count());
    const note = alone ? calls.locator('.title').first() : page.locator('[data-day-thing="service"]', { hasText: 'Sand Dune Transport' });
    if (!alone) {
      await calls.locator('.title').first().click();
      // (its service: near a month's end the company has its statement among them too)
      await note.waitFor({ timeout: 15000 });
      check(/2\sмашин/.test(await note.innerText()), `«Сегодня»: one line for the company's vans («${(await note.innerText()).replace(/\s+/g, ' ')}»)`);
      await note.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await shot('phone-06-today');
    }
    await note.click();
    await top().locator(`[data-service-customer="${g.fleet}"]`).waitFor({ timeout: 10000 });
    check(true, '«Сегодня»: the line opens the company’s plan');
    await ctx.close();

    // 6. A PC
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await desk.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const p = await desk.newPage();
    p.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await p.goto(BASE + '#/');
    await p.waitForTimeout(800);
    const d = await seed(p);
    await p.goto(BASE + '#/service');
    await p.locator(`[data-service-customer="${d.fleet}"]`).waitFor({ timeout: 15000 });
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${OUT}/pc-01-service-plan.png` });
    await p.goto(BASE + `#/vehicles/${d.c}`);
    await p.locator('[data-service-row="oil"]').waitFor({ timeout: 15000 });
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${OUT}/pc-02-car-plan.png` });
    await desk.close();
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  console.log('V116 OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
