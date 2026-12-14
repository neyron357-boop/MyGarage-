/*
 * v1.78 — the owner's notes of 14/12 (feedback ZIP 1736):
 *  #54 «прямо в ватсапе люди часто кидают фото мулкии и вин… сразу из такого состояния создать заказ со всеми данными… кнопку, которая
 *      ИИ сразу анализирует и создаёт»: a chat's photo of a registration card — «Создать заказ» in its viewer — the job made and opened.
 *  #55 «на таких записях добавить автотранскрибцию с помощью ИИ… если в записи нет ни одного слова или непонятно — запись можно сразу
 *      удалить»: the lines recording on a job — its gist and «Весь текст»; one with no words — taken off, «Отменить» brings it back.
 *  #56 «кнопку озвучки всех задач по порядку… проверь, задачи дублируются»: «Прочитать вслух» on «Дела» — the sections and the things in
 *      order, the one being said marked, «Не срочно» opened when reached, «Стоп»; the price asks made of the app's requests — taken off.
 * WhatsApp, the garage's AI and the phone's voices are played in the page: no server, nobody's chats, every name and number made up.
 *
 *   node e2e/v178.cjs [http://localhost:5173/]   — screenshots in test-results/v178/
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v178');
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

const CUST = '971500000066@c.us';
// made up — its check digit right, a Mitsubishi's maker code
const VIN = 'JA4AR3AU7MU012345';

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
        // The phone's voices, played: what is said, in which language and voice; each part «said» in __sayMs.
        window.__said = [];
        window.__cancelled = 0;
        const synth = {
          queue: [],
          speaking: false,
          paused: false,
          timer: 0,
          getVoices: () => [
            { name: 'Milena (Enhanced)', lang: 'ru-RU', localService: true, default: false },
            { name: 'Milena', lang: 'ru-RU', localService: true, default: false },
            { name: 'Samantha', lang: 'en-US', localService: true, default: true },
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
            window.__said.push({ text: u.text, lang: u.lang, voice: u.voice?.name ?? '' });
            this.timer = setTimeout(() => {
              u.onstart?.();
              this.timer = setTimeout(() => {
                u.onend?.();
                this.next();
              }, window.__sayMs ?? 250);
            }, 0);
          },
          cancel() {
            this.queue = [];
            clearTimeout(this.timer);
            this.speaking = false;
            window.__cancelled++;
          },
          resume() {},
          pause() {},
        };
        Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
        // v1.78.1: the AI's voice played on an audio element — what is played; «ended» after __playMs
        // (a real WAV — 0,2 s of quiet: the browser loads it as the voice would be)
        window.__wav64 = () => {
          const n = 1600;
          const u = new Uint8Array(44 + n);
          const v = new DataView(u.buffer);
          const put = (at, t) => [...t].forEach((c, i) => (u[at + i] = c.charCodeAt(0)));
          put(0, 'RIFF');
          v.setUint32(4, 36 + n, true);
          put(8, 'WAVEfmt ');
          v.setUint32(16, 16, true);
          v.setUint16(20, 1, true);
          v.setUint16(22, 1, true);
          v.setUint32(24, 8000, true);
          v.setUint32(28, 8000, true);
          v.setUint16(32, 1, true);
          v.setUint16(34, 8, true);
          put(36, 'data');
          v.setUint32(40, n, true);
          u.fill(128, 44);
          let bin = '';
          for (const x of u) bin += String.fromCharCode(x);
          return btoa(bin);
        };
        window.__played = [];
        window.__paused = 0;
        HTMLMediaElement.prototype.play = function () {
          const el = this;
          if (String(el.src).startsWith('blob:')) {
            window.__played.push(el.src);
            clearTimeout(window.__playT);
            window.__playT = setTimeout(() => el.dispatchEvent(new Event('ended')), window.__playMs ?? 1500);
          }
          return Promise.resolve();
        };
        HTMLMediaElement.prototype.pause = function () {
          clearTimeout(window.__playT);
          window.__paused++;
        };
        window.SpeechSynthesisUtterance = function (text) {
          this.text = text;
          this.lang = '';
          this.voice = null;
          this.rate = 1;
        };
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${tag} console: ${m.text().slice(0, 200)}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const settle = (ms) => page.waitForTimeout(ms);

      await page.goto(BASE + '#/settings?tab=data');
      await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
      await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 30000 });
      await page.goto(BASE + '#/');
      await page.getByText('Camry').first().waitFor({ timeout: 30000 });
      await settle(600);

      // The garage's AI, played: a recording — its words, or «no words» once asked to; a photo — the car on its card.
      const jobId = await page.evaluate(async () => {
        const ai = await import(window.__url('services/ai.ts'));
        const { SyncError } = await import(window.__url('services/sync/api.ts'));
        const { db } = await import(window.__url('db/db.ts'));
        // the server's «one device a piece of work», played
        (await import(window.__url('services/claim.ts'))).setClaimTransport(async () => true);
        window.__heardSay = 'later';
        window.__requests = [];
        window.__briefAsked = [];
        ai.setAiTransport(async (path, body) => {
          if (path === 'heard') {
            if (window.__heardSay === 'none') return { speech: 'none', text: '', brief: '', translated: '', from: '' };
            if (window.__heardSay === 'words') return { speech: 'words', text: '— Колодки передние и диски.\n— Масло тоже поменяем.', brief: 'Передние колодки и диски\nЗаменить масло', translated: '', from: 'ru' };
            throw new SyncError(404, 'not here yet');
          }
          // v1.78.1: the to-do list's briefing — words, the lines they cover and the voice (or not)
          if (path === 'todo-voice') {
            window.__briefAsked.push(body);
            await new Promise((r) => setTimeout(r, window.__briefMs ?? 700));
            if (window.__brief === 'fail') throw new Error('ai down');
            const speech = 'Главное — два дела. Просрочено: позвонить Омару насчёт шин. И перевести Рустаму пятьсот дирхамов за запчасти.';
            return { speech, said: ['t1', 't2'], left: 1, ...(window.__brief === 'words' ? {} : { audio: { type: 'audio/wav', data: window.__wav64() } }) };
          }
          if (path === 'request') {
            window.__requests.push({ manual: body.manual, images: body.images?.length ?? 0, texts: body.texts });
            return { isRequest: false, confidence: 0.3, cars: [{ make: 'Mitsubishi', model: 'ASX', year: 2021, vin: window.__vin, cards: [1], vins: [], items: [], complaint: '', owner: '', phone: '' }] };
          }
          throw new Error(`no ai: ${path}`);
        });
        const open = (await db.orders.toArray()).filter((o) => !['closed', 'cancelled'].includes(o.stage)).sort((a, b) => a.number - b.number);
        return open[0].id;
      });
      await page.evaluate((v) => (window.__vin = v), VIN);

      // — #55: the lines recording written down —
      const ids = await page.evaluate(async (orderId) => {
        const notes = await import(window.__url('services/notes.ts'));
        // a second of quiet as a WAV — the recording
        const n = 8000;
        const b = new DataView(new ArrayBuffer(44 + n * 2));
        const w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
        w(0, 'RIFF');
        b.setUint32(4, 36 + n * 2, true);
        w(8, 'WAVEfmt ');
        b.setUint32(16, 16, true);
        b.setUint16(20, 1, true);
        b.setUint16(22, 1, true);
        b.setUint32(24, 8000, true);
        b.setUint32(28, 16000, true);
        b.setUint16(32, 2, true);
        b.setUint16(34, 16, true);
        w(36, 'data');
        b.setUint32(40, n * 2, true);
        const voice = () => new Blob([b.buffer], { type: 'audio/wav' });
        const kept = await notes.addNote(orderId, { voice: voice(), seconds: 42, heard: true });
        const empty = await notes.addNote(orderId, { voice: voice(), seconds: 8, heard: true });
        return { kept: kept.id, empty: empty.id };
      }, jobId);
      await page.goto(BASE + `#/orders/${jobId}?tab=notes`);
      await page.locator('[data-note-heard-wait]').first().waitFor({ timeout: 20000 });
      check((await page.locator('[data-note-heard-wait]').count()) === 2, `${tag} #55: two recordings — «ИИ слушает запись…» under both`);
      await page.evaluate(() => (window.__heardSay = 'words'));
      const kept = await page.evaluate(async (id) => (await import(window.__url('services/heardNotes.ts'))).hearNote(id), ids.kept);
      check(kept === 'kept', `${tag} #55: words — kept on the note (${kept})`);
      const brief = page.locator('[data-note-heard-brief]').first();
      await brief.waitFor({ timeout: 10000 });
      await settle(400);
      check((await brief.locator('span').count()) === 2, `${tag} #55: the gist — two lines`);
      await shot('1-heard');
      await page.locator('[data-note-heard-full]').first().click();
      await settle(300);
      check(/Масло тоже поменяем/.test(await page.locator('.note-heard-words').first().innerText()), `${tag} #55: «Весь текст» — word for word`);
      await page.evaluate(() => (window.__heardSay = 'none'));
      const gone = await page.evaluate(async (id) => (await import(window.__url('services/heardNotes.ts'))).hearNote(id), ids.empty);
      check(gone === 'removed', `${tag} #55: no words — taken off (${gone})`);
      const card = page.locator('.mantine-Notification-root', { hasText: 'Запись без слов удалена' }).first();
      await card.waitFor({ timeout: 10000 });
      await settle(300);
      check((await page.locator('[data-note-heard-wait]').count()) === 0, `${tag} #55: the empty recording is gone from the job`);
      await shot('2-heard-removed');
      await card.getByRole('button', { name: 'Отменить' }).click();
      await page.locator('[data-note-heard-wait]').first().waitFor({ timeout: 10000 });
      check((await page.locator('[data-note-heard-wait]').count()) === 1, `${tag} #55: «Отменить» — the recording back`);

      // — #56: «Дела» read aloud; the price asks taken off —
      const dropped = await page.evaluate(async () => {
        const { db } = await import(window.__url('db/db.ts'));
        const todos = await import(window.__url('services/todos.ts'));
        const now = Date.now();
        const day = (d) => new Date(now + 4 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
        const iso = new Date(now).toISOString();
        const from = (msg, over = {}) => ({ chat: '971501112233@c.us', name: 'Omar', msg, t: now - 60_000, who: 'Omar', ...over });
        await db.todos.bulkAdd([
          { id: 'v178-late', text: 'Позвонить Омару насчёт шин', kind: 'ask', day: day(-1), from: from('false_1'), seenAt: iso, createdAt: iso },
          { id: 'v178-top', text: 'Перевести Рустаму 500 AED за запчасти', kind: 'ask', prio: 'high', day: day(0), from: from('false_2', { who: 'Boss', name: 'Boss' }), seenAt: iso, createdAt: iso },
          { id: 'v178-today', text: 'Send the Patrol invoice to Omar', kind: 'ask', at: new Date(now + 2 * 3600_000).toISOString(), from: from('false_3'), seenAt: iso, createdAt: iso },
          { id: 'v178-low', text: 'Разобрать полку в офисе', kind: 'self', prio: 'low', from: from('true_4', { mine: true }), seenAt: iso, createdAt: iso },
          { id: 'v178-later', text: 'Продлить страховку машины', kind: 'self', day: day(3), from: from('true_5', { mine: true }), seenAt: iso, createdAt: iso },
          { id: 'v178-done', text: 'Купить масло 5W-30', kind: 'ask', doneAt: iso, from: from('false_6'), seenAt: iso, createdAt: iso },
          // made of the app's own parts request before v1.78 — taken off as the AI's
          { id: 'v178-ask', text: 'Find price and availability for front shock absorbers for Cadillac SRX 2015', kind: 'promise', from: from('true_7', { mine: true, name: 'Made Up Parts' }), seenAt: iso, createdAt: '2026-12-12T08:00:00.000Z' },
        ]);
        return todos.dropAskedPrices();
      });
      check(dropped === 1, `${tag} #56: the price ask made of the app's request — taken off (${dropped})`);
      await page.goto(BASE + '#/todo');
      await page.locator('[data-todo-page]').waitFor({ timeout: 20000 });
      await page.getByText('Перевести Рустаму').first().waitFor({ timeout: 10000 });
      await settle(600);
      check((await page.locator('.list-row', { hasText: 'Find price and availability' }).count()) === 0, `${tag} #56: the price ask — not on the list`);
      const speak = page.locator('[data-todo-speak]');
      check(await speak.isVisible(), `${tag} #56: «Главное вслух» in the head`);
      // v1.78.1 (the owner: «на основе ИИ… короткую версию, только важные, без дублей»): the AI's briefing in its voice
      await page.evaluate(() => ((window.__playMs = 1500), (window.__brief = 'voice')));
      await speak.click();
      await page.locator('[data-todo-speak][data-preparing]').waitFor({ timeout: 3000 });
      check((await speak.getAttribute('aria-busy')) === 'true' && (await speak.getAttribute('data-tip')) === 'ИИ готовит главное' && (await speak.getAttribute('aria-label')) === 'Главное вслух', `${tag} v1.78.1: while the AI makes it — «ИИ готовит главное», the button’s name the same`);
      await page.waitForFunction(() => window.__played.length === 1, null, { timeout: 8000 });
      await settle(150);
      const asked = await page.evaluate(() => window.__briefAsked[0]);
      const sent = (asked?.items ?? []).map((x) => x.text);
      check(JSON.stringify(sent) === JSON.stringify(['Позвонить Омару насчёт шин', 'Перевести Рустаму 500 AED за запчасти', 'Send the Patrol invoice to Omar']), `${tag} v1.78.1: sent to the AI — the late, the important, today's; not «Не срочно», not later, not done (${JSON.stringify(sent)})`);
      check(asked?.items?.[0]?.late === true && asked?.items?.[1]?.prio === 'high' && /^today \d\d:\d\d$/.test(asked?.items?.[2]?.when ?? '') && !JSON.stringify(asked).includes('@c.us'), `${tag} v1.78.1: flags and time with each line, no chats`);
      check((await speak.getAttribute('aria-pressed')) === 'true' && !(await speak.getAttribute('data-preparing')), `${tag} v1.78.1: the voice plays — the button is «Стоп»`);
      const litNow = await page.locator('.list-row[data-speaking]').allInnerTexts();
      check(litNow.length === 2 && litNow.some((x) => /Омару/.test(x)) && litNow.some((x) => /Рустаму/.test(x)), `${tag} v1.78.1: the things the AI says — lit (${litNow.length})`);
      check((await page.evaluate(() => window.__said.filter((x) => x.text.trim()).length)) === 0, `${tag} v1.78.1: the device's voice silent while the AI's plays`);
      await shot('3-todo-ai-voice');
      await page.waitForFunction(() => document.querySelector('[data-todo-speak]')?.getAttribute('aria-pressed') === 'false', null, { timeout: 8000 });
      check((await page.locator('[data-speaking]').count()) === 0, `${tag} v1.78.1: said — nothing lit`);
      // no voice came — the AI's words in the device's voice
      await page.evaluate(() => ((window.__said = []), (window.__brief = 'words'), (window.__sayMs = 400)));
      await speak.click();
      await page.waitForFunction(() => window.__said.some((x) => /Главное — два дела/.test(x.text)), null, { timeout: 8000 });
      check((await page.evaluate(() => window.__played.length)) === 1, `${tag} v1.78.1: no voice — the words said by the device`);
      await page.waitForFunction(() => document.querySelector('[data-todo-speak]')?.getAttribute('aria-pressed') === 'false', null, { timeout: 8000 });
      // the AI not there — the short one, in the device's voice
      await page.evaluate(() => ((window.__said = []), (window.__brief = 'fail'), (window.__sayMs = 250)));
      await speak.click();
      await page.waitForFunction(() => document.querySelector('[data-todo-speak]')?.getAttribute('aria-pressed') === 'false' && window.__said.length > 0, null, { timeout: 15000 });
      const texts = (await page.evaluate(() => window.__said)).map((x) => x.text).filter((x) => x.trim());
      check(texts[0] === 'Главное — 3 дела.' && texts.includes('Позвонить Омару насчёт шин') && texts.includes('Перевести Рустаму 500 AED за запчасти') && texts.some((x) => /^в \d\d:\d\d$/.test(x)) && !texts.some((x) => /полку|страховку|5W-30/.test(x)), `${tag} v1.78.1: without the AI — the short one, only what matters (${JSON.stringify(texts)})`);
      await shot('4-todo-short');
      // stopped while it plays
      await page.evaluate(() => ((window.__brief = 'voice'), (window.__playMs = 6000)));
      const played = await page.evaluate(() => window.__played.length);
      await speak.click();
      await page.waitForFunction((n) => window.__played.length > n, played, { timeout: 8000 });
      const paused = await page.evaluate(() => window.__paused);
      await speak.click();
      await settle(300);
      check((await speak.getAttribute('aria-pressed')) === 'false' && (await page.evaluate(() => window.__paused)) > paused && (await page.locator('[data-speaking]').count()) === 0, `${tag} v1.78.1: «Стоп» — silent at once`);
      // stopped while the AI makes it — nothing plays after
      await speak.click();
      await page.locator('[data-todo-speak][data-preparing]').waitFor({ timeout: 3000 });
      const n2 = await page.evaluate(() => window.__played.length);
      await speak.click();
      await settle(1200);
      check((await page.evaluate(() => window.__played.length)) === n2 && (await speak.getAttribute('aria-pressed')) === 'false', `${tag} v1.78.1: stopped while the AI made it — nothing plays later`);

      // — #54: a chat's photo of a registration card → «Создать заказ» —
      await page.evaluate(
        async ({ CUST }) => {
          const wa = await import(window.__url('services/whatsapp.ts'));
          const { SyncError } = await import(window.__url('services/sync/api.ts'));
          const now = Date.now();
          // a registration card of its own: a light card with printed lines
          const c = document.createElement('canvas');
          c.width = 1280;
          c.height = 820;
          const g = c.getContext('2d');
          g.fillStyle = '#e8ecef';
          g.fillRect(0, 0, 1280, 820);
          g.fillStyle = '#1f2a33';
          g.font = 'bold 54px sans-serif';
          g.fillText('VEHICLE REGISTRATION', 80, 120);
          g.font = '40px sans-serif';
          ['Make: MITSUBISHI ASX', 'Model year: 2021', `Chassis No.: ${window.__vin}`, 'Made up for a test'].forEach((l, i) => g.fillText(l, 80, 240 + i * 110));
          const photo = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
          const url = URL.createObjectURL(photo);
          const small = document.createElement('canvas');
          small.width = 64;
          small.height = 41;
          small.getContext('2d').drawImage(c, 0, 0, 64, 41);
          const thumb = small.toDataURL('image/jpeg', 0.5).split(',')[1];
          const msgs = [
            { id: 'false_p_1', chat: CUST, t: now - 120_000, me: false, type: 'image', text: '', ack: 0, file: { mime: 'image/jpeg', size: photo.size, w: 1280, h: 820, thumb, here: true } },
            { id: 'false_p_2', chat: CUST, t: now - 100_000, me: false, type: 'chat', text: 'need service and check the brakes', ack: 0 },
          ];
          const chats = [{ id: CUST, name: 'Rashid', group: false, phone: '971500000066', unread: 0, t: now - 100_000, archived: false, pinned: false, muted: false, self: false, last: { id: 'false_p_2', t: now - 100_000, me: false, type: 'chat', text: msgs[1].text } }];
          wa.setWaTransport(
            async (p, init) => {
              if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
              if (p === 'chats') return { chats, total: 1, unread: 0 };
              if (p === 'messages') return { messages: init.query.chat === CUST ? msgs : [], more: false };
              if (p === 'seen') return { ok: true, unread: 0 };
              if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
              throw new SyncError(404, 'not found');
            },
            (kind, id) => (kind === 'media' && id === 'false_p_1' ? url : ''),
          );
          await wa.refreshWa();
          await wa.loadChats(true);
        },
        { CUST },
      );
      await page.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(CUST)}`);
      const pic = phone ? page.locator('.screen[data-role="top"] .wa-pic-open').first() : page.locator('.wa-pic-open').first();
      await pic.waitFor({ timeout: 20000 });
      await settle(500);
      await pic.click();
      const make = page.locator('[data-photo-job]');
      await make.waitFor({ timeout: 10000 });
      await settle(400);
      check(await page.locator('[data-photo-draw-open]').isVisible(), `${tag} #54: «Нарисовать» beside it as before`);
      await shot('5-photo-viewer');
      await make.click();
      await page.waitForFunction(() => /#\/orders\/[^/?]+/.test(location.hash), null, { timeout: 20000 });
      const req = await page.evaluate(() => window.__requests);
      check(req.length === 1 && req[0].manual === true && req[0].images === 1 && req[0].texts.includes('need service and check the brakes'), `${tag} #54: the photo and the talk asked of the AI as the manager's (${JSON.stringify(req)})`);
      await page.getByText('ASX').first().waitFor({ timeout: 15000 });
      await settle(800);
      const made = await page.evaluate(async (vin) => {
        const { db } = await import(window.__url('db/db.ts'));
        const id = location.hash.match(/#\/orders\/([^/?]+)/)[1];
        const o = await db.orders.get(id);
        const v = await db.vehicles.get(o.vehicleId);
        const m = await db.media.where('ownerId').equals(v.id).toArray();
        return { make: v.make, model: v.model, vin: v.vin === vin, plate: v.plate.number, cards: m.filter((x) => /mulkiya/.test(x.slot ?? '')).length, complaint: o.complaint, tab: o.boardTab };
      }, VIN);
      check(made.make === 'Mitsubishi' && made.model === 'ASX' && made.vin && made.plate === '', `${tag} #54: the car — Mitsubishi ASX, its VIN, «Без номера» (${JSON.stringify(made)})`);
      check(made.cards === 1, `${tag} #54: the card — its Mulkiya on the car`);
      check(/check the brakes/.test(made.complaint ?? ''), `${tag} #54: the talk — its complaint`);
      check(await page.getByText('Без номера').first().isVisible(), `${tag} #54: the job says «Без номера»`);
      check(/Mitsubishi ASX/.test(await page.locator('[data-ai-request]').first().innerText()), `${tag} #54: the AI's card — «Заказ из фото», the job and its car`);
      await shot('6-photo-job');
      // the same photo again — that job, the AI not asked again
      const again = await page.evaluate(async (c) => (await import(window.__url('services/waRequest.ts'))).jobFromPhoto(c, 'false_p_1'), CUST);
      check(again.had === true && (await page.evaluate(() => window.__requests.length)) === 1, `${tag} #54: again — that job (${JSON.stringify(again)})`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `\n${errors.length} FAILED:\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
