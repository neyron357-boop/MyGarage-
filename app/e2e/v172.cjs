const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.72 — the owner's note #53 (ZIP 12/12, a PC 1920×1014): «добавить тут под вкладками групп, архивы для каждой группы отдельно.
 * Также заменить кнопку на не подтвержденные на архивировать, чтобы переместились в архив и в глаза не попадали». Every name made up.
 * An iPhone 12 (390×844, touch) and a PC 1920×1014:
 * - a job of two groups (the job's parts): «Выбрать» → a line → «В архив» — it leaves the lines, «Архив · 1» under the tabs, out of
 *   the job's total; «Отменить» — back; again — archived;
 * - «Архив · 1» unfolds — the line under it, pale; the other group's tab — its own archive (none until one of its lines goes there);
 * - in the archive a tap — the line's card: its tile «В архиве» — again «В архив»: the line is back among the lines;
 * - a PC: a right click on a line — «В архив»; the archive unfolded, the mouse on its line — «Вернуть» (twice: it asks).
 * Screenshots — test-results/v172/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v172.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v172');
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

/** A job of two groups: «Основные работы» — a pump, a hose and the labour; «Дополнение» — wiper blades and a bulb. */
async function makeJob(page) {
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { addLineGroup } = await import('/src/services/lineGroups.ts');
    const { syncStage } = await import('/src/services/flow.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'AA', number: String(30000 + Math.floor(Math.random() * 60000)) }, make: 'Kia', model: 'Soul', year: 2015, name: 'Archive Test', phone: '', docLanguage: 'en', complaint: 'Coolant leak', arrivedNow: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', unitPriceFils: 25000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR HOSE', unitPriceFils: 9000 });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 42000 });
    const g = await addLineGroup(o.id, 'parts');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WIPER BLADES', unitPriceFils: 8000, group: g.id });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HEADLIGHT BULB', unitPriceFils: 3000, group: g.id });
    await syncStage(o.id);
    const { db } = await import('/src/db/db.ts');
    const order = await db.orders.get(o.id);
    return { id: o.id, groups: order.lineGroups.map((x) => x.id) };
  });
}

async function state(page, id) {
  return page.evaluate(async (id) => {
    const { db } = await import('/src/db/db.ts');
    const { liveLines } = await import('/src/domain/flow.ts');
    const { itemAmounts } = await import('/src/domain/items.ts');
    const items = await db.items.where('orderId').equals(id).toArray();
    return {
      archived: items.filter((i) => i.unconfirmed === true).map((i) => i.titleEn).sort(),
      gross: liveLines(items).reduce((s, i) => s + itemAmounts(i).gross, 0),
    };
  }, id);
}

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
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page);
    const shot = (name) => page.screenshot({ path: `${OUT}/phone-${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const settle = (ms) => page.waitForTimeout(ms);
    const lineNamed = (name) => top('.job-lines:not(.job-lines-archive) .list-row').filter({ has: page.getByText(name, { exact: true }) });
    const archiveNamed = (name) => top('.job-lines-archive .list-row').filter({ has: page.getByText(name, { exact: true }) });
    await page.goto(BASE + '#/');
    await settle(1200);
    const job = await makeJob(page);
    await page.goto(BASE + `#/orders/${job.id}`);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 30000 });
    await settle(1200);
    const first = await state(page, job.id);
    check((await top('[data-line-archive]').count()) === 0, 'no archive while nothing is in it');
    await shot('00-job');

    // «Выбрать» → the pump → «В архив»
    await top('button[aria-label="Ещё"]').first().click();
    await page.getByRole('dialog').locator('.action-tile', { hasText: 'Выбрать' }).first().click();
    await settle(700);
    await lineNamed('WATER PUMP').first().click();
    await settle(300);
    await top('[data-pick-archive]').first().click();
    await settle(900);
    let s = await state(page, job.id);
    check(s.archived.join() === 'WATER PUMP' && s.gross === first.gross - 26250, `the pump archived, out of the total (${first.gross} → ${s.gross})`);
    check((await top('.line-archive[data-line-archive="1"]').count()) === 1, '«Архив · 1» under the tabs');
    check((await lineNamed('WATER PUMP').count()) === 0, 'the pump is not among the lines');
    const archTop = await top('[data-line-archive]').boundingBox();
    const tabsBottom = await top('[data-line-groups]').boundingBox();
    check(!!archTop && !!tabsBottom && archTop.y >= tabsBottom.y + tabsBottom.height - 1, `the archive right under the groups' tabs (${tabsBottom?.y}+${tabsBottom?.height} ≤ ${archTop?.y})`);
    const toast = page.locator('.mantine-Notification-root', { hasText: 'В архиве: WATER PUMP' });
    check(await toast.isVisible(), 'said: «В архиве: WATER PUMP»');
    await shot('01-archived');
    await toast.getByRole('button', { name: 'Отменить' }).click();
    await settle(900);
    s = await state(page, job.id);
    check(s.archived.length === 0 && s.gross === first.gross && (await top('[data-line-archive]').count()) === 0, '«Отменить» — the pump back among the lines');

    // Again, by «Выбрать», then the archive unfolded
    await top('button[aria-label="Ещё"]').first().click();
    await page.getByRole('dialog').locator('.action-tile', { hasText: 'Выбрать' }).first().click();
    await settle(700);
    await lineNamed('WATER PUMP').first().click();
    await top('[data-pick-archive]').first().click();
    await settle(900);
    // (Folded rows keep their boxes in a 0-high fold: Playwright calls them visible — the fold says it.)
    check((await top('.line-archive .fold').getAttribute('aria-hidden')) === 'true' && (await top('.line-archive .fold[data-open]').count()) === 0, 'folded — the archived line out of sight');
    await top('[data-line-archive-toggle]').click();
    await settle(600);
    check((await top('.line-archive .fold[data-open]').count()) === 1 && (await archiveNamed('WATER PUMP').isVisible()), 'unfolded — the line under «Архив · 1»');
    const op = await archiveNamed('WATER PUMP').first().evaluate((el) => getComputedStyle(el.querySelector('.list-row-title, [data-line]') ?? el).opacity);
    console.log('  (its opacity', op, ')');
    await shot('02-archive-open');

    // The other group: its own archive
    await top('[data-group-tab="2"]').click();
    await settle(800);
    check((await top('[data-line-archive]').count()) === 0, 'the addition: no archive (none of its lines is in one)');
    await top('button[aria-label="Ещё"]').first().click();
    await page.getByRole('dialog').locator('.action-tile', { hasText: 'Выбрать' }).first().click();
    await settle(700);
    await lineNamed('HEADLIGHT BULB').first().click();
    await top('[data-pick-archive]').first().click();
    await settle(900);
    await top('[data-line-archive-toggle]').click();
    await settle(600);
    check((await top('.line-archive[data-line-archive="1"]').count()) === 1 && (await archiveNamed('HEADLIGHT BULB').isVisible()) && (await archiveNamed('WATER PUMP').count()) === 0, 'the addition\'s archive — its bulb alone');
    await shot('03-addition-archive');
    await top('[data-group-tab="1"]').click();
    await settle(800);
    check((await top('.line-archive[data-line-archive="1"]').count()) === 1 && (await archiveNamed('HEADLIGHT BULB').count()) === 0, 'the main works\' archive — the pump alone');

    // Back from the archive: the line's card, its tile
    await top('[data-line-archive-toggle]').click();
    await settle(600);
    await archiveNamed('WATER PUMP').getByText('WATER PUMP', { exact: true }).click();
    // (v1.160: a part's — in the «⋯» of its card, as a service's)
    await page.locator('.line-sheet [data-line-more]').waitFor({ timeout: 10000 });
    await settle(600);
    await page.locator('.line-sheet [data-line-more]').click();
    await settle(400);
    const tile = page.locator('[data-menu-item][data-line-archive]');
    await shot('04-card-archived');
    check(/Вернуть/.test(await tile.innerText()), `its card: «⋯» — out of the archive (${(await tile.innerText()).trim()})`);
    await tile.click();
    await settle(700);
    await page.keyboard.press('Escape');
    await page.locator('.line-sheet').waitFor({ state: 'detached', timeout: 10000 });
    await settle(900);
    s = await state(page, job.id);
    check(s.archived.join() === 'HEADLIGHT BULB' && (await lineNamed('WATER PUMP').count()) === 1 && (await top('[data-line-archive]').count()) === 0, `the pump back among the lines (${s.archived.join()})`);
    await shot('05-back');
    await ctx.close();

    // ---------------- a PC (as the owner's: 1920×1014)
    const dctx = await browser.newContext({ viewport: { width: 1920, height: 1014 }, locale: 'en-US' });
    await dctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await dctx.newPage();
    watch(desk);
    const dshot = (name) => desk.screenshot({ path: `${OUT}/desk-${name}.png` });
    await desk.goto(BASE + '#/');
    await desk.waitForTimeout(1500);
    const dj = await makeJob(desk);
    await desk.goto(BASE + `#/orders/${dj.id}`);
    await desk.locator('[data-add-line]').first().waitFor({ timeout: 30000 });
    await desk.waitForTimeout(1200);
    const dLine = (name) => desk.locator('.job-lines:not(.job-lines-archive) .list-row').filter({ has: desk.getByText(name, { exact: true }) });
    await dLine('WATER PUMP').first().click({ button: 'right' });
    await desk.getByRole('menuitem', { name: /^(Archive|В архив)$/ }).click();
    await desk.waitForTimeout(900);
    check((await desk.locator('.line-archive[data-line-archive="1"]').count()) === 1 && (await dLine('WATER PUMP').count()) === 0, 'PC: a right click — «В архив»: the pump in the archive');
    await desk.locator('[data-line-archive-toggle]').click();
    await desk.waitForTimeout(600);
    await dshot('01-archive-open');
    const arch = desk.locator('.job-lines-archive .list-row').filter({ has: desk.getByText('WATER PUMP', { exact: true }) }).first();
    await arch.hover();
    const back = arch.locator('.row-hover-btn', { hasText: /Restore|Вернуть/ });
    // (The first click asks — «Вернуть?»; a second within 350 ms on the changed words is the tap guard's, ui/tapGuard.ts: a person's
    // second click comes later.)
    await back.click();
    await desk.waitForTimeout(600);
    await back.click();
    await desk.waitForTimeout(900);
    const ds = await state(desk, dj.id);
    check(ds.archived.length === 0 && (await dLine('WATER PUMP').count()) === 1, 'PC: «Вернуть» under the mouse — back among the lines');
    await dshot('02-back');
    await dctx.close();
  } catch (e) {
    errors.push(`thrown: ${e.message}`);
  }
  await browser.close();
  if (errors.length) {
    console.error('V172 E2E FAILED\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('V172 E2E OK');
})();
