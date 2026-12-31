const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.136, the audit of 30/12/2026, packages 1–2: the same debt said the same everywhere (a company pays by its month), the company's
 * card — what it was invoiced; «Уведомления выключены · Включить» on the board. Everything is made up; the server is played here.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1136.cjs   WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1136');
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
      if (!location.protocol.startsWith('http')) return;
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
      // The browser's notifications, played: a worker that is there, a permission that is asked.
      let sub = null;
      window.__asked = 0;
      const pm = { getSubscription: async () => sub, subscribe: async (o) => (sub = { options: { applicationServerKey: o.applicationServerKey }, unsubscribe: async () => ((sub = null), true), toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/x', keys: {} }) }) };
      Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => ({ pushManager: pm, update: async () => undefined }) });
      let permission = sessionStorage.getItem('perm') || 'default';
      Object.defineProperty(Notification, 'permission', { get: () => permission });
      Notification.requestPermission = async () => (window.__asked++, (permission = sessionStorage.getItem('answer') || 'granted'));
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket|EventSource/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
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
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const server = { v: 2, subscribed: false, down: false };
  await ctx.route('https://garage.example/**', (r) => {
    const p = new URL(r.request().url()).pathname;
    if (server.down || !p.startsWith('/api/push/')) return r.abort();
    if (p === '/api/push/subscribe') server.subscribed = true;
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    return r.fulfill({ json: { ok: true, key: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', subscribed: server.subscribed, v: server.v }, headers });
  });
  const line = page.locator('[data-board-push]:visible');
  const open = async (hash) => {
    await page.goto('about:blank');
    await page.goto(BASE + hash);
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1500);
    const ids = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll, leaveOnDebt } = await import('/src/services/flow.ts');
      const { quickInvoice } = await import('/src/services/money.ts');
      const { db } = await import('/src/db/db.ts');
      const sign = new Blob(['x'], { type: 'image/png' });
      const today = new Date().toLocaleDateString('sv', { timeZone: 'Asia/Dubai' });
      const job = async (n, customerId) => {
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(n) }, make: 'Toyota', model: 'Hiace', year: 2019, customerId, name: customerId ? '' : 'Test Fleet', phone: '', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
        if (!customerId) await db.customers.update(o.customerId, { type: 'company', companyName: 'TEST FLEET LLC', payDay: 15 });
        await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', unitPriceFils: 120000, vatRateBp: 0 });
        await approveAll(o.id);
        await quickInvoice(o.id);
        await leaveOnDebt(o.id, { amountFils: 120000, dueDate: today, signature: sign });
        return o;
      };
      const a = await job(31001);
      const fresh = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '31002' }, make: 'Nissan', model: 'Patrol', year: 2020, name: 'Test Person', phone: '', docLanguage: 'en', complaint: 'Noise', arrivedNow: true });
      await db.historyInvoices.put({ id: 'old-1', customerId: a.customerId, vehicleId: a.vehicleId, template: 'B', numberKind: 'job', number: 'T-1', date: '2026-06-10', plateRaw: 'K 31001', plate: 'K-31001', vehicleText: 'Toyota Hiace', lines: [], netFils: 40000, vatFils: 0, totalFils: 40000, source: { file: 'x.pdf', sha256: 'x', page: 1 }, importedAt: '' });
      return { job: a.id, customer: a.customerId, today, fresh: fresh.id };
    });
    // №29: not connected to a server — nothing is offered
    check((await line.count()) === 0, 'no server — no line');
    await page.evaluate(() => localStorage.setItem('mygarage.sync', JSON.stringify({ url: 'https://garage.example', token: 't', deviceId: 'd', deviceName: 'Test', pairedAt: new Date().toISOString() })));
    server.v = undefined;
    await open('#/');
    await wait(6000);
    check((await line.count()) === 0, 'a server that still rings without end — no line');
    server.v = 2;
    await open('#/');
    check(await until(async () => (await line.count()) === 1), 'the board: notifications are off');
    await wait(700);
    await shot('1-board');
    check((await wide()) <= 0, 'no wider than the screen');
    const box = await line.evaluate((el) => {
      const b = el.querySelector('.mantine-Button-root').getBoundingClientRect();
      const x = el.querySelector('button:last-of-type').getBoundingClientRect();
      const s = el.querySelector('.board-push-text');
      return { h: b.height, x: Math.min(x.width, x.height), lines: Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight)) };
    });
    check((desk || (box.h >= 44 && box.x >= 44)) && box.lines <= 2, 'one row, its buttons for a finger', box);
    if (!desk) {
      await page.setViewportSize({ width: 320, height: 700 });
      await wait(400);
      const over = await line.evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el.querySelector('.board-push-text'));
        const [a, b] = [r.getBoundingClientRect(), el.querySelector('.mantine-Button-root').getBoundingClientRect()];
        return a.right > b.left && a.bottom > b.top;
      });
      check((await wide()) <= 0 && !over, 'a small phone too: the words are not under the button');
      await shot('1b-small');
      await page.setViewportSize({ width: 390, height: 844 });
    }
    // refused in the phone's settings: the way to them
    await page.evaluate(() => sessionStorage.setItem('answer', 'denied'));
    await press(page.locator('[data-board-push-on]:visible'));
    check(await until(async () => (await page.locator('[data-board-push] [data-route="/notify"]:visible').count()) === 1), 'refused — how to turn it on');
    await shot('2-denied');
    await page.evaluate(() => (sessionStorage.clear(), 0));
    await open('#/');
    check(await until(async () => (await line.count()) === 1), 'there again');
    await press(page.locator('[data-board-push-on]:visible'));
    check(await until(async () => (await line.count()) === 0), '«Включить» — gone');
    check(server.subscribed && (await page.evaluate(() => window.__asked)) === 1, 'the phone was asked once, the server has it');
    // × — not for a month
    server.subscribed = false;
    await open('#/');
    check(await until(async () => (await line.count()) === 1), 'a device the server forgot: offered');
    await press(line.locator('button').last());
    await wait(500);
    await open('#/');
    await wait(6000);
    check((await line.count()) === 0, '× — not again');
    // no network is not «off»
    await page.evaluate(() => localStorage.removeItem('mygarage.pushLater'));
    server.down = true;
    await open('#/');
    await wait(6000);
    check((await line.count()) === 0, 'no answer from the server — no line');
    server.down = false;

    // №12: the job of a company — its month's term, not what was signed
    await open(`#/orders/${ids.job}`);
    const till = page.locator('[data-debt-till]:visible').first();
    check(await until(async () => (await page.locator('[data-debt-till]').count()) > 0), 'the debt in the job');
    if (!(await till.count())) await page.locator('[role="tab"]:visible', { hasText: /Деньги|Оплата|Счёт|Money|Payment|Invoice/ }).first().click().catch(() => undefined);
    await wait(800);
    const [y, m] = ids.today.split('-').map(Number);
    const due = m === 12 ? `${y + 1}-01-15` : `${y}-${String(m + 1).padStart(2, '0')}-15`;
    check((await page.locator('[data-debt-till]').first().getAttribute('data-debt-till')) === due, 'its term — the 15th of the next month', await page.locator('[data-debt-till]').first().getAttribute('data-debt-till'));
    await page.locator('[data-debt-till]').first().scrollIntoViewIfNeeded().catch(() => undefined);
    await wait(500);
    await shot('3-job');
    // №15: its card — what it was invoiced, the old invoices too
    await open(`#/customers/${ids.customer}/about`);
    const kpi = page.locator('.kpi-three:visible').first();
    check(await until(async () => /1[,\s]?600/.test(await text(kpi))), 'the card: 1,600 invoiced', await text(kpi));
    check((L === 'ru' ? /Выставлено/ : /Invoiced/).test(await text(kpi)), 'and says so');
    await shot('4-customer');
    // №9: «Все дела» — June's old invoice late, this month's not
    await open('#/todo/all');
    await wait(2500);
    const all = await text(page.locator('body'));
    check((L === 'ru' ? /Не оплачен июнь\s/ : /June/).test(all + ' '), 'the day: only what is past its term', all.slice(0, 200));
    await shot('5-day');
    await open('#/notify');
    await wait(1500);
    check((await page.locator('[data-news="server"]:visible').count()) === 1, 'the kind «server» on /notify');
    check((await wide()) <= 0, '/notify no wider than the screen');
    await page.locator('[data-news="server"]').scrollIntoViewIfNeeded();
    await shot('6-notify');
  } catch (e) {
    errors.push(String(e.stack || e));
    await shot('error').catch(() => undefined);
  }
  await browser.close();
  console.log(errors.length ? `FAILED\n${errors.join('\n')}` : 'all ok');
  process.exit(errors.length ? 1 : 0);
})();
