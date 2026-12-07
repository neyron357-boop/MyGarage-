const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * Feedback #42 — «Выписка» as Excel too, and so in «По месяцам» (a phone 390×844 with touch and a PC 1440×900; every name and
 * number is made up):
 * - «Долги» → the customer's card → «Выписка»: «PDF · Excel» in a row, «Отправить» under them; «Excel» hands over a workbook
 *   («Statement · Invoices · Payments · Invoice lines») with the sheet's figures — invoiced, paid, balance due;
 * - «По месяцам» → a month → «Выписка» → «Excel»: the workbook of that month's invoices only.
 * The workbook's sheets are drawn as a page too (roughly as Excel shows them) — to look at. Screenshots — test-results/statement-excel/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/statementexcel.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'statement-excel');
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

async function seed(page) {
  await page.goto(BASE + '#/');
  await page.waitForTimeout(800);
  return page.evaluate(async () => {
    const { checkIn } = await import(window.__url('services/orders.ts'));
    const { createCustomer } = await import(window.__url('services/customers.ts'));
    const { addItem } = await import(window.__url('services/estimate.ts'));
    const { approveAll, leaveOnDebt } = await import(window.__url('services/flow.ts'));
    const { quickInvoice } = await import(window.__url('services/money.ts'));
    const { addDebtPayment } = await import(window.__url('services/debts.ts'));
    const sig = new Blob(['sig'], { type: 'image/png' });
    const fleet = await createCustomer({ name: 'Fleet Desk', phone: '050 777 4200', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'EXCEL FLEET LLC', trn: '100000000000042' });
    const jobs = [];
    for (const [number, model, day, lines] of [
      ['42001', 'Coaster', '2026-10-06', [['part', 'BRAKE PADS', 2, 18000], ['labor', 'LABOR CHARGE', 1, 15000]]],
      ['42002', 'Hiace', '2026-10-21', [['labor', 'AC SERVICE', 1, 25000]]],
      ['42003', 'Rosa', '2026-11-12', [['part', 'OIL FILTER', 1, 4500], ['labor', 'OIL CHANGE', 1, 12000]]],
    ]) {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'M', number }, make: 'Toyota', model, customerId: fleet.id, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, day });
      for (const [kind, title, qty, price] of lines) await addItem(o.id, { kind, block: 'A', titleEn: title, qty, unitPriceFils: price, vatRateBp: 500 });
      await approveAll(o.id);
      const inv = await quickInvoice(o.id, { day });
      await leaveOnDebt(o.id, { amountFils: inv.totalFils, dueDate: '2026-12-31', signature: sig });
      jobs.push({ id: o.id, number: inv.number, total: inv.totalFils });
    }
    await addDebtPayment({ customerId: fleet.id, amountFils: jobs[0].total + 10000, method: 'transfer', date: '2026-11-20' });
    return { fleet: fleet.id, jobs };
  });
}

/** The workbook's cells as the page reads them: sheet → rows of { v, bold, fill, color, merged } (stored ZIP, shared strings). */
async function readBook(page, bytes) {
  return page.evaluate(async (b64) => {
    const { unzip } = await import(window.__url('domain/zip.ts'));
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const files = await unzip(bin);
    const text = (n) => new TextDecoder().decode(files.get(n));
    const doc = (n) => new DOMParser().parseFromString(text(n), 'application/xml');
    const strings = [...doc('xl/sharedStrings.xml').getElementsByTagName('si')].map((si) => si.textContent);
    const st = doc('xl/styles.xml');
    const fonts = [...st.getElementsByTagName('fonts')[0].children].map((f) => ({ bold: !!f.getElementsByTagName('b').length, color: f.getElementsByTagName('color')[0]?.getAttribute('rgb')?.slice(2), size: +(f.getElementsByTagName('sz')[0]?.getAttribute('val') ?? 10), italic: !!f.getElementsByTagName('i').length }));
    const fills = [...st.getElementsByTagName('fills')[0].children].map((f) => f.getElementsByTagName('fgColor')[0]?.getAttribute('rgb')?.slice(2));
    const fmts = new Map([...st.getElementsByTagName('numFmt')].map((n) => [n.getAttribute('numFmtId'), n.getAttribute('formatCode')]));
    const xfs = [...st.getElementsByTagName('cellXfs')[0].children].map((x) => ({ font: fonts[+x.getAttribute('fontId')], fill: fills[+x.getAttribute('fillId')], fmt: fmts.get(x.getAttribute('numFmtId')) ?? x.getAttribute('numFmtId'), align: x.getElementsByTagName('alignment')[0]?.getAttribute('horizontal'), top: x.getAttribute('borderId') !== '0' }));
    const names = [...doc('xl/workbook.xml').getElementsByTagName('sheet')].map((s) => s.getAttribute('name'));
    const day = (n) => new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const show = (v, fmt) => {
      if (typeof v !== 'number') return v;
      if (/dd\/mm\/yyyy/.test(fmt)) return day(v).split('-').reverse().join('/');
      if (fmt === 'mmmm yyyy') return `${MONTH[+day(v).slice(5, 7) - 1]} ${day(v).slice(0, 4)}`;
      if (fmt === 'mmm yyyy') return `${MON[+day(v).slice(5, 7) - 1]} ${day(v).slice(0, 4)}`;
      if (/#,##0\.00/.test(fmt)) return (v < 0 ? `(${(-v).toLocaleString('en-US', { minimumFractionDigits: 2 })})` : v.toLocaleString('en-US', { minimumFractionDigits: 2 }));
      // '[=1]0 "invoice";0 "invoices"' — one, or more
      const units = [...(fmt ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      return units.length ? `${v} ${v === 1 ? units[0] : units.at(-1)}` : String(v);
    };
    return names.map((name, i) => {
      const sh = doc(`xl/worksheets/sheet${i + 1}.xml`);
      const widths = [...sh.getElementsByTagName('col')].map((c) => +c.getAttribute('width'));
      const merged = [...sh.getElementsByTagName('mergeCell')].map((m) => m.getAttribute('ref'));
      const rows = [...sh.getElementsByTagName('row')].map((r) => ({
        r: +r.getAttribute('r'),
        h: +(r.getAttribute('ht') ?? 15),
        cells: [...r.getElementsByTagName('c')].map((c) => {
          const s = xfs[+(c.getAttribute('s') ?? 0)];
          const vEl = c.getElementsByTagName('v')[0];
          const raw = vEl ? (c.getAttribute('t') === 's' ? strings[+vEl.textContent] : c.getAttribute('t') === 'str' ? vEl.textContent : +vEl.textContent) : '';
          const col = c.getAttribute('r').replace(/\d+/g, '');
          return { col, text: show(raw, s.fmt), f: c.getElementsByTagName('f')[0]?.textContent, ...s };
        }),
      }));
      return { name, widths, merged, rows };
    });
  }, Buffer.from(bytes).toString('base64'));
}

/** The sheets drawn as a page, roughly as Excel shows them — to look at. */
async function drawBook(browser, book, file) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const colIdx = (c) => [...c].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = book
    .map((sh) => {
      const n = Math.max(sh.widths.length, ...sh.rows.flatMap((r) => r.cells.map((c) => colIdx(c.col) + 1)));
      const span = new Map(sh.merged.map((m) => [m.split(':')[0], colIdx(m.split(':')[1].replace(/\d+/g, '')) - colIdx(m.split(':')[0].replace(/\d+/g, '')) + 1]));
      const body = sh.rows
        .map((r) => {
          const tds = [];
          for (let i = 0; i < n; i++) {
            const c = r.cells.find((x) => colIdx(x.col) === i);
            const k = span.get(`${String.fromCharCode(65 + i)}${r.r}`) ?? 1;
            const style = c ? [c.font?.bold ? 'font-weight:700' : '', c.font?.italic ? 'font-style:italic' : '', c.font?.color ? `color:#${c.font.color}` : '', c.fill ? `background:#${c.fill}` : '', `font-size:${(c.font?.size ?? 10) * 1.3}px`, c.align ? `text-align:${c.align}` : typeof c.text === 'string' && /^[\d(][\d,.()]*$/.test(c.text) ? 'text-align:right' : '', c.top ? 'border-top:1px solid #333' : ''].filter(Boolean).join(';') : '';
            tds.push(`<td ${k > 1 ? `colspan="${k}"` : ''} style="${style}" title="${esc(c?.f ?? '')}">${esc(c?.text)}</td>`);
            i += k - 1;
          }
          return `<tr style="height:${r.h * 1.3}px">${tds.join('')}</tr>`;
        })
        .join('');
      const cols = sh.widths.map((w) => `<col style="width:${w * 7.5}px">`).join('');
      return `<h3>${esc(sh.name)}</h3><table><colgroup>${cols}</colgroup>${body}</table>`;
    })
    .join('');
  await page.setContent(`<style>body{font-family:Arial;margin:16px}table{border-collapse:collapse;table-layout:fixed;margin-bottom:28px}td{padding:2px 5px;white-space:nowrap;overflow:hidden;border-right:1px solid #f0f0f0;border-bottom:1px solid #f5f5f5}h3{font:600 13px Arial;color:#666;margin:8px 0}</style>${html}`);
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } }), locale: 'ru-RU', acceptDownloads: true });
      await ctx.addInitScript(() => {
        localStorage.setItem('mygarage.feedback', '0');
        window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      const ids = await seed(page);
      const total = ids.jobs.reduce((a, j) => a + j.total, 0);
      const paid = ids.jobs[0].total + 10000;
      const money = (fils) => String(fils / 100);

      // «Долги» → the customer's card → «Выписка».
      await page.goto(`${BASE}#/money?tab=debts`);
      // A phone — the customer's card; a PC (v1.56) — its row in the table, «Выписка» in its panel.
      if (phone) {
        const card = top('.debt-card').filter({ hasText: 'EXCEL FLEET' }).first();
        await card.waitFor({ timeout: 15000 });
        if (!(await card.locator('[data-debtor-statement]').isVisible().catch(() => false))) await tap(card.locator('.list-row').first());
        await tap(card.locator('[data-debtor-statement]'));
      } else {
        const row = page.locator('[data-debts-desk] .dt tbody tr[data-row]').filter({ hasText: 'EXCEL FLEET' }).first();
        await row.waitFor({ timeout: 15000 });
        await row.click();
        await tap(page.locator('[data-debtor-panel] .ddesk-p-actions [data-debtor-statement]'));
      }
      const sheet = page.locator('[data-statement]');
      await sheet.waitFor();
      await tap(sheet.locator('[data-statement-period="all"]'));
      await page.waitForTimeout(900);
      const [pdfBox, xlBox, sendBox] = await Promise.all(['[data-statement-pdf]', '[data-statement-excel]', '[data-statement-send]'].map((s) => sheet.locator(s).boundingBox()));
      check(!!pdfBox && !!xlBox && Math.abs(pdfBox.y - xlBox.y) < 2 && xlBox.x > pdfBox.x, `${view}: «PDF · Excel» in a row`);
      check(!!sendBox && sendBox.y > xlBox.y + 30 && sendBox.width > xlBox.width * 1.7, `${view}: «Отправить» under them, the width of the sheet`);
      check(/Excel/.test(await sheet.locator('[data-statement-excel]').innerText()), `${view}: the button says «Excel»`);
      await sheet.locator('[data-statement-excel]').scrollIntoViewIfNeeded();
      await shot('sheet');

      const download = page.waitForEvent('download', { timeout: 15000 });
      await tap(sheet.locator('[data-statement-excel]'));
      const file = await download;
      const name = file.suggestedFilename();
      // «All time» — from its first invoice to today, as its «Invoices of» says.
      check(/^Statement - EXCEL FLEET LLC - 2026-10-06 - \d{4}-\d\d-\d\d\.xlsx$/.test(name), `${view}: the file — ${name}`);
      const book = await readBook(page, fs.readFileSync(await file.path()));
      check(book.map((s) => s.name).join(',') === 'Statement,Invoices,Payments,Invoice lines', `${view}: the sheets — ${book.map((s) => s.name).join(' · ')}`);
      const cells = (sheetName) => book.find((s) => s.name === sheetName).rows.flatMap((r) => r.cells);
      const fig = (label) => {
        const r = book[0].rows.find((x) => x.cells[0]?.text === label);
        return r?.cells[1]?.text;
      };
      check(fig('Invoiced') === (total / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }), `${view}: Invoiced ${fig('Invoiced')} (${money(total)})`);
      check(fig('Paid') === (paid / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }), `${view}: Paid ${fig('Paid')} (${money(paid)})`);
      check(fig('Balance due') === ((total - paid) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }), `${view}: Balance due ${fig('Balance due')}`);
      for (const j of ids.jobs) check(cells('Invoices').some((c) => c.text === j.number), `${view}: «Invoices» — ${j.number}`);
      check(cells('Invoices').some((c) => c.text === 'PAID') && cells('Invoices').some((c) => c.text === 'PART PAID') && cells('Invoices').some((c) => c.text === 'UNPAID'), `${view}: «Invoices» — PAID · PART PAID · UNPAID`);
      check(cells('Statement').some((c) => c.text === 'October 2026') && cells('Statement').some((c) => c.text === 'November 2026'), `${view}: «Statement» — the summary by month`);
      check(cells('Invoice lines').some((c) => c.text === 'BRAKE PADS') && cells('Invoice lines').some((c) => c.text === 'OIL FILTER'), `${view}: «Invoice lines» — each invoice's lines`);
      if (!phone) await drawBook(browser, book, `${OUT}/book-all.png`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);

      // «По месяцам» → October → «Выписка» → «Excel»: that month's invoices only.
      await page.goto(`${BASE}#/money/months?who=${ids.fleet}&month=2026-10`);
      const tile = top('[data-month-statement]');
      await tile.waitFor({ timeout: 15000 });
      await tap(tile);
      await sheet.waitFor();
      await page.waitForTimeout(900);
      await shot('months-sheet');
      const download2 = page.waitForEvent('download', { timeout: 15000 });
      await tap(sheet.locator('[data-statement-excel]'));
      const file2 = await download2;
      check(/2026-10-01 - 2026-10-31\.xlsx$/.test(file2.suggestedFilename()), `${view}: «По месяцам» — the month's file (${file2.suggestedFilename()})`);
      const month = await readBook(page, fs.readFileSync(await file2.path()));
      const inv = month.find((s) => s.name === 'Invoices').rows.flatMap((r) => r.cells).map((c) => c.text);
      check(inv.includes(ids.jobs[0].number) && inv.includes(ids.jobs[1].number) && !inv.includes(ids.jobs[2].number), `${view}: «По месяцам» — October's invoices only`);
      if (!phone) await drawBook(browser, month, `${OUT}/book-october.png`);
      await ctx.close();
    }
  } catch (e) {
    errors.push(`crash: ${e.stack || e}`);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAIL\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
