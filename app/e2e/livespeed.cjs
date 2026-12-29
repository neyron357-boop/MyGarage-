const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
/*
 * The app's speed on the garage's own data (v1.108, the owner: «в конце сделай полный аудит приложения и оптимизируй его для быстрой
 * работы и высокой производительности»): the demo has a dozen jobs, the garage hundreds — what is slow there does not show on the demo.
 * A copy of the server's base is put into the database of a browser without a window, and the screens are opened one after another as a
 * phone opens them: how long until the screen is there, the busiest task between the tap and the frame, the whole of the main thread's
 * work, how many frames of a scroll came late.
 *
 * Only on the garage's own computer. The base is opened read-only (a copy is better still); the browser reaches nothing but the built app
 * it is given — no server, no internet; the screen gets numbers only, no names, no sums, no pictures; the browser's profile goes with it.
 *
 *   node e2e/livespeed.cjs <garage.db> <build> [another build]
 *   CPU=4 (the slowdown), ONLY='board,job' (steps whose name begins so), PROFILE='board → job' (the functions of that step — a build with
 *   names: npx vite build --outDir <folder> --minify false), READS='car' (what that step asks of the database: by table and way, how many
 *   requests and records, how long from the first asked to the last answered), SELECTORS='board → job' (which rules of the styles that
 *   step's restyling spent its time on), RESTYLES='job → board' (each restyling of that step: how many elements, what asked for it),
 *   DESK=1 (the garage's computer: a wide window, a mouse, the PC's own screens), REPEAT=2 (each step so many times, the median), SNAP=<folder> (each screen as it stands, to look at in another engine — the garage's
 *   own words are in it: a scratch folder only, thrown away after).
 */
const [DB, ...DIRS] = process.argv.slice(2);
if (!DB || !DIRS.length) throw new Error('node e2e/livespeed.cjs <garage.db> <build> [another build]');
const SLOW = Number(process.env.CPU || 4);
const ONLY = (process.env.ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
const PROFILE = process.env.PROFILE || '';
const READS = process.env.READS || '';
const SELECTORS = process.env.SELECTORS || '';
const RESTYLES = process.env.RESTYLES || '';
const DESK = process.env.DESK === '1';
const step = (m) => process.env.DEBUG && console.log(new Date().toISOString().slice(11, 19), m);

/** Every record of the base, by table (as another device gets them from the server). */
function read(file) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  const by = {};
  for (const r of db.prepare('select tbl, id, data from records where deleted = 0 and data is not null').iterate()) (by[r.tbl] ??= []).push({ ...JSON.parse(r.data), _t: 0, __id: r.id });
  db.close();
  return by;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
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
  // (no name is ever looked up: the page has the app's own files and nothing else)
  const args = ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'];
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? { args } : { channel, args });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** The records put into the app's own database (made by the app itself a moment before), and an invented picture for every photo. */
async function fill(page, tables) {
  for (const [name, list] of Object.entries(tables)) {
    for (let i = 0; i < list.length; i += 500) {
      await page.evaluate(
        async ({ name, part }) => {
          const db = await new Promise((res, rej) => {
            const r = indexedDB.open('mygarage');
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
          });
          if (db.objectStoreNames.contains(name)) {
            await new Promise((res, rej) => {
              const tx = db.transaction(name, 'readwrite');
              const s = tx.objectStore(name);
              // (a record may have its key only beside it, as the server keeps it)
              for (const { __id, ...r } of part) s.put(r[s.keyPath] === undefined ? { ...r, [s.keyPath]: __id } : r);
              tx.oncomplete = res;
              tx.onerror = () => rej(tx.error);
            });
          }
          db.close();
        },
        { name, part: list.slice(i, i + 500) },
      );
    }
  }
  const photos = (tables.media ?? []).filter((m) => m.kind === 'photo').map((m) => ({ id: m.__id, big: m.slot === 'cover' }));
  await page.evaluate(async (photos) => {
    const picture = async (w, h, n) => {
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext('2d');
      const s = g.createLinearGradient(0, 0, w, h);
      s.addColorStop(0, `hsl(${n * 47} 30% 40%)`);
      s.addColorStop(1, `hsl(${n * 47 + 90} 35% 70%)`);
      g.fillStyle = s;
      g.fillRect(0, 0, w, h);
      for (let k = 0; k < 260; k++) {
        g.fillStyle = `hsl(${(k * 37 + n * 11) % 360} 25% ${20 + ((k * 13) % 60)}%)`;
        g.fillRect((k * 71 * w) / 997 % w, (k * 53 * h) / 613 % h, w / 14, h / 18);
      }
      return c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    };
    const thumbs = await Promise.all([...Array(8)].map((_, n) => picture(400, 300, n)));
    const cards = await Promise.all([...Array(8)].map((_, n) => picture(1080, 810, n)));
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('mygarage');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    for (let i = 0; i < photos.length; i += 300) {
      await new Promise((res, rej) => {
        const tx = db.transaction('mediaBlobs', 'readwrite');
        photos.slice(i, i + 300).forEach((p, k) => tx.objectStore('mediaBlobs').put({ id: p.id, thumb: thumbs[(i + k) % 8], ...(p.big ? { card: cards[(i + k) % 8] } : {}), up: 1, ready: 1 }));
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
    }
    db.close();
  }, photos);
}

/** What is looked at: the job on the board with the longest history, the company with the most jobs, the car most often here. */
function targets(t) {
  const count = (list, key) => {
    const m = new Map();
    for (const r of list ?? []) m.set(r[key], (m.get(r[key]) ?? 0) + 1);
    return m;
  };
  const events = count(t.events, 'orderId');
  const notes = count(t.notes, 'orderId');
  const here = t.orders.filter((o) => !['closed', 'cancelled', 'delivered'].includes(o.stage) && !o.archivedAt);
  const weight = (o) => (events.get(o.id) ?? 0) + (notes.get(o.id) ?? 0) * 2;
  const most = (m) => [...m].filter(([k]) => k).sort((a, b) => b[1] - a[1])[0]?.[0];
  const billed = new Set((t.invoices ?? []).map((x) => x.orderId));
  const drafts = count((t.items ?? []).filter((i) => i.kind === 'part' && i.approvalState === 'draft' && !i.unconfirmed), 'orderId');
  return {
    // (a job being priced: the most parts the customer has not been told of — its sheets are opened)
    parts: [...here].filter((o) => !billed.has(o.id) && !o.locked).sort((a, b) => (drafts.get(b.id) ?? 0) - (drafts.get(a.id) ?? 0))[0]?.id,
    job: [...here].sort((a, b) => weight(b) - weight(a))[0].id,
    // (the longest history of all, wherever the job is now)
    long: [...t.orders].sort((a, b) => weight(b) - weight(a))[0].id,
    customer: most(count(t.orders, 'customerId')),
    vehicle: most(count(t.orders, 'vehicleId')),
  };
}

async function run(dir, tables) {
  const { server, base } = await serve(dir);
  const browser = await launch();
  const ctx = await browser.newContext(DESK ? { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' } : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ru-RU' });
  await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  // (v1.125: the board opens as «Список и машина» — this one looks at the cards)
  await ctx.addInitScript(() => localStorage.getItem('mygarage.deskBoard') ?? localStorage.setItem('mygarage.deskBoard', '{"mode":"cards","looks":3}'));
  if (READS) await ctx.addInitScript(hearReads);
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept().catch(() => undefined));
  const cdp = await ctx.newCDPSession(page);
  const top = (sel) => page.locator(`${DESK ? '.page-shell' : '.screen[data-role="top"]'} ${sel}`);
  const at = targets(tables);
  step(`${dir}: filling`);
  await page.goto(base + (DESK ? '#/settings' : '#/more'));
  await page.locator(DESK ? '.desk-side' : '.tab-bar').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  await fill(page, tables);
  step('filled');
  await page.goto(base + '#/');
  await page.reload();
  await top(DESK ? '.dcard' : '.job-row').first().waitFor({ timeout: 120000 });
  await page.waitForTimeout(12000);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });

  const rows = new Map();
  /** A screen shown: it is in front, nothing of it is a skeleton, `sel` is there. */
  const shown = (hash, sel) =>
    page.waitForFunction(
      ({ hash, sel, desk }) => {
        if (desk) {
          // (a PC's screens have no path of their own: the address is set, and two frames have passed since)
          if (!window.__asked || window.__asked.frames < 2) return false;
          const p = document.querySelector('.page-shell');
          return !!p && !p.querySelector('.skeleton') && !!p.querySelector(sel);
        }
        const s = document.querySelector('.screen[data-role="top"]');
        return !!s && (!hash || s.getAttribute('data-path') === hash) && !s.querySelector('.skeleton') && !!s.querySelector(sel);
      },
      { hash, sel, desk: DESK },
      { timeout: 60000, polling: 'raf' },
    );
  const count = () => {
    const a = (window.__asked = { frames: 0 });
    const next = () => ++a.frames < 2 && requestAnimationFrame(next);
    requestAnimationFrame(next);
  };
  const go = (hash) => page.evaluate(([h, f]) => (new Function(`(${f})()`)(), void (location.hash = h)), [hash, String(count)]);

  const measure = async (name, fn, { after = 700 } = {}) => {
    if (ONLY.length && !ONLY.some((o) => name.startsWith(o))) {
      await fn();
      await page.waitForTimeout(500);
      return;
    }
    step(name);
    await page.waitForTimeout(900);
    const wanted = PROFILE && name === PROFILE;
    if (wanted) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
      await cdp.send('Profiler.start');
    } else await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', ...(SELECTORS === name ? ['disabled-by-default-blink.debug'] : []), ...(RESTYLES === name ? ['disabled-by-default-devtools.timeline.invalidationTracking'] : [])] });
    const reads = READS && name === READS;
    if (reads) await page.evaluate(() => void (window.__reads = [])).catch(() => undefined);
    const t0 = Date.now();
    await fn();
    const until = Date.now() - t0;
    await page.waitForTimeout(after);
    if (reads) printReads(await page.evaluate(() => window.__reads), name, until);
    if (wanted) {
      console.log(`${name}: ${until} ms until shown`);
      return void printProfile((await cdp.send('Profiler.stop')).profile, name);
    }
    if (process.env.SNAP) await snap(page, path.join(process.env.SNAP, `${name.replace(/[^a-z]+/gi, '-')}.html`));
    const events = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    const names = new Map();
    for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names.set(`${e.pid}:${e.tid}`, e.args.name);
    let best = { cpu: -1, tasks: [], k: '' };
    for (const [k] of [...names].filter(([, n]) => n === 'CrRendererMain')) {
      const tasks = events.filter((e) => `${e.pid}:${e.tid}` === k && e.name === 'RunTask' && e.ph === 'X');
      const cpu = tasks.reduce((s, e) => s + (e.tdur || 0), 0);
      if (cpu > best.cpu) best = { cpu, k, tasks };
    }
    const pid = best.k.split(':')[0];
    const draws = events.filter((e) => String(e.pid) === pid && e.name === 'DrawFrame').map((e) => e.ts).sort((a, b) => a - b);
    let late = 0;
    for (let i = 1; i < draws.length; i++) if (draws[i] - draws[i - 1] > 25000) late++;
    const main = events.filter((e) => `${e.pid}:${e.tid}` === best.k && e.ph === 'X');
    const of = (n) => Math.round(main.filter((e) => e.name === n).reduce((s, e) => s + (e.dur || 0), 0) / 1000);
    if (SELECTORS === name) printSelectors(events.filter((e) => e.name === 'SelectorStats'), main.filter((e) => e.name === 'UpdateLayoutTree'), name);
    if (RESTYLES === name) printRestyles(events.filter((e) => `${e.pid}:${e.tid}` === best.k), name);
    const row = {
      'until shown ms': until,
      // (what a finger feels: the longest the screen stood still)
      'longest task ms': Math.round(Math.max(0, ...best.tasks.map((e) => e.dur || 0)) / 1000),
      'over 50 ms, ms': Math.round(best.tasks.reduce((s, e) => s + Math.max(0, (e.dur || 0) - 50000), 0) / 1000),
      'main thread ms': Math.round(best.cpu / 1000),
      'style ms': of('UpdateLayoutTree'),
      'layout ms': of('Layout'),
      'late frames': late,
    };
    (rows.get(name) ?? rows.set(name, []).get(name)).push(row);
  };

  const scroll = async (px) => {
    const box = DESK ? { x: 300, y: 60, width: 840, height: 800 } : await top('.screen-scroll').first().boundingBox();
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height * 0.6);
    for (const dy of [-px, px]) await cdp.send('Input.synthesizeScrollGesture', { x, y, yDistance: dy, speed: 1800, gestureSourceType: 'mouse', repeatCount: 1 });
  };
  const back = async (hash, sel) => {
    await page.evaluate(count);
    await page.goBack();
    await shown(hash, sel);
  };

  for (let r = 0; r < Number(process.env.REPEAT || 1); r++) {
    await measure(
      'start',
      async () => {
        await page.reload({ waitUntil: 'commit' });
        if (DESK) await page.evaluate(count);
        await shown('/', DESK ? '.dcard' : '.job-row');
      },
      { after: 100 },
    );
    if (DESK) {
      await deskSteps({ measure, go, shown, scroll, back, page, top, at });
      continue;
    }
    // What goes on behind the board in the first seconds: a finger is already on the screen.
    await measure('start: the next 8 s', async () => page.waitForTimeout(8000), { after: 0 });
    // What the services begin a minute after the start, the board in front (only when asked for: ONLY='a minute later').
    if (ONLY.some((o) => o === 'a minute later')) {
      await page.waitForFunction(() => performance.now() > 50_000, null, { timeout: 70000, polling: 500 });
      await measure('a minute later', async () => page.waitForTimeout(45000), { after: 0 });
    }
    await measure('board: scroll', () => scroll(2000), { after: 200 });
    await measure('board → job', async () => {
      await go(`#/orders/${at.job}`);
      await shown(`/orders/${at.job}`, '.job-lines .list-row, .action-tile, .job-head');
    });
    await measure('job: scroll', () => scroll(1200), { after: 200 });
    await measure('job → board', () => back('/', '.job-row'));
    // The sheets a job is worked with, each of them many times a day.
    if (at.parts && (!ONLY.length || ONLY.some((o) => o.startsWith('sheet')))) {
      const closed = async () => {
        await page.locator('[role="dialog"] .mantine-Modal-close').last().click();
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      };
      await go(`#/orders/${at.parts}`);
      await shown(`/orders/${at.parts}`, '.job-lines .list-row');
      await page.waitForTimeout(1500);
      await measure('sheet: add a line', async () => {
        await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line]').first().click();
        await page.locator('.qa-field input').waitFor();
      });
      await measure('sheet: a part typed', async () => {
        await page.locator('.qa-field input').focus();
        await page.keyboard.type('brake pads', { delay: 90 });
        await page.locator('.qa-row').first().waitFor();
      });
      await closed();
      for (const again of ['', ' again'])
        if (await top('.add-extra[aria-label="Поставщики"]').count()) {
          await measure(`sheet: the suppliers${again}`, async () => {
            await top('.add-extra[aria-label="Поставщики"]').click();
            await page.locator('.ask-sheet [data-ask-supplier]').first().waitFor();
          });
          await closed();
          await page.waitForTimeout(400);
        }
      await measure('sheet: a price', async () => {
        await top('.job-lines .price-add, .job-lines .list-row .title').first().click();
        await page.locator('[role="dialog"] input:not([type="file"])').first().waitFor();
      });
      await closed();
      await back('/', '.job-row');
    }
    await measure('job, the longest history', async () => {
      await go(`#/orders/${at.long}?tab=notes`);
      // (.hf-row — the feed since v1.108; .jh-row — the chat before it)
      await shown(`/orders/${at.long}`, '.hf-row, .hf-line, .jh-row, .jh-line, .note-bubble, .note-row');
    });
    await measure('history: scroll', () => scroll(2400), { after: 200 });
    await back('/', '.job-row');
    await measure('money', async () => {
      await go('#/money');
      await shown('/money', '.ledger-row, .list-row');
    });
    await measure('money: scroll', () => scroll(2400), { after: 200 });
    for (const t of ['expenses', 'debts', 'salaries']) {
      await measure(`money: ${t}`, async () => {
        await go(`#/money?tab=${t}`);
        await shown('/money', '.list-row, .empty, .money-card, .kpi');
      });
    }
    await measure('customers', async () => {
      await go('#/customers');
      await shown('/customers', '.list-row');
    });
    await measure('customer', async () => {
      await go(`#/customers/${at.customer}`);
      await shown(`/customers/${at.customer}`, '.list-row');
    });
    await measure('car', async () => {
      await go(`#/vehicles/${at.vehicle}`);
      await shown(`/vehicles/${at.vehicle}`, '.list-row');
    });
    await measure('suppliers', async () => {
      await go('#/parts?tab=suppliers');
      await shown('/parts', '.list-row');
    });
    await measure('suppliers: scroll', () => scroll(2400), { after: 200 });
    await measure('prices', async () => {
      await go('#/parts?tab=prices');
      await shown('/parts', '.list-row');
    });
    await measure('stock', async () => {
      await go('#/parts?tab=stock');
      await shown('/parts', '.list-row, .empty');
    });
    await measure('suppliers’ invoices', async () => {
      await go('#/money/papers');
      await shown('/money/papers', '.list-row, .paper-row, .paper-card');
    });
    await measure('diagnostics', async () => {
      await go('#/diagnostics');
      await shown('/diagnostics', '.list-row, .diag-row, button');
    });
    await measure('service', async () => {
      await go('#/service');
      await shown('/service', '.list-row, .empty');
    });
    await measure('money tracker: invoices', async () => {
      await go('#/money/tracker?tab=invoices');
      await shown('/money/tracker', '[data-fin-lists], .empty');
    });
    await measure('Zam', async () => {
      await go('#/todo');
      await shown('/todo', '.zam-page, .zam-stage, .zam-card, [data-zam-face]');
    });
    await measure('all to do', async () => {
      await go('#/todo/all');
      await shown('/todo/all', '[data-day-row], .list-row, .day-row');
    });
    await measure('all to do: scroll', () => scroll(2000), { after: 200 });
    await measure('new job', async () => {
      await go('#/orders/new');
      await shown('/orders/new', 'input[aria-label="Номер"]');
    });
    await measure('new job: a plate typed', async () => {
      await top('input[aria-label="Номер"]').first().focus();
      await page.keyboard.type('48151', { delay: 90 });
      await page.waitForTimeout(500);
    });
    await go('#/');
    await shown('/', '.job-row');
    await measure('search: a word typed', async () => {
      await top('input[type="search"]').first().focus();
      await page.keyboard.type('toyota', { delay: 90 });
      await page.waitForTimeout(900);
    });
    await top('input[type="search"]').first().fill('');
    await page.waitForTimeout(400);
    // A job written while the board is in front (a line, another device's change): the board read again. Dexie of another tab says what
    // it wrote on this channel — the app hears it as its own writes.
    await measure('board: a job changed', async () => {
      await page.evaluate((id) => {
        const bc = new BroadcastChannel('x-storagemutated-1');
        const one = () => ({ d: 1, from: id, to: id });
        bc.postMessage({ 'idb://mygarage/orders/': one(), 'idb://mygarage/events/orderId': one(), 'idb://mygarage/items/orderId': one() });
        bc.close();
      }, at.job);
      await page.waitForTimeout(1500);
    });
  }
  await browser.close();
  server.close();
  const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  return [...rows].map(([name, list]) => ({ step: name, ...Object.fromEntries(Object.keys(list[0]).map((k) => [k, med(list.map((x) => x[k]))])) }));
}

/** The garage's computer: the board, a job, the money, the tables of customers and suppliers, the search over it all. */
async function deskSteps({ measure, go, shown, scroll, back, page, at }) {
  const open = (name, hash, sel) =>
    measure(name, async () => {
      await go(hash);
      await shown('', sel);
    });
  await measure('start: the next 8 s', async () => page.waitForTimeout(8000), { after: 0 });
  await measure('board: scroll', () => scroll(1600), { after: 200 });
  await open('board → job', `#/orders/${at.job}`, '.job-lines .list-row, .action-tile');
  await measure('job → board', () => back('/', '.dcard'));
  await open('job, the longest history', `#/orders/${at.long}?tab=notes`, '.hf-row, .hf-line, .jh-row, .jh-line, .note-bubble, .note-row');
  await measure('history: scroll', () => scroll(2400), { after: 200 });
  await open('board again', '#/', '.dcard');
  await open('money', '#/money', 'tr.dt-row, .dt tbody tr, table tbody tr');
  await measure('money: scroll', () => scroll(2400), { after: 200 });
  for (const t of ['expenses', 'debts', 'salaries']) await open(`money: ${t}`, `#/money?tab=${t}`, '.list-row, .empty, .kpi, table tbody tr');
  await open('money tracker', '#/money/tracker', '.kpi, .list-row, table tbody tr, .fin-card, .surface');
  await open('customers', '#/customers', 'table tbody tr');
  await measure('customers: scroll', () => scroll(2400), { after: 200 });
  await open('customer', `#/customers/${at.customer}`, '.list-row');
  await open('car', `#/vehicles/${at.vehicle}`, '.list-row');
  await open('suppliers', '#/parts?tab=suppliers', 'table tbody tr');
  await measure('suppliers: scroll', () => scroll(2400), { after: 200 });
  await open('prices', '#/parts?tab=prices', '.list-row, table tbody tr');
  await open('stock', '#/parts?tab=stock', '.list-row, .empty, table tbody tr');
  await open('suppliers’ invoices', '#/money/papers', '.list-row, .paper-row, .paper-card, table tbody tr');
  await open('diagnostics', '#/diagnostics', '.list-row, .diag-row, table tbody tr');
  await open('money tracker: invoices', '#/money/tracker?tab=invoices', '[data-fin-lists], .empty');
  await open('Zam', '#/todo', '.zam-page, .zam-stage, .zam-card, [data-zam-face]');
  await open('all to do', '#/todo/all', '[data-day-row], .list-row, .day-row');
  await open('new job', '#/orders/new', 'input[aria-label="Номер"]');
  await open('board again, later', '#/', '.dcard');
  await measure('Ctrl K: a word typed', async () => {
    await page.keyboard.press('Control+k');
    await page.waitForTimeout(300);
    await page.keyboard.type('toyota', { delay: 90 });
    await page.waitForTimeout(900);
  });
  await page.keyboard.press('Escape');
  await measure('board: a job changed', async () => {
    await page.evaluate((id) => {
      const bc = new BroadcastChannel('x-storagemutated-1');
      const one = () => ({ d: 1, from: id, to: id });
      bc.postMessage({ 'idb://mygarage/orders/': one(), 'idb://mygarage/events/orderId': one(), 'idb://mygarage/items/orderId': one() });
      bc.close();
    }, at.job);
    await page.waitForTimeout(1500);
  });
}

/** In the page: every request to the database — its table, way, when asked, when answered, how many records came. */
function hearReads() {
  window.__reads = [];
  const hear = (proto, methods) => {
    for (const m of methods) {
      const was = proto[m];
      proto[m] = function (...a) {
        const r = was.apply(this, a);
        const store = this.objectStore ? `${this.objectStore.name}.${this.name}` : this.name;
        const row = { store, m, at: performance.now(), end: 0, n: 0, mode: r.transaction?.mode === 'readwrite' ? 'w' : '' };
        window.__reads.push(row);
        r.addEventListener('success', () => {
          row.end = performance.now();
          const v = r.result;
          if (Array.isArray(v)) row.n = v.length;
          else if (v) row.n += 1;
        });
        return r;
      };
    }
  };
  hear(IDBObjectStore.prototype, ['get', 'getAll', 'getAllKeys', 'openCursor', 'openKeyCursor', 'count', 'put', 'add', 'delete']);
  hear(IDBIndex.prototype, ['get', 'getAll', 'getAllKeys', 'openCursor', 'openKeyCursor', 'count']);
}

/** The page as it stands, for another engine to draw (its words turned into x's: nothing of the garage in the file). */
async function snap(page, file) {
  const html = await page.evaluate(() => {
    const d = document.documentElement.cloneNode(true);
    for (const e of d.querySelectorAll('script, link:not([rel="stylesheet"])')) e.remove();
    const walk = document.createTreeWalker(d.querySelector('body'), NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.parentElement?.tagName !== 'STYLE') n.data = n.data.replace(/\p{L}/gu, 'x').replace(/\d/g, '0');
    for (const e of d.querySelectorAll('*')) for (const a of [...e.attributes]) if (/^(aria-label|title|alt|src|srcset|href|value|placeholder|data-route|data-path|data-tip|poster)$/.test(a.name) && e.tagName !== 'LINK') e.setAttribute(a.name, 'x');
    return '<!doctype html>' + d.outerHTML;
  });
  fs.writeFileSync(file, html);
}

/** Each restyling of a step — when, how many elements, how long — and what made the elements be styled again. */
function printRestyles(events, name) {
  const at = events.filter((e) => e.name === 'UpdateLayoutTree' && e.ph === 'X').sort((a, b) => a.ts - b.ts);
  const t0 = Math.min(...events.map((e) => e.ts).filter(Boolean));
  console.log(`\n${name}: restylings (when, ms, elements)`);
  for (const e of at) if (e.dur > 1500) console.log(String(Math.round((e.ts - t0) / 1000)).padStart(6), (e.dur / 1000).toFixed(1).padStart(7), String(e.args?.elementCount ?? '').padStart(6));
  const why = new Map();
  for (const e of events) {
    if (!/Invalidat/.test(e.name)) continue;
    const d = e.args?.data ?? {};
    const k = [e.name.replace('InvalidationTracking', ''), d.reason ?? '', d.extraData ?? '', d.changedAttribute ?? d.changedClass ?? d.changedPseudo ?? d.changedId ?? '', d.invalidationSet ?? '', (d.selectorPart ?? ''), d.nodeName?.slice(0, 60) ?? '', d.subtree ? 'SUBTREE' : ''].filter(Boolean).join(' | ');
    why.set(k, (why.get(k) ?? 0) + 1);
  }
  console.log('what asked for it (times):');
  for (const [k, n] of [...why].sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(String(n).padStart(6), k.slice(0, 220));
}

/** The rules of the styles the restyling of a step was busiest with. */
function printSelectors(events, restyles, name) {
  const by = new Map();
  for (const e of events)
    for (const s of e.args?.selector_stats?.selector_timings ?? []) {
      const r = by.get(s.selector) ?? { ms: 0, tried: 0, met: 0 };
      r.ms += s['elapsed (us)'] / 1000;
      r.tried += s.match_attempts;
      r.met += s.match_count;
      by.set(s.selector, r);
    }
  const all = [...by].sort((a, b) => b[1].ms - a[1].ms);
  const sum = (f) => Math.round(all.reduce((s, [, r]) => s + f(r), 0));
  console.log(`\n${name}: ${restyles.length} restylings of ${restyles.reduce((s, e) => s + (e.args?.elementCount ?? 0), 0)} elements, ${Math.round(restyles.reduce((s, e) => s + e.dur, 0) / 1000)} ms; rules ${sum((r) => r.ms)} ms, tried ${sum((r) => r.tried)}, met ${sum((r) => r.met)}`);
  for (const [sel, r] of all.slice(0, 40)) console.log(r.ms.toFixed(2).padStart(8), String(r.tried).padStart(7), String(r.met).padStart(6), ' ' + sel.slice(0, 130));
}

function printReads(list, name, until) {
  const by = new Map();
  const start = Math.min(...list.map((x) => x.at));
  for (const x of list) {
    const k = `${x.store} ${x.m}${x.mode ? ' (write)' : ''}`;
    const v = by.get(k) ?? by.set(k, { asks: 0, records: 0, wait: 0, longest: 0, first: Infinity, last: 0 }).get(k);
    v.asks++;
    v.records += x.n;
    const took = (x.end || x.at) - x.at;
    v.wait += took;
    v.longest = Math.max(v.longest, took);
    v.first = Math.min(v.first, x.at - start);
    v.last = Math.max(v.last, (x.end || x.at) - start);
  }
  console.log(`\n${name}: ${until} ms until shown; ${list.length} requests, ${list.reduce((s, x) => s + x.n, 0)} records`);
  console.table(Object.fromEntries([...by].sort((a, b) => b[1].records - a[1].records || b[1].asks - a[1].asks).slice(0, 45).map(([k, v]) => [k, { asks: v.asks, records: v.records, 'longest ms': Math.round(v.longest), 'from ms': Math.round(v.first), 'to ms': Math.round(v.last) }])));
}

/** The functions of a step by their own time and with what they call. */
function printProfile(profile, name) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map();
  const total = new Map();
  const call = (n) => `${n.callFrame.functionName || '(anon)'} ${path.basename(n.callFrame.url || '')}:${n.callFrame.lineNumber + 1}`;
  profile.samples.forEach((id, i) => {
    const ms = (profile.timeDeltas[i + 1] ?? 500) / 1000;
    const own = call(nodes.get(id));
    self.set(own, (self.get(own) ?? 0) + ms);
    const seen = new Set();
    for (let x = id; x !== undefined; x = parent.get(x)) {
      const k = call(nodes.get(x));
      if (!seen.has(k)) (seen.add(k), total.set(k, (total.get(k) ?? 0) + ms));
    }
  });
  const list = (m, n) => [...m].filter(([k]) => !/^\((root|program|idle)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v.toFixed(1).padStart(8)}  ${k}`).join('\n');
  console.log(`\n${name}: own time, ms\n${list(self, 45)}\n\nwith what they call\n${list(total, 90)}`);
}

(async () => {
  const tables = read(DB);
  const all = [];
  for (const d of DIRS) all.push({ dir: d, rows: await run(d, tables) });
  for (const r of all) {
    console.log(`\n${r.dir} (CPU ×${SLOW})`);
    console.table(Object.fromEntries(r.rows.map(({ step, ...x }) => [step, x])));
  }
})().catch((e) => {
  console.error('FAILED:', String((e && e.message) || e).slice(0, 1500));
  process.exit(1);
});
