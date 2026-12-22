/*
 * The owner's money app (v1.109) as a phone holds it: the real server code (store, API, feed, notifications) over an invented garage
 * (ownerdata.cjs) in a folder of its own, and the built app (`node scripts/site.cjs --owner`) — nothing of the garage's is touched.
 *
 *   node e2e/owner.cjs [part…]   — parts: look · wide · begin · flow · live (all, side by side, when none is named)
 *   ENGINE=webkit                — Safari's engine for the looks
 * Shots — test-results/owner/.
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { launch } = require('./walook.cjs');
const { records } = require('./ownerdata.cjs');

const SITE = path.join(__dirname, '..', 'dist-site');
const OUT = path.join(__dirname, '..', 'test-results', 'owner');
const PARTS = process.argv.slice(2);
const wants = (p) => !PARTS.length || PARTS.includes(p);
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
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
  const { tables, photos, signs, box } = records(today);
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
    const f = path.join(SITE, p.endsWith('/') ? `${p}index.html` : p);
    if (!f.startsWith(SITE) || !fs.existsSync(f)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${site.address().port}`;
  owner.start();
  const { key } = owner.manage({ do: 'make' }).link;
  return {
    base,
    key,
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
async function phone(browser, g, { w = 390, h = 844, scheme = 'light', lang = 'en', ua = IOS(26), app = true, asked = true, px, motion = 'reduce', url } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: browser.browserType().name() === 'chromium', userAgent: ua, colorScheme: scheme, reducedMotion: motion, timezoneId: 'Asia/Dubai', serviceWorkers: 'block' });
  await ctx.addInitScript(
    ({ app, asked, lang, px }) => {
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
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|status of 4|access control|Preflight/i.test(m.text()) && check(false, `console: ${m.text().slice(0, 200)}`));
  await page.goto(url ?? g.link());
  const top = (sel) => page.locator('.place:not([data-off]) > .page >> nth=-1').locator(sel);
  return { ctx, page, top, ready: () => page.locator('.home .swap').first().waitFor({ state: 'attached' }) };
}
const go = async (p, sel, i = 0) => {
  await p.top(sel).nth(i).click();
  await p.page.waitForTimeout(80);
};
const back = async (p) => {
  await p.top('header .ic').first().click();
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
      if (s.visibility === 'hidden' || !el.getClientRects().length || el.closest('.chips, .track, .swap')) continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > right + 1 || r.left < left - 1)) bad.push(`${el.className || el.tagName} ${Math.round(r.right)} > ${right}`);
      // (a title in one line may end with «…»; a figure never)
      if (el.classList.contains('m') && el.parentElement && s.display !== 'inline' && el.scrollWidth > el.clientWidth + 1) bad.push(`cut: ${el.textContent}`);
    }
    // A figure over the words beside it; not at the right edge, where all of them stand.
    const edge = {};
    for (const l of top.querySelectorAll('.line, .op, .fact')) {
      const a = l.querySelector('.k, .l')?.getBoundingClientRect();
      const b = l.querySelector('.v, .r')?.getBoundingClientRect();
      if (a && b && b.width && a.right > b.left + 1) bad.push(`over: ${l.textContent.slice(0, 60)}`);
      const m = !l.matches('.fact') && l.querySelector('.v .m, .r .m')?.getBoundingClientRect();
      if (m?.width) edge[Math.round(m.right)] = l.textContent.slice(0, 40);
    }
    if (Object.keys(edge).length > 1) bad.push(`figures at different edges: ${JSON.stringify(edge)}`);
    // The plate is said whole.
    for (const x of top.querySelectorAll('.op .p')) if (x.getBoundingClientRect().right > x.closest('.u').getBoundingClientRect().right + 1) bad.push(`plate cut: ${x.textContent}`);
    return bad.slice(0, 5);
  });

/** Every screen, one after another; `see` is given its name. */
async function walk(p, see) {
  const { page, top } = p;
  const place = async (id) => {
    await page.locator(`[data-place="${id}"]`).click();
    await page.waitForTimeout(80);
  };
  const end = (y = 99_999) => top('.scroll').first().evaluate((el, y) => el.scrollTo(0, y), y);
  await p.ready();
  await see('01-money');
  await end(900);
  await page.waitForTimeout(250);
  await see('02-money-scrolled');
  await end(0);
  await go(p, '.hero');
  await see('03-cash');
  await back(p);
  await go(p, '.day', 1);
  await see('04-day');
  await end();
  await see('05-day-end');
  await back(p);
  await go(p, '.home + .scroll > .group .line', 0);
  await see('06-debts');
  await go(p, '.line', 0);
  await see('07-owes');
  await back(p);
  await go(p, '.line:has-text("Desert Line")');
  await see('08-owes-company');
  await back(p);
  await go(p, '.line:has-text("Al Noor")');
  await see('09-owed');
  await go(p, '.line', 0);
  await see('10-credit');
  await page.locator('[data-place="money"]').click();
  await page.waitForTimeout(80);
  check((await page.locator('.place:not([data-off]) > .page').count()) === 1, 'its place tapped again: the first screen');
  await go(p, '[data-settings]');
  await see('11-settings');
  await place('month');
  await see('12-month-out');
  await end();
  await see('13-month-out-end');
  await end(0);
  await top('[data-seg="in"]').click();
  await see('14-month-in');
  await top('[data-seg="days"]').click();
  await see('15-month-days');
  await end();
  await see('16-month-days-end');
  await top('[data-seg="you"]').click();
  await see('17-month-you');
  await top('[data-months]').click();
  await page.waitForTimeout(100);
  await see('18-month-choice');
  await page.locator('.sheet .items .line').last().click();
  await page.waitForTimeout(80);
  await top('[data-seg="days"]').click();
  await see('19-all-months');
  await top('[data-seg="out"]').click();
  await go(p, '.share .line', 0);
  await see('20-sum');
  check((await top('[data-op]').count()) > 3, 'a sum opens the operations it is made of');
  if (await top('[data-seg="name"]').count()) {
    await top('[data-seg="name"]').click();
    await see('21-sum-by-name');
    await top('[data-seg="day"]').click();
  } else check(false, 'by name: is there');
  await go(p, '[data-op]', 0);
  await page.locator('.paper img').first().waitFor();
  await see('22-expense');
  await go(p, '.paper');
  await page.locator('.shot img').first().waitFor();
  await page.waitForTimeout(150);
  await see('23-photo');
  await back(p);
  await place('find');
  await page.waitForTimeout(200);
  await see('24-search');
  await top('input').fill('alimov');
  await page.waitForTimeout(250);
  await see('25-search-name');
  await go(p, '[data-op]', 0);
  await page.locator('.sign img').first().waitFor();
  await see('26-salary');
  await back(p);
  await top('input').fill('zzz');
  await page.waitForTimeout(200);
  await see('27-search-none');
  await top('.none .quiet').click();
  await top('[data-chip="way"]').click();
  await page.waitForTimeout(100);
  await see('28-search-choice');
  await page.locator('.sheet .items .line').nth(1).click();
  await page.waitForTimeout(150);
  await see('29-search-cash');
}

(async () => {
  if (!fs.existsSync(path.join(SITE, 'owner', 'sw.js'))) throw new Error('build it first: node scripts/site.cjs --owner');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const g = await garage(browser);
  const jobs = [];
  const part = (name, f) => {
    if (!wants(name.split(' ')[0])) return;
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
        if (/^(01|03|04|07|08|11|12|15|17|22|24|25|26|29)/.test(s)) await p.page.screenshot({ path: `${OUT}/w${name}-${s}.png` });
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
    check((await p.page.locator('[data-place="money"][aria-current]').count()) === 1, 'and once more — the first screen');
    await p.ctx.close();
  });

  /* The figures, the way about. */
  part('flow', async () => {
    const p = await phone(browser, g, { motion: 'no-preference' });
    const { page, top } = p;
    await p.ready();
    const n = (s) => Math.round(Number(s.replace(/[^\d.]/g, '')) * 100);
    const big = async () => n(await top('.hero .m').first().textContent());
    check((await big()) === g.box, 'the cash is the garage’s own', `${await big()} / ${g.box}`);
    const press = async (sel, i = 0) => {
      await top(sel).nth(i).click();
      await page.waitForTimeout(480);
    };
    await press('.hero');
    const rows = (await top('.group.sum').first().locator('.line .m').allTextContents()).map((s) => (s.startsWith('−') ? -n(s) : n(s)));
    check(rows.slice(0, -1).reduce((a, b) => a + b, 0) === rows.at(-1) && rows.at(-1) === g.box, 'counted + came − went = now', rows.join(' '));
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
    await press('.day', 1);
    await press('[data-op]', 0);
    await page.evaluate(() => {
      const back = () => [...document.querySelectorAll('.place:not([data-off]) > .page')].at(-1).querySelector('[data-back], header .ic').click();
      back();
      setTimeout(back, 80);
    });
    await page.waitForTimeout(600);
    check((await depth()) === 1 && (await page.locator('.place:not([data-off]) > .page[aria-hidden]').count()) === 0, 'back twice in a row: nothing is left over the first screen');
    // A day: its own sum, and its two figures are those beside its name in the history.
    const signed = (l) => l.map((s) => (s.startsWith('−') ? -n(s) : n(s)));
    const adds = (l) => l.length > 1 && l.slice(0, -1).reduce((a, b) => a + b, 0) === l.at(-1);
    const beside = (await top('.day').nth(1).locator('em span').allTextContents()).map(n);
    await press('.day', 1);
    const sums = (await top('.group').first().locator('.line .m').allTextContents()).map(n);
    check(beside.length > 0 && beside.every((x) => sums.includes(x)), 'a day opens to the figures beside its name', `${beside} / ${sums}`);
    const col = signed(await top('.group.sum .line .m').allTextContents());
    check(adds(col), 'the day’s cash: morning + came − went = evening', col.join(' '));
    // (not where the last finger was, to the pixel: Chromium remembers what was there — a screen gone since)
    await swipe(6, 300, 300);
    await page.locator('[data-place="month"]').click();
    await page.waitForTimeout(100);
    const whole = await big();
    const parts = (await top('.share').first().locator('.line:not(.whole) .m').allTextContents()).map(n);
    const ways = (await top('.share').nth(1).locator('.line:not(.whole) .m').allTextContents()).map(n);
    check(ways.reduce((a, b) => a + b, 0) === whole, 'how it was paid adds up to it too', `${ways.reduce((a, b) => a + b, 0)} / ${whole}`);
    await press('[data-seg="days"]');
    const days = (await top('.tr:not(.th) > :nth-child(3)').allTextContents()).filter(Boolean).map(n);
    check(days.reduce((a, b) => a + b, 0) === whole, 'its days add up to it', `${days.reduce((a, b) => a + b, 0)} / ${whole}`);
    const mon = signed(await top('.group.sum .line .m').allTextContents());
    check(adds(mon) && mon.at(-1) === g.box, 'the month’s cash: from the first day to now', mon.join(' '));
    await press('[data-seg="out"]');
    check(parts.reduce((a, b) => a + b, 0) === whole, 'what it was for adds up to what went out', `${parts.reduce((a, b) => a + b, 0)} / ${whole}`);
    await press('.share .line', 0);
    check((await big()) === parts[0], 'a part opens to the same sum');
    await press('[data-op]', 0);
    await press('.paper', 0);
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
    await b.top('.hero').click();
    await b.page.waitForTimeout(450);
    await b.top('.day').first().click();
    await b.page.waitForTimeout(450);
    await b.page.goBack();
    await b.page.waitForTimeout(500);
    const deep = () => b.page.locator('.place:not([data-off]) > .page').count();
    check((await deep()) === 2, 'the browser’s «Back»: a screen back');
    await b.page.reload();
    await b.ready();
    await b.top('.hero').click();
    await b.page.waitForTimeout(450);
    await b.page.goBack();
    await b.page.waitForTimeout(500);
    check((await deep()) === 1, 'after a reload too');
    // Another place, a screen in it, and back the way he came.
    await b.page.locator('[data-place="month"]').click();
    await b.page.waitForTimeout(80);
    await b.top('.share .line').first().click();
    await b.page.waitForTimeout(450);
    await b.page.goBack();
    await b.page.waitForTimeout(500);
    check((await deep()) === 1 && (await b.page.locator('[data-place="month"][aria-current]').count()) === 1, 'back within a place');
    await b.page.goBack();
    await b.page.waitForTimeout(150);
    check((await b.page.locator('[data-place="money"][aria-current]').count()) === 1, 'and back to the place he came from');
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
      check(n(await top('.hero .m').first().textContent()) === g.box - 57_960, 'the cash with it');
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
      // The garage's computer off.
      g.down(true);
      await page.waitForFunction(() => /garage, today/.test(document.querySelector('.hero .cap')?.textContent ?? ''), null, { timeout: 8000 });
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
      await page.waitForFunction(() => /now$/.test(document.querySelector('.hero .cap')?.textContent ?? ''), null, { timeout: 15_000 });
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
})();
