const fs = require('fs');
const http = require('http');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

/*
 * v1.143.5: the urgent findings of the audit, in a real browser. Everything is made up; no server of the garage is asked.
 *  file — a page that calls itself «invoice.pdf»: printed and opened beside the app only as a PDF; not a PDF — neither (a PC)
 *  link — «Страница авто»: off stays off when the sheet is opened again, off without a connection says so, «Новая ссылка» (WHERE=phone|desk)
 *  page — the customer's page goes from the screen when its link is turned off
 *  admin — the server's own page: its buttons work, another site's commands do not
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5191/ node e2e/v11435.cjs
 *   PART=file|link|page|admin (all when none)  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v11435');
fs.mkdirSync(OUT, { recursive: true });
const PART = process.env.PART;
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';
const W = L === 'ru' ? { more: 'Ещё', page: 'Страница авто', off: 'Отключить ссылку', isOff: 'Ссылка отключена', later: 'Отключится, когда будет связь' } : { more: 'More', page: 'Car page', off: 'Turn the link off', isOff: 'The link is off', later: 'Turns off when there is a connection' };

(async () => {
  let browser;
  for (const channel of [process.env.E2E_BROWSER || 'chrome', 'msedge', undefined]) {
    try {
      browser = await chromium.launch(channel ? { channel } : {});
      break;
    } catch {
      // next
    }
  }
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const open = async (desk) => {
    const ctx = await browser.newContext({ viewport: desk ? { width: 1440, height: 900 } : { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
    await ctx.addInitScript(([s, l]) => (localStorage.setItem('mygarage.feedback', '0'), localStorage.setItem('mygarage.scheme', s), localStorage.setItem('mygarage.lang', l)), [SCHEME, L]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket|favicon/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
    return { ctx, page };
  };
  const on = (p) => !PART || PART === p;
  try {
    if (on('file')) {
      const { ctx, page } = await open(true);
      await page.goto(BASE + '#/');
      await page.waitForTimeout(1500);
      // What is given to the browser: its type, and whether its code ran in the app.
      await page.evaluate(() => {
        window.__given = [];
        window.__ran = 0;
        // (Chrome with no window falls down when it prints a PDF of any page: the print itself is only noted)
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { get: () => ({ focus() {}, print: () => (window.__printed = 1) }) });
        const make = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (b) => (window.__given.push(b.type), make(b));
        window.open = (u) => (window.__given.push('open ' + String(u).slice(0, 5)), {});
      });
      const show = (kind) =>
        page.evaluate(async (k) => {
          const { viewPdf } = await import('/src/services/documents.ts');
          const wa = await import('/src/services/whatsapp.ts');
          const evil = '<script>parent.__ran = 1; opener && (opener.__ran = 1)</scr' + 'ipt>';
          let bytes = evil;
          if (k === 'both') {
            // a whole PDF with a page's code before it: a reader shows it, a browser told «text/html» would run it
            const { jsPDF } = await import('/node_modules/.vite/deps/jspdf.js').catch(() => ({}));
            const pdf = jsPDF ? new jsPDF().text('made up', 10, 10).output() : null;
            const plain = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF';
            bytes = evil + '\n' + (pdf ?? plain);
          }
          // as it comes from a chat, through the app's own door
          const src = URL.createObjectURL(new Blob([bytes], { type: 'text/html' }));
          const f = await wa.waFileBlob({ id: 'made-up', chat: 'c', t: Date.now(), local: src, file: { name: 'invoice.pdf', mime: 'text/html' } });
          window.__type = f.type;
          window.__given.length = 0;
          // (and past that door: a file with its sender's type)
          viewPdf({ blob: new Blob([bytes], { type: 'text/html' }), filename: 'invoice.pdf' });
        }, kind);
      await show('both');
      await page.locator('.pdfv-page').first().waitFor({ timeout: 30000 });
      check((await page.evaluate(() => window.__type)) === 'application/octet-stream', 'a chat’s file does not keep the type «page»');
      await page.locator('[data-pdf-print]').click();
      await page.locator('[data-pdf-browser]').click();
      await page.waitForTimeout(2500);
      const got = await page.evaluate(() => ({ given: window.__given, ran: window.__ran, printed: window.__printed }));
      check(got.given.filter((x) => !x.startsWith('open')).length === 2 && got.given.every((x) => x === 'application/pdf' || x === 'open blob:') && got.printed === 1, 'printed and opened — only as a PDF', got);
      check(got.ran === 0, 'its code did not run');
      await page.screenshot({ path: `${OUT}/file-both.png` });
      await page.keyboard.press('Escape');
      await page.locator('[data-pdf-viewer]').waitFor({ state: 'detached' });
      await show('page');
      await page.locator('.pdfv-none svg').waitFor({ timeout: 30000 });
      await page.waitForTimeout(600);
      check((await page.locator('[data-pdf-print]').isDisabled()) && (await page.locator('[data-pdf-browser]').isDisabled()), 'not a PDF: neither printed nor opened');
      check(await page.locator('[data-pdf-share]').isEnabled(), '…only saved');
      await page.screenshot({ path: `${OUT}/file-page.png` });
      await page.keyboard.press('Escape');
      // a real one, as before
      await page.evaluate(async () => {
        const { viewPdf } = await import('/src/services/documents.ts');
        viewPdf({ blob: new Blob(['%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'], { type: 'application/pdf' }), filename: 'real.pdf' });
      });
      await page.locator('.pdfv-page').first().waitFor({ timeout: 30000 });
      check((await page.locator('[data-pdf-print]').isEnabled()) && (await page.locator('[data-pdf-browser]').isEnabled()), 'a real PDF is printed and opened as before');
      await ctx.close();
    }

    if (on('link')) {
      const desk = process.env.WHERE === 'desk';
      const { ctx, page } = await open(desk);
      const tag = `${desk ? 'desk' : 'phone'}-${SCHEME}-${L}`;
      const press = (loc) => (desk ? loc.click() : loc.tap());
      await page.goto(BASE + '#/');
      await page.waitForTimeout(1500);
      const job = await page.evaluate(async () => {
        const { checkIn } = await import('/src/services/orders.ts');
        const cp = await import('/src/services/clientPage.ts');
        window.__srv = {};
        window.__away = false;
        const net = () => {
          if (window.__away) throw new Error('no connection');
        };
        cp.setPagesTransport({ info: async () => ({ c: 'Gr4ge7' }), page: async (id) => (net(), void (window.__srv[id] = window.__srv[id] ?? 'on')), off: async (id, off) => (net(), void (id in window.__srv && (window.__srv[id] = off ? 'off' : 'on'))) });
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'C', number: String(40000 + Math.floor(Math.random() * 50000)) }, make: 'Toyota', model: 'Camry', name: 'Made Up Owner', phone: '', docLanguage: 'en', complaint: 'Noise', arrivedNow: true });
        return { id: o.id, vehicleId: o.vehicleId };
      });
      const top = (sel) => page.locator(desk ? sel : `.screen[data-role="top"] ${sel}`);
      const sheet = async () => {
        await page.goto(BASE + `#/orders/${job.id}`);
        await page.waitForTimeout(1200);
        // (a wide PC has the tiles beside the job)
        if (!desk) await press(top(`button[aria-label="${W.more}"]:visible`).first());
        await press((desk ? page : page.getByRole('dialog')).locator('.action-tile:visible, .desk-actions button:visible, [data-tile]:visible', { hasText: W.page }).first());
        await page.locator('.cp-sheet').waitFor({ timeout: 20000 });
        await page.waitForTimeout(800);
      };
      const shut = async () => {
        await page.keyboard.press('Escape');
        await page.locator('.cp-sheet').waitFor({ state: 'detached', timeout: 10000 });
        await page.waitForTimeout(500);
      };
      const srv = () => page.evaluate(() => window.__srv);
      const state = () => page.locator('[data-cp-state]').innerText();
      await sheet();
      const first = Object.keys(await srv())[0];
      check(Object.keys(await srv()).length === 1, 'one link made, though asked for twice at once', await srv());
      await page.locator('[data-cp-off]').scrollIntoViewIfNeeded();
      await press(page.locator('[data-cp-off]'));
      await page.locator('[data-cp-new]').waitFor({ timeout: 10000 });
      check((await srv())[first] === 'off' && (await state()) === W.isOff, 'turned off — the server has said so', await srv());
      await page.locator('.cp-head').scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/link-off-${tag}.png` });
      await shut();
      await sheet();
      check((await srv())[first] === 'off' && (await state()) === W.isOff && (await page.locator('[data-cp-send]').count()) === 0, 'the sheet opened again — still off');
      const sizes = await page.locator('[data-cp-new], [data-cp-on]').evaluateAll((b) => b.map((x) => ({ h: x.getBoundingClientRect().height, cut: x.scrollWidth > x.clientWidth + 1 })));
      check(sizes.length === 2 && sizes.every((s) => s.h >= (desk ? 36 : 44) && !s.cut), 'both buttons whole, 44 and more under a finger', sizes);
      await press(page.locator('[data-cp-on]'));
      await page.locator('[data-cp-send]').waitFor({ timeout: 10000 });
      check((await srv())[first] === 'on', '«Включить снова» — on');
      // no connection
      await page.evaluate(() => (window.__away = true));
      await press(page.locator('[data-cp-off]'));
      await page.locator('[data-cp-new]').waitFor({ timeout: 10000 });
      check((await state()) === W.later && (await srv())[first] === 'on', 'no connection — «отключится, когда будет связь»', await state());
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/link-later-${tag}.png` });
      await page.evaluate(() => (window.__away = false));
      await press(page.locator('[data-cp-new]'));
      await page.locator('[data-cp-send]').waitFor({ timeout: 10000 });
      const after = await srv();
      const second = Object.keys(after).find((k) => k !== first);
      check(after[first] === 'off' && after[second] === 'on', '«Новая ссылка»: the old one off, another on', after);
      check((await page.locator('.cp-actions a').getAttribute('href')).endsWith(second), 'the sheet gives the new address');
      await page.screenshot({ path: `${OUT}/link-new-${tag}.png` });
      await shut();
      // the car sold
      await page.evaluate(async (v) => {
        const c = await import('/src/services/customers.ts');
        const next = await c.createCustomer({ name: 'Made Up Next', phone: '+971500000002', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
        await c.changeVehicleOwner(v, next.id);
      }, job.vehicleId);
      let sold;
      for (let k = 0; k < 50 && (sold = await srv())[second] !== 'off'; k++) await page.waitForTimeout(200);
      check(sold[second] === 'off', 'the car sold — the link of who had it goes off by itself', sold);
      // the job is still the former owner's: the page of the car (the next one's now) is not offered in it
      if (!desk) await press(top(`button[aria-label="${W.more}"]:visible`).first());
      await page.locator('.action-tile:visible').first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(600);
      check((await page.locator('.action-tile:visible', { hasText: W.page }).count()) === 0, 'in the former owner’s job «Страница авто» is not offered');
      await ctx.close();
    }

    if (on('page')) {
      let off = false;
      const the = { v: 2, lang: 'en', made: new Date().toISOString(), garage: { name: 'MADE UP GARAGE', phone: '+97140000000' }, customer: { name: 'Mr Made Up' }, car: { title: 'Toyota Camry', plate: { emirate: 'DXB', code: 'C', number: '40001' } }, visits: [], media: [], brief: '' };
      const garage = http.createServer((req, res) => {
        const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
        res.writeHead(off ? 410 : 200, cors).end(JSON.stringify(off ? { ok: false, off: true, garage: the.garage } : the));
      });
      await new Promise((r) => garage.listen(0, '127.0.0.1', r));
      const { ctx, page } = await open(false);
      await page.goto(`${BASE}car.html?server=${encodeURIComponent(`http://127.0.0.1:${garage.address().port}`)}#Gr4ge7k7Qm2Xa9rT`);
      await page.locator('.cp-head h1').waitFor({ timeout: 30000 });
      check(/Mr Made Up/.test(await page.locator('body').innerText()), 'the customer’s page is open');
      off = true;
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.locator('.cp-note h1').waitFor({ timeout: 15000 });
      const left = await page.evaluate(() => ({ text: document.body.innerText, kept: Object.values(localStorage).join(' ') }));
      check(!/Mr Made Up|Camry/.test(left.text + left.kept), 'turned off — gone from the screen and from the phone’s memory', left.text);
      await page.screenshot({ path: `${OUT}/page-off.png` });
      off = false;
      await page.reload();
      await page.locator('.cp-head h1').waitFor({ timeout: 15000 });
      check(true, 'on again — it reads again');
      await ctx.close();
      garage.close();
    }

    if (on('admin')) {
      const { createAdmin } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'server', 'src', 'admin.mjs')).href);
      const done = [];
      let code = '111111';
      const store = { devices: () => [{ id: 'd1', name: 'Made up iPhone', created_at: new Date().toISOString(), last_seen: new Date().toISOString(), revoked: 0 }], mainDevice: () => null, metaGet: () => '', metaSet: () => {}, counts: () => ({ records: 3, byTable: {}, files: 0, bytes: 0, rev: 3 }), revoke: (id) => done.push(`revoke ${id}`), push: () => (done.push('records'), 1) };
      const srv = http.createServer(createAdmin({ store, config: { dataDir: 'C:\\MadeUp', adminHost: '127.0.0.1' }, pairing: { current: () => ({ code, until: Date.now() + 60_000 }), issue: () => ((code = '222222'), done.push('code'), { code }) }, publicUrl: () => 'https://made-up.example', ai: { status: () => ({ on: false }), setKey: () => done.push('key') } }));
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const at = `http://localhost:${srv.address().port}`;
      const { ctx, page } = await open(true);
      await page.goto(at + '/');
      await page.getByText('111').first().waitFor({ timeout: 10000 });
      await page.screenshot({ path: `${OUT}/admin.png` });
      await page.evaluate(() => window.newCode());
      await page.waitForTimeout(500);
      await page.locator('#aikey').fill('A'.repeat(30));
      await page.evaluate(() => window.saveKey());
      await page.waitForTimeout(500);
      check(done.join() === 'code,key', 'the page’s own buttons work', done);
      // another site on this computer: a form, a fetch that asks for no leave, a frame
      done.length = 0;
      const { ctx: c2, page: evil } = await open(true);
      await evil.goto(BASE + 'car.html');
      await evil.evaluate(async (to) => {
        const body = JSON.stringify({ key: 'B'.repeat(30) });
        await fetch(to + '/ai-key', { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body }).catch(() => undefined);
        await fetch(to + '/records', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MyGarage-Page': '1' }, body: '{}' }).catch(() => undefined);
        const f = document.createElement('form');
        f.method = 'POST';
        f.enctype = 'text/plain';
        f.action = to + '/code';
        f.target = 'x';
        const i = document.createElement('iframe');
        i.name = 'x';
        document.body.append(i, f);
        f.submit();
      }, at);
      await evil.waitForTimeout(1500);
      check(done.length === 0, 'another site’s commands do nothing', done);
      await c2.close();
      await ctx.close();
      srv.close();
    }
  } catch (e) {
    errors.push(e.message);
    console.log(e.stack);
  } finally {
    await browser.close();
  }
  // (a refused command is an error of the other site's console, not of ours)
  const real = errors.filter((e) => !/CORS policy|'localStorage' property|X-Frame-Options|frame-ancestors|Refused to (display|frame)|Framing/.test(e));
  console.log(real.length ? `\nFAILED (${real.length}):\n${real.join('\n')}` : '\nall ok');
  process.exit(real.length ? 1 : 0);
})();
