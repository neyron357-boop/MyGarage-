const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.144 — «Варианты» in the pencil: a place that feels wrong — an element, an area drawn round, the whole screen — picked with no words; «10 вариантов» keeps it with its picture and stays
 * for the next one; «Отправить · N» — one ZIP with only these places, whose TASKS.md asks the agent for ten options and no code.
 * And the note of before is as it was: the field with the keyboard's focus, «Сохранить», the mode left.
 *   node e2e/v1144.cjs [base]        ONLY=390|320|desk — one of them
 * Shots — test-results/v1144/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1144');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { variants: 'Варианты', note: 'Замечание', ask: '10 вариантов', send: /^Отправить · 3$/, area: 'Область', share: 'Поделиться', whole: 'Весь экран', dull: 'Скучно', wider: 'Шире', save: 'Сохранить', close: 'Закрыть', wordless: '— (не объясняет)' },
  en: { variants: 'Options', note: 'Note', ask: '10 options', send: /^Send · 3$/, area: 'Area', share: 'Share', whole: 'Whole screen', dull: 'Dull', wider: 'Wider', save: 'Save', close: 'Close', wordless: '— (not explained)' },
};
const failed = [];

async function launch() {
  // The project's own Chromium, the cloud session's, the PC's Chrome or Edge.
  for (const how of [{}, { executablePath: '/opt/pw-browsers/chromium' }, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
    navigator.canShare = () => true;
    navigator.share = async (d) => void (window.__zip = d.files[0]);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const at = (x, y) => (S.desk ? page.mouse.click(x, y) : page.touchscreen.tap(x, y));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const btn = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' });
  const layer = page.locator('.fb-layer');
  const bar = page.locator('.fb-bar');
  const sheet = page.locator('.fb-sheet[data-open]');
  const notes = () => page.evaluate(async () => (await import('/src/devtools/feedback/store.ts')).fbDb().notes.orderBy('n').toArray());
  try {
    await page.goto(BASE + '#/money');
    await page.locator('.fb-fab').waitFor({ timeout: 40000 });
    await wait(2500);
    const target = page.locator('[data-tab="book"]:visible').first();
    const mid = async () => {
      const b = await target.boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };

    // The owner's taps are counted between his visits here: three on the first tab, the words of nothing kept.
    for (let i = 0; i < 3; i++) await press(target), await wait(250);
    await press(page.locator('.fb-fab'));
    await bar.waitFor();
    await wait(450);

    // A note, as before: its field has the focus in the tap.
    await at(...(await mid()));
    await sheet.waitFor();
    check(await sheet.locator('textarea').evaluate((x) => x === document.activeElement), 'a note: its field is focused in the tap');
    await press(btn(sheet, w.close));
    await wait(450);

    // «Варианты»: the choice is kept, no keyboard, nothing to write, the button ready at once.
    await press(bar.getByRole('radio', { name: w.variants }));
    await shot('1-bar');
    const box = await bar.boundingBox();
    check(box.x >= 0 && box.x + box.width <= S.w, 'the bar is inside the screen', box);
    const hash = await page.evaluate(() => location.hash);
    await at(...(await mid()));
    await sheet.waitFor();
    await wait(450);
    check(!(await sheet.locator('textarea').isVisible()), 'options: no field for words');
    check(await page.evaluate(() => !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')), 'options: no keyboard');
    check(await btn(sheet, w.ask).isEnabled(), 'options: the button is ready with nothing said');
    await press(btn(sheet, w.dull));
    await wait(200);
    await shot('2-sheet');
    const out = await sheet.evaluate((x) => [...x.querySelectorAll('button')].filter((b) => b.offsetParent).some((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight; }));
    check(!out, 'every button of the sheet is on the screen');
    await press(btn(sheet, w.ask));
    await page.locator('.fb-toast').waitFor({ timeout: 25000 });
    await wait(450);
    check((await bar.isVisible()) && (await sheet.count()) === 0, 'kept: the mode stays for the next place');
    check((await page.evaluate(() => location.hash)) === hash, 'nothing of the app was pressed');

    // An area: the drag draws a box over the app — nothing scrolls, nothing is pressed; what is in it is told thing by thing.
    await press(btn(bar, w.area));
    await page.locator('.fb-draw').waitFor();
    const y0 = await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll')?.scrollTop ?? scrollY);
    const [ax, ay, bx, by] = S.desk ? [105, 340, 1260, 760] : [8, 185, S.w - 8, S.h * 0.86];
    await page.mouse.move(ax, ay);
    await page.mouse.down();
    await page.mouse.move((ax + bx) / 2, (ay + by) / 2, { steps: 4 });
    await page.mouse.move(bx, by, { steps: 4 });
    await shot('2a-drawing');
    await page.mouse.up();
    await sheet.waitFor();
    await wait(450);
    await shot('2b-area');
    check((await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll')?.scrollTop ?? scrollY)) === y0, 'an area: nothing scrolled under the drag');
    await press(btn(sheet, w.ask));
    await bar.waitFor({ timeout: 25000 });
    await wait(400);

    // The whole screen too.
    await press(btn(bar, w.whole));
    await sheet.waitFor();
    await wait(400);
    await press(btn(sheet, w.ask));
    await bar.getByRole('button', { name: w.send }).waitFor({ timeout: 25000 });
    await wait(300);
    await shot('3-kept');
    const kept = await notes();
    check(kept.length === 3 && kept.every((n) => n.ask === 'variants' && n.shotId && !n.comment), 'three places, each with its picture and no words', kept.map((n) => [n.ask, !!n.shotId, n.comment]));
    check(kept[0].element?.selector && kept[0].marks.length === 1 && kept[0].feel?.join() === 'dull' && kept[2].kind === 'screen' && !kept[2].feel, 'the element with its frame and what it feels like; the screen with neither');

    const a = kept[1].area;
    check(kept[1].kind === 'area' && Math.abs(a.rect.width - (bx - ax)) < 3 && Math.abs(a.rect.y - ay) < 3 && a.inside.length >= 3 && kept[1].marks.length === 1 && kept[1].element, 'the area: its box, its frame on the picture, what is in it', a && { rect: a.rect, inside: a.inside.map((x) => x.description) });

    // «Отправить · 3»: the ZIP is made at once, one tap shares it.
    await press(bar.getByRole('button', { name: w.send }));
    const panel = page.locator('.fb-full');
    await btn(panel, w.share).waitFor({ timeout: 25000 });
    await wait(450);
    await shot('4-send');
    await press(btn(panel, w.share));
    await page.waitForFunction(() => window.__zip);
    const zip = await page.evaluate(async () => {
      const { unzip } = await import('/src/domain/zip.ts');
      const files = await unzip(new Uint8Array(await window.__zip.arrayBuffer()));
      const text = (n) => new TextDecoder().decode(files.get(n));
      return { names: [...files.keys()], md: text('TASKS.md'), json: JSON.parse(text('annotations.json')) };
    });
    fs.writeFileSync(path.join(OUT, `${S.name}-TASKS.md`), zip.md);
    check(zip.names.filter((n) => n.startsWith('screenshots/')).length === 3 && zip.json.tasks.length === 3, 'the ZIP: all the places with their pictures', zip.names);
    check(zip.md.includes('.claude/skills/variants/SKILL.md') && zip.md.includes(w.dull) && zip.md.includes(w.wordless), 'TASKS.md asks for ten options, says what was tapped and what was not');

    const taps = zip.json.tasks[0].taps;
    check(taps?.items[0]?.n === 3 && taps.screen.n === 3, 'the picked control was tapped three times — and picking it is no tap', taps);
    const rows = await page.evaluate(async () => (await import('/src/devtools/feedback/store.ts')).fbDb().uses.toArray());
    check(rows.length === 1 && rows[0].page === 'money' && /^(k:[\w.]+|c:[\w.[\]-]+)$/.test(rows[0].sig), 'a count holds a key or classes, no words', rows);

    // A note opened: what it feels like can be put right.
    await press(panel.locator('.fb-item-body').last());
    await wait(500);
    await press(btn(page, w.dull).last());
    await wait(400);
    await shot('5-note');
    check(((await notes())[0].feel ?? []).length === 0, 'the chip is taken off in the note');

    // Sent — not offered again; the choice of the mode is remembered.
    await page.reload();
    await page.locator('.fb-fab').waitFor();
    await wait(1200);
    await press(page.locator('.fb-fab'));
    await bar.waitFor();
    await wait(600);
    check(await bar.getByRole('radio', { name: w.variants }).getAttribute('aria-checked') === 'true', '«Варианты» remembered');
    check((await bar.getByRole('button', { name: /^(Отправить|Send)/ }).count()) === 0, 'what went out is not offered again');

    // And a note once more: words, «Сохранить», the mode left.
    await press(bar.getByRole('radio', { name: w.note }));
    await at(...(await mid()));
    await sheet.waitFor();
    await sheet.locator('textarea').fill('Test words');
    await wait(400);
    await press(btn(sheet, w.save));
    await layer.waitFor({ state: 'detached' });
    const last = (await notes()).at(-1);
    check(last.comment === 'Test words' && !last.ask, 'a note is kept as before');
  } catch (e) {
    failed.push(`[${S.name}] ${e.message}`);
    say.push(`✗ [${S.name}] ${e.message}`);
    await shot('error').catch(() => undefined);
  }
  check(!errors.length, 'no errors in the console', errors);
  await ctx.close();
  console.log(say.join('\n'));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  await Promise.all(SCREENS.map((S) => screen(browser, S)));
  await browser.close();
  console.log(failed.length ? `\nFAILED: ${failed.length}` : '\nall passed');
  process.exit(failed.length ? 1 : 0);
})();
