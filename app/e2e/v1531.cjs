const { chromium } = require('playwright');
const { openJobTab } = require('./jobtab.cjs');
const fs = require('fs');
const path = require('path');

/*
 * v1.53.1 — the owner's iPhone recording of 05/12 (6½ hours, one mark: in the Mulkiya's view, right before «Ввести VIN»).
 * The photo's view sized its one column by its content: the VIN field (the input's own ~301 px) made it 415 px on a 390 px
 * phone — «Save» and the top right button 10–13 px past the edge; a note's photo with a long caption made it ~850 px, the
 * photo off to the side. Here (a phone 390×844 with touch; demo data only):
 * - the VIN typed by hand in the photo's view: the view, its field, «Save» and its top buttons within the screen;
 * - a note's photo with a long caption: the view within the screen, the photo in its middle, the caption cut with «…»;
 * - the same two with the old rules put back (no column for the view, the input its own width — on the iPhone 301 px: WebKit
 *   kept it, Chromium lets an input shrink, so here it is kept by hand) — the fault shows, so the checks above can see it.
 * Snapshots — test-results/v1531/.
 *
 * Usage: start the dev server (npm run dev -- --port 5173), then: node e2e/v1531.cjs [base url]
 */
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1531');
const W = 390;
const OLD = '.viewer { grid-template-columns: none !important; } .viewer .cam-title { flex: 0 1 auto !important; } .vin-type-input { width: auto !important; min-width: 301px !important; }';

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
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);

    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 }); // (written for a few seconds — longer beside other scenarios)
    await page.goto(BASE + '#/');
    await top('[data-board-quick]').first().waitFor({ timeout: 30000 });
    // (a job that takes lines: not a car still to come, not one paid)
    await top('.job-row').filter({ hasNotText: /Ждём машину|Оплачено|Готова/ }).first().locator('.job-card-open').tap();
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    const orderId = decodeURIComponent(page.url().split('#/orders/')[1].split(/[?/]/)[0]);

    // A VIN photo for the car, and a note's photo with a long caption on the job (pictures drawn here).
    const longText = 'REAR BUMPER SCRATCH AND THE LEFT TAIL LAMP HOLDER BROKEN — CUSTOMER SAYS IT HAPPENED IN THE PARKING OF THE MALL LAST WEEK';
    await page.evaluate(
      async ({ orderId, longText }) => {
        const pic = (w, h, label) =>
          new Promise((res) => {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const g = c.getContext('2d');
            g.fillStyle = '#5b6b7b';
            g.fillRect(0, 0, w, h);
            g.fillStyle = '#fff';
            g.font = 'bold 64px sans-serif';
            g.fillText(label, 40, h / 2);
            c.toBlob(res, 'image/jpeg', 0.8);
          });
        const { db } = await import('/src/db/db.ts');
        const { setVinPhoto } = await import('/src/services/cover.ts');
        const { addNote } = await import('/src/services/notes.ts');
        const order = await db.orders.get(orderId);
        await setVinPhoto(order.vehicleId, await pic(1600, 1200, 'JTDKB20U0G7012345'));
        await addNote(orderId, { text: longText, photo: await pic(1200, 1600, 'NOTE') });
      },
      { orderId, longText },
    );
    await page.waitForTimeout(800);

    const measure = () =>
      page.evaluate(() => {
        const r = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width) };
        };
        const icons = Array.from(document.querySelectorAll('.viewer .viewer-top .cam-icon')).map((e) => Math.round(e.getBoundingClientRect().right));
        const img = r('.viewer .viewer-img');
        const title = document.querySelector('.viewer .cam-title-main');
        return { viewer: r('.viewer'), top: r('.viewer .viewer-top'), save: r('[data-vin-type-save]'), field: r('.viewer .vin-type-field'), input: r('.viewer .vin-type-input'), icons, img, cut: title ? title.scrollWidth > title.clientWidth + 1 : null };
      });
    const within = (m) => !!m.viewer && m.viewer.w <= W && m.top.r <= W && m.icons.every((x) => x <= W) && (!m.save || m.save.r <= W) && (!m.field || m.field.r <= W);

    /** The VIN typed by hand in the photo's view. */
    const typeVin = async (name, old) => {
      if (old) await page.addStyleTag({ content: OLD });
      await openJobTab(page, 'car');
      await top('.vin-chip').first().tap();
      await page.locator('.viewer').waitFor();
      await page.waitForTimeout(500);
      await page.locator('.viewer').getByRole('button', { name: 'Ввести VIN' }).tap();
      await page.locator('.viewer [data-vin-type]').waitFor();
      await page.waitForTimeout(500);
      const m = await measure();
      await page.screenshot({ path: path.join(OUT, `${name}.png`) });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      await page.locator('.viewer .cam-icon').first().tap();
      await page.waitForTimeout(500);
      return m;
    };

    /** A note's photo with a long caption. */
    const notePhoto = async (name, old) => {
      if (old) await page.addStyleTag({ content: OLD });
      await page.goto(BASE + `#/orders/${encodeURIComponent(orderId)}?tab=notes`);
      await top('.hf-note .hf-shots button').last().waitFor({ timeout: 20000 });
      await page.waitForTimeout(600);
      await top('.hf-note .hf-shots button').last().tap();
      await page.locator('.viewer .viewer-img').waitFor({ timeout: 10000 });
      await page.waitForTimeout(700);
      const m = await measure();
      await page.screenshot({ path: path.join(OUT, `${name}.png`) });
      await page.locator('.viewer .cam-icon').first().tap();
      await page.waitForTimeout(400);
      return m;
    };

    const vin = await typeVin('vin-typed', false);
    check(within(vin), `«Ввести VIN»: the view, its field, «Save» and its top buttons within the 390 px screen (${JSON.stringify(vin)})`);
    check(!!vin.input && vin.input.w > 150, `«Ввести VIN»: the field still wide enough to read the VIN (${vin.input?.w} px)`);

    const note = await notePhoto('note-photo', false);
    check(within(note), `a note's photo with a long caption: the view within the screen (${JSON.stringify(note)})`);
    check(!!note.img && Math.abs((note.img.l + note.img.r) / 2 - W / 2) <= 2, `…the photo in the middle of the screen (${JSON.stringify(note.img)})`);
    check(note.cut === true, '…the caption cut with «…», not widening the view');

    // The old rules put back: the fault shows (the checks above would see it).
    await page.goto(BASE + `#/orders/${encodeURIComponent(orderId)}`);
    await openJobTab(page, 'car');
    await top('.vin-chip').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    const vinOld = await typeVin('vin-typed-old', true);
    check(!within(vinOld), `with the old rules «Ввести VIN» goes past the edge, as on the owner's iPhone (${JSON.stringify(vinOld)})`);
    const noteOld = await notePhoto('note-photo-old', true);
    check(!within(noteOld), `with the old rules a long caption widens the view (${JSON.stringify(noteOld)})`);

    // The PC (1440×900): the same note's photo — the view the window's width, the photo in its middle.
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await pc.newPage();
    desk.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await desk.goto(BASE + '#/settings?tab=data');
    await desk.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    await desk.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 }); // (written for a few seconds — longer beside other scenarios)
    const pcOrder = await desk.evaluate(async (longText) => {
      const { db } = await import('/src/db/db.ts');
      const { addNote } = await import('/src/services/notes.ts');
      const o = (await db.orders.toArray()).find((x) => x.stage !== 'closed' && x.stage !== 'cancelled');
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 1600;
      c.getContext('2d').fillStyle = '#5b6b7b';
      c.getContext('2d').fillRect(0, 0, 1200, 1600);
      const photo = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8));
      await addNote(o.id, { text: longText, photo });
      return o.id;
    }, longText);
    await desk.goto(BASE + `#/orders/${encodeURIComponent(pcOrder)}?tab=notes`);
    await desk.locator('.hf-note .hf-shots button').last().waitFor({ timeout: 20000 });
    await desk.waitForTimeout(600);
    await desk.locator('.hf-note .hf-shots button').last().click();
    await desk.locator('.viewer .viewer-img').waitFor({ timeout: 10000 });
    await desk.waitForTimeout(700);
    const pcm = await desk.evaluate(() => {
      const b = (sel) => document.querySelector(sel)?.getBoundingClientRect();
      const v = b('.viewer');
      const img = b('.viewer .viewer-img');
      const t = document.querySelector('.viewer .cam-title-main');
      return { w: Math.round(v.width), mid: Math.round((img.left + img.right) / 2), right: Math.round(Math.max(...Array.from(document.querySelectorAll('.viewer .viewer-top .cam-icon')).map((e) => e.getBoundingClientRect().right))), cut: t.scrollWidth > t.clientWidth + 1 };
    });
    await desk.screenshot({ path: path.join(OUT, 'note-photo-pc.png') });
    check(pcm.w <= 1440 && Math.abs(pcm.mid - 720) <= 2 && pcm.right <= 1440, `PC: the note's photo view the window's width, the photo in its middle (${JSON.stringify(pcm)})`);
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
