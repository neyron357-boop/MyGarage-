/*
 * «10 вариантов», №13 (31/12/2026): категории расхода в листе «Новая запись» — семнадцать чипов, «теряется».
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-13.cjs. Имена, суммы и свои категории — придуманные.
 */

/** Made up: five categories of the garage's own beside the app's eleven and «ИИ сам» — seventeen, as on his phone — and two months of expenses. */
async function seed(page) {
  await page.evaluate(async () => {
    const { saveCategory } = await import('/src/services/settings.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const { setOpeningBalances } = await import('/src/services/ledger.ts');
    const { db } = await import('/src/db/db.ts');
    const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
    await setOpeningBalances(1500000, 0);
    for (const [code, nameRu, nameEn] of [
      ['c_fuel', 'Топливо', 'Fuel'],
      ['c_road', 'Доставка и эвакуатор', 'Delivery and recovery'],
      ['c_tea', 'Вода и кофе', 'Water and coffee'],
      ['c_wear', 'Спецодежда', 'Work clothes'],
      ['c_paper', 'Документы и печать', 'Papers and print'],
    ]) await saveCategory({ id: `cat:demo:${code}`, code, nameRu, nameEn, monthlyLimitFils: 0, active: true });
    const id = Object.fromEntries((await db.expenseCategories.toArray()).map((c) => [c.code, c.id]));
    const today = dubaiDate();
    // [category, days ago, dirhams, way, seller, note]
    const list = [
      ['parts', 0, 420, 'cash', 'Parts Shop A', 'Колодки передние'], ['parts', 1, 180, 'cash', 'Parts Shop A', 'Фильтр салона'], ['parts', 2, 650, 'transfer', 'Parts Shop B', 'Стартер'], ['parts', 3, 95, 'cash', 'Parts Shop A', 'Лампа фары'],
      ['parts', 5, 310, 'cash', 'Parts Shop C', 'Патрубок'], ['parts', 6, 240, 'card', 'Parts Shop B', 'Свечи'], ['parts', 8, 520, 'cash', 'Parts Shop A', 'Амортизатор'], ['parts', 9, 75, 'cash', 'Parts Shop C', 'Крышка радиатора'],
      ['c_fuel', 0, 60, 'cash', 'ENOC', 'Бензин'], ['c_fuel', 2, 50, 'cash', 'ENOC', 'Бензин'], ['c_fuel', 4, 60, 'cash', 'ENOC', 'Бензин'], ['c_fuel', 7, 50, 'cash', 'ENOC', 'Бензин'], ['c_fuel', 10, 70, 'cash', 'ENOC', 'Бензин'], ['c_fuel', 12, 50, 'cash', 'ENOC', 'Бензин'],
      ['consumables', 1, 85, 'cash', '', 'Перчатки'], ['consumables', 4, 40, 'cash', '', 'Ветошь'], ['consumables', 9, 120, 'card', '', 'Очиститель тормозов'], ['consumables', 11, 35, 'cash', '', 'Хомуты'],
      ['c_road', 3, 150, 'cash', '', 'Эвакуатор'], ['c_road', 6, 30, 'cash', '', 'Доставка детали'], ['c_road', 10, 25, 'cash', '', 'Доставка детали'],
      ['c_tea', 5, 28, 'cash', '', 'Вода'], ['c_tea', 12, 28, 'cash', '', 'Вода'], ['tools', 8, 145, 'card', '', 'Головки'], ['subcontract', 7, 300, 'cash', '', 'Токарь'], ['rent', 30, 9000, 'transfer', '', 'Аренда'], ['utilities', 13, 640, 'transfer', '', 'Электричество'],
    ];
    for (const [cat, ago, aed, method, vendor, note] of list) await addExpense({ date: shiftDay(today, -ago), categoryId: id[cat], amountFils: aed * 100, vatFils: 0, vendor, method, note });
  });
}

/** «Расход» opened, 60 typed: the sheet «Новая запись». The garage's AI — answering nothing, only there (the chip «ИИ сам» is shown with it). */
async function sheet(page) {
  await page.evaluate(async () => {
    const ai = await import('/src/services/ai.ts');
    ai.setAiTransport(() => new Promise(() => {}));
  });
  await page.locator('.screen[data-role="top"] button').filter({ hasText: /^Расход$/ }).first().click();
  await page.locator('[data-cat-ai]').waitFor();
  await page.locator('.money-big input').first().fill('60');
  await page.waitForTimeout(500);
  await page.evaluate(() => document.activeElement?.blur());
  await page.addStyleTag({ content: '::selection{background:transparent} .money-big input{border-color:transparent!important;outline:0!important;box-shadow:none!important}' });
}

/** The parts of the sheet and the pieces every option takes. What the app drew is hidden, never removed: the sheet stays alive (the sum, the button). */
async function tools() {
  const S = (d, n = 20) => `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0">${d}</svg>`;
  const paths = {
    parts: '<path d="M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5"/><path d="M12 12l8 -4.5"/><path d="M12 12l0 9"/><path d="M12 12l-8 -4.5"/><path d="M16 5.25l-8 4.5"/>',
    consumables: '<path d="M7.502 19.423c2.602 2.105 6.395 2.105 8.996 0c2.602 -2.105 3.262 -5.708 1.566 -8.546l-4.89 -7.26c-.42 -.625 -1.287 -.803 -1.936 -.397a1.376 1.376 0 0 0 -.41 .397l-4.893 7.26c-1.695 2.838 -1.035 6.441 1.567 8.546"/>',
    rent: '<path d="M3 21l18 0"/><path d="M3 7v1a3 3 0 0 0 6 0v-1m0 1a3 3 0 0 0 6 0v-1m0 1a3 3 0 0 0 6 0v-1h-18l2 -4h14l2 4"/><path d="M5 21l0 -10.15"/><path d="M19 21l0 -10.15"/><path d="M9 21v-4a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v4"/>',
    utilities: '<path d="M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11"/>',
    salaries: '<path d="M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 21v-2a4 4 0 0 0 -3 -3.85"/>',
    tools: '<path d="M7 10h3v-3l-3.5 -3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1 -3 3l-6 -6a6 6 0 0 1 -8 -8l3.5 3.5"/>',
    marketing: '<path d="M18 8a3 3 0 0 1 0 6"/><path d="M10 8v11a1 1 0 0 1 -1 1h-1a1 1 0 0 1 -1 -1v-5"/><path d="M12 8l4.524 -3.77a.9 .9 0 0 1 1.476 .692v12.156a.9 .9 0 0 1 -1.476 .692l-4.524 -3.77h-8a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h8"/>',
    incidents: '<path d="M12 9v4"/><path d="M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0"/><path d="M12 16h.01"/>',
    subcontract: '<path d="M5 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M15 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M5 17h-2v-11a1 1 0 0 1 1 -1h9v12m-4 0h6m4 0h2v-6h-8m0 -5h5l3 5"/>',
    debts: '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0"/><path d="M6 21v-2a4 4 0 0 1 4 -4h3"/><path d="M21 15h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3h-2.5"/><path d="M19 21v1m0 -8v1"/>',
    other: '<path d="M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/>',
    c_fuel: '<path d="M14 11h1a2 2 0 0 1 2 2v3a1.5 1.5 0 0 0 3 0v-7l-3 -3"/><path d="M4 20v-14a2 2 0 0 1 2 -2h6a2 2 0 0 1 2 2v14"/><path d="M3 20l12 0"/><path d="M18 7v1a1 1 0 0 0 1 1h1"/><path d="M4 11l10 0"/>',
    c_road: '<path d="M3 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M15 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M7 18h8m4 0h2v-6a5 5 0 0 0 -5 -5h-1l1.5 5h4.5"/><path d="M12 18v-11h3"/><path d="M3 17v-5h9"/><path d="M4 12v-6l18 -3v2"/><path d="M8 12v-4l-4 -2"/>',
    c_tea: '<path d="M5 11h14v-3h-14l0 3"/><path d="M17.5 11l-1.5 10h-8l-1.5 -10"/><path d="M6 8v-1a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v1"/><path d="M15 5v-2"/>',
    c_wear: '<path d="M15 4l6 2v5h-3v8a1 1 0 0 1 -1 1h-10a1 1 0 0 1 -1 -1v-8h-3v-5l6 -2a3 3 0 0 0 6 0"/>',
    c_paper: '<path d="M17 17h2a2 2 0 0 0 2 -2v-4a2 2 0 0 0 -2 -2h-14a2 2 0 0 0 -2 2v4a2 2 0 0 0 2 2h2"/><path d="M17 9v-4a2 2 0 0 0 -2 -2h-6a2 2 0 0 0 -2 2v4"/><path d="M7 15a2 2 0 0 1 2 -2h6a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-6a2 2 0 0 1 -2 -2l0 -4"/>',
    plus: '<path d="M12 5l0 14"/><path d="M5 12l14 0"/>',
    down: '<path d="M6 9l6 6l6 -6"/>',
    go: '<path d="M9 6l6 6l-6 6"/>',
    mic: '<path d="M9 5a3 3 0 0 1 3 -3a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3a3 3 0 0 1 -3 -3l0 -5"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M8 21l8 0"/><path d="M12 17l0 4"/>',
    x: '<path d="M18 6l-12 12"/><path d="M6 6l12 12"/>',
    ok: '<path d="M5 12l5 5l10 -10"/>',
    cash: '<path d="M7 15h-3a1 1 0 0 1 -1 -1v-8a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v3"/><path d="M7 10a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v8a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1l0 -8"/><path d="M12 14a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/>',
    card: '<path d="M3 8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3l0 -8"/><path d="M3 10l18 0"/><path d="M7 15l.01 0"/><path d="M11 15l2 0"/>',
    bank: '<path d="M3 21l18 0"/><path d="M3 10l18 0"/><path d="M5 6l7 -3l7 3"/><path d="M4 10l0 11"/><path d="M20 10l0 11"/><path d="M8 14l0 3"/><path d="M12 14l0 3"/><path d="M16 14l0 3"/>',
    credit: '<path d="M20.866 10.45a9 9 0 1 0 -7.815 10.488"/><path d="M12 7v5l1.5 1.5"/><path d="M21 15h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3h-2.5"/><path d="M19 21v1m0 -8v1"/>',
    outside: '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0"/><path d="M6 21v-2a4 4 0 0 1 4 -4h3"/><path d="M21 15h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3h-2.5"/><path d="M19 21v1m0 -8v1"/>',
    split: '<path d="M21 17h-5.397a5 5 0 0 1 -4.096 -2.133l-.514 -.734a5 5 0 0 0 -4.096 -2.133h-3.897"/><path d="M21 7h-5.395a5 5 0 0 0 -4.098 2.135l-.51 .73a5 5 0 0 1 -4.097 2.135h-3.9"/><path d="M18 10l3 -3l-3 -3"/><path d="M18 20l3 -3l-3 -3"/>',
    cal: '<path d="M4 7a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M4 11h16"/><path d="M11 15h1"/><path d="M12 15v3"/>',
    rcpt: '<path d="M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16l-3 -2l-2 2l-2 -2l-2 2l-2 -2l-3 2"/><path d="M14 8h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3h-2.5m2 0v1.5m0 -9v1.5"/>',
    cam: '<path d="M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2"/><path d="M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/>',
    car: '<path d="M5 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M15 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M5 17h-2v-6l2 -5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0h-6m-6 -6h15m-6 0v-5"/>',
    lock: '<path d="M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6"/><path d="M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0"/><path d="M8 11v-4a4 4 0 1 1 8 0v4"/>',
    again: '<path d="M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3"/><path d="M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3"/>',
    undo: '<path d="M9 14l-4 -4l4 -4"/><path d="M5 10h11a4 4 0 1 1 0 8h-1"/>',
    trash: '<path d="M4 7l16 0"/><path d="M10 11l0 6"/><path d="M14 11l0 6"/><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12"/><path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3"/>',
  };
  const icon = (k, n) => S(paths[k] ?? paths.other, n);
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html.trim();
    return t.firstElementChild;
  };
  const m = (fils) => `${(fils / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  const content = document.querySelector('.mantine-Modal-content');
  const stack = content.querySelector('.mantine-Modal-body > .mantine-Stack-root');
  const kid = (sel) => [...stack.children].find((x) => x.matches(sel) || x.querySelector(sel));
  const q = {
    content, stack, seg: stack.children[0], amount: kid('.money-big'), vat: kid('[data-expense-vat]'), day: kid('.day-pill'), ways: kid('[data-way]'), cat: kid('[data-cat-ai]'),
    car: kid('.find-field'), footer: kid('.sheet-footer'), more: [...stack.children].find((x) => x.tagName === 'BUTTON'),
  };
  q.note = [...stack.children].find((x) => x.matches('.mantine-TextInput-root') && x !== q.amount);
  q.fold = kid('.fold');
  const hide = (...els) => els.forEach((e) => e && (e.style.display = 'none'));
  const type = (root, v) => {
    const i = root.querySelector('input');
    i.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v);
    i.dispatchEvent(new Event('input', { bubbles: true }));
    i.blur();
  };
  const pick = (code) => q.cat.querySelector(`[data-cat="${code}"]`).click();
  const way = (w) => q.ways.querySelector(`[data-way="${w}"]`).click();
  // The garage's own month: how often, how much, when last — off the base, as the app would count it.
  const { db } = await import('/src/db/db.ts');
  const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
  const { cashState } = await import('/src/services/money.ts');
  const { loadGlance } = await import('/src/features/money/MoneyOverview.tsx');
  const today = dubaiDate();
  const cats = Object.fromEntries((await db.expenseCategories.toArray()).filter((c) => c.active).map((c) => [c.code, { ...c, name: c.nameRu, n: 0, month: 0, last: '', lastFils: 0 }]));
  const byId = Object.fromEntries(Object.values(cats).map((c) => [c.id, c]));
  for (const e of await db.expenses.toArray()) {
    const c = byId[e.categoryId];
    if (e.date.slice(0, 7) === today.slice(0, 7)) c.month += e.amountFils;
    if (e.date > shiftDay(today, -30)) c.n++;
    if (e.date >= c.last) (c.last = e.date), (c.lastFils = e.amountFils);
  }
  const ago = (d) => (d === today ? 'сегодня' : d === shiftDay(today, -1) ? 'вчера' : `${d.slice(8)}/${d.slice(5, 7)}`);
  const top = () => { content.scrollTo(0, 0); };
  const chip = (html, on, more = '') => `<button class="v-chip${on ? ' on' : ''}" ${more}>${html}</button>`;
  window.V = { ...q, icon, make, m, hide, type, pick, way, cats, ago, today, shiftDay, top, chip, cashState, box: (await loadGlance()).box, db };
  const css = document.createElement('style');
  css.textContent = `.v,.v *{box-sizing:border-box} .v{font-size:16px;line-height:1.3;color:var(--mantine-color-text)} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;text-align:left}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-wrap{display:flex;flex-wrap:wrap;gap:8px} .v-dim{color:var(--app-label-2);font-size:14px;font-weight:400} .v-b{font-weight:600}
    .v .v-chip{height:44px;padding:0 14px;border-radius:999px;background:var(--app-fill);display:inline-flex;align-items:center;gap:7px;font-weight:500;font-size:15px;white-space:nowrap;flex-shrink:0;max-width:100%}
    .v .v-chip.on{background:#1c1c1e;color:#fff} .v .v-chip .v-dim{font-size:13px} .v .v-chip.on .v-dim{color:rgba(255,255,255,.66)}
    .v .v-ic{width:40px;height:40px;border-radius:50%;background:var(--app-fill);display:grid;place-items:center;flex-shrink:0} .v .v-ic.on{background:#1c1c1e;color:#fff}
    .v .v-main{width:100%;height:52px;border-radius:26px;background:#1c1c1e;color:#fff;font-weight:600;font-size:17px;display:flex;align-items:center;justify-content:center;gap:8px}
    .v .v-line{width:100%;min-height:56px;display:flex;align-items:center;gap:12px;border-bottom:.5px solid var(--app-hairline)} .v .v-line:last-child{border-bottom:0} .v-grow{flex:1;min-width:0}
    .v-head{font-size:14px;font-weight:500;color:var(--app-label-2);margin:14px 0 8px} .v-green{color:#1e7b3a} .v-orange{color:#b25e00} .v .tn{font-variant-numeric:tabular-nums;white-space:nowrap}
    .v-field{height:52px;border-radius:16px;background:var(--app-fill);display:flex;align-items:center;gap:10px;padding:0 6px 0 16px;font-size:17px} .v-caret{display:inline-block;width:2px;height:22px;background:#1c1c1e;vertical-align:-4px;margin-left:1px}
    .v-block{background:var(--app-fill);border-radius:20px} .v-ell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`;
  document.head.append(css);
}

const PLACE = '.mantine-Modal-body > .mantine-Stack-root > div:has([data-cat-ai])';

module.exports = {
  seed, sheet, tools,
  n: 13,
  title: 'Категории расхода',
  page: 'Деньги · Учёт · Новая запись',
  feel: ['теряется'],
  route: '/money',
  el: PLACE,
  open: async (page) => {
    await sheet(page);
    await page.evaluate(() => document.querySelector('.mantine-Modal-content').scrollTo(0, 225));
  },
  now: 'Семнадцать одинаковых чипов в семь рядов, почти половина экрана. Когда лист открылся, нижние ряды спрятаны под кнопкой.',
  cut: { y: 0, h: 844 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день. Для выводов мало.',
      items: [
        { what: 'Все касания экрана', n: 4 },
        { what: '«Закрыть» без записи', n: 2 },
        { what: 'Поле ввода', n: 1 },
        { what: 'Запчасти, Расходники', n: 0 },
        { what: 'Зарплаты, Долги, Прочее', n: 0 },
        { what: 'ИИ сам', n: 0 },
      ],
    },
    logic: [
      { bad: 'Порядок не смотрит на вас: аренда и реклама всегда наверху, а ваши категории последние, под кнопкой.', fix: 'Первыми те, что нужны чаще.' },
      { bad: '«ИИ сам» выбран, но записать не даёт: просит написать, за что. А поле «Заметка» в самом низу листа.', fix: '«За что» поднять к сумме.' },
      { bad: '«Зарплаты» не спрашивают, кому. Деньги уйдут, а человеку в зарплату не зачтутся. «Долги» и вовсе меняют весь лист.', fix: 'Отделить их и сразу спросить человека.' },
      { bad: 'Норма месяца молчит, пока её не превысили. Потом требует причину.', fix: 'Показать остаток нормы сразу.' },
      { bad: 'Новую категорию здесь не добавить, только в «Настройках». У прихода «＋» есть.', fix: 'Такой же «＋» у расхода.' },
    ],
    less: ['Чип «ИИ сам»: это то же, что ничего не выбрать.', 'Список после выбора: хватит одной строки.', 'Аренду, рекламу, коммунальные: раз в месяц, им место за «Ещё».'],
  },
  variants: [
    {
      name: 'Шесть частых', kind: 'look', pick: true, fixes: [1, 5], cut: { y: 240, h: 440 },
      against: 'порядок был один и тот же всегда (v0.99), чтобы рука помнила место. Здесь он меняется, но не чаще раза в неделю.',
      what: 'Видно только шесть категорий, которые вы берёте чаще всего. Остальные за «Ещё», по трём темам, там же «＋ Новая».',
      plus: 'приложение помнит дни. Подходит день аренды, и она сама встаёт в первые ряды с пометкой «завтра».',
      say: 'Выбрали «Топливо»',
      dom: () => {
        const { cat, cats, make, chip, hide, top, icon } = V;
        hide(...cat.children);
        const often = Object.values(cats).filter((c) => c.n && c.code !== 'rent').sort((a, b) => b.n - a.n).slice(0, 5);
        V.often = often;
        cat.append(make(`<div class="v"><div style="font-size:15px;font-weight:500;margin-bottom:8px">Категория</div><div class="v-wrap" data-six>${chip(`${icon('rent', 17)} Аренда <span class="v-dim">завтра</span>`)}${often.map((c) => chip(c.name, c.code === 'c_fuel')).join('')}${chip(`Ещё ${Object.keys(cats).length - 6} ${icon('down', 16)}`, false, 'data-v-more')}</div></div>`));
        V.pick('c_fuel');
        V.content.scrollTo(0, 225);
      },
      steps: [{ say: 'Коснулись «Ещё»: остальные по темам', do: async (page) => {
        await page.evaluate(() => {
          const { cat, cats, make, chip, often, content, icon } = V;
          const shown = new Set(['rent', ...often.map((c) => c.code)]);
          const themes = [['Машины', ['parts', 'c_road', 'subcontract', 'incidents']], ['Мастерская', ['consumables', 'tools', 'utilities', 'marketing', 'c_wear', 'c_paper', 'c_tea', 'other']], ['Люди', ['salaries', 'debts']]];
          document.querySelector('[data-v-more]').remove();
          document.querySelector('[data-six]').after(make(`<div>${themes.map(([t, l]) => `<div class="v-head">${t}</div><div class="v-wrap">${l.filter((c) => !shown.has(c)).map((c) => chip(cats[c].name)).join('')}${t === 'Мастерская' ? chip(`${icon('plus', 17)} Новая`) : ''}</div>`).join('')}</div>`));
          content.scrollTo(0, 392);
        });
      } }],
    },
    {
      name: 'Одна строка', kind: 'look', fixes: [1, 2],
      against: 'категория уже вставала сама и не та, это убрали (v1.18.3). Здесь видно, почему эта.',
      what: 'Вместо семнадцати чипов одна строка. Категорию предлагает само приложение. Не та: касаетесь «Другая».',
      plus: 'угадывает по одной сумме, без слов. 60.00 обычно уходит на топливо, строка так и говорит.',
      dom: () => {
        const { cat, make, hide, top, icon, pick } = V;
        hide(...cat.children);
        pick('c_fuel');
        cat.append(make(`<div class="v v-row" style="padding:12px 0;border-top:.5px solid var(--app-hairline);border-bottom:.5px solid var(--app-hairline)"><span class="v-ic on">${icon('c_fuel')}</span><div class="v-grow"><div class="v-b" style="font-size:17px">Топливо</div><div class="v-dim">60.00 обычно топливо</div></div><button class="v-chip">Другая ${icon('down', 16)}</button></div>`));
        top();
      },
    },
    {
      name: 'Значки с кольцом', kind: 'look', fixes: [1, 4],
      against: 'порядок был один и тот же всегда (v0.99), чтобы рука помнила место. Здесь впереди частые.',
      what: 'Восемь крупных значков, частые первыми. Находите глазом по рисунку, а не читаете семнадцать слов.',
      plus: 'кольцо вокруг значка показывает, сколько нормы месяца уже потрачено. Под сеткой остаток после этой записи.',
      dom: () => {
        const { cat, cats, make, hide, top, icon, pick, m } = V;
        hide(...cat.children);
        pick('consumables');
        const list = ['parts', 'c_fuel', 'consumables', 'c_road', 'c_tea', 'tools', 'utilities'].map((k) => cats[k]);
        const short = { c_road: 'Доставка', utilities: 'Свет, вода' };
        const ring = (c, on) => {
          const part = c.monthlyLimitFils ? Math.min(1, (c.month + (on ? 6000 : 0)) / c.monthlyLimitFils) : 0;
          const L = 2 * Math.PI * 29;
          return `<svg width="64" height="64" viewBox="0 0 64 64" style="position:absolute;inset:0;transform:rotate(-90deg)">${c.monthlyLimitFils ? `<circle cx="32" cy="32" r="29" fill="none" stroke="var(--app-fill)" stroke-width="4"/><circle cx="32" cy="32" r="29" fill="none" stroke="#1e7b3a" stroke-width="4" stroke-linecap="round" stroke-dasharray="${part * L} ${L}"/>` : ''}</svg>`;
        };
        const cell = (ic, name, on, r = '') => `<button style="display:grid;justify-items:center;gap:6px;text-align:center"><span style="position:relative;width:64px;height:64px;display:grid;place-items:center">${r}<span class="v-ic${on ? ' on' : ''}" style="width:50px;height:50px">${icon(ic, 23)}</span></span><span style="font-size:12px;font-weight:${on ? 600 : 500};line-height:1.15;white-space:nowrap">${name}</span></button>`;
        const c = cats.consumables;
        cat.append(make(`<div class="v"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px 0">${list.map((x) => cell(x.code, short[x.code] ?? x.name, x.code === 'consumables', ring(x, x.code === 'consumables'))).join('')}${cell('other', 'Ещё 9')}</div>
          <div class="v-block v-row v-sp" style="margin-top:14px;padding:12px 16px;border-radius:16px;font-size:15px"><span>Норма ${m(c.monthlyLimitFils)}</span><span class="tn v-green v-b">останется ${m(c.monthlyLimitFils - c.month - 6000)}</span></div></div>`));
        top();
      },
    },
    {
      name: 'Лента над кнопкой', kind: 'place', fixes: [1], cut: { y: 500, h: 344 },
      against: 'порядок был один и тот же всегда (v0.99), чтобы рука помнила место. Здесь впереди частые.',
      what: 'Категории уехали вниз, к большому пальцу: одна лента прямо над «Записать расход». Она не уходит при прокрутке, частые стоят первыми.',
      plus: 'коснулись выбранной ещё раз, и расход записан. До кнопки тянуться не надо, а «Отменить» есть.',
      say: 'Коснулись «Топливо»',
      dom: () => {
        const { cat, cats, footer, make, hide, top, chip, pick } = V;
        hide(cat);
        pick('c_fuel');
        const list = Object.values(cats).filter((c) => c.code !== 'c_fuel').sort((a, b) => b.n - a.n);
        footer.prepend(make(`<div class="v" style="margin:0 -20px 12px;padding:12px 20px 0;border-top:.5px solid var(--app-hairline);display:flex;gap:8px;overflow:hidden">${chip(`${V.icon('ok', 17)} Топливо`, true)}${list.map((c) => chip(c.name)).join('')}</div>`));
        footer.style.background = 'var(--app-card)';
        footer.style.paddingTop = '0';
        V.content.scrollTo(0, 60);
      },
      steps: [{ say: 'Ещё раз: записано, лист закрылся', do: async (page) => {
        await page.evaluate(() => V.footer.querySelector('.mantine-Button-root').click());
        await page.locator('.mantine-Modal-content').waitFor({ state: 'detached' });
        await page.waitForTimeout(600);
        await page.evaluate(() => document.body.append(V.make(`<div class="v v-row v-sp" style="position:fixed;z-index:400;left:16px;right:16px;bottom:104px;background:#1c1c1e;color:#fff;border-radius:26px;padding:0 20px;height:60px"><span>Топливо · 60.00</span><b style="font-weight:600">Отменить</b></div>`)));
      } }],
    },
    {
      name: 'Сначала «за что»', kind: 'place', fixes: [2], cut: { y: 125, h: 330 },
      against: 'день и «Фото чека» стояли сразу под суммой (v0.99). Здесь они ниже на одно поле.',
      what: 'Под суммой одно поле «За что». Пишете слово или берёте готовое, а категория появляется сама рядом с ним. Чипов категорий больше нет.',
      plus: 'под полем ваши прошлые покупки словами. Касание ставит сразу и слово, и категорию, и продавца.',
      say: 'Как открылось',
      dom: () => {
        const { cat, note, day, make, hide, top, chip } = V;
        hide(cat, note);
        day.before(make(`<div class="v" data-for><div class="v-field" style="padding-right:16px"><span class="v-grow" style="color:var(--app-label-2)">За что</span></div><div class="v-wrap" style="margin-top:8px;height:96px;overflow:hidden">${['Бензин', 'Перчатки', 'Доставка детали', 'Вода', 'Ветошь'].map((x) => chip(x)).join('')}</div></div>`));
        top();
      },
      steps: [{ say: 'Коснулись «Бензин»', do: async (page) => {
        await page.evaluate(() => {
          const { make, icon, note, type } = V;
          type(note, 'Бензин');
          V.top();
          document.querySelector('[data-for]').replaceWith(make(`<div class="v"><div class="v-field"><span class="v-grow">Бензин</span><button class="v-chip on" style="height:40px">${icon('c_fuel', 17)} Топливо</button></div><div class="v-row v-sp" style="padding:10px 4px 0 16px"><span class="v-dim">Продавец ENOC, как в прошлый раз</span><button style="width:44px;height:32px;display:grid;place-items:center">${icon('x', 18)}</button></div></div>`));
        });
      } }],
    },
    {
      name: 'Три темы', kind: 'look', fixes: [1, 3], cut: { y: 240, h: 400 },
      what: 'Категории разложены на три темы: машины, мастерская, люди. На экране только одна тема: искать надо в ней, а не среди семнадцати чипов.',
      plus: 'в «Людях» вместо слов «Зарплаты» и «Долги» сами люди. Деньги сразу зачтутся тому, кого выбрали.',
      say: 'Открыта «Мастерская»',
      dom: () => {
        const { cat, cats, make, hide, top, chip, pick, m } = V;
        hide(...cat.children);
        pick('c_fuel');
        const sum = (l) => l.reduce((s, c) => s + cats[c].month, 0);
        const T = [['Машины', ['parts', 'c_road', 'subcontract', 'incidents']], ['Мастерская', ['c_fuel', 'consumables', 'c_tea', 'tools', 'rent', 'utilities', 'marketing', 'c_wear', 'c_paper', 'other']], ['Люди', ['salaries', 'debts']]];
        V.tabs = (at) => `<div data-tabs style="display:flex;padding:3px;background:var(--app-fill);border-radius:20px">${T.map(([t, l], i) => `<button style="flex:1;height:54px;text-align:center;border-radius:17px;${i === at ? 'background:var(--app-card);box-shadow:0 1px 4px rgba(0,0,0,.14)' : ''}"><div style="font-size:15px;font-weight:600">${t}</div><div class="v-dim tn" style="font-size:13px">${m(sum(l)).replace(/\.\d+$/, '')}</div></button>`).join('')}</div>`;
        cat.append(make(`<div class="v" data-themes>${V.tabs(1)}<div class="v-wrap" style="margin-top:12px">${T[1][1].map((c) => chip(cats[c].name, c === 'c_fuel')).join('')}</div></div>`));
        V.content.scrollTo(0, 225);
      },
      steps: [{ say: 'Перешли в «Люди»: кому и сколько осталось', do: async (page) => {
        await page.evaluate(() => {
          const { make, chip } = V;
          const face = (a, name, sub, on) => `<button class="v-line" style="min-height:60px"><span class="v-ic${on ? ' on' : ''}" style="font-size:14px;font-weight:600">${a}</span><span class="v-grow"><span class="v-b" style="display:block">${name}</span><span class="v-dim">${sub}</span></span>${on ? V.icon('ok', 22) : ''}</button>`;
          document.querySelector('[data-themes]').replaceWith(make(`<div class="v">${V.tabs(2)}<div style="margin-top:6px">${face('М1', 'Механик 1', 'осталось за декабрь 1,200.00', true)}${face('М2', 'Механик 2', 'осталось за декабрь 900.00')}</div><div class="v-wrap" style="margin-top:8px">${chip('Аванс', true)}${chip('Зарплата')}${chip('Вернуть долг')}</div></div>`));
        });
      } }],
    },
    {
      name: 'Сначала на что', kind: 'act', fixes: [1, 3], cut: { y: 316, h: 528 },
      against: 'сейчас первой идёт сумма, а порядок категорий не меняется (v0.99). Здесь сперва категория, и частые сверху.',
      what: 'Лист открывается списком «на что», без суммы. Выбрали, и остаётся короткий лист. «Зарплаты» отдельно: там сразу спросят, кому.',
      plus: 'у каждой категории свои привычные суммы. Для топлива 50, 60 или 70: коснулись и записали, печатать не надо.',
      say: 'Как открылось',
      dom: () => {
        const { stack, seg, cats, make, hide, top, ago, m, icon } = V;
        hide(...[...stack.children].filter((x) => x !== seg));
        const list = Object.values(cats).filter((c) => c.n).sort((a, b) => b.n - a.n).slice(0, 5);
        seg.after(make(`<div class="v" data-list style="margin-top:-6px">${list.map((c) => `<button class="v-line" style="min-height:62px"><span class="v-ic" style="width:44px;height:44px">${icon(c.code, 22)}</span><span class="v-grow v-b v-ell" style="font-size:17px">${c.name}</span><span style="text-align:right"><span class="tn" style="display:block;font-size:15px">${m(c.lastFils)}</span><span class="v-dim">${ago(c.last)}</span></span></button>`).join('')}<div class="v-row" style="padding:12px 0 18px"><button class="v-chip" style="flex:1;justify-content:center">Ещё 10</button><button class="v-chip" style="flex:1;justify-content:center">${icon('salaries', 18)} Зарплаты</button></div></div>`));
        top();
      },
      steps: [{ say: 'Коснулись «Топливо», потом «60»', do: async (page) => {
        await page.evaluate(() => {
          const { seg, amount, day, ways, footer, make, icon, pick, chip } = V;
          pick('c_fuel');
          document.querySelector('[data-list]').remove();
          for (const e of [amount, day, ways, footer]) e.style.display = '';
          seg.style.display = 'none';
          amount.before(make(`<div class="v v-row" style="margin-top:-4px"><span class="v-ic on" style="width:44px;height:44px">${icon('c_fuel', 22)}</span><span class="v-grow v-b" style="font-size:20px">Топливо</span><button class="v-chip">Другое</button></div>`));
          amount.after(make(`<div class="v v-row" style="gap:8px">${['50', '60', '70'].map((x) => chip(x, x === '60', 'style="flex:1;justify-content:center;font-weight:600"')).join('')}</div>`));
        });
      } }],
    },
    {
      name: 'Как в прошлый раз', kind: 'act', fixes: [2], cut: { y: 125, h: 380 },
      what: 'Под суммой три ваших частых расхода целиком. Коснулись строки, и лист заполнен. Чипы категорий свёрнуты в одну строку «Другая категория».',
      plus: 'повтор прошлого расхода одним касанием: сумма, категория, продавец и чем платили. Поправить можно до записи.',
      say: 'Сумма ещё пустая',
      dom: () => {
        const { cat, amount, vat, make, hide, top, icon, type } = V;
        type(amount, '');
        hide(cat, vat);
        const row = (code, a, b, s, i) => `<button class="v-line" data-again="${i}" style="min-height:60px"><span class="v-ic">${icon(code)}</span><span class="v-grow"><span class="v-b" style="display:block">${a}</span><span class="v-dim">${b}</span></span><span class="tn v-b">${s}</span></button>`;
        amount.after(make(`<div class="v" data-repeat>${row('c_fuel', 'Бензин', 'ENOC · сегодня', '60.00', 0)}${row('c_tea', 'Вода', 'наличные · 5 дней назад', '28.00', 1)}${row('consumables', 'Ветошь', 'наличные · 4 дня назад', '40.00', 2)}<button class="v-line" style="min-height:52px"><span class="v-ic" style="background:none">${icon('other')}</span><span class="v-grow">Другая категория</span>${icon('go', 18)}</button></div>`));
        top();
      },
      steps: [{ say: 'Коснулись «Вода»: всё вписано', do: async (page) => {
        await page.evaluate(() => {
          const { amount, note, type, pick, make, icon } = V;
          type(amount, '28');
          type(note, 'Вода');
          pick('c_tea');
          V.top();
          document.querySelector('[data-repeat]').replaceWith(make(`<div class="v v-row" style="padding:10px 0;border-top:.5px solid var(--app-hairline);border-bottom:.5px solid var(--app-hairline)"><span class="v-ic on">${icon('c_tea')}</span><div class="v-grow"><div class="v-b" style="font-size:17px">Вода</div><div class="v-dim">как 5 дней назад</div></div><button class="v-chip">${icon('undo', 17)} Убрать</button></div>`));
        });
      } }],
    },
    {
      name: 'Спросит после', kind: 'act', fixes: [1, 2], cut: { y: 312, h: 532 },
      what: 'В листе категорий нет: сумма и «Записать». Когда расход уже записан, карточка внизу спрашивает, на что.',
      plus: 'можно не отвечать. Расход подождёт, а вечером приложение покажет все такие разом.',
      say: 'Лист стал коротким',
      dom: () => { V.hide(V.cat, V.car, V.note, V.more, V.fold); V.top(); },
      steps: [{ say: 'Записали: карточка спрашивает на что', do: async (page) => {
        await page.evaluate(() => { V.pick('other'); });
        await page.waitForTimeout(200);
        await page.evaluate(() => V.footer.querySelector('.mantine-Button-root').click());
        await page.locator('.mantine-Modal-content').waitFor({ state: 'detached' });
        await page.waitForTimeout(600);
        await page.evaluate(() => {
          const { make, icon } = V;
          const c = (k, x) => `<button class="v-chip" style="background:rgba(255,255,255,.14)">${k ? icon(k, 17) : ''} ${x}</button>`;
          document.body.append(make(`<div class="v" style="position:fixed;z-index:400;left:16px;right:16px;bottom:104px;background:#1c1c1e;color:#fff;border-radius:26px;padding:8px 16px 16px 20px"><div class="v-row v-sp" style="height:44px"><span style="font-size:17px;font-weight:600">60.00 · на что?</span><button style="height:44px;padding:0 4px;font-weight:600">Отменить</button></div><div class="v-wrap" style="margin-left:-4px">${c('c_fuel', 'Топливо')}${c('parts', 'Запчасти')}${c('consumables', 'Расходники')}${c('', 'Ещё')}</div></div>`));
        });
      } }],
    },
    {
      name: 'Внутри суммы', kind: 'place', fixes: [2], cut: { y: 125, h: 340 },
      what: 'Категория живёт в самой карточке суммы: читается одной фразой «Топливо 60.00». Отдельного блока с чипами нет.',
      plus: 'микрофон рядом. Сказали «шестьдесят, бензин», и встали сразу сумма и категория. Удобно, когда руки в масле.',
      say: 'Как открылось',
      dom: () => {
        const { cat, amount, make, hide, top, icon, type } = V;
        type(amount, '');
        hide(cat);
        const box = amount.querySelector('.mantine-Input-input');
        box.style.borderRadius = '0 0 20px 20px';
        amount.before(make(`<div class="v v-block v-row v-sp" data-in style="border-radius:20px 20px 0 0;padding:12px 12px 0;margin-bottom:-16px"><button class="v-chip" style="background:var(--app-card)">На что? ${icon('down', 16)}</button><button class="v-ic" style="width:44px;height:44px;background:var(--app-card)">${icon('mic', 21)}</button></div>`));
        top();
      },
      steps: [{ say: 'Сказали «шестьдесят, бензин»', do: async (page) => {
        await page.evaluate(() => {
          const { amount, type, pick, note, icon } = V;
          type(amount, '60');
          type(note, 'Бензин');
          pick('c_fuel');
          const [c, mic] = document.querySelectorAll('[data-in] button');
          c.innerHTML = `${icon('c_fuel', 18)} Топливо ${icon('down', 16)}`;
          c.classList.add('on');
          c.style.background = '#1c1c1e';
          
          V.vat.insertAdjacentHTML('afterbegin', '<span class="v-dim" style="margin-right:auto;padding-left:16px;color:var(--app-label-2)">«шестьдесят, бензин»</span>');
          V.top();
        });
      } }],
    },
  ],
};
