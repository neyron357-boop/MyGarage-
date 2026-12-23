/*
 * The owner's app: how its screens move (v1.114, the owner's iPhone: «переходы зависают, плавно не работают» — a screen left a hundred
 * pixels aside for good). Real touches (CDP), the invented garage of owner.cjs, the built app (`node scripts/site.cjs --owner`).
 *
 *   node e2e/ownermotion.cjs [stuck] [smooth]   — both when none is named; SITE=<another build> to compare; CPU=4 (the slowdown)
 *
 * stuck  — everything that may break a drag or a transition half-way: a second finger, the touched thing gone from the page, the app
 *          left, a notification opened, taps in the middle; a photo and a list pulled down. After each the screen in front stands in its
 *          place, nothing is left on it.
 * smooth — each way about at a slowed processor: from the tap to the first moved frame, the longest frame on the way (a new screen is
 *          drawn off the glass before it moves: that is waiting, not moving).
 */
const { garage, phone, launch, check, errors, ANDROID } = require('./owner.cjs');

const PARTS = process.argv.slice(2);
const wants = (p) => !PARTS.length || PARTS.includes(p);
const CPU = Number(process.env.CPU || 4);

/** What is wrong with the screens at rest: '' — nothing. */
const wrong = (page) =>
  page.evaluate(() => {
    const out = [];
    const app = document.getElementById('app').getBoundingClientRect();
    const place = document.querySelector('.place:not([data-off])');
    const pages = [...place.querySelectorAll(':scope > .page')];
    const top = pages.at(-1);
    const r = top.getBoundingClientRect();
    if (Math.abs(r.left - app.left) > 0.5 || Math.abs(r.top - app.top) > 0.5) out.push(`the screen stands at ${Math.round(r.left - app.left)}, ${Math.round(r.top - app.top)}`);
    if (getComputedStyle(top).visibility !== 'visible') out.push('the screen in front is hidden');
    for (const p of document.querySelectorAll('.place > .page')) {
      if (p.style.transform) out.push(`left on a screen: ${p.style.transform}`);
      if (p.hasAttribute('data-moving') || p.querySelector(':scope > .shade')?.style.opacity) out.push('a screen is still dark');
      const busy = p.getAnimations().filter((a) => a.playState !== 'idle').length;
      if (busy) out.push(`${busy} animation(s) still on a screen`);
    }
    const hit = document.elementFromPoint(app.left + app.width / 2, 300);
    if (!top.contains(hit)) out.push('the screen in front does not take the taps');
    return [...new Set(out)].join(' · ');
  });

(async () => {
  const browser = await launch();
  const g = await garage(browser);
  const day = new Date(Date.now() + 4 * 36e5).toISOString().slice(0, 10);
  const open = async (o = {}) => {
    const p = await phone(browser, g, { motion: 'no-preference', ...o });
    await p.ready();
    await p.page.waitForTimeout(900);
    const cdp = await p.ctx.newCDPSession(p.page);
    const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints.map(([x, y, id = 0]) => ({ x, y, id })) });
    const depth = () => p.page.locator('.place:not([data-off]) > .page').count();
    /** Two screens deep: an operation over the first one. */
    const deep = async () => {
      for (let i = 0; (await depth()) > 1; i++) {
        if (i > 5) throw new Error('«Back» does not go back');
        await p.page.evaluate(() => [...document.querySelectorAll('.place:not([data-off]) > .page')].at(-1).querySelector('[data-back],[data-close]').click());
        await p.page.waitForTimeout(460);
      }
      await p.page.locator('[data-place="home"]').click();
      await p.top('[data-cash]').click();
      await p.page.waitForTimeout(460);
    };
    const pull = async (to = 100, from = 4, y = 420) => {
      await send('touchStart', [from, y]);
      for (let i = 1; i <= 6; i++) {
        await send('touchMove', [from + ((to - from) * i) / 6, y]);
        await p.page.waitForTimeout(16);
      }
    };
    return { ...p, cdp, send, depth, deep, pull };
  };
  /** Each on a phone of its own, side by side. */
  const stuck = async (list) => {
    const p = await open();
    const { page, depth, deep } = p;
    for (const [what, act] of list) {
      await deep();
      await act(p);
      await page.waitForTimeout(700);
      let bad = await wrong(page);
      check(!bad, what, bad);
      // …and «Back» from there: the screen under it is whole.
      if ((await depth()) > 1) {
        await page.evaluate(() => [...document.querySelectorAll('.place:not([data-off]) > .page')].at(-1).querySelector('[data-back]')?.click());
        await page.waitForTimeout(560);
        bad = await wrong(page);
        check(!bad, `${what}, then «Back»`, bad);
      }
    }
    await p.ctx.close();
  };
  const told = (page) => page.evaluate((d) => navigator.serviceWorker?.dispatchEvent(new MessageEvent('message', { data: { open: `day:${d}` } })), day);
  const hide = (page, v) =>
    page.evaluate((v) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
      document.dispatchEvent(new Event('visibilitychange'));
    }, v);
  if (wants('stuck'))
    await Promise.all(
      [
        [
          ['a second finger in the middle of a pull', async ({ pull, send }) => {
            await pull();
            await send('touchStart', [100, 420], [250, 500, 1]);
            await send('touchEnd', [100, 420]);
            await send('touchMove', [120, 420]);
            await send('touchEnd');
          }],
          ['a second finger, both lifted at once', async ({ pull, send }) => {
            await pull();
            await send('touchStart', [100, 420], [250, 500, 1]);
            await send('touchEnd');
          }],
          ['what the finger touched is gone from the page', async ({ page, pull, send }) => {
            await page.evaluate(() => {
              // (the list drawn anew under the finger: the end of the touch is told only to the thing it began on, no longer in the page)
              const gone = (e) => {
                if (e.touches[0].clientX < 60) return;
                removeEventListener('touchmove', gone, true);
                const row = e.target.closest('.card');
                window.__row = !!row;
                row?.replaceWith(row.cloneNode(true));
              };
              addEventListener('touchmove', gone, true);
            });
            await pull(100, 18, 300);
            check(await page.evaluate(() => window.__row === true), '(the finger was on a card)');
            await send('touchEnd');
          }],
          ['the end of the touch never told, the next finger comes', async ({ page, pull, send }) => {
            await pull();
            await page.evaluate(() => {
              window.__mute = true;
              for (const t of ['touchend', 'touchcancel']) addEventListener(t, (e) => window.__mute && e.stopImmediatePropagation(), true);
            });
            await send('touchEnd');
            await page.evaluate(() => (window.__mute = false));
            await send('touchStart', [200, 600]);
            await send('touchEnd');
          }],
        ],
        [
          ['the app left in the middle of a pull', async ({ page, pull, send }) => {
            await pull();
            await hide(page, 'hidden');
            await send('touchEnd');
            await hide(page, 'visible');
          }],
          ['the app left in the middle of a transition', async ({ page }) => {
            await page.evaluate(() => [...document.querySelectorAll('.place:not([data-off]) > .page')].at(-1).querySelector('.head[data-day]').click());
            await page.waitForTimeout(120);
            await hide(page, 'hidden');
            await hide(page, 'visible');
          }],
          ['a notification opened in the middle of a pull', async ({ page, pull, send }) => {
            await pull();
            await told(page);
            await page.waitForTimeout(60);
            await send('touchMove', [160, 420]);
            await send('touchEnd');
          }],
          ['taps one after another, each in the middle of a motion', async ({ page }) => {
            await page.evaluate(async () => {
              const top = () => [...document.querySelectorAll('.place:not([data-off]) > .page')].at(-1);
              const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
              top().querySelector('[data-back]').click();
              await wait(90);
              document.querySelector('[data-place="history"]').click();
              await wait(40);
              top().querySelector('[data-op]').click();
              await wait(120);
              top().querySelector('[data-back]')?.click();
              await wait(60);
              document.querySelector('[data-place="home"]').click();
              await wait(30);
              top().querySelector('[data-cash]').click();
            });
          }],
        ],
        [
          ['pulled again while it was coming to rest', async ({ page, pull, send }) => {
            await pull(60);
            await page.waitForTimeout(120);
            await send('touchEnd');
            await page.waitForTimeout(40);
            await pull(330);
            await send('touchEnd');
          }],
          ...[0, 1, 2, 3, 4].map((i) => [`let go of at ${90 + i * 50} px and «Back» tapped ${40 + i * 40} ms later`, async ({ page, pull, send }) => {
            await pull(90 + i * 50);
            await send(i % 2 ? 'touchEnd' : 'touchCancel');
            await page.waitForTimeout(40 + i * 40);
            await page.evaluate(() => [...document.querySelectorAll('.place:not([data-off]) > .page')].at(-1).querySelector('[data-back]')?.click());
          }]),
        ],
      ].map((list) => stuck(list).catch((e) => check(false, `stuck: ${e.message.split('\n')[0]}`))),
    );

  /** A finger down the screen, `n` steps. */
  const down = async ({ page, send }, from, to, x = 200, n = 8) => {
    await send('touchStart', [x, from]);
    for (let i = 1; i <= n; i++) {
      await send('touchMove', [x, from + ((to - from) * i) / n]);
      await page.waitForTimeout(16);
    }
  };
  const pulls = async () => {
    const p = await open();
    const { page, send, depth, top } = p;
    await page.locator('[data-place="month"]').click();
    await top('[data-receipts]').click();
    await page.waitForTimeout(500);
    const shown = async () => {
      await top('[data-receipt]').first().click();
      await page.locator('.shot img').first().waitFor();
      await page.waitForTimeout(500);
    };
    const at = () => page.evaluate(() => { const b = document.querySelector('.black'); return { y: Math.round(document.querySelector('.shot').getBoundingClientRect().y), dark: b && Number(getComputedStyle(b).opacity), under: getComputedStyle([...document.querySelectorAll('.place:not([data-off]) > .page')].at(-2)).visibility }; });
    await shown();
    const d = await depth();
    const was = await at();
    await down(p, 300, 380);
    const held = await at();
    check(held.y > was.y + 50 && held.dark < 1 && held.under === 'visible', 'a photo pulled down goes with the finger, the screen under it is seen', JSON.stringify({ was, held }));
    await page.waitForTimeout(120);
    await send('touchEnd');
    await page.waitForTimeout(600);
    const back = await at();
    check(back.y === was.y && back.dark === 1 && (await depth()) === d, 'let go of near — it is back in its place', JSON.stringify(back));
    await down(p, 300, 380);
    await send('touchStart', [200, 380], [300, 500, 1]);
    await send('touchEnd');
    await page.waitForTimeout(600);
    const two = await at();
    check(two.y === was.y && two.dark === 1, 'a second finger in the middle of it — back in its place', JSON.stringify(two));
    await down(p, 300, 640);
    await send('touchEnd');
    await page.waitForTimeout(700);
    let bad = await wrong(page);
    check(!bad && (await depth()) === d - 1, 'thrown down — closed, the screen under it is whole', bad);
    await shown();
    await top('[data-close]').click();
    await page.waitForTimeout(600);
    bad = await wrong(page);
    check(!bad && (await depth()) === d - 1, 'closed by its button', bad);
    // Two fingers, lifted one after the other, as they are.
    await shown();
    const stands = () => page.evaluate(() => document.querySelector('.shot').style.transform);
    const two2 = async (moves) => {
      await send('touchStart', [150, 350]);
      await send('touchStart', [150, 350], [250, 450, 1]);
      for (const [a, b] of moves) {
        await send('touchMove', a, [...b, 1]);
        await page.waitForTimeout(20);
      }
      await send('touchEnd', moves.at(-1)[0]);
      await page.waitForTimeout(25);
      await send('touchEnd');
      await page.waitForTimeout(500);
    };
    await two2([[[160, 360], [260, 460]], [[190, 400], [290, 500]], [[200, 430], [300, 530]]]);
    check((await stands()) === '', 'two fingers moved together — the photo is in its place', await stands());
    await two2([[[120, 320], [280, 480]], [[60, 260], [340, 540]]]);
    check(/scale\((?!1\))/.test(await stands()), 'brought closer — it stays closer', await stands());
    // Read at its foot, and the phone turned: the photo is on the glass still.
    await down(p, 700, 100);
    await send('touchEnd');
    await page.waitForTimeout(500);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(300);
    const seen = await page.evaluate(() => { const r = document.querySelector('.shot').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; });
    check(seen[0] <= 60 && seen[1] >= 380, 'close at its foot, the phone turned — the photo fills the screen', seen.join(' … '));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await two2([[[170, 370], [230, 430]], [[195, 395], [205, 405]]]);
    check((await stands()) === '', 'pinched back to the whole — in its place', await stands());
    // A notification tapped while the photo is open: what it opens is in front.
    await told(page);
    await page.waitForTimeout(500);
    bad = await wrong(page);
    check(!bad && (await depth()) === d + 1, 'a notification opened over a photo — in front of it', bad);
    await top('[data-back]').click();
    await page.waitForTimeout(600);
    bad = await wrong(page);
    check(!bad && (await depth()) === d && (await page.locator('.shot').first().isVisible()), '…and «Back» — the photo again, whole', bad);
    await top('[data-close]').click();
    await page.waitForTimeout(600);
    // The list that comes from below.
    await page.locator('[data-place="history"]').click();
    const list = async () => {
      await top('[data-chip="way"]').click();
      await page.waitForTimeout(500);
      return page.locator('.sheet .box').evaluate((b) => Math.round(b.getBoundingClientRect().y));
    };
    const sheet = () => page.locator('.sheet').count();
    const y0 = await list();
    await down(p, y0 + 20, y0 + 120);
    const y1 = await page.locator('.sheet .box').evaluate((b) => Math.round(b.getBoundingClientRect().y));
    // (the browser itself keeps the first ~15 px of a touch to itself)
    check(y1 > y0 + 70, 'a list pulled by its head goes with the finger', `${y0} ${y1}`);
    await page.waitForTimeout(120);
    await send('touchEnd');
    await page.waitForTimeout(600);
    const y2 = await page.locator('.sheet .box').evaluate((b) => Math.round(b.getBoundingClientRect().y));
    check(y2 === y0 && (await sheet()) === 1, 'let go of near — it stays open', `${y0} ${y2}`);
    await down(p, y0 + 20, y0 + 320);
    await send('touchEnd');
    await page.waitForTimeout(700);
    check((await sheet()) === 0 && !(await wrong(page)), 'thrown down — closed');
    await list();
    await page.evaluate(() => {
      const c = document.querySelectorAll('.sheet .items .cell')[1];
      c.click();
      c.click();
    });
    await page.waitForTimeout(700);
    check((await sheet()) === 0 && (await top('[data-clear]').count()) === 1, 'a choice tapped twice — made once, closed');
    await p.ctx.close();
  };
  /** New figures come in the middle of «Back»: the screen that left is not drawn once more in its place. */
  const news = async () => {
    let hold = false;
    const held = [];
    const p = await open({
      route: async (r) => {
        const res = await r.fetch().catch(() => undefined);
        if (!res) return r.abort().catch(() => {});
        const body = await res.body();
        if (hold && r.request().postData()?.includes('"feed"')) await new Promise((ok) => held.push(ok));
        await r.fulfill({ response: res, body }).catch(() => {});
      },
    });
    const { page, top } = p;
    for (const ms of [60, 200, 330]) {
      await top('[data-cash]').click();
      await page.waitForTimeout(700);
      hold = true;
      g.put('expenses', { ...g.tables.expenses[0], id: `new-${ms}`, amountFils: 12_300 + ms, date: day, createdAt: new Date().toISOString() });
      for (let i = 0; i < 60 && !held.length; i++) await page.waitForTimeout(100);
      check(held.length > 0, `(new figures wait, ${ms} ms)`);
      await page.evaluate(() => {
        const f = (window.__f = []);
        const step = () => {
          if (window.__f !== f) return;
          const l = [...document.querySelectorAll('.place:not([data-off]) > .page')];
          f.push([l.length, Math.round(l.at(-1).getBoundingClientRect().left)]);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      await top('[data-back]').click();
      await page.waitForTimeout(ms);
      hold = false;
      held.splice(0).forEach((f) => f());
      await page.waitForTimeout(700);
      const f = await page.evaluate(() => [window.__f, (window.__f = undefined)][0]);
      const away = f.findIndex(([n, x]) => n === 2 && x > 250);
      check(away > 0 && !f.slice(away).some(([n, x]) => n === 2 && x < 200), `new figures ${ms} ms into «Back»: the closed screen does not flash`, f.map((x) => x.join('@')).join(' '));
    }
    await p.ctx.close();
  };
  /** «Share» in the first tap, though he read the invoice with his finger first; «Back» of a browser; a computer's Tab. */
  const beside = async () => {
    {
      const p = await open();
      const { page, top, send } = p;
      await page.evaluate(() => {
        navigator.canShare = () => true;
        navigator.share = async (d) => void (window.__shared = d.files.length);
      });
      await page.locator('[data-place="invoices"]').click();
      await top('[data-bill]').first().click();
      await page.waitForTimeout(700);
      for (let i = 0; i < 5; i++) {
        await down(p, 600, 300, 200, 5);
        await send('touchEnd');
        await page.waitForTimeout(500);
      }
      await top('.dock [data-share]').click();
      await page.waitForTimeout(400);
      check((await page.evaluate(() => window.__shared)) === 1, 'the invoice read with a finger, then «Share» — in the first tap');
      await p.ctx.close();
    }
    {
      // Closed, opened by a notification (Android, a browser): «Back» shows the first screen, not the way out.
      const p = await phone(browser, g, { motion: 'no-preference', ua: ANDROID, url: g.link(`&open=day:${day}`) });
      const { page } = p;
      const n = () => page.locator('.place:not([data-off]) > .page').count();
      await page.waitForFunction(() => document.querySelectorAll('.place:not([data-off]) > .page').length === 2);
      await page.waitForTimeout(600);
      await page.goBack().catch(() => {});
      await page.waitForTimeout(700);
      check((await n()) === 1 && !(await wrong(page)), 'opened by a notification: the browser’s «Back» shows the first screen');
      await p.ctx.close();
    }
    {
      const p = await phone(browser, g, { w: 1280, h: 800, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', app: false });
      const { page, top } = p;
      await p.ready();
      await page.waitForTimeout(800);
      await top('[data-op]').first().click();
      await page.waitForTimeout(600);
      const where = [];
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Tab');
        where.push(await page.evaluate(() => { const c = document.activeElement?.closest('.page'); return !c || c === [...document.querySelectorAll('.place:not([data-off]) > .page')].at(-1); }));
      }
      check(where.every(Boolean), 'a computer: Tab stays on the screen in front', where.join(' '));
      await p.ctx.close();
    }
  };
  if (wants('stuck')) await Promise.all([beside().catch((e) => check(false, `beside: ${e.message.split('\n')[0]}`)), pulls().catch((e) => check(false, `pulls: ${e.message.split('\n')[0]}`)), news().catch((e) => check(false, `news: ${e.message.split('\n')[0]}`))]);

  // (by itself: two pages at a time would slow each other)
  if (wants('smooth')) {
    const p = await open();
    const { page, cdp, top } = p;
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    const measure = async (name, act, back = false) => {
      await page.waitForTimeout(500);
      await page.evaluate(() => {
        const s = (window.__m = { t: [], x: [], tap: 0, long: [] });
        const app = document.getElementById('app').getBoundingClientRect();
        s.po = new PerformanceObserver((l) => l.getEntries().forEach((e) => s.long.push([e.startTime, e.duration])));
        s.po.observe({ type: 'longtask' });
        addEventListener('click', (e) => (s.tap ||= e.timeStamp), { capture: true, once: true });
        const step = (t) => {
          if (!window.__m) return;
          s.t.push(t);
          const l = [...document.querySelectorAll('.place:not([data-off]) > .page')];
          const r = l.at(-1).getBoundingClientRect();
          // (how far the front screen is off its place, of the way: 0 — there, 1 — off the glass)
          s.x.push(l.length + (r.left - app.left) / app.width + (r.top - app.top) / app.height);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      await act();
      await page.waitForTimeout(1100);
      const r = await page.evaluate(() => {
        const { t, x, tap, long, po } = window.__m;
        po.disconnect();
        window.__m = undefined;
        const on = (v) => v % 1 > 0.004 && v % 1 < 0.996;
        // (the first frame where the screen is on its way, and the one after the last)
        const from = t.findIndex((v, i) => v >= tap && on(x[i]));
        let to = x.length - 1;
        while (to > from && !on(x[to - 1])) to--;
        const gaps = t.slice(from, to + 1).map((v, i, a) => (i ? v - a[i - 1] : 0));
        return { first: Math.round(t[from] - tap), frames: to - from, way: Math.round(t[to] - t[from]), worst: Math.round(Math.max(0, ...gaps)), late: gaps.filter((d) => d > 25).length, long: long.filter(([s]) => s >= tap - 5).map(([, d]) => Math.round(d)) };
      });
      console.log(`     ${name.padEnd(34)} first move ${String(r.first).padStart(4)} ms · ${String(r.way).padStart(4)} ms on the way, worst frame ${String(r.worst).padStart(3)} ms, late ${r.late}/${r.frames} · tasks ${r.long.join(' ') || '—'}`);
      check(r.frames > 8 && r.worst < 90, `${name}: comes without a stop`, `${r.frames} frames, the longest ${r.worst} ms`);
      return r;
    };
    const tap = (sel, i = 0) => async () => {
      const b = await top(sel).nth(i).boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + Math.min(b.height / 2, 30));
    };
    const place = (id) => page.locator(`[data-place="${id}"]`).click();
    await measure('the cash', tap('[data-cash]'));
    await measure('back', tap('[data-back]'));
    await measure('an operation', tap('[data-op]'));
    await measure('back', tap('[data-back]'));
    await measure('the month', tap('[data-month-card]'));
    await measure('back', tap('[data-back]'));
    await place('history');
    await measure('a day of the history', tap('.head[data-day]', 1));
    await measure('back to the history', tap('[data-back]'));
    await place('invoices');
    await measure('an invoice', tap('[data-bill]'));
    await measure('back to the invoices', tap('[data-back]'));
    await p.ctx.close();
  }
  await browser.close();
  g.close();
  console.log(errors.length ? `\n${errors.length} FAILED` : '\nall good');
  process.exit(errors.length ? 1 : 0);
})();
