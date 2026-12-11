const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.70 — the PC audit of 11/12, packages 5 and 9 (demo data only; a PC 1440×900, Russian, then English):
 * - Ф2: «Деньги одним взглядом» — «Пришло за <месяц>», «Ушло» with no minus;
 * - Ф3, Ф4: «Учёт» — the columns «Способ» and «Остаток в кассе», every day of this year by its weekday;
 * - Ф5: the cash box — «Остаток при закрытии DD/MM» or «Начальный остаток», not «После закрытия»;
 * - Ф7: «Отчёты» — «Прибыль», percents «47 %»;
 * - Д1, Д2: the board's list — «Статус», «Нужна цена · N строк»;
 * - К1, К3, К5: «Последний визит», the car's colour in the interface's words, «Новый поставщик», «Запчасти»;
 * - О1: the board is «Доска»;
 * - Г11, Т1: English — “ ” quotes, no «In work», «Car to come», «On credit» for a customer's debt.
 * Packages 3, 6, 7 (a PC only — the phone is checked as it was at the end):
 * - Г7, О5, Р5, Р6: no finger words on a PC («Добавить фото VIN», «Из файла», no «Виброотклик», no «Диагностика iPhone»);
 * - З1, М3: the job's status on a line of its own under the car, whole; З8: the steps named, «Цена · дальше: Ждём»;
 * - З9: the rare actions under «Ещё · N», «Удалить» last; З5: a line's right click — «Открыть · Добавить цену · Выбрать ·
 *   В корзину» (with «Отменить»); Т2: the line under the mouse tinted; З6: a crossed bell on a quiet job;
 * - З4: the buttons under the mouse end before a told line's sum; З7: «VAT …» under «Итого» after the invoice;
 * - Л2: «Печать» in the PDF viewer, room under the last page; Л1: a window opens not on its «×», «×» — «Закрыть»;
 * - М1: Ctrl + Z and Ctrl + Shift + ← → in «Клавиши»; М4, О2: the secondary grey 78 %; О3: the board's steps scroll;
 *   О4: the menu is solid.
 * Screenshots — test-results/v170/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v170.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v170');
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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const go = async (route, wait = 1500) => {
      await page.goto(BASE + '#' + route);
      await page.waitForTimeout(wait);
    };
    await page.goto(BASE + '#/');
    await page.waitForTimeout(800);
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    // A job with a line without a price: «Нужна цена · 1 строка».
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { createOrder } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const v = (await db.vehicles.toArray()).find((x) => x.plate.number === '7720');
      const o = await createOrder({ customerId: v.customerId, vehicleId: v.id, complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BUMPER', qty: 1 });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'REAR BUMPER', qty: 1 });
    });

    // О1, Д1, Д2 — the board
    await go('/', 2500);
    const title = await page.locator('.desk-bar h1, .desk-bar .desk-bar-title, h1').first().innerText();
    check(/Доска/.test(title), `О1: the board's title — «${title}»`);
    const cards = await page.locator('body').innerText();
    check(/Нужна цена · 2 строки/.test(cards), 'Д1: «Нужна цена · 2 строки» on the card');
    await page.getByRole('button', { name: 'Список' }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    const heads = await page.locator('thead th').allInnerTexts();
    check(heads.some((h) => /Статус/.test(h)) && !heads.some((h) => /^Шаг$/.test(h.trim())), `Д2: the column «Статус» (${heads.join(' | ')})`);
    await shot('01-board-list');

    // Ф2, Ф3, Ф4 — «Деньги» and «Учёт»
    await go('/money', 2500);
    const glance = await page.locator('[data-money-glance]').innerText();
    check(/Пришло\s*за [а-я]+/.test(glance) && /Ушло\s*за [а-я]+/.test(glance) && !/месяц/.test(glance), `Ф2: «Пришло за …», «Ушло за …» (${glance.replace(/\s+/g, ' ').slice(0, 160)})`);
    const out = await page.locator('[data-glance="out"] .money-glance-value').innerText();
    check(!/[−-]/.test(out), `Ф2: «Ушло» with no minus («${out}»)`);
    const bookHeads = await page.locator('thead th').allInnerTexts();
    check(bookHeads.some((h) => /Способ/.test(h)) && bookHeads.some((h) => /Остаток в кассе/.test(h)), `Ф3: «Способ» and «Остаток в кассе» (${bookHeads.join(' | ')})`);
    const days = await page.locator('tr.dt-group').allInnerTexts();
    const thisYear = days.filter((d) => !/\d{2}\/\d{2}\/\d{4}/.test(d) && !/Сегодня|Вчера/.test(d));
    check(thisYear.length > 0 && thisYear.every((d) => /понедельник|вторник|среда|четверг|пятница|суббота|воскресенье/i.test(d)), `Ф4: every day by its weekday (${thisYear.slice(0, 4).map((d) => d.split('\n')[0]).join(' · ')})`);
    await shot('02-money-book');

    // Ф5 — the cash box
    await go('/money?tab=cash', 2000);
    const cash = await page.locator('.kv-rows').first().innerText();
    check(/Остаток при закрытии \d{2}\/\d{2}|Начальный остаток/.test(cash) && !/После закрытия/.test(cash), `Ф5: «${cash.split('\n')[0]}»`);
    await shot('03-cash');

    // Ф7 — «Отчёты»
    await go('/reports', 2500);
    const rep = await page.locator('body').innerText();
    check(/Прибыль/.test(rep) && !/Валовая прибыль/.test(rep), 'Ф7: «Прибыль», no «Валовая прибыль»');
    check(!/\d%/.test(rep.replace(/\d+ %/g, '')), 'Г10: percents with a space («47 %»)');
    await shot('04-reports');

    // К1, К3, К5
    await go('/customers', 2000);
    const ch = await page.locator('thead th').allInnerTexts();
    check(ch.some((h) => /Последний визит/.test(h)), `К1: «Последний визит» (${ch.join(' | ')})`);
    const car = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      return (await db.vehicles.toArray()).find((x) => x.color === 'White')?.id;
    });
    await go(`/vehicles/${car}`, 2000);
    const vp = await page.locator('body').innerText();
    check(/Белый/.test(vp) && !/\bWhite\b/.test(vp), 'К3: the colour — «Белый», not «White»');
    await shot('05-car');
    await go('/parts?tab=suppliers', 2000);
    const sp = await page.locator('body').innerText();
    check(/Новый поставщик/.test(sp), 'К5: «Новый поставщик»');
    const sh = await page.locator('thead th').allInnerTexts();
    check(sh.some((h) => /^Запчасти$/.test(h.trim())), `К5: the column «Запчасти» (${sh.join(' | ')})`);

    // Package 6 — words of touches on a PC (Г7, О5, Р5, Р6)
    const jobId = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const v = (await db.vehicles.toArray()).find((x) => x.plate.number === '7720');
      return (await db.orders.where('vehicleId').equals(v.id).toArray()).sort((a, b) => b.number - a.number)[0].id;
    });
    await go(`/orders/${jobId}`, 2500);
    const vinChip = page.locator('button.vin-chip').first();
    const vinLabel = await vinChip.getAttribute('aria-label');
    check(vinLabel === 'Добавить фото VIN' && /Добавить/.test(await vinChip.innerText()), `Г7: the empty VIN chip — «${vinLabel}» · «${(await vinChip.innerText()).replace(/\s+/g, ' ')}»`);
    const mulkiyaLabel = await page.locator('button.vin-chip').nth(1).getAttribute('aria-label');
    check(mulkiyaLabel === 'Добавить Mulkiya', `Г7: the empty Mulkiya chip — «${mulkiyaLabel}»`);
    await shot('08-job-papers');
    await go('/snaps', 2000);
    check((await page.getByRole('button', { name: 'Из файла' }).count()) === 1 && (await page.getByText('Из телефона').count()) === 0, 'Р5: «Снимки» — «Из файла»');
    await go('/more', 2000);
    check((await page.getByText('Виброотклик').count()) === 0, 'О5: no «Виброотклик» on a PC');
    await go('/settings', 2000);
    check((await page.getByText('Диагностика iPhone').count()) === 0, 'Р6: no «Диагностика iPhone» on a PC');
    await go('/money/papers', 2000);
    const papers = await page.locator('body').innerText();
    check(/Добавьте фото или PDF инвойсов/.test(papers) || /Инвойс/.test(papers), 'Г7: the invoices’ empty screen — «Добавьте фото или PDF инвойсов»');
    await go('/parts?tab=suppliers', 2000);
    await page.locator('button', { hasText: 'Новый поставщик' }).first().click();
    await page.locator('[data-card-shot]').waitFor();
    check((await page.locator('[data-card-shot]').innerText()).trim() === 'Добавить визитку', 'Г7: «Добавить визитку»');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // Package 3 — the job on a PC (З1, З4–З9, М3, Т2)
    await go(`/orders/${jobId}`, 2500);
    check((await page.locator('[data-job-car-status] [data-job-status]').count()) === 1 && (await page.locator('.job-car-row-body [data-job-status]').count()) === 0, 'З1: the status on a line of its own under the car');
    const pill = await page.evaluate(() => {
      const b = document.querySelector('[data-job-car-status] [data-job-status]');
      return b && { clip: b.hasAttribute('data-clip'), cut: b.scrollWidth > b.clientWidth + 1, text: b.textContent };
    });
    check(!!pill && pill.clip && !pill.cut, `З1, М3: the status whole — «${pill?.text}»`);
    const asideW = await page.locator('.job-desk-aside').evaluate((e) => e.getBoundingClientRect().width);
    check(asideW >= 359, `З1: the car's column ${Math.round(asideW)} px at 1440`);
    const phaseNow = await page.locator('[data-phase-now]').innerText().catch(() => '');
    check(/дальше:/.test(phaseNow), `З8: «${phaseNow}»`);
    check((await page.locator('.phase-track > span[data-tip]').count()) >= 5, 'З8: each step named under the mouse');
    const more = page.locator('[data-tiles-more]');
    const daily = await page.locator('.job-desk-actions > .action-tiles .action-tile').allInnerTexts();
    check((await more.count()) === 1 && /^Ещё · \d+$/.test((await more.innerText()).trim()) && !daily.some((x) => /Удалить/.test(x)), `З9: «${(await more.innerText().catch(() => '')).trim()}», «Удалить» not among ${daily.length} everyday tiles`);
    await more.click();
    await page.waitForTimeout(500);
    const rare = await page.locator('.job-desk-actions .fold .action-tile').allInnerTexts();
    check(rare.length > 0 && /Удалить/.test(rare[rare.length - 1]), `З9: under «Ещё» — ${rare.map((x) => x.trim()).join(' · ')}`);
    await shot('09-job');
    // З5 — a line's right click: its own menu; О4 — the menu is solid
    const lineOf = (name) => page.locator('.job-lines .list-row', { hasText: name });
    await lineOf('REAR BUMPER').first().locator('.title').click({ button: 'right' });
    const menu = page.locator('.mantine-Menu-dropdown');
    await menu.waitFor();
    const items = (await menu.locator('.mantine-Menu-item').allInnerTexts()).map((x) => x.trim());
    check(['Открыть', 'Добавить цену', 'Не подтверждена', 'Выбрать', 'В корзину'].every((w) => items.includes(w)) && items[items.length - 1] === 'В корзину', `З5: the line's menu — ${items.join(' · ')}`);
    const look = await menu.evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, blur: getComputedStyle(e).backdropFilter }));
    check(look.bg === 'rgb(255, 255, 255)' && (!look.blur || look.blur === 'none'), `О4: the menu is solid (${look.bg}, ${look.blur})`);
    await shot('10-line-menu');
    await menu.locator('.mantine-Menu-item', { hasText: 'В корзину' }).click();
    await page.waitForTimeout(800);
    check((await lineOf('REAR BUMPER').count()) === 0, 'З5: «В корзину» — the line is gone');
    await page.locator('.mantine-Notification-root button', { hasText: 'Отменить' }).first().click();
    await page.waitForTimeout(1000);
    check((await lineOf('REAR BUMPER').count()) === 1, 'З5: «Отменить» — the line is back');
    await lineOf('FRONT BUMPER').first().locator('.title').click({ button: 'right' });
    await page.locator('.mantine-Menu-dropdown .mantine-Menu-item', { hasText: 'Выбрать' }).click();
    await page.waitForTimeout(600);
    const picking = page.locator('[data-pick-cancel], .sticky-bar button:has-text("Отмена")').first();
    check(await picking.isVisible().catch(() => false), 'З5: «Выбрать» from the menu starts picking');
    await picking.click().catch(() => {});
    await page.waitForTimeout(400);
    // Т2 — the line under the mouse tinted
    await lineOf('FRONT BUMPER').first().locator('.title').hover();
    await page.waitForTimeout(300);
    const tint = await lineOf('FRONT BUMPER').first().evaluate((e) => getComputedStyle(e).backgroundColor);
    check(tint !== 'rgba(0, 0, 0, 0)' && tint !== 'transparent', `Т2: the line under the mouse — ${tint}`);
    // З6 — «Тихо» said on the job: a crossed bell by its number
    await page.evaluate(async (id) => (await import('/src/services/notify.ts')).setJobQuiet(id, true), jobId);
    await page.waitForTimeout(900);
    const bell = page.locator('[data-job-quiet] [role="img"]');
    check((await bell.count()) === 1 && (await bell.getAttribute('aria-label')) === 'Об этой машине не напоминаем', 'З6: a crossed bell by the job’s number');
    await shot('11-job-quiet');
    await page.evaluate(async (id) => (await import('/src/services/notify.ts')).setJobQuiet(id, false), jobId);
    // З4 — a line the customer has heard of: the buttons under the mouse end before its sum
    const told = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      for (const i of await db.items.toArray()) {
        if (i.approvalState !== 'pending' || !(i.unitPriceFils > 0)) continue;
        const o = await db.orders.get(i.orderId);
        if (o && !['closed', 'cancelled'].includes(o.stage)) return o.id;
      }
      return null;
    });
    if (told) {
      await go(`/orders/${told}`, 2500);
      const row = page.locator('.job-lines .list-row:has(> .money):has(> .row-hover)').first();
      if (await row.count()) {
        await row.locator('.title').hover();
        await page.waitForTimeout(300);
        const geo = await row.evaluate((r) => {
          const h = r.querySelector(':scope > .row-hover').getBoundingClientRect();
          const m = r.querySelector(':scope > .money').getBoundingClientRect();
          return { strip: Math.round(h.right), sum: Math.round(m.left) };
        });
        check(geo.strip <= geo.sum + 1, `З4: the buttons under the mouse end before the sum (${JSON.stringify(geo)})`);
        await shot('12-told-line');
      } else console.log('(З4: no told line with buttons under the mouse on that job)');
    } else console.log('(З4: no line awaiting an answer in the demo)');
    // З7 — the VAT under the total after the invoice
    const invJob = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const inv = (await db.invoices.toArray()).find((i) => i.type !== 'credit_note' && i.status === 'issued' && i.vatFils > 0);
      return inv?.orderId ?? null;
    });
    check(!!invJob, 'З7: a job with an invoice in the demo');
    if (invJob) {
      await go(`/orders/${invJob}`, 2500);
      const totals = await page.locator('.list-row').filter({ has: page.locator('.title', { hasText: /^Итого$/ }) }).allInnerTexts();
      check(totals.some((x) => /VAT\s+\d/.test(x)), `З7: «VAT …» under «Итого» after the invoice (${totals.map((x) => x.replace(/\s+/g, ' ')).join(' | ')})`);
      await shot('13-job-invoice');
      // Л2 — «Печать» in the PDF viewer, room under the last page
      await page.evaluate(async (id) => {
        const d = await import('/src/services/documents.ts');
        d.viewPdf(d.quotationPdf(id));
      }, invJob);
      await page.locator('[data-pdf-print]').waitFor({ timeout: 20000 });
      await page.waitForTimeout(1200);
      const printName = await page.locator('[data-pdf-print]').getAttribute('aria-label');
      const pad = await page.locator('.pdfv-pages').evaluate((e) => parseFloat(getComputedStyle(e).paddingBottom));
      check(printName === 'Печать' && pad >= 84, `Л2: «${printName}» beside «Сохранить», ${pad} px under the last page`);
      await shot('14-pdf');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
    }

    // Package 7 — М4, О2: the secondary grey; Л1, М1: the keys window; О3: the board's steps in a narrow window
    const greys = await page.evaluate(() => ({ label2: getComputedStyle(document.documentElement).getPropertyValue('--app-label-2').trim(), search: getComputedStyle(document.querySelector('.desk-search-btn')).color }));
    check(/0\.78\)$/.test(greys.label2) && /0\.78\)$/.test(greys.search), `М4, О2: the secondary grey ${greys.label2}, «Поиск» ${greys.search}`);
    await go('/', 2000);
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.keyboard.press('Shift+Slash');
    const win = page.getByRole('dialog');
    await win.waitFor();
    await page.waitForTimeout(500);
    const focus = await page.evaluate(() => ({ onClose: !!document.activeElement?.matches?.('.mantine-Modal-close'), tag: document.activeElement?.tagName }));
    const closeName = await win.locator('.mantine-Modal-close').getAttribute('aria-label');
    check(!focus.onClose && closeName === 'Закрыть', `Л1: the window opens not on its «×» (${focus.tag}); «×» — «${closeName}»`);
    const keysText = await win.innerText();
    check(/Отменить последнее действие/.test(keysText) && /Переставить вкладку/.test(keysText) && /\/\s*или\s*Ctrl/.test(keysText), 'М1: Ctrl + Z, Ctrl + Shift + ← →, «/ или Ctrl + K» in «Клавиши»');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    check(await win.isVisible(), 'Л1: Enter does not close the window');
    await shot('15-keys');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.setViewportSize({ width: 860, height: 900 });
    await go('/', 2500);
    const strip = await page.locator('[data-board-steps]').evaluate((s) => {
      const before = { sw: s.scrollWidth, cw: s.clientWidth, ox: getComputedStyle(s).overflowX, anim: getComputedStyle(s).animationName };
      s.scrollLeft = s.scrollWidth;
      const last = s.lastElementChild.getBoundingClientRect();
      const box = s.getBoundingClientRect();
      return { ...before, lastIn: last.right <= box.right + 1 && last.left >= box.left - 1, last: s.lastElementChild.textContent };
    });
    check(strip.ox === 'auto' && strip.lastIn, `О3: the board's steps scroll in a narrow window (${JSON.stringify(strip)})`);
    // (Met with О3: the board's list there — the car's column had no room, the photo lay over «№», the sum was cut.)
    const list = await page.evaluate(() => {
      const dt = document.querySelector('.dlist .dt');
      if (!dt) return null;
      const box = dt.getBoundingClientRect();
      const row = dt.querySelector('tbody tr:not(.dt-group)');
      const cells = [...row.querySelectorAll('td')];
      return { car: Math.round(cells[0].getBoundingClientRect().width), heads: [...dt.querySelectorAll('th')].map((h) => h.textContent.trim()).join(' | '), out: cells.some((c) => c.getBoundingClientRect().right > box.right + 1) };
    });
    check(!!list && list.car >= 100 && !list.out && /Сумма/.test(list.heads), `О3: the board's list in a narrow window (${JSON.stringify(list)})`);
    await page.waitForTimeout(300);
    await shot('16-board-narrow');
    await page.setViewportSize({ width: 1440, height: 900 });

    // Г11, Т1 — English
    await page.evaluate(() => localStorage.setItem('mygarage.lang', 'en'));
    await page.goto(BASE + '#/');
    await page.reload();
    await page.waitForTimeout(2500);
    check(/Board/.test(await page.locator('h1').first().innerText()), 'English: the board is «Board»');
    const en = await page.locator('body').innerText();
    check(!/«|»/.test(en), 'Г11: no «» in the English board');
    check(!/In work|Car to come/.test(en), 'Т1: no «In work», «Car to come»');
    check(/Price needed · 2 lines/.test(en), 'Д1 in English: «Price needed · 2 lines»');
    await shot('06-en-board');
    await go('/money?tab=debts', 2000);
    const debts = await page.locator('body').innerText();
    check(!/On credit/.test(debts.split('\n').filter((l) => /owe/i.test(l)).join('\n')), 'Г11: a customer’s debt is not «On credit»');
    await shot('07-en-debts');
    await ctx.close();

    // The phone as it was (packages 3, 6, 7 are a PC's): iOS's grey, no status line of its own, no «Ещё · N»
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: false });
    await phoneCtx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const ph = await phoneCtx.newPage();
    ph.on('pageerror', (e) => errors.push(`phone page: ${e.message}`));
    await ph.goto(BASE + '#/');
    await ph.waitForTimeout(1500);
    await ph.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    const phJob = await ph.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      return (await db.orders.toArray()).find((x) => !['closed', 'cancelled'].includes(x.stage))?.id;
    });
    await ph.goto(BASE + `#/orders/${phJob}`);
    await ph.waitForTimeout(2500);
    const phone = await ph.evaluate(() => ({
      grey: getComputedStyle(document.documentElement).getPropertyValue('--app-label-2').trim(),
      desk: document.documentElement.classList.contains('desk'),
      ownStatus: !!document.querySelector('[data-job-car-status]'),
      tilesMore: !!document.querySelector('[data-tiles-more]'),
      phaseNow: !!document.querySelector('[data-phase-now]'),
    }));
    check(phone.grey === 'rgba(60, 60, 67, 0.6)' && !phone.desk && !phone.ownStatus && !phone.tilesMore && !phone.phaseNow, `the phone as it was: ${JSON.stringify(phone)}`);
    await ph.screenshot({ path: `${OUT}/17-phone-job.png` });
    await phoneCtx.close();
  } catch (e) {
    errors.push(`script: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
