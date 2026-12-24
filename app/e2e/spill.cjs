/* eslint-disable */
/**
 * v1.72.1 (замечание владельца №54: «Длинный числа/текст выходит за блоками. Ищи везде такие проблемы и исправь»): every main
 * screen of a phone (390×844) and a PC (1440×900) on the demo's data made worst-case — every sum ×N (six-figure month totals,
 * debts, balances) and long names — and any text that runs past the block it sits in: a tile, a card, a chip, a pill, a button
 * (`spill`), or is cut by it without «…» (`cut`), and any sum cut with «…» (`cutSum`: a figure is never shortened). Rows made to
 * scroll sideways do not count. Prints what it found, by screen, each screen outlined in test-results/spill/. The figures are
 * drawn as wide as an iPhone draws them (SF Pro ≈ 0.6 em a digit, Chrome on Windows ≈ 0.55; IPHONE=0 — Chrome's own).
 *
 *   npm run dev -- --port 5173
 *   node e2e/spill.cjs [http://localhost:5173/] [×N, 400 by default: six-figure months]
 *
 * Only on the dev server (the data is written through `/src/db/db.ts`). SIZES=390 or SIZES=1440 — one of them; UI_LANG=ru — Russian.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const TIMES = Number(process.argv[3] || 400);
const LANG = process.env.UI_LANG === 'ru' ? 'ru' : 'en';
const SIZES = (process.env.SIZES || '390,1440').split(',').map(Number);
const OUT = path.join(__dirname, '..', 'test-results', 'spill');
fs.mkdirSync(OUT, { recursive: true });
const ROUTES = ['#/', '#/money?tab=book', '#/money?tab=cash', '#/money?tab=expenses', '#/money?tab=salaries', '#/money?tab=debts', '#/money?tab=debts&side=owe', '#/money/payments', '#/money/papers', '#/customers', '#/parts', '#/parts?tab=suppliers', '#/parts?tab=prices', '#/parts?tab=returns', '#/money/tracker', '#/money/tracker?tab=invoices', '#/service', '#/more', '#/notes', '#/settings', '#/notify', '#/todo', '#/todo/all', '#/whatsapp/auto', '#/whatsapp/auto?tab=read', '#/whatsapp/auto?tab=suppliers'];
/** An iPhone's figures are wider than Chrome's on Windows: the sums made as wide. */
const IPHONE_FIGURES = '.money { letter-spacing: 0.05em !important; }';

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel && channel !== 'chromium' ? { channel } : {});
    } catch {
      // the next one
    }
  }
  throw new Error('no browser');
}

/** In the page: text past its block. */
function scan() {
  const top = document.querySelector('.screen[data-role="top"]') ?? document.querySelector('.page-shell') ?? document.body;
  const roots = [top, ...document.querySelectorAll('[role="dialog"]')].filter(Boolean);
  const clear = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
  // the block a text sits in: the nearest one that shows its edges (a fill, a line, a picture) or cuts what is past them
  const boxOf = (el) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (p !== el || s.display !== 'inline') {
        if (!clear(s.backgroundColor) || (parseFloat(s.borderLeftWidth) > 0 && !clear(s.borderLeftColor)) || s.backgroundImage !== 'none' || s.overflowX !== 'visible') return { el: p, s };
      }
      if (p.matches('.screen, .page-shell, [role="dialog"]')) return null;
    }
    return null;
  };
  const sideways = (el) => {
    for (let p = el; p; p = p.parentElement) {
      if (p.matches('.scroll-tabs, .chip-row:not(.wrap), .fade-row, [data-scrolls], .mantine-ScrollArea-viewport')) return true;
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 2) return true;
    }
    return false;
  };
  const name = (el) => (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).filter((c) => !c.startsWith('m_') && (!c.startsWith('mantine-') || c.endsWith('-root'))).slice(0, 3).join('.') : el.tagName.toLowerCase());
  const found = new Map();
  for (const root of roots) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent.trim()) continue;
      const el = n.parentElement;
      if (!el || el.closest('[data-fb-ui], svg, [aria-hidden="true"], [data-spill-box]')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const rs = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (!rs.length) continue;
      const tr = { l: Math.min(...rs.map((r) => r.left)), r: Math.max(...rs.map((r) => r.right)), t: Math.min(...rs.map((r) => r.top)), b: Math.max(...rs.map((r) => r.bottom)) };
      const box = boxOf(el);
      if (!box) continue;
      const br = box.el.getBoundingClientRect();
      if (br.width < 8 || br.height < 8) continue;
      // hidden by opacity on the way (a closed sheet, a faded hint)
      let faded = false;
      for (let p = el; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).opacity === '0') faded = true;
      if (faded) continue;
      const over = Math.max(tr.r - br.right, br.left - tr.l, tr.b - br.bottom - 2, br.top - tr.t - 2);
      // a sum (not a time, a mileage — they may end in «…» with the words around them)
      const sum = /\d[\d,.\s]*\d/.test(n.textContent) && !!el.closest('.money, [data-money]');
      const ellipsis = (() => {
        for (let p = el; p && p !== box.el.parentElement; p = p.parentElement) {
          const s = getComputedStyle(p);
          if (s.textOverflow === 'ellipsis' && p.scrollWidth > p.clientWidth + 1) return true;
          if (s.webkitLineClamp && s.webkitLineClamp !== 'none' && p.scrollHeight > p.clientHeight + 1) return true;
        }
        return false;
      })();
      let kind;
      if (sum && ellipsis && over > 0) kind = 'cutSum';
      else if (over > 1.5) {
        if (sideways(el)) continue;
        kind = box.s.overflowX === 'visible' && box.s.overflowY === 'visible' ? 'spill' : ellipsis ? null : 'cut';
      }
      if (!kind) continue;
      const key = `${kind} ${name(box.el)} ${name(el)}`;
      if (!found.has(key))
        found.set(key, {
          key,
          line: `${kind.padEnd(6)} ${Math.round(over)}px  ${name(box.el)} ⊃ ${name(el)} «${n.textContent.trim().slice(0, 40)}» in «${box.el.textContent.trim().replace(/\s+/g, ' ').slice(0, 70)}»`,
          box: [br.left, br.top, br.width, br.height],
        });
    }
  }
  return [...found.values()];
}

/** In the page: the blocks outlined for a screenshot (gone after it). */
function outline(list) {
  for (const [i, x] of list.entries()) {
    const [l, t, w, h] = x.box;
    const d = document.createElement('div');
    d.setAttribute('data-spill-box', '');
    d.style.cssText = `position:fixed;left:${l}px;top:${t}px;width:${w}px;height:${h}px;outline:2px solid #ff3b30;z-index:2147483647;pointer-events:none;font:700 10px/12px system-ui;color:#ff3b30`;
    d.textContent = String(i + 1);
    document.body.append(d);
  }
}

/** Scanned twice, a second apart: what is still there (a row nudged by a hint, a toast flying in — not); outlined in a screenshot. */
async function look(page, where, out, width) {
  if (process.env.IPHONE !== '0') await page.addStyleTag({ content: IPHONE_FIGURES }).catch(() => undefined);
  await page.waitForTimeout(300);
  const first = new Set((await page.evaluate(scan)).map((x) => x.key));
  await page.waitForTimeout(1000);
  const list = (await page.evaluate(scan)).filter((x) => first.has(x.key));
  if (!list.length) return;
  const shot = path.join(OUT, `${width}-${String(out.length + 1).padStart(2, '0')}.png`);
  await page.evaluate(outline, list);
  await page.screenshot({ path: shot });
  await page.evaluate(() => document.querySelectorAll('[data-spill-box]').forEach((x) => x.remove()));
  out.push(`${width} ${where}  (${path.basename(shot)})\n  ${list.map((x, i) => `${i + 1}. ${x.line}`).join('\n  ')}`);
}

/** A sheet opened by a tap on the screen (best effort: what is not there is skipped). */
async function sheet(page, selector) {
  const el = page.locator(selector).first();
  if (!(await el.count())) return false;
  await el.click({ timeout: 3000 }).catch(() => undefined);
  await page.waitForTimeout(900);
  return (await page.locator('[role="dialog"]').count()) > 0;
}

(async () => {
  const browser = await launch();
  const out = [];
  for (const width of SIZES) {
    const phone = width < 700;
    const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, deviceScaleFactor: 2, locale: LANG === 'ru' ? 'ru-RU' : 'en-US', hasTouch: phone, isMobile: phone });
    await ctx.addInitScript((lang) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.lang', lang);
    }, LANG);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => out.push(`page error: ${e.message}`));
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const ids = await page.evaluate(
      async ({ times }) => {
        await (await import('/src/services/demo.ts')).loadDemoData();
        const { db } = await import('/src/db/db.ts');
        const { markRemote } = await import('/src/db/syncHooks.ts');
        const Dexie = db.constructor;
        // every sum ×N: the books stay whole (a total is still the sum of its lines), only longer; written as if from the
        // server (`markRemote`) — the guards of what never changes (an invoice, a signed act) let it through
        const grow = (v) => {
          if (Array.isArray(v)) return v.map(grow);
          if (v && typeof v === 'object') {
            const o = {};
            for (const [k, x] of Object.entries(v)) o[k] = /Fils$/.test(k) && typeof x === 'number' ? Math.round(x * times) : grow(x);
            return o;
          }
          return v;
        };
        for (const table of db.tables) {
          if (/^(media|mediaBlobs|syncTombs)$/.test(table.name)) continue;
          const rows = await table.toArray();
          const next = rows.map(grow);
          if (JSON.stringify(next) !== JSON.stringify(rows))
            await db.transaction('rw', table, async () => {
              markRemote(Dexie.currentTransaction);
              await table.bulkPut(next);
            });
        }
        // a third tile on the cash card: money past the cash box this month (the owner's book has it)
        const month = new Date().toISOString().slice(0, 7);
        const ex = (await db.expenses.toArray()).find((e) => String(e.date ?? '').startsWith(month) && e.method !== 'credit');
        if (ex) await db.expenses.update(ex.id, { method: 'outside' });
        const cs = await db.customers.toArray();
        for (const c of cs.slice(0, 2)) await db.customers.update(c.id, { type: 'company', companyName: 'AL MAJID TRANSPORT & GENERAL CONTRACTING COMPANY L.L.C BRANCH DUBAI' });
        const ss = await db.suppliers.toArray();
        for (const s of ss.slice(0, 3)) await db.suppliers.update(s.id, { name: 'AL NOOR JAPANESE & KOREAN AUTO SPARE PARTS TRADING CO. L.L.C (BRANCH 2)' });
        const os = await db.orders.toArray();
        return { jobs: os.map((o) => o.id), customers: cs.slice(0, 3).map((c) => c.id) };
      },
      { times: TIMES },
    );
    const routes = [...ROUTES, ...ids.jobs.flatMap((id) => ['', '?tab=car', '?tab=notes'].map((tab) => `#/orders/${id}${tab}`)), ...ids.customers.map((id) => `#/customers/${id}`)];
    for (const r of routes) {
      await page.goto(BASE + r);
      await page.waitForTimeout(1200);
      await look(page, r, out, width);
    }
    // a job's payment sheet (the main button «Pay» where a job has one)
    for (const id of ids.jobs) {
      await page.goto(BASE + `#/orders/${id}`);
      await page.waitForTimeout(1200);
      const pay = page.locator('.sticky-bar button, .desk-job-main button').filter({ hasText: /^(Pay|Оплата|Оплатить)/ }).first();
      if (!(await pay.count())) continue;
      await pay.click({ timeout: 3000 }).catch(() => undefined);
      await page.waitForTimeout(900);
      if (await page.locator('[role="dialog"]').count()) await look(page, `#/orders/${id} → payment`, out, width);
      await page.keyboard.press('Escape').catch(() => undefined);
    }
    // a money sheet with a big sum typed: income, expense
    for (const word of [/^(Income|Приход)$/, /^(Expense|Расход)$/]) {
      await page.goto(BASE + '#/money?tab=book');
      await page.waitForTimeout(1200);
      const b = page.locator('button').filter({ hasText: word }).first();
      if (!(await b.count())) continue;
      await b.click({ timeout: 3000 }).catch(() => undefined);
      await page.waitForTimeout(900);
      const input = page.locator('[role="dialog"] .money-big input').first();
      if (await input.count()) await input.fill('1234567.89').catch(() => undefined);
      await page.waitForTimeout(400);
      if (await page.locator('[role="dialog"]').count()) await look(page, `#/money?tab=book → ${word.source}`, out, width);
      await page.keyboard.press('Escape').catch(() => undefined);
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape').catch(() => undefined);
    }
    // sheets with sums: a line of a job, an operation of the book, a debtor's card
    for (const [r, selector] of [
      [`#/orders/${ids.jobs[0]}`, '.job-lines .list-row'],
      [`#/orders/${ids.jobs[1]}`, '.job-lines .list-row'],
      ['#/money?tab=book', '.screen[data-role="top"] .list .list-row.clickable, .page-shell .list .list-row.clickable'],
      ['#/money?tab=cash', '.screen[data-role="top"] .list .list-row.clickable, .page-shell .list .list-row.clickable'],
      ['#/money?tab=expenses', '.screen[data-role="top"] .list .list-row.clickable, .page-shell .list .list-row.clickable'],
      ['#/money?tab=debts', '.screen[data-role="top"] .list .list-row.clickable, .page-shell .list .list-row.clickable'],
      ['#/money?tab=salaries', '.screen[data-role="top"] .list .list-row.clickable, .page-shell .list .list-row.clickable'],
    ]) {
      await page.goto(BASE + r);
      await page.waitForTimeout(1200);
      if (await sheet(page, selector)) await look(page, `${r} → sheet ${selector.split(',')[0]}`, out, width);
      await page.keyboard.press('Escape').catch(() => undefined);
    }
    await ctx.close();
  }
  await browser.close();
  console.log(out.length ? out.join('\n') : 'nothing past its block');
})();
