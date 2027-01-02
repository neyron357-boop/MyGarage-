const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.170 — the notes №17–№18: «Напомнить» of a company with many invoices shows its card at once, the app does not stand still while the
 * statement is made (off the page); the sum is all that is owed; the words alone do not speak of a file; what was typed stays; what goes.
 *   node e2e/v1170.cjs [base]        ONLY=390|320|desk — one of them
 * Shots — test-results/v1170/. Invented data only; WhatsApp is played, no call leaves the page.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1170');
fs.mkdirSync(OUT, { recursive: true });
const SCREENS = [
  { name: 'desk', w: 1440, h: 900, lang: 'en', scheme: 'light', desk: true },
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const N = 14;
const failed = [];

const seed = (page) =>
  page.evaluate(async (N) => {
    await (await import('/src/services/seed.ts')).ensureSeed();
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { quickInvoice } = await import('/src/services/money.ts');
    const wa = await import('/src/services/whatsapp.ts');
    window.__sent = [];
    wa.setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0, later: true, outbox: true };
      if (p === 'chats') return { chats: [], total: 0, unread: 0 };
      if (p === 'number' || p === 'check') return { ok: true, chat: '971500000077@c.us' };
      if (p === 'outbox' && init?.method === 'POST') {
        window.__sent.push(...init.body.items);
        return { ok: true, items: init.body.items.map((x) => ({ key: x.key, state: 'sent', at: Date.now() })) };
      }
      if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
      return {};
    });
    await wa.refreshWa();
    // most of it months ago, one this month (not due yet): asked for with the rest
    let cid;
    for (let i = 0; i < N; i++) {
      const at = new Date(Date.now() - (i === N - 1 ? 0 : 70 + i) * 86_400_000).toISOString();
      await runAt(at, async () => {
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'T', number: String(10000 + i) }, make: 'Toyota', model: 'Hiace', customerId: cid, name: cid ? '' : 'Test Fleet', phone: cid ? '' : '0500000077', docLanguage: 'en', complaint: '', arrivedNow: true });
        cid ??= o.customerId;
        for (let j = 0; j < 5; j++) await addItem(o.id, { kind: j % 3 ? 'part' : 'labor', block: 'A', titleEn: `Test work ${j + 1}`, unitPriceFils: 10000, vatRateBp: 0 });
        await approveAll(o.id);
        await quickInvoice(o.id);
        await db.orders.update(o.id, { stage: 'delivered', archivedAt: at });
      });
    }
    await db.customers.update(cid, { type: 'company', companyName: 'Test Fleet LLC', payDay: 15 });
    const { loadDebtors } = await import('/src/services/debts.ts');
    return (await loadDebtors())[0].totalFils;
  }, N);

(async () => {
  let browser;
  for (const how of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      browser = await chromium.launch(how);
      break;
    } catch {
      // next
    }
  }
  for (const S of SCREENS) {
    const ok = (name, yes, more = '') => (console.log(`${yes ? 'ok  ' : 'FAIL'} ${S.name}: ${name}${more ? ` — ${more}` : ''}`), yes || failed.push(`${S.name}: ${name}`));
    const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
    await ctx.route((u) => u.origin !== new URL(BASE).origin && u.protocol.startsWith('http'), (r) => r.abort());
    await ctx.addInitScript(([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    }, [S.scheme, S.lang]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/ERR_FAILED|Failed to load/.test(m.text()) && errors.push(m.text()));
    let workers = 0;
    page.on('worker', (w) => /statement/.test(w.url()) && workers++);
    await page.goto(BASE);
    await page.waitForTimeout(1500);
    const total = await seed(page);
    ok('the debt is all the invoices', total === N * 50_000, String(total));
    await page.evaluate(() => (location.hash = '#/money?tab=debts'));
    const row = page.getByText('Test Fleet LLC').first();
    await row.waitFor();
    await page.waitForTimeout(700);
    // the app's own beat: the longest it stood still
    await page.evaluate(() => {
      window.__worst = 0;
      let last = performance.now();
      setInterval(() => {
        const n = performance.now();
        window.__worst = Math.max(window.__worst, n - last);
        last = n;
      }, 20);
    });
    await row.click();
    await page.waitForTimeout(500);
    await page.locator('button[data-debt-more], [data-debtor-more]').first().click().catch(() => undefined);
    const t0 = Date.now();
    await page.locator('[data-debt-remind]').first().click();
    const card = page.locator('[data-wa-ask]').first();
    await card.waitFor({ timeout: 20_000 });
    ok('the card at once', Date.now() - t0 < 2500, `${Date.now() - t0} ms`);
    const words = card.locator('textarea:not([aria-hidden])').first();
    const both = await words.inputValue();
    ok('all that is owed', both.includes('7,000.00') && /attached/.test(both), both);
    ok('the file is being made', (await card.locator('[data-wa-ask-making]').count()) === 1);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `${S.name}-both.png`) });
    await card.locator('[data-doc-way-pick="text"]').click();
    const alone = await words.inputValue();
    ok('the words alone do not speak of a file', alone.includes('7,000.00') && !/attach|statement/i.test(alone), alone);
    ok('no file shown with them', (await card.locator('[data-wa-ask-file]').count()) === 0);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${S.name}-text.png`) });
    await words.fill('Please pay today');
    await card.locator('[data-doc-way-pick="both"]').click();
    ok('with the file — its own words again', (await words.inputValue()) === both);
    await card.locator('[data-doc-way-pick="text"]').click();
    ok('what was typed is there', (await words.inputValue()) === 'Please pay today');
    // «Send» tapped while the file is being made, then the card taken off: nothing goes
    if (S.desk) {
      await card.locator('[data-doc-way-pick="both"]').click();
      const making = (await card.locator('[data-wa-ask-making]').count()) === 1;
      await card.getByRole('button', { name: /^Send$/ }).first().click();
      await page.evaluate(async () => {
        const { waAsks, forgetAsks } = await import('/src/services/waConfirm.ts');
        window.__kept = waAsks().map((a) => a.item);
        forgetAsks(waAsks().map((a) => a.id));
      });
      await page.waitForTimeout(12_000);
      ok('taken off while the file is made — not sent', making && (await page.evaluate(() => window.__sent.length)) === 0, `making ${making}`);
      await page.mouse.click(5, 5);
      await page.evaluate(async () => (await import('/src/services/waConfirm.ts')).askToSend(window.__kept));
      await card.waitFor();
    }
    await card.locator('[data-doc-way-pick="both"]').click();
    await card.locator('[data-wa-ask-making]').waitFor({ state: 'detached', timeout: 90_000 });
    const worst = await page.evaluate(() => Math.round(window.__worst));
    ok('the app did not stand still', worst < 1200, `${worst} ms`);
    ok('drawn off the page, once', workers === 1, String(workers));
    await card.getByRole('button', { name: /^(Send|Отправить)$/ }).first().click();
    await page.waitForFunction(() => window.__sent.length > 0, null, { timeout: 30_000 });
    const sent = await page.evaluate(() => {
      const p = window.__sent[0].parts;
      const bin = atob(p[0].data ?? '');
      return { n: p.length, caption: p[0].caption, solo: 'solo' in p[0], name: p[0].name, head: bin.slice(0, 5), pages: (bin.match(/\/Type \/Page\b(?!s)/g) ?? []).length };
    });
    ok('one message: the PDF with the words', sent.n === 1 && sent.caption === both && !sent.solo && sent.head === '%PDF-' && /^Statement - .*\.pdf$/.test(sent.name), JSON.stringify({ ...sent, caption: undefined }));
    ok('every invoice in it', sent.pages >= N + 1, `${sent.pages} pages`);
    ok('no errors', !errors.length, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(failed.length ? `FAILED ${failed.length}` : 'all ok');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(String(e).slice(0, 800));
  process.exit(1);
});
