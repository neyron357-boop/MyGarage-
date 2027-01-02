const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const { chromium } = require('playwright');
/*
 * The app and the commercial server on this computer (docs/production/server.md): two garages made from their phones, an admin at a PC, a
 * mechanic's phone — signed in and out, asked in, let go; a phone handed from one garage to the other with work not sent; the server
 * started again, a garage suspended; the customer's page by its link. Its own dev server (the address in the build) and its own cloud
 * server, in a folder of their own; invented data only. Shots — test-results/cloud/.
 *   node e2e/cloud.cjs          APP_PORT=5297 CLOUD_PORT=5298 BARE_PORT=5299 (a build that says no address: it is typed)
 */
const APP = Number(process.env.APP_PORT || 5297);
const PORT = Number(process.env.CLOUD_PORT || 5298);
const BARE = Number(process.env.BARE_PORT || 5299);
const BASE = `http://localhost:${APP}/`;
const SERVER = `http://127.0.0.1:${PORT}`;
const ROOT = path.join(__dirname, '..');
const CLOUD = path.join(ROOT, '..', 'server', 'src', 'cloud');
const OUT = path.join(ROOT, 'test-results', 'cloud');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-cloud-'));
const NODE = ['--disable-warning=ExperimentalWarning'];
const PASSWORD = 'long enough 1';
const AT = '2026-12-20T08:00:00.000Z';
/** What of the first garage nobody else may ever hold. */
const SECRET = /SECRETCUSTOMER|77010000077|7777\.77|777777|5555\.55|555555/;
const failed = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed.push(what);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(ok, what, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await Promise.resolve(ok()).catch(() => false)) return check(true, what);
  check(false, what);
}

const started = [];
const run = (cmd, args, env, cwd) => {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, cwd, stdio: 'ignore' });
  started.push(p);
  return p;
};
const answers = async (url) => {
  for (let i = 0; i < 300; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await sleep(100);
  }
  throw new Error(`no answer: ${url}`);
};
let cloud;
async function startCloud() {
  cloud = run(process.execPath, [...NODE, path.join(CLOUD, 'main.mjs')], { DATA_DIR: DATA, PORT: String(PORT), SIGNUP: 'open', ALLOWED_ORIGINS: `${BASE.slice(0, -1)},http://localhost:${BARE}`, BACKUP_GAP_SECONDS: '1' });
  await answers(`${SERVER}/api/ready`);
}
const stopCloud = () => new Promise((done) => (cloud.once('exit', done), cloud.kill('SIGTERM')));
const cli = (...args) => promisify(execFile)(process.execPath, [...NODE, path.join(CLOUD, 'cli.mjs'), ...args], { env: { ...process.env, DATA_DIR: DATA } });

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

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' };
const ALMATY = { timezoneId: 'Asia/Almaty' };
const DESK = { viewport: { width: 1440, height: 900 } };
const outside = new Set();
async function device(browser, name, how) {
  const ctx = await browser.newContext({ ...how, locale: 'ru-RU' });
  await ctx.addInitScript(() => localStorage.setItem('dev.clean', '1'));
  const d = { ctx, name, errors: [], deaf: false, wa: [] };
  // Everything any of its windows asks for: the app's own address and the server's, nobody else's.
  ctx.on('request', (r) => {
    if (r.url().includes('/api/wa') || (r.headers()['x-path'] ?? '').startsWith('/api/wa')) d.wa.push(r.url());
    if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(BASE) && !r.url().startsWith(`${SERVER}/`)) outside.add(`${name}: ${r.url().slice(0, 120)}`);
  });
  await ctx.route(`${SERVER}/**`, (route) => (d.deaf ? route.abort() : route.continue()));
  d.page = await open(d);
  return d;
}
async function open(d, at = '') {
  const page = await d.ctx.newPage();
  page.on('pageerror', (e) => d.errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|net::ERR|WebSocket|404|503|stageErr.workNotDone/.test(m.text()) && d.errors.push(m.text().slice(0, 300)));
  await page.goto(BASE + at);
  return page;
}
const shot = async (page, name) => {
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
};
const words = (page) => page.evaluate(() => document.body.innerText);
/** Everything kept in the browser of a garage: every base and the storage. */
const allKept = (page) =>
  page.evaluate(async () => {
    let out = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise((ok, no) => Object.assign(indexedDB.open(name), { onsuccess: (e) => ok(e.target.result), onerror: no }));
      for (const s of db.objectStoreNames) out += `${s}: ${JSON.stringify(await new Promise((ok) => (db.transaction(s).objectStore(s).getAll().onsuccess = (e) => ok(e.target.result))))}\n`;
      db.close();
    }
    for (const c of await caches.keys()) out += c;
    return out;
  });
const inBase = (page, fn, arg) =>
  page.evaluate(
    async ([src, a]) => {
      const { db } = await import('/src/db/db.ts');
      return new Function('db', 'a', `return (${src})(db, a)`)(db, a);
    },
    [fn.toString(), arg],
  );
const pick = (page, what) => page.locator(what).locator('visible=true').first();
const fill = (page, what, text) => pick(page, `${what} input, input${what}`).fill(text);
const mode = async (page, label) => page.locator('[data-account-mode]').getByText(label, { exact: true }).click();

async function login(page, who, button = '[data-start-connect]') {
  await pick(page, button).click();
  await fill(page, '[data-account-login]', who);
  await fill(page, '[data-account-password]', PASSWORD);
  await pick(page, '[data-account-go]').click();
}
async function makeGarage(d, garage, who, shots) {
  const { page } = d;
  await pick(page, '[data-start-name]').fill(garage);
  await pick(page, '[data-start-country="KZ"]').click();
  await pick(page, '[data-start-phone]').fill('+7 701 000 00 01');
  if (shots) await shot(page, '01-first-step');
  await pick(page, '[data-start-go]').click();
  await fill(page, '[data-account-name]', `Owner of ${garage}`);
  await fill(page, '[data-account-login]', who);
  await fill(page, '[data-account-password]', 'short');
  check(await pick(page, '[data-account-go]').isDisabled(), `${d.name}: a short password is not sent`);
  await fill(page, '[data-account-password]', PASSWORD);
  if (shots) await shot(page, '02-register');
  await pick(page, '[data-account-go]').click();
  await page.locator('.garage-step').waitFor({ state: 'detached' });
}
async function joinBy(d, code, name, who, shots) {
  const { page } = d;
  await pick(page, '[data-start-connect]').click();
  await mode(page, 'По коду');
  await fill(page, '[data-account-code]', code);
  await pick(page, '[data-account-go]').click();
  await page.locator('[data-code-for]').waitFor();
  await fill(page, '[data-account-name]', name);
  await fill(page, '[data-account-login]', who);
  await fill(page, '[data-account-password]', PASSWORD);
  if (shots) await shot(page, shots);
  await Promise.all([page.waitForNavigation(), pick(page, '[data-account-go]').click()]);
}
async function invite(page, role) {
  await pick(page, '[data-team-invite]').click();
  await page.locator('[data-invite-role]').getByText(role, { exact: true }).click();
  await pick(page, '[data-invite-go]').click();
  const code = await page.locator('[data-team-code]').getAttribute('data-team-code');
  return code;
}
const closeSheet = async (page) => {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
};

/**
 * A browser of its own with a profile on the disk, killed a few seconds after the owner signed out: IndexedDB keeps what was written, its
 * localStorage may come back older. Started again — he is out, and his garage is as it was. `watch` — another phone of that garage.
 */
async function killed(watch) {
  const profile = path.join(DATA, 'profile');
  const port = Number(process.env.KILL_PORT || 5296);
  const begin = async () => {
    const p = run([process.env.CHROME, chromium.executablePath(), '/opt/pw-browsers/chromium'].find((f) => f && fs.existsSync(f)), ['--headless=new', '--no-sandbox', '--no-first-run', '--disable-background-networking', '--disable-component-update', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=500,900', 'about:blank']);
    await answers(`http://127.0.0.1:${port}/json/version`);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const page = await browser.contexts()[0].newPage();
    await page.goto(BASE);
    return { page, kill: () => new Promise((done) => (p.once('exit', done), p.kill('SIGKILL'))) };
  };
  await inBase(watch, (db) => db.settings.update('main', { trn: 'TRNKEPT' }));
  const cats = (await inBase(watch, (db) => db.expenseCategories.toArray())).length;
  await sleep(1500);
  let one = await begin();
  await Promise.all([one.page.waitForNavigation(), login(one.page, 'owner.second')]);
  await until(async () => (await words(one.page)).includes('Toyota'), 'to be killed: signed in');
  // (long enough for its storage to be on the disk as it is now)
  await sleep(6000);
  for (const ms of [300, 4000]) {
    await one.page.evaluate(async () => void (await import('/src/services/sync/account.ts')).signOut());
    await one.page.locator('.garage-step').waitFor();
    await sleep(ms);
    await one.kill();
    one = await begin();
    await until(async () => (await one.page.locator('.garage-step').count()) > 0, `killed ${ms} ms after «Выйти»: signed out all the same`);
    await Promise.all([one.page.waitForNavigation(), login(one.page, 'owner.second')]);
    await until(async () => (await words(one.page)).includes('Toyota'), 'in again: the garage’s jobs come back');
    await sleep(1500);
    check((await inBase(watch, (db) => db.settings.get('main'))).trn === 'TRNKEPT' && (await inBase(watch, (db) => db.expenseCategories.toArray())).length === cats, 'and its settings and lists are as they were');
  }
  await one.kill();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await startCloud();
  // (run by node itself: stopped by its own pid)
  const vite = (port, env) => run(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort'], env, ROOT);
  vite(APP, { VITE_SERVER: SERVER });
  await answers(BASE);
  vite(BARE, { VITE_SERVER: '' });
  await answers(`http://localhost:${BARE}/`);
  const browser = await launch();
  try {
    /* ---------- Two garages with the same ids ---------- */
    const a = await device(browser, 'A', { ...PHONE, ...ALMATY });
    const b = await device(browser, 'B', PHONE);
    await a.page.locator('[data-start-lang]').click();
    await a.page.getByRole('button', { name: 'Begin', exact: false }).or(a.page.getByRole('button', { name: 'Start' })).first().waitFor();
    check(!/[А-Яа-я]{4}/.test((await words(a.page)).replace('Русский', '')), 'the first screen in English by a tap');
    await shot(a.page, '00-first-step-en');
    await a.page.locator('[data-start-lang]').click();
    a.deaf = true;
    await pick(a.page, '[data-start-name]').fill('First Auto');
    await pick(a.page, '[data-start-country="KZ"]').click();
    await pick(a.page, '[data-start-go]').click();
    await a.page.locator('[data-start-no="away"]').waitFor();
    await shot(a.page, '00-no-connection');
    check((await a.page.locator('.garage-step').count()) === 1, 'no connection: said, nothing is begun on this phone by itself');
    a.deaf = false;
    await makeGarage(a, 'First Auto', 'owner.first', true);
    await makeGarage(b, 'Second Auto', 'owner.second');
    for (const [d, what] of [[a, 'SECRETCUSTOMER'], [b, 'Other Person']]) {
      await inBase(
        d.page,
        async (db, x) => {
          await db.customers.put({ id: 'c1', name: x.who, phone: x.phone, createdAt: x.at });
          await db.vehicles.put({ id: 'v1', make: x.make, model: x.model, plate: { emirate: 'DXB', code: 'A', number: '11111' }, plateSearch: 'A11111', customerId: 'c1', createdAt: x.at });
          await db.orders.put({ id: 'o1', number: 401, customerId: 'c1', vehicleId: 'v1', stage: 'in_progress', outcome: 'in_progress', complaint: x.complaint, docLanguage: 'ru', arrivedAt: x.at, createdAt: x.at, updatedAt: x.at });
          await db.items.bulkPut([
            { id: 'i1', orderId: 'o1', kind: 'part', block: 'A', titleRu: 'Колодки передние', titleEn: 'FRONT PADS', qty: 1, unit: 'pcs', unitPriceFils: 777777, costPriceFils: 555555, vatRateBp: 0, approvalState: 'approved', done: false, mediaIds: [], createdAt: x.at },
            ...['declined', 'pending'].map((approvalState) => ({ id: approvalState, orderId: 'o1', kind: 'labor', block: 'A', titleRu: `Строка ${approvalState}`, titleEn: `LINE ${approvalState}`, qty: 1, unit: 'pcs', unitPriceFils: x.more ? 100 : 0, vatRateBp: 0, approvalState: x.more ? approvalState : 'cancelled', done: false, mediaIds: [], createdAt: x.at })),
            { id: 'i2', orderId: 'o1', kind: 'labor', block: 'A', titleRu: 'Замена колодок', titleEn: 'PADS REPLACEMENT', qty: 1, unit: 'pcs', unitPriceFils: 777777, vatRateBp: 0, approvalState: 'approved', done: false, mediaIds: [], createdAt: x.at },
          ]);
          await db.payments.put({ id: 'p1', orderId: 'o1', kind: 'prepayment', method: 'cash', amountFils: 777777, receivedAt: x.at, createdAt: x.at });
        },
        d === a ? { who: what, phone: '+77010000077', make: 'Nissan', model: 'Patrol', complaint: 'Скрип спереди', more: true, at: AT } : { who: what, phone: '+77010000099', make: 'Toyota', model: 'Camry', complaint: 'Стук сзади', at: AT },
      );
    }
    /* ---------- The same first step once more on another device ---------- */
    await inBase(a.page, (db) => db.settings.update('main', { trn: 'TRNKEPT' }));
    const cats = (await inBase(a.page, (db) => db.expenseCategories.toArray())).length;
    await sleep(1500);
    const twice = await device(browser, 'A2', PHONE);
    await pick(twice.page, '[data-start-name]').fill('First Auto');
    await pick(twice.page, '[data-start-country="KZ"]').click();
    await pick(twice.page, '[data-start-go]').click();
    await fill(twice.page, '[data-account-name]', 'Owner of First Auto');
    await fill(twice.page, '[data-account-login]', 'owner.first');
    await fill(twice.page, '[data-account-password]', PASSWORD);
    await Promise.all([twice.page.waitForNavigation(), pick(twice.page, '[data-account-go]').click()]);
    await until(async () => (await inBase(twice.page, (db) => db.settings.get('main')))?.trn === 'TRNKEPT', 'made once more from another device: the garage there is comes to it');
    await sleep(1500);
    check((await inBase(a.page, (db) => db.settings.get('main'))).trn === 'TRNKEPT' && (await inBase(a.page, (db) => db.expenseCategories.toArray())).length === cats, 'and nothing of its own goes over it');
    await twice.ctx.close();

    await a.page.getByText('Nissan').first().waitFor();
    await b.page.getByText('Toyota').first().waitFor();
    check((await a.page.locator('.tab-bar [href="#/whatsapp"], [data-route="/whatsapp"]').count()) === 0 && !/WhatsApp/.test(await a.page.locator('.tab-bar-wrap').innerText()), 'no WhatsApp tab: this server has none');
    await shot(a.page, '03-board');
    check(!/Toyota|Second Auto/.test(await allKept(a.page)) && !/Nissan|First Auto|SECRET/.test(await allKept(b.page)), 'two garages with the same ids: neither phone holds a word of the other');

    /* ---------- The team ---------- */
    await a.page.goto(`${BASE}#/settings?tab=team`);
    await a.page.locator('[data-member]').first().waitFor();
    await shot(a.page, '04-team');
    const adminCode = await invite(a.page, 'Администратор');
    await shot(a.page, '05-invite-code');
    check(/^\d{12}$/.test(adminCode ?? ''), 'an invitation is twelve digits');
    check((await words(a.page)).includes('Действует 15 минут'), 'how long it is good — in minutes, whatever the phone’s time zone');
    await closeSheet(a.page);
    const mechCode = await invite(a.page, 'Механик');
    await closeSheet(a.page);

    const desk = await device(browser, 'desk', DESK);
    await joinBy(desk, adminCode, 'Dana', 'admin.first', '06-join-desk');
    await until(async () => (await words(desk.page)).includes('Nissan'), 'the admin’s PC: the garage’s board by the code');
    await shot(desk.page, '07-admin-board-desk');
    await desk.page.goto(`${BASE}#/settings?tab=team`);
    await desk.page.locator('[data-member]').first().waitFor();
    await shot(desk.page, '08-admin-team-desk');
    await pick(desk.page, '[data-team-invite]').click();
    check((await desk.page.locator('[data-invite-role]').count()) === 0, 'an admin asks in mechanics alone');
    await closeSheet(desk.page);

    const mech = await device(browser, 'mech', PHONE);
    await joinBy(mech, mechCode, 'Timur', 'mech.first', '09-join-mechanic');
    await until(async () => (await words(mech.page)).includes('Nissan'), 'the mechanic’s phone: the cars');
    await shot(mech.page, '10-mechanic-cars');
    await pick(mech.page, '[data-mech-job="o1"]').click();
    await mech.page.locator('[data-mech-done="i1"]').waitFor();
    await shot(mech.page, '11-mechanic-job');
    const seen = await words(mech.page);
    check(/КОЛОДКИ/i.test(seen) && !SECRET.test(seen) && !/AED|₸|7,777|5,555/.test(seen), 'the mechanic sees the work and no money, no customer');
    check(!/LINE DECLINED|Строка declined/i.test(seen) && /Не согласовано[\s\S]*pending/i.test(seen) && (await mech.page.locator('[data-mech-done="pending"]').count()) === 0, 'what was refused is not told, what is not agreed stands apart, with no circle');
    check(!SECRET.test(await allKept(mech.page)), 'nor is any of it on his phone');
    for (const at of ['#/money', '#/customers', '#/customers/c1', '#/settings?tab=prices', '#/orders/new', '#/parts?tab=suppliers']) {
      await mech.page.goto(`${BASE}${at}`);
      await mech.page.waitForTimeout(250);
      if ((await mech.page.locator('[data-mech-account]').count()) === 0 || SECRET.test(await words(mech.page))) check(false, `an address of the garage’s app on his phone: ${at}`);
    }
    await mech.page.goto(`${BASE}#/orders/o1`);

    await pick(mech.page, '[data-mech-step]').click();
    await mech.page.getByText('Работы').first().waitFor();
    check((await inBase(mech.page, (db) => db.orders.get('o1'))).stage === 'in_progress', 'not to the check while a line is not done');
    // (answered meanwhile: nothing waits for the customer)
    await inBase(a.page, (db) => db.items.update('pending', { approvalState: 'declined' }));
    for (const i of ['i1', 'i2']) await pick(mech.page, `[data-mech-done="${i}"]`).click();
    await pick(mech.page, '[data-mech-note]').locator('xpath=.').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await pick(mech.page, 'textarea[data-mech-note], [data-mech-note] textarea').fill('Левая колодка стёрта');
    await pick(mech.page, '[data-mech-note-go]').click();
    await mech.page.locator('input[data-photo-input="mech"]').last().setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAADAAAAAYCAAAAACZliEAAAAAVElEQVR42tXTSwoAIAhFURfW/rdVUBB9nvrESTk/XAcqNTjyKCjkZEBHzjIHGJ0QqE4GATODgZFRgZYxAM7YAGQ8cGUIsGcosGZYMDO54wuCz3+6ASh6vUAot44xAAAAAElFTkSuQmCC', 'base64') });
    await until(async () => (await inBase(mech.page, (db) => db.media.where('slot').equals ? db.media.toArray() : [])).some((m) => m.slot === 'photo'), 'his photo is kept');
    await until(async () => (await inBase(mech.page, (db) => db.items.toArray())).filter((i) => i.approvalState === 'approved').every((i) => i.done), 'his lines are done');
    await pick(mech.page, '[data-mech-step="quality_check"]').click();
    await until(async () => (await inBase(a.page, (db) => db.orders.get('o1'))).stage === 'quality_check', 'the step reaches the owner’s phone');
    await until(
      async () => {
        const r = await inBase(a.page, async (db) => ({ i: await db.items.get('i1'), n: (await db.notes.toArray()).map((n) => n.text), m: (await db.media.toArray()).map((m) => m.slot), c: (await db.orders.get('o1')).customerId }));
        return r.i.done && r.i.unitPriceFils === 777777 && r.i.costPriceFils === 555555 && r.n.includes('Левая колодка стёрта') && r.m.includes('photo') && r.c === 'c1';
      },
      'the line, the note, the photo are at the owner’s, the prices are as they were',
    );
    await shot(mech.page, '12-mechanic-after');
    /* ---------- His word where the manager looks ---------- */
    await a.page.goto(`${BASE}#/`);
    await desk.page.goto(`${BASE}#/`);
    await until(async () => (await words(a.page)).includes('Механик: проверка'), 'the owner’s board says the mechanic passed it on to the check');
    await shot(a.page, '12c-board-check');
    await pick(mech.page, '[data-mech-step="ready"]').click();
    await pick(mech.page, '[data-mech-back]').waitFor();
    await shot(mech.page, '12d-mechanic-ready');
    await until(async () => (await words(desk.page)).includes('Механик: готово'), '…and that it is done, on the PC');
    await shot(desk.page, '12e-desk-ready');
    await a.page.goto(`${BASE}#/orders/o1`);
    await until(async () => (await words(a.page)).includes('Механик: готово'), '…and in the job’s head');
    await until(async () => (await a.page.locator('[data-line-done]').count()) === 2, 'his marks stand on the job’s lines');
    await shot(a.page, '12f-job-ready');
    await pick(mech.page, '[data-mech-back]').click();
    await until(async () => (await inBase(a.page, (db) => db.orders.get('o1'))).stage === 'in_progress', 'the check found a fault: back into work from his phone');
    await until(async () => !(await words(a.page)).includes('Механик: готово'), 'and the owner sees it');
    await mech.page.setViewportSize(DESK.viewport);
    await shot(mech.page, '12b-mechanic-desk');
    await mech.page.setViewportSize(PHONE.viewport);

    /* ---------- The server away, and back ---------- */
    await stopCloud();
    await inBase(a.page, (db, at) => db.orders.add({ id: 'o2', number: 402, customerId: 'c1', vehicleId: 'v1', stage: 'diagnostics', outcome: 'in_progress', complaint: 'made without the server', docLanguage: 'ru', arrivedAt: at, createdAt: at, updatedAt: at }), AT);
    await inBase(mech.page, (db, at) => db.notes.add({ id: 'offline', orderId: 'o1', kind: 'text', text: 'without the server too', createdAt: at }), AT);
    await sleep(1500);
    check((await a.page.locator('[data-account-notice]').count()) === 0, 'no server: nothing is said, the work goes on');
    await startCloud();
    await until(async () => !!(await inBase(desk.page, (db) => db.orders.get('o2'))), 'started again: what was done without it reaches the others', 45_000);
    await until(async () => !!(await inBase(a.page, (db) => db.notes.get('offline'))), 'from the mechanic’s phone too', 45_000);

    /* ---------- Suspended ---------- */
    const garage = (await a.page.evaluate(() => JSON.parse(localStorage.getItem('mygarage.account')))).garage;
    await cli('suspend', garage);
    await inBase(a.page, (db) => db.orders.update('o2', { complaint: 'changed while suspended' }));
    await a.page.goto(`${BASE}#/`);
    await until(async () => (await a.page.locator('[data-account-notice="suspended"]').count()) > 0, 'suspended: said on the board');
    await shot(a.page, '13-suspended');
    check((await inBase(desk.page, (db) => db.orders.get('o2'))).complaint === 'made without the server', 'what is written waits on its own phone');
    await cli('resume', garage);
    await until(async () => (await inBase(desk.page, (db) => db.orders.get('o2'))).complaint === 'changed while suspended', 'active again: it goes by itself', 90_000);
    await until(async () => (await a.page.locator('[data-account-notice]').count()) === 0, 'and the word is gone');

    /* ---------- The customer's page by its link ---------- */
    // (made by the app itself, as «Страница авто» does; its message waits in no WhatsApp of ours)
    const link = await a.page.evaluate(async () => {
      const m = await import('/src/services/clientPage.ts');
      const l = await m.ensureLink('v1');
      await m.publishPage(l.id, { force: true });
      return { at: m.pageAddress(await m.linkCode(), l.id), id: l.id };
    });
    const guest = await browser.newContext({ ...PHONE, locale: 'ru-RU' });
    guest.on('request', (r) => !/^(blob|data):/.test(r.url()) && !r.url().startsWith(BASE) && !r.url().startsWith(`${SERVER}/`) && outside.add(`guest: ${r.url().slice(0, 120)}`));
    const car = await guest.newPage();
    const broke = [];
    car.on('pageerror', (e) => broke.push(String(e)));
    const got = car.waitForResponse((r) => r.url() === `${SERVER}/api/c/${link.id}`);
    await car.goto(`${BASE}car.html#${link.at.split('#')[1]}`);
    check((await got).status() === 200, 'the customer’s page finds the server by the build alone');
    await until(async () => /Nissan/.test(await words(car)) && /First Auto/.test(await words(car)), 'and shows the car and its garage');
    await sleep(600);
    check(!broke.length, `with no error ${broke.join(' | ')}`);
    check((await car.locator('#ask, .cp-bar-ask').count()) === 0 && !/Помощник мастерской/.test(await words(car)), 'no assistant is offered where there is none');
    await shot(car, '13b-customer-page');
    await guest.close();

    /* ---------- His password changed: his other devices go from the list ---------- */
    const other = await device(browser, 'A3', PHONE);
    await Promise.all([other.page.waitForNavigation(), login(other.page, 'owner.first')]);
    await until(async () => (await words(other.page)).includes('Nissan'), 'a second device of the owner’s');
    await a.page.goto(`${BASE}#/settings?tab=team`);
    const mine = () => a.page.locator('[data-team-device]').count();
    await until(async () => (await mine()) === 5, 'five devices of the garage: three of the owner’s');
    await a.page.getByText('Пароль', { exact: true }).first().click();
    await fill(a.page, '[data-password-old]', PASSWORD);
    await fill(a.page, '[data-password-new]', `${PASSWORD} `);
    await pick(a.page, '[data-password-go]').click();
    await until(async () => (await mine()) === 3, 'his others are not in the list any more');
    await until(async () => (await other.page.locator('[data-account-notice="again"]').count()) > 0, 'and asks to sign in');
    await other.ctx.close();

    /* ---------- Let go ---------- */
    await a.page.goto(`${BASE}#/settings?tab=team`);
    await pick(a.page, '[data-member]:text("Timur")').click();
    await pick(a.page, '[data-member-cut]').click();
    await shot(a.page, '14-let-go');
    await a.page.locator('.mg-alert button', { hasText: 'Отключить' }).click();
    await until(async () => (await mech.page.locator('[data-account-notice="again"]').count()) + (await mech.page.evaluate(() => JSON.parse(localStorage.getItem('mygarage.sync.state')).lastError === 'revoked')) > 0, 'let go: his phone is signed out', 40_000);
    await mech.page.goto(`${BASE}#/`);
    await pick(mech.page, '[data-account-notice="again"]').waitFor();
    await shot(mech.page, '15-sign-in-again');

    /* ---------- The phone of the first garage becomes the second's, with work not sent ---------- */
    a.deaf = true;
    await inBase(a.page, (db, at) => db.orders.add({ id: 'o3', number: 403, customerId: 'c1', vehicleId: 'v1', stage: 'intake', outcome: 'in_progress', complaint: 'NEVERSENT', docLanguage: 'ru', arrivedAt: at, createdAt: at, updatedAt: at }), AT);
    await a.page.evaluate(() => localStorage.setItem('mygarage.newOrderDraft', 'SECRETCUSTOMER draft'));
    const tab = await open(a, '#/');
    await a.page.goto(`${BASE}#/settings?tab=data`);
    await pick(a.page, '[data-sign-out]').click();
    await a.page.locator('[data-account-unsent]').waitFor({ timeout: 20_000 });
    await shot(a.page, '16-sign-out-unsent');
    check((await a.page.locator('[data-account-unsent]').getAttribute('data-account-unsent')) === '1', 'the question says how much is not sent');
    await Promise.all([a.page.waitForNavigation({ timeout: 20_000 }), a.page.locator('.mg-alert button', { hasText: 'Выйти' }).click()]);
    await a.page.locator('.garage-step').waitFor();
    a.deaf = false;
    check(!/SECRET|Nissan|NEVERSENT|First Auto|owner\.first/.test(await allKept(a.page)), 'signed out: nothing of the garage is left on the phone');
    await until(async () => (await tab.locator('.garage-step').count()) > 0, 'its other window is out too');
    await tab.close();
    await Promise.all([a.page.waitForNavigation(), login(a.page, 'owner.second')]);
    await until(async () => (await words(a.page)).includes('Toyota'), 'the other garage’s board');
    await shot(a.page, '17-other-garage');
    check(!/SECRET|Nissan|NEVERSENT|First Auto/.test((await allKept(a.page)) + (await words(a.page))), 'with nothing of the first');
    await sleep(1500);
    check(!/SECRET|Nissan|NEVERSENT/.test(await allKept(b.page)), 'and nothing of the first came to the second garage');
    check((await inBase(b.page, (db) => db.orders.toArray())).length === 1, 'its jobs are its own');
    check(!(await inBase(desk.page, (db) => db.orders.get('o3'))), 'what was given up is nowhere');

    /* ---------- The browser killed a moment after «Выйти» ---------- */
    await killed(b.page);

    /* ---------- Begun without the server by his own word, and given to it later ---------- */
    const alone = await device(browser, 'alone', PHONE);
    alone.deaf = true;
    await pick(alone.page, '[data-start-name]').fill('Alone Auto');
    await pick(alone.page, '[data-start-country="KZ"]').click();
    await pick(alone.page, '[data-start-go]').click();
    await pick(alone.page, '[data-start-alone]').click();
    await alone.page.locator('[data-account-notice="alone"]').waitFor();
    await shot(alone.page, '20-alone');
    check(true, 'a garage begun without the server: the board says it is on this device only');
    alone.deaf = false;
    await inBase(alone.page, (db, at) => db.customers.put({ id: 'c9', name: 'Early Customer', phone: '', createdAt: at }), AT);
    await pick(alone.page, '[data-account-again]').click();
    await fill(alone.page, '[data-account-name]', 'Owner');
    await fill(alone.page, '[data-account-login]', 'owner.alone');
    await fill(alone.page, '[data-account-password]', PASSWORD);
    await shot(alone.page, '21-alone-register');
    await pick(alone.page, '[data-account-go]').click();
    await until(async () => (await alone.page.locator('[data-account-notice]').count()) === 0, 'given to the server from there: the word is gone');
    const again = await device(browser, 'alone 2', PHONE);
    await Promise.all([again.page.waitForNavigation(), login(again.page, 'owner.alone')]);
    await until(async () => !!(await inBase(again.page, (db) => db.customers.get('c9'))) && (await inBase(again.page, (db) => db.settings.get('main'))).name === 'Alone Auto', 'and what was done before it is on his next phone');
    for (const d of [alone, again]) (check(!d.errors.length, `${d.name}: no errors in the console ${d.errors.slice(0, 3).join(' | ')}`), await d.ctx.close());

    /* ---------- In again on a screen of its own: a wrong password, the same person ---------- */
    await pick(mech.page, '[data-account-again]').click();
    await fill(mech.page, '[data-account-password]', 'not the password');
    await pick(mech.page, '[data-account-go]').click();
    await mech.page.locator('[data-account-error]').waitFor();
    await shot(mech.page, '18-wrong-password');

    /* ---------- A build that says no address ---------- */
    const bare = await browser.newContext({ ...PHONE, locale: 'ru-RU' });
    await bare.addInitScript(() => localStorage.setItem('dev.clean', '1'));
    const typed = await bare.newPage();
    await typed.goto(`http://localhost:${BARE}/`);
    await pick(typed, '[data-start-connect]').click();
    await typed.getByLabel('Адрес сервера').fill(SERVER);
    await typed.locator('[data-account-mode]').waitFor();
    await shot(typed, '19-address-typed');
    await fill(typed, '[data-account-login]', 'owner.second');
    await fill(typed, '[data-account-password]', PASSWORD);
    await pick(typed, '[data-account-go]').click();
    await until(async () => (await words(typed)).includes('Toyota'), 'an address typed: the commercial server is known by its answer, its login is asked');
    await bare.close();

    for (const d of [a, b, desk, mech]) check(!d.errors.length, `${d.name}: no errors in the console ${d.errors.slice(0, 3).join(' | ')}`);
    for (const d of [a, b, desk, mech]) check(!d.wa.length, `${d.name}: no WhatsApp is asked of ${d.wa.slice(0, 2).join(' ')}`);
    check(!outside.size, `nobody else was asked: ${[...outside].join(', ')}`);
    for (const d of [a, b, desk, mech]) check(!(await allKept(d.page)).includes(PASSWORD), `${d.name}: the password is kept nowhere`);
  } catch (e) {
    for (const [i, ctx] of browser.contexts().entries()) for (const [k, page] of ctx.pages().entries()) await page.screenshot({ path: path.join(OUT, `failed-${i}-${k}.png`) }).catch(() => undefined);
    throw e;
  } finally {
    await browser.close();
  }
})()
  .catch((e) => {
    console.error(e);
    failed.push(String(e));
  })
  .finally(async () => {
    for (const p of started) p.kill('SIGTERM');
    await sleep(700);
    fs.rmSync(DATA, { recursive: true, force: true });
    console.log(failed.length ? `FAILED: ${failed.length}\n${failed.join('\n')}` : 'all passed');
    process.exit(failed.length ? 1 : 0);
  });
