/*
 * v1.83 — the garage's WhatsApp rebuilt to look better than WhatsApp (the owner, 15/12: «я сейчас постоянно пользуюсь ватсапом
 * внутри приложения… дизайн хочу максимального качества, чтобы даже превзошёл настоящий ватсап»). The scene is walook.cjs's: a day of
 * a made-up garage, its server and WhatsApp played in the page — nobody's chats. On a phone and a PC, light and dark:
 *   the list — four tabs, the car and its status in its owner's row, «⋯»; the chat — photos in a row as one block, a word of emoji
 *   large, faces and names in a group, the answer inside the field, the menu with its quick row, files on the whole screen, how many
 *   other chats wait beside «‹»; nothing wider than the screen; a PC's chat stays at its end as the field grows.
 *
 *   BASE_URL=http://localhost:5173/ node e2e/v183.cjs        (a fresh dev server; SCHEMES=light — half of it)
 */
const fs = require('fs');
const path = require('path');
const { launch, setup } = require('./walook.cjs');

const OUT = path.join(__dirname, '..', 'test-results', 'v183');
fs.mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what) => {
  console.log(ok ? 'ok' : 'FAILED', what);
  if (!ok) failed++;
};

async function run(browser, where, scheme) {
  const { ctx, page, phone, wait, top, go, open, scrollBy, C, G } = await setup(browser, where, scheme);
  const tag = `${where} ${scheme}`;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text().slice(0, 200)));
  const snap = (n) => page.screenshot({ path: path.join(OUT, `${where}-${scheme}-${n}.png`) });
  const wide = () => page.evaluate(() => {
    const el = document.querySelector('.wa-pane-scroll') ?? document.querySelector('.screen[data-role="top"] .screen-scroll');
    const w = el.getBoundingClientRect();
    const out = [...el.querySelectorAll('.wa-bubble, .wa-album, .wa-doc, .wa-voice, .wa-quote')].filter((x) => { const r = x.getBoundingClientRect(); return r.width && (r.left < w.left - 1 || r.right > w.right + 1); });
    return { over: el.scrollWidth - el.clientWidth, out: out.length };
  });

  // The list.
  const tabs = phone ? await top().locator('.scroll-tabs[data-segmented] [role="tab"]').allInnerTexts() : await page.locator('[data-wa-tab]').allInnerTexts();
  check(tabs.map((x) => x.replace(/[\s\d]+$/, '')).join('|') === 'Клиенты|Поставщики|Личные|Работа', `${tag}: four tabs (${tabs.join(' | ').replace(/\n/g, ' ')})`);
  await top().locator('.wa-row-note').first().waitFor({ timeout: 10000 });
  const note = await top().locator('.wa-row-note').first().innerText();
  check(/ · /.test(note), `${tag}: a customer’s row says their car and its status («${note.replace(/\s+/g, ' ')}»)`);
  await snap('1-list');

  // The chat.
  await open(C, 1500);
  await scrollBy('end');
  await wait(600);
  const album = top().locator('[data-wa-album]').first();
  check((await album.locator('[data-wa-cell]').count()) === 4 && /\+\d/.test(await album.innerText()), `${tag}: photos sent in a row — one block, «+N» on the last`);
  await scrollBy('top');
  await wait(500);
  const emoji = top().locator('.wa-bubble[data-emoji]').first();
  check((await emoji.evaluate((el) => [getComputedStyle(el).backgroundColor, parseFloat(getComputedStyle(el.querySelector('.note-text')).fontSize)])).join('|') === 'rgba(0, 0, 0, 0)|52', `${tag}: one emoji — large, no bubble round it`);
  const w = await wide();
  check(w.over <= 0 && !w.out, `${tag}: nothing in the chat is wider than it (${w.over}, ${w.out})`);
  await album.scrollIntoViewIfNeeded();
  await wait(300);
  await album.locator('[data-wa-cell] button').first().click();
  await page.locator('.viewer').waitFor();
  check(/1 из 6|2 из 6/.test(await page.locator('.viewer').innerText()), `${tag}: a photo of the block opens among the chat’s photos`);
  await wait(600);
  await page.keyboard.press('Escape');
  await page.locator('.viewer').waitFor({ state: 'detached' });

  // The answer inside the field.
  await page.evaluate(async (id) => {
    const s = await import('/src/services/whatsapp.ts');
    s.setWaReply(id, window.__wa.messages[id].at(-1));
  }, C);
  await go('#/whatsapp', 400);
  await open(C, 1200);
  await scrollBy('end');
  await wait(500);
  check((await top().locator('.wa-input [data-wa-replying]').count()) === 1, `${tag}: the message answered is inside the field’s capsule`);
  await top().locator('[data-wa-field]').last().fill('Hello! The car is ready, you can come after 6 pm. Please bring the parking card, the security asks for it at the gate. Our address is on the map above. See you soon and thank you for waiting!');
  await wait(500);
  const last = await page.evaluate(() => {
    const rows = document.querySelectorAll('.wa-pane-scroll .note-row, .screen[data-role="top"] .note-row');
    const r = rows[rows.length - 1].getBoundingClientRect();
    const field = [...document.querySelectorAll('.wa-composer')].at(-1).getBoundingClientRect();
    return Math.round(field.top - r.bottom);
  });
  check(last >= 0, `${tag}: the field grows — the last message stays over it (${last} px)`);
  await snap('2-answer');
  await top().locator('[data-wa-field]').last().fill('');
  await top().locator('[data-wa-reply-x]').last().click();
  await wait(400);

  if (phone) {
    const n = await top().locator('.wa-back-n').innerText();
    check(Number(n) > 0, `${tag}: how many other chats wait, beside «‹» (${n})`);
    // The menu of a message: the reactions over it, what is done every day in a row, all on the screen.
    await page.evaluate(async () => {
      const el = [...document.querySelectorAll('.screen[data-role="top"] .note-row .note-swipe')].at(-1);
      const r = el.getBoundingClientRect();
      const t = { identifier: 1, target: el, clientX: r.left + 40, clientY: r.top + r.height / 2 };
      for (const type of ['touchstart', 'touchend']) {
        const e = new Event(type, { bubbles: true, cancelable: true });
        for (const [k, v] of [['touches', type === 'touchend' ? [] : [t]], ['targetTouches', type === 'touchend' ? [] : [t]], ['changedTouches', [t]]]) Object.defineProperty(e, k, { value: v });
        el.dispatchEvent(e);
        if (type === 'touchstart') await new Promise((q) => setTimeout(q, 650));
      }
    });
    await page.locator('[data-wa-focus]').waitFor();
    await wait(600);
    const menu = await page.evaluate(() => {
      const box = (s) => document.querySelector(s)?.getBoundingClientRect();
      const m = box('.wa-focus-menu');
      const r = box('.wa-focus-react');
      const b = box('.wa-focus-msg .wa-bubble');
      return { quick: document.querySelectorAll('.wa-focus-act').length, cut: [...document.querySelectorAll('.wa-focus-act > span')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent), order: r.bottom <= b.top + 1 && b.bottom <= m.top + 1, inside: r.top >= 0 && m.bottom <= innerHeight && m.right <= innerWidth && m.left >= 0 };
    });
    check(menu.quick === 4 && !menu.cut.length, `${tag}: the menu’s quick row — four, no word cut (${menu.cut.join(', ')})`);
    check(menu.order && menu.inside, `${tag}: reactions · the message · the menu — in this order, all on the screen`);
    await snap('3-menu');
    await page.keyboard.press('Escape');
    await page.locator('[data-wa-focus]').waitFor({ state: 'detached' });
  }

  // Files before they go.
  const cars = path.join(__dirname, '..', 'public', 'cars');
  await page.locator('[data-wa-file]').last().setInputFiles(['toyota-camry.jpg', 'toyota-corolla.jpg'].map((f) => path.join(cars, f)));
  await page.locator('[data-wa-files]').waitFor();
  await wait(700);
  if (phone) {
    const full = await page.locator('[data-wa-files]').evaluate((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom].every((x) => Math.abs(x) < 1); });
    check(full && (await page.locator('[data-wa-files-crop]').count()) === 1 && (await page.locator('[data-wa-files-draw]').count()) === 1, `${tag}: files on the whole screen, with «Обрезать» and «Нарисовать»`);
    await snap('4-files');
  }
  // (A phone: each file's own «🗑» — the last one closes the files.)
  for (let i = 0; i < 2 && (await page.locator('[data-wa-files]').count()); i++) {
    await page.locator('[data-wa-files-drop]').last().click();
    await wait(900);
  }
  check(!(await page.locator('[data-wa-files]').count()), `${tag}: the files put aside — the chat again`);
  check(!(await page.evaluate(() => window.__wa.asked.some((a) => a.path === 'file' || a.path === 'send'))), `${tag}: nothing went without «Отправить»`);

  // A group: faces, names, whom is answered.
  await go('#/whatsapp', 500);
  await open(G, 1500);
  await scrollBy('end');
  await wait(500);
  check((await top().locator('.wa-face').count()) > 0 && (await top().locator('.wa-author').count()) > 0, `${tag}: a group’s people — their faces and names`);
  const who = await top().locator('.wa-quote-who').allInnerTexts();
  check(who.includes('Rashid') && who.includes('Вы'), `${tag}: an answer in a group says whom (${who.join(', ')})`);
  check(/участник/.test(await page.locator('.wa-head-line').last().innerText()), `${tag}: who is in the group — under its name`);
  const g = await wide();
  check(g.over <= 0 && !g.out, `${tag}: nothing in the group is wider than it`);
  await snap('5-group');
  check(!errors.length, `${tag}: no errors in the console ${errors[0] ?? ''}`);
  await ctx.close();
}

(async () => {
  const browser = await launch();
  for (const scheme of (process.env.SCHEMES || 'light,dark').split(',')) for (const where of ['phone', 'desk']) {
    try {
      await run(browser, where, scheme);
    } catch (e) {
      check(false, `${where} ${scheme}: ${e.message.split('\n').slice(0, 3).join(' ')}`);
    }
  }
  await browser.close();
  console.log(failed ? `V183 E2E: ${failed} FAILED` : 'V183 E2E OK');
  process.exit(failed ? 1 : 0);
})();
