/* eslint-disable */
/**
 * What «Диагностика iPhone» finds by itself in the look of the screens (v1.42, look.ts) — shown on the screens: a
 * recording is started on demo data, the main screens and sheets are opened one by one (phone 390×844, then a PC
 * 1440×900), and every `ui.issue` found on a screen is drawn on its screenshot (a box and its kind) in
 * test-results/diaglook/. To see what it calls wrong and to tune it (no false findings — each one is a real thing to fix).
 *
 *   npm run dev -- --port 5173
 *   node e2e/diaglook.cjs [http://localhost:5173/]
 *
 * Only on the dev server: the findings are read from the recorder's own module (`/src/devtools/diag/core.ts`).
 * Nothing leaves the page; the demo data is the app's own.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { pickList } = require('./boardlists.cjs');

const BASE = (process.argv[2] || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'diaglook');
fs.mkdirSync(OUT, { recursive: true });

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel && channel !== 'chromium' ? { channel } : {});
    } catch {
      // the next one
    }
  }
  throw new Error('no browser');
}

/** The findings since the last call, read from the recorder (only what is still in memory — the last ~6 s). */
const issues = (page) =>
  page.evaluate(async () => {
    const m = await import('/src/devtools/diag/core.ts');
    const list = (m.s?.events ?? []).filter((e) => e.e === 'ui.issue' && !(window.__lookSeen ?? (window.__lookSeen = new Set())).has(e));
    for (const e of list) window.__lookSeen.add(e);
    return list.map((e) => ({ kind: e.kind, box: e.box, cls: e.cls, ctl: e.ctl, key: e.key, n: e.n, size: e.size, weight: e.weight, ell: e.ell, w: e.w, h: e.h, sheet: e.sheet }));
  });

/** Boxes over the page for the screenshot, then gone. */
async function drawn(page, list, file) {
  await page.evaluate((list) => {
    const color = { smallTarget: '#ff9500', clipped: '#ff3b30', clippedLines: '#ff3b30', offscreen: '#af52de', overflowX: '#af52de', covered: '#ff2d55', overlap: '#ff2d55', spill: '#5856d6', tinyText: '#007aff', offScale: '#34c759', offWeight: '#34c759', brokenImage: '#8e8e93', blank: '#000', underKeyboard: '#ff3b30' };
    for (const [i, x] of list.entries()) {
      if (!Array.isArray(x.box)) continue;
      const [l, t, w, h] = x.box;
      const d = document.createElement('div');
      d.setAttribute('data-look-box', '');
      d.style.cssText = `position:fixed;left:${l}px;top:${t}px;width:${w}px;height:${h}px;outline:2px solid ${color[x.kind] ?? 'red'};z-index:2147483647;pointer-events:none`;
      const label = document.createElement('div');
      label.textContent = `${i + 1} ${x.kind}`;
      label.style.cssText = `position:absolute;left:0;top:-14px;font:600 10px/12px system-ui;color:#fff;background:${color[x.kind] ?? 'red'};padding:0 3px;white-space:nowrap`;
      d.append(label);
      document.body.append(d);
    }
  }, list);
  await page.screenshot({ path: file });
  await page.evaluate(() => document.querySelectorAll('[data-look-box]').forEach((x) => x.remove()));
}

(async () => {
  const browser = await launch();
  const report = [];
  // (a phone only: «Диагностика iPhone» is not on a PC since v1.70)
  for (const device of ['phone']) {
    const phone = device === 'phone';
    const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    // (v1.125: the board opens as «Список и машина» — this one looks at the cards)
    await ctx.addInitScript(() => localStorage.getItem('mygarage.deskBoard') ?? localStorage.setItem('mygarage.deskBoard', '{"mode":"cards","looks":3}'));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const tap = (loc) => (phone ? loc.tap() : loc.click());
    const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
    const sheet = () => page.locator('.mantine-Modal-content').last();

    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.goto(BASE + '#/settings?tab=diag');
    await page.locator('[data-diag="start"]').waitFor({ timeout: 20000 });
    await tap(page.locator('[data-diag="start"]'));
    await page.waitForTimeout(500);
    await issues(page);

    let n = 0;
    const visit = async (name, go) => {
      await go();
      await page.waitForTimeout(1800);
      const list = await issues(page);
      const file = `${device}-${String(++n).padStart(2, '0')}-${name}.png`;
      await drawn(page, list, path.join(OUT, file));
      report.push({ device, name, file, issues: list });
      console.log(`${device} ${name}: ${list.length ? list.map((x, i) => `${i + 1} ${x.kind} ${(x.cls ?? []).join('') || x.ctl || ''}${x.n != null ? ` n=${x.n}` : ''}${x.size != null ? ` ${x.size}px` : ''}${x.weight != null ? ` w${x.weight}` : ''}${x.ell ? ' …' : ''}`).join(' · ') : '—'}`);
    };
    const route = (hash) => async () => {
      await page.goto(BASE + hash);
      await page.waitForTimeout(400);
    };

    await visit('board', route('#/'));
    if (phone) {
      await visit('board-inwork', async () => pickList(page, 'mech'));
      await visit('job', async () => {
        await tap(top('.job-card-open').first());
        await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
      });
    } else {
      await visit('job', async () => {
        await page.locator('.dcard-open').first().click();
        await page.locator('[data-add-line]').first().waitFor({ timeout: 20000 });
      });
    }
    await visit('job-history', async () => tap(top('.scroll-tabs[data-segmented] [role="tab"]').nth(1)));
    await visit('quick-add', async () => {
      await tap(top('.scroll-tabs[data-segmented] [role="tab"]').nth(0));
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
      await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
      await sheet().waitFor();
      await sheet().locator('.qa-field input').first().fill('BRAKE');
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    for (const [name, hash] of [
      ['new-order', '#/orders/new'],
      ['money', '#/money'],
      ['money-cash', '#/money?tab=cash'],
      ['money-debts', '#/money?tab=debts'],
      ['parts', '#/parts'],
      ['customers', '#/customers'],
      ['search', '#/search'],
      ['service', '#/service'],
      ['notes', '#/notes'],
      ['notify', '#/notify'],
      ['money-tracker', '#/money/tracker'],
      ['more', '#/more'],
      ['settings', '#/settings'],
    ])
      await visit(name, route(hash));
    if (errors.length) console.log(`${device} page errors:`, errors);
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'findings.json'), JSON.stringify(report, null, 1));
  const all = report.flatMap((x) => x.issues);
  const by = {};
  for (const x of all) by[x.kind] = (by[x.kind] ?? 0) + 1;
  console.log(`\n${all.length} findings on ${report.length} screens:`, by, `\nscreenshots: ${OUT}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
