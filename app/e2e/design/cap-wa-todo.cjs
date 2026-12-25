const scene = require('./cap-wa-zam-scene.cjs');
module.exports = ({ X }) => {
  const code = ['src/features/todo/TodoPage.tsx', 'src/features/todo/DayRow.tsx'];
  const R = 'Все дела';
  const top = '.screen[data-role="top"] ';
  return {
    async todo({ p, page, ev, s, sh, hold }) {
      await ev(scene, { debts: true });
      const L = [['.nav-back', 'phone-zam'], ['[data-todo-add]', 'phone-todo-new'], ['[data-day-more]', 'phone-todo-menu'], ['[data-todo-fold="done"]', 'phone-todo-done']];
      const list = async () => { await p.go('#/todo/all', 2600); await p.scrollBy('top'); };
      await s('phone-todo', 'Все дела', R, { code, fit: true, links: L }, list);
      await s('phone-todo-row-open', 'Строка раскрыта', R, { code, fit: true, links: L }, async () => { await p.sel('[data-day-row]').first().click(); await p.wait(1100); });
      await p.sel('[data-day-count]').first().click(); await p.wait(700);
      await s('phone-todo-row-menu', 'Удержание дела', R, { code }, async () => { await list(); await hold(p.sel('[data-day-row]').nth(2), 800, 0.6); await p.wait(700); });
      await s('phone-todo-menu', '«⋯» всех дел', R, { code, links: [['[data-todo-notify]', 'phone-notify'], ['[data-today-remind]', 'phone-reminder-new'], ['[data-todo-settings]', 'phone-wa-auto-read']] }, async () => { await list(); await p.sel('[data-day-more]').click(); await page.locator('[data-todo-notify]').waitFor(); await p.wait(600); });
      await s('phone-todo-new', 'Новое дело', R, { code: ['src/features/todo/TodoSheet.tsx'], links: X('phone-todo') }, async () => { await page.keyboard.press('Escape'); await p.wait(400); await list(); await p.sel('[data-todo-add]').click(); await page.locator('[data-todo-sheet]').waitFor(); await p.wait(600); await sh('[data-todo-text]').fill('Забрать фары у Al Quoz'); await sh('[data-todo-when]').nth(1).click().catch(() => 0); await p.wait(700); });
      await s('phone-todo-sheet', 'Дело из чата', R, { code: ['src/features/todo/TodoSheet.tsx'], links: [...X('phone-todo'), ['[data-todo-open-chat]', 'phone-wa-chat']] }, async () => { await ev(async () => { location.hash = '#/'; }); await p.wait(500); await list(); await hold(p.sel('[data-day-row]').filter({ hasText: /Анн|Sportage/ }).first(), 800, 0.6); await p.wait(500); const e = page.getByRole('menuitem', { name: 'Изменить' }).or(page.getByRole('button', { name: 'Изменить' })); await e.first().click(); await page.locator('[data-todo-sheet]').waitFor(); await p.wait(1000); });
      await s('phone-todo-snooze', 'Отложить дело', R, { code: ['src/features/zam/actions.tsx'], links: X('phone-todo') }, async () => { await list(); await hold(p.sel('[data-day-row]').nth(1), 800, 0.6); await p.wait(500); await page.getByRole('menuitem', { name: 'Потом' }).or(page.getByRole('button', { name: 'Потом' })).last().click(); await page.locator('[data-today-snooze-sheet]').waitFor(); await p.wait(900); });
      await s('phone-todo-done', 'Сделанное сегодня', R, { code, links: L }, async () => { await list(); await p.sel('[data-todo-fold="done"]').scrollIntoViewIfNeeded(); await p.sel('[data-todo-fold="done"]').click(); await p.wait(900); await p.scrollBy('end'); await p.wait(700); });
    },
    async todonone({ p, page, ev, s }) {
      await ev(async () => { for (const c of window.__wa.chats) { if (c.last) c.last = { ...c.last, me: true }; c.unread = 0; } const { db } = await import('/src/db/db.ts'); const now = new Date().toISOString(); const td = await import('/src/services/today.ts'); for (const c of await db.customers.toArray()) await td.markStatementSent(c.id).catch(() => 0); for (const o of await db.orders.toArray()) { await td.markFollowedUp(o.id).catch(() => 0); await td.markDeclinedOffered(o.id).catch(() => 0); }
        for (const o of await db.orders.toArray()) await db.orders.update(o.id, { archivedAt: now }).catch(() => 0); });
      await ev(scene, { none: true });
      await s('phone-todo-empty', 'Дел нет', R, { code, links: [['.nav-back', 'phone-zam'], ['[data-todo-add]', 'phone-todo-new']] }, async () => { await p.go('#/todo/all', 2600); });
    },
    async notify({ p, page, ev, s, sh }) {
      await ev(scene, {});
      const N = 'Уведомления'; const nc = ['src/features/notify/NotifyPage.tsx'];
      await s('phone-notify', 'Уведомления', N, { code: nc, fit: true, max: 3000, links: [['.nav-back', 'phone-more'], ['.list-row:has([data-rule="ready"]), .list-row:has([data-rule="reply"])', 'phone-notify-rule'], ['.list-row:has([data-reminder-new])', 'phone-reminder-new']] }, async () => { await p.go('#/notify', 2000); });
      const rules = await p.sel('[data-rule]').evaluateAll((x) => x.map((e) => [e.dataset.rule, e.closest('.list-row')?.innerText.replace(/\n/g, ' | ')])); console.log(JSON.stringify(rules));
      await s('phone-notify-rule', 'Когда напоминать', N, { code: nc, links: X('phone-notify') }, async () => { await p.sel('[data-rule]').first().click(); await page.locator('[data-rule-sheet]').waitFor(); await p.wait(900); });
      await s('phone-reminder-new', 'Новое напоминание', N, { code: ['src/features/notify/ReminderSheet.tsx'], links: X('phone-notify') }, async () => { await p.sel('[data-reminder-new]').scrollIntoViewIfNeeded(); await p.sel('[data-reminder-new]').click(); await page.locator('[data-reminder-sheet]').waitFor(); await p.wait(500); await sh('input').first().fill('Позвонить в банк'); await sh('[data-when]').nth(2).click(); await p.wait(700); });
      await s('phone-reminder', 'Напоминание', N, { code: ['src/features/notify/ReminderSheet.tsx'], links: X('phone-notify') }, async () => { await p.sel('.list-row').filter({ hasText: 'аренду' }).first().click(); await page.locator('[data-reminder-sheet]').waitFor(); await p.wait(900); });
    },
  };
};
