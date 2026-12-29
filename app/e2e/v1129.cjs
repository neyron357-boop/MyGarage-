const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.129 (the owner's note №150): the labour charge's own place under the job's lines — never among the suggestions; described by hand,
 * its price comes of the words as they are typed; × — a job without it, with «Отменить»; the first part brings the charge itself, its
 * words by the garage's AI. Everything is made up; the AI is played in the page.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1129.cjs   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1129');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const until = async (fn) => {
    for (let k = 0; k < 60; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  const jobOf = (id) =>
    page.evaluate(async (orderId) => {
      const { db } = await import('/src/db/db.ts');
      const items = (await db.items.where('orderId').equals(orderId).toArray()).sort((a, b) => a.position - b.position);
      const o = await db.orders.get(orderId);
      return { off: !!o.labourOff, lines: items.map((i) => ({ kind: i.kind, en: i.titleEn, ru: i.titleRu, fils: i.unitPriceFils, own: !!i.ownName })) };
    }, id);
  const pin = page.locator('[data-labour-pin]:visible');
  const open = async (id) => {
    // (the job before may still be on the screen: by the board, so its rows are gone)
    await page.goto(BASE + '#/');
    await until(async () => (await pin.count()) + (await page.locator('[data-line]:visible').count()) === 0);
    await page.goto(BASE + `#/orders/${id}`);
    await pin.or(page.locator('[data-line]:visible')).first().waitFor({ timeout: 20000 });
    await wait(700);
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const ids = await page.evaluate(async () => {
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, ensureLabourLine } = await import('/src/services/estimate.ts');
      const { setAiTransport } = await import('/src/services/ai.ts');
      await ensureSeed();
      window.__asked = [];
      setAiTransport(async (p, body) => {
        window.__asked.push(p);
        if (p === 'labour') return { text: 'REPLACE ALTERNATOR & BELT', v: 2 };
        if (p === 'labour-price') return { lines: body.names.map((name) => ({ name, aed: 250, sure: 0.9 })) };
        return {};
      });
      const job = (number, make, model) => checkIn({ plate: { emirate: 'DXB', code: 'B', number }, make, model, year: 2019, docLanguage: 'en', complaint: 'Noise from the front', arrivedNow: true, name: 'Test ' + number, phone: '' });
      // The history: labour charges and a service — what the suggestions are made of.
      for (const n of ['11931', '11932', '11933']) {
        const h = await job(n, 'Toyota', 'Camry');
        await addItem(h.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE FOR CHECKING', unitPriceFils: 10000 });
        await addItem(h.id, { kind: 'labor', block: 'A', titleEn: 'CAR WASH', unitPriceFils: 3000 });
      }
      const empty = await job('11941', 'Toyota', 'Camry');
      const off = await job('11942', 'Nissan', 'Patrol');
      const parts = await job('11943', 'Nissan', 'Altima');
      const service = await job('11944', 'Honda', 'Accord');
      await addItem(service.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', unitPriceFils: 10000 });
      await ensureLabourLine(service.id);
      return { empty: empty.id, off: off.id, parts: parts.id, service: service.id };
    });

    // 1. A job with nothing on it: the place is there, nothing is written, no labour among the suggestions.
    await open(ids.empty);
    check((await pin.count()) === 1, 'an empty job: the labour charge has its place');
    check((await jobOf(ids.empty)).lines.length === 0, 'nothing written for it');
    const chips = await page.locator('.quick-chip:visible').allInnerTexts();
    check(chips.length > 0 && !chips.some((x) => /LABOU?R/i.test(x)), 'the suggestions — without labour charges', chips);
    const x = await page.locator('[data-labour-off]:visible').boundingBox();
    check(x.width >= 44 && x.height >= 44 && x.x + x.width <= W + 0.5, '× — a finger’s size, on the screen', x);
    await shot('1-empty');

    // 2. Described: the price comes of the words, before anything is saved.
    await press(page.locator('[data-labour-describe]:visible'));
    const what = page.locator('[data-labour-what]:visible');
    await what.waitFor();
    check(await until(() => what.evaluate((e) => e === document.activeElement)), 'the field has the focus');
    check(await page.locator('[data-labour-save]:visible').isDisabled(), 'nothing said — nothing to add');
    check(!/[a-z]+\.[a-z]+[A-Z]/.test(await page.locator('[data-labour-sheet]').innerText()), 'every word has its text');
    await what.fill('water pump');
    check(await until(async () => (await page.locator('[data-labour-sheet] .labour-how:visible').count()) === 1), 'the price made of the words is shown as they are typed');
    const money = page.locator('[data-labour-sheet] input[inputmode="decimal"]');
    const auto = await money.inputValue();
    await wait(300);
    await shot('2-described');
    await press(page.locator('[data-labour-save]:visible'));
    check(await until(async () => (await jobOf(ids.empty)).lines[0]?.fils > 0), 'added');
    const one = (await jobOf(ids.empty)).lines[0];
    check(/LABOU?R.*: WATER PUMP$/.test(one.en) && one.fils > 0 && Number(auto.replace(/,/g, '')) > 0, 'its words kept, its price put', { one, auto });
    check(await until(async () => (await pin.count()) === 0), 'the charge itself in place of its place');
    await wait(500);
    await shot('3-added');

    // 3. A price typed by hand wins; what nobody knows — the AI says.
    await open(ids.off);
    await press(pin);
    await what.waitFor();
    await what.fill('sunroof motor');
    check(await until(async () => (await page.locator('[data-labour-asks]:visible').count()) === 1), 'not known: the AI will say');
    await shot('4-ai');
    await press(page.locator('[data-labour-save]:visible'));
    check(await until(async () => (await jobOf(ids.off)).lines[0]?.fils === 25000), 'the AI’s price put', (await jobOf(ids.off)).lines);

    // 4. × — a job without a labour charge: kept so with a part added; «Отменить» brings the place back.
    await open(ids.parts);
    await press(page.locator('[data-labour-off]:visible'));
    check(await until(async () => (await pin.count()) === 0), '× takes the place off');
    check((await jobOf(ids.parts)).off, 'said on the job');
    await press(page.getByRole('button', { name: L === 'ru' ? 'Отменить' : 'Undo' }).first());
    check(await until(async () => (await pin.count()) === 1), '«Отменить» brings it back');

    // 5. The first part brings the charge itself, worded by the AI — parts added one after another.
    await page.evaluate(async (orderId) => {
      const { addItem, ensureLabourLine } = await import('/src/services/estimate.ts');
      const { aiAfterLine } = await import('/src/services/ai.ts');
      for (const titleEn of ['ALTERNATOR', 'ALTERNATOR BELT']) {
        const i = await addItem(orderId, { kind: 'part', block: 'A', titleEn });
        await ensureLabourLine(orderId);
        aiAfterLine(i.id);
      }
    }, ids.parts);
    check(await until(async () => /REPLACE ALTERNATOR & BELT/.test((await jobOf(ids.parts)).lines.at(-1)?.en ?? '')), 'the charge last, in the AI’s words', (await jobOf(ids.parts)).lines);
    check((await pin.count()) === 0 && (await jobOf(ids.parts)).lines.filter((i) => i.kind === 'labor').length === 1, 'one labour charge');
    await wait(400);
    await shot('5-parts');

    // 6. A job of a service alone: the place under it.
    await open(ids.service);
    check((await pin.count()) === 1, 'a service alone: the place under it');
    const at = await page.evaluate(() => {
      const y = (s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).at(-1)?.getBoundingClientRect();
      return { line: y('[data-line]')?.top, pin: y('[data-labour-pin]')?.top, lineX: y('[data-line]')?.left, pinX: y('[data-labour-pin]')?.left, wide: document.documentElement.scrollWidth - innerWidth };
    });
    check(at.pin > at.line && Math.abs(at.pinX - at.lineX) < 1 && at.wide <= 0, 'below the lines, in their column', at);
    await shot('6-service');
  } catch (e) {
    errors.push(String(e));
    await shot('error').catch(() => undefined);
  }
  await browser.close();
  console.log(errors.length ? `\nFAILED ${errors.length}\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
