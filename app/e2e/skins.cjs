const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * «Тема» — the whole app in another look (the owner's ten of twenty, 01/01/2027): chosen by its picture in «Оформление», on at once, there
 * after a reload before the first screen, off without a trace; its files not coming — the look stays and it is said; two quick taps —
 * the last one; another window of the same browser follows. Then every skin on the main screens of a phone (390 and 320) and the PC:
 * nothing wider than the screen, the bar and the main button in reach, nothing said in the console.
 *   node e2e/skins.cjs [base]        ONLY=switch|phone|small|desk — one of them
 * Shots — test-results/skins/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'skins');
fs.mkdirSync(OUT, { recursive: true });
const SKINS = ['swiss', 'glass', 'clay', 'hazard', 'rally', 'arabesque', 'pixel', 'dash', 'comic', 'order'];
const failed = [];
const check = (what, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${more}`}`);
  if (!ok) failed.push(what);
};

async function launch() {
  for (const how of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

async function open(browser, { w, h, desk }) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: desk ? 1 : 2, hasTouch: !desk, isMobile: !desk, locale: 'ru-RU' });
  await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await page.goto(BASE);
  await page.waitForFunction(() => document.querySelector('.tab-bar, .desk-side'), null, { timeout: 90000 });
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  await page.waitForTimeout(1200);
  return { ctx, page, errors };
}
const go = async (page, hash, ms = 900) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForTimeout(ms);
};
const worn = (page) => page.evaluate(() => document.documentElement.dataset.skin ?? 'base');
const until = async (page, skin) => {
  for (let i = 0; i < 60 && (await worn(page)) !== skin; i++) await page.waitForTimeout(100);
  return (await worn(page)) === skin;
};
/** How every element of the screen is drawn: the look before a skin and after it must be one and the same. */
const drawn = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.screen[data-role="top"] *, .tab-bar-wrap *')]
      .filter((e) => !e.closest('.zam-corner'))
      .map((e) => {
        const s = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        return [e.children.length ? '' : e.textContent, e.tagName, s.color, s.backgroundColor, s.backgroundImage.slice(0, 40), s.fontFamily, s.fontSize, s.fontWeight, s.borderRadius, s.boxShadow, Math.round(r.width), Math.round(r.height)].join('|');
      }),
  );

async function switching(browser) {
  const { ctx, page, errors } = await open(browser, { w: 390, h: 844 });
  await go(page, '#/', 1200);
  const before = await drawn(page);
  const look = async () => {
    await go(page, '#/settings', 1100);
    const cards = page.locator('.screen[data-role="top"] .skin-card');
    if (!(await cards.count()) || !(await cards.first().isVisible())) await page.locator('.screen[data-role="top"] [data-more-look]').click();
    await cards.first().waitFor();
    await page.waitForTimeout(500);
  };
  const card = (s) => page.locator(`.screen[data-role="top"] [data-skin-id="${s}"]`);
  await look();
  check('eleven looks to choose from, the app’s own one on', (await page.locator('.skin-card').count()) === 11 && (await card('base').getAttribute('aria-checked')) === 'true');
  check('every look has its picture', await page.evaluate(async () => { const all = [...document.querySelectorAll('.skin-pic img')]; await Promise.all(all.map((i) => ((i.loading = 'eager'), i.decode()))); return all.every((i) => i.naturalWidth > 100); }));
  check('the app’s own look keeps «Светлая · Тёмная · Авто»', await page.getByText('Тёмная', { exact: true }).first().isVisible());
  await page.screenshot({ path: `${OUT}/picker.png` });

  await card('dash').scrollIntoViewIfNeeded();
  await card('dash').click();
  check('a tap puts the skin on', await until(page, 'dash'));
  await page.waitForTimeout(400);
  check('a skin has one ground: no «Светлая · Тёмная»', (await page.getByText('Тёмная', { exact: true }).count()) === 0);
  check('a dark skin is a dark app', (await page.evaluate(() => document.documentElement.getAttribute('data-mantine-color-scheme'))) === 'dark');
  check('the status bar takes the skin’s colour', (await page.evaluate(() => document.querySelector('meta[name="theme-color"]').content)) === '#17110d');
  await page.screenshot({ path: `${OUT}/picker-dash.png` });

  await page.reload();
  await page.waitForFunction(() => document.querySelector('.tab-bar'), null, { timeout: 60000 });
  check('after a start the first screen is dressed already', (await worn(page)) === 'dash');

  await look();
  await Promise.all([page.evaluate(() => { document.querySelector('[data-skin-id="order"]').click(); document.querySelector('[data-skin-id="clay"]').click(); })]);
  await page.waitForTimeout(1500);
  check('two quick taps — the last one is on', (await worn(page)) === 'clay', await worn(page));

  await page.route('**/skins/pixel.css*', (r) => r.abort());
  const said = errors.length;
  await card('pixel').click();
  await page.getByText('Тема не загрузилась').first().waitFor({ timeout: 8000 }).catch(() => 0);
  check('files that do not come: it is said, the look stays', (await worn(page)) === 'clay' && (await page.getByText('Тема не загрузилась').count()) > 0);
  errors.splice(said);
  await page.unroute('**/skins/pixel.css*');
  await card('pixel').click();
  check('asked again with the connection back: it is on', await until(page, 'pixel'));
  check('…and dressed: its own ground', (await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--s-canvas').trim())) !== '');
  await card('clay').click();
  await until(page, 'clay');

  // The kit alone does not come, then comes: it still stands before the skin (of two equal rules the later one wins).
  await page.evaluate(async () => (await import('/src/ui/skin.ts')).wearSkin('base'));
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.tab-bar'), null, { timeout: 60000 });
  await look();
  await page.route('**/skins/kit.css*', (r) => r.abort());
  const told = errors.length;
  await card('swiss').click();
  await page.getByText('Тема не загрузилась').first().waitFor({ timeout: 8000 }).catch(() => 0);
  errors.splice(told);
  await page.unroute('**/skins/kit.css*');
  await card('swiss').click();
  check('the kit asked for again: on', await until(page, 'swiss'));
  check('…and the skin’s own values win over the kit’s', await page.evaluate(() => { const l = [...document.querySelectorAll('link[data-skin-sheet]')].map((x) => x.dataset.skinSheet); return l[0] === 'kit' && l.length > 1; }));

  // Changed their mind while the files are on their way: a tap on the look that is on takes the other one back.
  let free;
  const held = new Promise((r) => (free = r));
  await page.route('**/skins/comic.css*', async (r) => { await held; await r.continue().catch(() => 0); });
  // (a tap of its own: two quick ones on one spot are a double tap, and the app drops the second — ui/tapGuard.ts)
  await page.waitForTimeout(1200);
  await card('comic').click();
  await page.locator('[data-skin-id="comic"][aria-busy="true"]').waitFor({ timeout: 6000 }).catch(() => 0);
  check('one on its way says so', (await card('comic').getAttribute('aria-busy')) === 'true' && (await worn(page)) === 'swiss', `${await card('comic').getAttribute('aria-busy')} ${await worn(page)}`);
  await card('swiss').click();
  free();
  await page.waitForTimeout(1500);
  check('taken back by a tap on the one that is on', (await worn(page)) === 'swiss' && (await page.evaluate(() => localStorage.getItem('mygarage.skin'))) === 'swiss');
  await page.unroute('**/skins/comic.css*');

  // A file that never answers does not keep the app closed.
  await page.route('**/skins/swiss.css*', (r) => (r.request().resourceType() === 'stylesheet' ? undefined : r.continue()));
  const t0 = Date.now();
  await page.reload({ waitUntil: 'commit' });
  const shown = await page.waitForFunction(() => document.querySelector('.tab-bar')?.getBoundingClientRect().height > 0, null, { timeout: 30000 }).then(() => true, () => false);
  check('a file that hangs: the app opens all the same', shown, `${Date.now() - t0} ms`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.evaluate(() => localStorage.setItem('mygarage.skin', 'clay'));
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.tab-bar'), null, { timeout: 60000 });

  const twin = await ctx.newPage();
  await twin.goto(BASE);
  await twin.waitForFunction(() => document.querySelector('.tab-bar'), null, { timeout: 60000 });
  check('another window opens in the same skin', (await worn(twin)) === 'clay');
  await twin.evaluate(async () => (await import('/src/ui/skin.ts')).wearSkin('base'));
  check('…and the first one follows its change', await until(page, 'base'));
  await twin.close();

  await go(page, '#/', 1500);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.tab-bar'), null, { timeout: 60000 });
  await go(page, '#/', 1500);
  const after = await drawn(page);
  // (a time that has run on meanwhile — «24 ч» → «1 д» — is another word, and its tag is as wide as the word)
  const noWidth = (x) => x.replace(/^[^|]*\|/, '').replace(/\|\d+\|(\d+)$/, '|$1');
  const diff = before.map((x, i) => [x, after[i]]).filter(([a, b]) => noWidth(a) !== noWidth(b));
  const off = diff.length;
  check('back in its own look the board is drawn as it was', before.length === after.length && off === 0, `${before.length}/${after.length}, other: ${off} ${diff.slice(0, 2).map((d) => d.join(' → ')).join(' ; ')}`);
  check('nothing said in the console', !errors.length, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

/** What a skin may not break, on one screen. */
const sound = (page, desk, bar) =>
  page.evaluate(({ desk, bar }) => {
    const bad = [];
    const top = document.querySelector(desk ? '.desk-main, .page-shell' : '.screen[data-role="top"]');
    const scroll = desk ? document.scrollingElement : top?.querySelector('.screen-scroll');
    if (scroll && scroll.scrollWidth > scroll.clientWidth + 1) bad.push(`wider than the screen by ${scroll.scrollWidth - scroll.clientWidth}`);
    const reach = (e, name, min) => {
      const r = e.getBoundingClientRect();
      if (r.height < min || r.width < min) bad.push(`${name} ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1) bad.push(`${name} off the screen`);
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!at || !(e.contains(at) || at.contains(e))) bad.push(`${name} is under ${at?.className}`);
    };
    // (a job has its own bar at the foot: the app's one has gone down there, in every look)
    if (bar && !document.querySelector('.tab-bar button')) bad.push('no bar');
    if (bar) for (const b of document.querySelectorAll('.tab-bar button, .tab-plus')) if (b.getBoundingClientRect().height) reach(b, `bar «${b.textContent.trim() || '＋'}»`, 44);
    for (const b of top?.querySelectorAll('.nav-bar button') ?? []) if (b.getBoundingClientRect().height && !b.closest('.zam-corner')) reach(b, `head «${(b.ariaLabel || b.textContent).trim().slice(0, 16)}»`, 36);
    return bad;
  }, { desk: !!desk, bar: !!bar });

async function everySkin(browser, name, size, list) {
  const { ctx, page, errors } = await open(browser, size);
  const job = await page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); const o = (await db.orders.toArray()).filter((x) => !['closed', 'delivered', 'cancelled'].includes(x.stage)); const n = new Map(); for (const i of await db.items.toArray()) n.set(i.orderId, (n.get(i.orderId) ?? 0) + 1); return o.sort((a, b) => (n.get(b.id) ?? 0) - (n.get(a.id) ?? 0))[0].id; });
  const screens = [['board', '#/'], ['job', `#/orders/${job}`], ['money', '#/money'], ['debts', '#/money?tab=debts'], ['settings', '#/settings'], ['customers', '#/customers']];
  for (const s of list) {
    await page.evaluate(async (s) => (await import('/src/ui/skin.ts')).wearSkin(s), s);
    for (const [n, hash] of screens) {
      await go(page, hash, 650);
      // measured when the screen has come to rest: on a busy computer the slide takes longer than the pause
      if (!size.desk) await page.waitForFunction(() => { const t = document.querySelector('.screen[data-role="top"]'); return t && Math.abs(t.getBoundingClientRect().left) < 1 && !t.getAnimations({ subtree: false }).length; }, null, { timeout: 8000 }).catch(() => 0);
      let bad = await sound(page, size.desk, !size.desk && n !== 'job');
      if (bad.length) { await page.waitForTimeout(1200); bad = await sound(page, size.desk, !size.desk && n !== 'job'); }
      check(`${name} · ${s} · ${n}`, !bad.length, bad.join('; '));
      await page.screenshot({ path: `${OUT}/${name}-${s}-${n}.png`, scale: 'css' });
    }
  }
  check(`${name}: nothing said in the console`, !errors.length, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  const only = process.env.ONLY;
  const list = (process.env.SKINS || SKINS.join(',')).split(',');
  const b = await launch();
  const all = { switch: () => switching(b), phone: () => everySkin(b, 'phone', { w: 390, h: 844 }, list), small: () => everySkin(b, 'small', { w: 320, h: 640 }, list), desk: () => everySkin(b, 'desk', { w: 1440, h: 900, desk: true }, list) };
  for (const [k, run] of Object.entries(all)) if (!only || only.split(',').includes(k)) await run();
  await b.close();
  console.log(failed.length ? `\n${failed.length} failed` : '\nall passed');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
