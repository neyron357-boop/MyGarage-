const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.103 — the design of «Диагностика» (the owner: «полный качественный UX/UI дизайн» of the LAUNCH scanner's module). Every car,
 * VIN and code made up (the garage's real sessions never enter the repository):
 * - a phone 390×844 with touch: the board's rows by day — the model's photo, the time, the VIN's end or the plate, the codes as a
 *   pill and the job; the filters count; «Без заказа» — only a fresh scan with no job; a tap — the session: the car row, the job in
 *   one row, the tiles, the codes by unit with their states, the units without codes folded; the comparison with the earlier session
 *   (new · persistent · status · gone · not tested); the main button opens the job; the settings window from the head;
 * - the job's «…» has «Диагностика»; the dark theme and 320 pt — nothing past the edge;
 * - a PC 1440×900: the table, a row opens the session in two columns, the main button in the left one.
 * Shots — test-results/v1103/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1103.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1103');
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

/** A car with an open job and three scans of it (made up), one more car not in the base, one history scan. */
async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { settleScanDiags } = await import('/src/services/scanDiags.ts');
    const VIN = '1M8GDM9AXKP042788';
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'Q', number: '31033' }, make: 'Nissan', model: 'Altima', name: 'Scan Design Test', phone: '050 310 3300', docLanguage: 'en', complaint: 'Check engine', arrivedNow: true, vin: VIN });
    const now = Date.now();
    const at = (ms) => new Date(ms).toISOString();
    const units = [
      { id: 1, name: 'Engine Control Module (ECM)', nameId: 'ECM' },
      { id: 2, name: 'Anti-lock Braking System (ABS)', nameId: 'ABS' },
      { id: 3, name: 'Body Control Module (BCM)', nameId: 'BCM' },
      { id: 4, name: 'Airbag (SRS)', nameId: 'SRS' },
    ];
    const s = (n, ms, dtcs, p = {}) => ({
      id: `sd_e2e_${n}`, key: `sn:e2e:${n}`, hash: String(n).repeat(64).slice(0, 64), vid: 9000 + n, sn: 'E2E', startedRaw: at(ms), startedAt: at(ms),
      receivedAt: at(ms + 60_000), firstReceivedAt: at(ms + 60_000), vin: VIN,
      vehicle: { make: 'NISSAN', model: 'ALTIMA sedan', year: '2010', mileage: '120500' }, vinInfo: { carBrand: 'Nissan', model: 'ALTIMA sedan', year: '2010', engine: 'QR25DE', displacement: '2.5L' },
      systems: units, dtcs, scannerName: 'LAUNCH Test', ...p,
    });
    const before = s(1, now - 3_600_000, [
      { id: 1, systemId: 1, code: 'P0300', description: 'Random misfire detected', status: 'CRNT' },
      { id: 2, systemId: 1, code: 'P0171', description: 'System too lean', status: 'Pending' },
      { id: 3, systemId: 2, code: 'C1104', description: 'Wheel speed sensor FL', status: 'Stored' },
    ]);
    const after = s(2, now - 600_000, [
      { id: 4, systemId: 1, code: 'P0300', description: 'Random misfire detected', status: 'CRNT' },
      { id: 5, systemId: 1, code: 'P0420', description: 'Catalyst efficiency below threshold', status: '0' },
    ], { systems: units.slice(0, 1).concat(units.slice(2)) });
    const stranger = s(3, now - 1_200_000, [], { vin: 'WDB0000000A000002', vehicle: { make: 'MERCEDES-BENZ', model: 'C-CLASS', year: '2018 - 2020' }, vinInfo: null });
    const old = s(4, now - 90 * 86_400_000, [{ id: 6, systemId: 3, code: 'B1000', description: 'ECU malfunction', status: 'History' }]);
    await db.scanDiags.bulkPut([before, after, stranger, old]);
    await db.scanners.put({ id: 'dev_e2e', name: 'LAUNCH Test', lastSeenAt: at(now - 120_000), pending: 0 });
    await settleScanDiags();
    return { order: o.id, number: o.number, after: after.id, before: before.id };
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const watch = (page, who) => {
    page.on('pageerror', (e) => errors.push(`${who} page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${who} console: ${m.text()}`));
  };
  const spill = (page) => page.evaluate(() => {
    const w = innerWidth;
    return [...document.querySelectorAll('.screen[data-role="top"] *')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > w + 1 && !e.closest('.chip-row, .fade-row, .scroll-tabs'); })
      .map((e) => e.className).slice(0, 5);
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page, 'phone');
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const a = await seed(page);
    await page.goto(BASE + '#/diagnostics');
    await page.reload();
    await top('[data-scan-row]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    const rows = await top('[data-scan-row]').count();
    check(rows === 4, `four sessions in the list: ${rows}`);
    const first = (await top('[data-scan-row]').first().innerText()).replace(/\s+/g, ' ');
    check(/Nissan Altima/.test(first) && /2 ошибки/.test(first) && new RegExp(`Заказ №${a.number}`).test(first), `the newest row: «${first}»`);
    const stranger = (await top(`[data-scan-row="sd_e2e_3"]`).innerText()).replace(/\s+/g, ' ');
    check(/Mercedes-Benz C-Class/.test(stranger) && /Без ошибок/.test(stranger) && /Нет в базе/.test(stranger) && /2018–2020/.test(stranger), `a car not in the base: «${stranger}»`);
    check(/на связи/.test(await top('[data-scan-scanner]').innerText()), 'the scanner online in the head');
    const noJob = (await top('[data-scan-filter="unlinked"]').innerText()).replace(/\s+/g, ' ');
    check(/Без заказа\s*1$/.test(noJob), `«Без заказа» counts only a fresh scan with no job: «${noJob}»`);
    check((await spill(page)).length === 0, 'the list: nothing past the edge');
    await page.screenshot({ path: `${OUT}/01-phone-list.png` });

    await top('[data-scan-filter="codes"]').tap();
    await page.waitForTimeout(400);
    check((await top('[data-scan-row]').count()) === 3, '«С ошибками»: three');
    await top('[data-scan-filter="all"]').tap();
    await top('[data-scan-settings]').tap();
    await page.locator('[data-scan-prefs]').waitFor({ timeout: 10000 });
    check((await page.locator('[data-scan-pref="autoJob"]').isChecked()) === false, 'settings: a job by itself is off');
    await page.screenshot({ path: `${OUT}/02-phone-settings.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    await top(`[data-scan-row="${a.after}"] .job-card-open`).tap();
    await top('[data-scan-head]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    const head = (await top('[data-scan-head]').innerText()).replace(/\s+/g, ' ');
    check(/Nissan Altima/.test(head) && /1M8GDM9AXKP042788/.test(head) && /2 ошибки/.test(head) && /в 1 из 3 блоков/.test(head), `the head: «${head}»`);
    check((await top('[data-scan-code="P0300"] [data-scan-state="active"]').count()) === 1, 'P0300 — active');
    check((await top('[data-scan-code="P0420"] [data-scan-state]').count()) === 0, 'P0420 with LAUNCH’s «0» — no state');
    check(/Открыть заказ/.test(await page.locator('[data-scan-main]').innerText()), 'the main button opens the job');
    check((await spill(page)).length === 0, 'the session: nothing past the edge');
    await page.screenshot({ path: `${OUT}/03-phone-session.png` });
    await top('[data-scan-clean]').tap();
    await page.waitForTimeout(400);
    await top('[data-scan-compare]').scrollIntoViewIfNeeded();
    const sum = async (k) => (await top(`[data-scan-cmp="${k}"]`).innerText()).replace(/\s+/g, " ");
    console.log("   compare:", await sum("new"), "|", await sum("persistent"), "|", await sum("gone"), "|", await sum("notTested"));
    check(/· 1\s*$/.test(await sum('new')) && /· 1\s*$/.test(await sum('persistent')) && /· 1\s*$/.test(await sum('gone')) && /· 2\s*$/.test(await sum('notTested')), 'compare: P0420 new, P0300 persistent, P0171 gone, C1104 and the ABS unit not tested');
    await page.screenshot({ path: `${OUT}/04-phone-compare.png` });

    await page.locator('[data-scan-main]').tap();
    await page.waitForTimeout(1500);
    check(page.url().includes(`/orders/${a.order}`), 'the main button: the job');
    await page.goto(BASE + `#/orders/${a.order}`);
    await page.waitForTimeout(1500);

    // the dark theme and 320
    await page.setViewportSize({ width: 320, height: 700 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => localStorage.setItem('mygarage.scheme', 'dark'));
    await page.goto(BASE + `#/diagnostics/${a.after}`);
    await page.reload();
    await top('[data-scan-head]').waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    check((await spill(page)).length === 0, '320 dark: nothing past the edge');
    await page.screenshot({ path: `${OUT}/05-phone-320-dark.png` });
    await ctx.close();

    // A PC
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await desk.addInitScript(() => { localStorage.setItem('mygarage.feedback', '0'); localStorage.setItem('mygarage.lang', 'en'); });
    const pc = await desk.newPage();
    watch(pc, 'pc');
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1200);
    const b = await seed(pc);
    await pc.goto(BASE + `#/orders/${b.order}`);
    await pc.reload();
    await pc.getByRole('button', { name: /^Diagnostics$|^Диагностика$/ }).first().waitFor({ timeout: 20000 });
    check(true, 'the job: the tile «Diagnostics»');
    await pc.goto(BASE + '#/diagnostics');
    await pc.locator('table').waitFor({ timeout: 20000 });
    await pc.waitForTimeout(500);
    check((await pc.locator('tbody tr[data-row]').count()) === 4, 'PC: four rows in the table');
    await pc.screenshot({ path: `${OUT}/06-pc-list.png` });
    await pc.locator('tbody tr[data-row]').first().click();
    await pc.locator('[data-scan-head]').waitFor({ timeout: 10000 });
    await pc.waitForTimeout(500);
    const mainBox = await pc.locator('[data-scan-main]').boundingBox();
    check(mainBox && mainBox.width < 600, `PC: the main button in the left column (${mainBox && Math.round(mainBox.width)} px)`);
    await pc.screenshot({ path: `${OUT}/07-pc-session.png` });
    await desk.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.103 e2e: all ok');
})();
