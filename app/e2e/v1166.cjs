const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.166 — the owner's notes №7–№10 of 02/01/2027:
 *   №8 a line the customer was told of: its card opened and closed, its cost changed — it waits where it was; its price changed — «Сохранить —
 *      согласовать заново», then «Отменить» puts it back; the catalogues — at once in its sheet;
 *   №9 one mark a line at the most, nothing of where a figure came from; №10 no «Детали и механик», no «уточнить»;
 *   №7 «Спросить цену» — the three ordered from most, not the rules' best.
 * WhatsApp is played in the page — nothing goes out. Invented data only.
 *   node e2e/v1166.cjs [base]        ONLY=390|320|desk — one of them
 * Shots — test-results/v1166/.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1166');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'dark', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { save: 'Сохранить', again: 'Сохранить — согласовать заново', undo: 'Отменить', gone: /уточнить|ответ ·|Спрашивали|по прайсу|по истории|механик/i },
  en: { save: 'Save', again: 'Save — needs approval again', undo: 'Undo', gone: /clarify|reply ·|Asked about|by price list|by history|mechanic/i },
};
const failed = [];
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

const seed = (page) =>
  page.evaluate(async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, sendVersion } = await import('/src/services/estimate.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const { db } = await import('/src/db/db.ts');
    await ensureSeed();
    setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 0, unread: 0, later: true, turns: true };
      if (p === 'chats') return { chats: [], total: 0, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      if (p === 'number') return { ok: true, chat: init.query.phone + '@c.us' };
      if (p === 'outbox') return { items: [] };
      return {};
    });
    await refreshWa();
    const now = new Date().toISOString();
    // six shops: the first three — the best by the rules (marked good, their card names the make), never ordered from; the last three — the garage's own
    const sups = [];
    for (const [k, name] of ['Best One', 'Best Two', 'Best Three', 'Often Parts', 'Usual Spares', 'Daily Traders'].entries()) {
      const phone = `+97150113000${k + 1}`;
      const s = await saveSupplier({ name, phone, makes: k < 3 ? ['Kia'] : undefined });
      await db.suppliers.update(s.id, { ...(k < 3 ? { mark: 'good', reliability: 5 } : {}), waChecks: { [phone]: { ok: true, at: now } } });
      sups.push(s.id);
    }
    const job = (number, make = 'Kia', model = 'Sportage') => checkIn({ plate: { emirate: 'DXB', code: 'K', number }, make, model, year: 2017, name: 'Test Client', phone: '+971500000031', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
    // 3, 2 and 1 purchases
    for (const [k, n] of [[3, 3], [4, 2], [5, 1]])
      for (let j = 0; j < n; j++) {
        const o = await job(`15${k}${j}0`, j % 2 ? 'Kia' : 'Honda', j % 2 ? 'Sportage' : 'Civic');
        await addItem(o.id, { kind: 'part', block: 'A', titleEn: `ROCKER COVER ${k}${j}`, unitPriceFils: 9000, costPriceFils: 7000, supplierId: sups[k], procurementStatus: 'ordered' });
      }
    const o = await job('15001');
    await db.vehicles.update(o.vehicleId, { vin: 'KNAPB81AAG7000001' });
    const mount = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ENGINE MOUNTING', titleRu: 'ОПОРА ДВИГАТЕЛЯ', unitPriceFils: 30000, costPriceFils: 22000, supplierId: sups[0] });
    const work = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 50000 });
    await sendVersion(o.id, { via: 'whatsapp' });
    const oil = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'GEAR OIL 1LTR', qty: 4, unitPriceFils: 5000 });
    const offer = { id: 'of-1', kind: 'oem', costFils: 3500, supplierId: sups[0], msg: 'false_x_1' };
    await db.items.update(oil.id, { detail: 'GENUINE', autoDetail: { text: 'GENUINE', from: 'offer', at: now }, offers: [offer], supplierId: sups[0], costPriceFils: 3500, costBy: { who: 'Best One', at: now, fils: 3500 }, costAi: true });
    await db.orders.update(o.id, { asks: [{ id: 'a1', supplierId: sups[0], phone: '971501130001', at: now, items: [oil.id], names: { [oil.id]: 'GEAR OIL 4LTR' }, text: 'x', via: 'link', replies: [] }] });
    const pad = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 20000 });
    await db.items.update(pad.id, { costPriceFils: 15000, supplierId: sups[1], costBy: { who: 'Best Two', at: now, fils: 15000 }, lineOff: { pctBp: 1000 } });
    const alt = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', unitPriceFils: 0 });
    return { id: o.id, mount: mount.id, work: work.id, oil: oil.id, pad: pad.id, alt: alt.id, sups };
  });

async function screen(browser, S) {
  const w = W[S.lang];
  const errors = [];
  const say = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const item = (id) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.items.get(x), id);
  const row = (id) => page.locator(`.list-row:visible:has([data-line="${id}"])`).first();
  const sheet = page.locator('.mantine-Modal-content:visible').last();
  const gone = async () => {
    for (let k = 0; k < 40 && (await page.locator('.mantine-Modal-content:visible').count()); k++) await wait(150);
  };
  const openCard = async () => {
    await press(row(ids.mount).locator(`[data-line="${ids.mount}"]`));
    await page.locator('[data-line-edit]:visible').waitFor();
    await wait(500);
  };
  const edit = async () => {
    await press(page.locator('[data-line-edit]:visible'));
    await page.locator('.line-sheet .sheet-footer button:visible').waitFor();
    await wait(700);
  };
  const button = () => page.locator('.line-sheet .sheet-footer button:visible').innerText();
  const fill = async (label, v) => {
    const f = page.locator(`.line-sheet [data-sum="${label}"] input:visible`).first();
    await f.fill(v);
    await f.blur();
    await wait(250);
  };
  let ids;
  try {
    await page.goto(BASE + '#/', { timeout: 90000 });
    await wait(2000);
    ids = await seed(page);
    await page.evaluate((x) => void (location.hash = `#/orders/${x}`), ids.id);
    await row(ids.mount).waitFor();
    await wait(1500);

    /* ---------- №9, №10 ---------- */
    const marks = await page.evaluate(() =>
      [...document.querySelectorAll('.job-lines .list-row')]
        .filter((r) => r.offsetParent && r.querySelector('[data-line]'))
        .map((r) => {
          const n = r.querySelectorAll('.qty-short, .line-twin, .part-note, .line-warranty, [data-coming], [data-line-doer], .labour-time, .line-off-note, [data-rough]:not(.price-add), .shelf-chip, [data-shop-now], [data-stock-panel], .app-set:not(:has(.labour-time))').length;
          return { id: r.querySelector('[data-line]').dataset.line, n, text: r.innerText.replace(/\n/g, ' | ') };
        }),
    );
    check(marks.length === 5, 'five lines', marks);
    check(marks.every((m) => m.n <= 1), 'one mark a line at the most', marks);
    check(marks.every((m) => !w.gone.test(m.text)), 'no «clarify», no where-from', marks.map((m) => m.text));
    const oil = marks.find((m) => m.id === ids.oil);
    check(oil.n === 1 && /GENUINE/.test(oil.text), 'the renamed oil: its description and «ask again», no more', oil);
    check((await row(ids.pad).locator('.line-off-note').count()) === 1, 'the pads: their discount', marks);
    check((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'no wider than the screen');
    await shot('1-lines');
    const ask = await row(ids.oil).locator('[data-ask-again]').boundingBox();
    check(!!ask && ask.height >= 28, '«ask again» can be hit', ask);

    /* ---------- №8 ---------- */
    const before = await item(ids.mount);
    check(before.approvalState === 'pending', 'the mount waits for the customer', before.approvalState);
    await openCard();
    check((await sheet.locator('[data-vin-catalogs] [data-catalog]').count()) >= 2, 'the catalogues at once');
    await shot('2-told');
    await edit();
    check((await button()) === w.save, 'its card: «Save»', await button());
    await shot('3-card');
    await page.keyboard.press('Escape');
    await gone();
    const looked = await item(ids.mount);
    check(looked.approvalState === 'pending' && looked.lastVersionId === before.lastVersionId, 'opened and closed — it waits as before', looked);
    await openCard();
    await edit();
    await press(page.locator('.line-sheet .sheet-footer button:visible'));
    await gone();
    await wait(600);
    check(JSON.stringify(await item(ids.mount)) === JSON.stringify(before), 'saved untouched — the line is the same to a letter', [await item(ids.mount), before]);
    await openCard();
    await edit();
    await fill('cost', '180');
    check((await button()) === w.save, 'another cost — the price stays, «Save»', await button());
    await press(page.locator('.line-sheet .sheet-footer button:visible'));
    await gone();
    await wait(900);
    const cost = await item(ids.mount);
    check(cost.approvalState === 'pending' && cost.costPriceFils === 18000 && cost.unitPriceFils === 30000 && cost.titleRu === before.titleRu, 'our cost saved — it waits where it was', cost);
    await openCard();
    await edit();
    await fill('price', '350');
    check((await button()) === w.again, 'another price — the button says it is asked again', await button());
    await shot('4-again');
    await press(page.locator('.line-sheet .sheet-footer button:visible'));
    await gone();
    await wait(900);
    const priced = await item(ids.mount);
    check(priced.approvalState === 'draft' && priced.unitPriceFils === 35000, 'another price saved — a draft', priced);
    check((await item(ids.work)).approvalState === 'pending', 'the labour still waits');
    await shot('5-new');
    await press(page.locator('.mantine-Notification-root:visible button', { hasText: w.undo }).first());
    await wait(1200);
    const undone = await item(ids.mount);
    check(undone.approvalState === 'pending' && undone.unitPriceFils === 30000 && undone.lastVersionId === before.lastVersionId, '«Undo» — it waits again, at the price told', undone);

    /* ---------- №7 ---------- */
    await press(page.locator('[data-line-act="suppliers"]:visible').first());
    const faces = page.locator('.ask-sheet [data-ask-face]:visible');
    await faces.first().waitFor();
    await wait(600);
    const three = await faces.evaluateAll((l) => l.map((x) => x.dataset.askFace));
    check(JSON.stringify(three) === JSON.stringify(ids.sups.slice(3)), 'the three ordered from most, in that order', [three, ids.sups]);
    await shot('6-ask');
    await page.keyboard.press('Escape');
    await gone();
    check(!errors.length, 'no errors in the console', errors);
  } catch (e) {
    await shot('failed').catch(() => undefined);
    check(false, String(e.message).slice(0, 400));
  }
  await ctx.close();
  console.log(say.join('\n'));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) await screen(browser, S);
  await browser.close();
  console.log(failed.length ? `\nFAILED ${failed.length}` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
