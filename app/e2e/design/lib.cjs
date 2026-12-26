/* The capture's harness: the scene of e2e/walook.cjs (a made-up garage) and one call that takes a screen. */
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const APP = require('path').join(__dirname, '../..').replace(/\\/g, '/');
process.env.BASE_URL ||= 'http://localhost:5231/';
const req = createRequire(APP + '/package.json');
const walook = req('./e2e/walook.cjs');
const HERE = __dirname;
const RAW = process.env.RAW || path.join(HERE, 'raw');
fs.mkdirSync(RAW, { recursive: true });
const SER = () => fs.readFileSync(path.join(HERE, 'serialize.js'), 'utf8');

/** The demo's drawing of a car (by its paint) → a crop of the model's own photo, at once: the module is served changed, to this browser only. */
const STOCK = `
const __stock = (color) => ({ silver: 'nissan-patrol', white: 'toyota-camry', red: 'kia-sportage', blue: 'honda-accord', black: 'lexus-rx', pickup: 'toyota-hilux' })[__hue(color)];
const __hue = (c) => { const m = /^#(..)(..)(..)$/.exec(c); if (!m) return 'white'; if (c === '#fafafa') return 'pickup'; const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16)); const max = Math.max(r, g, b), min = Math.min(r, g, b); if (max - min > 45) return max === r ? 'red' : 'blue'; return max > 235 ? 'white' : max < 90 ? 'black' : 'silver'; };
const __im = {};
const __cuts = { front: [1, 0.5, 0.5], front_left: [1, 0.5, 0.5], front_right: [1.25, 0.1, 0.5], left: [1.5, 0.2, 0.6], right: [1.5, 0.9, 0.6], rear: [1.7, 1, 0.5], rear_left: [1.6, 0.8, 0.7], rear_right: [1.4, 0.7, 0.4], dashboard: [3, 0.35, 0.35] };
export async function demoPhoto(slot, color) {
  const f = __stock(color);
  const im = await (__im[f] ??= fetch('/cars/' + f + '.jpg').then((r) => r.blob()).then(createImageBitmap));
  const [zoom, dx, dy] = __cuts[slot] ?? [1.2, 0.5, 0.6];
  const c = Object.assign(document.createElement('canvas'), { width: 960, height: 720 });
  const s = Math.max(960 / im.width, 720 / im.height) * zoom;
  c.getContext('2d').drawImage(im, (960 - im.width * s) * dx, (720 - im.height * s) * dy, im.width * s, im.height * s);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
}
function __drawn(`;
const dressed = (browser) => ({
  newContext: async (o) => {
    const c = await browser.newContext(o);
    await c.route('**/src/services/demoPhotos.ts*', async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, body: (await res.text()).replace(/export function demoPhoto\(/, () => STOCK) });
    });
    // the company's white Hilux is not the white Camry
    await c.route('**/src/services/demo.ts*', async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, body: (await res.text()).replace(/(intake\(debt\.id, )"#f4f5f7"/, '$1"#fafafa"') });
    });
    return c;
  },
});

/** The demo's drawn cars → the photos of their models (public/cars), each angle a crop of its own. */
async function dress(page) {
  const n = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { stockCarFile } = await import('/src/domain/stockCars.ts');
    const cuts = { front: [1, 0.5, 0.5], front_left: [1, 0.5, 0.5], front_right: [1.25, 0.1, 0.5], left: [1.5, 0.2, 0.6], right: [1.5, 0.9, 0.6], rear: [1.7, 1, 0.5], rear_left: [1.6, 0.8, 0.7], rear_right: [1.4, 0.7, 0.4], dashboard: [3, 0.35, 0.35] };
    const [orders, vehicles, inspections, media, blobs] = await Promise.all(['orders', 'vehicles', 'inspections', 'media', 'mediaBlobs'].map((t) => db.table(t).toArray()));
    const V = new Map(vehicles.map((v) => [v.id, v]));
    const O = new Map(orders.map((o) => [o.id, o]));
    const I = new Map(inspections.map((i) => [i.id, i]));
    const M = new Map(media.map((m) => [m.id, m]));
    let k = 0;
    const im = {};
    for (const b of blobs) {
      const m = M.get(b.id);
      const o = O.get(m?.ownerId) ?? O.get(I.get(m?.ownerId)?.orderId);
      const v = o && V.get(o.vehicleId);
      const f = v && stockCarFile(v.make, v.model);
      if (!f || !b.blob || !/image/.test(b.blob.type) || /sign/.test(JSON.stringify(m))) continue;
      im[f] ??= await fetch('/cars/' + f + '.jpg').then((r) => r.blob()).then(createImageBitmap);
      const slot = m.slot ?? m.kind ?? '';
      const [zoom, dx, dy] = cuts[slot] ?? [1 + (k % 5) * 0.3, (k % 3) / 2, 0.6];
      const draw = async (w, h) => {
        const c = new OffscreenCanvas(w, h);
        const s = Math.max(w / im[f].width, h / im[f].height) * zoom;
        c.getContext('2d').drawImage(im[f], (w - im[f].width * s) * dx, (h - im[f].height * s) * dy, im[f].width * s, im[f].height * s);
        return c.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
      };
      const next = { ...b, blob: await draw(1200, 900) };
      for (const key of Object.keys(b)) if (key !== 'blob' && b[key] instanceof Blob) next[key] = await draw(480, 360);
      await db.mediaBlobs.put(next);
      k++;
    }
    return { k, slots: [...new Set(media.map((m) => m.slot ?? m.kind))], keys: Object.keys(blobs[0] ?? {}) };
  });
  if (!n.k) console.log('dress: nothing', JSON.stringify(n));
  return n;
}

/** Where the bars lead (the prototype's links that every screen has). */
const BARS = {
  phone: [['.tab-bar button:nth-of-type(1)', 'phone-board'], ['.tab-bar button:nth-of-type(2)', 'phone-money'], ['.tab-bar button:nth-of-type(3)', 'phone-wa']],
  desk: [['.desk-brand', 'pc-board'], ['.desk-search-btn', 'pc-palette'], ...[['#/', 'pc-board'], ['#/customers', 'pc-customers'], ['#/service', 'pc-service'], ['#/warranties', 'pc-warranties'], ['#/docs', 'pc-docs'], ['#/diagnostics', 'pc-diagnostics'], ['#/parts', 'pc-parts'], ['#/parts?tab=suppliers', 'pc-suppliers'], ['#/whatsapp', 'pc-wa'], ['#/money', 'pc-money'], ['#/notify', 'pc-notify'], ['#/settings', 'pc-settings']].map(([h, n]) => [`a.desk-nav-item[href="${h}"]`, n]), ['.desk-side .zam-side', 'pc-zam']],
};
/** A page whose dark theme is @media (prefers-color-scheme) — the owner's app, the customer's page: the media rules are switched by hand. */
async function mediaTheme(page) {
  await page.evaluate(() => {
    const dark = [], light = [];
    const walk = (rules) => { for (const r of rules) { if (r.media && /prefers-color-scheme/.test(r.media.mediaText)) (/dark/.test(r.media.mediaText) ? dark : light).push([r.media, r.media.mediaText]); if (r.cssRules) walk(r.cssRules); } };
    for (const s of document.styleSheets) try { walk(s.cssRules); } catch {}
    window.__mgFlip = (t) => {
      const set = (list, on) => { for (const [m, was] of list) m.mediaText = on ? was.replace(/\(prefers-color-scheme:\s*\w+\)/g, '(min-width: 0px)') : 'not all'; };
      set(dark, t === 'dark');
      set(light, t !== 'dark');
      document.documentElement.style.colorScheme = t;
      void document.body.offsetHeight;
    };
    window.__mgFlip('light');
  });
}

/** A page of the scene. where: 'phone' | 'desk'. */
async function open(browser, where) {
  const s = await walook.setup(dressed(browser), where, 'light');
  const { page } = s;
  if (where === 'desk') await page.addStyleTag({ content: 'html.desk{scrollbar-gutter:auto!important;--desk-sb:0px!important}*::-webkit-scrollbar{width:0!important;height:0!important}' });
  return { ...s, ...taker(page, where) };
}

/** The hands over any page: sel, sheet, close, snap. */
function taker(page, where) {
  const top = (sel) => page.locator(where === 'phone' ? `.screen[data-role="top"] ${sel}` : sel);
  const sheet = () => page.locator('.mantine-Modal-content').last();
  const close = async () => {
    for (let i = 0; i < 4 && (await page.locator('.mantine-Modal-content, .mantine-Menu-dropdown, .mantine-Popover-dropdown').count()); i++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(450);
    }
  };
  /**
   * Takes the screen as it stands.
   *   title — its name on the canvas; group — its row; links — [[selector, artboard]]; fit — the frame as tall as what is on it (up to max)
   */
  const snap = async (name, { title, group, links = [], fit = false, h = 0, max = 2400, code = '', note = '', toasts = false } = {}) => {
    const size = page.viewportSize();
    if (h) { await page.setViewportSize({ width: size.width, height: h }); await page.waitForTimeout(700); }
    if (fit) {
      const need = await page.evaluate((phone) => {
        const el = phone ? document.querySelector('.screen[data-role="top"] .screen-scroll') : document.querySelector('.desk-main .screen-scroll, .page-shell, main') || document.scrollingElement;
        const doc = document.scrollingElement;
        const a = el ? el.scrollHeight - el.clientHeight : 0;
        const b = doc.scrollHeight - doc.clientHeight;
        return Math.max(a, b, 0);
      }, where === 'phone');
      if (need > 0) {
        await page.setViewportSize({ width: size.width, height: Math.min(max, size.height + need) });
        await page.waitForTimeout(700);
      }
    }
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline === document.timeline && Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => Promise.race([a.finished.catch(() => 0), new Promise((r) => setTimeout(r, 1500))])))).catch(() => 0);
    // a check looks at the living screen in the place of the capture (e2e/v1243.cjs)
    if (process.env.SNAP_HOOK) { const seen = await require(process.env.SNAP_HOOK)(page, name, { raw: RAW }); if (fit || h) await page.setViewportSize(size); return seen; }
    await page.evaluate(SER().replace(toasts ? '.mantine-Notifications-root, ' : '\u0000', ''));
    const v = page.viewportSize();
    const raw = await page.evaluate((o) => window.__mgSnap(o), { links: [...links, ...(BARS[where] || [])].filter(([, n]) => n !== name) });
    const still = await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;caret-color:transparent!important}' });
    await page.screenshot({ path: `${RAW}/${name}.light.png` });
    await page.evaluate(() => (window.__mgFlip || ((t) => document.documentElement.setAttribute('data-mantine-color-scheme', t)))('dark'));
    await page.waitForTimeout(120);
    await page.screenshot({ path: `${RAW}/${name}.dark.png` });
    await page.evaluate(() => (window.__mgFlip || ((t) => document.documentElement.setAttribute('data-mantine-color-scheme', t)))('light'));
    await still.evaluate((n) => n.remove());
    raw.name = name;
    raw.title = title || name;
    raw.group = group || '';
    raw.where = where;
    raw.code = code;
    raw.note = note;
    raw.w = v.width;
    raw.h = v.height;
    fs.writeFileSync(`${RAW}/${name}.json`, JSON.stringify(raw));
    console.log(`snap ${name} ${v.width}×${v.height} nodes ${raw.count} html ${(raw.html.length / 1024) | 0}K assets ${raw.assets.length}${raw.warns.length ? ` warns ${raw.warns.length}: ${raw.warns.slice(0, 4).join(' ;; ')}` : ''}`);
    if (fit || h) await page.setViewportSize(size);
    await page.waitForTimeout(150);
    return raw;
  };
  return { sel: top, sheet, close, snap };
}
module.exports = { open, taker, mediaTheme, launch: walook.launch, APP, RAW, HERE, req };
