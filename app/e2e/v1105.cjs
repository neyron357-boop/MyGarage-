const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.105 — the AI Diagnostic Summary of an opened session. The garage's AI played in the page; every car and code made up:
 * - the codes explained first, then one summary question with the comparison; the summary in English by default, «RU» asks once more
 *   and is remembered; VIN and codes never translated;
 * - the counters: new · persistent · returned · status · not reported again · not tested (a unit not scanned again — not tested);
 *   an earlier date picked — counted again, the AI asked only on «Спросить ИИ»;
 * - the part cards: name and % (N/A when weak), status, codes; «В заказ» on a car with one open job — a draft line with «Отменить»,
 *   again — «already»; «Выбрать» two — one tap; a car with two open jobs — the choice; a car not in the base — «Новый заказ»;
 * - the AI away — the codes and the comparison stay; 320 dark and a PC — nothing past the edge. Shots — test-results/v1105/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5195/ node e2e/v1105.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1105');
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

/** One car with an open job and three scans; one car with two open jobs; one scan of a car not in the base. */
async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { settleScanDiags } = await import('/src/services/scanDiags.ts');
    const A = 'JN1AB7AP0ZZ010505';
    const B = 'JN1AB7AP0ZZ020505';
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'Q', number: '41055' }, make: 'Nissan', model: 'Altima', name: 'Summary Test', phone: '050 410 5500', docLanguage: 'en', complaint: 'Check engine', arrivedNow: true, vin: A });
    const b1 = await checkIn({ plate: { emirate: 'DXB', code: 'Q', number: '42055' }, make: 'Nissan', model: 'Sunny', name: 'Two Jobs Test', phone: '050 420 5500', docLanguage: 'en', complaint: 'Noise', arrivedNow: true, vin: B });
    const b2 = await checkIn({ vehicleId: (await db.orders.get(b1.id)).vehicleId, plate: { emirate: 'DXB', code: 'Q', number: '42055' }, make: 'Nissan', model: 'Sunny', name: 'Two Jobs Test', phone: '050 420 5500', docLanguage: 'en', complaint: 'Second visit', arrivedNow: true, vin: B });
    const now = Date.now();
    const at = (ms) => new Date(ms).toISOString();
    const ECM = { id: 1, name: 'Engine Control Module (ECM)', nameId: 'ECM' };
    const ABS = { id: 2, name: 'Anti-lock Braking System (ABS)', nameId: 'ABS' };
    const BCM = { id: 3, name: 'Body Control Module (BCM)', nameId: 'BCM' };
    const s = (n, ms, systems, dtcs, p = {}) => ({
      id: `sd_v1105_${n}`, key: `sn:v1105:${n}`, hash: String(n).repeat(64).slice(0, 64), vid: 9100 + n, sn: 'E2E', startedRaw: at(ms), startedAt: at(ms),
      receivedAt: at(ms + 60_000), firstReceivedAt: at(ms + 60_000), vin: A,
      vehicle: { make: 'NISSAN', model: 'ALTIMA sedan', year: '2014', mileage: '154200' }, vinInfo: { carBrand: 'Nissan', model: 'ALTIMA sedan', year: '2014', engine: 'QR25DE', displacement: '2.5L' },
      systems, dtcs, scannerName: 'LAUNCH Test', ...p,
    });
    const s0 = s(0, now - 10 * 86_400_000, [ECM, BCM], [{ id: 1, systemId: 3, code: 'B1000', description: 'ECU malfunction', status: 'History' }]);
    const s1 = s(1, now - 3_600_000, [ECM, ABS, BCM], [
      { id: 2, systemId: 1, code: 'P0562', description: 'System voltage low', status: 'Current' },
      { id: 3, systemId: 1, code: 'P2135', description: 'Throttle position sensor A/B correlation', status: 'Current' },
      { id: 4, systemId: 1, code: 'P0300', description: 'Random misfire detected', status: 'CRNT' },
      { id: 5, systemId: 2, code: 'C1A20', description: 'Wheel speed sensor', status: 'Stored' },
      { id: 6, systemId: 3, code: 'U0100', description: 'Lost communication with ECM', status: '0' },
    ]);
    // ABS not scanned again; P0300 changed its status; B1000 came back (in s0, not in s1); P0171 is new; P2135 and U0100 not reported again
    const s2 = s(2, now - 600_000, [ECM, BCM], [
      { id: 7, systemId: 1, code: 'P0562', description: 'System voltage low', status: 'Current' },
      { id: 8, systemId: 1, code: 'P0300', description: 'Random misfire detected', status: 'Pending' },
      { id: 9, systemId: 1, code: 'P0171', description: 'System too lean', status: '' },
      { id: 10, systemId: 3, code: 'B1000', description: 'ECU malfunction', status: 'History' },
    ]);
    const twoJobs = s(3, now - 900_000, [ECM], [{ id: 11, systemId: 1, code: 'P0562', description: 'System voltage low', status: 'Current' }], { vin: B, vehicle: { make: 'NISSAN', model: 'SUNNY', year: '2019' }, vinInfo: null });
    const stranger = s(4, now - 1_200_000, [ECM], [{ id: 12, systemId: 1, code: 'P0562', description: 'System voltage low', status: 'Current' }], { vin: 'WDD2050000A000105', vehicle: { make: 'MERCEDES-BENZ', model: 'C-CLASS', year: '2018' }, vinInfo: null });
    await db.scanDiags.bulkPut([s0, s1, s2, twoJobs, stranger]);
    await db.scanners.put({ id: 'dev_v1105', name: 'LAUNCH Test', lastSeenAt: at(now - 120_000), pending: 0 });
    await settleScanDiags();
    return { order: o.id, number: o.number, s0: s0.id, s1: s1.id, s2: s2.id, twoJobs: twoJobs.id, jobs: [b1.number, b2.number], stranger: stranger.id };
  });
}

/** The garage's AI played: the codes in words, then the summary (English or Russian by the question), each question kept. */
async function playAi(page, mode = 'ok') {
  await page.evaluate(async (mode) => {
    const { setAiTransport } = await import('/src/services/ai.ts');
    window.__asked = window.__asked || [];
    setAiTransport(async (path, body) => {
      window.__asked.push({ path, lang: body.lang, codes: path === 'dtc' ? (body.codes || []).map((c) => c.code) : (body.input?.codes || []).map((c) => c.code), cmp: body.input?.comparison?.before });
      await new Promise((r) => setTimeout(r, 500));
      if (path === 'dtc') return { codes: (body.codes || []).map((c) => ({ code: c.code, text: c.text, title: (body.lang === 'ru' ? 'Код ' : 'Code ') + c.code, meaning: 'Made-up words.', causes: ['A'], check: 'B', severity: 'medium', sure: 0.9 })), left: 0 };
      if (mode === 'down') throw new Error('ai down');
      const key = (code) => body.input.codes.find((c) => c.code === code)?.key;
      const ru = body.lang === 'ru';
      const cmp = body.input.comparison;
      return {
        summary: {
          headline: ru ? 'Низкое напряжение и пропуски зажигания — сначала аккумулятор и зарядка.' : 'Low voltage and a misfire are reported now; check the battery and charging first.',
          picture: ru ? 'Низкое напряжение может давать пропуски и ошибки связи.' : 'Low voltage can cause misfires and communication faults.',
          causes: [{ title: ru ? 'Слабый аккумулятор или зарядка' : 'Weak battery or charging fault', codes: [key('P0562'), key('P0300')], why: ru ? 'Напряжение низкое сейчас.' : 'Voltage is low now.', likelihood: 'high' }],
          links: [{ codes: [key('P0562'), key('P0300')], how: ru ? 'Низкое напряжение может вызвать пропуски.' : 'Low voltage can cause misfires.' }],
          effects: [],
          separate: [{ title: ru ? 'Бедная смесь — отдельно' : 'Lean mixture — separate', codes: [key('P0171')] }],
          checks: [
            { what: ru ? 'Проверить аккумулятор под нагрузкой и зарядку' : 'Load-test the battery and check the charging voltage', why: ru ? 'Низкое напряжение' : 'Voltage low', codes: [key('P0562')], area: 'battery' },
            { what: ru ? 'Проверить массу двигателя' : 'Check the engine ground', why: ru ? 'Плохая масса даёт то же' : 'A bad ground looks the same', codes: [key('P0562')], area: 'ground' },
          ],
          parts: [
            { name: ru ? 'Аккумулятор' : 'Battery', confidence: 62, basis: 'some', status: 'checkFirst', codes: [key('P0562')], why: ru ? 'Только после проверки.' : 'Only after a load test.', alternatives: [ru ? 'Генератор' : 'Alternator'], checks: [ru ? 'Нагрузочный тест' : 'Load test'] },
            { name: ru ? 'Свечи зажигания' : 'Spark plugs', confidence: 45, basis: 'some', status: 'mayReplace', codes: [key('P0300')], why: ru ? 'Пропуски.' : 'Misfire.', alternatives: [], checks: [] },
            { name: ru ? 'Датчик MAF' : 'MAF sensor', confidence: 20, basis: 'weak', status: 'checkFirst', codes: [key('P0171')], why: ru ? 'Бедная смесь.' : 'Lean.', alternatives: [ru ? 'Подсос воздуха' : 'Vacuum leak'], checks: [] },
          ],
          dynamics: cmp ? (ru ? 'P0562 повторяется; P2135 и U0100 повторно не обнаружены.' : 'P0562 persists; P2135 and U0100 were not reported again.') : '',
          next: ru ? 'Проверить аккумулятор под нагрузкой.' : 'Load-test the battery.',
        },
        by: 'test',
      };
    });
  }, mode);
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
    return [...document.querySelectorAll('.screen[data-role="top"] *, .page-shell *')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > w + 1 && !e.closest('.chip-row, .fade-row, .scroll-tabs, [aria-hidden="true"], .fold:not([data-open])'); })
      .map((e) => e.className).slice(0, 5);
  });
  const asked = (page) => page.evaluate(() => window.__asked);
  const words = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
  // scrolls the screen's own list (scrollIntoView would move the whole phone page under its header)
  const scrollTo = (page, sel) => page.evaluate((sel) => {
    const el = document.querySelector('.screen[data-role="top"] ' + sel) || document.querySelector(sel);
    const sc = el && el.closest('.screen-scroll');
    if (sc) sc.scrollTop += el.getBoundingClientRect().top - 140;
    else el && el.scrollIntoView({ block: 'center' });
  }, sel);
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page, 'phone');
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const a = await seed(page);
    await page.reload();
    await page.waitForTimeout(1200);
    await playAi(page);
    await page.evaluate((id) => { location.hash = '#/diagnostics/' + id; }, a.s2);
    await top('[data-scan-head]').waitFor({ timeout: 15000 });
    // counters at once — the program's comparison, no AI
    await top('[data-scan-counters]').waitFor({ timeout: 5000 });
    const pill = async (g) => Number(((await top(`[data-scan-cmp="${g}"]`).innerText()).match(/(\d+)\s*$/) || [])[1]);
    const counts = {};
    for (const g of ['new', 'persistent', 'returned', 'status', 'gone', 'notTested']) counts[g] = await pill(g);
    check(JSON.stringify(counts) === JSON.stringify({ new: 1, persistent: 1, returned: 1, status: 1, gone: 2, notTested: 2 }), `counters vs the scan an hour ago: ${JSON.stringify(counts)}`);
    await top('[data-scan-summary="asking"], [data-scan-summary="ready"]').first().waitFor({ timeout: 5000 });
    await page.screenshot({ path: `${OUT}/01-phone-asking.png` });
    await top('[data-scan-summary="ready"]').waitFor({ timeout: 10000 });
    const q1 = await asked(page);
    check(q1.length === 2 && q1[0].path === 'dtc' && q1[1].path === 'diag-summary', `the codes first, then one summary: ${JSON.stringify(q1.map((q) => q.path))}`);
    check(q1[0].lang === 'en' && q1[1].lang === 'en', 'English by default, on a Russian interface');
    check(q1[1].codes.join(',') === 'P0562,P0300,P0171,B1000' && !!q1[1].cmp, `the summary gets every code and the comparison: ${q1[1].codes}`);
    check(/battery and charging first/.test(await words(top('[data-scan-summary]'))), 'the headline in English');
    const cards = top('[data-scan-part]');
    check((await cards.count()) === 3, 'three part cards');
    const sure = await top('[data-scan-part-sure]').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-scan-part-sure')));
    check(sure.join(',') === '62,45,na', `the percentages, N/A when weak: ${sure}`);
    const st = await top('[data-scan-part-status]').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-scan-part-status')));
    check(st.join(',') === 'checkFirst,checkFirst,checkFirst', `«Возможна замена» never on a basis that is not strong: ${st}`);
    check(/P0562/.test(await words(cards.first())), 'a card names its codes, not keys');
    check((await spill(page)).length === 0, `the session: nothing past the edge ${JSON.stringify(await spill(page))}`);
    await page.screenshot({ path: `${OUT}/02-phone-summary.png` });
    await scrollTo(page, '[data-scan-parts]');
    await page.screenshot({ path: `${OUT}/03-phone-parts.png` });

    // a card opens: why, alternatives, how to check
    await cards.first().locator('.dpart-main').tap();
    await page.waitForTimeout(450);
    check(/Alternator/.test(await words(cards.first())), 'the card folds out: alternatives');
    await page.screenshot({ path: `${OUT}/04-phone-card-open.png` });

    // «В заказ»: one open job — a draft line, «Отменить» takes it back
    await cards.first().locator('[data-scan-part-add]').tap();
    await page.waitForTimeout(800);
    const lines = () => page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      return (await db.items.where('orderId').equals(id).toArray()).filter((i) => i.fromDiag).map((i) => ({ title: i.titleEn || i.titleRu, state: i.approvalState, codes: i.fromDiag.codes, key: i.fromDiag.key }));
    }, a.order);
    const l1 = await lines();
    check(l1.length === 1 && /BATTERY/i.test(l1[0].title) && l1[0].state === 'draft' && l1[0].codes.join() === 'P0562', `a draft line with its codes: ${JSON.stringify(l1)}`);
    check(/№|#/.test(await words(cards.first())), 'the card says it is on the job');
    await page.screenshot({ path: `${OUT}/05-phone-added.png` });
    await page.getByRole('button', { name: /Отменить/ }).first().tap();
    await page.waitForTimeout(800);
    check((await lines()).length === 0, '«Отменить» takes the line back');

    // «Выбрать» two cards — one tap; the battery again — not twice
    await cards.first().locator('[data-scan-part-add]').tap();
    await page.waitForTimeout(800);
    await top('[data-scan-pick]').tap();
    await page.waitForTimeout(300);
    await cards.nth(0).locator('.dpart-main').tap();
    await cards.nth(1).locator('.dpart-main').tap();
    await page.waitForTimeout(300);
    check(/2/.test(await words(top('[data-scan-pickbar]'))), 'the bar counts the picked');
    await page.screenshot({ path: `${OUT}/06-phone-picked.png` });
    await top('[data-scan-pickbar] button').last().tap();
    await page.waitForTimeout(900);
    const l2 = await lines();
    check(l2.length === 2 && l2.filter((l) => /BATTERY/i.test(l.title)).length === 1, `two picked, the battery once: ${JSON.stringify(l2.map((l) => l.title))}`);

    // Russian: asked once, remembered; the VIN and the codes as they are
    await top('[data-scan-lang] [role="radio"]').nth(1).tap();
    await top('[data-scan-summary="ready"]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    const sumRu = await words(top('[data-scan-summary]'));
    check(/аккумулятор/.test(sumRu), `the summary in Russian: «${sumRu.slice(0, 90)}»`);
    check(/Аккумулятор/.test(await words(cards.first())) && /P0562/.test(await words(cards.first())), 'the card in Russian, the code as is');
    await page.screenshot({ path: `${OUT}/07-phone-ru.png` });
    await page.reload();
    await top('[data-scan-summary="ready"]').waitFor({ timeout: 15000 });
    await page.waitForTimeout(600);
    check((await top('[data-scan-lang]').getAttribute('data-scan-lang')) === 'ru', 'the language remembered');
    await playAi(page);
    await page.waitForTimeout(600);
    check((await page.evaluate(() => window.__asked.length)) === 0, 'opened again — no question (kept on the device)');

    // an earlier date — the counters again; the AI only when asked
    await top('[data-scan-cmp-vs]').tap();
    await top('[data-scan-before] .chip').nth(1).waitFor({ timeout: 3000 });
    await top('[data-scan-before] .chip').nth(1).tap();
    await page.waitForTimeout(400);
    const c0 = {};
    for (const g of ['new', 'persistent', 'gone']) c0[g] = await pill(g);
    check(JSON.stringify(c0) === JSON.stringify({ new: 3, persistent: 1, gone: 0 }), `vs 10 days ago: ${JSON.stringify(c0)}`);
    const n0 = (await asked(page)).length;
    await top('[data-scan-ask-cmp]').tap();
    await top('[data-scan-summary="ready"]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(300);
    const q2 = await asked(page);
    check(q2.length === n0 + 1 && q2[n0].path === 'diag-summary' && !!q2[n0].cmp, 'the other date — one question, only on «Спросить ИИ»');

    // a car with two open jobs — the choice
    await page.evaluate((id) => { location.hash = '#/diagnostics/' + id; }, a.twoJobs);
    await top('[data-scan-summary="ready"]').waitFor({ timeout: 15000 });
    await top('[data-scan-part-add]').first().tap();
    await page.locator('[data-scan-tojob-jobs]').waitFor({ timeout: 5000 });
    check((await page.locator('[data-scan-tojob-jobs] .chip').count()) === 2, 'two open jobs — the choice');
    await page.screenshot({ path: `${OUT}/08-phone-two-jobs.png` });
    await page.locator('[data-scan-tojob-go]').tap();
    await page.waitForTimeout(800);

    // a car not in the base — «Новый заказ» with the scan; no customer made up
    const people = await page.evaluate(async () => (await import('/src/db/db.ts')).db.customers.count());
    await page.evaluate((id) => { location.hash = '#/diagnostics/' + id; }, a.stranger);
    await top('[data-scan-summary="ready"]').waitFor({ timeout: 15000 });
    await top('[data-scan-part-add]').first().tap();
    await page.waitForTimeout(1000);
    check(/orders\/new\?scan=/.test(await page.evaluate(() => location.hash)), 'no car — «Новый заказ» with the scan');
    check((await page.evaluate(async () => (await import('/src/db/db.ts')).db.customers.count())) === people, 'no customer made up');

    // the AI away — the codes and the comparison stay
    await page.evaluate(async () => {
      localStorage.removeItem('mygarage.diagSum.v1');
      localStorage.removeItem('mygarage.dtcAi.v1');
    });
    await page.reload();
    await page.waitForTimeout(1000);
    await playAi(page, 'down');
    await page.evaluate((id) => { location.hash = '#/diagnostics/' + id; }, a.s2);
    await top('[data-scan-summary-retry]').waitFor({ timeout: 15000 });
    check((await top('[data-scan-counters]').count()) === 1 && (await top('[data-scan-code="P0562"]').count()) >= 1, 'the AI away: the counters and the codes stay');
    await page.screenshot({ path: `${OUT}/09-phone-ai-down.png` });

    // the AI back — «Повторить» asks again
    await playAi(page);
    await top('[data-scan-summary-retry]').tap();
    await top('[data-scan-summary="ready"]').waitFor({ timeout: 10000 });
    check(true, '«Повторить» after a failure — the summary');

    // 320 dark
    await page.setViewportSize({ width: 320, height: 700 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => { localStorage.setItem('mygarage.scheme', 'dark'); location.hash = '#/'; });
    await page.reload();
    await page.waitForTimeout(1000);
    await playAi(page);
    await page.evaluate((id) => { location.hash = '#/diagnostics/' + id; }, a.s2);
    await top('[data-scan-summary="ready"]').waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    check((await spill(page)).length === 0, `320 dark: nothing past the edge ${JSON.stringify(await spill(page))}`);
    await page.screenshot({ path: `${OUT}/10-phone-320-dark.png`, fullPage: false });
    await scrollTo(page, '[data-scan-parts]');
    await page.screenshot({ path: `${OUT}/11-phone-320-dark-parts.png` });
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
    await playAi(pc);
    await pc.evaluate((id) => { location.hash = '#/diagnostics/' + id; }, b.s2);
    await pc.locator('[data-scan-summary="ready"]').waitFor({ timeout: 20000 });
    await pc.waitForTimeout(600);
    const boxes = await pc.locator('[data-scan-part]').evaluateAll((xs) => xs.map((x) => Math.round(x.getBoundingClientRect().top)));
    check(boxes[0] === boxes[1], `PC: the cards side by side ${boxes}`);
    check((await spill(pc)).length === 0, 'PC: nothing past the edge');
    await pc.screenshot({ path: `${OUT}/12-pc-session.png` });
    await pc.locator('[data-scan-fold="checks"] button').first().click();
    await pc.waitForTimeout(450);
    await pc.locator('[data-scan-fold="checks"]').scrollIntoViewIfNeeded();
    await pc.screenshot({ path: `${OUT}/13-pc-checks.png` });
    await desk.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.105 e2e: all ok');
})();
