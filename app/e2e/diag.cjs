const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * «Диагностика iPhone» (the test build, src/devtools/diag) in a browser — a phone 390×844 with touch, Chromium (not an
 * iPhone: Safari's keyboard, home-screen mode and share sheet are not here). Demo data only; the typed VIN, plate and
 * phone are made up.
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
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const kept = () => page.evaluate(() => localStorage.getItem('mygarage.diag.rec'));
    const diagLoaded = () => page.evaluate(() => performance.getEntriesByType('resource').some((e) => /devtools\/diag|DiagSection|recorder/.test(e.name)));

    // Demo data, through the app itself.
    await page.goto(BASE + '#/settings?tab=data');
    await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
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
      await top('.job-card-open').first().tap();
      await top('[data-add-line]').first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(600);
      // The job's «История» and back (its own tab, v1.40.2).
      await top('.scroll-tabs[data-segmented] [role="tab"]').nth(1).tap();
      await page.waitForTimeout(600);
      await top('.scroll-tabs[data-segmented] [role="tab"]').nth(0).tap();
      await top('[data-add-line]').first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(500);
      await top('[data-add-line]').first().tap();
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
    check(await page.locator('[data-diag="save"]').isDisabled(), '«Сохранить JSON» is off with no recording');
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
    await page.goto(BASE + '#/settings?tab=diag');
    await page.locator('[data-diag-section]').waitFor();
    await page.locator('[data-diag="stop"]').tap();
    await page.waitForTimeout(400);
    const stored = JSON.parse((await kept()) || 'null');
    check(!!stored && stored.state === 'stopped', '«Стоп»: the recording is kept, stopped');
    await shot('04-section-stopped');

    // 4. Nothing more after «Стоп».
    const n = stored.events.length;
    await page.goto(BASE + '#/');
    await page.waitForTimeout(400);
    await top('[data-board-quick] [data-quick="all"]').tap();
    await top('.job-card-open').first().tap();
    await page.waitForTimeout(800);
    await top('.nav-back').first().tap();
    await page.waitForTimeout(500);
    check(JSON.parse(await kept()).events.length === n, `after «Стоп» nothing more is recorded (${n} events)`);

    // 5. «Сохранить JSON» — a download here (no share sheet in this browser).
    await page.goto(BASE + '#/settings?tab=diag');
    await page.locator('[data-diag-section]').waitFor();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('[data-diag="save"]').tap()]);
    const where = path.join(OUT, download.suggestedFilename());
    await download.saveAs(where);
    const text = fs.readFileSync(where, 'utf8');
    check(/^mygarage-diag-\d{8}-\d{4}\.json$/.test(download.suggestedFilename()), `the file is named by time only (${download.suggestedFilename()})`);
    let f = null;
    try {
      f = JSON.parse(text);
    } catch (e) {
      check(false, `the file is valid JSON (${e.message})`);
    }
    if (f) {
      check(f.format === 'mygarage-diag' && f.v === 1 && Array.isArray(f.events), 'the file: format, version, events');
      check(f.dropped === 0, `the privacy check dropped nothing (${f.dropped})`);
      check(['main', 'test'].includes(f.build.mode) && /^\d+\.\d+\.\d+$/.test(f.build.version), `build: ${f.build.version} · ${f.build.date} · ${f.build.commit}`);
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
      // v1.40.2: the finger lifted (held, moved, taken by the browser) and how much the keyboard covers.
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

      // Not one typed text, nor anything of the data.
      for (const s of [VIN, PLATE, PHONE, '971501119001', ...PARTS, 'BRAKE', 'FILTER']) check(!text.includes(s), `no «${s}» in the file`);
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

    // 7. Where files can be shared: the share sheet gets the file, no download.
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true, acceptDownloads: true });
    await ctx2.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      navigator.canShare = (d) => !!d?.files?.length;
      navigator.share = async (d) => {
        window.__shared = { name: d.files[0].name, type: d.files[0].type, text: await d.files[0].text() };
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
    await p2.waitForTimeout(300);
    await p2.locator('[data-diag="save"]').tap();
    await p2.waitForTimeout(800);
    const shared = await p2.evaluate(() => window.__shared ?? null);
    check(!!shared && shared.type === 'application/json' && /\.json$/.test(shared.name), `share sheet: ${shared?.name} (${shared?.type})`);
    check(!!shared && JSON.parse(shared.text).format === 'mygarage-diag', 'share sheet: the same JSON');
    check(!downloaded, 'share sheet: no download besides');
    await ctx2.close();

    // The section on a PC, for a look.
    const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await ctx3.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const p3 = await ctx3.newPage();
    await p3.goto(BASE + '#/settings?tab=diag');
    await p3.locator('[data-diag-section]').waitFor({ timeout: 20000 });
    await p3.waitForTimeout(500);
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
