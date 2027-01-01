/*
 * №31 карандаша, 01/01/2027 — весь экран «Ещё»: меню разделов. Владелец ничего не объяснил.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-01-31.cjs
 * Данные — демо; имя мастерской, числа, сроки и номера придуманы. WhatsApp сыгран на странице — ничего не уходит.
 */
const fs = require('fs');
const path = require('path');
const ICONS = path.join(__dirname, '../../../app/node_modules/@tabler/icons/icons');
const icon = (n) => fs.readFileSync(path.join(ICONS, 'outline', `${n}.svg`), 'utf8').replace(/<!--[\s\S]*?-->/, '').replace(/\n/g, '');
const I = Object.fromEntries(['checklist', 'list-numbers', 'archive', 'users', 'calendar-check', 'battery-2', 'folder', 'stethoscope', 'package', 'truck', 'chart-bar', 'bell', 'settings', 'cloud-download', 'devices', 'layout-list', 'palette', 'brand-whatsapp', 'search', 'x', 'chevron-right', 'chevron-down', 'plus', 'car', 'check', 'pin', 'pinned', 'arrow-up', 'file-text', 'shield-check', 'id', 'microphone', 'camera', 'clock', 'arrow-back-up', 'building-store', 'dots'].map((n) => [n, icon(n)]));

async function seed(page) {
  await page.evaluate(async () => {
    localStorage.setItem('mygarage.setupDismissed', '1');
    localStorage.setItem('mygarage.lastBackupAt', new Date(Date.now() - 2 * 864e5).toISOString());
    const { db } = await import('/src/db/db.ts');
    const { saveSettings } = await import('/src/services/settings.ts');
    const { addTodo } = await import('/src/services/todos.ts');
    const c = document.createElement('canvas');
    c.width = c.height = 120;
    const g = c.getContext('2d');
    g.fillStyle = '#1c1c1e'; g.fillRect(0, 0, 120, 120); g.fillStyle = '#fff'; g.font = '700 54px Inter, Arial, sans-serif'; g.textAlign = 'center'; g.fillText('OG', 60, 79);
    await saveSettings({ name: 'Oasis Demo Garage', logoDataUrl: c.toDataURL('image/png') });
    const day = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    await addTodo('Call the customer about the bumper', { day });
    await addTodo('Send the photo of the old pads', { day });
    const jobs = (await db.orders.toArray()).filter((o) => [352, 353, 354].includes(o.number));
    for (const [k, o] of jobs.entries()) await db.orders.update(o.id, { queue: k + 1 });
  });
}

/** The garage's WhatsApp played in the page, so the bar has its three tabs, as his. */
async function open(page) {
  await page.evaluate(async (x) => {
    window.I = x;
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    setWaTransport(async (p) => (p === 'status' ? { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true, turns: true } : { chats: [], messages: [], items: [], total: 0, unread: 0, more: false }));
    await refreshWa();
  }, I);
  // the bar's tabs are read as the screens change
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { location.hash = '#/more'; });
  await page.locator('.screen[data-role="top"][data-path="/more"] .garage-card').waitFor();
  // the screen has slid in
  await page.waitForFunction(() => Math.abs(document.querySelector('.screen[data-role="top"][data-path="/more"]').getBoundingClientRect().x) < 0.5 && !document.querySelector('.screen[data-role="top"]').getAnimations().length);
  await page.waitForTimeout(600);
}

function tools() {
  const screen = document.querySelector('.screen[data-role="top"]');
  const body = screen.querySelector('.screen-body');
  const i = window.I;
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstElementChild; };
  const tint = (c) => (c ? `var(--mantine-color-${c}-6)` : 'var(--app-fill)');
  const C = { todo: ['checklist', 'teal', 'Все дела'], queue: ['list-numbers', 'indigo', 'Очередь машин'], archive: ['archive', 'gray', 'Архив заказов'], who: ['users', 'blue', 'Клиенты'], service: ['calendar-check', 'teal', 'Сервис по графику'], warranty: ['battery-2', 'lime', 'Гарантии'], docs: ['folder', 'yellow', 'Документы клиентов'], diag: ['stethoscope', 'red', 'Диагностика'], parts: ['package', 'orange', 'Запчасти'], shops: ['truck', 'cyan', 'Поставщики'], bell: ['bell', 'red', 'Уведомления'], set: ['settings', 'gray', 'Настройки'], stat: ['chart-bar', 'orange', 'Статистика'] };
  /** A row as the app's own: its square with a symbol, the name, a line under it, what stands at its end. */
  const row = (k, { label, sub, right = '', end = i['chevron-right'], cls = '', grey, h } = {}) => {
    const [ic, c, name] = C[k] ?? [k, 'gray', k];
    return `<div class="v-line ${cls}" ${h ? `style="min-height:${h}px"` : ''}><span class="v-sq" style="background:${grey ? 'var(--app-fill)' : tint(c)};color:${grey ? 'inherit' : '#fff'}">${i[ic]}</span><div class="v-l"><span>${label ?? name}</span>${sub ? `<div class="v-dim">${sub}</div>` : ''}</div>${right ? `<span class="v-val">${right}</span>` : ''}<span class="v-end">${end}</span></div>`;
  };
  window.V = {
    screen, body, i, make, row, C, tint,
    /** The whole page of the screen in the option's own hand; the head and the bar stay. */
    page: (html, style = '') => { [...body.children].forEach((x) => { x.style.display = 'none'; }); V.root?.remove(); V.root = make(`<div class="v" style="${style}">${html}</div>`); body.prepend(V.root); return V.root; },
    title: (s) => { screen.querySelector('.nav-title').textContent = s; },
    corner: (html) => { const r = screen.querySelector('.nav-right'); r.innerHTML = ''; r.append(make(html)); },
    day: (n) => { const d = new Date(Date.now() + n * 864e5); return [d.getUTCDate(), d.getUTCMonth() + 1].map((x) => String(x).padStart(2, '0')).join('/'); },
  };
  const css = document.createElement('style');
  css.textContent = `.v,.v *{box-sizing:border-box} .v{font-size:17px;line-height:1.3;color:var(--mantine-color-text);font-variant-numeric:tabular-nums} .v button,button.v{border:0;font:inherit;color:inherit;background:none;padding:0;text-align:left} .v svg{width:20px;height:20px;flex:none;display:block}
    .v-card{background:var(--app-card);border-radius:var(--radius-group,24px);padding:0 16px;overflow:hidden} .v-card+.v-card{margin-top:14px} .v-rowx{display:flex;align-items:center;gap:10px;min-width:0} .v-dim{color:var(--app-label-2);font-size:14px;line-height:19px;font-weight:400}
    .v-line{display:flex;align-items:center;gap:12px;min-height:52px;padding:7px 0;position:relative} .v-line+.v-line::before{content:"";position:absolute;top:0;left:42px;right:-16px;border-top:.5px solid var(--app-hairline)}
    .v-sq{width:30px;height:30px;border-radius:8px;display:grid;place-items:center;flex:none} .v .v-sq svg{width:19px;height:19px} .v-l{flex:1;min-width:0} .v-val{color:var(--app-label-2);font-size:16px;white-space:nowrap} .v-end{display:flex;color:var(--app-label-3)} .v .v-end>svg{width:18px;height:18px}
    .v-warn{color:#b25e00} .v-red{color:#d70015} .v-ok{color:#1e7b3a} .v-head{font-size:14px;font-weight:600;color:var(--app-label-2);padding:0 16px 7px}
    .v .v-chip{height:44px;padding:0 15px;border-radius:22px;background:var(--app-fill);font-size:15px;font-weight:600;white-space:nowrap;flex:none;display:inline-flex;align-items:center;gap:7px} .v .v-chip[data-ink]{background:#1c1c1e;color:#fff}
    .v .v-ic{width:44px;height:44px;border-radius:22px;display:grid;place-items:center;flex:none;background:var(--app-fill)} .v-find{height:48px;border-radius:24px;background:var(--app-card);display:flex;align-items:center;gap:10px;padding:0 6px 0 16px;color:var(--app-label-2)}
    .v-n{min-width:24px;height:24px;border-radius:12px;padding:0 7px;background:#ffefd9;color:#b25e00;font-size:14px;font-weight:700;display:inline-grid;place-items:center}`;
  document.head.append(css);
}

module.exports = {
  n: 31,
  title: 'Экран «Ещё»',
  page: 'Круглая кнопка справа в шапке · меню разделов',
  route: '/more',
  el: '.screen[data-role="top"] .screen-scroll',
  seed,
  open,
  wait: 900,
  now: 'Длинный список одинаковых строк, полтора экрана. Клиенты весят столько же, сколько «На другое устройство».',
  cut: { y: 0, h: 844 },
  tools,
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня и всего 8 касаний на экране — для выводов мало.',
      items: [
        { what: 'Камера с блокировки', n: 2 },
        { what: 'Обратно на «Доску»', n: 2 },
        { what: 'Диагностика', n: 1 },
        { what: 'Вид доски', n: 1 },
        { what: 'Клиенты', n: 0 },
        { what: 'Запчасти, поставщики', n: 0 },
      ],
    },
    logic: [
      { bad: 'Карточка мастерской сверху и строка «Настройки» открывают один и тот же список. Самое заметное место занято повтором.', fix: 'Один вход в настройки.' },
      { bad: '«Поставщики» — вкладка внутри «Запчастей», «Резервная копия» — раздел «Данные» в «Настройках». Здесь они стоят вторым разом.', fix: 'Каждый раздел — в одном месте.' },
      { bad: 'То, что ставят один раз (другое устройство, камера, вид), выглядит как то, что нужно каждый день. До низа — листать.', fix: 'Частое сверху, редкое — в «Настройках».' },
      { bad: 'Клиент, сервис, гарантия, документы, диагностика — всё об одной машине, но это пять отдельных списков.', fix: 'Одна машина — один вход.' },
      { bad: 'Число стоит только у дел и очереди. Что гарантия кончается или машине пора на сервис, на этом экране не видно.', fix: 'Говорить, где ждут, прямо здесь.' },
    ],
    less: ['Карточку мастерской: она ведёт в «Настройки».', '«Поставщики» и «Резервную копию»: есть внутри соседних строк.', 'Пять строк устройства — в «Настройки».'],
  },
  variants: [
    {
      name: 'Четыре строки', kind: 'place', pick: true, fixes: [1, 2, 3, 4, 5],
      what: 'Вместо длинного списка — четыре строки. Внутри строки всё о ней: у «Клиентов» — сервис, гарантии, документы и диагностика вкладками.',
      plus: 'строка говорит, что внутри ждёт: сколько и почему. Молчит — значит, заходить незачем.',
      cut: { y: 0, h: 470 },
      say: 'Весь экран: четыре строки',
      dom: () => {
        const { page, i, C, tint } = V;
        const big = (k, label, sub, n) => `<div class="v-line" style="min-height:84px;gap:14px"><span class="v-sq" style="width:44px;height:44px;border-radius:12px;background:${tint(C[k][1])};color:#fff">${i[C[k][0]].replace('width="24"', '')}</span><div class="v-l"><b style="font-size:18px;font-weight:600">${label}</b><div class="v-dim" style="font-size:15px;line-height:20px">${sub}</div></div>${n ? `<span class="v-n">${n}</span>` : ''}<span class="v-end">${i['chevron-right']}</span></div>`;
        page(`<div class="v-card">${big('who', 'Клиенты и машины', '<span class="v-warn">Сервис — 3, гарантия — 1</span>', 4)}${big('todo', 'Дела и очередь', '<span class="v-warn">Два дела на сегодня</span>', 2)}${big('parts', 'Запчасти', 'Склад, поставщики, цены')}${big('set', 'Настройки', 'Копия сделана 2 дня назад')}</div>`);
        V.root.querySelectorAll('.v-line + .v-line').forEach((x) => x.style.setProperty('--l', '58px'));
      },
      steps: [{ say: 'Внутри «Клиентов» — вкладки', do: (page) => page.evaluate(() => {
        const { page: put, title, i, day } = V;
        title('Клиенты и машины');
        const who = (a, bg, name, car, say) => `<div class="v-line" style="min-height:66px"><span style="width:42px;height:42px;border-radius:21px;background:${bg};color:#fff;display:grid;place-items:center;font-size:15px;font-weight:600">${a}</span><div class="v-l"><b style="font-weight:600">${name}</b><div class="v-dim">${car}</div></div><span class="v-warn" style="font-size:14px;font-weight:600">${say}</span></div>`;
        put(`<div class="v-find">${i.search}<span style="flex:1">Имя, телефон, номер</span></div><div class="v-rowx" style="gap:8px;margin:12px -16px 12px 0;overflow:hidden"><button class="v-chip" data-ink>Все</button><button class="v-chip">Сервис <span class="v-n">3</span></button><button class="v-chip">Гарантии <span class="v-n">1</span></button><button class="v-chip">Документы</button></div>
          <div class="v-card">${who('AM', '#3a6ea5', 'Ahmed Al Mansoori', 'Toyota Camry · A 12345', '')}${who('FH', '#8a5a83', 'Fatima Hassan', 'Lexus RX 350 · B 55120', `до ${day(8)}`)}${who('RM', '#4d7c5b', 'Rahul Mehta', 'Honda Accord · R 7720', 'сервис')}${who('DL', '#7a6a4f', 'Desert Logistics', 'Две машины', 'сервис · 2')}</div>`);
      }) }],
    },
    {
      name: 'Сначала то, что ждёт', kind: 'place', fixes: [1, 5],
      what: 'Тот же список, но строки, где что-то ждёт, сами поднялись наверх. Остальные ниже, тихо, серыми значками.',
      plus: 'под строкой — причина словами: кто, что и до какого числа. Сделали — строка сама опустилась.',
      dom: () => {
        const { page, row, day } = V;
        page(`<div class="v-card">${row('service', { sub: '<span class="v-warn">Трём машинам пора на масло</span>', right: '3', h: 64 })}${row('warranty', { sub: `<span class="v-warn">Lexus RX 350 — до ${day(8)}</span>`, right: '1', h: 64 })}${row('todo', { sub: '<span class="v-warn">Позвонить и отправить фото</span>', right: '2', h: 64 })}</div>
          <div class="v-card">${row('queue', { grey: 1, right: '3' })}${row('archive', { grey: 1 })}${row('who', { grey: 1 })}${row('docs', { grey: 1 })}${row('diag', { grey: 1 })}${row('parts', { grey: 1, label: 'Запчасти и поставщики' })}${row('bell', { grey: 1 })}${row('set', { grey: 1 })}</div>`);
      },
    },
    {
      name: 'Один номер — всё о машине', kind: 'act', fixes: [4], against: 'поиск — свой в каждом разделе, так вы выбрали 02/12. Здесь одно поле ищет о машине везде.',
      what: 'Сверху одно поле. Набрали номер или имя — и под ним всё, что есть об этой машине, из всех разделов сразу.',
      plus: 'чего нет, добавляется отсюда же: «Гарантия — нет» и плюс рядом.',
      cut: { y: 0, h: 560 },
      say: 'Поле стоит первым, список под ним',
      dom: () => {
        const { page, row, i } = V;
        page(`<div class="v-find" style="height:52px;border-radius:26px;margin-bottom:14px">${i.search}<span style="flex:1">Номер, имя, телефон</span><span class="v-ic" style="background:none;color:var(--mantine-color-text)">${i.camera}</span></div>
          <div class="v-card">${row('todo', { right: '2' })}${row('queue', { right: '3' })}${row('archive')}${row('who')}${row('service')}${row('warranty')}${row('docs')}${row('diag')}${row('parts', { label: 'Запчасти и поставщики' })}${row('set')}</div>`);
      },
      steps: [{ say: 'Набрали четыре цифры', do: (page) => page.evaluate(() => {
        const { page: put, row, i, day } = V;
        const add = `<span class="v-ic" style="margin-right:-7px;color:var(--mantine-color-text)">${i.plus}</span>`;
        put(`<div class="v-find" style="height:52px;border-radius:26px;margin-bottom:14px">${i.search}<b style="flex:1;color:var(--mantine-color-text);font-weight:600">7720</b><span class="v-ic" style="background:none">${i.x}</span></div>
          <div class="v-card"><div class="v-line" style="min-height:84px"><img src="/cars/honda-accord.jpg" style="width:88px;height:60px;border-radius:10px;object-fit:cover"><div class="v-l"><b style="font-weight:600">Honda Accord 2017</b><div class="v-dim">R 7720 · Rahul Mehta</div></div><span class="v-end">${i['chevron-right']}</span></div></div>
          <div class="v-card">${row('file-text', { label: 'Заказ №356', right: 'открыт' })}${row('service', { label: 'Сервис', right: `<span class="v-warn">пора с ${day(-4)}</span>` })}${row('docs', { label: 'Документы', right: 'Страховка' })}${row('diag', { right: '2 кода' })}${row('warranty', { label: 'Гарантия', right: 'нет', end: add })}</div>`);
      }) }],
    },
    {
      name: 'Плитки без прокрутки', kind: 'look', fixes: [1, 3], against: 'список с цветными значками вы выбрали для «Настроек» (02/12), «Ещё» — такой же. Здесь плитки, слова мельче.',
      what: 'Двенадцать плиток, всё на одном экране, без цвета. Настройки ушли в угол шестерёнкой.',
      plus: 'удержали плитку — сразу новое: гарантия, документ, клиент. Заходить в раздел не нужно.',
      cut: { y: 0, h: 520 },
      say: 'Всё видно сразу, листать нечего',
      dom: () => {
        const { page, i, C, corner } = V;
        corner(`<button class="v" style="width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center">${i.settings}</button>`);
        const words = { queue: 'Очередь', archive: 'Архив', service: 'Сервис', docs: 'Документы', todo: 'Дела' };
        const t = (k, n) => `<button data-t="${k}" style="position:relative;height:104px;border-radius:20px;background:var(--app-card);display:grid;place-items:center;align-content:center;gap:10px"><span class="v-big">${i[C[k][0]]}</span><span style="font-size:15px;font-weight:500">${words[k] ?? C[k][2]}</span>${n ? `<span class="v-n" style="position:absolute;right:10px;top:10px">${n}</span>` : ''}</button>`;
        page(`<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">${t('who')}${t('parts')}${t('shops')}${t('todo', 2)}${t('queue', 3)}${t('archive')}${t('service', 3)}${t('warranty', 1)}${t('docs')}${t('diag')}${t('bell')}${t('stat')}</div>`);
        document.head.append(V.make('<style>.v .v-big svg{width:28px;height:28px;stroke-width:1.7}</style>'));
      },
      steps: [{ say: 'Удержали «Гарантии»', do: (page) => page.evaluate(() => {
        const { root, make, i, screen } = V;
        const t = root.querySelector('[data-t="warranty"]');
        const r = t.getBoundingClientRect();
        screen.append(make('<div style="position:absolute;inset:0;z-index:30;background:rgba(0,0,0,.28)"></div>'));
        const up = t.cloneNode(true);
        const box = make('<div class="v" style="position:absolute;z-index:31;inset:0"></div>');
        up.style.cssText += `position:absolute;left:${r.x - 3}px;top:${r.y - 3}px;width:${r.width + 6}px;height:${r.height + 6}px`;
        const m = (ic, w) => `<div style="height:52px;display:flex;align-items:center;gap:12px;padding:0 18px;font-size:17px">${i[ic]}${w}</div>`;
        box.append(up, make(`<div style="position:absolute;left:95px;top:${r.y - 124}px;width:232px;border-radius:20px;background:var(--app-card);padding:4px 0">${m('camera', 'Снять карточку')}<div style="border-top:.5px solid var(--app-hairline);margin-left:50px"></div>${m('search', 'Найти по номеру')}</div>`));
        screen.append(box);
      }) }],
    },
    {
      name: 'Меню вместо экрана', kind: 'place', fixes: [1, 2, 3], against: '«Ещё» сейчас — отдельный экран со списком (v1.108). Здесь экрана нет совсем.',
      what: 'Экрана «Ещё» нет. Та же круглая кнопка открывает короткое меню поверх доски — как список машин в заголовке.',
      plus: 'сверху два раздела, где были последними: вернуться — одно касание.',
      dom: async () => {
        const { make, i, C } = V;
        location.hash = '#/';
        await new Promise((r) => setTimeout(r, 1300));
        const top = document.querySelector('.screen[data-role="top"]');
        const at = top.querySelector('[data-more]').getBoundingClientRect();
        const m = (k, label, right = '', b = '') => `<div style="height:48px;display:flex;align-items:center;gap:13px;padding:0 18px;font-size:17px;${b}">${i[C[k][0]]}<span style="flex:1">${label ?? C[k][2]}</span>${right ? `<span style="color:var(--app-label-2);font-size:16px">${right}</span>` : ''}</div>`;
        const gap = '<div style="height:8px;background:var(--app-canvas,#f2f2f7)"></div>';
        top.append(make('<div style="position:absolute;inset:0;z-index:60;background:rgba(0,0,0,.22)"></div>'));
        top.append(make(`<div class="v" style="position:absolute;z-index:61;right:14px;top:${at.bottom + 8}px;width:280px;border-radius:24px;background:var(--app-card);overflow:hidden;padding:0 0 4px"><div style="padding:12px 18px 2px;font-size:13px;font-weight:600;color:var(--app-label-2)">Недавно</div>${m('diag')}${m('shops')}${gap}${m('todo', '', '2').replace('<span style="flex:1"></span>', '<span style="flex:1">Все дела</span>')}${m('queue', 'Очередь машин', '3')}${m('archive')}${gap}${m('who')}${m('service', 'Сервис', '3')}${m('warranty', 'Гарантии', '1')}${m('docs', 'Документы')}${m('parts')}${gap}${m('set')}</div>`));
        document.querySelectorAll('.tabbar, .tab-bar, .quick-plus').forEach((x) => { x.style.zIndex = 1; });
      },
    },
    {
      name: 'Своё наверху', kind: 'act', fixes: [3],
      what: 'Удержали строку и подняли — она стоит сверху крупной плиткой. Остальные ниже обычным списком.',
      plus: 'приложение само замечает, куда вы ходите чаще, и один раз предлагает поднять. Ответили «нет» — больше не спросит.',
      cut: { y: 0, h: 500 },
      say: 'Заметило, что «Диагностику» открываете чаще',
      dom: () => {
        const { page, row, i, C, tint } = V;
        V.draw = (on) => {
          const t = (k, name) => `<div style="height:92px;border-radius:20px;background:var(--app-card);padding:14px;display:flex;flex-direction:column;justify-content:space-between"><span class="v-sq" style="background:${tint(C[k][1])};color:#fff">${i[C[k][0]]}</span><b style="font-weight:600;font-size:16px">${name ?? C[k][2]}</b></div>`;
          const top = `<div style="display:grid;grid-template-columns:repeat(${on ? 3 : 2},1fr);gap:10px;margin-bottom:14px">${t('who')}${t('parts')}${on ? t('diag') : ''}</div>`;
          const ask = on ? `<div class="v-card" style="margin-bottom:14px;background:#1c1c1e;color:#fff"><div class="v-rowx" style="height:52px"><span style="flex:1;font-size:16px">«Диагностика» наверху</span><b style="font-weight:600;font-size:16px">Отменить</b></div></div>` : `<div class="v-card" style="margin-bottom:14px;padding:14px 16px"><div style="font-size:16px;margin-bottom:12px">«Диагностику» открываете чаще других</div><div class="v-rowx"><button class="v-chip" data-ink>${i['arrow-up']}Поднять</button><button class="v-chip">Не нужно</button></div></div>`;
          page(`${top}${ask}<div class="v-card">${row('todo', { right: '2' })}${row('queue', { right: '3' })}${row('archive')}${row('service')}${row('warranty')}${row('docs')}${on ? '' : row('diag')}${row('bell')}${row('set')}</div>`);
        };
        V.draw(false);
      },
      steps: [{ say: '«Поднять» — встала рядом с вашими', do: (page) => page.evaluate(() => V.draw(true)) }],
    },
    {
      name: 'Три вкладки', kind: 'place', fixes: [2, 3],
      what: 'Сверху три слова: «Машины», «Склад», «Мастерская». Под каждым — только своё, без прокрутки.',
      plus: '«＋» справа в строке сразу заводит новое: клиента, гарантию, документ.',
      dom: () => {
        const { page, row, i } = V;
        const add = (n) => `<span class="v-ic" style="margin-right:-7px;color:var(--mantine-color-text)">${i[n]}</span>`;
        page(`<div style="display:grid;grid-template-columns:1fr 1fr 1.25fr;height:48px;border-radius:24px;background:rgba(118,118,128,.16);padding:3px;margin-bottom:14px;font-size:16px;font-weight:600;text-align:center;line-height:42px"><span style="border-radius:21px;background:var(--app-card);box-shadow:0 1px 4px rgba(0,0,0,.1)">Машины</span><span>Склад</span><span>Мастерская</span></div>
          <div class="v-card">${row('who', { end: add('plus'), h: 70 })}${row('service', { right: '<span class="v-n">3</span>', h: 70 })}${row('warranty', { right: '<span class="v-n">1</span>', end: add('plus'), h: 70 })}${row('docs', { end: add('plus'), h: 70 })}${row('diag', { h: 70 })}</div><div class="v-card">${row('queue', { right: '3', h: 70 })}${row('archive', { h: 70 })}</div>`);
      },
    },
    {
      name: 'План мастерской', kind: 'look', fixes: [3, 5], against: 'список с цветными значками вы выбрали для «Настроек» (02/12). Здесь списка нет.',
      what: 'Самый смелый. Не список, а ваша мастерская сверху: касаетесь склада — запчасти, подъёмника — диагностика, стойки — клиенты.',
      plus: 'на плане видно, где ждут: оранжевое число в углу. Машины в боксе — очередь.',
      dom: () => {
        const { page, i, corner, make } = V;
        corner(`<button class="v" style="width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center">${i.settings}</button>`);
        const W = 358, H = 640;
        const room = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#fff"/>`;
        const txt = (x, y, s, sub) => `<text x="${x}" y="${y}" font-size="17" font-weight="600" fill="#1c1c1e">${s}</text>${sub ? `<text x="${x}" y="${y + 20}" font-size="14" fill="#6e6e73">${sub}</text>` : ''}`;
        const dot = (x, y, n) => `<circle cx="${x}" cy="${y}" r="13" fill="#ffefd9"/><text x="${x}" y="${y + 5}" font-size="14" font-weight="700" fill="#b25e00" text-anchor="middle">${n}</text>`;
        const g = 'fill="none" stroke="#8e8e93" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"';
        const car = (x, y, s = 1, fill = '#e5e5ea') => `<g transform="translate(${x} ${y}) scale(${s})" ${g}><path d="M6 24C7 8 16 3 28 3s21 5 22 21v68c0 13-7 19-22 19S6 105 6 92z" fill="${fill}"/><path d="M11 42c6-6 28-6 34 0l-4 13c-6-3-20-3-26 0zM14 88c6 3 22 3 28 0l3 9c-7 5-27 5-34 0z" fill="#fff"/><path d="M15 55v33M41 55v33M6 39l-5 3M50 39l5 3"/></g>`;
        page(`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="width:${W}px;height:${H}px;font-family:inherit">
          ${room(4, 4, 168, 196)}${room(180, 4, 174, 196)}${room(4, 208, 350, 236)}${room(4, 452, 168, 184)}${room(180, 452, 174, 184)}
          <g ${g}><path d="M22 134h104a10 10 0 0 1 10 10v40h-22v-26H22z" fill="#e5e5ea"/><rect x="42" y="139" width="26" height="14" rx="2" fill="#fff"/>${[[48, 102], [92, 102], [56, 180]].map(([x, y]) => `<path d="M${x - 15} ${y + 7}q0-12 15-12t15 12q-15 7-30 0z" fill="#fff"/><circle cx="${x}" cy="${y - 2}" r="8" fill="#e5e5ea"/>`).join('')}</g>${txt(20, 36, 'Клиенты', 'Стойка')}
          <g ${g}>${[92, 124, 156].map((y) => `<path d="M198 ${y + 22}h138" stroke-width="3" stroke="#aeaeb2"/>${[0, 1, 2, 3].map((k) => `<rect x="${202 + k * 34}" y="${y + (k % 2 ? 4 : 0)}" width="${k % 2 ? 22 : 27}" height="${k % 2 ? 16 : 20}" rx="2.5" fill="#e5e5ea"/>`).join('')}`).join('')}</g>${txt(196, 36, 'Запчасти', 'Склад, поставщики')}
          <g ${g}><path d="M26 290v130M108 290v130" stroke-width="5" stroke="#aeaeb2"/><path d="M26 316h20M88 316h20M26 394h20M88 394h20" stroke-width="5" stroke="#aeaeb2"/></g>${car(39, 300)}${car(154, 300)}${car(214, 300)}${car(274, 300)}${txt(20, 240, 'Диагностика', 'Подъёмник')}<text x="338" y="240" font-size="17" font-weight="600" fill="#1c1c1e" text-anchor="end">Очередь · 3</text>
          <g ${g}><rect x="24" y="524" width="52" height="88" rx="4" fill="#e5e5ea"/><path d="M24 553h52M24 583h52M44 538h12M44 568h12M44 598h12"/><rect x="92" y="524" width="60" height="88" rx="4" fill="#e5e5ea"/><path d="M92 553h60M92 583h60M114 538h16M114 568h16M114 598h16"/></g>${txt(20, 484, 'Документы', 'Архив заказов')}
          <g ${g}><rect x="204" y="540" width="126" height="70" rx="7" fill="#e5e5ea"/><path d="M204 562h126M230 532v14M304 532v14M224 580h16M259 580h16M294 580h16M224 596h16M259 596h16"/></g>${txt(196, 484, 'Дела и сроки', 'Сервис, гарантии')}${dot(332, 478, 6)}
          <path d="M4 200V4h350v632H4V208" fill="none" stroke="#1c1c1e" stroke-width="4" stroke-linejoin="round"/><path d="M4 204h60M112 204h124M284 204h70M176 4v100M176 150v54M4 448h110M160 448h80M288 448h66M176 448v76M176 568v68" fill="none" stroke="#1c1c1e" stroke-width="4" stroke-linecap="round"/><path d="M354 270v124" stroke="#f2f2f7" stroke-width="7"/><path d="M354 270v124" stroke="#8e8e93" stroke-width="3" stroke-dasharray="7 7"/></svg>`);
        void make;
      },
    },
    {
      name: 'Одни слова', kind: 'look', fixes: [1, 3], against: 'список с цветными значками вы выбрали для «Настроек» (02/12), «Ещё» — такой же. Здесь значков нет.',
      what: 'Ни значков, ни карточек: крупные слова в столбик. Редкое — мелко, одной строкой внизу.',
      plus: 'рядом со словом — что прибавилось с прошлого раза: «＋2». Открыли — счёт начался заново.',
      dom: () => {
        const { page } = V;
        const w = (s, n) => `<div style="height:54px;display:flex;align-items:center;gap:12px;font-size:26px;font-weight:700;letter-spacing:-.02em">${s}${n ? `<span class="v-ok" style="font-size:17px;font-weight:600;letter-spacing:0">＋${n}</span>` : ''}</div>`;
        const s = (x) => `<span style="height:44px;display:inline-flex;align-items:center;white-space:nowrap">${x}</span>`;
        page(`<div style="padding:4px 6px 0">${w('Клиенты', 2)}${w('Запчасти')}${w('Поставщики')}${w('Дела', 2)}${w('Очередь машин')}${w('Архив')}<div style="height:14px"></div>${w('Сервис')}${w('Гарантии', 1)}${w('Документы', 3)}${w('Диагностика', 1)}<div style="display:flex;gap:0 20px;flex-wrap:wrap;margin-top:12px;padding-top:6px;border-top:.5px solid var(--app-hairline);font-size:16px;color:var(--app-label-2)">${s('Настройки')}${s('Уведомления')}${s('Вид')}</div></div>`);
      },
    },
    {
      name: 'Все сроки вместе', kind: 'act', fixes: [4, 5],
      what: 'Сроки сервиса, гарантий и документов лежат в трёх списках. Здесь они вместе — карточкой «Сроки», ближайшее впереди.',
      plus: 'одна лента сроков по всем машинам. Касание — готовое сообщение клиенту, уйдёт только после «Проверить и отправить».',
      cut: { y: 0, h: 560 },
      say: 'Три раздела стали одной карточкой',
      dom: () => {
        const { page, row, i, day } = V;
        const d = (n, w, on) => `<div style="flex:1;text-align:center;border-radius:14px;padding:9px 0;${on ? 'background:#1c1c1e;color:#fff' : 'background:var(--app-canvas,#f2f2f7)'}"><b style="font-size:22px;display:block;line-height:26px">${n}</b><span style="font-size:13px;${on ? '' : 'color:var(--app-label-2)'}">${w}</span></div>`;
        page(`<div class="v-card" style="padding:14px 16px 16px"><div class="v-rowx" style="margin-bottom:12px"><b style="flex:1;font-size:18px;font-weight:600">Сроки</b><span class="v-end">${i['chevron-right']}</span></div><div class="v-rowx" style="gap:8px">${d(1, 'сегодня', 1)}${d(3, 'на неделе')}${d(2, `до ${day(30)}`)}</div></div>
          <div class="v-card">${row('todo', { right: '2' })}${row('queue', { right: '3' })}${row('archive')}${row('who')}${row('diag')}${row('parts', { label: 'Запчасти и поставщики' })}${row('set')}</div>`);
      },
      steps: [{ say: 'Открыли «Сроки»: что кончается и у кого', do: (page) => page.evaluate(() => {
        const { page: put, title, row, i, day } = V;
        title('Сроки');
        const go = `<span class="v-ic" style="margin-right:-7px;color:#1e7b3a">${i['brand-whatsapp']}</span>`;
        const r = (k, label, sub) => row(k, { label, sub, end: go, h: 64 });
        put(`<div class="v-head">Сегодня</div><div class="v-card" style="margin-bottom:16px">${r('docs', 'Страховка', 'Toyota Camry · A 12345')}</div><div class="v-head">На неделе</div><div class="v-card" style="margin-bottom:16px">${r('service', 'Замена масла', `Honda Accord · R 7720 · ${day(2)}`)}${r('service', 'Тормозная жидкость', `Kia Sportage · ${day(4)}`)}${r('warranty', 'Гарантия, аккумулятор', `Lexus RX 350 · B 55120 · ${day(7)}`)}</div><div class="v-head">Позже</div><div class="v-card">${r('docs', 'Mulkiya', `Nissan Patrol · ${day(19)}`)}${r('service', 'Масло в коробке', `Toyota Hilux · ${day(27)}`)}</div>`);
      }) }],
    },
  ],
};
