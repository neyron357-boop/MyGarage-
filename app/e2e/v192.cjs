/*
 * v1.92 — the owner's notes of 17/12 (feedback ZIP 1825):
 *  #80 «сделай так, чтобы Зам звук издавал, разные звуки робототехника, чтобы чувствовался побольше живым»: every droid sound — heard, not
 *      loud, short; the corner's face, its screen's face, its bubble, a story put off or done — each makes its own.
 *  #81 «убери эту кнопку, озвучка автоматическим должна быть, и сделай покачественнее озвучку без ИИ… живым»: no «Рассказать»; the screen
 *      opened — a chirp, a greeting and the stories in the device's best voice, sentence by sentence, money as said, the pages turned by
 *      it; its face tapped — quiet, again — it speaks; no AI asked for a voice; «Оформление» — «Звуки Зама», «Зам говорит сам».
 * The phone's voices are played in the page (what is said, in which voice); the sounds — what it means to make (a spy) and drawn offline.
 *
 *   node e2e/v192.cjs [http://localhost:5173/]   — screenshots in test-results/v192/
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v192');
fs.mkdirSync(OUT, { recursive: true });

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

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const size of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      const phone = size.width < 768;
      const tag = phone ? 'phone' : 'pc';
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: phone ? 2 : 1, locale: 'ru-RU', hasTouch: phone, isMobile: phone });
      await ctx.addInitScript(() => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.lang', 'ru');
        localStorage.setItem('mygarage.linesRec', '0');
        window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
        // the phone's voices, played: each sentence «said» in __sayMs, its words told
        window.__said = [];
        window.__words = 0;
        const synth = {
          queue: [],
          speaking: false,
          paused: false,
          timer: 0,
          getVoices: () => [
            { name: 'Milena', lang: 'ru-RU', localService: true, default: true },
            { name: 'Milena (Enhanced)', lang: 'ru-RU', localService: true, default: false },
            { name: 'Samantha', lang: 'en-US', localService: true, default: false },
            { name: 'Zarvox', lang: 'en-US', localService: true, default: false },
          ],
          speak(u) {
            this.queue.push(u);
            if (!this.speaking) this.next();
          },
          next() {
            const u = this.queue.shift();
            if (!u) {
              this.speaking = false;
              return;
            }
            this.speaking = true;
            if (u.text.trim()) window.__said.push({ text: u.text, voice: u.voice?.name ?? '', pitch: u.pitch, rate: u.rate, at: Date.now() });
            this.timer = setTimeout(() => {
              u.onstart?.();
              for (const _ of u.text.split(/\s+/)) {
                window.__words++;
                u.onboundary?.({ name: 'word' });
              }
              this.timer = setTimeout(() => {
                u.onend?.();
                this.next();
              }, window.__sayMs ?? 200);
            }, 0);
          },
          cancel() {
            this.queue = [];
            clearTimeout(this.timer);
            this.speaking = false;
          },
          resume() {},
          pause() {},
        };
        Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
        window.SpeechSynthesisUtterance = function (text) {
          this.text = text;
          this.lang = '';
          this.voice = null;
        };
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${tag} console: ${m.text().slice(0, 200)}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const settle = (ms) => page.waitForTimeout(ms);

      await page.goto(BASE + '#/settings?tab=data');
      await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
      await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 });
      await page.goto(BASE + '#/');
      await page.getByText('Camry').first().waitFor({ timeout: 30000 });
      await settle(600);

      // — #80: every droid sound — heard, never loud, short —
      if (phone) {
        const levels = await page.evaluate(async () => {
          const s = await import(window.__url('features/zam/zamSound.ts'));
          const { ZAM_SOUNDS } = await import(window.__url('features/zam/zamSounds.ts'));
          const out = {};
          for (const k of ZAM_SOUNDS)
            for (const seed of [1, 7]) {
              const x = await s.renderZamSound(k, seed);
              let peak = 0;
              let last = 0;
              for (let i = 0; i < x.length; i++) {
                const v = Math.abs(x[i]);
                peak = Math.max(peak, v);
                if (v > 0.001) last = i;
              }
              const was = out[k] ?? { peakDb: -Infinity, ms: 0 };
              out[k] = { peakDb: Math.max(was.peakDb, 20 * Math.log10(peak || 1e-9)), ms: Math.max(was.ms, (last / 48000) * 1000) };
            }
          return out;
        });
        const bad = Object.entries(levels).filter(([, v]) => !(v.peakDb > -34 && v.peakDb < -8 && v.ms < 1100));
        check(Object.keys(levels).length === 25 && !bad.length, `#80: 25 droid sounds, each −34…−8 dB and < 1,1 s (${bad.map(([k, v]) => `${k} ${v.peakDb.toFixed(1)} dB ${Math.round(v.ms)} ms`).join(', ') || Object.entries(levels).map(([k, v]) => `${k} ${v.peakDb.toFixed(0)}`).join(' ')})`);
      }

      // the day, made up: three things of one's own
      await page.evaluate(async () => {
        const { db } = await import(window.__url('db/db.ts'));
        const now = Date.now();
        const iso = (ms) => new Date(now + ms).toISOString();
        await db.todos.bulkAdd([
          { id: 'v192-a', text: 'Перевести Рустаму 500 AED', kind: 'hand', prio: 'high', seenAt: iso(0), createdAt: iso(-3600_000) },
          { id: 'v192-b', text: 'Позвонить на номер +971501234567 насчёт бампера', kind: 'hand', prio: 'high', seenAt: iso(0), createdAt: iso(-7200_000) },
          { id: 'v192-c', text: 'Забрать фару для Patrol у поставщика', kind: 'hand', prio: 'high', seenAt: iso(0), createdAt: iso(-9000_000) },
        ]);
        await (await import(window.__url('services/zam.ts'))).refreshZam();
        window.__sounds = [];
        (await import(window.__url('features/zam/zamSound.ts'))).setZamSoundSpy((k, played) => window.__sounds.push({ k, played, t: Date.now() }));
      });
      await settle(800);
      const sounds = () => page.evaluate(() => window.__sounds.map((x) => x.k));

      // — #81: no button; opened from its corner — it speaks by itself —
      const corner = page.locator('[data-zam-corner]:visible').first();
      await corner.click();
      await page.locator('[data-zam-story]').first().waitFor({ timeout: 15000 });
      check((await page.locator('[data-zam-tell], .zam-tell').count()) === 0, `${tag} #81: «Рассказать» is gone`);
      await page.waitForFunction(() => window.__said.length >= 3, null, { timeout: 15000 });
      const face = page.locator('[data-zam-face]').first();
      check((await face.getAttribute('aria-pressed')) === 'true' && (await face.getAttribute('aria-label')) === 'Голос Зама', `${tag} #81: it speaks by itself — its face, «${await face.getAttribute('aria-label')}», pressed`);
      check((await sounds())[0] === 'hello', `${tag} #80: opened — its «hello» chirp first (${(await sounds()).slice(0, 4)})`);
      await shot('1-speaking');
      // the rest of it, to the end
      await page.waitForFunction(() => window.__said.some((x) => x.text === 'Это всё главное.'), null, { timeout: 40000 });
      await settle(1200);
      const said = await page.evaluate(() => window.__said);
      const texts = said.map((x) => x.text);
      check(/^(Доброе|Добрый)/.test(texts[0]) && texts[0].length < 40, `${tag} #81: a greeting, its own sentence (${texts[0]})`);
      check(texts.some((x) => /Рустаму 500 дирхамов/.test(x)), `${tag} #81: money as said («500 дирхамов»)`);
      check(!texts.some((x) => /AED|971501234567/.test(x)), `${tag} #81: no «AED», no phone number read out`);
      check(texts.every((x) => x.length <= 180) && texts.length >= 5, `${tag} #81: sentence by sentence (${texts.length})`);
      check(said.every((x) => x.voice === 'Milena (Enhanced)'), `${tag} #81: the best voice of the device (${[...new Set(said.map((x) => x.voice))]})`);
      check(said[0].pitch > 1 && said.some((x) => x.pitch !== said[0].pitch), `${tag} #81: a tone of its own for each sentence (${said.map((x) => x.pitch).join(' ')})`);
      check((await page.evaluate(() => window.__words)) > 10, `${tag} #81: every word told (its mouth moves with them)`);
      check((await sounds()).filter((k) => k === 'talk').length >= 2 && (await sounds()).includes('bye'), `${tag} #80: a chirp before each story, a «bye» at the end (${await sounds()})`);
      check((await face.getAttribute('aria-pressed')) === 'false', `${tag} #81: said to the end — quiet`);
      if (phone) check((await page.evaluate(() => document.querySelector('.zam-page:not([aria-hidden])')?.hasAttribute('data-zam-end'))) === true, `${tag} #81: it turned the pages itself, to the end`);
      await shot('2-end');

      // — its face: tapped — it speaks again; tapped again — quiet —
      if (phone)
        await page.evaluate(() => {
          const el = document.querySelector('[data-zam-pager]');
          el.scrollTo({ left: 0, behavior: 'instant' });
        });
      await settle(500);
      await page.evaluate(() => ((window.__said = []), (window.__sayMs = 600)));
      await face.click();
      await page.waitForFunction(() => window.__said.length >= 1, null, { timeout: 8000 });
      check((await face.getAttribute('aria-pressed')) === 'true', `${tag} #81: its face tapped — it speaks again`);
      check(!/^(Доброе|Добрый)/.test((await page.evaluate(() => window.__said[0].text))), `${tag} #81: …from the story in front, no greeting again`);
      await face.click();
      await settle(700);
      const n1 = await page.evaluate(() => window.__said.length);
      await settle(1500);
      check((await page.evaluate(() => window.__said.length)) === n1 && (await face.getAttribute('aria-pressed')) === 'false', `${tag} #81: tapped again — silent`);
      check((await sounds()).includes('hush'), `${tag} #80: «hush» when told to be quiet`);

      // — the person turns the stories themselves: it says the one in front and waits there, no turning under their finger —
      if (phone) {
        const front = () => page.evaluate(() => String([...document.querySelectorAll('[data-zam-pager] > .zam-page')].findIndex((x) => !x.hasAttribute('aria-hidden'))));
        await page.evaluate(() => {
          window.__sayMs = 300;
          document.querySelector('[data-zam-pager]').scrollTo({ left: 0, behavior: 'instant' });
        });
        await settle(400);
        await face.click();
        await page.waitForFunction(() => window.__said.length > 0, null, { timeout: 8000 });
        const before = await page.evaluate(() => window.__said.length);
        await page.evaluate(() => {
          const el = document.querySelector('[data-zam-pager]');
          el.scrollTo({ left: el.clientWidth, behavior: 'instant' });
        });
        await settle(4000);
        const after = await page.evaluate((n) => window.__said.slice(n).map((x) => x.text), before);
        const head = await page.evaluate(() => document.querySelectorAll('[data-zam-pager] > .zam-page')[1]?.textContent ?? '');
        check((await front()) === '1' && after.length > 0 && !after.includes('Это всё главное.'), `${tag} #81: turned by the person — it said that story and stayed on it (page ${await front()}, ${after.length} said)`);
        const first = (after[0] ?? '').split(' ').slice(0, 2).join(' ').replace(/[.,!?…]+$/, '');
        check(!!first && head.includes(first), `${tag} #81: …the story swiped to («${after[0]}»)`);
        await face.click();
        await settle(500);
        check((await face.getAttribute('aria-pressed')) === 'false', `${tag} #81: its face — quiet again`);
      }

      // — the face's own expressions sound by themselves (its screen; a touch lets it chatter) —
      await page.evaluate(() => (window.__sounds = []));
      await page.mouse.move(5, 5);
      await page.locator('.zam-hello').first().click();
      await page.waitForFunction(() => window.__sounds.length >= 1, null, { timeout: 25000 }).catch(() => undefined);
      const chat = await sounds();
      check(chat.length >= 1, `${tag} #80: its expressions chatter by themselves (${chat})`);

      // — a story put off — its own sound —
      await page.evaluate(() => (window.__sounds = []));
      const later = page.locator('[data-zam-later]:visible').first();
      if (await later.count()) {
        await later.click();
        await settle(600);
        check((await sounds()).includes('later'), `${tag} #80: «Потом» — its «later» sound (${await sounds()})`);
        const toast = page.locator('.undo-toast').first();
        if (await toast.count()) await toast.getByRole('button', { name: 'Отменить' }).click().catch(() => undefined);
        await settle(600);
      }

      // — its screen closed, something gets late: the phone's corner face startles aloud; a PC's face in the side rail stays silent
      //   (v1.92.1, the owner: «в версии ПК звуки мимики отключи в фоне, если я не открыл Зам») —
      // (v1.108: «Ещё» is a screen of its own, with «‹» — the corner is in the heads of the tabs)
      await page.evaluate(() => (location.hash = '#/money'));
      await settle(1500);
      await page.evaluate(async () => {
        window.__sounds = [];
        await (await import(window.__url('services/reminders.ts'))).addReminder({ text: 'Позвонить Рустаму про фару', at: new Date(Date.now() - 60000).toISOString() });
        await (await import(window.__url('services/zam.ts'))).refreshZam();
      });
      await settle(6000);
      const away = await sounds();
      if (phone) check(away.includes('startle'), `${tag} #80: its screen closed — the corner's face startles aloud (${away})`);
      else check(away.length === 0, `${tag} v1.92.1: its screen closed — the face in the rail is silent (${away})`);

      // — the switches in «Оформление»: sounds off — nothing; its voice off — opened, it does not speak —
      await page.evaluate((to) => (location.hash = to), phone ? '#/settings' : '#/settings?tab=device');
      await settle(1200);
      if (phone && (await page.locator('.screen[data-role="top"] [data-more-look]').count())) {
        // (v1.108: «Оформление» — folded)
        await page.locator('.screen[data-role="top"] [data-more-look]').click();
        await settle(500);
      }
      const sw = page.locator('[data-zam-sound]');
      const vw = page.locator('[data-zam-voice]');
      check((await sw.count()) > 0 && (await vw.count()) > 0, `${tag}: «Звуки Зама» and «Зам говорит сам» in «Оформление»`);
      if (phone) await shot('3-switches');
      await sw.first().evaluate((el) => el.click());
      await vw.first().evaluate((el) => el.click());
      await settle(300);
      const off = await page.evaluate(async () => {
        const a = await import(window.__url('ui/zamAlive.ts'));
        return { sound: a.zamSoundOn(), voice: a.zamVoiceOn(), kept: [localStorage.getItem('mygarage.zamSound'), localStorage.getItem('mygarage.zamVoice')] };
      });
      check(!off.sound && !off.voice && off.kept.join() === '0,0', `${tag}: both off — kept on this device (${JSON.stringify(off)})`);
      await page.evaluate(() => ((window.__sounds = []), (window.__said = [])));
      await page.evaluate(() => (location.hash = '#/'));
      await settle(1200);
      await page.locator('[data-zam-corner]:visible').first().click();
      await page.locator('[data-zam-story]').first().waitFor({ timeout: 15000 });
      await settle(3500);
      check((await page.evaluate(() => window.__said.length)) === 0 && (await sounds()).length === 0, `${tag}: off — no voice, no sound (${await sounds()})`);
      await page.evaluate(async () => {
        const a = await import(window.__url('ui/zamAlive.ts'));
        a.setZamSoundOn(true);
        a.setZamVoiceOn(true);
      });
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e?.stack ?? e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
