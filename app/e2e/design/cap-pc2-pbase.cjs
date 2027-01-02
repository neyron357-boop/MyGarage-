/* The base on the PC: customers and cars, service, papers, diagnostics, the stock, the suppliers, the settings. */
const fs = require('fs');
const { X, SIDE } = require('./cap-pc2.cjs');
const F = 'src/features/';
const parts = module.exports = {};
const row = (c, w) => c.page.locator('tr[data-row], .list-row').filter({ hasText: w }).locator('visible=true').first();
const card = [['[data-edit]', 'pc-customer-edit'], ['.list-row:has([data-doc-row])', 'pc-doc'], ['[data-customer-wa-group]', 'pc-customer-group'], ['[data-mg="car"]', 'pc-vehicle-new'], ['[data-mg="paper"]', 'pc-doc-new'], ['[data-mg="statement"]', 'pc-money-statement'], ['[data-mg="report"]', 'pc-customer-report'], ['[data-mg="import"]', 'pc-history-import'], ['[data-mg="contractor"]', 'pc-contractor'], ['[data-mg="service"]', 'pc-service'], ['.list-row[data-route^="/vehicles/"]', 'pc-vehicle'], ['.list-row[data-route^="/orders/"]', 'pc-job']];
const marks = (c) => c.tag({ 'Новая машина': 'car', 'Документ': 'paper', 'Отчёт': 'report', 'Загрузить PDF': 'import', 'Выписка': 'statement', 'Инвойсы подрядчика': 'contractor', 'Сервис по графику': 'service' });

parts.customers = { seed: 'base', async run(c) {
  const { p, page, s, go, shown, sh, ids, tag, btn } = c;
  const G = 'Клиенты и машины'; const code = F + 'customers/CustomersPage.tsx'; const P = F + 'customers/CustomerPage.tsx'; const FO = F + 'customers/forms.tsx';
  const L = [...SIDE, ['tr[data-row] .dt-who', 'pc-customer'], ['[aria-label="Клиент"]', 'pc-customer-new']];
  await s('pc-customers', 'Клиенты', G, { code, fit: true, links: L }, () => go('#/customers', 1600));
  await s('pc-customers-find', 'Поиск клиента', G, { code, links: L }, async () => { await page.locator('.search-field input').locator('visible=true').first().fill('309'); await p.wait(800); });
  await go('#/customers', 1200);
  await s('pc-customer-new', 'Новый клиент', G, { code: FO, links: X('pc-customers') }, async () => { await page.locator('[aria-label="Клиент"]').first().click(); await shown(); });
  await s('pc-customer', 'Клиент', G, { code: P, fit: true, links: [...SIDE, ...card] }, async () => { await go('#/customers/' + ids.ahmed, 1700); await marks(c); });
  await s('pc-customer-company', 'Компания', G, { code: P, fit: true, max: 2000, links: [...SIDE, ...card] }, async () => { await go('#/customers/' + ids.palm, 1700); await marks(c); });
  await s('pc-customer-edit', 'Изменить клиента', G, { code: FO, sheet: true, links: X('pc-customer-company') }, async () => { await page.locator('[data-edit]').first().click(); await shown(); const m = sh('button').filter({ hasText: /^Подробнее/ }).first(); if (await m.count()) { await m.click(); await p.wait(700); } });
  await go('#/customers/' + ids.palm, 1200);
  await s('pc-customer-group', 'Группа компании в WhatsApp', G, { code: F + 'whatsapp/ChatPicker.tsx', links: X('pc-customer-company') }, async () => { await page.locator('[data-customer-wa-group]').click(); await shown(); });
  await s('pc-vehicle', 'Машина', G, { code: F + 'customers/VehiclePage.tsx', fit: true, max: 2000, links: [...SIDE, ['[data-edit]', 'pc-vehicle-edit'], ['[data-mg="job"]', 'pc-new-order'], ['[data-mg="paper"]', 'pc-doc-new'], ['.list-row[data-route^="/orders/"]', 'pc-job'], ['.list-row:has([data-doc-row])', 'pc-doc'], ['[data-service-row]', 'pc-service']] }, async () => { await go('#/vehicles/' + ids.camry, 1800); await tag({ 'Новый заказ': 'job', 'Документ': 'paper' }, 'button'); });
  await s('pc-vehicle-edit', 'Изменить машину', G, { code: FO, sheet: true, links: X('pc-vehicle') }, async () => { await page.locator('[data-edit]').first().click(); await shown(); });
  await s('pc-vehicle-new', 'Новая машина клиента', G, { code: FO, sheet: true, links: X('pc-customer') }, async () => { await go('#/customers/' + ids.ahmed, 1400); await btn('Новая машина').click(); await shown(); });
} };

parts.papers = { seed: 'base', async run(c) {
  const { p, page, s, go, shown, sh, ids } = c;
  let G = 'Сервис, гарантии, документы'; const S = F + 'service/ServicePlanPage.tsx';
  const L = [...SIDE, ['[data-mode="due"]', 'pc-service'], ['[data-mode="all"]', 'pc-service-all'], ['[data-service-tell-all]', 'pc-service-send'], ['[data-service-tell]', 'pc-service-send'], ['.list-row', 'pc-vehicle']];
  await s('pc-service', 'Сервис по графику', G, { code: S, fit: true, links: L }, () => go('#/service', 1900));
  await s('pc-service-all', 'Сервис: все машины', G, { code: S, fit: true, max: 1700, links: L }, async () => { await page.locator('[data-mode="all"]').click(); await p.wait(800); });
  const W = F + 'warranty/WarrantiesPage.tsx';
  await s('pc-warranties', 'Гарантии на аккумуляторы', G, { code: W, fit: true, links: [...SIDE, ['.list-row', 'pc-warranty']] }, async () => { await go('#/warranties', 1800); await page.locator('[data-warranty-ended-toggle]').click().catch(() => 0); await p.wait(700); });
  await s('pc-warranty', 'Гарантия аккумулятора', G, { code: F + 'warranty/WarrantySheet.tsx', sheet: true, links: X('pc-warranties') }, async () => { await row(c, 'AMARON · NS60').click(); await shown(1200); });
  const D = F + 'docs/DocsPage.tsx'; const DS = F + 'docs/ClientDocs.tsx';
  await s('pc-docs', 'Документы клиентов', G, { code: D, fit: true, links: [...SIDE, ['.list-row:has([data-doc-row])', 'pc-doc']] }, () => go('#/docs', 1700));
  await s('pc-doc', 'Документ клиента', G, { code: DS, sheet: true, links: X('pc-docs') }, async () => { await page.locator('[data-doc-row]').filter({ hasText: /ORIENT|Страх/i }).first().click(); await page.locator('[data-doc-sheet]').waitFor(); await p.wait(1000); });
  await s('pc-doc-new', 'Новый документ', G, { code: DS, sheet: true, links: X('pc-customer-company') }, async () => { await go('#/customers/' + ids.palm, 1500); await page.locator('[data-doc-add], [data-docs-add]').first().click(); await page.locator('[data-doc-sheet]').waitFor(); await p.wait(800); });
  await s('pc-service-send', 'Сообщение о сервисе', G, { code: ['src/ui/SendDialog.tsx', 'src/services/regularService.ts'], sheet: true, links: X('pc-service') }, async () => { await go('#/service?customer=' + ids.palm, 1400); await page.locator('[data-service-tell], [data-service-tell-all]').first().click(); await shown(1100); });
  void sh;
} };

/** What is done from a company's card: a report, the old invoices, a contractor's papers (cap-more.cjs has the made-up papers). */
const more = fs.readFileSync(__dirname + '/cap-more.cjs', 'utf8');
const docs = more.slice(more.indexOf('    await p.page.evaluate(() => {\n      const L = (d, s)'), more.indexOf("    await go(p, '#/customers/' + ids.palm);\n    await h.take('phone-customer-report'"));
const hire = more.slice(more.indexOf("    const today = await p.page.evaluate(() => new Date(Date.now()"), more.indexOf("    await h.take('phone-contractor-import'"));
const AF = Object.getPrototypeOf(async () => 0).constructor;
parts.history = { seed: 'base', browser: (b) => ({ newContext: async (o) => { const x = await b.newContext(o); await x.route('**/src/services/historyImport.ts*', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace(/export async function readHistoryPdf\(/, 'export async function readHistoryPdf(f, n) { return window.__doc(n); }\nasync function __readHistoryPdf(') }); }); return x; } }), async run(c) {
  const { p, page, s, go, shown, sh, ids } = c;
  const G = 'Клиенты и машины'; const code = F + 'customers/HistoryInvoices.tsx';
  await new AF('p', docs)(p);
  await s('pc-customer-report', 'Отчёт компании', G, { code, sheet: true, links: X('pc-customer-company') }, async () => { await go('#/customers/' + ids.palm, 1600); await row(c, 'Отчёт').click(); await shown(1800); });
  await s('pc-history-import', 'Старые инвойсы', G, { code, sheet: true, links: X('pc-customer-company') }, async () => {
    await go('#/customers/' + ids.palm, 1400); await row(c, /Импорт|Загрузить/).click(); await shown();
    await page.setInputFiles('.mantine-Modal-content input[type=file][multiple]', ['july-invoices.pdf', 'august-invoices.pdf'].map((name) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })));
    await sh('table').first().waitFor(); await p.wait(800);
  });
  const jpg = await new AF('p', hire + '\nreturn jpg;')(p);
  await s('pc-contractor', 'Инвойсы подрядчика', G, { code: F + 'customers/ContractorImport.tsx', sheet: true, links: X('pc-customer-company') }, async () => {
    await go('#/customers/' + ids.palm, 1400); await row(c, 'Инвойсы подрядчика').click(); await shown();
    await page.setInputFiles('.mantine-Modal-content input[type=file]', [1, 2, 3, 4, 5].map((n) => ({ name: `city-tyres-${n}.jpg`, mimeType: 'image/jpeg', buffer: jpg })));
    await page.locator('[data-contractor-apply]').waitFor({ timeout: 40000 }); await p.wait(800);
  });
} };

parts.diag = { seed: 'base', async run(c) {
  const { p, page, s, go, shown } = c;
  await require('./cap-pc2-seed-base.cjs').scans(p);
  const x = p.scan; const G = 'Диагностика'; const code = F + 'diagnostics/DiagnosticPage.tsx'; const DS = F + 'diagnostics/DiagSummary.tsx';
  await s('pc-diagnostics', 'Диагностика', G, { code: F + 'diagnostics/DiagnosticsPage.tsx', fit: true, links: [...SIDE, ['tr[data-row] .scan-cell-car', 'pc-diagnostic'], ['[data-scan-settings]', 'pc-diagnostics-settings']] }, () => go('#/diagnostics', 1800));
  await s('pc-diagnostics-settings', 'Настройки сканера', G, { code: F + 'diagnostics/DiagnosticsPage.tsx', sheet: true, links: X('pc-diagnostics') }, async () => { await page.locator('[data-scan-settings]').click(); await shown(); });
  const L = [...SIDE, ['[data-scan-main]', 'pc-job'], ['[data-scan-part-edit]', 'pc-diagnostic-tojob'], ['[data-scan-fold="codes"] button', 'pc-diagnostic-codes'], ['[data-scan-link]', 'pc-diagnostic-link']];
  const last = async () => { await go('#/diagnostics/' + x.last, 2600); await page.locator('[data-scan-summary="ready"]').waitFor({ timeout: 12000 }).catch(() => console.log('no summary')); await p.wait(700); };
  await s('pc-diagnostic', 'Диагностика машины', G, { code, fit: true, max: 2000, links: L }, last);
  await s('pc-diagnostic-codes', 'Причины, сравнение, ошибки', G, { code: [code, DS], fit: true, max: 3600, links: L }, async () => { for (const f of ['checks', 'causes', 'compare', 'codes']) { const b = page.locator(`[data-scan-fold="${f}"] button`).first(); if (await b.count()) { await b.click(); await p.wait(450); } } await c.ev(() => scrollTo(0, 0)); await p.wait(400); });
  await s('pc-diagnostic-tojob', 'Деталь в заказ', G, { code: DS, sheet: true, links: X('pc-diagnostic') }, async () => { await last(); await page.locator('.dpart-main').first().click(); await p.wait(1200); await page.locator('[data-scan-part-edit]').locator('visible=true').first().click(); await shown(); });
  await s('pc-diagnostic-stranger', 'Машины нет в базе', G, { code, fit: true, max: 1600, links: SIDE }, () => go('#/diagnostics/' + x.stranger, 2400));
  await s('pc-diagnostic-link', 'Привязать к заказу', G, { code, sheet: true, links: X('pc-diagnostic') }, async () => { await go('#/diagnostics/' + x.clean, 2000); await page.locator('[data-scan-link]').first().click(); await shown(); });
} };

const TABS = [['[data-mg="t-stock"]', 'pc-parts'], ['[data-mg="t-ret"]', 'pc-returns'], ['[data-mg="t-sup"]', 'pc-suppliers'], ['[data-mg="t-pr"]', 'pc-prices']];
const tabs = (c) => c.tag({ 'Склад': 't-stock', 'Возвраты': 't-ret', 'Поставщики': 't-sup', 'Цены': 't-pr' }, 'main .mantine-SegmentedControl-label, main [role="tab"], .desk-main .mantine-SegmentedControl-label');
parts.stock = { seed: 'base', async run(c) {
  const { p, page, s, go, shown, sh, ids, ev } = c;
  let G = 'Склад'; const S = F + 'parts/Stock.tsx', SH = F + 'parts/Shelf.tsx', INV = F + 'parts/Inventory.tsx';
  const L = [...SIDE, ...TABS, ['[data-route="/parts/count"]', 'pc-count'], ['[data-route="/parts/count?in=1"]', 'pc-arrival'], ['[data-shelf-add]', 'pc-shelf-new'], ['[data-shelf] .list-row', 'pc-shelf'], ['[data-stock-add]', 'pc-stock-new'], ['.list-row:has([data-stock-pic]) > .body', 'pc-stock']];
  await s('pc-parts', 'Склад: масла и детали', G, { code: [F + 'parts/PartsPage.tsx', SH, S], fit: true, max: 2000, links: L }, async () => { await go('#/parts?tab=stock', 1900); await tabs(c); });
  await s('pc-shelf', 'Масло на полке', G, { code: SH, sheet: true, links: X('pc-parts') }, async () => { await page.locator(`[data-shelf-row="${ids.oil}"]`).click(); await shown(1000); });
  await go('#/parts?tab=stock', 1200);
  await s('pc-shelf-new', 'Новое на полку', G, { code: SH, sheet: true, links: X('pc-parts') }, async () => { await page.locator('[data-shelf-add]').click(); await shown(); await sh('input').first().fill('CASTROL MAGNATEC 5W-40 4L'); await p.wait(600); });
  await go('#/parts?tab=stock', 1200);
  await s('pc-stock', 'Своя деталь', G, { code: S, sheet: true, links: X('pc-parts') }, async () => { await page.locator('[data-stock] .list-row').filter({ hasText: 'REAR SHOCK' }).first().click(); await shown(1000); });
  await go('#/parts?tab=stock', 1200);
  await s('pc-stock-new', 'Новая деталь на склад', G, { code: S, sheet: true, links: X('pc-parts') }, async () => { await page.locator('[data-stock-add]').first().click(); await shown(); await sh('input').first().fill('CAMRY FRONT BUMPER'); await p.wait(500); });
  await s('pc-returns', 'Возвраты поставщикам', G, { code: F + 'parts/PartsPage.tsx', links: [...SIDE, ...TABS] }, async () => { await go('#/parts?tab=returns', 1500); await tabs(c); });
  const id = await ev(async () => { const { db } = await import('/src/db/db.ts'); return Object.fromEntries((await db.stock.toArray()).map((x) => [x.name, x.id])); });
  const put = (key, v) => ev(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [key, v]);
  const seen = (name, role, count, x = {}) => ({ name, role, count, ...x });
  await put('mygarage.shelfCount', { place: 'Полка 2', shelves: 1, counted: { [ids.oil]: 40, [ids.oil20]: 8 }, rows: [
    { key: 'a', ai: 4, id: id['TOYOTA ATF WS 4L'], seen: seen('TOYOTA ATF WS 4L', 'gearOil', 4, { packL: 4, brand: 'TOYOTA' }) },
    { key: 'b', ai: 5, id: id['PRESTONE COOLANT GREEN 5L'] ?? id['COOLANT GREEN 5L'], seen: seen('COOLANT GREEN 5L', 'coolant', 5, { packL: 5, brand: 'PRESTONE', openL: 2.5 }) },
    { key: 'c', ai: 2, id: id['BOSCH BRAKE FLUID DOT4 1L'] ?? id['BRAKE FLUID DOT4 1L'], seen: seen('BRAKE FLUID DOT4 1L', 'brakeFluid', 2, { packL: 1, brand: 'BOSCH' }) },
    { key: 'd', ai: 2, seen: seen('CVT FLUID NS-3', 'gearOil', 2, { brand: 'NISSAN', unsure: true }) }] });
  const C = [...SIDE, ['[data-inv-add]', 'pc-count-row'], ['[data-inv-rows] .list-row', 'pc-count-row']];
  await s('pc-count', 'Инвентаризация: полка посчитана', G, { code: INV, fit: true, links: C }, () => go('#/parts/count', 1700));
  await s('pc-count-row', 'Поправить строку', G, { code: INV, sheet: true, links: X('pc-count') }, async () => { await page.locator('[data-inv-rows] .list-row').first().click(); await shown(); });
  await put('mygarage.shelfIn', { place: '', shelves: 0, counted: {}, rows: [
    { key: 'a', ai: 6, id: ids.oil, seen: seen('HAVOLINE 5W-30 4L', 'engineOil', 6, { packL: 4, brand: 'HAVOLINE', grade: '5W-30' }) },
    { key: 'b', ai: 8, id: ids.oilFilter, seen: seen('OIL FILTER TOYOTA', 'oilFilter', 8, { brand: 'TOYOTA', partNumber: '90915-YZZD4' }) }] });
  await s('pc-arrival', 'Приход товара', G, { code: INV, fit: true, links: C }, () => go('#/parts/count?in=1', 1500));
} };

parts.suppliers = { seed: 'base', async run(c) {
  const { p, page, s, go, shown, sh, tag, btn } = c;
  const G = 'Поставщики и цены'; const code = F + 'parts/Suppliers.tsx'; const P = F + 'parts/PriceBook.tsx';
  const mk = async () => { await tabs(c); await tag({ 'Excel': 'excel', 'Новый поставщик': 'new' }, 'button'); };
  const L = [...SIDE, ...TABS, ['[data-mg="excel"]', 'pc-suppliers-excel'], ['[data-mg="new"]', 'pc-supplier-new'], ['tr[data-row] .supplier-name', 'pc-supplier']];
  await s('pc-suppliers', 'Поставщики', G, { code, fit: true, links: L }, async () => { await go('#/parts?tab=suppliers', 1900); await mk(); });
  await s('pc-suppliers-filter', 'Кто возит Toyota', G, { code: F + 'parts/SupplierFilters.tsx', links: L }, async () => { await page.locator('[data-filter="make"] .chip').filter({ hasText: 'Toyota' }).first().click(); await p.wait(700); });
  await s('pc-suppliers-find', 'Поиск поставщика', G, { code, links: L }, async () => { await go('#/parts?tab=suppliers', 1300); await mk(); await page.locator('main .search-field input, .desk-main .search-field input').first().fill('brakes'); await p.wait(1300); });
  await s('pc-supplier', 'Карточка поставщика', G, { code, sheet: true, links: [...X('pc-suppliers'), ['[data-supplier-papers]', 'pc-money-papers']] }, async () => { await go('#/parts?tab=suppliers', 1400); await page.locator('tr[data-row]').filter({ hasText: 'Al Quoz Auto Parts' }).first().locator('td').first().click(); await shown(1300); });
  await go('#/parts?tab=suppliers', 1200);
  await s('pc-supplier-new', 'Новый поставщик', G, { code, sheet: true, links: X('pc-suppliers') }, async () => { await btn('Новый поставщик').click(); await shown(); });
  await go('#/parts?tab=suppliers', 1200);
  await s('pc-suppliers-excel', 'Книга поставщиков', G, { code: F + 'parts/SupplierBookActions.tsx', links: X('pc-suppliers') }, async () => { await btn('Excel').click(); await p.wait(900); });
  await s('pc-prices', 'Цены от поставщиков', G, { code: P, fit: true, links: [...SIDE, ...TABS, ['.list-row', 'pc-price-part']] }, async () => { await go('#/parts?tab=prices', 1600); await tabs(c); });
  await s('pc-price-part', 'Цены одной детали', G, { code: P, sheet: true, links: X('pc-prices') }, async () => { await page.locator('.list-row').filter({ hasText: 'FRONT BRAKE PADS' }).first().click(); await shown(); });
  void sh;
} };

const NAV = { 'Мастерская': 'n-business', 'Правила': 'n-rules', 'Тексты': 'n-texts', 'Сотрудники': 'n-staff', 'Шаблоны': 'n-prices', 'Оплата труда': 'n-labour', 'Списки': 'n-lists', 'Услуги': 'n-services', 'Категории': 'n-categories', 'Данные': 'n-data' };
const nav = (c) => c.ev((m) => { for (const [w, k] of Object.entries(m)) for (const e of document.querySelectorAll('button, a, [role="tab"]')) if (e.offsetParent && (e.innerText || '').trim() === w) e.setAttribute('data-mg', k); }, NAV);
const N = Object.values(NAV).map((k) => [`[data-mg="${k}"]`, k === 'n-business' ? 'pc-settings' : 'pc-settings-' + k.slice(2)]);
parts.settings = { seed: 'base', async run(c) {
  const { p, page, s, go, shown, ev } = c;
  const G = 'Настройки'; const code = F + 'settings/SettingsPage.tsx';
  const tab = async (k, ms = 1700) => { await go('#/settings?tab=' + k, ms); await nav(c); };
  await ev(async () => { const { db } = await import('/src/db/db.ts'); await db.incomeCategories.toCollection().modify((x) => { if (x.code === 'c_oscar') { x.nameRu = 'Вклад владельца'; x.nameEn = 'Owner’s money'; } }); });
  await s('pc-settings', 'Настройки: мастерская', G, { code, fit: true, links: [...SIDE, ...N] }, () => tab('business'));
  await s('pc-settings-unsaved', 'Не сохранено', G, { code, links: N }, async () => { await tab('business'); await page.locator('main input[type="text"], main input:not([type]), .desk-main input[type="text"]').first().fill('MY GARAGE AUTO REPAIR LLC'); await p.wait(800); });
  await ev(() => 0); await page.getByRole('button', { name: /Отменить|Сбросить/ }).first().click().catch(() => 0); await p.wait(400);
  const LT = F + 'settings/LabourTab.tsx', ST = F + 'settings/ServicesTab.tsx';
  for (const [k, title, src] of [['rules', 'Правила: VAT, предоплата', code], ['texts', 'Тексты документов', code], ['staff', 'Сотрудники', code], ['prices', 'Шаблоны работ', code], ['labour', 'Оплата труда', LT], ['lists', 'Списки: жалобы', F + 'settings/ListsTab.tsx'], ['services', 'Справочник услуг', ST], ['categories', 'Категории денег', code]])
    await s('pc-settings-' + k, title, G, { code: src, fit: true, max: 1800, links: [...SIDE, ...N, ...(k === 'staff' ? [['[data-staff-add]', 'pc-money-staff-new'], ['.list-row', 'pc-money-staff']] : k === 'prices' ? [['main .list-row', 'pc-settings-template']] : k === 'labour' ? [['.list-row:has([data-follow-row])', 'pc-settings-follow'], ['.list-row:has(.lr-cols)', 'pc-settings-labour-work']] : k === 'services' ? [['main .list-row', 'pc-settings-service']] : k === 'categories' ? [['main .list-row', 'pc-settings-category']] : [])] }, () => tab(k, 2100));
  const H = 'Настройки: окна';
  await s('pc-settings-template', 'Шаблон работы', H, { code, sheet: true, links: X('pc-settings-prices') }, async () => { await tab('prices'); await page.locator('main .list-row, .desk-main .list-row').locator('visible=true').first().click(); await shown(); });
  await s('pc-settings-follow', 'Услуга к детали', H, { code: F + 'settings/FollowUps.tsx', links: X('pc-settings-labour') }, async () => { await tab('labour', 2100); await page.locator('.list-row:has([data-follow-row="align"])').click(); await shown(); });
  await s('pc-settings-labour-work', 'Цена одной работы', H, { code: LT, sheet: true, links: X('pc-settings-labour') }, async () => { await tab('labour', 2100); await page.locator('.list-row:has(.lr-cols)').nth(2).click(); await shown(); });
  await s('pc-settings-service', 'Услуга', H, { code: ST, sheet: true, links: X('pc-settings-services') }, async () => { await tab('services', 2100); await row(c, 'BRAKE PAD').click(); await shown(); });
  await s('pc-settings-service-pick', 'Описание: какая услуга', H, { code: ST, sheet: true, links: X('pc-settings-services') }, async () => { await tab('services', 2100); await page.locator('main .list-row').first().click(); await shown(); });
  await s('pc-settings-category', 'Категория расхода', H, { code, sheet: true, links: X('pc-settings-categories') }, async () => { await tab('categories'); await page.locator('.list-row').filter({ hasText: 'Запчасти' }).first().click(); await shown(); });
} };

parts.data = { seed: 'base', browser: (b) => ({ newContext: async (o) => { const x = await b.newContext(o); const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, content-type, x-device', 'access-control-allow-methods': '*' }; await x.route('**/garage.example.ts.net/**', (r) => (r.request().url().includes('/api/ai/status') ? r.fulfill({ status: r.request().method() === 'OPTIONS' ? 204 : 200, contentType: 'application/json', headers: H, body: r.request().method() === 'OPTIONS' ? '' : '{"ok":true,"on":true}' }) : undefined)); await x.route(/ntfy\.sh/, (r) => r.abort()); return x; } }), async run(c) {
  const { p, page, s, go, shown, sh, ev, tag } = c;
  let G = 'Настройки: данные'; const code = [F + 'settings/ServerCard.tsx', F + 'settings/SettingsPage.tsx'];
  const tab = async (ms = 1800) => { await go('#/settings?tab=data', ms); await nav(c); };
  await s('pc-settings-data-off', 'Данные: сервер не подключён', G, { code, fit: true, max: 1700, links: [...SIDE, ...N] }, tab);
  await s('pc-settings-pair', 'Подключить к серверу', G, { code: code[0], links: X('pc-settings-data-off') }, async () => { await page.locator('.ios-row, .list-row').filter({ hasText: 'Сервер' }).locator('visible=true').first().click(); await shown(); await sh('input').nth(0).fill('https://garage.example.ts.net'); await sh('input').nth(1).fill('482913'); await p.wait(400); });
  await c.shut();
  await ev(async () => {
    const m = await import('/src/services/sync/config.ts'); const at = new Date(Date.now() - 40_000).toISOString();
    const st = { cursor: 18240, pushedT: Date.now() + 9e8, initialDone: true, mediaScanned: true, lastAt: at, live: true, busy: false, pending: 0, uploaded: 3418, freedBytes: 1_940_000_000, main: { id: 'dev-1', name: 'iPhone' }, lastError: undefined };
    window.__hold = () => m.setSyncState(st, false);
    m.setSyncConfig({ url: 'https://garage.example.ts.net', token: 'made-up', deviceId: 'dev-2', deviceName: 'ПК мастерской', pairedAt: at }); window.__hold(); window.__t = setInterval(window.__hold, 60);
  });
  await s('pc-settings-data', 'Данные и сервер', G, { code, fit: true, max: 2000, links: [...SIDE, ...N, ['[data-mg="off"]', 'pc-settings-disconnect'], ['.reset-list .list-row', 'pc-settings-reset']] }, async () => { await tab(2000); await tag({ 'Отключить от сервера': 'off' }); await ev(() => window.__hold()); });
  await s('pc-settings-disconnect', 'Отключить от сервера', G, { code: code[0], links: X('pc-settings-data') }, async () => { await page.getByText('Отключить от сервера', { exact: true }).locator('visible=true').first().click(); await shown(); });
  await s('pc-settings-reset', 'Сброс раскрыт', G, { code, fit: true, max: 2000, links: [...SIDE, ...N] }, async () => { await tab(2000); await page.locator('.reset-list .list-row').first().click(); await p.wait(700); await ev(() => scrollTo(0, 0)); await ev(() => window.__hold()); });
  await ev(() => clearInterval(window.__t));
} };
parts.more = { seed: 'base', async run(c) {
  const { p, page, s, go, ev, shown } = c; const G = 'Ещё и заметки';
  const R = { '/todo/all': 'pc-todo', '/whatsapp': 'pc-wa', '/customers': 'pc-customers', '/service': 'pc-service', '/warranties': 'pc-warranties', '/docs': 'pc-docs', '/diagnostics': 'pc-diagnostics', '/parts': 'pc-parts', '/money': 'pc-money', '/notify': 'pc-notify', '/settings': 'pc-settings', '/parts?tab=suppliers': 'pc-suppliers' };
  await s('pc-more', 'Настройки · это устройство', G, { code: F + 'settings/DeviceRows.tsx', fit: true, max: 1600, links: [...SIDE, ['[data-mg="transfer"]', 'pc-transfer'], ...Object.entries(R).map(([r, n]) => [`main .list-row[data-route="${r}"]`, n])] }, async () => { await go('#/settings?tab=device', 1600); await page.locator('.tip-close').first().click().catch(() => 0); await p.wait(600); await c.tag({ 'На другое устройство': 'transfer' }); });
  await s('pc-transfer', 'На другое устройство', G, { code: F + 'more/Transfer.tsx', sheet: true, links: X('pc-more') }, async () => { await go('#/settings?tab=device', 1400); await row(c, 'На другое устройство').click(); await shown(1500); });
  await ev(async () => { const { addNote, GARAGE_NOTES } = await import('/src/services/notes.ts'); const { runAt } = await import('/src/domain/dates.ts'); const at = (hrs, fn) => runAt(new Date(Date.now() - hrs * 3600e3).toISOString(), fn);
    await at(27, () => addNote(GARAGE_NOTES, { text: 'Заказать перчатки и ветошь' })); await at(26, () => addNote(GARAGE_NOTES, { text: 'Компрессор: слить воду, поменять фильтр в субботу' })); await at(3, () => addNote(GARAGE_NOTES, { text: 'Star Alignment работает до 21:00' })); });
  await s('pc-notes', 'Заметки гаража', G, { code: F + 'more/GarageNotes.tsx', links: SIDE }, async () => { await go('#/settings', 400); await p.go('#/notes', 1700); });
} };
