const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
/*
 * Where the main thread's time goes in a move (v1.13): a CPU profile of each usual move on the phone, its functions by
 * their own time (and with what they call), so the heaviest code shows by name. Best on a build without minifying:
 *   npx vite build --outDir dist-prof2 --minify false && node e2e/profile.cjs dist-prof2 [cpuSlowdown] [move…]
 * The moves are those of e2e/moves.cjs; name some to profile only them («job», «new», «money», «archive», «search»).
 */
const DIR = process.argv[2] || 'dist-prof2';
const SLOW = Number(process.argv[3] || 4);
const ONLY = process.argv.slice(4);
const TOP = Number(process.env.TOP || 25);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
function serve(dir) {
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    let file = path.join(root, url === '/' ? 'index.html' : url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/` })));
}

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** A CPU profile's functions: own time and total time (with what they call), in ms. */
function tally(profile) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map();
  const total = new Map();
  const dt = profile.timeDeltas;
  for (let i = 0; i < profile.samples.length; i++) {
    const ms = (dt[i + 1] ?? dt[i] ?? 0) / 1000;
    let id = profile.samples[i];
    const leaf = nodes.get(id);
    const name = (n) => `${n.callFrame.functionName || '(anon)'} ${path.basename(n.callFrame.url || '')}:${n.callFrame.lineNumber + 1}`;
    self.set(name(leaf), (self.get(name(leaf)) ?? 0) + ms);
    const seen = new Set();
    while (id !== undefined) {
      const n = nodes.get(id);
      const k = name(n);
      if (!seen.has(k)) {
        seen.add(k);
        total.set(k, (total.get(k) ?? 0) + ms);
      }
      id = parent.get(id);
    }
  }
  const top = (m) => [...m.entries()].filter(([k]) => !/^\((root|program|idle|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([k, v]) => `${v.toFixed(1).padStart(8)}  ${k}`);
  return { self: top(self), total: top(total), gc: [...self.entries()].filter(([k]) => /garbage/.test(k)).reduce((s, [, v]) => s + v, 0) };
}

(async () => {
  const { server, base } = await serve(DIR);
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: false });
  await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  await page.goto(base + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  await page.goto(base + '#/');
  await top('.job-row').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: Number(process.env.INTERVAL || 1000) });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });

  const profileOf = async (name, fn) => {
    if (ONLY.length && !ONLY.some((o) => name.includes(o))) {
      await fn();
      return;
    }
    await page.waitForTimeout(900);
    await cdp.send('Profiler.start');
    await fn();
    await page.waitForTimeout(700);
    const { profile } = await cdp.send('Profiler.stop');
    const t = tally(profile);
    console.log(`\n=== ${name} (CPU ×${SLOW}) — own time, ms; GC ${t.gc.toFixed(1)}`);
    console.log(t.self.join('\n'));
    console.log(`--- with what they call, ms`);
    console.log(t.total.join('\n'));
  };

  await profileOf('start', async () => {
    await page.reload();
    await top('.job-row').first().waitFor({ timeout: 60000 });
  });
  // REPEAT=n: the job opened and closed n times in one profile (more samples, the same move)
  await profileOf('board → job', async () => {
    for (let k = 0; k < Number(process.env.REPEAT || 1); k++) {
      if (k) {
        await page.goBack();
        await top('.job-row').first().waitFor();
        await page.waitForTimeout(600);
      }
      await top('.job-row').filter({ hasText: 'Nissan Patrol' }).first().click();
      await top('.list-row').first().waitFor();
      await page.waitForTimeout(600);
    }
  });
  await profileOf('line sheet up', async () => {
    await page.getByRole('button', { name: 'Добавить позицию', exact: true }).click();
    await page.getByRole('dialog').waitFor();
  });
  await page.locator('.mantine-Modal-close').first().click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await profileOf('job → board', async () => {
    await page.goBack();
    await top('.job-row').first().waitFor();
  });
  await profileOf('tab: money', async () => {
    await page.locator('.tab-bar button', { hasText: 'Деньги' }).click();
    await top('.tab-panel').waitFor();
  });
  await page.locator('.tab-bar button', { hasText: 'Доска' }).click();
  await top('.job-row').first().waitFor();
  // (since v1.108 a tap on the big button is the camera: the job typed by hand is among its actions, brought up before the measure)
  const byHand = (await page.locator('.tab-plus[data-plus="camera"]').count()) > 0;
  if (byHand) {
    await page.locator('.tab-plus').click({ button: 'right' });
    await page.locator('.quick-item[data-quick="order"]').waitFor();
  }
  await profileOf('new job up', async () => {
    await page.locator(byHand ? '.quick-item[data-quick="order"]' : '.tab-plus').click();
    await top('input[aria-label="Номер"]').first().waitFor();
  });
  await page.goBack();
  await top('.job-row').first().waitFor();
  await profileOf('board: archive', async () => {
    // (the board's chip — there before v1.108 too)
    await top('[data-board-quick] [data-quick="archive"]').click();
    await top('.job-mini').first().waitFor({ timeout: 60000 });
  });
  await profileOf('search: type', async () => {
    await page.locator('.tab-bar button', { hasText: 'Доска' }).click();
    await top('input[type="search"]').first().click();
    for (const ch of 'toyota') await page.keyboard.type(ch, { delay: 60 });
    await page.waitForTimeout(300);
  });
  await browser.close();
  server.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
