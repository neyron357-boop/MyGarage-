/* The chats' and the money's own new boards of the PC, and the notifications with the garage's server connected. */
const W = 'src/features/whatsapp/';
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, content-type, x-device', 'access-control-allow-methods': '*' };
/** The made-up server answers what the screen asks; the browser says that this device takes notifications. */
exports.served = (b) => ({ newContext: async (o) => {
  const x = await b.newContext(o);
  await x.route('**/garage.example.ts.net/**', (r) => {
    const u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H, body: '' });
    const body = u.includes('/api/push/key') ? '{"key":"AAECAwQFBgcICQ","subscribed":true}' : u.includes('/api/ai/status') ? '{"ok":true,"on":true}' : null;
    return body ? r.fulfill({ status: 200, contentType: 'application/json', headers: H, body }) : undefined;
  });
  await x.addInitScript(() => {
    try { Object.defineProperty(Notification, 'permission', { get: () => 'granted', configurable: true }); } catch { /* as it is */ }
    const key = Uint8Array.from({ length: 10 }, (_, i) => i).buffer;
    const reg = { pushManager: { getSubscription: async () => ({ options: { applicationServerKey: key }, toJSON: () => ({}), unsubscribe: async () => true }) }, addEventListener() {}, update: async () => {}, scope: '/' };
    try { navigator.serviceWorker.getRegistration = async () => reg; } catch { /* none */ }
  });
  return x;
} });
exports.connect = async (c) => c.ev(async () => {
  const m = await import('/src/services/sync/config.ts'); const at = new Date(Date.now() - 40_000).toISOString();
  const st = { cursor: 18240, pushedT: Date.now() + 9e8, initialDone: true, mediaScanned: true, lastAt: at, live: true, busy: false, pending: 0, uploaded: 3418, freedBytes: 1_940_000_000, main: { id: 'dev-1', name: 'iPhone' }, lastError: undefined };
  window.__hold = () => m.setSyncState(st, false);
  m.setSyncConfig({ url: 'https://garage.example.ts.net', token: 'made-up', deviceId: 'dev-2', deviceName: 'ПК мастерской', pairedAt: at }); window.__hold(); window.__t = setInterval(window.__hold, 60);
});
exports.parts = ({ X, SIDE }) => ({
  write2: { seed: 'wa', async run(c) {
    const { p, page, s, ev } = c; const h = await require('./cap-pc2-pwa.cjs').wa(c);
    const G = 'Написать и приложить';
    await s('pc-wa-quick-replies', 'Быстрые ответы над полем', G, { code: [W + 'QuickReplies.tsx', 'src/services/quickReplies.ts'], links: [['[data-wa-plus]', 'pc-wa-plus'], ['[data-wa-emoji]', 'pc-wa-emoji'], ['[data-wa-mic]', 'pc-wa-recording'], ['[data-wa-head]', 'pc-wa-info'], ['[data-wa-quick-reply]', 'pc-wa-chat']] }, async () => {
      await ev(() => { const x = (text, n) => ({ text, n, chats: Math.ceil(n / 2), t: Date.now() - 864e5, after: [], score: n }); localStorage.setItem('mygarage.quickReplies', JSON.stringify({ at: Date.now(), folders: { customers: [x('Ok', 40), x('Thank you', 31), x('Ready today evening', 22), x('Send me the location please', 18), x('Welcome', 15)], suppliers: [x('Price please', 20)], personal: [], work: [x('Ok', 12)] } })); });
      await h.open(p.C, 1800); await page.locator('[data-wa-quick-replies]').waitFor(); await h.end(); await p.wait(700);
    });
    await ev(() => localStorage.removeItem('mygarage.quickReplies'));
    await ev(async () => { const { db } = await import('/src/db/db.ts'); const im = await fetch('/cars/toyota-hilux.jpg').then((r) => r.blob()).then(createImageBitmap); const c = Object.assign(document.createElement('canvas'), { width: 800, height: 450 }); c.getContext('2d').drawImage(im, 0, 0, im.width, im.width * 0.5625 > im.height ? im.height : im.width * 0.5625, 0, 0, 800, 450); await db.settings.update('main', { name: 'MY GARAGE LLC', address: 'Al Quoz Industrial Area 3, Dubai, U.A.E.', place: { point: { lat: 25.2712, lng: 55.3921 }, landmarks: 'Next to the tyre shop, behind the petrol station', photo: c.toDataURL('image/jpeg', 0.85) } }); });
    await s('pc-wa-place', 'Отправить локацию', G, { code: [W + 'GaragePlace.tsx', 'src/domain/garagePlace.ts'], sheet: true, links: [...X('pc-wa-chat'), ['[data-wa-place-send]', 'pc-wa-chat']] }, async () => { await h.open(p.C); await page.locator('[data-wa-field]').last().click(); await page.keyboard.type('/'); await page.locator('[data-wa-slash-place]').click(); await page.locator('[data-wa-place-send]').waitFor(); await p.wait(1200); });
    await c.shut(); await page.locator('[data-wa-field]').last().fill('').catch(() => 0);
    await s('pc-wa-draw', 'Отметить на фото', 'Сообщения', { code: ['src/ui/PhotoDraw.tsx'], links: [['[data-draw-send]', 'pc-wa-chat']] }, async () => {
      await h.open(p.C); await page.locator('.wa-pic-open').first().click(); await page.locator('.viewer').waitFor(); await p.wait(1600);
      await page.locator('[data-photo-draw-open]').first().click(); await page.locator('[data-photo-draw]').waitFor(); await p.wait(1200);
      const b = await page.locator('[data-draw-canvas]').first().boundingBox();
      await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.55); await page.mouse.down(); for (let i = 0; i <= 30; i++) await page.mouse.move(b.x + b.width * (0.55 + 0.15 * Math.cos((i / 30) * 6.5)), b.y + b.height * (0.55 + 0.2 * Math.sin((i / 30) * 6.5))); await page.mouse.up(); await page.mouse.move(4, 450); await p.wait(700);
    });
  } },
  loose: { seed: 'money', async run(c) {
    const { p, page, s, go } = c;
    await go('#/money/tracker', 2200);
    await s('pc-money-tracker-loose', 'Чеки без заказа', 'Money Tracker: окна', { sheet: true, links: [...X('pc-money-tracker'), ['.mantine-Modal-content .list-row', 'pc-money-tracker-op']], code: 'src/features/money/tracker/Loose.tsx' }, async () => { await page.locator('[data-fin-profit-check="loose"]').first().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(1000); });
  } },
  none: { seed: 'base', async run(c) {
    const { p, page, s, go } = c;
    await go('#/customers', 1600);
    await s('pc-customers-none', 'Клиент не нашёлся', 'Клиенты и машины', { code: ['src/features/customers/CustomersPage.tsx', 'src/ui/DataTable.tsx'], links: [...SIDE, ['[aria-label="Клиент"]', 'pc-customer-new']] }, async () => { await page.locator('.search-field input').locator('visible=true').first().fill('Volkov'); await p.wait(900); });
  } },
});
