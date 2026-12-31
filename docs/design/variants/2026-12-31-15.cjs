/*
 * №15 карандаша, 31/12/2026 — строки машины на вкладке «Машина» заказа. Владелец ничего не объяснил.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-15.cjs
 * Данные придуманы: Mazda 6 клиента из демо, третий визит, бумаг ещё нет — как у него.
 */
const fs = require('fs');
const path = require('path');
const ICONS = path.join(__dirname, '../../../app/node_modules/@tabler/icons/icons/outline');
const icon = (n) => fs.readFileSync(path.join(ICONS, `${n}.svg`), 'utf8').replace(/<!--[\s\S]*?-->/, '').replace(/\n/g, '');
const I = Object.fromEntries(['camera', 'scan', 'id', 'gauge', 'car-crash', 'engine', 'history', 'copy', 'check', 'chevron-right', 'chevron-down', 'pencil', 'car', 'x', 'droplet', 'photo', 'plus', 'engine', 'dots', 'arrow-right', 'player-skip-forward'].map((n) => [n, icon(n)]));
const VIN = 'JM1GL1VM9K1512840';
let job = '';

async function seed(page) {
  job = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { setJobMileage } = await import('/src/services/mileage.ts');
    const { setCover } = await import('/src/services/cover.ts');
    const { demoPhoto } = await import('/src/services/demoPhotos.ts');
    const who = (await db.customers.toArray()).find((c) => c.name === 'Rahul Mehta');
    const car = await createVehicle(who.id, { plate: { emirate: 'DXB', code: 'H', number: '51826' }, make: 'Mazda', model: '6', year: 2019, color: 'Silver', type: 'sedan' });
    for (const [ago, km] of [[302, 48900], [121, 61240]]) {
      const o = await createOrder({ customerId: who.id, vehicleId: car.id, complaint: 'Oil service', arrivedNow: true, day: new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10) });
      await setJobMileage(o.id, km);
      await db.orders.update(o.id, { stage: 'closed', outcome: 'done' });
    }
    const now = await createOrder({ customerId: who.id, vehicleId: car.id, complaint: 'Check A/C, not cold enough', arrivedNow: true });
    const { addItem } = await import('/src/services/estimate.ts');
    await addItem(now.id, { kind: 'part', block: 'A', titleRu: 'A/C COMPRESSOR', titleEn: 'A/C COMPRESSOR' });
    await addItem(now.id, { kind: 'part', block: 'A', titleRu: 'CABIN FILTER', titleEn: 'CABIN FILTER' });
    await addItem(now.id, { kind: 'labor', block: 'A', titleRu: 'OIL AND FILTER CHANGE', titleEn: 'OIL AND FILTER CHANGE' });
    await setCover(car.id, await demoPhoto('front_left', '#c3c9d0'), now.id);
    return now.id;
  });
}

async function open(page) {
  await page.locator('.screen[data-role="top"] .car-tab').waitFor();
  await page.evaluate((x) => { window.I = x; }, I);
}

function tools() {
  const screen = document.querySelector('.screen[data-role="top"]');
  const group = screen.querySelector('.car-group');
  const card = group.querySelector('.car-group-card');
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html; return t.firstElementChild; };
  const i = window.I;
  window.V = {
    screen, group, card, make, i,
    put: (html) => { card.style.display = 'none'; const el = make(html); group.prepend(el); return el; },
    /** A row as the app's: a square with its symbol, the name, a value, what stands at its end. */
    row: ({ ic, c = 'var(--app-fill)', ink, label, sub, value, end = i['chevron-right'], cls = '' }) => `<div class="v-line ${cls}"><span class="v-sq" style="background:${c};color:${ink ?? (c === 'var(--app-fill)' ? 'inherit' : '#fff')}">${i[ic]}</span><div class="v-l"><span>${label}</span>${sub ? `<div class="v-dim">${sub}</div>` : ''}</div>${value ? `<span class="v-val">${value}</span>` : ''}<span class="v-end">${end}</span></div>`,
    take: (first) => `<button class="v-chip" ${first ? 'data-ink' : ''}>${i.camera}Снять</button>`,
    /** A drawn paper — a stand-in for the photo of a VIN sticker, a Mulkiya, the odometer. */
    paper: (what, w = 300, h = 200) => {
      const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2;
      const g = c.getContext('2d'); g.scale(2, 2);
      const text = (t, x, y, s, col = '#23272d', f = '600') => { g.fillStyle = col; g.font = `${f} ${s}px Inter, sans-serif`; g.fillText(t, x, y); };
      if (what === 'vin') { g.fillStyle = '#d5d9de'; g.fillRect(0, 0, w, h); g.fillStyle = '#fbfbf8'; g.fillRect(w * 0.06, h * 0.16, w * 0.88, h * 0.68); let x = w * 0.12; for (let k = 0; k < 46; k++) { const b = 1 + ((k * 7) % 4); g.fillStyle = '#16181c'; g.fillRect(x, h * 0.28, b * w / 300, h * 0.26); x += (b + 1.6 + (k % 3)) * w / 300; } text('JM1GL1VM9K1512840', w * 0.12, h * 0.72, w * 0.068); }
      if (what === 'mulkiya') { g.fillStyle = '#8f7a63'; g.fillRect(0, 0, w, h); g.fillStyle = '#eef3ee'; g.beginPath(); g.roundRect(w * 0.06, h * 0.1, w * 0.88, h * 0.8, 8); g.fill(); g.fillStyle = '#3d7a5a'; g.fillRect(w * 0.06, h * 0.16, w * 0.88, h * 0.14); g.fillStyle = '#c9d6cc'; g.fillRect(w * 0.12, h * 0.4, w * 0.2, h * 0.36); for (let k = 0; k < 4; k++) { g.fillStyle = '#5d6b62'; g.fillRect(w * 0.4, h * (0.42 + k * 0.1), w * (0.42 - (k % 2) * 0.12), h * 0.035); } }
      if (what === 'odo') { g.fillStyle = '#0c0e11'; g.fillRect(0, 0, w, h); for (const x of [0.2, 0.8]) { g.strokeStyle = '#7b848f'; g.lineWidth = w * 0.012; g.beginPath(); g.arc(w * x, h * 0.55, Math.min(h * 0.34, w * 0.17), 2.4, 7); g.stroke(); g.strokeStyle = '#e5533d'; g.beginPath(); g.moveTo(w * x, h * 0.55); g.lineTo(w * (x - 0.05), h * 0.55 - w * 0.12); g.stroke(); } g.fillStyle = '#1c232b'; g.fillRect(w * 0.38, h * 0.55 - w * 0.12, w * 0.24, w * 0.24); text('69 480', w * 0.395, h * 0.55 + w * 0.02, w * 0.062, '#e9f1f7'); text('km', w * 0.475, h * 0.55 + w * 0.075, w * 0.036, '#9fb0bd'); }
      return c.toDataURL('image/jpeg', 0.88);
    },
  };
  const css = document.createElement('style');
  css.textContent = `.v,.v *{box-sizing:border-box} .v{font-size:16px;color:var(--mantine-color-text)} .v button,button.v{border:0;font:inherit;color:inherit;background:none;padding:0;cursor:pointer} .v svg{width:20px;height:20px;flex:none}
    .v-card{background:var(--app-card);border-radius:var(--radius-group,22px);padding:0 16px;overflow:hidden} .v-row{display:flex;align-items:center;gap:10px;min-width:0} .v-dim{color:var(--app-label-2);font-size:13px;line-height:18px}
    .v-line{display:flex;align-items:center;gap:12px;min-height:52px;padding:7px 0;position:relative} .v-line+.v-line::before{content:"";position:absolute;top:0;left:42px;right:-16px;border-top:.5px solid var(--app-hairline)}
    .v-sq{width:30px;height:30px;border-radius:7px;display:grid;place-items:center;flex:none;overflow:hidden} .v .v-sq svg{width:18px;height:18px} .v-sq img{width:100%;height:100%;object-fit:cover} .v-l{flex:1;min-width:0} .v-val{color:var(--app-label-2);font-size:15px;white-space:nowrap} .v-end{display:flex;color:var(--app-label-3);margin-right:-4px} .v .v-end:has(button){color:inherit;margin:0} .v .v-end>svg{width:18px;height:18px}
    .v .v-chip{height:44px;padding:0 14px;border-radius:22px;background:var(--app-fill);font-size:15px;font-weight:600;white-space:nowrap;flex:none;display:inline-flex;align-items:center;justify-content:center;gap:6px} .v .v-chip[data-ink]{background:var(--mantine-color-cobalt-6);color:#fff}
    .v .v-main{width:100%;height:52px;border-radius:26px;background:var(--mantine-color-cobalt-6);color:#fff;font-size:17px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px}
    .v .v-ic{width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;flex:none} .v-ok{color:#1e7b3a}   .v .v-gap{border:1.5px dashed var(--app-label-3)} .v-big{font-size:28px;font-weight:700;line-height:34px;font-variant-numeric:tabular-nums}`;
  document.head.append(css);
}

const C = { vin: 'var(--mantine-color-indigo-6)', mul: 'var(--mantine-color-green-6)', odo: 'var(--mantine-color-teal-6)', jc: 'var(--mantine-color-orange-6)' };

module.exports = {
  n: 15,
  title: 'Строки машины',
  page: 'Заказ · вкладка «Машина»',
  get route() { return job ? `/orders/${job}?tab=car` : '/'; },
  el: '.screen[data-role="top"] .car-group:first-child .car-rows',
  seed,
  open,
  wait: 900,
  now: 'Восемь одинаковых на вид строк. Чего не хватает и что нажать первым, сразу не видно.',
  cut: { y: 0, h: 844 },
  tools,
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день: для выводов мало.',
      items: [
        { what: 'VIN: «Снять»', n: 1 },
        { what: 'Пробег', n: 1 },
        { what: 'Job card', n: 1 },
        { what: 'Mulkiya: «Снять»', n: 0 },
        { what: 'Строка машины', n: 0 },
        { what: 'История машины', n: 0 },
      ],
    },
    logic: [
      { bad: 'Строка машины и строка «Номер» открывают один и тот же лист. А имя, год и знак уже стоят в шапке. Строками их оставили 22/12 (v1.108), чтобы там менять.', fix: 'Одно место для правки: карандаш или касание шапки.' },
      { bad: '«Снять» трижды значит разное: VIN — лист с выбором, Mulkiya — сразу камера, пробег — поле для цифр.', fix: 'Одно слово — одно действие: камера.' },
      { bad: 'У пробега пусто, хотя прошлый известен: он в самом низу, в строке «Был 4 мес. назад». «История машины» молчит, сколько было визитов.', fix: 'Говорить это прямо в строке.' },
      { bad: 'Снятое почти не отличить от неснятого: маленькое фото вместо значка и серое слово справа. Восемь ярких квадратов спорят с ними.', fix: 'Чего нет — заметно, что есть — тихо.' },
      { bad: 'У сканера всегда «Добавить», даже когда отчёт уже лежит строкой ниже.', fix: 'Одна строка: нет отчёта — «Добавить», есть — коды.' },
    ],
    less: ['Строку «Номер»: знак в шапке, лист тот же.', 'Строку с названием машины: оно в шапке.', '«Отчёт сканера» — под «Ещё», пока отчёта нет.'],
  },
  variants: [
    {
      name: 'Без повторов', kind: 'look', fixes: [1, 3, 5],
      what: 'Те же строки, но пять вместо восьми. Машину и номер правят карандашом сверху. Сканер ушёл под «Ещё», пока отчёта нет.',
      plus: 'история говорит сама: сколько визитов, когда был последний и сколько машина проезжает за год.',
      dom: () => {
        const { put, row, i } = V;
        put(`<div class="v"><div class="v-row" style="padding:0 4px 8px 16px"><b style="font-size:17px;flex:1">Mazda 6 <span style="color:var(--app-label-2);font-weight:400;font-size:15px">2019 · Серебристый</span></b><button class="v-ic">${i.pencil}</button></div><div class="v-card">
          ${row({ ic: 'scan', c: 'var(--mantine-color-indigo-6)', label: 'VIN', value: 'Снять' })}${row({ ic: 'id', c: 'var(--mantine-color-green-6)', label: 'Mulkiya', value: 'Снять' })}${row({ ic: 'gauge', c: 'var(--mantine-color-teal-6)', label: 'Пробег', sub: 'в сентябре 61 240 км', value: 'Снять' })}${row({ ic: 'car-crash', c: 'var(--mantine-color-orange-6)', label: 'Job card', value: 'Отметить' })}${row({ ic: 'history', c: 'var(--mantine-color-gray-6)', label: 'Была 2 раза', sub: '01/09 · около 25 000 км в год' })}
          <div class="v-line" style="justify-content:center;gap:4px;color:var(--app-label-2);font-size:15px;min-height:48px">Ещё ${i['chevron-down']}</div></div></div>`);
      },
    },
    {
      name: 'Только чего нет', kind: 'act', fixes: [4, 1],
      what: 'В списке лишь то, чего не хватает. Сняли — строка уходит вниз и затихает, полоска растёт.',
      plus: 'напомнит вовремя: перед «Выдать» скажет, какой бумаги ещё нет, пока машина здесь. Выдать можно и так.',
      cut: { y: 206, h: 300 },
      say: 'Машина приехала: не хватает трёх',
      dom: () => {
        const { put, row, take, i, paper } = V;
        V.box = put('<div class="v v-card"></div>');
        V.draw = (vin) => {
          const n = vin ? 2 : 3;
          V.box.innerHTML = `<div style="padding:14px 0 12px"><div class="v-row" style="justify-content:space-between"><b style="font-size:17px">Не хватает ${n}</b><button class="v-row v-dim" style="font-size:15px;gap:4px;height:28px"><span class="v-ok" style="display:flex">${i.check}</span>Готово ${vin ? 2 : 1}${i['chevron-down']}</button></div><div class="v-row" style="gap:4px;margin-top:10px">${[1, vin, 0, 0].map((x) => `<i style="flex:1;height:6px;border-radius:3px;background:${x ? '#1e7b3a' : 'var(--app-fill)'}"></i>`).join('')}</div></div>
            ${vin ? '' : row({ ic: 'scan', label: 'VIN', sub: 'у лобового стекла', end: take(true) })}${row({ ic: 'id', label: 'Mulkiya', sub: 'обе стороны', end: take(vin) })}${row({ ic: 'gauge', label: 'Пробег', sub: 'в сентябре 61 240 км', end: take() })}
            ${vin ? `<div class="v-line"><span class="v-sq"><img src="${paper('vin', 60, 60)}"></span><div class="v-l"><span style="font-variant-numeric:tabular-nums">${'JM1GL1VM9K1512840'}</span><div class="v-dim v-ok">VIN снят</div></div><span class="v-end v-ok">${i.check}</span></div>` : ''}`;
        };
        V.draw(false);
      },
      steps: [
        { say: 'Сняли VIN — не хватает двух', do: (page) => page.evaluate(() => V.draw(true)) },
        { say: 'Выдаёте машину — напомнит один раз', do: (page) => page.evaluate(() => {
          const { make, row, take } = V;
          document.body.append(make(`<div class="v" style="position:fixed;inset:0;z-index:900;background:rgba(0,0,0,.4)"><div style="position:absolute;left:16px;right:16px;top:222px;background:var(--app-card);border-radius:24px;padding:16px 16px 16px"><b style="font-size:20px">Нет пробега</b><div class="v-dim" style="font-size:15px;line-height:21px;margin:4px 0 6px">Масло меняли: с пробегом напомним о следующем вовремя</div>${row({ ic: 'gauge', label: 'Пробег', sub: 'в сентябре 61 240 км', end: take(true) })}<button class="v-chip" style="width:100%;height:52px;border-radius:26px;margin-top:10px;font-size:17px">Выдать так</button></div></div>`));
        }) },
      ],
    },
    {
      name: 'Одна камера на всё', kind: 'act', pick: true, fixes: [2, 4], against: 'строки с цветными значками вы выбрали сами (01/12, серия 2; v1.108). Здесь бумаги — тремя местами, строками остальное.',
      what: 'Одна кнопка вместо трёх «Снять». Камера не закрывается: снимайте VIN, Mulkiya и приборку подряд, в любом порядке.',
      plus: 'приложение само узнаёт, что на снимке, и кладёт на место: номер, срок, километры. Ошиблось — поправите касанием.',
      cut: { y: 200, h: 470 },
      say: 'Три пустых места, одна кнопка',
      dom: () => {
        const { put, row, i } = V;
        const slot = (ic, k) => `<div style="flex:1;text-align:center"><div class="v-gap" style="height:68px;border-radius:14px;display:grid;place-items:center;color:var(--app-label-2)">${i[ic]}</div><div style="font-size:14px;font-weight:500;margin-top:6px">${k}</div></div>`;
        put(`<div class="v v-card" style="padding-top:14px"><div class="v-row" style="gap:8px">${slot('scan', 'VIN')}${slot('id', 'Mulkiya')}${slot('gauge', 'Пробег')}</div><button class="v-main" style="margin:14px 0 12px">${i.camera}Снять</button>
          ${row({ ic: 'car-crash', label: 'Job card' })}${row({ ic: 'history', label: 'История машины', value: '2 визита' })}${row({ ic: 'dots', label: 'Ещё' })}</div>`).querySelector('.v-line').style.borderTop = '.5px solid var(--app-hairline)';
      },
      steps: [{ say: 'Сняли три подряд — всё разложилось само', do: async (page) => {
        await page.evaluate(() => {
          const { make, paper, i } = V;
          const got = (what, k, v) => `<div style="flex:1;min-width:0;text-align:center"><div style="height:62px;border-radius:12px;overflow:hidden;position:relative"><img src="${paper(what, 160, 90)}" style="width:100%;height:100%;object-fit:cover"><span style="position:absolute;right:5px;bottom:5px;width:22px;height:22px;border-radius:11px;background:#1e7b3a;display:grid;place-items:center">${i.check.replace('<svg', '<svg style="width:16px;height:16px"')}</span></div><div style="font-size:14px;font-weight:600;margin-top:5px">${k}</div><div style="font-size:13px;color:rgba(255,255,255,.7);white-space:nowrap">${v}</div></div>`;
          document.body.append(make(`<div class="v" style="position:fixed;inset:0;z-index:900;background:#000;color:#fff"><div style="position:absolute;left:0;right:0;top:56px;bottom:300px;overflow:hidden"><img src="${paper('odo', 390, 498)}" style="width:100%;height:100%;object-fit:cover"><b style="position:absolute;left:50%;top:166px;transform:translateX(-50%);padding:9px 16px;border-radius:20px;background:rgba(0,0,0,.65);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.3);white-space:nowrap">Пробег · 69 480 км</b><button style="position:absolute;left:50%;bottom:26px;width:68px;height:68px;margin-left:-34px;border-radius:34px;background:#fff;box-shadow:0 0 0 4px #000,0 0 0 7px #fff" aria-label="Снять"></button></div>
            <div style="position:absolute;left:0;right:0;bottom:184px;padding:12px 16px 0;height:116px"><div class="v-row" style="gap:10px;align-items:flex-start">${got('vin', 'VIN', '…512840')}${got('mulkiya', 'Mulkiya', 'до 14/08/2027')}${got('odo', 'Пробег', '69 480')}</div></div>
            <div style="position:absolute;left:16px;right:16px;bottom:64px"><button class="v-main" style="background:#fff;color:#000">Готово · 3</button></div></div>`));
        });
      } }],
    },
    {
      name: 'Почти ничего', kind: 'look', fixes: [1, 4], against: 'строки с цветными значками вы выбрали сами (01/12, серия 2). Здесь одни кружки.',
      what: 'Одна строка из четырёх кружков. Пунктир — нет, фото или число — есть. Остальное — в «…» наверху.',
      cut: { y: 200, h: 360 },
      say: 'Ничего ещё не снято',
      plus: '«Всё о машине» одним касанием: марка, год, VIN, номер. Сейчас копируется только VIN или список деталей.',
      dom: () => {
        const { put, i } = V;
        const c = (ic, k, sub, on) => `<button style="flex:1;display:grid;justify-items:center;gap:6px;min-width:0"><span class="${on ? '' : 'v-gap'}" style="width:60px;height:60px;border-radius:30px;display:grid;place-items:center;${on ? 'background:var(--app-fill)' : 'color:var(--app-label-2)'}">${i[ic].replace('<svg', '<svg style="width:24px;height:24px"')}</span><span style="font-size:14px;font-weight:500">${k}</span></button>`;
        put(`<div class="v v-card" style="padding:16px 12px 4px"><div class="v-row" style="gap:4px">${c('scan', 'VIN')}${c('id', 'Mulkiya')}${c('gauge', 'Пробег')}${c('car-crash', 'Job card')}</div><div class="v-row" style="margin:14px -12px 0;padding:0 16px;border-top:.5px solid var(--app-hairline);height:52px"><span style="flex:1">Всё о машине</span><span class="v-dim" style="font-size:15px">Скопировать</span>${i.copy}</div></div>`);
      },
      steps: [{ say: 'Сняли три, скопировали — вот что вставится', do: async (page) => {
        await page.evaluate((vin) => {
          const { group, paper, i } = V;
          const [a, b, c] = group.querySelectorAll('.v .v-gap');
          for (const [el, what] of [[a, 'vin'], [b, 'mulkiya']]) { el.className = ''; el.style.overflow = 'hidden'; el.innerHTML = `<img src="${paper(what, 90, 90)}" style="width:100%;height:100%;object-fit:cover">`; }
          c.className = ''; c.style.background = 'var(--app-fill)'; c.style.color = 'inherit'; c.innerHTML = '<b style="font-size:15px;line-height:16px;text-align:center">69<br>480</b>';
          const row = group.querySelector('.v .v-dim').parentElement;
          row.style.height = 'auto'; row.style.padding = '12px 16px 14px';
          row.innerHTML = `<div style="flex:1;font-size:15px;line-height:22px">Mazda 6 2019, серебристая<br>VIN ${vin}<br>Dubai H 51826 · 69 480 км</div><span class="v-row v-ok" style="gap:4px;font-size:15px;font-weight:600">${i.check}Готово</span>`;
        }, VIN);
      } }],
    },
    {
      name: 'Паспорт машины', kind: 'look', fixes: [1, 4], against: 'плитки 2×2 вы сравнивали со строками и выбрали строки (01/12, серия 2). Здесь не плитки, а одна карточка, как техпаспорт.',
      what: 'Не список, а документ: VIN клетками, под ним пробег, Mulkiya и состояние. Пустое поле видно как пустое.',
      plus: 'касание VIN — крупно на весь экран, по четыре знака: диктовать поставщику или вбить в сканер.',
      cut: { y: 200, h: 400 },
      say: 'Пустой паспорт: видно, что заполнить',
      dom: () => {
        const { put, i } = V;
        const cell = (ic, k, v, on) => `<button style="text-align:left;padding:12px 0;min-height:72px"><span class="v-dim" style="display:block">${k}</span><span style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:17px;margin-top:3px;${on ? '' : 'color:var(--app-label-2)'}">${v}${on ? '' : i.camera}</span></button>`;
        put(`<div class="v v-card" style="padding:14px 16px 2px"><div class="v-row" style="justify-content:space-between;height:26px"><span class="v-dim">VIN</span><span class="v-row" style="gap:4px;font-size:15px;font-weight:600">${i.camera}Снять</span></div>
          <div style="display:flex;gap:2px;margin:8px 0 12px">${Array.from({ length: 17 }, (_, k) => `<i class="v-gap" style="flex:1;height:28px;border-width:1px;border-radius:4px;${[3, 7, 11].includes(k) ? 'margin-right:5px' : ''}"></i>`).join('')}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;column-gap:16px;border-top:.5px solid var(--app-hairline)">${cell('gauge', 'Пробег', 'Снять')}${cell('id', 'Mulkiya до', 'Снять')}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;column-gap:16px;border-top:.5px solid var(--app-hairline)">${cell('car-crash', 'Кузов', 'Осмотреть').replace(i.camera, i['chevron-right'])}${cell('history', 'Визиты', '3-й, с 04/03/2026', 1)}</div></div>`);
      },
      steps: [{ say: 'VIN снят, коснулись — крупно', do: async (page) => {
        await page.evaluate((vin) => {
          const { make, i } = V;
          const g = [vin.slice(0, 4), vin.slice(4, 8), vin.slice(8, 12), vin.slice(12)];
          document.body.append(make(`<div class="v" style="position:fixed;inset:0;z-index:900;background:var(--app-card)"><div style="position:absolute;top:214px;left:28px;right:28px">${g.map((x, n) => `<div class="v-row" style="height:68px;border-bottom:.5px solid var(--app-hairline);gap:0"><span class="v-dim" style="width:36px;font-size:15px">${[1, 5, 9, 13][n]}</span><b style="font-size:42px;line-height:1;letter-spacing:.18em;font-variant-numeric:tabular-nums">${x}</b></div>`).join('')}<div class="v-row" style="margin-top:18px"><button class="v-main">${i.copy}Скопировать</button><button class="v-ic" style="width:52px;height:52px;border-radius:26px">${i.x}</button></div></div></div>`));
        }, VIN);
      } }],
    },
    {
      name: 'Пробег угадан', kind: 'act', fixes: [3],
      what: 'Пробег стоит первым и уже посчитан по прошлым визитам. Совпал — «Да», не совпал — правите цифры или снимаете.',
      plus: 'видно прямо в заказе, сколько километров до масла. Сейчас срок есть лишь в карточке машины, и днями. Скоро — «В черновик».',
      cut: { y: 200, h: 400 },
      say: 'Машина приехала — пробег уже предложен',
      dom: () => {
        const { put, row, i } = V;
        V.rest = `${row({ ic: 'scan', c: 'var(--mantine-color-indigo-6)', label: 'VIN', value: 'Снять' })}${row({ ic: 'id', c: 'var(--mantine-color-green-6)', label: 'Mulkiya', value: 'Снять' })}${row({ ic: 'car-crash', c: 'var(--mantine-color-orange-6)', label: 'Job card' })}`;
        V.box = put(`<div class="v v-card"><div style="padding:14px 0 16px;border-bottom:.5px solid var(--app-hairline);margin-right:-16px;padding-right:16px"><div class="v-dim">Пробег, похоже</div><div class="v-row" style="justify-content:space-between;margin-top:2px"><span class="v-big">69 500 <span style="font-size:17px;color:var(--app-label-2)">км</span></span><span class="v-dim">в сентябре<br><b style="color:var(--mantine-color-text)">61 240</b></span></div><div class="v-row" style="margin-top:12px;gap:8px"><button class="v-chip" data-ink style="flex:1">${i.check}Да</button><button class="v-chip" style="flex:1">${i.pencil}Другой</button><button class="v-ic">${i.camera}</button></div></div>${V.rest}</div>`);
      },
      steps: [{ say: 'Поправили до 69 480 — видно, когда масло', do: async (page) => {
        await page.evaluate(() => {
          const { i } = V;
          V.box.innerHTML = `<div style="padding:14px 16px 16px 0;border-bottom:.5px solid var(--app-hairline);margin-right:-16px"><div class="v-row" style="justify-content:space-between"><span class="v-dim">Пробег</span><span class="v-dim">+8 240 с сентября</span></div><div class="v-big" style="margin-top:2px">69 480 <span style="font-size:17px;color:var(--app-label-2)">км</span></div>
            <div style="height:8px;border-radius:4px;background:var(--app-fill);margin:12px 0 10px;overflow:hidden"><i style="display:block;height:100%;width:82.4%;border-radius:4px;background:var(--mantine-color-cobalt-6)"></i></div><div class="v-row" style="justify-content:space-between"><span>Масло через <b>1 760 км</b></span><button class="v-chip">${i.plus}В черновик</button></div></div>${V.rest}`;
        });
      } }],
    },
    {
      name: 'Рядом с фото', kind: 'place', fixes: [1, 4], against: 'шапку вы просили держать чистой: «дизайн должен быть чистым» (22/12). Здесь в ней ещё четыре квадрата.',
      what: 'Бумаги стоят под фото машины, над вкладками. Списка на «Машине» больше нет, сразу видно клиента.',
      plus: 'видно с любой вкладки: снимаете VIN, не уходя из заказа. Когда всё снято, полоса прячется сама.',
      cut: { y: 0, h: 440 },
      say: 'На «Машине» — сразу клиент',
      dom: () => {
        const { screen, group, make, i } = V;
        group.style.display = 'none';
        group.nextElementSibling.style.marginTop = '0';
        const c = (ic, k) => `<button style="flex:1;height:64px;border-radius:14px;display:grid;place-content:center;justify-items:center;gap:4px;font-size:13px;font-weight:500" class="v-gap">${i[ic]}${k}</button>`;
        screen.querySelector('.job-head').after(make(`<div class="v v-row" style="gap:8px;margin:4px 0 10px">${c('scan', 'VIN')}${c('id', 'Mulkiya')}${c('gauge', 'Пробег')}${c('car-crash', 'Job card')}</div>`));
      },
      steps: [{ say: 'Перешли на «Заказ» — полоса на месте', do: async (page) => {
        await page.locator('.screen[data-role="top"] .job-tabs [data-tab="main"]').click();
        await page.waitForTimeout(900);
      } }],
    },
    {
      name: 'Ведёт одна кнопка', kind: 'place', fixes: [2, 4],
      what: 'Кнопка внизу, у большого пальца, и сама знает следующий шаг. Список лишь показывает, что уже снято.',
      plus: 'порядок — как вы обходите машину: VIN у стекла, в салоне пробег и Mulkiya, потом кузов. Лишний шаг пропускают.',
      dom: () => {
        const { screen, put, make, i } = V;
        V.box = put('<div class="v v-card"></div>');
        V.dock = make('<div class="v" style="position:absolute;left:0;right:0;bottom:0;z-index:30;padding:12px 16px 34px;background:var(--app-canvas);border-top:.5px solid var(--app-hairline)"></div>');
        screen.append(V.dock);
        const all = [['scan', 'VIN', '…512840'], ['gauge', 'Пробег', '69 480 км'], ['id', 'Mulkiya', ''], ['car-crash', 'Кузов', '']];
        V.go = (n) => {
          V.box.innerHTML = all.map(([ic, k, v], x) => `<div class="v-line" style="min-height:48px;${x > n ? 'color:var(--app-label-2)' : ''}"><span class="v-sq" style="${x < n ? 'color:#1e7b3a;background:color-mix(in srgb,#1e7b3a 14%,var(--app-card))' : x === n ? 'background:var(--mantine-color-cobalt-6);color:#fff' : 'background:var(--app-fill)'}">${x < n ? i.check : i[ic]}</span><div class="v-l" style="font-weight:${x === n ? 600 : 400}">${k}</div><span class="v-val">${x < n ? v : ''}</span></div>`).join('') + `<div class="v-line" style="min-height:48px"><span class="v-sq" style="background:var(--app-fill)">${i.history}</span><div class="v-l">История машины</div><span class="v-val">2 визита</span><span class="v-end">${i['chevron-right']}</span></div>`;
          V.dock.innerHTML = `<div class="v-row"><button class="v-main">${i[n === 3 ? 'car-crash' : 'camera']}Снять ${all[n][1]}<span style="opacity:.6;font-weight:500">${n + 1} из 4</span></button><button class="v-ic" style="width:52px;height:52px;border-radius:26px" aria-label="Пропустить">${i['player-skip-forward']}</button></div>`;
        };
        V.go(2);
      },
    },
    {
      name: 'Зачем снимать', kind: 'look', fixes: [4, 5],
      what: 'Сверху только то, что нужно этому заказу, и почему. Остальное, и сканер тоже, сложено в одну строку. Есть отчёт — коды видны сразу.',
      plus: 'причина берётся из заказа: ищете деталь — нужен VIN, меняете масло — нужен пробег. Не нужно — не просит.',
      dom: () => {
        const { put, i, take } = V;
        const need = (k, why, first) => `<div style="display:flex;align-items:center;gap:12px;padding:12px 0;${first ? '' : 'border-top:.5px solid var(--app-hairline);margin-right:-16px;padding-right:16px'}"><div style="flex:1;min-width:0"><b style="font-size:20px;line-height:26px">${k}</b><div style="color:var(--app-label-2);font-size:15px;line-height:20px">${why}</div></div>${take(first)}</div>`;
        put(`<div class="v"><div class="v-card">${need('VIN', 'искать компрессор и фильтр', 1)}${need('Пробег', 'замена масла в заказе')}</div>
          <div class="v-card" style="margin-top:12px"><div class="v-line"><div class="v-l">Mulkiya, Job card, сканер, история</div><span class="v-end">${i['chevron-down']}</span></div></div></div>`);
      },
    },
    {
      name: 'Машина вместо списка', kind: 'place', fixes: [1, 2, 4], against: 'строки с цветными значками вы выбрали сами (01/12, серия 2; v1.108). Здесь вместо них картинка.',
      what: 'Списка нет. Касаетесь места на самой машине: VIN у стекла, пробег в салоне, кузов — где царапина. Самый смелый вариант.',
      plus: 'снимок встаёт туда, где снят. Пунктир — нет, чёрное с галочкой — есть. Вся приёмка на одной картинке.',
      cut: { y: 200, h: 420 },
      say: 'Ничего ещё не снято',
      dom: async () => {
        const { put, i } = V;
        const { carPictures } = await import('/src/ui/car3d/scene.ts');
        const p = (await carPictures('sedan', [], ['front3'], { paint: 'silver', plate: { emirate: 'DXB', code: 'H', number: '51826' } })).front3;
        const box = put(`<div class="v v-card" style="padding:0"><div class="v-stage" style="position:relative;height:290px"><img src="${p.url}" style="position:absolute;left:46px;top:62px;width:266px;mix-blend-mode:multiply"></div><div class="v-row" style="border-top:.5px solid var(--app-hairline);height:52px;padding:0 16px"><span class="v-l">История машины</span><span class="v-val">2 визита</span><span class="v-end">${i['chevron-right']}</span></div></div>`);
        V.stage = box.querySelector('.v-stage');
        V.spots = (done) => {
          V.stage.querySelectorAll('.v-s,svg.v-w').forEach((x) => x.remove());
          const at = [['VIN', 'scan', 14, 14, 150, 108], ['Пробег', 'gauge', 210, 14, 196, 100], ['Кузов', 'car-crash', 14, 232, 120, 160], ['Mulkiya', 'id', 210, 232, 250, 120]];
          V.stage.insertAdjacentHTML('beforeend', `<svg class="v-w" style="position:absolute;inset:0;width:100%;height:100%" fill="none">${at.map(([, , x, y, tx, ty]) => `<path d="M${x + 66} ${y < 100 ? y + 44 : y} L${tx} ${ty}" stroke="#1c1c1e" stroke-width="1.2"/><circle cx="${tx}" cy="${ty}" r="4" fill="#1c1c1e" stroke="#fff" stroke-width="1.5"/>`).join('')}</svg>${at.map(([k, ic, x, y], n) => `<button class="v-s v-chip" style="position:absolute;left:${x}px;top:${y}px;width:134px;${done.includes(n) ? 'background:var(--mantine-color-cobalt-6);color:#fff' : 'background:var(--app-card);border:1.5px dashed var(--app-label-3)'}">${done.includes(n) ? i.check : i[ic]}${done.includes(n) && k === 'Пробег' ? '69 480' : k}</button>`).join('')}`);
        };
        V.spots([]);
      },
      steps: [{ say: 'Сняли VIN и пробег — осталось два', do: (page) => page.evaluate(() => V.spots([0, 1])) }],
    },
  ],
};
