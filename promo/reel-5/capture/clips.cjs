// node clips.cjs <сеанс…> — make · send (и чат) · cash. Кадры — build/clips/<клип>, рамки — build/box-*.json → edit/boxes.json
const path = require('path'), fs = require('fs');
const BUILD = (process.env.PROMO_BUILD = path.join(__dirname, '..', 'build'));
const { recorder, snap } = require('../../reel-1/capture/rec.cjs');
const { world } = require('./world.cjs');
const K = 7;
const stand = async (over) => {
  const o = await world(over); o.boxes = {}; o.snap = (n) => snap(o, path.join(BUILD, n + '.png'));
  o.box = async (n, l) => { const b = await l.first().boundingBox().catch(() => null); if (b) o.boxes[n] = [b.x, b.y, b.width, b.height].map((v) => Math.round(v)); };
  return o;
};
const sessions = {
  // деньги → «Отчёт дня» → «Видео» → собралось → «Владельцу»
  async make() {
    // чтение дня здесь мгновенное (записей девять, снимки уже на устройстве) — «Читаю операции» держим 0,9 с, иначе его не видно
    const o = await stand({ before: (page) => page.route('**/src/services/ownerVideo.ts*', async (r) => { const res = await r.fetch(); const js = await res.text(), to = js.replace(/onProgress\(["']read["'], 0\);/, '$& await new Promise((r) => setTimeout(r, 900));'); if (to === js) throw new Error('read'); await r.fulfill({ response: res, body: to }); }) }); const { page } = o; await o.goto('#/money', 2500);
    // (видео здесь стоит на первом кадре: панель проигрывателя — браузера, а не телефона)
    await page.addStyleTag({ content: '.mantine-Notifications-root{display:block!important}video::-webkit-media-controls{display:none!important}' });
    const r = recorder(o, 'make', K); await r.start(); await r.wait(300);
    await r.tap(page.locator('[data-day-report-open]:visible').first(), { lead: 300 }); await r.wait(300);
    await page.locator('[data-owner-video]').waitFor(); await r.wait(900); await r.mark('day');
    await r.swipe({ x: 195, y: 765 }, { x: 195, y: 190 }, 480); await r.wait(600); // (выше — поле сообщения, у него своя прокрутка)
    const b = page.locator('[data-owner-video]:visible').first(); await o.box('btn', b); await r.tap(b, { lead: 300 });
    for (const s of ['read', 'voice', 'draw']) { await page.waitForFunction((s) => { const e = document.querySelector('[data-video-stage]'), all = ['read', 'voice', 'draw']; return e && all.indexOf(e.dataset.videoStage) >= all.indexOf(s); }, s, { polling: 30, timeout: 170000 }); await r.mark(s); if (s === 'voice') await o.box('making', page.locator('.owner-video')); }
    await page.waitForFunction(() => /100 %/.test(document.querySelector("[data-video-stage]")?.textContent ?? "100 %"), null, { polling: 30, timeout: 170000 }); await r.mark('done'); await r.wait(300); await r.stop(); await o.snap('making'); return o;
  },
  // то же видео, собранное до записи на обычных часах (на замедленных страница собирает его слишком долго): лист открывается сразу с ним
  async send() {
    const o = await stand(); const { page } = o; await o.goto('#/money', 2500);
    await page.addStyleTag({ content: '.mantine-Notifications-root{display:block!important}video::-webkit-media-controls{display:none!important}' });
    await page.evaluate(async () => { const { dayPlan, makeOwnerVideo } = await import('/src/services/ownerVideo.ts'); const { dubaiDate } = await import('/src/domain/dates.ts'); const v = await makeOwnerVideo(await dayPlan(dubaiDate()), () => {}, new AbortController().signal); if (!v.voiced) throw new Error('без голоса'); });
    await page.locator('[data-day-report-open]:visible').first().tap(); await page.waitForTimeout(3000); await page.locator('[data-owner-video]:visible').first().tap();
    await page.locator('[data-video-sheet="ready"] video').waitFor(); await page.waitForTimeout(1500);
    const r = recorder(o, 'send', K); await r.start(); await r.wait(500); await o.box('player', page.locator('.owner-video')); await o.box('owner', page.locator('[data-video-wa]:visible')); await o.snap('ready');
    await r.tap(page.locator('[data-video-wa]:visible').first(), { lead: 400 }); await r.wait(2600); await r.stop(); await o.snap('sent');
    console.log(await page.evaluate(() => JSON.stringify([window.__wa.sent, window.__asked.map((x) => x.p)])));
    // чат владельца: то же видео уходит туда — тем же кодом приложения (services/ownerVideo.ts), уже собранное
    await page.evaluate(() => { const B = '971500000099@c.us'; window.__wa.messages[B] = window.__wa.messages[B].filter((m) => m.type !== 'video'); });
    await page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); await db.table('waCache')?.clear?.().catch(() => {}); }).catch(() => {});
    await page.locator('.mantine-Modal-close:visible').first().tap().catch(() => {}); await page.waitForTimeout(1200);
    await o.goto('#/whatsapp', 1800); await o.goto('#/whatsapp/chat/' + encodeURIComponent('971500000099@c.us'), 3500); await o.snap('chat-0');
    const c = recorder(o, 'chat', K); await c.start(); await c.wait(250);
    await page.evaluate(async () => { const { dayPlan, makeOwnerVideo, sendOwnerVideo } = await import('/src/services/ownerVideo.ts'); const { dubaiDate } = await import('/src/domain/dates.ts'); const v = await makeOwnerVideo(await dayPlan(dubaiDate()), () => {}, new AbortController().signal); window.__go = sendOwnerVideo('971500000099@c.us', v).catch((e) => console.log(String(e))); });
    await c.mark('go'); await c.wait(3200); await c.stop(); await o.snap('chat-1'); return o;
  },
  // касса: доска → «Деньги»
  async cash() {
    const o = await stand(); const { page } = o; await o.goto('#/', 2500); await o.snap('board');
    const r = recorder(o, 'cash', K); await r.start(); await r.wait(300);
    await r.tap(page.getByText('Деньги', { exact: true }).locator('visible=true').last(), { lead: 350 }); await r.wait(2200); await r.stop(); await o.snap('cash');
    await o.box('cash', page.getByText('Наличные', { exact: true }).locator('visible=true').first().locator('xpath=ancestor::*[contains(@class,"card") or contains(@class,"purse") or contains(@class,"hero")][1]')); return o;
  },
};
(async () => {
  const names = process.argv.slice(2); fs.mkdirSync(BUILD, { recursive: true });
  for (const s of names.length ? names : ['make', 'send', 'cash']) {
    const o = await sessions[s]().catch((e) => console.log(s, 'СБОЙ', String(e).slice(0, 900)));
    if (o) { console.log(s, 'ошибки', [...new Set(o.errors)].slice(0, 5)); fs.writeFileSync(path.join(BUILD, `box-${s}.json`), JSON.stringify(o.boxes)); await o.browser.close(); }
  }
  const all = Object.assign({}, ...fs.readdirSync(BUILD).filter((f) => /^box-/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(BUILD, f), 'utf8'))));
  all.cash = [16, 230, 358, 164]; all.bubble = [94, 331, 281, 326]; // карточка кассы и видео в чате — по снимкам
  fs.writeFileSync(path.join(__dirname, '..', 'edit', 'boxes.json'), JSON.stringify(all)); process.exit(0);
})();
