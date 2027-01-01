const { chromium } = require('playwright');
// Behaviour checks of the phone navigation stack: push slides the new screen in over the old one,
// "Back" and the edge swipe return to the very same previous screen (state and scroll kept), a short
// swipe springs back, tab switches cross-fade, the tab bar never moves, the keyboard hides it, and
// the document itself never scrolls.
// Usage: start the dev server (npm run dev -- --port 5173), then: node e2e/motion.cjs
const BASE = process.env.BASE_URL || 'http://localhost:5173/';

async function launchBrowser() {
  for (const channel of ['chromium', 'chrome', 'msedge']) {
    try {
      return await chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

const fails = [];
const check = (name, ok, detail) => {
  console.log(ok ? 'OK  ' : 'FAIL', name, ok ? '' : JSON.stringify(detail));
  if (!ok) fails.push(name);
};

(async () => {
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ru-RU' });
  await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text().slice(0, 300)));

  await page.goto(BASE + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  // The demo is written for a few seconds: nothing below may race it (cards moving, the journal growing).
  await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 20000 });
  // The board is one compact row per car: a few more cars make it longer than the screen.
  await page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    for (let k = 0; k < 9; k++) await checkIn({ plate: { emirate: 'DXB', code: 'M', number: String(40000 + k) }, make: 'Toyota', model: 'Yaris', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
  });
  await page.goto(BASE + '#/');
  await page.waitForTimeout(1200);

  const screens = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.stack > .screen')].map((s) => ({
        role: s.dataset.role,
        title: s.querySelector('.large-title')?.textContent?.trim().slice(0, 24),
        x: Math.round(s.getBoundingClientRect().left),
        vis: getComputedStyle(s).visibility,
      })),
    );
  const tabBarY = () => page.evaluate(() => Math.round(document.querySelector('.tab-bar-wrap').getBoundingClientRect().top));
  const docScroll = () => page.evaluate(() => ({ y: window.scrollY, h: document.scrollingElement.scrollHeight, vh: innerHeight }));

  // The board's cars as they stand, by plate; and how much the journal holds (a look writes nothing).
  const rows = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.stack > .screen[data-role="top"] .job-row')].map((c) => {
        const r = c.getBoundingClientRect();
        return { plate: (c.querySelector('[class*="plate"]')?.textContent || '').replace(/\s+/g, ' ').trim(), top: Math.round(r.top), bottom: Math.round(r.bottom) };
      }),
    );
  const inView = async () => (await rows()).filter((r) => r.bottom > 120 && r.top < 700).map((r) => r.plate);
  const journal = () => page.evaluate(async () => (await import('/src/db/db.ts')).db.events.count());
  // A finger (CDP touches), as on the phone — with a mouse click Chromium anchored the scroll elsewhere, and the
  // jump of the board after "Back" did not show.
  const fingerCdp = await ctx.newCDPSession(page);
  const fingerTap = async (x, y) => {
    await fingerCdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(60);
    await fingerCdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const tapRow = (r) => fingerTap(195, Math.round((r.top + r.bottom) / 2));
  const tapBack = async () => {
    const b = await page.locator('.screen[data-role="top"] .nav-back').boundingBox();
    await fingerTap(Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2));
  };

  // 1. Board scrolled down, then open a job: the new screen slides in from the right.
  await page.evaluate(() => document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTo(0, 420));
  await page.waitForTimeout(200);
  const barBefore = await tabBarY();
  const before = await rows();
  // One of the cars just checked in, in the middle of the screen — set a step behind its facts (as an older job,
  // or one moved by hand, can stand): the job screen used to "fix" such a stage on every opening.
  const fresh = before.findIndex((r) => r.plate.includes('M4000') && r.top > 160 && r.bottom < 700);
  check('push: a fresh job in the middle of the screen', fresh >= 0, before);
  const lookAt = before[fresh >= 0 ? fresh : before.findIndex((r) => r.top > 160 && r.bottom < 700)];
  await page.evaluate(async (n) => {
    const { db } = await import('/src/db/db.ts');
    const v = (await db.vehicles.toArray()).find((x) => x.plate.number === n);
    const o = v && (await db.orders.where('vehicleId').equals(v.id).first());
    if (o) await db.orders.update(o.id, { stage: 'intake' });
  }, lookAt.plate.replace(/\D/g, '').slice(-5));
  await page.waitForTimeout(300);
  const rowsBefore = (await rows()).map((r) => r.plate);
  const journalBefore = await journal();
  await tapRow(lookAt);
  const mid = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const xs = [];
        const t0 = performance.now();
        const tick = () => {
          const top = document.querySelector('.stack > .screen[data-role="top"]');
          xs.push(Math.round(top.getBoundingClientRect().left));
          if (performance.now() - t0 < 900) requestAnimationFrame(tick);
          else resolve(xs);
        };
        tick();
      }),
  );
  check('push: new screen slides in from the right', mid.some((x) => x > 100) && mid[mid.length - 1] === 0, mid);
  await page.waitForTimeout(200);
  // Where the board was when the job opened.
  const boardScroll = await page.evaluate(() => Math.round(document.querySelector('.stack > .screen[data-role="below"] .screen-scroll').scrollTop));
  const afterPush = await screens();
  check('push: board stays mounted underneath, hidden', afterPush.length === 2 && afterPush[0].role === 'below' && afterPush[0].vis === 'hidden' && afterPush[1].role === 'top', afterPush);
  check('push: tab bar did not move', (await tabBarY()) === barBefore, { barBefore, now: await tabBarY() });

  // 2. Back button: the board returns at the same scroll position, without reloading.
  await tapBack();
  await page.waitForTimeout(700);
  const back = await page.evaluate(() => ({
    hash: location.hash,
    scroll: Math.round(document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTop),
    title: document.querySelector('.screen[data-role="top"] .large-title')?.textContent,
    leaving: document.querySelectorAll('.stack > .screen[data-role="out"]').length,
  }));
  // The same place to the pixel (no scroll anchoring on screens: an iPhone list keeps its offset).
  check('back: board again, scroll position kept', back.hash === '#/' && /^Все машины/.test(back.title) && back.leaving === 0 && boardScroll > 50 && Math.abs(back.scroll - boardScroll) <= 2, { ...back, boardScroll });
  // Opening a job is only a look: its stage, its journal and its place on the board stay as they were.
  const rowsAfter = (await rows()).map((r) => r.plate);
  const journalAfter = await journal();
  // (v0.81: an opened job comes first on the board — remembered on the device, nothing of the job written.)
  const lookedFirst = [lookAt.plate, ...rowsBefore.filter((p) => p !== lookAt.plate)];
  check('back: a look changed nothing but its place (first on the board, v0.81), no journal entry', journalAfter === journalBefore && rowsAfter.join('|') === lookedFirst.join('|'), { journalBefore, journalAfter, rowsBefore: rowsBefore.slice(0, 4), rowsAfter: rowsAfter.slice(0, 4) });

  // 2b. A job that did change goes on top of the board; the board stays where it was (the scroll does not
  // follow the card up): the cards that were in view are still in view.
  // The card on top of the board (by plate), waited for instead of a fixed pause.
  const firstPlateIs = (p, on = page) =>
    on
      .waitForFunction((want) => location.hash === '#/' && (document.querySelector('.stack > .screen[data-role="top"] .job-row [class*="plate"]')?.textContent || '').replace(/\s+/g, ' ').trim() === want, p, { timeout: 5000 })
      .then(() => on.waitForTimeout(150))
      .catch(() => undefined);
  const seen = await rows();
  const mid2 = seen.findIndex((r) => r.top > 260 && r.bottom < 620);
  if (mid2 < 0) check('back after a change: the job on top, the board where it was', false, { noCardMidScreen: seen });
  else {
    const changedPlate = seen[mid2].plate;
    const viewBefore = await inView();
    const scrollBefore = await page.evaluate(() => Math.round(document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTop));
    await tapRow(seen[mid2]);
    await page.waitForFunction(() => /^#\/orders\/[^/]+$/.test(location.hash), null, { timeout: 5000 });
    await page.evaluate(async () => {
      const id = location.hash.match(/orders\/([^/?]+)/)[1];
      const { updateOrder } = await import('/src/services/orders.ts');
      await updateOrder(id, { complaint: 'Knock from the front left' });
    });
    await page.waitForTimeout(300);
    await tapBack();
    await firstPlateIs(changedPlate);
    const changed = { scroll: await page.evaluate(() => Math.round(document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTop)), first: (await rows())[0]?.plate, view: await inView() };
    const stayed = viewBefore.filter((p) => p !== changedPlate);
    check(
      'back after a change: the job on top, the board where it was',
      changed.first === changedPlate && Math.abs(changed.scroll - scrollBefore) <= 2 && stayed.every((p) => changed.view.includes(p)),
      { mid2, changedPlate, scrollBefore, ...changed, viewBefore },
    );
  }

  // 2c. The same on a long board (24 cars, deep down): a card from the middle goes on top, and React moves every
  // card above it — Chromium's scroll anchoring lost its card and took the board up to its top (2000 → 64).
  {
    const dc = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ru-RU' });
    await dc.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
    const dp = await dc.newPage();
    dp.on('pageerror', (e) => errors.push('pageerror (long board): ' + e.message));
    await dp.goto(BASE + '#/');
    await dp.locator('.screen[data-role="top"] .large-title').first().waitFor();
    await dp.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      for (let k = 0; k < 24; k++) await checkIn({ plate: { emirate: 'DXB', code: 'M', number: String(50000 + k) }, make: 'Toyota', model: 'Yaris', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    });
    // v1.13: the phone's board draws the cards in view first (10), the next ones as its scroll nears the end.
    await dp.waitForFunction(() => document.querySelectorAll('.stack > .screen[data-role="top"] .job-row').length >= 10, null, { timeout: 10000 });
    for (let k = 0; k < 8 && (await dp.evaluate(() => document.querySelectorAll('.stack > .screen[data-role="top"] .job-row').length)) < 24; k++) {
      await dp.evaluate(() => { const s = document.querySelector('.stack > .screen[data-role="top"] .screen-scroll'); s.scrollTo(0, s.scrollHeight); });
      await dp.waitForTimeout(300);
    }
    await dp.waitForFunction(() => document.querySelectorAll('.stack > .screen[data-role="top"] .job-row').length >= 24, null, { timeout: 10000 });
    await dp.waitForTimeout(300);
    const dcdp = await dc.newCDPSession(dp);
    const dtap = async (x, y) => {
      await dcdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await dp.waitForTimeout(60);
      await dcdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const scrollOf = () => dp.evaluate(() => Math.round(document.querySelector('.stack > .screen[data-role="top"] .screen-scroll').scrollTop));
    await dp.evaluate(() => document.querySelector('.stack > .screen[data-role="top"] .screen-scroll').scrollTo(0, 2000));
    await dp.waitForTimeout(400);
    const deepBefore = await scrollOf();
    const card = await dp.evaluate(() => {
      const c = [...document.querySelectorAll('.stack > .screen[data-role="top"] .job-row')].find((e) => { const r = e.getBoundingClientRect(); return r.top > 260 && r.bottom < 640; });
      const r = c.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), plate: (c.querySelector('[class*="plate"]')?.textContent || '').trim() };
    });
    await dtap(card.x, card.y);
    await dp.waitForFunction(() => /^#\/orders\/[^/]+$/.test(location.hash), null, { timeout: 5000 });
    await dp.evaluate(async () => {
      const id = location.hash.match(/orders\/([^/?]+)/)[1];
      const { updateOrder } = await import('/src/services/orders.ts');
      await updateOrder(id, { complaint: 'Knock from the front left' });
    });
    await dp.waitForTimeout(300);
    const nb = await dp.locator('.screen[data-role="top"] .nav-back').boundingBox();
    await dtap(Math.round(nb.x + nb.width / 2), Math.round(nb.y + nb.height / 2));
    await firstPlateIs(card.plate.replace(/\s+/g, ' ').trim(), dp);
    const deep = { before: deepBefore, after: await scrollOf(), first: await dp.evaluate(() => (document.querySelector('.stack > .screen[data-role="top"] .job-row [class*="plate"]')?.textContent || '').trim()), card: card.plate };
    check('long board: a changed card goes on top, the board stays deep down', deep.before > 1000 && Math.abs(deep.after - deep.before) <= 2 && deep.first === deep.card, deep);
    await dc.close();
  }

  // 3. Edge swipe: the previous screen is visible under the finger and becomes the screen.
  await page.locator('.screen[data-role="top"] .job-row').first().click();
  await page.waitForTimeout(800);
  const swipe = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const root = document.querySelector('.stack');
        const touch = (type, x, y) => {
          const t = new Touch({ identifier: 7, target: root, clientX: x, clientY: y, pageX: x, pageY: y });
          root.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true, cancelable: true }));
        };
        touch('touchstart', 6, 420);
        let x = 6;
        const during = {};
        const step = () => {
          x += 30;
          touch('touchmove', x, 421);
          if (x >= 156 && !during.prev) {
            const prev = document.querySelector('.stack > .screen[data-role="below"]');
            const top = document.querySelector('.stack > .screen[data-role="top"]');
            during.prev = { vis: getComputedStyle(prev).visibility, left: Math.round(prev.getBoundingClientRect().left), title: prev.querySelector('.large-title')?.textContent };
            during.top = Math.round(top.getBoundingClientRect().left);
          }
          if (x < 230) requestAnimationFrame(step);
          else {
            touch('touchend', x, 421);
            setTimeout(
              () =>
                resolve({
                  during,
                  hash: location.hash,
                  title: document.querySelector('.stack > .screen[data-role="top"] .large-title')?.textContent,
                  leaving: document.querySelectorAll('.stack > .screen[data-role="out"]').length,
                }),
              900,
            );
          }
        };
        requestAnimationFrame(step);
      }),
  );
  check('swipe: previous screen shows under the finger', swipe.during.prev && swipe.during.prev.vis === 'visible' && swipe.during.prev.left < 0 && swipe.during.top > 100, swipe.during);
  check('swipe: lands on the board', swipe.hash === '#/' && /^Все машины/.test(swipe.title) && swipe.leaving === 0, swipe);

  // 4. A short swipe springs back.
  await page.locator('.screen[data-role="top"] .job-row').first().click();
  await page.waitForTimeout(800);
  const orderHash = await page.evaluate(() => location.hash);
  const short = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const root = document.querySelector('.stack');
        const touch = (type, x, y) => {
          const t = new Touch({ identifier: 8, target: root, clientX: x, clientY: y, pageX: x, pageY: y });
          root.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true, cancelable: true }));
        };
        touch('touchstart', 6, 400);
        setTimeout(() => touch('touchmove', 30, 401), 60);
        setTimeout(() => touch('touchmove', 70, 402), 160);
        setTimeout(() => touch('touchend', 70, 402), 400);
        setTimeout(() => {
          const top = document.querySelector('.stack > .screen[data-role="top"]');
          const prev = document.querySelector('.stack > .screen[data-role="below"]');
          resolve({ hash: location.hash, left: Math.round(top.getBoundingClientRect().left), prevVis: prev && getComputedStyle(prev).visibility });
        }, 1100);
      }),
  );
  check('short swipe: springs back, stays', short.hash === orderHash && short.left === 0 && short.prevVis === 'hidden', short);

  // 5. A job has the whole screen (v0.80): the tab capsule is away, «＋» stays.
  const jobBar = await page.evaluate(() => ({
    bar: getComputedStyle(document.querySelector('.tab-bar')).opacity,
    plus: getComputedStyle(document.querySelector('.tab-plus')).visibility !== 'hidden' && document.querySelector('.tab-plus').getBoundingClientRect().height > 0,
  }));
  check('job: the tab bar is away, «＋» stays', jobBar.bar === '0' && jobBar.plus, jobBar);
  await page.goBack();
  await page.waitForTimeout(700);

  // Tab switch: a cross-fade, a fresh stack.
  await page.locator('.tab-bar button', { hasText: 'Деньги' }).click();
  await page.waitForTimeout(500);
  const tab = await page.evaluate(() => ({ hash: location.hash, screens: document.querySelectorAll('.stack > .screen').length }));
  check('tab: money, one screen', tab.hash.startsWith('#/money') && tab.screens === 1, tab);

  // 6. New job: presented from the bottom, the tab bar steps away, the keyboard field is focused.
  // (v1.108: a tap on the big button is the camera — the job typed by hand is among its actions, here by a right click)
  await page.locator('.tab-plus').click({ button: 'right' });
  await page.locator('.quick-item[data-quick="order"]').click();
  const present = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const ys = [];
        const t0 = performance.now();
        const tick = () => {
          const top = document.querySelector('.stack > .screen[data-role="top"]');
          ys.push(Math.round(top.getBoundingClientRect().top));
          if (performance.now() - t0 < 700) requestAnimationFrame(tick);
          else resolve(ys);
        };
        tick();
      }),
  );
  check('new job: rises from the bottom', present.some((y) => y > 200) && present[present.length - 1] === 0, present);
  await page.waitForTimeout(300);
  const barHidden = await page.evaluate(() => getComputedStyle(document.querySelector('.tab-bar-wrap')).transform !== 'none');
  check('new job: tab bar steps away', barHidden, {});

  // 7. The round "×" of "New job": dismissed down to money.
  await page.locator('.screen[data-role="top"] .nav-close').click();
  await page.waitForTimeout(700);
  check('new job: dismissed back to money', (await page.evaluate(() => location.hash)).startsWith('#/money'), {});

  // 8. The document never scrolls; the board scrolls inside its screen.
  await page.locator('.tab-bar button', { hasText: 'Доска' }).click();
  await page.waitForTimeout(500);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(400);
  const ds = await docScroll();
  check('document never scrolls', ds.y === 0, ds);
  check('tab bar at the bottom edge', (await tabBarY()) >= 844 - 50 - 40, { y: await tabBarY() });

  // 9. Deep link: "Back" with nothing behind goes to the board (as a pop).
  await page.goto(BASE + orderHash);
  await page.waitForTimeout(1000);
  await page.locator('.screen[data-role="top"] .nav-back').click();
  await page.waitForTimeout(700);
  check('deep link back: board', (await page.evaluate(() => location.hash)) === '#/', {});

  // 10. Horizontal overflow: nothing wider than the screen on the main screens.
  const wide = [];
  // (v0.22: the money book's cash card with the month, the report, the workshop's notes, the Data tab.)
  for (const h of ['#/', '#/search?q=' + encodeURIComponent('масло'), '#/money', '#/money?tab=book', '#/money/tracker', '#/more', '#/notes', '#/customers', '#/settings', '#/settings?tab=data', '#/orders/new', orderHash, orderHash + '?tab=work']) {
    await page.goto(BASE + h);
    await page.waitForTimeout(700);
    const w = await page.evaluate(() => {
      const s = document.querySelector('.screen[data-role="top"] .screen-scroll');
      return { sw: s.scrollWidth, cw: s.clientWidth, doc: document.documentElement.scrollWidth, vw: innerWidth };
    });
    if (w.sw > w.cw + 1 || w.doc > w.vw + 1) wide.push({ h, ...w });
  }
  check('no horizontal overflow', wide.length === 0, wide);

  // 12. The tab bar under the finger (real touches through CDP, as a finger does them): the lens is
  //     under the finger at every move — slow, a pause, back again; only the tab where the finger lets
  //     go opens, once; a fast sweep opens only its last tab; a cancelled or abandoned slide opens
  //     nothing; a press catches the lens mid-flight; a tap is still a tap.
  await page.goto(BASE + '#/');
  await page.waitForTimeout(900);
  // Three tabs, as on the garage's phone (v0.81 took «Поиск» out of the bar, v1.108 — «Ещё»; WhatsApp is there while the garage's
  // server is — played here): Доска · Деньги · WhatsApp. Below, «search» stands for Деньги, «money» for WhatsApp.
  await page.evaluate(async () => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const status = { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
    setWaTransport(async (p) => (p === 'status' ? status : p === 'chats' ? { chats: [], total: 0, unread: 0 } : p === 'messages' ? { messages: [], more: false } : p === 'outbox' ? { items: [] } : { ok: true }), () => '');
    location.hash = '#/customers';
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => (location.hash = '#/'));
  await page.waitForTimeout(900);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
  const lensX = () => page.evaluate(() => { const r = document.querySelector('.tab-lens').getBoundingClientRect(); return Math.round(r.left + r.width / 2); });
  const [tBoard, tSearch, tMoney] = await page.evaluate(() => [...document.querySelectorAll('.tab-bar button[data-href]')].map((b) => { const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }));
  const ty = tBoard.y;
  await page.evaluate(() => {
    window.__routes = [];
    const push = history.pushState.bind(history);
    history.pushState = (a, b, c) => { push(a, b, c); window.__routes.push(location.hash); };
    addEventListener('pointerdown', () => { const r = document.querySelector('.tab-lens').getBoundingClientRect(); window.__atPress = Math.round(r.left + r.width / 2); }, { capture: true });
  });
  const routes = async () => page.evaluate(() => window.__routes.splice(0));
  /** Slide in small steps; after the 8 px slop, how far the lens was from the finger at worst. */
  const glide = async (from, to, ms, y = ty) => {
    const steps = Math.max(2, Math.round(ms / 16));
    let worst = 0;
    for (let i = 1; i <= steps; i++) {
      const x = Math.round(from + ((to - from) * i) / steps);
      await touch('touchMove', x, y);
      await page.waitForTimeout(ms / steps);
      worst = Math.max(worst, Math.abs((await lensX()) - x));
    }
    return worst;
  };
  await touch('touchStart', tBoard.x, ty);
  await touch('touchMove', tBoard.x + 10, ty);
  // The 8 px the finger moved before it was a slide melt away in ~200 ms; from then on the lens is the finger.
  const catchUp = await glide(tBoard.x + 10, tBoard.x + 30, 250);
  const slowGap = await glide(tBoard.x + 30, tMoney.x, 800);
  const between = Math.round((tSearch.x + tMoney.x) / 2);
  const backGap = await glide(tMoney.x, between, 250);
  await page.waitForTimeout(450);
  const pauseGap = Math.abs((await lensX()) - between);
  const reverseGap = await glide(between, tSearch.x, 300);
  const midRoutes = await routes();
  await touch('touchEnd');
  await page.waitForTimeout(800);
  const slow = { catchUp, slowGap, backGap, pauseGap, reverseGap, midRoutes, routes: await routes(), lens: await lensX(), search: tSearch.x };
  check('tab bar: lens under the finger (slow, pause, back), nothing opens mid-slide', catchUp <= 12 && slowGap <= 1 && backGap <= 1 && pauseGap <= 1 && reverseGap <= 1 && midRoutes.length === 0, slow);
  check('tab bar: release opens only that tab, once; lens settles on it', slow.routes.join() === '#/money' && Math.abs(slow.lens - tSearch.x) <= 1, slow);

  await touch('touchStart', tSearch.x, ty);
  await glide(tSearch.x, tBoard.x, 100);
  await glide(tBoard.x, tMoney.x, 120);
  await touch('touchEnd');
  await page.waitForTimeout(800);
  const fast = { routes: await routes(), lens: await lensX(), money: tMoney.x };
  check('tab bar: a fast sweep opens only the tab of release', fast.routes.join() === '#/whatsapp' && Math.abs(fast.lens - tMoney.x) <= 1, fast);

  await touch('touchStart', tMoney.x, ty);
  await glide(tMoney.x, tBoard.x, 300);
  await touch('touchCancel');
  await page.waitForTimeout(800);
  const cancelled = { routes: await routes(), lens: await lensX(), hash: await page.evaluate(() => location.hash) };
  check('tab bar: a cancelled slide opens nothing, the lens goes home', cancelled.routes.length === 0 && cancelled.hash === '#/whatsapp' && Math.abs(cancelled.lens - tMoney.x) <= 1, cancelled);

  await touch('touchStart', tMoney.x, ty);
  await glide(tMoney.x, tBoard.x, 250);
  await glide(tBoard.x, tBoard.x, 32, ty - 170);
  await touch('touchEnd');
  await page.waitForTimeout(800);
  const abandoned = { routes: await routes(), lens: await lensX() };
  check('tab bar: let go far off the bar — nothing opens', abandoned.routes.length === 0 && Math.abs(abandoned.lens - tMoney.x) <= 1, abandoned);

  await touch('touchStart', tBoard.x, ty);
  await touch('touchEnd');
  await page.waitForTimeout(50);
  const flying = await lensX();
  await touch('touchStart', flying, ty);
  await page.waitForTimeout(60);
  const caught = { flying, atPress: await page.evaluate(() => window.__atPress), held: await lensX() };
  await page.waitForTimeout(120);
  caught.stillHeld = await lensX();
  await glide(flying, tMoney.x, 300);
  caught.endGap = Math.abs((await lensX()) - tMoney.x);
  await touch('touchEnd');
  await page.waitForTimeout(800);
  Object.assign(caught, { offset: caught.atPress - flying, routes: await routes(), lens: await lensX() });
  // Motion fixes the lens at its own frame time: at most a frame of travel (a few px) past where the finger met it.
  check('tab bar: a press catches the lens mid-flight and holds it', flying > tBoard.x + 10 && flying < tMoney.x - 10 && Math.abs(caught.held - caught.atPress) <= 4 && Math.abs(caught.stillHeld - caught.held) <= 0.5, caught);
  check('tab bar: the caught lens comes under the finger and follows; the release tab opens', caught.endGap <= 1 && caught.routes.join() === '#/,#/whatsapp' && Math.abs(caught.lens - tMoney.x) <= 1, caught);

  await touch('touchStart', tSearch.x, ty);
  await touch('touchMove', tSearch.x + 4, ty);
  await touch('touchEnd');
  await page.waitForTimeout(700);
  const tap = { routes: await routes(), lens: await lensX() };
  check('tab bar: a tap (under the slop) still opens its tab', tap.routes.join() === '#/money' && Math.abs(tap.lens - tSearch.x) <= 1, tap);

  // A quick flick, then a tap at once: Chrome must not take the flick for a fling and swallow the tap.
  await touch('touchStart', tSearch.x, ty);
  for (const x of [tSearch.x - 25, tSearch.x - 50, tBoard.x]) {
    await touch('touchMove', x, ty);
    await page.waitForTimeout(8);
  }
  await touch('touchEnd');
  await page.waitForTimeout(200);
  await touch('touchStart', tMoney.x, ty);
  await touch('touchEnd');
  await page.waitForTimeout(600);
  const flickTap = { routes: await routes() };
  check('tab bar: a tap right after a quick flick is not swallowed', flickTap.routes.join() === '#/,#/whatsapp', flickTap);

  // Pressed on the lens but off its centre, then a slow slide: it centres under the finger (the tint,
  // the lens and the tab that opens agree).
  const lensNow = await lensX();
  await touch('touchStart', lensNow + 30, ty);
  const offCentreCatch = await glide(lensNow + 30, lensNow + 10, 220);
  const offCentre = { catch: offCentreCatch, gap: await glide(lensNow + 10, tBoard.x, 500) };
  offCentre.tinted = await page.evaluate(() => document.querySelector('.tab-bar button[data-hover]')?.dataset.href);
  await touch('touchEnd');
  await page.waitForTimeout(800);
  Object.assign(offCentre, { routes: await routes(), lens: await lensX() });
  check('tab bar: pressed off the lens centre — it comes under the finger, the tab under both opens', offCentre.gap <= 2 && offCentre.tinted === '/' && offCentre.routes.join() === '#/' && Math.abs(offCentre.lens - tBoard.x) <= 1, offCentre);

  // Pressed on another tab (not the lens), then a slide: the lens comes to the finger and stays under it.
  await touch('touchStart', tMoney.x, ty);
  await glide(tMoney.x, tMoney.x - 40, 220);
  const offLens = { gap: await glide(tMoney.x - 40, tSearch.x, 500) };
  await touch('touchEnd');
  await page.waitForTimeout(800);
  Object.assign(offLens, { routes: await routes(), lens: await lensX() });
  check('tab bar: pressed off the lens — it comes under the finger and follows', offLens.gap <= 1 && offLens.routes.join() === '#/money' && Math.abs(offLens.lens - tSearch.x) <= 1, offLens);

  // A form with unsaved edits: a slide to another tab asks first, as a tapped tab does; nothing opens until "Leave". (Opened from
  // «Деньги»: a screen that is no tab keeps the lens on the tab it was opened from.)
  // design/calm: on a phone «Настройки» is a list of sections — the garage's own one has the form.
  await page.evaluate(() => (location.hash = '#/settings?tab=business'));
  await page.waitForTimeout(900);
  await page.locator('.screen[data-role="top"] input:not([type]), .screen[data-role="top"] input[type="text"]').first().fill('Garage edited');
  await page.waitForTimeout(300);
  await routes();
  await touch('touchStart', tBoard.x, ty);
  await glide(tBoard.x, tMoney.x, 400);
  await touch('touchEnd');
  await page.waitForTimeout(700);
  const unsaved = { asked: await page.getByText('Уйти без сохранения?').isVisible(), routes: (await routes()).filter((r) => !r.startsWith('#/settings')), lens: await lensX(), hash: await page.evaluate(() => location.hash) };
  check('tab bar: a slide with unsaved edits asks first, opens nothing', unsaved.asked && unsaved.routes.length === 0 && unsaved.hash.startsWith('#/settings') && Math.abs(unsaved.lens - tSearch.x) <= 1, unsaved);
  await page.getByRole('button', { name: 'Уйти', exact: true }).click();
  await page.waitForTimeout(700);
  const left = { routes: await routes(), lens: await lensX() };
  check('tab bar: "Leave" then opens the tab of the slide', left.routes.join() === '#/whatsapp' && Math.abs(left.lens - tMoney.x) <= 1, left);

  // Reduce Motion: no spring, no swell — a short plain settle (≤150 ms); the finger still drags the lens 1:1.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await touch('touchStart', tSearch.x, ty);
  await touch('touchEnd');
  await page.waitForTimeout(250);
  const rm = { tapLens: await lensX() };
  await touch('touchStart', tSearch.x, ty);
  await glide(tSearch.x, tSearch.x + 30, 250);
  rm.gap = await glide(tSearch.x + 30, tMoney.x, 400);
  rm.scale = await page.evaluate(() => { const r = document.querySelector('.tab-lens').getBoundingClientRect(); const b = document.querySelector('.tab-bar').getBoundingClientRect(); return Math.round((r.height / (b.height - 4)) * 100) / 100; });
  await touch('touchEnd');
  await page.waitForTimeout(250);
  Object.assign(rm, { releaseLens: await lensX(), routes: await routes() });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  check('tab bar: Reduce Motion — short settle, no swell, still follows the finger', Math.abs(rm.tapLens - tSearch.x) <= 1 && rm.scale === 1 && rm.gap <= 1 && Math.abs(rm.releaseLens - tMoney.x) <= 1 && rm.routes.join() === '#/money,#/whatsapp', rm);

  // A second tap while the lens is still flying bends its path at the speed it has (no stop-and-go): a frame or
  // two after the new aim it moves at least as fast as before it (a stop would start again from ~0 px a frame).
  await touch('touchStart', tBoard.x, ty);
  await touch('touchEnd');
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    window.__track = [];
    const l = document.querySelector('.tab-lens');
    const t0 = performance.now();
    const tick = () => {
      const r = l.getBoundingClientRect();
      window.__track.push([performance.now() - t0, r.left + r.width / 2]);
      if (performance.now() - t0 < 900) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    addEventListener('pointerdown', () => (window.__second = performance.now() - t0), { capture: true });
  });
  await touch('touchStart', tSearch.x, ty);
  await touch('touchEnd');
  await page.waitForTimeout(90);
  await page.evaluate(() => (window.__second = undefined));
  await touch('touchStart', tMoney.x, ty);
  await touch('touchEnd');
  await page.waitForTimeout(900);
  const bend = await page.evaluate(() => {
    const at = window.__second;
    const after = window.__track.filter(([t]) => t >= at).slice(0, 6);
    const steps = after.slice(1).map(([, x], k) => Math.round((x - after[k][1]) * 10) / 10);
    return { at: Math.round(at), steps, end: Math.round(window.__track[window.__track.length - 1][1]) };
  });
  await routes();
  check('tab bar: a second tap mid-flight keeps the lens moving (no stop-and-go)', bend.steps.length >= 5 && (bend.steps[2] + bend.steps[3] + bend.steps[4]) / 3 >= 0.8 * bend.steps[0] && Math.abs(bend.end - tMoney.x) <= 1, bend);

  // A sloppy tap (a few px of slide that never left the tab) on the lit tab from a deeper screen: back to the
  // tab's first screen, as a clean tap does. (A job has no tab bar since v0.80 — Money's payments are deeper here.)
  await touch('touchStart', tSearch.x, ty);
  await touch('touchEnd');
  await page.waitForTimeout(900);
  await page.evaluate(() => (location.hash = '#/money/payments'));
  await page.waitForTimeout(900);
  const deeper = await page.evaluate(() => location.hash);
  await touch('touchStart', tSearch.x - 8, ty);
  await glide(tSearch.x - 8, tSearch.x + 8, 120);
  await touch('touchEnd');
  await page.waitForTimeout(800);
  const sloppy = { deeper, hash: await page.evaluate(() => location.hash) };
  await routes();
  check('tab bar: a sloppy tap on the lit tab goes back to its first screen', sloppy.deeper.startsWith('#/money/payments') && sloppy.hash === '#/money', sloppy);

  // 13. One action per confirmation: two taps on "Accept" before the screen re-renders make one job.
  await page.goto(BASE + '#/orders/new');
  await page.waitForTimeout(800);
  await page.locator('.screen[data-role="top"]').getByLabel('Номер').fill('86420');
  const jobsBefore = await page.evaluate(async () => (await import('/src/db/db.ts')).db.orders.count());
  await page.evaluate(() => {
    const accept = [...document.querySelectorAll('.screen[data-role="top"] button')].find((b) => b.textContent.trim() === 'Принять');
    accept.click();
    accept.click();
  });
  await page.waitForTimeout(1200);
  const twice = { added: (await page.evaluate(async () => (await import('/src/db/db.ts')).db.orders.count())) - jobsBefore, hash: await page.evaluate(() => location.hash) };
  check('double tap on Accept: one job', twice.added === 1 && twice.hash.startsWith('#/orders/'), twice);

  // 14. Double taps along the job's path (a finger, through CDP): the second tap of each lands where the first
  //     one changed what is under the finger — it must do nothing (docs/quality/map.md Q1, Q2, Q4, Q5, Q6).
  // A demo job whose customer has the quote and has not answered (its main button — «Согласен», v1.52).
  const jobId = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { loadOrderBundle } = await import('/src/services/orders.ts');
    const { statusOf } = await import('/src/services/flow.ts');
    for (const o of await db.orders.toArray()) if (!['closed', 'cancelled'].includes(o.stage) && statusOf(await loadOrderBundle(o.id)).kind === 'waitAnswer') return o.id;
    return undefined;
  });
  await page.evaluate((id) => (location.hash = '#/orders/' + id), jobId);
  await page.waitForTimeout(1300);
  await page.evaluate(() => {
    window.__notes = [];
    new MutationObserver(() => document.querySelectorAll('.mantine-Notification-root').forEach((n) => { if (!n.__seen) { n.__seen = 1; window.__notes.push(n.textContent.slice(0, 80)); } })).observe(document.body, { childList: true, subtree: true });
  });
  const notes = () => page.evaluate(() => window.__notes.splice(0));
  const facts = () => page.evaluate(async (id) => { const { db } = await import('/src/db/db.ts'); const o = await db.orders.get(id); return { stage: o.stage, invoices: await db.invoices.where('orderId').equals(id).count(), payments: await db.payments.where('orderId').equals(id).count() }; }, jobId);
  const mainBtn = (name) => page.locator('.screen[data-role="top"] button').filter({ hasText: name }).last();
  const sheetBtn = (name) => page.locator('.mantine-Modal-content button').filter({ hasText: name }).last();
  const sheetUp = () => page.evaluate(() => [...document.querySelectorAll('.mantine-Modal-content')].some((m) => m.getBoundingClientRect().top < innerHeight - 20));
  const twoTaps = async (loc, gap) => {
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    for (let k = 0; k < 2; k++) {
      if (k) await page.waitForTimeout(gap);
      await touch('touchStart', x, y);
      await page.waitForTimeout(30);
      await touch('touchEnd');
    }
  };
  await twoTaps(mainBtn('Согласен'), 70);
  await page.waitForTimeout(1200);
  const agree = { sheet: await sheetUp(), ...(await facts()), notes: await notes() };
  // v0.99 (audit З10): «Согласен» says so with «Отменить» — one banner, no error.
  check('double tap on "Agree": agreed once, nothing else opens', !agree.sheet && agree.invoices === 0 && agree.notes.length <= 1 && agree.notes.every((n) => n.includes('Отменить')), agree);
  if (agree.sheet) await page.keyboard.press('Escape');
  await mainBtn('Готово').click();
  await page.waitForTimeout(900);
  await twoTaps(sheetBtn('Выписать инвойс'), 60);
  await page.waitForTimeout(1400);
  const issue = { ...(await facts()), notes: await notes() };
  check('double tap on "Issue invoice": one invoice, no false error', issue.invoices === 1 && issue.notes.length === 0, issue);
  await mainBtn('Оплата').click();
  await page.waitForTimeout(900);
  // (v1.138: the car stays — «Выдать» is the next step here)
  await page.locator('.mantine-Modal-content [data-pay-leave]').last().tap();
  await twoTaps(page.locator('.mantine-Modal-content [data-pay-save]').last(), 90);
  await page.waitForTimeout(1400);
  const paid = { hash: await page.evaluate(() => location.hash), ...(await facts()) };
  check('double tap on "Record payment": one payment, the tab bar under the sheet untouched', paid.hash === '#/orders/' + jobId && paid.payments === 1, paid);
  await twoTaps(mainBtn('Выдать'), 150);
  await page.waitForTimeout(1500);
  const out = { ...(await facts()), notes: await notes() };
  check('double tap on "Hand over": handed over, not reopened', out.stage === 'closed' && !out.notes.some((n) => n.includes('возобнов')), out);
  // To the board (a job has no tab bar since v0.80: by its address).
  await page.evaluate(() => (location.hash = '#/'));
  await page.waitForTimeout(1300);
  await page.evaluate(() => {
    window.__pushes = [];
    const push = history.pushState.bind(history);
    history.pushState = (a, b, c) => { push(a, b, c); window.__pushes.push(location.hash); };
  });
  await twoTaps(page.locator('.screen[data-role="top"] .job-row').first(), 90);
  await page.waitForTimeout(1200);
  const opened = { pushes: await page.evaluate(() => window.__pushes.length) };
  await page.locator('.screen[data-role="top"] .nav-back').click();
  await page.waitForTimeout(900);
  opened.afterBack = await page.evaluate(() => location.hash);
  check('double tap on a board card: the job opens once, one Back to the board', opened.pushes === 1 && opened.afterBack === '#/', opened);

  // The guard itself (ui/tapGuard.ts), on controls laid over the screen: the same control tapped twice fast
  // counts twice (a stepper); a label's tap reaches its check box; a control that took the place of the
  // tapped one within the double tap does not get the second tap.
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.id = 'guard-test';
    box.style.cssText = 'position:fixed;left:40px;top:300px;z-index:9999;display:flex;flex-direction:column;gap:20px;background:#fff';
    box.innerHTML = '<button id="g-step" style="width:200px;height:60px">+1</button><label id="g-label" style="display:block;width:200px;height:60px"><input id="g-check" type="checkbox"> check</label><button id="g-a" style="width:200px;height:60px">A</button><button id="g-same" style="width:200px;height:60px">Agree</button>';
    document.body.appendChild(box);
    window.__g = { step: 0, b: 0, refused: 0 };
    document.getElementById('g-step').onclick = () => window.__g.step++;
    // The same node re-rendered with another action ("Agree" → "Refuse"), as React may reuse a button.
    const same = document.getElementById('g-same');
    same.onclick = () => {
      if (same.textContent === 'Refuse') window.__g.refused++;
      same.textContent = 'Refuse';
    };
    // "A" turns into "B" in the same place, as a main button turns into the next step's.
    document.getElementById('g-a').onclick = (e) => {
      const b = document.createElement('button');
      b.id = 'g-b';
      b.style.cssText = 'width:200px;height:60px';
      b.textContent = 'B';
      b.onclick = () => window.__g.b++;
      e.currentTarget.replaceWith(b);
    };
  });
  const tapAt = async (sel) => {
    const b = await page.locator(sel).boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const quickTwice = async ([x, y]) => {
    for (let k = 0; k < 2; k++) {
      if (k) await page.waitForTimeout(80);
      await touch('touchStart', x, y);
      await page.waitForTimeout(20);
      await touch('touchEnd');
    }
    await page.waitForTimeout(400);
  };
  await quickTwice(await tapAt('#g-step'));
  const [lx, ly] = await tapAt('#g-label');
  await touch('touchStart', lx, ly);
  await touch('touchEnd');
  await page.waitForTimeout(400);
  await quickTwice(await tapAt('#g-a'));
  await quickTwice(await tapAt('#g-same'));
  // A near miss beside "+1", then the real tap on it 200 ms later: the miss holds nothing back.
  const [sx, sy] = await tapAt('#g-step');
  await touch('touchStart', sx + 116, sy);
  await touch('touchEnd');
  await page.waitForTimeout(200);
  await touch('touchStart', sx + 92, sy);
  await touch('touchEnd');
  await page.waitForTimeout(400);
  // Impatient taps that keep coming where "A" turned into "B": all of them dropped, the window runs on.
  await page.evaluate(() => {
    const b = document.getElementById('g-b');
    const a = document.createElement('button');
    a.id = 'g-a2';
    a.style.cssText = 'width:200px;height:60px';
    a.textContent = 'A';
    a.onclick = (e) => {
      const n = document.createElement('button');
      n.style.cssText = 'width:200px;height:60px';
      n.textContent = 'B';
      n.onclick = () => window.__g.b++;
      e.currentTarget.replaceWith(n);
    };
    b.replaceWith(a);
  });
  await page.waitForTimeout(400);
  const [ax, ay] = await tapAt('#g-a2');
  for (let k = 0; k < 4; k++) {
    if (k) await page.waitForTimeout(170);
    await touch('touchStart', ax, ay);
    await touch('touchEnd');
  }
  await page.waitForTimeout(400);
  const guard = await page.evaluate(() => ({ ...window.__g, checked: document.getElementById('g-check').checked }));
  await page.evaluate(() => document.getElementById('guard-test').remove());
  check('tap guard: same control twice counts twice, a label reaches its box, a new control (or new words) under the finger is skipped', guard.step === 3 && guard.checked && guard.b === 0 && guard.refused === 0, guard);

  // A computer (or an iPhone on its side — the wide layout): "Record payment" clicked again the moment its
  // save ends, while the sheet leaves. A closing dialog takes no clicks: one payment.
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU" });
  await desk.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  const wp = await desk.newPage();
  wp.on('pageerror', (e) => errors.push('pageerror (wide): ' + e.message));
  await wp.goto(BASE + '#/settings?tab=data');
  await wp.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await wp.getByText('Демо-данные загружены').first().waitFor({ timeout: 20000 });
  const wideJob = await wp.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { loadOrderBundle } = await import('/src/services/orders.ts');
    const { statusOf } = await import('/src/services/flow.ts');
    for (const o of await db.orders.toArray()) if (!['closed', 'cancelled'].includes(o.stage) && statusOf(await loadOrderBundle(o.id)).kind === 'waitAnswer') return o.id;
    return undefined;
  });
  await wp.goto(BASE + '#/orders/' + wideJob);
  await wp.waitForTimeout(1300);
  await wp.getByRole('button', { name: 'Согласен' }).last().click();
  await wp.waitForTimeout(1000);
  await wp.getByRole('button', { name: 'Готово' }).last().click();
  await wp.locator('.mantine-Modal-content button').filter({ hasText: 'Выписать инвойс' }).last().click();
  await wp.waitForTimeout(1300);
  await wp.getByRole('button', { name: 'Оплата' }).last().click();
  await wp.waitForTimeout(800);
  const record = wp.locator('.mantine-Modal-content [data-pay-save]').last();
  const rbox = await record.boundingBox();
  await wp.mouse.click(rbox.x + rbox.width / 2, rbox.y + rbox.height / 2);
  await wp.waitForFunction(() => !document.querySelector('.mantine-Modal-content button[data-loading]'), null, { timeout: 5000 });
  await wp.mouse.click(rbox.x + rbox.width / 2, rbox.y + rbox.height / 2);
  await wp.waitForTimeout(1200);
  const widePaid = await wp.evaluate(async (id) => (await import('/src/db/db.ts')).db.payments.where('orderId').equals(id).count(), wideJob);
  check('wide layout: "Record payment" clicked again as the sheet leaves — one payment', widePaid === 1, { widePaid });
  await desk.close();

  // 15. The job's tabs move like pages under a finger (ui/tabSwipe): 1:1, a pause, a reversal, a short let-go,
  //     a page turn with the old page going out beside the new one, a catch on the way, a fling, a cancel; the
  //     vertical scroll, a line's own swipe and the Back strip are left alone; a rubber band before the first tab.
  //     And the glow under the title: held by the screen, moved by its scroll 1:1 (it stays at the top while
  //     the list bounces there — that part only a phone shows).
  {
  const tabJob = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const v = (await db.vehicles.toArray()).find((x) => x.plate?.number === '45678');
    return v && (await db.orders.where('vehicleId').equals(v.id).first())?.id;
  });
  await page.evaluate((id) => (location.hash = '#/orders/' + id), tabJob);
  await page.waitForTimeout(1300);
  const pagePx = () =>
    page.evaluate(() => {
      const el = document.querySelector('.stack > .screen[data-role="top"] .job-panel');
      const p = el?.offsetParent;
      return el && p ? Math.round((el.getBoundingClientRect().left - (p.getBoundingClientRect().left + p.clientLeft + el.offsetLeft)) * 10) / 10 : null;
    });
  // (v1.108: beside the lines — «Машина», then the history)
  const jobTab = () => page.evaluate(() => new URLSearchParams(location.hash.split('?')[1] ?? '').get('tab') ?? 'main');
  const scrollOf = () => page.evaluate(() => document.querySelector('.stack > .screen[data-role="top"] .screen-scroll').scrollTop);
  const setScroll = (y) => page.evaluate((y) => { document.querySelector('.stack > .screen[data-role="top"] .screen-scroll').scrollTop = y; }, y);
  // Every change of the address (the tabs replace it: no hashchange).
  const hashes = [];
  await page.exposeFunction('__hashSeen', (h) => hashes.push(h));
  await page.evaluate(() => {
    for (const k of ['pushState', 'replaceState']) {
      const orig = history[k].bind(history);
      history[k] = (st, title, url) => {
        orig(st, title, url);
        window.__hashSeen(location.hash);
      };
    }
  });
  // A free spot of the job (the total's row, else its page: no line, no strip), whatever the scroll.
  const free = () => page.evaluate(() => {
    const top = document.querySelector('.stack > .screen[data-role="top"]');
    const total = top.querySelector('.job-panel [data-job-total]');
    const r = (total ?? top.querySelector('.job-panel')).getBoundingClientRect();
    return Math.round(Math.max(r.top + (total ? r.height / 2 : 40), 200));
  });
  await setScroll(0);
  await page.waitForTimeout(200);
  let FY = await free();
  // Slow, a pause, back.
  await touch('touchStart', 300, FY);
  const slow = [];
  for (let i = 1; i <= 30; i++) {
    await touch('touchMove', 300 - i * 4, FY);
    await page.waitForTimeout(16);
    // (Chrome sends no move within its touch slop, 15 px: the page starts with the first move it gets.)
    if (i * 4 > 16) slow.push(Math.round(((await pagePx()) - -i * 4) * 10) / 10);
  }
  check('tab swipe: slow drag — the page is the finger (±1 px)', slow.every((d) => Math.abs(d) <= 1), slow.filter((d) => Math.abs(d) > 1).slice(0, 5));
  const held0 = await pagePx();
  await page.waitForTimeout(400);
  const held1 = await pagePx();
  check('tab swipe: a pause — the page does not creep', held0 === held1, { held0, held1 });
  const back = [];
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', 180 + i * 6, FY);
    await page.waitForTimeout(16);
    back.push(Math.round((await pagePx()) - (180 + i * 6 - 300)));
  }
  check('tab swipe: a reversal — no jump', back.every((d) => Math.abs(d) <= 1), back);
  await touch('touchEnd');
  await page.waitForTimeout(500);
  check('tab swipe: let go short — back home, the tab stays', (await pagePx()) === 0 && (await jobTab()) === 'main', { x: await pagePx(), tab: await jobTab() });
  // A page turn: the old page goes on out beside the new one, one change of the address.
  hashes.length = 0;
  await touch('touchStart', 320, FY);
  for (let i = 1; i <= 18; i++) { await touch('touchMove', 320 - i * 10, FY); await page.waitForTimeout(16); }
  await page.waitForTimeout(150);
  await touch('touchEnd');
  await page.waitForTimeout(70);
  const turning = await page.evaluate(() => {
    const g = document.querySelector('.stack > .screen[data-role="top"] .tab-ghost > *');
    const p = document.querySelector('.stack > .screen[data-role="top"] .job-panel');
    const sc = document.querySelector('.stack > .screen[data-role="top"] .screen-scroll');
    // Side by side, a screen apart: between them the two margins of the page.
    return g && p && { gap: Math.round(p.getBoundingClientRect().left - g.getBoundingClientRect().right), margins: sc.clientWidth - p.offsetWidth };
  });
  await page.waitForTimeout(700);
  const turned = { tab: await jobTab(), x: await pagePx(), ghosts: await page.locator('.tab-ghost').count(), hashes: [...hashes] };
  check(
    'tab swipe: past a third — «Машина» opens, the old page goes out beside the new one',
    !!turning && Math.abs(turning.gap - turning.margins) <= 2 && turned.tab === 'car' && turned.x === 0 && turned.ghosts === 0 && turned.hashes.length === 1,
    { turning, turned },
  );
  // Caught on the way: back to the job by a fling, a finger lands while the page comes in.
  await touch('touchStart', 90, FY);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', 90 + i * 25, FY); await page.waitForTimeout(8); }
  await touch('touchEnd');
  await page.waitForTimeout(60);
  FY = await free();
  const flying = await pagePx();
  await touch('touchStart', 200, FY);
  await page.waitForTimeout(20);
  const caught = await pagePx();
  await page.waitForTimeout(250);
  const stillCaught = await pagePx();
  await touch('touchMove', 212, FY);
  await page.waitForTimeout(16);
  await touch('touchMove', 224, FY);
  await page.waitForTimeout(16);
  const carried = await pagePx();
  await touch('touchEnd');
  await page.waitForTimeout(600);
  check(
    'tab swipe: caught on its way — held where it was, then the finger carries it (no jump)',
    (await jobTab()) === 'main' && flying !== 0 && Math.abs(caught - flying) < 40 && stillCaught === caught && Math.abs(carried - (caught + 24)) <= 1 && (await pagePx()) === 0,
    { flying, caught, stillCaught, carried, rest: await pagePx(), tab: await jobTab() },
  );
  // A fling: a short fast move turns the page — once.
  hashes.length = 0;
  await touch('touchStart', 300, FY);
  for (let i = 1; i <= 4; i++) { await touch('touchMove', 300 - i * 15, FY); await page.waitForTimeout(8); }
  await touch('touchEnd');
  await page.waitForTimeout(700);
  check('tab swipe: a fling — one page turn', (await jobTab()) === 'car' && hashes.length === 1, { tab: await jobTab(), hashes });
  await page.locator('.stack > .screen[data-role="top"] .scroll-tabs button').first().click();
  await page.waitForTimeout(700);
  // A system gesture takes the touch: back home, nothing opens.
  FY = await free();
  await touch('touchStart', 300, FY);
  for (let i = 1; i <= 15; i++) { await touch('touchMove', 300 - i * 12, FY); await page.waitForTimeout(16); }
  await touch('touchCancel');
  await page.waitForTimeout(500);
  check('tab swipe: cancelled — back home, the tab stays', (await pagePx()) === 0 && (await jobTab()) === 'main', { x: await pagePx(), tab: await jobTab() });
  // Up and down is a scroll.
  const s0 = await scrollOf();
  await touch('touchStart', 200, 640);
  for (let i = 1; i <= 12; i++) { await touch('touchMove', 200 + i * 1.5, 640 - i * 18); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(500);
  const s1 = await scrollOf();
  const most = await page.evaluate(() => { const e = document.querySelector('.stack > .screen[data-role="top"] .screen-scroll'); return e.scrollHeight - e.clientHeight; });
  check('tab swipe: a vertical drag scrolls, the page stays', s1 - s0 > Math.min(100, most - s0 - 4) && (await pagePx()) === 0 && (await jobTab()) === 'main', { scrolled: s1 - s0, x: await pagePx() });
  // A line's own swipe and the Back strip.
  await setScroll(0);
  await page.waitForTimeout(200);
  const line = await page.locator('.stack > .screen[data-role="top"] .job-panel .swipe-row').first().boundingBox();
  const ly = Math.round(Math.min(line.y + line.height / 2, 760));
  await setScroll(Math.max(0, line.y + line.height / 2 - 500));
  await page.waitForTimeout(200);
  const line2 = await page.locator('.stack > .screen[data-role="top"] .job-panel .swipe-row').first().boundingBox();
  const ly2 = Math.round(line2.y + line2.height / 2);
  await touch('touchStart', 330, ly2);
  for (let i = 1; i <= 12; i++) { await touch('touchMove', 330 - i * 12, ly2); await page.waitForTimeout(16); }
  const rowPx = await pagePx();
  await touch('touchCancel');
  await page.waitForTimeout(500);
  await touch('touchStart', 10, 420);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', 10 + i * 12, 420); await page.waitForTimeout(16); }
  const edgePx = await pagePx();
  await touch('touchCancel');
  await page.waitForTimeout(500);
  check('tab swipe: a line swipes itself, the Back strip stays with Back — the page does not move', rowPx === 0 && edgePx === 0 && (await jobTab()) === 'main', { ly, rowPx, edgePx });
  // Before the first tab: a rubber band.
  await setScroll(0);
  await page.waitForTimeout(200);
  FY = await free();
  await touch('touchStart', 100, FY);
  const band = [];
  for (let i = 1; i <= 10; i++) { await touch('touchMove', 100 + i * 20, FY); await page.waitForTimeout(16); band.push(await pagePx()); }
  await touch('touchEnd');
  await page.waitForTimeout(500);
  const gives = band.every((x, i) => x > 0 && x < (i + 1) * 20 && (i === 0 || x - band[i - 1] < 20));
  check('tab swipe: before the first tab — a rubber band, then home', gives && (await pagePx()) === 0 && (await jobTab()) === 'main', band);
  // No glow under the title any more (v1.26, DESIGN.md): one plain canvas, nothing painted or moved with the scroll.
  const glowNow = await page.evaluate(() => {
    const top = document.querySelector('.stack > .screen[data-role="top"]');
    const glow = getComputedStyle(top.querySelector('.screen-body'), '::before');
    const scroller = getComputedStyle(top.querySelector('.screen-scroll'));
    const body = getComputedStyle(top.querySelector('.screen-body'));
    return { pos: glow.position, anim: glow.animationName, tint: (scroller.backgroundImage.match(/linear-gradient/g) || []).length, body: body.backgroundColor, canvas: getComputedStyle(top).backgroundColor };
  });
  check('no glow: the content and the scroller under a pull are one plain canvas', glowNow.anim === 'none' && glowNow.tint === 0 && glowNow.body === glowNow.canvas, glowNow);
  await setScroll(0);
  await page.waitForTimeout(200);
  // The node under the finger goes away mid-touch (React replaced it: a skeleton, a picture loading): the rest of
  // the touch goes to the detached node — the page still hears the let-go, and the next swipe works.
  FY = await free();
  await touch('touchStart', 300, FY);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', 300 - i * 10, FY); await page.waitForTimeout(16); }
  const gone = await page.evaluate(([x, y]) => {
    const n = document.elementFromPoint(x, y);
    window.__gone = { n, parent: n.parentNode, next: n.nextSibling };
    n.remove();
    return n.className?.baseVal ?? n.className;
  }, [240, FY]);
  for (let i = 7; i <= 9; i++) { await touch('touchMove', 300 - i * 10, FY); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(500);
  await page.evaluate(() => { const g = window.__gone; g.parent.insertBefore(g.n, g.next); });
  const afterGone = await pagePx();
  hashes.length = 0;
  await touch('touchStart', 320, FY);
  for (let i = 1; i <= 18; i++) { await touch('touchMove', 320 - i * 10, FY); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(700);
  check('tab swipe: the touched node replaced mid-touch — the page goes home, the next swipe turns it', afterGone === 0 && (await jobTab()) === 'car', { gone, afterGone, tab: await jobTab(), hashes });
  // What was typed in the history and not sent stays through a swipe to «Машина» and back.
  await page.locator('.stack > .screen[data-role="top"] .job-tabs [role="tab"][data-tab="notes"]').click();
  await page.waitForTimeout(700);
  await page.locator('.stack > .screen[data-role="top"] textarea').first().fill('Pads at 2 mm');
  await page.waitForTimeout(150);
  FY = 300;
  await touch('touchStart', 70, FY);
  for (let i = 1; i <= 18; i++) { await touch('touchMove', 70 + i * 10, FY); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(700);
  FY = await free();
  await touch('touchStart', 320, FY);
  for (let i = 1; i <= 18; i++) { await touch('touchMove', 320 - i * 10, FY); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(700);
  const draft = await page.locator('.stack > .screen[data-role="top"] textarea').first().inputValue();
  check('tab swipe: the unsent note survives a swipe to «Машина» and back', (await jobTab()) === 'notes' && draft === 'Pads at 2 mm', { tab: await jobTab(), draft });
  // A voice note being recorded holds the tab; a video's own controls scrub, they do not turn the page.
  await page.evaluate(() => document.querySelector('.stack > .screen[data-role="top"] .notes-composer').setAttribute('data-hold-page', ''));
  await touch('touchStart', 70, 300);
  for (let i = 1; i <= 18; i++) { await touch('touchMove', 70 + i * 10, 300); await page.waitForTimeout(16); }
  const heldPx = await pagePx();
  await touch('touchEnd');
  await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('.stack > .screen[data-role="top"] .notes-composer').removeAttribute('data-hold-page'));
  const vy = await page.evaluate(() => {
    const v = document.createElement('video');
    v.controls = true;
    v.style.cssText = 'display:block;width:300px;height:120px;background:#000';
    v.id = 'probe-video';
    document.querySelector('.stack > .screen[data-role="top"] .job-panel').prepend(v);
    const r = v.getBoundingClientRect();
    return Math.round(r.top + r.height / 2);
  });
  await touch('touchStart', 260, vy);
  for (let i = 1; i <= 18; i++) { await touch('touchMove', 260 - i * 10, vy); await page.waitForTimeout(16); }
  const videoPx = await pagePx();
  await touch('touchEnd');
  await page.waitForTimeout(500);
  await page.evaluate(() => document.getElementById('probe-video')?.remove());
  check('tab swipe: held while a voice note records; a video scrubs itself', heldPx === 0 && videoPx === 0 && (await jobTab()) === 'notes', { heldPx, videoPx, tab: await jobTab() });
  // Back to the job from a scrolled job: a page dragged back to its own copy comes back at its own scroll.
  await page.locator('.stack > .screen[data-role="top"] .scroll-tabs button').first().click();
  await page.waitForTimeout(700);
  await setScroll(320);
  await page.waitForTimeout(300);
  const mainTop0 = await page.evaluate(() => Math.round(document.querySelector('.stack > .screen[data-role="top"] .job-panel').getBoundingClientRect().top));
  FY = 420;
  await touch('touchStart', 320, FY);
  for (let i = 1; i <= 18; i++) { await touch('touchMove', 320 - i * 10, FY); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(90);
  await touch('touchStart', 150, FY);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', 150 + i * 30, FY); await page.waitForTimeout(8); }
  await touch('touchEnd');
  await page.waitForTimeout(800);
  const mainTop1 = await page.evaluate(() => Math.round(document.querySelector('.stack > .screen[data-role="top"] .job-panel').getBoundingClientRect().top));
  check('tab swipe: caught and brought back to its copy — the job comes back at its own scroll', (await jobTab()) === 'main' && Math.abs(mainTop1 - mainTop0) <= 2, { mainTop0, mainTop1, scroll: await scrollOf() });
  await setScroll(0);
  }

  // 16. The job's lines keep their grips all the time (v0.17.2) — at the screen's right edge, where a thumb starts a
  //     scroll: a finger that moves on at once from a grip scrolls the screen and leaves the order; held still a
  //     moment, the line lifts and moves (v0.17.3).
  {
  const finger = (type, x, y) => fingerCdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const lines = () =>
    page.evaluate(() => [...document.querySelectorAll('.stack > .screen[data-role="top"] .list-row')].filter((r) => r.querySelector('.sort-grip')).map((r) => r.querySelector('.title').textContent));
  const grips = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.stack > .screen[data-role="top"] .sort-grip')].map((g) => {
        const r = g.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), h: Math.round(g.closest('.list-row').getBoundingClientRect().height) };
      }),
    );
  const scrolled = () => page.evaluate(() => document.querySelector('.stack > .screen[data-role="top"] .screen-scroll').scrollTop);
  await page.evaluate(() => document.querySelector('.stack > .screen[data-role="top"] .sort-grip')?.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  const before = await lines();
  let g = (await grips())[0];
  const s0 = await scrolled();
  await finger('touchStart', g.x, g.y);
  for (let i = 1; i <= 10; i++) {
    await finger('touchMove', g.x, g.y - i * 14);
    await page.waitForTimeout(16);
  }
  await finger('touchEnd');
  await page.waitForTimeout(700);
  const s1 = await scrolled();
  const flicked = await lines();
  check('grip: a finger that moves on at once scrolls the screen, the lines stay', before.length >= 2 && s1 > s0 + 40 && JSON.stringify(flicked) === JSON.stringify(before), { s0, s1, before, flicked });
  await page.evaluate(() => document.querySelector('.stack > .screen[data-role="top"] .sort-grip')?.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  const two = await grips();
  g = two[0];
  // (past the middle of the next line, not of the one after it: the lines are of different heights)
  const way = Math.round(two[1].h / 2 + 14);
  const s2 = await scrolled();
  await finger('touchStart', g.x, g.y);
  await page.waitForTimeout(320);
  for (let i = 1; i <= 12; i++) {
    await finger('touchMove', g.x, g.y + Math.round((way * i) / 12));
    await page.waitForTimeout(16);
  }
  await finger('touchEnd');
  await page.waitForTimeout(1200);
  const dragged = await lines();
  const s3 = await scrolled();
  check('grip: held still a moment, the line lifts and moves (the screen stays)', dragged[0] === before[1] && dragged[1] === before[0] && Math.abs(s3 - s2) <= 2, { before, dragged, s2, s3 });
  await page.evaluate(() => { document.querySelector('.stack > .screen[data-role="top"] .screen-scroll').scrollTop = 0; });
  }

  // 11. Safari in a tab (not installed): the edge swipe is Safari's own, and going back after it
  //     does not play a second animation.
  const iphone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    locale: 'ru-RU',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
  });
  const sp = await iphone.newPage();
  sp.on('pageerror', (e) => errors.push('pageerror (iphone): ' + e.message));
  await sp.goto(BASE + '#/settings?tab=data');
  await sp.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await sp.getByText('Демо-данные загружены').first().waitFor({ timeout: 20000 });
  await sp.goto(BASE + '#/');
  await sp.waitForTimeout(1000);
  await sp.locator('.screen[data-role="top"] .job-row').first().click();
  await sp.waitForTimeout(800);
  const safari = await sp.evaluate(
    () =>
      new Promise((resolve) => {
        const ios = document.documentElement.classList.contains('ios') && !document.documentElement.classList.contains('standalone');
        const root = document.querySelector('.stack');
        const touch = (type, x, y) => {
          const t = new Touch({ identifier: 9, target: root, clientX: x, clientY: y, pageX: x, pageY: y });
          root.dispatchEvent(new TouchEvent(type, { touches: type === 'touchmove' || type === 'touchstart' ? [t] : [], changedTouches: [t], bubbles: true, cancelable: true }));
        };
        touch('touchstart', 6, 420);
        touch('touchmove', 60, 421);
        touch('touchmove', 120, 422);
        const top = document.querySelector('.stack > .screen[data-role="top"]');
        const moved = Math.round(top.getBoundingClientRect().left);
        // Safari's gesture takes the touch and goes back itself.
        touch('touchcancel', 120, 422);
        history.back();
        setTimeout(() => {
          const leaving = document.querySelector('.stack > .screen[data-role="out"]');
          resolve({ ios, moved, hash: location.hash, animating: !!leaving && leaving.getAnimations().length > 0 });
        }, 120);
      }),
  );
  check('safari tab: edge swipe left to Safari, no second animation', safari.ios && safari.moved === 0 && safari.hash === '#/' && !safari.animating, safari);
  await iphone.close();

  console.log('ERRORS:', errors.length ? errors.join('\n') : 'none');
  await browser.close();
  if (fails.length || errors.length) process.exit(1);
})().catch((e) => {
  console.error('MOTION FAILED:', String((e && e.message) || e).split('\n')[0]);
  process.exit(1);
});
