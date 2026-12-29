const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
/*
 * A paired device whose database the browser dropped (v1.133.1), on the real server code in this process and a temp folder: the
 * IndexedDB is taken away under the running app and with the app closed (its localStorage — the pairing, the cursor — stays); the jobs,
 * this device's own one too, are back by themselves, the garage's settings on the server are as they were, no starter record goes
 * there; with the server out of reach the board says the data is coming and offers no demo. Invented data only; shots in
 * test-results/v11331/.
 *   node e2e/v11331.cjs [base]   (a running dev server: npm run dev)
 */
const BASE = (process.argv[2] || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v11331');
const check = (is, m) => {
  if (!is) throw new Error(m);
  console.log('✓', m);
};
const until = async (what, fn, ms = 20000) => {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await fn().catch(() => undefined);
    if (last) return last;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`not in time: ${what}`);
};

async function garage() {
  const src = (f) => import(`file:///${path.join(__dirname, '..', '..', 'server', 'src', f).replace(/\\/g, '/')}`);
  const [{ createApi, createPairing }, { loadConfig }, { createEvents }, { createRelay }, { openStore }] = await Promise.all(['api.mjs', 'config.mjs', 'events.mjs', 'relay.mjs', 'store.mjs'].map(src));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-lost-e2e-'));
  const store = openStore(dir, { keepBackups: 1 });
  const pairing = createPairing();
  const events = createEvents();
  const relay = createRelay({ store, base: 'http://127.0.0.1:9/relay', fetchImpl: async () => new Response('{}') });
  const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: new URL(BASE).origin });
  const api = createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, relay });
  let down = false;
  const server = http.createServer((req, res) => (down ? req.destroy() : api(req, res)));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    store,
    url: `http://127.0.0.1:${server.address().port}`,
    code: () => pairing.issue().code,
    down: (is) => {
      down = is;
      if (is) server.closeAllConnections();
    },
    close: () => {
      relay.stop();
      events.closeAll();
      server.closeAllConnections();
      server.close();
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const g = await garage();
  let browser;
  for (const channel of [undefined, 'chrome', 'msedge']) if (!browser) browser = await chromium.launch(channel ? { channel } : {}).catch(() => undefined);
  const errors = [];
  try {
    for (const [name, view] of [['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ['pc', { viewport: { width: 1440, height: 900 } }]]) {
      const ctx = await browser.newContext({ ...view, locale: 'ru-RU', serviceWorkers: 'block' });
      await ctx.addInitScript(() => location.protocol === 'about:' || localStorage.setItem('mygarage.lang', 'ru'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await page.goto(BASE);
      await until('the app', () => page.evaluate(async () => !!(await (await import('/src/db/db.ts')).db.settings.get('main'))));
      const first = name === 'phone';
      const own = await page.evaluate(
        async ({ url, code, first, name }) => {
          const e = await import('/src/services/sync/engine.ts');
          const { db } = await import('/src/db/db.ts');
          const { checkIn } = await import('/src/services/orders.ts');
          const { saveSettings } = await import('/src/services/settings.ts');
          const job = (n) => checkIn({ plate: { emirate: 'DXB', code: 'Q', number: n }, make: 'Toyota', model: 'Camry', name: 'Demo', phone: '0501112233', docLanguage: 'en', complaint: name, arrivedNow: true });
          if (first) {
            for (let i = 0; i < 3; i++) await job(`5000${i}`);
            await saveSettings({ cashStartFils: 777_00, phone: '+971500000001' });
          }
          await e.finishPairing(await e.pairDevice(url, code, name), first ? 'send' : 'take');
          const o = await job(first ? '60001' : '60002');
          await e.syncNow();
          return { id: o.id, n: await db.orders.count() };
        },
        { url: g.url, code: g.code(), first, name },
      );
      const counts = () => JSON.stringify(g.store.counts().byTable);
      const before = counts();
      const settings = JSON.stringify(g.store.record('settings', 'main'));
      const lose = async (p) => {
        const cdp = await ctx.newCDPSession(p);
        await cdp.send('Storage.clearDataForOrigin', { origin: new URL(BASE).origin, storageTypes: 'indexeddb' });
        await cdp.detach();
      };
      const whole = (p) => () =>
        p.evaluate(async ({ id, n }) => {
          const { db } = await import('/src/db/db.ts');
          const { syncState } = await import('/src/services/sync/config.ts');
          return !syncState().refill && (await db.orders.count()) === n && !!(await db.orders.get(id)) && (await db.settings.get('main'))?.cashStartFils === 77700;
        }, own);

      await lose(page);
      // the running app touches its database again (a tap, a round of syncing)
      await page.evaluate(async () => void (await (await import('/src/db/db.ts')).db.orders.count())).catch(() => undefined);
      await until(`${name}: everything back under the running app`, whole(page));
      check(true, `${name}: dropped under the running app — all jobs back by themselves, its own one too`);
      // (the app opens its page again 2.5 s after the loss)
      await page.waitForTimeout(4000);
      check(counts() === before && JSON.stringify(g.store.record('settings', 'main')) === settings, `${name}: the server's settings and lists untouched`);

      // closed, dropped, opened with the server out of reach
      await page.goto('about:blank');
      const other = await ctx.newPage();
      await other.route('**/zz', (r) => r.fulfill({ contentType: 'text/html', body: '<p>x' }));
      await other.goto(`${BASE}zz`);
      await lose(other);
      g.down(true);
      await page.goto(BASE);
      await page.getByText('Загружаю данные мастерской').first().waitFor({ timeout: 20000 });
      check((await page.getByText('Демо-данные').count()) === 0, `${name}: no server — the board says the data is coming, no demo offered`);
      await page.screenshot({ path: path.join(OUT, `${name}-coming.png`) });
      const said = await page.evaluate(async () => (await import('/src/services/settings.ts')).saveSettings({ phone: '1' }).then(() => 'written', (e) => e.message));
      check(said === 'err.dataComing', `${name}: settings are not written meanwhile`);
      g.down(false);
      await until(`${name}: everything back after the start`, whole(page), 45000);
      await page.waitForTimeout(1500);
      check(counts() === before && JSON.stringify(g.store.record('settings', 'main')) === settings, `${name}: dropped while closed — back with the server, nothing starter sent`);
      await page.screenshot({ path: path.join(OUT, `${name}-back.png`) });
      await ctx.close();
    }
    check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  } finally {
    await browser.close();
    g.close();
  }
})().catch((e) => {
  console.error('✗', e.message);
  process.exit(1);
});
