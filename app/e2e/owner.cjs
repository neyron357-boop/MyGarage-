/*
 * The owner's money app (v1.109) as a phone holds it: the real server code (store, API, feed, notifications) over an invented garage
 * (ownerdata.cjs) in a folder of its own, and the built app (`node scripts/site.cjs --owner`) — nothing of the garage's is touched.
 *
 *   node e2e/owner.cjs [part…]   — parts: look · wide · begin · flow · live (all, side by side, when none is named)
 *   ENGINE=webkit                — Safari's engine for the looks
 * Shots — test-results/owner/.
 */
/*
 * Its day is one and the same: a working day in the middle of a month, noon in Dubai — here, in the server's code and in the browser. The
 * invented garage is made of «today»: on the 1st and the 2nd its last invoices are in the month before, after a holiday a day has no cash.
 */
const SHIFT = Date.parse('2027-01-15T12:00:00+04:00') - Date.now();
const shiftClock = (shift) => {
  const Real = Date;
  // (a page opened, and another script of it: once)
  if (Real.shifted) return;
  class Shifted extends Real {
    constructor(...a) {
      if (a.length) super(...a);
      else super(Real.now() + shift);
    }
    static now() {
      return Real.now() + shift;
    }
  }
  Shifted.shifted = true;
  globalThis.Date = Shifted;
};
shiftClock(SHIFT);
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { launch } = require('./walook.cjs');
const { records } = require('./ownerdata.cjs');

const SITE = path.resolve(process.env.SITE || path.join(__dirname, '..', 'dist-site'));
const OUT = path.join(__dirname, '..', 'test-results', 'owner');
const PARTS = process.argv.slice(2);
const wants = (p) => !PARTS.length || PARTS.includes(p);
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', ttf: 'font/ttf', jpg: 'image/jpeg', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
const errors = [];
const check = (ok, what, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !more ? '' : ` — ${more}`}`);
  if (!ok) errors.push(what);
};
const today = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);

/** The garage: its server on this computer, with a push service that only writes down what it is given. */
async function garage(browser) {
  const src = (f) => import(`file:///${path.join(__dirname, '..', '..', 'server', 'src', f).replace(/\\/g, '/')}`);
  const [{ createApi, createPairing }, { loadConfig }, { createOwner }, { createPush }, { createRelay }, { openStore }] = await Promise.all(['api.mjs', 'config.mjs', 'owner.mjs', 'push.mjs', 'relay.mjs', 'store.mjs'].map(src));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-owner-e2e-'));
  const store = openStore(dir, { keepBackups: 1 });
  const sent = [];
  const push = createPush({ store, fetchImpl: async () => new Response('', { status: 201 }) });
  const deliver = push.deliver;
  push.deliver = async (sub, message, opts) => (sent.push(message), deliver(sub, message, opts));
  let owner;
  const relay = createRelay({ store, base: 'http://127.0.0.1:9/relay', fetchImpl: async () => new Response('{}'), extra: () => owner?.relayHash() ?? [] });
  owner = createOwner({ store, push, relay, every: 500 });
  const { tables, photos, signs, covers, box } = records(today);
  const all = Object.entries(tables).flatMap(([t, rows]) => rows.map((d) => ({ t, k: d.id, d })));
  for (let i = 0; i < all.length; i += 200) store.push('dev', all.slice(i, i + 200));
  // The papers: a few drawn, given to every photo.
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 1 });
  const papers = [];
  for (const [name, lines] of [['AL NOOR AUTO SPARE PARTS TRADING LLC', ['Alternator 12V 100A   1   552.00', 'VAT 5%                    27.60']], ['STAR AC PARTS', ['AC compressor   1   700.00', 'Gasket   2   30.00', 'Coolant 1L   1   25.00', 'VAT 5%   37.75']]]) {
    await page.setContent(`<body style="margin:0;background:#7a6a58;display:grid;place-items:center;height:100vh"><div style="width:640px;height:1000px;background:#fbfaf6;padding:50px;box-sizing:border-box;font:24px/1.7 'Courier New';transform:rotate(-1.6deg);box-shadow:0 12px 40px #0006"><b style="font-size:27px">${name}</b><br>TAX INVOICE<hr>${lines.map((l) => `<pre style="margin:0;font:inherit">${l}</pre>`).join('')}<hr><b>TOTAL AED</b></div></body>`);
    papers.push(await page.screenshot({ type: 'jpeg', quality: 82 }));
  }
  await page.setContent(`<body style="margin:0;background:#fff"><svg width="600" height="220"><path d="M60 150C110 20 150 20 140 120s50 40 80-20 40 10 60 20 60-70 90-30 50 40 150-10" fill="none" stroke="#111" stroke-width="5" stroke-linecap="round"/></svg></body>`);
  await page.setViewportSize({ width: 600, height: 220 });
  const sign = await page.screenshot({ type: 'png' });
  await page.close();
  const keep = (id, variant, type, bytes) => {
    const tmp = path.join(dir, `f-${id}-${variant}.tmp`);
    fs.writeFileSync(tmp, bytes);
    store.keepFile(id, variant, type, tmp, bytes.length, `${id}${variant}`);
  };
  photos.forEach((id, i) => ['thumb', 'card', 'blob'].forEach((v) => keep(id, v, 'image/jpeg', papers[i % papers.length])));
  signs.forEach((id) => keep(id, 'blob', 'image/png', sign));
  // The cars' own photos: the models' reference ones stand for them here.
  const cars = path.join(__dirname, '..', 'public', 'cars');
  covers.forEach(([id, file]) => ['thumb', 'card'].forEach((v) => keep(id, v, 'image/jpeg', fs.readFileSync(path.join(cars, `${file}.jpg`)))));
  const pairing = createPairing();
  const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: 'https://app.example' });
  const api = http.createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, relay, push, owner }));
  let down = false;
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    // (the garage behind the same address, so its going away is one switch)
    if (p.startsWith('/garage/')) {
      if (down) return req.socket.destroy();
      req.url = req.url.slice(7);
      return api.emit('request', req, res);
    }
    // (the manager's app is on the same site: the models' photos are its)
    const f = p.startsWith('/cars/') ? path.join(cars, path.basename(p)) : path.join(SITE, p.endsWith('/') ? `${p}index.html` : p);
    if ((!f.startsWith(SITE) && !f.startsWith(cars)) || !fs.existsSync(f)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${site.address().port}`;
  owner.start();
  const { key } = owner.manage({ do: 'make' }).link;
  const part = tables.orders.find((o) => o.gross === 156_450).number;
  return {
    base,
    key,
    today: { part },
    store,
    owner,
    sent,
    box,
    tables,
    link: (q = '') => `${base}/owner/?server=${encodeURIComponent(`${base}/garage`)}${q}#${key}`,
    put: (t, d) => store.push('dev', [{ t, k: d.id, d }]),
    del: (t, k) => store.push('dev', [{ t, k, d: null }]),
    down: (v) => {
      down = v;
      if (v) site.closeAllConnections();
    },
    close: () => {
      owner.stop();
      relay.stop();
      site.closeAllConnections();
      site.close();
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

const IOS = (v) => `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${v}.1 Mobile/15E148 Safari/604.1`;
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';

/** A phone with the app on it: `app` — opened from the Home Screen. */
async function phone(browser, g, { w = 390, h = 844, scheme = 'light', lang = 'en', ua = IOS(26), app = true, asked = true, px, motion = 'reduce', url, route } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: browser.browserType().name() === 'chromium', userAgent: ua, colorScheme: scheme, reducedMotion: motion, timezoneId: 'Asia/Dubai', serviceWorkers: 'block' });
  await ctx.addInitScript(shiftClock, SHIFT);
  await ctx.addInitScript(
    ({ app, asked, lang, px }) => {
      // (a headless browser says of notifications now «not asked», now «denied»)
      if (window.Notification) Object.defineProperty(Notification, 'permission', { get: () => 'default' });
      if (app) Object.defineProperty(navigator, 'standalone', { value: true });
      if (asked) localStorage.setItem('mg-owner.asked', '1');
      if (lang !== 'en') localStorage.setItem('mg-owner.lang', lang);
      if (px) {
        const real = window.getComputedStyle;
        // (the app asks a span of its own, beside everything, how large the phone's text is)
        window.getComputedStyle = (el, p) => (el.tagName === 'SPAN' && el.parentElement === document.body ? { fontSize: `${px}px` } : real(el, p));
      }
    },
    { app, asked, lang, px },
  );
  ctx.setDefaultTimeout(6000);
  if (route) await ctx.route('**/api/o', route);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|status of 4|access control|Preflight/i.test(m.text()) && check(false, `console: ${m.text().slice(0, 200)}`));
  await page.goto(url ?? g.link());
  const top = (sel) => page.locator('.place:not([data-off]) > .page >> nth=-1').locator(sel);
  return { ctx, page, top, today: g.today, ready: () => page.locator('.home .swap').first().waitFor({ state: 'attached' }) };
}
const go = async (p, sel, i = 0) => {
  await p.top(sel).nth(i).click();
  await p.page.waitForTimeout(80);
};
const back = async (p) => {
  await p.top('[data-back], [data-close]').first().click();
  await p.page.waitForTimeout(60);
};
/** Words cut, or wider than the screen: what must never be. */
const spill = (page) =>
  page.evaluate(() => {
    const top = [...document.querySelectorAll('.place:not([data-off]) > .page')].pop() ?? document.querySelector('.intro');
    if (!top) return ['no screen'];
    const { left, right } = document.getElementById('app').getBoundingClientRect();
    const bad = [];
    for (const el of top.querySelectorAll('*')) {
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || !el.getClientRects().length || el.closest('.chips, .track, .swap, .papercard, .sr')) continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > right + 1 || r.left < left - 1)) bad.push(`${el.className || el.tagName} ${Math.round(r.right)} > ${right}`);
      // (a title in one line may end with «…»; a figure never)
      if (el.classList.contains('m') && el.parentElement && s.display !== 'inline' && el.scrollWidth > el.clientWidth + 1) bad.push(`cut: ${el.textContent}`);
    }
    // A figure over the words beside it; the figures of a card stand at one right edge.
    for (const card of top.querySelectorAll('.rows, .lines')) {
      const edge = {};
      for (const l of card.querySelectorAll('.cell, .ln')) {
        const a = l.querySelector(':scope > .l')?.getBoundingClientRect();
        const r = l.querySelector(':scope > .r') ?? l.querySelector(':scope > .m');
        const b = r?.getBoundingClientRect();
        if (a && b && b.width && a.right > b.left + 1 && b.top < a.bottom - 2) bad.push(`over: ${l.textContent.slice(0, 60)}`);
        const m = (r?.matches('.m') ? r : r?.querySelector('.m'))?.getBoundingClientRect();
        if (m?.width && !l.closest('.sheet')) edge[Math.round(m.right)] = l.textContent.slice(0, 40);
      }
      if (Object.keys(edge).length > 1) bad.push(`figures at different edges: ${JSON.stringify(edge)}`);
    }
    // A tile's figure, a part's: inside its card.
    for (const m of top.querySelectorAll('.card .m')) {
      const c = m.closest('.card').getBoundingClientRect();
      const r = m.getBoundingClientRect();
      if (r.width && r.right > c.right - 4) bad.push(`at the edge of its card: ${m.textContent}`);
    }
    // The plate is said whole.
    for (const x of top.querySelectorAll('.car > span:nth-child(2)')) if (x.getBoundingClientRect().right > x.closest('.l').getBoundingClientRect().right + 1) bad.push(`plate cut: ${x.textContent}`);
    return bad.slice(0, 5);
  });

/** Every screen, one after another; `see` is given its name. */
async function walk(p, see) {
  const { page, top } = p;
  const place = async (id) => {
    await page.locator(`[data-place="${id}"]`).click();
    await page.waitForTimeout(80);
  };
  const end = async (y = 99_999) => {
    await top('.scroll').first().evaluate((el, y) => el.scrollTo(0, y), y);
    await page.waitForTimeout(60);
  };
  await p.ready();
  await see('01-home');
  await end(420);
  await page.waitForTimeout(200);
  await see('02-home-scrolled');
  await end(0);
  await go(p, '[data-cash]');
  await see('03-cash');
  await back(p);
  await go(p, '[data-debts="toUs"]');
  await see('04-debts');
  await end();
  await see('05-debts-end');
  await end(0);
  await go(p, '[data-debtor="c:desert"]');
  await see('06-company');
  await end();
  await see('07-company-end');
  await back(p);
  await go(p, '[data-creditor]', 0);
  await see('08-creditor');
  await go(p, '.cell[data-op], .rows .cell', 0);
  await see('09-credit');
  await page.locator('[data-place="home"]').click();
  await page.waitForTimeout(80);
  check((await page.locator('.place:not([data-off]) > .page').count()) === 1, 'its place tapped again: the first screen');
  await go(p, '[data-settings]');
  await see('10-settings');
  await place('history');
  await see('11-history');
  await go(p, '.head[data-day]', 1);
  await see('12-day');
  await end();
  await see('13-day-end');
  await back(p);
  await top('input').fill('alimov');
  await page.waitForTimeout(250);
  await see('14-search');
  await go(p, '[data-op]', 0);
  await page.locator('[data-sign] img').first().waitFor();
  await see('15-salary');
  await back(p);
  await top('input').fill('zzz');
  await page.waitForTimeout(200);
  await see('16-search-none');
  await top('.none .main').click();
  await top('[data-chip="way"]').click();
  await page.waitForTimeout(100);
  await see('17-choice');
  await page.locator('.sheet .items .cell').nth(1).click();
  await page.waitForTimeout(150);
  await see('18-history-cash');
  await top('[data-clear]').click();
  await place('invoices');
  await see('19-invoices');
  await go(p, '[data-side="due"]');
  await see('20-invoices-unpaid');
  await go(p, '[data-side="all"]');
  await go(p, '[data-bill]', 0);
  await page.waitForTimeout(250);
  await see('21-invoice');
  await end();
  await see('22-invoice-end');
  await back(p);
  const part = p.today.part;
  if (!(await top(`[data-bill="${part}"]`).count())) await end();
  await go(p, `[data-bill="${part}"]`);
  await page.waitForTimeout(250);
  await see('23-invoice-part');
  await go(p, '[data-client]');
  check(/^1,064\.50/.test(await top('.hero .big .m').textContent()) && !(await top('.hero .pill').count()), 'a car still here, its invoice not paid: what is left, not «owes nothing»');
  await see('23b-client-here');
  await back(p);
  await back(p);
  await go(p, '[data-search]');
  await top('input').fill('camry');
  await page.waitForTimeout(250);
  await see('24-invoices-search');
  await top('[data-cancel]').click();
  await top('[data-months]').click();
  await page.waitForTimeout(100);
  await see('25-invoices-months');
  await page.locator('.sheet .items .cell').last().click();
  await page.waitForTimeout(80);
  await see('26-invoices-all');
  await place('month');
  await see('27-month-out');
  await end(560);
  await see('28-month-out-2');
  await end();
  await see('29-month-out-end');
  await go(p, '[data-receipts]');
  await page.waitForTimeout(200);
  await see('30-receipts');
  await go(p, '[data-receipt]', 0);
  await page.locator('.shot img').first().waitFor();
  await page.waitForTimeout(150);
  await see('31-photo');
  await back(p);
  await back(p);
  await end(0);
  await top('.sides [data-side="in"]').click();
  await see('32-month-in');
  await end();
  await see('33-month-in-end');
  await end(0);
  await top('[data-month-before]').click();
  await see('34-month-before');
  await top('[data-months]').click();
  await page.waitForTimeout(100);
  await page.locator('.sheet .items .cell').last().click();
  await page.waitForTimeout(80);
  await see('35-all-months');
  await top('.sides [data-side="out"]').click();
  await go(p, '[data-parts="what"] .part', 0);
  await see('36-sum');
  check((await top('[data-op]').count()) > 3, 'a sum opens the operations it is made of');
  if (await top('[data-seg="name"]').count()) {
    await top('[data-seg="name"]').click();
    await see('37-sum-by-name');
    await top('[data-seg="day"]').click();
  } else check(false, 'by name: is there');
  await go(p, '[data-op]', 0);
  await page.locator('[data-paper] img').first().waitFor();
  await page.waitForTimeout(150);
  await see('38-expense');
  await end();
  await see('39-expense-end');
}

const run = async () => {
  if (!fs.existsSync(path.join(SITE, 'owner', 'sw.js'))) throw new Error('build it first: node scripts/site.cjs --owner');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const g = await garage(browser);
  const jobs = [];
  const part = (name, f) => {
    if (!wants(name.split(' ')[0]) && !PARTS.includes(name)) return;
    jobs.push(
      f().catch((e) => check(false, `${name}: ${e.message.split('\n').slice(0, 2).join(' ')} ${(e.stack.match(/owner\.cjs:\d+/g) ?? []).slice(0, 2).join(' ')}`)),
    );
  };

  /* Every screen as it looks: light, dark, in Russian. */
  for (const [name, o] of [['light', {}], ['dark', { scheme: 'dark' }], ['ru', { lang: 'ru' }]])
    part(`look ${name}`, async () => {
      const p = await phone(browser, g, o);
      await walk(p, async (s) => {
        await p.page.screenshot({ path: `${OUT}/${name}-${s}.png` });
        const bad = await spill(p.page);
        check(!bad.length, `${name} ${s}: nothing cut`, bad.join(' | '));
      });
      await p.ctx.close();
    });
  /* The narrowest phone, the largest text; a wide one; a computer. */
  for (const [name, o] of [['320', { w: 320, h: 568 }], ['320-ru-22', { w: 320, h: 640, lang: 'ru', px: 22 }], ['390-22', { px: 22 }], ['430', { w: 430, h: 932 }], ['pc', { w: 1280, h: 800 }]])
    part(`wide ${name}`, async () => {
      const p = await phone(browser, g, o);
      await walk(p, async (s) => {
        if (/^(01|03|04|06|10|11|12|15|18|19|21|22|23|27|28|32|36|38|39)/.test(s)) await p.page.screenshot({ path: `${OUT}/w${name}-${s}.png` });
        const bad = await spill(p.page);
        check(!bad.length, `${name} ${s}: nothing cut`, bad.join(' | '));
      });
      await p.ctx.close();
    });

  /* The first minutes: each phone has its own steps; the link lost, wrong, off. */
  part('begin', async () => {
    const see = async (o, s) => {
      const p = await phone(browser, g, { app: false, ...o });
      await p.page.locator('.intro').waitFor();
      await p.page.waitForTimeout(150);
      await p.page.screenshot({ path: `${OUT}/begin-${s}.png` });
      const bad = await spill(p.page);
      check(!bad.length, `begin ${s}: nothing cut`, bad.join(' | '));
      return p;
    };
    const names = async (p) => (await p.page.locator('.step b').allTextContents()).join(' > ');
    for (const [v, steps] of [[18, 'Tap Share > '], [26, 'Tap the three dots > Tap Share > '], [27, 'Tap the page menu > Tap Share > ']]) {
      const p = await see({ ua: IOS(v) }, `ios${v}`);
      check((await names(p)).startsWith(steps), `iOS ${v}: its own steps`, await names(p));
      const m = await p.page.locator('link[rel=manifest]').getAttribute('href', { timeout: 500 }).catch(() => null);
      check(v >= 26 ? m === null : m === './ios.webmanifest', `iOS ${v}: ${v >= 26 ? 'no manifest — the icon keeps the link' : 'a manifest with no address in it'}`, String(m));
      if (v === 26) {
        check(p.page.url().endsWith(`#${g.key}`), 'the key stays in the address: the icon opens it');
        await p.page.locator('[data-look]').click();
        await p.ready();
        check(true, 'looked at first, not installed');
        await go(p, '[data-settings]');
        await p.page.screenshot({ path: `${OUT}/begin-settings-safari.png` });
      }
      await p.ctx.close();
    }
    let p = await see({ ua: ANDROID }, 'android');
    check((await p.page.locator('link[rel=manifest]').getAttribute('href')) === './app.webmanifest', 'Android: the ordinary manifest');
    await p.ctx.close();
    await (await see({ ua: IOS(26).replace('Version/26.1', 'CriOS/143.0') }, 'ios-chrome')).ctx.close();
    await (await see({ lang: 'ru', scheme: 'dark' }, 'ru-dark')).ctx.close();
    await (await see({ w: 320, h: 568, lang: 'ru', px: 22 }, '320-ru-22')).ctx.close();
    await (await see({ app: true, asked: false }, 'ask')).ctx.close();
    await (await see({ app: true, asked: false, w: 320, h: 568, lang: 'ru' }, 'ask-320-ru')).ctx.close();
    p = await see({ app: true, url: `${g.base}/owner/?server=${encodeURIComponent(`${g.base}/garage`)}` }, 'no-link');
    await p.page.locator('input').fill('hello');
    await p.page.locator('.main').click();
    check(await p.page.locator('.late').isVisible(), 'something else pasted: it says so');
    await p.page.locator('input').fill(g.link());
    await p.ready();
    check(true, 'the link pasted: the money opens');
    await p.page.reload();
    await p.ready();
    check(true, 'and it is remembered');
    await p.ctx.close();
    p = await phone(browser, g, { app: true, url: `${g.base}/owner/?server=${encodeURIComponent(`${g.base}/garage`)}` });
    await p.page.locator('.intro').waitFor();
    await p.page.evaluate((k) => (location.hash = `#${k}`), g.key);
    await p.ready();
    check(true, 'the link opened in the page that had none: the money opens');
    await p.ctx.close();
    p = await see({ app: true, url: g.link().replace(/#.*/, '#AAAAAAAAAAAAAAAAAAAAAAAA') }, 'unknown');
    const icon = p.page.url();
    await p.page.locator('input').fill(g.link());
    await p.ready();
    await p.page.evaluate((to) => {
      history.replaceState(null, '', to);
      location.reload();
    }, icon);
    await p.page.waitForTimeout(300);
    await p.ready();
    check(p.page.url().endsWith(`#${g.key}`), 'a new link pasted: the icon with the old address opens with the new one');
    await p.page.evaluate(() => (location.hash = '#BBBBBBBBBBBBBBBBBBBBBBBB'));
    await p.page.locator('.intro').waitFor();
    check(true, 'another link opened in the same page: it is the one that is asked');
    await p.ctx.close();
    p = await phone(browser, g, { ua: ANDROID, app: false, motion: 'no-preference' });
    await p.page.locator('[data-look]').click();
    await p.ready();
    await p.page.locator('[data-place="month"]').click();
    await p.top('[data-months]').click();
    await p.page.locator('.sheet').waitFor();
    await p.page.goBack();
    await p.page.waitForTimeout(500);
    check((await p.page.locator('.sheet').count()) === 0 && (await p.page.locator('[data-place="month"][aria-current]').count()) === 1, 'Android: «Back» closes the list, the month stays');
    await p.page.goBack();
    await p.page.waitForTimeout(100);
    check((await p.page.locator('[data-place="home"][aria-current]').count()) === 1, 'and once more — the first screen');
    await p.ctx.close();
  });

  /* The figures, the way about. */
  part('flow', async () => {
    const p = await phone(browser, g, { motion: 'no-preference' });
    const { page, top } = p;
    await p.ready();
    const n = (s) => Math.round(Number(s.replace(/[^\d.]/g, '')) * 100);
    const big = async (sel = '.hero .big .m') => n(await top(sel).first().textContent());
    const signed = (l) => l.map((s) => (s.startsWith('−') ? -n(s) : n(s)));
    const sum = (l) => l.reduce((a, b) => a + b, 0);
    const adds = (l) => l.length > 1 && sum(l.slice(0, -1)) === l.at(-1);
    check((await big('.cash .m')) === g.box, 'the cash is the garage’s own', `${await big('.cash .m')} / ${g.box}`);
    const press = async (sel, i = 0) => {
      await top(sel).nth(i).click();
      await page.waitForTimeout(480);
    };
    // The month's card on the first screen, and the month itself: the same two sums.
    const card = (await top('.month .pair .m').allTextContents()).map(n);
    const issued = n(await top('.billed .l .m').textContent());
    await press('[data-cash]');
    const rows = signed(await top('[data-cash-sum] .cell .m').allTextContents());
    check(adds(rows) && rows.at(-1) === g.box, 'counted + came − went = now', rows.join(' '));
    // A finger from the left edge: back.
    const cdp = await p.ctx.newCDPSession(page);
    const swipe = async (from, to, y = 400, hold = 0) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y }] });
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + ((to - from) * i) / 8, y }] });
      if (hold) await page.waitForTimeout(hold);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(520);
    };
    const depth = () => page.locator('.place:not([data-off]) > .page').count();
    await swipe(4, 60, 400, 120);
    check((await depth()) === 2, 'a short pull from the edge: it stays');
    await swipe(4, 300);
    check((await depth()) === 1, 'a finger from the edge: back');
    check((await page.evaluate(() => history.length)) <= 2, 'an iPhone’s app keeps no pages in the browser’s history');
    await page.locator('[data-place="history"]').click();
    await page.waitForTimeout(80);
    await press('.head[data-day]', 1);
    await press('[data-op]', 0);
    await page.evaluate(() => {
      const back = () => [...document.querySelectorAll('.place:not([data-off]) > .page')].at(-1).querySelector('[data-back]')?.click();
      back();
      setTimeout(back, 80);
    });
    await page.waitForTimeout(600);
    check((await depth()) === 1 && (await page.locator('.place:not([data-off]) > .page[aria-hidden]').count()) === 0, 'back twice in a row: nothing is left over the first screen');
    // A day: its two figures are those beside its name in the history, and its cash adds up.
    const beside = (await top('.head[data-day]').nth(1).locator('.sums .m').allTextContents()).map(n);
    await press('.head[data-day]', 1);
    const sums = (await top('.two .m').allTextContents()).map(n);
    check(beside.length > 0 && beside.every((x) => sums.includes(x)), 'a day opens to the figures beside its name', `${beside} / ${sums}`);
    const col = signed(await top('[data-cash-sum] .cell .m').allTextContents());
    check(adds(col), 'the day’s cash: morning + came − went = evening', col.join(' '));
    // (not where the last finger was, to the pixel: Chromium remembers what was there — a screen gone since)
    await swipe(6, 300, 300);
    await page.locator('[data-place="month"]').click();
    await page.waitForTimeout(100);
    const side = async (v) => n(await top(`.sides [data-side="${v}"] .m`).textContent());
    const whole = await side('out');
    const came = await side('in');
    check(card[0] === came && card[1] === whole, 'the month on the first screen is the month', `${card} / ${came} ${whole}`);
    const list = async (v) => (await top(`[data-parts="${v}"] .m`).allTextContents()).map(n);
    const parts = await list('what');
    const ways = await list('how');
    check(sum(parts) === whole, 'what it was for adds up to what went out', `${sum(parts)} / ${whole}`);
    check(sum(ways) === whole, 'how it was paid adds up to it too', `${sum(ways)} / ${whole}`);
    const mon = signed(await top('[data-cash-sum] .cell .m').allTextContents());
    check(adds(mon) && mon.at(-1) === g.box, 'the month’s cash: from the first day to now', mon.join(' '));
    // A finger along the days: each says its own, and they add up.
    const bars = await top('.bars[data-live] [data-bar]').evaluateAll((l) => l.map((b) => ({ d: b.getAttribute('data-bar'), x: b.getBoundingClientRect().x + b.getBoundingClientRect().width / 2, y: b.getBoundingClientRect().y + 30 })));
    const days = [0, 0];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bars[0].x, y: bars[0].y }] });
    for (const b of bars) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b.x, y: b.y }] });
      // (a busy computer draws it later: asked until it is this very day)
      await page.waitForFunction((d) => document.querySelector('.place:not([data-off]) > .page:last-child [data-picked-day]')?.getAttribute('data-picked-day') === d, b.d, { timeout: 5000 });
      (await top('.picked .m').allTextContents()).map(n).forEach((f, i) => (days[i] += f));
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    check(days[0] === came && days[1] === whole, 'its days add up to it', `${days} / ${came} ${whole}`);
    await press('.sides [data-side="in"]');
    const who = await list('who');
    const waysIn = await list('how');
    check(sum(waysIn) === came, 'how it came adds up to what came in', `${sum(waysIn)} / ${came}`);
    if (await top('[data-parts="who"] .all').count()) await press('[data-parts="who"] .all');
    const all = await list('who');
    check(sum(all) === came && all.length >= who.length, 'who paid adds up to it', `${sum(all)} / ${came}`);
    await press('.sides [data-side="out"]');
    // A finger that came down on the days and went to scroll the page: the day stays the one it was.
    const dayWas = await top('.picked').getAttribute('data-picked-day');
    const mid = bars[4];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [mid] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: mid.x, y: mid.y - i * 30 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(200);
    check((await top('.picked').getAttribute('data-picked-day')) === dayWas && (await top('.scroll').first().evaluate((el) => el.scrollTop)) > 50, 'scrolled from the days: no day is chosen', `${await top('.picked').getAttribute('data-picked-day')} / ${dayWas}`);
    // The card on the first screen opens the month it says, whatever was left open among the invoices.
    await page.locator('[data-place="invoices"]').click();
    await page.waitForTimeout(100);
    const thisMonth = await top('[data-months]').textContent();
    await press('[data-month-before]');
    await page.locator('[data-place="home"]').click();
    await page.waitForTimeout(80);
    await press('[data-invoices-card]');
    check((await top('[data-months]').textContent()) === thisMonth, 'the invoices’ card opens its own month');
    // The field and the keyboard: the focus comes in the very tap.
    await page.evaluate(() => {
      window.__inTap = undefined;
      document.addEventListener('focusin', (e) => e.target.matches('input') && (window.__inTap = !!window.event && window.event.type !== undefined && window.__tap), true);
      document.addEventListener('click', () => { window.__tap = true; setTimeout(() => (window.__tap = false), 0); }, true);
    });
    await top('[data-search]').click();
    check((await page.evaluate(() => window.__inTap)) === true, 'the search takes the focus in the tap itself');
    await top('[data-cancel]').click();
    // The invoices: the list is the sum; unpaid — what is left; an invoice is its lines.
    await page.locator('[data-place="invoices"]').click();
    await page.waitForTimeout(100);
    const down = async () => {
      for (let i = 0; i < 12; i++) {
        await top('.scroll').first().evaluate((el) => el.scrollTo(0, 99_999));
        await page.waitForTimeout(60);
      }
    };
    const billed = async () => n(await top('.billed.top .l .m').textContent());
    const bills = async () => (await top('[data-bill]:not([data-off]) .m').allTextContents()).map(n);
    await down();
    check((await billed()) === issued && sum(await bills()) === issued, 'the invoices add up to the month’s sum, the one on the first screen', `${await billed()} ${sum(await bills())} / ${issued}`);
    check((await top('.billed.top .strokes i').count()) === (await bills()).length, 'a stroke an invoice');
    const made = async () => (await top('[data-made] .m').allTextContents()).map(n);
    check(sum(await made()) === issued, 'paid + left to pay (+ let go) is what was issued', `${await made()} / ${issued}`);
    await press('[data-side="due"]');
    await down();
    const left = n(await top('[data-made="due"] .m').textContent());
    const lefts = await page.evaluate(() => {
      const top = [...document.querySelectorAll('.place:not([data-off]) > .page')].at(-1);
      const n = (s) => Math.round(Number(s.replace(/[^\d.]/g, '')) * 100);
      return [...top.querySelectorAll('[data-bill]')].reduce((s, b) => { const p = b.querySelector('.pill').textContent; return s + (/left$/.test(p) ? n(p) : n(b.querySelector('.m').textContent)); }, 0);
    });
    check(left === lefts && left > 0, 'the unpaid ones add up to what is left', `${left} / ${lefts}`);
    await press('[data-side="all"]');
    await press('[data-side="paid"]');
    await press('[data-bill]', 0);
    const total = await big('.invoice .big .m');
    const lines = (await top('.lines .ln:not(.small) .m').allTextContents()).map(n);
    check(sum(lines) === total && lines.length > 0, 'an invoice is the sum of its lines', `${lines} / ${total}`);
    check(sum((await top('[data-payment] .m').allTextContents()).map(n)) === total, 'and of its payments');
    // Its own paper: drawn on the phone, shared as a file.
    await page.evaluate(() => {
      navigator.canShare = () => true;
      navigator.share = async (d) => { window.__shared = d.files.map((f) => [f.name, f.type, f.size]); };
    });
    await press('[data-open-pdf]');
    await page.locator('.viewer .shot img').first().waitFor({ timeout: 20_000 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/flow-pdf.png` });
    check((await top('.shot img').first().evaluate((i) => i.naturalWidth)) > 1000, 'the invoice’s PDF, to be read');
    await top('[data-share-paper]').click();
    await page.waitForFunction(() => window.__shared, null, { timeout: 8000 });
    const shared = await page.evaluate(() => window.__shared[0]);
    check(/^INV-.*\.pdf$/.test(shared[0]) && shared[1] === 'application/pdf' && shared[2] > 20_000, 'shared as a file', shared.join(' '));
    await top('[data-close]').click();
    await page.waitForTimeout(480);
    await top('.dock [data-share]').click();
    await page.waitForTimeout(200);
    check((await page.evaluate(() => window.__shared?.length)) === 1, 'and from the invoice itself');
    // A part of the month.
    await page.locator('[data-place="month"]').click();
    await page.waitForTimeout(100);
    await press('[data-parts="what"] .part', 0);
    check((await big()) === parts[0], 'a part opens to the same sum', `${await big()} / ${parts[0]}`);
    await press('[data-op]', 0);
    await press('[data-paper]', 0);
    await page.locator('.shot img').first().waitFor();
    // Closer by a double tap, moved, back; down — closed.
    const tap = async (x, y) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await tap(200, 400);
    await tap(200, 400);
    await page.waitForTimeout(400);
    check(await page.locator('.track[data-close]').count() === 1, 'a double tap: closer');
    await tap(200, 400);
    await tap(200, 400);
    await page.waitForTimeout(400);
    check((await page.locator('.track[data-close]').count()) === 0, 'and back');
    const was = await depth();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 300 }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 300 + i * 40 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
    check((await depth()) === was - 1, 'pulled down: closed');
    await p.ctx.close();
    // In a browser: its own «Back» goes a screen back.
    const b = await phone(browser, g, { ua: ANDROID, app: false, motion: 'no-preference' });
    await b.page.locator('[data-look]').click();
    await b.ready();
    await b.top('[data-cash]').click();
    await b.page.waitForTimeout(450);
    await b.top('.head[data-day]').first().click();
    await b.page.waitForTimeout(450);
    await b.page.goBack();
    await b.page.waitForTimeout(500);
    const deep = () => b.page.locator('.place:not([data-off]) > .page').count();
    check((await deep()) === 2, 'the browser’s «Back»: a screen back');
    await b.page.reload();
    await b.ready();
    await b.top('[data-cash]').click();
    await b.page.waitForTimeout(450);
    await b.page.goBack();
    await b.page.waitForTimeout(500);
    check((await deep()) === 1, 'after a reload too');
    // Another place, a screen in it, and back the way he came.
    await b.page.locator('[data-place="month"]').click();
    await b.page.waitForTimeout(80);
    await b.top('[data-parts="what"] .part').first().click();
    await b.page.waitForTimeout(450);
    await b.page.goBack();
    await b.page.waitForTimeout(500);
    check((await deep()) === 1 && (await b.page.locator('[data-place="month"][aria-current]').count()) === 1, 'back within a place');
    await b.page.goBack();
    await b.page.waitForTimeout(150);
    check((await b.page.locator('[data-place="home"][aria-current]').count()) === 1, 'and back to the place he came from');
    await b.ctx.close();
  });

  /* The money as it moves: a new operation, one put right, one taken back; the garage away; the link turned off (last — it is the same garage). */
  await Promise.all(jobs);
  if (wants('live')) {
    try {
      const p = await phone(browser, g);
      const { page, top } = p;
      await p.ready();
      const x = { id: 'x-live', date: today, categoryId: 'cat:parts', amountFils: 57_960, vatFils: 0, method: 'cash', vendor: 'Star AC Parts', supplierId: 's:3', createdAt: new Date().toISOString(), lines: [{ name: 'HEATER VALVE', qty: 1 }] };
      const move = { id: 'm-live', at: x.createdAt, direction: 'out', amountFils: 57_960, reason: 'expense', expenseId: x.id };
      const t = Date.now();
      g.put('expenses', x);
      g.put('cashMovements', move);
      await page.locator('[data-op="expense:x-live"]').first().waitFor({ timeout: 6000 });
      check(true, `a new expense is on his screen in ${((Date.now() - t) / 1000).toFixed(1)} s, by itself`);
      check((await top('[data-op="expense:x-live"] .dot').count()) === 1, 'marked as new');
      const n = (s) => Math.round(Number(s.replace(/[^\d.]/g, '')) * 100);
      check(n(await top('.cash .m').first().textContent()) === g.box - 57_960, 'the cash with it');
      await page.screenshot({ path: `${OUT}/live-new.png` });
      // Opened from its notification — cold.
      const q = await phone(browser, g, { url: g.link('&open=expense:x-live') });
      await q.page.locator('.hero .name').waitFor();
      check((await q.page.locator('.hero .name').textContent()) === 'Heater valve', 'a notification opens its operation');
      check(!q.page.url().includes('open='), 'and the address forgets it');
      g.del('expenses', x.id);
      g.del('cashMovements', move.id);
      await q.page.locator('.none').waitFor({ timeout: 6000 });
      check(/no longer/.test(await q.page.locator('.none').textContent()), 'taken back: it says so');
      await q.page.screenshot({ path: `${OUT}/live-gone.png` });
      await q.ctx.close();
      // The garage's server as it was before the invoices: the app without that place, and with it once the server has them.
      let old = true;
      const r = await phone(browser, g, {
        route: async (route) => {
          const res = await route.fetch().catch(() => undefined);
          if (!res) return;
          // (slow: the app has stood for a while when the invoices appear — a place more under his hands)
          if (!old) await new Promise((ok) => setTimeout(ok, 1500));
          const body = await res.json().catch(() => undefined);
          if (old && body?.head) delete body.head.inv;
          if (old && body) delete body.inv;
          await route.fulfill({ response: res, json: body }).catch(() => undefined);
        },
      });
      await r.ready();
      const places = () => r.page.locator('[data-place]').count();
      check((await places()) === 3 && (await r.top('.billed').count()) === 0, 'an older server: the app without the invoices');
      await r.page.screenshot({ path: `${OUT}/live-old-server.png` });
      old = false;
      await r.page.reload();
      await r.page.locator('[data-place="invoices"]').waitFor({ timeout: 8000 });
      await r.top('.billed').waitFor();
      check((await places()) === 4, 'the server brought up to date: the invoices are there by themselves');
      await r.ctx.close();
      // The garage's computer off.
      g.down(true);
      await page.waitForFunction(() => /garage, today/.test(document.querySelector('.cash .cap')?.textContent ?? ''), null, { timeout: 8000 });
      check(true, 'the garage away: the sum says of when it is');
      await page.screenshot({ path: `${OUT}/live-away.png` });
      await page.reload();
      await p.ready();
      check(true, 'opened with the garage away: the money is there');
      const c = await phone(browser, g);
      await c.page.locator('.none').waitFor({ timeout: 25_000 });
      await c.page.screenshot({ path: `${OUT}/live-never.png` });
      check(true, 'a new phone with the garage away: said, and it goes on trying');
      g.down(false);
      await c.ready();
      check(true, 'the garage back: it opens by itself');
      await c.ctx.close();
      await page.waitForFunction(() => document.querySelector('.cash .cap')?.textContent === 'Cash in the garage', null, { timeout: 15_000 });
      check(true, 'and the first phone is up to date again');
      await g.owner.manage({ do: 'off' });
      await page.locator('[data-paste]').waitFor({ timeout: 8000 });
      await page.screenshot({ path: `${OUT}/live-off.png` });
      check((await page.evaluate(async () => (await indexedDB.databases()).length && (await new Promise((ok) => { const r = indexedDB.open('mg-owner'); r.onsuccess = () => { const s = r.result.transaction('kept').objectStore('kept').count(); s.onsuccess = () => ok(s.result); }; })))) === 0, 'the link off: nothing of the garage stays on the phone');
      await p.ctx.close();
    } catch (e) {
      check(false, `live: ${e.message.split('\n').slice(0, 2).join(' ')} ${(e.stack.match(/owner\.cjs:\d+/g) ?? []).slice(0, 2).join(' ')}`);
    }
  }
  await browser.close();
  g.close();
  console.log(errors.length ? `\n${errors.length} FAILED:\n${errors.join('\n')}` : '\nall good');
  process.exit(errors.length ? 1 : 0);
};
if (require.main === module) void run();
module.exports = { garage, phone, launch, check, errors, ANDROID, IOS, OUT };
