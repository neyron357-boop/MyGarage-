const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
/*
 * The parts' confirmations (v1.133), end to end on the real server code (in this process, on a temp folder: nothing goes out — the relay
 * is dead, no AI, no WhatsApp): the app asks the mechanic with one link; he opens it on his phone, makes his PIN, answers which seal it is
 * and confirms; the job says so; the quantity changed — asked again; ordered without him by a reason; received with another number — the
 * comparison; the report. Phone 390×844 and PC 1440×900, light and dark; shots in test-results/v1133/. Invented data only.
 *   node e2e/v1133.cjs [base]   (a running dev server: npm run dev)
 */
const BASE = (process.argv[2] || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1133');
const FIXTURE = path.join(__dirname, 'fixtures', 'car.jpg');
const ok = (m) => console.log('✓', m);
const check = (is, m) => {
  if (!is) throw new Error(m);
  ok(m);
};

async function garage() {
  const src = (f) => import(`file:///${path.join(__dirname, '..', '..', 'server', 'src', f).replace(/\\/g, '/')}`);
  const [{ createApi, createPairing }, { loadConfig }, { createEvents }, { createRelay }, { openStore }, { createParts }, { createOutbox }] = await Promise.all(['api.mjs', 'config.mjs', 'events.mjs', 'relay.mjs', 'store.mjs', 'parts.mjs', 'waOutbox.mjs'].map(src));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-mech-e2e-'));
  const store = openStore(dir, { keepBackups: 1 });
  const pairing = createPairing();
  const events = createEvents();
  const relay = createRelay({ store, base: 'http://127.0.0.1:9/relay', fetchImpl: async () => new Response('{}') });
  const mechanics = createParts({ store, ai: undefined, push: { news: async () => {} }, events, clientPages: { code: () => 'ABC234' }, log: () => {}, lookMs: 50, aiMs: 50, tellMs: 50 });
  mechanics.start();
  const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: new URL(BASE).origin });
  const api = http.createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, relay, mechanics }));
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  return {
    store, mechanics, createOutbox, dir,
    url: `http://127.0.0.1:${api.address().port}`,
    code: () => pairing.issue().code,
    close: () => {
      mechanics.stop();
      relay.stop();
      events.closeAll();
      api.closeAllConnections();
      api.close();
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}
const until = async (what, fn, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    const r = await fn();
    if (r) return r;
    if (Date.now() > end) throw new Error(`waited in vain: ${what}`);
    await new Promise((r2) => setTimeout(r2, 120));
  }
};
const errorsOf = (page, list) => {
  page.on('pageerror', (e) => list.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && list.push(m.text()));
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const g = await garage();
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    errorsOf(page, errors);
    const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
    await page.goto(BASE + '#/settings');
    const id = await until('the app', () => page.evaluate(async () => {
      const { createCustomer } = await import('/src/services/customers.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { db, uid } = await import('/src/db/db.ts');
      const c = await createCustomer({ name: 'Test Client', phone: '050 000 0001', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
      const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '10203' }, make: 'Hyundai', model: 'Sonata', year: 2016, name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Oil leak', arrivedNow: true });
      const mech = uid();
      await db.employees.add({ id: mech, name: 'Ahmed Test', role: 'Mechanic', phone: '+971500000002', active: true, salaryFils: 0, createdAt: new Date().toISOString() });
      await db.orders.update(o.id, { mechanicIds: [mech], mechanicId: mech });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', qty: 1, unitPriceFils: 45000 });
      return o.id;
    }).catch(() => undefined), 40000);
    await page.evaluate(async ([url, code]) => {
      const e = await import('/src/services/sync/engine.ts');
      await e.finishPairing(await e.pairDevice(url, code, 'e2e phone'), 'send');
      await e.syncNow();
    }, [g.url, g.code()]);
    await until('since', () => page.evaluate(async () => (await import('/src/db/db.ts')).db.partChecks.get('setup')));
    ok('paired; the server keeps the confirmations');
    const seal = await page.evaluate(async (oid) => (await (await import('/src/services/estimate.ts')).addItem(oid, { kind: 'part', block: 'A', titleEn: 'MAIN SEAL', qty: 1, unitPriceFils: 12000 })).id, id);
    await page.evaluate(async () => (await import('/src/services/sync/engine.ts')).syncNow());
    const part = (pid) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.partChecks.get(x), pid);
    const first = await until('the seal is seen', () => part(seal));
    check(first.questions.some((q) => q.need && q.options?.some((o) => /REAR/i.test(o.label))), '1: «MAIN SEAL» — front or rear is asked');
    await page.goto(BASE + '#/orders/' + id);
    await page.locator('[data-line-pc="clarify"]').first().waitFor({ timeout: 9000 });
    await page.waitForTimeout(900);
    await shot('1-job-clarify');

    const gate = () => page.evaluate(async ([oid, pid]) => {
      const { loadOrderBundle } = await import('/src/services/orders.ts');
      const { needMechanic } = await import('/src/services/partChecks.ts');
      const b = await loadOrderBundle(oid);
      try {
        await needMechanic(b.order, b.vehicle, b.items.filter((i) => i.id === pid), () => 'x');
        return 'free';
      } catch (e) {
        return e.code;
      }
    }, [id, seal]);
    check((await gate()) === 'buyOk.err.mechanic', 'the order is held until the mechanic answers');

    // Asked with one link
    await page.locator('[data-line-pc="clarify"]').first().click();
    await page.locator('[data-part-card]').waitFor();
    await page.waitForTimeout(500);
    await shot('2-card-clarify');
    await page.locator('[data-pc-back]').click();
    await page.locator('[data-pc-ask]').click();
    await page.waitForTimeout(700);
    await shot('3-ask');
    await page.locator('[data-pc-send]').click();
    const text = await (await page.waitForSelector('[data-pc-text]', { timeout: 12000 }).catch(async (e) => (await shot('fail'), Promise.reject(e)))).textContent();
    check(/PARTS CONFIRMATION REQUIRED/.test(text) && !/120|450/.test(text.replace(/#\S+/g, '')), 'the message: the car, the job, the link — no price');
    await shot('4-message');
    const hash = text.match(/#([A-Z0-9]{6}\S+)$/)[1];

    // The mechanic's phone
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', hasTouch: true, isMobile: true });
    const mp = await mctx.newPage();
    errorsOf(mp, errors);
    await mp.goto(`${BASE}mechanic.html?server=${encodeURIComponent(g.url)}#${hash}`);
    await mp.locator('[data-key]').first().waitFor({ timeout: 9000 });
    check(!g.store.record('partChecks', seal).confs.length, 'the link opened — nothing is confirmed by it');
    await require('./mechsteps.cjs').pin(mp, '5937');
    await mp.getByText('MAIN SEAL').first().waitFor({ timeout: 15000 });
    await mp.screenshot({ path: path.join(OUT, '5-mechanic.png') });
    const html = await mp.content();
    check(!/120\.00|450\.00|Test Client|0000001/.test(html), 'the mechanic sees no price, no customer');
    await require('./mechsteps.cjs').rear(mp);
    await until('confirmed', () => (g.store.record('partChecks', seal).confs.length ? true : 0));
    await mp.waitForTimeout(500);
    await mp.screenshot({ path: path.join(OUT, '6-mechanic-done.png') });
    const after = await until('the copy came', async () => ((await part(seal)).confs.length ? part(seal) : 0));
    check(/REAR/i.test(after.confs[0].spec.name) && after.confs[0].by.name === 'Ahmed Test', 'confirmed by Ahmed: the REAR one; the first word kept: ' + after.first.text);

    await page.reload();
    await page.locator(`[data-pc-of="${seal}"]`).first().waitFor({ timeout: 9000 });
    await page.locator(`[data-pc-of="${seal}"]`).first().click();
    await page.locator('[data-part-card]').waitFor();
    await page.waitForTimeout(500);
    await shot('7-card-confirmed');
    const take = page.locator('[data-pc-take]');
    if (await take.count()) {
      await take.click();
      await until('the line renamed', () => page.evaluate(async (x) => /REAR/.test((await (await import('/src/db/db.ts')).db.items.get(x)).titleEn), seal));
      await page.evaluate(async () => (await import('/src/services/sync/engine.ts')).syncNow());
    }
    await until('free', async () => ((await gate()) === 'free' ? 'free' : 0), 6000).catch(async (e) => {
      const p = await part(seal);
      const i = await page.evaluate(async (x) => (await import('/src/db/db.ts')).db.items.get(x), seal);
      throw new Error(JSON.stringify({ spec: p.spec, ver: p.ver, lineVer: p.lineVer, confs: p.confs.map((c) => [c.ver, c.spec]), line: p.line, ev: p.events.map((x) => [x.t, x.ver]), item: [i.titleEn, i.titleRu, i.qty], m: e.message }));
    });
    check(true, '2: confirmed — it may be ordered');
    // price only, then the quantity
    const set = (patch) => page.evaluate(async ([x, p]) => {
      await (await import('/src/db/db.ts')).db.items.update(x, p);
      await (await import('/src/services/sync/engine.ts')).syncNow();
    }, [seal, patch]);
    await set({ unitPriceFils: 15000 });
    check((await gate()) === 'free', '4: the price alone — still confirmed');
    await set({ qty: 2 });
    check((await gate()) === 'buyOk.err.mechanic', '3: the quantity changed — asked again');
    await until('the server knows', async () => (await part(seal)).ver > after.ver);
    // Without the mechanic, by a reason
    await page.locator('[data-pc-do="override"]').click();
    await page.locator('[data-pc-field="override"]').fill('The car is on the lift, the customer waits');
    await shot('8-override');
    await page.locator('[data-pc-go="override"]').click();
    const over = await until('the override', async () => ((await part(seal)).override ? part(seal) : 0));
    check((await gate()) === 'free' && !over.confs.some((c) => c.ver === over.ver), '9: ordered without him — allowed, not called confirmed');
    // Ordered, then something else came
    await page.evaluate(async (x) => {
      const { db } = await import('/src/db/db.ts');
      await db.items.update(x, { procurementStatus: 'ordered', orderedAt: new Date().toISOString(), partNumber: 'AB777-45C00' });
      await (await import('/src/services/sync/engine.ts')).syncNow();
    }, seal);
    await until('ordered', async () => (await part(seal)).buy === 'ordered');
    await page.locator('[data-pc-do="receive"]').click();
    await page.locator('[data-pc-receive] input[type=file]').first().setInputFiles(FIXTURE);
    await page.locator('[data-pc-field="partPn"]').fill('AB123-45C00');
    await page.locator('[data-pc-differs]').waitFor();
    await page.waitForTimeout(400);
    await shot('9-receive');
    await page.locator('[data-pc-go="receive"]').click();
    const got = await until('received', async () => ((await part(seal)).gots.length ? part(seal) : 0));
    check(got.gots[0].partPn === 'AB123-45C00' && got.proofs.some((x) => x.kind === 'box'), '6: what came is on record with its photo');
    await page.locator('[data-pc-issues]').waitFor();
    await page.locator('[data-part-card] .mantine-SegmentedControl-label').nth(1).click();
    await page.waitForTimeout(400);
    await page.locator('[data-pc-compare]').scrollIntoViewIfNeeded();
    await shot('10-compare');
    await page.locator('[data-part-card] .mantine-SegmentedControl-label').nth(2).click();
    await page.waitForTimeout(400);
    await shot('11-history');
    check((await page.locator('[data-pc-story] .pc-event').count()) === got.events.length, '10: the whole history is on the screen');
    // The paper, of the very events
    const pdf = await page.evaluate(async ([oid, pid]) => {
      const f = await (await import('/src/services/documents.ts')).partsReportPdf(oid, [pid]);
      return { name: f.filename, size: f.blob.size, bytes: [...new Uint8Array(await f.blob.arrayBuffer())] };
    }, [id, seal]);
    fs.writeFileSync(path.join(OUT, 'report.pdf'), Buffer.from(pdf.bytes));
    check(pdf.size > 5000 && /Parts confirmation/i.test(pdf.name), '14: the report is made: ' + pdf.name);
    // The device cannot rewrite it
    const forged = await page.evaluate(async (x) => {
      const { db } = await import('/src/db/db.ts');
      const p = await db.partChecks.get(x);
      await db.partChecks.put({ ...p, confs: [], events: [] });
      await (await import('/src/services/sync/engine.ts')).syncNow();
      return true;
    }, seal);
    check(forged && g.store.record('partChecks', seal).confs.length === 1, '7: a confirmation cannot be deleted from a device');
    // The figures
    await page.goto(BASE + '#/parts/checks');
    await page.locator('[data-stats-pin]').fill('6284');
    await page.locator('[data-stats-open]').click();
    await page.locator('[data-parts-stats]').or(page.locator('[data-parts-stats-gate]')).first().waitFor();
    await page.locator('[data-parts-stats]').waitFor({ timeout: 10000 });
    await page.locator('[data-stat="overrides"]').first().click();
    await page.locator('[data-stat-part]').first().waitFor();
    await page.waitForTimeout(300);
    await shot('12-stats');
    ok('the head’s figures open the very part');

    // Dark, then a PC
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => localStorage.setItem('mantine-color-scheme-value', 'dark'));
    await page.goto(BASE + '#/orders/' + id);
    await page.reload();
    await page.locator(`[data-pc-of="${seal}"]`).first().waitFor({ timeout: 9000 });
    await page.waitForTimeout(600);
    await shot('13-job-dark');
    await page.locator(`[data-pc-of="${seal}"]`).first().click();
    await page.locator('[data-part-card]').waitFor();
    await page.waitForTimeout(500);
    await shot('14-card-dark');
    const code = g.code();
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await desk.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
    const dp = await desk.newPage();
    errorsOf(dp, errors);
    await dp.goto(BASE + '#/settings');
    await dp.waitForTimeout(1500);
    await dp.evaluate(async ([url, c]) => {
      const e = await import('/src/services/sync/engine.ts');
      const p = await e.pairDevice(url, c, 'e2e PC');
      await e.finishPairing(p, 'take');
      await e.syncNow();
    }, [g.url, code]);
    await dp.goto(BASE + '#/orders/' + id);
    await dp.locator(`[data-pc-of="${seal}"]`).first().waitFor({ timeout: 9000 });
    await dp.waitForTimeout(700);
    await dp.screenshot({ path: path.join(OUT, '15-pc-job.png') });
    await dp.locator(`[data-pc-of="${seal}"]`).first().click();
    await dp.locator('[data-part-card]').waitFor();
    await dp.waitForTimeout(500);
    await dp.screenshot({ path: path.join(OUT, '16-pc-card.png') });
    ok('the same on the PC');
    if (errors.length) throw new Error('console: ' + [...new Set(errors)].slice(0, 5).join(' | '));
    ok('no errors in the console');
  } catch (e) {
    for (const [n, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: path.join(OUT, `fail-${n}.png`) }).catch(() => undefined);
    throw e;
  } finally {
    await browser.close();
    g.close();
  }
})().then(() => console.log('OK'), (e) => {
  console.error('FAIL', e.message);
  process.exitCode = 1;
});
