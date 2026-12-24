const { chromium } = require('playwright');

/*
 * v1.19.6 (the owner's п. 10: «на телефоне тексты, если длинные, выходят за рамки… заметь такие проблемы во всём приложении»):
 * every main screen of a phone 390×844 with the demo's data made long (a company's full name, a supplier's, a long complaint) —
 * any text box past the screen's right edge, except inside a row made to scroll sideways. Prints what sticks out.
 *
 * Usage: BASE_URL=http://localhost:5191/ node e2e/overflow.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const ROUTES = ['#/', '#/money?tab=book', '#/money?tab=cash', '#/money?tab=expenses', '#/money?tab=salaries', '#/money?tab=debts', '#/money?tab=debts&side=owe', '#/money/payments', '#/customers', '#/parts', '#/parts?tab=suppliers', '#/money/tracker', '#/money/tracker?tab=invoices', '#/service', '#/more', '#/notes', '#/settings', '#/notify'];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  await page.goto(BASE + '#/');
  await page.waitForTimeout(1000);
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  const jobs = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const cs = await db.customers.toArray();
    for (const c of cs.slice(0, 2)) await db.customers.update(c.id, { type: 'company', companyName: 'AL MAJID TRANSPORT & GENERAL CONTRACTING COMPANY L.L.C BRANCH DUBAI' });
    const ss = await db.suppliers.toArray();
    for (const s of ss.slice(0, 3)) await db.suppliers.update(s.id, { name: 'AL NOOR JAPANESE & KOREAN AUTO SPARE PARTS TRADING CO. L.L.C (BRANCH 2)' });
    const os = await db.orders.toArray();
    for (const o of os.slice(0, 3)) await db.orders.update(o.id, { complaint: 'Customer says the car pulls to the right when braking at high speed and there is a strange noise from the front left wheel' });
    return os.slice(0, 4).map((o) => o.id);
  });
  // (v1.108: the car and its customer — a tab of the job; «Все дела»)
  const routes = [...ROUTES, '#/todo/all', '#/whatsapp', ...jobs.flatMap((id) => [`#/orders/${id}`, `#/orders/${id}?tab=car`, `#/orders/${id}?tab=notes`, `#/orders/${id}?tab=expenses`])];
  const out = [];
  for (const r of routes) {
    await page.goto(BASE + r);
    await page.waitForTimeout(1600);
    const wide = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const scrolls = (el) => {
        for (let p = el.parentElement; p; p = p.parentElement) {
          const s = getComputedStyle(p);
          if (/(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 2) return true;
          if (p.matches('.scroll-tabs, .chip-row:not(.wrap), .fade-row, [data-scrolls]')) return true;
        }
        return false;
      };
      const seen = [];
      for (const el of document.querySelectorAll('.screen[data-role="top"] *')) {
        if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || r.right <= vw + 1) continue;
        const s = getComputedStyle(el);
        if (s.visibility === 'hidden' || s.display === 'none' || s.opacity === '0') continue;
        if (scrolls(el)) continue;
        seen.push(`${(el.className && String(el.className).slice(0, 40)) || el.tagName}: «${el.textContent.trim().slice(0, 50)}» → ${Math.round(r.right)}`);
      }
      return seen.slice(0, 8);
    });
    if (wide.length) out.push(`${r}\n  ${wide.join('\n  ')}`);
  }
  await browser.close();
  console.log(out.length ? out.join('\n') : 'nothing past the screen');
})();
