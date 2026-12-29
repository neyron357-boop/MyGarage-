/* The garage's WhatsApp joined to its server; what goes by itself. */
module.exports = ({ X }) => ({
  async setup({ p, page, ev, s, shut, sh, C }) {
    const R = 'Подключение';
    const code = ['WaSetupPage.tsx'];
    const { req } = require('./lib.cjs');
    const qr = await req('qrcode').toDataURL('https://example.com/made-up-link-of-the-demo-garage-7Hk2Qp93Lm', { margin: 1, width: 560 });
    const phase = (patch) => ev(async (x) => { Object.assign(window.__wa.state, x); const m = await import('/src/services/whatsapp.ts'); await m.refreshWa(); }, patch);
    const L = [['.nav-back', 'phone-wa'], ['.list-row:has([data-wa-auto-link])', 'phone-wa-auto'], ['.list-row:has([data-wa-unlink])', 'phone-wa-unlink']];
    await s('phone-wa-setup', 'WhatsApp мастерской', R, { code: [...code, 'WaExport.tsx'], fit: true, links: L }, async () => { await phase({ web: '2.3000.1030', chats: 412 }); await p.go('#/whatsapp/setup', 1800); });
    await s('phone-wa-unlink', 'Отвязать?', R, { code, links: [['.mantine-Modal-content button:last-of-type', 'phone-wa-setup']] }, async () => { await p.scrollBy('end'); await p.wait(300); await p.sel('[data-wa-unlink]').first().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(800); });
    await s('phone-wa-export', 'Чаты из телефона', R, { code: ['WaExport.tsx', 'src/services/waExport.ts'], links: X('phone-wa-setup') }, async () => {
      const line = (d, h, who, text) => `[${d}, ${h}:15] ${who}: ${text}`;
      const file = (name, who, n) => ({ name: `WhatsApp Chat - ${name}.txt`, mimeType: 'text/plain', buffer: Buffer.from(Array.from({ length: n }, (_, i) => line(`${String((i % 27) + 1).padStart(2, '0')}/${String((i % 11) + 1).padStart(2, '0')}/2025`, String(9 + (i % 9)).padStart(2, '0') + ':' + String((i * 7) % 60).padStart(2, '0'), i % 2 ? who : 'Garage', i % 2 ? '350 available' : 'Toyota Camry 2019 brake pads price please')).join('\n')) });
      await p.sel('[data-wa-export-input]').first().setInputFiles([file('Al Quoz Auto Parts', 'Al Quoz', 640), file('Korea Gate Auto Parts', 'Korea Gate', 212), file('Hassan Parts', 'Hassan', 88)]);
      await page.locator('[data-wa-export-row]').first().waitFor(); await p.wait(900);
    });
    await s('phone-wa-setup-code', 'Привязать кодом', R, { code, links: [['.nav-back', 'phone-wa'], ['[data-wa-linking] .scroll-tabs button:first-of-type', 'phone-wa-setup-qr']] }, async () => { await phase({ phase: 'qr', linked: false, me: null, qr, code: 'K7QXM4PT', qrAt: Date.now() }); await p.go('#/', 400); await p.go('#/whatsapp/setup', 1400); await p.scrollBy('top'); await p.wait(500); });
    await s('phone-wa-setup-qr', 'Привязать по QR', R, { code, keep: true, links: [['.nav-back', 'phone-wa'], ['[data-wa-linking] .scroll-tabs button:last-of-type', 'phone-wa-setup-code']] }, async () => { await p.sel('[data-wa-linking] .scroll-tabs button').first().click(); await p.sel('[data-wa-qr]').waitFor(); await p.wait(800); });
    await s('phone-wa-off', 'WhatsApp не привязан', R, { code: ['WhatsAppPage.tsx'], links: [['[data-wa-gate="link"]', 'phone-wa-setup-code'], ['[data-zam-corner]', 'phone-zam']] }, async () => { await phase({ phase: 'off', qr: '', code: '', on: false }); await p.go('#/', 400); await p.go('#/whatsapp', 1400); });
    await s('phone-wa-starting', 'WhatsApp запускается', R, { code: ['WhatsAppPage.tsx'], links: [['[data-zam-corner]', 'phone-zam']] }, async () => { await phase({ phase: 'loading', linked: true, loading: 64, on: true, me: { id: 'x', phone: '971500000001', name: 'Garage' } }); await p.go('#/', 400); await p.go('#/whatsapp', 1400); });
    await s('phone-wa-stale', 'Нет связи: список сохранён', R, { code: ['WhatsAppPage.tsx'], links: [['.wa-in-folder .list-row', 'phone-wa-chat']] }, async () => {
      await phase({ phase: 'ready', loading: 100 }); await p.go('#/whatsapp', 1200);
      await ev(async () => { const m = await import('/src/services/whatsapp.ts'); await m.loadChats(true); window.__wa.down = true; await m.loadChats(true); await m.refreshWa(); });
      await p.wait(1000);
    });
    await s('phone-wa-no-server', 'Сервер не подключён', R, { code: ['WhatsAppPage.tsx'], links: [['[data-wa-gate="server"]', 'phone-settings']] }, async () => { await ev(async () => { window.__wa.down = false; const m = await import('/src/services/whatsapp.ts'); m.setWaTransport(undefined); }); await p.go('#/', 500); await p.go('#/whatsapp', 1300); });
  },
  async auto({ p, page, ev, s, shut, sh }) {
    const R = 'Что уходит само';
    const code = ['WaAutoPage.tsx', 'src/services/waAuto.ts', 'src/domain/waSelf.ts'];
    const TABS = [['.wa-auto > .scroll-tabs [data-tab="send"]', 'phone-wa-auto'], ['.wa-auto > .scroll-tabs [data-tab="read"]', 'phone-wa-auto-read'], ['.wa-auto > .scroll-tabs [data-tab="suppliers"]', 'phone-wa-auto-suppliers'], ['.nav-back', 'phone-wa-setup']];
    await ev(async () => {
      const a = await import('/src/services/waAuto.ts'); const { SELF_SIGN } = await import('/src/services/waSelf.ts'); const w = window.__wa;
      await a.saveWaAuto('boss', { to: w.boss, on: true, estimate: false, invoice: true, payment: true, income: true, expense: true, daily: true });
      await a.setSelfMode('boss.expense', 'self'); await a.setSelfRule('boss.expense', { wait: 5, over: 100000 });
      await a.setSelfMode('boss.payment', 'self'); await a.setSelfMode('boss.daily', 'self'); await a.setSelfMode('remind.booking', 'self'); await a.setSelfMode('wash.on', 'self');
      const { db } = await import('/src/db/db.ts'); const c = (await db.customers.toArray()).find((x) => x.companyName === 'Desert Logistics LLC'); await db.customers.update(c.id, { waGroup: { chat: '120363000000000002@g.us', name: 'Desert Logistics — cars' } });
      const now = Date.now(), min = 60e3;
      w.outbox = [
        { key: 'boss:expense:e9', state: 'failed', at: now - 12 * min, title: SELF_SIGN + 'Omar', error: 'WhatsApp не ответил' },
        { key: 'boss:payment:p3', state: 'queued', at: now - min, after: now + 2 * min, title: SELF_SIGN + 'Omar' },
        { key: 'remind:booking:c1:x', state: 'queued', at: now - 5 * min, after: now + 14 * 60 * min, title: SELF_SIGN + 'Ahmed Al Mansoori' },
        { key: 'work:agreed:o2', state: 'sent', at: now - 34 * min, title: 'Garage team' },
        { key: 'boss:expense:e8', state: 'sent', at: now - 55 * min, title: SELF_SIGN + 'Omar' },
        { key: 'wash:on:o4', state: 'sent', at: now - 130 * min, title: SELF_SIGN + 'Spark Car Wash' },
      ];
    });
    await s('phone-wa-auto', 'Автоотправка', R, { code, fit: true, max: 3200, links: [...TABS, ['.list-row:has([data-wa-op="boss.expense"])', 'phone-wa-auto-op'], ['.list-row:has([data-wa-content="boss"])', 'phone-wa-auto-content'], ['.list-row:has([data-wa-content="remind"])', 'phone-wa-auto-hours'], ['.list-row:has([data-wa-target])', 'phone-wa-auto-chat']] }, async () => { await p.go('#/whatsapp/auto', 1900); });
    await s('phone-wa-auto-op', 'Расходы владельцу: сами', R, { code, h: 1000, links: X('phone-wa-auto') }, async () => { await p.sel('[data-wa-op="boss.expense"]').first().click(); await page.locator('[data-wa-op-sheet]').waitFor(); await p.wait(1100); });
    await s('phone-wa-auto-op-ask', 'Инвойс владельцу: с проверкой', R, { code, links: X('phone-wa-auto') }, async () => { await p.sel('[data-wa-op="boss.invoice"]').first().click(); await page.locator('[data-wa-op-sheet]').waitFor(); await p.wait(1100); });
    await s('phone-wa-auto-content', 'Что в сообщении', R, { code, h: 920, links: X('phone-wa-auto') }, async () => { await p.sel('[data-wa-content="work"]').first().click(); await page.locator('[data-wa-content-sheet]').waitFor(); await p.wait(1000); });
    await s('phone-wa-auto-hours', 'Когда писать клиентам', R, { code, links: X('phone-wa-auto') }, async () => { await p.sel('[data-wa-content="remind"]').first().click(); await page.locator('[data-wa-content-sheet]').waitFor(); await p.wait(1000); });
    await s('phone-wa-auto-chat', 'Кому уходит', R, { code: ['ChatPicker.tsx', 'WaAutoPage.tsx'], links: X('phone-wa-auto') }, async () => { await p.sel('[data-wa-target="work"]').first().click(); await page.locator('[data-chat-picker]').waitFor(); await p.wait(1000); });
    await s('phone-wa-auto-read', 'Что ИИ читает в чатах', R, { code, fit: true, links: TABS }, async () => { await p.go('#/whatsapp/auto?tab=read', 1300); });
    await s('phone-wa-auto-suppliers', 'Заявки: как спрашивать', R, { code, fit: true, links: TABS }, async () => { await p.go('#/whatsapp/auto?tab=suppliers', 1300); });
  },
});
