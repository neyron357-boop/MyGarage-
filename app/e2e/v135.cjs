const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.35 (the owner: «заменить заметки в заказах на значения истории — по времени расписано каждое происшедшее касательно этого
 * заказа: в какое время добавили позиции, изменили, отправили инвойс, добавили цены, изменили цены… но чтобы продолжался
 * функционал заметки как раньше»): a job lived through by the app's own services — lines added, priced, a supplier's cost, a
 * quote sent, the customer's yes, the invoice and its message, a payment, a note — then its «История» tab: the tab's name, every
 * step in its time and order, the note between them, a new note written there as before. Phone 390×844 and PC 1440×900; shots in
 * test-results/v135/.
 *   node e2e/v135.cjs [base]   (a fresh dev server: npm run dev)
 */
const BASE = process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v135');
fs.mkdirSync(OUT, { recursive: true });

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

const errors = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
  if (!ok) errors.push(what);
};

async function run(browser, tag) {
  const phone = tag === 'phone';
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: phone, isMobile: phone });
  await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(180000);
  page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
  const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
  await page.goto(BASE + '#/');
  await page.waitForTimeout(1200);
  const job = await page.evaluate(async (n) => {
    const pause = () => new Promise((r) => setTimeout(r, 15));
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, updateItem, sendVersion } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { quickInvoice, addPayment } = await import('/src/services/money.ts');
    const { logMessage } = await import('/src/services/messages.ts');
    const { addNote } = await import('/src/services/notes.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'H', number: n }, make: 'Toyota', model: 'Camry', name: 'History Test', phone: '', docLanguage: 'en', complaint: 'Brakes noise', arrivedNow: true });
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'front brake pads', qty: 1 });
    await pause();
    const disc = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'brake disc', qty: 1, unitPriceFils: 20000 });
    await pause();
    await addNote(o.id, { text: 'Pads at 2 mm' });
    await pause();
    await updateItem(pads.id, { unitPriceFils: 25000 });
    await pause();
    await updateItem(disc.id, { costPriceFils: 14000, costBy: { offer: 'x', fils: 14000, who: 'AL NOOR AUTO' } });
    await pause();
    const v = await sendVersion(o.id, { via: 'whatsapp' });
    await logMessage({ orderId: o.id, customerId: o.customerId, channel: 'whatsapp', template: 'estimate', language: 'en', text: 'estimate' });
    await pause();
    await approveAll(o.id);
    await pause();
    const inv = await quickInvoice(o.id);
    await logMessage({ orderId: o.id, customerId: o.customerId, channel: 'whatsapp', template: 'carReady', language: 'en', text: 'ready' });
    await pause();
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
    return { id: o.id, version: v.number, invoice: inv.number };
  }, phone ? '13501' : '13502');
  await page.goto(BASE + `#/orders/${job.id}`);
  await page.reload();
  const tab = page.locator('.scroll-tabs > button').filter({ hasText: 'История' }).first();
  await tab.waitFor({ timeout: 30000 });
  check(!(await page.locator('.scroll-tabs > button').filter({ hasText: /^Заметки/ }).count()), `${tag}: the tab is «История», not «Заметки»`);
  await (phone ? tab.tap() : tab.click());
  // v1.108 (the owner's note №121): one feed, the newest first — what matters a line of its own, the small changes of a moment folded in
  // one; unfolded here, read from the bottom up.
  await page.locator('.hf .hf-row').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(700);
  await shot('history');
  const folded = page.locator('.hf [data-feed-small] > button');
  check((await folded.count()) > 0, `${tag}: the small changes — folded (${await folded.count()})`);
  for (let i = 0; i < (await folded.count()); i++) if ((await folded.nth(i).getAttribute('aria-expanded')) !== 'true') await (phone ? folded.nth(i).tap() : folded.nth(i).click());
  await page.waitForTimeout(500);
  await shot('history-unfolded');
  const rows = (await page.locator('.hf [data-hist]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-hist')}|${e.textContent}`))).reverse();
  console.log(rows.join('\n'));
  const order = rows.map((r) => r.split('|')[0]);
  // What matters in its order; the day's little changes together at the foot of its card, in theirs (domain/jobFeed.ts).
  const inOrder = (want, got) => {
    let k = 0;
    for (const w of got) if (w === want[k]) k += 1;
    return k === want.length;
  };
  const want = ['created', 'quote', 'agreed', 'invoice', 'sent', 'payment'];
  check(inOrder(want, order), `${tag}: in order — ${want.join(' → ')} (got ${order.join(', ')})`);
  check(inOrder(['added', 'changed', 'changed', 'created'], order), `${tag}: the little changes — together, last in the day's card, in their order`);
  check(rows.some((r) => r.startsWith('added|') && /FRONT BRAKE PADS, BRAKE DISC/.test(r)), `${tag}: lines added at once — one entry`);
  check(rows.some((r) => r.startsWith('changed|') && /FRONT BRAKE PADS/.test(r) && /цена 262\.50/.test(r)), `${tag}: the price set — with VAT`);
  check(rows.some((r) => r.startsWith('changed|') && /BRAKE DISC/.test(r) && /закупка 140\.00/.test(r) && /AL NOOR AUTO/.test(r)), `${tag}: the supplier's cost — and whose`);
  check(rows.some((r) => r.startsWith('quote|') && new RegExp(`№${job.version}`).test(r)), `${tag}: the estimate sent`);
  check(!rows.some((r) => r.startsWith('sent|') && /смета/.test(r)), `${tag}: the estimate's message — not said twice`);
  check(rows.some((r) => r.startsWith('invoice|') && r.includes(job.invoice)), `${tag}: the invoice`);
  check(rows.some((r) => r.startsWith('sent|') && /инвойс/.test(r)), `${tag}: the invoice sent to the customer`);
  check(rows.some((r) => r.startsWith('payment|') && /Наличные/.test(r)), `${tag}: the payment and its way`);
  // The note between them, in its time: after the lines were added, before the prices.
  const seq = await page.locator('.hf .hf-row').evaluateAll((els) => els.map((e) => (e.matches('.hf-note') ? 'note' : 'event')));
  check(/event,note(,event)/.test(seq.join(',')), `${tag}: the note sits between the history (${seq.join(',')})`);
  // Notes as before: a new one written here.
  const field = page.getByLabel('Заметка');
  await field.fill('Discs ordered');
  await page.locator('[aria-label="Добавить"]').last().click();
  await page.locator('.hf .hf-note').filter({ hasText: 'Discs ordered' }).waitFor({ timeout: 10000 });
  check(/Discs ordered/.test(await page.locator('.hf .hf-row').first().innerText()), `${tag}: a note written in «История» — on top, the newest`);
  await page.waitForTimeout(500);
  await shot('history-note');
  if (phone) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(async () => {
      const { setSchemePref } = await import('/src/ui/scheme.ts');
      setSchemePref('dark');
    });
    await page.waitForTimeout(600);
    await shot('history-dark');
  }
  await ctx.close();
}

(async () => {
  const browser = await launch();
  try {
    await run(browser, 'phone');
    await run(browser, 'pc');
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAILED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
