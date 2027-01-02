/*
 * v1.168 — what the owner wrote down in his app, on the manager's devices: the book, its entry, the job, the debts. The records are made by the
 * very rules of the server (src/owner/pay.ts) and put in the base as the sync puts them. Invented data only.
 *   node e2e/v1168-manager.cjs [base]      Shots — test-results/v1168/
 */
const fs = require('fs');
const path = require('path');
const { launch } = require('./walook.cjs');
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const SHOTS = path.join(__dirname, '..', 'test-results', 'v1168');
fs.mkdirSync(SHOTS, { recursive: true });
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '320en', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const failed = [];

const seed = (page) =>
  page.evaluate(async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    await ensureSeed();
    const { db } = await import('/src/db/db.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll, leaveOnDebt } = await import('/src/services/flow.ts');
    const { quickInvoice } = await import('/src/services/money.ts');
    const { OWNER_TABLES } = await import('/src/owner/feed.ts');
    const { ownerGot } = await import('/src/owner/pay.ts');
    const job = async (number, make, model, name, price) => {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'Z', number }, make, model, name, phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair work', unitPriceFils: price });
      await approveAll(o.id);
      const inv = await quickInvoice(o.id);
      await leaveOnDebt(o.id, { amountFils: inv.totalFils, dueDate: new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10), signature: new Blob(['s'], { type: 'image/png' }) });
      return { o, inv };
    };
    const a = await job('52007', 'Toyota', 'Camry', 'Test Client One', 80_000);
    const b = await job('52014', 'Nissan', 'Patrol', 'Test Client Two', 60_000);
    const got = async (ask) => {
      const r = {};
      for (const t of OWNER_TABLES) r[t] = t === 'settings' ? await db.settings.get('main') : await db.table(t).toArray();
      const have = new Map((await db.counters.toArray()).map((c) => [c.name, c]));
      const x = ownerGot(r, ask, new Date().toISOString(), (n) => have.get(n));
      if (x.no) throw new Error(JSON.stringify(x));
      for (const c of x.changes) await db.table(c.t).put(c.d);
      await db.news.put(x.news);
    };
    await got({ id: 'phone-0001', inv: a.inv.id, f: a.inv.totalFils, way: 'transfer' });
    await got({ id: 'phone-0002', c: b.o.customerId, f: 20_000, way: 'cash' });
    return { a: a.o.id, b: b.o.id };
  });

(async () => {
  const browser = await launch();
  await Promise.all(
    SCREENS.map(async (S) => {
      const check = (ok, m, info) => {
        console.log(`${ok ? '✓' : '✗'} [${S.name}] ${m}${ok || info === undefined ? '' : ` ${JSON.stringify(info).slice(0, 600)}`}`);
        if (!ok) failed.push(m);
      };
      const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
      await ctx.addInitScript(([s, l]) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.scheme', s);
        localStorage.setItem('mygarage.lang', l);
      }, [S.scheme, S.lang]);
      const page = await ctx.newPage();
      page.setDefaultTimeout(15_000);
      page.on('pageerror', (e) => check(false, e.message));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && check(false, m.text().slice(0, 300)));
      const W = S.lang === 'ru' ? { t: 'Перевод · мимо кассы', c: 'Наличные · мимо кассы', said: 'владелец отметил сам' } : { t: 'Transfer · outside the till', c: 'Cash · outside the till', said: 'the owner recorded it' };
      const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${S.name}-${n}.png`) });
      const top = (sel) => page.locator(S.desk ? `${sel}:visible` : `.screen[data-role="top"] ${sel}`);
      const go = async (h) => {
        await page.evaluate((x) => void (location.hash = x), h);
        await page.waitForTimeout(1200);
      };
      const words = () => page.evaluate((desk) => (desk ? document.body : (document.querySelector('.screen[data-role="top"]') ?? document.body)).innerText, !!S.desk);
      try {
        await page.goto(`${BASE}#/money`);
        await page.waitForTimeout(2500);
        const id = await seed(page);
        await go('#/money/payments');
        await shot('1-payments');
        const pays = await words();
        check(pays.includes(W.t) && pays.includes(W.c), 'the payments of debts say how', pays);
        await go('#/money?tab=ledger');
        await page.waitForTimeout(600);
        await shot('2-book');
        const book = await words();
        // (the PC's table: the way, and under it that it is past the cash box)
        check(S.desk ? /Перевод\s*Мимо кассы/.test(book) && /Наличные\s*Мимо кассы/.test(book) : book.includes(W.t) && book.includes(W.c), 'the book says how', book);
        await top('*').getByText(S.desk ? 'Оплата заказа' : W.t, { exact: false }).last().click();
        await page.locator('[data-entry-sheet]').waitFor();
        await page.waitForTimeout(700);
        await shot('3-entry');
        const sheet = await page.locator('[data-entry-sheet]').innerText();
        check(sheet.includes(W.t) && sheet.includes(W.said), 'its sheet: how, and that the owner wrote it', sheet);
        const cut = await page.locator('[data-way-row]').evaluateAll((l) => l.flatMap((e) => [...e.querySelectorAll('*')].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow === 'hidden').map((x) => x.textContent)));
        check(!cut.length, 'not cut', cut);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(600);
        // «Зам»: said, though the payment closed its job — and that there is nothing to write down.
        await page.evaluate(() => [...document.querySelectorAll('[data-zam-corner]')].find((e) => e.getClientRects().length)?.click());
        await page.locator('[data-zam-story]').first().waitFor();
        await page.waitForTimeout(1200);
        await shot('6-zam');
        const zam = await page.evaluate(() => document.querySelector('[data-zam-story]')?.closest('[data-zam]')?.innerText ?? document.body.innerText);
        check(S.lang === 'ru' ? /Владелец получил/.test(zam) && /Уже записано/.test(zam) && !/запишите оплату/.test(zam) : /Recorded already/.test(zam), '«Зам» says it', zam);
        await page.evaluate(() => [...document.querySelectorAll('[data-zam-close]')].find((e) => e.getClientRects().length)?.click());
        await page.waitForTimeout(700);
        for (const [k, h] of [['4-job', `#/orders/${id.a}?tab=notes`], ['5-debts', '#/money?tab=debts']]) {
          await go(h);
          await shot(k);
          if (k !== '5-debts') check((await words()).includes(W.t), `${k}: says how`, await words());
          else check(!(await words()).includes('Test Client One'), 'the debt paid to the owner hangs no more');
        }
      } catch (e) {
        await shot('fail').catch(() => 0);
        check(false, e.message.split('\n').slice(0, 3).join(' '));
      }
      await ctx.close();
    }),
  );
  await browser.close();
  console.log(failed.length ? `\n${failed.length} FAILED` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
