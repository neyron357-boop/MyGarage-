/* «Клиенты, склад, настройки» — the phone's «Ещё» and everything behind it.  node cap-more.cjs <part>…  (parts — at the end); ONLY=name,name — those pictures only */
const fs = require('fs');
const path = require('path');
const { open, launch } = require('./lib.cjs');
const rich = require('./cap-more-seed.cjs');
const TMP = path.join(__dirname, 'tmp-more');
fs.mkdirSync(TMP, { recursive: true });
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const F = 'src/features/';

function hands(p) {
  const { page } = p;
  const blur = async () => { await page.evaluate(() => document.activeElement?.blur?.()); await page.mouse.move(1, 1); await p.wait(250); };
  /** How tall the frame must be for the open sheet to stand whole in it (0 — it already does). */
  const tall = () => page.evaluate(() => {
    const m = [...document.querySelectorAll('.mantine-Modal-content')].pop();
    if (!m) return 0;
    let need = 0;
    for (const e of [m, ...m.querySelectorAll('*')]) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight - e.clientHeight > 2 && e.clientHeight > 200) need = Math.max(need, e.scrollHeight - e.clientHeight); }
    return need ? Math.min(2200, Math.ceil((m.getBoundingClientRect().height + need) / 0.9) + 20) : 0;
  });
  const holds = () => page.evaluate(() => {
    const root = [...document.querySelectorAll('.screen[data-role="top"], .mantine-Modal-content')];
    for (const r of root) {
      const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
      const list = [];
      while (w.nextNode()) if (/\S\u00a0\S/.test(w.currentNode.data)) list.push(w.currentNode);
      for (const t of list) {
        const ws = getComputedStyle(t.parentElement);
        if (/nowrap|pre/.test(ws.whiteSpace) || /flex|grid/.test(ws.display)) continue;
        const f = document.createDocumentFragment();
        for (const x of t.data.split(/( +)/)) { if (!x) continue; if (/\u00a0/.test(x)) { const s = document.createElement('span'); s.style.whiteSpace = 'nowrap'; s.textContent = x.replace(/\u00a0/g, ' '); f.append(s); } else f.append(x); }
        t.replaceWith(f);
      }
    }
  });
  /** fn makes the state; `sheet: true` — the frame grows for the sheet; ONLY skips the picture, never the state. */
  const take = async (name, title, group, fn) => {
    try {
      const o = (await fn()) || {};
      if (ONLY.length && !ONLY.includes(name)) return;
      await blur();
      await holds();
      if (o.sheet) { const h = await tall(); if (h > 844) o.h = h; delete o.sheet; }
      await p.snap(name, { title, group, ...o });
    } catch (e) {
      console.log(`FAIL ${name}: ${String(e.message).split('\n').slice(0, 3).join(' | ')}`);
      await page.screenshot({ path: `${TMP}/fail-${name}.png` }).catch(() => 0);
      await p.close().catch(() => 0);
    }
  };
  const btn = (w, root = p.sheet()) => root.locator('button, a, [role="button"]').filter({ hasText: w }).first();
  /** A tap on what stands in the screen (by its words). */
  const tapText = async (w, ms = 700) => { await p.sel('button, a, .list-row, .ios-row').filter({ hasText: w }).first().click(); await p.wait(ms); };
  const shown = async (ms = 700) => { await p.sheet().waitFor(); await p.wait(ms); };
  return { blur, take, btn, tapText, shown, tall };
}
const start = async (b, { scans } = {}) => { const p = await open(b, 'phone'); await rich(p); if (scans) await rich.scans(p); return { p, h: hands(p), ids: p.ids }; };
/** Marks what is tapped by its words (a link needs a selector). */
const tag = (p, m) => p.page.evaluate((m) => { for (const [w, k] of Object.entries(m)) for (const e of document.querySelectorAll('.mantine-Modal-content button, .mantine-Modal-content a, .screen[data-role="top"] button, .screen[data-role="top"] a, .screen[data-role="top"] .list-row, .screen[data-role="top"] .ios-row')) if ((e.innerText || '').trim().startsWith(w)) { e.setAttribute('data-mg', k); const pa = e.parentElement; if (e.tagName === 'BUTTON' && getComputedStyle(e).display === 'inline-block' && getComputedStyle(pa).display === 'block') pa.style.display = 'flex'; } }, m);
const go = async (p, hash, ms = 1400) => { await p.close().catch(() => 0); await p.go('#/', 500); await p.go(hash, ms); };

const parts = {
  /** The menu of «≡» (v1.156), and what of it is in «Настройки»: the look, moving to another phone, the Camera Button. */
  async more(b) {
    const { p, h } = await start(b);
    const G = 'Ещё';
    const code = F + 'more/MoreButton.tsx';
    const links = [['.garage-card', 'phone-settings'], ['[data-route="/customers"]', 'phone-customers'], ['[data-route="/service"]', 'phone-service'], ['[data-route="/warranties"]', 'phone-warranties'], ['[data-route="/docs"]', 'phone-docs'], ['[data-route="/diagnostics"]', 'phone-diagnostics'], ['[data-route="/parts"]', 'phone-parts'], ['[data-route="/parts?tab=suppliers"]', 'phone-suppliers'], ['[data-route="/notify"]', 'phone-notify'], ['[data-route="/todo/all"]', 'phone-todo'], ['[data-route="/settings"]', 'phone-settings'], ['[data-route="/settings?tab=data"]', 'phone-settings-data'], ['[data-more-board]', 'phone-board-view'], ['[data-more-look]', 'phone-more-look'], ['[data-more-cam]', 'phone-more-cam'], ['[data-mg="transfer"]', 'phone-more-transfer'], ['[data-wa-setup-btn]', 'phone-wa-setup']];
    await go(p, '#/settings', 1500);
    await tag(p, { 'На другое устройство': 'transfer' });
    await h.take('phone-more-setup', 'Первый запуск: подготовка', G, async () => { await p.sel('button').filter({ hasText: 'Подготовка мастерской' }).first().click(); await p.wait(700); return { fit: true, links, code: F + 'board/BoardNotices.tsx' }; });
    await p.sel('.tip-close').click();
    await p.wait(700);
    await go(p, '#/settings');
    await tag(p, { 'На другое устройство': 'transfer' });
    await go(p, '#/');
    await h.take('phone-more', 'Меню «≡»', G, async () => { await p.sel('[data-more]').click(); await p.wait(700); return { links, code }; });
    await p.page.keyboard.press('Escape');
    await go(p, '#/settings');
    await tag(p, { 'На другое устройство': 'transfer' });
    await h.take('phone-more-look', 'Вид: язык, тема, звуки', G, async () => { await p.sel('[data-more-look]').click(); await p.wait(700); await p.scrollBy('end'); await p.wait(500); return { fit: true, links, code: 'src/ui/Appearance.tsx' }; });
    await p.sel('[data-more-look]').click().catch(() => 0);
    await h.take('phone-more-transfer', 'Перенести на другой телефон', G, async () => { await p.sel('[data-mg="transfer"]').first().click(); await h.shown(1200); return { code: F + 'more/Transfer.tsx' }; });
    await p.close();
  },
  /** An iPhone's own: the Camera Button. */
  async cam(b) {
    const own = { newContext: (o) => b.newContext({ ...o, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' }) };
    const p = await open(own, 'phone');
    await rich(p);
    const h = hands(p);
    await go(p, '#/settings', 1500);
    await h.take('phone-more-cam', 'Кнопка камеры iPhone', 'Ещё', async () => { await p.sel('[data-more-cam]').click(); await h.shown(900); return { sheet: true, code: F + 'more/CamButtonSheet.tsx' }; });
    await p.close();
  },
  async customers(b) {
    const { p, h, ids } = await start(b);
    const G = 'Клиенты';
    const code = F + 'customers/CustomersPage.tsx';
    await go(p, '#/customers', 1500);
    const L = [['[aria-label="Клиент"]', 'phone-customer-new'], ['.list-row', 'phone-customer'], ['.search-field', 'phone-customers-find']];
    await h.take('phone-customers', 'Клиенты', G, async () => ({ fit: true, links: L, code }));
    await h.take('phone-customers-find', 'Поиск клиента', G, async () => { await p.sel('input').first().fill('palm'); await p.wait(700); return { links: L.slice(0, 2), code }; });
    await p.sel('button').filter({ hasText: 'Отмена' }).first().click();
    await p.wait(600);
    await h.take('phone-customer-new', 'Новый клиент', G, async () => {
      await p.sel('[aria-label="Клиент"]').first().click();
      await h.shown();
      return { code: F + 'customers/forms.tsx' };
    });
    await h.take('phone-customer-twin', 'Такой телефон уже есть', G, async () => {
      const f = p.sheet().locator('input');
      const n = await f.count();
      for (let i = 0; i < n; i++) { const t = await f.nth(i).getAttribute('type'); const m = await f.nth(i).getAttribute('inputmode'); if (t === 'tel' || m === 'tel') { await f.nth(i).fill('0526104477'); break; } }
      await p.wait(900);
      return { code: F + 'customers/forms.tsx', links: [['.suggest, [data-its-them]', 'phone-customer-company']] };
    });
    await p.close();
    // a person
    const C = [['[data-edit]', 'phone-customer-edit'], ['[data-route^="/vehicles/"]', 'phone-vehicle'], ['[data-route^="/orders/"]', 'phone-job'], ['.list-row:has([data-doc-row])', 'phone-doc'], ['[data-customer-wa-group]', 'phone-customer-group'], ['[data-mg="car"]', 'phone-vehicle-new'], ['[data-mg="paper"]', 'phone-doc-new'], ['[data-mg="report"]', 'phone-customer-report'], ['[data-mg="import"]', 'phone-history-import'], ['[data-mg="statement"]', 'phone-money-statement'], ['[data-mg="contractor"]', 'phone-contractor-import'], ['[data-service-row]', 'phone-service']];
    const marks = () => tag(p, { 'Новая машина': 'car', 'Документ': 'paper', 'Отчёт': 'report', 'Загрузить PDF': 'import', 'Выписка': 'statement', 'Инвойсы подрядчика': 'contractor' });
    await go(p, '#/customers/' + ids.ahmed);
    await marks();
    await h.take('phone-customer', 'Клиент', G, async () => ({ fit: true, links: C, code: F + 'customers/CustomerPage.tsx' }));
    await go(p, '#/customers/' + ids.palm);
    await marks();
    await h.take('phone-customer-company', 'Компания', G, async () => ({ fit: true, max: 3000, links: C, code: F + 'customers/CustomerPage.tsx' }));
    await h.take('phone-customer-edit', 'Изменить клиента', G, async () => {
      await p.sel('[data-edit]').click();
      await h.shown();
      const more = p.sheet().locator('button').filter({ hasText: /^Подробнее/ }).first();
      if (await more.count()) { await more.click(); await p.wait(700); }
      return { sheet: true, code: F + 'customers/forms.tsx' };
    });
    await p.close();
    await h.take('phone-customer-group', 'Группа компании в WhatsApp', G, async () => { await p.sel('[data-customer-wa-group]').click(); await h.shown(); return { sheet: true, code: F + 'whatsapp/ChatPicker.tsx' }; });
    await p.close();
  },
  /** What is done from a company's card: a report, the old invoices, a contractor's papers. */
  async history(b) {
    const own = {
      newContext: async (o) => {
        const c = await b.newContext(o);
        // the PDFs are not read: the made-up month is given as it would be read
        await c.route('**/src/services/historyImport.ts*', async (r) => {
          const res = await r.fetch();
          await r.fulfill({ response: res, body: (await res.text()).replace(/export async function readHistoryPdf\(/, 'export async function readHistoryPdf(f, n) { return window.__doc(n); }\nasync function __readHistoryPdf(') });
        });
        return c;
      },
    };
    const p = await open(own, 'phone');
    const ids = await rich(p);
    const h = hands(p);
    const G = 'Компания: отчёт и старые инвойсы';
    const code = F + 'customers/HistoryInvoices.tsx';
    const row = (w) => p.sel('.list-row').filter({ hasText: w }).first();
    await p.page.evaluate(() => {
      const L = (d, s) => ({ description: d, qty: 1, unitNetFils: s * 100, netFils: s * 100, vatFils: s * 5, grossFils: s * 105 });
      const now = new Date();
      const day = (m, d) => `${new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1)).toISOString().slice(0, 7)}-${String(d).padStart(2, '0')}`;
      window.__doc = (name) => {
        const m = /july|июль/i.test(name) ? 10 : 9;
        const inv = (n, d, pl, text, lines, page) => ({ template: 'B', numberKind: 'job', number: String(n), date: day(m, d), time: '4:50 PM', plateRaw: `M ${pl}`, plate: `M-${pl}`, vehicleText: text, lines, printed: { total: lines.reduce((s, l) => s + l.grossFils, 0) }, page });
        const list = m === 10
          ? [inv(61, 4, '30984', 'Nissan Sunny (Silver)', [L('ENGINE OIL + FILTER', 180), L('LABOUR CHARGE', 60)], 2), inv(64, 9, '30966', 'Nissan Altima (Black)', [L('FRONT BRAKE PADS', 210), L('DISC SKIMMING', 60)], 3), inv(70, 18, '30971', 'Toyota Corolla (White)', [L('BATTERY 55AH', 320)], 4), inv(73, 24, '31090', 'Toyota Yaris (Blue)', [L('A/C GAS', 150)], 5)]
          : [inv(81, 3, '31002', 'Kia K5 (Red)', [L('ENGINE OIL + FILTER', 200)], 2), inv(86, 12, '30984', 'Nissan Sunny (Silver)', [L('REAR SHOCK ABSORBER', 360), L('LABOUR CHARGE', 120)], 3), inv(90, 21, '30966', 'Nissan Altima (Black)', [L('TYRE 215/55 R17', 640)], 4)];
        return { file: name, sha256: name.padEnd(64, '0'), read: { pages: list.length + 1, kinds: { invoice: list.length }, invoices: list, problems: [] } };
      };
    });
    await go(p, '#/customers/' + ids.palm);
    await h.take('phone-customer-report', 'Отчёт компании', G, async () => { await row('Отчёт').click(); await h.shown(1800); return { sheet: true, code }; });
    await p.close();
    await h.take('phone-history-import', 'Старые инвойсы', G, async () => {
      await row(/Импорт|Загрузить/).click();
      await h.shown();
      await p.page.setInputFiles('.mantine-Modal-content input[type=file][multiple]', ['july-invoices.pdf', 'august-invoices.pdf'].map((name) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })));
      await p.sheet().locator('table').waitFor();
      await p.wait(700);
      return { sheet: true, code };
    });
    await p.close();
    // a tyre shop's invoices on the company's cars
    const today = await p.page.evaluate(() => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10));
    const back = (n) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);
    await p.page.evaluate(async (reads) => {
      const ai = await import('/src/services/ai.ts');
      let k = 0;
      ai.setAiTransport(async (path) => (path === 'status' ? { ok: true, on: true } : path === 'receipt' ? reads[k++ % reads.length] : { ok: false }));
      await ai.aiStatus?.();
    }, [
      ['7101', 12, 'VEH: DUBAI M 30966 KM: 41200', [['TYRE 215/55 R17', 2, 320], ['FIXING BALANCING FOC', 2, 0]]],
      ['7114', 9, 'VEH: DUBAI M 30971', [['WHEEL ALIGNMENT', 1, 57.14]]],
      ['7120', 6, 'VEH: DUBAI M 31002', [['TYRE 235/45 R18', 4, 410]]],
      ['7133', 4, 'VEH: DUBAI A 12345', [['WHEEL ALIGNMENT', 1, 57.14]]],
      ['7140', 2, 'VEH:', [['TUBELESS REPAIR', 1, 25]]],
    ].map(([invoiceNo, ago, carText, rows]) => { const sub = rows.reduce((s, [, q, u]) => s + q * u, 0); return { isReceipt: true, vendor: 'CITY TYRES TRADING', vendorTrn: '100000000000099', dateSure: true, confidence: 0.92, invoiceNo, date: back(ago), carText, items: rows.map(([name, qty, unitPrice]) => ({ name, qty, unitPrice, total: qty * unitPrice })), subtotal: sub, total: Math.round(sub * 105) / 100 }; }));
    const jpg = await p.page.screenshot({ type: 'jpeg', clip: { x: 0, y: 0, width: 300, height: 420 } });
    await h.take('phone-contractor-import', 'Инвойсы подрядчика — выбрать', G, async () => { await row('Инвойсы подрядчика').click(); await h.shown(); return { code: F + 'customers/ContractorImport.tsx', links: [['[data-contractor-pick]', 'phone-contractor-plan']] }; });
    await h.take('phone-contractor-plan', 'Инвойсы подрядчика — что станет', G, async () => {
      if (!(await p.page.locator('[data-contractor-pick]').count())) { await row('Инвойсы подрядчика').click(); await h.shown(); }
      await p.page.setInputFiles('.mantine-Modal-content input[type=file]', [1, 2, 3, 4, 5].map((n) => ({ name: `city-tyres-${n}.jpg`, mimeType: 'image/jpeg', buffer: jpg })));
      await p.page.locator('[data-contractor-apply]').waitFor({ timeout: 40000 });
      await p.wait(700);
      return { sheet: true, code: F + 'customers/ContractorImport.tsx' };
    });
    await p.close();
  },
  async vehicle(b) {
    const { p, h, ids } = await start(b);
    const G = 'Машина';
    const code = F + 'customers/VehiclePage.tsx';
    await go(p, '#/vehicles/' + ids.camry, 1600);
    await tag(p, { 'Новый заказ': 'job', 'Ahmed': 'owner' });
    await h.take('phone-vehicle', 'Машина', G, async () => ({ fit: true, max: 3200, code, links: [['[data-edit]', 'phone-vehicle-edit'], ['[data-mg="job"]', 'phone-new-order'], ['[data-mg="owner"]', 'phone-customer'], ['[data-route^="/orders/"]', 'phone-job'], ['.list-row:has([data-doc-row])', 'phone-doc'], ['[data-service-row]', 'phone-service']] }));
    await h.take('phone-vehicle-edit', 'Изменить машину', G, async () => { await p.sel('[data-edit]').click(); await h.shown(); return { sheet: true, code: F + 'customers/forms.tsx' }; });
    await p.close();
    await go(p, '#/customers/' + ids.ahmed);
    await h.take('phone-vehicle-new', 'Новая машина клиента', G, async () => { await p.sel('button').filter({ hasText: 'Новая машина' }).first().click(); await h.shown(); return { sheet: true, code: F + 'customers/forms.tsx' }; });
    await p.close();
  },
  async service(b) {
    const { p, h, ids } = await start(b);
    const G = 'Сервис по графику';
    const code = F + 'service/ServicePlanPage.tsx';
    await go(p, '#/service', 1800);
    const L = [['[data-mode="due"]', 'phone-service'], ['[data-mode="all"]', 'phone-service-all'], ['[data-service-tell-all]', 'phone-service-send'], ['[data-service-tell]', 'phone-service-send'], ['.list-row', 'phone-vehicle']];
    await h.take('phone-service', 'Сервис по графику', G, async () => ({ fit: true, links: L, code }));
    await h.take('phone-service-all', 'Все машины', G, async () => { await p.sel('[data-mode="all"]').click(); await p.wait(700); return { fit: true, max: 3400, links: L, code }; });
    await p.sel('[data-mode="due"]').click();
    await go(p, '#/service?customer=' + ids.palm);
    await p.sel('[data-mode="due"]').click();
    await p.wait(500);
    await h.take('phone-service-customer', 'Одна компания', G, async () => ({ fit: true, links: L, code }));
    await h.take('phone-service-send', 'Сообщение о сервисе', G, async () => {
      await p.sel('[data-service-tell], [data-service-tell-all]').first().click();
      await p.page.locator('.mantine-Modal-content').last().waitFor();
      await p.wait(1000);
      return { sheet: true, code: 'src/ui/SendDialog.tsx, src/services/regularService.ts' };
    });
    await p.close();
  },
  async papers(b) {
    const { p, h, ids } = await start(b);
    const G = 'Гарантии и документы';
    const W = F + 'warranty/WarrantiesPage.tsx';
    await go(p, '#/warranties', 1800);
    await h.take('phone-warranties', 'Гарантии на аккумуляторы', G, async () => {
      await p.sel('[data-warranty-ended-toggle]').click().catch(() => 0);
      await p.wait(700);
      return { fit: true, links: [['[data-warranty-shelf]', 'phone-camera'], ['.list-row', 'phone-warranty']], code: W };
    });
    await h.take('phone-warranties-find', 'Найти карточку по номеру', G, async () => { await p.sel('input').first().fill('30984'); await p.wait(700); return { links: [['.list-row', 'phone-warranty']], code: W }; });
    await go(p, '#/docs');
    const D = F + 'docs/DocsPage.tsx';
    const L = [['.list-row:has([data-doc-row])', 'phone-doc']];
    await h.take('phone-docs', 'Документы клиентов', G, async () => ({ fit: true, links: L, code: D }));
    await h.take('phone-doc', 'Документ клиента', G, async () => {
      await p.sel('[data-doc-row]').filter({ hasText: /ORIENT|Страх/i }).first().click();
      await p.page.locator('[data-doc-sheet]').waitFor();
      await p.wait(900);
      return { sheet: true, code: F + 'docs/ClientDocs.tsx' };
    });
    await p.close();
    await go(p, '#/customers/' + ids.palm);
    await h.take('phone-doc-new', 'Новый документ', G, async () => {
      await p.sel('[data-doc-add], [data-docs-add]').first().click();
      await p.page.locator('[data-doc-sheet]').waitFor();
      await p.wait(700);
      return { sheet: true, code: F + 'docs/ClientDocs.tsx' };
    });
    await p.close();
  },
  /** The empty lists of a garage that only begins. */
  async empty(b) {
    const p = await open(b, 'phone');
    const h = hands(p);
    const G = 'Пустые экраны';
    await p.page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); for (const t of ['warranties', 'clientDocs', 'scanDiags', 'scanners', 'stock', 'stockMoves', 'priceBook', 'supplierReturns']) await db.table(t).clear(); });
    for (const [name, hash, title, code] of [['phone-docs-empty', '#/docs', 'Документов ещё нет', 'docs/DocsPage.tsx'], ['phone-diagnostics-empty', '#/diagnostics', 'Диагностик ещё нет', 'diagnostics/DiagnosticsPage.tsx'], ['phone-service-empty', '#/service', 'Сервис: никого не ждём', 'service/ServicePlanPage.tsx'], ['phone-shelf-empty', '#/parts', 'Склад пуст', 'parts/Shelf.tsx, src/features/parts/Stock.tsx'], ['phone-prices-empty', '#/parts?tab=prices', 'Цен ещё нет', 'parts/PriceBook.tsx']]) {
      await go(p, hash);
      await h.take(name, title, G, async () => ({ code: F + code, links: [['[data-shelf-start]', 'phone-count']] }));
    }
  },
  async diag(b) {
    const { p, h } = await start(b, { scans: true });
    const s = p.scan;
    const G = 'Диагностика';
    const code = F + 'diagnostics/DiagnosticPage.tsx';
    await go(p, '#/diagnostics', 1600);
    await h.take('phone-diagnostics', 'Диагностика', G, async () => ({ fit: true, links: [['[data-scan-row]', 'phone-diagnostic'], ['[data-scan-settings]', 'phone-diagnostics-settings']], code: F + 'diagnostics/DiagnosticsPage.tsx' }));
    await h.take('phone-diagnostics-settings', 'Настройки сканера', G, async () => { await p.sel('[data-scan-settings]').click(); await h.shown(); return { sheet: true, code: F + 'diagnostics/DiagnosticsPage.tsx' }; });
    await p.close();
    await go(p, '#/diagnostics/' + s.last, 2600);
    await p.sel('[data-scan-summary="ready"]').waitFor({ timeout: 12000 }).catch(() => console.log('no summary'));
    await p.wait(800);
    const L = [['[data-scan-main]', 'phone-job'], ['[data-scan-part-edit]', 'phone-diagnostic-tojob'], ['[data-scan-pick]', 'phone-diagnostic-pick'], ['[data-scan-fold="codes"] button', 'phone-diagnostic-codes'], ['.dpart-main', 'phone-diagnostic-part'], ['[data-scan-link]', 'phone-diagnostic-link']];
    await h.take('phone-diagnostic', 'Диагностика машины', G, async () => ({ fit: true, max: 2600, links: L, code }));
    const fold = async (...ks) => { for (const f of ks) { const x = p.sel(`[data-scan-fold="${f}"] button`).first(); if (await x.count()) { await x.click(); await p.wait(450); } } };
    await h.take('phone-diagnostic-checks', 'Проверки и причины', G, async () => { await fold('checks', 'causes'); return { fit: true, max: 3200, links: L, code: F + 'diagnostics/DiagSummary.tsx' }; });
    await fold('checks', 'causes');
    await h.take('phone-diagnostic-codes', 'Ошибки по блокам и сравнение', G, async () => { await fold('compare', 'codes'); return { fit: true, max: 4400, links: L, code }; });
    await go(p, '#/diagnostics/' + s.last, 2000);
    await h.take('phone-diagnostic-part', 'Деталь: почему и как проверить', G, async () => { await p.sel('.dpart-main').first().click(); await p.wait(700); await p.sel('[data-scan-parts]').evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.page.evaluate(() => { const e = document.querySelector('.screen[data-role="top"] .screen-scroll'); e.scrollTop -= 110; }); await p.wait(500); return { links: L, code: F + 'diagnostics/DiagSummary.tsx' }; });
    await h.take('phone-diagnostic-tojob', 'Деталь в заказ', G, async () => { await p.sel('[data-scan-part-edit]').first().click(); await h.shown(); return { sheet: true, code: F + 'diagnostics/DiagSummary.tsx' }; });
    await p.close();
    await h.take('phone-diagnostic-pick', 'Выбрать детали в заказ', G, async () => { await p.sel('.dpart-main').first().click(); await p.wait(400); await p.sel('[data-scan-pick]').first().click(); await p.wait(600); for (const k of [0, 1]) await p.sel('[data-scan-part]').nth(k).click().catch(() => 0); await p.wait(500); return { links: L, code: F + 'diagnostics/DiagSummary.tsx' }; });
    await p.close();
    await go(p, '#/diagnostics/' + s.stranger, 2400);
    await h.take('phone-diagnostic-stranger', 'Машины нет в базе', G, async () => ({ fit: true, max: 2200, code }));
    await go(p, '#/diagnostics/' + s.clean, 2000);
    await h.take('phone-diagnostic-clean', 'Ошибок нет', G, async () => ({ fit: true, max: 2200, code, links: [['[data-scan-link]', 'phone-diagnostic-link'], ['[data-scan-main]', 'phone-job']] }));
    await h.take('phone-diagnostic-link', 'Привязать к заказу', G, async () => { await p.sel('[data-scan-link]').first().click(); await h.shown(); return { sheet: true, code }; });
    await p.close();
  },
  async stock(b) {
    const { p, h, ids } = await start(b);
    const G = 'Склад';
    const S = F + 'parts/Stock.tsx', SH = F + 'parts/Shelf.tsx';
    const TABS = [['[role="tab"]:nth-of-type(1)', 'phone-parts'], ['[role="tab"]:nth-of-type(2)', 'phone-returns'], ['[role="tab"]:nth-of-type(3)', 'phone-suppliers'], ['[role="tab"]:nth-of-type(4)', 'phone-prices']];
    const L = [...TABS, ['[data-shelf-count]', 'phone-count'], ['[data-shelf-in]', 'phone-arrival'], ['[data-shelf-add]', 'phone-shelf-new'], ['[data-shelf] .list-row', 'phone-shelf'], ['[data-stock-add]', 'phone-stock-new'], ['[data-stock-take]', 'phone-job-stock'], ['.list-row:has([data-stock-pic]) > .body', 'phone-stock']];
    await go(p, '#/parts?tab=stock', 1800);
    await h.take('phone-parts', 'Склад', G, async () => ({ fit: true, max: 2600, links: L, code: F + 'parts/PartsPage.tsx, ' + SH + ', ' + S }));
    await h.take('phone-shelf', 'Масло на полке', G, async () => { await p.sel(`[data-shelf-row="${ids.oil}"]`).click(); await h.shown(900); return { sheet: true, code: SH }; });
    await p.close();
    await h.take('phone-shelf-new', 'Новое на полку', G, async () => { await p.sel('[data-shelf-add]').click(); await h.shown(); await p.sheet().locator('input').first().fill('CASTROL MAGNATEC 5W-40 4L'); await p.wait(600); return { sheet: true, code: SH }; });
    await p.close();
    await h.take('phone-stock', 'Своя деталь', G, async () => { await p.sel('[data-stock] .list-row').filter({ hasText: 'REAR SHOCK' }).first().click(); await h.shown(900); return { sheet: true, code: S }; });
    await p.close();
    await h.take('phone-stock-new', 'Новая деталь на склад', G, async () => { await p.sel('[data-stock-add]').click(); await h.shown(); await p.sheet().locator('input').first().fill('CAMRY FRONT BUMPER'); await p.wait(500); return { sheet: true, code: S }; });
    await p.close();
    await go(p, '#/parts?tab=returns');
    await h.take('phone-returns', 'Возвраты поставщикам', G, async () => ({ fit: true, links: TABS, code: F + 'parts/PartsPage.tsx' }));
    await go(p, '#/parts?tab=prices');
    const P = F + 'parts/PriceBook.tsx';
    await h.take('phone-prices', 'Цены от поставщиков', G, async () => ({ fit: true, links: [...TABS, ['.list-row', 'phone-price-part']], code: P }));
    await h.take('phone-price-part', 'Цены одной детали', G, async () => { await p.sel('.list-row').filter({ hasText: 'FRONT BRAKE PADS' }).first().click(); await h.shown(); return { sheet: true, code: P }; });
    await p.close();
  },
  async count(b) {
    const { p, h, ids } = await start(b);
    const G = 'Инвентаризация и приход';
    const code = F + 'parts/Inventory.tsx';
    await go(p, '#/parts/count', 1600);
    const L = [['[data-inv-shoot]', 'phone-camera'], ['[data-inv-add]', 'phone-count-add'], ['[data-inv-rows] .list-row', 'phone-count-row']];
    await h.take('phone-count', 'Инвентаризация: снять полку', G, async () => ({ fit: true, links: L, code }));
    const id = await p.page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); return Object.fromEntries((await db.stock.toArray()).map((s) => [s.name, s.id])); });
    const put = (key, s) => p.page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [key, s]);
    const seen = (name, role, count, x = {}) => ({ name, role, count, ...x });
    await put('mygarage.shelfCount', { place: 'Полка 2', shelves: 1, counted: { [ids.oil]: 40, [ids.oil20]: 8 }, rows: [
      { key: 'a', ai: 4, id: id['TOYOTA ATF WS 4L'], seen: seen('TOYOTA ATF WS 4L', 'gearOil', 4, { packL: 4, brand: 'TOYOTA' }) },
      { key: 'b', ai: 5, id: id['PRESTONE COOLANT GREEN 5L'] ?? id['COOLANT GREEN 5L'], seen: seen('COOLANT GREEN 5L', 'coolant', 5, { packL: 5, brand: 'PRESTONE', openL: 2.5 }) },
      { key: 'c', ai: 2, id: id['BOSCH BRAKE FLUID DOT4 1L'] ?? id['BRAKE FLUID DOT4 1L'], seen: seen('BRAKE FLUID DOT4 1L', 'brakeFluid', 2, { packL: 1, brand: 'BOSCH' }) },
      { key: 'd', ai: 2, seen: seen('CVT FLUID NS-3', 'gearOil', 2, { brand: 'NISSAN', unsure: true }) },
    ] });
    await go(p, '#/parts/count');
    await h.take('phone-count-rows', 'Полка посчитана по фото', G, async () => ({ fit: true, max: 2400, links: L, code }));
    await h.take('phone-count-row', 'Поправить строку', G, async () => { await p.sel('[data-inv-rows] .list-row').first().click(); await h.shown(); return { sheet: true, code }; });
    await p.close();
    await h.take('phone-count-add', 'Добавить строку', G, async () => { await p.sel('[data-inv-add]').click(); await h.shown(); return { sheet: true, code }; });
    await p.close();
    await put('mygarage.shelfIn', { place: '', shelves: 0, counted: {}, rows: [
      { key: 'a', ai: 6, id: ids.oil, seen: seen('HAVOLINE 5W-30 4L', 'engineOil', 6, { packL: 4, brand: 'HAVOLINE', grade: '5W-30' }) },
      { key: 'b', ai: 8, id: ids.oilFilter, seen: seen('OIL FILTER TOYOTA', 'oilFilter', 8, { brand: 'TOYOTA', partNumber: '90915-YZZD4' }) },
    ] });
    await go(p, '#/parts/count?in=1');
    await h.take('phone-arrival', 'Приход товара', G, async () => ({ fit: true, links: L, code }));
  },
  async suppliers(b) {
    const { p, h, ids } = await start(b);
    const G = 'Поставщики';
    const code = F + 'parts/Suppliers.tsx';
    await go(p, '#/parts?tab=suppliers', 1800);
    await tag(p, { 'Excel': 'excel', 'Новый поставщик': 'new' });
    const L = [['[data-mg="excel"]', 'phone-suppliers-excel'], ['[data-mg="new"]', 'phone-supplier-new'], ['.list-row > .body', 'phone-supplier'], ['.search-field', 'phone-suppliers-find']];
    await h.take('phone-suppliers', 'Поставщики', G, async () => ({ fit: true, max: 2600, links: L, code }));
    await h.take('phone-suppliers-filter', 'Кто возит Toyota', G, async () => { await p.sel('[data-filter="make"] .chip').filter({ hasText: 'Toyota' }).first().click(); await p.wait(600); return { links: L, code: F + 'parts/SupplierFilters.tsx' }; });
    await go(p, '#/parts?tab=suppliers');
    await h.take('phone-suppliers-find', 'Поиск поставщика', G, async () => { await p.sel('input[type="search"]').first().fill('brakes'); await p.wait(1300); return { fit: true, links: L.slice(0, 3), code }; });
    await go(p, '#/parts?tab=suppliers');
    await h.take('phone-supplier', 'Карточка поставщика', G, async () => { await p.sel('.list-row').filter({ hasText: 'Al Quoz Auto Parts' }).first().click(); await h.shown(1200); return { sheet: true, links: [['[data-supplier-papers]', 'phone-money-papers']], code }; });
    await p.close();
    await h.take('phone-supplier-new', 'Новый поставщик', G, async () => { await p.sel('button').filter({ hasText: 'Новый поставщик' }).first().click(); await h.shown(); return { sheet: true, code, links: [['[data-card-shot]', 'phone-camera']] }; });
    await h.take('phone-supplier-twin', 'Такой поставщик уже есть', G, async () => {
      if (!(await p.sheet().count())) { await p.sel('button').filter({ hasText: 'Новый поставщик' }).first().click(); await h.shown(); }
      await p.sheet().locator('[aria-label="Имя"], input:not([type="file"])').first().fill('Al Quoz Auto Parts');
      await p.wait(900);
      await p.page.locator('[data-twin]').waitFor({ timeout: 4000 });
      return { sheet: true, code, links: [['[data-twin], [data-open-twin]', 'phone-supplier']] };
    });
    await p.close();
    await h.take('phone-suppliers-excel', 'Книга поставщиков', G, async () => { await p.sel('button').filter({ hasText: 'Excel' }).first().click(); await h.shown(); return { code: F + 'parts/SupplierBookActions.tsx' }; });
    await p.close();
    void ids;
  },
  async settings(b) {
    const { p, h } = await start(b);
    const G = 'Настройки';
    const code = F + 'settings/SettingsPage.tsx';
    await go(p, '#/settings', 1500);
    const L = ['business', 'rules', 'texts', 'staff', 'prices', 'labour', 'lists', 'services', 'categories', 'data', 'diag'].map((k) => [`[data-route="/settings?tab=${k}"]`, 'phone-settings-' + k]);
    await h.take('phone-settings', 'Настройки', G, async () => ({ fit: true, links: L, code }));
    const tab = (k, ms = 1500) => go(p, '#/settings?tab=' + k, ms);
    for (const [k, title] of [['business', 'Мастерская: реквизиты'], ['rules', 'Правила: VAT, предоплата, гарантия'], ['texts', 'Тексты документов'], ['staff', 'Сотрудники']]) {
      await tab(k);
      await h.take('phone-settings-' + k, title, G, async () => ({ fit: true, max: 2800, code, links: [['[data-staff-add]', 'phone-money-staff-new'], ['.list-row', 'phone-money-staff']] }));
    }
    await tab('diag', 2600);
    await h.take('phone-settings-diag', 'Диагностика iPhone', G, async () => ({ fit: true, max: 2800, code: 'src/devtools/diag/DiagSection.tsx' }));
    await tab('business');
    await h.take('phone-settings-unsaved', 'Не сохранено', G, async () => { await p.sel('input[type="text"], input:not([type])').first().fill('MY GARAGE AUTO REPAIR LLC'); await p.wait(700); return { code }; });
  },
  async prices(b) {
    const { p, h } = await start(b);
    const G = 'Настройки · цены и списки';
    const code = F + 'settings/SettingsPage.tsx';
    const tab = (k, ms = 1600) => go(p, '#/settings?tab=' + k, ms);
    await tab('prices');
    await h.take('phone-settings-prices', 'Шаблоны работ', G, async () => ({ fit: true, max: 2400, code, links: [['.list-row', 'phone-settings-template']] }));
    await h.take('phone-settings-template', 'Шаблон', G, async () => { await p.sel('.list-row').first().click(); await h.shown(); return { sheet: true, code }; });
    await p.close();
    await tab('labour', 2200);
    const LT = F + 'settings/LabourTab.tsx';
    await h.take('phone-settings-labour', 'Оплата труда', G, async () => ({ fit: true, max: 2400, code: LT, links: [['.list-row:has([data-follow-row])', 'phone-settings-follow'], ['.list-row', 'phone-settings-labour-work']] }));
    await h.take('phone-settings-follow', 'Услуга к детали', G, async () => { await p.sel('.list-row:has([data-follow-row="align"])').click(); await h.shown(); return { code: F + 'settings/FollowUps.tsx' }; });
    await p.close();
    await h.take('phone-settings-labour-work', 'Цена одной работы', G, async () => { await p.sel('.list-row:has(.lr-cols)').nth(2).click(); await h.shown(); return { sheet: true, code: LT }; });
    await p.close();
    await tab('lists');
    await h.take('phone-settings-lists', 'Списки: жалобы', G, async () => ({ fit: true, max: 2400, code: F + 'settings/ListsTab.tsx' }));
    await tab('services', 2200);
    const ST = F + 'settings/ServicesTab.tsx';
    await h.take('phone-settings-services', 'Справочник услуг', G, async () => ({ fit: true, max: 2400, code: ST, links: [['[aria-label="Изменить"]', 'phone-settings-service-group'], ['.list-row', 'phone-settings-service']] }));
    await h.take('phone-settings-service', 'Услуга', G, async () => { await p.sel('.section:has([aria-label="Изменить"]) .list-row, .list-row').nth(3).click(); await h.shown(); return { sheet: true, code: ST }; });
    await p.close();
    await h.take('phone-settings-service-group', 'Группа услуг', G, async () => { await p.sel('[aria-label="Изменить"]').first().click(); await h.shown(); return { sheet: true, code: ST }; });
    await p.close();
    // the app's own fourth category carries a person's name — an invented word in the picture
    await p.page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); await db.incomeCategories.toCollection().modify((x) => { if (x.code === 'c_oscar') { x.nameRu = 'Вклад владельца'; x.nameEn = 'Owner’s money'; } }); });
    await tab('categories');
    await h.take('phone-settings-categories', 'Категории денег', G, async () => ({ fit: true, max: 2400, code, links: [['.list-row', 'phone-settings-category']] }));
    await h.take('phone-settings-category', 'Категория расхода', G, async () => { await p.sel('.list-row').filter({ hasText: 'Запчасти' }).first().click(); await h.shown(); return { sheet: true, code }; });
    await p.close();
  },
  async data(b) {
    const own = { newContext: async (o) => { const c = await b.newContext(o); await c.route('**/garage.example.ts.net/**', (r) => { const ai = r.request().url().includes('/api/ai/status'); if (!ai) return undefined; return r.fulfill({ status: r.request().method() === 'OPTIONS' ? 204 : 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, content-type, x-device', 'access-control-allow-methods': '*' }, body: r.request().method() === 'OPTIONS' ? '' : ai ? '{"ok":true,"on":true}' : '{}' }); }); await c.route(/ntfy\.sh/, (r) => r.abort()); return c; } };
    const p = await open(own, 'phone');
    await rich(p);
    const h = hands(p);
    const G = 'Настройки · данные и сервер';
    const code = F + 'settings/ServerCard.tsx, ' + F + 'settings/SettingsPage.tsx';
    const tab = (ms = 1600) => go(p, '#/settings?tab=data', ms);
    await tab();
    await h.take('phone-settings-data-off', 'Данные: сервер не подключён', G, async () => ({ fit: true, max: 2400, code, links: [['.ios-row', 'phone-settings-pair']] }));
    await h.take('phone-settings-pair', 'Подключить к серверу', G, async () => { await p.sel('.ios-row').filter({ hasText: 'Сервер' }).first().click(); await h.shown(); const i = p.sheet().locator('input'); await i.nth(0).fill('https://garage.example.ts.net'); await i.nth(1).fill('482913'); await p.wait(400); return { code: F + 'settings/ServerCard.tsx' }; });
    await p.close();
    // paired: the state as the engine keeps it, no server behind
    await p.page.evaluate(async () => {
      const c = await import('/src/services/sync/config.ts');
      const at = new Date(Date.now() - 40_000).toISOString();
      const st = { cursor: 18240, pushedT: Date.now() + 9e8, initialDone: true, mediaScanned: true, lastAt: at, live: true, busy: false, pending: 0, uploaded: 3418, freedBytes: 1_940_000_000, main: { id: 'dev-1', name: 'iPhone' }, lastError: undefined };
      window.__hold = () => c.setSyncState(st, false);
      c.setSyncConfig({ url: 'https://garage.example.ts.net', token: 'made-up', deviceId: 'dev-1', deviceName: 'iPhone', pairedAt: at });
      window.__hold();
      window.__t = setInterval(window.__hold, 60);
    });
    await tab();
    await tag(p, { 'Отключить': 'off', 'Главное': 'main' });
    await h.take('phone-settings-data', 'Данные и сервер', G, async () => { await p.page.evaluate(() => window.__hold()); return { fit: true, max: 2600, code, links: [['[data-mg="off"]', 'phone-settings-disconnect'], ['[data-mg="main"]', 'phone-settings-main']] }; });
    await h.take('phone-settings-main', 'Главное устройство', G, async () => { await p.sel('.ios-row').filter({ hasText: 'Главное' }).first().click(); await h.shown(); return { code: F + 'settings/ServerCard.tsx' }; });
    await p.close();
    await h.take('phone-settings-disconnect', 'Отключить от сервера', G, async () => { await p.sel('.ios-row').filter({ hasText: 'Отключить' }).first().click(); await h.shown(); return { code: F + 'settings/ServerCard.tsx' }; });
    await p.close();
    await h.take('phone-settings-wipe', 'Удалить все данные', G, async () => { await p.sel('.list-row').filter({ hasText: 'Сброс' }).first().click(); await p.wait(500); await p.sel('.list-row').filter({ hasText: /Удалить|Стереть/ }).last().click(); await h.shown(); return { code }; });
    await p.close();
  },
  async notes(b) {
    const { p, h } = await start(b);
    await p.page.evaluate(async () => {
      const { addNote, GARAGE_NOTES } = await import('/src/services/notes.ts');
      const { runAt } = await import('/src/domain/dates.ts');
      const at = (hrs, fn) => runAt(new Date(Date.now() - hrs * 3600e3).toISOString(), fn);
      await at(27, () => addNote(GARAGE_NOTES, { text: 'Заказать перчатки и ветошь' }));
      await at(26, () => addNote(GARAGE_NOTES, { text: 'Компрессор: слить воду, поменять фильтр в субботу' }));
      await at(3, () => addNote(GARAGE_NOTES, { text: 'Star Alignment работает до 21:00' }));
    });
    await go(p, '#/notes', 1600);
    await h.take('phone-notes', 'Заметки гаража', 'Ещё', async () => ({ code: F + 'more/GarageNotes.tsx' }));
  },
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(parts);
  const b = await launch();
  for (const n of names) {
    const t = Date.now();
    try { await parts[n](b); } catch (e) { console.log(`PART ${n}: ${String(e.stack || e.message).split('\n').slice(0, 5).join(' | ')}`); }
    for (const c of b.contexts()) await c.close().catch(() => 0);
    console.log(`part ${n} ${((Date.now() - t) / 1000) | 0}s`);
  }
  await b.close();
})();
