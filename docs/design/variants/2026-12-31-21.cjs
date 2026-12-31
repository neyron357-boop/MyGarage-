/*
 * №21 карандаша, 31/12/2026 — карточка повреждения в Job card (3D): часть, вид, фото, удалить. Владелец ничего не объяснил.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-21.cjs
 * Данные придуманы: Mazda 6 клиента из демо. Каждому варианту, который двигает или добавляет точки, — свой заказ (jobs): страницы снимаются разом.
 */
const fs = require('fs');
const path = require('path');
const BASE = (process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const ICONS = path.join(__dirname, '../../../app/node_modules/@tabler/icons/icons/outline');
const icon = (n) => fs.readFileSync(path.join(ICONS, `${n}.svg`), 'utf8').replace(/<!--[\s\S]*?-->/, '').replace(/\n/g, '');
const I = Object.fromEntries(['camera-plus', 'camera', 'photo', 'microphone', 'trash', 'chevron-down', 'check', 'x', 'pencil', 'sparkles', 'hand-move', 'arrow-back-up', 'brush', 'circle-check', 'bolt'].map((n) => [n, icon(n)]));

const jobs = {};

async function seed(page) {
  Object.assign(jobs, await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { getOrCreateInspection, addDamageMark } = await import('/src/services/inspections.ts');
    const who = (await db.customers.toArray()).find((c) => c.name === 'Rahul Mehta');
    const car = await createVehicle(who.id, { plate: { emirate: 'DXB', code: 'H', number: '51826' }, make: 'Mazda', model: '6', year: 2019, color: 'Silver', type: 'sedan' });
    const at = { bumper: { view: 'front', x: 0.62, y: 0.62, part: 'bumperFront' }, fender: { view: 'left', x: 0.309, y: 0.548, part: 'fender.l' }, door: { view: 'left', x: 0.47, y: 0.53, part: 'doorFront.l' }, bonnet: { view: 'top', x: 0.499, y: 0.225, part: 'bonnet' } };
    const make = async (marks) => {
      const job = await createOrder({ customerId: who.id, vehicleId: car.id, complaint: 'Check A/C, not cold enough', arrivedNow: true });
      const act = await getOrCreateInspection(job.id, 'intake');
      for (const [where, type] of marks) {
        await addDamageMark(act.id, { ...at[where], type });
        await new Promise((r) => setTimeout(r, 25));
      }
      return job.id;
    };
    const two = [['bumper', 'dent'], ['fender', 'scratch']];
    return {
      base: await make(two),
      door: await make([['bumper', 'dent'], ['door', 'scratch']]),
      bonnet: await make([['bumper', 'dent'], ['bonnet', 'scratch']]),
      voice: await make([...two, ['door', 'dent'], ['bonnet', 'chip']]),
    };
  }));
}

/** To the job card of a job, the point `n` picked. */
async function openCard(page, n = 1) {
  await page.addStyleTag({ content: '.mantine-Notifications-root, .zam-says { display: none !important } .jc-foot { padding-bottom: 44px !important }' });
  const chip = page.locator('button.vin-chip[aria-label="Job card"]').first();
  await chip.waitFor();
  await page.waitForTimeout(500);
  await chip.click();
  await page.locator('.jc-pin').nth(n).waitFor({ timeout: 20000 });
  await page.waitForTimeout(1600);
  await page.locator('.jc-pin').nth(n).click();
  await page.locator('.jc-mark').waitFor();
  await page.evaluate((x) => { window.I = x; }, I);
}
const other = async (page, job, n) => {
  await page.goto(`${BASE}?v=${job}#/orders/${jobs[job]}?tab=car`);
  await openCard(page, n);
  await page.evaluate(tools);
};

function tools() {
  const full = document.querySelector('.jc-full');
  const panel = full.querySelector('.jc-panel');
  const mark = panel.querySelector('.jc-mark');
  const COLOR = { scratch: '#f08c00', dent: '#1c7ed6', chip: '#e8b600' };
  const KINDS = ['Царапина', 'Вмятина', 'Скол', 'Трещина', 'Ржавчина', 'Другое'];
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html; return t.firstElementChild; };
  const chips = (on, cls = '', list = KINDS) => `<div class="v-chips ${cls}">${list.map((k) => `<button class="v-chip" ${k === on ? 'data-on' : ''}>${k}</button>`).join('')}</div>`;
  const dot = (n, kind, small) => `<span class="v-dot${small ? ' sm' : ''}" style="background:${COLOR[kind]}">${n}</span>`;
  /** A drawn close-up of a silver panel (a stand-in for a photo), with the damage or clean. */
  const photo = (what, w = 720, h = 720, dy = 0) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    const l = g.createLinearGradient(0, 0, w * 0.3, h);
    [[0, '#eef1f4'], [0.28, '#c3c9d0'], [0.5, '#a9b0b9'], [0.56, '#d7dce1'], [1, '#8d959f']].forEach(([a, b]) => l.addColorStop(a, b));
    g.fillStyle = l; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(40,46,54,.75)'; g.lineWidth = 7; g.beginPath(); g.moveTo(w * 0.84, 0); g.quadraticCurveTo(w * 0.8, h * 0.5, w * 0.88, h); g.stroke();
    g.fillStyle = '#17191d'; g.beginPath(); g.arc(w * 0.2, h * 1.16, h * 0.42, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 10; g.beginPath(); g.arc(w * 0.2, h * 1.16, h * 0.45, 0, 7); g.stroke();
    if (what === 'scratch') for (let i = 0; i < 9; i++) {
      const y = h * (0.37 + dy + i * 0.017); const a = w * (0.3 + (i % 3) * 0.03); const b = w * (0.66 - (i % 4) * 0.04);
      for (const [o, s, t] of [[2.5, 'rgba(50,55,62,.7)', 4], [0, 'rgba(255,255,255,.95)', 3]]) { g.strokeStyle = s; g.lineWidth = t; g.beginPath(); g.moveTo(a, y + o); g.quadraticCurveTo((a + b) / 2, y - h * 0.03 + o, b, y - h * 0.055 + o); g.stroke(); }
    }
    if (what === 'dent') { const d = g.createRadialGradient(w * 0.46, h * 0.4, 8, w * 0.5, h * 0.44, w * 0.22); d.addColorStop(0, 'rgba(40,46,54,.75)'); d.addColorStop(0.55, 'rgba(255,255,255,.55)'); d.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = d; g.fillRect(0, 0, w, h); }
    return c.toDataURL('image/jpeg', 0.85);
  };
  window.V = {
    full, panel, mark, make, chips, dot, photo, KINDS, i: window.I,
    /** The car lower or higher (its canvas follows), the panel takes the rest. */
    car: (h) => { full.querySelector('.car3d').style.height = `${h}px`; },
    /** The card gives way to an option's own block; the list under it stays unless told. */
    put: (html, list = true) => {
      mark.style.display = 'none';
      const el = make(html); panel.prepend(el);
      if (!list) for (const x of panel.querySelectorAll('.jc-list-head, .jc-list')) x.style.display = 'none';
      return el;
    },
    main: (html) => { full.querySelector('.jc-foot').innerHTML = `<button class="v v-main">${html}</button>`; },
    name: (text) => `<button class="v-name">${text}${window.I['chevron-down']}</button>`,
  };
  const css = document.createElement('style');
  css.textContent = `.v,.v *{box-sizing:border-box} .v{font-size:16px;color:var(--mantine-color-text)} .v button,button.v{border:0;font:inherit;color:inherit;background:none;padding:0;cursor:pointer}
    .v svg{width:22px;height:22px;flex:none} .v-card{background:var(--app-soft);border-radius:18px;padding:12px;display:grid;gap:10px;margin-top:4px}
    .v-row{display:flex;align-items:center;gap:10px;min-width:0} .v-dim{color:var(--app-label-2);font-size:13px;line-height:18px}
    .v-dot{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;color:#fff;font-size:13px;font-weight:700;flex:none} .v-dot.sm{width:22px;height:22px;font-size:12px}
    .v .v-name{display:flex;align-items:center;gap:4px;min-height:44px;flex:1;min-width:0;font-size:17px;font-weight:700;line-height:21px;text-align:left} .v .v-name svg{width:18px;height:18px;color:var(--app-label-2)}
    .v .v-ic{width:44px;height:44px;border-radius:22px;display:grid;place-items:center;flex:none;background:var(--app-fill)} .v .v-ic[data-bare]{background:none;color:var(--app-label-2)} .v .v-ic[data-ink]{background:var(--mantine-color-cobalt-6);color:#fff}
    .v-chips{display:flex;flex-wrap:wrap;gap:8px;min-width:0} .v-chips.one{flex-wrap:nowrap;overflow:hidden;margin-right:-12px;-webkit-mask:linear-gradient(90deg,#000 88%,transparent)}
    .v .v-chip{height:44px;padding:0 14px;border-radius:22px;background:var(--app-fill);font-size:15px;font-weight:500;letter-spacing:-.01em;white-space:nowrap;flex:none;display:inline-flex;align-items:center;gap:6px} .v .v-chip[data-on]{background:var(--mantine-color-cobalt-6);color:#fff}
    button.v.v-main{width:100%;height:52px;border-radius:26px;background:var(--mantine-color-cobalt-6);color:#fff;font-size:17px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px}
    .v .v-shot{border-radius:16px;background:var(--app-card);display:grid;place-content:center;justify-items:center;gap:4px;font-size:14px;font-weight:500;overflow:hidden;flex:none} .v .v-shot img{width:100%;height:100%;object-fit:cover;display:block}
    .v-line{display:flex;align-items:center;gap:12px;min-height:60px;padding:8px 0;border-bottom:.5px solid var(--app-hairline)} .v-line>div{flex:1;min-width:0} .v-line b{display:block;font-weight:600;font-size:16px;line-height:21px}`;
  document.head.append(css);
}

module.exports = {
  n: 21,
  title: 'Карточка повреждения',
  page: 'Заказ · Машина · Job card (3D)',
  get route() { return jobs.base ? `/orders/${jobs.base}?tab=car` : '/'; },
  el: '.jc-mark',
  screen: [390, 797],
  wait: 600,
  seed,
  open: (page) => openCard(page, 1),
  now: 'Поставили точку на машину. Чтобы снять фото, надо листать: плитку закрывает «Готово».',
  cut: { y: 200, h: 545 },
  tools,
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день: для выводов мало.',
      items: [
        { what: 'Кузов «Седан»', n: 2 },
        { what: 'Машина в 3D', n: 1 },
        { what: 'Вид повреждения', n: 0 },
        { what: 'Фото', n: 0 },
        { what: '«Другая деталь»', n: 0 },
        { what: 'Удалить', n: 0 },
      ],
    },
    logic: [
      { bad: 'Фото важнее всего, а плитка уходит под «Готово». На вашем снимке она срезана.', fix: 'Фото наверх, без прокрутки.' },
      { bad: '«Готово» стоит под точкой, а закрывает всю Job card.', fix: 'Говорить, что будет: «Точка готова».' },
      { bad: '«Другая деталь» — 32 кнопки. Слово и закраска меняются, а точка нет: написано «Капот», точка на крыле. Так и в PDF.', fix: 'Двигать саму точку или выбирать из соседних.' },
      { bad: '«Другое» — тупик: написать, что именно, негде.', fix: 'Дать сказать пару слов.' },
      { bad: '«Царапина» ставится сама и стоит дважды: под названием и чёрной кнопкой.', fix: 'Сказать один раз.' },
    ],
    less: ['Слово под названием: оно уже на чёрной кнопке.', 'Красную корзину: хватит серого значка.', '«Другая деталь»: касаться самого названия.'],
  },
  variants: [
    {
      name: 'Всё сразу, фото первым', kind: 'place', pick: true, fixes: [1, 2, 4, 5],
      what: 'Та же карточка, но видна целиком: фото крупно слева, виды справа, корзина тихо в углу. Кнопка внизу закрывает точку, а не всю Job card.',
      plus: '«Сказать словами»: два слова голосом, например «глубокая, до металла». Они встают рядом с точкой и в PDF.',
      dom: () => {
        const { i, chips, dot, car, put, main, name } = V;
        car(268);
        put(`<div class="v v-card"><div class="v-row">${dot(2, 'scratch')}${name('Левое переднее крыло')}<button class="v-ic" data-bare>${i.trash}</button></div>
          <div class="v-row" style="align-items:stretch"><button class="v-shot" style="width:102px;height:148px">${i['camera-plus']}Фото</button>${chips('Царапина')}</div>
          <button class="v-chip" style="width:100%;gap:10px;background:var(--app-card)">${i.microphone}<span>Глубокая, до металла</span></button></div>`, false);
        main('Точка готова');
      },
    },
    {
      name: 'Прямо у точки', kind: 'place', fixes: [3, 1], against: 'сейчас палец на машине только поворачивает её (v0.19). Здесь, если взяться за точку, поедет точка.',
      what: 'Карточка стоит не внизу, а у самой точки: видно, о чём речь. Внизу остаётся список всех повреждений.',
      plus: 'точку можно тянуть пальцем. Деталь под ней называется сама, выбирать из 32 слов не нужно.',
      css: '.v-pop{position:absolute;left:12px;right:12px;z-index:5;background:var(--app-card);border-radius:18px;padding:4px 12px 12px;box-shadow:0 6px 24px rgba(0,0,0,.16)} .v-pop::before{content:"";position:absolute;top:-7px;left:var(--x);width:16px;height:16px;margin-left:-8px;transform:rotate(45deg);background:inherit;border-radius:3px}',
      cut: { y: 56, h: 370 },
      dom: () => {
        const { full, panel, mark, i, chips, make } = V;
        V.pop = (name, dy = 0) => {
          mark.style.display = 'none';
          const pin = full.querySelector('.jc-pin[data-picked]').getBoundingClientRect();
          const st = full.querySelector('.jc-stage'); const sr = st.getBoundingClientRect();
          st.append(make(`<div class="v v-pop" style="top:${pin.bottom - sr.top + 14 + dy}px;--x:${pin.x + 13 - 12}px"><div class="v-row"><b style="flex:1;font-size:17px">${name}</b><button class="v-ic" data-bare>${i.trash}</button></div>
            <div class="v-row"><button class="v-ic" data-ink>${i['camera-plus']}</button>${chips('Царапина', 'one')}</div></div>`));
        };
        V.pop('Левое переднее крыло');
      },
      say: 'Карточка у точки: фото и вид',
      steps: [{ say: 'Потянули точку на дверь — деталь сменилась сама', do: async (page) => {
        await other(page, 'door', 1);
        await page.addStyleTag({ content: module.exports.variants[1].css });
        await page.evaluate(module.exports.variants[1].dom);
        await page.evaluate(() => {
          document.querySelector('.v-pop b').textContent = 'Передняя левая дверь';
          const p = document.querySelector('.jc-pin[data-picked]').getBoundingClientRect(); const c = document.querySelector('.car3d').getBoundingClientRect();
          // where it stood: the fender
          const from = [202 - c.x, 280 - c.y]; const end = [p.x + 13 - c.x, p.y + 13 - c.y]; const far = Math.hypot(end[0] - from[0], end[1] - from[1]) || 1; const to = end.map((v, k) => v - ((v - from[k]) / far) * 18);
          document.querySelector('.car3d').append(V.make(`<svg style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"><path d="M${from} L${to}" stroke="#1c1c1e" stroke-width="2.5" stroke-dasharray="2 5" stroke-linecap="round"/><circle cx="${from[0]}" cy="${from[1]}" r="8" fill="none" stroke="#1c1c1e" stroke-width="2" stroke-dasharray="3 3"/></svg>`));
        });
      } }],
    },
    {
      name: 'Сначала снимок', kind: 'act', fixes: [1, 5],
      what: 'Коснулись машины — сразу камера. Вид повреждения выбираете уже на снимке, сам он не ставится.',
      plus: 'место на снимке обводят пальцем. Обводка видна клиенту в PDF: не поспорит, где была царапина.',
      cut: { y: 235, h: 562 },
      say: 'Коснулись крыла — камера готова',
      dom: () => {
        const { full, i, make, photo } = V;
        V.cam = make(`<div class="v" style="position:absolute;inset:0;z-index:9;background:#000;color:#fff;display:flex;flex-direction:column"><div class="v-row" style="padding:12px 16px;height:68px"><button class="v-ic" style="background:rgba(255,255,255,.16)">${i.x}</button></div>
          <div class="v-view" style="flex:1;position:relative;overflow:hidden"><img src="${photo('scratch', 780, 1000, 0.15)}" style="width:100%;height:100%;object-fit:cover;display:block"><b class="v-part" style="position:absolute;left:50%;top:178px;transform:translateX(-50%);padding:9px 16px;border-radius:20px;background:rgba(0,0,0,.6);white-space:nowrap">Левое переднее крыло</b></div>
          <div class="v-under" style="height:150px;padding:0 24px 24px;display:flex;align-items:center;justify-content:space-between"><button class="v-chip" style="background:rgba(255,255,255,.16)">Без фото</button><button style="width:72px;height:72px;border-radius:36px;background:#fff;box-shadow:0 0 0 4px #000,0 0 0 7px #fff"></button><button class="v-chip" style="background:rgba(255,255,255,.16)">${i.photo}Из фото</button></div></div>`);
        full.append(V.cam);
      },
      steps: [{ say: 'Сняли, обвели пальцем, выбрали вид', do: async (page) => {
        await page.evaluate(() => {
          const { cam, chips, make } = V;
          cam.querySelector('.v-view').append(make('<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%"><path d="M23 60C20 48 42 43 58 44S79 54 72 62S28 73 23 60Q23 55 28 50" fill="none" stroke="#f08c00" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>'));
          cam.querySelector('.v-under').outerHTML = `<div style="background:var(--app-card);color:var(--mantine-color-text);border-radius:22px 22px 0 0;margin-top:-22px;position:relative;padding:16px 16px 44px;display:grid;gap:14px">${chips('Царапина')}<button class="v v-main">Готово</button></div>`;
        });
      } }],
    },
    {
      name: 'Одной строкой', kind: 'look', fixes: [1, 2, 5],
      what: 'Карточки нет вовсе. Точка — это строка списка: деталь, вид, камера. Убрать точку — смахнуть строку.',
      plus: 'вид запоминается: следующая точка сразу такая же. Пять царапин — пять касаний.',
      dom: () => {
        const { i, dot, put, photo } = V;
        const kind = (k) => `<button class="v-row" style="gap:2px;height:26px;color:var(--app-label-2);font-size:15px">${k}<span style="display:contents">${i['chevron-down'].replace('<svg', '<svg style="width:16px;height:16px"')}</span></button>`;
        put(`<div class="v"><div class="v-line" style="padding-top:2px">${dot(1, 'dent')}<div><b>Передний бампер</b>${kind('Вмятина')}</div><span class="v-shot" style="width:44px;height:44px;border-radius:10px"><img src="${photo('dent', 200, 200)}"></span></div>
          <div class="v-line" style="background:var(--app-fill);margin:0 -16px;padding-inline:16px;border:0">${dot(2, 'scratch')}<div><b>Левое переднее крыло</b>${kind('Царапина')}</div><button class="v-ic" data-ink>${i['camera-plus']}</button></div>
          <div class="v-line" style="border:0"><span class="v-dot" style="border:1.5px dashed var(--app-label-3);color:var(--app-label-2)">3</span><div><span style="color:var(--app-label-2)">Коснитесь машины</span><div class="v-dim">тоже царапина</div></div></div></div>`, false);
      },
    },
    {
      name: 'Картинками', kind: 'look', fixes: [1, 4, 5],
      what: 'Вид выбирают глазами, а не читают: шесть картинок. Механик поймёт без языка. «Словами» — вместо тупика «Другое».',
      plus: 'размер одним касанием: монета, ладонь, больше. Он идёт в PDF рядом с повреждением.',
      css: '.v-g{display:grid;grid-template-columns:repeat(3,1fr);gap:8px} .v .v-p{height:80px;border-radius:14px;overflow:hidden;background:var(--app-card);display:flex;flex-direction:column;font-size:13px;font-weight:500} .v .v-p>svg,.v-pen{width:100%;height:54px;display:grid;place-items:center} .v .v-p>span{flex:1;display:grid;place-items:center} .v .v-p[data-on]{background:var(--mantine-color-cobalt-6);color:#fff;box-shadow:0 0 0 2.5px var(--mantine-color-cobalt-6)}',
      dom: () => {
        const { i, dot, car, put, main, name } = V;
        car(238);
        const bg = (k) => `<rect width="108" height="54" fill="url(#m${k})"/><defs><linearGradient id="m${k}" x1="0" y1="0" x2=".4" y2="1"><stop stop-color="#e4e8ec"/><stop offset=".6" stop-color="#b3bac2"/><stop offset="1" stop-color="#cfd4d9"/></linearGradient></defs>`;
        const art = {
          Царапина: '<path d="M22 38Q50 24 86 15M30 40Q54 29 78 24M40 41Q58 33 70 30" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M22 39.5Q50 25.500 86 16.500" stroke="#5b626b" stroke-width="1" fill="none"/>',
          Вмятина: '<defs><radialGradient id="dn" cx=".42" cy=".38"><stop stop-color="#5b636d"/><stop offset=".6" stop-color="#a5adb6"/><stop offset=".85" stop-color="#f4f6f8"/><stop offset="1" stop-color="#c6ccd3"/></radialGradient></defs><ellipse cx="54" cy="27" rx="27" ry="17" fill="url(#dn)"/>',
          Скол: '<path d="M46 16l14-3 9 9-4 12-13 5-11-8z" fill="#fff"/><path d="M49 19l10-2 6 7-3 8-9 3-8-6z" fill="#59616b"/>',
          Трещина: '<path d="M14 12l20 10 6-6 14 16 12-7 10 13 18-4M40 16l6-14M54 32l-8 18M66 25l12-16" stroke="#3d444c" stroke-width="2.2" fill="none" stroke-linejoin="round"/>',
          Ржавчина: '<path d="M30 40q-6-14 8-20t20-2 20 8-4 16-22 5-22-7z" fill="#a0522d"/><circle cx="26" cy="20" r="4" fill="#b4693f"/><circle cx="86" cy="36" r="3" fill="#b4693f"/><path d="M42 30q8-8 18-3" stroke="#6f3517" stroke-width="4" fill="none" stroke-linecap="round"/>',
        };
        put(`<div class="v v-card" style="gap:8px"><div class="v-row">${dot(2, 'scratch')}${name('Левое переднее крыло')}<button class="v-ic" data-ink>${i['camera-plus']}</button></div>
          <div class="v-g">${Object.entries(art).map(([k, d], n) => `<button class="v-p" ${n ? '' : 'data-on'}><svg viewBox="0 0 108 54" preserveAspectRatio="xMidYMid slice">${bg(n)}${d}</svg><span>${k}</span></button>`).join('')}<button class="v-p"><b class="v-pen">${i.microphone}</b><span>Словами</span></button></div>
          <div class="v-row" style="background:var(--app-fill);border-radius:22px;gap:0;padding:3px">${[['Монета', 8], ['Ладонь', 13], ['Больше', 19]].map(([k, r], n) => `<button class="v-chip" style="flex:1;height:44px;justify-content:center;padding:0;background:${n === 1 ? 'var(--app-card)' : 'none'}"><i style="width:${r}px;height:${r}px;border-radius:50%;border:2px solid currentColor"></i>${k}</button>`).join('')}</div></div>`, false);
        main('Точка готова');
      },
    },
    {
      name: 'Строка документа', kind: 'look', fixes: [2, 5],
      what: 'Вместо карточки — сам документ, каким его получит клиент. Меняете касанием по слову: деталь, вид, фото. Каждое слово стоит один раз.',
      plus: 'детали и повреждения ещё и по-арабски. Сейчас в PDF по-арабски только заголовки.',
      dom: () => {
        const { full, car, dot, i, put, main, photo } = V;
        car(300);
        full.querySelector('.jc-pdf').style.display = 'none';
        const row = (n, kind, part, ar, dmg, dar, pic, on) => `<div class="v-row" style="min-height:64px;border-top:.5px solid var(--app-hairline);gap:8px;margin:0 -12px;padding:6px 12px;${on ? 'background:var(--app-fill)' : ''}">${dot(n, kind, true)}<div style="flex:1.5;min-width:0"><b style="font-weight:600;${on ? 'border-bottom:1.5px dotted var(--app-label-2)' : ''}">${part}</b><div class="v-dim" style="font-size:14px" lang="ar">${ar}</div></div><div style="flex:.8"><span style="${on ? 'border-bottom:1.5px dotted var(--app-label-2)' : ''}">${dmg}</span><div class="v-dim" style="font-size:14px" lang="ar">${dar}</div></div>${pic}</div>`;
        put(`<div class="v" style="border:.5px solid var(--app-hairline);border-radius:12px;padding:10px 12px 0;margin-top:4px;overflow:hidden;box-shadow:0 1px 6px rgba(0,0,0,.08)"><div class="v-row" style="justify-content:space-between;padding-bottom:8px"><b style="letter-spacing:.04em">JOB CARD</b><b lang="ar">بطاقة العمل</b></div>
          <div class="v-row v-dim" style="gap:8px;padding:0 0 4px"><span style="width:22px">No.</span><span style="flex:1.5">Part</span><span style="flex:.8">Damage</span><span style="width:44px">Photo</span></div>
          ${row(1, 'dent', 'Front bumper', 'المصد الأمامي', 'Dent', 'انبعاج', `<span class="v-shot" style="width:44px;height:44px;border-radius:8px"><img src="${photo('dent', 200, 200)}"></span>`)}
          ${row(2, 'scratch', 'Front left fender', 'الرفرف الأمامي الأيسر', 'Scratch', 'خدش', `<button class="v-ic" data-ink>${i['camera-plus']}</button>`, true)}</div>`, false);
        main('PDF клиенту');
      },
    },
    {
      name: 'Было или новое', kind: 'act', fixes: [1],
      what: 'Рядом с камерой — та же деталь в прошлый приезд. Сняли — видно, старая это царапина или новая.',
      plus: 'приложение само находит снимок этой детали с прошлого визита и помечает точку: «Новое» или «Было».',
      cut: { y: 290, h: 398 },
      say: 'Поставили точку — рядом прошлый снимок',
      dom: () => {
        const { car, chips, dot, i, put, photo, name } = V;
        car(312);
        put(`<div class="v v-card"><div class="v-row">${dot(2, 'scratch')}${name('Левое переднее крыло')}<span class="v-new"></span></div>
          <div class="v-row" style="gap:8px"><div class="v-shot" style="flex:1;height:112px;position:relative"><img src="${photo('clean', 520, 380)}" style="position:absolute;inset:0"><span class="v-cap">01/09/2026</span></div><button class="v-shot v-now" style="flex:1;height:112px;position:relative">${i['camera-plus']}Снять сейчас</button></div>
          ${chips('', 'one')}</div>`, false);
      },
      css: '.v-cap{position:absolute;left:6px;bottom:6px;padding:2px 8px;border-radius:9px;background:rgba(0,0,0,.6);color:#fff;font-size:13px;font-weight:600}',
      steps: [{ say: 'Сняли: в сентябре было чисто', do: async (page) => {
        await page.evaluate(() => {
          const { photo, chips } = V;
          document.querySelector('.v-now').innerHTML = `<img src="${photo('scratch', 520, 380)}" style="position:absolute;inset:0"><span class="v-cap">Сегодня</span>`;
          document.querySelector('.v-now').innerHTML += '<span style="position:absolute;right:6px;top:6px;height:26px;padding:0 10px;border-radius:13px;background:color-mix(in srgb,#f08c00 16%,#fff);color:color-mix(in srgb,#f08c00 60%,#000);font-size:13px;font-weight:600;display:flex;align-items:center">Новое</span>';
          document.querySelector('.v .v-chips').outerHTML = chips('Царапина', 'one');
        });
      } }],
    },
    {
      name: 'Обойти и сказать', kind: 'act', fixes: [3, 4],
      what: 'Идёте вокруг машины и говорите, что видите. Точки встают сами, списком внизу. Самый смелый вариант.',
      plus: 'голос вместо касаний, руки свободны. ИИ понял не так — «Отменить» или поправить касанием.',
      cut: { y: 66, h: 528 },
      say: 'Держим микрофон и говорим',
      dom: () => {
        const { car, i, put, full } = V;
        car(240);
        const bars = [10, 18, 28, 14, 34, 22, 40, 26, 16, 30, 20, 36, 14, 24, 12, 20, 8];
        put(`<div class="v" style="text-align:center;padding:12px 8px 0"><div style="font-size:20px;font-weight:600;line-height:27px">«Передняя левая дверь — вмятина, капот — скол…»</div><div class="v-row" style="justify-content:center;gap:4px;height:48px;margin-top:14px">${bars.map((h) => `<i style="width:4px;height:${h}px;border-radius:2px;background:currentColor"></i>`).join('')}</div><div class="v-dim" style="margin-top:10px;font-size:15px">Говорите: деталь, потом что с ней</div></div>`, false);
        full.querySelector('.jc-foot').innerHTML = `<button class="v v-main">${i.microphone}Отпустите — готово</button>`;
      },
      steps: [{ say: 'Отпустили — две новые точки на машине', do: async (page) => {
        await other(page, 'voice', 3);
        await page.evaluate(() => {
          const { car, i, dot, put, main } = V;
          car(240);
          const ai = `<span class="ai-mark" style="--s:22px;box-shadow:none">${i.sparkles}</span>`;
          const row = (n, k, p, d, mine) => `<div class="v-line" style="min-height:52px;padding:5px 0">${dot(n, k, true)}<div><b>${p}</b><span class="v-dim">${d}</span></div>${mine ? ai : ''}</div>`;
          put(`<div class="v"><div class="v-row" style="justify-content:space-between"><b style="font-size:17px">Повреждения <span style="color:var(--app-label-2)">4</span></b><button class="v-chip">${i['arrow-back-up']}Отменить 2</button></div>${row(4, 'chip', 'Капот', 'Скол', 1)}${row(3, 'dent', 'Передняя левая дверь', 'Вмятина', 1)}${row(2, 'scratch', 'Левое переднее крыло', 'Царапина')}</div>`, false);
          main(`${i.microphone}Сказать ещё`);
        });
      } }],
    },
    {
      name: 'Сразу в работу', kind: 'act', fixes: [1, 2],
      what: 'В карточке второй вопрос: что с этим делать. Не трогать, полировка или покраска. Фото рядом с видом, видно сразу.',
      plus: '«Покраска» сама ложится строкой в черновик заказа. Клиент её не видит, цену ставите вы.',
      cut: { y: 336, h: 440 },
      say: 'Точка поставлена, работы нет',
      dom: () => {
        const { car, chips, dot, i, put, main, name } = V;
        car(300);
        V.todo = (on, done) => `<div class="v-row" style="background:var(--app-fill);border-radius:24px;gap:0;padding:2px">${['Не трогать', 'Полировка', 'Покраска'].map((k) => `<button class="v-chip" style="flex:1;justify-content:center;padding:0;font-weight:${k === on ? 600 : 500};background:${k === on ? 'var(--app-card)' : 'none'}">${k}</button>`).join('')}</div>${done ?? ''}`;
        put(`<div class="v v-card"><div class="v-row">${dot(2, 'scratch')}${name('Левое переднее крыло')}</div><div class="v-row"><button class="v-ic" data-ink>${i['camera-plus']}</button>${chips('Царапина', 'one')}</div><div class="v-todo" style="display:grid;gap:10px">${V.todo('Не трогать')}</div></div>`, false);
        main('Точка готова');
      },
      steps: [{ say: 'Выбрали «Покраска» — строка в черновике', do: async (page) => {
        await page.evaluate(() => {
          document.querySelector('.v-todo').innerHTML = V.todo('Покраска', `<div class="v-row" style="background:var(--app-card);border-radius:14px;padding:8px 12px;min-height:56px">${V.i.brush}<div style="flex:1;min-width:0"><b style="font-size:15px;font-weight:600">FRONT LEFT FENDER PAINTING</b><div class="v-dim">в черновике · без цены</div></div>${V.i['circle-check'].replace('<svg', '<svg style="color:#1e7b3a"')}</div>`);
        });
      } }],
    },
    {
      name: 'Деталь крупно', kind: 'act', fixes: [3, 1],
      what: 'Поставили точку — машина сама подъезжает к этому месту. Под названием только соседние детали, четыре вместо 32.',
      plus: 'промахнулись — касаетесь соседней, и туда переходит сама точка, а не одно слово.',
      cut: { y: 176, h: 484 },
      say: 'Не крыло, а капот? Он рядом',
      dom: async () => {
        const { full, dot, i, put, chips, car } = V;
        car(330);
        V.near = (name, list) => {
          put(`<div class="v v-card" style="gap:8px"><div class="v-row">${dot(2, 'scratch')}<b style="flex:1;font-size:17px;line-height:21px">${name}</b><button class="v-ic" data-bare>${i.trash}</button><button class="v-ic" data-ink>${i['camera-plus']}</button></div>${chips('', 'one', list)}<div style="height:.5px;background:var(--app-hairline)"></div>${chips('Царапина', 'one')}</div>`, false);
          // nearer: the car's own zoom, to the point
          const c = full.querySelector('canvas.car3d-canvas');
          const p = full.querySelector('.jc-pin[data-picked]').getBoundingClientRect();
          for (let k = 0; k < 3; k++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: p.x + 13, clientY: p.y + 13, bubbles: true, cancelable: true }));
        };
        V.near('Левое переднее крыло', ['Капот', 'Левая дверь', 'Левая фара', 'Бампер']);
        await new Promise((r) => setTimeout(r, 900));
      },
      steps: [{ say: 'Коснулись «Капот» — точка уже на нём', do: async (page) => {
        await other(page, 'bonnet', 1);
        await page.evaluate(async () => {
          const { full, dot, i, put, chips, car } = V;
          car(330);
          put(`<div class="v v-card" style="gap:8px"><div class="v-row">${dot(2, 'scratch')}<b style="flex:1;font-size:17px;line-height:21px">Капот</b><button class="v-ic" data-bare>${i.trash}</button><button class="v-ic" data-ink>${i['camera-plus']}</button></div>${chips('', 'one', ['Левое крыло', 'Правое крыло', 'Решётка', 'Бампер'])}<div style="height:.5px;background:var(--app-hairline)"></div>${chips('Царапина', 'one')}</div>`, false);
          const c = full.querySelector('canvas.car3d-canvas');
          const p = full.querySelector('.jc-pin[data-picked]').getBoundingClientRect();
          for (let k = 0; k < 3; k++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: p.x + 13, clientY: p.y + 13, bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, 900));
        });
      } }],
    },
  ],
};
