const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.151, №18 — «Один ＋» (the owner 31/12: «Номер 18 вариант 1»): no grey «＋» at the groups' tabs; the job's one «＋» opens the sheet of
 * lines with «В заказ · Дополнение · Черновик · Совет» over it and who sees them; a tab comes with its first line, never empty.
 *   node e2e/v1151.cjs [base]        ONLY=390ru|390en|320|desk — one of them
 * Shots — test-results/v1151/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1151');
const SCREENS = [
  { name: '390ru', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { places: ['В заказ', 'Дополнение', 'Черновик', 'Совет'], draft: 'Видите только вы', advice: 'Без цены, в смете и у клиента', job: 'В общий счёт', undo: 'Отменить', more: 'Дополнение' },
  en: { places: ['On the job', 'Addition', 'Draft', 'Advice'], draft: 'Only you see it', advice: 'No price, the customer sees it', job: 'In the total', undo: 'Undo', more: 'Additional works' },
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
  const errors = [];
  const check = (is, m, info) => {
    console.log(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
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
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|WebSocket|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const main = S.desk ? page.locator('.page-shell') : page.locator('.screen[data-role="top"]');
  const sheet = page.locator('.qa-sheet');
  const place = (p) => sheet.locator(`[data-qa-place="${p}"]`);
  const tabs = () => main.locator('[data-group-tab]').evaluateAll((xs) => xs.map((x) => x.querySelector('.lg-tab-name').textContent));
  const openTab = () => main.locator('[data-line-groups] [role="tab"][aria-selected="true"] .lg-tab-name').textContent();
  const state = (id) =>
    page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const g = await import('/src/domain/lineGroups.ts');
      const { liveLines } = await import('/src/domain/flow.ts');
      const order = await db.orders.get(id);
      const items = await db.items.where('orderId').equals(id).toArray();
      const of = (x) => (x ? g.groupLines(order, items, x.id).map((i) => i.titleEn || i.titleRu) : null);
      return { written: order.lineGroups?.length ?? 0, job: of({ id: g.chosenGroup(order) }), more: g.groupsOf(order).filter((x) => g.isWork(x) && x.id !== g.chosenGroup(order)).map(of), draft: of(g.draftGroup(order)), advice: of(g.adviceGroup(order)), live: liveLines(items).map((i) => i.titleEn || i.titleRu) };
    }, id);
  const add = async () => {
    await press(S.desk ? main.locator('[data-add-line]').first() : page.locator('.tab-plus').last());
    await page.locator('.qa-field input').waitFor();
    await wait(500);
  };
  const type = async (name) => {
    await page.locator('.qa-field input').fill(name);
    await page.keyboard.press('Enter');
    await wait(900);
  };
  const close = async () => {
    await press(sheet.locator('.mantine-Modal-close'));
    await sheet.waitFor({ state: 'hidden' });
    await wait(700);
  };
  /** Every control of the sheet in sight, of 44 pt to the finger, no word cut. */
  const looks = async (what) => {
    const r = await sheet.evaluate((x) => {
      const box = x.getBoundingClientRect();
      const btns = [...x.querySelectorAll('[data-qa-place]')];
      return {
        out: btns.some((b) => b.getBoundingClientRect().left < box.left || b.getBoundingClientRect().right > box.right),
        cut: [...x.querySelectorAll('[data-qa-place] > span, .qa-place-text')].filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent),
        h: Math.min(...btns.map((b) => { const a = getComputedStyle(b, '::after'); return b.getBoundingClientRect().height - parseFloat(a.top) - parseFloat(a.bottom); })),
        doc: document.documentElement.scrollWidth - innerWidth,
      };
    });
    check(!r.out && !r.cut.length && r.h >= 44 && r.doc <= 0, `${what}: the switch in sight, no word cut, 44 pt`, r);
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1800);
    const id = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'J', number: String(30000 + Math.floor(Math.random() * 60000)) }, make: 'Nissan', model: 'Pathfinder', name: 'Made Up', phone: '050 123 4567', docLanguage: 'en', complaint: 'Front noise', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 28000 });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'OIL FILTER', unitPriceFils: 4500 });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'DISC SKIMMING', unitPriceFils: 6000 });
      return o.id;
    });
    await page.goto(BASE + `#/orders/${id}`);
    await main.locator('[data-line-groups]').waitFor();
    await wait(1500);
    const first = await state(id);
    check((await main.locator('[data-group-add]').count()) === 0 && (await tabs()).length === 1, 'the tabs: no grey «＋» beside them');
    await shot('1-job');

    // The one «＋»: the open tab chosen — the job; who sees it is said.
    await add();
    check(JSON.stringify(await sheet.locator('[data-qa-place]').allInnerTexts()) === JSON.stringify(w.places), 'four places', await sheet.locator('[data-qa-place]').allInnerTexts());
    check((await place('job').getAttribute('aria-checked')) === 'true' && (await sheet.locator('.qa-place-text').innerText()) === w.job, 'the job’s tab — «В заказ», in the total');
    await looks('open');
    await shot('2-sheet');

    // «Черновик» picked and the sheet closed: nothing made.
    await press(place('draft'));
    check((await sheet.locator('.qa-place-text').innerText()) === w.draft, 'the draft: only you see it');
    check(await page.locator('.qa-field input').evaluate((x) => x === document.activeElement), 'the field keeps the keyboard');
    await wait(300);
    await looks('draft');
    await shot('3-draft');
    await close();
    let s = await state(id);
    check(s.written === 0 && (await tabs()).length === 1, 'picked and closed: no empty tab, no group', s);

    // The draft's first line makes the tab — and it is open.
    await add();
    check((await place('job').getAttribute('aria-checked')) === 'true', 'opened again: the open tab, not the last choice');
    await press(place('draft'));
    await type('REAR SHOCK ABSORBER');
    await shot('4-draft-added');
    await close();
    s = await state(id);
    check(JSON.stringify(s.draft) === '["REAR SHOCK ABSORBER"]' && s.live.length === first.live.length, 'the draft: its line, out of the job', s);
    check((await tabs()).length === 2 && (await openTab()) === w.places[2], 'its tab is there and open', await tabs());
    await shot('5-draft-tab');

    // From the draft's tab «＋» is the draft; an addition: two lines typed one after another — one tab.
    await add();
    check((await place('draft').getAttribute('aria-checked')) === 'true', 'on the draft’s tab — «Черновик»');
    await press(place('more'));
    await page.locator('.qa-field input').fill('WIPER BLADES');
    await page.keyboard.press('Enter');
    await wait(60);
    await page.locator('.qa-field input').fill('WASHER PUMP');
    await page.keyboard.press('Enter');
    await wait(1500);
    s = await state(id);
    check(s.more.length === 1 && s.more[0].includes('WIPER BLADES') && s.more[0].includes('WASHER PUMP') && s.live.includes('WASHER PUMP'), 'two quick lines — one addition, in the total', s);
    check(s.more[0]?.length === 3, 'and one labour charge for them, not two', s.more);
    check((await sheet.locator('[data-qa-place-new]').count()) === 1, 'the addition there is — named, «ещё одно» beside');
    await looks('addition');
    await shot('6-addition');
    // «Ещё одно»: a second addition; the job itself in the same sheet; the advice.
    await press(sheet.locator('[data-qa-place-new]'));
    await type('HORN');
    await press(place('job'));
    await type('CABIN FILTER');
    await press(place('advice'));
    check((await sheet.locator('.qa-place-text').innerText()) === w.advice, 'the advice: no price, the customer sees it');
    await wait(300);
    await looks('advice');
    await type('TIMING BELT');
    await shot('7-advice');
    s = await state(id);
    check(s.more.length === 2 && s.more[1].includes('HORN') && s.job.includes('CABIN FILTER') && JSON.stringify(s.advice) === '["TIMING BELT"]' && !s.live.includes('TIMING BELT'), 'each line where it was sent', s);
    // Its last line off (× in the strip) — the tab goes with it.
    await press(sheet.locator('.qa-added-name').filter({ hasText: 'TIMING BELT' }).locator('.qa-added-x'));
    await wait(1200);
    await close();
    check(!(await tabs()).includes(w.places[3]) && (await tabs()).length === 4, 'the last line taken off — no tab of the advice', await tabs());
    await shot('8-tabs');

    // A line of the job into «Совет» the job has not: by the picking bar; «Отменить» leaves no tab.
    if ((await main.locator('[role="tab"][aria-selected="true"] [data-group-tab="1"]').count()) === 0) await press(main.locator('[data-group-tab="1"]'));
    await wait(700);
    if (S.desk) await page.evaluate(() => [...document.querySelectorAll('.action-tile')].find((x) => /Выбрать|Select/.test(x.textContent))?.click());
    else {
      await main.locator('.nav-bar .nav-right button').last().tap();
      await wait(600);
      await page.locator('.action-tile').filter({ hasText: /Выбрать|Select/ }).first().tap();
    }
    await wait(700);
    await press(main.locator('.job-lines .list-row').filter({ hasText: 'OIL FILTER' }).first().locator('.title, .body').first());
    await wait(300);
    await press(page.locator('[data-pick-group]'));
    const move = page.locator('[data-group-move]');
    await move.waitFor();
    await wait(600);
    check((await move.locator('[data-group-to="advice"]').count()) === 1 && (await move.locator('[data-group-to="draft"]').count()) === 0, '«В группу»: the advice as a new tab; the draft there is — once');
    await shot('9-move');
    await press(move.locator('[data-group-to="advice"]'));
    await wait(1200);
    s = await state(id);
    check(JSON.stringify(s.advice) === '["OIL FILTER"]' && !s.live.includes('OIL FILTER'), 'a line of the job moved into the advice', s);
    await shot('10-moved');
    await press(page.locator('.mantine-Notification-root button').filter({ hasText: w.undo }).first());
    await wait(1200);
    s = await state(id);
    check(s.job.includes('OIL FILTER') && s.live.includes('OIL FILTER') && !(await tabs()).includes(w.places[3]), '«Отменить»: back in the job, no tab left', s);

    // A list pasted and a frequent one tapped go where the switch says too.
    await wait(300);
    await add();
    await press(place('draft'));
    await page.locator('.qa-field input').evaluate((x) => {
      const d = new DataTransfer();
      d.setData('text', 'FUEL PUMP\nFUEL HOSE');
      x.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    });
    await press(sheet.locator('[data-qa-batch-add]'));
    await wait(1500);
    await press(sheet.locator('.qa-row').filter({ hasText: 'BATTERY REPLACEMENT' }).first());
    await wait(1000);
    await close();
    s = await state(id);
    check(s.draft.length === 4 && s.draft.includes('FUEL HOSE') && s.draft.includes('BATTERY REPLACEMENT') && !s.live.includes('FUEL PUMP'), 'a pasted list and a frequent line — in the draft', s);
    check((await openTab()) === w.places[2], 'the draft’s tab is open');
    await shot('11-draft-more');
  } catch (e) {
    await shot('error').catch(() => undefined);
    failed.push(`[${S.name}] ${e.message.slice(0, 400)}`);
    console.log(`✗ [${S.name}] ${e.message.slice(0, 400)}`);
  }
  check(!errors.length, 'no errors in the console', errors);
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) await screen(browser, S);
  await browser.close();
  if (failed.length) {
    console.log(`\n${failed.length} failed:\n- ${failed.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nv1.151 №18: ok');
})();
