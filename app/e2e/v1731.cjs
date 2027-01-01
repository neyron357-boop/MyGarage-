// v1.73.1 — дизайн. Только демо в отдельном контексте. Никаких отправок или платежей.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const base = process.env.BASE_URL || 'http://localhost:5173/';
const out = path.join(__dirname, '../test-results/v1731');

async function check(browser, width) {
  const phone = width === 390;
  const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone, locale: 'ru-RU' });
  await context.addInitScript(() => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.lang', 'ru');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.setDefaultNavigationTimeout(150000);
  const root = phone ? page.locator('.screen[data-role="top"]') : page.locator('.page-shell:visible').first();
  const wait = () => page.waitForTimeout(850);
  const go = async route => {
    await page.evaluate(r => { location.hash = '#/' + r; }, route);
    await wait();
  };
  const shot = async name => {
    await page.screenshot({ path: path.join(out, width + '-' + name + '.png') });
    console.log(width, name);
  };
  const fits = async loc => {
    await loc.first().waitFor();
    assert.deepEqual(await loc.evaluateAll(els => els.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent)), []);
  };
  const fitsButton = async loc => {
    await fits(loc);
    assert.ok(await loc.evaluateAll(labels => labels.every(label => {
      const button = label.closest('button').getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      return text.left >= button.left && text.right <= button.right;
    })));
  };
  const hit44 = async loc => {
    // («Зам» says its word at the top for a few seconds, v1.82 — over whatever is there)
    await page.locator('.zam-says').waitFor({ state: 'detached', timeout: 20000 });
    assert.equal(await loc.evaluate(el => {
      const b = el.getBoundingClientRect();
      const x = b.left + b.width / 2;
      const y = b.top + b.height / 2;
      return [[0, -21.5], [0, 21.5], [-21.5, 0], [21.5, 0]]
        .every(([dx, dy]) => el.contains(document.elementFromPoint(x + dx, y + dy)));
    }), true);
  };
  // The Money Tracker's export (v1.118: the buttons of «Отчёты» before): every button's words inside it, the accountant's CSV too.
  const exportFits = async name => {
    await go('money/tracker');
    await root.locator('[data-fin-export-open]').click();
    const sheet = page.locator('[data-fin-export]');
    await sheet.locator('[data-fin-csv]:not([disabled])').waitFor();
    await wait();
    await sheet.locator('[data-fin-csv]').scrollIntoViewIfNeeded();
    await fitsButton(sheet.locator('.mantine-Button-label'));
    await fits(sheet.locator('.action-tile > span'));
    if (name) await shot(name);
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    await wait();
  };
  await page.goto(base);
  const ids = await page.evaluate(async () => {
    await (await import('/src/services/demo.ts')).loadDemoData();
    const { db } = await import('/src/db/db.ts');
    const [supplier] = await db.suppliers.toArray();
    await db.suppliers.update(supplier.id, { name: 'NORTHWIND INDUSTRIAL AUTOMOTIVE SPARE PARTS TRADING COMPANY LLC BRANCH TWO' });
    const { initialsOf } = await import('/src/ui/components.tsx');
    for (const [name, want] of [['A', 'A'], ['طارق علي', 'طع'], ['🦊', ''], ['👩🏽‍💻 Priya', 'P'], ['🦊Fox', 'F']]) {
      if (initialsOf(name) !== want) throw Error('initials: ' + name);
    }
    return Object.fromEntries((await db.orders.toArray()).map(o => [o.number, o.id]));
  });
  await page.reload();
  await wait();
  if (phone) {
    for (const w of [375, 390, 430, 320]) {
      await page.setViewportSize({ width: w, height: 844 });
      await go('orders/' + ids[357]);
      const pill = root.locator('.phase-state-says');
      await fits(pill);
      assert.match(await pill.innerText(), /\d{1,2}:\d{2}/);
      await shot('appointment-' + w);
    }
    await go('parts?tab=suppliers');
    await fitsButton(root.locator('.suppliers-actions .mantine-Button-label'));
    await hit44(root.locator('.scroll-tabs > button[aria-selected=true]').first());
    await shot('narrow-suppliers');
    await exportFits('narrow-export');
    for (const w of [375, 320]) {
      await page.setViewportSize({ width: w, height: 844 });
      await go('parts?tab=suppliers');
      await fitsButton(root.locator('.suppliers-actions .mantine-Button-label'));
      await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLang('en'));
      await wait();
      await fitsButton(root.locator('.suppliers-actions .mantine-Button-label'));
      await exportFits();
      await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLang('ru'));
      await wait();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await go('search?q=масло');
    await fits(root.locator('.search-job-meta > span:first-child'));
    await hit44(root.locator('.search-clear').first());
    await shot('search');
    await go('orders/' + ids[356]);
    // (v1.108: the car is in the head — its customer's name takes a touch of 44 pt: its line and the plate under it)
    assert.ok(await root.locator('[data-job-customer]').first().evaluate(el => {
      const b = el.getBoundingClientRect();
      const x = b.left + b.width / 2;
      let n = 0;
      for (let y = b.top - 30; y < b.bottom + 50; y += 1) if (el.contains(document.elementFromPoint(x, y))) n += 1;
      return n >= 44;
    }));
    for (const [i, type] of ['service', 'part'].entries()) {
      await root.locator('.job-lines .list-row.clickable').nth(i).click();
      const sheet = page.getByRole('dialog').last();
      await sheet.locator('.line-title-read').waitFor();
      await wait();
      // v1.150: a service's warranty is in «Ещё» of its card
      if (type === 'service') {
        await sheet.locator('.svc-more-row').click();
        await wait();
        assert.equal(await sheet.locator('[data-group=warranty] [data-detail-chip]').count(), 5);
        await shot(type);
        await sheet.locator('.svc-more-row').click();
        await wait();
      } else {
        // v1.160: a part's kind and warranty — a tap on the line under its name
        await sheet.locator('[data-part-words]').click();
        await wait();
        assert.equal(await sheet.locator('[data-group=kind]').count(), 1);
        assert.ok(await sheet.locator('.detail-warranty').isVisible());
        await shot(type);
      }
      await sheet.locator('.line-name-input').click();
      assert.equal(await sheet.locator('.line-name-input').evaluate(e => document.activeElement === e), true);
      await sheet.getByRole('button', { name: 'Закрыть', exact: true }).click();
      await wait();
    }
  } else {
    await go('money');
    const tabs = root.getByRole('tab');
    await tabs.first().focus();
    for (const [key, label] of [['ArrowRight', 'Касса'], ['End', 'Долги'], ['Home', 'Учёт']]) {
      await page.keyboard.press(key);
      await wait();
      assert.equal(await root.getByRole('tab', { selected: true }).first().innerText(), label);
    }
    await go('money?tab=debts&side=owe');
    assert.ok(await root.locator('[data-side=owe] .debts-col-head[data-current]').isVisible());
    await shot('debts');
    await go('notify');
    await shot('notify');
    await go('money/papers');
    assert.ok((await root.locator('.papers-actions').boundingBox()).width <= 420);
    await shot('papers');
  }
  await go('money/payments');
  if (!phone) assert.ok((await root.locator('.month-field').boundingBox()).width < 300);
  await shot('payments');
  await go('orders/' + ids[351]);
  await root.getByRole('button', { name: /^Оплата/ }).last().click();
  const amount = page.getByRole('dialog').locator('.money-big input').first();
  if (phone) await page.setViewportSize({ width: 320, height: 700 });
  await amount.fill('1,240.00');
  await amount.blur();
  assert.equal(await amount.inputValue(), '1,240.00');
  await amount.fill('105000.25');
  assert.equal(await amount.inputValue(), '105000.25');
  await amount.blur();
  assert.equal(await amount.inputValue(), '105,000.25');
  await wait();
  await fits(amount);
  await shot('amount');
  assert.deepEqual(errors, []);
  await context.close();
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome' });
  try {
    for (const width of [390, 1440]) await check(browser, width);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
