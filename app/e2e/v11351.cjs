const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.135.1 — two words of the owner of 30/12. «В расходах в заметках пишу текст — не вижу, что пишу: нижний блок перекрывает»: the field
 * typed into stands over the sheet's own buttons, which stick to the sheet's foot, whatever the keyboard leaves of the sheet.
 * «После того как принял через камеру автомобиль, наверху слева красный значок горит»: which camera streams of the app live on after the
 * photo, and that none outlives its time (`CAMERA=1`).
 * Chromium has no keyboard: the page's visual viewport is played here (as in v1611.cjs). Everything is made up.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v11351.cjs   SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v11351');
fs.mkdirSync(OUT, { recursive: true });
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';
/** What an iPhone 390×844 leaves over its keyboard: with the bar of suggestions, and a little more without it. */
const KB = 400;
/** 'fields' — the fields alone, 'live' — the camera and the microphone alone; none — both. */
const PART = process.env.PART || '';

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.grantPermissions(['camera', 'microphone'], { origin: new URL(BASE).origin });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
      const vv = window.visualViewport;
      const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height').get;
      const kb = (window.__kb = { h: null, auto: 0 });
      Object.defineProperty(vv, 'height', { configurable: true, get: () => kb.h ?? real.call(vv) });
      kb.set = (h) => {
        kb.h = h;
        vv.dispatchEvent(new Event('resize'));
      };
      const typing = (t) => t instanceof HTMLElement && t.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea');
      // The keyboard comes 250 ms after a field takes the focus, and goes when none has it.
      document.addEventListener('focusin', (e) => kb.auto && typing(e.target) && kb.h === null && setTimeout(() => typing(document.activeElement) && kb.set(kb.auto), 250), true);
      document.addEventListener('focusout', () => kb.auto && setTimeout(() => !typing(document.activeElement) && kb.h !== null && kb.set(null), 60), true);
      // Every camera the app takes, and its long timers a hundred times shorter when asked (three minutes — 1.8 s).
      window.__cams = [];
      const md = navigator.mediaDevices;
      const gum = md?.getUserMedia.bind(md);
      if (gum)
        md.getUserMedia = async (c) => {
          const st = await gum(c);
          window.__cams.push(st);
          // A phone slow to give it (its question, another lens).
          if (window.__slow) await new Promise((ok) => setTimeout(ok, window.__slow));
          return st;
        };
      const later = window.setTimeout.bind(window);
      window.setTimeout = (f, ms, ...a) => later(f, window.__fast && ms >= 20_000 ? ms / 100 : ms, ...a);
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (name) => page.screenshot({ path: `${OUT}/phone-${SCHEME}-${L}-${name}.png` });
  const sheet = () => page.locator('.mantine-Modal-content').last();
  /** Where the field typed into stands between the sheet's header and its buttons; what a finger at its middle would touch. */
  const seen = () =>
    page.evaluate(() => {
      const f = document.activeElement;
      const s = f?.closest('.mantine-Modal-content');
      if (!s) return { none: f?.tagName };
      const r = f.getBoundingClientRect();
      const top = s.querySelector('.mantine-Modal-header')?.getBoundingClientRect().bottom ?? 0;
      const feet = [...s.querySelectorAll('.sheet-footer')].map((x) => x.getBoundingClientRect()).filter((x) => x.height);
      const foot = Math.min(s.getBoundingClientRect().bottom, ...feet.map((x) => x.top));
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { top: Math.round(r.top - top), under: Math.round(foot - r.bottom), hit: !!at && (at === f || f.contains(at) || at.contains(f)) && !at.closest('.sheet-footer'), kb: document.documentElement.classList.contains('kb') };
    });
  const inSight = async (what) => {
    const s = await seen();
    check(s.kb && s.top >= 0 && s.under >= 0 && s.hit, what, s);
  };
  try {
    await page.goto(BASE + '#/', { timeout: 40000 });
    await wait(1500);
    await page.evaluate(async () => {
      await (await import('/src/services/seed.ts')).ensureSeed();
      const { checkIn } = await import('/src/services/orders.ts');
      await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '10203' }, make: 'Mitsubishi', model: 'ASX', name: 'Test Customer', phone: '050 111 2233', docLanguage: 'en', complaint: '', arrivedNow: true });
    });

    if (process.env.CAMERA) {
      const cams = () => page.evaluate(() => ({ kept: window.__cams.length, live: window.__cams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length }));
      await page.evaluate(() => (window.__fast = true));
      await wait(500);
      // v1.135.2, the owner: «Машина — гаснет сразу, чеки — 3 минуты».
      const board = async () => {
        await page.goto(BASE + '#/');
        await wait(1300);
      };
      const car = async () => {
        await page.locator('.tab-plus').first().tap();
        await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 20000 });
      };
      await car();
      check((await cams()).live > 0, 'the car’s camera is on while it is open');
      await page.locator('.cam-shutter').tap();
      await page.locator('.cam').waitFor({ state: 'detached' });
      await wait(150);
      check((await cams()).live === 0, 'the car’s photo taken — the camera is off at once', await cams());
      await board();
      await car();
      await page.locator('.cam .cam-top button').first().tap();
      await page.locator('.cam').waitFor({ state: 'detached' });
      await wait(150);
      check((await cams()).live === 0, 'the car’s camera closed by × — off at once', await cams());
      await wait(700);
      const p = await page.locator('.tab-plus').first().boundingBox();
      const [x, y] = [p.x + p.width / 2, p.y + p.height / 2];
      const paper = async () => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y - 30, { steps: 3 });
        await page.locator('.quick-menu').waitFor();
        const o = await page.locator('[data-quick="out"]').boundingBox();
        await page.mouse.move(o.x + o.width / 2, o.y + o.height / 2, { steps: 5 });
        await page.mouse.up();
        await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 8000 });
        await page.locator('.cam .cam-top button').first().tap();
        await page.locator('.cam').waitFor({ state: 'detached' });
        await wait(150);
      };
      await paper();
      check((await cams()).live === 1, 'the receipt’s camera is kept for the next receipt', await cams());
      await wait(2600);
      check((await cams()).live === 0, 'and goes off after its three minutes', await cams());
      await page.evaluate(() => (window.__fast = false));
    }

    if (PART !== 'live') {
    // «Расход»: every field of the sheet, the note first.
    await page.goto(BASE + '#/money?tab=ledger');
    await wait(1500);
    await page.evaluate((h) => (window.__kb.auto = h), KB);
    await page.locator('.screen[data-role="top"]').getByRole('button', { name: L === 'ru' ? 'Расход' : 'Expense', exact: true }).first().tap();
    await sheet().waitFor();
    await wait(1600);
    await inSight('the sum, as the sheet opens');
    await page.locator('.mantine-Modal-content input[inputmode="decimal"]').first().fill('280');
    // The car's block is what stood in the way on the owner's picture.
    await page.evaluate(() => document.activeElement?.blur());
    await wait(600);
    const note = () => sheet().getByLabel(L === 'ru' ? 'За что' : 'What for', { exact: true });
    await note().evaluate((e) => e.scrollIntoView({ block: 'end' }));
    await wait(300);
    await note().evaluate((e) => e.focus());
    await wait(1500);
    await shot('note');
    await inSight('the note over «Записать расход»');
    await page.keyboard.type('brake pads for the front, second shop');
    await wait(300);
    await inSight('the note while it is typed');
    await page.evaluate((h) => window.__kb.set(h - 45), KB);
    await wait(700);
    await inSight('the keyboard grew by its bar — still in sight');
    await page.evaluate((h) => window.__kb.set(h), KB);
    await wait(700);
    await sheet().getByText(L === 'ru' ? 'Продавец и VAT' : 'Seller and VAT').first().tap();
    await wait(900);
    const fields = sheet().locator('input:visible:not([type=checkbox]):not([type=file])');
    const n = await fields.count();
    for (let i = 0; i < n; i++) {
      const f = fields.nth(i);
      if (await f.evaluate((e) => e.readOnly || e.disabled)) continue;
      await f.evaluate((e) => e.focus({ preventScroll: true }));
      await wait(1100);
      await inSight(`from field to field, ${i + 1} of ${n}`);
    }
    await shot('fields');
    // The sheet has words typed in it (it asks before it closes): the page anew.
    await page.reload();
    await wait(1500);
    await page.evaluate((h) => (window.__kb.auto = h), KB);

    // A long text put right in its middle: the caret's line over the buttons (a sheet of the app's own look, made of its real classes).
    await page.evaluate(() => {
      const m = document.createElement('div');
      m.id = 'probe';
      m.className = 'mg-sheet';
      m.innerHTML =
        '<div class="mantine-Modal-content" style="position:fixed;left:8px;right:8px;top:0;height:388px;overflow-y:auto;background:#fff;z-index:900"><div class="mantine-Modal-header" style="position:sticky;top:0;height:66px;background:#fff"></div><div class="mantine-Modal-body"><textarea style="width:100%;height:330px;font-size:17px;line-height:25px;padding:10px;border:1px solid"></textarea><div class="sheet-footer" style="height:80px"></div></div></div>';
      document.body.append(m);
      m.querySelector('textarea').value = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n');
    });
    const caretAt = async (n) => {
      await page.evaluate((k) => {
        const a = document.querySelector('#probe textarea');
        a.focus({ preventScroll: true });
        const at = a.value.indexOf(`line ${k}`) + 3;
        a.setSelectionRange(at, at);
      }, n);
      await wait(1100);
      return page.evaluate((k) => {
        const a = document.querySelector('#probe textarea');
        const top = a.getBoundingClientRect().top + 11 + (k - 1) * 25 - a.scrollTop;
        const s = document.querySelector('#probe .mantine-Modal-content');
        return { top: Math.round(top - s.querySelector('.mantine-Modal-header').getBoundingClientRect().bottom), under: Math.round(s.querySelector('.sheet-footer').getBoundingClientRect().top - top - 25) };
      }, n);
    };
    for (const n of [11, 2, 9]) {
      const c = await caretAt(n);
      check(c.top >= 0 && c.under >= 0, `a long text, the caret put into line ${n} — seen`, c);
    }
    await page.evaluate(() => (document.activeElement.blur(), document.getElementById('probe').remove()));
    await wait(500);

    // «Настройки»: «Сохранить» comes with the first letter — over the bar, not under it.
    await page.goto(BASE + '#/settings?tab=company');
    await wait(1500);
    const low = page.locator('.screen[data-role="top"] .screen-scroll input:visible:not([type=checkbox]):not([type=file]):not([type=radio])').nth(4);
    await low.evaluate((e) => {
      const l = e.closest('.screen-scroll');
      l.scrollTop += e.getBoundingClientRect().bottom - 392;
      e.focus({ preventScroll: true });
    });
    await wait(1200);
    await page.keyboard.type('7');
    await wait(1200);
    const bar = await page.evaluate(() => {
      const f = document.activeElement.getBoundingClientRect();
      const b = document.querySelector('.screen[data-role="top"] > .screen-bottom').getBoundingClientRect();
      const n = document.querySelector('.screen[data-role="top"] > .screen-nav').getBoundingClientRect();
      return { bar: Math.round(b.height), under: Math.round(b.top - f.bottom), top: Math.round(f.top - n.bottom) };
    });
    check(bar.bar > 30 && bar.under >= 0 && bar.top >= 0, 'a bar that comes while typing does not cover the field', bar);
    await shot('settings');

    }
    if (PART !== 'fields') {
    // «История»: a microphone, a circle's camera closed before the phone gave them — let go when they come.
    await page.evaluate(() => (window.__kb.auto = 0, window.__kb.set(null), window.__cams.length = 0));
    const job = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.orders.toArray())[0].id);
    const live = () => page.evaluate(() => ({ asked: window.__cams.length, live: window.__cams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length }));
    const history = async () => {
      await page.goto(BASE + `#/orders/${job}?tab=notes`);
      await page.locator('.notes-composer [aria-label], .notes-round').first().waitFor();
      await wait(700);
    };
    const back = async () => {
      await page.evaluate(() => history.back());
      await wait(3200);
    };
    await page.goto(BASE + '#/');
    await wait(800);
    await history();
    await page.evaluate(() => (window.__slow = 1500));
    const say = page.getByLabel(L === 'ru' ? 'Голосовое' : 'Voice', { exact: false }).last();
    await say.tap();
    await wait(300);
    await back();
    let c = await live();
    check(c.asked === 1 && c.live === 0, 'a microphone given after its screen has gone is let go', c);
    await history();
    await say.tap();
    await wait(250);
    await say.tap();
    await wait(4000);
    await back();
    c = await live();
    check(c.asked >= 2 && c.live === 0, 'the microphone button tapped twice — nothing stays on', c);
    await history();
    const circle = page.locator('[data-note-circle]').last();
    await circle.tap();
    await wait(300);
    await page.keyboard.press('Escape');
    await wait(2600);
    c = await live();
    check(c.live === 0, 'a circle closed before its camera came — the camera is let go', c);
    await circle.tap();
    await wait(300);
    await page.keyboard.press('Escape');
    await wait(400);
    await circle.tap();
    await wait(4500);
    await shot('circle');
    await page.getByLabel(L === 'ru' ? 'Другая камера' : 'Other camera').last().tap();
    await wait(300);
    await page.keyboard.press('Escape');
    await wait(3000);
    c = await live();
    check(c.asked >= 6 && c.live === 0, 'a circle opened anew, its other camera asked for, closed — nothing stays on', c);
    }
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
    await shot('fail').catch(() => undefined);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('all ok');
})();
