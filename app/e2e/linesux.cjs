const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * The lines of a job, as the manager works them (the line-items rework, 18/12): snapshots and measurements of the same moves on a
 * phone (390×844, touch) and a PC (1440×900) — run on the old build and the new one, the same made-up job each time.
 *  - «Добавить позицию»: idle, typing, a long name with its count («FRONT SHOCK ABSORBER LEFT & RIGHT × 2»), after Enter — where the
 *    field stands each time (it must not move), and whether anything asked for the microphone;
 *  - the job's lines: each row's height, what is said under the names;
 *  - a part's card: what has the focus as it opens, its money block before and after a cost is typed (its columns and height);
 *  - «+ Цена»: the same;
 *  - the service the part brought (an alignment), the labour charge, the offers.
 * Every name made up; the demo's history only.
 *   BASE_URL=http://localhost:5173/ OUT=test-results/linesux/after node e2e/linesux.cjs [phone|pc]
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.resolve(process.env.OUT || path.join(__dirname, '..', 'test-results', 'linesux'));
const ONLY = process.argv[2];
// W=375 H=667 — another phone; SCHEME=dark; LANG_UI=en (set after the demo is loaded)
const W = Number(process.env.W || 390);
const H = Number(process.env.H || 844);
const SCHEME = process.env.SCHEME === 'dark' ? 'dark' : 'light';
const LANG = process.env.LANG_UI === 'en' ? 'en' : 'ru';
fs.mkdirSync(OUT, { recursive: true });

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

const report = [];
const note = (k, v) => {
  report.push([k, v]);
  console.log(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
};

async function run(browser, device) {
  const phone = device === 'phone';
  const ctx = await browser.newContext(
    phone
      ? { viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, colorScheme: SCHEME }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU', colorScheme: SCHEME },
  );
  await ctx.addInitScript((scheme) => {
    localStorage.setItem('mygarage.scheme', scheme);
    // How often the microphone was asked for (it must not be, until its button).
    window.__mic = 0;
    const md = navigator.mediaDevices;
    if (md && md.getUserMedia) {
      const real = md.getUserMedia.bind(md);
      md.getUserMedia = (c) => {
        window.__mic += 1;
        return real(c);
      };
    }
  }, SCHEME);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket|ERR_/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const shot = (name) => page.screenshot({ path: `${OUT}/${device}-${name}.png` });
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}, .desk-shell ${sel}`).first();
  const settle = (ms) => page.waitForTimeout(ms);
  const tap = async (loc) => (phone ? loc.tap() : loc.click());

  await page.goto(BASE + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await settle(300);
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  const jobId = await page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'Q', number: String(40000 + Math.floor(Math.random() * 50000)) }, make: 'Toyota', model: 'Camry', name: 'Lines Test', phone: '', docLanguage: 'en', complaint: 'Knock in front suspension', arrivedNow: true });
    return o.id;
  });
  if (LANG === 'en') await page.evaluate(() => localStorage.setItem('mygarage.lang', 'en'));
  await page.goto(BASE + `#/orders/${jobId}`);
  if (LANG === 'en') await page.reload();
  await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').waitFor({ timeout: 60000 });
  await settle(2500);

  // ---- «Добавить позицию»
  await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]'));
  const qa = page.locator('.mantine-Modal-content').last();
  await qa.waitFor({ timeout: 10000 });
  await settle(900);
  const field = () => page.evaluate(() => {
    const i = document.activeElement;
    const f = document.querySelector('.mantine-Modal-content input[type="text"], .mantine-Modal-content input:not([type])');
    const r = f?.getBoundingClientRect();
    const c = document.querySelector('.mantine-Modal-content')?.getBoundingClientRect();
    return { fieldTop: r ? Math.round(r.top) : null, fieldBottom: r ? Math.round(r.bottom) : null, sheetTop: c ? Math.round(c.top) : null, sheetH: c ? Math.round(c.height) : null, focus: i ? `${i.tagName.toLowerCase()}${i.getAttribute('aria-label') ? ' [' + i.getAttribute('aria-label') + ']' : ''}` : '' };
  });
  note(`${device} qa idle`, await field());
  await shot('01-add-idle');
  await page.keyboard.type('F', { delay: 30 });
  await settle(400);
  note(`${device} qa typed 1`, await field());
  await shot('02-add-typed1');
  await page.keyboard.type('RONT SHOCK ABSORBER LEFT & RIGHT × 2', { delay: 20 });
  await settle(500);
  note(`${device} qa typed long`, await field());
  await shot('03-add-long');
  await page.keyboard.press('Enter');
  await settle(1800);
  note(`${device} qa after enter`, await field());
  await shot('04-add-after');
  await page.keyboard.type('BRAKE', { delay: 30 });
  await settle(600);
  note(`${device} qa brake`, await field());
  await shot('05-add-brake');
  await page.keyboard.press('Enter');
  await settle(1500);
  for (const name of ['SPARK PLUG x4', 'ENGINE OIL 5W-30', 'OIL FILTER']) {
    await page.keyboard.type(name, { delay: 10 });
    await settle(300);
    await page.keyboard.press('Enter');
    await settle(1200);
  }
  note(`${device} qa after five`, await field());
  await shot('06-add-five');
  note(`${device} mic asked (open + adding)`, await page.evaluate(() => window.__mic));
  await page.keyboard.press('Escape');
  await settle(1500);

  // ---- the job's lines
  await shot('07-lines');
  await page.evaluate(() => document.querySelectorAll('.screen-scroll').forEach((e) => e.scrollTo(0, e.scrollHeight)));
  if (!phone) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await settle(500);
  await shot('07b-lines-bottom');
  await page.evaluate(() => document.querySelectorAll('.screen-scroll').forEach((e) => e.scrollTo(0, 0)));
  if (!phone) await page.evaluate(() => window.scrollTo(0, 0));
  await settle(400);
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('.job-lines > .list-row')].map((r) => {
      const b = r.getBoundingClientRect();
      const title = r.querySelector('[data-line]')?.textContent?.trim() ?? r.textContent.trim().slice(0, 40);
      const sub = r.querySelector('.subtitle, .line-meta, .labour-detail')?.closest('.body, .list-row')?.innerText?.split('\n').slice(1).join(' | ') ?? '';
      return { title, h: Math.round(b.height), sub: sub.slice(0, 120) };
    }),
  );
  note(`${device} rows`, rows);

  // ---- a part's card
  const row = (name) => page.locator('.job-lines > .list-row').filter({ hasText: name }).first();
  await tap(row('SHOCK ABSORBER').locator('[data-line]'));
  const card = page.locator('.mantine-Modal-content').last();
  await card.waitFor({ timeout: 10000 });
  await settle(900);
  const money = () => page.evaluate(() => {
    const c = document.querySelector('.mantine-Modal-content');
    const s = c?.querySelector('.line-sum');
    const cells = s ? [...s.children].map((x) => Math.round(x.getBoundingClientRect().width)) : [];
    const a = document.activeElement;
    const fields = c ? [...c.querySelectorAll('input[inputmode="decimal"]')].map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; }) : [];
    return { fields, focus: a ? `${a.tagName.toLowerCase()}${a.getAttribute('aria-label') ? ' [' + a.getAttribute('aria-label') + ']' : ''}${a.hasAttribute('data-line-delete') ? ' DELETE' : ''}` : '', cardH: c ? Math.round(c.getBoundingClientRect().height) : 0, cardTop: c ? Math.round(c.getBoundingClientRect().top) : 0, cells, controls: c ? c.querySelectorAll('button, input, [role="switch"]').length : 0 };
  });
  note(`${device} part card open`, await money());
  await shot('08-part');
  const cost = card.locator('input[aria-label*="акупк"], input[aria-label^="Cost"]').first();
  if (await cost.count()) {
    await tap(cost);
    await page.keyboard.type('100', { delay: 40 });
    await settle(700);
    note(`${device} part card cost 100`, await money());
    await shot('09-part-cost');
    // typed: Escape asks first (the rework) — asked, then kept: saved
    await page.keyboard.press('Escape');
    await settle(500);
    note(`${device} part card Escape with a cost typed`, await page.evaluate(() => [...document.querySelectorAll('.mantine-Modal-content')].map((c) => c.querySelector('.mantine-Modal-title')?.textContent ?? '').join(' | ')));
    await shot('09b-part-ask');
    await page.keyboard.press('Escape');
    await settle(500);
    await tap(card.getByRole('button', { name: /^(Сохранить|Save)$/ }).last());
    await settle(900);
  } else await page.keyboard.press('Escape');
  await settle(900);
  if (await page.locator('.mantine-Modal-content').count()) {
    await page.keyboard.press('Escape');
    await settle(700);
  }

  // ---- «+ Цена»
  const add = row('SPARK PLUG').locator('.price-add, [data-price-add]').first();
  if (await add.count()) {
    await tap(add);
    await settle(900);
    note(`${device} price sheet open`, await money());
    await shot('10-price');
    await page.keyboard.type('100', { delay: 40 });
    await settle(700);
    note(`${device} price sheet cost 100`, await money());
    await shot('11-price-cost');
    // typed: the sheet keeps it (Escape asks) — saved instead
    const save = page.locator('[data-price-save]');
    if (await save.count()) await tap(save.first());
    else await page.keyboard.press('Escape');
    await settle(900);
  }

  // ---- the alignment the shock absorber brought, the labour charge
  for (const [name, file] of [['ALIGNMENT', '12-service'], ['LABOR', '13-labour']]) {
    const r = row(name);
    if (!(await r.count())) continue;
    await tap(r.locator('[data-line]'));
    await settle(1000);
    note(`${device} ${name} card`, await money());
    await shot(file);
    await page.keyboard.press('Escape');
    await settle(800);
  }

  // ---- the offers of a part
  await tap(row('SHOCK ABSORBER').locator('[data-line]'));
  await settle(1000);
  // (v1.160: in the card's «⋯»)
  if (await page.locator('.line-sheet [data-line-more]').count()) {
    await tap(page.locator('.line-sheet [data-line-more]').first());
    await settle(400);
    await tap(page.locator('[data-line-offers-open], [data-line-unlock]').first());
    await settle(900);
    await shot('14-offers');
    await page.keyboard.press('Escape');
    await settle(700);
  }
  const find = page.locator('.line-sheet [data-shop-find]').first();
  if (await find.count()) {
    await tap(find);
    await settle(900);
    await shot('15-supplier-find');
    await page.keyboard.press('Escape');
    await settle(700);
  }
  note(`${device} errors`, errors.slice(0, 8));
  await ctx.close();
}

(async () => {
  const browser = await launch();
  try {
    for (const d of ['phone', 'pc']) if (!ONLY || ONLY === d) await run(browser, d);
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  }
})();
