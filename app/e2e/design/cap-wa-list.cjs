/* The chats: folders, search, a row's hands. */
module.exports = ({ X }) => ({
  async list({ p, page, ev, s, sh, hold, swipe, shut }) {
    const G = 'Чаты';
    const row = (name) => p.sel(`.list-row:has-text("${name}")`).first();
    const TABS = [['.wa-tabs [data-tab="customers"]', 'phone-wa'], ['.wa-tabs [data-tab="suppliers"]', 'phone-wa-suppliers'], ['.wa-tabs [data-tab="personal"]', 'phone-wa-personal'], ['.wa-tabs [data-tab="work"]', 'phone-wa-work']];
    const HEAD = [...TABS, ['[data-wa-new-btn]', 'phone-wa-new'], ['[data-zam-corner]', 'phone-zam'], ['[data-wa-archive="open"]', 'phone-wa-archive']];
    const tab = async (k) => { await p.sel(`.wa-tabs [data-tab="${k}"]`).first().click(); await p.wait(700); };
    const list = async () => {
      await p.go('#/', 400); await p.go('#/whatsapp', 1100);
      for (const q of ['[data-wa-archive="back"]', 'button[data-wa-pick]']) if (await p.sel(q).count()) { await p.sel(q).first().click(); await p.wait(500); }
      const f = p.sel('.search-field input').last(); if (await f.inputValue().catch(() => '')) { await f.fill(''); await p.wait(400); }
      if (!(await p.sel('.wa-tabs [data-tab="customers"][data-active="true"]').count())) await p.sel('.wa-tabs [data-tab="customers"]').first().click().catch(() => 0);
      await p.scrollBy('top'); await p.wait(500);
    };
    await s('phone-wa', 'Чаты: клиенты', G, { links: [...HEAD, ['.wa-in-folder .list-row', 'phone-wa-chat']] }, list);
    await s('phone-wa-suppliers', 'Чаты: поставщики', G, { links: [...HEAD, ['.wa-in-folder .list-row', 'phone-wa-supplier']] }, async () => { await tab('suppliers'); });
    await s('phone-wa-work', 'Чаты: работа', G, { links: [...HEAD, ['.wa-in-folder .list-row', 'phone-wa-group']] }, async () => { await tab('work'); });
    await s('phone-wa-personal', 'Чаты: личные', G, { links: HEAD }, async () => { await tab('personal'); });
    await s('phone-wa-search', 'Поиск по чатам', G, {}, async () => { await tab('customers'); await p.sel('.search-field input').last().fill('brake'); await p.wait(1300); });
    await ev(() => 0); await p.sel('.search-field input').last().fill('').catch(() => 0); await p.wait(400);
    await s('phone-wa-archive', 'Архив чатов', G, { links: [['[data-wa-archive="back"]', 'phone-wa']] }, async () => {
      await list();
      await p.sel('[data-wa-archive="open"] .list-row').first().click();
      await p.wait(900);
    });
    await s('phone-wa-new', 'Новый чат', G, { code: ['WhatsAppPage.tsx'], links: X('phone-wa') }, async () => { await list(); await p.sel('[data-wa-new-btn]').first().click(); await p.wait(900); });
    await s('phone-wa-row-menu', 'Удержание чата', G, { code: ['WhatsAppPage.tsx', 'FocusMenu.tsx'], links: [['[data-wa-menu-item="pick"]', 'phone-wa-pick'], ['[data-wa-menu-item="status"]', 'phone-wa-status']] }, async () => { await list(); await hold(row('Fatima Hassan')); await page.locator('[data-wa-focus]').waitFor(); await p.wait(400); });
    await s('phone-wa-status', 'Чей это чат', G, { links: X('phone-wa') }, async () => { await list(); await hold(row('+971 52 444')); await page.locator('[data-wa-menu-item="status"]').click(); await p.wait(900); });
    await s('phone-wa-pick', 'Выбрать несколько', G, { links: [['[data-wa-tag-picked]', 'phone-wa-status'], ['[data-wa-pick]', 'phone-wa']] }, async () => { await list(); await hold(row('Fatima Hassan')); await page.locator('[data-wa-menu-item="pick"]').click(); await p.wait(600); await row('Desert Logistics').click(); await p.wait(500); });
    await s('phone-wa-makes', 'Марки поставщика', G, { links: X('phone-wa-suppliers') }, async () => { await list(); await tab('suppliers'); await hold(row('Al Quoz').or(row('Blue Falcon')).first()); await page.locator('[data-wa-menu-item="pick"]').click(); await p.wait(600); await page.locator('[data-wa-make-picked]').click(); await p.wait(900); });
    await s('phone-wa-swipe-archive', 'Свайп влево — в архив', G, { links: [['.wa-in-folder .list-row', 'phone-wa-chat']] }, async () => { await list(); await swipe(row('Fatima Hassan'), 372, 250); });
    await s('phone-wa-swipe-unread', 'Свайп вправо — непрочитано', G, { links: [['.wa-in-folder .list-row', 'phone-wa-chat']] }, async () => { await list(); await swipe(row('Анна Смирнова'), 18, 140); });
    await s('phone-wa-undo', 'Убрано в архив', G, { toasts: true }, async () => {
      await page.addStyleTag({ content: '.mantine-Notifications-root{display:block!important}' });
      await list(); await swipe(row('Fatima Hassan'), 372, 250); await p.sel('.swipe-action[aria-hidden="false"] .swipe-btn').first().click(); await p.wait(900);
    });
  },
});
