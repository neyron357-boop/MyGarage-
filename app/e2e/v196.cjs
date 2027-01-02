const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.96 — the Money Tracker (the owner: «полностью переработать финансовую отчётность… чтобы владелец понимал без объяснений»).
 * An invented week typed through the app's own services on a clock set to its moments (nothing is the garage's): the owner's
 * money in two advances, expenses paid from them (one with a receipt photo, one without), a customer paying in cash and by
 * card, a purchase on credit repaid in part, the owner paying and taking money himself, cash handed back to him, a few fils
 * «received» to even the box, two counts (one short and explained). Then «Деньги → Money Tracker» on phones 375, 390 and 430
 * px (light and dark) and a PC 1440×900:
 * - the five tabs (Overview, Owner funds, Daily timeline, Expenses, Reconciliation), each sheet (an operation, «Received from
 *   owner», the export);
 * - the figures on the screen are the report's: the eight of the summary, each day's closing, actual and difference;
 * - v1.97 (note #85: «не понял этих блоков… убери»; the manager: «слова, блоки, которые могут вызвать вопросы»): no advance
 *   anywhere — the owner's money a plain list, no ADV numbers, no «% used», no funding source to link, none offered in the
 *   expense sheet; the cash said in one word on top, what waits for the manager listed under «Check before sending»;
 * - nothing wider than the screen, no text cut inside its box, no errors.
 * Screenshots — test-results/v196/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v196.cjs   (PHONES=390 — one phone;
 * LANG_UI=ru — the screens in Russian, the app's own default: longer words, the same checks of what sticks out)
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v196');
fs.mkdirSync(OUT, { recursive: true });
const PHONES = (process.env.PHONES || '375,390,430').split(',').map(Number);
const RU = process.env.LANG_UI === 'ru';
// The tracker's tabs by place (their words are the screen's language).
const TAB = { 'Owner funds': 1, Daily: 2, Invoices: 3, Expenses: 4, Reconciliation: 5 };
const DUBAI = (day, hhmm) => new Date(`${day}T${hhmm}:00+04:00`);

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

/** The invented week, each step at its own moment (the page's clock). Returns the advances' keys. */
async function seed(page) {
  const at = (day, hhmm) => page.clock.setFixedTime(DUBAI(day, hhmm));
  const run = (fn, arg) => page.evaluate(fn, arg);
  await at('2027-03-14', '08:00');
  const ids = await run(async () => {
    const { setOpeningBalances } = await import('/src/services/ledger.ts');
    const { saveOwner } = await import('/src/services/finance.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    await setOpeningBalances(12_000, 0);
    await (await import('/src/testGarage.ts')).addOwnerCategory();
    await saveOwner({ name: 'Oscar', categories: ['c_oscar'] });
    const job = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '96196' }, make: 'Nissan', model: 'Patrol', name: 'V196 Invented Customer', phone: '050 196 0196', docLanguage: 'en', complaint: '', arrivedNow: true });
    return { job: job.id };
  });
  const step = async (day, hhmm, fn, arg) => {
    await at(day, hhmm);
    return run(fn, arg);
  };
  const adv1 = await step('2027-03-14', '09:10', async () => {
    const { addOwnerFunds } = await import('/src/services/finance.ts');
    const { opKey } = await import('/src/domain/finance.ts');
    return opKey('income', (await addOwnerFunds({ amountFils: 200_000, method: 'cash', purpose: 'Parts for the Patrol', to: 'Rami' })).id);
  });
  await step(
    '2027-03-14',
    '11:30',
    async ({ job, adv }) => {
      const { addExpense } = await import('/src/services/money.ts');
      const { linkFunds } = await import('/src/services/finance.ts');
      const { opKey } = await import('/src/domain/finance.ts');
      const { db } = await import('/src/db/db.ts');
      const cat = (await db.expenseCategories.where('code').equals('other').first()).id;
      const receipt = await (await fetch('/e2e/fixtures/car.jpg')).blob();
      const e = await addExpense({ date: '2027-03-14', categoryId: cat, amountFils: 16_000, vatFils: 0, method: 'cash', vendor: 'V196 Tyres', note: 'Wheel balancing', orderId: job, receipt, overLimitComment: 'v196' });
      await linkFunds(opKey('expense', e.id), [{ adv, fils: 16_000 }]);
    },
    { job: ids.job, adv: adv1 },
  );
  await step(
    '2027-03-15',
    '10:00',
    async ({ job, adv }) => {
      const { addExpense } = await import('/src/services/money.ts');
      const { linkFunds } = await import('/src/services/finance.ts');
      const { opKey } = await import('/src/domain/finance.ts');
      const { db } = await import('/src/db/db.ts');
      const cat = (await db.expenseCategories.where('code').equals('parts').first()).id;
      const e = await addExpense({ date: '2027-03-15', categoryId: cat, amountFils: 52_000, vatFils: 0, method: 'cash', vendor: 'V196 Parts', note: 'Brake pads', orderId: job, overLimitComment: 'v196' });
      await linkFunds(opKey('expense', e.id), [{ adv, fils: 52_000 }]);
    },
    { job: ids.job, adv: adv1 },
  );
  await step(
    '2027-03-15',
    '12:00',
    async ({ job }) => {
      const { addPayment } = await import('/src/services/money.ts');
      await addPayment(job, { kind: 'prepayment', method: 'cash', amountFils: 45_000 });
      await addPayment(job, { kind: 'prepayment', method: 'card', amountFils: 30_000 });
    },
    { job: ids.job },
  );
  const credit = await step('2027-03-15', '13:00', async () => {
    const { addExpense } = await import('/src/services/money.ts');
    const { db } = await import('/src/db/db.ts');
    const cat = (await db.expenseCategories.where('code').equals('parts').first()).id;
    return (await addExpense({ date: '2027-03-15', categoryId: cat, amountFils: 90_000, vatFils: 0, method: 'credit', note: 'Gearbox', owedTo: { kind: 'new', name: 'V196 Lender' }, overLimitComment: 'v196' })).id;
  });
  await step('2027-03-15', '19:00', async () => {
    const { cashState, closeCashDay } = await import('/src/services/money.ts');
    await closeCashDay((await cashState()).expected);
  });
  await step('2027-03-16', '12:00', async (id) => (await import('/src/services/debts.ts')).payCredit(id, { amountFils: 40_000, method: 'cash' }), credit);
  await step('2027-03-16', '12:30', async () => {
    const { addExpense } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { db } = await import('/src/db/db.ts');
    const cat = (await db.expenseCategories.where('code').equals('salaries').first()).id;
    await addExpense({ date: '2027-03-16', categoryId: cat, amountFils: 50_000, vatFils: 0, method: 'outside', note: 'Paid by the owner', overLimitComment: 'v196' });
    await addIncome({ category: 'service', method: 'outside', amountFils: 120_000, note: 'Debt paid to the owner' });
  });
  await step(
    '2027-03-16',
    '17:00',
    async (adv) => {
      const { addCashMovement } = await import('/src/services/money.ts');
      const { linkFunds } = await import('/src/services/finance.ts');
      const { opKey } = await import('/src/domain/finance.ts');
      const back = await addCashMovement({ direction: 'out', amountFils: 50_000, reason: 'collection', note: 'Handed to Oscar' });
      await linkFunds(opKey('movement', back), [{ adv, fils: 50_000 }]);
    },
    adv1,
  );
  await step('2027-03-16', '19:00', async () => (await import('/src/services/money.ts')).closeCashDay(98_500, 'Change given wrong'));
  const adv2 = await step('2027-03-17', '09:00', async () => {
    const { addOwnerFunds } = await import('/src/services/finance.ts');
    const { opKey } = await import('/src/domain/finance.ts');
    return opKey('income', (await addOwnerFunds({ amountFils: 100_000, method: 'cash', purpose: 'Oil and filters' })).id);
  });
  await step('2027-03-17', '11:15', async () => {
    const { addExpense } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { db } = await import('/src/db/db.ts');
    const cat = (await db.expenseCategories.where('code').equals('tools').first()).id;
    await addExpense({ date: '2027-03-17', categoryId: cat, amountFils: 15_000, vatFils: 0, method: 'cash', vendor: 'V196 Hardware', note: 'Shop gloves and rags', overLimitComment: 'v196' });
    await addIncome({ category: 'other', method: 'cash', amountFils: 35, note: 'Rounding' });
  });
  // «Now»: the evening of the 17th — and from here the clock runs (a fixed clock would hold the screens' moves half-way).
  await page.clock.setSystemTime(DUBAI('2027-03-17', '18:30'));
  return { adv1, adv2 };
}

/** What sticks out: wider than the screen, or text cut inside its own box. */
async function overflow(page, scope) {
  return page.evaluate((scope) => {
    const w = document.documentElement.clientWidth;
    const out = [];
    const roots = [...document.querySelectorAll(scope)].filter((r) => r.getBoundingClientRect().width > 0);
    for (const root of roots) {
      for (const el of root.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        // Inside a row that scrolls sideways (chips, tabs) going past the edge is the row's way.
        if (el.closest('.chip-row, .scroll-tabs, .fade-row, [data-fin-scroll], .mantine-ScrollArea-root')) continue;
        if (r.right > w + 1 && r.left < w) out.push(`past the edge: ${el.className || el.tagName} ${Math.round(r.right)}>${w} «${(el.textContent || '').trim().slice(0, 40)}»`);
        const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (hasText && (cs.overflow === 'hidden' || cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1) out.push(`cut: ${el.className || el.tagName} «${(el.textContent || '').trim().slice(0, 40)}»`);
      }
    }
    return [...new Set(out)].slice(0, 12);
  }, scope);
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const watch = (page, name) => {
    page.on('pageerror', (e) => errors.push(`${name} page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket|standardFontDataUrl/.test(m.text()) && errors.push(`${name} console: ${m.text()}`));
  };

  /** One device: a fresh app, the invented week, then the screens. */
  async function device({ name, viewport, phone, scheme = 'light', full = false }) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, locale: 'en-GB', colorScheme: scheme });
    await ctx.addInitScript(
      ({ scheme, lang }) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.lang', lang);
        localStorage.setItem('mygarage.scheme', scheme);
      },
      { scheme, lang: RU ? 'ru' : 'en' },
    );
    const page = await ctx.newPage();
    watch(page, name);
    await page.clock.setFixedTime(DUBAI('2027-03-14', '07:55'));
    await page.goto(BASE + '#/money');
    await page.locator('[data-fin-open]').waitFor({ timeout: 30000 });
    const keys = await seed(page);
    await page.addStyleTag({ content: '.mantine-Notifications-root { display: none !important; }' });
    const shot = async (n) => page.screenshot({ path: path.join(OUT, `${RU ? 'ru-' : ''}${name}-${n}.png`) });
    const fin = phone ? '.screen[data-role="top"] .fin' : '.fin';
    const scroller = phone ? '.screen[data-role="top"] .screen-scroll' : null;
    const scrollTo = async (sel) => {
      await page.locator(sel).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(250);
    };
    const top = async () => {
      if (scroller) await page.evaluate((s) => document.querySelector(s)?.scrollTo(0, 0), scroller);
      else await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
    };
    // A screen that has come in (the phone's stack moves it from the side).
    const settled = async () => {
      await page.waitForFunction(() => {
        const s = document.querySelector('.screen[data-role="top"]');
        return !s || Math.abs(s.getBoundingClientRect().left) < 0.5;
      });
      await page.waitForTimeout(200);
    };
    // A tab of the tracker; its pill slides — the picture after it stops.
    const tab = async (word) => {
      // (v1.162: a phone's tabs are rows at the end of the overview, each a screen of its own.)
      if (phone) {
        const key = { 'Owner funds': 'owner', Daily: 'days', Invoices: 'invoices', Expenses: 'expenses', Reconciliation: 'count' }[word];
        const row = page.locator(`[data-fin-rest-row="${key}"]`).locator('visible=true');
        if (!(await row.count())) await page.locator('.screen[data-role="top"] .nav-back').click();
        await row.click();
        await settled();
        return;
      }
      await page.locator('.fin .scroll-tabs:not([data-segmented]) > [role="tab"]').nth(TAB[word]).click();
      await page.waitForTimeout(450);
    };
    const look = async (what, scope = fin) => {
      const bad = await overflow(page, scope);
      check(!bad.length, `${name}: ${what} — nothing sticks out`, bad);
    };

    // The money screen leads to the tracker.
    await page.goto(BASE + '#/money');
    await page.locator('[data-fin-open]').click();
    await page.locator('[data-fin-overview]').waitFor();
    await settled();
    const s = await page.evaluate(async () => {
      const { loadFinance, reportOf } = await import('/src/services/finance.ts');
      const r = reportOf(await loadFinance(), { from: '2027-03-01', to: '2027-03-31' });
      return r.summary;
    });
    // The figures of the report (March) — as the invented week makes them.
    check(s.openingFils === 12_000 && s.ownerCashFils === 300_000 && s.customerCashFils === 45_000, `${name}: opening, owner, customers`, [s.openingFils, s.ownerCashFils, s.customerCashFils]);
    check(s.spentFils === 123_000 && s.returnedFils === 50_000, `${name}: spent (160 + 520 + 400 + 150) and returned`, [s.spentFils, s.returnedFils]);
    check(s.closingFils === 98_500 + 100_000 - 15_000 + 35, `${name}: remaining cash`, s.closingFils);
    check(s.outstandingCreditFils === 50_000 && s.ownerDirect.collectedFils === 120_000 && s.ownerDirect.paidFils === 50_000, `${name}: credit owed, owner direct`, [s.outstandingCreditFils, s.ownerDirect]);
    check(!s.fullyReconciled, `${name}: not fully reconciled (not counted after the last operation, a proposal waits)`, s.notReconciled);
    // v1.116: on the screen — the cash with what came and went, who owes whom, the owner's money (the eight figures stay in the files).
    if (!phone) {
    const cash = await page.locator('[data-fin-cash]').evaluate((e) => ({ fils: Number(e.dataset.finCash), text: e.textContent, cells: [...e.querySelectorAll('.fin-cash-fils')].map((x) => Math.round(Number(x.textContent.replace('−', '-').replace(/[^\d.-]/g, '')) * 100)) }));
    check(cash.fils === s.closingFils && /1,835\.35/.test(cash.text) && cash.cells[0] === 12_000 && cash.cells.reduce((a, b) => a + b, 0) === cash.fils, `${name}: the cash — was, came, went, the count's difference, there is`, cash);
    const tiles = Object.fromEntries(await page.locator('[data-fin-tile]').evaluateAll((els) => els.map((e) => [e.dataset.finTile, e.querySelector('.fin-kpi-value').textContent])));
    check(tiles.owe === '500.00' && tiles.given === '3,000.00' && tiles.back === '500.00', `${name}: we owe, the owner's money given and handed back`, tiles);
    // The cash in one word on top; what waits for the manager under «Check before sending».
    // (v1.116: the word stands on the cash's own card.)
    const status = (await page.locator('[data-fin-cash]').textContent()).replace(/\s+/g, ' ');
    // The count of the 16th was 5.00 short (explained); later days not counted — the period's word is the count's.
    check(RU ? /Недостача в кассе 5\.00/i.test(status) : /Cash short 5\.00/.test(status), `${name}: the cash's word on top`, status.slice(0, 120));
    check((await page.locator('[data-fin-checks] li').count()) > 0, `${name}: the manager's checks listed`);
    } else check(Number(await page.locator('[data-fin-rest-row="count"] .fin-go-count').innerText()) > 0, `${name}: what the manager checks — counted on «Сверка»`);
    check(!/reconciled|сверено/i.test(await page.locator(fin).textContent()), `${name}: no «reconciled» word`);
    await shot('1-overview');
    await look('overview');
    if (full) {
      await scrollTo('[data-fin-why]');
      await shot('2-overview-why');
      await top();
    }

    // Owner funds (note #85): what the owner gave — a plain list with its total; no advance cards, numbers or «% used».
    await tab('Owner funds');
    await page.locator('[data-fin-owner]').first().waitFor();
    const given = (await page.locator('[data-fin-given]').textContent()).replace(/\s+/g, ' ');
    check(/3,000\.00/.test(given) && /2,000\.00/.test(given) && /1,000\.00/.test(given), `${name}: the owner's money — 2,000 and 1,000, 3,000 in all`, given.slice(0, 200));
    const ownerTab = (await page.locator(fin).textContent()).replace(/\s+/g, ' ');
    check((await page.locator('[data-fin-adv], [data-fin-advance]').count()) === 0 && !/ADV-|% used|% использовано/.test(ownerTab), `${name}: no advances on the owner's tab`);
    await shot('4-owner');
    await look('owner funds');
    // «Received from owner» — the amount, the way, the day.
    await page.locator('[data-fin-receive-open]').click();
    await page.locator('[data-fin-receive]').waitFor();
    await page.waitForTimeout(450);
    await shot('6-receive');
    await look('receive sheet', '.fin-sheet');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(450);

    // Daily timeline: the 16th — closing 990, counted 985, difference −5.
    await tab('Daily');
    await page.locator('[data-fin-days]').waitFor();
    const d16 = (await page.locator('[data-fin-day="2027-03-16"] .fin-day-flow').textContent()).replace(/\s+/g, ' ');
    check(RU ? /990\.00/.test(d16) && /985\.00/.test(d16) && /−5\.00/.test(d16) : /Closing 990\.00/.test(d16) && /Actual 985\.00/.test(d16) && /Difference −5\.00/.test(d16), `${name}: the 16th — closing, actual, difference`, d16);
    await shot('7-days');
    await look('days');
    if (full) {
      await scrollTo('[data-fin-day="2027-03-16"]');
      await shot('8-day-16');
    }
    // An operation: the expense with its receipt — how it was paid in plain words, cash after; no advance.
    await page.locator('[data-fin-row]', { hasText: 'Wheel balancing' }).first().click();
    await page.locator('[data-fin-op]').waitFor();
    await page.waitForTimeout(450);
    const opText = (await page.locator('[data-fin-op]').textContent()).replace(/\s+/g, ' ');
    check(!/ADV-/.test(opText) && /160\.00/.test(opText) && (RU ? /Оплачено из кассы/ : /Paid from the cash box/).test(opText), `${name}: the expense — paid from the cash box, no advance`, opText.slice(0, 200));
    // Its own change log: added (the link to an advance the week made is not said — v1.97).
    const changes = await page.locator('[data-fin-record-changes] .fin-change').allTextContents();
    check(changes.length >= 1 && !changes.some((c) => /ADV-|paid from|оплачено из аванса/.test(c)), `${name}: the record's changes listed, no advance link`, changes);
    await shot('9-op');
    await look('operation sheet', '.fin-sheet');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(450);

    // Expenses: filters, «Receipt not attached».
    await top();
    await tab('Expenses');
    await page.locator('[data-fin-expenses]').waitFor();
    check((await page.locator('[data-fin-expense]').count()) >= 5, `${name}: the expenses listed`);
    check((await page.getByText(RU ? 'Чек не приложен' : 'Receipt not attached').count()) > 0, `${name}: «Receipt not attached» said`);
    await shot('10-expenses');
    await look('expenses');
    // An expense not linked to anything: nothing to link it to — no «funding source», no button.
    await page.locator('[data-fin-expense]', { hasText: 'Shop gloves' }).first().click();
    await page.locator('[data-fin-op]').waitFor();
    await page.waitForTimeout(450);
    check((await page.locator('[data-fin-link], [data-fin-link-sheet]').count()) === 0, `${name}: no «link to an advance» on an expense`);
    await shot('11-expense-op');
    await look('expense sheet', '.fin-sheet');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // Reconciliation: expected, actual, difference; the changes kept.
    await top();
    await tab('Reconciliation');
    await page.locator('[data-fin-count]').waitFor();
    const exp = (await page.locator('[data-fin-expected] .fin-kpi-value').textContent()).trim();
    check(exp === '1,835.35', `${name}: expected at the end`, exp);
    await shot('12-count');
    await look('reconciliation');
    if (full) {
      await scrollTo('[data-fin-changes]');
      await shot('13-changes');
      await top();
    }

    // The export sheet: PDF, Excel, the WhatsApp text.
    if (phone) await page.locator('.screen[data-role="top"] .nav-back').click();
    await page.waitForTimeout(phone ? 900 : 0);
    await page.locator('[data-fin-export-open]').click();
    await page.locator('[data-fin-export]').waitFor();
    await page.locator('[data-fin-pdf]:not([disabled])').waitFor({ timeout: 30000 });
    await page.waitForTimeout(400);
    const text = await page.locator('textarea[data-fin-text], [data-fin-text] textarea').first().inputValue();
    check(text.startsWith('CASH REPORT\nPeriod: 1 March 2027 – 17 March 2027'), `${name}: the text's head`, text.slice(0, 80));
    check(/Closing cash: 1,835\.35 AED\nActual cash: not counted\nDifference: not counted/.test(text), `${name}: the text's end — not counted after the last operation`, text.slice(0, 600));
    await shot('14-export');
    await look('export sheet', '.fin-sheet');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // The expense sheet: no advances offered (v1.97).
    if (full) {
      await page.goto(BASE + '#/money?tab=expenses&add=1');
      await page.locator('[role="dialog"]').first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(800);
      check((await page.locator('[data-fin-advance-pick], [data-fin-pick-adv]').count()) === 0, `${name}: the expense sheet offers no advances`);
      await shot('15-expense-sheet');
    }
    await ctx.close();
    return keys;
  }

  try {
    for (const w of PHONES) await device({ name: `phone${w}`, viewport: { width: w, height: 844 }, phone: true, full: w === 390 });
    await device({ name: 'phone390-dark', viewport: { width: 390, height: 844 }, phone: true, scheme: 'dark' });
    await device({ name: 'pc1440', viewport: { width: 1440, height: 900 }, phone: false, full: true });
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('\nFAIL\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok — screenshots in test-results/v196/');
})();
