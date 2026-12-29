const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.119 (the owner's notes №141–№142): what the garage owes one creditor — one PDF for the owner: the figures, what each purchase was
 * for, what was paid towards it, the invoices themselves; from the creditor's card and from one credit. Opened, downloaded, sent to the
 * owner's chat by a tap; a purchase without its invoice's photo asks for it in the sheet. Everything is made up; the garage's server is
 * played in the page.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5182/ node e2e/v1119.cjs
 *   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1119');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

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
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME, acceptDownloads: true });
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
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const until = async (fn) => {
    for (let k = 0; k < 60; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const ids = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { payCredit } = await import('/src/services/debts.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
      await ensureSeed();
      await db.settings.update('main', { cashStartFils: 500000 });
      window.__sent = [];
      setWaTransport(async (p, init) => {
        if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' } };
        if (p === 'chats') return { chats: [], total: 0, unread: 0 };
        if (p === 'messages') return { messages: [], more: false };
        if (p === 'number') return { ok: true, chat: 'x@c.us' };
        if (p === 'send' || p === 'file') {
          const chat = p === 'send' ? init.body.chat : init.query.chat;
          window.__sent.push({ p, chat, text: p === 'send' ? init.body.text : (init.query.caption ?? ''), name: init.query?.name, type: init.file?.type, size: init.file?.size });
          return { ok: true, msg: { id: `true_${chat}_${window.__sent.length}`, chat, me: true, t: Date.now(), type: 'document', text: window.__sent.at(-1).text, ack: 1 } };
        }
        return {};
      });
      await refreshWa();
      await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Omar' }, on: false });
      const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
      const day = (n) => shiftDay(dubaiDate(), n);
      /** An invoice of its own, drawn here: its number, its shop, its positions. */
      const paper = (no, shop, rows) => {
        const c = document.createElement('canvas');
        c.width = 1000;
        c.height = 1414;
        const x = c.getContext('2d');
        x.fillStyle = '#fff';
        x.fillRect(0, 0, 1000, 1414);
        x.fillStyle = '#111';
        x.font = 'bold 44px sans-serif';
        x.fillText(shop, 70, 120);
        x.font = '34px sans-serif';
        x.fillText('TAX INVOICE ' + no, 70, 190);
        rows.forEach((r, i) => x.fillText(`${i + 1}.  ${r}`, 70, 320 + i * 60));
        return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
      };
      const job = async (number, make, model, name) => checkIn({ plate: { emirate: 'DXB', code: 'B', number }, make, model, year: 2019, docLanguage: 'en', complaint: '', arrivedNow: true, name, phone: '050 1191' + number.slice(-3) });
      const o1 = await job('11901', 'Toyota', 'Camry', 'Ahmed Saleh');
      const o2 = await job('11902', 'Nissan', 'Patrol', 'Yusuf Karimov');
      const to = { kind: 'new', name: 'Test Payer', phone: '+971500000119' };
      const buy = async (n, fils, vendor, no, rows, more = {}) => (await addExpense({ date: day(n), categoryId: parts, amountFils: fils, vatFils: Math.round(fils / 21), method: 'credit', vendor, note: no, lines: rows.map((name) => ({ name, qty: 1 })), owedTo: to, receipt: await paper(no, vendor, rows), ...more })).id;
      const one = await buy(-2, 19430, 'Star Spares Trading', '#5550101', ['FRONT BUMPER ASSY', 'BUMPER CLIP SET'], { orderId: o1.id });
      const part = await buy(-2, 16810, 'Moon Motors', '#90317', ['OIL PUMP'], { orderId: o2.id });
      await payCredit(part, { amountFils: 15000, method: 'cash', date: day(-1) });
      // No photo of its invoice.
      const bare = await buy(-1, 4200, 'Star Spares Trading', '#5550113', ['WIPER BLADE'], { receipt: undefined });
      // A supplier owed for two months, many purchases, long names.
      const sup = { id: 'x-long', name: 'Al Noor Al Jadeed Auto Spare Parts and Accessories Trading Company LLC', phone: '+971500000120', whatsapp: '+971500000120' };
      await db.suppliers.bulkPut([sup]);
      for (let i = 0; i < 14; i++)
        await buy(-40 + i * 3, 10500 + i * 2100, sup.name, '#77' + (100 + i), i % 4 === 0 ? Array.from({ length: 12 }, (_, k) => `SUSPENSION BUSHING FRONT LOWER CONTROL ARM ${k + 1}`) : ['SHOCK ABSORBER REAR LEFT'], { owedTo: undefined, supplierId: sup.id, receipt: i % 5 === 0 ? await paper('#77' + (100 + i), sup.name, ['SHOCK ABSORBER']) : undefined, orderId: i % 2 ? o1.id : undefined });
      return { one, part, bare };
    });

    // 1. The creditor's card: the tile.
    await page.goto(BASE + '#/money?tab=debts&side=owe');
    await wait(1500);
    const side = page.locator('[data-side="owe"]:visible').first();
    if (await side.count()) await press(side);
    const card = page.locator('.debt-card').filter({ hasText: 'Test Payer' }).filter({ visible: true }).first();
    await card.waitFor({ timeout: 15000 });
    await wait(500);
    await press(card.locator('.list-row').first());
    const tile = card.locator('[data-owe-paper]');
    await tile.waitFor({ timeout: 8000 });
    await wait(600);
    // (over the phone's bottom bar)
    await tile.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(400);
    await shot('1-card');
    const boxes = await card.locator('.debt-actions .action-tile').evaluateAll((l) => l.map((e) => ({ x: Math.round(e.getBoundingClientRect().x), y: Math.round(e.getBoundingClientRect().y), w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height), lines: Math.round(e.lastElementChild.getBoundingClientRect().height / parseFloat(getComputedStyle(e.lastElementChild).lineHeight)), over: e.scrollWidth > e.clientWidth + 1 || [...e.querySelectorAll('span')].some((s) => s.scrollWidth > e.clientWidth + 1) })));
    check(boxes.length === 5 && new Set(boxes.map((b) => b.y)).size === (desk ? 1 : 2), 'five tiles: a row on the PC, three and two on the phone', boxes);
    check(boxes.every((b) => !b.over && b.lines === 1 && b.h >= 44), 'no word sticks out of its tile', boxes);

    // 2. The sheet.
    await press(tile);
    const sheet = page.locator('.mantine-Modal-content').filter({ has: page.locator('[data-owe-sheet]') });
    await sheet.waitFor({ timeout: 8000 });
    check(await until(async () => (await sheet.locator('[data-owe-pdf]:not([disabled]):not([data-loading])').count()) === 1), 'the PDF is made');
    await wait(500);
    await shot('2-sheet');
    const figures = await sheet.locator('[data-owe-figures]').innerText();
    check(/254\.40/.test(figures) && /150\.00/.test(figures) && /404\.40/.test(figures), 'left, paid, of the whole', figures);
    const text = await sheet.locator('[data-owe-text]').inputValue();
    check(/To pay: Test Payer — 254\.40 AED/.test(text) && /18\.10 \(left of 168\.10, paid 150\.00\)/.test(text) && !/[а-яё]/i.test(text), 'the message — in English, the part paid said', text);
    const missing = await sheet.locator('[data-owe-no-invoice]').evaluateAll((l) => l.map((e) => e.getAttribute('data-owe-no-invoice')));
    check(missing.join() === ids.bare, 'the purchase without its invoice’s photo is named', missing);
    const pages = () =>
      page.evaluate(async () => {
        const { owePdf } = await import('/src/services/owePaper.ts');
        const { loadCreditors } = await import('/src/services/debts.ts');
        const { loadPdfjs } = await import('/src/services/pdfText.ts');
        const pdfjs = await loadPdfjs();
        const out = {};
        for (const c of (await loadCreditors()).creditors) {
          const f = await owePdf({ key: c.key });
          const bytes = new Uint8Array(await f.blob.arrayBuffer());
          let raw = '';
          for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
          const text = [];
          for (let i = 1; i <= doc.numPages; i++) text.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
          out[c.name] = { name: f.filename, b64: btoa(raw), text };
        }
        return out;
      });
    const made = await pages();
    for (const [k, v] of Object.entries(made)) fs.writeFileSync(`${OUT}/${k.slice(0, 11).trim().replace(/ /g, '-')}.pdf`, Buffer.from(v.b64, 'base64'));
    const mine = made['Test Payer'];
    check(mine.text.length === 4 && /Payment history/.test(mine.text[1]) && /Invoice #5550101 · 194\.30/.test(mine.text[2]) && /Invoice #90317 · 168\.10/.test(mine.text[3]), 'the PDF: what for, the history of payments (v1.126), then the two invoices', mine.text.map((x) => x.slice(0, 80)));
    check(!/[а-яё]/i.test(mine.text.join(' ')), 'the PDF — in English only');

    // 3. The photo added right here — the file is made again with it.
    const words = 'Please pay this week';
    await sheet.locator('[data-owe-text]').fill(words);
    await sheet.locator(`[data-owe-no-invoice="${ids.bare}"] input[type="file"]`).first().setInputFiles(path.join(__dirname, 'fixtures', 'car.jpg'));
    // From the pick until the new file is made the old one cannot go: nothing on the way is enabled with the photo missing.
    const early = await page.evaluate(async () => {
      const row = () => document.querySelector('[data-owe-no-invoice]');
      const wa = () => document.querySelector('[data-owe-wa]');
      const seen = [];
      for (let i = 0; i < 400 && row(); i++) {
        await new Promise((r) => requestAnimationFrame(r));
        if (row()) seen.push(wa().disabled);
      }
      return { frames: seen.length, open: seen.slice(3).filter((x) => !x).length };
    });
    check(early.open === 0, 'while the photo is being saved the old PDF cannot be sent', early);
    check(await until(async () => (await sheet.locator('[data-owe-no-invoice]').count()) === 0), 'the photo added in the sheet — nothing left to check');
    check((await sheet.locator(`[data-owe-row="${ids.bare}"]`).count()) === 1, 'its place stays');
    check(await until(async () => (await sheet.locator('[data-owe-pdf]:not([disabled]):not([data-loading])').count()) === 1), 'the PDF is made again');
    check((await sheet.locator('[data-owe-text]').inputValue()) === words, 'the manager’s own words stay');
    await wait(500);
    await shot('3-ready');
    // The edges of an invoice set by hand («Края») — the PDF is made again with them.
    const edges = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { keepScan } = await import('/src/services/paperScan.ts');
      const photo = (await db.media.where('ownerId').equals(id).toArray()).find((m) => m.kind === 'photo');
      const busy = () => !!document.querySelector('[data-owe-pdf][data-loading]');
      let seen = false;
      const eye = setInterval(() => (seen = seen || busy()), 10);
      const rec = await keepScan(photo.id, { quad: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }] });
      for (let i = 0; i < 300 && !(seen && !busy()); i++) await new Promise((r) => setTimeout(r, 50));
      clearInterval(eye);
      return { hand: !!rec?.scan?.hand, seen, busy: busy() };
    }, ids.bare);
    check(edges.hand && edges.seen && !edges.busy, 'edges set by hand — the PDF is made again', edges);

    // 4. Opened; downloaded.
    await press(sheet.locator('[data-owe-pdf]'));
    await page.locator('.pdfv canvas').first().waitFor({ timeout: 30000 });
    await wait(1200);
    await shot('4-viewer');
    await page.keyboard.press('Escape');
    await wait(700);
    if (desk) {
      const [d] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), press(sheet.locator('[data-owe-download]'))]);
      check(/^Payment due - Test Payer - \d\d-\d\d-\d{4}\.pdf$/.test(d.suggestedFilename()), 'downloaded under its name', d.suggestedFilename());
    }

    // 5. To the owner by one tap: the PDF with the words, to his chat.
    if (!(await sheet.isVisible())) await press(tile);
    await sheet.locator('[data-owe-wa]:not([disabled])').waitFor({ timeout: 20000 });
    const before = await page.evaluate(() => window.__sent.length);
    check(before === 0, 'nothing went by itself', before);
    await press(sheet.locator('[data-owe-wa]'));
    check(await until(() => page.evaluate(() => window.__sent.length > 0)), 'sent to the owner’s chat');
    const sent = await page.evaluate(() => window.__sent);
    check(sent.length === 1 && sent[0].p === 'file' && sent[0].chat === '971501230000@c.us' && sent[0].text === words && /^Payment due - Test Payer .*\.pdf$/.test(sent[0].name), 'one file, to the owner’s chat, with the words', sent);
    check(await until(async () => !(await sheet.isVisible())), 'the sheet closes');
    await wait(600);

    // 6. One credit alone (№142): paid in part.
    await press(card.getByText('#90317').first());
    const credit = page.locator('.mantine-Modal-content').filter({ has: page.locator('[data-credit-left]') });
    await credit.waitFor({ timeout: 8000 });
    await wait(900);
    await credit.locator('[data-owe-paper]').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(300);
    await shot('5-credit');
    await press(credit.locator('[data-owe-paper]'));
    const one = page.locator('.mantine-Modal-content').filter({ has: page.locator('[data-owe-sheet]') });
    await one.waitFor({ timeout: 8000 });
    check(await until(async () => (await one.locator('[data-owe-pdf]:not([disabled]):not([data-loading])').count()) === 1), 'one credit: its PDF is made');
    await wait(500);
    await shot('6-one');
    const of = await one.locator('[data-owe-figures]').innerText();
    check(/18\.10/.test(of) && /150\.00/.test(of) && /168\.10/.test(of), 'its own figures: left, paid, of the whole', of);
    await press(one.locator('[data-owe-pdf]'));
    await page.locator('.pdfv canvas').first().waitFor({ timeout: 30000 });
    await wait(1200);
    await shot('7-one-pdf');

    // 7. A long account: two months, many purchases.
    const long = made[Object.keys(made).find((k) => k.startsWith('Al Noor'))];
    check(long.text.length >= 5 && /\bpage 1 of/.test(long.text[0]), `the long account: ${long.text.length} pages`);
    check(/…and 2 more positions/.test(long.text.join(' ')), 'a long paper names its first positions');
  } catch (e) {
    errors.push(String(e?.stack ?? e));
    await shot('fail').catch(() => undefined);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAILED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
