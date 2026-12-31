const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openJobTab } = require('./jobtab.cjs');
/*
 * v1.149 — the customer's card, «Сначала то, что сейчас» (the owner's choice №16, option 1): the car in the garage on top with the job's own next
 * step as one black button — a reminder of the quote, the payment, «come for it», the keys, a price; the tiles with a new job in one tap; the
 * debt once with «Принять»; the visits before in rows; everything about the customer under the pencil. A PC — all of it on one screen.
 *   node e2e/v1149.cjs [base]        ONLY=390ru|390en|320|desk|desken — one of them
 * Shots — test-results/v1149/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1149');
const SCREENS = [
  { name: '390ru', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
  { name: 'desken', w: 1920, h: 1080, lang: 'en', scheme: 'dark', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { undo: 'Отменить', call: 'Позвонить', job: 'Новый заказ', take: 'Принять', past: 'Прошлые визиты', remind: 'Напомнить о смете', collect: 'Позвать забрать', language: 'Язык документов', paying: 'Оплата' },
  en: { undo: 'Undo', call: 'Call', job: 'New job', take: 'Take', past: 'Past visits', remind: 'Remind about the quote', collect: 'Ask to pick up', language: 'Document language', paying: 'Payment' },
};
const failed = [];

async function launch() {
  for (const how of [{}, { executablePath: '/opt/pw-browsers/chromium' }, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** Invented people and cars: each stands at a step of its own. */
const seed = async () => {
  const { checkIn } = await import('/src/services/orders.ts');
  const { addItem, sendVersion } = await import('/src/services/estimate.ts');
  const { approveAll, leaveOnDebt, handOver } = await import('/src/services/flow.ts');
  const { quickInvoice, addPayment } = await import('/src/services/money.ts');
  const { setCover } = await import('/src/services/cover.ts');
  const { setOpeningBalances } = await import('/src/services/ledger.ts');
  const { db } = await import('/src/db/db.ts');
  await setOpeningBalances(100000, 0);
  const paint = async (colour) => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 800;
    const g = c.getContext('2d');
    g.fillStyle = '#c9ccd1';
    g.fillRect(0, 0, 1200, 800);
    g.fillStyle = '#8e9299';
    g.fillRect(0, 560, 1200, 240);
    g.fillStyle = colour;
    g.fillRect(180, 380, 840, 200);
    g.fillRect(360, 250, 460, 150);
    g.fillStyle = '#1c1c1e';
    for (const x of [340, 860]) g.beginPath(), g.arc(x, 590, 78, 0, 7), g.fill();
    return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
  };
  let n = 61000;
  const job = async (name, phone, more = {}) =>
    checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(++n) }, make: 'Toyota', model: 'Camry', year: 2019, name, phone, docLanguage: 'en', complaint: 'Service', arrivedNow: true, ...more });
  const line = (o, titleEn, unitPriceFils, kind = 'labor') => addItem(o.id, { kind, block: 'A', titleEn, unitPriceFils, vatRateBp: 500 });
  const days = (d) => new Date(Date.now() - d * 86400000).toISOString();
  /** A visit of long ago, paid (or left on credit). */
  const past = async (first, d, titles, sum, debt) => {
    const v = await db.vehicles.get(first.vehicleId);
    const o = await job(first.name, first.phone, { vehicleId: v.id, customerId: v.customerId, plate: v.plate, make: v.make, model: v.model });
    for (const t of titles) await line(o, t, sum);
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    if (debt) {
      await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils - debt });
      await leaveOnDebt(o.id, { amountFils: debt, dueDate: '2030-12-01', signature: new Blob(['sig'], { type: 'image/png' }) });
    } else {
      await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
      await handOver(o.id);
    }
    await db.orders.update(o.id, { createdAt: days(d), arrivedAt: days(d) });
    return o;
  };
  const who = async (name, phone, more) => ({ ...(await job(name, phone, more)), name, phone });

  // Omar: his only car waits for his «yes» — three visits before, one with a debt.
  const omar = await who('Omar Example', '+971500006101', { complaint: 'Knocking' });
  await db.customers.update(omar.customerId, { whatsapp: '+971500006101', notes: 'Prefers calls after 5 pm' });
  await setCover(omar.vehicleId, await paint('#b3261e'), omar.id);
  await line(omar, 'FRONT BRAKE PADS', 45000, 'part');
  await line(omar, 'BRAKE SERVICE', 20000);
  const owing = await past(omar, 40, ['AC COMPRESSOR REPLACEMENT', 'GAS REFILL', 'BELT'], 40000, 32000);
  await past(omar, 120, ['ENGINE OIL CHANGE'], 18000);
  await past(omar, 200, ['BATTERY REPLACEMENT'], 38000);
  await sendVersion(omar.id, { via: 'whatsapp' });

  // Lina: three cars here — one waits for a price (hers is the manager's move).
  const lina = await who('Lina Sample', '+971500006102', { model: 'Prado' });
  await line(lina, 'SHOCK ABSORBER', 60000, 'part');
  await approveAll(lina.id);
  const lina2 = await job('Lina Sample', '+971500006102', { make: 'Kia', model: 'Rio' });
  await line(lina2, 'WATER PUMP', 0, 'part');
  const lina3 = await job('Lina Sample', '+971500006102', { make: 'Mercedes-Benz', model: 'GLE 53 AMG Coupe' });
  await line(lina3, 'WHEEL ALIGNMENT', 15000);
  await sendVersion(lina3.id, { via: 'whatsapp' });

  // Adam: invoiced, unpaid. Sara: paid, still here. Hugo: nobody here, a debt. Nina: booked. Fatima: priced, not told.
  const adam = await who('Adam Demo', '+971500006103');
  await line(adam, 'STARTER REPAIR', 30000);
  await approveAll(adam.id);
  await quickInvoice(adam.id);
  const sara = await who('Sara Demo', '+971500006104');
  await line(sara, 'OIL CHANGE', 20000);
  await approveAll(sara.id);
  const si = await quickInvoice(sara.id);
  await addPayment(sara.id, { kind: 'payment', method: 'cash', amountFils: si.totalFils });
  const hugoFirst = await who('Hugo Demo', '+971500006105', { make: 'Nissan', model: 'Patrol' });
  await line(hugoFirst, 'GEARBOX REPAIR', 150000);
  await approveAll(hugoFirst.id);
  const hi = await quickInvoice(hugoFirst.id);
  await leaveOnDebt(hugoFirst.id, { amountFils: hi.totalFils, dueDate: '2026-11-01', signature: new Blob(['sig'], { type: 'image/png' }) });
  await db.orders.update(hugoFirst.id, { createdAt: days(75), arrivedAt: days(75) });
  const nina = await who('Nina Demo', '+971500006106', { arrivedNow: false, bookedFor: new Date().toISOString() });
  const fatima = await who('Fatima Demo', '+971500006107');
  await line(fatima, 'SUSPENSION REPAIR', 70000);

  // A company with twelve cars of one model: ten visits before, five here.
  const fleet = await who('TEST FLEET LLC', '+971500006108', { make: 'Nissan', model: 'Urvan' });
  await db.customers.update(fleet.customerId, { type: 'company', companyName: 'TEST FLEET LLC', name: 'Dispatcher' });
  const here = [fleet];
  for (let k = 0; k < 4; k++) here.push(await job('Dispatcher', '+971500006108', { make: 'Nissan', model: 'Urvan' }));
  for (const o of here.slice(0, 3)) await line(o, 'BRAKE SERVICE', 25000);
  for (let k = 0; k < 10; k++) {
    const o = await job('Dispatcher', '+971500006108', { make: 'Nissan', model: 'Urvan' });
    await line(o, 'CLUTCH REPLACEMENT', 40000);
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
    await handOver(o.id);
    await db.orders.update(o.id, { createdAt: days(20 + k), arrivedAt: days(20 + k) });
  }
  // v1.154.1. Rania: a quote with her, then a line more. Tariq: his car left with the original, the copy is paid. Yara: here two months ago,
  // then booked and never came (put in the archive). Kamal: two jobs on credit in one month.
  const rania = await who('Rania Demo', '+971500006109', { make: 'Kia', model: 'Rio' });
  await line(rania, 'BRAKE SERVICE', 20000);
  await sendVersion(rania.id, { via: 'whatsapp' });
  const raniaLine = await line(rania, 'WHEEL BEARING', 0);
  const paidOff = async (o) => {
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
  };
  const { duplicateJob } = await import('/src/services/jobCopy.ts');
  const { archiveJob } = await import('/src/services/flow.ts');
  const tariq = await who('Tariq Demo', '+971500006110', { make: 'Kia', model: 'Rio' });
  await line(tariq, 'BRAKE SERVICE', 20000);
  const copy = await duplicateJob(tariq.id);
  await paidOff(tariq);
  await handOver(tariq.id);
  await paidOff(copy);
  const yara = await who('Yara Demo', '+971500006111', { make: 'Kia', model: 'Rio' });
  await line(yara, 'BRAKE SERVICE', 50000);
  await paidOff(yara);
  await handOver(yara.id);
  await db.orders.update(yara.id, { createdAt: days(60), arrivedAt: days(60) });
  const yv = await db.vehicles.get(yara.vehicleId);
  const noShow = await job('Yara Demo', '+971500006111', { vehicleId: yv.id, customerId: yv.customerId, plate: yv.plate, make: 'Kia', model: 'Rio', complaint: 'Noise', arrivedNow: false, bookedFor: new Date().toISOString() });
  await archiveJob(noShow.id, true);
  const onCredit = async (o, sum) => {
    await line(o, 'BRAKE SERVICE', sum);
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await leaveOnDebt(o.id, { amountFils: inv.totalFils, dueDate: '2030-12-01', signature: new Blob(['sig'], { type: 'image/png' }) });
  };
  const kamal = await who('Kamal Demo', '+971500006112', { make: 'Kia', model: 'Rio' });
  await onCredit(kamal, 70000);
  const kamal2 = await job('Kamal Demo', '+971500006112', { make: 'Kia', model: 'Cerato' });
  await onCredit(kamal2, 30000);
  // Salem: three jobs on credit in one month. Zaid: his car was here two months ago and went away, the job put in the archive.
  const salem = await who('Salem Demo', '+971500006113', { make: 'Kia', model: 'Rio' });
  await onCredit(salem, 70000);
  for (const [model, sum] of [['Cerato', 30000], ['Picanto', 10000]]) await onCredit(await job('Salem Demo', '+971500006113', { make: 'Kia', model }), sum);
  const zaid = await who('Zaid Demo', '+971500006114', { make: 'Kia', model: 'Rio' });
  await line(zaid, 'BRAKE SERVICE', 50000);
  await approveAll(zaid.id);
  await db.orders.update(zaid.id, { createdAt: days(60), arrivedAt: days(60) });
  await (await import('/src/services/flow.ts')).setBoardStatus([zaid.id], 'request');
  await archiveJob(zaid.id, true);
  // Dana: a quote of three lines, one refused since. Basim: three jobs on credit in one month and a car here with 357.00 due.
  const dana = await who('Dana Demo', '+971500006115', { make: 'Kia', model: 'Rio' });
  await line(dana, 'BRAKE SERVICE', 20000);
  const box = await line(dana, 'GEARBOX REPAIR', 210000);
  await sendVersion(dana.id, { via: 'whatsapp' });
  await (await import('/src/services/flow.ts')).answerLines([box.id], 'decline');
  const basim = await who('Basim Demo', '+971500006116', { make: 'Kia', model: 'Rio' });
  await onCredit(basim, 70000);
  for (const [model, sum] of [['Cerato', 30000], ['Picanto', 10000]]) await onCredit(await job('Basim Demo', '+971500006116', { make: 'Kia', model }), sum);
  const basimHere = await job('Basim Demo', '+971500006116', { make: 'Kia', model: 'Sorento' });
  await line(basimHere, 'OIL CHANGE', 34000);
  await approveAll(basimHere.id);
  const pick = (o) => ({ id: o.id, c: o.customerId, v: o.vehicleId });
  return { dana: pick(dana), basim: pick(basim), basimHere: basimHere.id, salem: pick(salem), zaid: pick(zaid), rania: pick(rania), raniaLine: raniaLine.id, tariq: pick(tariq), copy: copy.id, yara: pick(yara), noShow: noShow.id, kamal: pick(kamal), kamal2: kamal2.id, omar: pick(omar), owing: owing.id, lina: pick(lina), lina2: lina2.id, lina3: lina3.id, adam: pick(adam), sara: pick(sara), hugo: pick(hugoFirst), nina: pick(nina), fatima: pick(fatima), fleet: pick(fleet), fleetCars: await db.vehicles.where('customerId').equals(fleet.customerId).count() };
};

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', timezoneId: 'Asia/Dubai', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    if (!location.protocol.startsWith('http')) return;
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787|WebSocket|EventSource/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n, fullPage) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`), fullPage: !!fullPage });
  const text = async (loc) => (await loc.innerText()).replace(/\u00a0/g, ' ');
  const top = () => (S.desk ? page.locator('main, #root').first() : page.locator('.screen[data-role="top"]'));
  const open = async (hash) => {
    await page.goto('about:blank');
    await page.goto(BASE + hash);
    await wait(900);
  };
  const row = (t, id) => page.evaluate(async ([a, b]) => (await import('/src/db/db.ts')).db[a].get(b), [t, id]);
  const pays = (id) => page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.payments.where('orderId').equals(x).toArray()).filter((p) => !p.voidedAt).map((p) => p.amountFils), id);
  const until = async (fn) => {
    for (let k = 0; k < 50; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  const step = () => page.locator('[data-next-step]:visible').first();
  const stepIs = (s) => until(async () => (await step().count()) > 0 && (await step().getAttribute('data-next-step')) === s);
  const esc = async () => {
    await page.keyboard.press('Escape');
    await wait(500);
  };
  /** What a finger meets on the card: nothing wider than the screen, nothing cut, nothing under 44 px. */
  const fits = async (where) => {
    const bad = await page.evaluate((desk) => {
      const root = document.querySelector('.cust-top');
      const all = [...(root?.closest('.screen-scroll') ?? root ?? document.body).querySelectorAll('.cust-top button, .cust-top a, .cust-visits .list-row, [data-all-jobs], .cust-top .list-row')].filter((e) => e.offsetParent);
      const out = [];
      if (document.documentElement.scrollWidth > innerWidth) out.push('page wide');
      for (const e of all) {
        const r = e.getBoundingClientRect();
        if (r.left < -1 || r.right > innerWidth + 1) out.push(`out ${e.className}`);
        if (!desk && (r.height < 44 || r.width < 44)) out.push(`small ${e.className} ${r.width}x${r.height}`);
      }
      for (const e of document.querySelectorAll('.cust-top .mantine-Button-label, .contact-tile span, .cust-now-name, .cust-owes-words')) if (e.offsetParent && e.scrollWidth > e.clientWidth + 1) out.push(`cut ${e.className} ${e.textContent}`);
      return out;
    }, !!S.desk);
    check(!bad.length, `${where}: all of it fits, nothing cut, nothing under 44 px`, bad);
  };
  try {
    await page.goto(BASE + '#/');
    await wait(2000);
    const s = await page.evaluate(seed);

    // 1. Omar: the car in the garage first, its step as in the job; the debt once; the visits in rows.
    await open(`#/customers/${s.omar.c}`);
    await stepIs('remind');
    await wait(900);
    await shot('1-now');
    const box = async (sel) => (await page.locator(`${sel}:visible`).first().boundingBox())?.y ?? -1;
    const ys = [await box('[data-customer-now]'), await box('.cust-top .contact-tiles'), await box('[data-customer-owes]'), await box('.cust-visits')];
    check(ys.every((y) => y >= 0) && (S.desk ? ys[0] < ys[1] && ys[1] < ys[2] : ys.every((y, i) => !i || y > ys[i - 1])), 'the car here, the tiles, the debt, the visits — in this order', ys);
    if (!S.desk) check((await box('[data-next-step]')) < S.h - 60, 'the black button is on the first screen');
    const card = await text(page.locator('[data-customer-now]:visible'));
    check(card.includes('Toyota Camry') && card.includes('682.50') && card.includes(w.remind) && /61001/.test(card), 'its name, sum, number and «remind»', card);
    check((await page.locator('[data-customer-now] .cust-band img:visible').count()) > 0, 'its photo');
    const owes = await text(page.locator('[data-customer-owes]:visible'));
    check(owes.includes('320.00') && owes.includes(w.take), 'the debt with «Принять»', owes);
    const rows = page.locator('.cust-visits .list-row:visible');
    check((await rows.count()) === 3, 'three visits before, the one of now is not among them', await rows.count());
    const r1 = await text(rows.first());
    check(/COMPRESSOR/i.test(r1) && r1.includes('+2') && r1.includes('1,260.00') && r1.includes('320.00') && r1.includes('Camry'), 'a visit: what was done, when, the car, the sum, the debt', r1);
    check((await page.locator('.kpi-three').count()) === 0 || !(await text(page.locator('.kpi-three:visible').first())).includes('320.00'), 'the debt is not said twice');
    check((await page.locator('.cust-visits [data-visit-debt]:visible').count()) === 1, 'the debt only where there is one');
    await fits('one car');
    if (S.desk) check((await page.locator('.kpi-three:visible').count()) === 1 && (await page.locator('[data-customer-wa-group]').count()) >= 0 && (await text(top())).includes(w.language), 'a PC: the facts beside it, nothing hidden');
    else check(!(await text(top())).includes(w.language) && (await page.locator('.kpi-three:visible').count()) === 0, 'a phone: the facts are not here');

    // «Напомнить» — «Проверить и отправить», the words of the job's own reminder; nothing sent by itself.
    const msgs = () => page.evaluate(async () => (await import('/src/db/db.ts')).db.messages.count());
    const before = await msgs();
    await press(step());
    const words = page.locator('[data-send-words]:visible');
    await words.waitFor();
    await wait(500);
    const said = (await words.evaluate((e) => (e.matches('textarea') ? e : e.querySelector('textarea'))?.value ?? e.value)) ?? '';
    check(/682\.50/.test(said) && /Camry/.test(said), 'the reminder waits to be checked', said);
    check((await msgs()) === before, 'nothing went by itself');
    await shot('2-remind');
    await esc();

    // The debt taken from here.
    await press(page.locator('[data-take-debt]:visible'));
    const save = page.locator('[data-entry-save]:visible');
    await save.waitFor();
    await wait(600);
    await shot('3-debt');
    check((await text(page.locator('[role="dialog"]:visible').last())).includes('Omar Example'), 'the payment knows who pays');
    await press(save);
    check(await until(async () => (await pays(s.owing)).includes(32000)), 'the money is in the base', await pays(s.owing));
    check(await until(async () => !(await page.locator('[data-customer-owes]:visible').count())), 'paid — the row is gone');
    await wait(500);

    // A new job in one tap: his only car is in it.
    await press(page.locator('[data-new-job]:visible'));
    check(await until(async () => page.url().includes(`/orders/new?vehicleId=${s.omar.v}`)), 'a new job — with his car', page.url());
    await wait(900);
    await shot('4-new-job');
    check((await text(top())).includes('61001') || (await page.locator('input:visible').evaluateAll((l) => l.map((x) => x.value).join(' '))).includes('61001'), 'the car stands in the form');

    // The tap on the car — its job.
    await open(`#/customers/${s.omar.c}`);
    await press(page.locator('[data-customer-now] .cust-now-open:visible'));
    check(await until(async () => page.url().includes(`/orders/${s.omar.id}`)), 'the car opens its job');

    // 2. Under the pencil: everything about the customer.
    await open(`#/customers/${s.omar.c}`);
    if (!S.desk) {
      await press(page.locator('[data-customer-about]:visible'));
      await page.locator('[data-about]:visible').waitFor();
      await wait(900);
      await shot('5-about');
      const about = await text(page.locator('[data-about]:visible'));
      check(about.includes('+971 50') && about.includes(w.language) && about.includes('Camry'), 'the phone, the language, the car', about.slice(0, 200));
      check((await page.locator('.kpi-three:visible').count()) === 1, 'visits, invoiced');
      await page.locator('[data-about]:visible').evaluate((e) => e.closest('.screen-scroll')?.scrollTo(0, 99999));
      await wait(500);
      await shot('6-about-end');
      await press(page.locator('[data-edit]:visible'));
      await page.locator('[role="dialog"]:visible').waitFor();
      check(true, 'and its pencil edits him');
      await esc();
    } else {
      await press(page.locator('[data-edit]:visible').first());
      await page.locator('[role="dialog"]:visible').waitFor();
      check(true, 'the pencil edits him');
      await esc();
      await open(`#/customers/${s.omar.c}/about`);
      check(await until(async () => !page.url().includes('/about')), 'a PC has no second page');
    }

    // 3. Several cars here: the manager's move on top, the others a row each; a new job asks which car.
    await open(`#/customers/${s.lina.c}`);
    check(await stepIs('price'), 'the one without a price is on top', await step().getAttribute('data-next-step'));
    await wait(700);
    await shot('7-three-cars');
    check((await page.locator('[data-now-row]:visible').count()) === 2 && (await page.locator('[data-next-step]:visible').count()) === 1, 'the other two in rows, one black button');
    await fits('three cars');
    await press(step());
    check(await until(async () => page.url().includes(`/orders/${s.lina2}`) && (await page.locator('[role="dialog"]:visible').count()) > 0), 'the job opens at the price');
    await wait(600);
    await shot('8-price');
    await open(`#/customers/${s.lina.c}`);
    await press(page.locator('[data-new-job]:visible'));
    check(await until(async () => page.url().includes(`customerId=${s.lina.c}`)), 'several cars — which one is asked');
    await page.locator('[data-own-cars]:visible').first().waitFor();

    // 4. Paid from the card: the invoice's money in the base, then «come for it», then the keys — each with its own way back.
    await open(`#/customers/${s.adam.c}`);
    check(await stepIs('pay'), 'invoiced — «Оплата»');
    await press(step());
    await page.locator('[data-pay-title]:visible').waitFor();
    await wait(600);
    await shot('9-pay');
    await press(page.locator('[data-pay-save]:visible'));
    check(await until(async () => (await pays(s.adam.id)).includes(31500)), 'the payment is in the base', await pays(s.adam.id));

    await open(`#/customers/${s.sara.c}`);
    check(await stepIs('collect'), 'paid and still here — «Позвать забрать»');
    await wait(600);
    await shot('10-collect');
    await press(step());
    await words.waitFor();
    await wait(400);
    await shot('11-pickup');
    await esc();
    await page.evaluate(async ([o, c]) => (await import('/src/services/messages.ts')).logMessage({ orderId: o, customerId: c, channel: 'whatsapp', template: 'pickUp', language: 'en', text: 'ready' }), [s.sara.id, s.sara.c]);
    check(await stepIs('handOver'), 'told — the keys are next');
    await press(step());
    check(await until(async () => (await row('orders', s.sara.id)).stage === 'closed'), 'handed over', (await row('orders', s.sara.id)).stage);
    await page.locator('[data-customer-last]:visible').waitFor();
    check(true, 'nobody here — the last visit in its place');
    await press(page.getByRole('button', { name: w.undo, exact: true }).first());
    check(await until(async () => (await row('orders', s.sara.id)).stage !== 'closed'), '«Отменить» — it is here again');

    // 5. A booked one comes; a priced one goes to the customer.
    await open(`#/customers/${s.nina.c}`);
    check(await stepIs('arrived'), 'booked — «Приехал»');
    await press(step());
    check(await until(async () => (await row('orders', s.nina.id)).stage === 'diagnostics'), 'came');
    await press(page.getByRole('button', { name: w.undo, exact: true }).first());
    check(await until(async () => (await row('orders', s.nina.id)).stage === 'booked'), '«Отменить» — booked again');
    await wait(400);
    await press(step());
    check(await stepIs('add'), 'here — its first line');
    // (a second tap at once in the same place is a double tap's — ui/tapGuard.ts)
    await wait(900);
    await press(step());
    check(await until(async () => page.url().includes(`/orders/${s.nina.id}`) && (await page.locator('[role="dialog"]:visible, .add-sheet:visible, [data-add-line]:visible').count()) > 0), 'the job opens at a new line');
    await wait(500);
    await shot('12-add');
    await open(`#/customers/${s.fatima.c}`);
    check(await stepIs('toClient'), 'priced — «Клиенту»');
    await press(step());
    await words.waitFor();
    check(/735\.00/.test(await words.evaluate((e) => (e.matches('textarea') ? e : e.querySelector('textarea'))?.value ?? '')) || (await page.locator('[data-send-file]:visible').count()) > 0, 'the job opens with its quote to check');
    await wait(400);
    await shot('13-quote');

    // 6. Nobody here: the debt and the last visit first, no black button.
    await open(`#/customers/${s.hugo.c}`);
    await page.locator('[data-customer-last]:visible').waitFor();
    await wait(600);
    await shot('14-nobody');
    check((await page.locator('[data-next-step]:visible').count()) === 0 && (await box('[data-customer-owes]')) < (await box('[data-customer-last]')), 'the debt, then the last visit; nothing to press for him');
    await fits('nobody here');

    // 7. The company: what is now, then the visits (eight, «Все»), then its cars.
    await open(`#/customers/${s.fleet.c}`);
    await page.locator('[data-all-jobs]:visible').waitFor();
    await wait(700);
    await shot('15-company');
    check((await rows.count()) === 8 && (await page.locator('[data-now-row]:visible').count()) === 4, 'four more here, eight visits', [await rows.count(), await page.locator('[data-now-row]:visible').count()]);
    check((await page.locator('.cust-visits .plate:visible, .cust-visits [class*="plate"]:visible').count()) >= 8, 'one model — told by the plates');
    await fits('a company');
    await press(page.locator('[data-all-jobs]:visible'));
    check(await until(async () => (await rows.count()) === 10), '«Все» — the ten');
    await wait(300);
    await shot('16-company-all', S.desk);
    check((await page.locator('[data-route^="/vehicles/"]:visible').count()) > 0, 'its cars are here');

    // 8. v1.154.1: something new beside the quote she has — its price, then the new quote; never a reminder of the old sum.
    await open(`#/customers/${s.rania.c}`);
    check(await stepIs('price'), 'a new line without a price — the price, not «remind»', await step().getAttribute('data-next-step'));
    await page.evaluate(async (id) => (await import('/src/db/db.ts')).db.items.update(id, { unitPriceFils: 30000 }), s.raniaLine);
    check(await stepIs('toClient'), 'priced — the new quote, not a call for a «yes» to 210.00', await step().getAttribute('data-next-step'));
    await wait(500);
    await shot('17-new-line');
    const stepSays = await text(step());
    check(stepSays.includes('525.00') && !stepSays.includes(w.remind), 'with the whole sum', stepSays);
    await press(step());
    await words.waitFor();
    check(await until(async () => page.url().includes(`/orders/${s.rania.id}`)), 'it is sent from the job');
    const asks = await words.evaluate((e) => (e.matches('textarea') ? e : e.querySelector('textarea'))?.value ?? '');
    check(/525\.00/.test(asks) && (await page.locator('[role="dialog"]:visible').count()) > 0, 'the whole quote to check', asks);
    await wait(400);
    await shot('18-new-quote');
    await esc();

    // 9. The car left with the original: he is not called to come for it — its copy is closed by the keys.
    await open(`#/customers/${s.tariq.c}`);
    check(await stepIs('handOver'), 'the car is gone — no «Позвать забрать»', await step().getAttribute('data-next-step'));
    await wait(500);
    await shot('19-copy-gone');
    await press(step());
    check(await until(async () => (await row('orders', s.copy)).stage === 'closed'), 'the copy is closed');

    // 10. The last visit is one the car came for; the booking it never came for — a row that says so.
    await open(`#/customers/${s.yara.c}`);
    await page.locator('[data-customer-last]:visible').waitFor();
    await wait(600);
    await shot('20-last-visit');
    check((await page.locator('[data-customer-last]:visible').getAttribute('data-customer-last')) === s.yara.id && (await text(page.locator('[data-customer-last]:visible'))).includes('525.00'), 'the last visit — the one two months ago');
    check((await rows.count()) === 1 && (await page.locator(`[data-visit="${s.noShow}"] .cust-visit-state:visible`).count()) === 1, 'the booking — a row with its status', await rows.allInnerTexts());

    // 11. «Принять»: the month's jobs stand picked; one taken off — the sum goes with it, and only the other is paid.
    await open(`#/customers/${s.kamal.c}`);
    await press(page.locator('[data-take-debt]:visible'));
    await save.waitFor();
    await wait(700);
    const jobs = page.locator('[role="dialog"]:visible .choice-card:has([data-debt-job])');
    const picked = () => page.locator('[role="dialog"]:visible .choice-card[data-active="true"]:has([data-debt-job])').count();
    check((await text(save)).includes('1,050.00') && (await jobs.count()) === 2 && (await picked()) === 2, 'the whole month: 1,050.00, both its jobs picked', [await text(save), await jobs.count(), await picked()]);
    await press(jobs.filter({ hasText: 'Cerato' }));
    check(await until(async () => (await text(save)).includes('735.00')), 'one taken off — the sum goes with it', await text(save));
    await shot('21-one-job');
    await press(save);
    check(await until(async () => (await pays(s.kamal.id)).includes(73500)), 'the one picked is paid', await pays(s.kamal.id));
    check(!(await pays(s.kamal2)).length && (await until(async () => (await text(page.locator('[data-customer-owes]:visible'))).includes('315.00'))), 'the other is still owed', await pays(s.kamal2));

    // 12. «Приход» twice in a row on one page: each time the sum is for the jobs picked — the sheet does not remember the last one's sum.
    await open(`#/customers/${s.salem.c}${S.desk ? '' : '/about'}`);
    const income = page.locator('[data-linked-money]:visible button').last();
    const owed = (n, sum) => until(async () => (await jobs.count()) === n && (await picked()) === n && (await text(save)).includes(sum));
    const off = (words) => press(jobs.filter({ hasText: words }));
    const recorded = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.incomes.where('customerId').equals(id).toArray()).map((i) => i.amountFils).sort((a, b) => a - b), s.salem.c);
    await press(income);
    check(await owed(3, '1,155.00'), 'the first: all three picked', [await picked(), await text(save)]);
    await off('Rio');
    await off('Cerato');
    check(await until(async () => (await text(save)).includes('105.00')), 'two taken off — 105.00', await text(save));
    await press(save);
    check(await until(async () => (await recorded()).join() === '10500'), 'recorded', await recorded());
    await page.getByRole('dialog').first().waitFor({ state: 'detached' });
    await wait(900);
    await press(income);
    check(await owed(2, '1,050.00'), 'the second: both left are picked', [await picked(), await jobs.count(), await text(save)]);
    await wait(400);
    await shot('22-second-income');
    await off('Rio');
    check(await until(async () => (await text(save)).includes('315.00')), 'one taken off — 315.00', await text(save));
    await press(save);
    check(await until(async () => (await recorded()).join() === '10500,31500') && (await pays(s.salem.id)).length === 0, 'only the one picked is paid', [await recorded(), await pays(s.salem.id)]);
    await page.getByRole('dialog').first().waitFor({ state: 'detached' });
    await wait(900);
    // A sum typed stays his own; the customer taken off, the app's offer goes with him.
    await press(income);
    check(await owed(1, '735.00'), 'the third: the last one', await text(save));
    await press(page.locator('[role="dialog"]:visible .debt-pick button').first());
    check(await until(async () => !/\d/.test(await text(save))), 'the customer taken off — his sum goes too', await text(save));
    await esc();

    // 13. The car came, went away («Машины нет») and its job is in the archive: that was a visit — here and in the next job.
    await open(`#/customers/${s.zaid.c}`);
    await page.locator('[data-customer-last]:visible').waitFor();
    await wait(400);
    await shot('23-came-and-went');
    check((await page.locator('[data-customer-last]:visible').getAttribute('data-customer-last')) === s.zaid.id, 'the last visit — the one two months ago');
    const again = await page.evaluate(async (v) => {
      const { db } = await import('/src/db/db.ts');
      const car = await db.vehicles.get(v);
      return (await (await import('/src/services/orders.ts')).createOrder({ customerId: car.customerId, vehicleId: v, complaint: 'Noise', arrivedNow: true })).id;
    }, s.zaid.v);
    await open(`#/orders/${again}`);
    await openJobTab(page, 'car');
    await page.locator(`[data-route="/orders/${s.zaid.id}"]:visible`).first().waitFor();
    if (!S.desk) check(await until(async () => /1/.test(await text(page.locator('[data-car-row="history"]:visible').last()))), '«История машины · 1 визит»', await text(page.locator('[data-car-row="history"]:visible').last()));
    await wait(300);
    await shot('24-next-job');

    // 14. A line of the quote refused: the reminder and the card name what is left — 210.00, not the 2,415.00 that went.
    await open(`#/customers/${s.dana.c}`);
    check(await stepIs('remind'), 'the rest still waits for her', await step().getAttribute('data-next-step'));
    const left = await text(page.locator('[data-customer-now]:visible'));
    check(left.includes('210.00') && !left.includes('2,415'), 'the card: what is left', left);
    await press(step());
    await words.waitFor();
    await wait(500);
    const asked = await words.evaluate((e) => (e.matches('textarea') ? e : e.querySelector('textarea'))?.value ?? '');
    check(/\b210\.00/.test(asked) && !/2,415/.test(asked), 'the reminder: the same sum', asked);
    await shot('25-refused-line');
    await esc();

    // 15. A sum typed stays his own though it is just what one job owes: 735.00, then the second job picked — not 1,050.00.
    const sheetJobs = async (...names) => {
      for (const n of names) await press(jobs.filter({ hasText: n }));
      await wait(300);
    };
    const amount = page.locator('[role="dialog"]:visible input[inputmode="decimal"]').first();
    await open(`#/customers/${s.basim.c}${S.desk ? '' : '/about'}`);
    await press(income);
    check(await owed(3, '1,155.00'), 'all three picked, 1,155.00 offered', await text(save));
    await amount.fill('735');
    await sheetJobs('Cerato', 'Picanto');
    check((await picked()) === 1 && (await text(save)).includes('735.00'), 'typed 735.00, the job of 735.00 picked', [await picked(), await text(save)]);
    await sheetJobs('Cerato');
    check((await picked()) === 2 && (await text(save)).includes('735.00'), 'one more picked — the typed sum stays', [await picked(), await text(save)]);
    await shot('26-own-sum');
    await esc();

    // 16. A job in the garage with 357.00 due: its switch off, «Оплата долга» — the sum is what is picked there, not the job's.
    await open(`#/orders/${s.basimHere}`);
    await press(page.locator('.job-tabs [data-tab="expenses"]:visible').first());
    await press(page.locator('[data-job-money-add="in"]:visible'));
    check(await until(async () => (await text(save)).includes('357.00')), 'the job: 357.00 offered', await text(save));
    const paysJob = page.locator('[data-entry-pays-job]:visible label').first();
    await press(paysJob);
    await press(page.locator('[data-income="debt"]:visible'));
    await wait(400);
    if (await page.locator('[role="dialog"]:visible [data-debtor]').count()) await press(page.locator(`[role="dialog"]:visible [data-debtor="${s.basim.c}"]`));
    check(await until(async () => (await jobs.count()) === 3 && !/\d/.test(await text(save))), '«Оплата долга»: nothing picked — no sum', await text(save));
    await sheetJobs('Rio');
    check((await text(save)).includes('735.00'), 'one picked — 735.00', await text(save));
    await sheetJobs('Cerato');
    check((await text(save)).includes('1,050.00'), 'two — 1,050.00', await text(save));
    await shot('27-debt-from-job');
    // Back to the job's own payment — its own sum, and the debts are not picked any more.
    await press(page.locator('[data-income="service"]:visible'));
    await press(paysJob);
    check(await until(async () => (await text(save)).includes('357.00')), 'the switch on again — the job’s 357.00', await text(save));
    await esc();
  } catch (e) {
    failed.push(`[${S.name}] ${e.message}`);
    say.push(`✗ [${S.name}] ${e.message}`);
    await shot('error').catch(() => undefined);
  }
  check(!errors.length, 'no errors in the console', errors);
  await ctx.close();
  console.log(say.join('\n'));
}

/** v1.154.1: «Зам» of a quote silent for three days — a reminder; with something new in the job since — the job, where the new quote is sent. */
async function zam(browser, S) {
  const w = { ru: ['Напомнить клиенту', 'Открыть заказ', 'Отправьте новую смету'], en: ['Remind the customer', 'Open the job', 'Send a new quote'] }[S.lang];
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', timezoneId: 'Asia/Dubai', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.zamVoice', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const check = (is, m, info) => {
    console.log(`${is ? '✓' : '✗'} [${S.name} zam] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name} zam] ${m}`);
  };
  try {
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1500);
    const id = await page.evaluate(async () => {
      const { runAt } = await import('/src/domain/dates.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, sendVersion } = await import('/src/services/estimate.ts');
      const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
      const o = await runAt(ago(3), () => checkIn({ plate: { emirate: 'DXB', code: 'K', number: '61990' }, make: 'Kia', model: 'Rio', name: 'Rania Demo', phone: '+971500006109', docLanguage: 'en', complaint: 'Noise', arrivedNow: true }));
      await runAt(ago(3), async () => {
        await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE SERVICE', unitPriceFils: 20000, vatRateBp: 500 });
        await sendVersion(o.id, { via: 'whatsapp' });
      });
      return o.id;
    });
    const main = page.locator('[data-zam-main]:visible').first();
    const open = async () => {
      await page.goto('about:blank');
      await page.goto(BASE + '#/todo');
      await main.waitFor();
      await page.waitForTimeout(700);
    };
    await open();
    check((await main.innerText()).includes(w[0]), 'silent — a reminder', await main.innerText());
    await page.evaluate(async (o) => (await import('/src/services/estimate.ts')).addItem(o, { kind: 'labor', block: 'A', titleEn: 'WHEEL BEARING', unitPriceFils: 30000, vatRateBp: 500 }), id);
    await open();
    const said = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
    check((await main.innerText()).includes(w[1]) && said.includes(w[2]), 'something new since — the job, not a call for a «yes» to the old sum', [await main.innerText(), said.slice(0, 300)]);
    await page.screenshot({ path: path.join(OUT, `${S.name}-22-zam.png`) });
    await (S.desk ? main.click() : main.tap());
    await page.waitForFunction((x) => location.hash.includes(`/orders/${x}`), id);
    check(true, 'and it leads there');
  } catch (e) {
    check(false, e.message);
  }
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) await screen(browser, S);
  for (const S of SCREENS.filter((x) => ['390ru', '390en', 'desk'].includes(x.name))) await zam(browser, S);
  await browser.close();
  console.log(failed.length ? `\nFAILED: ${failed.length}` : '\nall passed');
  process.exit(failed.length ? 1 : 0);
})();
