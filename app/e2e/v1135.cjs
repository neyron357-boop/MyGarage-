const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const seedScans = require('./v1135-seed.cjs');

/*
 * v1.135, the notes №159–№161: the scanner's list by days with the car's photo and its codes (a PC; half a window — the phone's rows);
 * the words sent with an invoice name the company of its PDF; a job's photos in one PDF. Everything is made up; nothing is sent.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1135.cjs   WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1135');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

async function launch() {
  for (const channel of [undefined, 'chrome', 'msedge']) {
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
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: desk ? { width: 1440, height: 900 } : { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : 'phone'}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const until = async (fn) => {
    for (let k = 0; k < 50; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  const text = async (loc) => (await loc.allInnerTexts()).join(' | ').replace(/\u00a0/g, ' ');
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    await seedScans(page);
    const ids = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { addMedia } = await import('/src/services/media.ts');
      const { addNote } = await import('/src/services/notes.ts');
      const { issueInvoice } = await import('/src/services/money.ts');
      const { db } = await import('/src/db/db.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'Q', number: '31049' }, make: 'Mitsubishi', model: 'Pajero', year: 2014, docLanguage: 'en', complaint: 'Noise', arrivedNow: true, name: 'EXAMPLE DESERT TOURS LLC', phone: '' });
      const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 20000 });
      await db.items.update(pads.id, { approvalState: 'approved' });
      const shot = (w, h, hue, words) => new Promise((ok) => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const g = c.getContext('2d');
        g.fillStyle = `hsl(${hue} 45% 55%)`; g.fillRect(0, 0, w, h);
        g.lineWidth = 24; g.strokeStyle = '#fff'; g.strokeRect(12, 12, w - 24, h - 24);
        g.fillStyle = '#fff'; g.font = `700 ${Math.round(h / 6)}px sans-serif`; g.fillText(words, w / 10, h / 2);
        c.toBlob(ok, 'image/jpeg', 0.9);
      });
      const media = [];
      const day = 86_400_000;
      for (let i = 0; i < 14; i++) {
        const stand = i % 3 !== 0;
        const file = await shot(stand ? 1500 : 2000, stand ? 2000 : 1500, i * 25, `N ${i + 1}`);
        const at = new Date(Date.now() - (2 - Math.floor(i / 5)) * day - (14 - i) * 60_000).toISOString();
        if (i < 5) media.push((await addMedia({ ownerType: 'item', ownerId: pads.id, slot: 'photo', file, takenAt: at })).id);
        else {
          const n = await addNote(o.id, { photo: file, text: i === 6 ? 'PRIVATE WORDS' : undefined });
          await db.notes.update(n.id, { createdAt: at });
          media.push(n.mediaId);
        }
      }
      // one has no file: neither here nor on a server
      await db.mediaBlobs.delete(media[7]);
      const inv = await issueInvoice(o.id);
      const order = await db.orders.get(o.id);
      // the card's name shortened after the invoice
      await db.customers.update(order.customerId, { type: 'company', name: 'EX Tours', companyName: undefined });
      return { job: o.id, number: order.number, buyer: inv.buyer.name };
    });
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

    // №159 — the list
    await page.goto(BASE + '#/diagnostics');
    check(await until(async () => (await page.locator('[data-scan-page="12"]').count()) === 1), '12 sessions');
    await wait(1500);
    const days = page.locator('[data-scan-day]:visible');
    check((await days.count()) >= 3, 'by days', await days.count());
    await shot('1-list');
    check((await wide()) <= 0, 'the list is no wider than the screen');
    if (desk) {
      const row = page.locator('tr', { hasText: 'Land Cruiser' }).first();
      check((await page.locator('.scan-cell-car, .scan-cell').count()) > 0 && (await row.locator('img').count()) === 1, 'the car’s photo');
      check(/P0310 · /.test(await text(row)) && /\+26/.test(await text(row)), 'its codes by name, and how many more', await text(row));
      check(/Scan Test 3/.test(await text(row)), 'the customer', await text(row));
      // nothing over its neighbour: a cell's words stay in it
      const spilt = await page.evaluate(() => [...document.querySelectorAll('[data-page="diagnostics"] td')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.innerText.slice(0, 40)));
      check(!spilt.length, 'no words over the next column', spilt);
      await page.locator('[data-scan-filters] button').nth(1).click();
      await wait(600);
      await shot('2-filter');
      await page.locator('[data-scan-filters] button').first().click();
      const find = page.locator('[data-page="diagnostics"] input').first();
      await find.fill('LX570');
      await wait(700);
      check((await days.count()) === 1, 'the search leaves one day', await days.count());
      await find.fill('zzzz');
      await wait(700);
      check((await days.count()) === 0, 'nothing found');
      await find.fill('');
      await page.setViewportSize({ width: 960, height: 900 });
      await wait(900);
      await shot('3-half');
      check((await wide()) <= 0, 'half a window: nothing wider');
      await page.setViewportSize({ width: 1440, height: 900 });
      await wait(700);
      // another tab of the PC and back: the list is where it was left
      await page.evaluate(() => window.scrollTo(0, 260));
      await wait(300);
      let was = await page.evaluate(() => scrollY);
      await page.locator('tr[data-row]', { hasText: 'BMW' }).first().click({ button: 'middle' });
      await wait(600);
      was = await page.evaluate(() => scrollY);
      await page.locator('.desk-tab-chip').nth(1).click();
      await wait(900);
      const front = await page.locator('.desk-tab-chip').nth(1).getAttribute('data-active');
      check(front !== null && (await page.locator('[data-scan-head]:visible').count()) === 1, 'the other tab is in front', front);
      await page.locator('.desk-tab-chip').first().click();
      await wait(900);
      const now = await page.evaluate(() => scrollY);
      check(was > 100 && Math.abs(now - was) < 2, 'back from another tab — the same place', [was, now]);
      await page.locator('tr:visible', { hasText: 'Land Cruiser' }).first().click();
    } else await press(page.locator('[data-scan-day]').first().locator('[data-scan-row], button').first());
    check(await until(async () => /diagnostics\/sd_e2e/.test(page.url())), 'a row opens its session', page.url());

    // №161 — the photos in one file
    await page.goto(BASE + `#/orders/${ids.job}?tab=notes`);
    const pdf = page.locator('[data-gallery-pdf]:visible');
    check(await until(async () => (await pdf.count()) === 1), 'the PDF button by the gallery');
    await wait(900);
    check((await pdf.getAttribute('data-gallery-pdf')) === '14', '14 photos', await pdf.getAttribute('data-gallery-pdf'));
    await page.evaluate(() => window.scrollTo(0, 0));
    await wait(200);
    const box = await pdf.boundingBox();
    const caught = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-gallery-pdf]'), [box.x + box.width / 2, box.y - 11]);
    check(caught && box.width >= 44, 'a finger’s size', box);
    await shot('4-history');
    await press(pdf);
    check(await until(async () => (await page.locator('[data-pdf-viewer] canvas').count()) > 0), 'the viewer opens');
    await wait(1500);
    await shot('5-viewer');
    const file = await page.evaluate(async (id) => {
      const { galleryPdf } = await import('/src/services/documents.ts');
      const { blobToDataUrl } = await import('/src/services/media.ts');
      const from = performance.now();
      const f = await galleryPdf(id);
      return { name: f.filename, size: f.blob.size, ms: Math.round(performance.now() - from), url: await blobToDataUrl(f.blob) };
    }, ids.job);
    fs.writeFileSync(`${OUT}/${desk ? 'desk' : 'phone'}-gallery.pdf`, Buffer.from(file.url.split(',')[1], 'base64'));
    console.log('the file:', file.name, Math.round(file.size / 1024), 'KB', file.ms, 'ms');
    check(file.name.startsWith(`Photos ${ids.number}`) && file.name.endsWith('.pdf'), 'its name', file.name);
    await press(page.locator('[data-pdf-close]:visible'));
    await wait(700);
    // none of the photos here and no server: said as that, not «the PDF does not open»
    await page.evaluate(async () => (await import('/src/db/db.ts')).db.mediaBlobs.clear());
    await press(pdf);
    check(await until(async () => /Нет связи|No connection/.test(await text(page.locator('.pdfv-none')))), 'no photos to be had — why', await text(page.locator('.pdfv-none')));
    await shot('5-away');
    await press(page.locator('[data-pdf-close]:visible'));
    await wait(700);

    // №160 — the words name the company of the PDF
    await page.goto(BASE + `#/orders/${ids.job}`);
    await wait(1200);
    const send = page.getByRole('button', { name: /Отправить клиенту|Send to customer/ }).filter({ visible: true });
    if (await send.count()) await press(send.first());
    const words = page.locator('[data-send-words]:visible');
    check(await until(async () => (await words.count()) === 1), 'the sending window');
    if (await words.count()) {
      const said = await words.inputValue();
      check(said.includes(ids.buyer) && !said.includes('EX Tours'), 'the invoice’s company in the words', said);
      await wait(600);
      await shot('6-words');
    }
  } catch (e) {
    errors.push(String(e));
    await shot('error').catch(() => undefined);
  }
  await browser.close();
  console.log(errors.length ? `\nFAILED ${errors.length}\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
