/* The owner's money app: the real server code over an invented garage (e2e/owner.cjs + ownerdata.cjs) in a temp folder, the built app beside it. */
const { taker, mediaTheme, APP, req } = require('./lib.cjs');
const nbsp = require('./cap-extra-nbsp.cjs');
const launch = require('./cap-extra-launch.cjs');
process.env.SITE = `${APP}/dist-site`;
const { garage, ANDROID, IOS } = req('./e2e/owner.cjs');
const G = 'Приложение владельца';
const SRC = 'src/owner/app/';
const ONLY = [];

/** Papers drawn for what they are of: the shop, its lines, the sum — the same as the operation says. */
async function papers(b, g) {
  const c = await b.newPage({ viewport: { width: 720, height: 980 }, deviceScaleFactor: 1 });
  const path = require('path'), fs = require('fs'), os = require('os');
  const money = (f) => (f / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
  let n = 0;
  const T = g.tables;
  for (const m of T.media.filter((x) => x.ownerType === 'expense' || x.ownerType === 'income')) {
    if (m.slot === 'signature') continue;
    const e = (T[m.ownerType === 'expense' ? 'expenses' : 'incomes'] ?? []).find((x) => x.id === m.ownerId);
    if (!e) continue;
    const who = e.vendor ?? (e.note?.includes('Petrol') ? 'CITY PETROL STATION' : m.ownerType === 'income' ? 'DESERT LINE TRANSPORT LLC' : 'TRADING CENTRE');
    const lines = e.lines ?? [{ name: e.note ?? (m.ownerType === 'income' ? 'PAYMENT BY CHEQUE' : 'GOODS'), qty: 1 }];
    const net = Math.round(e.amountFils / 1.05), vat = e.amountFils - net;
    const each = lines.map((l, i) => (i ? Math.round((net * 0.08) / 100) * 100 : 0)); each[0] = net - each.reduce((a, x) => a + x, 0);
    const tilt = [-1.4, 0.9, -0.5, 1.6][n % 4], bg = ['#7d6e5c', '#5d666b', '#8a7a63', '#6b6f66'][n % 4];
    await c.setContent(`<body style="margin:0;background:radial-gradient(120% 100% at 30% 10%,${bg},#3d3a34);display:grid;place-items:center;height:100vh"><div style="width:560px;min-height:800px;background:linear-gradient(170deg,#fdfcf8,#f1efe8);padding:42px 44px;box-sizing:border-box;font:17px/1.55 Arial;color:#222;transform:rotate(${tilt}deg);box-shadow:0 18px 50px #0008">
      <div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:23px;line-height:1.25;max-width:360px">${who.toUpperCase()}</b><span style="font-size:14px;color:#666">No. ${4100 + n * 7}</span></div>
      <div style="font-size:13px;color:#777;margin:4px 0 16px">Industrial Area, Dubai · Tel 04 000 0000</div>
      <div style="background:#26324a;color:#fff;text-align:center;letter-spacing:3px;font-size:14px;padding:6px">${m.ownerType === 'income' ? 'PAYMENT VOUCHER' : 'TAX INVOICE'}</div>
      <div style="display:flex;justify-content:space-between;font-size:14px;margin:12px 0"><span>To: Palm Hill Garage</span><span>${e.date.split('-').reverse().join('/')}</span></div>
      <table style="width:100%;border-collapse:collapse;font-size:15px"><tr style="background:#e9e7df"><td style="padding:7px">Description</td><td>Qty</td><td align="right" style="padding:7px">Amount</td></tr>${lines.map((l, i) => `<tr style="border-bottom:1px solid #ddd"><td style="padding:9px 7px">${l.name}</td><td>${l.qty}</td><td align="right" style="padding:7px">${money(each[i])}</td></tr>`).join('')}</table>
      <div style="margin:18px 0 0 260px;font-size:15px;line-height:1.9"><div style="display:flex;justify-content:space-between"><span>Subtotal</span><span>${money(net)}</span></div><div style="display:flex;justify-content:space-between"><span>VAT 5%</span><span>${money(vat)}</span></div><div style="display:flex;justify-content:space-between;border-top:2px solid #26324a;font-weight:700;font-size:18px"><span>TOTAL</span><span>${money(e.amountFils)}</span></div></div>
      <svg width="190" height="90" style="margin:26px 0 0 20px;opacity:.75"><ellipse cx="90" cy="45" rx="78" ry="34" fill="none" stroke="#2f4fa8" stroke-width="3"/><text x="90" y="51" text-anchor="middle" font-size="17" fill="#2f4fa8" font-family="Arial" font-weight="700">${e.method === 'credit' ? 'CREDIT' : 'PAID'}</text></svg></div></body>`);
    const shot = await c.screenshot({ type: 'jpeg', quality: 86 });
    for (const v of ['thumb', 'card', 'blob']) {
      const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mg-paper-')), 'f.jpg');
      fs.writeFileSync(tmp, shot);
      g.store.keepFile(m.id, v, 'image/jpeg', tmp, shot.length, `${m.id}${v}2`);
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
    }
    n++;
  }
  await c.close();
  return n;
}

/** A phone with the app on it. push: 'on' — the notifications are allowed and on. */
async function phone(b, g, { ua = IOS(26), app = true, asked = true, lang = 'en', push = '', url, w = 390, h = 844 } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: ua, colorScheme: 'light', reducedMotion: 'reduce', timezoneId: 'Asia/Dubai', serviceWorkers: 'block' });
  await ctx.addInitScript(({ app, asked, lang, push }) => {
    if (window.Notification) Object.defineProperty(Notification, 'permission', { get: () => (push === 'on' ? 'granted' : 'default') });
    if (app) Object.defineProperty(navigator, 'standalone', { value: true });
    if (asked) localStorage.setItem('mg-owner.asked', '1');
    if (lang !== 'en') localStorage.setItem('mg-owner.lang', lang);
  }, { app, asked, lang, push });
  // Nothing goes outside this computer.
  await ctx.route((u) => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && /^https?:/.test(u.protocol), (r) => r.abort());
  if (push === 'on')
    await ctx.route('**/api/o', async (route) => {
      const res = await route.fetch().catch(() => undefined);
      if (!res) return route.abort().catch(() => 0);
      const type = res.headers()['content-type'] ?? '';
      if (!/json/.test(type)) return route.fulfill({ response: res }).catch(() => 0);
      const body = await res.json().catch(() => undefined);
      if (body?.me) body.me = { ...body.me, on: true, mode: body.me.mode ?? 'all' };
      await route.fulfill({ response: res, json: body }).catch(() => 0);
    });
  ctx.setDefaultTimeout(7000);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.goto(url ?? g.link());
  const top = (sel) => page.locator('.place:not([data-off]) > .page >> nth=-1').locator(sel);
  const t = taker(page, 'phone');
  const PLACES = ['home', 'history', 'invoices', 'month'].map((x) => [`[data-place="${x}"]`, `owner-${x}`]);
  const wait = (ms) => page.waitForTimeout(ms);
  return {
    ctx, page, top, wait,
    ready: async () => { await page.locator('.home .swap').first().waitFor({ state: 'attached' }); await wait(500); },
    go: async (sel, i = 0) => { await top(sel).nth(i).click(); await wait(200); },
    back: async () => { await top('[data-back], [data-close]').first().click(); await wait(200); },
    place: async (id) => { await page.locator(`[data-place="${id}"]`).click(); await wait(200); },
    /** fit — as tall as the list (up to max). */
    snap: async (name, title, { group = G, code = 'home.tsx', links = [], fit = false, max = 1700, ...o } = {}) => {
      if (ONLY.length && !ONLY.includes(name)) return;
      await page.evaluate(async () => { document.activeElement?.blur?.(); await Promise.all([...document.images].filter((i) => i.getBoundingClientRect().top < innerHeight).map((i) => i.decode().catch(() => 0))); });
      let h = 0;
      if (fit) {
        const need = () => page.evaluate(() => { const p = [...document.querySelectorAll('.place:not([data-off]) > .page')].pop() ?? document.querySelector('.intro'); const s = p?.querySelector('.scroll'); return s ? s.scrollHeight - s.clientHeight : 0; });
        const size = page.viewportSize();
        h = Math.min(max, size.height + (await need()));
        await page.setViewportSize({ width: size.width, height: h });
        await wait(700);
        h = Math.min(max, h + (await need()));
        await page.setViewportSize({ width: size.width, height: h });
        await wait(500);
        await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => 0))));
        await page.setViewportSize(size);
        if (h === size.height) h = 0;
      }
      if (!(await page.evaluate(() => !!window.__mgFlip))) await mediaTheme(page);
      else await page.evaluate(() => window.__mgFlip('light'));
      // (the places not shown and the page under this one are not on the screen: not in the artboard either)
      const alone = await page.addStyleTag({ content: '.place[data-off],.place:not([data-off])>.page:not(:last-child){display:none!important}' });
      await nbsp(page);
      await t.snap(name, { title, group, code: code.split(' ').map((x) => (x.includes('/') ? x : SRC + x)).join(', '), links: [...links, ...PLACES], h, ...o });
      await alone.evaluate((n) => n.remove());
    },
  };
}

module.exports = async (part, names) => {
  ONLY.push(...names);
  const b = await launch();
  const g = await garage(b);
  const T = g.tables;
  const step = async (name, f) => { try { await f(); } catch (e) { console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } };
  try {
    if (part !== 'begin') console.log('papers', await papers(b, g));
    if (part === 'begin') await begin(b, g, step);
    if (part === 'money') await money(b, g, step, T);
    if (part === 'ops') await ops(b, g, step, T);
    if (part === 'bills') await bills(b, g, step, T);
    if (part === 'month') await month(b, g, step, T);
  } finally {
    await b.close();
    g.close();
  }
  process.exit(0);
};

async function begin(b, g, step) {
  const one = (name, title, o, extra = {}) => step(name, async () => {
    const p = await phone(b, g, { app: false, ...o });
    await p.page.locator('.intro').waitFor();
    await p.wait(400);
    if (extra.before) await extra.before(p);
    await p.snap(name, title, { group: 'Открыть впервые', code: 'begin.tsx', links: [['[data-look]', 'owner-home'], ['[data-turn-on]', 'owner-home'], ['[data-not-now]', 'owner-home'], ['.foot .main', 'owner-home']], ...extra });
    await p.ctx.close();
  });
  await one('owner-begin', 'Поставить на экран: iPhone', {});
  await one('owner-begin-android', 'Поставить на экран: Android', { ua: ANDROID });
  await one('owner-begin-elsewhere', 'Открыто не в Safari', { ua: IOS(26).replace('Version/26.1', 'CriOS/143.0') });
  await one('owner-ask', 'Включить уведомления?', { app: true, asked: false });
  await one('owner-paste', 'Нет ссылки', { app: true, url: `${g.base}/owner/?server=${encodeURIComponent(`${g.base}/garage`)}` }, { before: async (p) => { await p.page.locator('input').fill('hello'); await p.page.locator('.main').click(); await p.page.locator('.late').waitFor(); } });
  await one('owner-link-unknown', 'Ссылка не подходит', { app: true, url: g.link().replace(/#.*/, '#AAAAAAAAAAAAAAAAAAAAAAAA') });
  await step('owner-lost', async () => {
    g.down(true);
    const p = await phone(b, g);
    await p.page.locator('.none').waitFor({ timeout: 30_000 });
    await p.wait(300);
    await p.snap('owner-lost', 'Мастерская не отвечает', { group: 'Открыть впервые', code: 'main.tsx' });
    g.down(false);
    await p.ctx.close();
  });
  // (last: the link is turned off for good)
  await step('owner-link-off', async () => {
    const p = await phone(b, g);
    await p.ready();
    await g.owner.manage({ do: 'off' });
    await p.page.locator('[data-paste]').waitFor({ timeout: 40_000 });
    await p.wait(400);
    await p.snap('owner-link-off', 'Ссылка выключена', { group: 'Открыть впервые', code: 'begin.tsx' });
    await p.ctx.close();
  });
}

const HOME = [['[data-cash]', 'owner-cash'], ['[data-settings]', 'owner-settings'], ['[data-month-card]', 'owner-month'], ['[data-debts]', 'owner-debts'], ['[data-invoices-card]', 'owner-invoices'], ['[data-last]', 'owner-history'], ['[data-op^="expense"]', 'owner-expense'], ['[data-op]', 'owner-income']];
async function money(b, g, step) {
  const p = await phone(b, g, { push: 'on' });
  const { page, top } = p;
  await p.ready();
  await step('owner-home', () => p.snap('owner-home', 'Главная', { group: 'Главная', links: HOME, fit: true }));
  await step('owner-cash', async () => {
    await p.go('[data-cash]');
    await p.snap('owner-cash', 'Наличные', { group: 'Главная', code: 'cash.tsx', fit: true, max: 1500, links: [['[data-back]', 'owner-home'], ['.head[data-day]', 'owner-day'], ['[data-cash-sum] .cell', 'owner-sum'], ['[data-op^="expense"]', 'owner-expense'], ['[data-op]', 'owner-income']] });
    await p.back();
  });
  await step('owner-debts', async () => {
    await p.go('[data-debts="toUs"]');
    await p.snap('owner-debts', 'Долги', { group: 'Долги', code: 'debts.tsx', fit: true, links: [['[data-back]', 'owner-home'], ['[data-debtor]', 'owner-debtor'], ['[data-creditor]', 'owner-creditor']] });
    await p.go('[data-debtor="c:desert"]');
    await p.snap('owner-debtor', 'Должник: компания', { group: 'Долги', code: 'debts.tsx', fit: true, max: 1600, links: [['[data-back]', 'owner-debts'], ['[data-owed]', 'owner-invoice-late'], ['[data-bill]', 'owner-invoice'], ['[data-everything]', 'owner-client-all']] });
    await p.top('[data-everything]').click();
    await p.wait(200);
    await p.snap('owner-client-all', 'Все деньги клиента', { group: 'Долги', code: 'operation.tsx', fit: true, max: 1300, links: [['[data-back]', 'owner-debtor'], ['[data-op]', 'owner-income']] });
    await p.back();
    await p.back();
    await p.go('[data-creditor]', 0);
    await p.snap('owner-creditor', 'Должны магазину', { group: 'Долги', code: 'debts.tsx', fit: true, links: [['[data-back]', 'owner-debts'], ['.rows .cell', 'owner-credit']] });
    await p.go('.rows .cell', 0);
    await page.locator('[data-paper] img').first().waitFor();
    await p.wait(400);
    await p.snap('owner-credit', 'Покупка в долг', { group: 'Долги', code: 'operation.tsx', fit: true, links: [['[data-back]', 'owner-creditor'], ['[data-paper]', 'owner-photo']] });
    await p.back();
    await p.back();
    await p.back();
  });
  await step('owner-settings', async () => {
    await p.place('home');
    await p.go('[data-settings]');
    await p.snap('owner-settings', 'Настройки', { group: 'Главная', code: 'settings.tsx', links: [['[data-back]', 'owner-home']] });
    await p.back();
  });
  await p.ctx.close();
  await step('owner-settings-ask', async () => {
    const q = await phone(b, g);
    await q.ready();
    await q.go('[data-settings]');
    await q.snap('owner-settings-ask', 'Настройки: уведомления не включены', { group: 'Главная', code: 'settings.tsx', links: [['[data-back]', 'owner-home']] });
    await q.ctx.close();
  });
  await step('owner-home-ru', async () => {
    const q = await phone(b, g, { lang: 'ru' });
    await q.ready();
    await q.snap('owner-home-ru', 'Главная по-русски', { group: 'Главная', links: HOME, fit: true });
    await q.ctx.close();
  });
  await step('owner-home-new', async () => {
    const q = await phone(b, g);
    await q.ready();
    const x = { id: 'x-live', date: new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10), categoryId: 'cat:parts', amountFils: 57_960, vatFils: 0, method: 'cash', vendor: 'Star AC Parts', supplierId: 's:3', createdAt: new Date().toISOString(), lines: [{ name: 'HEATER VALVE', qty: 1 }] };
    g.put('expenses', x);
    g.put('cashMovements', { id: 'm-live', at: x.createdAt, direction: 'out', amountFils: 57_960, reason: 'expense', expenseId: x.id });
    await q.page.locator('[data-op="expense:x-live"]').first().waitFor({ timeout: 40_000 });
    await q.wait(500);
    await q.snap('owner-home-new', 'Новая операция', { group: 'Главная', links: HOME, fit: true });
    g.del('expenses', x.id);
    const gone = await phone(b, g, { url: g.link('&open=expense:x-live') });
    await gone.page.locator('.none').waitFor({ timeout: 20_000 });
    await gone.wait(300);
    await gone.snap('owner-op-gone', 'Операции больше нет', { group: 'Операция', code: 'operation.tsx', links: [['[data-back]', 'owner-home']] });
    await gone.ctx.close();
    g.del('cashMovements', 'm-live');
    await q.page.waitForTimeout(1500);
    g.down(true);
    await q.page.waitForFunction(() => /garage, today|at \d/.test(document.querySelector('.cash .cap')?.textContent ?? ''), null, { timeout: 45_000 });
    await q.wait(300);
    await q.snap('owner-home-away', 'Мастерская не на связи', { group: 'Главная', links: HOME, fit: true });
    g.down(false);
    await q.ctx.close();
  });
}

async function ops(b, g, step, T) {
  const p = await phone(b, g);
  const { page, top } = p;
  await p.ready();
  await p.place('history');
  await step('owner-history', () => p.snap('owner-history', 'История', { group: 'История', code: 'history.tsx', fit: true, max: 1500, links: [['.head[data-day]', 'owner-day'], ['.head[data-month]', 'owner-month'], ['[data-chip="way"]', 'owner-history-way'], ['[data-chip="when"]', 'owner-history-when'], ['[data-chip="who"]', 'owner-history-who'], ['[data-op^="expense"]', 'owner-expense'], ['[data-op]', 'owner-income']] }));
  await step('owner-day', async () => {
    await p.go('.head[data-day]', 1);
    await p.snap('owner-day', 'День', { group: 'История', code: 'cash.tsx', fit: true, links: [['[data-back]', 'owner-history'], ['[data-cash-sum] .cell', 'owner-sum'], ['[data-op^="expense"]', 'owner-expense'], ['[data-op]', 'owner-income']] });
    await p.back();
  });
  const back = () => p.back();
  await step('owner-search', async () => {
    await top('input').fill('radiator');
    await p.wait(400);
    await p.snap('owner-search', 'Поиск', { group: 'История', code: 'history.tsx', fit: true, max: 1300, links: [['[data-op^="expense"]', 'owner-expense'], ['[data-op]', 'owner-income']] });
    await top('input').fill('zzz');
    await p.wait(400);
    await p.snap('owner-search-none', 'Ничего не нашлось', { group: 'История', code: 'history.tsx', links: [['.none .main', 'owner-history']] });
    await top('.none .main').click();
    await p.wait(200);
  });
  for (const [chip, name, title] of [['way', 'owner-history-way', 'Чем платили'], ['when', 'owner-history-when', 'За когда'], ['cat', 'owner-history-what', 'За что'], ['who', 'owner-history-who', 'Кто']])
    await step(name, async () => {
      await top(`[data-chip="${chip}"]`).click();
      await p.wait(350);
      await p.snap(name, title, { group: 'История', code: 'history.tsx parts.tsx', links: [['.sheet .items .cell', chip === 'way' ? 'owner-history-cash' : 'owner-history']] });
      if (chip === 'way') {
        await page.locator('.sheet .items .cell').nth(1).click();
        await p.wait(350);
        await p.snap('owner-history-cash', 'История: только наличные', { group: 'История', code: 'history.tsx', fit: true, max: 1300, links: [['[data-clear]', 'owner-history'], ['[data-op^="expense"]', 'owner-expense'], ['[data-op]', 'owner-income']] });
        await top('[data-clear]').click();
      } else await page.locator('.sheet .items .cell').first().click();
      await p.wait(350);
    });
  // One operation of each kind: opened by its own address, as a notification does.
  const O = (k) => g.link(`&open=${k}`);
  const last = (l, f) => [...(l ?? [])].reverse().find(f);
  const job = (e) => T.orders.find((o) => o.id === e?.orderId);
  const pic = (o) => T.media.some((m) => m.ownerId === job(o)?.vehicleId);
  const exp = last(T.expenses, (e) => e.orderId && e.method === 'cash' && e.lines?.length > 1 && pic(e)) ?? last(T.expenses, (e) => e.orderId && e.lines?.length > 1);
  const pay = last(T.payments, (x) => x.kind === 'payment' && x.method === 'card' && !x.incomeId && pic(x)) ?? last(T.payments, (x) => !x.incomeId);
  const sal = last(T.expenses, (e) => e.categoryId === 'cat:salaries');
  const spl = last(T.expenses, (e) => e.splitId);
  const inc = last(T.incomes, (e) => e.category === 'debt');
  const you = last(T.incomes, (e) => e.category === 'hamdan');
  const col = last(T.cashMovements, (e) => e.reason === 'collection');
  const cnt = last(T.cashClosings, (e) => e.diffFils);
  const cnt0 = last(T.cashClosings, (e) => !e.diffFils);
  const sp = sal && T.salaryPayments.find((x) => x.expenseId === sal.id);
  const kinds = await page.evaluate(() => 0).then(() => [...new Set(JSON.stringify(g.tables ? Object.keys(g.tables) : []).split(','))].length);
  void kinds;
  const keys = await (async () => { const all = []; await p.place('history'); await top('.scroll').first().evaluate(async (el) => { for (let i = 0; i < 25; i++) { el.scrollTo(0, 999999); await new Promise((r) => setTimeout(r, 60)); } }); all.push(...(await top('[data-op]').evaluateAll((l) => l.map((x) => x.getAttribute('data-op'))))); return all; })();
  const key = (...ids) => keys.find((k) => ids.some((id) => id && k.endsWith(`:${id}`)));
  console.log('keys', keys.length, [...new Set(keys.map((k) => k.split(':')[0]))].join(' '));
  await p.ctx.close();
  const opened = (name, title, k, o = {}) => step(name, async () => {
    if (!k) throw new Error('no such operation');
    const q = await phone(b, g, { url: O(k) });
    await q.page.locator('.hero').waitFor();
    await q.wait(500);
    await q.snap(name, title, { group: 'Операция', code: 'operation.tsx', fit: true, links: [['[data-back]', 'owner-history'], ['[data-paper]', 'owner-photo'], ['[data-to-bill]', 'owner-invoice'], ['[data-who]', 'owner-sum'], ['[data-cat]', 'owner-sum'], ['[data-way]', 'owner-day'], ['[data-car]', 'owner-client-all']], ...o });
    if (o.after) await o.after(q);
    await q.ctx.close();
  });
  await opened('owner-expense', 'Расход с чеком', key(exp?.id), {
    after: async (q) => {
      await q.top('[data-paper]').first().click();
      await q.page.locator('.shot img').first().waitFor();
      await q.wait(600);
      await q.snap('owner-photo', 'Чек во весь экран', { group: 'Операция', code: 'viewer.tsx', links: [['[data-close]', 'owner-expense']] });
    },
  });
  await opened('owner-income', 'Оплата клиента', key(pay?.id));
  await opened('owner-company-paid', 'Оплата компании за месяц', key(inc?.id));
  await opened('owner-salary', 'Зарплата с подписью', key(sal?.id, sp?.id));
  await opened('owner-split', 'Одна покупка — двумя способами', key(spl?.id));
  await opened('owner-from-you', 'Деньги от владельца', key(you?.id));
  await opened('owner-collection', 'Деньги владельцу', key(col?.id));
  await opened('owner-count', 'Касса не сошлась', key(cnt?.id));
  await opened('owner-count-ok', 'Касса сошлась', key(cnt0?.id));
}

async function bills(b, g, step) {
  const p = await phone(b, g);
  const { page, top } = p;
  await p.ready();
  await p.place('invoices');
  const LIST = [['[data-months]', 'owner-invoices-months'], ['[data-search]', 'owner-invoices-search'], ['[data-side="due"]', 'owner-invoices-unpaid'], ['[data-bill]', 'owner-invoice']];
  await step('owner-invoices', () => p.snap('owner-invoices', 'Инвойсы', { group: 'Инвойсы', code: 'invoices.tsx', fit: true, max: 1500, links: LIST }));
  await step('owner-invoices-unpaid', async () => {
    await p.go('[data-side="due"]');
    await p.snap('owner-invoices-unpaid', 'Неоплаченные', { group: 'Инвойсы', code: 'invoices.tsx', fit: true, max: 1500, links: [['[data-side="all"]', 'owner-invoices'], ['[data-bill]', 'owner-invoice-part']] });
    await p.go('[data-side="all"]');
  });
  await step('owner-invoices-months', async () => {
    await top('.bar [data-months]').click();
    await p.wait(350);
    await p.snap('owner-invoices-months', 'Выбор месяца', { group: 'Инвойсы', code: 'parts.tsx', links: [['.sheet .items .cell', 'owner-invoices']] });
    await page.locator('.sheet .items .cell').first().click();
    await p.wait(300);
  });
  await step('owner-invoices-search', async () => {
    await p.go('[data-search]');
    await top('input').fill('camry');
    await p.wait(450);
    await p.snap('owner-invoices-search', 'Поиск инвойса', { group: 'Инвойсы', code: 'invoices.tsx', fit: true, max: 1300, links: [['[data-cancel]', 'owner-invoices'], ['[data-bill]', 'owner-invoice']] });
    await top('[data-cancel]').click();
    await p.wait(200);
  });
  const paper = [['[data-back]', 'owner-invoices'], ['[data-client]', 'owner-client'], ['[data-open-pdf]', 'owner-invoice-pdf'], ['[data-payment]', 'owner-income']];
  await step('owner-invoice', async () => {
    await p.go('[data-side="paid"]');
    await p.go('[data-bill]', 0);
    await p.wait(900);
    await page.waitForFunction(() => document.querySelector('.dock [data-share="ready"]'), null, { timeout: 25_000 }).catch(() => 0);
    await p.snap('owner-invoice', 'Инвойс', { group: 'Инвойсы', code: 'invoices.tsx', fit: true, links: paper });
    await top('[data-open-pdf]').click();
    await page.locator('.viewer .shot img').first().waitFor({ timeout: 25_000 });
    await p.wait(700);
    await p.snap('owner-invoice-pdf', 'PDF инвойса', { group: 'Инвойсы', code: 'viewer.tsx paper.tsx', links: [['[data-close]', 'owner-invoice']] });
    await p.back();
    await p.go('[data-client]');
    await p.snap('owner-client', 'Клиент', { group: 'Инвойсы', code: 'debts.tsx', fit: true, max: 1400, links: [['[data-back]', 'owner-invoice'], ['[data-bill]', 'owner-invoice'], ['[data-everything]', 'owner-client-all']] });
    await p.back();
    await p.back();
    // Paid to the owner himself, a car with no photo of its own.
    await p.top('[data-bill]').filter({ hasText: 'Mitsubishi Canter' }).first().click();
    await p.wait(900);
    await p.snap('owner-invoice-to-you', 'Инвойс: оплачен владельцу', { group: 'Инвойсы', code: 'invoices.tsx', fit: true, links: paper });
    await p.back();
    await p.go('[data-side="all"]');
  });
  await step('owner-client-clear', async () => {
    await p.go('[data-search]');
    await top('input').fill('yusuf');
    await p.wait(400);
    await p.go('[data-bill]', 0);
    await p.wait(400);
    await p.go('[data-client]');
    await p.snap('owner-client-clear', 'Клиент ничего не должен', { group: 'Инвойсы', code: 'debts.tsx', fit: true, max: 1300, links: [['[data-back]', 'owner-invoice'], ['[data-bill]', 'owner-invoice'], ['[data-everything]', 'owner-client-all']] });
    await p.back();
    await p.back();
    await top('[data-cancel]').click();
    await p.wait(200);
  });
  await step('owner-invoice-part', async () => {
    const n = g.today.part;
    for (let i = 0; i < 10 && !(await top(`[data-bill="${n}"]`).count()); i++) await top('.scroll').first().evaluate((el) => el.scrollTo(0, 99999)).then(() => p.wait(150));
    await p.go(`[data-bill="${n}"]`);
    await p.wait(900);
    await p.snap('owner-invoice-part', 'Инвойс: оплачен частью', { group: 'Инвойсы', code: 'invoices.tsx', fit: true, links: paper });
    await p.back();
  });
  await step('owner-invoice-late', async () => {
    const late = top('[data-side="late"]');
    if (!(await late.count())) { await p.go('[data-month-before]'); }
    await p.go('[data-side="late"]');
    await p.go('[data-bill]', 0);
    await p.wait(900);
    await p.snap('owner-invoice-late', 'Инвойс: просрочен', { group: 'Инвойсы', code: 'invoices.tsx', fit: true, links: paper });
    await p.back();
  });
  await p.ctx.close();
}

async function month(b, g, step) {
  const p = await phone(b, g);
  const { page, top } = p;
  await p.ready();
  await p.place('month');
  const M = [['[data-months]', 'owner-month-choose'], ['.sides [data-side="in"]', 'owner-month-in'], ['.sides [data-side="out"]', 'owner-month'], ['[data-picked-day]', 'owner-day'], ['[data-receipts]', 'owner-receipts'], ['.strip', 'owner-receipts'], ['[data-parts="what"] .part', 'owner-sum'], ['[data-parts="how"] .part', 'owner-sum'], ['[data-beside] .cell', 'owner-sum'], ['[data-cash-sum] .cell', 'owner-sum']];
  await step('owner-month', () => p.snap('owner-month', 'Месяц: расход', { group: 'Месяц', code: 'month.tsx charts.tsx', fit: true, max: 2400, links: M }));
  await step('owner-month-in', async () => {
    await top('.sides [data-side="in"]').click();
    await p.wait(250);
    await p.snap('owner-month-in', 'Месяц: приход', { group: 'Месяц', code: 'month.tsx charts.tsx', fit: true, max: 2400, links: [...M, ['[data-parts="who"] .cell', 'owner-income']] });
    await top('.sides [data-side="out"]').click();
    await p.wait(200);
  });
  await step('owner-month-choose', async () => {
    await top('.bar [data-months]').click();
    await p.wait(350);
    await p.snap('owner-month-choose', 'Другой месяц', { group: 'Месяц', code: 'parts.tsx', links: [['.sheet .items .cell:last-child', 'owner-months'], ['.sheet .items .cell', 'owner-month']] });
    await page.locator('.sheet .items .cell').last().click();
    await p.wait(300);
    await p.snap('owner-months', 'Всё время', { group: 'Месяц', code: 'month.tsx', fit: true, max: 2400, links: M });
    await top('.bar [data-months]').click();
    await p.wait(300);
    await page.locator('.sheet .items .cell').first().click();
    await p.wait(300);
  });
  await step('owner-receipts', async () => {
    await p.go('[data-receipts]');
    await p.wait(600);
    await p.snap('owner-receipts', 'Все чеки месяца', { group: 'Месяц', code: 'month.tsx', fit: true, max: 1500, links: [['[data-back]', 'owner-month'], ['[data-receipt]', 'owner-photo']] });
    await p.back();
  });
  await step('owner-sum', async () => {
    await p.go('[data-parts="what"] .part', 0);
    await p.snap('owner-sum', 'Запчасти: по дням', { group: 'Месяц', code: 'operation.tsx', fit: true, max: 1500, links: [['[data-back]', 'owner-month'], ['[data-seg="name"]', 'owner-sum-names'], ['[data-op]', 'owner-expense']] });
    await top('[data-seg="name"]').click();
    await p.wait(250);
    await p.snap('owner-sum-names', 'Запчасти: по магазинам', { group: 'Месяц', code: 'operation.tsx', fit: true, links: [['[data-back]', 'owner-month'], ['[data-seg="day"]', 'owner-sum'], ['[data-people] .cell', 'owner-client-all']] });
  });
  await p.ctx.close();
}
