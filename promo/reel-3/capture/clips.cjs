// node clips.cjs [сеанс…] — сеансы можно сразу все, каждый со своим гаражом: home (главная → касса), expense, month, debts, invoice. Кадры — build/clips/<сцена>, рамки — edit/boxes.json, слова уведомления — edit/push.json.
const fs = require('fs'), path = require('path');
process.env.PROMO_BUILD = path.join(__dirname, '..', 'build');
const { garage, SHIFT } = require('./world.cjs');
const { recorder, shim } = require('../../reel-1/capture/rec.cjs');
const { chromium } = require('playwright');
const EDIT = path.join(__dirname, '..', 'edit'), BUILD = process.env.PROMO_BUILD, K = 7;
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
let BOX = {};
const merge = () => { const all = {}; for (const f of fs.readdirSync(BUILD)) if (/^box-/.test(f)) Object.assign(all, JSON.parse(fs.readFileSync(path.join(BUILD, f)))); fs.writeFileSync(path.join(EDIT, 'boxes.json'), JSON.stringify(all)); };
async function phone(g) {
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: UA, locale: 'ru-RU', timezoneId: 'Asia/Dubai', colorScheme: 'light' });
  await ctx.addInitScript((ms) => { window.__clock0 = ms; }, SHIFT); await ctx.addInitScript(shim);
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { value: true }); if (window.Notification) Object.defineProperty(Notification, 'permission', { get: () => 'granted' }); localStorage.setItem('mg-owner.asked', '1'); localStorage.setItem('mg-owner.lang', 'ru'); });
  const page = await ctx.newPage(); page.setDefaultTimeout(20000); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 54, topMax: 54, bottom: 26, bottomMax: 26, left: 0, right: 0 } }); await cdp.send('Animation.enable');
  await page.goto(g.url); await page.locator('.home .swap').first().waitFor({ state: 'attached' }); await page.waitForTimeout(1500);
  const top = (s) => page.locator('.place:not([data-off]) > .page >> nth=-1').locator(s);
  const o = { browser, page, cdp, top, errors, tab: async (id) => { await page.locator(`[data-place="${id}"]`).click(); await page.waitForTimeout(700); },
    box: async (name, loc, pad = 0) => { const b = await loc.boundingBox(); if (!b) return console.log('нет рамки', name); BOX[name] = [b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad].map(Math.round); },
    snap: (n) => page.screenshot({ path: path.join(BUILD, n + '.png') }) };
  return o;
}
const SESS = {
  async home(o) {
    await o.box('cash', o.top('[data-cash]')); await o.box('month', o.top('[data-month-card]')); const a = await o.top('[data-debts="toUs"]').boundingBox(), b = await o.top('[data-debts]').nth(1).boundingBox(); BOX.debts = [a.x, a.y, b.x + b.width - a.x, a.height].map(Math.round);
    const r = recorder(o, 'home', K); await r.start(); await r.wait(500); await r.tap(o.top('[data-cash]'), { dx: 60 }); await r.wait(1100); await r.stop();
    await o.page.waitForTimeout(300); const rows = o.top('[data-cash-sum] .cell'); console.log(await rows.allTextContents()); for (const [i, n] of ['was', 'came', 'went', 'now'].entries()) await o.box(n, rows.nth(i)); await o.snap('home-end');
  },
  async expense(o) {
    await o.tab('history'); const op = o.top('[data-op="expense:x-pump"]'); await op.scrollIntoViewIfNeeded(); await o.page.waitForTimeout(400); await o.snap('exp-0');
    const r = recorder(o, 'expense', K); await r.start(); await r.wait(400); await r.tap(op, { dx: -30 }); await r.wait(1000); await r.mark('open'); await r.swipe({ x: 330, y: 600 }, { x: 330, y: 455 }, 520); await r.wait(900); await r.stop();
    await o.page.waitForTimeout(400); await o.box('paper', o.top('[data-paper]').first()); await o.box('car', o.top('[data-car]').first()); await o.box('shop', o.top('[data-who]').first()); await o.snap('exp-1');
    const q = recorder(o, 'paper', K); await q.start(); await q.wait(200); await q.tap(o.top('[data-paper]').first()); await q.wait(1100); await q.stop(); await o.snap('exp-2');
  },
  async month(o) {
    await o.tab('month'); for (const n of [0, 1, 2]) { const p = o.top('[data-parts="what"] .part').nth(n); console.log(await p.textContent()); await o.box('part' + n, p, 6); } await o.box('picked', o.top('.picked'), 4); await o.snap('mon-0');
    const b = await o.top('.bars[data-live] [data-bar]').evaluateAll((l) => l.map((x) => { const r = x.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
    const r = recorder(o, 'month', K); await r.start(); await r.wait(300); await r.swipe({ x: b[4].x, y: b[4].y + 20 }, { x: b[25].x, y: b[25].y + 20 }, 2000); await r.wait(500); await r.stop(); await o.snap('mon-1');
  },
  async debts(o) {
    const r = recorder(o, 'debts', K); await r.start(); await r.wait(250); await r.tap(o.top('[data-debts="toUs"]')); await r.wait(1100); await r.stop(); await o.page.waitForTimeout(300);
    const l = o.top('[data-debtor]'); const n = await l.count(); let hit = []; for (let i = 0; i < n; i++) { const t = await l.nth(i).textContent(); console.log(t); if (/росроч/.test(t)) hit.push(await l.nth(i).boundingBox()); } BOX.late = [hit[0].x, hit[0].y, hit[0].width, hit.at(-1).y + hit.at(-1).height - hit[0].y].map(Math.round); await o.snap('deb-1');
  },
  async invoice(o) {
    await o.tab('invoices'); await o.snap('inv-0'); const bill = o.top('[data-bill]').filter({ hasText: 'Тимур' }).first(); console.log(await bill.textContent());
    const r = recorder(o, 'invoice', K); await r.start(); await r.wait(300); await r.tap(bill, { dx: 20 }); await r.wait(1000); await r.stop(); await o.page.waitForTimeout(6000); await o.snap('inv-1');
    const q = recorder(o, 'pdf', K); await q.start(); await q.wait(200); await q.tap(o.top('[data-open-pdf]')); await q.wait(700); await o.page.locator('.viewer .shot img').first().waitFor({ timeout: 60000 }); await q.mark('seen'); await q.wait(900); await q.stop(); await o.snap('inv-2');
  },
};
(async () => {
  fs.mkdirSync(BUILD, { recursive: true }); const g = await garage(); g.pay(); await new Promise((r) => setTimeout(r, 1500));
  const { messagesOf, ownerFeed, OWNER_TABLES } = await import(path.join(__dirname, '..', '..', '..', 'server', 'src', 'gen', 'owner.mjs'));
  const R = Object.fromEntries(OWNER_TABLES.map((t) => [t, [...(g.w.tables[t] ?? []), ...g.w.live.filter((x) => x[0] === t).map((x) => x[1])]])); R.settings = R.settings[0] ?? R.settings;
  const feed = ownerFeed(R, new Date().toISOString());
  for (const s of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SESS)) {
    BOX = {}; const o = await phone(g);
    if (s === 'home') { const ops = Object.values(feed.ops).flat(), op = ops.find((x) => x.k.includes('p-timur')); const [m] = messagesOf({ fresh: [op], changed: [], gone: [] }, feed.head, 'ru'); console.log(m); fs.writeFileSync(path.join(EDIT, 'push.json'), JSON.stringify({ title: m.title, body: m.body })); }
    await SESS[s](o); console.log(s, 'ошибки:', o.errors); await o.browser.close(); fs.writeFileSync(path.join(BUILD, `box-${s}.json`), JSON.stringify(BOX)); merge();
  }
  g.close(); process.exit();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
