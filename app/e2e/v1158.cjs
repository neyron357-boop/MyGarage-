const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.158 — №41 «По своим местам»: a phone has no row of tiles under the job's lines. By the lines' tabs — the truck («Поставщики», how many of those asked have
 * answered on it) and the cart («Заказать»: pale while the customer has agreed to none of it, and it opens; nothing to order, or «Закупка» over the agreed
 * part — none). In the card of the total — «Скидка» (given — its row instead) and «Прибыль владельцу». Several groups — the tabs scroll, the signs stand.
 * A PC — the same actions in words under the lines, the count on the suppliers.
 * WhatsApp is played in the page — nothing goes out.
 *   node e2e/v1158.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1158/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1158');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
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

const seed = (page) =>
  page.evaluate(async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const { db, uid } = await import('/src/db/db.ts');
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
    const sups = [];
    for (const [k, name] of ['Al Noor Auto Parts', 'Deira Spares', 'Blue Gulf', 'Sand Hill Trading', 'Quiet Motors'].entries()) sups.push(await saveSupplier({ name, phone: `+97150112000${k + 1}`, makes: ['Kia'] }));
    const job = async (number, lines) => {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number }, make: 'Kia', model: 'Sportage', year: 2017, name: 'Test Client', phone: '+971500000031', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
      const ids = [];
      for (const x of lines) ids.push((await addItem(o.id, { kind: 'part', block: 'A', qty: 1, ...x })).id);
      return { id: o.id, ids };
    };
    const one = await job('14351', [{ titleEn: 'FRONT LOWER ARM', unitPriceFils: 32000, costPriceFils: 20000 }, { titleEn: 'STABILIZER LINK', qty: 2, unitPriceFils: 6000, costPriceFils: 3500 }, { titleEn: 'ENGINE MOUNTING', unitPriceFils: 26000, costPriceFils: 15000 }]);
    // Four asked two hours ago, three of them answered; a fifth one's turn has not come.
    const at = new Date(Date.now() - 2 * 3600000).toISOString();
    const ask = (s, x = {}) => ({ id: 'q' + s.id, supplierId: s.id, phone: s.phone.slice(1), at, items: one.ids, text: 'x', via: 'server', ...x });
    await db.orders.update(one.id, { asks: [...sups.slice(0, 4).map((s, k) => ask(s, k < 3 ? { replies: [{ id: 'm' + k, at, text: 'x', lines: 1 }] } : {})), ask(sups[4], { at: new Date(Date.now() + 1200000).toISOString() })] });
    await db.items.update(one.ids[0], { offers: [{ id: uid(), kind: 'oem', supplierId: sups[0].id, costFils: 20000 }] });
    const labour = await job('14352', [{ kind: 'labor', titleEn: 'OIL CHANGE', unitPriceFils: 9000 }]);
    return { one, labour };
  });

async function screen(browser, S) {
  const say = [];
  const errors = [];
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
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(1200));
  const at = (sel) => page.locator(`${S.desk ? '' : '.screen[data-role="top"] '}${sel}:visible`);
  const acts = async () => (await at('[data-line-act]').evaluateAll((l) => l.map((x) => x.dataset.lineAct))).sort().join();
  const act = (k) => at(`[data-line-act="${k}"]`).first();
  const db = (fn, arg) => page.evaluate(fn, arg);
  const modal = page.locator('.mantine-Modal-content:visible');
  const close = async () => {
    await page.keyboard.press('Escape');
    await modal.first().waitFor({ state: 'detached' });
    await wait(500);
  };
  /** The signs and the buttons: whole, ≥ 44, none over another or past the screen; a word never broken. */
  const fits = async (what) => {
    const bad = await page.evaluate(([least, width]) => {
      const top = document.querySelector('.screen[data-role="top"]');
      const seen = (e) => e.getBoundingClientRect().width > 0 && (!top || top.contains(e));
      const all = [...document.querySelectorAll('[data-line-act], .lg-tabs, .lg-send')].filter(seen);
      const out = [];
      for (const e of all) {
        const r = e.getBoundingClientRect();
        const name = e.dataset.lineAct || e.className;
        if (e.matches('[data-line-act]') && (r.height < least || r.width < least)) out.push(['small', name, r.width, r.height]);
        if (r.left < 0 || r.right > width + 0.5) out.push(['out', name, r.right]);
        if (e.matches('button') && e.scrollWidth > e.clientWidth + 6) out.push(['cut', name]);
        for (const o of all) {
          const q = o.getBoundingClientRect();
          if (o !== e && r.left < q.right - 0.5 && r.right > q.left + 0.5 && r.top < q.bottom - 0.5 && r.bottom > q.top + 0.5) out.push(['over', name, o.dataset.lineAct || o.className]);
        }
      }
      if (document.documentElement.scrollWidth > width + 1) out.push(['wide', document.documentElement.scrollWidth]);
      return out;
    }, [S.desk ? 33.5 : 43.5, S.w]);
    check(!bad.length, `${what}: nothing cut, small or over another`, bad);
  };
  try {
    await page.goto(BASE + '#/', { timeout: 90000 });
    await wait(2500);
    const { one, labour } = await seed(page);

    /* ---------- each in its own place ---------- */
    await go(`#/orders/${one.id}`);
    check((await acts()) === 'buy,discount,owner,suppliers', 'the four actions, each once', await acts());
    check((await act('suppliers').locator('[data-line-act-n]').innerText()) === '3/4', 'the truck: three of the four asked have answered (whose turn has not come is not counted)', await act('suppliers').innerText());
    check((await act('buy').getAttribute('data-pale')) === 'true', 'the cart is pale: the customer has agreed to nothing');
    if (!S.desk) {
      check((await at('.add-extras').count()) === 0, 'no row of tiles under the lines');
      const where = await page.evaluate(() => {
        const q = (s) => [...document.querySelectorAll(`.screen[data-role="top"] ${s}`)].find((e) => e.getBoundingClientRect().width > 0)?.getBoundingClientRect();
        const [tab, truck, cart, total, off] = [q('.lg-tabs'), q('[data-line-act="suppliers"]'), q('[data-line-act="buy"]'), q('[data-job-sums]'), q('[data-line-act="discount"]')];
        return { row: Math.abs(tab.top + tab.height / 2 - truck.top - truck.height / 2) < 8 && truck.left >= tab.right && cart.left >= truck.right, card: off.top >= total.top && off.bottom <= total.bottom };
      });
      check(where.row && where.card, 'the signs in the row of the group, the buttons in the card of the total', where);
    }
    await shot('1-job');
    await fits('the job');
    await at('[data-job-sums]').scrollIntoViewIfNeeded();
    await wait(400);
    await shot('2-total');

    /* ---------- each of them opens ---------- */
    await press(act('suppliers'));
    await modal.locator('[data-ask-quick], [data-ask-all-window]').first().waitFor();
    await wait(500);
    check(true, 'the truck — the suppliers');
    await close();
    await press(act('buy'));
    await modal.first().waitFor();
    await wait(700);
    check((await modal.count()) === 1, 'a pale cart opens all the same');
    await shot('3-buy');
    await close();
    await press(act('owner'));
    await page.locator('[data-owner-check]').waitFor();
    await wait(500);
    check(true, '«Прибыль владельцу» — its sheet');
    await close();
    await press(act('discount'));
    await modal.first().waitFor();
    await wait(500);
    await shot('4-discount');
    await close();
    await db(async (id) => (await import('/src/services/discount.ts')).setDiscount(id, { pctBp: 1000 }), one.id);
    await wait(700);
    if (await page.locator('[data-line="discount"]:visible').count()) {
      check((await acts()) === 'buy,owner,suppliers', 'a discount given — its row over the total, no second one', await acts());
      await at('[data-job-sums]').scrollIntoViewIfNeeded();
      await wait(300);
      await shot('5-discounted');
    }

    /* ---------- the customer agreed: «Закупка» over the part, no cart ---------- */
    const agree = (ids) => db(async (x) => {
      const { db: d } = await import('/src/db/db.ts');
      for (const i of x) await d.items.update(i, { approvalState: 'approved' });
    }, ids);
    await agree(one.ids.slice(0, 2));
    await wait(1000);
    check((await page.locator('[data-part-act="buy"]:visible').count()) === 1 && !(await acts()).includes('buy'), 'two lines agreed — «Закупка» over them, no cart beside it', await acts());
    await shot('6-agreed-some');
    await agree(one.ids);
    await wait(1000);
    const buys = (await page.locator('[data-part-act="buy"]:visible').count()) + (await at('[data-line-act="buy"]').count());
    check(buys === 1 && !(await act('buy').getAttribute('data-pale').catch(() => null)), 'all agreed — one way to order, not pale', buys);
    await shot('6-agreed');

    /* ---------- several groups ---------- */
    const many = await db(async (o) => {
      const { addLineGroup, renameLineGroup, moveToGroup } = await import('/src/services/lineGroups.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      for (const name of ['Front suspension', 'Air conditioning']) {
        const g = await addLineGroup(o.id);
        await renameLineGroup(o.id, g.id, name);
        const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: name.toUpperCase() + ' KIT', unitPriceFils: 12000 });
        await moveToGroup([i.id], g.id);
      }
      return (await (await import('/src/db/db.ts')).db.orders.get(o.id)).lineGroups.length;
    }, one);
    await wait(900);
    const tabs = await at('.lg-tabs [role="tab"]').evaluateAll((l) => l.map((x) => ({ w: x.getBoundingClientRect().width, t: x.innerText })));
    check(many === 3 && tabs.length === 3 && tabs.every((x) => x.w >= 80), 'three groups: their names are not squeezed', tabs);
    await shot('7-groups');
    await fits('three groups');
    // v1.164.1: the open group's «⌄» (one more tap — its sheet) not under the fade at the row's end, whichever group it is
    const openTab = () => page.evaluate(() => {
      const row = [...document.querySelectorAll('.screen[data-role="top"] .lg-tabs .scroll-tabs')].find((e) => e.getBoundingClientRect().width > 0);
      const [r, tab, more] = [row, row.querySelector('[data-active="true"]'), row.querySelector('[data-active="true"] .lg-tab-more')].map((e) => e.getBoundingClientRect());
      return { row: [r.left, r.right], tab: [tab.left, tab.right], more: [more.left, more.right], at: row.scrollLeft };
    });
    const whole = async (which) => {
      if (S.desk) return;
      const o = await openTab();
      // (320 px: the name is longer than the row — it is read from its start)
      const fits = o.tab[1] - o.tab[0] + 14 <= o.row[1] - o.row[0];
      check(fits ? o.more[1] <= o.row[1] - 24 && o.tab[0] >= o.row[0] : Math.abs(o.tab[0] - o.row[0]) < 1, `${which} group open — seen with its «⌄»`, o);
    };
    await press(at('.lg-tabs [role="tab"]').nth(1));
    await wait(900);
    await whole('the middle');
    await shot('8-middle-group');
    await press(at('.lg-tabs [role="tab"]').last());
    await wait(900);
    await whole('the last');
    check((await acts()).includes('suppliers') && (await act('suppliers').isVisible()), 'the last group open — the signs stand');
    await shot('8-last-group');
    await fits('the last group');

    /* ---------- no parts: nothing of them ---------- */
    await go(`#/orders/${labour.id}`);
    check((await acts()) === 'discount', 'work alone: no truck, no cart, no profit — the discount stays', await acts());
    await shot('9-work');
    await fits('work alone');
  } catch (e) {
    failed.push(`[${S.name}] ${e.message.split('\n')[0]}`);
    say.push(`✗ [${S.name}] ${e.message.split('\n').slice(0, 6).join(' | ')}`);
    await shot('error').catch(() => undefined);
  }
  check(!errors.length, 'the console is clean', errors);
  console.log(say.join('\n'));
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) await screen(browser, S);
  await browser.close();
  console.log(failed.length ? `\nFAILED ${failed.length}:\n${failed.join('\n')}` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
