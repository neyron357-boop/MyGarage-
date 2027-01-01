const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium, webkit } = require('playwright');
/*
 * What a small change on a screen costs in Safari's engine (v1.108, the speed audit): a row added, an attribute or a class set, a sheet
 * put up, a frame of the keyboard — each should style its own few elements. A rule of the styles can make it the whole app instead, and
 * nothing in the code shows it: the visible area's size kept on <html> cost 160–270 ms a frame of the keyboard, `:has(… :not(:empty))`
 * 10–25 ms every element that came to a screen, a z-index changed together with `visibility` — every step of the stack.
 *
 * The built app's own screens (the demo, in Chrome) are taken as they stand and opened in WebKit without their scripts; there every kind
 * of change is made and undone, and what took longer than OVER is named. Nothing named — nothing to look at.
 *
 *   npm run build && node e2e/restyle.cjs dist
 *   OVER=8 (ms a change on this computer; a phone's frame is 8 to 16), ENGINE=chrome (Chrome's own styles)
 */
const DIR = path.resolve(process.argv[2] || 'dist');
const OVER = Number(process.env.OVER || 8);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const taken = new Map();

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url.startsWith('/taken/')) return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(taken.get(url.slice(7)));
  let file = path.join(DIR, url === '/' ? 'index.html' : url);
  if (!file.startsWith(DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIR, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

async function chrome() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** The app's screens with the demo, each as it stands: its elements, no scripts. */
async function take(base) {
  const browser = await chrome();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
  await ctx.addInitScript(() => {
    localStorage.setItem('mygarage.feedback', '0');
    // A style element that comes with a part of a screen styles the whole app anew (Mantine's own SimpleGrid does it: ui/SimpleGrid.tsx).
    window.__styles = [];
    new MutationObserver((list) => {
      for (const n of list.flatMap((m) => [...m.addedNodes])) {
        if (n.nodeType !== 1) continue;
        for (const s of [n, ...n.querySelectorAll('style')]) if (s.matches('style')) window.__styles.push(s.textContent.slice(0, 120));
      }
    }).observe(document, { childList: true, subtree: true });
  });
  const page = await ctx.newPage();
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  await page.goto(`${base}#/settings?tab=data`);
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  const keep = async (name) => {
    await page.waitForTimeout(900);
    const html = await page.evaluate(() => {
      const d = document.documentElement.cloneNode(true);
      for (const e of d.querySelectorAll('script, link:not([rel="stylesheet"])')) e.remove();
      for (const e of d.querySelectorAll('link')) e.setAttribute('href', new URL(e.href, location.href).pathname);
      return `<!doctype html>${d.outerHTML}`;
    });
    taken.set(name, html);
  };
  const go = async (hash, sel) => {
    await page.goto(base + hash);
    await top(sel).first().waitFor({ timeout: 30000 });
  };
  await go('#/', '.job-row');
  await page.evaluate(() => void (window.__styles = []));
  await keep('board');
  await top('.job-row').filter({ hasText: 'Nissan Patrol' }).first().click();
  await top('.job-lines .list-row').first().waitFor();
  await keep('job');
  await top('.job-lines .list-row').first().click();
  await page.locator('.mantine-Modal-content').first().waitFor();
  await keep('job, a line’s sheet');
  await go('#/money', '.ledger-row, .list-row');
  await keep('money');
  await go('#/customers', '.list-row');
  await keep('customers');
  await go('#/settings', '.list-row, .ios-group');
  await keep('more');
  await go('#/orders/new', 'input');
  await keep('new job');
  for (const h of ['#/money?tab=debts', '#/money?tab=salaries', '#/money/tracker', '#/money/tracker?tab=invoices', '#/settings?tab=garage']) await go(h, '.screen-body > *');
  const styles = await page.evaluate(() => window.__styles);
  await browser.close();
  return styles;
}

/** In the page: every kind of change made and undone, how long one takes (its style and layout asked for at once). */
function changes(over) {
  const top = document.querySelector('.screen[data-role="top"]') ?? document.body;
  const end = top.querySelector('.screen-body')?.lastElementChild ?? document.body;
  const settle = () => document.body.offsetHeight + end.offsetTop + end.offsetHeight;
  const seen = new Map();
  const test = (kind, make, undo) => {
    if (seen.has(kind)) return;
    make(), settle(), undo(), settle();
    let best = Infinity;
    // (the quicker of three: this computer's own pauses are not the styles')
    for (let k = 0; k < 3; k++) {
      const t = performance.now();
      for (let i = 0; i < 3; i++) make(), settle(), undo(), settle();
      best = Math.min(best, (performance.now() - t) / 6);
      if (best <= over) break;
    }
    seen.set(kind, best);
  };
  const name = (e) => `${e.tagName.toLowerCase()}${[...e.classList].filter((c) => !/^m_|^mantine-focus|^__m/.test(c)).slice(0, 2).map((c) => '.' + c).join('')}`;
  const all = [document.documentElement, document.body, ...document.body.querySelectorAll('*')];
  for (const e of all) {
    const n = name(e);
    for (const { name: a, value } of [...e.attributes]) {
      if (/^(class|style|d|viewBox|id|xmlns|width|height|fill|stroke.*|points|cx|cy|r|x|y|rx|ry|x1|x2|y1|y2|href|src|for|type|transform)$/.test(a)) continue;
      // (the theme and the colour are meant to style everything)
      if (/^(data-mantine-color-scheme|data-accent|lang)$/.test(a)) continue;
      test(`${n} [${a}]`, () => e.removeAttribute(a), () => e.setAttribute(a, value));
    }
    const last = e.lastElementChild;
    // (a part of a screen big in itself takes its own time)
    if (last && !['HTML', 'BODY', 'svg'].includes(e.tagName) && last.querySelectorAll('*').length <= 40) {
      const extra = last.cloneNode(true);
      test(`${n} + ${name(last)}`, () => e.append(extra), () => extra.remove());
    }
    if (e.classList.length) test(`${n} .on`, () => e.classList.add('on'), () => e.classList.remove('on'));
  }
  const root = document.documentElement;
  let h = 844;
  // A frame of the keyboard: the visible area's size (ui/hooks.ts `useViewportSync`), and its class.
  test('html --vv-h', () => root.style.setProperty('--vv-h', `${(h -= 1)}px`), () => root.style.setProperty('--vv-h', `${(h -= 1)}px`));
  for (const c of ['kb', 'vv']) test(`html.${c}`, () => root.classList.toggle(c), () => root.classList.toggle(c));
  test('body data-sheet-up', () => document.body.setAttribute('data-sheet-up', ''), () => document.body.removeAttribute('data-sheet-up'));
  // The stack's step: this screen covered, and back in front.
  if (top !== document.body) test('.screen data-role', () => top.setAttribute('data-role', 'below'), () => top.setAttribute('data-role', 'top'));
  return { elements: all.length, tried: seen.size, slow: [...seen].filter(([, ms]) => ms > over).sort((a, b) => b[1] - a[1]) };
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const styles = await take(base);
  if (styles.length) console.log(`✗ ${styles.length} style elements came with the screens:\n    ${[...new Set(styles)].join('\n    ')}`);
  const browser = process.env.ENGINE === 'chrome' ? await chrome() : await webkit.launch();
  let named = styles.length;
  for (const name of taken.keys()) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await page.goto(`${base}taken/${encodeURIComponent(name)}`, { waitUntil: 'load' });
    await page.waitForTimeout(400);
    const r = await page.evaluate(changes, OVER);
    named += r.slow.length;
    console.log(`${r.slow.length ? '✗' : '✓'} ${name}: ${r.elements} elements, ${r.tried} kinds of change${r.slow.length ? ` — over ${OVER} ms:` : ''}`);
    for (const [kind, ms] of r.slow.slice(0, 20)) console.log(`${ms.toFixed(1).padStart(8)} ms  ${kind}`);
    await page.close();
  }
  await browser.close();
  server.close();
  process.exitCode = named ? 1 : 0;
})().catch((e) => {
  console.error('FAILED:', String((e && e.message) || e).slice(0, 1500));
  process.exit(1);
});
