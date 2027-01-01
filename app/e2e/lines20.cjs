const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.95 — the twenty scenarios of the line-items brief (18/12), walked in a browser on made-up data only (a fresh browser
 * storage; no garage server, no WhatsApp): a phone 390×844 with touch, and a PC 1440×900 by keyboard alone.
 *  1 fifteen parts in a row without prices · 2 «FRONT SHOCK ABSORBER LEFT & RIGHT × 2» — the count once · 3 the quantity 2 → 3 ·
 *  4 a cost of 100 — the 30 % markup · 5 a price typed by hand stays · 6 the VAT modes and the discounts · 7 fifteen prices in a
 *  row · 8 card to card, nothing lost · 9 the offers, with and without · 10 a job of 50 and of 100 lines · 11 long names, part
 *  numbers, big prices, fractions · 12 the phone's keyboard up (its height taken off the window — an emulation) · 13 a PC
 *  without a mouse · 14 closing with something typed · 15 a locked job · 16 a quote agreed and one sent · 17 the app opened
 *  again · 18 no network · 19 the microphone never by itself · 20 Russian and English, light and dark.
 * Each scenario says ok / FAIL with what it found; times are Chromium's on this computer (no CPU slowdown — e2e/addline.cjs
 * measures at a phone's speed). Screenshots — test-results/lines20/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/lines20.cjs [scenarios, e.g. 1,2,13]
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'lines20');
fs.mkdirSync(OUT, { recursive: true });
const ONLY = (process.argv[2] || '').split(',').filter(Boolean).map(Number);
const wants = (n) => !ONLY.length || ONLY.includes(n);

const PARTS = ['FRONT BRAKE PADS', 'REAR BRAKE PADS', 'AIR FILTER', 'CABIN FILTER', 'SPARK PLUG', 'IGNITION COIL', 'WATER PUMP', 'THERMOSTAT', 'RADIATOR HOSE UPPER', 'FAN BELT', 'ENGINE MOUNT', 'WIPER BLADE', 'HEADLIGHT BULB', 'DOOR HANDLE', 'SIDE MIRROR GLASS'];

async function launch() {
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel, args } : { args });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

const results = [];
const problems = [];
function check(ok, what) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) problems.push(what);
  return ok;
}
const nbsp = (s) => String(s ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};

async function device(browser, phone, { scheme = 'light' } = {}) {
  const ctx = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, colorScheme: scheme, permissions: ['microphone'] }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU', colorScheme: scheme, permissions: ['microphone'] },
  );
  await ctx.addInitScript((s) => {
    localStorage.setItem('mygarage.feedback', '0');
    if (!localStorage.getItem('mygarage.scheme')) localStorage.setItem('mygarage.scheme', s);
    // How often the microphone was asked for (never, until a button asks).
    window.__mic = 0;
    const md = navigator.mediaDevices;
    if (md && md.getUserMedia) {
      const real = md.getUserMedia.bind(md);
      md.getUserMedia = (c) => {
        window.__mic += 1;
        return real(c);
      };
    }
  }, scheme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket|ERR_INTERNET_DISCONNECTED|net::/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 240)}`));
  const away = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:')) away.push(u);
  });
  const top = (sel) => (phone ? page.locator(`.screen[data-role="top"] ${sel}`) : page.locator(`.desk-shell ${sel}`));
  const rowsSel = phone ? '.screen[data-role="top"] .job-lines > .list-row' : '.desk-shell .job-lines > .list-row';
  const tap = (loc) => (phone ? loc.tap() : loc.click());
  const settle = (ms) => page.waitForTimeout(ms);
  const now = () => page.evaluate(() => performance.now());
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${phone ? 'phone' : 'pc'}-${scheme}-${name}.png`) });
  const modal = (cls) => page.locator(`.mantine-Modal-content${cls ? '.' + cls : ''}`);
  const row = (title) => page.locator(rowsSel).filter({ has: page.locator('.title', { hasText: new RegExp(`^\\s*${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }) }).first();
  // v1.126 (№144): a filled line's card only reads — «⋯» → «Изменить» its fields, «Изменить цену» its price sheet
  const unlock = async (card) => {
    if (!(await card.locator('[data-line-read]').count())) return;
    await tap(card.locator('[data-line-more]'));
    await tap(page.locator('[data-line-unlock]'));
    await card.locator('.sheet-footer').waitFor();
    await settle(300);
  };
  const toPrice = async (title) => {
    await tap(row(title).locator('.price-tap-row, .price-add').first());
    await page.locator('.price-sheet, .line-sheet').first().waitFor();
    if (!(await page.locator('.line-sheet [data-line-read]').count())) return;
    await settle(300);
    await tap(page.locator('.line-sheet [data-line-more]'));
    await tap(page.locator('[data-line-price]'));
  };
  const items = (id) =>
    page.evaluate(
      async (id) =>
        (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(id).toArray())
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          .map((i) => ({ id: i.id, t: i.titleEn || i.titleRu, qty: i.qty, kind: i.kind, price: i.unitPriceFils ?? 0, gross: i.unitGrossFils, cost: i.costPriceFils, auto: !!i.autoLabour || !!i.follow, state: i.approvalState, off: i.lineOff, vat: i.vatRateBp, no: i.partNumber, sup: i.supplierId })),
      id,
    );
  const keepAsk = () => page.getByRole('dialog').filter({ hasText: 'Закрыть без сохранения?' });
  /** Closes whatever is open (a question first: «Закрыть», throwing away what was typed). */
  const closeAll = async () => {
    for (let k = 0; k < 6; k++) {
      if (await keepAsk().count()) await keepAsk().getByRole('button', { name: 'Закрыть', exact: true }).click().catch(() => {});
      else if (await page.locator('.mantine-Modal-content').count()) await page.keyboard.press('Escape');
      else break;
      await settle(350);
    }
  };
  const makeJob = (plate, name = 'Lines Twenty') =>
    page.evaluate(
      async ([n, who]) => {
        const { checkIn } = await import('/src/services/orders.ts');
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'L', number: String(n) }, make: 'Toyota', model: 'Camry', name: who, phone: '', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
        return o.id;
      },
      [plate, name],
    );
  const openJob = async (id) => {
    await page.goto(BASE + '#/orders/' + id);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 60000 });
    await settle(900);
  };
  const field = () => page.locator('.qa-field input').first();
  const focusIn = (sel) => page.evaluate((s) => !!document.activeElement?.closest(s), sel);
  const focusedLabel = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? '');
  // A sheet opened by a tap on a phone: the keyboard's holder has the focus until the keyboard rises — in Chromium there is no
  // keyboard, so until NO_KEYBOARD_MS (600 ms). Typing waits for the field (on an iPhone the keys are not there before it either).
  const ready = async () => {
    const t0 = await now();
    await page.waitForFunction(() => { const a = document.activeElement; return !!a && a.tagName === 'INPUT' && !!a.closest('.mantine-Modal-content'); }, null, { polling: 'raf', timeout: 4000 });
    return (await now()) - t0;
  };
  /** A sum that rolls to its value (`<Money roll>`): read once it stands. */
  const steady = async (loc) => {
    let last = '';
    for (let k = 0; k < 20; k++) {
      const v = nbsp(await loc.innerText());
      if (v === last) return v;
      last = v;
      await settle(180);
    }
    return last;
  };
  return { ctx, page, errors, away, top, rowsSel, tap, settle, now, shot, modal, row, unlock, toPrice, items, keepAsk, closeAll, makeJob, openJob, field, focusIn, focusedLabel, ready, steady, phone };
}

async function scenario(d, n, name, fn) {
  if (!wants(n)) return;
  console.log(`\n— ${n}. ${name}`);
  const before = problems.length;
  try {
    await fn();
  } catch (e) {
    check(false, `${n}: ${e.message.split('\n')[0]}`);
    await d.shot(`fail-${n}`).catch(() => {});
    await d.closeAll().catch(() => {});
  }
  results.push([n, name, problems.length === before]);
}

(async () => {
  const browser = await launch();
  const times = {};
  try {
    // ================= the phone =================
    const d = await device(browser, true);
    const { page, top, tap, settle, now, shot, modal, row, unlock, toPrice, items, keepAsk, closeAll, field, focusIn, focusedLabel, ready, steady } = d;
    await page.goto(BASE);
    await page.locator('[data-tabbar], .board, .screen').first().waitFor({ timeout: 60000 });
    await settle(1500);
    const job = await d.makeJob(51000 + Math.floor(Math.random() * 9000));
    await d.openJob(job);

    await scenario(d, 1, 'fifteen parts in a row, no prices', async () => {
      await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
      await field().waitFor();
      times.addOpen = await ready();
      await settle(300);
      check(await focusIn('.qa-field'), '1: the field has the focus as the sheet opens');
      const box0 = await field().boundingBox();
      const sheet0 = await modal().last().boundingBox();
      const spent = [];
      const moved = [];
      for (const name of PARTS) {
        if (!(await focusIn('.qa-field'))) check(false, `1: the focus left the field before «${name}»`);
        await page.keyboard.type(name, { delay: 8 });
        await settle(220);
        const before = await page.locator(d.rowsSel).count();
        const t0 = await now();
        await page.keyboard.press('Enter');
        await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length > n, [d.rowsSel, before], { polling: 'raf', timeout: 10000 });
        spent.push((await now()) - t0);
        await settle(250);
        const b = await field().boundingBox();
        const s = await modal().last().boundingBox();
        if (Math.abs(b.y - box0.y) > 1 || Math.abs(s.height - sheet0.height) > 1) moved.push(`${name}: field ${Math.round(b.y)} (was ${Math.round(box0.y)}), sheet ${Math.round(s.height)} (was ${Math.round(sheet0.height)})`);
      }
      times.add15 = spent;
      await shot('01-fifteen');
      const mine = (await items(job)).filter((i) => !i.auto);
      check(mine.length === 15 && PARTS.every((p) => mine.some((i) => i.t === p)), `1: fifteen lines, each as typed (${mine.length})`);
      check(mine.every((i) => !i.price && !i.gross), '1: none of them with a price');
      check(!moved.length, `1: the field and the sheet stood still through fifteen adds${moved.length ? ' — ' + moved.join('; ') : ''}`);
      check(await focusIn('.qa-field'), '1: the focus still in the field after the fifteenth');
      console.log(`     Enter → the line on the job: median ${median(spent).toFixed(0)} ms, max ${Math.max(...spent).toFixed(0)} ms`);
    });

    await scenario(d, 2, 'a long name with its count — the count once', async () => {
      if (!(await field().count())) {
        await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
        await field().waitFor();
        await ready();
      }
      await page.keyboard.type('FRONT SHOCK ABSORBER LEFT & RIGHT × 2', { delay: 8 });
      await settle(400);
      const preview = nbsp(await page.locator('[data-qa-preview]').first().innerText().catch(() => ''));
      await shot('02-shock-typed');
      check((preview.match(/×/g) || []).length <= 1, `2: the preview says the count once (${preview.slice(0, 90)})`);
      await page.keyboard.press('Enter');
      await settle(900);
      await page.keyboard.press('Escape');
      await modal().first().waitFor({ state: 'detached', timeout: 5000 });
      const shock = (await items(job)).find((i) => /SHOCK ABSORBER/.test(i.t));
      check(shock && shock.t === 'FRONT SHOCK ABSORBER LEFT & RIGHT' && shock.qty === 2, `2: kept as «${shock && shock.t}», quantity ${shock && shock.qty}`);
      const text = nbsp(await row('FRONT SHOCK ABSORBER LEFT & RIGHT').innerText());
      check((text.match(/×/g) || []).length === 1 && /× ?2/.test(text), `2: the job's row says «× 2» once (${text.slice(0, 90)})`);
      await shot('02-shock-row');
    });

    await scenario(d, 3, 'the quantity 2 → 3: name, count, sums, saved, opened again', async () => {
      await tap(row('FRONT SHOCK ABSORBER LEFT & RIGHT').locator('.title'));
      const card = modal('line-sheet');
      await card.waitFor();
      await settle(500);
      await unlock(card);
      await card.getByLabel('Цена клиенту за шт.').fill('200');
      await card.locator('[data-sum="qty"] button[aria-label="+"]').click();
      await settle(300);
      check((await card.getByLabel('Кол-во').inputValue()) === '3', '3: the stepper says 3');
      const total = await steady(card.locator('[data-sum="total"]'));
      check(/630\.00/.test(total), `3: «Итого клиенту» 3 × 200 + 5 % = 630.00 (${total})`);
      await shot('03-qty-three');
      await tap(card.getByRole('button', { name: 'Сохранить' }));
      await card.waitFor({ state: 'detached' });
      await settle(500);
      const shock = (await items(job)).find((i) => /SHOCK ABSORBER/.test(i.t));
      check(shock.qty === 3 && shock.price === 20000 && shock.t === 'FRONT SHOCK ABSORBER LEFT & RIGHT', `3: saved — quantity ${shock.qty}, price ${shock.price / 100}, the name as it was`);
      const text = nbsp(await row('FRONT SHOCK ABSORBER LEFT & RIGHT').innerText());
      check((text.match(/×/g) || []).length === 1 && /(^| )3 ×|× ?3/.test(text) && /630\.00/.test(text), `3: the row — the count once («3 × 210.00») and 630.00 (${text.slice(0, 100)})`);
      await tap(row('FRONT SHOCK ABSORBER LEFT & RIGHT').locator('.title'));
      await card.waitFor();
      await settle(400);
      check((await card.getByLabel('Кол-во').inputValue()) === '3' && /200\.00/.test(await card.getByLabel('Цена клиенту за шт.').inputValue()), '3: opened again — 3 and 200.00');
      await tap(card.locator('.mantine-Modal-close'));
      await card.waitFor({ state: 'detached' });
    });

    await scenario(d, 4, 'a cost of 100 AED — the 30 % markup', async () => {
      await tap(row('FRONT BRAKE PADS').locator('.price-add'));
      const ps = modal('price-sheet');
      await ps.waitFor();
      times.priceOpen = await ready();
      check(/Закупка/.test(await focusedLabel()), `4: «+ Цена» opens on the cost (${await focusedLabel()})`);
      await page.keyboard.type('100', { delay: 30 });
      await settle(300);
      const price = await ps.getByLabel('Цена клиенту за шт.').inputValue();
      check(/^130\.00$/.test(nbsp(price)), `4: the customer's price 130.00 (${price})`);
      const paid = await steady(ps.locator('[data-sum="paid"]'));
      const total = await steady(ps.locator('[data-sum="total"]'));
      const margin = await steady(ps.locator('[data-sum="margin"]'));
      check(/105\.00/.test(paid) && /136\.50/.test(total) && /31\.50/.test(margin) && /23 %/.test(margin), `4: 105.00 paid · 136.50 the customer · 31.50 profit, 23 % (${paid} | ${total} | ${margin})`);
      await shot('04-cost-100');
    });

    await scenario(d, 5, 'a price typed by hand is not overwritten', async () => {
      const ps = modal('price-sheet');
      await ps.getByLabel('Цена клиенту за шт.').fill('150');
      await ps.getByLabel('Закупка за шт.').fill('110');
      await settle(300);
      const price = await ps.getByLabel('Цена клиенту за шт.').inputValue();
      check(/^150(\.00)?$/.test(nbsp(price)), `5: the cost changed after — the price stays 150 (${price})`);
      const total = await steady(ps.locator('[data-sum="total"]'));
      check(/157\.50/.test(total), `5: «Итого клиенту» 157.50 (${total})`);
      await tap(ps.locator('[data-price-save]'));
      await ps.waitFor({ state: 'detached' });
      await settle(400);
      const pads = (await items(job)).find((i) => i.t === 'FRONT BRAKE PADS');
      check(pads.price === 15000 && pads.cost === 11000, `5: saved — price ${pads.price / 100}, cost ${pads.cost / 100}`);
    });

    await scenario(d, 6, 'every VAT mode and discount', async () => {
      await tap(row('AIR FILTER').locator('.title'));
      const card = modal('line-sheet');
      await card.waitFor();
      await settle(400);
      await unlock(card);
      await card.getByLabel('Цена клиенту за шт.').fill('100');
      const total = () => steady(card.locator('[data-sum="total"]'));
      const seen = {};
      seen.add = await total();
      // v1.160: how VAT is counted and the discount — in «Ещё» of a part's card
      await card.locator('.svc-more-row').click();
      await settle(400);
      const seg = card.locator('[data-line-vat-ways]');
      await seg.getByText('В цене', { exact: true }).click();
      await settle(250);
      seen.incl = await total();
      await seg.getByText('Без VAT', { exact: true }).click();
      await settle(250);
      seen.none = await total();
      await seg.getByText('+5 %', { exact: true }).click();
      await settle(250);
      await card.locator('.line-off-chips button').filter({ hasText: /^10 %$/ }).click();
      await settle(250);
      seen.off10 = await total();
      await card.locator('.line-off-chips button').filter({ hasText: /Сумма/ }).click();
      await settle(250);
      const amount = card.locator('.part-more .ios-row.rise-enter input').first();
      await amount.fill('20');
      await settle(250);
      seen.off20 = await total();
      await card.locator('.line-off-chips button').filter({ hasText: /^10 %$/ }).click();
      await seg.getByText('В цене', { exact: true }).click();
      await settle(250);
      seen.inclOff = await total();
      await shot('06-vat-off');
      check(/105\.00/.test(seen.add), `6: +5 % — 105.00 (${seen.add})`);
      check(/100\.00/.test(seen.incl) && /с VAT/.test(seen.incl), `6: VAT in the price — 100.00 with it (${seen.incl})`);
      check(/100\.00/.test(seen.none) && !/VAT/.test(seen.none), `6: no VAT — 100.00 (${seen.none})`);
      check(/94\.50/.test(seen.off10), `6: 10 % off — 94.50 (${seen.off10})`);
      check(/85\.00/.test(seen.off20), `6: 20.00 off — 85.00 (${seen.off20})`);
      check(/90\.00/.test(seen.inclOff), `6: VAT in the price and 10 % off — 90.00 (${seen.inclOff})`);
      await tap(card.getByRole('button', { name: 'Сохранить' }));
      await card.waitFor({ state: 'detached' });
      await settle(400);
      const f = (await items(job)).find((i) => i.t === 'AIR FILTER');
      check(f.gross === 10000 && f.off && f.off.pctBp === 1000, `6: saved — ${JSON.stringify({ gross: f.gross, off: f.off })}`);
      // The job's own discount (v1.62): on the totals, not on the lines.
      const before = nbsp(await row('AIR FILTER').innerText());
      await page.evaluate(async (id) => (await import('/src/services/discount.ts')).setDiscount(id, { pctBp: 500 }), job);
      await settle(900);
      const after = nbsp(await row('AIR FILTER').innerText());
      check(before === after, `6: the job's 5 % off leaves the line's figures (${after.slice(0, 60)})`);
      await shot('06-job-discount');
      await page.evaluate(async (id) => (await import('/src/services/discount.ts')).setDiscount(id, null), job);
      await settle(600);
    });

    await scenario(d, 7, 'fifteen prices in a row — «Дальше»', async () => {
      const missing = top('[data-price-missing]').first();
      await missing.waitFor({ timeout: 5000 });
      await tap(missing);
      const ps = modal('price-sheet');
      await ps.waitFor();
      await ready();
      const pos0 = nbsp(await ps.locator('[data-price-pos]').innerText());
      const left0 = nbsp(await ps.locator('[data-price-left]').innerText().catch(() => ''));
      const steps = [];
      let k = 0;
      const lost = [];
      while ((await ps.count()) && k < 40) {
        k++;
        const label = await focusedLabel();
        if (!/за шт\./.test(label)) lost.push(`${k}: ${label}`);
        const pos = nbsp(await ps.locator('[data-price-pos]').innerText().catch(() => ''));
        await page.keyboard.type(String(20 + k), { delay: 20 });
        const t0 = await now();
        await page.keyboard.press('Enter');
        await page.waitForFunction((p) => {
          const s = document.querySelector('.mantine-Modal-content.price-sheet');
          if (!s) return true;
          const now = s.querySelector('[data-price-pos]')?.textContent?.replace(/\s+/g, ' ').trim();
          return now !== p && document.activeElement?.closest('.price-sheet');
        }, pos.replace(/[\u00a0\u202f]/g, ' '), { polling: 'raf', timeout: 8000 });
        steps.push((await now()) - t0);
        await settle(120);
        if (k === 3) await shot('07-in-a-row');
      }
      times.next = steps;
      check(!(await ps.count()), `7: the last «Дальше» closed the sheet (${k} steps, from «${pos0}», ${left0})`);
      check(!lost.length, `7: each step opened with the focus in its money field${lost.length ? ' — ' + lost.join('; ') : ''}`);
      const unpriced = (await items(job)).filter((i) => i.state === 'draft' && !i.price && !i.gross);
      check(!unpriced.length, `7: every draft line has a price now (${unpriced.map((i) => i.t).join(', ') || 'all'})`);
      console.log(`     Enter → the next line ready: median ${median(steps).toFixed(0)} ms, max ${Math.max(...steps).toFixed(0)} ms`);
    });

    await scenario(d, 8, 'card to card, nothing lost', async () => {
      await tap(row('REAR BRAKE PADS').locator('.title'));
      const card = modal('line-sheet');
      await card.waitFor();
      await settle(400);
      await unlock(card);
      const pos = nbsp(await card.locator('[data-line-pos]').innerText());
      await card.locator('.svc-more-row').click(); // (v1.160: one of it — in «Ещё»)
      await settle(400);
      await card.locator('[data-sum="qty"] button[aria-label="+"]').click();
      await card.locator('[data-line-next]').click();
      await settle(700);
      const pos2 = nbsp(await card.locator('[data-line-pos]').innerText());
      check(pos2 !== pos && !(await keepAsk().count()), `8: › went on (${pos} → ${pos2}) without a question`);
      await card.locator('[data-line-prev]').click();
      await settle(700);
      await unlock(card);
      check(nbsp(await card.locator('[data-line-pos]').innerText()) === pos && (await card.getByLabel('Кол-во').inputValue()) === '2', '8: ‹ came back — the quantity 2 is there');
      const rear = (await items(job)).find((i) => i.t === 'REAR BRAKE PADS');
      check(rear.qty === 2, `8: saved when it went on — quantity ${rear.qty}`);
      await tap(card.locator('.mantine-Modal-close'));
      await card.waitFor({ state: 'detached' });
      // The same in «+ Цена»: a cost typed, › — kept.
      await toPrice('CABIN FILTER');
      const ps = modal('price-sheet');
      await ps.waitFor();
      await ready();
      await ps.getByLabel('Закупка за шт.').fill('33');
      await ps.locator('[data-price-next-line]').click();
      await settle(600);
      const cabin = (await items(job)).find((i) => i.t === 'CABIN FILTER');
      check(cabin.cost === 3300, `8: «+ Цена» › kept the cost typed (${cabin.cost / 100})`);
      await page.keyboard.press('Escape');
      await settle(300);
      await closeAll();
      // The line changed under its open card — a supplier's reply puts its cost and an offer (v1.95): the price typed stays, the
      // cost not touched follows the line, «Сохранить» writes both — not the card's old values over the supplier's.
      const underneath = (title, patch) =>
        page.evaluate(
          async ([id, t, p]) => {
            const { db, uid } = await import('/src/db/db.ts');
            const { updateItem } = await import('/src/services/estimate.ts');
            const line = (await db.items.where('orderId').equals(id).toArray()).find((i) => i.titleEn === t);
            await updateItem(line.id, { ...p, ...(p.offers ? { offers: [{ id: uid(), kind: 'oem', costFils: p.costPriceFils, days: 1 }] } : {}) });
          },
          [job, title, patch],
        );
      await tap(row('WATER PUMP').locator('.title'));
      const pumpCard = modal('line-sheet');
      await pumpCard.waitFor();
      await settle(400);
      await unlock(pumpCard);
      await pumpCard.getByLabel('Цена клиенту за шт.').fill('250');
      await settle(200);
      await underneath('WATER PUMP', { costPriceFils: 12000, offers: true });
      await settle(800);
      const inCard = { price: await pumpCard.getByLabel('Цена клиенту за шт.').inputValue(), cost: await pumpCard.getByLabel('Закупка за шт.').inputValue() };
      check(/^250(\.00)?$/.test(inCard.price) && /^120(\.00)?$/.test(inCard.cost), `8: the line changed under its open card — the price typed stays, the cost follows (${JSON.stringify(inCard)})`);
      await tap(pumpCard.getByRole('button', { name: 'Сохранить' }));
      await pumpCard.waitFor({ state: 'detached' });
      await settle(800);
      const pump = (await items(job)).find((i) => i.t === 'WATER PUMP');
      check(pump.price === 25000 && pump.cost === 12000, `8: saved — the price typed and the supplier's cost (${pump.price / 100}, ${pump.cost / 100})`);
      // The same under «+ Цена».
      await toPrice('THERMOSTAT');
      const thermoSheet = modal('price-sheet');
      await thermoSheet.waitFor();
      await ready();
      await thermoSheet.getByLabel('Цена клиенту за шт.').fill('90');
      await settle(200);
      await underneath('THERMOSTAT', { costPriceFils: 4000 });
      await settle(800);
      const inSheet = { price: await thermoSheet.getByLabel('Цена клиенту за шт.').inputValue(), cost: await thermoSheet.getByLabel('Закупка за шт.').inputValue() };
      check(/^90(\.00)?$/.test(inSheet.price) && /^40(\.00)?$/.test(inSheet.cost), `8: «+ Цена» — the line changed under it: the price typed stays, the cost follows (${JSON.stringify(inSheet)})`);
      await thermoSheet.locator('[data-price-save]').click();
      await thermoSheet.waitFor({ state: 'detached' });
      await settle(800);
      const thermo = (await items(job)).find((i) => i.t === 'THERMOSTAT');
      check(thermo.price === 9000 && thermo.cost === 4000, `8: «+ Цена» saved the price typed and the supplier's cost (${thermo.price / 100}, ${thermo.cost / 100})`);
      await closeAll();
    });

    // The offers' line.
    await page.evaluate(async (id) => {
      const { db, uid } = await import('/src/db/db.ts');
      const { updateItem } = await import('/src/services/estimate.ts');
      const lamp = (await db.items.where('orderId').equals(id).toArray()).find((i) => i.titleEn === 'HEADLIGHT BULB');
      if (!lamp) return; // (scenario 1 not run)
      const sup = [];
      for (const n of ['MADE UP SPARES ONE', 'MADE UP SPARES TWO']) {
        const s = uid();
        await db.suppliers.put({ id: s, name: n, phone: '+97150' + Math.floor(1000000 + Math.random() * 8000000), makes: ['Toyota'], createdAt: new Date().toISOString() });
        sup.push(s);
      }
      await updateItem(lamp.id, { offers: [{ id: uid(), kind: 'oem', costFils: 7000, supplierId: sup[0], days: 1 }, { id: uid(), kind: 'aftermarket', costFils: 3200, supplierId: sup[1], days: 0 }] });
    }, job);
    await settle(600);

    await scenario(d, 9, 'the offers — with and without', async () => {
      await tap(row('HEADLIGHT BULB').locator('.title'));
      const card = modal('line-sheet');
      await card.waitFor();
      await settle(400);
      await unlock(card);
      // v1.160 (№40): «Предложения» — in the card's «⋯»; a tap on a shop takes it and is back in the card
      const toOffers = async () => (await card.locator('[data-line-more]').click(), await settle(300), await page.locator('[data-line-offers-open]').click());
      await toOffers();
      const screen = modal('offers-screen');
      await screen.waitFor();
      await settle(400);
      check((await screen.locator('[data-offer-row]').count()) === 2, `9: two offers on their screen (${await screen.locator('[data-offer-row]').count()})`);
      await shot('09-offers');
      await screen.locator('[data-offer-row]').filter({ hasText: '32.00' }).locator('.body').click();
      await screen.waitFor({ state: 'detached' });
      await settle(400);
      const cost = await card.getByLabel('Закупка за шт.').inputValue().catch(() => '');
      check(/32\.00/.test(cost), `9: the offer taken — its cost in the card (${cost})`);
      await tap(card.getByRole('button', { name: 'Сохранить' }));
      await card.waitFor({ state: 'detached' });
      await settle(400);
      const lamp = (await items(job)).find((i) => i.t === 'HEADLIGHT BULB');
      check(lamp.cost === 3200 && !!lamp.sup, `9: saved — cost ${lamp.cost / 100}, its supplier`);
      await tap(row('WIPER BLADE').locator('.title'));
      await card.waitFor();
      await settle(400);
      // (filled — its card is read: the tile of v1.44)
      await card.locator('[data-line-tool="offers"]').click();
      await screen.waitFor();
      await settle(300);
      check((await screen.locator('[data-offers-none]').count()) === 1, '9: no offers — it says where they will come from');
      await shot('09-offers-none');
      await closeAll();
    });

    await scenario(d, 11, 'long names, part numbers, big prices, fractions', async () => {
      await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
      await field().waitFor();
      await ready();
      for (const n of ['TRANSMISSION OIL COOLER LINE ASSEMBLY FRONT LOWER LEFT', 'ENGINE OIL 5W-30 4L', 'TYRE 225/55 R17', 'BATTERY 12V 70AH']) {
        await page.keyboard.type(n, { delay: 6 });
        await settle(250);
        await page.keyboard.press('Enter');
        await settle(900);
      }
      await page.keyboard.press('Escape');
      await modal().first().waitFor({ state: 'detached', timeout: 5000 });
      const list = await items(job);
      for (const n of ['TRANSMISSION OIL COOLER LINE ASSEMBLY FRONT LOWER LEFT', 'ENGINE OIL 5W-30 4L', 'TYRE 225/55 R17', 'BATTERY 12V 70AH']) {
        const i = list.find((x) => x.t === n);
        check(i && i.qty === 1, `11: «${n}» — the name whole, quantity 1 (${i ? i.t + ' × ' + i.qty : 'missing'})`);
      }
      await tap(row('TRANSMISSION OIL COOLER LINE ASSEMBLY FRONT LOWER LEFT').locator('.title'));
      const card = modal('line-sheet');
      await card.waitFor();
      await settle(400);
      await unlock(card);
      // (v1.160: the number and how many — in «Ещё»)
      await card.locator('.svc-more-row').click();
      await settle(400);
      await card.getByLabel('Номер').fill('32920-60230');
      await card.getByLabel('Цена клиенту за шт.').fill('123456.78');
      await card.getByLabel('Кол-во').fill('1.5');
      await settle(400);
      const total = await steady(card.locator('[data-sum="total"]'));
      check(/194,444\.43/.test(total), `11: 1.5 × 123,456.78 + 5 % = 194,444.43 (${total})`);
      const spills = await card.evaluate((c) =>
        [...c.querySelectorAll('.price-block input, .pb-res-value, .svc-row-word, .svc-row-sub')]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => `${e.className || e.tagName}: ${e.scrollWidth}>${e.clientWidth}`),
      );
      check(!spills.length, `11: nothing spills out of its box${spills.length ? ' — ' + spills.join('; ') : ''}`);
      await shot('11-big-price');
      await tap(card.getByRole('button', { name: 'Сохранить' }));
      await card.waitFor({ state: 'detached' });
      await settle(500);
      const r = row('TRANSMISSION OIL COOLER LINE ASSEMBLY FRONT LOWER LEFT');
      const t = await r.locator('.title').evaluate((e) => ({ text: e.textContent, cut: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 }));
      check(/LEFT/.test(t.text) && !t.cut, `11: the row's name whole, LEFT in sight (${t.text})`);
      const out = await r.evaluate((e) => {
        const box = e.getBoundingClientRect();
        return [...e.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > box.right + 1 && x.getBoundingClientRect().width > 0).map((x) => x.className || x.tagName);
      });
      check(!out.length, `11: nothing past the row's edge${out.length ? ' — ' + out.slice(0, 4).join(', ') : ''}`);
      const saved = (await items(job)).find((i) => i.t === 'TRANSMISSION OIL COOLER LINE ASSEMBLY FRONT LOWER LEFT');
      check(saved.no === '32920-60230' && saved.qty === 1.5 && saved.price === 12345678, `11: saved — ${saved.no}, ${saved.qty}, ${saved.price / 100}`);
      await shot('11-rows');
    });

    await scenario(d, 12, 'the phone keyboard up (the window 336 pt shorter — an emulation)', async () => {
      await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
      await field().waitFor();
      await ready();
      await page.setViewportSize({ width: 390, height: 508 });
      await settle(900);
      let b = await field().boundingBox();
      check(b && b.y >= 0 && b.y + b.height <= 508 && (await focusIn('.qa-field')), `12: «Добавить позицию» — the field in sight above the keyboard (${b && Math.round(b.y)}–${b && Math.round(b.y + b.height)})`);
      await shot('12-add-keyboard');
      await page.setViewportSize({ width: 390, height: 844 });
      await settle(400);
      await page.keyboard.press('Escape');
      await settle(500);
      await toPrice('WIPER BLADE');
      const ps = modal('price-sheet');
      await ps.waitFor();
      await ready();
      await page.setViewportSize({ width: 390, height: 508 });
      await settle(900);
      b = await page.locator('.price-sheet input:focus').boundingBox();
      const save = await ps.locator('[data-price-save]').boundingBox();
      check(b && b.y + b.height <= 508 && save && save.y + save.height <= 508, `12: «+ Цена» — the field (${b && Math.round(b.y + b.height)}) and «Сохранить» (${save && Math.round(save.y + save.height)}) above the keyboard`);
      await shot('12-price-keyboard');
      await page.setViewportSize({ width: 390, height: 844 });
      await settle(400);
      await closeAll();
    });

    await scenario(d, 14, 'closing with something typed', async () => {
      await tap(row('SPARK PLUG').locator('.title'));
      const card = modal('line-sheet');
      await card.waitFor();
      await settle(400);
      await unlock(card);
      const was = (await items(job)).find((i) => i.t === 'SPARK PLUG');
      await card.getByLabel('Цена клиенту за шт.').fill('999');
      await tap(card.locator('.mantine-Modal-close'));
      await keepAsk().waitFor({ timeout: 4000 });
      check(true, '14: × asks «Закрыть без сохранения?»');
      await keepAsk().getByRole('button', { name: 'Отмена' }).click();
      await settle(400);
      check((await card.count()) === 1 && /999/.test(await card.getByLabel('Цена клиенту за шт.').inputValue()), '14: «Отмена» — the card and what was typed stay');
      await page.mouse.click(195, 20);
      await settle(500);
      check((await card.count()) === 1, '14: a tap outside does not close it');
      await page.keyboard.press('Escape');
      await keepAsk().waitFor({ timeout: 4000 });
      await keepAsk().getByRole('button', { name: 'Закрыть', exact: true }).click();
      await card.waitFor({ state: 'detached' });
      const now2 = (await items(job)).find((i) => i.t === 'SPARK PLUG');
      check(now2.price === was.price, `14: «Закрыть» — nothing written (${now2.price / 100})`);
    });

    await scenario(d, 15, 'a locked job', async () => {
      await page.evaluate(async (id) => (await import('/src/services/orderLock.ts')).lockOrder(id), job);
      await settle(900);
      check((await top('[data-job-locked]').count()) === 1, '15: the job says it is locked');
      check(!(await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').count()) || (await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().isDisabled()), '15: no «Добавить позицию»');
      await tap(row('WIPER BLADE').locator('.title'));
      await settle(700);
      check(!(await modal('line-sheet').count()), '15: a line does not open its card');
      const price = row('WIPER BLADE').locator('.price-tap-row, .price-add').first();
      if (await price.count()) await tap(price).catch(() => {});
      await settle(600);
      check(!(await modal('price-sheet').count()), '15: its price does not open «+ Цена»');
      const blocked = await page.evaluate(async (id) => {
        const { db } = await import('/src/db/db.ts');
        const i = (await db.items.where('orderId').equals(id).toArray()).find((x) => x.titleEn === 'WIPER BLADE');
        try {
          await (await import('/src/services/estimate.ts')).setLineQty(i.id, 5);
          return 'changed';
        } catch (e) {
          return 'refused';
        }
      }, job);
      check(blocked === 'refused', `15: the service refuses a quantity on a locked job (${blocked})`);
      await shot('15-locked');
      await closeAll();
      await page.evaluate(async (id) => (await import('/src/services/orderLock.ts')).unlockOrder(id), job);
      await settle(700);
    });

    await scenario(d, 16, 'a quote agreed, one sent — only the drafts in the price run', async () => {
      const j = await d.makeJob(61000 + Math.floor(Math.random() * 9000), 'Quote Test');
      const ids = await page.evaluate(async (id) => {
        const { addItem, sendVersion } = await import('/src/services/estimate.ts');
        const { answerLines } = await import('/src/services/flow.ts');
        const a = await addItem(id, { kind: 'part', block: 'A', titleEn: 'AGREED PART', unitPriceFils: 10000 });
        const b = await addItem(id, { kind: 'part', block: 'A', titleEn: 'WAITING PART', unitPriceFils: 20000 });
        await sendVersion(id, { via: 'whatsapp' });
        await answerLines([a.id], 'approve');
        const c = await addItem(id, { kind: 'part', block: 'A', titleEn: 'NEW PRICED PART', unitPriceFils: 30000 });
        const e = await addItem(id, { kind: 'part', block: 'A', titleEn: 'NEW UNPRICED PART' });
        return { a: a.id, b: b.id, c: c.id, e: e.id };
      }, j);
      await d.openJob(j);
      check(!(await row('AGREED PART').locator('.price-add').count()) && !(await row('WAITING PART').locator('.price-add').count()), '16: no «+ Цена» on the agreed and the waiting lines');
      await tap(row('AGREED PART').locator('.title'));
      await settle(800);
      check(!(await modal('line-sheet').locator('.price-block input').count()), '16: the agreed line does not open the editable money block');
      await closeAll();
      await tap(row('NEW UNPRICED PART').locator('.price-add'));
      const ps = modal('price-sheet');
      await ps.waitFor();
      await settle(400);
      const pos = nbsp(await ps.locator('[data-price-pos]').innerText().catch(() => ''));
      check(/\/ ?2$/.test(pos), `16: the price run — the job's drafts only (${pos})`);
      await shot('16-quote');
      await closeAll();
      const st = (await items(j)).filter((i) => !i.auto).map((i) => `${i.t}:${i.state}`);
      check(st.includes('AGREED PART:approved') && st.includes('WAITING PART:pending'), `16: the told lines untouched (${st.join(', ')})`);
      await d.openJob(job);
    });

    await scenario(d, 17, 'the app opened again', async () => {
      const before = (await items(job)).map((i) => [i.t, i.qty, i.price, i.cost, i.gross]);
      await page.reload();
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 60000 });
      await settle(1200);
      const after = (await items(job)).map((i) => [i.t, i.qty, i.price, i.cost, i.gross]);
      check(JSON.stringify(before) === JSON.stringify(after), `17: every line as it was (${after.length})`);
      const text = nbsp(await row('FRONT SHOCK ABSORBER LEFT & RIGHT').innerText());
      check(/(^| )3 ×|× ?3/.test(text) && /630\.00/.test(text), `17: the job's rows as they were (${text.slice(0, 80)})`);
    });

    await scenario(d, 18, 'no network', async () => {
      const awayBefore = d.away.length;
      await d.ctx.setOffline(true);
      try {
      await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
      await field().waitFor();
      await ready();
      await page.keyboard.type('OFFLINE TEST PART', { delay: 8 });
      await settle(250);
      await page.keyboard.press('Enter');
      await settle(900);
      await page.keyboard.press('Escape');
      await settle(600);
      await tap(row('OFFLINE TEST PART').locator('.price-add'));
      const ps = modal('price-sheet');
      await ps.waitFor();
      await ready();
      await page.keyboard.type('50', { delay: 20 });
      await tap(ps.locator('[data-price-save]'));
      await ps.waitFor({ state: 'detached' });
      await settle(500);
      const i = (await items(job)).find((x) => x.t === 'OFFLINE TEST PART');
      check(i && i.cost === 5000 && i.price === 6500, `18: offline — added and priced (${i && i.cost / 100} → ${i && i.price / 100})`);
      } finally {
        await d.ctx.setOffline(false);
      }
      const away = d.away.slice(awayBefore);
      check(!away.length, `18: adding and pricing asked nothing of the network (${away.length ? away.slice(0, 3).join(', ') : 'nothing'})`);
    });

    await scenario(d, 19, 'the microphone — never by itself', async () => {
      const asked = await page.evaluate(() => window.__mic);
      check(asked === 0, `19: through all of the above the microphone was asked ${asked} times`);
      await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
      await field().waitFor();
      await ready();
      await settle(300);
      check((await page.evaluate(() => window.__mic)) === 0, '19: «Добавить позицию» open — the microphone not asked');
      await tap(page.locator('[data-qa-rec-start]'));
      await page.locator('[data-qa-rec][data-on]').waitFor({ timeout: 5000 });
      check((await page.evaluate(() => window.__mic)) === 1, '19: «Запись» — asked once, recording');
      await settle(1200);
      const timer = nbsp(await page.locator('[data-qa-rec][data-on]').innerText());
      check(/\d:\d\d/.test(timer), `19: the recording shows its time (${timer})`);
      await shot('19-recording');
      await settle(2500);
      await tap(page.locator('[data-qa-rec][data-on]'));
      const states = [];
      for (let k = 0; k < 30; k++) {
        const s = nbsp(await page.locator('[data-qa-rec-start]').innerText().catch(() => ''));
        if (s && states[states.length - 1] !== s) states.push(s);
        if (/Сохранено/.test(s)) break;
        await settle(100);
      }
      check(states.some((s) => /Сохранено/.test(s)), `19: stop — ${states.join(' → ')}`);
      const heard = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals(id).toArray()).filter((n) => n.heard).length, job);
      check(heard === 1, `19: kept as the job's note (${heard})`);
      await closeAll();
    });

    await scenario(d, 10, 'a job of 50 and of 100 lines', async () => {
      for (const n of [50, 100]) {
        const j = await d.makeJob(71000 + n + Math.floor(Math.random() * 900), `Big ${n}`);
        await page.evaluate(
          async ([id, n]) => {
            const { addItem } = await import('/src/services/estimate.ts');
            const { db, uid } = await import('/src/db/db.ts');
            const first = await addItem(id, { kind: 'part', block: 'A', titleEn: 'TEST PART 1' });
            const at = new Date().toISOString();
            await db.items.bulkAdd(Array.from({ length: n - 1 }, (_, k) => ({ ...first, id: uid(), titleEn: `TEST PART ${k + 2}`, position: (first.position ?? 0) + k + 1, createdAt: at, updatedAt: at })));
          },
          [j, n],
        );
        await page.goto(BASE + '#/');
        await settle(800);
        const t0 = await now();
        await page.evaluate((id) => (location.hash = '#/orders/' + id), j);
        await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length >= n, [d.rowsSel, n], { polling: 'raf', timeout: 30000 });
        const open = (await now()) - t0;
        await settle(800);
        // The last line's card.
        const last = page.locator(d.rowsSel).filter({ hasText: `TEST PART ${n}` }).first();
        await last.scrollIntoViewIfNeeded();
        const t1 = await now();
        await tap(last.locator('.title'));
        await modal('line-sheet').waitFor();
        const card = (await now()) - t1;
        const pos = nbsp(await modal('line-sheet').locator('[data-line-pos]').innerText());
        await closeAll();
        // One more line on it.
        await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
        await field().waitFor();
        await ready();
        await page.keyboard.type('ONE MORE PART', { delay: 6 });
        await settle(200);
        const before = await page.locator(d.rowsSel).count();
        const t2 = await now();
        await page.keyboard.press('Enter');
        await page.waitForFunction(([sel, k]) => document.querySelectorAll(sel).length > k, [d.rowsSel, before], { polling: 'raf', timeout: 10000 });
        const add = (await now()) - t2;
        await settle(400);
        await page.keyboard.press('Escape');
        await settle(500);
        // Five prices in a row.
        await tap(top('[data-price-missing]').first());
        const ps = modal('price-sheet');
        await ps.waitFor();
        await ready();
        const pos2 = nbsp(await ps.locator('[data-price-pos]').innerText());
        const steps = [];
        for (let k = 0; k < 5; k++) {
          const p = nbsp(await ps.locator('[data-price-pos]').innerText());
          await page.keyboard.type(String(10 + k), { delay: 15 });
          const t3 = await now();
          await page.keyboard.press('Enter');
          await page.waitForFunction((p) => (document.querySelector('.mantine-Modal-content.price-sheet [data-price-pos]')?.textContent ?? '').replace(/\s+/g, ' ').trim() !== p, p.replace(/[\u00a0\u202f]/g, ' '), { polling: 'raf', timeout: 8000 });
          steps.push((await now()) - t3);
        }
        await closeAll();
        times[`job${n}`] = { open, card, add, next: median(steps) };
        // (the card: the job's draft lines; the price run: the lines without a price — n parts, the one more, the app's labour)
        check(new RegExp(`/ ?(${n - 1}|${n}|${n + 1})$`).test(pos) && new RegExp(`/ ?(${n + 1}|${n + 2})$`).test(pos2), `10: ${n} lines — the card «${pos}», the price run «${pos2}»`);
        console.log(`     ${n} lines: opened ${open.toFixed(0)} ms · the last card ${card.toFixed(0)} ms · a line added ${add.toFixed(0)} ms · «Дальше» median ${median(steps).toFixed(0)} ms`);
        await shot(`10-job-${n}`);
      }
      await d.openJob(job);
    });

    await scenario(d, 20, 'Russian and English, light and dark', async () => {
      const raw = /\b(qi|qa|price|follow|offer|item|lineOff|qty|job|common)\.[a-zA-Z]+[a-zA-Z.]*\b/;
      for (const [lang, scheme] of [['en', 'light'], ['en', 'dark'], ['ru', 'dark']]) {
        await page.evaluate(([l, s]) => (localStorage.setItem('mygarage.lang', l), localStorage.setItem('mygarage.scheme', s)), [lang, scheme]);
        await page.reload();
        await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 60000 });
        await settle(1000);
        const texts = [];
        await tap(row('WIPER BLADE').locator('.title'));
        await modal('line-sheet').waitFor();
        await settle(500);
        texts.push(await modal('line-sheet').innerText());
        await page.screenshot({ path: path.join(OUT, `phone-${lang}-${scheme}-20-card.png`) });
        await closeAll();
        await toPrice('WIPER BLADE');
        await modal('price-sheet').waitFor();
        await settle(500);
        texts.push(await modal('price-sheet').innerText());
        await page.screenshot({ path: path.join(OUT, `phone-${lang}-${scheme}-20-price.png`) });
        await closeAll();
        await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
        await field().waitFor();
        await ready();
        await page.keyboard.type('BRAKE', { delay: 8 });
        await settle(500);
        texts.push(await modal().last().innerText());
        await page.screenshot({ path: path.join(OUT, `phone-${lang}-${scheme}-20-add.png`) });
        await page.keyboard.press('Escape');
        await settle(300);
        await closeAll();
        const keys = texts.join('\n').match(raw);
        check(!keys, `20: ${lang} ${scheme} — no word missing from the dictionary${keys ? ' — ' + keys[0] : ''}`);
        if (lang === 'en') check(!/[а-яё]{3,}/i.test(texts.join('\n').replace(/Lines Twenty/g, '')), `20: ${lang} — no Russian words left on the three sheets`);
        const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        check(scheme === 'dark' ? /rgb\((\d{1,2}), (\d{1,2}), (\d{1,2})\)/.test(bg) : true, `20: ${scheme} — the page is ${bg}`);
      }
      await page.evaluate(() => (localStorage.setItem('mygarage.lang', 'ru'), localStorage.setItem('mygarage.scheme', 'light')));
      await page.reload();
      await settle(1500);
    });

    check(!d.errors.length, `phone: no page or console errors${d.errors.length ? ' — ' + d.errors.slice(0, 3).join(' | ') : ''}`);
    await d.ctx.close();

    // ================= a PC, by keyboard alone =================
    if (wants(13)) {
      const p = await device(browser, false);
      await p.page.goto(BASE);
      await p.settle(1500);
      const pj = await p.makeJob(81000 + Math.floor(Math.random() * 9000), 'Keyboard Test');
      await p.openJob(pj);
      await scenario(p, 13, 'a PC without a mouse', async () => {
        const { page: q, settle: s } = p;
        await q.keyboard.press('1');
        await p.field().waitFor({ timeout: 5000 });
        await s(500);
        check(await p.focusIn('.qa-field'), '13: «1» — «Добавить позицию», the field focused');
        for (const n of ['GEAR OIL', 'OIL FILTER', 'DRAIN PLUG WASHER']) {
          await q.keyboard.type(n, { delay: 10 });
          await s(300);
          await q.keyboard.press('Enter');
          await s(900);
        }
        await q.keyboard.press('ArrowDown');
        await s(200);
        await q.keyboard.press('Escape');
        await s(400);
        if (await q.locator('.mantine-Modal-content').count()) await q.keyboard.press('Escape');
        await s(600);
        const mine = (await p.items(pj)).filter((i) => !i.auto);
        check(mine.length === 3, `13: three lines by Enter (${mine.map((i) => i.t).join(', ')})`);
        // Tab to «+ Цена», Enter, a run of prices by Enter.
        let reached = false;
        for (let k = 0; k < 80 && !reached; k++) {
          await q.keyboard.press('Tab');
          reached = await q.evaluate(() => !!document.activeElement?.closest('.price-add'));
        }
        check(reached, '13: Tab reaches «+ Цена»');
        await q.keyboard.press('Enter');
        const ps = p.modal('price-sheet');
        await ps.waitFor({ timeout: 5000 });
        await s(400);
        let k = 0;
        while ((await ps.count()) && k < 8) {
          k++;
          await q.keyboard.type(String(30 + k), { delay: 20 });
          await q.keyboard.press('Enter');
          await s(700);
        }
        const priced = (await p.items(pj)).filter((i) => i.state === 'draft' && (i.price || i.gross));
        check(!(await ps.count()) && priced.length >= 3, `13: Enter after Enter — ${priced.length} lines priced, the sheet closed at the end`);
        // Tab to a line, Enter — its card; Alt+↓ — the next one; Escape — closed.
        reached = false;
        for (let t = 0; t < 80 && !reached; t++) {
          await q.keyboard.press('Tab');
          reached = await q.evaluate(() => !!document.activeElement?.matches('.job-lines > .list-row'));
        }
        check(reached, '13: Tab reaches a line');
        await q.keyboard.press('Enter');
        const card = p.modal('line-sheet');
        await card.waitFor({ timeout: 5000 });
        await s(500);
        const pos = nbsp(await card.locator('[data-line-pos]').innerText());
        await q.keyboard.press('Alt+ArrowDown');
        await s(700);
        const pos2 = nbsp(await card.locator('[data-line-pos]').innerText());
        check(pos2 !== pos, `13: Alt+↓ — the next line's card (${pos} → ${pos2})`);
        await p.shot('13-card-keyboard');
        await q.keyboard.press('Escape');
        await s(500);
        check(!(await card.count()), '13: Escape closes it');
        check(!p.errors.length, `13: no page or console errors${p.errors.length ? ' — ' + p.errors.slice(0, 3).join(' | ') : ''}`);
      });
      await p.ctx.close();
    }
  } finally {
    await browser.close();
  }
  console.log('\n=== scenarios');
  for (const [n, name, ok] of results.sort((a, b) => a[0] - b[0])) console.log(`${ok ? 'ok  ' : 'FAIL'} ${String(n).padStart(2)}. ${name}`);
  console.log('\n=== times (ms, Chromium on this PC, no CPU slowdown)');
  console.log(JSON.stringify(times, (k, v) => (typeof v === 'number' ? Math.round(v) : v)));
  if (problems.length) {
    console.log(`\n${problems.length} problem(s):\n- ` + problems.join('\n- '));
    process.exit(1);
  }
  console.log('\nall twenty: ok');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
