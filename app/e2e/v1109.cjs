const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.109 — «Приложение владельца» in the manager's app (the owner's own app — e2e/owner.cjs). The garage's server and its WhatsApp are
 * played in the page (`setOwnerTransport`, `setWaTransport`): nobody's link is made, nothing is sent anywhere; every name is invented.
 * On an iPhone 12 and a PC 1440×900:
 * - «Money Tracker» → «Владельцу»: before the link — what it is, who the owner is; «Создать ссылку» — the link, «Отправить владельцу»;
 * - sent: the owner's chat picked once — the message waits in «Проверить и отправить» with the link in it, the boss's reports stay off;
 * - the phones it is on; one taken off; an operation whose kind is a guess — «Проверьте операции», opening the tracker on them;
 * - «Отключить» — off, «Отменить» — on again; «Новая ссылка» — asked, another key;
 * - nothing wider than the screen.
 * Shots — test-results/v1109/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v1109.cjs   (DARK=1, LANG_UI=en)
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1109');
fs.mkdirSync(OUT, { recursive: true });
const TAG = `${process.env.DARK ? 'dark-' : ''}${process.env.LANG_UI ? `${process.env.LANG_UI}-` : ''}`;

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

/** The garage's server in the page: the owner's link and the phones it is on; a WhatsApp with two chats. */
async function playServer(page) {
  await page.evaluate(async () => {
    const { setOwnerTransport } = await import('/src/services/ownerApp.ts');
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const { db } = await import('/src/db/db.ts');
    await db.settings.toCollection().modify((s) => void (s.owner = undefined));
    const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
    let n = 0;
    const s = { link: null, page: 'https://garage.example/owner/', copies: [] };
    const key = () => `InventedOwnerKey${String(++n).padStart(8, '0')}`;
    setOwnerTransport(async (what) => {
      await new Promise((r) => setTimeout(r, 40));
      if (what?.do === 'make') {
        s.link = { key: key(), at: at(0), off: false };
        s.copies = [];
      }
      if (what?.do === 'off') s.link.off = true;
      if (what?.do === 'on') s.link.off = false;
      if (what?.do === 'drop') s.copies = s.copies.filter((c) => c.id !== what.id);
      return structuredClone(s);
    });
    window.__owner = {
      opened: () => {
        s.copies = [
          { id: 'c1', name: 'iPhone', app: true, push: true, at: at(900), seenAt: at(12) },
          { id: 'c2', name: 'Windows', app: false, push: false, at: at(4000), seenAt: at(1700) },
        ];
      },
    };
    const now = Date.now();
    const chats = [
      { id: '971500000777@c.us', name: 'Invented Owner', group: false, phone: '971500000777', unread: 0, t: now, archived: false, pinned: false, muted: false, self: false },
      { id: '971500000778@c.us', name: 'Somebody Else', group: false, phone: '971500000778', unread: 0, t: now - 5000, archived: false, pinned: false, muted: false, self: false },
    ];
    window.__out = [];
    setWaTransport(
      async (p, init) => {
        if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 0, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 2, unread: 0, later: true };
        if (p === 'chats') return { chats, total: 2, unread: 0 };
        if (p === 'messages') return { messages: [], more: false };
        if (p === 'outbox' && init?.method === 'POST') {
          window.__out.push(...init.body.items);
          return { items: init.body.items.map((x) => ({ key: x.key, state: 'queued', chat: x.chat, title: x.title })) };
        }
        if (p === 'outbox') return { items: [], queued: 0, failed: 0, sent: 0 };
        throw new SyncError(404, 'not found');
      },
      () => '',
    );
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const run = async (name, opts) => {
    const check = (ok, what, info) => {
      console.log(`${ok ? 'ok' : 'FAIL'} ${name}: ${what}${ok || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
      if (!ok) errors.push(`${name}: ${what}`);
    };
    const ctx = await browser.newContext({ locale: 'ru-RU', ...opts });
    await ctx.addInitScript(
      ({ dark, lang }) => {
        localStorage.setItem('mygarage.feedback', '0');
        if (dark) localStorage.setItem('mygarage.scheme', 'dark');
        if (lang) localStorage.setItem('mygarage.lang', lang);
      },
      { dark: !!process.env.DARK, lang: process.env.LANG_UI },
    );
    ctx.setDefaultTimeout(8_000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => check(false, `page: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && check(false, `console: ${m.text().slice(0, 200)}`));
    const shot = async (s) => {
      await p.waitForTimeout(350);
      await p.screenshot({ path: path.join(OUT, `${TAG}${name}-${s}.png`) });
      const wide = await p.evaluate(() => {
        const sheet = [...document.querySelectorAll('.mantine-Modal-content')].pop();
        if (!sheet) return [];
        const r = sheet.getBoundingClientRect();
        return [...sheet.querySelectorAll('*')].filter((e) => e.getClientRects().length && (e.getBoundingClientRect().right > r.right + 1 || e.getBoundingClientRect().left < r.left - 1)).map((e) => e.className || e.tagName).slice(0, 4);
      });
      check(!wide.length, `${s}: nothing out of the sheet`, wide);
    };
    await p.goto(BASE + '#/money');
    await p.waitForTimeout(1200);
    await playServer(p);
    // An operation whose kind the app only guesses: a few fils «received» to even the cash.
    await p.evaluate(async () => {
      const { addIncome } = await import('/src/services/ledger.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      await addIncome({ date: dubaiDate(), amountFils: 45, category: 'other', method: 'cash', note: 'V1109 even' });
      location.hash = '#/money/tracker';
    });
    const open = p.locator('[data-owner-app-open]:visible');
    await open.waitFor();
    await p.waitForTimeout(600);
    if (name === 'pc') await shot('0-tracker');
    await open.click();
    const sheet = p.locator('[data-owner-app]');
    await p.locator('[data-owner-app="new"]').waitFor();
    check((await sheet.locator('.list-row').count()) === 1, 'before the link: who the owner is — asked');
    await shot('1-new');
    await p.locator('[data-owner-app-make]').click();
    await p.locator('[data-owner-app="on"]').waitFor();
    check((await p.locator('[data-owner-app-copies="0"]').count()) === 1, 'the link is made: not opened yet');
    await p.evaluate(() => window.__owner.opened());
    await p.locator('[data-owner-app-copies="2"]').waitFor({ timeout: 14_000 });
    check(true, 'the phones it is on come by themselves');
    await p.evaluate(async () => {
      const { saveOwner } = await import('/src/services/finance.ts');
      await saveOwner({ name: 'Invented Owner', categories: [] });
    });
    await shot('2-on');
    // Who the owner is is said: the operation that waits for a word comes in its place.
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
    await open.click();
    const wait = sheet.locator('.list-row', { hasText: /· 1$|· 1\D/ }).filter({ hasText: /Проверьте операции|Check the operations/ });
    await wait.waitFor();
    check(true, 'one operation waits for a word');
    await shot('3-check');
    await p.locator('[data-owner-app-send]').click();
    const pick = p.locator('.mantine-Modal-content').last();
    await pick.getByText('Invented Owner').first().click();
    await p.waitForTimeout(300);
    const confirm = pick.locator('button', { hasText: /Выбрать|Этот чат|This|Pick|Choose/ }).last();
    if (await confirm.count()) await confirm.click();
    const words = p.locator('[data-wa-ask]').first();
    await words.waitFor();
    await shot('4-to-send');
    const text = await p.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const st = await db.settings.toCollection().first();
      return { boss: st.waAuto?.boss, page: document.body.innerText.includes('garage.example/owner/#InventedOwnerKey00000001') || [...document.querySelectorAll('textarea')].some((x) => x.value.includes('garage.example/owner/#InventedOwnerKey00000001')) };
    });
    check(text.page, 'the message with the link waits in «Проверить и отправить»');
    check(text.boss?.to?.name === 'Invented Owner' && text.boss?.on === false, 'the chat is remembered, its reports stay off', text.boss);
    check((await p.evaluate(() => window.__out.length)) === 0, 'nothing has gone by itself');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
    await open.click();
    await p.locator('[data-owner-app="on"]').waitFor();
    await p.locator('[data-owner-app-off]').click();
    await p.locator('[data-owner-app="off"]').waitFor();
    await shot('5-off');
    await p.locator('.mantine-Notifications-root button', { hasText: /Отменить|Undo/ }).first().click();
    await p.locator('[data-owner-app="on"]').waitFor();
    check(true, 'turned off, «Отменить» — on again');
    await p.locator('[data-owner-app-anew]').click();
    const ask = p.locator('.mantine-Modal-content', { hasText: /Сделать новую ссылку|Make a new link/ });
    await ask.locator('button', { hasText: /Новая ссылка|New link/ }).last().click();
    await p.waitForFunction(() => document.querySelector('[data-owner-app] a')?.getAttribute('href')?.endsWith('InventedOwnerKey00000002'));
    check(true, 'a new link: another key, the phones start again');
    await p.waitForTimeout(500);
    await wait.click();
    await p.waitForTimeout(700);
    check(/p=custom/.test(p.url()) && /tab=overview/.test(p.url()), 'the operations to look at — on the tracker', p.url());
    // (v1.162: folded there otherwise; asked for — open, in sight.)
    await p.waitForTimeout(900);
    const asked = await p.evaluate(() => [...document.querySelectorAll('[data-fin-proposals]')].filter((x) => x.offsetParent).map((x) => { const r = x.getBoundingClientRect(); return [x.querySelector('[data-fin-proposals-open]').getAttribute('aria-expanded'), r.top > 0 && r.top < innerHeight - 100]; }));
    check(asked.length === 1 && asked[0][0] === 'true' && asked[0][1], 'the operations themselves — open, in sight', asked);
    await p.screenshot({ path: path.join(OUT, `${TAG}${name}-6-check.png`) });
    await ctx.close();
  };
  const only = process.env.ONLY;
  const go = async (name, o) => (only && only !== name) || (await run1(name, o));
  const run1 = (name, o) => run(name, o).catch((e) => (errors.push(`${name}: ${e.message}`), console.log('FAIL', name, e.message.split('\n').slice(0, 4).join(' '), (e.stack.match(/v1109\.cjs:\d+/g) ?? []).slice(0, 2).join(' '))));
  await go('phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await go('pc', { viewport: { width: 1440, height: 900 } });
  await browser.close();
  console.log(errors.length ? `\n${errors.length} FAILED:\n${errors.join('\n')}` : '\nall good');
  process.exit(errors.length ? 1 : 0);
})();
