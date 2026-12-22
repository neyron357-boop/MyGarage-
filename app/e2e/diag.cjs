const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

/*
 * «Диагностика iPhone» (src/devtools/diag) in a browser — a phone 390×844 with touch, Chromium (not an iPhone: Safari's
 * keyboard, home-screen mode, share sheet and motion sensor are not here). Demo data only; the typed VIN, plate and phone
 * are made up.
 * v2 (v1.41): the senses — a finger's way (a drag through CDP touch), two fingers held (a mark), a shake (motion events
 * played), many taps on one spot, a disabled button, typing with deletions, a freeze, a slow input, an error, a picture
 * that does not load, a list that jumps by itself; the reading of the recording (insights) and the section's findings;
 * a recording the app never stopped is kept in pieces and comes back «прервана».
 * v1.42 («Смена»): the file is a ZIP (unpacked here, its JSON read); reloaded mid-recording (the iPhone closing the app),
 * the recording goes on by itself — a second segment, the last moments before closing kept (the tail), pseudo-ids not
 * repeated; without its note on the device it is «прервана»; the finger's force and radius, a pinch, the app busy by
 * itself, what the look of a screen got wrong (a label cut off — injected), the recordings kept before.
 * - nothing is recorded or kept without «Начать запись»: the scenario walked first leaves no recording, the tool's code
 *   is not even loaded until its section is opened;
 * - recorded: «Все» → a job → «Добавить позицию» → three parts typed (one of them a VIN) → × → «‹» to the board, with a
 *   VIN, a plate and a phone typed into fields; «Стоп» → «Сохранить JSON» (here: a download);
 * - the file: valid JSON, the scenario's events (panels, fields, viewport, layout, scroll, taps, saves and what showed
 *   them), and not one of the typed texts, names, phones, plates, VINs or job ids of the data — nothing dropped by the
 *   privacy check either;
 * - after «Стоп» nothing more is recorded; «Удалить запись» (and its «Отменить»);
 * - where files can be shared, «Сохранить JSON» hands the file to the share sheet instead (navigator.share played).
 * Screenshots — test-results/diag/.
 *
 * Usage: npm run build:diag && npm run preview:diag (another terminal), then: node e2e/diag.cjs [http://localhost:4175/]
 * (or the dev server in the same mode: npx vite --mode diag --port 5191 → BASE_URL=http://localhost:5191/).
 */
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:4175/';
const OUT = path.join(__dirname, '..', 'test-results', 'diag');
fs.mkdirSync(OUT, { recursive: true });

const VIN = '1HGCM82633A004352';
const PLATE = '71901';
const PHONE = '0501119001';
const PARTS = ['BRAKE PADS FRONT', 'OIL FILTER', VIN];

/**
 * What the device keeps (IndexedDB `mygarage-diag`, and the running recording's note in localStorage): the finished files
 * (newest first) and the running recording's pieces; null — nothing at all.
 */
const keptOn = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('mygarage-diag', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('rec');
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction('rec', 'readonly');
          const all = tx.objectStore('rec').getAll();
          const keys = tx.objectStore('rec').getAllKeys();
          tx.oncomplete = () => {
            idb.close();
            const out = {};
            keys.result.forEach((k, i) => (out[k] = all.result[i]));
            const files = Object.keys(out)
              .filter((k) => k.startsWith('file:'))
              .sort()
              .reverse()
              .map((k) => ({ id: out[k].id, state: out[k].state, n: out[k].n, segs: out[k].segs, size: out[k].size, bytes: out[k].bytes ? out[k].bytes.byteLength : 0 }));
            const pieces = Object.keys(out).filter((k) => k.startsWith('piece:'));
            const running = out.head ? { pieces: pieces.length, events: pieces.reduce((n, k) => n + out[k].length, 0) } : null;
            const on = localStorage.getItem('mygarage.diag.on');
            resolve(files.length || running || on ? JSON.stringify({ files, running, on: !!on }) : null);
          };
        };
      }),
  );

/** The JSON inside a recording's ZIP (one file; stored or deflated). Only unpacked and parsed — never run. */
function zipJson(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a ZIP');
  const at = buf.readUInt32LE(end + 16);
  const method = buf.readUInt16LE(at + 10);
  const size = buf.readUInt32LE(at + 20);
  const name = buf.subarray(at + 46, at + 46 + buf.readUInt16LE(at + 28)).toString('utf8');
  const local = buf.readUInt32LE(at + 42);
  const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(dataAt, dataAt + size);
  const text = (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
  return { entry: name, method, text };
}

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

/** Every string of the garage's data that must never be in a recording (names, phones, plates, VINs, ids, titles). */
const dataStrings = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('mygarage');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const want = { customers: ['id', 'name', 'phone', 'companyName', 'trn'], vehicles: ['id', 'vin', 'make', 'model'], orders: ['id', 'complaint'], items: ['id', 'titleEn', 'titleRu'] };
          const names = Object.keys(want).filter((n) => idb.objectStoreNames.contains(n));
          const tx = idb.transaction(names, 'readonly');
          const out = new Set();
          let left = names.length;
          for (const n of names) {
            const r = tx.objectStore(n).getAll();
            r.onsuccess = () => {
              for (const rec of r.result) {
                for (const k of want[n]) if (typeof rec[k] === 'string' && rec[k].trim().length >= 4) out.add(rec[k].trim());
                if (rec.plate?.number && String(rec.plate.number).length >= 3) out.add(String(rec.plate.number));
              }
              if (--left === 0) resolve([...out]);
            };
          }
        };
      }),
  );

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, acceptDownloads: true });
    await ctx.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      // The dev server loads hundreds of modules: the browser's list of loaded files (250 by default) must hold them all.
      performance.setResourceTimingBufferSize(20000);
    });
    const page = await ctx.newPage();
    // The error the test throws on purpose (3b) is not the app's.
    page.on('pageerror', (e) => !/boom/.test(e.message) && errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|boom/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const kept = () => keptOn(page);
    // (the app's start reads one note — resume.ts, flag.ts, in the main bundle; the recorder itself is a chunk of its own)
    const diagLoaded = () => page.evaluate(() => performance.getEntriesByType('resource').some((e) => /devtools\/diag\/(?!resume|flag)|DiagSection|(?<!\/ui\/)recorder|build\.worker/.test(e.name)));
    const download = async (sel = '[data-diag="save"]') => {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator(sel).first().tap()]);
      const buf = fs.readFileSync(await dl.path());
      return { name: dl.suggestedFilename(), buf, ...zipJson(buf) };
    };
    const stopped = () => page.locator('[data-diag-status="stopped"], [data-diag-status="interrupted"]').waitFor({ timeout: 30000 });

    // Demo data, through the app itself.
    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
    // Until the demo is written — its own word (a cold dev server makes the demo's code first: 1.5 s was not always enough,
    // and the page reloaded under a demo still writing had half of it).
    await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);

    /** The scenario: «Все» → a job → three parts → back. Fields get a VIN, a plate and a phone typed on the way. */
    const scenario = async (label) => {
      await page.goto(BASE + '#/');
      await top('[data-board-quick]').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(500);
      // Typed into the board's search: a plate and a phone (then cleared).
      const find = top('.board-find input').first();
      await find.tap();
      await find.fill(PLATE);
      await page.waitForTimeout(250);
      await find.fill(PHONE);
      await page.waitForTimeout(250);
      await find.fill('');
      await find.blur();
      await top('[data-board-quick] [data-quick="all"]').tap();
      await page.waitForTimeout(300);
      await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll')?.scrollBy(0, 260));
      await page.waitForTimeout(400);
      await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll')?.scrollTo(0, 0));
      await page.waitForTimeout(300);
      // A car in the workshop (the demo's freshest is a booking — no lines to add on it yet).
      await top('[data-board-quick] [data-quick="mech"]').tap();
      await page.waitForTimeout(400);
      await top('.job-card-open').first().tap();
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(600);
      // The job's «История» and back (its own tab, v1.40.3).
      await top('.scroll-tabs[data-segmented] [role="tab"]').filter({ hasText: 'История' }).tap();
      await page.waitForTimeout(600);
      await top('.scroll-tabs[data-segmented] [role="tab"]').nth(0).tap();
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(500);
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
      await sheet().waitFor();
      await page.waitForTimeout(500);
      const field = sheet().locator('.qa-field input').first();
      await field.tap();
      for (const p of PARTS) {
        await field.fill(p);
        await page.waitForTimeout(200);
        await field.press('Enter');
        await page.waitForTimeout(700);
      }
      if (label) await shot(`${label}-added`);
      // The window shrinks and comes back (a stand-in for the keyboard: Chromium shows none).
      await page.setViewportSize({ width: 390, height: 520 });
      await page.waitForTimeout(400);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(400);
      await sheet().locator('.mantine-Modal-close').tap();
      await page.waitForTimeout(700);
      await top('.nav-back').first().tap();
      await top('[data-board-quick]').first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(700);
    };

    // 1. Not started — nothing is kept, and the tool is not even loaded.
    await page.goto(BASE + '#/');
    await page.reload();
    await scenario('00-without');
    check((await kept()) === null, 'without «Начать запись»: no recording is kept after the whole scenario');
    check(!(await diagLoaded()), 'without opening its section: the diagnostics code is not loaded at all');

    // 2. The section; opened, still nothing recorded.
    await page.goto(BASE + '#/settings?tab=diag');
    await page.locator('[data-diag-section]').waitFor({ timeout: 20000 });
    await page.waitForTimeout(400);
    await shot('01-section-idle');
    check(await diagLoaded(), 'the section loads the tool when opened');
    check((await page.locator('[data-diag-status]').getAttribute('data-diag-status')) === 'idle', 'the section says: recording is off');
    check(await page.locator('[data-diag="save"]').isDisabled(), '«Отправить файл» is off with no recording');
    check(await page.locator('[data-diag="stop"]').isDisabled(), '«Стоп» is off while not recording');
    await page.goto(BASE + '#/');
    await page.waitForTimeout(400);
    await top('[data-board-quick] [data-quick="all"]').tap();
    await page.waitForTimeout(400);
    check((await kept()) === null, 'the section opened but not started: still nothing kept');

    // 3. Recording the scenario.
    await page.goto(BASE + '#/settings?tab=diag');
    await page.locator('[data-diag="start"]').tap();
    await page.waitForTimeout(300);
    check((await page.locator('[data-diag-status]').getAttribute('data-diag-status')) === 'recording', '«Начать запись»: recording');
    const floating = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => /diag/i.test(e.className?.toString?.() ?? '') && !e.closest('[data-diag-section]')).length);
    check(floating === 0, 'nothing of the tool is drawn outside its section (no floating panel)');
    await scenario('02-recording');
    await shot('03-back-on-board');
    const fieldsAt = await page.evaluate(() => document.querySelectorAll('.diag, [data-diag-overlay]').length);
    check(fieldsAt === 0, 'while recording: no panel over the app');

    // 3b. The senses (v2).
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id, force: 0.4, radiusX: 11, radiusY: 11 })) });
    await page.goto(BASE + '#/');
    await top('[data-board-quick]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    // A finger dragged up the board's list (a scroll), then two fingers held still (the person's mark).
    await touch('touchStart', [[200, 640]]);
    for (let i = 1; i <= 12; i++) {
      await touch('touchMove', [[200, 640 - i * 25]]);
      await page.waitForTimeout(16);
    }
    await touch('touchEnd', []);
    await page.waitForTimeout(700);
    await touch('touchStart', [
      [140, 520],
      [260, 520],
    ]);
    await page.waitForTimeout(950);
    await touch('touchEnd', []);
    await page.waitForTimeout(1700);
    // A pinch: two fingers going apart (twice as far).
    await touch('touchStart', [
      [160, 560],
      [230, 560],
    ]);
    for (let i = 1; i <= 8; i++) {
      await touch('touchMove', [
        [160 - i * 4.4, 560],
        [230 + i * 4.4, 560],
      ]);
      await page.waitForTimeout(16);
    }
    await touch('touchEnd', []);
    await page.waitForTimeout(700);
    // A shake: the motion sensor played (Chromium has none) — jolts there and back.
    await page.evaluate(async () => {
      const jolt = (x) => window.dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x, y: 0, z: 0 }, accelerationIncludingGravity: { x, y: 9.8, z: 0 }, interval: 16 }));
      for (let i = 0; i < 4; i++) {
        jolt(i % 2 ? -22 : 22);
        await new Promise((r) => setTimeout(r, 60));
        jolt(0);
        await new Promise((r) => setTimeout(r, 60));
      }
    });
    await page.waitForTimeout(300);
    // Typing with deletions in the board's search.
    const finder = top('.board-find input').first();
    await finder.tap();
    await finder.pressSequentially('qzx', { delay: 40 });
    await finder.press('Backspace');
    await finder.press('Backspace');
    await page.waitForTimeout(350);
    await finder.fill('');
    await finder.blur();
    await page.waitForTimeout(300);
    // A list that jumps by itself (no finger on the screen).
    await page.evaluate(async () => {
      const sc = document.querySelector('.screen[data-role="top"] .screen-scroll');
      sc.scrollBy(0, 12);
      await new Promise((r) => setTimeout(r, 400));
      sc.scrollTo(0, 420);
      await new Promise((r) => setTimeout(r, 400));
      sc.scrollTo(0, 0);
    });
    await page.waitForTimeout(500);
    // A freeze (the page held 350 ms), then a tap answered 260 ms late.
    await page.evaluate(() => {
      const t = performance.now();
      while (performance.now() - t < 350);
    });
    await page.waitForTimeout(800);
    await page.evaluate(() =>
      document.addEventListener(
        'pointerdown',
        () => {
          const t = performance.now();
          while (performance.now() - t < 260);
        },
        { once: true, capture: true },
      ),
    );
    await top('[data-board-quick] [data-quick="all"]').tap();
    await page.waitForTimeout(800);
    // A label cut off (put on the board by the test: a chip of the app's own style, too narrow for its words — the words
    // hold a name, never in the file); found by itself once the list stopped.
    await page.evaluate(() => {
      const sc = document.querySelector('.screen[data-role="top"] .screen-scroll');
      const box = document.createElement('div');
      box.setAttribute('data-test-broken', '');
      box.style.cssText = 'padding:8px 16px';
      box.innerHTML = '<button class="chip" style="width:64px;overflow:hidden;white-space:nowrap">Очень длинная надпись Ahmed</button>';
      sc.prepend(box);
      sc.scrollBy(0, 4);
    });
    await page.waitForTimeout(2600);
    await page.evaluate(() => document.querySelector('[data-test-broken]')?.remove());
    // The app busy by itself, nothing moving (the watchdog, every 0.5 s: a timer 1.1 s late).
    await page.waitForTimeout(2600);
    await page.evaluate(() => {
      const t = performance.now();
      while (performance.now() - t < 1100);
    });
    await page.waitForTimeout(1500);
    // An error and a picture that does not load (their words and address hold a name — never in the file).
    await page.evaluate(() => {
      setTimeout(() => {
        throw new TypeError('boom Ahmed 0501119001');
      });
      const img = document.createElement('img');
      img.src = 'nope-diag-Ahmed.png';
      img.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0';
      document.body.appendChild(img);
      setTimeout(() => img.remove(), 800);
    });
    await page.waitForTimeout(1000);
    // On the section: many taps on its words (nothing there), and the disabled «Начать запись».
    await page.goto(BASE + '#/settings?tab=diag');
    const words = page.locator('[data-diag-markhow]');
    await words.waitFor();
    await page.waitForTimeout(500);
    const wb = await words.boundingBox();
    for (let i = 0; i < 4; i++) {
      await page.touchscreen.tap(wb.x + 12, wb.y + wb.height / 2);
      await page.waitForTimeout(120);
    }
    const sb = await page.locator('[data-diag="start"]').boundingBox();
    await page.touchscreen.tap(sb.x + sb.width / 2, sb.y + sb.height / 2);
    await page.waitForTimeout(400);
    await page.goto(BASE + '#/settings?tab=diag');
    await page.locator('[data-diag-section]').waitFor();
    await page.locator('[data-diag="stop"]').tap();
    await stopped();
    const stored = JSON.parse((await kept()) || 'null');
    check(!!stored && stored.files[0]?.state === 'stopped' && !stored.running && !stored.on && stored.files[0].bytes > 0, `«Стоп»: the recording is kept, stopped, a ZIP of ${stored?.files[0]?.bytes} bytes; nothing running`);
    await page.locator('[data-diag-findings]').waitFor({ timeout: 5000 });
    check((await page.locator('[data-diag-findings] [data-diag-signal="rageTap"]').count()) === 1, 'the section shows what the recording noticed (many taps on one spot)');
    check((await page.locator('[data-diag-mark]').count()) === 2, 'the section lists the two marks');
    await shot('04-section-stopped');
    await page.screenshot({ path: `${OUT}/04b-findings.png`, fullPage: true });
    await page.evaluate(() => document.querySelector('[data-diag-findings]')?.scrollIntoView());
    await page.waitForTimeout(300);
    await shot('04c-findings-scrolled');

    // 4. Nothing more after «Стоп».
    const n = stored.files[0].n;
    await page.goto(BASE + '#/');
    await page.waitForTimeout(400);
    await top('[data-board-quick] [data-quick="all"]').tap();
    await top('.job-card-open').first().tap();
    await page.waitForTimeout(800);
    await top('.nav-back').first().tap();
    await page.waitForTimeout(500);
    const after = JSON.parse(await kept());
    check(after.files.length === 1 && after.files[0].n === n && !after.running, `after «Стоп» nothing more is recorded (${n} events)`);

    // 5. «Отправить файл» — a download here (no share sheet in this browser): a ZIP with the JSON inside.
    await page.goto(BASE + '#/settings?tab=diag');
    await page.locator('[data-diag-section]').waitFor();
    const got = await download();
    fs.writeFileSync(path.join(OUT, got.name), got.buf);
    fs.writeFileSync(path.join(OUT, got.name.replace(/\.zip$/, '.json')), got.text);
    const text = got.text;
    check(/^mygarage-diag-\d{8}-\d{4}\.zip$/.test(got.name) && /^mygarage-diag-\d{8}-\d{4}\.json$/.test(got.name.replace(/zip$/, 'json')), `the file is named by time only (${got.name})`);
    check(got.method === 8 && got.buf.length < text.length / 3, `the ZIP is packed (${(got.buf.length / 1024).toFixed(1)} KB of ${(text.length / 1024).toFixed(1)} KB)`);
    let f = null;
    try {
      f = JSON.parse(text);
    } catch (e) {
      check(false, `the file is valid JSON (${e.message})`);
    }
    if (f) {
      check(f.format === 'mygarage-diag' && f.v === 3 && Array.isArray(f.events), 'the file: format, version, events');
      check(f.dropped === 0, `the privacy check dropped nothing (${f.dropped})`);
      check(['main', 'test', 'dev'].includes(f.build.mode) && /^\d+\.\d+\.\d+$/.test(f.build.version), `build: ${f.build.version} · ${f.build.date} · ${f.build.commit}`);
      check(['standalone', 'browser', 'fullscreen', 'minimal-ui', 'unknown'].includes(f.env.display), `env: display ${f.env.display}, standalone ${f.env.navigatorStandalone}, ${f.env.device}/${f.env.engine}`);
      check(f.env.unsupported.includes('keyboardHeight'), `env.unsupported names what was not measured: ${f.env.unsupported.join(', ')}`);
      const ev = (e, pred = () => true) => f.events.filter((x) => x.e === e && pred(x));
      const has = (what, list) => check(list.length > 0, `${what} (${list.length})`);
      has('panel.open: the board', ev('panel.open', (x) => x.kind === 'screen' && x.name === 'board'));
      has('panel.open: the job', ev('panel.open', (x) => x.kind === 'screen' && x.name === 'job'));
      has('panel.open: back on the board again', ev('panel.open', (x) => x.kind === 'screen' && x.name === 'board' && x.again === true));
      has('panel.open / close: «Добавить позицию»', ev('panel.open', (x) => x.kind === 'sheet' && x.name === 'quickAdd'));
      has('panel.close: «Добавить позицию»', ev('panel.close', (x) => x.kind === 'sheet' && x.name === 'quickAdd'));
      has('field.focus in the sheet', ev('field.focus', (x) => x.zone === 'sheet' && x.type === 'text'));
      has('field.blur', ev('field.blur'));
      has('viewport changes', ev('viewport', (x) => x.src.includes('win.resize') && typeof x.gap === 'number'));
      has('layout with the sheet and its bar', ev('layout', (x) => Array.isArray(x.sheet) && Array.isArray(x.sheetBar)));
      has('layout with the tab bar', ev('layout', (x) => Array.isArray(x.tabBar)));
      has('scroll of the board list', ev('scroll', (x) => x.kind === 'screen' && x.screen === 'board' && x.top > 0));
      for (const c of ['boardTab.all', 'jobCard', 'addLine', 'sheetClose', 'back']) has(`tap.click on ${c}`, ev('tap.click', (x) => x.ctl === c && typeof x.fromDown === 'number'));
      has('tap.click with the time to the next frame', ev('tap.click', (x) => typeof x.nextFrame === 'number'));
      // v1.40.3: the finger lifted (held, moved, taken by the browser) and how much the keyboard covers.
      has('tap.up: how long and how far', ev('tap.up', (x) => typeof x.held === 'number' && typeof x.moved === 'number' && typeof x.cancel === 'boolean'));
      has('viewport.cover: the height not visible', ev('viewport', (x) => typeof x.cover === 'number'));
      has('panel.tab: the job and its «История»', ev('panel.tab', (x) => x.screen === 'job' && x.tab === 'notes'));
      check(ev('tap.click', (x) => x.ctl === 'keyEnter' && x.zone === 'sheet' && /^f\d+$/.test(x.field)).length === PARTS.length, `the keyboard's return key in the sheet, once per part (${ev('tap.click', (x) => x.ctl === 'keyEnter').length})`);
      has('tap.down on a field', ev('tap.down', (x) => x.ctl === 'field' && /^f\d+$/.test(x.id)));
      has('the keyboard holder focused in the tap that opens the sheet', ev('field.focus', (x) => x.type === 'holder'));
      has('tap.down by touch', ev('tap.down', (x) => x.ptr === 'touch'));
      const starts = ev('save.start');
      const ends = ev('save.end', (x) => x.result === 'success');
      check(starts.length >= 3 && ends.length >= 3, `saves: ${starts.length} started, ${ends.length} ended with success`);
      check(ends.every((x) => typeof x.ms === 'number' && x.tables.every((t) => /^[a-zA-Z]+$/.test(t))), 'save.end: time and table names only');
      check(ev('save.shown', (x) => x.what === 'addedChip').length >= 3, `save.shown: a chip in the sheet for each part (${ev('save.shown', (x) => x.what === 'addedChip').length})`);
      has('save.shown: a new line on the job', ev('save.shown', (x) => x.what === 'jobLine'));
      check(f.events.every((x, i) => i === 0 || x.t >= f.events[i - 1].t), 'events in time order');
      check(f.events[0].e === 'rec.start' && f.events[f.events.length - 1].e === 'rec.stop', 'from rec.start to rec.stop');

      // v2: the senses.
      has('gesture: the finger dragged up the list', ev('gesture', (x) => ['scroll', 'swipe', 'drag'].includes(x.kind) && x.dir === 'up' && x.path > 100 && typeof x.end === 'number'));
      has('mark: two fingers held', ev('mark', (x) => x.how === 'twoFinger' && x.screen === 'board'));
      has('mark: a shake', ev('mark', (x) => x.how === 'shake'));
      has('tap.down: where, how big, how far from the edge, its signature', ev('tap.down', (x) => typeof x.x === 'number' && typeof x.w === 'number' && typeof x.edge === 'number' && /^s[0-9a-f]{8}$/.test(x.sig)));
      has('tap.down: a tap on nothing', ev('tap.down', (x) => x.ctl === 'none'));
      has('tap.click: how soon the screen answered', ev('tap.click', (x) => typeof x.changes === 'number' && x.changes > 0 && typeof x.firstChange === 'number' && typeof x.paint === 'number'));
      has('tap.up: what moved under the finger', ev('tap.up', (x) => typeof x.shift === 'number'));
      has('field.typed: inputs with deletions, never the text', ev('field.typed', (x) => x.del >= 2 && x.types.includes('deleteContentBackward') && typeof x.latMax === 'number'));
      has('field.appChange: the field cleared by the app after Enter', ev('field.appChange', (x) => x.delta < 0 && typeof x.afterEnter === 'number'));
      has('frames or the watchdog: the freeze', [...ev('frames', (x) => x.worst >= 300), ...ev('stall', (x) => x.ms >= 300 && !x.during.includes('idle'))]);
      has('frames.sum', ev('frames.sum', (x) => x.frames > 100 && x.base > 0));
      has('input.slow (Chromium measures it)', ev('input.slow', (x) => x.ms >= 250));
      has('error.js by its name only', ev('error.js', (x) => x.name === 'TypeError'));
      has('error.load: the picture', ev('error.load', (x) => x.tag === 'img'));
      has('scroll.jump: the list jumped by itself', ev('scroll.jump', (x) => Math.abs(x.by) >= 60));
      has('toast.show / toast.hide', ev('toast.show'));
      has('panel.ready: «Добавить позицию» finished opening', ev('panel.ready', (x) => x.kind === 'sheet'));
      has('panel.close: how — by ×', ev('panel.close', (x) => x.name === 'quickAdd' && x.how === 'x' && typeof x.ms === 'number'));
      has('net.sum: requests by kind', ev('net.sum', (x) => typeof x.n === 'number'));
      // v1.41.1: which button (the dictionary's key, never its words), why a field let go, where the worst frame was.
      has('tap.down: a known control by its dictionary key', ev('tap.down', (x) => typeof x.key === 'string'));
      check(ev('tap.down', (x) => x.key != null).every((x) => /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)+$/.test(x.key)), 'tap.down: a key is only ever a dictionary key');
      has('field.blur: why it let go', ev('field.blur', (x) => ['app', 'gone', 'moved', 'outside'].includes(x.by)));
      has('field.focus: how soon after a tap', ev('field.focus', (x) => typeof x.afterTap === 'number'));
      has('frames: when the worst frame began and what went on then', ev('frames', (x) => x.worst >= 100 && typeof x.worstAt === 'number' && Array.isArray(x.worstDuring)));
      // v1.42: the screen's sense of the finger, a pinch, the app busy by itself, the look, the page over the day.
      has('tap.down: the finger\'s force and radius (as the screen read them)', ev('tap.down', (x) => x.ptr === 'touch' && x.force === 0.4 && x.r === 11));
      has('tap.down: the classes of the app\'s own styles', ev('tap.down', (x) => Array.isArray(x.cls) && x.cls.length > 0));
      check(ev('tap.down', (x) => Array.isArray(x.cls)).every((x) => x.cls.every((c) => /^\.[_a-zA-Z][_a-zA-Z0-9-]*$/.test(c))), 'tap.down: a class is only ever «.name»');
      has('gesture: the pinch (scale 2)', ev('gesture', (x) => typeof x.scale === 'number' && x.scale > 1.8 && x.scale < 2.2));
      has('stall: the app busy by itself, nothing moving', ev('stall', (x) => x.ms >= 500 && x.during.includes('idle')));
      has('ui.issue: the label cut off, by its classes', ev('ui.issue', (x) => (x.kind === 'clipped' || x.kind === 'clippedLines') && Array.isArray(x.cls) && x.cls.includes('.chip') && x.screen === 'board'));
      console.log(`  ui.issue: ${JSON.stringify(ev('ui.issue').map((x) => [x.kind, x.screen, x.sheet, x.ctl, x.cls]))}`);
      has('health: the page', ev('health', (x) => x.nodes > 100));
      check(ev('frames').every((x) => typeof x.from === 'number'), 'frames only in bursts while something moved');
      has('panel.close: what was typed and left in it', ev('panel.close', (x) => x.kind === 'sheet' && typeof x.left === 'number'));
      has('field.typed: what is left in the field', ev('field.typed', (x) => x.left === null || typeof x.left === 'number'));
      check(f.env.perf?.includes('event') && !!f.env.prefs && f.env.shake === 'on', `env v2: perf ${f.env.perf}, shake ${f.env.shake}, prefs ${JSON.stringify(f.env.prefs)}`);
      check(typeof ev('rec.stop')[0]?.selfMs === 'number', `the recorder's own time: ${ev('rec.stop')[0]?.selfMs} ms`);
      const ins = f.insights;
      check(!!ins && Array.isArray(ins.signals), 'insights: the reading is in the file');
      if (ins) {
        const sig = (k) => ins.signals.filter((x) => x.kind === k);
        for (const k of ['mark', 'rageTap', 'error', 'brokenMedia', 'scrollJump', 'slowInput', 'idleStall']) check(sig(k).length > 0, `insights: ${k} (${sig(k).length})`);
        check(sig('freeze').length + sig('busyTap').length > 0, `insights: the freeze or the busy tap (${sig('freeze').length} + ${sig('busyTap').length})`);
        check(Array.isArray(ins.hours) && ins.hours.length >= 1 && ins.hours[0].taps > 0, `insights: the day by the hour (${JSON.stringify(ins.hours)})`);
        check(Array.isArray(ins.design) && ins.design.some((d) => d.cls?.includes('.chip')), `insights: the look's list (${ins.design?.length})`);
        check(Array.isArray(ins.places) && ins.places.length > 0 && ins.segments === 1, `insights: places (${ins.places?.length}), one segment`);
        console.log(`  disabledTap: ${sig('disabledTap').length} (Chromium sends no pointer events to a disabled button)`);
        check(sig('mark').length === 2 && sig('mark').some((m) => m.before?.length), `insights: two marks with what came before (${JSON.stringify(sig('mark').map((m) => m.before))})`);
        check(ins.screens.some((x) => x.name === 'job' && x.ms > 0) && ins.screens.some((x) => x.name === 'board'), 'insights: time on the board and the job');
        check(ins.frames.total > 100 && ins.response.n > 3, `insights: frames ${ins.frames.total} (smooth ${ins.frames.smooth}%), answers ${ins.response.n} (mid ${ins.response.paintMid} ms)`);
        console.log(`  signals: ${JSON.stringify(ins.count)}`);
      }

      // Not one typed text, nor anything of the data.
      for (const s of [VIN, PLATE, PHONE, '971501119001', ...PARTS, 'BRAKE', 'FILTER', 'boom', 'Ahmed', 'nope-diag', 'qzx', 'Очень длинная', 'надпись']) check(!text.includes(s), `no «${s}» in the file`);
      const data = await dataStrings(page);
      const found = data.filter((s) => text.includes(s));
      check(found.length === 0, `none of ${data.length} strings of the data (names, phones, VINs, plates, ids, titles) is in the file${found.length ? `: ${found.slice(0, 5).join(' | ')}` : ''}`);
      check(!/#\/|https?:|<[a-z]/i.test(text), 'no address, link or HTML in the file');
      console.log(`  ${f.events.length} events, ${(text.length / 1024).toFixed(1)} KB; counts: ${JSON.stringify(f.counts)}`);
    }

    // 6. «Удалить запись» — and «Отменить».
    await page.locator('[data-diag="delete"]').tap();
    await page.waitForTimeout(300);
    check((await kept()) === null, '«Удалить запись»: nothing kept');
    await page.getByRole('button', { name: 'Отменить' }).last().click();
    await page.waitForTimeout(300);
    check(!!(await kept()), '«Отменить»: the recording is back');
    await page.locator('[data-diag="delete"]').tap();
    await page.waitForTimeout(300);
    check((await kept()) === null && (await page.locator('[data-diag="save"]').isDisabled()), 'deleted again: nothing to save');
    check((await page.evaluate(() => localStorage.getItem('mygarage.diag.on'))) === null, 'not recording: no note of a recording on the device');

    // 6b. The iPhone closes the app mid-shift: it goes on by itself when the app is opened again (a second segment), and
    //     the last moments before closing — written at once when it went to the background (the tail) — are in the file.
    await page.locator('[data-diag="start"]').tap();
    await page.waitForTimeout(400);
    await page.goto(BASE + '#/');
    await top('[data-board-quick] [data-quick="all"]').tap();
    // (a piece is written every 5 s, with what is older than 6 s: the first one within ~10 s)
    await page.waitForTimeout(11500);
    const piece = JSON.parse((await kept()) || 'null');
    check(!!piece?.running && piece.running.pieces >= 1 && piece.on, `while recording: ${piece?.running?.pieces ?? 0} piece(s) and the note on the device`);
    await top('[data-board-quick] [data-quick="mech"]').tap();
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const tail = await page.evaluate(() => localStorage.getItem('mygarage.diag.tail'));
    check(!!tail && JSON.parse(tail).events.some((e) => e.e === 'rec.hidden'), 'to the background: the last moments written at once (the tail)');
    await page.reload();
    await top('[data-board-quick]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    await top('[data-board-quick] [data-quick="all"]').tap();
    await page.waitForTimeout(700);
    await page.goto(BASE + '#/settings?tab=diag');
    await page.locator('[data-diag-status="recording"]').waitFor({ timeout: 20000 });
    check((await page.locator('[data-diag-status]').getAttribute('data-diag-seg')) === '1', 'reopened: the recording goes on by itself — its second segment');
    await page.waitForTimeout(700);
    await shot('06-resumed');
    await page.locator('[data-diag="stop"]').tap();
    await stopped();
    const shift = JSON.parse((await download()).text);
    const kinds = (e) => shift.events.filter((x) => x.e === e);
    const resume = kinds('rec.resume')[0];
    check(shift.state === 'stopped' && !!resume && typeof resume.gap === 'number' && ['reload', 'navigate'].includes(resume.nav), `the shift file: ${shift.events.length} events, went on after ${resume?.gap} ms (${resume?.nav}, first paint ${resume?.fcp} ms)`);
    check(kinds('rec.hidden').length === 1 && kinds('rec.hidden')[0].t < resume.t, 'the last moments before closing are in the file');
    check(shift.events.every((x, i) => i === 0 || x.t >= shift.events[i - 1].t), 'events in time order over both segments');
    const idsOf = (list) => list.map((x) => Number(String(x.id ?? '').slice(1))).filter((x) => x > 0);
    const before = idsOf(kinds('tap.down').filter((x) => x.t < resume.t && /^c\d+$/.test(x.id)));
    const afterIds = idsOf(kinds('tap.down').filter((x) => x.t > resume.t && /^c\d+$/.test(x.id)));
    check(before.length > 0 && afterIds.length > 0 && Math.max(...before) < Math.min(...afterIds), `pseudo-ids go on, not repeated (${Math.max(...before)} → ${Math.min(...afterIds)})`);
    check(shift.insights?.segments === 2 && shift.insights.screens.every((x) => x.ms < shift.insights.ms + 1), `the reading counts two segments (${shift.insights?.segments})`);

    // 6c. Without its note (cleared site data, a recording of v1.41 never stopped): what was kept comes back «прервана».
    await page.locator('[data-diag="start"]').tap();
    await page.waitForTimeout(400);
    await page.goto(BASE + '#/');
    await top('[data-board-quick] [data-quick="all"]').tap();
    await page.waitForTimeout(11500);
    // (the note is written again on the way out — pagehide: it is dropped before the app starts again)
    await page.addInitScript(() => {
      if (sessionStorage.getItem('e2e.dropDiagNote') !== '1') return;
      sessionStorage.removeItem('e2e.dropDiagNote');
      localStorage.removeItem('mygarage.diag.on');
    });
    await page.evaluate(() => sessionStorage.setItem('e2e.dropDiagNote', '1'));
    await page.reload();
    await page.goto(BASE + '#/settings?tab=diag');
    await page.locator('[data-diag-status="interrupted"]').waitFor({ timeout: 20000 });
    check(!(await page.locator('[data-diag="save"]').isDisabled()), 'the interrupted recording can be sent');
    check((await page.locator('[data-diag="save-earlier"]').count()) === 1, 'the recording before it is kept, listed below');
    await shot('06-interrupted');
    await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll')?.scrollTo(0, 99999));
    await page.waitForTimeout(300);
    await shot('06b-earlier');
    await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll')?.scrollTo(0, 0));
    const cut = JSON.parse((await download()).text);
    check(cut.state === 'interrupted' && cut.events[0].e === 'rec.start' && cut.events.some((e) => e.e === 'tap.click') && !!cut.insights, `the interrupted file: ${cut.events.length} events with its reading`);
    const older = await download('[data-diag="save-earlier"]');
    check(JSON.parse(older.text).events.some((e) => e.e === 'rec.resume'), 'the earlier one is sent from the list');
    await page.locator('[data-diag="delete"]').tap();
    await page.waitForTimeout(300);
    await page.locator('[data-diag="delete"]').tap();
    await page.waitForTimeout(300);
    check((await kept()) === null, 'both deleted: nothing kept');

    // 7. Where files can be shared: the share sheet gets the file, no download.
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true, acceptDownloads: true });
    await ctx2.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      navigator.canShare = (d) => !!d?.files?.length;
      navigator.share = async (d) => {
        window.__shared = { name: d.files[0].name, type: d.files[0].type, bytes: Array.from(new Uint8Array(await d.files[0].arrayBuffer())) };
      };
    });
    const p2 = await ctx2.newPage();
    p2.on('pageerror', (e) => errors.push(`page2: ${e.message}`));
    let downloaded = false;
    p2.on('download', () => (downloaded = true));
    await p2.goto(BASE + '#/settings?tab=diag');
    await p2.locator('[data-diag-section]').waitFor({ timeout: 20000 });
    check((await p2.locator('[data-diag-section]').innerText()).includes('меню «Поделиться»'), 'the section says the file goes to the share sheet');
    await p2.locator('[data-diag="start"]').tap();
    await p2.waitForTimeout(300);
    await p2.locator('[data-diag="stop"]').tap();
    await p2.locator('[data-diag-status="stopped"]').waitFor({ timeout: 30000 });
    await p2.locator('[data-diag="save"]').tap();
    await p2.waitForTimeout(800);
    const shared = await p2.evaluate(() => window.__shared ?? null);
    check(!!shared && shared.type === 'application/zip' && /\.zip$/.test(shared.name), `share sheet: ${shared?.name} (${shared?.type})`);
    check(!!shared && JSON.parse(zipJson(Buffer.from(shared.bytes)).text).format === 'mygarage-diag', 'share sheet: the ZIP with the recording');
    check(!downloaded, 'share sheet: no download besides');
    await ctx2.close();

    // A PC: the section records an iPhone — it is not offered there (v1.70), its address opens the settings without it.
    const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await ctx3.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const p3 = await ctx3.newPage();
    await p3.goto(BASE + '#/settings?tab=diag');
    await p3.waitForTimeout(2500);
    check((await p3.locator('[data-diag-section]').count()) === 0, 'a PC: no such section in the settings');
    await p3.screenshot({ path: `${OUT}/05-pc.png` });
    await ctx3.close();
  } catch (e) {
    errors.push(String(e?.stack || e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAILED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
