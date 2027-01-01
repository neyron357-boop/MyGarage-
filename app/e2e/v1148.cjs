const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openJobTab } = require('./jobtab.cjs');
/*
 * v1.148 — №15 option 10 «Машина вместо списка» (the job's «Машина» tab: the car itself with its marks) and №21 option 4 «Одной строкой»
 * (the Job card: a point is a row of the list, its kind kept for the next one, swiped off; another part moves the point).
 *   node e2e/v1148.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1148/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1148');
const FIXTURE = path.join(__dirname, 'fixtures', 'car.jpg');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light', bodies: true },
  { name: '390en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { undo: 'Отменить', done: 'Готово', visits: '2 визита', dent: 'Вмятина', scratch: 'Царапина', same: 'тоже вмятина', bonnet: 'Капот', roof: 'Крыша', top: 'Сверху', cam: 'Фото крупно', body: 'Кузов', remove: 'Удалить' },
  en: { undo: 'Undo', done: 'Done', visits: '2 visits', dent: 'Dent', scratch: 'Scratch', same: 'also dent', bonnet: 'Bonnet', roof: 'Roof', top: 'Top', cam: 'Close-up photo', body: 'Body', remove: 'Delete' },
};
const failed = [];

async function launch() {
  const args = ['--enable-unsafe-swiftshader'];
  for (const how of [{ args }, { args, executablePath: '/opt/pw-browsers/chromium' }, { args, channel: 'chrome' }, { args, channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** Three jobs of one invented car: two visits behind it (one with a copy), and today's; `acts` — its check-in act's mileage. */
const make = (page, plate, extra = {}) =>
  page.evaluate(
    async ([number, more]) => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { getOrCreateInspection } = await import('/src/services/inspections.ts');
      const { db } = await import('/src/db/db.ts');
      const base = { plate: { emirate: 'DXB', code: 'K', number }, make: 'Mazda', model: '6', year: 2019, name: 'Omar Sample', phone: '050 111 2233', docLanguage: 'en', complaint: 'Brake noise', arrivedNow: true };
      const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
      let vehicleId;
      if (more.visits)
        for (const d of [200, 90]) {
          const was = await checkIn({ ...base, vehicleId, day: day(d) });
          vehicleId = was.vehicleId;
          await db.orders.update(was.id, { stage: 'closed' });
        }
      const o = await checkIn({ ...base, vehicleId });
      await db.vehicles.update(o.vehicleId, { color: 'Silver', type: more.type ?? 'sedan', ...(more.car ?? {}) });
      if (more.actKm) await db.inspections.update((await getOrCreateInspection(o.id, 'intake')).id, { mileageKm: more.actKm });
      return { id: o.id, vehicleId: o.vehicleId };
    },
    [plate, extra],
  );

async function screen(browser, S) {
  const w = W[S.lang];
  const errors = [];
  const say = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
    localStorage.setItem('mygarage.feedback', '0');
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const at = (x, y) => (S.desk ? page.mouse.click(x, y) : page.touchscreen.tap(x, y));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const marksOf = (id) =>
    page.evaluate(async (orderId) => {
      const { db } = await import('/src/db/db.ts');
      const acts = (await db.inspections.where('orderId').equals(orderId).toArray()).map((a) => a.id);
      return (await db.damageMarks.toArray()).filter((m) => acts.includes(m.inspectionId)).map((m) => ({ id: m.id, view: m.view, x: m.x, y: m.y, part: m.part, type: m.type, photos: (m.mediaId ? 1 : 0) + (m.more?.length ?? 0) }));
    }, id);
  const swipe = async (loc, dx) => {
    await loc.scrollIntoViewIfNeeded();
    await wait(300);
    const b = await loc.boundingBox();
    const y = b.y + b.height / 2;
    const x0 = b.x + b.width * 0.8;
    const send = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await send('touchStart', x0);
    for (let i = 1; i <= 10; i++) await send('touchMove', x0 - (dx * i) / 10), await wait(16);
    await send('touchEnd');
  };
  /** What is on the screen but out of it, under 44 pt, or cut. */
  const bad = (root) =>
    page.evaluate((sel) => {
      const out = [];
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        if (r.left < 0 || r.right > innerWidth + 0.5) out.push(['off', el.className, r.left, r.right]);
        if (r.width < 43.5 || r.height < 43.5) out.push(['small', el.className, r.width, r.height]);
        const word = el.querySelector('.car-spot-word');
        if (word && word.scrollWidth > word.clientWidth + 1) out.push(['cut', word.textContent]);
      }
      return out;
    }, root);

  try {
    await page.goto(BASE + '#/');
    await page.waitForFunction(async () => (await (await import('/src/db/db.ts')).db.settings.count()) > 0, null, { timeout: 40000 });
    const job = await make(page, S.w + '1', { visits: true });
    await page.goto(BASE + '#/orders/' + job.id);

    if (!S.desk) {
      await openJobTab(page, 'car');
      const stage = page.locator('[data-car-stage]');
      await page.locator('[data-car-stage="ready"]').waitFor({ timeout: 20000 });
      await wait(500);
      await shot('01-empty');
      const vin = page.locator('.car-spot[data-corner="tl"]');
      const odo = page.locator('.car-spot[data-corner="tr"]');
      const body = page.locator('.car-spot[data-corner="bl"]');
      const papers = page.locator('.car-spot[data-corner="br"]');
      check((await page.locator('.car-spot[data-empty]').count()) === 4 && (await page.locator('.car-spot[data-done]').count()) === 0, 'nothing taken: four dashed marks');
      check((await bad('.car-spot, .car-spot-on, .car-line')).length === 0, 'the marks and lines are whole, 44 pt, on the screen', await bad('.car-spot, .car-spot-on, .car-line'));
      check((await page.locator('[data-car-row="history"]').textContent()).includes(w.visits), 'the history says how many visits', await page.locator('[data-car-row="history"]').textContent());
      check((await page.locator('canvas').count()) === 0, 'no 3D on the tab');

      // One word — one deed: every empty mark opens the camera; its place on the car too.
      const camera = async (loc) => {
        const [c] = await Promise.all([page.waitForEvent('filechooser'), press(loc)]);
        return (await c.element().getAttribute('capture')) === 'environment' ? c : null;
      };
      check(!!(await camera(vin)), 'VIN: a tap is the camera');
      // Closed without a photo: the sheet, where the VIN is typed.
      await stage.locator('input[data-camera-input]').first().evaluate((el) => el.dispatchEvent(new Event('cancel')));
      const sheet = page.locator('.mantine-Modal-content');
      await sheet.waitFor();
      await wait(450);
      await shot('02-vin-by-hand');
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      await wait(400);
      const paper = await camera(papers);
      check(!!paper, 'Mulkiya: a tap is the camera');
      await paper.setFiles(FIXTURE);
      await page.locator('.car-spot[data-corner="br"][data-done]').waitFor({ timeout: 15000 });
      const km = await camera(stage.locator('.car-spot-on').nth(1));
      check(!!km, 'the mileage’s place on the car is the same button');
      await km.setFiles(FIXTURE);
      await page.locator('.car-spot[data-corner="tr"]:not([data-empty])').waitFor({ timeout: 15000 });
      await page.waitForFunction(() => document.querySelectorAll('.car-spot-on[data-photo] img').length === 2, null, { timeout: 8000 }).catch(() => undefined);
      check((await stage.locator('.car-spot-on[data-photo] img').count()) === 2, 'the photos stand on the car where they were taken');
      await wait(600);
      await shot('03-photos');

      // The mileage typed; a VIN written: said on the marks.
      await page.evaluate(async ([o, v]) => {
        const { db } = await import('/src/db/db.ts');
        await db.orders.update(o, { mileageKm: 69480, mileageOffered: undefined });
        await db.vehicles.update(v, { vin: 'JM1GL1TY0K1512840' });
      }, [job.id, job.vehicleId]);
      await page.waitForFunction(() => /512840/.test(document.querySelector('.car-spot[data-corner="tl"]').textContent) && /69/.test(document.querySelector('.car-spot[data-corner="tr"]').textContent));
      check(/^VIN 512840$/.test(await vin.textContent()), 'VIN: its last six', await vin.textContent());
      check(/^69[,\s]?480$/.test((await odo.textContent()).trim()), 'the mileage on its mark', await odo.textContent());
      check((await bad('.car-spot')).length === 0, 'nothing cut on the filled marks', await bad('.car-spot'));

      // «Ещё»: the car's card and the scanner's report — unfolds in place, folds back.
      const more = page.locator('[data-car-row="more"]');
      check((await page.locator('[data-car-row="car"], [data-car-row="scanner"]').count()) === 0, '«Ещё» is folded');
      await press(more);
      await page.locator('[data-car-row="scanner"]').waitFor();
      await wait(350);
      await page.locator('[data-car-row="scanner"]').scrollIntoViewIfNeeded();
      await wait(200);
      await shot('04-more');
      await press(page.locator('[data-car-row="car"]'));
      await page.locator('.mantine-Modal-content').waitFor();
      await wait(400);
      check((await page.locator('.mantine-Modal-content input').count()) > 0, '«Машина и номер» opens the car’s card');
      await page.keyboard.press('Escape');
      await page.locator('.mantine-Modal-content').waitFor({ state: 'detached' });
      await press(more);
      await page.locator('[data-car-row="scanner"]').waitFor({ state: 'detached' });
      await wait(300);
      await body.scrollIntoViewIfNeeded();
      await press(body);
    } else {
      await press(page.locator('button.vin-chip[aria-label="Job card"]').first());
    }

    // №21: the Job card — a tap on the car is a row; the kind chosen is the next point's.
    const card = page.getByRole('dialog', { name: 'Job card' });
    const canvas = card.locator('canvas.car3d-canvas');
    await canvas.waitFor({ timeout: 30000 });
    await wait(1200);
    check((await card.locator('.jc-row').count()) === 0 && (await card.locator('.jc-next').getAttribute('data-next')) === 'scratch', 'no points: the last row says what a tap will do');
    await shot('05-card-empty');
    await card.getByText(w.top, { exact: true }).click();
    await wait(900);
    const b = await canvas.boundingBox();
    await at(b.x + b.width * 0.5, b.y + b.height * 0.3);
    const rows = card.locator('.jc-row');
    await rows.first().waitFor();
    check((await rows.first().locator('.jc-part').textContent()) === w.bonnet && (await rows.first().locator('.jc-kind').textContent()) === w.scratch, 'a tap on the bonnet: the row «bonnet — scratch»');
    await press(rows.first().locator('.jc-kind'));
    await card.locator('[data-choose="kind"]').waitFor();
    await wait(300);
    await shot('06-kinds');
    await press(card.locator('[data-choose="kind"]').getByRole('button', { name: w.dent, exact: true }));
    await card.locator('[data-choose]').waitFor({ state: 'detached' });
    check((await card.locator('.jc-next').textContent()).includes(w.same), 'the last row: also a dent', await card.locator('.jc-next').textContent());
    await at(b.x + b.width * 0.5, b.y + b.height * 0.52);
    await page.waitForFunction(() => document.querySelectorAll('.jc-row').length === 2);
    let marks = await marksOf(job.id);
    check(marks.length === 2 && marks.every((m) => m.type === 'dent'), 'the next point comes with the same kind', marks);
    const second = marks.find((m) => m.part === 'roof');
    check(!!second, 'the second is on the roof', marks);
    await wait(500);
    await shot('07-two');

    // Another part: the point goes there, on the car and in the PDF; «Отменить» — back.
    const roof = card.locator('.jc-row[data-active]');
    // v1.154.1: the part and the kind — 44 pt each; the plate is read whole in the head beside «copy» and «PDF».
    const tall = await roof.evaluate((r) => ['.jc-part', '.jc-kind'].map((q) => parseFloat(getComputedStyle(r.querySelector(q), '::after').height)));
    check(S.desk || tall.every((h) => h >= 43.9), 'the part and the kind of the picked point — 44 pt each on a phone', tall);
    if (!S.desk) {
      const cut = await card.locator('.jc-title-sub').evaluate((e) => {
        const r = document.createRange();
        const text = e.firstChild;
        r.setStart(text, 0);
        r.setEnd(text, text.data.indexOf(' · '));
        return r.getBoundingClientRect().right - e.getBoundingClientRect().right;
      });
      check(cut <= 0, 'the plate is whole in the head of the card', cut);
    }
    await press(roof.locator('.jc-part'));
    await card.locator('[data-choose="part"]').waitFor();
    await wait(350);
    await shot('08-parts');
    const inPanel = await card.locator('.jc-row[data-active]').evaluate((el) => el.getBoundingClientRect().top >= el.closest('.jc-panel').getBoundingClientRect().top - 2);
    check(inPanel, 'the row and what it opened are in sight');
    await press(card.locator('[data-choose="part"]').getByRole('button', { name: w.bonnet, exact: true }));
    await card.locator('[data-choose]').waitFor({ state: 'detached' });
    await wait(700);
    const moved = (await marksOf(job.id)).find((m) => m.id === second.id);
    const on = await page.evaluate(async (m) => (await import('/src/domain/carBody.ts')).partOfMark('sedan', { view: m.view, x: m.x, y: m.y }), moved);
    check(moved.part === 'bonnet' && on === 'bonnet' && (moved.x !== second.x || moved.y !== second.y), 'the part changed: the point is on it', { moved, second });
    await shot('09-moved');
    await press(page.getByRole('button', { name: w.undo }).last());
    await wait(600);
    const back = (await marksOf(job.id)).find((m) => m.id === second.id);
    check(back.part === 'roof' && back.x === second.x && back.y === second.y && back.view === second.view, 'undone: back where the finger put it', back);

    // Its photo with the camera, on the row.
    const cam = card.locator('.jc-row[data-active] .jc-cam');
    const [shotCam] = await Promise.all([page.waitForEvent('filechooser'), press(cam)]);
    check((await shotCam.element().getAttribute('capture')) === 'environment', 'the row’s camera is the camera');
    await shotCam.setFiles(FIXTURE);
    await card.locator('.jc-row .jc-shot img').waitFor({ timeout: 15000 });
    check((await marksOf(job.id)).find((m) => m.id === second.id).photos === 1, 'the photo is the point’s');
    // v1.154.1: four at once off the phone's photos — each of them on the point.
    await card.locator('.jc-row[data-active] input[data-gallery-input]').setInputFiles([1, 2, 3, 4].map(() => FIXTURE));
    const five = async () => (await marksOf(job.id)).find((m) => m.id === second.id).photos;
    for (let k = 0; k < 60 && (await five()) < 5; k++) await wait(250);
    await wait(500);
    check((await five()) === 5 && (await card.locator('.jc-row[data-active] .jc-shot-n').textContent()) === '5', 'four photos picked at once — all four are the point’s', await five());
    const doneBtn = card.getByRole('button', { name: w.done, exact: true });
    check(await doneBtn.isVisible(), '«Готово» is under the list');
    await wait(500);
    await shot('10-photo');

    // Off: a swipe on the phone, the button under the mouse on a PC; «Отменить» brings it back.
    if (S.desk) {
      await rows.first().hover();
      await wait(300);
      await shot('11-hover');
      const del = rows.first().locator('.row-hover-btn', { hasText: w.remove });
      // (The first click arms it — «Удалить?», the second takes it off, as every such button of a PC's rows.)
      await del.click();
      await rows.first().locator('.row-hover-btn[data-armed]').waitFor();
      await wait(700);
      await del.click();
    } else await swipe(rows.first(), S.w * 0.72);
    await page.waitForFunction(() => document.querySelectorAll('.jc-row').length === 1);
    check((await marksOf(job.id)).length === 1, 'swiped off');
    await page.getByRole('button', { name: w.undo }).last().click();
    await page.waitForFunction(() => document.querySelectorAll('.jc-row').length === 2);
    check((await marksOf(job.id)).length === 2, 'and back');
    const small = await bad('.jc-cam, .jc-shot');
    check(!small.length, 'the camera and the photo are 44 pt', small);

    // A signed act: only looked at.
    await press(doneBtn);
    await card.waitFor({ state: 'detached' });
    await wait(400);
    if (!S.desk) {
      check((await page.locator('.car-spot-hurt').count()) === 2 && (await page.locator('.car-spot[data-corner="bl"]').textContent()).trim() === `${w.body} · 2`, 'the points are on the car of the tab', await page.locator('.car-spot[data-corner="bl"]').textContent());
      await wait(300);
      await shot('12-all');
    }
    await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      await db.inspections.where('orderId').equals(id).modify({ locked: true });
    }, job.id);
    await press(page.locator('button.vin-chip[aria-label="Job card"]').first());
    await card.waitFor();
    await card.locator('.jc-signed').waitFor();
    await wait(900);
    check((await card.locator('.jc-next, .jc-cam, .jc-kind, .swipe-action').count()) === 0 || (await card.locator('.jc-next, .jc-cam, button.jc-kind').count()) === 0, 'a signed act: nothing to change');
    await shot('13-signed');
    await press(card.getByRole('button', { name: w.done, exact: true }));
    await card.waitFor({ state: 'detached' });

    if (!S.desk) {
      // The mileage is in the check-in act already: said, not asked again.
      const act = await make(page, S.w + '2', { actKm: 82150, type: 'suv', car: { color: 'Black', make: 'Nissan', model: 'Patrol' } });
      await page.goto(BASE + '#/orders/' + act.id);
      await openJobTab(page, 'car');
      await page.locator('[data-car-stage="ready"][data-shape="suv"]').last().waitFor({ timeout: 20000 });
      const said = page.locator('.car-spot[data-corner="tr"]').last();
      check(/82[,\s]?150/.test(await said.textContent()) && (await said.getAttribute('data-empty')) === null, 'the act’s mileage is said', await said.textContent());
      check(!/\d/.test(await page.locator('[data-car-row="history"]').last().textContent()), 'a first visit: no number of visits');
      await wait(500);
      await shot('14-act-black-suv');
      // v1.154.1: a copy of a copy of it is this very visit still — no number on any of them.
      const copies = await page.evaluate(async (id) => {
        const { duplicateJob } = await import('/src/services/jobCopy.ts');
        const second = await duplicateJob(id);
        return [id, second.id, (await duplicateJob(second.id)).id];
      }, act.id);
      const numbers = [];
      for (const id of copies) {
        await page.goto(BASE + '#/orders/' + id);
        await openJobTab(page, 'car');
        const history = page.locator('.screen[data-role="top"] [data-car-row="history"]');
        await history.waitFor();
        await wait(900);
        numbers.push(await history.textContent());
      }
      check(numbers.length === 3 && numbers.every((x) => !/\d/.test(x)), 'three invoices of one visit: no number of visits on any', numbers);
      // No picture (not kept, no canvas): the drawn car, the marks as they are.
      await page.route('**/bodies/*.webp', (r) => r.abort());
      const plain = await make(page, S.w + '3', { type: 'pickup', car: { color: 'Red' } });
      await page.goto(BASE + '#/orders/' + plain.id);
      await page.reload();
      await openJobTab(page, 'car');
      await page.locator('[data-car-stage="plain"]').last().waitFor({ timeout: 20000 });
      await wait(300);
      await shot('15-no-picture');
      check((await page.locator('.car-spot[data-empty]').count()) === 4, 'without the picture the marks work');
      await page.unroute('**/bodies/*.webp');
    }
    if (S.bodies)
      for (const [i, type] of ['hatch', 'mpv', 'pickup', 'van', 'bus', 'truck'].entries()) {
        const j = await make(page, `77${i}`, { type, car: { color: ['White', 'Blue', 'Red', 'White', 'Grey', 'Green'][i] } });
        await page.goto(BASE + '#/orders/' + j.id);
        await openJobTab(page, 'car');
        await page.locator(`[data-car-stage="ready"][data-shape="${type}"]`).last().waitFor({ timeout: 20000 });
        await wait(500);
        await page.locator('.car-stage').last().screenshot({ path: path.join(OUT, `${S.name}-body-${type}.png`) });
      }
    check(!errors.length, 'no errors in the console', errors);
  } catch (e) {
    await shot('fail').catch(() => undefined);
    failed.push(`[${S.name}] ${e.message.split('\n').slice(0, process.env.LONG ? 40 : 4).join(' ')}`);
    say.push(`✗ [${S.name}] stopped: ${e.message.split('\n').slice(0, 4).join(' ')}`);
  }
  console.log(say.join('\n'));
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const s of SCREENS) await screen(browser, s);
  await browser.close();
  console.log(failed.length ? `\nFAILED ${failed.length}\n${failed.join('\n')}` : '\nOK');
  process.exit(failed.length ? 1 : 0);
})();
