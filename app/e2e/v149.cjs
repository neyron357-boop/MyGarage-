/*
 * v1.49 (AI audit, package 2 «WhatsApp без потерь»): the mechanics' words a proposal on the job (Н9, Н10), a customer's question nobody
 * answered in «Сегодня» (Н11) and «Черновик ответа» in their chat. The garage's server, its WhatsApp and its AI are played in the page:
 * no server, no WhatsApp and nobody's chats are touched — every name, number and message is made up.
 *
 *   node e2e/v149.cjs [http://localhost:5173/]   — screenshots in test-results/v149/
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v149');
fs.mkdirSync(OUT, { recursive: true });
const DRAFT = 'Hello, your car will be ready today at 5 pm. We will send you the details.';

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
        // the very modules the app runs (a file edited under a running dev server is served as «…ts?t=…»)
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

      // A job of a customer with a number; an agreed line on it; the work group's note with what the mechanic found and finished.
      const seed = await page.evaluate(async () => {
        const { db } = await import(window.__url('db/db.ts'));
        const { waDigits } = await import(window.__url('domain/whatsapp.ts'));
        // a job in the garage now (its lines and the rows under them shown): not handed over, not booked
        const orders = (await db.orders.toArray()).filter((o) => ['diagnostics', 'awaiting_approval', 'awaiting_parts', 'in_progress', 'quality_check'].includes(o.stage) && !o.lineGroups?.length).sort((a, b) => a.number - b.number);
        for (const o of orders) {
          const c = await db.customers.get(o.customerId);
          const digits = waDigits(c?.whatsapp || c?.phone || '');
          if (!digits) continue;
          const items = await db.items.where('orderId').equals(o.id).toArray();
          const line = items.find((i) => i.kind === 'part' && !i.done) ?? items.find((i) => i.kind !== 'discount');
          if (!line) continue;
          await db.items.update(line.id, { approvalState: 'approved', done: false });
          const now = new Date().toISOString();
          await db.notes.add({ id: `note-${Date.now()}`, orderId: o.id, kind: 'text', text: 'Али: колодки поменяли, помпа течёт — менять.', createdAt: now, ai: { from: 'work', span: '10:02–10:15', msgs: ['false_g_1'], found: [{ name: 'WATER PUMP', kind: 'part' }], done: [line.id] } });
          return { orderId: o.id, customerId: c.id, chat: `${digits}@c.us`, phone: digits, name: c.name, line: line.id };
        }
        return null;
      });
      check(!!seed, `${tag}: a demo job of a customer with a number`);
      if (!seed) continue;

      // The server played: WhatsApp ready, the customer's chat — their question twenty minutes ago; the AI drafts the reply.
      await page.evaluate(
        async ({ s, draft }) => {
          const wa = await import(window.__url('services/whatsapp.ts'));
          const ai = await import(window.__url('services/ai.ts'));
          const trust = await import(window.__url('services/aiTrust.ts'));
          trust.setTrustTransport(async () => undefined);
          const t = Date.now() - 20 * 60_000;
          const last = { id: 'false_c_2', t, me: false, type: 'chat', text: 'when will my car be ready?', ack: 0 };
          const chats = [{ id: s.chat, name: s.name, group: false, phone: s.phone, unread: 1, t, archived: false, pinned: false, muted: false, self: false, last }];
          const messages = [
            { id: 'true_c_1', chat: s.chat, t: t - 3600_000, me: true, type: 'chat', text: 'Your car is with us', ack: 3 },
            { ...last, chat: s.chat },
          ];
          window.__asked = [];
          wa.setWaTransport(
            async (path, init) => {
              if (path === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 1 };
              if (path === 'chats') return { chats, total: 1, unread: 1 };
              if (path === 'messages') return { messages: init.query?.chat === s.chat ? messages : [] };
              if (path === 'picture') return {};
              return {};
            },
            () => '',
          );
          ai.setAiTransport(async (path, body) => {
            window.__asked.push(path);
            if (path === 'draft') return { text: draft, lang: 'en' };
            throw new Error(`no ai: ${path}`);
          });
          await wa.refreshWa();
          await wa.loadChats(true);
        },
        { s: seed, draft: DRAFT },
      );

      // Н9, Н10: the job — what the mechanic found and finished, one tap
      await page.goto(BASE + `#/orders/${seed.orderId}`);
      const offer = page.locator('[data-mechanic-offer]').first();
      await offer.waitFor({ timeout: 20000 }).catch(async (e) => {
        await shot('fail-mechanic');
        throw e;
      });
      await offer.scrollIntoViewIfNeeded();
      await settle(500);
      check((await offer.innerText()).includes('WATER PUMP'), `${tag}: the mechanic's find on the job`);
      await shot('1-mechanic');
      await page.locator('[data-mechanic-take]').first().click();
      await page.getByText(/По словам механика/).first().waitFor({ timeout: 10000 });
      await settle(600);
      check(await page.evaluate(async (s) => {
        const { db } = await import(window.__url('db/db.ts'));
        const items = await db.items.where('orderId').equals(s.orderId).toArray();
        return items.some((i) => i.titleEn === 'WATER PUMP') && (await db.items.get(s.line)).done === true;
      }, seed), `${tag}: «Добавить» — the line added, the finished one marked`);
      check((await page.locator('[data-mechanic-offer]').count()) === 0, `${tag}: the proposal gone once taken`);
      await shot('2-mechanic-taken');

      // Н11: «Сегодня» — the customer waits for an answer (fifteen minutes on)
      await page.goto(BASE + '#/');
      await page.getByText('Camry').first().waitFor({ timeout: 20000 });
      await page.waitForFunction(() => !!document.querySelector('.today-bell'), null, { timeout: 10000 });
      let found = false;
      for (let k = 0; k < 20 && !found; k++) {
        await page.locator('.today-bell').first().click();
        found = await page.locator('[data-today-reply]').first().waitFor({ timeout: 2500 }).then(() => true, () => false);
        if (!found) {
          await page.keyboard.press('Escape');
          await settle(1500);
        }
      }
      check(found, `${tag}: «Ждёт ответа» in «Сегодня»`);
      if (found) {
        const row = page.locator('.today-note:has([data-today-reply])').first();
        // the sheet up and still
        await settle(900);
        check((await row.innerText()).includes('ждёт ответа') && (await row.innerText()).includes('when will my car be ready?'), `${tag}: who waits and their words`);
        await shot('3-today-reply');
        await row.click();
        await page.waitForURL(/#\/whatsapp\/chat\//, { timeout: 10000 });
        const chip = page.locator('[data-wa-draft]').first();
        await chip.waitFor({ timeout: 15000 });
        await settle(600);
        await shot('4-chat-draft-chip');
        await chip.click();
        const field = page.locator('[data-wa-composer] textarea').first();
        await page.waitForFunction((d) => [...document.querySelectorAll('[data-wa-composer] textarea')].some((x) => x.value === d), DRAFT, { timeout: 10000 });
        check((await field.inputValue()) === DRAFT, `${tag}: the draft in the field, not sent`);
        check(await page.evaluate(() => window.__asked.includes('draft')), `${tag}: the AI asked for the draft`);
        await settle(400);
        await shot('5-chat-drafted');
      }
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e.stack || e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\nv1.49 e2e: ${errors.length} problem(s)\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nv1.49 e2e: all good');
})();
