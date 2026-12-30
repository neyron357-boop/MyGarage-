/*
 * v1.141.1: a big file to a WhatsApp chat over a bad line — the owner: «почему большие файлы не получается отправить по ватсапу, очень
 * долгая загрузка и не идет». The app's own sending (Chrome) → a line made narrow that breaks every few seconds → the garage's
 * server (its own folder, a played bridge). The line lets a set number of bytes through and cuts each connection after a while.
 *   node e2e/v11411.cjs   (BASE_URL — the dev server; OLD=1 — a server before it, without parts)
 */
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const src = (f) => import(pathToFileURL(path.join(__dirname, '..', '..', 'server', 'src', f)).href);
const MB = 1024 * 1024;
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const ok = (c, what) => {
  if (!c) throw new Error(`FAIL ${what}`);
  console.log(`ok   ${what}`);
};

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-big-'));
  const got = [];
  const bridge = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const h = crypto.createHash('sha256');
    let n = 0;
    for await (const c of req) (h.update(c), (n += c.length));
    const json = (b) => (res.writeHead(200, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(b)));
    if (url.pathname === '/events') return void (res.writeHead(200, { 'Content-Type': 'text/event-stream' }), res.write('\n'));
    if (url.pathname === '/file') {
      got.push({ n, sha: h.digest('hex'), name: url.searchParams.get('name'), type: req.headers['content-type'] });
      // WhatsApp takes it a while, longer than one answer is waited for
      await new Promise((r) => setTimeout(r, 2500));
      return json({ ok: true, msg: { id: `true_x_${got.length}`, chat: url.searchParams.get('chat'), t: Date.now(), me: true, type: 'video', text: '', ack: 1 } });
    }
    json({ ok: true, available: true, on: true, phase: 'ready', linked: true, chats: [], messages: [] });
  });
  const bridgePort = await listen(bridge);
  const [{ createApi, createPairing }, { loadConfig }, { createEvents }, { openStore }, { createWhatsApp }] = await Promise.all(['api.mjs', 'config.mjs', 'events.mjs', 'store.mjs', 'whatsapp.mjs'].map(src));
  const config = { ...loadConfig({ ...process.env, DATA_DIR: dir, ALLOWED_ORIGINS: new URL(BASE).origin }), dataDir: dir };
  const store = openStore(dir);
  const events = createEvents({ store });
  const pairing = createPairing();
  const wa = createWhatsApp({ config, store, events, bridge: { url: `http://127.0.0.1:${bridgePort}`, secret: 's', goingMs: 1000 } });
  store.metaSet('whatsapp', 'on');
  wa.start();
  const api = http.createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, wa }));
  const apiPort = await listen(api);

  // The line: so many bytes a second for everybody together, every connection cut after `cutMs`.
  const line = { rate: 3 * MB, cutMs: 0, up: 0, cuts: 0 };
  let free = 0;
  const proxy = net.createServer((a) => {
    const b = net.connect(apiPort, '127.0.0.1');
    const born = Date.now();
    const end = () => (a.destroy(), b.destroy());
    a.on('error', end).on('close', end);
    b.on('error', end).on('close', end);
    b.pipe(a);
    a.on('data', (d) => {
      line.up += d.length;
      if (d.length > 8000 && line.cutMs && Date.now() - born > line.cutMs) return void (line.cuts++, end());
      free = Math.max(free, Date.now()) + (d.length / line.rate) * 1000;
      a.pause();
      b.write(d);
      setTimeout(() => a.resume(), Math.max(0, free - Date.now()));
    });
  });
  const port = await listen(proxy);

  const code = pairing.issue().code;
  const paired = await (await fetch(`http://127.0.0.1:${apiPort}/api/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync': '2' }, body: JSON.stringify({ code, name: 'e2e', install: 'e2e' }) })).json();
  ok(paired.token, 'the device is paired');

  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('response', async (r) => r.status() >= 400 && /api/.test(r.url()) && console.log('     ', r.status(), new URL(r.url()).pathname + new URL(r.url()).search.slice(0, 90), await r.text().catch(() => '')));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE);
    await page.waitForFunction(() => document.querySelector('#root')?.children.length);
    await page.evaluate(
      async ({ url, token }) => {
        const { setSyncConfig } = await import('/src/services/sync/config.ts');
        setSyncConfig({ url, token, deviceId: 'e2e', name: 'e2e' });
        const wa = await import('/src/services/whatsapp.ts');
        for (let i = 0; i < 20 && !wa.waReady(); i++) (await wa.refreshWa(), await new Promise((r) => setTimeout(r, 200)));
        window.__wa = wa;
      },
      { url: `http://127.0.0.1:${port}`, token: paired.token },
    );
    ok(await page.evaluate(() => window.__wa.waReady()), 'WhatsApp is ready for the app');

    const send = (mb, seed) =>
      page.evaluate(
        async ({ mb, seed }) => {
          const n = Math.round(mb * 1024 * 1024);
          const b = new Uint8Array(n);
          let x = seed;
          for (let i = 0; i < n; i++) (x = (x * 1103515245 + 12345) & 0x7fffffff), (b[i] = x >> 16);
          const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((v) => v.toString(16).padStart(2, '0')).join('');
          const t = Date.now();
          const seen = [];
          const watch = setInterval(() => {
            const m = (window.__wa.waStore().messages['971500000001@c.us'] ?? []).at(-1);
            if (m) seen.push(m.queued ? 'queued' : m.pending ? (m.progress === undefined ? 'sending' : Math.round(m.progress * 100)) : 'sent');
          }, 100);
          try {
            const m = await window.__wa.sendWaFile('971500000001@c.us', new Blob([b], { type: 'video/mp4' }), { name: `v${seed}.mp4`, queue: true });
            return { sha, n, id: m.id, s: (Date.now() - t) / 1000, seen: seen.filter((v, i) => v !== seen[i - 1]) };
          } finally {
            clearInterval(watch);
          }
        },
        { mb, seed },
      );

    line.up = 0;
    const a = await send(12, 1);
    ok(got.length === 1 && got[0].sha === a.sha && got[0].type === 'video/mp4', `12 MB over a slow line: there whole, one message (${a.s.toFixed(1)} s)`);
    ok(a.seen.includes('sending'), 'all of it up — «Отправляется», no ring');

    line.cutMs = 1500;
    line.up = 0;
    const b = await send(20, 2);
    ok(line.cuts >= 2, `the line broke ${line.cuts} times`);
    ok(got.length === 2 && got[1].sha === b.sha, `20 MB over a line that breaks: there whole, one message (${b.s.toFixed(1)} s)`);
    console.log(`     sent up ${(line.up / MB).toFixed(1)} MB for 20`);
    ok(line.up < 34 * MB, 'what went is not sent again');
    const nums = b.seen.filter((v) => typeof v === 'number');
    ok(nums.every((v, i) => !i || v >= nums[i - 1] - 45), 'the ring never falls back to nothing');
    line.cutMs = 0;
    ok(errors.length === 0, `no errors on the page ${errors.join('; ')}`);
  } finally {
    await browser.close();
    wa.stop?.();
    for (const s of [bridge, api, proxy]) (s.closeAllConnections?.(), s.close());
    store.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('v1.141.1 ok');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
