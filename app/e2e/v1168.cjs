/*
 * v1.168 — a customer paid the owner straight («Мне заплатили»): his app over the real server (owner.cjs: an invented garage), and how the
 * manager's devices get it. Needs the built owner's app: `node scripts/site.cjs --owner`.
 *   node e2e/v1168.cjs      Shots — test-results/owner/got-*.png
 */
const { garage, phone, launch, check, errors, OUT } = require('./owner.cjs');

const fits = (page) =>
  page.evaluate(() => {
    const top = [...document.querySelectorAll('.place:not([data-off]) > .page')].pop();
    const bad = [];
    for (const el of top.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width && !el.closest('.sr') && (r.right > innerWidth + 1 || r.left < -1)) bad.push(`wide: ${el.className || el.tagName}`);
    }
    for (const el of top.querySelectorAll('button, .cell.day, .sumfield input')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height < 43.5) bad.push(`small: ${el.textContent.slice(0, 30)} ${Math.round(r.height)}`);
    }
    for (const el of top.querySelectorAll('.ways span')) if (el.scrollWidth > el.clientWidth + 1) bad.push(`cut: ${el.textContent}`);
    return bad;
  });
const shot = (p, name) => p.page.screenshot({ path: `${OUT}/got-${name}.png` });

(async () => {
  const browser = await launch();
  const g = await garage(browser);
  const head = async (k = g.key) => (await g.owner.ask({ k, v: 'x'.repeat(22), do: 'feed', inv: {} }, {})).valueOf();
  try {
    const f = await head();
    const bills = Object.values(f.inv).flat().filter((i) => i.due > 0);
    check(bills.length > 2, 'the invented garage has unpaid invoices', String(bills.length));
    const now = (f.inv[f.head.today.slice(0, 7)] ?? []).filter((i) => i.due > 0);
    const bill = [...now, ...bills].find((b) => f.head.debts.toUs.list.some((d) => d.id === b.c)) ?? bills[0];
    // By a finger, as he goes: Invoices → not paid → this one.
    const toBill = async (q) => {
      await q.page.locator('[data-place="invoices"]').click();
      await q.top('[data-side="due"]').click();
      await q.top(`[data-bill="${bill.j}"]`).first().click();
    };
    const p = await phone(browser, g);
    const { page, top } = p;
    await p.ready();
    // By a finger: Debts → the customer → their invoice.
    await top('[data-debts="toUs"]').click();
    const debtor = f.head.debts.toUs.list.find((d) => d.id === bill.c);
    await top(`[data-debtor="${debtor.id}"]`).click();
    await top('[data-got]').waitFor();
    await shot(p, 'client');
    check((await fits(page)).length === 0, 'the customer: nothing spills', (await fits(page)).join(' | '));
    await top('[data-got]').click();
    await top('[data-got-sum]').waitFor();
    await page.waitForTimeout(400);
    check((await top('[data-got-save]').isDisabled()) === true, 'no way picked — not saved');
    await shot(p, 'empty');
    const sum = (n) => (n / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
    check((await top('[data-got-sum]').inputValue()) === sum(debtor.f), 'the whole debt is there already', await top('[data-got-sum]').inputValue());
    await top('[data-got-way="transfer"]').click();
    await top('[data-got-sum]').fill(String(debtor.f / 100 + 1));
    check(await top('[data-got-save]').isDisabled(), 'more than is owed — not saved');
    await shot(p, 'over');
    for (const [typed, shown] of [['500,', '500.00'], ['1.240,50', '1,240.50'], ['٣٠٠', '300.00']]) {
      await top('[data-got-sum]').fill(typed);
      await top('[data-got-sum]').blur();
      check((await top('[data-got-sum]').inputValue()) === shown, `typed «${typed}» — ${shown}`, await top('[data-got-sum]').inputValue());
    }
    await top('[data-got-sum]').fill('5,0,0');
    await top('[data-got-sum]').blur();
    check((await top('[data-got-sum]').inputValue()) === '5,0,0' && (await top('[data-got-save]').isDisabled()), 'not a sum — never another one instead, and not saved');
    await top('[data-got-sum]').fill('100,5');
    await top('[data-got-sum]').blur();
    check((await top('[data-got-sum]').inputValue()) === '100.50', 'a Russian keyboard’s comma', await top('[data-got-sum]').inputValue());
    await shot(p, 'part');
    check((await fits(page)).length === 0, 'the sheet: nothing spills, all to the finger', (await fits(page)).join(' | '));
    // No connection: said, and kept; then — written once.
    g.down(true);
    await top('[data-got-save]').click();
    await top('[role="alert"]').waitFor({ timeout: 25_000 });
    await shot(p, 'away');
    check((await top('[data-got-sum]').inputValue()) === '100.50', 'the garage away: said, what was typed stays');
    g.down(false);
    const before = g.store.rowsOf('incomes').length;
    await top('[data-got-save]').click();
    await top('[data-got-done]').waitFor({ timeout: 20_000 });
    await page.waitForTimeout(300);
    await shot(p, 'done');
    const made = g.store.rowsOf('incomes').filter((i) => i.byOwner);
    check(g.store.rowsOf('incomes').length === before + 1 && made[0].method === 'outside' && made[0].byOwner.way === 'transfer' && made[0].amountFils === 10_050, 'written once: past the cash box, by transfer', JSON.stringify(made));
    check(g.store.rowsOf('news').some((n) => n.id === `owner:${made[0].id}`), 'the manager is told');
    check((await head()).head.debts.toUs.f === f.head.debts.toUs.f - 10_050, 'the debt is less by it');
    await top('[data-undo]').click();
    await top('[data-got]').waitFor();
    check(!g.store.rowsOf('incomes').some((i) => i.byOwner) && (await head()).head.debts.toUs.f === f.head.debts.toUs.f, '«Undo» — owed again');

    // The answer lost on its way, the screen closed, opened again: the same payment, written once.
    await page.route('**/api/o', async (r) => {
      if (JSON.parse(r.request().postData() ?? '{}').do === 'feed') return r.abort();
      await r.fetch();
      await r.abort();
    });
    await top('[data-got]').click();
    await top('[data-got-sum]').fill('70');
    await top('[data-got-way="cheque"]').click();
    await top('[data-got-save]').click();
    await top('[role="alert"]').waitFor({ timeout: 25_000 });
    await top('[data-back]').click();
    await top('[data-got]').waitFor();
    await top('[data-got]').click();
    await top('[data-got-sum]').waitFor();
    check((await top('[data-got-sum]').inputValue()) === '70.00' && (await top('[data-got-way="cheque"]').getAttribute('aria-checked')) === 'true', 'opened again: what was sent is there', await top('[data-got-sum]').inputValue());
    await page.unroute('**/api/o');
    if (!(await top('[data-got-done]').count())) await top('[data-got-save]').click();
    await top('[data-got-done]').waitFor({ timeout: 20_000 });
    check(g.store.rowsOf('incomes').filter((i) => i.byOwner).length === 1, 'the answer lost: written once all the same');
    await top('[data-undo]').click();
    await top('[data-got]').waitFor();

    // An invoice, whole; its operation opened — taken back from there.
    await page.goto(g.link());
    await page.reload();
    await p.ready();
    await toBill(p);
    await top('[data-got]').waitFor();
    await shot(p, 'invoice');
    check((await fits(page)).length === 0, 'the invoice: nothing spills', (await fits(page)).join(' | '));
    await top('[data-got]').click();
    await top('[data-got-way="cash"]').click();
    await top('[data-got-save]').click();
    await top('[data-done]').waitFor();
    await top('[data-done]').click();
    await top('[data-open-pdf].main').waitFor();
    await shot(p, 'paid');
    check((await top('[data-got]').count()) === 0, 'paid: no button to pay again');
    const pay = g.store.rowsOf('payments').find((x) => x.byOwner);
    check(!!pay, 'the payment of the invoice is written');
    await top('[data-payments] button').last().click();
    await top('[data-take-back]').waitFor();
    await page.waitForTimeout(300);
    await shot(p, 'operation');
    await top('[data-take-back]').click();
    await page.waitForTimeout(300);
    await shot(p, 'ask');
    await page.locator('.sheet button').filter({ hasText: 'Cancel this payment' }).click();
    await top('[data-got]').waitFor();
    check(!g.store.rowsOf('payments').some((x) => x.byOwner), 'taken back from its operation');
    await p.ctx.close();

    for (const [name, o] of [['dark-ru-320', { w: 320, h: 568, scheme: 'dark', lang: 'ru' }], ['big-text', { px: 23, lang: 'ru' }], ['desk', { w: 1280, h: 800 }]]) {
      const q = await phone(browser, g, o);
      await q.ready();
      await toBill(q);
      await q.top('[data-got]').click();
      await q.top('[data-got-way="cheque"]').click();
      await q.page.waitForTimeout(300);
      await shot(q, name);
      const bad = await fits(q.page);
      check(!bad.length, `${name}: nothing spills`, bad.join(' | '));
      await q.ctx.close();
    }
  } catch (e) {
    check(false, `${e.message.split('\n').slice(0, 4).join(' ')} ${(e.stack.match(/v1168\.cjs:\d+/g) ?? [])[0]}`);
  }
  await browser.close();
  g.close();
  console.log(errors.length ? `\n${errors.length} FAILED` : '\nall good');
  process.exit(errors.length ? 1 : 0);
})();
