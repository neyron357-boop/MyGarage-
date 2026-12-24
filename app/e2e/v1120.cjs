const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
/*
 * v1.120: «скиньте локацию» — the garage's server answers by itself (its reading and sending: server/test/placeAsk.test.mjs). Here
 * the app's part, on the phone (RU) and on the PC (EN, dark): the switch in «Автоматизация» — only with a server that does it; the
 * AI's card «Локация отправлена» with the chat's name, «Отменить» — the messages taken back; «/» sends the same words, photo and pin
 * as before. The server is played in the page; every name and number is made up.
 *
 * Usage: npm run dev -- --port 5173, then: node e2e/v1120.cjs [outDir]
 */
const OUT = process.argv[2] || path.join(__dirname, '..', 'test-results', 'v1120');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
fs.mkdirSync(OUT, { recursive: true });
const CHAT = '971501234567@c.us';

async function playServer(page) {
  await page.evaluate(async (CHAT) => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const { db } = await import('/src/db/db.ts');
    const s = await db.settings.get('main');
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 200;
    const g = c.getContext('2d');
    g.fillStyle = '#667';
    g.fillRect(0, 0, 320, 200);
    await db.settings.put({ ...s, name: 'Test Garage LLC', address: 'Industrial Area 4, Dubai', googleMapsUrl: 'https://maps.app.goo.gl/TestGarage1', place: { point: { lat: 25.2854, lng: 55.3843 }, landmarks: 'behind the petrol station', photo: c.toDataURL('image/jpeg') } });
    const t = Date.now() - 60_000;
    const last = { id: `false_${CHAT}_Q1`, t, me: false, type: 'chat', text: 'Bro send garage location', ack: 0 };
    const chats = [{ id: CHAT, name: 'Ali Test', group: false, phone: '971501234567', unread: 1, t, archived: false, pinned: false, muted: false, self: false, last }];
    const world = (window.__wa = { calls: [], placeAsk: true });
    let n = 0;
    const mine = (over) => ({ ok: true, msg: { id: `true_${CHAT}_S${++n}`, chat: CHAT, t: Date.now(), me: true, type: 'chat', text: '', ack: 1, ...over } });
    setWaTransport(async (p, init = {}) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 1, later: true, turns: true, placeAsk: world.placeAsk };
      if (p === 'chats') return { chats, total: 1, unread: 1 };
      if (p === 'messages') return { messages: [{ ...last, chat: CHAT }], more: false };
      if (p === 'number') return { ok: true, chat: CHAT };
      if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
      if (['delete', 'place', 'file', 'send'].includes(p)) {
        world.calls.push({ p, body: init.body instanceof Blob ? undefined : init.body, query: init.query });
        if (p === 'place') return mine({ type: 'location', place: { lat: init.body.lat, lng: init.body.lng } });
        if (p === 'file') return mine({ type: 'image', text: init.query?.caption ?? '' });
        return mine({ text: init.body?.text ?? '' });
      }
      throw new SyncError(404, 'not found');
    });
  }, CHAT);
}

async function run(browser, { name, phone, lang, scheme }) {
  const errors = [];
  const say = (ok, what) => {
    if (!ok) throw new Error(`v1120 e2e (${name}): ${what}`);
    console.log('ok', name, what);
  };
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone, locale: lang === 'ru' ? 'ru-RU' : 'en-US' });
  await ctx.addInitScript(
    ([l, s]) => {
      localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.lang', l);
      localStorage.setItem('mygarage.scheme', s);
    },
    [lang, scheme],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push('console: ' + m.text().slice(0, 300)));
  const settle = (ms = 600) => page.waitForTimeout(ms);
  const shot = async (n) => {
    await page.screenshot({ path: `${OUT}/${name}-${n}.png` });
  };
  const calls = () => page.evaluate(() => window.__wa.calls);
  const state = (placeAsk) =>
    page.evaluate(async (on) => {
      const { getWaStatus, waSaid } = await import('/src/services/whatsapp.ts').then((m) => ({ getWaStatus: m.waCall, waSaid: m.waSaid }));
      window.__wa.placeAsk = on;
      waSaid({ t: 'state', state: await getWaStatus('status') });
    }, placeAsk);
  try {
    await page.goto(BASE + '#/');
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    await playServer(page);
    await state(true);

    // 1. the switch: on by default, kept when touched; a server of before — no switch
    await page.goto(BASE + '#/whatsapp/auto');
    const sw = page.locator('[data-wa-auto="chats-place"]').last();
    await sw.waitFor({ state: 'attached' });
    say(await sw.isChecked(), 'the switch is on by default');
    await sw.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await settle();
    await shot('1-switch');
    const kept = () => page.evaluate(async () => (await (await import('/src/db/db.ts')).db.settings.get('main')).waAuto?.chats?.place);
    await sw.evaluate((e) => e.click());
    await settle(300);
    say((await kept()) === false, 'switched off — kept in the settings');
    await sw.evaluate((e) => e.click());
    await settle(300);
    say((await kept()) === true, 'on again');
    await state(false);
    await settle(200);
    say((await page.locator('[data-wa-auto="chats-place"]').count()) === 0, 'a server that does not do it — no switch');
    await state(true);

    // 2. the server sent it: the AI's card, once; «Отменить» takes it back
    const gone = (key) =>
      page.evaluate(
        async ([k, chat]) => {
          const { waSaid } = await import('/src/services/whatsapp.ts');
          waSaid({ t: 'outbox', item: { key: k, state: 'sent', at: Date.now(), chat, title: 'Ali Test', msgs: ['true_a', 'true_b'] } });
        },
        [key, CHAT],
      );
    await gone('place:q1');
    const card = page.locator('[data-ai-notice="place"]');
    await card.waitFor();
    await settle(500);
    say(new RegExp(lang === 'ru' ? 'Локация отправлена' : 'Location sent').test(await card.innerText()) && /Ali Test/.test(await card.innerText()), 'the card says what went and to whom');
    await shot('2-card');
    await card.locator('.ai-undo').click();
    await settle(400);
    say(JSON.stringify((await calls()).filter((c) => c.p === 'delete').map((c) => c.body.id)) === '["true_a","true_b"]', '«Отменить» takes back all that went');
    await gone('place:q2');
    await card.waitFor();
    await settle(400);
    await page.locator('[data-ai-place]').click();
    await page.waitForFunction((c) => decodeURIComponent(location.hash).includes(c), CHAT);
    say(true, 'a tap on the card — the chat');

    // 3. «/» sends the same as before
    const field = page.locator('[data-wa-field]').last();
    await field.waitFor();
    await field.click();
    await field.type('/');
    await page.locator('[data-wa-slash-place]').last().click();
    const words = page.locator('[data-wa-place-text]').last();
    await words.waitFor();
    await settle();
    say((await words.inputValue()).startsWith('📍 *Test Garage LLC*\nIndustrial Area 4, Dubai\nLandmarks: behind the petrol station\n\nGoogle Maps: https://maps.app.goo.gl/TestGarage1\n\n2GIS: '), 'the words of «/» are the same');
    await page.locator('[data-wa-place-lang="ru"]').click();
    await page.waitForFunction(() => /\nОриентиры: /.test([...document.querySelectorAll('[data-wa-place-text]')].at(-1)?.value ?? ''), null, { timeout: 5000 });
    say(true, '… and in Russian');
    await shot('3-slash');
    await page.locator('[data-wa-place-send]').click();
    for (let i = 0; i < 40 && (await calls()).filter((c) => c.p === 'place').length < 1; i++) await settle(150);
    const sent = (await calls()).filter((c) => c.p !== 'delete').map((c) => c.p);
    say(sent.join() === 'file,place', '«/»: the photo with the words, then the pin');
    if (errors.length) throw new Error(errors.join('\n'));
    say(true, 'no errors in the page');
  } catch (e) {
    await shot('failed').catch(() => undefined);
    if (errors.length) console.error(errors.join('\n'));
    throw e;
  } finally {
    await ctx.close();
  }
}

(async () => {
  const how = { ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--enable-unsafe-swiftshader'] };
  // (the garage's PC has no browser of Playwright's own: its Chrome or Edge)
  const browser = await chromium.launch(how).catch(() => chromium.launch({ ...how, channel: 'chrome' })).catch(() => chromium.launch({ ...how, channel: 'msedge' }));
  try {
    await Promise.all([run(browser, { name: 'phone', phone: true, lang: 'ru', scheme: 'light' }), run(browser, { name: 'pc', phone: false, lang: 'en', scheme: 'dark' })]);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
