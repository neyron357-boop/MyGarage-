// node clips.cjs <сцена…> — снимает названные сцены по очереди (см. scenes внизу), кадры — в build/clips/<сцена>.
const { open, seed, recorder, BASE, PHOTOS, newJob, CSS } = require('./rec.cjs');
const fs = require('fs');
const path = require('path');
const top = (p) => p.locator('.screen[data-role="top"]');

async function stand(clock, upto) {
  const o = await open({ clock });
  o.page.setDefaultTimeout(20000);
  await seed(o.page);
  if (upto) o.id = await newJob(o.page, upto);
  await o.page.goto(BASE + '#/');
  await o.page.reload();
  await o.page.addStyleTag({ content: CSS });
  await o.page.waitForTimeout(1500);
  o.goto = async (h, ms = 1500) => { await o.page.goto(BASE + h); await o.page.waitForTimeout(ms); };
  return o;
}
const noLabour = async (o) => { const x = top(o.page).locator('[aria-label="Без оплаты труда"]'); if (await x.count()) { await x.first().click(); await o.page.waitForTimeout(700); } };

const scenes = {
  async board() {
    const o = await stand('10:12'); const r = recorder(o, 'board');
    await r.start(); await r.wait(500);
    await r.swipe({ x: 200, y: 640 }, { x: 200, y: 500 }, 420); await r.wait(900); await r.stop(); return o;
  },
  async new() {
    const o = await stand('10:12'); const { page } = o; await o.goto('#/orders/new');
    const r = recorder(o, 'new'); const ins = top(page).locator('input:visible');
    await r.start(); await r.wait(250);
    await r.tap(page.getByText('Шарджа', { exact: true }), { lead: 150 }); await r.wait(250);
    await r.tap(ins.nth(0), { lead: 120 }); await r.wait(120); await page.keyboard.press('3'); await r.wait(180);
    await r.tap(ins.nth(1), { lead: 120 }); await r.wait(150);
    for (const c of '45678') { await r.mark('key' + c); await page.keyboard.press(c); await r.wait(150); }
    await r.wait(1500); await r.mark('known');
    await r.tap(page.getByRole('button', { name: /^Принять/ }), { lead: 500 }); await r.wait(1300); await r.stop(); return o;
  },
  async card() {
    const o = await stand('10:15', 'open'); const { page } = o; await o.goto('#/orders/' + o.id);
    await top(page).locator('.job-tabs [data-tab="car"]').click(); await page.waitForTimeout(900);
    const row = top(page).locator('button[aria-label="Job card"]').first();
    // 3D один раз открыт заранее: в съёмке — без ожидания загрузки
    await row.click(); await page.waitForTimeout(3500); await page.locator('.jc-close').click(); await page.waitForTimeout(900);
    const r = recorder(o, 'card'); await r.start(); await r.wait(200);
    await r.tap(row, { lead: 300 }); await r.wait(1300); await r.mark('open');
    const b = await page.locator('canvas.car3d-canvas').boundingBox(); fs.writeFileSync(path.join(__dirname, '..', 'build', 'canvas.json'), JSON.stringify(b));
    const at = (u, v) => ({ x: b.x + b.width * u, y: b.y + b.height * v });
    await r.swipe(at(0.8, 0.62), at(0.28, 0.6), 700); await r.wait(500);
    await r.swipe(at(0.25, 0.6), at(0.72, 0.62), 700); await r.wait(700); await r.mark('back');
    await page.screenshot({ path: path.join(__dirname, '..', 'build', 'card-before-tap.png') });
    await r.tap(null, { raw: at(Number(process.env.TX || 0.396), Number(process.env.TY || 0.607)), lead: 350 }); await r.wait(1200); await r.mark('named');
    await r.swipe({ x: 200, y: 740 }, { x: 200, y: 560 }, 450); await r.wait(350);
    const tile = page.locator('.jc-photos .strip-tile[data-empty]');
    const tb = await r.box(tile); await r.mark('photo');
    await r.tap(null, { raw: tb, lead: 250 });
    await page.locator('.jc-full input[data-camera-input]').first().setInputFiles(PHOTOS + '/scratch.jpg'); await r.mark('shot');
    await r.wait(1700); await r.stop();
    fs.writeFileSync(path.join(__dirname, '..', 'build', 'part.txt'), await page.locator('.jc-panel').innerText());
    // PDF: просмотр в приложении и сам файл
    const q = recorder(o, 'pdf'); await q.start(); await q.wait(250);
    await q.tap(page.locator('.jc-pdf'), { lead: 200 });
    await page.locator('.viewer canvas').first().waitFor({ timeout: 90000 }); await q.mark('open'); await q.wait(900); await q.stop();
    await savePdf(page, 'jobcard', `(await import('/src/services/documents.ts')).jobCardPdf('${o.id}')`);
    return o;
  },
  async quote() { // «Открыть чат» — ссылка WhatsApp: новая вкладка закрывается сразу, наружу не идёт
    const o = await stand('10:12', 'lines'); const { page } = o; await o.goto('#/orders/' + o.id); await noLabour(o);
    await o.ctx.route(/wa\.me|whatsapp\.com/, (x) => x.abort()); o.ctx.on('page', (w) => w.close().catch(() => {}));
    const r = recorder(o, 'quote'); await r.start(); await r.wait(700);
    await r.tap(page.locator('[data-to-client]'), { lead: 300 }); await r.wait(1300); await r.mark('sheet');
    await r.tap(page.getByText('Открыть чат', { exact: true }), { lead: 300 }); await r.wait(900);
    await r.tap(page.getByRole('button', { name: /Да, отправлено/ }), { lead: 300 }); await r.wait(1500); await r.stop(); return o;
  },
  async agree() {
    const o = await stand('10:12', 'sent'); const { page } = o;
    await page.evaluate(() => window.__jump(10 * 60e3)); await page.reload(); await page.addStyleTag({ content: CSS });
    await o.goto('#/orders/' + o.id); await noLabour(o);
    const r = recorder(o, 'agree'); await r.start(); await r.wait(300);
    await r.tap(page.locator('[data-agree-waiting]'), { lead: 350 }); await r.wait(1100); await r.mark('agreed');
    await r.tap(top(page).locator('.job-tabs [data-tab="notes"]'), { lead: 200 }); await r.wait(1800); await r.mark('history');
    await r.tap(top(page).locator('.job-tabs [data-tab="main"]'), { lead: 200 }); await r.wait(650);
    await r.tap(top(page).getByText(/КОЛОДКИ|PADS \(SET\)/i).last(), { lead: 200 }); await r.wait(850);
    await r.tap(page.getByRole('dialog').getByText(/189/).first(), { lead: 200 }); await r.wait(450);
    const inp = page.locator('[role=dialog] input:visible').first(); await inp.focus(); await page.keyboard.press('Control+A');
    for (const c of '230') { await page.keyboard.press(c); await r.wait(140); }
    await r.tap(page.locator('[data-reprice-save]'), { lead: 200 }); await r.mark('asks'); await r.wait(1900); await r.stop(); return o;
  },
  async finish() {
    const o = await stand('10:12', 'agreed'); const { page } = o;
    await page.evaluate(() => window.__jump(212 * 60e3)); await page.reload(); await page.addStyleTag({ content: CSS });
    await o.goto('#/orders/' + o.id); await noLabour(o);
    const r = recorder(o, 'finish'); await r.start(); await r.wait(300);
    await r.tap(page.locator('[data-done]'), { lead: 300 }); await r.wait(750);
    await r.tap(page.getByRole('dialog').getByRole('button', { name: /^Выписать/ }).last(), { lead: 250 }); await r.wait(1300); await r.mark('invoice');
    await r.stop();
    const inv = await page.evaluate(async (id) => { const { db } = await import('/src/db/db.ts'); return (await db.invoices.where('orderId').equals(id).toArray())[0].id; }, o.id);
    await savePdf(page, 'invoice', `(await import('/src/services/documents.ts')).invoicePdf('${inv}')`);
    const p = recorder(o, 'pay'); await p.start(); await p.wait(200);
    await p.tap(page.getByRole('button', { name: /^Оплата · / }), { lead: 250 }); await p.wait(950); await p.mark('sheet');
    const buttons = await page.getByRole('dialog').getByRole('button').evaluateAll((e) => e.map((x) => x.innerText)); console.log('pay buttons', buttons.join(' | '));
    await p.tap(page.getByRole('dialog').getByRole('button', { name: /^Наличными · / }).last(), { lead: 300 }); await p.wait(1500); await p.stop();
    await o.goto('#/', 1500);
    const g = recorder(o, 'gone'); await g.start(); await g.wait(1200); await g.stop();
    await o.goto('#/money?tab=cash', 1800);
    const c = recorder(o, 'cash'); await c.start(); await c.wait(1600); await c.stop();
    await o.goto('#/orders/' + o.id, 1800);
    await page.locator('[data-job-earn]').scrollIntoViewIfNeeded(); await page.waitForTimeout(600);
    const e = recorder(o, 'profit'); await e.start(); await e.wait(500);
    await e.tap(page.locator('[data-job-earn]'), { lead: 350 }); await e.mark('shown'); await e.wait(1700); await e.stop(); return o;
  },
};
async function savePdf(page, name, expr) {
  const b64 = await page.evaluate(`(async () => { const f = await ${expr}; const u = new Uint8Array(await f.blob.arrayBuffer()); let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s); })()`);
  fs.writeFileSync(path.join(__dirname, '..', 'build', name + '.pdf'), Buffer.from(b64, 'base64'));
}
(async () => {
  fs.mkdirSync(path.join(__dirname, '..', 'build'), { recursive: true });
  for (const n of process.argv.slice(2)) {
    const t = Date.now(); const o = await scenes[n]();
    console.log('OK', n, Math.round((Date.now() - t) / 1000) + 's', o.errors.slice(0, 3)); await o.browser.close();
  }
})().catch((e) => { console.error('FAILED', String(e).slice(0, 600)); process.exit(1); });
