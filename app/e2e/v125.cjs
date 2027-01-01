const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.25 — salaries and staff (the owner: «доскональный качественный учёт зарплат, авансов… подпись сотрудника, чтобы он
 * поставил во время того, когда получит… разные должности есть, нужно чтобы можно было менять профессии, то есть
 * должности»). A phone 390×844 with touch, every name made up:
 * - «Настройки → Сотрудники → ＋» (v1.161: not under the list any more): a name, «Помощник механика», a salary 2 000 — in «Зарплаты», 2 000 left;
 * - his row, «Аванс» 500 in cash: the button says «Нужна подпись» until he signs on the pad; signed — «Выдать · 500…» — given,
 *   «Отменить» in the toast; the payment keeps his signature; «к выплате» 1 500;
 * - his page: the month (salary, given, to pay), the advance with his signature; «Зарплата» — 1 500 already in, by
 *   transfer no signature asked — all paid ✓; «Удержание» 100 «tool» — paid ahead 100;
 * - his card: another position and a raise — «С месяца» shows; his own position «Шиномонтажник» via «＋»;
 * - «Расчётный лист» — the PDF in the app's viewer;
 * - «Учёт»: the advance's line «Аванс», its sheet — whose, for which month, his signature;
 * - an advance «Подпишет позже» — «Без подписи» orange; signed later from its sheet;
 * - a PC 1440×900: the tab and his page.
 * Shots — test-results/v125/.
 *
 * Usage: BASE_URL=http://localhost:5205/ node e2e/v125.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v125');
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

/** A signature drawn on the pad of the sheet on top (a mouse — the pad takes pointer events). */
async function sign(page, sheet) {
  const box = await sheet.locator('.sig-pad canvas').boundingBox();
  const x = box.x + 30;
  const y = box.y + box.height * 0.6;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) await page.mouse.move(x + i * 14, y - Math.sin(i / 2) * 22, { steps: 2 });
  await page.mouse.up();
  await page.waitForTimeout(150);
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      locale: 'ru-RU',
      hasTouch: true,
      isMobile: true,
    });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const db = (fn, arg) =>
      page.evaluate(
        async ([src, a]) => {
          const { db } = await import('/src/db/db.ts');
          return new Function('db', 'a', `return (${src})(db, a)`)(db, a);
        },
        [fn.toString(), arg],
      );
    const gone = async () => {
      await sheet()
        .waitFor({ state: 'detached', timeout: 10000 })
        .catch(() => undefined);
      await page.waitForTimeout(500);
    };
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1500);

    // 1. A new employee from «Настройки → Сотрудники».
    await page.goto(BASE + '#/settings?tab=staff');
    await top('[data-staff-add]').waitFor({ timeout: 20000 });
    await shot('01-tab-before');
    await top('[data-staff-add]').tap();
    await sheet().locator('[data-employee-sheet]').waitFor();
    await page.waitForTimeout(400);
    await sheet().getByRole('textbox', { name: 'Имя' }).fill('Rashid Khan');
    await sheet().locator('[data-position="helper"]').tap();
    await sheet().getByRole('textbox', { name: 'Оклад' }).fill('2000');
    await shot('02-employee-new');
    await sheet().locator('[data-employee-save]').tap();
    await gone();
    const emp = await db((d) => d.employees.filter((e) => e.name === 'Rashid Khan').first());
    check(
      emp && emp.role === 'helper' && emp.monthlySalaryFils === 200000 && /^\d{4}-\d{2}$/.test(emp.since),
      `employee saved: ${JSON.stringify(emp && { role: emp.role, salary: emp.monthlySalaryFils, since: emp.since })}`,
    );
    check(/Помощник механика/.test(await top('.list-row').filter({ hasText: 'Rashid Khan' }).innerText()), 'his row in the settings: the position');
    await page.goto(BASE + '#/money?tab=salaries');
    const row = () => top('[data-salaries] .list-row').filter({ hasText: 'Rashid Khan' });
    await row().waitFor();
    check(/2,000\.00/.test(await row().innerText()), 'his row: 2,000 left to give');

    // 2. An advance in cash: not without his signature.
    await row().tap();
    await sheet().locator('[data-salary-sheet]').waitFor();
    await sheet().locator('[data-kind="advance"]').tap();
    await page.waitForTimeout(400);
    await sheet().getByRole('textbox', { name: 'Сумма' }).fill('500');
    const give = sheet().locator('[data-salary-give]');
    check(/Нужна подпись/.test(await give.innerText()), `cash unsigned — the button: «${(await give.innerText()).trim()}»`);
    check(await sheet().locator('[data-salary-later]').isVisible(), '«Подпишет позже» beside it');
    await give.tap();
    await page.waitForTimeout(150);
    check((await sheet().locator('.sig-want').count()) === 1, 'the pad nods when the button is tapped unsigned');
    check((await db((d) => d.salaryPayments.count())) === 0, 'nothing given unsigned');
    await sign(page, sheet());
    await page.waitForTimeout(200);
    check(/Выдать · 500/.test(await give.innerText()) && /Наличные/.test(await give.innerText()), `signed — the button: «${(await give.innerText()).trim()}»`);
    await shot('03-advance-signed');
    await give.tap();
    await gone();
    const toast = page.locator('.mantine-Notification-root').last();
    check(
      /Аванс 500.* выдан/.test(await toast.innerText().catch(() => '')) && /Отменить/.test(await toast.innerText().catch(() => '')),
      `toast: «${(await toast.innerText().catch(() => '')).replace(/\s+/g, ' ')}»`,
    );
    const adv = await db((d) => d.salaryPayments.toArray());
    check(
      adv.length === 1 && adv[0].kind === 'advance' && adv[0].amountFils === 50000 && !!adv[0].signatureMediaId,
      `the advance with his signature: ${JSON.stringify(adv.map((p) => ({ kind: p.kind, fils: p.amountFils, sig: !!p.signatureMediaId })))}`,
    );
    const sigMedia = adv[0] && (await db((d, id) => d.media.get(id), adv[0].signatureMediaId));
    check(sigMedia && sigMedia.ownerType === 'salary' && sigMedia.kind === 'signature', 'the signature is kept as his payment’s');
    check(/1,500\.00/.test(await row().innerText()), 'his row: 1,500 left');
    await shot('04-tab-after-advance');

    // 3. His page.
    await row().locator('[data-pay-face]').tap();
    await top('[data-staff-page]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(600);
    check(/1[,\s]?500/.test(await top('[data-staff-left]').innerText()), 'his page: to pay 1 500');
    check((await top('.sig-thumb').count()) === 1, 'the advance with his signature on his page');
    await shot('05-staff-page');
    await top('[data-pay-salary]').tap();
    await sheet().locator('[data-salary-sheet]').waitFor();
    await page.waitForTimeout(500);
    const typed = await sheet().getByRole('textbox', { name: 'Сумма' }).inputValue();
    check(/1[,\s]?500/.test(typed.replace(/[  ]/g, ' ')), `the salary: what is left already in (${typed})`);
    await sheet().locator('[data-purse="transfer"], button:has-text("Перевод")').first().tap();
    await page.waitForTimeout(200);
    check(/Выдать · 1[,\s]?500/.test(await sheet().locator('[data-salary-give]').innerText()), 'by transfer — no signature asked');
    await sheet().locator('[data-salary-give]').tap();
    await gone();
    check(/0.00|Выплачено/.test(await top('[data-staff-left]').innerText()) || (await top('[data-staff-left]').innerText()).includes('0'), 'all paid');
    await top('[data-pay-deduction]').tap();
    await sheet().locator('[data-deduction-sheet]').waitFor();
    await page.waitForTimeout(400);
    await sheet().getByRole('textbox', { name: 'Сумма' }).fill('100');
    await sheet().getByRole('textbox', { name: 'За что' }).fill('tool');
    await sheet().locator('[data-deduction-save]').tap();
    await gone();
    const page3 = await top('[data-staff-page]').innerText();
    check(/Выдано вперёд/.test(page3) && /100/.test(page3), 'a deduction after all was paid — paid ahead 100');
    await shot('06-staff-page-month');

    // 4. Another position and a raise; his own position.
    await top('[data-staff-edit]').tap();
    await sheet().locator('[data-employee-sheet]').waitFor();
    await page.waitForTimeout(400);
    await sheet().locator('[data-position="electrician"]').tap();
    await sheet().getByRole('textbox', { name: 'Оклад' }).fill('2500');
    check(await sheet().locator('[data-salary-from]').isVisible(), '«С месяца» shows for a change');
    await shot('07-employee-change');
    await sheet().locator('[data-position-add]').tap();
    await page.waitForTimeout(400);
    await sheet().locator('[data-position-sheet] input[type="text"], [data-position-sheet] input:not([type])').first().fill('Шиномонтажник');
    await sheet().getByRole('button', { name: 'Сохранить' }).tap();
    await page.waitForTimeout(600);
    const own = await db((d) => d.positions.toArray());
    check(own.length === 1 && own[0].nameRu === 'Шиномонтажник' && own[0].code.startsWith('p_'), `his own position: ${JSON.stringify(own.map((p) => p.nameRu))}`);
    check((await sheet().locator(`[data-position="${own[0]?.code}"][data-active="true"]`).count()) === 1, 'the new position is picked');
    await sheet().locator('[data-position="electrician"]').tap();
    await sheet().locator('[data-employee-save]').tap();
    await gone();
    const after = await db((d) => d.employees.filter((e) => e.name === 'Rashid Khan').first());
    check(
      after.role === 'electrician' && after.monthlySalaryFils === 250000 && after.history?.at(-1)?.salaryFils === 250000,
      `a step of his history: ${JSON.stringify(after.history?.map((s) => [s.from, s.role, s.salaryFils]))}`,
    );
    await page.waitForTimeout(400);
    check(/Механик-электрик/.test(await page.locator('.screen[data-role="top"]').innerText()), 'his page says the new position');

    // 5. His payslip.
    await top('[data-payslip]').tap();
    await page.locator('[data-pdf-viewer]').waitFor({ timeout: 30000 });
    await page
      .locator('[data-pdf-viewer] canvas')
      .first()
      .waitFor({ timeout: 60000 })
      .catch(() => undefined);
    await page.waitForTimeout(800);
    check((await page.locator('[data-pdf-viewer] canvas').count()) > 0, 'the payslip is drawn in the app’s viewer');
    await shot('08-payslip');
    await page.locator('[data-pdf-close]').tap();
    await page.waitForTimeout(500);

    // 6. The book: the advance's line and its sheet.
    await page.goto(BASE + '#/money?tab=book');
    await page.waitForTimeout(1500);
    const line = top('.list-row').filter({ hasText: 'Аванс' }).first();
    check((await line.count()) === 1 && /Rashid Khan/.test(await line.innerText()), 'the book: «Аванс» · Rashid Khan');
    await line.tap();
    await sheet().locator('[data-salary-entry]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    check((await sheet().locator('[data-signed]').count()) === 1, 'its sheet: whose, which month, his signature');
    await shot('09-book-entry');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    // 7. Given unsigned, signed later.
    await page.goto(BASE + `#/money/staff/${after.id}`);
    await top('[data-staff-page]').waitFor({ timeout: 10000 });
    await top('[data-pay-advance]').tap();
    await sheet().locator('[data-salary-sheet]').waitFor();
    await page.waitForTimeout(400);
    await sheet().getByRole('textbox', { name: 'Сумма' }).fill('200');
    await sheet().locator('[data-salary-later]').tap();
    await gone();
    check(/Без подписи/.test(await top('[data-staff-page]').innerText()), '«Без подписи» orange on his page');
    await top('.list-row').filter({ hasText: 'Без подписи' }).first().tap();
    await sheet().locator('[data-sign-now]').waitFor({ timeout: 10000 });
    await sheet().locator('[data-sign-now]').tap();
    await sheet().locator('[data-sign-sheet]').waitFor();
    await page.waitForTimeout(400);
    await sign(page, sheet());
    await sheet().locator('[data-sign-save]').tap();
    await page.waitForTimeout(1200);
    const unsignedLeft = await db((d) => d.salaryPayments.filter((p) => p.kind !== 'deduction' && p.method === 'cash' && !p.signatureMediaId).count());
    check(unsignedLeft === 0, 'signed later — none unsigned');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // 8. The dark theme and a PC.
    // The theme is the app's own (ui/scheme.ts): dark — set it and open the page again.
    await page.evaluate(() => localStorage.setItem('mygarage.scheme', 'dark'));
    await page.reload();
    await top('[data-staff-page]').waitFor({ timeout: 15000 });
    await page.waitForTimeout(1200);
    await shot('10-staff-dark');
    await page.evaluate(() => localStorage.setItem('mygarage.scheme', 'light'));
    const pc = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'ru-RU',
    });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await pc.newPage();
    desk.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await desk.goto(BASE + '#/');
    await desk.waitForTimeout(1500);
    // This window has its own data: the same employee, an advance (no signature drawn here) and the salary by transfer.
    const pcId = await desk.evaluate(async () => {
      const { saveEmployee } = await import('/src/services/payroll.ts');
      const { paySalary } = await import('/src/services/money.ts');
      const { uid } = await import('/src/db/db.ts');
      const e = await saveEmployee({
        id: uid(),
        name: 'Rashid Khan',
        role: 'electrician',
        monthlySalaryFils: 250000,
        active: true,
      });
      await paySalary({
        employeeId: e.id,
        month: e.since,
        kind: 'advance',
        amountFils: 50000,
        method: 'cash',
      });
      await paySalary({
        employeeId: e.id,
        month: e.since,
        kind: 'bonus',
        amountFils: 20000,
        method: 'cash',
        note: 'Sunday',
      });
      return e.id;
    });
    await desk.goto(BASE + '#/money?tab=salaries');
    await desk.waitForTimeout(2500);
    await desk.screenshot({ path: `${OUT}/11-pc-tab.png` });
    await desk.goto(BASE + `#/money/staff/${pcId}`);
    await desk.waitForTimeout(2000);
    await desk.screenshot({ path: `${OUT}/12-pc-staff.png` });
    await pc.close();
  } catch (e) {
    errors.push(`script: ${e.message}`);
  } finally {
    await browser.close();
    console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'ERRORS: none');
    process.exit(errors.length ? 1 : 0);
  }
})();
