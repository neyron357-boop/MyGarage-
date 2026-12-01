const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * The money screens as they look (v1.19.5's redesign, the owner's night list of 30/11, п. 8 and 10): the demo's data, a phone
 * 390×844 and a PC 1440×900, every tab of «Деньги», the debts both ways, a debtor's card open, the long names made up long on
 * purpose (a company's full name, a supplier's). Screenshots — test-results/money/<view>-<name>.png. Checks every visible text
 * box: none wider than its screen (п. 10) — said as a list.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/moneyshots.cjs [tag]
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const TAG = process.argv[2] || 'now';
const OUT = path.join(__dirname, '..', 'test-results', 'money');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const problems = [];
  for (const view of ['phone', 'pc']) {
    const phone = view === 'phone';
    const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1000);
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    // long names, as the garage's real ones are
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const cs = await db.customers.toArray();
      if (cs[0]) await db.customers.update(cs[0].id, { type: 'company', companyName: 'AL MAJID TRANSPORT & GENERAL CONTRACTING COMPANY L.L.C' });
      const ss = await db.suppliers.toArray();
      if (ss[0]) await db.suppliers.update(ss[0].id, { name: 'AL NOOR JAPANESE & KOREAN AUTO SPARE PARTS TRADING CO. L.L.C' });
    });
    const shot = async (name) => {
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${OUT}/${TAG}-${view}-${name}.png`, fullPage: !phone });
      const wide = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const out = [];
        for (const el of document.querySelectorAll('.screen[data-role="top"] *, .page-shell *, .mantine-Modal-content *')) {
          const r = el.getBoundingClientRect();
          if (!r.width || !el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden' || cs.display === 'none') continue;
          if (r.right > vw + 1 || el.scrollWidth > el.clientWidth + 2 && cs.overflow === 'visible' && cs.whiteSpace === 'nowrap') out.push(`${el.className || el.tagName}: «${el.textContent.trim().slice(0, 40)}» right ${Math.round(r.right)} / ${vw}`);
        }
        return out.slice(0, 12);
      });
      for (const w of wide) problems.push(`${view} ${name}: ${w}`);
    };
    for (const tab of ['book', 'cash', 'expenses', 'salaries', 'debts']) {
      await page.goto(BASE + `#/money?tab=${tab}`);
      await page.waitForTimeout(1500);
      await shot(`tab-${tab}`);
    }
    // the garage's debts (we owe) and a debtor's card open
    await page.goto(BASE + '#/money?tab=debts');
    await page.waitForTimeout(1500);
    const owe = page.locator('button, [role=tab]').filter({ hasText: /Мы должны/ }).first();
    if (await owe.count()) {
      await owe.click();
      await shot('debts-we-owe');
    }
    await ctx.close();
  }
  await browser.close();
  console.log(problems.length ? 'TOO WIDE:\n' + problems.join('\n') : 'no text wider than its screen');
})();
