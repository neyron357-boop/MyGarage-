const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.143.1: the owner's video never stands at «Собираю видео · 100 %». As an iPhone before iOS 26 (no AAC of its own), the sound's encoder
 * goes silent: once — the video comes all the same; every time — «Не собралось · Повторить», and a tap makes it; closed meanwhile — over at
 * once. Nothing of it is left running. And the encoder itself, on a made-up voice it never comes back from.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5182/ node e2e/v11431.cjs
 *   PART=once|never|closed|real (all when none; may run together)  OUT=<folder>   (H.264 — only a branded Chrome or Edge)
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v11431');
fs.mkdirSync(OUT, { recursive: true });
const PART = process.env.PART;

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome' });
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ru-RU' });
  await ctx.addInitScript(() => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.lang', 'ru');
    delete window.AudioEncoder;
    // The sound encoder's workers: so many of the next ones go silent after forty frames; which are ended is kept.
    window.__stuck = 0;
    window.__enc = [];
    const Real = window.Worker;
    window.Worker = class extends Real {
      postMessage(m, ...rest) {
        const type = m?.command?.type;
        if (type === 'init') window.__enc.push((this.me = { stuck: window.__stuck-- > 0, frames: 0, ended: false }));
        if (type === 'encode' && ++this.me.frames > 40 && this.me.stuck) return;
        super.postMessage(m, ...rest);
      }
      terminate() {
        if (this.me) this.me.ended = true;
        super.terminate();
      }
    };
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const until = async (fn, tries = 60) => {
    for (let k = 0; k < tries; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  const enc = () => page.evaluate(() => window.__enc);
  const stick = (n) => page.evaluate((k) => ((window.__stuck = k), (window.__enc = [])), n);
  const sheet = (is) => page.locator(`[data-video-sheet="${is}"]`);
  const made = async () => {
    await sheet('ready').locator('video').waitFor({ timeout: 100000 });
    return sheet('ready').locator('video').evaluate(async (v) => {
      const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await fetch(v.src)).arrayBuffer());
      let top = 0;
      for (const x of a.getChannelData(0)) top = Math.max(top, Math.abs(x));
      return { dur: v.duration, sound: a.duration, top };
    });
  };
  const whole = (v) => v.dur > 5 && Math.abs(v.sound - v.dur) < 0.5 && v.top > 0.02;
  const allEnded = async () => (await enc()).every((w) => w.ended);
  const openVideo = async () => {
    const day = page.locator('[data-day-report]');
    if (!(await day.count())) {
      await page.locator('[data-day-report-open]').filter({ visible: true }).first().tap();
      await day.waitFor({ timeout: 8000 });
      await wait(1200);
    }
    // (v1.146: under «⋯»)
    await day.locator('[data-day-more]:not([disabled])').tap();
    await wait(300);
    await page.locator('[data-owner-video]').filter({ visible: true }).tap();
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    if (PART !== 'real') {
      await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const { ensureSeed } = await import('/src/services/seed.ts');
        const { addExpense } = await import('/src/services/money.ts');
        const { dubaiDate } = await import('/src/domain/dates.ts');
        await ensureSeed();
        await db.settings.update('main', { cashStartFils: 115000 });
        const c = (await db.expenseCategories.toArray()).find((x) => !['parts', 'salaries', 'debts'].includes(x.code));
        await addExpense({ date: dubaiDate(), categoryId: c.id, amountFils: 7150, vatFils: 0, method: 'cash', vendor: 'Test Fuel' });
        location.hash = '#/money?tab=ledger';
      });
      await wait(1800);
    }

    if (!PART || PART === 'once') {
      await stick(1);
      await openVideo();
      const v = await made();
      const w = await enc();
      check(whole(v), 'the encoder went silent once — the video with its sound all the same', v);
      check(w.length === 2 && w[0].stuck && !w[1].stuck && (await until(allEnded)), 'the silent one ended, the second made it', w);
      await page.keyboard.press('Escape');
      await sheet('ready').waitFor({ state: 'detached' });
    }

    if (!PART || PART === 'closed') {
      await stick(99);
      if (!PART) await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const { addExpense } = await import('/src/services/money.ts');
        const e = (await db.expenses.toArray())[0];
        await addExpense({ date: e.date, categoryId: e.categoryId, amountFils: 1250, vatFils: 0, method: 'cash', vendor: 'Test Fuel' });
      });
      await wait(3500);
      await openVideo();
      await until(async () => (await enc())[0]?.frames > 40, 150);
      await page.keyboard.press('Escape');
      check(await until(allEnded, 5), 'closed while the sound is silent — its encoder ended at once', await enc());
      await wait(9000);
      check((await enc()).length === 1, 'and not tried again', await enc());
    }

    if (!PART || PART === 'never') {
      await stick(99);
      await wait(700);
      await openVideo();
      check(await until(async () => (await sheet('failed').count()) === 1, 300), 'silent every time — it ends');
      const again = page.locator('[data-video-again="failed"]');
      check((await again.innerText()).trim() === 'Не собралось · Повторить', 'and says so', await again.innerText());
      const w = await enc();
      check(w.length === 3 && w.every((x) => x.ended), 'three ways tried, none left running', w);
      await page.screenshot({ path: `${OUT}/failed.png` });
      await stick(0);
      await again.tap();
      const v = await made();
      check(whole(v), 'a tap — and the video is made', v);
      await page.screenshot({ path: `${OUT}/again.png` });
    }

    if (!PART || PART === 'real') {
      await stick(0);
      const r = await page.evaluate(async () => {
        const { encodeSound } = await import('/src/video/aac.ts');
        const RATE = 48000;
        // A voice of three seconds, made up: tones through three resonances, now and then a hiss, silences between.
        let seed = 35;
        const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
        const d = new Float32Array(3 * RATE);
        let [f0, ph, amp, to, hiss, form] = [100 + rnd() * 150, 0, 0, 0, false, []];
        const st = [[0, 0], [0, 0], [0, 0]];
        for (let i = 0; i < d.length; i++) {
          if (i % 4800 === 0) {
            f0 = 90 + rnd() * 200;
            form = [250 + rnd() * 700, 800 + rnd() * 1700, 2200 + rnd() * 1500];
            to = rnd() < 0.25 ? 0 : rnd();
            hiss = rnd() < 0.3;
          }
          amp += (to - amp) * 0.002;
          ph = (ph + f0 / RATE) % 1;
          const src = hiss ? rnd() - 0.5 : ph < 0.05 ? 1 : -0.05;
          let o = 0;
          form.forEach((f, k) => {
            const y = src * 0.015 + 1.97 * Math.cos((2 * Math.PI * f) / RATE) * st[k][0] - 0.985 ** 2 * st[k][1];
            st[k] = [y, st[k][0]];
            o += y;
          });
          d[i] = i % 2 ? d[i - 1] : o * amp * 0.3;
        }
        const top = d.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
        const b = new AudioBuffer({ length: d.length, numberOfChannels: 1, sampleRate: RATE });
        b.copyToChannel(d, 0);
        const bare = await encodeSound(b, undefined, [{ gain: 1, noise: 0, bitrate: 128000 }]).then(() => 'made', (e) => e.name);
        const ended = window.__enc.every((w) => w.ended);
        window.__enc = [];
        const at = Date.now();
        const packets = await encodeSound(b);
        return { top, bare, ended, ways: window.__enc.length, ms: Date.now() - at, sec: packets.reduce((s, p) => s + p.packet.duration, 0) };
      });
      console.log('  ', JSON.stringify(r));
      check(r.bare === 'Stalled' && r.ended, 'the encoder never comes back from this voice as it is — given up, its worker ended', r);
      check(r.ways === 1 && Math.abs(r.sec - 3) < 0.1, 'as the app gives it — made the first time', r);
    }
  } catch (e) {
    errors.push(String(e?.stack ?? e));
    await page.screenshot({ path: `${OUT}/fail-${PART || 'all'}.png` }).catch(() => undefined);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAILED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
