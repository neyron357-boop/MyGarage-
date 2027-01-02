const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { marksIn } = require('../scripts/clean-marks.cjs');
/*
 * RC 0.2 — a clean profile: a garage that installs the candidate says its name and country, takes its first car and gives its first
 * invoice; nothing of the garage the app was first made for is anywhere on the way (scripts/clean-marks.cjs), the import and scanner
 * screens of its own are not shown.
 *   node e2e/rc02.cjs [base]        ONLY=390|390dark|desk|papers|build|server — one of them
 * `build` — the same on the built app (dist, served here on PORT, 5294): npm run build first. `server` — the built app as it is installed
 * (its worker, nothing switched for the tests), two phones and an empty server of their own (server/src, ports 5295 and 5296).
 * Shots and the PDFs — test-results/rc02/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5284/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'rc02');
const DIST = path.join(__dirname, '..', 'dist');
const RUNS = [
  { name: '390', w: 390, h: 844, lang: 'ru', country: 'KZ', phone: '701 000 00 01' },
  { name: '390dark', w: 390, h: 844, lang: 'en', country: 'AE', phone: '50 000 0000', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', country: 'RU', phone: '900 000 00 01' },
  { name: 'build', w: 390, h: 844, lang: 'ru', country: 'UZ', phone: '90 000 00 01', build: true },
].filter((r) => !process.env.ONLY || process.env.ONLY === r.name);
const W = {
  ru: { accept: 'Принять', plate: 'Номер', issue: 'Выписать инвойс', done: /^Готово/, connect: 'Адрес сервера', diag: 'Диагностика' },
  en: { accept: 'Accept', plate: 'Number', issue: 'Issue invoice', done: /^Done/, connect: 'Server address', diag: 'Diagnostics' },
};
const failed = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed.push(what);
};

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

const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', webmanifest: 'application/manifest+json', wasm: 'application/wasm', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2', ttf: 'font/ttf' };
/** The built app on a port of its own. */
function serveDist() {
  const server = require('http').createServer((q, r) => {
    const f = path.join(DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(DIST) || !fs.existsSync(f)) return void r.writeHead(404).end();
    r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] ?? 'application/octet-stream' });
    fs.createReadStream(f).pipe(r);
  });
  const port = Number(process.env.PORT || 5294);
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done({ url: `http://127.0.0.1:${port}/`, close: () => server.close() })));
}

/** Everything the base says, as text — read past the app: the built one has no modules to ask. */
const baseText = (page) =>
  page.evaluate(async () => {
    let out = '';
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise((ok, no) => Object.assign(indexedDB.open(name), { onsuccess: (e) => ok(e.target.result), onerror: no }));
      for (const s of db.objectStoreNames) {
        const rows = await new Promise((ok) => (db.transaction(s).objectStore(s).getAll().onsuccess = (e) => ok(e.target.result)));
        out += `${s}: ${JSON.stringify(rows)}\n`;
      }
      db.close();
    }
    return out;
  });
/** One store's rows. */
const rowsOf = (text, store) => JSON.parse(text.split('\n').find((l) => l.startsWith(`${store}: `))?.slice(store.length + 2) ?? '[]');
/** A heading set letter by letter is a word again. */
const said = (text) => text.replace(/\s+/g, '');
const asked = (page) => page.locator('.garage-step');
const clean = async (page, what) => check(!marksIn(await page.evaluate(() => `${document.title}\n${document.documentElement.outerHTML}`)).length, `${what}: nothing of another garage on the screen`);

async function go(browser, r) {
  const site = r.build ? await serveDist() : undefined;
  const base = site?.url ?? BASE;
  const t = W[r.lang];
  const ctx = await browser.newContext({ viewport: { width: r.w, height: r.h }, deviceScaleFactor: r.w < 800 ? 2 : 1, locale: r.lang === 'ru' ? 'ru-RU' : 'en-US', serviceWorkers: 'block' });
  await ctx.addInitScript(({ scheme, lang }) => {
    localStorage.setItem('dev.clean', '1');
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', scheme ?? 'light');
    localStorage.setItem('mygarage.lang', lang);
  }, r);
  const page = await ctx.newPage();
  const errors = [];
  const outside = new Set();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  page.on('request', (q) => !q.url().startsWith(base) && !/^(blob|data):/.test(q.url()) && outside.add(new URL(q.url()).host));
  const shot = (n) => page.waitForTimeout(450).then(() => page.screenshot({ path: path.join(OUT, `${r.name}-${n}.png`) }));
  // (a finger's pace: ui/tapGuard.ts drops a tap on what the last one put under it)
  const press = async (l) => (await page.waitForTimeout(450), l.click());

  // 1. The first step, and nothing of the app behind it.
  await page.goto(base);
  await asked(page).waitFor();
  await page.waitForTimeout(600);
  check((await page.locator('.screen, .page-shell, .app-nav').count()) === 0, `${r.name}: the first step stands alone`);
  const go = page.locator('[data-start-go]');
  check(await go.isDisabled(), `${r.name}: no garage without a name`);
  // (a PC's controls are a mouse's)
  const small = r.w > 800 ? [] : await asked(page).locator('button, input').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.outerHTML.slice(0, 80)));
  check(!small.length, `${r.name}: every target is 44 high (${small.join(' ')})`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1), `${r.name}: it fits the window`);
  await shot('1-first');
  // A second device: the server's sheet from here, closed — still the first step, no garage made.
  await press(page.locator('[data-start-connect]'));
  await page.getByLabel(t.connect).waitFor();
  await shot('1b-connect');
  await page.keyboard.press('Escape');
  await page.getByLabel(t.connect).waitFor({ state: 'detached' });
  check(rowsOf(await baseText(page), 'settings')[0]?.name === '', `${r.name}: the server’s sheet made no garage`);
  // A copy, the demo, the server — in Settings; back — the first step again.
  await press(page.locator('[data-start-data]'));
  await page.locator('.reset-list').waitFor();
  check((await page.getByText(/Eaglecart/i).count()) === 0, `${r.name}: no import of another program`);
  await page.goto(`${base}#/`);
  await asked(page).waitFor();

  await page.locator('[data-start-name]').fill('Test Auto Service');
  check(await go.isDisabled(), `${r.name}: the country is asked too`);
  await press(page.locator(`[data-start-country="${r.country}"]`));
  const code = await page.locator('[data-start-phone]').inputValue();
  check(/^\+\d+ $/.test(code), `${r.name}: the phone starts with the country’s code («${code}»)`);
  await page.locator('[data-start-phone]').focus();
  await page.waitForTimeout(100);
  await page.keyboard.type(r.phone);
  await shot('2-filled');
  await clean(page, `${r.name} first step`);
  await press(go);
  await asked(page).waitFor({ state: 'detached' });
  await page.locator('.screen, .page-shell').first().waitFor();
  await shot('3-board');
  await clean(page, `${r.name} board`);
  const s = rowsOf(await baseText(page), 'settings')[0];
  check(s.name === 'Test Auto Service' && s.country === r.country && s.phone === code + r.phone && s.vatRateBp === 500 && !s.trn && !s.nameAr && !s.logoDataUrl, `${r.name}: the name, the country, the phone kept, nothing else of anyone’s`);
  await page.reload();
  await page.locator('.screen, .page-shell').first().waitFor();
  await page.waitForTimeout(500);
  check((await asked(page).count()) === 0, `${r.name}: asked once`);

  // 2. What is the first garage's own is not in the menus.
  if (r.w < 800) {
    await press(page.locator('[data-more]'));
    await page.locator('[data-more-row="settings"]').waitFor();
    check((await page.locator('[data-more-row="diagnostics"]').count()) === 0, `${r.name}: no scanner in the menu`);
    await page.keyboard.press('Escape');
  } else check((await page.locator('.app-nav [href*="/diagnostics"], .app-nav [data-route*="/diagnostics"]').count()) === 0 && (await page.locator('.app-nav').getByText(t.diag, { exact: true }).count()) === 0, `${r.name}: no scanner in the menu`);

  // 3. The first car.
  await page.goto(`${base}#/orders/new`);
  const front = (sel) => page.locator(`.screen[data-role="top"] ${sel}, .page-shell ${sel}`);
  await front(`[aria-label="${t.plate}"]`).first().fill('11111');
  check((await front('[data-doc-input]').count()) === 0, `${r.name}: no job from another program’s PDF`);
  await press(page.getByRole('button', { name: 'Nissan', exact: true }));
  await press(page.getByRole('button', { name: 'Sunny', exact: true }));
  await press(page.getByRole('button', { name: t.accept }).first());
  await page.waitForURL(/orders\/(?!new)[\w-]+/);
  const id = page.url().match(/orders\/([\w-]+)/)[1];
  await shot('4-job');
  if (r.build) {
    await clean(page, `${r.name} job`);
  } else {
    // (the lines and the customer's word — by the services: the lines' own sheet is other scripts' matter)
    await page.evaluate(async (id) => {
      const { addItem } = await import('/src/services/estimate.ts');
      await addItem(id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 24000 });
      await addItem(id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 10000 });
      await (await import('/src/services/settings.ts')).saveSettings({ name: '' });
    }, id);
    // A quote in nobody's name: the name is asked before the customer's message opens, and it goes on with it.
    await page.waitForTimeout(900);
    await press(page.locator('[data-to-client]:visible').first());
    await page.locator('[data-garage-ask]').waitFor();
    check((await page.locator('[data-send-words]:visible').count()) === 0, `${r.name}: no quote without a seller`);
    await shot('4a-quote-ask');
    await page.locator('[data-garage-ask]').fill('Test Auto Service');
    await page.waitForTimeout(450);
    await page.locator('[data-garage-ask]').press('Enter');
    const words = page.locator('textarea[data-send-words]:visible').first();
    await words.waitFor();
    check(/FRONT BRAKE PADS/.test(await words.inputValue()), `${r.name}: named — the quote goes on`);
    await shot('4b-quote');
    await page.keyboard.press('Escape');
    await words.waitFor({ state: 'detached' });
    const quote = await page.evaluate(async (id) => {
      const { blob } = await (await import('/src/services/documents.ts')).quotationPdf(id);
      return (await (await import('/src/services/pdfText.ts')).pdfTextItems(new File([blob], 'q.pdf'))).map((x) => x.str).join(' ');
    }, id);
    check(/Test Auto Service/.test(quote), `${r.name}: its PDF has the seller`);
    await page.evaluate(async (id) => {
      const { recordDecisions, sendVersion } = await import('/src/services/estimate.ts');
      const v = await sendVersion(id, { via: 'in_person' });
      await recordDecisions(v.id, v.items.map((i) => ({ itemId: i.itemId, decision: 'approve' })), 'in_person');
    }, id);
    // 4. The name taken off in Settings meanwhile: the invoice asks for it — and goes on.
    await page.evaluate(async () => (await import('/src/services/settings.ts')).saveSettings({ name: '' }));
    await page.waitForTimeout(700);
    check((await asked(page).count()) === 0, `${r.name}: work already here is not stopped for a name`);
    await press(page.getByRole('button', { name: t.done }).first());
    await press(page.getByRole('dialog').getByRole('button', { name: t.issue }));
    await page.locator('[data-garage-ask]').waitFor();
    await shot('5-ask');
    await page.locator('[data-garage-ask]').fill('Test Auto Service');
    await page.waitForTimeout(450);
    await page.locator('[data-garage-ask]').press('Enter');
    await page.getByText(/INV-/).first().waitFor();
    await shot('6-invoiced');
    const pdf = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { invoicePdf } = await import('/src/services/documents.ts');
      const { pdfTextItems } = await import('/src/services/pdfText.ts');
      const inv = (await db.invoices.where('orderId').equals(id).toArray())[0];
      const { blob } = await invoicePdf(inv.id);
      const text = (await pdfTextItems(new File([blob], 'i.pdf'))).map((x) => x.str).join(' ');
      return { text, size: blob.size, seller: inv.seller };
    }, id);
    check(pdf.size > 20_000 && pdf.seller.name === 'Test Auto Service' && /Test Auto Service/.test(pdf.text) && /INV-/.test(pdf.text), `${r.name}: the invoice is the garage’s (${pdf.size} bytes)`);
    check(!/TRN|TAXINVOICE|TaxID|NEXRON/.test(said(pdf.text)) && /INVOICE/.test(said(pdf.text)), `${r.name}: no tax number — «INVOICE», no empty place for it`);
    check(!marksIn(pdf.text).length, `${r.name}: nothing of another garage in the PDF`);
    await clean(page, `${r.name} invoice`);
  }
  const all = await baseText(page);
  check(!marksIn(all).length && !marksIn(all, { code: true }).length, `${r.name}: nothing of another garage in the base`);
  await page.goto(`${base}#/settings?tab=business`);
  await front('input[dir="rtl"]').first().waitFor();
  await shot('7-settings');
  await clean(page, `${r.name} settings`);
  check(!errors.length, `${r.name}: no errors in the console ${errors.join(' | ')}`);
  check(!outside.size, `${r.name}: nothing asked of other sites ${[...outside].join(', ')}`);
  await ctx.close();
  site?.close();
}

/** A garage that connects to its own new server first: the name is asked after all, its next phone takes it; the pages beside the app. */
async function server(browser) {
  const site = await serveDist();
  const [port, admin] = [5295, 5296];
  const own = `http://127.0.0.1:${port}`;
  const data = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rc02-'));
  const proc = require('child_process').spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', '..', 'server', 'src', 'main.mjs')], {
    env: { ...process.env, DATA_DIR: data, PORT: String(port), ADMIN_PORT: String(admin), PUBLIC_URL: own, RELAY_URL: '', ALLOWED_ORIGINS: site.url.slice(0, -1) },
    stdio: 'ignore',
  });
  const phone = async (name) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
    const page = await ctx.newPage();
    const errors = [];
    const outside = new Set();
    // (a connected app looks for its server on this very computer first: nobody there here — services/sync/route.ts)
    const near = 'http://127.0.0.1:8787/';
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !m.location().url.startsWith(near) && errors.push(m.text().slice(0, 300)));
    page.on('request', (q) => ![site.url, own, near].some((x) => q.url().startsWith(x)) && !/^(blob|data):/.test(q.url()) && outside.add(new URL(q.url()).host));
    await page.goto(site.url);
    await asked(page).waitFor();
    const shot = (n) => page.waitForTimeout(450).then(() => page.screenshot({ path: path.join(OUT, `server-${name}-${n}.png`) }));
    const connect = async () => {
      await page.waitForTimeout(450);
      await page.locator('[data-start-connect]').click();
      await page.getByLabel(W.ru.connect).fill(own);
      const { code } = await (await fetch(`http://127.0.0.1:${admin}/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' } })).json();
      await page.getByPlaceholder('000000').fill(code);
      await page.waitForTimeout(450);
      await page.getByRole('dialog').getByRole('button', { name: 'Подключить' }).click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('mygarage.sync.state') ?? '{}').lastAt);
      await page.waitForTimeout(900);
    };
    return { ctx, page, errors, outside, shot, connect };
  };
  try {
    for (let i = 0; i < 100 && !(await fetch(`${own}/api/health`).then((x) => x.ok, () => false)); i++) await new Promise((x) => setTimeout(x, 100));
    const a = await phone('a');
    check((await a.page.locator('.fb-fab').count()) === 0, 'server: no developer’s pencil over the first step');
    const sw = await a.page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then((x) => !!x.active), new Promise((x) => setTimeout(x, 30_000))]));
    check(sw === true, 'server: the app is kept for no network from the first step on');
    const beside = await a.ctx.newPage();
    for (const f of ['car.html', 'car.html?x=1', 'mechanic.html?x=1']) {
      await beside.goto(site.url + f);
      check(!(await beside.locator('#root').count()), `server: ${f} is its own page, not the app («${await beside.title()}»)`);
    }
    await beside.close();
    await a.ctx.setOffline(true);
    await a.page.reload();
    check(await asked(a.page).waitFor().then(() => true, () => false), 'server: the first step opens with no network');
    await a.ctx.setOffline(false);
    await a.connect();
    check((await asked(a.page).count()) === 1 && (await a.page.locator('[data-start-connect]').count()) === 0, 'server: connected to an empty server, the name is still asked');
    await a.shot('1-connected');
    await a.page.reload();
    check(await asked(a.page).waitFor().then(() => true, () => false), 'server: opened again, asked again');
    await a.page.locator('[data-start-name]').fill('Test Auto Service');
    await a.page.locator('[data-start-country="KZ"]').click();
    await a.page.waitForTimeout(450);
    await a.page.locator('[data-start-go]').click();
    await asked(a.page).waitFor({ state: 'detached' });
    await a.page.locator('.screen').first().waitFor();
    check((await a.page.locator('.fb-fab').count()) === 0, 'server: nor over the board');
    // (sent a few seconds after it is written)
    await a.page.waitForTimeout(6000);
    const b = await phone('b');
    await b.connect();
    await asked(b.page).waitFor({ state: 'detached' });
    const s = rowsOf(await baseText(b.page), 'settings')[0];
    check(s.name === 'Test Auto Service' && s.country === 'KZ', 'server: the next phone takes the garage’s name');
    await b.shot('1-board');
    await a.page.waitForTimeout(3000);
    check(rowsOf(await baseText(a.page), 'settings')[0].name === 'Test Auto Service', 'server: and leaves the first one’s as it is');
    const errors = [...a.errors, ...b.errors];
    check(!errors.length, `server: no errors in the console ${errors.join(' | ')}`);
    check(!a.outside.size && !b.outside.size, `server: nothing asked of other sites ${[...a.outside, ...b.outside].join(', ')}`);
    await a.ctx.close();
    await b.ctx.close();
  } finally {
    proc.kill();
    site.close();
    setTimeout(() => fs.rmSync(data, { recursive: true, force: true }), 300);
  }
}

/** The customer's papers of an invented garage, with a logo, a tax number and Arabic and without each — to be looked at. */
async function papers(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => localStorage.setItem('dev.clean', '1'));
  const page = await ctx.newPage();
  await page.goto(BASE);
  await asked(page).waitFor();
  const HOW = { bare: {}, full: { all: true }, logo: { logo: true }, trn: { trn: true } };
  for (const [name, how] of Object.entries(HOW)) {
    const out = await page.evaluate(async (how) => {
      const { db } = await import('/src/db/db.ts');
      const { saveSettings } = await import('/src/services/settings.ts');
      const { TEST_GARAGE } = await import('/src/testGarage.ts');
      const docs = await import('/src/services/documents.ts');
      const { loadPdfjs } = await import('/src/services/pdfText.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, recordDecisions, sendVersion } = await import('/src/services/estimate.ts');
      const { addPayment, quickInvoice } = await import('/src/services/money.ts');
      const c = document.createElement('canvas');
      Object.assign(c, { width: 300, height: 140 });
      const x = c.getContext('2d');
      Object.assign(x, { fillStyle: '#1c1c1e', font: 'bold 92px sans-serif' });
      x.fillRect(0, 0, 300, 140);
      x.fillStyle = '#fff';
      x.fillText('TEST', 24, 104);
      await saveSettings({
        name: 'Test Auto Service', address: 'Abay Avenue 1, Almaty', phone: '+7 701 000 00 01', email: '',
        trn: how.trn || how.all ? TEST_GARAGE.trn : '', nameAr: how.all ? TEST_GARAGE.nameAr : undefined, addressAr: how.all ? TEST_GARAGE.addressAr : undefined,
        logoDataUrl: how.logo || how.all ? c.toDataURL('image/png') : undefined,
      });
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '11111' }, make: 'Toyota', model: 'Camry', name: 'Test Customer', phone: '+971500000009', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 24000 });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 10000 });
      const v = await sendVersion(o.id, { via: 'whatsapp' });
      await recordDecisions(v.id, v.items.map((i) => ({ itemId: i.itemId, decision: 'approve' })), 'messenger');
      const inv = await quickInvoice(o.id);
      const p = await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
      const { getOrCreateInspection } = await import('/src/services/inspections.ts');
      const insp = await getOrCreateInspection(o.id, 'intake');
      const { payslipPdf } = await import('/src/services/payroll.ts');
      const { statementPdf } = await import('/src/services/debtDocs.ts');
      const staff = (await db.employees.toArray())[0];
      const day = (await import('/src/domain/dates.ts')).dubaiDate();
      const files = { invoice: (await docs.invoicePdf(inv.id)).blob, quotation: (await docs.versionPdf(v.id)).blob, receipt: (await docs.receiptPdf(p.id)).blob, act: (await docs.inspectionPdf(insp.id)).blob, statement: (await statementPdf(o.customerId, { from: day, to: day })).blob, payslip: (await payslipPdf(staff.id, day.slice(0, 7))).blob, jobcard: (await docs.jobCardPdf(o.id)).blob };
      const pdfjs = await loadPdfjs();
      const pics = {};
      const texts = {};
      for (const [k, b] of Object.entries(files)) {
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(await b.arrayBuffer()) }).promise;
        const pg = await pdf.getPage(1);
        texts[k] = (await pg.getTextContent()).items.map((i) => i.str).join(' ');
        const view = pg.getViewport({ scale: 1.6 });
        const cv = Object.assign(document.createElement('canvas'), { width: view.width, height: view.height });
        await pg.render({ canvasContext: cv.getContext('2d'), viewport: view }).promise;
        pics[k] = cv.toDataURL('image/png').split(',')[1];
      }
      for (const x of ['orders', 'vehicles', 'customers', 'customerVehicles']) await db[x]?.clear();
      return { pics, texts };
    }, how);
    for (const [k, b] of Object.entries(out.pics)) fs.writeFileSync(path.join(OUT, `paper-${name}-${k}.png`), Buffer.from(b, 'base64'));
    const taxed = !!(how.trn || how.all);
    check(said(out.texts.invoice).includes('TAXINVOICE') === taxed, `papers ${name}: «${taxed ? 'TAX INVOICE' : 'INVOICE'}»`);
    for (const [k, x] of Object.entries(out.texts)) {
      check(/Test Auto Service/.test(x), `papers ${name}: the ${k} is the garage’s`);
      check(taxed || !/TRN|TaxID/.test(said(x)), `papers ${name}: no empty tax number on the ${k}`);
      check(!/NEXRON|undefined|null/.test(x) && !marksIn(x).length, `papers ${name}: nobody else on the ${k}`);
    }
  }
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  try {
    for (const r of RUNS) await go(browser, r).catch((e) => check(false, `${r.name}: ${e.message.split('\n').slice(0, 4).join(' ')}`));
    if (!process.env.ONLY || process.env.ONLY === 'papers') await papers(browser).catch((e) => check(false, `papers: ${e.message.split('\n').slice(0, 4).join(' ')}`));
    if (!process.env.ONLY || process.env.ONLY === 'server') await server(browser).catch((e) => check(false, `server: ${e.message.split('\n').slice(0, 4).join(' ')}`));
  } finally {
    await browser.close();
  }
  console.log(failed.length ? `\n${failed.length} failed` : '\nall passed');
  process.exit(failed.length ? 1 : 0);
})();
