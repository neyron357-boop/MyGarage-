/*
 * v1.60 «Ответ как я»: the button in a chat's field — the reply the manager would send, as his bubbles; «Ещё» — another, «Изменить» —
 * into the field, «Отправить · 2» — his two messages in order, by his tap only. The garage's server, its WhatsApp and its AI are played
 * in the page: no server, no WhatsApp and nobody's chats are touched — every name, number and message is made up.
 *
 *   node e2e/v160.cjs [http://localhost:5173/]   — screenshots in test-results/v160/
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v160');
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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const size of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      const phone = size.width < 768;
      const tag = phone ? 'phone' : 'pc';
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: phone ? 2 : 1, locale: 'ru-RU', hasTouch: phone, isMobile: phone });
      await ctx.addInitScript(() => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.lang', 'ru');
        window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const settle = (ms) => page.waitForTimeout(ms);

      await page.goto(BASE + '#/settings?tab=data');
      await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
      await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 30000 });
      await page.goto(BASE + '#/');
      await page.getByText('Camry').first().waitFor({ timeout: 30000 });
      await settle(800);

      // A job in the garage of a customer with a number.
      const seed = await page.evaluate(async () => {
        const { db } = await import(window.__url('db/db.ts'));
        const { waDigits } = await import(window.__url('domain/whatsapp.ts'));
        const orders = (await db.orders.toArray()).filter((o) => ['diagnostics', 'awaiting_approval', 'awaiting_parts', 'in_progress', 'quality_check'].includes(o.stage)).sort((a, b) => a.number - b.number);
        for (const o of orders) {
          const c = await db.customers.get(o.customerId);
          const digits = waDigits(c?.whatsapp || c?.phone || '');
          if (digits) return { orderId: o.id, number: o.number, chat: `${digits}@c.us`, phone: digits, name: c.name };
        }
        return null;
      });
      check(!!seed, `${tag}: a demo job of a customer with a number`);
      if (!seed) continue;

      // The server played: WhatsApp ready, the customer asked; the AI writes his reply — another one when told what was shown.
      await page.evaluate(async (s) => {
        const wa = await import(window.__url('services/whatsapp.ts'));
        const ai = await import(window.__url('services/ai.ts'));
        const t = Date.now() - 6 * 60_000;
        const last = { id: 'false_c_2', t, me: false, type: 'chat', text: 'bro is my car ready?', ack: 0 };
        const chats = [{ id: s.chat, name: s.name, group: false, phone: s.phone, unread: 1, t, archived: false, pinned: false, muted: false, self: false, last }];
        const messages = [{ id: 'true_c_1', chat: s.chat, t: t - 3600_000, me: true, type: 'chat', text: 'Ok. i will tell to mechanic', ack: 3 }, { ...last, chat: s.chat }];
        window.__asked = [];
        window.__sent = [];
        wa.setWaTransport(
          async (path, init) => {
            if (path === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 1 };
            if (path === 'chats') return { chats, total: 1, unread: 1 };
            if (path === 'messages') return { messages: init.query?.chat === s.chat ? messages : [] };
            if (path === 'send') {
              window.__sent.push(init.body.text);
              const m = { id: `true_c_${10 + window.__sent.length}`, chat: init.body.chat, t: Date.now(), me: true, type: 'chat', text: init.body.text, ack: 1 };
              messages.push(m);
              return { ok: true, msg: m };
            }
            return {};
          },
          () => '',
        );
        ai.setAiTransport(async (path, body) => {
          if (path !== 'my-reply') throw new Error(`no ai: ${path}`);
          window.__asked.push(body);
          await new Promise((r) => setTimeout(r, 400));
          if (body.avoid?.length) return { variants: [{ messages: ['Wait i will check brother'] }], lang: 'en' };
          return { variants: [{ messages: ['Not yet', 'Tomorrow inshalah'] }, { messages: ['In process'] }], lang: 'en' };
        });
        await wa.refreshWa();
        await wa.loadChats(true);
      }, seed);

      await page.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(seed.chat)}`);
      const btn = page.locator('[data-wa-mine-btn]').first();
      await btn.waitFor({ timeout: 20000 });
      await settle(800);
      await shot('1-button');
      // nothing is asked before the tap
      check((await page.evaluate(() => window.__asked.length)) === 0, `${tag}: the AI is not asked before the tap`);
      await btn.click();
      await page.locator('[data-wa-mine="busy"]').first().waitFor({ timeout: 5000 });
      await shot('2-writing');
      await page.locator('[data-wa-mine-bubbles]').first().waitFor({ timeout: 10000 });
      await settle(400);
      const bubbles = await page.locator('.wa-mine-bubble').allInnerTexts();
      check(bubbles.join('|') === 'Not yet|Tomorrow inshalah', `${tag}: his two messages shown as bubbles`);
      const q = await page.evaluate(() => window.__asked[0]);
      check(q.chat === seed.chat && /customer/.test(q.kind) && q.facts.some((f) => f.startsWith(`Job №${seed.number}`)), `${tag}: the chat, its kind and the job's facts asked`);
      check((await page.locator('[data-wa-mine-btn]').count()) === 0, `${tag}: the button away while the card is open — «Ещё» asks again`);
      await shot('3-reply');
      // «Ещё»: the second variant, then a new one — told what was shown
      await page.locator('[data-wa-mine-more]').click();
      await settle(300);
      check((await page.locator('.wa-mine-bubble').allInnerTexts()).join('|') === 'In process' && (await page.locator('.wa-mine-count').innerText()) === '2/2', `${tag}: «Ещё» — the next variant`);
      await page.locator('[data-wa-mine-more]').click();
      await page.locator('.wa-mine-bubble', { hasText: 'Wait i will check brother' }).waitFor({ timeout: 10000 });
      const q2 = await page.evaluate(() => window.__asked[1]);
      check(JSON.stringify(q2.avoid) === JSON.stringify([['Not yet', 'Tomorrow inshalah'], ['In process']]), `${tag}: a new one asked, not the ones shown`);
      // «Изменить»: into the field, then his own words and his send
      await page.locator('[data-wa-mine-edit]').click();
      await settle(300);
      const field = page.locator('[data-wa-composer] textarea').first();
      check((await field.inputValue()) === 'Wait i will check brother', `${tag}: «Изменить» — the reply in the field`);
      check((await page.locator('[data-wa-mine]').count()) === 0, `${tag}: the card gone`);
      await field.fill('Wait i will check brother. 10 min');
      await page.locator('[data-wa-send]').click();
      await page.waitForFunction(() => window.__sent.length === 1, null, { timeout: 10000 });
      // the first reply again — sent as two messages, in order, by the tap
      await page.locator('[data-wa-mine-btn]').first().click();
      await page.locator('[data-wa-mine-send]').waitFor({ timeout: 10000 });
      check((await page.locator('[data-wa-mine-send]').innerText()).includes('2'), `${tag}: «Отправить · 2»`);
      await shot('4-send-two');
      await page.locator('[data-wa-mine-send]').click();
      await page.waitForFunction(() => window.__sent.length === 3, null, { timeout: 10000 });
      check(JSON.stringify(await page.evaluate(() => window.__sent)) === JSON.stringify(['Wait i will check brother. 10 min', 'Not yet', 'Tomorrow inshalah']), `${tag}: sent only by taps, his two messages in order`);
      await settle(1200);
      await shot('5-sent');
      // counted: one edited, one sent as it was (the numbers only — services/aiTrust.ts)
      const counted = await page.evaluate(() => JSON.parse(localStorage.getItem('mygarage.aiTrust') || '{}'));
      const day = Object.values(counted)[0]?.mine ?? {};
      check(day.edited === 1 && day.taken === 1, `${tag}: counted — one changed, one sent as it was (${JSON.stringify(day)})`);
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e.stack || e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\nv1.60 e2e: ${errors.length} problem(s)\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nv1.60 e2e: all good');
})();
