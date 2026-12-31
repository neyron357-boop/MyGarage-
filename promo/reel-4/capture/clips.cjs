// node clips.cjs <сеанс…> — face · list · open · reply · debts · later · end. Кадры — build/clips/<клип>, рамки — build/box-*.json → edit/boxes.json
const path = require('path'), fs = require('fs');
const BUILD = (process.env.PROMO_BUILD = path.join(__dirname, '..', 'build'));
const { open, seed, recorder, snap, BASE, CSS } = require('../../reel-1/capture/rec.cjs');
const { play } = require('../../reel-2/capture/world.cjs');
const { T, voice, day, todos, THINGS } = require('./world.cjs');
const PHOTOS = path.join(__dirname, '..', '..', 'reel-2', 'assets', 'photos');
const top = (p) => p.locator('.screen[data-role="top"]');
const LOOK = CSS + '\n[data-wa-pending],[data-wa-study],[data-zam-says]{display:none!important}';
const K = 7;

async function stand({ things = THINGS, toasts = false } = {}) {
  const o = await open({ clock: '14:10' }); const { page } = o; page.setDefaultTimeout(25000);
  await page.route(/\/promo-photo\/(prado|oil|parts)$/, (r) => r.fulfill({ path: path.join(PHOTOS, r.request().url().split('/').pop() + '.jpg'), contentType: 'image/jpeg' }));
  await page.route(/\/cars\/toyota-land-cruiser-prado\.jpg/, (r) => r.fulfill({ path: PHOTOS + '/prado.jpg', contentType: 'image/jpeg' }));
  await o.ctx.addInitScript(() => { localStorage.setItem('mygarage.swipeHint', '1'); localStorage.setItem('mygarage.lang', 'ru'); });
  await o.ctx.addInitScript(voice);
  await seed(page);
  await page.evaluate(async () => {
    const { createCustomer } = await import('/src/services/customers.ts');
    await createCustomer({ name: 'Тимур', phone: '+971500000011', preferredChannel: 'whatsapp', docLanguage: 'ru', type: 'individual' });
    const { db } = await import('/src/db/db.ts');
    await db.orders.filter((x) => x.stage !== 'closed').modify((x) => { delete x.promisedAt; });
  });
  await page.goto(BASE + '#/'); await page.reload(); await page.addStyleTag({ content: toasts ? LOOK.replace(/\.mantine-Notifications-root\{[^}]*\}/, '') : LOOK }); await page.waitForTimeout(1200);
  await play(o); const { job } = await day(page); if (things.length) await todos(page, things);
  await page.evaluate(async () => { const wa = await import('/src/services/whatsapp.ts'); await wa.refreshWa(); await wa.loadChats(true); await (await import('/src/services/zam.ts')).refreshZam(); });
  // «ждёт ответа» и число в углу — когда чаты прочитаны
  for (let i = 0; i < 12; i++) { await page.waitForTimeout(700); const ok = await page.evaluate(async () => { const z = await import('/src/services/zam.ts'); await z.refreshZam(); return z.zamNow().deck.some((x) => x.tasks.some((t) => t.kind === 'reply')) && z.zamNow().fresh; }); if (ok) break; }
  await page.waitForTimeout(700);
  o.goto = async (h, ms = 1500) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(ms); };
  o.job = job; o.boxes = {}; o.snap = (n) => snap(o, path.join(BUILD, n + '.png'));
  o.box = async (n, l) => { const b = await l.first().boundingBox().catch(() => null); if (b) o.boxes[n] = [b.x, b.y, b.width, b.height].map((v) => Math.round(v)); };
  o.zam = () => page.evaluate(async () => { const n = (await import('/src/services/zam.ts')).zamNow(); return { deck: n.deck.map((x) => [x.key, Math.round(x.score), x.tasks.map((t) => t.kind).join()]), all: n.stories.length }; });
  return o;
}
/** До истории с ключом — листаем, пока она не впереди. */
async function turn(o, key) {
  const n = (await o.zam()).deck.findIndex((x) => x[0].startsWith(key)); if (n < 0) throw new Error('нет истории ' + key + ' ' + JSON.stringify(await o.zam()));
  await o.page.locator('.zam-pager').evaluate((el, n) => el.scrollTo({ left: n * el.clientWidth }), n); await o.page.waitForTimeout(900);
}
/** Истории, сделанные в прошлых сценах, — прочь при открытом «Заме» (полоска сверху их помнит). */
async function gone(o, which) {
  const keys = (await o.zam()).deck.map((x) => x[0]).filter(which);
  await o.page.evaluate(async (keys) => { const z = await import('/src/services/zam.ts'), { snooze } = await import('/src/ui/todaySnooze.ts'); snooze(z.zamNow().deck.filter((x) => keys.includes(x.key)).flatMap((x) => x.tasks.map((t) => t.key)), 'evening'); await z.refreshZam(); }, keys);
  await o.page.waitForTimeout(1500);
}
const quiet = (page) => page.evaluate(() => localStorage.setItem('mygarage.zamVoice', '0'));

const sessions = {
  // лицо крупно — тот же компонент приложения (features/zam/ZamFace.tsx) на тёмном
  async face() {
    const o = await stand({ things: [] }); const { page } = o;
    await page.evaluate(async () => {
      const src = await (await fetch('/src/features/zam/ZamFace.tsx')).text(), main = await (await fetch('/src/main.tsx')).text();
      const url = (s, re) => s.match(re)[1];
      const React = (await import(url(src, /"(\/node_modules\/\.vite\/deps\/react\.js[^"]*)"/))).default, Dom = (await import(url(main, /"(\/node_modules\/\.vite\/deps\/react-dom_client\.js[^"]*)"/))).default;
      const { ZamFace } = await import(url(src, /(\/src\/features\/zam\/ZamFace\.tsx[^"]*)"/).replace(/\?.*/, '')).catch(() => import('/src/features/zam/ZamFace.tsx'));
      const box = document.createElement('div'); box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#1c1c1e;display:flex;align-items:center;justify-content:center'; document.body.append(box);
      const root = Dom.createRoot(box); window.__face = (p) => root.render(React.createElement(ZamFace, { size: 330, ...p }));
      window.__face({ mood: 'sleep' });
    });
    await page.waitForTimeout(1500); const face = (p) => page.evaluate((p) => window.__face(p), p);
    await face({ mood: 'alert', talking: true }); await page.waitForTimeout(700);
    let r;
    if (process.env.PART !== '2') {
      r = recorder(o, 'shout', K); await r.start(); await r.wait(5200); await r.stop();
      await face({ mood: 'calm' }); await page.waitForTimeout(400);
      r = recorder(o, 'hi', K); await r.start(); await r.wait(150); await face({ mood: 'happy' }); await r.mark('happy'); await r.wait(2600); await r.stop();
    }
    await face({ mood: 'calm' }); await page.waitForTimeout(1500);
    if (process.env.PART !== '2') { r = recorder(o, 'calm', K); await r.start(); await r.wait(4500); await r.stop(); }
    r = recorder(o, 'laugh', K); await r.start(); await r.wait(300); await face({ mood: 'happy' }); await r.mark('happy'); await r.wait(1300); await face({ mood: 'happy', poke: 1 }); await r.mark('laugh'); await r.wait(3600); await r.stop();
    return o;
  },
  // звуки «Зама» — те же ноты, что играет приложение (features/zam/zamSounds.ts) → assets/sound/zam-*.wav
  async sounds() {
    const o = await open({ clock: '14:10' }); o.boxes = {}; await o.page.goto(BASE + '#/'); await o.page.waitForTimeout(1500);
    const SR = 48000;
    for (const [k, seed] of [['hello', 3], ['talk', 2], ['giggle', 5], ['laugh', 4], ['worry', 2], ['startle', 1], ['done', 2], ['later', 3], ['bye', 2], ['news', 1], ['glad', 2], ['ponder', 3], ['wink', 1]]) {
      const x = await o.page.evaluate(async ([k, s]) => { const f = await (await import('/src/features/zam/zamSound.ts')).renderZamSound(k, s, 1.4); let m = 0; for (const v of f) m = Math.max(m, Math.abs(v)); return Array.from(f, (v) => Math.round((v / (m || 1)) * 26000)); }, [k, seed]);
      while (x.length > 4800 && Math.abs(x.at(-1)) < 40) x.pop();
      const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
      x.forEach((v, i) => b.writeInt16LE(v, 44 + i * 2)); fs.writeFileSync(path.join(__dirname, '..', 'assets', 'sound', `zam-${k}.wav`), b); console.log(k, (x.length / SR).toFixed(2));
    }
    return o;
  },
  // дела приходят из чатов одно за другим, потом список листают
  async list() {
    const o = await stand({ things: THINGS.slice(0, 1) }); const { page } = o; await quiet(page);
    await o.goto('#/todo/all', 1800); await o.snap('list-0');
    let r = recorder(o, 'fill', K); await r.start(); await r.wait(300);
    for (let i = 1; i < THINGS.length; i++) { await todos(page, [THINGS[i]]); await page.evaluate(async () => (await import('/src/services/zam.ts')).refreshZam()); await r.mark('add' + i); await r.wait(210); }
    await r.wait(500); await r.stop(); await o.snap('list-1');
    r = recorder(o, 'scroll', K); await r.start(); await r.wait(200);
    await r.swipe({ x: 195, y: 690 }, { x: 195, y: 250 }, 520); await r.wait(260); await r.swipe({ x: 195, y: 690 }, { x: 195, y: 200 }, 460); await r.wait(900); await r.stop(); await o.snap('list-2');
    return o;
  },
  async open() {
    const o = await stand(); const { page } = o; await o.goto('#/', 1500); console.log(JSON.stringify(await o.zam())); await o.snap('board');
    await o.box('corner', page.locator('.zam-corner:visible'));
    const r = recorder(o, 'open', K); await r.start(); await r.wait(500);
    await r.tap(page.locator('.zam-corner:visible').first(), { lead: 350 }); await r.wait(1500); await r.mark('zam'); await o.snap('zam'); await r.wait(5200); await r.stop();
    await o.box('story', page.locator('.zam-story:visible, .zam-card:visible'));
    return o;
  },
  async reply() {
    const o = await stand(); const { page } = o; await quiet(page); await o.goto('#/todo', 1800);
    const r = recorder(o, 'reply', K); await r.start(); await r.wait(300);
    await r.tap(page.locator('[data-zam-acts^="o:"] [data-zam-main]').first(), { lead: 350 }); await page.locator('[data-wa-mine-btn]:visible').first().waitFor(); await r.wait(1000); await r.mark('chat');
    await r.tap(page.locator('[data-wa-mine-btn]:visible').first(), { lead: 350 }); await page.locator('[data-wa-mine-bubbles]').first().waitFor(); await r.mark('ready'); await r.wait(1500);
    await o.snap('mine'); await o.box('mine', page.locator('[data-wa-mine]')); await o.box('bubbles', page.locator('[data-wa-mine-bubbles]'));
    await r.tap(page.locator('[data-wa-mine-send]').first(), { lead: 400 }); await r.wait(1900); await r.stop(); await o.snap('sent');
    console.log('факты', JSON.stringify(await page.evaluate(() => window.__wa.reply)).slice(0, 900)); return o;
  },
  async debts() {
    const o = await stand(); const { page } = o; await quiet(page); await o.goto('#/todo', 1800); await turn(o, 'debt'); await o.snap('debts');
    const r = recorder(o, 'debts', K); await r.start(); await r.wait(400); await o.box('sum', page.locator('.zam-story:visible h2, .zam-head:visible'));
    await r.tap(page.locator('[data-zam-acts="debts"] [data-zam-main]').first(), { lead: 350 }); const all = page.getByRole('button', { name: /^Отправить все/ }); await all.waitFor(); await r.mark('sheet'); await r.wait(1700); await o.snap('remind');
    await r.tap(all, { lead: 400 }); await r.wait(2200); await r.stop(); await o.snap('reminded'); return o;
  },
  async later() {
    const o = await stand({ toasts: true }); const { page } = o; await quiet(page); await o.goto('#/todo', 1800); await gone(o, (k) => k === 'debts' || k.startsWith('o:')); await turn(o, 'w:971500000031'); await o.snap('rashid');
    const r = recorder(o, 'later', K); await r.start(); await r.wait(400);
    await r.tap(page.locator('[data-zam-acts^="w:971500000031"] [data-zam-later]').first(), { lead: 350 }); await r.wait(2200); await r.stop(); await o.snap('later'); await o.box('toast', page.locator('.undo-toast')); return o;
  },
  async end() {
    const o = await stand({ things: THINGS.slice(0, 2) }); const { page } = o; await quiet(page); await o.goto('#/todo', 1800);
    // осталась одна история — остальные сделаны раньше, в прошлых сценах
    await gone(o, (k) => k !== 'r:r-rent');
    await page.evaluate(() => document.querySelectorAll('.undo-toast').forEach((e) => e.remove())); await o.snap('last'); console.log(JSON.stringify(await o.zam()));
    const r = recorder(o, 'end', K); await r.start(); await r.wait(300);
    const done = page.locator('[data-zam-done]:visible'); await r.tap((await done.count()) ? done.first() : page.locator('[data-zam-main]:visible').first(), { lead: 350 }); await r.wait(3200); await r.stop(); await o.snap('end'); return o;
  },
};
(async () => {
  const names = process.argv.slice(2); fs.mkdirSync(BUILD, { recursive: true });
  for (const s of names.length ? names : Object.keys(sessions)) {
    const o = await sessions[s]().catch((e) => console.log(s, 'СБОЙ', String(e).slice(0, 700)));
    if (o) { console.log(s, 'ошибки', o.errors.slice(0, 5)); fs.writeFileSync(path.join(BUILD, `box-${s}.json`), JSON.stringify(o.boxes)); await o.browser.close(); }
  }
  const all = Object.assign({}, ...fs.readdirSync(BUILD).filter((f) => /^box-/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(BUILD, f), 'utf8'))));
  fs.writeFileSync(path.join(__dirname, '..', 'edit', 'boxes.json'), JSON.stringify(all)); process.exit(0);
})();
