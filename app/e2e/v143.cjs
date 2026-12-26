const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.43, the owner's notes 04/12 on a PC (1920 × 1014):
 * - «так же как и вкладки, при нажатии правой кнопки мыши можно было открыть второй экран, разделив экран для мультиработы» —
 *   a right click's «Открыть рядом»: the screen in the other half of the window (any tab);
 * - #39 «при разделении экрана оба экрана должны быть одинаковыми; между ними — линия, которую можно двигать, меняя ширину»;
 * - #38 «стрелки влево, вправо — между вкладками; при открытии новой вкладки я остаюсь на месте; каждая новая — после
 *   предыдущей»;
 * - #37 «Backspace — назад».
 * Demo data. Screenshots — test-results/v143/.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/v143.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v143');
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
    if (!ok) throw new Error('v1.43 e2e: ' + what);
    console.log('ok', what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(m.text().slice(0, 200)));
  };

  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1014 }, deviceScaleFactor: 1, locale: 'ru-RU', colorScheme: scheme });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    // (v1.125: the board opens as «Список и машина» — this one looks at the cards)
    await ctx.addInitScript(() => localStorage.getItem('mygarage.deskBoard') ?? localStorage.setItem('mygarage.deskBoard', '{"mode":"cards","looks":3}'));
    const p = await ctx.newPage();
    watch(p);
    await p.goto(BASE + '#/');
    await p.waitForTimeout(1200);
    await p.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    await p.goto(BASE + '#/settings');
    await p.goto(BASE + '#/');
    const cards = p.locator('.desk-tab[data-tab="main"] .dcard-open');
    await cards.first().waitFor({ timeout: 20000 });
    await p.waitForTimeout(600);
    const front = () => p.locator('.desk-tab:not([style*="none"])');
    const shot = (name) => p.screenshot({ path: `${OUT}/pc-${scheme}-${name}.png` });

    /* ---------- «Открыть рядом» — a job card's own menu ---------- */
    await cards.first().click({ button: 'right' });
    await p.getByRole('menuitem', { name: 'Открыть рядом' }).click();
    const left = p.locator('.desk-twin-pane[data-pane="main"]');
    const right = p.locator('.desk-twin-pane[data-pane="side"]');
    await right.locator('[data-pane-page="job"] .desk-title').waitFor({ timeout: 15000 });
    await p.waitForTimeout(600);
    check((await left.locator('[data-pane-page="board"]').count()) === 1, 'a job card’s right click — «Открыть рядом»: the board on the left, the job on the right');
    check((await p.locator('.desk-tabs').count()) === 0, '… no new tab: the window split');
    // #39: both halves alike — the same bar, their screens' toolbars at the same height.
    const look = await p.evaluate(() => {
      const panes = [...document.querySelectorAll('.desk-twin-pane')];
      return panes.map((el) => ({
        bar: !!el.querySelector(':scope > .desk-twin-bar'),
        places: el.querySelectorAll('.desk-twin-place').length,
        top: Math.round(el.querySelector('.desk-bar')?.getBoundingClientRect().top ?? -1),
        width: Math.round(el.getBoundingClientRect().width),
        wide: el.scrollWidth <= el.clientWidth + 1,
      }));
    });
    check(look.length === 2 && look.every((h) => h.bar && h.places === 7), `both halves have the same bar (${JSON.stringify(look.map((h) => h.places))})`);
    check(look[0].top === look[1].top && look[0].top > 0, `… their toolbars at the same height (${look[0].top} / ${look[1].top})`);
    check(Math.abs(look[0].width - look[1].width) <= 2, `… half and half (${look[0].width} / ${look[1].width})`);
    check(look.every((h) => h.wide) && (await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.documentElement.scrollHeight <= innerHeight + 1)), '… nothing scrolls sideways, the window itself does not scroll');
    await shot('01-beside');

    /* ---------- The line between them moves ---------- */
    const line = p.locator('[data-twin-line]');
    const box = await line.boundingBox();
    check(!!box && box.height > 900, 'the line between the halves, the window’s height');
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await p.mouse.move(mid.x, mid.y);
    await p.waitForTimeout(250);
    await shot('02-line-hover');
    await p.mouse.down();
    await p.mouse.move(mid.x - 150, mid.y, { steps: 6 });
    await p.mouse.move(mid.x - 300, mid.y, { steps: 6 });
    await p.mouse.up();
    await p.waitForTimeout(300);
    const after = await p.evaluate(() => [...document.querySelectorAll('.desk-twin-pane')].map((el) => Math.round(el.getBoundingClientRect().width)));
    check(after[0] < look[0].width - 250 && after[1] > look[1].width + 250, `dragged 300 px left — the left half narrower, the right wider (${after.join(' / ')})`);
    const lineAt = Math.round((await line.boundingBox()).x + 6.5);
    const edge = Math.round((await left.boundingBox()).x + (await left.boundingBox()).width);
    check(Math.abs(lineAt - edge) <= 2, `… the line on the halves’ edge (${lineAt} / ${edge})`);
    await shot('03-resized');
    // Not narrower than 360 px.
    const b2 = await line.boundingBox();
    await p.mouse.move(b2.x + 6, b2.y + 400);
    await p.mouse.down();
    await p.mouse.move(100, b2.y + 400, { steps: 8 });
    await p.mouse.up();
    await p.waitForTimeout(200);
    const least = Math.round((await left.boundingBox()).width);
    check(least >= 359 && least <= 362, `… never narrower than 360 px (${least})`);
    // Kept on this computer.
    await p.reload();
    await right.locator('[data-pane-page="job"] .desk-title').waitFor({ timeout: 15000 });
    await p.waitForTimeout(500);
    check(Math.abs(Math.round((await left.boundingBox()).width) - least) <= 2, 'the split and its width come back after a reload');
    // A double click — half and half again; ← → in focus move it.
    await line.dblclick();
    await p.waitForTimeout(200);
    const even = await p.evaluate(() => [...document.querySelectorAll('.desk-twin-pane')].map((el) => Math.round(el.getBoundingClientRect().width)));
    check(Math.abs(even[0] - even[1]) <= 2, `a double click on the line — half and half (${even.join(' / ')})`);
    await line.focus();
    await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(150);
    check(Math.round((await left.boundingBox()).width) > even[0] + 20, '… → on the line in focus moves it');
    await line.dblclick();

    /* ---------- From the right half — into the left; the side menu — into the right ---------- */
    await p.locator('.desk-nav-item', { hasText: 'Клиенты' }).click({ button: 'right' });
    await p.getByRole('menuitem', { name: 'Открыть рядом' }).click();
    await right.locator('[data-pane-page="customers"]').waitFor({ timeout: 10000 });
    check((await left.locator('[data-pane-page="board"]').count()) === 1, 'the menu’s «Клиенты» → «Открыть рядом»: the right half goes there, the board stays');
    await right.locator('[data-twin-place="/money"]').click({ button: 'right' });
    await p.getByRole('menuitem', { name: 'Открыть рядом' }).click();
    await left.locator('[data-pane-page="money"]').waitFor({ timeout: 10000 });
    check((await right.locator('[data-pane-page="customers"]').count()) === 1, 'from the right half — «Открыть рядом» opens in the left');
    await shot('04-money-customers');

    /* ---------- #37: Backspace — «Назад», in the half last clicked ---------- */
    await right.locator('tr[data-route^="/customers/"]').first().click();
    await right.locator('[data-pane-page="customers-one"]').waitFor({ timeout: 10000 });
    await p.waitForTimeout(300);
    await right.locator('.desk-bar').click({ position: { x: 500, y: 20 } });
    await p.keyboard.press('Backspace');
    await right.locator('[data-pane-page="customers"]').waitFor({ timeout: 5000 });
    check((await left.locator('[data-pane-page="money"]').count()) === 1, 'Backspace — «Назад» in the half last clicked (the right: a customer → customers), the left stays');

    /* ---------- The left half’s × — the right one takes the window ---------- */
    await left.locator('[data-twin-close]').click();
    await p.locator('.desk-twin').waitFor({ state: 'detached' });
    await p.waitForTimeout(300);
    check((await p.evaluate(() => location.hash)) === '#/customers', 'the left half’s × — the right one’s screen is the window’s');

    /* ---------- #38: tabs behind, after one another; ← → between them ---------- */
    await p.goto(BASE + '#/');
    await cards.first().waitFor();
    await p.waitForTimeout(400);
    const names = [];
    for (let k = 0; k < 3; k++) {
      await cards.nth(k).click({ button: 'right' });
      await p.getByRole('menuitem', { name: 'Открыть в новой вкладке' }).click();
      await p.waitForTimeout(500);
      names.push((await cards.nth(k).getAttribute('href'))?.slice(1) ?? (await cards.nth(k).getAttribute('data-route')));
    }
    await p.waitForTimeout(500);
    check((await front().getAttribute('data-tab')) === 'main' && (await p.evaluate(() => location.hash)) === '#/', '«Открыть в новой вкладке» three times — the board stays in front');
    const order = await p.evaluate(() => JSON.parse(localStorage.getItem('mygarage.deskTabs') ?? '{}').tabs?.map((t) => t.path) ?? []);
    check(order.length === 4 && order[0] === '/' && names.every((n, k) => !n || order[k + 1] === n), `… each new tab after the one before it (${order.join(' · ')})`);
    await shot('05-tabs');
    await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(300);
    const tabIds = await p.locator('.desk-tab-chip').evaluateAll((els) => els.map((el) => el.dataset.tabChip));
    check((await front().getAttribute('data-tab')) === tabIds[1], '→ — the next tab');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(300);
    check((await front().getAttribute('data-tab')) === tabIds[3], '→ → — the last one');
    await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(200);
    check((await front().getAttribute('data-tab')) === tabIds[3], '… past the last — stays');
    await p.keyboard.press('ArrowLeft');
    await p.waitForTimeout(300);
    check((await front().getAttribute('data-tab')) === tabIds[2], '← — the one before');
    // In a field ← → are the field's.
    await p.keyboard.press('Control+k');
    const palette = p.locator('.mantine-Modal-content input').first();
    await palette.waitFor();
    await palette.fill('abc');
    await p.keyboard.press('ArrowLeft');
    await p.keyboard.press('Backspace');
    await p.waitForTimeout(200);
    check((await front().getAttribute('data-tab')) === tabIds[2] && (await palette.inputValue()) === 'ac', 'in a field ← and Backspace are the field’s (no tab, no «Назад»)');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);

    /* ---------- Any tab splits: «Открыть рядом» in a tab of its own ---------- */
    const tab = front();
    await p.locator('.desk-nav-item', { hasText: 'Запчасти' }).click({ button: 'right' });
    await p.getByRole('menuitem', { name: 'Открыть рядом' }).click();
    await tab.locator('.desk-twin-pane[data-pane="side"] [data-pane-page="parts"]').waitFor({ timeout: 10000 });
    check((await tab.locator('.desk-twin-pane[data-pane="main"] [data-pane-page="job"]').count()) === 1, 'a tab of its own splits too: its job on the left, «Запчасти» on the right');
    await shot('06-tab-split');
    // Backspace at a tab's first screen does not close it.
    await tab.locator('.desk-twin-pane[data-pane="main"] .desk-bar').click({ position: { x: 400, y: 20 } });
    await p.keyboard.press('Backspace');
    await p.waitForTimeout(300);
    check((await p.locator('.desk-tab-chip').count()) === 4, 'Backspace on a tab’s first screen — not closed (× is only the mouse’s)');
    // The window's own tab: whole, as it was.
    await p.locator('[data-tab-chip="main"]').click();
    await p.waitForTimeout(300);
    check((await front().locator('.desk-twin').count()) === 0, 'the window’s own tab is whole — each tab has its own split');
    // A job's card: Backspace back to the board.
    await cards.first().click();
    await front().locator('[data-pane-page="job"]').waitFor({ timeout: 10000 });
    await p.waitForTimeout(400);
    await p.keyboard.press('Backspace');
    await front().locator('[data-pane-page="board"]').waitFor({ timeout: 5000 });
    check(true, 'Backspace on a job — back to the board');
    // The keys list says them.
    await p.keyboard.press('Shift+Slash');
    const keys = p.locator('.desk-keys');
    await keys.waitFor();
    check((await keys.innerText()).includes('Backspace') && (await keys.innerText()).includes('Соседняя вкладка'), '«?» lists Backspace and ← →');
    await shot('07-keys');
    await p.keyboard.press('Escape');
    await ctx.close();
  }

  await browser.close();
  if (errors.length) throw new Error('console errors: ' + errors.slice(0, 5).join(' | '));
  console.log('v1.43 e2e: all good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
