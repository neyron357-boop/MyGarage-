const scene = require('./cap-wa-zam-scene.cjs');
module.exports = ({ X }) => {
  void X;
  const code = ['src/features/zam/ZamPage.tsx', 'src/features/zam/StoryCard.tsx', 'src/domain/zam.ts'];
  const R = 'Зам';
  return {
    async zam({ p, page, ev, s }) {
      await ev(scene, { debts: true });
      const deck = await ev(async () => { const n = (await import('/src/services/zam.ts')).zamNow(); return n.deck.map((x) => [x.key, x.lead, Math.round(x.score), x.late, x.tasks.length, x.orderId]); });
      console.log(JSON.stringify(deck));
      const to = async (k) => { await ev((key) => { const el = document.querySelector('[data-zam-pager]'); const kids = [...el.children]; const i = key === 'end' ? kids.length - 1 : kids.findIndex((x) => x.querySelector('[data-zam-story]')?.dataset.zamStory.startsWith(key) || x.querySelector('.zam-head')?.textContent.includes(key)); el.scrollTo({ left: i * el.clientWidth, behavior: 'instant' }); }, k); await p.wait(2200); };
      const L = [['[data-zam-acts] [data-zam-main]', 'phone-wa-chat']];
      await s('phone-zam', 'Зам: главное сейчас', R, { code, links: L }, async () => { await p.go('#/todo', 3500); });
      await s('phone-zam-reply', 'Клиент ждёт ответа', R, { code, keep: true, links: [...L, ['.zam-page:not([aria-hidden]) [data-zam-about]', 'phone-job']] }, async () => { await to('Camry'); });
      await s('phone-zam-reminder', 'Своё напоминание', R, { code, keep: true, links: [] }, async () => { await to('r:'); });
      await s('phone-zam-debts', 'Просроченные долги', R, { code, keep: true, links: [['[data-zam-acts] [data-zam-main]', 'phone-wa-confirm-many']] }, async () => { await to('debts'); });
      await s('phone-zam-end', 'Всё важное рассказано', R, { code, keep: true, links: [['[data-zam-after="rest"]', 'phone-todo'], ['[data-zam-after="add"]', 'phone-todo-new'], ['[data-zam-close]', 'phone-board']] }, async () => { await to('end'); });
    },
    async calm({ p, page, ev, s }) {
      await ev(async () => { for (const c of window.__wa.chats) { if (c.last) c.last = { ...c.last, me: true }; c.unread = 0; } });
      await ev(scene, { none: true });
      const left = await ev(async () => {
        const zam = await import('/src/services/zam.ts'); const { db } = await import('/src/db/db.ts');
        await db.reminders.bulkPut([{ id: 'r-comp', text: 'Проверить давление компрессора', at: new Date(Date.now() + 13 * 3600e3).toISOString(), repeat: 'week', createdAt: new Date(Date.now() - 864e5).toISOString() }]);
        const { snooze } = await import('/src/ui/todaySnooze.ts');
        for (let i = 0; i < 3; i++) { snooze(zam.zamNow().stories.flatMap((x) => [...x.tasks.map((t) => t.key), ...x.news.map((n) => 'news:' + n.key)]), 'tomorrow'); await zam.refreshZam(); }
        return zam.zamNow().stories.map((x) => x.key);
      });
      console.log(JSON.stringify(left));
      await s('phone-zam-calm', 'Зам: всё спокойно', R, { code, links: [['[data-zam-after="rest"]', 'phone-todo'], ['[data-zam-after="add"]', 'phone-todo-new'], ['[data-zam-close]', 'phone-board']] }, async () => { await p.go('#/todo', 3500); });
    },
  };
};
