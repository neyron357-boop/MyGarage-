/*
 * №29 карандаша, 01/01/2027 — фото машины на весь экран, открытое с заказа. Владелец ничего не объяснил.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-01-29.cjs
 * Данные придуманы: машина с двумя визитами; её снимки сделаны из открытого фото модели (app/public/cars), номер и царапина нарисованы.
 */
const fs = require('fs');
const path = require('path');
const ICONS = path.join(__dirname, '../../../app/node_modules/@tabler/icons/icons');
const icon = (n, from = 'outline') => fs.readFileSync(path.join(ICONS, from, `${n}.svg`), 'utf8').replace(/<!--[\s\S]*?-->/, '').replace(/\n/g, '');
const I = Object.fromEntries(['camera', 'camera-plus', 'photo', 'rotate', 'rotate-clockwise', 'share-2', 'trash', 'x', 'dots', 'check', 'star', 'chevron-right', 'chevron-down', 'copy', 'pencil', 'car', 'arrows-horizontal', 'microphone', 'plus', 'brand-whatsapp', 'eye-off', 'maximize', 'arrow-back-up', 'users', 'building-store', 'history', 'circle-dashed'].map((n) => [n, icon(n)]));
I.starOn = icon('star', 'filled');
let job = '';

/** The demo's own photo of the car: the model's open picture (public/cars), framed as a phone held upright frames it; a drawn plate. */
async function shot(kind = 'now') {
  const img = new Image();
  img.src = '/cars/mitsubishi-lancer.jpg';
  await img.decode();
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const crop = (x, y, w, h, W, H) => { c.width = W; c.height = H; g.imageSmoothingQuality = 'high'; g.drawImage(img, x, y, w, h, 0, 0, W, H); };
  if (kind === 'now' || kind === 'then') {
    const W = 1080, H = 1440, X = 236, k = W / 484, top = 70, end = top + 450 * k;
    c.width = W; c.height = H; g.imageSmoothingQuality = 'high';
    // the ground goes on under the picture: its own grey with a grain
    const road = g.createLinearGradient(0, end - 90, 0, H); road.addColorStop(0, '#3b3c3e'); road.addColorStop(0.35, '#55575a'); road.addColorStop(1, '#5d5f62'); g.fillStyle = road; g.fillRect(0, 0, W, H);
    const d = g.getImageData(0, Math.floor(end) - 120, W, H - Math.floor(end) + 120); let seed = 7;
    for (let i = 0; i < d.data.length; i += 4) { seed = (seed * 16807) % 2147483647; const n = ((seed % 1000) / 1000 - 0.5) * 46; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; }
    g.putImageData(d, 0, Math.floor(end) - 120); g.save(); g.filter = 'blur(1.6px)'; g.drawImage(c, 0, end - 120, W, H - end + 120, 0, end - 120, W, H - end + 120); g.restore();
    const pic = document.createElement('canvas'); pic.width = W; pic.height = Math.round(450 * k); const q = pic.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(img, X, 0, 484, 450, 0, 0, W, pic.height);
    q.globalCompositeOperation = 'destination-out'; const f = q.createLinearGradient(0, pic.height - 110, 0, pic.height); f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, 'rgba(0,0,0,1)'); q.fillStyle = f; q.fillRect(0, pic.height - 110, W, 110);
    const f2 = q.createLinearGradient(0, 0, 0, 60); f2.addColorStop(0, 'rgba(0,0,0,1)'); f2.addColorStop(1, 'rgba(0,0,0,0)'); q.fillStyle = f2; q.fillRect(0, 0, W, 60);
    const sky = g.createLinearGradient(0, 0, 0, top + 70); sky.addColorStop(0, '#d5dade'); sky.addColorStop(1, '#c3c6c6'); g.fillStyle = sky; g.fillRect(0, 0, W, top + 70);
    g.drawImage(pic, 0, top);
    const at = (x, y) => [(x - X) * k, y * k + top];
    // the plate: its four corners on the bumper
    const [ax, ay] = at(588, 362), [bx, by] = at(676, 335), [dx, dy] = at(589, 384);
    g.save(); g.transform((bx - ax) / 200, (by - ay) / 200, (dx - ax) / 48, (dy - ay) / 48, ax, ay);
    g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 200, 48); g.strokeStyle = '#555'; g.lineWidth = 2; g.strokeRect(0, 0, 200, 48);
    g.fillStyle = '#16181c'; g.font = '700 38px Inter, Arial, sans-serif'; g.fillText('30517', 74, 38); g.font = '700 22px Inter, Arial, sans-serif'; g.fillText('K', 26, 41); g.font = '700 13px Inter, Arial, sans-serif'; g.fillText('DUBAI', 12, 19); g.restore();
    if (kind === 'now') { g.lineCap = 'round'; const p = ([x0, y0, x1, y1, x2, y2], w, s) => { g.strokeStyle = s; g.lineWidth = w; g.beginPath(); g.moveTo(...at(x0, y0)); g.quadraticCurveTo(...at(x1, y1), ...at(x2, y2)); g.stroke(); }; p([418, 331, 446, 322, 482, 324], 5, 'rgba(226,229,231,.8)'); p([424, 337, 452, 331, 474, 333], 3, 'rgba(226,229,231,.7)'); p([430, 343, 448, 340, 462, 340], 2, 'rgba(226,229,231,.55)'); p([421, 333, 448, 325, 478, 327], 2, 'rgba(30,31,33,.5)'); }
    else { g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgba(255,240,216,1)'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; }
  }
  if (kind === 'wheel') crop(262, 262, 160, 160, 640, 640);
  if (kind === 'light') crop(410, 205, 160, 160, 640, 640);
  if (kind === 'rear') crop(0, 110, 190, 190, 640, 640);
  if (kind === 'side') crop(20, 60, 330, 330, 800, 800);
  if (kind === 'front') crop(430, 150, 284, 284, 800, 800);
  if (kind === 'scratch') { const u = await window.shot('now'); const i2 = new Image(); i2.src = u; await i2.decode(); c.width = c.height = 640; g.drawImage(i2, 330, 660, 330, 330, 0, 0, 640, 640); }
  return c.toDataURL('image/jpeg', 0.9);
}

async function seed(page) {
  await page.evaluate(`window.shot = ${shot.toString()}`);
  job = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { setCover } = await import('/src/services/cover.ts');
    const { dataUrlToBlob } = await import('/src/services/media.ts');
    const who = (await db.customers.toArray()).find((c) => c.name === 'Rahul Mehta');
    const car = await createVehicle(who.id, { plate: { emirate: 'DXB', code: 'K', number: '30517' }, make: 'Mitsubishi', model: 'Lancer', year: 2014, color: 'Grey', type: 'sedan' });
    const at = (ago) => new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);
    const was = await createOrder({ customerId: who.id, vehicleId: car.id, complaint: 'Oil service', arrivedNow: true, day: at(121) });
    await setCover(car.id, dataUrlToBlob(await window.shot('then')), was.id, { takenAt: `${at(121)}T07:12:00.000Z` });
    await db.orders.update(was.id, { stage: 'closed', outcome: 'done' });
    const now = await createOrder({ customerId: who.id, vehicleId: car.id, complaint: 'Front bumper scratch', arrivedNow: true });
    await addItem(now.id, { kind: 'part', block: 'A', titleRu: 'FRONT BUMPER CLIPS', titleEn: 'FRONT BUMPER CLIPS' });
    await addItem(now.id, { kind: 'labor', block: 'A', titleRu: 'BUMPER PAINT', titleEn: 'BUMPER PAINT' });
    await setCover(car.id, dataUrlToBlob(await window.shot('now')), now.id, { takenAt: `${at(0)}T06:07:00.000Z` });
    return now.id;
  });
}

/** The job, its photo opened full screen — as the owner had it. */
async function open(page) {
  await page.evaluate(`window.shot = ${shot.toString()}`);
  await page.evaluate((x) => { window.I = x; }, I);
  await page.addStyleTag({ content: '.zam-says, .mantine-Notifications-root { display: none !important; }' });
  await page.locator('.screen[data-role="top"] button.job-cover').first().click();
  await page.locator('.viewer-img').waitFor();
}

async function tools() {
  const viewer = document.querySelector('.viewer');
  const q = (s) => viewer.querySelector(s);
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstElementChild; };
  const photos = {};
  for (const k of ['now', 'then', 'side', 'front', 'wheel', 'light', 'rear', 'scratch']) photos[k] = await window.shot(k);
  const day = (ago) => { const d = new Date(Date.now() - ago * 864e5); return [d.getUTCDate(), d.getUTCMonth() + 1].map((x) => String(x).padStart(2, '0')).join('/') + `/${d.getUTCFullYear()}`; };
  const i = window.I;
  window.V = {
    viewer, make, photos, i, today: day(0), was: day(121), screen: document.querySelector('.screen[data-role="top"]'),
    top: q('.viewer-top'), stage: q('.viewer-stage'), slide: q('.viewer-slide'), bottom: q('.viewer-bottom'), img: q('.viewer-img'), title: q('.cam-title'),
    /** What the app has at the top, without some of its buttons. */
    bare: (...drop) => { for (const d of drop) q({ turn: '.viewer-turn', share: '.viewer-side:last-child .cam-icon:last-child', close: '.viewer-side:first-child .cam-icon', title: '.cam-title' }[d])?.style.setProperty('visibility', 'hidden'); },
    foot: (html, pad = '8px 16px 22px') => { const b = q('.viewer-bottom'); b.innerHTML = ''; b.style.padding = pad; b.append(make(`<div class="v" style="width:100%">${html}</div>`)); return b.firstElementChild; },
    over: (html) => { const el = make(html); viewer.append(el); return el; },
    show: (src) => { const g = q('.viewer-img'); g.style.animation = 'none'; g.src = src; return g; },
  };
  const css = document.createElement('style');
  css.textContent = `.viewer,.viewer *{animation:none!important} .v,.v *{box-sizing:border-box} .v{font-size:16px;line-height:1.3;color:#fff;font-variant-numeric:tabular-nums} .v button,button.v{border:0;font:inherit;color:inherit;background:none;padding:0} .v svg{width:22px;height:22px;flex:none;display:block} .v img{display:block;object-fit:cover}
    .v-row{display:flex;align-items:center;gap:10px;min-width:0} .v-sp{justify-content:space-between} .v-dim{color:rgba(255,255,255,.66);font-size:13px;font-weight:400}
    .v .v-ic{width:48px;height:48px;border-radius:24px;background:rgba(255,255,255,.16);display:grid;place-items:center;flex:none} .v .v-ic[data-on]{background:#fff;color:#1c1c1e}
    .v .v-pill{height:44px;padding:0 16px;border-radius:22px;background:rgba(44,44,46,.92);display:inline-flex;align-items:center;gap:8px;font-size:15px;font-weight:600;white-space:nowrap;flex:none} .v .v-pill[data-on]{background:#fff;color:#1c1c1e}
    .v .v-main{height:52px;border-radius:26px;background:#fff;color:#1c1c1e;font-size:17px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px;padding:0 20px}
    .v-tag{position:absolute;padding:5px 11px;border-radius:14px;background:rgba(28,28,30,.86);font-size:13px;font-weight:600;white-space:nowrap}
    .v-light{color:var(--mantine-color-text)} .v-light .v-dim{color:var(--app-label-2)} .v-card{background:var(--app-card);border-radius:var(--radius-group,22px);padding:0 16px;overflow:hidden}
    .v-line{display:flex;align-items:center;gap:12px;min-height:54px;position:relative} .v-line+.v-line{border-top:.5px solid var(--app-hairline)}
    .v-light .v-ic{background:var(--app-fill)} .v-light .v-main{background:var(--mantine-color-cobalt-6);color:#fff}`;
  document.head.append(css);
}

/** Where the photo stands on the screen now (390 wide, 3 : 4). */
const FULL = { y: 0, h: 844 };

module.exports = {
  n: 29,
  title: 'Фото машины на весь экран',
  page: 'Заказ · касание фото машины',
  get route() { return job ? `/orders/${job}` : '/'; },
  el: '.viewer-img',
  seed,
  open,
  wait: 900,
  now: 'Одно фото, три белые кнопки внизу и три тёмные сверху. Самые крупные меняют фото, а открывают его, чтобы посмотреть.',
  cut: FULL,
  tools,
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня — для выводов мало. Кнопки самого просмотра в счёт не попали; числа — со всего экрана заказа.',
      items: [
        { what: 'Вкладка «Машина»', n: 5 },
        { what: 'Вкладка «История»', n: 4 },
        { what: 'Фото машины — открыть', n: 1 },
      ],
    },
    logic: [
      { bad: '«Переснять» и «Из фото» сразу стирают прежнее фото, вернуть нельзя. У «Удалить» рядом «Отменить» есть.', fix: 'Прежнее можно вернуть, или новое встаёт рядом.' },
      { bad: 'Видно только одно фото. Остальные снимки этого же заказа лежат в «Истории», пальцем вбок не листается.', fix: 'Все снимки заказа листаются здесь.' },
      { bad: 'Нового фото ещё нет — показано старое, с прошлого визита. Выдаёт его только дата, а «Удалить» убирает его и из старого заказа.', fix: 'Писать, с какого визита фото.' },
      { bad: 'Поворачивает только влево. Чтобы повернуть вправо, нужны три касания.', fix: 'Крутить в обе стороны.' },
      { bad: '«Поделиться» открывает список телефона: клиента и группу ищете сами, хотя заказ их знает.', fix: 'Клиент и группа заказа — сразу кнопками.' },
    ],
    less: ['«Из фото»: в других местах это удержание камеры.', '«Удалить» из первого ряда: нужно редко, а горит ярче всех.', 'Две белые кнопки из трёх.'],
  },
  variants: [
    {
      name: 'Одна рука', kind: 'place', pick: true, fixes: [1, 3, 4],
      what: 'Всё внизу, под большим пальцем. Камера одна: касание — снять, удержание — из фото. Удаление ушло в «…».',
      plus: 'переснял неудачно — прежнее фото возвращается одним касанием. Удержали поворот — крутит вправо.',
      dom: () => {
        const { bare, foot, i, today, title, over } = V;
        bare('close', 'turn', 'share');
        title.innerHTML = `<div class="cam-title-main">Этот визит</div><div class="cam-title-sub tnum">${today} 10:07</div>`;
        foot(`<div class="v-row v-sp"><button class="v-ic">${i.x}</button><button class="v-ic">${i.rotate}</button><button class="v-ic" style="width:68px;height:68px;border-radius:34px;background:#fff;color:#1c1c1e">${i.camera.replace('width="24"', 'width="30"')}</button><button class="v-ic">${i['share-2']}</button><button class="v-ic">${i.dots}</button></div>`, '78px 16px 24px');
        over(`<div class="v v-row v-sp" style="position:absolute;left:16px;right:16px;top:690px;height:52px;padding:0 8px 0 18px;border-radius:26px;background:rgba(28,28,30,.94);font-size:16px"><span>Фото заменено</span><button class="v-row" style="height:44px;padding:0 12px;gap:6px;font-weight:600">${i['arrow-back-up']}Вернуть</button></div>`);
      },
    },
    {
      name: 'Все снимки в ряд', kind: 'place', fixes: [1, 2], against: 'сейчас новое фото визита заменяет прежнее (v1.107). Здесь оно встаёт рядом.',
      what: 'Внизу лента всех фото визита, в конце — камера. Новый снимок встаёт рядом и ничего не стирает.',
      plus: 'звезда решает, какое фото стоит на доске и в шапке заказа: касание — и оно главное.',
      dom: () => {
        const { bare, foot, i, photos, today, title, over, top, make } = V;
        bare('turn');
        title.innerHTML = `<div class="cam-title-main">1 из 5</div><div class="cam-title-sub tnum">${today} 10:07</div>`;
        const t = (src, on) => `<span style="width:${on ? 60 : 50}px;height:${on ? 76 : 64}px;border-radius:10px;overflow:hidden;flex:none;${on ? 'box-shadow:0 0 0 2px #000,0 0 0 4px #fff;margin:0 6px 0 0' : 'opacity:.8'}"><img src="${src}" style="width:100%;height:100%"></span>`;
        foot(`<div class="v-row" style="gap:7px;height:84px;padding-left:4px">${t(photos.now, 1)}${t(photos.scratch)}${t(photos.light)}${t(photos.wheel)}${t(photos.side)}<button style="width:50px;height:64px;border-radius:10px;background:#fff;color:#1c1c1e;display:grid;place-items:center;flex:none">${i.camera}</button></div>`, '18px 16px 26px');
        over(`<div class="v" style="position:absolute;left:14px;top:624px"><button class="v-pill"><span style="color:#ffd60a">${i.starOn}</span>Главное</button></div>`);
      },
    },
    {
      name: 'Тогда и сейчас', kind: 'act', fixes: [3],
      what: 'Под фото кнопка с датой прошлого визита. Ведёте черту пальцем: слева машина тогда, справа сейчас.',
      plus: 'сразу видно, что появилось после прошлого визита: царапина, вмятина, другая фара.',
      cut: { y: 300, h: 390 },
      say: 'Прошлый визит рядом, под рукой',
      dom: () => {
        const { foot, i, over, was, title, today } = V;
        title.innerHTML = `<div class="cam-title-main">Этот визит</div><div class="cam-title-sub tnum">${today} 10:07</div>`;
        V.pill = over(`<div class="v" style="position:absolute;left:0;right:0;top:620px;display:flex;justify-content:center"><button class="v-pill" data-on>${i['arrows-horizontal']}Сравнить · ${was}</button></div>`);
        foot(`<div class="v-row" style="justify-content:center"><button class="v-pill" style="height:48px;border-radius:24px">${i.camera}Снять</button><button class="v-ic">${i.dots}</button></div>`);
      },
      steps: [{ say: 'Черта под пальцем: царапина новая', do: (page) => page.evaluate(() => {
        const { img, make, photos, was, pill, viewer, i } = V;
        pill.remove();
        const r = img.getBoundingClientRect();
        const x = 128;
        viewer.append(make(`<div class="v" style="position:absolute;left:0;top:${r.y}px;width:390px;height:${r.height}px"><div style="position:absolute;inset:0;overflow:hidden;width:${x}px"><img src="${photos.then}" style="width:390px;height:${r.height}px;max-width:none"></div><i style="position:absolute;left:${x - 1.5}px;top:0;bottom:0;width:3px;background:#fff"></i><span style="position:absolute;left:${x - 24}px;top:376px;width:48px;height:48px;border-radius:24px;background:#fff;color:#1c1c1e;display:grid;place-items:center">${i['arrows-horizontal']}</span><span class="v-tag" style="left:12px;bottom:14px">${was}</span><span class="v-tag" style="right:12px;bottom:14px">Сейчас</span></div>`));
      }) }],
    },
    {
      name: 'Старое или новое', kind: 'act', fixes: [1],
      what: 'Пересняли — видите оба фото рядом и выбираете. Ничего не пропадает, пока не выбрали.',
      plus: '«Оба» оставляет два снимка: новое станет главным, прежнее ляжет в «Историю» заказа.',
      cut: { y: 290, h: 554 },
      say: 'Фото и одна кнопка',
      dom: () => {
        const { foot, i, bare } = V;
        bare('turn');
        V.f = foot(`<div class="v-row" style="justify-content:center"><button class="v-main" style="padding:0 30px">${i.camera}Переснять</button><button class="v-ic">${i.dots}</button></div>`, '14px 16px 30px');
      },
      steps: [{ say: 'Сняли ещё раз — выбираете из двух', do: (page) => page.evaluate(() => {
        const { slide, make, photos, foot, title, i } = V;
        title.style.visibility = 'hidden';
        const one = (src, word, on, up) => `<div style="height:190px;border-radius:20px;overflow:hidden;position:relative;${on ? 'box-shadow:0 0 0 3px #fff' : ''}"><img src="${src}" style="width:100%;height:100%;object-position:50% ${up}%;${on ? '' : 'opacity:.6'}"><span class="v-tag" style="left:12px;bottom:12px;font-size:15px">${word}</span><span style="position:absolute;right:12px;top:12px;width:30px;height:30px;border-radius:15px;${on ? 'background:#fff;color:#1c1c1e' : 'border:2px solid #fff'};display:grid;place-items:center">${on ? i.check : ''}</span></div>`;
        slide.innerHTML = '';
        slide.append(make(`<div class="v" style="position:absolute;left:0;right:0;bottom:6px;padding:0 16px;display:grid;gap:12px"><div style="text-align:center;font-size:20px;font-weight:700">Какое оставить?</div>${one(photos.now, 'Было', 0, 32)}${one(photos.front, 'Новое', 1, 60)}</div>`));
        foot(`<div class="v-row"><button class="v-pill" style="height:52px;border-radius:26px;font-size:17px;padding:0 24px">Оба</button><button class="v-main" style="flex:1">${i.check}Оставить новое</button></div>`, '14px 16px 30px');
      }) }],
    },
    {
      name: 'Кому отправить', kind: 'place', fixes: [5],
      what: 'Под фото — клиент этого заказа, рабочая группа, магазин. Касание открывает «Проверить и отправить».',
      plus: 'для магазина номер машины на снимке закрыт сам. Открыть — одним касанием.',
      dom: () => {
        const { bare, foot, i, over } = V;
        bare('share', 'turn');
        V.top.querySelector('.viewer-side:last-child').innerHTML = '';
        V.top.querySelector('.viewer-side:last-child').append(V.make(`<button class="cam-icon v" style="display:grid;place-items:center;background:rgba(255,255,255,.14)">${i.camera}</button>`), V.make(`<button class="cam-icon v" style="display:grid;place-items:center;background:rgba(255,255,255,.14)">${i.dots}</button>`));
        over(`<div class="v" style="position:absolute;right:14px;top:624px"><button class="v-pill">${i['eye-off']}Номер закрыт</button></div>`);
        const to = (bg, face, word, on) => `<button style="text-align:center;width:78px"><span style="width:60px;height:60px;border-radius:30px;background:${bg};display:grid;place-items:center;margin:0 auto;font-size:20px;font-weight:600;${on ? 'box-shadow:0 0 0 2px #000,0 0 0 4px #fff' : ''}">${face}</span><span style="display:block;margin-top:8px;font-size:14px;font-weight:${on ? 600 : 400}">${word}</span></button>`;
        foot(`<div class="v-row v-sp" style="gap:0">${to('#3a6ea5', 'RM', 'Клиент')}${to('#4a4a4e', i.users, 'Группа')}${to('#4a4a4e', i['building-store'], 'Магазин', 1)}${to('rgba(255,255,255,.16)', i.dots, 'Другое')}</div>`, '22px 14px 34px');
        const r = V.img.getBoundingClientRect();
        over(`<div style="position:absolute;left:278px;top:${r.y + 299}px;width:84px;height:30px;transform:rotate(-17deg);border-radius:5px;background:#dcdddc"></div>`);
      },
    },
    {
      name: 'Обвести пальцем', kind: 'act',
      what: 'Ведёте пальцем прямо по фото вокруг повреждения. Снизу всплывают четыре слова, выбираете одно.',
      plus: 'обведённое ложится в Job card вместе с этим снимком. Остаётся проверить, какая это деталь.',
      cut: { y: 330, h: 514 },
      say: 'Карандаш рядом с камерой',
      dom: () => {
        const { foot, i, bare } = V;
        bare('turn');
        foot(`<div class="v-row" style="justify-content:center"><button class="v-main" style="padding:0 26px">${i.pencil}Отметить</button><button class="v-ic">${i.camera}</button><button class="v-ic">${i.dots}</button></div>`, '18px 16px 30px');
      },
      steps: [{ say: 'Обвели — осталось сказать, что это', do: (page) => page.evaluate(() => {
        const { foot, over, make, i } = V;
        const mark = () => { const r = V.img.getBoundingClientRect(); return [r.x + 172, r.y + 293]; };
        over('<svg data-ring style="position:absolute;left:0;top:0" width="120" height="70" fill="none" stroke="#ff453a" stroke-width="4" stroke-linecap="round"><path d="M88 12C66 2 24 4 10 22c-12 17 4 36 40 38 36 2 62-10 60-28-2-15-24-25-56-24"/></svg>');
        foot(`<div class="v-row" style="gap:8px;justify-content:center;margin-bottom:14px">${['Царапина', 'Вмятина', 'Скол', 'Другое'].map((w, k) => `<button class="v-pill" style="padding:0 14px;background:rgba(255,255,255,.16)" ${k ? '' : 'data-on'}>${w}</button>`).join('')}</div><div class="v-row"><button class="v-ic" style="width:52px;height:52px;border-radius:26px">${i['arrow-back-up']}</button><button class="v-main" style="flex:1">${i.check}В Job card</button></div>`, '4px 12px 26px');
        const ring = document.querySelector('[data-ring]');
        const [x, y] = mark();
        ring.style.left = `${x - 60}px`; ring.style.top = `${y - 34}px`;
        document.querySelectorAll('.v-pill[data-on]').forEach((x) => { x.style.background = '#fff'; });
      }) }],
    },
    {
      name: 'Только фото', kind: 'look', fixes: [3], css: '.viewer .cam-icon { background: rgba(28, 28, 30, .72) !important; }',
      what: 'Фото во весь экран, без чёрных полос и кнопок внизу. Закрыть — крестик или смахнуть вниз, всё остальное — в «…».',
      plus: 'номер на снимке живой: касание копирует его, рядом написано, который это визит и когда был прошлый.',
      dom: () => {
        const { bottom, img, slide, top, make, i, over, bare, viewer, was } = V;
        bottom.remove();
        bare('turn', 'title');
        const last = top.querySelector('.viewer-side:last-child');
        last.innerHTML = ''; last.append(make(`<button class="cam-icon v" style="display:grid;place-items:center">${i.dots}</button>`));
        top.querySelectorAll('.cam-icon').forEach((b) => { b.style.background = 'rgba(28,28,30,.72)'; });
        viewer.append(make(`<div style="position:absolute;inset:0;overflow:hidden;z-index:0"><img src="${V.photos.now}" style="position:absolute;height:844px;width:633px;max-width:none;left:-222px;top:0"></div>`));
        top.style.zIndex = 3;
        // the plate under it: 633 / 390 of where it stood
        over(`<div style="position:absolute;z-index:2;left:233px;top:471px;width:134px;height:78px;border:2.5px solid #fff;border-radius:12px"></div>`);
        over(`<div class="v" style="position:absolute;z-index:2;right:14px;top:562px;padding:4px 6px 4px 16px;border-radius:20px;background:rgba(28,28,30,.9);display:flex;align-items:center;gap:6px"><div><b style="font-size:17px">K 30517</b><div style="font-size:13px;color:rgba(255,255,255,.75)">Второй визит · был ${was}</div></div><button style="width:44px;height:48px;display:grid;place-items:center">${i.copy}</button></div>`);
      },
    },
    {
      name: 'Светлая карточка', kind: 'look', fixes: [3],
      what: 'Не чёрный экран, а страница: фото сверху, под ним строками этот визит и прошлый. Кнопки подписаны, удаление внизу.',
      plus: 'к фото можно сказать пару слов голосом. Подпись видна в «Истории», по ней заказ находит поиск.',
      dom: () => {
        const { viewer, top, stage, bottom, photos, make, i, today, was } = V;
        viewer.style.background = 'var(--app-bg, #f2f2f7)';
        top.remove(); stage.remove(); bottom.remove();
        viewer.style.display = 'block';
        const act = (ic, w) => `<button style="flex:1;height:66px;border-radius:18px;background:var(--app-card);display:grid;place-items:center;align-content:center;gap:5px;font-size:13px;font-weight:500">${i[ic]}${w}</button>`;
        viewer.append(make(`<div class="v v-light" style="position:absolute;inset:0;background:#f2f2f7"><div style="position:relative;height:440px;overflow:hidden"><img src="${photos.now}" style="width:390px;height:520px;margin-top:-52px"><button style="position:absolute;left:14px;top:12px;width:44px;height:44px;border-radius:22px;background:#fff;display:grid;place-items:center">${i.x}</button></div>
          <div style="padding:14px 16px 0;display:grid;gap:12px"><div class="v-card"><div class="v-line" style="min-height:56px"><span style="flex:1;color:var(--app-label-2)">Подписать фото</span><span style="width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;margin-right:-6px">${i.microphone}</span></div></div>
          <div class="v-card"><div class="v-line" style="min-height:58px"><img src="${photos.now}" style="width:42px;height:42px;border-radius:9px"><b style="flex:1;font-weight:600">Этот визит</b><span class="v-dim" style="font-size:15px">${today}</span><span style="color:var(--mantine-color-text)">${i.check}</span></div><div class="v-line" style="min-height:58px"><img src="${photos.then}" style="width:42px;height:42px;border-radius:9px"><span style="flex:1">Прошлый</span><span class="v-dim" style="font-size:15px">${was}</span><span style="color:var(--app-label-3)">${i['chevron-right']}</span></div></div>
          <div class="v-row" style="gap:8px">${act('camera', 'Снять')}${act('photo', 'Из фото')}${act('rotate', 'Повернуть')}${act('share-2', 'Отправить')}</div>
          <div class="v-card" style="color:#d70015;text-align:center;line-height:52px;font-size:17px">Удалить фото</div></div></div>`));
      },
    },
    {
      name: 'Раскрыть на месте', kind: 'act', against: 'на заказе вы выбрали маленькое фото, а не большое, и просили «оставить только позиции» (v1.108). До касания так и есть.',
      what: 'Чёрного экрана нет. Фото вырастает прямо в заказе, строки уезжают под него. Второе касание сворачивает обратно.',
      plus: 'смотрите на фото и тут же пишете позицию: «＋» берёт этот снимок к ней.',
      cut: { y: 0, h: 520 },
      say: 'Заказ, фото маленькое',
      dom: () => { V.viewer.style.display = 'none'; },
      steps: [{ say: 'Коснулись фото — оно раскрылось', do: (page) => page.evaluate(() => {
        const { screen, make, photos, i } = V;
        const cover = screen.querySelector('.job-cover');
        let head = cover;
        while (head.parentElement.getBoundingClientRect().height < 110) head = head.parentElement;
        const row = head.getBoundingClientRect();
        head.before(make(`<div class="v" style="position:relative;height:300px;margin:0 -${row.x}px 12px;overflow:hidden"><img src="${photos.now}" style="width:390px;height:520px;margin-top:-118px"><button class="v-ic" style="position:absolute;right:12px;top:10px;background:rgba(28,28,30,.8)">${i.maximize}</button><div class="v-row" style="position:absolute;left:12px;right:12px;bottom:12px;justify-content:space-between"><button class="v-pill" data-on style="background:#fff">${i.plus}Позиция с фото</button><button class="v-ic" style="background:rgba(28,28,30,.8)">${i.camera}</button></div></div>`));
        const names = cover.parentElement;
        cover.style.display = 'none';
        names.style.gridTemplateColumns = '1fr';
        names.style.display = 'block';
      }) }],
    },
    {
      name: 'Вокруг машины', kind: 'look', fixes: [2], against: 'экран со съёмкой по кругу вы убрали (v0.21). Здесь его нет, снимаете сколько хотите.',
      what: 'Самый смелый. Внизу машина сверху, вокруг неё четыре стороны. Касаетесь стороны — видите её фото.',
      plus: 'видно, какую сторону ещё не сняли: касание пунктира открывает камеру, снимок сам ляжет на место.',
      dom: () => {
        const { foot, i, bare, title, today, slide, img, photos, stage } = V;
        bare('turn');
        title.innerHTML = `<div class="cam-title-main">Спереди</div><div class="cam-title-sub tnum">${today} 10:07</div>`;
        const car = `<svg viewBox="0 0 92 190" width="76" height="158" style="width:76px;height:158px" fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"><path d="M14 40C15 16 28 7 46 7s31 9 32 33v112c0 20-10 31-32 31s-32-11-32-31z" fill="rgba(255,255,255,.1)"/><path d="M20 66c8-9 44-9 52 0l-6 20c-9-4-31-4-40 0zM25 146c8 4 34 4 42 0l4 14c-10 8-40 8-50 0z" fill="rgba(255,255,255,.2)"/><path d="M26 86v60M66 86v60M14 62l-8 6M78 62l8 6M24 22c4-4 8-6 12-7M68 22c-4-4-8-6-12-7"/></svg>`;
        const at = (x, y, src, word, on) => `<div style="position:absolute;left:${x}px;top:${y}px;width:92px;text-align:center"><span style="display:grid;place-items:center;width:92px;height:62px;border-radius:14px;overflow:hidden;${src ? `box-shadow:${on ? '0 0 0 2px #000,0 0 0 4px #fff' : 'none'}` : 'border:1.5px dashed rgba(255,255,255,.55)'}">${src ? `<img src="${src}" style="width:92px;height:62px;${on ? '' : 'opacity:.85'}">` : i.camera}</span><span style="display:block;margin-top:7px;font-size:13px;font-weight:${on ? 600 : 400}">${word}</span></div>`;
        foot(`<div style="position:relative;height:212px"><div style="position:absolute;left:141px;top:26px">${car}</div>${at(28, 6, photos.front, 'Спереди', 1)}${at(28, 112, photos.side, 'Слева')}${at(238, 6, '', 'Справа')}${at(238, 112, '', 'Сзади')}</div>`, '18px 16px 18px');
      },
    },
  ],
};
