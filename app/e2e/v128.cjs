const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.28 — the owner, 02/12: «когда поставщик отправляет цены… скопировать весь текст из чата поставщика и вставить в заметках
 * заказа с отметкой названия поставщика». A job's notes with the manager's own note, a supplier's answer as written (a price
 * list of several lines), one written down by the AI from a voice message, one of a supplier with a long name — on a phone
 * 390×844 (light and dark) and a PC 1440×900: the header «Поставщик · …» over the words, the words as written (lines kept), the
 * time — the message's, nothing wider than the screen, no errors in the console. Every name and number made up.
 * The reading itself (a message → the prices on the lines → the note) is checked by src/services/waAuto.test.ts.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v128.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v128');
fs.mkdirSync(OUT, { recursive: true });

const LIST = '1. Radiator cap  org 45\n2. Radiator bottle  dupl 120\n+VAT\nDelivery tomorrow 10 am';
const VOICE = 'front brake pads original 180, aftermarket 95';
const LONG = 'AL EXAMPLE INTERNATIONAL AUTO SPARE PARTS TRADING LLC';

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
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  return page.evaluate(
    async ({ LIST, VOICE, LONG }) => {
      const { db } = await import('/src/db/db.ts');
      const order = (await db.orders.toArray()).find((o) => o.stage !== 'closed' && o.stage !== 'cancelled');
      const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
      await db.notes.bulkPut([
        { id: 'own-1', orderId: order.id, kind: 'text', text: 'Asked 3 suppliers for the radiator parts', createdAt: at(30) },
        { id: 'said:a', orderId: order.id, kind: 'text', text: LIST, said: { by: 'supplier', who: 'Noor Parts', supplierId: 'x', msg: 'false_1@c.us_A' }, createdAt: at(20) },
        { id: 'said:b', orderId: order.id, kind: 'text', text: VOICE, said: { by: 'supplier', who: 'Gulf Star Auto', msg: 'false_2@c.us_B', how: 'voice' }, createdAt: at(12) },
        { id: 'said:c', orderId: order.id, kind: 'text', text: 'cap 40 only taiwan', said: { by: 'supplier', who: LONG, msg: 'false_3@c.us_C' }, createdAt: at(5) },
      ]);
      return order.id;
    },
    { LIST, VOICE, LONG },
  );
}

async function check(page, name) {
  await page.waitForSelector('[data-note-said]', { timeout: 15000 });
  await page.waitForTimeout(700);
  const r = await page.evaluate(() => {
    // (v1.108: the history is a feed — a row a note, the newest first)
    const said = [...document.querySelectorAll('.hf-note[data-note-ai="supplier"]')].reverse();
    const vw = document.documentElement.clientWidth;
    return {
      // (the row's second line, without its time: the name, and «голосовое» for the words of a voice message)
      heads: said.map((b) => [...(b.querySelector('.hf-meta')?.children ?? [])].filter((x) => !x.matches('.hf-time')).map((x) => x.textContent).join('')),
      texts: said.map((b) => b.querySelector('.note-text')?.textContent),
      wide: [...document.querySelectorAll('.hf-note, .hf-note .note-text')].filter((e) => e.getBoundingClientRect().right > vw + 1).length,
      own: document.querySelectorAll('.hf-note:not([data-note-ai])').length,
    };
  });
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  return r;
}

(async () => {
  const browser = await launch();
  const errors = [];
  const fail = [];
  const runs = [
    { name: 'phone-light', viewport: { width: 390, height: 844 }, mobile: true, scheme: 'light' },
    { name: 'phone-dark', viewport: { width: 390, height: 844 }, mobile: true, scheme: 'dark' },
    { name: 'pc', viewport: { width: 1440, height: 900 }, mobile: false, scheme: 'light' },
  ];
  for (const run of runs) {
    const ctx = await browser.newContext({ viewport: run.viewport, deviceScaleFactor: 2, hasTouch: run.mobile, isMobile: run.mobile, colorScheme: run.scheme });
    await ctx.addInitScript((scheme) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.lang', 'ru');
      localStorage.setItem('mygarage.scheme', scheme);
    }, run.scheme);
    const page = await ctx.newPage();
    page.on('console', (m) => m.type() === 'error' && errors.push(`${run.name}: ${m.text()}`));
    page.on('pageerror', (e) => errors.push(`${run.name}: ${e.message}`));
    const id = await seed(page);
    await page.goto(`${BASE}#/orders/${id}?tab=notes`);
    const r = await check(page, run.name);
    console.log(run.name, JSON.stringify(r));
    // (v1.108: in the feed — the supplier's sign, the time, the name)
    const want = ['Noor Parts', 'Gulf Star Auto · голосовое', LONG];
    const heads = r.heads.map((h) => (h ?? '').replace(/\s*·\s*/g, ' · ').trim().replace(/^· /, ''));
    if (JSON.stringify(heads) !== JSON.stringify(want)) fail.push(`${run.name}: heads ${JSON.stringify(r.heads)}`);
    if (r.texts[0] !== LIST || r.texts[1] !== VOICE) fail.push(`${run.name}: texts ${JSON.stringify(r.texts)}`);
    if (r.wide) fail.push(`${run.name}: ${r.wide} wider than the screen`);
    if (r.own < 1) fail.push(`${run.name}: the manager's own note not drawn as his`);
    await ctx.close();
  }
  await browser.close();
  if (errors.length) fail.push(...errors);
  console.log(fail.length ? `FAIL\n${fail.join('\n')}` : 'OK');
  process.exit(fail.length ? 1 : 0);
})();
