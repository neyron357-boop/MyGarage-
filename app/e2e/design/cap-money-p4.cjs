/* The Money Tracker and the owner's app. */
const { start, tag, F } = require('./cap-money.cjs');
const T = F + 'tracker/';
module.exports = {
  async tracker(b) {
    const { p, h } = await start(b);
    const G = 'Money Tracker';
    const code = T + 'TrackerPage.tsx';
    // the owner's app: its link, as the garage's server keeps it (e2e/v1109.cjs)
    await p.page.evaluate(async () => {
      const { setOwnerTransport } = await import('/src/services/ownerApp.ts');
      const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
      const s = (window.__own = { link: null, page: 'https://garage.example/owner/', copies: [] });
      setOwnerTransport(async (what) => { if (what?.do === 'make') { s.link = { key: 'InventedOwnerKey00000001', at: at(0), off: false }; } return structuredClone(s); });
      window.__ownOpen = () => { s.copies = [{ id: 'c1', name: 'iPhone', app: true, push: true, at: at(900), seenAt: at(12) }, { id: 'c2', name: 'Windows', app: false, push: false, at: at(4000), seenAt: at(1700) }]; };
    });
    const again = async (q = '') => { await p.close(); await p.go('#/', 450); await p.go('#/money', 600); await p.go('#/money/tracker' + q, 1500); };
    const TAB = ['', 'phone-money-tracker', 'phone-money-tracker-owner', 'phone-money-tracker-days', 'phone-money-tracker-invoices', 'phone-money-tracker-expenses', 'phone-money-tracker-count'].map((n, i) => [`.scroll-tabs-chips [role="tab"]:nth-of-type(${i}), .fin .chip-row [role="tab"]:nth-of-type(${i})`, n]).slice(1);
    const K = [...TAB, ['[data-owner-app-open]', 'phone-owner-app'], ['[data-fin-export-open]', 'phone-money-tracker-export'], ['[data-fin-profit-row="invoices"]', 'phone-money-tracker-list'], ['[data-fin-profit-row="general"]', 'phone-money-tracker-expenses'], ['[data-fin-row]', 'phone-money-tracker-op'], ['[data-fin-profit-check="loose"]', 'phone-money-tracker-loose'], ['[data-fin-receive-open]', 'phone-money-tracker-receive'], ['[data-fin-owner-edit]', 'phone-money-tracker-owner-set'], ['[data-fin-count-row]', 'phone-money-tracker-explain']];
    await p.go('#/money', 600);
    await p.go('#/money/tracker', 1800);
    await h.take('phone-money-tracker', 'Money Tracker · Сводка', G, async () => {
      await p.sel('[data-fin-profit]').waitFor();
      await p.wait(700);
      return { fit: true, links: K, code: `${code}, ${T}ProfitCard.tsx, ${T}charts.tsx` };
    });
    await h.take('phone-money-tracker-loose', 'Чеки без заказа', G, async () => {
      await p.sel('[data-fin-profit-check="loose"]').click();
      await p.sheet().waitFor();
      await p.wait(900);
      return { h: 1000, links: [['.mantine-Modal-content .list-row', 'phone-money-op-expense']], code: T + 'Loose.tsx' };
    });
    await again('?p=day&d=2026-12-25');
    await h.take('phone-money-tracker-day', 'Money Tracker · один день', G, async () => ({ fit: true, links: K, code }));
    for (const [tab, title] of [['owner', 'Владелец'], ['days', 'По дням'], ['invoices', 'Инвойсы'], ['expenses', 'Расходы'], ['count', 'Сверка']]) {
      await again('?tab=' + tab);
      await h.take('phone-money-tracker-' + tab, `Money Tracker · ${title}`, G, async () => ({ fit: true, max: 2000, links: K, code: tab === 'invoices' ? `${code}, ${T}Invoices.tsx` : code }));
    }
    await p.page.close();
  },
  async trackerSheets(b) {
    const { p, h } = await start(b);
    const G = 'Money Tracker — листы';
    const S = T + 'sheets.tsx';
    const again = async (q = '') => { await p.close(); await p.go('#/', 450); await p.go('#/money', 600); await p.go('#/money/tracker' + q, 1500); };
    await p.page.evaluate(async () => {
      const { setOwnerTransport } = await import('/src/services/ownerApp.ts');
      const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
      const s = { link: null, page: 'https://garage.example/owner/', copies: [] };
      setOwnerTransport(async (what) => { if (what?.do === 'make') { s.link = { key: 'InventedOwnerKey00000001', at: at(0), off: false }; } return structuredClone(s); });
      window.__ownOpen = () => { s.copies = [{ id: 'c1', name: 'iPhone', app: true, push: true, at: at(900), seenAt: at(12) }, { id: 'c2', name: 'Windows', app: false, push: false, at: at(4000), seenAt: at(1700) }]; };
    });
    await again('?p=month&m=2026-12');
    await h.take('phone-money-tracker-list', 'Из цифры — её список', G, async () => {
      await p.sel('[data-fin-profit-row="invoices"]').click();
      await p.wait(1500);
      return { fit: true, max: 1700, links: [['[data-fin-job]', 'phone-job']], code: `${T}TrackerPage.tsx, ${T}Invoices.tsx` };
    });
    await again('?tab=expenses');
    await h.take('phone-money-tracker-op', 'Операция в отчёте', G, async () => {
      await p.sel('[data-fin-expense], [data-fin-row]').filter({ hasText: 'Съёмник' }).first().click();
      await p.page.locator('[data-fin-op]').waitFor();
      await p.wait(700);
      return { h: 900, links: [['[data-fin-type]', 'phone-money-tracker-type'], ['[data-fin-record]', 'phone-money-op-expense']], code: S };
    });
    await h.take('phone-money-tracker-type', 'Вид операции', G, async () => {
      await p.page.locator('[data-fin-type]').click();
      await p.page.locator('[data-fin-types]').waitFor();
      await p.wait(700);
      return { links: [['[data-fin-type-pick]', 'phone-money-tracker-op']], code: S };
    });
    await again('?tab=count');
    await h.take('phone-money-tracker-explain', 'Почему не сошлось', G, async () => {
      await p.sel('[data-fin-count-row]').filter({ hasText: '16/12' }).first().click();
      await p.page.locator('[data-fin-op]').waitFor();
      await p.wait(500);
      await p.page.locator('[data-fin-explain]').click();
      await p.page.locator('[data-fin-why]').waitFor();
      await p.wait(700);
      return { links: [['[data-fin-why-save]', 'phone-money-tracker-count']], code: S };
    });
    await again('');
    await h.take('phone-money-tracker-export', 'Отчёт: PDF, Excel, WhatsApp', G, async () => {
      await p.sel('[data-fin-export-open]').click();
      await p.page.locator('[data-fin-export]').waitFor();
      await p.page.waitForFunction(() => !document.querySelector('[data-fin-export] [data-loading], .mantine-Modal-content [data-loading]'), null, { timeout: 20000 }).catch(() => 0);
      await p.wait(800);
      return { h: 1050, links: [['[data-fin-wa]', 'phone-wa-confirm']], code: S };
    });
    await again('?tab=owner');
    await h.take('phone-money-tracker-receive', 'Получено от владельца', G, async () => {
      await p.sel('[data-fin-receive-open]').click();
      await p.page.locator('[data-fin-receive]').waitFor();
      await h.sum(3000);
      await p.wait(600);
      return { links: [['[data-fin-receive-save]', 'phone-money-tracker-owner']], code: S };
    });
    await again('?tab=owner');
    await h.take('phone-money-tracker-owner-set', 'Кто владелец', G, async () => {
      await p.sel('[data-fin-owner-edit]').click();
      await p.page.locator('[data-fin-owner-sheet]').waitFor();
      await p.wait(700);
      return { links: [['[data-fin-owner-save]', 'phone-money-tracker-owner']], code: S };
    });
    await again('');
    const O = F + 'OwnerApp.tsx';
    await h.take('phone-owner-app', 'Приложение владельца · ссылки ещё нет', G, async () => {
      await p.sel('[data-owner-app-open]').click();
      await p.page.locator('[data-owner-app="new"]').waitFor();
      await p.wait(700);
      return { links: [['[data-owner-app-make]', 'phone-owner-app-on']], code: O };
    });
    await h.take('phone-owner-app-on', 'Приложение владельца · работает', G, async () => {
      await p.page.evaluate(() => window.__ownOpen());
      await p.page.locator('[data-owner-app-make]').click();
      await p.page.locator('[data-owner-app="on"]').waitFor();
      await p.page.locator('[data-owner-app-copies="2"]').waitFor({ timeout: 16000 }).catch(() => 0);
      await p.wait(700);
      return { links: [['[data-owner-app-send]', 'phone-wa-confirm']], code: O };
    });
    await p.page.close();
  },
};
