/* WhatsApp on the PC: the list, the conversation and its panel, what is written and what goes by itself. */
const { X, SIDE } = require('./cap-pc2.cjs');
const { req } = require('./lib.cjs');
const APP = require('path').join(__dirname, '../..').replace(/\\/g, '/');
const W = 'src/features/whatsapp/';
const w = (...x) => x.map((f) => (f.startsWith('src/') ? f : W + f));
const parts = module.exports = {};
const LIST = [...SIDE, ['[data-wa-tab="customers"]', 'pc-wa'], ['[data-wa-tab="suppliers"]', 'pc-wa-suppliers'], ['[data-wa-tab="personal"]', 'pc-wa-personal'], ['[data-wa-tab="work"]', 'pc-wa-work'], ['[data-wa-new-btn]', 'pc-wa-new'], ['[data-wa-list-menu]', 'pc-wa-list-menu'], ['[data-wa-archive="open"]', 'pc-wa-archive']];
const HEAD = [['[data-wa-head]', 'pc-wa-info'], ['[data-wa-head-search]', 'pc-wa-in-chat'], ['[data-wa-head-more]', 'pc-wa-head-menu'], ['[data-wa-head-quick]', 'pc-wa-quick'], ['[data-wa-head-job]', 'pc-job'], ['[data-wa-plus]', 'pc-wa-plus'], ['[data-wa-emoji]', 'pc-wa-emoji'], ['[data-wa-mic]', 'pc-wa-recording'], ['[data-wa-mine-btn]', 'pc-wa-mine'], ['.wa-pic-open', 'pc-wa-photo'], ['.wa-doc-body', 'pc-pdf']];
const CHAT = [...LIST, ...HEAD];
const T = w('ChatThread.tsx', 'MessageParts.tsx', 'WhatsAppPage.tsx');

/** The hands of the chats. */
const wa = async (c) => {
  const { p, page, ev, go, right } = c;
  await ev(() => { for (const l of Object.values(window.__wa.messages)) for (const m of Array.isArray(l) ? l : []) if (m.text === 'Rukn garage') m.text = 'My Garage'; });
  const id = await ev(() => { const { fatima, unknown, ivan, anna } = window.__wa; return { fatima, unknown, ivan, anna }; });
  // the AI's first reading of the chats («1/10» in the head) goes by before the pictures
  await go('#/whatsapp', 600); await go('#/whatsapp/chat/' + encodeURIComponent(id.anna), 1200); await page.locator('.wa-study').waitFor({ timeout: 6000 }).catch(() => 0); await page.waitForFunction(() => !document.querySelector('.wa-study'), null, { timeout: 45000 }).catch(() => console.log('note: the study goes on'));
  const side = async (mode) => { await ev(async (m) => { const x = await import('/src/features/whatsapp/ChatSide.tsx'); x.keepSide?.(m); }, mode); };
  const open = async (chat, ms = 1500, mode = null) => { await side(mode); await go('#/whatsapp', 500); await go('#/whatsapp/chat/' + encodeURIComponent(chat), ms); await page.locator('[data-wa-head]').waitFor(); const x = page.locator('[data-wa-side-close]'); if (!mode && (await x.count())) { await x.first().click(); await p.wait(400); } await end(); };
  const end = async () => { await ev(() => { for (const e of document.querySelectorAll('.wa-desk *')) if (e.scrollHeight > e.clientHeight + 60 && /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.querySelector('.note-row')) e.scrollTop = e.scrollHeight; }); await p.wait(500); };
  const up = async (n) => { await ev((k) => { for (const e of document.querySelectorAll('.wa-desk *')) if (e.scrollHeight > e.clientHeight + 60 && /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.querySelector('.note-row')) e.scrollTop -= k; }, n); await p.wait(700); };
  const list = async (tab = 'customers') => { await side(null); await go('#/whatsapp', 1300); const f = page.locator('.wa-list-search input').first(); if (await f.inputValue().catch(() => '')) { await f.fill(''); await p.wait(500); } const back = page.locator('[data-wa-archive="back"] .list-row'); if (await back.count()) { await back.first().click(); await p.wait(500); } await page.locator(`[data-wa-tab="${tab}"]`).first().click(); await p.wait(700); };
  const chatRow = (n) => page.locator('.list-row:has([data-wa-chat])').filter({ hasText: n }).locator('visible=true').first();
  const bubble = (q) => page.locator('.note-row').filter({ hasText: q }).locator('.note-swipe').last();
  const menu = async (l, x, y) => { await l.scrollIntoViewIfNeeded(); await right(l, x, y); };
  const item = async (name) => { await page.getByRole('menuitem', { name }).first().click(); await p.wait(700); };
  return { id, open, end, up, list, chatRow, bubble, menu, item, side };
};
const mark = (c, m) => c.ev((m) => { for (const [w, k] of Object.entries(m)) for (const e of document.querySelectorAll('.mantine-Menu-item')) { const s = (e.innerText || '').trim(); if (s === w || (w !== 'Выбрать' && s.startsWith(w))) e.setAttribute('data-mg', k); } }, m);

parts.walist = { seed: 'wa', async run(c) {
  const { p, page, s } = c; const h = await wa(c);
  const G = 'Чаты'; const code = w('WhatsAppPage.tsx', 'folders.ts');
  const ROW = (to) => ['.list-row:has([data-wa-chat])', to];
  await s('pc-wa', 'WhatsApp: чаты', G, { code, links: [...LIST, ROW('pc-wa-chat')] }, () => h.list());
  await s('pc-wa-suppliers', 'Чаты: поставщики', G, { code, links: [...LIST, ROW('pc-wa-supplier')] }, () => h.list('suppliers'));
  await s('pc-wa-work', 'Чаты: работа', G, { code, links: [...LIST, ROW('pc-wa-group')] }, () => h.list('work'));
  await s('pc-wa-personal', 'Чаты: личные', G, { code, links: LIST }, () => h.list('personal'));
  await s('pc-wa-search', 'Поиск по чатам', G, { code, links: [...SIDE, ['.list-row:has([data-wa-found-chat])', 'pc-wa-chat'], ROW('pc-wa-chat')] }, async () => { await h.list(); await page.locator('.wa-list-search input').first().fill('brake'); await p.wait(1500); });
  await s('pc-wa-archive', 'Архив чатов', G, { code, links: [...SIDE, ['[data-wa-archive="back"] .list-row', 'pc-wa'], ROW('pc-wa-chat')] }, async () => { await h.list(); await page.locator('[data-wa-archive="open"] .list-row').first().click(); await p.wait(900); });
  await s('pc-wa-list-menu', '«⋮» списка чатов', G, { code: [...code, 'src/services/waAlerts.ts'], links: [['[data-wa-pick]', 'pc-wa-pick'], ['[data-wa-setup-btn]', 'pc-wa-setup']] }, async () => { await h.list(); await page.locator('[data-wa-list-menu]').click(); await page.locator('[data-wa-setup-btn]').waitFor(); await p.wait(500); });
  await s('pc-wa-row-menu', 'Правая кнопка на чате', G, { code: [...code, 'src/ui/desk.tsx'], links: [['[data-mg="status"]', 'pc-wa-status'], ['[data-mg="arch"]', 'pc-wa-archive']] }, async () => { await h.list(); await h.menu(h.chatRow('Fatima Hassan'), 0.5, 0.5); await mark(c, { 'Статус': 'status', 'Чей': 'status', 'В архив': 'arch' }); });
  await s('pc-wa-status', 'Чей это чат', G, { code, links: X('pc-wa') }, async () => { await h.list(); await h.menu(h.chatRow('+971 52 444'), 0.5, 0.5); await page.locator('.mantine-Menu-item').filter({ hasText: /Статус|Чей/ }).first().click(); await c.shown(); });
  await s('pc-wa-pick', 'Выбрать несколько', G, { code, links: [['[data-wa-tag-picked]', 'pc-wa-status']] }, async () => { await h.list(); await page.locator('[data-wa-list-menu]').click(); await page.locator('button[data-wa-pick], [role="menuitem"][data-wa-pick]').first().click(); await p.wait(500); await h.chatRow('Fatima Hassan').click(); await h.chatRow('Desert Logistics').click(); await p.wait(500); });
  await h.list(); const k = page.locator('button[data-wa-pick]'); if (await k.count()) await k.first().click().catch(() => 0);
  await s('pc-wa-new', 'Новый чат', G, { code, links: X('pc-wa') }, async () => { await h.list(); await page.locator('[data-wa-new-btn]').first().click(); await c.shown(900); });
} };

parts.wachat = { seed: 'wa', async run(c) {
  const { p, page, s, ev } = c; const h = await wa(c);
  const G = 'Переписка'; const S = w('ChatSide.tsx', 'WhatsAppPage.tsx');
  await s('pc-wa-chat', 'Переписка с клиентом', G, { code: T, links: CHAT }, () => h.open(p.C, 2200));
  await s('pc-wa-chat-photos', 'Смета, фото, голосовое', G, { code: [...T, ...w('Album.tsx')], keep: true, links: CHAT }, async () => { await h.up(760); await p.wait(1500); });
  const SUP = CHAT.map(([q, n]) => [q, n === 'pc-wa-info' ? 'pc-wa-info-supplier' : n]);
  await s('pc-wa-supplier', 'Переписка с поставщиком', G, { code: T, links: SUP }, () => h.open(p.S, 2000));
  await s('pc-wa-group', 'Рабочая группа', G, { code: T, links: [...CHAT.map(([q, n]) => [q, n === 'pc-wa-info' ? 'pc-wa-info-group' : n]), ['[data-wa-react-chip]', 'pc-wa-reactors']] }, () => h.open(p.G, 2000));
  await s('pc-wa-translate', 'Перевод и текст голосового', G, { code: w('ChatThread.tsx', 'waExtra.ts'), links: CHAT }, async () => {
    await ev(() => { window.__wa.ai.translate = (b) => ({ ok: true, text: /الموقع/.test(b.text) ? 'Я на встрече, пришлите мне, пожалуйста, локацию' : 'Спасибо. Может ли мой брат забрать машину сегодня?', from: 'ar' }); window.__wa.ai.voice = () => ({ ok: true, text: 'Hello, my brother comes at six, please give him the key and the old parts', ru: 'Здравствуйте, мой брат приедет в шесть, отдайте ему ключ и старые детали', lang: 'en' }); });
    await h.open(h.id.fatima);
    await ev(async (id) => { const x = await import('/src/features/whatsapp/waExtra.ts'); const l = window.__wa.messages[id]; await x.translateMessage(l[1].id, l[1].text, 'ru'); await x.translateMessage(l[4].id, l[4].text, 'ru'); await x.voiceMessageText(l[3].id, 'ru'); }, h.id.fatima);
    await p.wait(800); await h.end(); await p.wait(1300);
  });
  const P = 'Панель справа';
  const L = [...LIST, ['[data-wa-side-close]', 'pc-wa-chat'], ['[data-wa-head-search]', 'pc-wa-in-chat']];
  await s('pc-wa-info', 'Данные контакта: клиент', P, { code: S, links: [...L, ['[data-wa-info="customer"]', 'pc-customer'], ['[data-wa-info="status"]', 'pc-wa-status'], ['[data-wa-side-jobs] .list-row', 'pc-job']] }, () => h.open(p.C, 2200, 'info'));
  await s('pc-wa-info-supplier', 'Данные контакта: поставщик', P, { code: S, links: [...L, ['[data-wa-info="supplier"]', 'pc-supplier'], ['[data-wa-info="status"]', 'pc-wa-status']] }, () => h.open(p.S, 2000, 'info'));
  await s('pc-wa-info-group', 'Данные группы', P, { code: S, links: L }, () => h.open(p.G, 2000, 'info'));
  await s('pc-wa-info-new', 'Новый номер: кто это', P, { code: S, links: [...L, ['[data-wa-info="addCustomer"]', 'pc-wa-add-customer'], ['[data-wa-info="status"]', 'pc-wa-status']] }, () => h.open(h.id.unknown, 2000, 'info'));
  await s('pc-wa-add-customer', 'Добавить клиента из чата', P, { code: [...w('WhatsAppPage.tsx'), 'src/features/customers/CustomerModal.tsx'], keep: true, links: X('pc-wa-info-new') }, async () => { if (!(await page.locator('[data-wa-info="addCustomer"]').count())) await h.open(h.id.unknown, 2000, 'info'); await page.locator('[data-wa-info="addCustomer"]').click(); await c.shown(1000); });
  await s('pc-wa-in-chat', 'Поиск в чате', P, { code: S, links: [...LIST, ['[data-wa-side-close]', 'pc-wa-chat']] }, async () => { await h.open(p.C, 2000, 'search'); await page.locator('[data-wa-side] input').first().fill('disc'); await p.wait(1500); });
  await h.side(null);
} };

parts.wamsg = { seed: 'wa', async run(c) {
  const { p, page, s, ev, away } = c; const h = await wa(c);
  const G = 'Сообщение'; const M = w('ChatThread.tsx', 'ReactBar.tsx').concat('src/ui/desk.tsx');
  const menuL = [['[data-mg="reply"]', 'pc-wa-reply'], ['[data-mg="fwd"]', 'pc-wa-forward'], ['[data-mg="pick"]', 'pc-wa-select'], ['[data-mg="tr"]', 'pc-wa-translate'], ['[data-mg="edit"]', 'pc-wa-edit'], ['[data-mg="del"]', 'pc-wa-delete']];
  const names = { 'Ответить': 'reply', 'Переслать': 'fwd', 'Выбрать': 'pick', 'Перевести': 'tr', 'Изменить': 'edit', 'Исправить': 'edit', 'Удалить у всех': 'del' };
  const last = /What time can I collect/;
  await s('pc-wa-menu', 'Правая кнопка на сообщении', G, { code: M, links: menuL }, async () => { await h.open(p.C); await h.menu(h.bubble(last), 0.1, 0.5); await mark(c, names); });
  await s('pc-wa-react', 'Реакция наведением', G, { code: M, hover: true, links: CHAT }, async () => { await h.open(p.C); const b = h.bubble(last); const box = await b.boundingBox(); await page.mouse.move(box.x + 60, box.y + box.height / 2); await p.wait(400); await b.locator('xpath=ancestor-or-self::*[contains(@class,"note-row")]').locator('[data-wa-react-btn]').click(); await p.wait(700); });
  await s('pc-wa-menu-mine', 'Правая кнопка на своём', G, { code: M, links: menuL }, async () => { await ev(async (id) => { const m = await import('/src/services/whatsapp.ts'); await m.sendWaText(id, 'You can come after 6 pm, the car is washed and ready'); }, p.C); await h.open(p.C); await h.menu(h.bubble(/after 6 pm, the car/), 0.9, 0.5); await mark(c, names); });
  await s('pc-wa-edit', 'Исправить своё', G, { code: T, links: CHAT }, async () => { await h.open(p.C); await h.menu(h.bubble(/after 6 pm, the car/), 0.9, 0.5); await page.locator('.mantine-Menu-item').filter({ hasText: /Изменить|Исправить/ }).first().click(); await p.wait(700); });
  await page.locator('[data-wa-edit-x]').first().click().catch(() => 0);
  await s('pc-wa-reply', 'Ответить на сообщение', G, { code: T, links: CHAT }, async () => { await h.open(p.C); const x = page.locator('[data-wa-edit-x]'); if (await x.count()) await x.first().click(); await h.menu(h.bubble(last), 0.1, 0.5); await page.locator('.mantine-Menu-item').filter({ hasText: /^Ответить/ }).first().click(); await p.wait(400); await page.locator('[data-wa-field]').last().fill('After 6 pm is fine, we work until 8'); await p.wait(500); });
  await page.locator('[data-wa-field]').last().fill('').catch(() => 0); await page.locator('[data-wa-reply-x]').first().click().catch(() => 0);
  await s('pc-wa-select', 'Выбрать сообщения', G, { code: T, links: [...LIST, ['[data-wa-select-forward]', 'pc-wa-forward'], ['[data-wa-select-x]', 'pc-wa-chat'], ['[data-wa-select-del]', 'pc-wa-delete']] }, async () => { await h.open(p.C); await h.menu(h.bubble(last), 0.1, 0.5); await page.locator('.mantine-Menu-item').filter({ hasText: /^Выбрать$/ }).first().click(); await p.wait(500); await page.locator('.note-row.wa-row').last().click({ position: { x: 14, y: 14 } }); await p.wait(400); });
  await s('pc-wa-forward', 'Переслать: кому', G, { code: w('ChatPicker.tsx'), keep: true, links: X('pc-wa-select') }, async () => { await page.locator('[data-wa-select-forward]').click(); await page.locator('[data-chat-picker]').waitFor(); await p.wait(900); });
  await s('pc-wa-delete', 'Удалить у всех', G, { code: T, links: [['.mantine-Modal-content button:last-of-type', 'pc-wa-chat']] }, async () => { await h.open(p.C); await h.menu(h.bubble(/after 6 pm, the car/), 0.9, 0.5); await page.locator('.mantine-Menu-item').filter({ hasText: /у всех/ }).first().click(); await c.shown(600); });
  await s('pc-wa-reactors', 'Кто отреагировал', G, { code: w('Reactors.tsx'), links: X('pc-wa-group') }, async () => { await h.open(p.G, 1800); await page.locator('[data-wa-react-chip]').first().click(); await c.shown(); });
  await s('pc-wa-not-sent', 'Не ушло и в очереди', G, { code: [...w('ChatThread.tsx'), 'src/services/whatsapp.ts'], links: CHAT }, async () => {
    await h.open(h.id.ivan);
    await ev(async (id) => { const m = await import('/src/services/whatsapp.ts'); await m.sendWaText(id, 'Иван, машина будет готова завтра к 17:00').catch(() => 0);
      window.__wa.fail = 400; void Promise.resolve(m.sendWaText(id, 'Итого 2,940.00 AED с VAT, можно картой')).catch(() => 0); await new Promise((r) => setTimeout(r, 500));
      window.__wa.fail = 503; void Promise.resolve(m.sendWaText(id, 'Старые детали положим в багажник', undefined, { queue: true })).catch(() => 0); }, h.id.ivan);
    await p.wait(900); await h.end(); await p.wait(700);
  });
  await ev(() => { window.__wa.fail = 0; });
  await s('pc-wa-photo', 'Фото из чата', G, { code: ['src/ui/PhotoViewer.tsx', ...w('ChatThread.tsx')], links: [['[data-photo-job]', 'pc-new-order']] }, async () => { await h.open(p.C); await page.locator('.wa-pic-open').first().click(); await page.locator('.viewer').waitFor(); await p.wait(1600); });
  void away;
} };

parts.wawrite = { seed: 'wa', async run(c) {
  const { p, page, s, ev, shut } = c; const h = await wa(c);
  const G = 'Написать и приложить';
  await s('pc-wa-plus', '«＋»: что приложить', G, { code: w('ChatThread.tsx'), links: [['.mantine-Menu-item', 'pc-wa-files']] }, async () => { await h.open(p.C); await page.locator('[data-wa-plus]').last().click(); await page.locator('.mantine-Menu-dropdown').waitFor(); await p.wait(500); });
  await s('pc-wa-quick', 'Что по заказу клиента', G, { code: w('ChatQuick.tsx'), links: [] }, async () => { await h.open(p.C); await page.locator('[data-wa-head-quick]').click(); await page.locator('.mantine-Menu-dropdown').waitFor(); await p.wait(1200); await mark(c, { 'Заказ': 'job' }); });
  await s('pc-wa-head-menu', '«⋮» переписки', G, { code: w('WhatsAppPage.tsx'), links: [['[data-mg="info"]', 'pc-wa-info'], ['[data-mg="find"]', 'pc-wa-in-chat'], ['[data-mg="x"]', 'pc-wa']] }, async () => { await h.open(p.C); await page.locator('[data-wa-head-more]').click(); await page.locator('.mantine-Menu-dropdown').waitFor(); await p.wait(500); await mark(c, { 'Данные': 'info', 'Поиск': 'find', 'Закрыть': 'x' }); });
  await s('pc-wa-emoji', 'Смайлы', G, { code: w('ChatThread.tsx'), links: CHAT }, async () => { await h.open(p.C); await page.locator('[data-wa-emoji]').click(); await page.locator('[data-wa-emoji-panel]').waitFor(); await p.wait(700); });
  await page.keyboard.press('Escape');
  await s('pc-wa-files', 'Фото перед отправкой', G, { code: w('Files.tsx'), links: [...X('pc-wa-chat'), ['[data-wa-files-send]', 'pc-wa-chat']] }, async () => {
    await h.open(p.C); await page.locator('[data-wa-file]').last().setInputFiles(['toyota-camry', 'toyota-corolla', 'toyota-rav4'].map((x) => `${APP}/public/cars/${x}.jpg`)); await page.locator('[data-wa-files]').waitFor(); await p.wait(1200);
    await page.locator('[data-wa-files] textarea, [data-wa-files] input:not([type=file])').last().fill('New discs and pads are on, please have a look').catch(() => 0); await p.wait(400);
  });
  await page.getByRole('button', { name: 'Не отправлять' }).click().catch(() => 0); await p.wait(700);
  await s('pc-wa-recording', 'Запись голосового', G, { code: w('ChatThread.tsx'), links: [['[data-wa-rec-stop]', 'pc-wa-voice-review']] }, async () => { await h.open(p.C); await page.locator('[data-wa-mic]').last().click(); await page.locator('[data-wa-rec], [data-wa-rec-locked]').first().waitFor(); await p.wait(3200); });
  await s('pc-wa-voice-review', 'Прослушать до отправки', G, { code: w('ChatThread.tsx'), keep: true, links: [['[data-wa-voice-send]', 'pc-wa-chat'], ['[data-wa-voice-drop]', 'pc-wa-chat']] }, async () => { await page.locator('[data-wa-rec-stop]').first().click(); await page.locator('[data-wa-voice-review]').waitFor(); await p.wait(1200); });
  await page.locator('[data-wa-voice-drop]').first().click().catch(() => 0); await p.wait(500);
  await s('pc-wa-mine', 'Ответ как я', G, { code: [...w('ChatThread.tsx'), 'src/services/myReply.ts'], links: [...LIST, ['[data-wa-mine-send]', 'pc-wa-chat'], ['[data-wa-mine-x]', 'pc-wa-chat']] }, async () => {
    await ev(() => { window.__wa.ai['my-reply'] = () => ({ ok: true, variants: [{ messages: ['Hi Ahmed, car is ready', 'You can come after 6, we are open until 8'] }, { messages: ['Yes, come at 6, all ready'] }, { messages: ['Ready. Come any time till 8'] }], lang: 'en', need: 'reply', why: '' }); });
    await h.open(p.C); await page.locator('[data-wa-mine-btn]').last().click(); await page.locator('[data-wa-mine="ready"]').waitFor(); await h.end(); await p.wait(800);
  });
  await s('pc-wa-mention', 'Упомянуть в группе', G, { code: w('ChatThread.tsx'), links: [['[data-wa-mention]', 'pc-wa-group']] }, async () => { await h.open(p.G, 1800); await page.locator('[data-wa-field]').last().click(); await page.keyboard.type('@'); await page.locator('[data-wa-mentions]').waitFor(); await p.wait(700); });
  await page.locator('[data-wa-field]').last().fill('').catch(() => 0);
  const O = 'Проверить и отправить';
  const ask = () => ev(async () => {
    const x = window.__wa; const { askToSend, resetWaAsks } = await import('/src/services/waConfirm.ts'); resetWaAsks();
    askToSend([
      { key: 'boss:payment:d1', chat: x.boss.chat, title: 'Omar', parts: [{ text: '💰 *Payment received* — 1,500.00 AED\nJob 353 · Nissan Patrol · D 45678\nCard · balance 1,440.00 AED' }] },
      { key: 'work:agreed:d2', chat: x.G, title: 'Garage team', parts: [{ text: '*Nissan Patrol · D 45678* — to do\n1. FRONT SHOCK ABSORBERS\n2. WHEEL ALIGNMENT\n3. OIL CHANGE' }] },
      { key: 'wash:on:d3', chat: x.wash.chat, title: 'Spark Car Wash', parts: [{ text: 'CAR WASH · Lexus RX 350 · A 55120' }] },
    ], { auto: true });
  });
  await s('pc-wa-pending', 'Ждут отправки', O, { code: [...w('WaConfirm.tsx'), 'src/services/waConfirm.ts'], links: [['[data-wa-pending]', 'pc-wa-send']] }, async () => { await shut(); await c.go('#/', 1300); await ask(); await page.locator('[data-wa-pending]').waitFor(); await p.wait(900); });
  await s('pc-wa-send', 'Проверить сообщение', O, { code: [...w('WaConfirm.tsx'), 'src/services/waConfirm.ts'], keep: true, sheet: true, links: X('pc-board') }, async () => { await page.locator('[data-wa-pending]').click(); await page.locator('[data-wa-confirm]').waitFor(); await p.wait(1100); });
} };

parts.wasetup = { seed: 'wa', async run(c) {
  const { p, page, s, ev, go } = c; await wa(c);
  let G = 'Подключение'; const code = w('WaSetupPage.tsx');
  const qr = await req('qrcode').toDataURL('https://example.com/made-up-link-of-the-demo-garage-7Hk2Qp93Lm', { margin: 1, width: 560 });
  const phase = (patch) => ev(async (x) => { Object.assign(window.__wa.state, x); const m = await import('/src/services/whatsapp.ts'); await m.refreshWa(); }, patch);
  const L = [...SIDE, ['.list-row:has([data-wa-auto-link])', 'pc-wa-auto']];
  await s('pc-wa-setup', 'WhatsApp мастерской', G, { code: [...code, ...w('WaExport.tsx')], fit: true, links: L }, async () => { await phase({ web: '2.3000.1030', chats: 412 }); await go('#/whatsapp/setup', 1900); });
  await s('pc-wa-setup-qr', 'Привязать по QR', G, { code, links: SIDE }, async () => { await phase({ phase: 'qr', linked: false, me: null, qr, code: 'K7QXM4PT', qrAt: Date.now() }); await go('#/whatsapp/setup', 1500); const b = page.locator('[data-wa-linking] .scroll-tabs button, [data-wa-linking] .mantine-SegmentedControl-label').first(); if (await b.count()) await b.click(); await page.locator('[data-wa-qr]').waitFor(); await p.wait(800); });
  await s('pc-wa-off', 'WhatsApp не привязан', G, { code: w('WhatsAppPage.tsx'), links: [...SIDE, ['[data-wa-gate="link"]', 'pc-wa-setup-qr']] }, async () => { await phase({ phase: 'off', qr: '', code: '', on: false }); await go('#/whatsapp', 1500); });
  await phase({ phase: 'ready', linked: true, loading: 100, on: true, me: { id: 'x', phone: '971500000001', name: 'Garage' } });
  G = 'Что уходит само';
  const A = [...w('WaAutoPage.tsx'), 'src/services/waAuto.ts', 'src/domain/waSelf.ts'];
  await ev(async () => {
    const a = await import('/src/services/waAuto.ts'); const { SELF_SIGN } = await import('/src/services/waSelf.ts'); const x = window.__wa;
    await a.saveWaAuto('boss', { to: x.boss, on: true, estimate: false, invoice: true, payment: true, income: true, expense: true, daily: true });
    await a.setSelfMode('boss.expense', 'self'); await a.setSelfRule('boss.expense', { wait: 5, over: 100000 });
    await a.setSelfMode('boss.payment', 'self'); await a.setSelfMode('boss.daily', 'self'); await a.setSelfMode('remind.booking', 'self'); await a.setSelfMode('wash.on', 'self');
    const now = Date.now(), min = 60e3;
    x.outbox = [
      { key: 'boss:expense:e9', state: 'failed', at: now - 12 * min, title: SELF_SIGN + 'Omar', error: 'WhatsApp не ответил' },
      { key: 'boss:payment:p3', state: 'queued', at: now - min, after: now + 2 * min, title: SELF_SIGN + 'Omar' },
      { key: 'remind:booking:c1:x', state: 'queued', at: now - 5 * min, after: now + 14 * 60 * min, title: SELF_SIGN + 'Ahmed Al Mansoori' },
      { key: 'work:agreed:o2', state: 'sent', at: now - 34 * min, title: 'Garage team' },
      { key: 'boss:expense:e8', state: 'sent', at: now - 55 * min, title: SELF_SIGN + 'Omar' },
      { key: 'wash:on:o4', state: 'sent', at: now - 130 * min, title: SELF_SIGN + 'Spark Car Wash' },
    ];
  });
  const tabs = () => c.tag({ 'Отправка': 't-send', 'Отправляем': 't-send', 'Чтение': 't-read', 'Читает': 't-read', 'Поставщики': 't-sup', 'Заявки': 't-sup' }, '.wa-auto [role="tab"], .wa-auto .mantine-SegmentedControl-label');
  const TB = [...SIDE, ['[data-mg="t-send"], .wa-auto [data-tab="send"]', 'pc-wa-auto'], ['[data-mg="t-read"], .wa-auto [data-tab="read"]', 'pc-wa-auto-read'], ['[data-mg="t-sup"], .wa-auto [data-tab="suppliers"]', 'pc-wa-auto-suppliers']];
  await s('pc-wa-auto', 'Автоотправка', G, { code: A, fit: true, max: 2400, links: [...TB, ['.list-row:has([data-wa-op="boss.expense"])', 'pc-wa-auto-op'], ['.list-row:has([data-wa-content="work"])', 'pc-wa-auto-content']] }, async () => { await go('#/whatsapp/auto', 2000); await tabs(); });
  await s('pc-wa-auto-op', 'Расходы владельцу: сами', G, { code: A, sheet: true, links: X('pc-wa-auto') }, async () => { await go('#/whatsapp/auto', 1500); await page.locator('[data-wa-op="boss.expense"]').first().click(); await page.locator('[data-wa-op-sheet]').waitFor(); await p.wait(1100); });
  await s('pc-wa-auto-content', 'Что в сообщении', G, { code: A, sheet: true, links: X('pc-wa-auto') }, async () => { await go('#/whatsapp/auto', 1500); await page.locator('[data-wa-content="work"]').first().click(); await page.locator('[data-wa-content-sheet]').waitFor(); await p.wait(1000); });
  await s('pc-wa-auto-read', 'Что ИИ читает в чатах', G, { code: A, fit: true, links: TB }, async () => { await go('#/whatsapp/auto?tab=read', 1500); await tabs(); });
  await s('pc-wa-auto-suppliers', 'Заявки: как спрашивать', G, { code: A, fit: true, links: TB }, async () => { await go('#/whatsapp/auto?tab=suppliers', 1500); await tabs(); });
} };

const scene = require('./cap-pc2-seed-wa.cjs').scene;
const ZAM = ['src/features/zam/ZamPage.tsx', 'src/features/zam/StoryCard.tsx', 'src/domain/zam.ts'];
parts.zam = { seed: 'wa', async run(c) {
  const { p, page, s, ev, go, right, shown, sh } = c;
  let G = 'Зам и дела'; const code = ['src/features/todo/TodoPage.tsx', 'src/features/todo/DayRow.tsx'];
  await ev(scene, { debts: true });
  const Z = [...SIDE, ['[data-zam-after="rest"]', 'pc-todo'], ['[data-zam-after="add"]', 'pc-todo-new'], ['[data-zam-notify]', 'pc-notify']];
  await s('pc-zam', 'Зам: главное сейчас', G, { code: ZAM, fit: true, links: Z }, async () => { await go('#/todo', 3000); await go('#/todo', 3200); });
  const L = [...SIDE, ['[data-todo-add]', 'pc-todo-new'], ['[data-day-more]', 'pc-todo-more']];
  await s('pc-todo', 'Все дела', G, { code, fit: true, links: L }, () => go('#/todo/all', 2800));
  await s('pc-todo-row-open', 'Дело раскрыто', G, { code, fit: true, links: L }, async () => { await go('#/todo/all', 2400); await page.locator('[data-day-row]').first().click(); await p.wait(1200); });
  await s('pc-todo-menu', 'Правая кнопка на деле', G, { code: [...code, 'src/ui/desk.tsx'], links: [['[data-mg="later"]', 'pc-todo-snooze']] }, async () => { await go('#/todo/all', 2400); await right(page.locator('[data-day-row]').nth(1), 0.6, 0.5); await mark(c, { 'Потом': 'later' }); });
  await s('pc-todo-snooze', 'Отложить дело', G, { code: 'src/features/zam/actions.tsx', links: X('pc-todo') }, async () => { await go('#/todo/all', 2400); await right(page.locator('[data-day-row]').nth(1), 0.6, 0.5); await page.getByRole('menuitem', { name: 'Потом' }).first().click(); await page.locator('[data-today-snooze-sheet]').waitFor(); await p.wait(800); });
  await s('pc-todo-more', '«⋯» всех дел', G, { code, links: [['[data-todo-notify]', 'pc-notify'], ['[data-today-remind]', 'pc-reminder']] }, async () => { await go('#/todo/all', 2400); await page.locator('[data-day-more]').click(); await page.locator('[data-todo-notify]').waitFor(); await p.wait(500); });
  await s('pc-todo-new', 'Новое дело', G, { code: 'src/features/todo/TodoSheet.tsx', links: X('pc-todo') }, async () => { await go('#/todo/all', 2400); await page.locator('[data-todo-add]').first().click(); await page.locator('[data-todo-sheet]').waitFor(); await p.wait(500); await sh('[data-todo-text]').fill('Забрать фары у Al Quoz'); await sh('[data-todo-when]').nth(1).click().catch(() => 0); await p.wait(600); });
  await s('pc-todo-sheet', 'Дело из чата', G, { code: 'src/features/todo/TodoSheet.tsx', links: [...X('pc-todo'), ['[data-todo-open-chat]', 'pc-wa-chat']] }, async () => { await go('#/todo/all', 2400); await right(page.locator('[data-day-row]').filter({ hasText: /Анн|Sportage/ }).first(), 0.6, 0.4); await page.getByRole('menuitem', { name: 'Изменить' }).first().click(); await page.locator('[data-todo-sheet]').waitFor(); await p.wait(900); });
  G = 'Уведомления'; const N = ['src/features/notify/NotifyPage.tsx'];
  await s('pc-notify', 'Уведомления', G, { code: N, fit: true, max: 2400, links: [...SIDE, ['.list-row:has([data-rule])', 'pc-notify-rule'], ['.list-row:has([data-reminder-new])', 'pc-reminder']] }, () => go('#/notify', 2200));
  await s('pc-notify-rule', 'Когда напоминать', G, { code: N, links: X('pc-notify') }, async () => { await go('#/notify', 1600); await page.locator('[data-rule]').first().click(); await page.locator('[data-rule-sheet]').waitFor(); await p.wait(900); });
  await s('pc-reminder', 'Напоминание', G, { code: 'src/features/notify/ReminderSheet.tsx', links: X('pc-notify') }, async () => { await go('#/notify', 1600); await page.locator('.list-row').filter({ hasText: 'аренду' }).first().click(); await page.locator('[data-reminder-sheet]').waitFor(); await p.wait(900); });
  void shown;
} };
parts.calm = { seed: 'wa', async run(c) {
  const { s, ev, go } = c;
  await ev(async () => { for (const x of window.__wa.chats) { if (x.last) x.last = { ...x.last, me: true }; x.unread = 0; } });
  await ev(scene, { none: true });
  await ev(async () => { const zam = await import('/src/services/zam.ts'); const { db } = await import('/src/db/db.ts'); await db.reminders.bulkPut([{ id: 'r-comp', text: 'Проверить давление компрессора', at: new Date(Date.now() + 13 * 3600e3).toISOString(), repeat: 'week', createdAt: new Date(Date.now() - 864e5).toISOString() }]);
    const { snooze } = await import('/src/ui/todaySnooze.ts'); for (let i = 0; i < 3; i++) { snooze(zam.zamNow().stories.flatMap((x) => [...x.tasks.map((t) => t.key), ...x.news.map((n) => 'news:' + n.key)]), 'tomorrow'); await zam.refreshZam(); } });
  await s('pc-zam-calm', 'Зам: всё спокойно', 'Зам и дела', { code: ZAM, links: [...SIDE, ['[data-zam-after="rest"]', 'pc-todo'], ['[data-zam-after="add"]', 'pc-todo-new'], ['[data-zam-notify]', 'pc-notify']] }, () => go('#/todo', 3500));
} };
