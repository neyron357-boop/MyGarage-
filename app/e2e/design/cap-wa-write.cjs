/* Writing, adding, speaking; the chat's card; what is about to go. */
module.exports = ({ X, APP }) => {
  const T = ['ChatThread.tsx'];
  const HEAD = [['.nav-back', 'phone-wa'], ['[data-wa-plus]', 'phone-wa-plus'], ['[data-wa-mic]', 'phone-wa-recording'], ['[data-wa-mine-btn]', 'phone-wa-mine'], ['[data-wa-head]', 'phone-wa-info'], ['[data-wa-head-job]', 'phone-job']];
  return {
    async write({ p, page, ev, s, chat, sh, touch, shut, C, S, G }) {
      const R = 'Написать и приложить';
      await s('phone-wa-plus', '«＋» в чате клиента', R, { code: ['ChatQuick.tsx'], links: [...X('phone-wa-chat'), ['[data-wa-quick-act="files"]', 'phone-wa-files'], ['[data-wa-quick-act="newJob"]', 'phone-new-order'], ['[data-wa-quick-act="customer"]', 'phone-customer'], ['[data-wa-quick-doc]', 'phone-quote-send']] }, async () => { await chat(C); await p.sel('[data-wa-plus]').last().click(); await page.locator('[data-wa-quick]').waitFor(); await p.wait(1200); });
      await s('phone-wa-plus-supplier', '«＋» у поставщика', R, { code: ['ChatQuick.tsx'], links: [...X('phone-wa-supplier')] }, async () => { await chat(S); await p.sel('[data-wa-plus]').last().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(1400); });
      await s('phone-wa-files', 'Фото перед отправкой', R, { code: ['Files.tsx'], links: [['[data-wa-files-x]', 'phone-wa-chat'], ['[data-wa-files-draw]', 'phone-wa-draw'], ['[data-wa-files-send]', 'phone-wa-chat']] }, async () => {
        await chat(C); await p.sel('[data-wa-file]').last().setInputFiles([`${APP}/public/cars/toyota-camry.jpg`, `${APP}/public/cars/toyota-corolla.jpg`, `${APP}/public/cars/toyota-rav4.jpg`]); await page.locator('[data-wa-files]').waitFor(); await p.wait(1200);
        await page.locator('[data-wa-files] textarea, [data-wa-files] input:not([type=file])').last().fill('New discs and pads are on, please have a look').catch(() => 0); await p.wait(400);
      });
      await s('phone-wa-files-kept', 'Файлы ждут отправки', R, { code: ['ChatThread.tsx', 'Files.tsx'], keep: true, links: [['[data-wa-kept]', 'phone-wa-files'], ...HEAD] }, async () => { await page.locator('[data-wa-files-x]').first().click(); await p.wait(900); });
      await ev(() => 0); await p.sel('.wa-kept-files button').last().click().catch(() => 0); await p.wait(300);
      const mic = async () => { const b = await p.sel('[data-wa-mic]').last().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
      let at;
      await s('phone-wa-recording', 'Запись голосового', R, { code: T, also: ['phone-wa-rec-locked', 'phone-wa-voice-review'] }, async () => { await chat(C); at = await mic(); await touch('touchStart', [at]); await page.locator('[data-wa-rec]').waitFor(); await p.wait(3200); });
      await s('phone-wa-rec-locked', 'Запись без рук', R, { code: T, keep: true, also: ['phone-wa-voice-review'] }, async () => { for (let i = 1; i <= 8; i++) { await touch('touchMove', [{ x: at.x, y: at.y - i * 14 }]); await p.wait(20); } await touch('touchEnd', []); await page.locator('[data-wa-rec-locked]').waitFor(); await p.wait(2600); });
      await s('phone-wa-voice-review', 'Прослушать до отправки', R, { code: T, keep: true, links: [['[data-wa-voice-send]', 'phone-wa-chat'], ['[data-wa-voice-drop]', 'phone-wa-chat']] }, async () => { await page.locator('[data-wa-rec-stop]').click(); await page.locator('[data-wa-voice-review]').waitFor(); await p.wait(1200); });
      await page.locator('[data-wa-voice-drop]').click().catch(() => 0); await p.wait(500);
      await s('phone-wa-mine', 'Ответ как я', R, { code: ['ChatThread.tsx', 'src/services/myReply.ts'], links: [['[data-wa-mine-send]', 'phone-wa-chat'], ['[data-wa-mine-x]', 'phone-wa-chat'], ...HEAD.filter(([q]) => !/mine/.test(q))] }, async () => {
        await ev(() => { window.__wa.ai['my-reply'] = () => ({ ok: true, variants: [{ messages: ['Hi Ahmed, car is ready', 'You can come after 6, we are open until 8'] }, { messages: ['Yes, come at 6, all ready'] }, { messages: ['Ready. Come any time till 8'] }], lang: 'en', need: 'reply', why: '' }); });
        await chat(C); await p.sel('[data-wa-mine-btn]').last().click(); await page.locator('[data-wa-mine="ready"]').waitFor(); await p.scrollBy('end'); await p.wait(900);
      });
      await s('phone-wa-mine-none', 'Отвечать не нужно', R, { code: ['ChatThread.tsx', 'src/services/myReply.ts'], links: [['[data-wa-mine-anyway]', 'phone-wa-mine'], ['[data-wa-mine-x]', 'phone-wa-chat']] }, async () => {
        await ev(() => { window.__wa.ai['my-reply'] = () => ({ ok: true, variants: [], lang: 'ru', need: 'none', why: 'Анна поблагодарила, вопрос закрыт' }); });
        await chat(await ev(() => window.__wa.anna)); await p.sel('[data-wa-mine-btn]').last().click(); await page.locator('[data-wa-mine-none]').waitFor(); await p.scrollBy('end'); await p.wait(900);
      });
      await s('phone-wa-mention', 'Упомянуть в группе', R, { code: T, links: [['[data-wa-mention]', 'phone-wa-group']] }, async () => { await chat(G); await p.sel('[data-wa-field]').last().click(); await page.keyboard.type('@'); await page.locator('[data-wa-mentions]').waitFor(); await p.wait(700); });
      await p.sel('[data-wa-field]').last().fill('').catch(() => 0);
      await ev(async () => { const { db } = await import('/src/db/db.ts'); const im = await fetch('/cars/toyota-hilux.jpg').then((r) => r.blob()).then(createImageBitmap); const c = Object.assign(document.createElement('canvas'), { width: 800, height: 450 }); c.getContext('2d').drawImage(im, 0, 0, im.width, im.width * 0.5625 > im.height ? im.height : im.width * 0.5625, 0, 0, 800, 450); await db.settings.update('main', { place: { point: { lat: 25.2712, lng: 55.3921 }, landmarks: 'Next to the tyre shop, behind the petrol station', photo: c.toDataURL('image/jpeg', 0.85) } }); });
      await s('phone-wa-slash', 'Команда «/»', R, { code: T, links: [['[data-wa-slash-place]', 'phone-wa-place'], ...HEAD] }, async () => { await chat(C); await p.sel('[data-wa-field]').last().click(); await page.keyboard.type('/'); await page.locator('[data-wa-slash]').waitFor(); await p.wait(600); });
      await s('phone-wa-place', 'Отправить локацию', R, { code: ['GaragePlace.tsx', 'src/domain/garagePlace.ts'], keep: true, h: 1000, links: [...X('phone-wa-chat'), ['[data-wa-place-send]', 'phone-wa-chat']] }, async () => { await page.locator('[data-wa-slash-place]').click(); await page.locator('[data-wa-place-send]').waitFor(); await p.wait(1200); });
      await s('phone-wa-later', 'Сообщение на потом', R, { code: ['LaterMsgs.tsx', 'src/services/waLater.ts'], links: HEAD }, async () => {
        await shut(); await p.sel('[data-wa-field]').last().fill('').catch(() => 0);
        await ev(async (id) => { const d = new Date(Date.now() + 864e5); const iso = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }); const k = 'm:late1'; window.__wa.outbox = [{ key: k, state: 'queued', at: Date.now(), after: Date.parse(iso + 'T09:00:00+04:00') }]; const m = await import('/src/services/waLater.ts'); const f = m.sendWaTextLater ?? m.sendWaTextAt ?? m.sendLaterWa; if (f) await f(id, 'Good morning! Your car is washed, you can take it from 9', Date.parse(iso + 'T09:00:00+04:00')); else throw new Error(Object.keys(m).join()); }, C);
        await chat(C);
      });
    },
    async card({ p, page, ev, s, chat, sh, shut, C, S, G }) {
      const R = 'Карточка чата';
      const code = ['WhatsAppPage.tsx', 'ChatSide.tsx'];
      const info = async (id) => { await chat(id); await p.sel('[data-wa-head]').last().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(1500); };
      await s('phone-wa-info', 'Карточка чата клиента', R, { code, h: 1000, links: [...X('phone-wa-chat'), ['[data-wa-info="customer"]', 'phone-customer'], ['[data-wa-info="status"]', 'phone-wa-status'], ['[data-wa-info="search"]', 'phone-wa-info-search']] }, () => info(C));
      await s('phone-wa-info-docs', 'Документы чата', R, { code, h: 1000, keep: true, links: X('phone-wa-chat') }, async () => { await sh('[data-wa-side-media] button').filter({ hasText: /Документ/ }).first().click(); await p.wait(700); });
      await s('phone-wa-info-search', 'Поиск в чате', R, { code, keep: true, links: X('phone-wa-info') }, async () => { await sh('[data-wa-info="search"]').click(); await p.wait(600); await sh('input').first().fill('disc'); await p.wait(1300); });
      await s('phone-wa-info-supplier', 'Карточка чата поставщика', R, { code, h: 1000, links: [...X('phone-wa-supplier'), ['[data-wa-info="supplier"]', 'phone-supplier'], ['[data-wa-info="status"]', 'phone-wa-status']] }, () => info(S));
      await s('phone-wa-info-group', 'Карточка группы', R, { code, links: X('phone-wa-group') }, () => info(G));
      const u = await ev(() => window.__wa.unknown);
      await s('phone-wa-info-new', 'Новый номер: кто это', R, { code, links: [...X('phone-wa-chat-new'), ['[data-wa-info="addCustomer"]', 'phone-wa-add-customer'], ['[data-wa-info="status"]', 'phone-wa-status']] }, () => info(u));
      await s('phone-wa-add-customer', 'Добавить клиента из чата', R, { code: ['WhatsAppPage.tsx', 'src/features/customers/CustomerModal.tsx'], keep: true, links: X('phone-wa-info-new') }, async () => { await sh('[data-wa-info="addCustomer"]').click(); await p.wait(1100); });
      const O = 'Проверить и отправить';
      const ask = () => ev(async () => {
        const w = window.__wa; const { askToSend, resetWaAsks } = await import('/src/services/waConfirm.ts'); resetWaAsks();
        const { db } = await import('/src/db/db.ts'); const { mainPhotoId } = await import('/src/services/photos.ts').catch(() => ({})); void mainPhotoId; const o = (await db.orders.toArray()).find((x) => x.number === 353 || x.number === '353'); const ins = (await db.inspections.toArray()).filter((x) => x.orderId === o.id).map((x) => x.id); const m = (await db.media.toArray()).find((x) => ins.includes(x.ownerId) && /front/.test(x.slot ?? '')) ?? (await db.media.toArray()).find((x) => x.ownerId === o.id || ins.includes(x.ownerId));
        askToSend([
          { key: 'boss:payment:d1', chat: w.boss.chat, title: 'Omar', parts: [{ text: '💰 *Payment received* — 1,500.00 AED\\nJob 353 · Nissan Patrol · D 45678\\nCard · balance 1,440.00 AED' }] },
          { key: 'work:agreed:d2', chat: w.G, title: 'Garage team', parts: [{ media: m.id, caption: '*Nissan Patrol · D 45678* — to do\\n1. FRONT SHOCK ABSORBERS\\n2. WHEEL ALIGNMENT\\n3. OIL CHANGE' }] },
          { key: 'wash:on:d3', chat: w.wash.chat, title: 'Spark Car Wash', parts: [{ text: 'CAR WASH · Lexus RX 350 · A 55120' }] },
        ].map((x) => JSON.parse(JSON.stringify(x).replace(/\\\\n/g, '\n'.length ? '\\n' : ''))), { auto: true });
      });
      await s('phone-wa-pending', 'Ждёт вашего взгляда', O, { code: ['WaConfirm.tsx', 'src/services/waConfirm.ts'], links: [['[data-wa-pending]', 'phone-wa-confirm-many']] }, async () => { await shut(); await p.go('#/', 1000); await ask(); await page.locator('[data-wa-pending]').waitFor(); await p.wait(900); });
      await s('phone-wa-confirm-many', 'Проверить и отправить: три', O, { code: ['WaConfirm.tsx', 'src/services/waConfirm.ts'], keep: true, h: 1200, links: X('phone-board') }, async () => { await page.locator('[data-wa-pending]').click(); await page.locator('[data-wa-confirm]').waitFor(); await p.wait(1100); });
    },
  };
};
