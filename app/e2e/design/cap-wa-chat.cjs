/* A conversation and a message in it. */
module.exports = ({ X }) => {
  const T = ['ChatThread.tsx', 'MessageParts.tsx', 'WhatsAppPage.tsx'];
  const HEAD = [['.nav-back', 'phone-wa'], ['[data-wa-plus]', 'phone-wa-plus'], ['[data-wa-mic]', 'phone-wa-recording'], ['[data-wa-mine-btn]', 'phone-wa-mine']];
  const CHAT = [...HEAD, ['[data-wa-head]', 'phone-wa-info'], ['[data-wa-head-job]', 'phone-job'], ['.wa-pic-open', 'phone-wa-photo'], ['.wa-doc-body', 'phone-pdf']];
  const SUP = [...HEAD.map(([q, n]) => [q, n === 'phone-wa' ? 'phone-wa-suppliers' : n === 'phone-wa-plus' ? 'phone-wa-plus-supplier' : n]), ['[data-wa-head]', 'phone-wa-info-supplier'], ['.wa-pic-open', 'phone-wa-photo'], ['.wa-doc-body', 'phone-pdf']];
  const GRP = [...HEAD.map(([q, n]) => [q, n === 'phone-wa' ? 'phone-wa-work' : n === 'phone-wa-plus' ? 'phone-wa-plus-supplier' : n]), ['[data-wa-head]', 'phone-wa-info-group'], ['.wa-pic-open', 'phone-wa-photo'], ['[data-wa-react-chip]', 'phone-wa-reactors']];
  const fresh = (ev, id) => ev(async (i) => { const m = await import('/src/services/whatsapp.ts'); await m.loadMessages(i); }, id);
  return {
    async chat({ p, page, ev, s, chat, rows, C, S, G }) {
      const R = 'Переписка';
      await s('phone-wa-chat', 'Переписка с клиентом', R, { code: T, links: CHAT }, () => chat(C));
      await s('phone-wa-chat-photos', 'Смета, фото, голосовое', R, { code: [...T, 'Album.tsx'], keep: true, links: CHAT }, async () => { await p.scrollBy(-880); await p.wait(1700); });
      await s('phone-wa-supplier', 'Переписка с поставщиком', R, { code: T, links: SUP }, () => chat(S));
      await s('phone-wa-group', 'Рабочая группа', R, { code: T, links: GRP }, () => chat(G));
      const w = await ev(() => { const { fatima, unknown, ivan } = window.__wa; return { fatima, unknown, ivan }; });
      await s('phone-wa-chat-new', 'Новый номер спрашивает', R, { code: T, links: [...HEAD, ['[data-wa-head]', 'phone-wa-info-new']] }, () => chat(w.unknown));
      await s('phone-wa-translate', 'Перевод и текст голосового', R, { code: ['ChatThread.tsx', 'waExtra.ts'], fix: [[/(class="wa-extra wa-voice-words" style="[^"]*?)white-space: pre-wrap; /, '$1']], links: CHAT.filter(([, n]) => n !== 'phone-job') }, async () => {
        await ev(() => { window.__wa.ai.translate = (b) => ({ ok: true, text: /الموقع/.test(b.text) ? 'Я на встрече, пришлите мне, пожалуйста, локацию' : 'Спасибо. Может ли мой брат забрать машину сегодня?', from: 'ar' }); window.__wa.ai.voice = () => ({ ok: true, text: 'Hello, my brother comes at six, please give him the key and the old parts, and tell me how to pay, card or transfer', clean: 'Hello, my brother comes at six. Please give him the key and the old parts. How can I pay — by card or transfer?', brief: 'Машину заберёт брат в 18:00\nОтдать ключ и старые детали\nСпрашивает: карта или перевод', from: 'en', translated: 'Здравствуйте, брат приедет в шесть. Отдайте ему, пожалуйста, ключ и старые детали. Как платить — картой или переводом?' }); });
        await chat(w.fatima);
        await ev(async (id) => { const x = await import('/src/features/whatsapp/waExtra.ts'); const l = window.__wa.messages[id]; await x.translateMessage(l[1].id, l[1].text, 'ru'); await x.translateMessage(l[4].id, l[4].text, 'ru'); await x.voiceMessageText(l[3].id, 'ru'); }, w.fatima);
        await p.wait(800); await p.scrollBy('end'); await p.wait(1600);
      });
      await s('phone-wa-not-sent', 'Не ушло и в очереди', R, { code: ['ChatThread.tsx', 'src/services/whatsapp.ts'], links: CHAT }, async () => {
        await chat(w.ivan);
        await ev(async (id) => { const m = await import('/src/services/whatsapp.ts'); const pic = await fetch('/cars/nissan-patrol.jpg').then((r) => r.blob());
          await m.sendWaText(id, 'Иван, машина будет готова завтра к 17:00').catch(() => 0);
          window.__wa.fail = 400; void Promise.resolve(m.sendWaText(id, 'Итого 2,940.00 AED с VAT, можно картой')).catch(() => 0); await new Promise((r) => setTimeout(r, 500));
          window.__wa.fail = 503; void Promise.resolve((m.sendWaText)(id, 'Старые детали положим в багажник', undefined, { queue: true })).catch(() => 0); void pic; }, w.ivan);
        await p.wait(900); await p.scrollBy('end'); await p.wait(700);
      });
      await ev(() => { window.__wa.fail = 0; });
      await s('phone-wa-chat-empty', 'Первое сообщение', R, { code: T, links: HEAD }, async () => { await p.go('#/whatsapp', 400); await p.go('#/whatsapp/chat/' + encodeURIComponent('971526667788@c.us'), 1600); });
      await s('phone-wa-photo', 'Фото из чата', R, { code: ['src/ui/PhotoViewer.tsx', 'ChatThread.tsx'], links: [['[data-photo-draw-open]', 'phone-wa-draw'], ['[data-photo-job]', 'phone-new-order']] }, async () => { await chat(C); await p.sel('.wa-pic-open').first().click(); await page.locator('.viewer').waitFor(); await p.wait(1600); });
      await s('phone-wa-draw', 'Отметить на фото', R, { code: ['src/ui/PhotoDraw.tsx'], keep: true, links: [['[data-draw-send]', 'phone-wa-chat']] }, async () => { await page.locator('[data-photo-draw-open]').first().click(); await page.locator('[data-photo-draw]').waitFor(); await p.wait(1200); const b = await page.locator('[data-draw-canvas]').first().boundingBox(); await page.mouse.move(b.x + b.width * 0.72, b.y + b.height * 0.5); await page.mouse.down(); for (let i = 0; i <= 30; i++) await page.mouse.move(b.x + b.width * (0.5 + 0.22 * Math.cos((i / 30) * 6.5)), b.y + b.height * (0.5 + 0.2 * Math.sin((i / 30) * 6.5))); await page.mouse.up(); await p.wait(700); });
    },
    async msg({ p, page, ev, s, chat, rows, hold, sh, C, S, G }) {
      const R = 'Сообщение';
      const M = ['ChatThread.tsx', 'FocusMenu.tsx', 'ReactBar.tsx'];
      const menuLinks = [['[data-wa-menu-item="reply"]', 'phone-wa-reply'], ['[data-wa-menu-item="forward"]', 'phone-wa-forward'], ['[data-wa-menu-item="select"]', 'phone-wa-select'], ['[data-wa-menu-item="edit"]', 'phone-wa-edit'], ['[data-wa-menu-item="pickText"]', 'phone-wa-pick-text'], ['[data-wa-menu-item="translateRu"]', 'phone-wa-translate'], ['[data-wa-menu-item="delAll"]', 'phone-wa-delete']];
      const lift = async (i) => { await hold(rows().nth(i), 750, 0.12); await page.locator('[data-wa-focus]').waitFor(); await p.wait(450); };
      const item = async (k) => { await page.locator(`[data-wa-menu-item="${k}"]`).click(); await p.wait(700); };
      const n = () => rows().count();
      await s('phone-wa-menu', 'Удержание сообщения', R, { code: M, links: menuLinks }, async () => { await chat(C); await lift((await n()) - 2); });
      await s('phone-wa-menu-mine', 'Удержание своего', R, { code: M, links: menuLinks }, async () => {
        await ev(async (id) => { const m = await import('/src/services/whatsapp.ts'); await m.sendWaText(id, 'You can come after 6 pm, the car is washed and ready'); }, C);
        await chat(C); const k = (await n()) - 1; await rows().nth(k).evaluate(() => 0); await hold(rows().nth(k), 750, 0.85); await page.locator('[data-wa-focus]').waitFor(); await p.wait(450);
      });
      await s('phone-wa-edit', 'Исправить своё', R, { code: T, links: CHAT }, async () => { await chat(C); await hold(rows().nth((await n()) - 1), 750, 0.85); await item('edit'); });
      await s('phone-wa-reply', 'Ответить на сообщение', R, { code: T, links: CHAT }, async () => {
        await chat(C); const x = p.sel('[data-wa-edit-x]'); if (await x.count()) { await x.first().click(); await p.wait(300); }
        await lift((await n()) - 3); await item('reply'); await p.sel('[data-wa-field]').last().fill('After 6 pm is fine, we work until 8'); await p.wait(500);
      });
      await s('phone-wa-select', 'Выбрать сообщения', R, { code: T, links: [['[data-wa-select-forward]', 'phone-wa-forward'], ['[data-wa-select-x]', 'phone-wa-chat'], ['[data-wa-select-del]', 'phone-wa-delete']] }, async () => {
        await p.sel('[data-wa-field]').last().fill('').catch(() => 0); const x = p.sel('[data-wa-reply-x]'); if (await x.count()) await x.first().click();
        await chat(C); await lift((await n()) - 3); await item('select'); await p.sel('.wa-row .wa-check').nth((await n()) - 2).click(); await p.wait(400);
      });
      await s('phone-wa-forward', 'Переслать: кому', R, { code: ['ChatPicker.tsx', 'ChatThread.tsx'], keep: true, links: X('phone-wa-select') }, async () => { await p.sel('[data-wa-select-forward]').click(); await page.locator('[data-chat-picker]').waitFor(); await p.wait(900); });
      await s('phone-wa-forward-to', 'Переслать: проверить', R, { code: ['ChatPicker.tsx'], keep: true, links: [...X('phone-wa-select'), ['[data-chat-confirm]', 'phone-wa-group']] }, async () => { await page.locator('[data-chat-pick]').filter({ hasText: 'Omar' }).first().click(); await p.wait(600); });
      await s('phone-wa-reactors', 'Кто отреагировал', R, { code: ['Reactors.tsx'], links: X('phone-wa-group') }, async () => { await chat(G); await p.sel('[data-wa-react-chip]').first().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(800); });
      await s('phone-wa-pick-text', 'Выделить текст', R, { code: T, links: X('phone-wa-supplier') }, async () => { await chat(S); await p.scrollBy('top'); await p.wait(500); await lift(0); await item('pickText'); await p.wait(500); });
      await s('phone-wa-delete', 'Удалить у всех', R, { code: T, links: [['.mantine-Modal-content button:last-of-type', 'phone-wa-chat']] }, async () => { await chat(C); await hold(rows().nth((await n()) - 1), 750, 0.85); await item('delAll'); await p.wait(500); });
      await s('phone-wa-to-doc', 'Фото в документы клиента', R, { code: ['ChatThread.tsx', 'src/features/customers/ClientDocs.tsx'], links: X('phone-wa-chat') }, async () => { await chat(await ev(() => window.__wa.fatima)); await hold(p.sel('.note-row').filter({ has: page.locator('.wa-pic-open, .wa-pic, img') }).last(), 750, 0.3); await page.locator('[data-wa-focus]').waitFor(); await item('toDocs'); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(1500); });
    },
  };
};
