const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.104 — the codes of an opened session in plain words by the garage's AI (the owner: «использовать ИИ мастерской для расшифровки
 * кодов и понятное описания каждой ошибки, но только те которых открываю а не все диагностики все коды»). The AI played in the page;
 * every car and code made up:
 * - the list asks nothing; the opened session asks once, only its codes; «ИИ расшифровывает…» while it waits; each code — its words
 *   under the scanner's, with the AI's mark, how urgent; «Причины и проверка» folds out; the head counts the urgent ones;
 * - the earlier session asks only the code not known yet; the same session again — nothing;
 * - 320 dark and a PC — nothing past the edge. Shots — test-results/v1104/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1104.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1104');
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

/** The garage's AI played: each code its words (made up), after a short wait; every question kept for the checks. */
async function playAi(page, lang) {
  await page.evaluate(async (lang) => {
    const { setAiTransport } = await import('/src/services/ai.ts');
    const W = lang === 'en'
      ? { P0300: ['Engine misfiring in several cylinders', 'The engine shakes at idle and loses power; the check light may flash.', ['Worn spark plugs', 'Ignition coil', 'Vacuum leak'], 'Check the spark plugs and coils first.', 'high'] }
      : {
          P0300: ['Пропуски зажигания в нескольких цилиндрах', 'Мотор трясёт на холостых и он теряет тягу; лампа «Check» может мигать.', ['Изношенные свечи', 'Катушка зажигания', 'Подсос воздуха'], 'Сначала проверить свечи и катушки.', 'high'],
          P0420: ['Катализатор плохо очищает выхлоп', 'Катализатор работает слабее нормы; на езду почти не влияет.', ['Изношенный катализатор', 'Датчик кислорода'], 'Проверить датчики кислорода до и после катализатора.', 'low'],
          P0171: ['Слишком бедная смесь', 'В цилиндры попадает много воздуха или мало топлива.', ['Подсос воздуха', 'Грязный датчик MAF'], 'Проверить впуск на подсос.', 'medium'],
          C1104: ['Датчик скорости переднего левого колеса', 'ABS не видит скорость колеса — лампа ABS горит, ABS может не работать.', ['Датчик', 'Проводка', 'Зубчатый венец'], 'Проверить датчик и его разъём.', 'medium'],
        };
    window.__asked = [];
    setAiTransport(async (path, body) => {
      window.__asked.push({ path, codes: (body.codes || []).map((c) => c.code) });
      await new Promise((r) => setTimeout(r, 1200));
      return { codes: (body.codes || []).filter((c) => W[c.code]).map((c) => ({ code: c.code, text: c.text, title: W[c.code][0], meaning: W[c.code][1], causes: W[c.code][2], check: W[c.code][3], severity: W[c.code][4], sure: c.code === 'P0420' ? 0.4 : 0.92 })), left: 0 };
    });
  }, lang);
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
  // v1.105: the summary is asked after the codes — here only the codes' questions count
  const asked = (page) => page.evaluate(() => window.__asked.filter((q) => q.path === 'dtc'));
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page, 'phone');
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const a = await seed(page);
    // v1.105: the AI's words follow the diagnostics language (English by default) — Russian picked here
    await page.evaluate(async () => (await import('/src/services/scanDiags.ts')).saveScannerPrefs({ lang: 'ru' }));
    await page.reload();
    await page.waitForTimeout(1200);
    await playAi(page, 'ru');
    await page.evaluate(() => { location.hash = '#/diagnostics'; });
    await top('[data-scan-row]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    check((await asked(page)).length === 0, 'the list asks the AI nothing');

    await top(`[data-scan-row="${a.after}"] .job-card-open`).tap();
    await top('[data-scan-head]').waitFor({ timeout: 10000 });
    await top('[data-scan-ai-wait]').first().waitFor({ state: 'attached', timeout: 3000 });
    check(true, '«ИИ расшифровывает…» while it waits');
    await page.screenshot({ path: `${OUT}/01-phone-waiting.png` });
    await top('[data-scan-ai="P0300"]').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    const q1 = await asked(page);
    check(q1.length === 1 && q1[0].path === 'dtc' && q1[0].codes.join(',') === 'P0300,P0420', `one question, only this session’s codes: ${JSON.stringify(q1)}`);
    const p300 = (await top('[data-scan-ai="P0300"]').innerText()).replace(/\s+/g, ' ');
    check(/Пропуски зажигания/.test(p300) && /Срочно/.test(p300), `P0300 in plain words, urgent: «${p300}»`);
    const p420 = (await top('[data-scan-ai="P0420"]').innerText()).replace(/\s+/g, ' ');
    check(/Катализатор/.test(p420) && /Может подождать/.test(p420) && /ИИ не уверен/.test(p420), `P0420: can wait, the AI not sure: «${p420}»`);
    check(/Random misfire detected/.test(await top('[data-scan-fold="codes"] [data-scan-code="P0300"]').first().innerText()), 'the scanner’s own words stay above');
    check(/1 срочная/.test(await top('[data-scan-urgent]').innerText()), 'the head: one urgent');
    check((await spill(page)).length === 0, 'the session: nothing past the edge');
    await page.screenshot({ path: `${OUT}/02-phone-explained.png` });
    await top('[data-scan-ai="P0300"] [data-scan-ai-more]').tap();
    await page.waitForTimeout(500);
    const more = (await top('[data-scan-ai="P0300"]').innerText()).replace(/\s+/g, ' ');
    check(/Изношенные свечи/.test(more) && /Проверить:/.test(more), `causes and the check fold out: «${more.slice(0, 160)}»`);
    await top('[data-scan-ai="P0300"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/03-phone-causes.png` });

    // the earlier session: only what is not known yet
    await page.evaluate((id) => { location.hash = '#/diagnostics/' + id; }, a.before);
    await top('[data-scan-ai="C1104"]').waitFor({ timeout: 10000 });
    const q2 = await asked(page);
    check(q2.length === 2 && q2[1].codes.join(',') === 'P0171,C1104', `the earlier session asks only its new codes: ${JSON.stringify(q2[1])}`);
    check((await top('[data-scan-ai="P0300"]').count()) >= 1, 'P0300 known at once');
    // the same session again — nothing
    await page.evaluate((id) => { location.hash = '#/diagnostics/' + id; }, a.after);
    await top('[data-scan-ai="P0300"]').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    check((await asked(page)).length === 2, 'the same session again: no question');
    await top('[data-scan-compare]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/04-phone-compare.png` });

    // 320 dark: the AI known on the device
    await page.setViewportSize({ width: 320, height: 700 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => localStorage.setItem('mygarage.scheme', 'dark'));
    await page.reload();
    await page.waitForTimeout(1200);
    await top('[data-scan-ai="P0300"]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    check((await spill(page)).length === 0, '320 dark: nothing past the edge');
    await page.screenshot({ path: `${OUT}/05-phone-320-dark.png` });
    await ctx.close();

    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await desk.addInitScript(() => { localStorage.setItem('mygarage.feedback', '0'); localStorage.setItem('mygarage.lang', 'en'); });
    const pc = await desk.newPage();
    watch(pc, 'pc');
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1200);
    const b = await seed(pc);
    await pc.reload();
    await pc.waitForTimeout(1200);
    await playAi(pc, 'en');
    await pc.evaluate((id) => { location.hash = '#/diagnostics/' + id; }, b.after);
    await pc.locator('[data-scan-ai="P0300"]').waitFor({ timeout: 20000 });
    await pc.waitForTimeout(500);
    const en = (await pc.locator('[data-scan-ai="P0300"]').innerText()).replace(/\s+/g, ' ');
    check(/misfiring/.test(en) && /Urgent/.test(en), `PC, English: «${en}»`);
    check((await pc.locator('[data-scan-ai="P0420"]').count()) === 0, 'PC: a code the AI left out — only the scanner’s words');
    await pc.screenshot({ path: `${OUT}/06-pc-session.png` });
    await desk.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.104 e2e: all ok');
})();
