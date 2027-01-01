const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.132 (the owner's notes №154, №155, №158): a job's copy takes the draft's lines; the camera's zoom (0,5 · 1 · 2 · 3, two fingers); a
 * recorded expense split — 20 of 231 from one's own pocket. Everything is made up. (№156 — unit tests; №157 — e2e/pdfsmooth.cjs.)
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1132.cjs   WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1132');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: desk ? { width: 1440, height: 900 } : { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.grantPermissions(['camera', 'microphone'], { origin: new URL(BASE).origin });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [SCHEME, L]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : 'phone'}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const sheet = () => page.locator('.mantine-Modal-content').last();
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const ids = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      await (await import('/src/services/seed.ts')).ensureSeed();
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { addLineGroup } = await import('/src/services/lineGroups.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '10203' }, make: 'Mitsubishi', model: 'ASX', name: 'Test Customer', phone: '050 111 2233', docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'CHANGE OIL & FILTER (10K KILOMETERS)', unitPriceFils: 22000 });
      const g = await addLineGroup(o.id, 'draft');
      const draft = g.id;
      for (const titleEn of ['FRONT BRAKE PADS', 'REAR COMPLETE SUSPENSION BUSHES']) await addItem(o.id, { kind: 'part', block: 'A', titleEn, unitPriceFils: 0, group: draft });
      const cat = (await db.expenseCategories.where('code').equals('parts').first()).id;
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const e = await addExpense({ date: dubaiDate(), categoryId: cat, amountFils: 23100, vatFils: 1100, vendor: 'Made Up Auto Spare Parts Trading LLC', method: 'cash' });
      return { job: o.id, draft, expense: e.id };
    });

    // №154
    await page.goto(BASE + `#/orders/${ids.job}?group=${ids.draft}`);
    await wait(1800);
    await press(page.locator(desk ? "[data-tiles-more]" : '[aria-label="Ещё"]:visible, [aria-label="More"]:visible').last());
    await wait(500);
    await press(page.getByText(L === 'ru' ? /^Дублировать/ : /^Duplicate/).last());
    await sheet().locator('[data-copy-part]').first().waitFor();
    await wait(500);
    check((await sheet().locator('[data-copy-part]').evaluateAll((l) => l.map((x) => x.dataset.copyPart))).join() === 'draft,work', '№154: from the draft’s tab — the draft first, then the job’s lines');
    await press(sheet().locator('[data-copy-part="draft"] [data-copy-all]'));
    await wait(250);
    check((await sheet().locator('[aria-pressed="true"]').count()) === 2, '№154: «Все» of the draft picks its own two');
    await shot('154-copy');
    await press(sheet().locator('[data-copy-make]'));
    await wait(1500);
    const copy = await page.evaluate(async (from) => {
      const { db } = await import('/src/db/db.ts');
      const c = (await db.orders.toArray()).find((o) => o.copyOf?.id === from);
      return c && { items: (await db.items.where('orderId').equals(c.id).toArray()).filter((i) => i.kind === 'part').map((i) => [i.titleEn, i.group ?? '', i.unconfirmed ?? '']), groups: c.lineGroups?.length ?? 0 };
    }, ids.job);
    check(copy && copy.items.length === 2 && copy.items.every((x) => !x[1] && !x[2]) && !copy.groups, '№154: in the copy they are the job’s own lines', copy);
    await shot('154-made');

    // №158
    await page.goto(BASE + '#/money?tab=ledger');
    await wait(1800);
    await press(page.getByText('Made Up Auto Spare Parts').first());
    await press(sheet().locator('[data-way-row]')); // v1.163: the ways open by their row
    await sheet().locator('[data-way="parts"]').waitFor();
    await wait(400);
    await press(sheet().locator('[data-way="parts"]'));
    await sheet().locator('[data-split-expense]').waitFor();
    const save = sheet().locator('[data-split-save]');
    check(await save.isDisabled(), '№158: nothing said yet — not to be saved');
    const sum = sheet().locator('[data-split-rows] input');
    check((await sum.count()) === 1, '№158: one sum asked — the part that was not cash', await sum.count());
    await sum.fill('20');
    await wait(300);
    check(/211/.test(await sheet().locator('[data-split-rest="cash"]').innerText()), '№158: the rest stays in cash — 211');
    check(await save.isDisabled(), '№158: to whom — asked');
    await press(sheet().locator('[data-owed-find]'));
    await wait(600);
    await sheet().locator('input').first().fill('Test Person');
    await wait(400);
    await press(sheet().locator('[data-owed-add]'));
    await wait(700);
    await save.scrollIntoViewIfNeeded();
    await shot('158-split');
    check(!(await save.isDisabled()), '№158: ready');
    await press(save);
    await wait(1200);
    const parts = () => page.evaluate(async () => (await (await import('/src/db/db.ts')).db.expenses.toArray()).map((e) => `${e.method}:${e.amountFils}:${e.lenderId ? 'person' : ''}`).sort().join(' '));
    check((await parts()) === 'cash:21100: credit:2000:person', '№158: 211 in cash, 20 owed to the person', await parts());
    await shot('158-done');
    await press(page.getByRole('button', { name: L === 'ru' ? 'Отменить' : 'Undo' }).last());
    await wait(1000);
    check((await parts()) === 'cash:23100:', '№158: «Отменить» — one expense again', await parts());

    if (!desk) {
      // №155: a camera with no zoom of its own — the picture's middle
      const open = async () => {
        await page.goto(BASE + '#/');
        await wait(500);
        await page.goto(BASE + `#/orders/${ids.job}?tab=notes`);
        await page.locator('[data-note-shoot]').first().waitFor({ timeout: 15000 });
        await wait(700);
        await page.locator('[data-note-shoot]').first().tap();
        await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 15000 });
        await wait(500);
      };
      const stops = () => page.locator('[data-zoom-to]').evaluateAll((l) => l.map((x) => x.dataset.zoomTo).join());
      const z = () => page.locator('[data-cam-zoom]').getAttribute('data-cam-zoom').then(Number);
      await open();
      check((await stops()) === '1,2,3', '№155: no zoom of the camera’s own — 1 · 2 · 3', await stops());
      await page.locator('[data-zoom-to="2"]').tap();
      await wait(500);
      check((await page.locator('.cam-video').evaluate((v) => v.style.transform)) === 'scale(2)', '№155: 2× — the middle of the picture');
      check(/^inset\(/.test(await page.locator('.cam-video').evaluate((v) => v.style.clipPath)), '№155: closer — nothing seen that the photo will not have');
      const size = await page.evaluate(async () => {
        const { captureFrame } = await import('/src/ui/camera.ts');
        const v = document.querySelector('.cam-video');
        const [a, b] = await Promise.all([1, 2].map(async (k) => createImageBitmap(await captureFrame(v, k))));
        return [a.width / b.width, a.height / b.height];
      });
      check(size.every((x) => Math.abs(x - 2) < 0.02), '№155: the photo is what is seen', size);
      const cdp = await ctx.newCDPSession(page);
      const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      await touch('touchStart', [[180, 300], [220, 300]]);
      for (let k = 1; k <= 10; k++) await touch('touchMove', [[180 - k, 300], [220 + k, 300]]);
      await touch('touchEnd', []);
      await wait(200);
      check(Math.abs((await z()) - 3) < 0.15, '№155: two fingers — closer', await z());
      await page.locator('[data-cam-mode="video"]').tap();
      await wait(300);
      check((await page.locator('[data-zoom-to]').count()) === 0 && !(await page.locator('.cam-video').evaluate((v) => v.style.transform)), '№155: a video is recorded whole — no zoom that would lie');
      await page.locator('.cam-top .cam-icon').first().tap();
      await wait(600);

      // …an iPhone, played: the main lens from 1×, the three joined from 0.5×
      await page.addInitScript(() => {
        const P = MediaStreamTrack.prototype;
        const wide = new WeakSet();
        const at = new WeakMap();
        window.__zooms = [];
        const caps = P.getCapabilities;
        P.getCapabilities = function () {
          return { ...caps.call(this), zoom: { min: wide.has(this) ? 0.5 : 1, max: 60 } };
        };
        const set = P.getSettings;
        P.getSettings = function () {
          return { ...set.call(this), zoom: at.get(this) ?? 1 };
        };
        P.applyConstraints = async function (c) {
          const zoom = c?.advanced?.[0]?.zoom;
          if (zoom) (at.set(this, zoom), window.__zooms.push([wide.has(this), zoom]));
        };
        const md = navigator.mediaDevices;
        const gum = md.getUserMedia.bind(md);
        md.getUserMedia = async (c) => {
          const joined = c.video?.deviceId?.exact === 'triple';
          const s = await gum(joined ? { video: true } : c);
          if (joined) s.getVideoTracks().forEach((t) => wide.add(t));
          return s;
        };
        md.enumerateDevices = async () => [
          { kind: 'videoinput', deviceId: 'main', label: 'Back Camera' },
          { kind: 'videoinput', deviceId: 'front', label: 'Front Camera' },
          { kind: 'videoinput', deviceId: 'triple', label: 'Back Triple Camera' },
        ];
      });
      await page.reload();
      await open();
      check((await stops()) === '0.5,1,2,3', '№155: an iPhone — 0,5 · 1 · 2 · 3', await stops());
      await page.locator('[data-zoom-to="0.5"]').tap();
      await page.waitForFunction(() => window.__zooms.some(([w, x]) => w && x === 0.5), undefined, { timeout: 8000 });
      await page.locator('.cam[data-phase="live"]').waitFor();
      await wait(400);
      check((await z()) === 0.5, '№155: 0,5× — the wide camera, as wide as it goes', await z());
      await shot('155-wide');
      await page.locator('[data-zoom-to="3"]').tap();
      await wait(600);
      check((await page.evaluate(() => ((z) => z[0] === true && Math.abs(z[1] - 3) < 1e-3)(window.__zooms.at(-1)))), '№155: 3× — the camera’s own zoom, the same camera', await page.evaluate(() => window.__zooms.at(-1)));
      await shot('155-3x');
      await page.locator('[data-cam-mode="video"]').tap();
      await wait(300);
      check((await page.locator('[data-zoom-to]').count()) === 4, '№155: its own zoom — in a video too');
    }
  } catch (e) {
    errors.push(e.message.slice(0, 600));
    await shot('failed').catch(() => undefined);
  }
  await browser.close();
  console.log(errors.length ? `FAILED\n${errors.join('\n')}` : 'all ok');
  process.exit(errors.length ? 1 : 0);
})();
