const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.45 — the job's groups of lines (the owner's note #40: «наверху вкладочки групп, первая текущая, и кнопка плюс… позиции можно
 * перемещать / копировать между группами… убрать кнопку «Варианты»… переключил на вкладку другой группы и нажал на печать сметы —
 * печатаются позиции именно той группы»; «ПК И МОБИЛЬНАЯ АДАПТАЦИЯ — ОСОБЕННО АЙФОН 12»). Every name made up:
 * - an iPhone 12 (390×844, touch), light and dark: «Группа 1» and «＋» in one row over the lines; no «Варианты» tile;
 * - «＋» — group 2 opened, empty; two lines picked on group 1 → «В группу» → «Копировать» → group 2: they are there, group 1 and
 *   the job's total as they were; group 2's tab — its sum, «Выбрать · сумма» and its PDF; nothing wider than the screen;
 * - the open tab tapped again — its sheet: renamed «Aftermarket»; «Выбрать для заказа» — the job's total is group 2's now,
 *   «Отменить» brings group 1 back;
 * - the PDF of each group: its own lines (pdf.js reads the text), «350-2» and its name on group 2's;
 * - a PC 1440×900 and 1920×1014 (the owner's screen): the tabs on top of the lines' column.
 * Screenshots — test-results/v145/.
 *
 * v1.56: «＋» makes additions now — the check switches the groups to options first («Варианты на выбор» in the group sheet).
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v145.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v145');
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

const LINES = [
  ['part', 'FRONT LINK ROD LEFT & RIGHT', 5400, 2],
  ['part', 'LOWER ARM COMPLETE FRONT LEFT AND RIGHT', 24975, 2],
  ['part', 'AXLE BOOTS INNER LEFT AND RIGHT SIDE', 2700, 2],
  ['part', 'REAR RIGHT WHEEL BEARING', 18900, 1],
  ['part', 'FRONT BRAKE PADS', 28000, 1],
  ['labor', 'DISC SKIMMING', 6000, 1],
  ['labor', 'ALIGNMENT', 10000, 1],
];

async function makeJob(page) {
  return page.evaluate(async (lines) => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, ensureLabourLine } = await import('/src/services/estimate.ts');
    const { updateVehicle } = await import('/src/services/customers.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'J', number: String(30000 + Math.floor(Math.random() * 60000)) }, make: 'Nissan', model: 'Pathfinder', name: 'Group Test', phone: '050 123 4567', docLanguage: 'en', complaint: 'Front noise', arrivedNow: true });
    await updateVehicle(o.vehicleId, { year: 2010 });
    for (const [kind, titleEn, unitPriceFils, qty] of lines) await addItem(o.id, { kind, block: 'A', titleEn, unitPriceFils, qty });
    await ensureLabourLine(o.id);
    return o.id;
  }, LINES);
}

/** The job's state as the data has it: its groups, which one is the job's, each one's lines and sums. */
async function groupsNow(page, id) {
  return page.evaluate(async (id) => {
    const { db } = await import('/src/db/db.ts');
    const g = await import('/src/domain/lineGroups.ts');
    const { liveLines } = await import('/src/domain/flow.ts');
    const { itemAmounts } = await import('/src/domain/items.ts');
    const order = await db.orders.get(id);
    const items = await db.items.where('orderId').equals(id).toArray();
    return {
      groups: g.groupsOf(order).map((x) => ({ id: x.id, name: x.name, lines: g.groupLines(order, items, x.id).map((i) => i.titleEn), gross: g.groupGross(order, items, x.id) })),
      on: g.chosenGroup(order),
      jobGross: liveLines(items).reduce((s, i) => s + itemAmounts(i).gross, 0),
    };
  }, id);
}

async function pdfText(page, id, group) {
  return page.evaluate(
    async ({ id, group }) => {
      const { quotationPdf } = await import('/src/services/documents.ts');
      const { pdfTextItems } = await import('/src/services/pdfText.ts');
      const f = await quotationPdf(id, group);
      return { name: f.filename, text: (await pdfTextItems(f.blob)).map((x) => x.str).join(' ') };
    },
    { id, group },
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
    for (const scheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, colorScheme: scheme });
      await ctx.addInitScript((s) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.scheme', s);
      }, scheme);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${scheme}-${name}.png` });
      const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
      const settle = (ms) => page.waitForTimeout(ms);
      const wide = async (what) => {
        const w = await page.evaluate(() => {
          const s = document.querySelector('.screen[data-role="top"] .screen-scroll');
          return { doc: document.documentElement.scrollWidth, screen: s ? s.scrollWidth - s.clientWidth : 0 };
        });
        check(w.doc <= 390 && w.screen <= 1, `${scheme}: ${what} — nothing wider than the iPhone (${JSON.stringify(w)})`);
      };
      await page.goto(BASE + '#/');
      await settle(1200);
      const id = await makeJob(page);
      await page.goto(BASE + `#/orders/${id}`);
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 30000 });
      await settle(1200);

      // ---- one group: its tab and «＋» in one row over the lines; no «Варианты»
      const row = await page.evaluate(() => {
        const r = document.querySelector('.screen[data-role="top"] [data-line-groups]');
        const tab = r?.querySelector('[role="tab"]')?.getBoundingClientRect();
        const add = r?.querySelector('[data-group-add]')?.getBoundingClientRect();
        const lines = document.querySelector('.screen[data-role="top"] .job-lines')?.getBoundingClientRect();
        return { tab: tab && { top: Math.round(tab.top), bottom: Math.round(tab.bottom), left: Math.round(tab.left) }, add: add && { top: Math.round(add.top), right: Math.round(add.right), w: Math.round(add.width) }, lines: lines && Math.round(lines.top), text: r?.textContent };
      });
      check(!!row.tab && !!row.add && Math.abs(row.tab.top - (row.add.top - (row.tab.bottom - row.tab.top - row.add.w) / 2)) < 8 && row.add.right <= 390 - 12, `${scheme}: «Группа 1» and «＋» in one row (${JSON.stringify(row)})`);
      check(/Основные работы/.test(row.text ?? ''), `${scheme}: the first tab — «Основные работы» (v1.56)`);
      check(row.lines > row.tab.bottom, `${scheme}: the tabs over the lines`);
      check((await top('.add-row').filter({ hasText: 'Варианты' }).count()) === 0, `${scheme}: no «Варианты» tile`);
      await wide('one group');
      await shot('01-one-group');

      // ---- «＋»: group 2, opened, empty
      const before = await groupsNow(page, id);
      await top('[data-group-add]').tap();
      // v1.63: «＋» asks «Дополнение · Рекомендации».
      await page.locator('[data-group-add-kind]:not([data-group-add-kind="advice"])').first().click();
      await settle(900);
      // v1.56: «＋» makes the job's parts (additions); this check is about options — the group's sheet switches them so.
      await page.evaluate(async (id) => (await import('/src/services/lineGroups.ts')).setGroupsAre(id, 'choice'), id);
      await settle(600);
      let now = await groupsNow(page, id);
      check(now.groups.length === 2 && now.groups[1].lines.length === 0, `${scheme}: «＋» — a second group, empty`);
      check((await top('[data-group-tab="2"]').count()) === 1 && (await top('[role="tab"][aria-selected="true"] [data-group-tab="2"]').count()) === 1, `${scheme}: group 2 opened`);
      check((await top('.job-lines .list-row').count()) === 0, `${scheme}: group 2 shows no lines`);
      check(now.jobGross === before.jobGross, `${scheme}: the job's total as it was`);
      await wide('two groups');
      await shot('02-empty-group');

      // ---- group 1: pick two lines, «В группу» → «Копировать» → group 2
      await top('[data-group-tab="1"]').tap();
      await settle(700);
      await top('.nav-bar button[aria-label="Ещё"]').last().tap();
      await settle(700);
      await page.locator('.action-tile').filter({ hasText: 'Выбрать' }).first().tap();
      await settle(700);
      for (const name of ['FRONT BRAKE PADS', 'DISC SKIMMING']) await top('.job-lines .list-row').filter({ hasText: name }).first().locator('.title, .body').first().tap();
      await settle(400);
      const bar = await page.evaluate(() => {
        const b = document.querySelector('.screen[data-role="top"] .sticky-bar, .sticky-bar');
        const r = b?.getBoundingClientRect();
        const btns = [...(b?.querySelectorAll('button') ?? [])].map((x) => x.getBoundingClientRect());
        return { right: r ? Math.round(r.right) : 0, over: btns.some((x) => x.right > 390 - 8 || x.left < 8), n: btns.length, widths: btns.map((x) => Math.round(x.width)) };
      });
      check(!bar.over, `${scheme}: the picking bar with «В группу» fits the iPhone (${JSON.stringify(bar)})`);
      await shot('03-picked');
      await top('[data-pick-group]').tap();
      await page.locator('[data-group-move]').waitFor({ timeout: 10000 });
      await settle(600);
      await shot('04-move-sheet');
      await page.locator('[data-group-move] [role="tab"]').filter({ hasText: 'Копировать' }).tap();
      await settle(300);
      await page.locator('[data-group-move] [data-group-to="2"]').tap();
      await settle(1200);
      now = await groupsNow(page, id);
      check(JSON.stringify(now.groups[1].lines.sort()) === JSON.stringify(['DISC SKIMMING', 'FRONT BRAKE PADS']), `${scheme}: copied into group 2 (${now.groups[1].lines})`);
      check(now.groups[0].lines.length === before.groups[0].lines.length && now.jobGross === before.jobGross, `${scheme}: group 1 and the job's total as they were`);
      check((await top('[role="tab"][aria-selected="true"] [data-group-tab="2"]').count()) === 1, `${scheme}: group 2 opened after the copy`);
      check((await page.locator('.mantine-Notification-root').filter({ hasText: 'Скопировано' }).count()) >= 1, `${scheme}: «Скопировано… · Отменить»`);
      const g2 = await page.evaluate(() => {
        const t = document.querySelector('.screen[data-role="top"] [data-group-total]')?.textContent ?? '';
        const choose = document.querySelector('.screen[data-role="top"] [data-group-choose-bar], [data-group-choose-bar]')?.textContent ?? '';
        const pdf = !!document.querySelector('[data-group-pdf-bar]');
        return { t, choose, pdf };
      });
      check(/Выбрать/.test(g2.choose) && g2.pdf && g2.t.length > 0, `${scheme}: group 2 — its sum, «Выбрать · сумма» and its PDF (${JSON.stringify(g2)})`);
      await wide('group 2 with lines');
      await settle(8500);
      await shot('05-group-2');

      // ---- v1.45.1: every group to the customer — the button in the tabs' row: one message, a group each, one PDF
      const sendBtn = top('[data-line-groups] [data-groups-send]');
      check((await sendBtn.count()) === 1, `${scheme}: «Группы клиенту» beside the tabs`);
      const rowFits = await page.evaluate(() => {
        const r = document.querySelector('.screen[data-role="top"] [data-line-groups]');
        return [...r.querySelectorAll('button')].every((x) => x.getBoundingClientRect().right <= 390 - 12);
      });
      check(rowFits, `${scheme}: the tabs, «Группы клиенту» and «＋» in the iPhone's width`);
      await sendBtn.tap();
      const dlg = page.locator('.mantine-Modal-content').filter({ has: page.locator('textarea') }).last();
      await dlg.waitFor({ timeout: 10000 });
      await settle(700);
      const msg = await dlg.locator('textarea').inputValue();
      check(/\*1\. Main works\*/.test(msg) && /\*2\. Group 2\*/.test(msg) && /LOWER ARM/.test(msg) && /DISC SKIMMING/.test(msg), `${scheme}: one message — each group its number, lines, total`);
      // (the garage's WhatsApp not linked here: the PDF goes by «PDF файлом»; linked — the choice of the file and the words, v1.107)
      check((await dlg.locator('[data-doc-way]').count()) + (await dlg.getByRole('button', { name: /PDF/ }).count()) >= 1, `${scheme}: one PDF with it`);
      await shot('05b-send-groups');
      await page.keyboard.press('Escape');
      await settle(700);
      if (scheme === 'light') {
        const all = await page.evaluate(async (id) => {
          const { quotationGroupsPdf } = await import('/src/services/documents.ts');
          const { pdfTextPages } = await import('/src/services/pdfText.ts');
          const f = await quotationGroupsPdf(id);
          const r = await pdfTextPages(f.blob);
          return { pages: r.pages, text: r.items.map((x) => x.str).join(' ') };
        }, id);
        check(all.pages === 2 && /-1/.test(all.text) && /-2/.test(all.text), `every group's PDF — a page each (${all.pages})`);
      }

      // ---- its sheet: the name; «Выбрать для заказа»
      await top('[data-line-groups] [role="tab"][aria-selected="true"]').tap();
      await page.locator('[data-group-sheet]').waitFor({ timeout: 10000 });
      await settle(500);
      await page.locator('[data-group-name] input, input[data-group-name]').first().fill('Aftermarket');
      await page.keyboard.press('Enter');
      await settle(500);
      await shot('06-group-sheet');
      now = await groupsNow(page, id);
      check(now.groups[1].name === 'Aftermarket', `${scheme}: renamed «Aftermarket»`);
      await page.locator('[data-group-sheet] [data-group-choose]').tap();
      await settle(1500);
      now = await groupsNow(page, id);
      check(now.on === now.groups[1].id && now.jobGross === now.groups[1].gross, `${scheme}: group 2 is the job's — its total the job's (${now.jobGross})`);
      check((await top('[data-group-on] ').count()) >= 1, `${scheme}: ✓ at the job's group`);
      await shot('07-chosen');
      const undo = page.locator('.mantine-Notification-root button').filter({ hasText: 'Отменить' }).first();
      if (await undo.count()) {
        await undo.tap();
        await settle(1200);
        now = await groupsNow(page, id);
        check(now.on === now.groups[0].id && now.jobGross === before.jobGross, `${scheme}: «Отменить» — group 1 the job's again`);
      } else check(false, `${scheme}: «Отменить» after choosing`);

      // ---- the PDF of each group: its own lines
      if (scheme === 'light') {
        const p1 = await pdfText(page, id, now.groups[0].id);
        const p2 = await pdfText(page, id, now.groups[1].id);
        check(/350|\d{3}-1/.test(p1.name) && /LOWER ARM/.test(p1.text) && /Quotation/.test(p1.name), `group 1's PDF — its lines (${p1.name})`);
        check(/-2/.test(p2.name) && /DISC SKIMMING/.test(p2.text) && !/LOWER ARM/.test(p2.text) && /Aftermarket/.test(p2.text), `group 2's PDF — its own lines, «-2», its name (${p2.name})`);
      }
      await ctx.close();
    }

    // ---- a PC: the tabs on top of the lines' column
    for (const [w, h] of [
      [1440, 900],
      [1920, 1014],
    ]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'en-US' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
      await page.goto(BASE + '#/');
      await page.waitForTimeout(1500);
      const id = await makeJob(page);
      await page.evaluate(async (id) => {
        const { addLineGroup, copyToGroup, renameLineGroup } = await import('/src/services/lineGroups.ts');
        const { db } = await import('/src/db/db.ts');
        const g = await addLineGroup(id);
        await renameLineGroup(id, g.id, 'Aftermarket');
        const items = await db.items.where('orderId').equals(id).toArray();
        await copyToGroup(items.filter((i) => /PADS|SKIMMING/.test(i.titleEn)).map((i) => i.id), g.id);
      }, id);
      await page.goto(BASE + `#/orders/${id}`);
      await page.locator('.job-desk-main [data-line-groups]').waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      const m = await page.evaluate(() => {
        const main = document.querySelector('.job-desk-main').getBoundingClientRect();
        const row = document.querySelector('.job-desk-main [data-line-groups]').getBoundingClientRect();
        const lines = document.querySelector('.job-desk-main .job-lines').getBoundingClientRect();
        const add = document.querySelector('.job-desk-main [data-group-add]').getBoundingClientRect();
        return { inside: row.left >= main.left - 1 && row.right <= main.right + 1, above: row.bottom <= lines.top, add: add.right <= main.right + 1 };
      });
      check(m.inside && m.above && m.add, `PC ${w}: the tabs on top of the lines' column (${JSON.stringify(m)})`);
      await page.screenshot({ path: `${OUT}/pc-${w}-01.png` });
      await page.locator('.job-desk-main [data-group-tab="2"]').click();
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${OUT}/pc-${w}-02-group-2.png` });
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
