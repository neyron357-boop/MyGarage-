const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.147 — «Новая запись» (the owner 31/12: «Номер 13 вариант 2» — «Одна строка», «Номер 14 вариант 1» — «Как в банке»): the day, how it was
 * paid, the receipt and the category are four rows of one kind. The category is offered with why («60.00 обычно топливо») and changed by
 * one tap; under «Наличные» — what stays in the cash box, orange when it is short; the receipt — a small picture, to look at and to take off.
 *   node e2e/v1147.cjs [base]        ONLY=390ru|390en|320|desk — one of them
 * Shots — test-results/v1147/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1147');
const SCREENS = [
  { name: '390ru', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { out: /^Расход$/, in: /^Приход$/, fuel: 'Топливо', why: '60.00 обычно топливо', was: '«Бензин» — как раньше', left: 'в кассе останется 340.00', now: 'в кассе 400.00', short: 'в кассе не хватает 600.00', own: 'Свои', today: 'Сегодня', yesterday: 'Вчера', undo: 'Отменить', what: 'За что', ai: 'ИИ сам', view: 'Посмотреть чек' },
  en: { out: /^Expense$/, in: /^Income$/, fuel: 'Fuel', why: '60.00 is usually fuel', was: '“Бензин” — as before', left: '340.00 left in the till', now: '400.00 in the till', short: '600.00 short in the till', own: 'Own money', today: 'Today', yesterday: 'Yesterday', undo: 'Undo', what: 'What for', ai: 'AI picks', view: 'View the receipt' },
};
const failed = [];

async function launch() {
  for (const how of [{}, { executablePath: '/opt/pw-browsers/chromium' }, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = async (loc) => (await loc.scrollIntoViewIfNeeded(), S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => (await wait(450), page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) }));
  const sheet = page.locator('.mantine-Modal-content:has([data-entry-save])');
  const cat = sheet.locator('[data-cat-row]');
  const way = sheet.locator('[data-way-row]');
  const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
  const sum = (v) => sheet.locator('.money-big input').fill(v);
  const wayOf = async (m) => {
    if ((await sheet.locator('[data-way-block="shut"]').count()) === 1) await press(way), await wait(450);
    await press(sheet.locator(`.fold[data-open] [data-way="${m}"]`));
    await wait(450);
  };
  const catOf = async (code) => {
    await press(cat);
    await wait(450);
    await press(sheet.locator(`[data-cat="${code}"]`));
    await wait(450);
  };
  const open = async (kind) => {
    await page.locator('.mantine-Modal-content').first().waitFor({ state: 'detached' }).catch(() => undefined);
    await press(page.getByRole('button', { name: kind }).locator('visible=true').first());
    await sheet.waitFor();
    await wait(700);
  };
  const save = async () => {
    await press(sheet.locator('[data-entry-save]'));
    await sheet.waitFor({ state: 'detached' });
    await wait(300);
  };
  const last = () =>
    page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const cats = Object.fromEntries((await db.expenseCategories.toArray()).map((c) => [c.id, c.code]));
      const list = (await db.expenses.toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-2);
      return list.map((e) => ({ cat: cats[e.categoryId], sum: e.amountFils, way: e.method, note: e.note, date: e.date, ai: e.catAi, split: !!e.splitId })).reverse();
    });
  const fits = (what) =>
    sheet
      .evaluate((root) => {
        const bad = [];
        for (const b of root.querySelectorAll('button.entry-line, .entry-way, .entry-act, .entry-day-input, .entry-lines .chip')) {
          if (!b.offsetParent || b.closest('[inert]')) continue;
          const r = b.getBoundingClientRect();
          if (r.left < 0 || r.right > innerWidth || b.scrollWidth > b.clientWidth + 1) bad.push([b.className, b.textContent.slice(0, 30), Math.round(r.left), Math.round(r.right), b.scrollWidth, b.clientWidth]);
          if (r.height < 43.5 && !document.documentElement.classList.contains('desk')) bad.push(['low', b.textContent.slice(0, 30), r.height]);
        }
        return bad;
      })
      .then((bad) => check(!bad.length, `${what}: nothing is cut, 44 pt under the finger`, bad));
  try {
    await page.goto(BASE + '#/', { timeout: 60000 });
    await wait(1200);
    await page.evaluate(async () => {
      const { saveCategory } = await import('/src/services/settings.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { setOpeningBalances } = await import('/src/services/ledger.ts');
      const { db } = await import('/src/db/db.ts');
      const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
      for (const [code, nameRu, nameEn] of [['c_fuel', 'Топливо', 'Fuel'], ['c_road', 'Доставка и эвакуатор', 'Delivery and recovery'], ['c_tea', 'Вода и кофе', 'Water and coffee']]) await saveCategory({ id: `cat:demo:${code}`, code, nameRu, nameEn, monthlyLimitFils: 0, active: true });
      const id = Object.fromEntries((await db.expenseCategories.toArray()).map((c) => [c.code, c.id]));
      const today = dubaiDate();
      for (const [code, ago, aed, note] of [['c_fuel', 2, 60, 'Бензин'], ['c_fuel', 4, 60, 'Бензин'], ['c_fuel', 7, 60, 'Бензин'], ['c_road', 3, 150, 'Эвакуатор'], ['c_road', 6, 150, 'Эвакуатор'], ['c_road', 9, 150, 'Эвакуатор'], ['parts', 1, 150, 'Лампа']]) await addExpense({ date: shiftDay(today, -ago), categoryId: id[code], amountFils: aed * 100, vatFils: 0, method: 'cash', note });
      // (400.00 in the box now: 1,180 at the start, 780 spent)
      await setOpeningBalances(118000, 0);
    });
    await page.goto(BASE + '#/money?tab=ledger');
    await wait(1200);
    await page.evaluate(async () => (await import('/src/services/ai.ts')).setAiTransport(() => new Promise(() => {})));

    // 1. As it opens: four rows; no category is taken, the AI asks what for; the cash as it is.
    await open(w.out);
    check((await cat.getAttribute('data-cat-row')) === 'ai' && (await text(cat)).includes(w.ai), 'nothing typed: «ИИ сам», no category by itself', await text(cat));
    check((await text(way)).includes(w.now), 'nothing typed: the cash in the box as it is', await text(way));
    check((await sheet.locator('.entry-lines .chip:visible').count()) === 0, 'no field of chips: the rows are closed');
    await shot('1-open');
    await fits('as it opens');
    if (!S.desk) check((await sheet.locator('.entry-lines > *').evaluateAll((l) => l.slice(1).every((x) => getComputedStyle(x).borderTopWidth !== '0px'))), 'a hairline between every two rows');

    // 2. The sum alone: the category and why; what stays in the box.
    await sum('60');
    await wait(300);
    check((await text(cat)).includes(w.fuel) && (await text(cat)).includes(w.why), '60.00 — fuel, and why', await text(cat));
    check((await text(way)).includes(w.left), 'what stays in the box', await text(way));
    await page.evaluate(() => document.activeElement?.blur());
    await shot('2-sum');
    await sum('150');
    await wait(300);
    check((await cat.getAttribute('data-cat-row')) === 'ai', 'a sum that went two ways offers nothing', await text(cat));
    await sum('1000');
    await wait(300);
    check((await text(way)).includes(w.short) && (await way.locator('[data-warn]').count()) === 1, 'more than there is: orange before the button', await text(way));
    check(await sheet.locator('[data-entry-save] .mantine-Button-label').evaluate((x) => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().left >= x.closest('button').getBoundingClientRect().left + 4), 'the button’s words are whole');
    await page.evaluate(() => document.activeElement?.blur());
    await shot('3-short');
    await sum('60');

    // 3. The ways in their place; one picked — the row is back.
    await press(way);
    await wait(450);
    check((await sheet.locator('.entry-seg [data-way]').count()) === 3 && (await sheet.locator('.entry-ways .chip[data-way]').count()) === 3, 'three ways side by side, the rare ones under them');
    await shot('4-ways');
    await fits('the ways');
    await press(sheet.locator('.entry-ways [data-way="outside"]'));
    await wait(450);
    check((await way.getAttribute('data-way-row')) === 'outside' && (await text(way)).includes(w.own), '«Свои» — not from the box', await text(way));
    await wayOf('card');
    check((await way.getAttribute('data-way-row')) === 'card' && !(await text(way)).includes('340'), 'by card: the cash is not said', await text(way));

    // 4. The receipt: a small picture, looked at, taken off — and back.
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 300;
      c.height = 400;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 300, 400);
      g.fillStyle = '#222';
      g.font = '32px sans-serif';
      g.fillText('TEST FUEL', 60, 80);
      g.fillText('60.00', 100, 220);
      return c.toDataURL('image/png').split(',')[1];
    });
    await sheet.locator('[data-receipt-row] input[type="file"]').setInputFiles({ name: 'r.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await sheet.locator('[data-receipt-shot] img').waitFor();
    await shot('5-receipt');
    await fits('with a receipt');
    await press(sheet.getByRole('button', { name: w.view }));
    await page.locator('.viewer').waitFor();
    await shot('5a-view');
    await (S.desk ? page.keyboard.press('Escape') : press(page.locator('.viewer button[aria-label]').first()));
    await page.locator('.viewer').waitFor({ state: 'detached' }).catch(() => undefined);
    await wait(400);
    check(await sheet.isVisible(), 'the picture closed: the sheet is there as it was');
    await press(sheet.locator('[data-receipt-drop]'));
    check((await sheet.locator('[data-receipt-row="off"]').count()) === 1, '«×» takes the receipt off');
    await press(page.locator('.mantine-Notification-root').getByRole('button', { name: w.undo }));
    await sheet.locator('[data-receipt-row="on"]').waitFor();
    check(true, '«Отменить» puts it back');

    // 5. All the categories in their place; another one — by one tap; what is written is what is seen.
    await press(cat);
    await wait(1000);
    const under = await sheet.evaluate((x) => [...x.querySelectorAll('.entry-cats .chip')].at(-1).getBoundingClientRect().bottom - x.querySelector('.sheet-footer').getBoundingClientRect().top);
    check(under <= 0 || S.h < 700, 'the last of them is not under the button', under);
    const order = await sheet.locator('.entry-cats [data-cat]').evaluateAll((l) => l.map((x) => x.dataset.cat));
    check(order.length === 14 && order.slice(0, 4).join() === 'parts,consumables,tools,salaries' && order.includes('c_tea'), 'all of them, his own too, in the order they always have', order);
    await shot('6-cats');
    await fits('the categories');
    await press(sheet.locator('[data-cat="c_road"]'));
    await wait(450);
    check((await cat.getAttribute('data-cat-row')) === 'c_road' && (await cat.getAttribute('data-cat-guess')) === null, 'picked by hand: no word of the app under it', await text(cat));
    await save();
    let e = (await last())[0];
    check(e.cat === 'c_road' && e.way === 'card' && e.sum === 6000, 'written as seen', e);
    check((await page.evaluate(async () => (await import('/src/db/db.ts')).db.media.filter((m) => m.slot === 'receipt').count())) >= 1, 'with the receipt’s photo');

    // 6. «ИИ сам» with nothing to go by: the field is right there and takes the finger.
    await open(w.out);
    await sum('75');
    await press(sheet.locator('[data-entry-save]'));
    await wait(400);
    check(await sheet.locator('[data-entry-what]').evaluate((x) => x === document.activeElement), 'nothing to go by: «За что» has the focus');
    await shot('7-what');
    const box = await sheet.locator('[data-entry-what]').boundingBox();
    const foot = await sheet.locator('.sheet-footer').boundingBox();
    check(box.y > 0 && box.y + box.height <= foot.y + 1, 'and it is over the button', [box, foot]);
    await sheet.locator('[data-entry-what]').fill('Бензин');
    await wait(300);
    check((await text(cat)).includes(w.was), 'words the garage had: the category, and why', await text(cat));
    await sheet.locator('[data-entry-what]').fill('Visa renewal');
    await wait(300);
    check((await cat.getAttribute('data-cat-row')) === 'ai', 'new words: the AI’s');
    await sum('60');
    await wait(300);
    check((await cat.getAttribute('data-cat-row')) === 'ai', 'words are stronger than the sum');
    // The day before, by the row.
    await press(sheet.locator('button.entry-day-input'));
    await wait(600);
    await shot('8-day');
    const y = await page.evaluate(async () => {
      const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
      return shiftDay(dubaiDate(), -1);
    });
    // (on the first of a month yesterday is in the month before)
    if (y.slice(8) >= '28' && (await page.evaluate(async () => (await import('/src/domain/dates.ts')).dubaiDate().slice(8))) === '01') {
      await press(page.locator('.mantine-DatePickerInput-calendarHeaderControl[data-direction="previous"]').locator('visible=true').first());
      await wait(300);
    }
    await press(page.locator('.mantine-DatePickerInput-day:not([data-outside])').filter({ hasText: new RegExp(`^${Number(y.slice(8))}$`) }).locator('visible=true').first());
    await wait(500);
    check((await text(sheet.locator('.entry-day'))).includes(w.yesterday), 'the day picked is on the row', await text(sheet.locator('.entry-day')));
    await save();
    e = (await last())[0];
    check(e.cat === 'other' && e.ai === 'wait' && e.note === 'Visa renewal' && e.date === y, 'left to the AI, of yesterday', e);

    // 7. In parts, on credit: as before, in their row.
    await open(w.out);
    await sum('100');
    await catOf('tools');
    await wayOf('parts');
    const credit = sheet.locator('[data-split-rest="credit"]');
    await credit.waitFor();
    await sheet.locator('[data-split-rows] input').first().fill('40');
    await wait(300);
    check((await text(sheet.locator('[data-box-left]'))).includes('300.00'), 'in parts: only its cash leaves the box', await text(sheet.locator('[data-box-left]')));
    await shot('9-parts');
    await fits('in parts');
    await press(sheet.locator('[data-entry-save]'));
    await sheet.locator('[data-entry-missing="owed"]').waitFor();
    await press(sheet.locator('.entry-ways [data-way="card"]').first());
    await wait(200);
    await press(sheet.locator('.entry-ways [data-way="credit"]').first());
    await wait(300);
    await save();
    const two = await last();
    check(two.every((x) => x.split && x.cat === 'tools') && two.reduce((s, x) => s + x.sum, 0) === 10000 && two.map((x) => x.way).sort().join() === 'card,cash', 'two ways — two parts of one', two);

    // 8. «Долги»: whom, no credit and no parts; the sum guessed never offers it.
    await open(w.out);
    await sum('80');
    await catOf('debts');
    check((await sheet.locator('[data-debt-out]').count()) === 1, '«Долги» — whom it is given back to');
    await press(way);
    await wait(450);
    check((await sheet.locator('.entry-ways [data-way="credit"], .entry-ways [data-way="parts"]').count()) === 0, 'a debt is not given back on credit');
    await shot('10-debts');
    await press(sheet.locator('.entry-seg [data-way="cash"]'));
    await page.keyboard.press('Escape');
    await wait(400);
    // (typed and not saved: asked — closed anyway)
    const ask = page.locator('.mantine-Modal-content').locator('visible=true').last().getByRole('button');
    if (await sheet.count()) await ask.filter({ hasText: /Закрыть|Close|Не сохранять|Discard/ }).first().click().catch(() => undefined);
    await wait(500);
    if (await sheet.count()) await page.reload(), await wait(1500);

    // 9. Money in: the same rows, its own categories.
    await open(w.in);
    await sum('500');
    await wait(200);
    check((await sheet.locator('[data-cat-row], [data-receipt-row]').count()) === 0 && (await sheet.locator('[data-income]').count()) >= 4, 'money in: the day and the way, its own chips');
    await wayOf('transfer');
    await shot('11-income');
    await fits('money in');
    await save();
    const got = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.incomes.toArray()).map((i) => [i.amountFils, i.method]));
    check(got.length === 1 && got[0].join() === '50000,transfer', 'money in is written by its way', got);
  } catch (e) {
    failed.push(`[${S.name}] ${e.message}`);
    say.push(`✗ [${S.name}] ${e.message.slice(0, 700)}`);
    await shot('error').catch(() => undefined);
  }
  check(!errors.length, 'no errors in the console', errors);
  await ctx.close();
  console.log(say.join('\n'));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) await screen(browser, S);
  await browser.close();
  console.log(failed.length ? `\nFAILED: ${failed.length}` : '\nall passed');
  process.exit(failed.length ? 1 : 0);
})();
