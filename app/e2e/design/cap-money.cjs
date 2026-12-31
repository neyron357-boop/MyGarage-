/* «Деньги» — the money of the phone: the book, the cash, the expenses, the salaries, the debts, the Money Tracker.  node cap-money.cjs <part>…  (parts — at the end) */
const fs = require('fs');
const path = require('path');
const { open, launch } = require('./lib.cjs');
const month = require('./cap-money-seed.cjs');
const TMP = path.join(__dirname, 'tmp-money');
fs.mkdirSync(TMP, { recursive: true });
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const TOP = '.screen[data-role="top"]';
const F = 'src/features/money/';

function hands(p) {
  const { page } = p;
  const blur = async () => { await page.evaluate(() => document.activeElement?.blur?.()); await p.wait(250); };
  const take = async (name, title, group, fn) => {
    if (ONLY.length && !ONLY.includes(name)) { if (!fn.always) return; }
    try {
      const o = (await fn()) || {};
      await blur();
      await p.snap(name, { title, group, ...o });
    } catch (e) {
      console.log(`FAIL ${name}: ${String(e.message).split('\n').slice(0, 3).join(' | ')}`);
      await page.screenshot({ path: `${TMP}/fail-${name}.png` }).catch(() => 0);
      await p.close().catch(() => 0);
    }
  };
  /** The sum of the open sheet. */
  const sum = (v) => p.sheet().locator('input[inputmode="decimal"]').first().fill(String(v));
  const note = (v) => p.sheet().getByLabel('Заметка').first().fill(v);
  const btn = (w, root = p.sheet()) => root.locator('button, a').filter({ hasText: w }).first();
  /** The pad signed: a hand's curve. */
  const sign = async () => {
    const c = page.locator('.sig-pad canvas').last();
    await c.scrollIntoViewIfNeeded();
    await p.wait(300);
    const b = await c.boundingBox();
    const at = (x, y) => [b.x + b.width * x, b.y + b.height * y];
    await page.mouse.move(...at(0.2, 0.6));
    await page.mouse.down();
    for (const [x, y] of [[0.24, 0.3], [0.28, 0.25], [0.3, 0.5], [0.32, 0.72], [0.36, 0.45], [0.41, 0.4], [0.43, 0.6], [0.47, 0.42], [0.52, 0.55], [0.56, 0.38], [0.6, 0.56], [0.66, 0.44], [0.74, 0.5], [0.82, 0.42]]) await page.mouse.move(...at(x, y), { steps: 4 });
    await page.mouse.up();
    await p.wait(300);
  };
  return { blur, take, sum, note, btn, sign };
}
const start = async (b) => { const p = await open(b, 'phone'); await month(p); return { p, h: hands(p), ids: p.ids }; };
/** Marks what is tapped by its words (a link needs a selector). */
const tag = (p, m) => p.page.evaluate((m) => { for (const [w, k] of Object.entries(m)) for (const e of document.querySelectorAll('.mantine-Modal-content button, .mantine-Modal-content a, .mantine-Modal-content label, .screen[data-role="top"] button, .screen[data-role="top"] a, .screen[data-role="top"] label')) if (e.textContent.trim().startsWith(w)) e.dataset.mg = k; }, m);
const TABS = [['.mantine-SegmentedControl-control:nth-of-type(1)', 'phone-money'], ['.mantine-SegmentedControl-control:nth-of-type(2)', 'phone-money-cash'], ['.mantine-SegmentedControl-control:nth-of-type(3)', 'phone-money-expenses'], ['.mantine-SegmentedControl-control:nth-of-type(4)', 'phone-money-salaries'], ['.mantine-SegmentedControl-control:nth-of-type(5)', 'phone-money-debts']];
const HEAD = [['[data-fin-open]', 'phone-money-tracker'], ['[data-money-excel]', 'phone-money-excel'], ['.zam-corner', 'phone-zam'], ['[data-more]', 'phone-more'], ['.tab-plus', 'phone-camera']];
const BOOK = [...HEAD, ['[data-till] button[aria-label="Приход"]', 'phone-money-in'], ['[data-till] button[aria-label="Расход"]', 'phone-money-out'], ['.till-sum', 'phone-money-moves'], ['[data-till-start]', 'phone-money-start'], ['[data-day-report-open]', 'phone-money-day-report'], ['.search-field, [data-search]', 'phone-money-found'], ['.ledger-filters .chip', 'phone-money-found'], ['[data-mg-row="pay"]', 'phone-money-op-payment'], ['[data-mg-row="out"]', 'phone-money-op-expense'], ['[data-mg-row="debt"]', 'phone-money-op-debt']];
/** The rows of the book that have a sheet of their own. */
const rowsOf = (p) => p.page.evaluate(() => { for (const e of document.querySelectorAll('.screen[data-role="top"] .list-row')) { const s = e.textContent; const k = /^Оплата долга/.test(s) ? 'debt' : /^Оплата заказа/.test(s) ? 'pay' : /Noor Radiators|Запчасти/.test(s) ? 'out' : ''; if (k) e.dataset.mgRow = k; } });

const parts = {
  /** «Учёт» and what opens off it. */
  async book(b) {
    const { p, h } = await start(b);
    const G = 'Учёт';
    const code = F + 'MoneyPage.tsx, ' + F + 'LedgerTab.tsx';
    await p.go('#/money', 1600);
    const marks = async () => { await tag(p, { 'Приход': 'in', 'Расход': 'out' }); await rowsOf(p); };
    await marks();
    await h.take('phone-money', 'Деньги · Учёт', G, async () => ({ fit: true, max: 1900, links: [...TABS, ...BOOK], code }));
    await h.take('phone-money-moves', 'Приход и расход месяца по способам', G, async () => {
      await p.sel('.till-figure').click();
      await p.wait(700);
      await marks();
      return { links: [...TABS, ...BOOK.filter((x) => x[1] !== 'phone-money-moves'), ['.till-sum', 'phone-money']], code: F + 'LedgerTab.tsx' };
    });
    await p.sel('.till-figure').click().catch(() => 0);
    await h.take('phone-money-found', 'Поиск и фильтры', G, async () => {
      await p.sel('input[placeholder="Номер, имя, заметка"]').fill('quoz');
      await p.sel('.ledger-filters .chip').nth(1).click();
      await p.sel('[data-ledger-found]').waitFor();
      await p.wait(500);
      await p.scrollBy(300);
      await p.wait(400);
      return { links: [...TABS, ...HEAD, ['.list-row', 'phone-money-op-expense']], code: F + 'LedgerTab.tsx' };
    });
    await p.go('#/', 600);
    await p.go('#/money', 1200);
    await h.take('phone-money-start', 'Начальный остаток', G, async () => {
      await p.sel('.till-figure').click();
      await p.wait(500);
      await p.sel('[data-till-start]').click();
      await p.sheet().waitFor();
      await p.wait(600);
      return { code: F + 'LedgerTab.tsx' };
    });
    await p.close();
    await h.take('phone-money-excel', 'Excel книги денег', G, async () => {
      await p.sel('[data-money-excel]').click();
      await p.sheet().waitFor();
      await p.wait(600);
      return { code: F + 'MoneySheetActions.tsx' };
    });
    await p.close();
    await h.take('phone-money-day-report', 'Отчёт дня', G, async () => {
      await p.sel('[data-day-report-open]').click();
      await p.page.locator('[data-day-figures]').waitFor();
      await p.page.waitForFunction(() => !document.querySelector('.mantine-Modal-content [data-loading], .mantine-Modal-content [data-day-wa][disabled]'), null, { timeout: 9000 }).catch(() => 0);
      await p.wait(500);
      return { h: 1180, links: [['[data-day-wa]', 'phone-wa-confirm']], code: F + 'DayReport.tsx' };
    });
    await p.close();
    await h.take('phone-money-empty', 'Пустой месяц', G, async () => {
      await p.go('#/money?month=2026-06', 1300);
      return { fit: true, links: [...TABS, ...HEAD], code: F + 'LedgerTab.tsx' };
    });
    await p.page.close();
  },
};
module.exports = { parts, start, hands, tag, TABS, HEAD, TOP, F, TMP, rowsOf };
for (const f of fs.readdirSync(__dirname).filter((x) => /^cap-money-p\d\.cjs$/.test(x)).sort()) Object.assign(parts, require('./' + f));
if (require.main === module) (async () => {
  const want = process.argv.slice(2);
  const b = await launch();
  for (const k of want.length ? want : Object.keys(parts)) {
    const t = Date.now();
    try { await parts[k](b); } catch (e) { console.log(`PART ${k}: ${e.stack}`); }
    console.log(`part ${k} ${((Date.now() - t) / 1000) | 0}s`);
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
