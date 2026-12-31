/* «10 вариантов», замечание №5 (31/12/2026): доска ПК целиком («Карточки», 1920×1014). Выбрал владелец, без объяснений. */
const demo = require('./board-demo.cjs');

module.exports = {
  n: 5,
  title: 'Доска целиком',
  page: 'Доска · ПК · весь экран',
  route: '/',
  screen: [1920, 1014],
  el: '.page-shell',
  now: 'Одинаковые карточки по шесть в ряд. Целиком видно 18 машин, почти все — ваш ход.',
  seed: demo.seed,
  open: (page) => page.waitForSelector('.dcard'),
  tools: demo.tools,
  study: {
    taps: { since: 'Счёт с 31/12/2026 — один день, выводов по нему не делаю.', items: [{ what: 'Вид «Карточки»', n: 1 }, { what: 'Вид «Список»', n: 1 }, { what: 'Вид «Список и машина»', n: 1 }, { what: 'Вкладки, «Queue», «Вид»', n: 0 }] },
    logic: [
      { bad: 'Числа не сходятся: «All» меньше, чем вкладки вместе. Машины, которые ждут оплаты, видны только у «Customer». В сумму «In the workshop» входят машины, которых здесь нет, и цены, которые ещё не все.', fix: 'К оплате — отдельным числом, сумма — о том, что с ней делать.' },
      { bad: 'Порядок не говорит, за что браться: два дня стоят перед двумя неделями. Открыли машину посмотреть и вернулись — она прыгнула на первое место.', fix: 'Дольше ждёт — выше. Просмотр места не меняет.' },
      { bad: '«Поставить цену» и «сказать цену» — два разных дела, а карточки вперемешку и одного цвета.', fix: 'Каждому делу — своё место.' },
      { bad: 'Чтобы сделать хоть что-то, с доски уходят: открыть, сделать, вернуться — и так с каждой машиной.', fix: 'Делать подряд, не уходя.' },
      { bad: 'Машины, с которыми сейчас ничего не сделать, занимают столько же места, сколько ваши.', fix: 'Чужой ход — тише и меньше.' },
      { bad: 'Лучшее место занято редким: пустая «Queue», «Archive», полоса с датой. «Вид» — и круглая кнопка сверху, и три значка под ней.', fix: 'Одна строка сверху, редкое — значками.' },
    ],
    less: ['Полосу «Board» с датой: раздел уже выбран слева.', 'Сумму «In the workshop» в нынешнем виде.', 'Число у «Archive»: дела в нём нет.', '«Queue», пока очередь пуста.', 'Одну из двух кнопок вида.'],
  },
  variants: [
    {
      name: 'Моё и чужое', kind: 'place', pick: true, fixes: [1, 2, 3, 4, 5, 6], against: 'с v0.75 карточки стоят одной сеткой без разделов. Здесь разделов два — по вашим двум делам.',
      what: 'Слева только ваш ход, двумя делами: сказать цену и поставить цену. Дольше ждёт — первой. Справа узко и тихо — все остальные.',
      plus: '«Send in turn»: готовые сметы одна за другой. Каждую видите и отправляете сами, следующая открывается сама.',
      dom: () => {
        const { mine, others, old, pic, m, n0, sum, icon, pay, screen, short } = V;
        const card = (c) => `<div class="v-card" style="width:264px">${pic(c, '100%', 104, 0)}<div style="padding:9px 12px 11px"><div class="v-row v-sp"><b class="v-clip">${c.name}</b><b class="v-num v-s ${c.late ? 'v-red' : 'v-dim'}">${c.time}</b></div><div class="v-row" style="height:24px;margin-top:2px">${c.plate || '<span class="v-dim v-s">No plate</span>'}<span class="v-dim v-s v-clip">${c.who}</span></div><div class="v-clip" style="margin-top:4px;font-size:13px">${c.open.length ? `<span style="color:#69317f">${c.open.map((l) => l.name).join(', ')}</span>` : `<b style="font-size:15px">${m(c.sum)}</b>`}</div></div></div>`;
        const block = (title, tail, btn, list) => `<div class="v-row" style="height:46px;gap:10px"><b style="font-size:19px">${title}</b><span class="v-dim" style="font-size:17px">${tail}</span><button class="v-btn ${btn[1]}" style="margin-left:auto;height:38px;border-radius:19px;padding:0 18px">${btn[0]}</button></div><div style="display:grid;grid-template-columns:repeat(4,264px);gap:14px 16px;margin:6px 0 16px">${list.map(card).join('')}</div>`;
        const G = [['Customer', 'client'], ['Supplier', 'supplier'], ['Mechanics', 'mech'], ['Not here', 'away']];
        const row = (c) => `<div class="v-row v-line" style="height:43px;gap:10px"><b class="v-clip" style="width:168px;font-weight:500">${c.name}</b><span class="v-dim v-num" style="width:54px;font-size:13px">${c.number || '—'}</span><span class="v-dim v-clip" style="flex:1;font-size:13px">${short(c)}</span><span class="v-num v-dim" style="font-size:13px">${c.time}</span></div>`;
        screen(`<div style="display:flex;gap:40px;height:100%"><div style="width:1104px;flex-shrink:0">${block('Tell the price', `${mine.tell.length} · ${n0(sum(mine.tell))} AED`, [`${icon.send} Send in turn`, 'v-ink'], mine.tell.slice(0, 8))}${block('Set the price', `${mine.need.length} · ${mine.need.reduce((s, c) => s + c.open.length, 0)} lines`, [`${icon.plus} Price in turn`, ''], mine.need)}</div>
          <div style="flex:1;min-width:0"><div class="v-row" style="height:46px;justify-content:flex-end;gap:8px"><button class="v-btn">To pay ${pay.length} · ${n0(sum(pay))}</button><button class="v-btn">Debts 1</button><button class="v-round">${icon.dots}</button></div>
            <div class="v-card" style="padding:14px 18px 10px;margin-top:6px"><b style="font-size:17px">With others <span class="v-dim">${others.length}</span></b>${G.map(([w, k]) => { const l = old(others.filter((c) => c.tab === k)); return l.length ? `<div class="v-dim v-s" style="font-weight:600;padding:13px 0 5px">${w} ${l.length}</div>${l.map(row).join('')}` : ''; }).join('')}</div></div></div>`);
      },
      steps: [{ say: '«Send in turn» — первая смета в «Проверить и отправить», дальше сама следующая', do: (page) => page.evaluate(() => {
        const { mine, pic, m, icon, make } = V;
        const c = mine.tell[0];
        document.body.append(make(`<div class="v" style="position:fixed;inset:0;z-index:60;background:rgb(0 0 0/.36);display:grid;place-items:center"><div style="width:620px;background:#fff;border-radius:20px;padding:22px 24px"><div class="v-row v-sp"><b style="font-size:19px">Check and send</b><span class="v-row" style="gap:12px"><span class="v-dim v-num">1 of ${mine.tell.length}</span><span class="v-dim">${icon.x}</span></span></div>
          <div style="display:flex;gap:3px;margin:12px 0 18px">${mine.tell.map((_, i) => `<b style="flex:1;height:4px;border-radius:2px;background:${i ? '#e5e5ea' : '#1c1c1e'}"></b>`).join('')}</div><div class="v-row" style="gap:14px">${pic(c, 88, 60, 10)}<div><b style="font-size:16px">${c.name}</b><div class="v-row" style="margin-top:5px">${c.plate}<span class="v-dim">${c.who}</span></div></div><b class="v-num" style="margin-left:auto;font-size:20px">${m(c.sum)}</b></div>
          <div style="margin-top:16px;padding:14px 16px;border-radius:14px;background:#f2f2f7;font-size:15px;line-height:1.5">Hello ${c.who.split(' ')[0]}! The quotation for your ${c.name} is ready: ${m(c.sum)} AED with VAT.<div class="v-row" style="margin-top:10px;font-weight:600">${icon.pdf} Quotation.pdf</div></div><div class="v-row" style="margin-top:18px;gap:10px"><button class="v-btn" style="height:46px;border-radius:23px;padding:0 24px">Later</button><button class="v-btn v-ink" style="height:46px;border-radius:23px;flex:1;font-size:16px">${icon.send} Send, next</button></div></div></div>`));
      }) }],
    },
    {
      name: 'Лист цен', kind: 'act', fixes: [2, 4, 5],
      what: 'Шесть машин без цены — это одиннадцать чисел. Все строки без цены со всех машин одним листом: набрал, Enter, следующая.',
      plus: 'отметили строки у разных машин — одна заявка в магазин сразу на все, у каждой своя марка и VIN. Уходит через «Проверить и отправить».',
      dom: () => {
        const { mine, others, pic, icon, screen, m, short, old } = V;
        const LAST = ['80 · Nov', '65 · Nov', '140 · Oct', '—', '45 · Nov', '120 · Oct', '35 · Sep', '260 · Oct', '55 · Nov', '90 · Dec', '180 · Nov'];
        let k = -1;
        const rows = mine.need.map((c) => `<div class="v-row" style="height:52px;gap:12px;margin-top:7px">${pic(c, 62, 42, 8)}<b style="font-size:15px">${c.name}</b>${c.plate}<span class="v-dim">${c.who}</span><span class="v-dim v-num" style="margin-left:auto">${c.time}</span></div>${c.open.map((l) => { k++; return `<div class="v-row v-line" data-line="${k}" style="height:46px;gap:16px;padding-left:12px"><b data-tick style="width:20px;height:20px;border-radius:6px;box-shadow:inset 0 0 0 1.5px #b5b5ba;flex-shrink:0;display:grid;place-items:center;color:#fff"></b><span style="flex:1;font-size:15px">${l.name}</span><span class="v-dim v-num" style="width:110px">${LAST[k] ?? '—'}</span><span class="v-in ${k ? 'v-in0' : ''}" data-cost style="width:112px">${k ? '' : '80'}</span><span class="v-in v-in0" data-price style="width:112px"></span></div>`; }).join('')}`).join('');
        screen(`<div style="display:flex;gap:28px;height:100%"><div style="width:1140px;flex-shrink:0"><div class="v-row" style="height:46px;gap:10px"><button class="v-btn">${icon.back} Cars</button><b style="font-size:19px">Prices</b><span class="v-dim" style="font-size:17px" data-left>${k + 1} left</span><span style="margin-left:auto" data-ask></span></div>
          <div class="v-card" style="padding:4px 20px 12px;height:918px"><div class="v-row v-dim v-s" style="height:34px;gap:16px;padding-left:12px;font-weight:600"><span style="width:20px"></span><span style="flex:1">Part or work</span><span style="width:110px">Last time</span><span style="width:112px;text-align:right">Cost</span><span style="width:112px;text-align:right">Customer</span></div>${rows}</div></div>
          <div style="flex:1;min-width:0"><div class="v-row" style="height:46px"><b style="font-size:17px">Other cars <span class="v-dim">${mine.tell.length + others.length}</span></b></div><div class="v-card" style="padding:4px 18px;height:918px">${[...mine.tell, ...old(others)].map((c) => `<div class="v-row v-line" style="height:47px;gap:10px"><b class="v-clip" style="width:190px;font-weight:500">${c.name}</b><span class="v-dim v-clip" style="flex:1;font-size:13px">${short(c)}</span><span class="v-num" style="font-size:13px">${c.sum ? m(c.sum) : ''}</span><span class="v-num v-s ${c.late ? 'v-red' : 'v-dim'}" style="width:62px;text-align:right">${c.time}</span></div>`).join('')}</div></div></div>`);
      },
      steps: [{ say: 'Три цены набраны, ещё три строки отмечены — одна заявка в магазин', do: (page) => page.evaluate(() => {
        const { icon, make } = V;
        const row = (i) => document.querySelector(`[data-line="${i}"]`);
        const val = (el, t) => { el.className = 'v-num'; el.style.cssText = 'width:112px;text-align:right;font-weight:600;font-size:15px;padding-right:10px'; el.textContent = t; };
        [['80', '110.00'], ['65', '90.00'], ['140', '195.00']].forEach(([a, b], i) => { val(row(i).querySelector('[data-cost]'), a); val(row(i).querySelector('[data-price]'), b); row(i).style.background = '#f4faf5'; });
        for (const i of [4, 5, 7]) { const t = row(i).querySelector('[data-tick]'); t.style.cssText += 'background:#1c1c1e;box-shadow:none'; t.innerHTML = icon.ok.replace(/width="18" height="18"/, 'width="14" height="14"'); }
        document.querySelector('[data-left]').textContent = `${document.querySelectorAll('[data-line]').length - 3} left`;
        document.querySelector('[data-ask]').replaceWith(make(`<button class="v-btn v-ink" style="margin-left:auto;height:40px;border-radius:20px;padding:0 18px">${icon.truck} Ask shops · 3 parts, 2 cars</button>`));
      }) }],
    },
    {
      name: 'По одной', kind: 'act', fixes: [2, 3, 4, 5, 6], against: 'доска перестаёт быть обзором: сетка остаётся за кнопкой «All cars».',
      what: 'Выбирать не нужно: на экране одна машина и одно дело. Сделали — следующая. Дольше ждёт — раньше.',
      plus: 'обход с итогом: видно, сколько осталось, «Later» возвращает машину в конце круга.',
      dom: () => {
        window.V.one = (n) => {
          const { mine, pic, icon, m, screen, cars } = V;
          const list = [...mine.need, ...mine.tell];
          const c = [mine.need[0], mine.tell[0]][n];
          const at = n ? mine.need.length : 0;
          screen(`<div class="v-row v-sp" style="height:46px"><b style="font-size:17px" class="v-num">${at + 1} of ${list.length}</b><button class="v-btn">All cars ${cars.length}</button></div><div style="display:flex;gap:4px;margin-top:6px">${list.map((_, i) => `<b style="flex:1;height:4px;border-radius:2px;background:${i <= at ? '#1c1c1e' : '#d9d9de'}"></b>`).join('')}</div>
            <div class="v-card" style="width:1180px;margin:34px auto 0;border-radius:20px;padding:26px 28px"><div class="v-row" style="gap:24px;align-items:flex-start">${pic(c, 400, 225, 14)}<div style="flex:1"><div class="v-row v-sp"><b style="font-size:28px">${c.name}</b><b class="v-num ${c.late ? 'v-red' : ''}" style="font-size:20px">${c.time}</b></div><div class="v-row" style="margin-top:12px;zoom:1.35">${c.plate}<span class="v-dim">${c.who}</span></div><div class="v-row" style="margin-top:26px;gap:10px"><button class="v-btn" style="height:42px;border-radius:21px">${icon.chat} Chat</button><button class="v-btn" style="height:42px;border-radius:21px">${icon.truck} Ask shops</button><button class="v-btn" style="height:42px;border-radius:21px">Open job</button></div></div></div>
              <div style="margin-top:20px">${c.lines.map((l) => `<div class="v-row v-sp v-line" style="height:52px;font-size:16px"><span>${l.name}</span>${l.sum ? `<b class="v-num">${m(l.sum)}</b>` : `<span class="v-in ${l === c.open[0] ? '' : 'v-in0'}" style="width:130px;height:38px">${l === c.open[0] ? '110' : ''}</span>`}</div>`).join('')}</div>
              <div class="v-row v-line" style="padding-top:18px;gap:12px"><b style="font-size:24px" class="v-num">${m(c.sum)}${c.open.length ? ' <span class="v-dim">+ ?</span>' : ''}</b><button class="v-btn" style="margin-left:auto;height:52px;border-radius:26px;padding:0 28px;font-size:16px">Later</button><button class="v-btn v-ink" style="height:52px;border-radius:26px;padding:0 34px;font-size:17px">${n ? `${icon.send} Check and send` : `${icon.ok} Save, next`}</button></div></div>
            <div style="position:absolute;left:22px;right:28px;bottom:22px;display:flex;justify-content:center;gap:8px">${list.map((x, i) => `<div style="${i < at ? 'opacity:.3;' : ''}${i === at ? 'outline:3px solid #1c1c1e;outline-offset:2px;border-radius:10px' : ''}">${pic(x, 96, 64, 10)}</div>`).join('')}</div>`);
        };
        window.V.one(0);
      },
      steps: [{ say: 'Цены закончились — пошли готовые сметы', do: (page) => page.evaluate(() => V.one(1)) }],
    },
    {
      name: 'Где деньги', kind: 'look', fixes: [1, 2, 3, 6],
      what: 'Вместо вкладок и суммы — одна полоса: где сейчас деньги. Ширина куска — сколько денег. Карточки прежние, дорогие первыми.',
      plus: 'видно, сколько лежит несказанным клиенту. Касание куска оставляет на доске его машины.',
      dom: () => {
        const { mine, by, sum, n0, pay, screen, cars, old, icon } = V;
        const P = [['Not told', mine.tell, '#1c1c1e', '#fff'], ['With customer', by('waitAnswer'), '#f3dfb6', '#5c3a00'], ['In work', by('work'), '#cfe3f7', '#0b3f73'], ['To pay', pay, '#cdebd6', '#14532a']];
        const list = [...mine.tell].sort((a, z) => z.sum - a.sum).concat([...mine.need].sort((a, z) => z.sum - a.sum), old(cars.filter((c) => c.tab !== 'me' && c.sum)));
        for (const c of cars) { const a = c.el.querySelector('.dcard-amount .money, .dcard-amount'); if (a && c.open.length) c.el.querySelector('.dcard-amount').innerHTML = `<span class="v v-dim">${V.m(c.sum)} + ?</span>`; }
        screen(`<div style="display:flex;gap:4px;height:76px">${P.map(([w, l, bg, ink]) => `<div style="flex:${Math.max(sum(l), 330000)};background:${bg};color:${ink};border-radius:14px;padding:11px 16px;min-width:0"><div style="font-size:13px;opacity:.85">${w} · ${l.length}</div><b style="font-size:23px" class="v-num">${n0(sum(l))}</b></div>`).join('')}<div style="width:190px;border-radius:14px;padding:11px 16px;box-shadow:inset 0 0 0 1.5px #c7c7cc"><div class="v-dim" style="font-size:13px">No price yet</div><b style="font-size:23px">${mine.need.length} <span class="v-dim" style="font-size:15px;font-weight:500">cars</span></b></div><button class="v-round" style="width:44px;height:44px;border-radius:22px;align-self:center;margin-left:10px">${icon.dots}</button></div>
          <div class="list dboard-grid" style="margin-top:18px">${list.map((c) => c.el.outerHTML).join('')}</div>`);
        document.querySelectorAll('.v-screen .dcard').forEach((e) => { e.style.order = ''; });
      },
      css: '.dcard .dmarks{position:absolute;left:10px;top:10px}.dcard .ddue{background:#fff;border-radius:12px;height:24px;padding:0 9px}.dstep[data-late] .dstep-time{color:#c4001a!important}',
    },
    {
      name: 'Фраза', kind: 'look', fixes: [1, 3, 6],
      what: 'Заголовок, дата, вкладки, сумма, очередь и виды сложены в одну фразу. Числа в ней нажимаются — это и есть вкладки.',
      plus: 'доска говорит главное словами: сколько денег ждёт одного вашего сообщения. Касание — эти машины.',
      dom: () => {
        const { mine, others, sum, n0, screen, icon, pic, m, short } = V;
        const N = (n, on) => `<span style="color:var(--mantine-color-text);${on ? 'box-shadow:0 3px 0 #1c1c1e' : ''}">${n}</span>`;
        const cl = others.filter((c) => c.tab === 'client').length, me = others.filter((c) => c.tab === 'mech').length;
        const card = (c) => `<div>${pic(c, '100%', 150, 12)}<div class="v-row v-sp" style="margin-top:9px"><b style="font-size:15px" class="v-clip">${c.name}</b><b class="v-num" style="font-size:15px">${c.open.length ? `${c.open.length} price${c.open.length > 1 ? 's' : ''}` : m(c.sum)}</b></div><div class="v-row v-sp" style="height:26px"><span class="v-row">${c.plate}<span class="v-dim v-s v-clip">${c.who}</span></span><span class="v-num v-s ${c.late ? 'v-red' : 'v-dim'}" style="font-weight:600">${c.time}</span></div></div>`;
        void short;
        screen(`<div class="v-row v-sp" style="align-items:flex-start;padding-top:12px"><div><div style="font-size:33px;line-height:1.35;font-weight:650;letter-spacing:-.015em;color:#8e8e93">${N(`${mine.need.length + mine.tell.length} cars`, 1)} wait for you. ${N(cl)} for customers, ${N(me)} with mechanics.</div><div style="font-size:19px;margin-top:8px;color:#6e6e73"><b style="color:#1c1c1e">${n0(sum(mine.tell))} AED</b> is ready, customers are not told.</div></div><div class="v-row"><button class="v-round" style="width:44px;height:44px;border-radius:22px">${icon.find}</button><button class="v-round" style="width:44px;height:44px;border-radius:22px">${icon.dots}</button></div></div>
          <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:26px 18px;margin-top:34px">${[...mine.tell, ...mine.need].map(card).join('')}</div>`, '#fff');
      },
    },
    {
      name: 'Все сразу', kind: 'look', fixes: [2, 5, 6], against: 'имя и сумма уходят под мышь, а вы просили их на карточке (v0.81).',
      what: 'Убрано почти всё. Одни фото, и все машины видны без прокрутки. Цветные — ваш ход, серые — чужой.',
      plus: 'доска сама подбирает размер: 12 машин — крупно, 40 — мельче, прокрутки нет никогда. Пришёл ответ — фото становится цветным.',
      dom: () => {
        const { mine, others, old, screen, icon, pic } = V;
        const t = (c, on) => `<div>${pic(c, '100%', 186, 10).replace('style="', `style="${on ? '' : 'filter:grayscale(1);opacity:.55;'}`)}<div class="v-row v-sp" style="height:32px">${c.plate || `<b style="font-size:13px">${c.name}</b>`}<b class="v-num ${c.late && on ? 'v-red' : on ? '' : 'v-dim'}" style="font-size:14px">${c.time}</b></div></div>`;
        screen(`<div class="v-row v-sp" style="height:42px"><b style="font-size:20px">${mine.need.length + mine.tell.length} yours <span class="v-dim" style="font-weight:500">of ${V.cars.length}</span></b><div class="v-row"><button class="v-round">${icon.find}</button><button class="v-round">${icon.dots}</button></div></div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:12px 14px;margin-top:10px">${old([...mine.tell, ...mine.need]).map((c) => t(c, 1)).join('')}${old(others).map((c) => t(c, 0)).join('')}</div>`, '#fff');
      },
    },
    {
      name: 'Табло', kind: 'look', fixes: [2, 3, 5, 6], against: 'доска без фото — ближе к «Списку», чем к карточкам, которые вы открываете.',
      what: 'Как табло вылета: одна строка — одна машина, сорок машин без прокрутки. Чёрным — ваш ход, серым — чужой.',
      plus: '«Wall» — то же табло на телевизоре в цеху для механиков: номер, машина, работа, срок. Без цен и имён клиентов.',
      dom: () => {
        const { mine, others, old, screen, icon, short, m } = V;
        const list = [...mine.tell, ...mine.need, ...old(others)];
        const row = (c) => { const my = c.tab === 'me'; return `<div class="v-row v-line" style="height:58px;gap:14px;${my ? '' : 'color:#8e8e93'}"><b class="v-num ${c.late ? 'v-red' : ''}" style="width:74px;font-size:17px;white-space:nowrap;${my ? '' : 'font-weight:500'}">${c.time}</b><span style="width:100px;${my ? '' : 'opacity:.6'}">${c.plate || '—'}</span><b class="v-clip" style="width:226px;font-size:17px;${my ? '' : 'font-weight:500'}">${c.name}</b><span class="v-clip" style="flex:1">${c.kind === 'needPrice' ? `${c.open.length} without price` : short(c)}</span><b class="v-num" style="font-size:16px;${my ? '' : 'font-weight:500'}">${c.sum ? `${m(c.sum)}${c.open.length ? ' + ?' : ''}` : ''}</b></div>`; };
        const half = Math.ceil(list.length / 2);
        screen(`<div class="v-row v-sp" style="height:46px"><b style="font-size:20px">Board <span class="v-dim" style="font-weight:500">${mine.need.length + mine.tell.length} yours · ${others.length} others</span></b><div class="v-row"><button class="v-btn" style="height:38px;border-radius:19px">${V.S('<rect x="3" y="5" width="18" height="12" rx="1.5"/><path d="M8 21h8M12 17v4"/>')} Wall</button><button class="v-round">${icon.find}</button><button class="v-round">${icon.dots}</button></div></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:64px;margin-top:14px"><div>${list.slice(0, half).map(row).join('')}</div><div>${list.slice(half).map(row).join('')}</div></div>`, '#fff');
      },
    },
    {
      name: 'Лента времени', kind: 'place', fixes: [2, 5, 6],
      what: 'Место на экране — это время. Слева те, кто стоит дольше всех. Сразу видно, что застряло.',
      plus: '«Still here?»: раз в неделю за минуту пройти застоявшиеся — «здесь», «уехала», «в архив». Доска сходится со стоянкой.',
      dom: () => {
        const { cars, old, screen, icon, pic, short } = V;
        const B = [['Over 2 weeks', 14, 999], ['1–2 weeks', 7, 14], ['3–6 days', 3, 7], ['1–2 days', 1, 3], ['Today', 0, 1]];
        const here = old(cars.filter((c) => c.kind !== 'coming'));
        const row = (c) => { const my = c.tab === 'me'; return `<div class="v-card" style="padding:9px;margin-top:10px"><div class="v-row" style="gap:12px">${pic(c, 88, 62, 9).replace('style="', `style="${my ? '' : 'opacity:.55;'}`)}<div style="min-width:0;flex:1"><div class="v-row v-sp"><b class="v-clip" style="font-size:15px;${my ? '' : 'font-weight:500;color:#6e6e73'}">${c.name}</b><b class="v-num v-s ${c.late ? 'v-red' : 'v-dim'}">${c.time}</b></div><div class="v-row" style="height:23px">${c.plate}<span class="v-dim v-s v-clip">${c.who}</span></div><div class="v-s v-clip" style="${my ? 'font-weight:600' : 'color:#8e8e93'}">${short(c)}</div></div></div></div>`; };
        screen(`<div class="v-row v-sp" style="height:46px"><b style="font-size:20px">Board <span class="v-dim" style="font-weight:500">${here.length} here</span></b><div class="v-row"><button class="v-btn">Coming ${cars.length - here.length}</button><button class="v-round">${icon.find}</button><button class="v-round">${icon.dots}</button></div></div><div style="display:grid;grid-template-columns:repeat(5,1fr);gap:18px;margin-top:12px">${B.map(([w, a, z], i) => { const l = here.filter((c) => c.hours / 24 >= a && c.hours / 24 < z); return `<div><div class="v-row v-sp" style="height:38px;border-bottom:2px solid ${i ? '#d1d1d6' : '#1c1c1e'}"><b style="font-size:16px">${w} <span class="v-dim">${l.length}</span></b>${i ? '' : '<b style="font-size:14px;padding:4px 12px;border-radius:14px;background:#1c1c1e;color:#fff">Still here?</b>'}</div>${l.map(row).join('')}</div>`; }).join('')}</div>`);
      },
    },
    {
      name: 'По людям', kind: 'place', fixes: [2, 3, 6],
      what: 'Говорите вы с человеком, а не с машиной. Все машины клиента вместе, без клиента — отдельно, с полем телефона.',
      plus: 'одно сообщение на все машины клиента: каждая со своей ценой и PDF. Одна проверка вместо трёх. Только в личный чат.',
      dom: () => {
        const { cars, screen, icon, pic, m, short } = V;
        const by = new Map();
        for (const c of cars) by.set(c.who, [...(by.get(c.who) ?? []), c]);
        const lost = by.get('') ?? [];
        by.delete('');
        const rank = (l) => (l.length > 1 ? 100 : 0) + (l.some((c) => c.tab === 'me') ? 50 : 0) + Math.min(40, Math.max(...l.map((c) => c.days)));
        const groups = [...by].sort((a, z) => rank(z[1]) - rank(a[1]));
        const line = (c, ask) => `<div class="v-row v-line" style="height:66px;gap:12px">${pic(c, 76, 50, 8)}<div style="flex:1;min-width:0"><div class="v-row v-sp"><b class="v-clip" style="font-weight:500">${c.name}</b><span class="v-num" style="white-space:nowrap">${c.sum ? `${m(c.sum)}${c.open.length ? ' + ?' : ''}` : ''}</span></div><div class="v-row" style="height:23px">${c.plate}<span class="v-s v-clip" style="${c.tab === 'me' ? 'color:#69317f;font-weight:600' : 'color:#8e8e93'}">${short(c)}</span><span class="v-s v-num ${c.late ? 'v-red' : 'v-dim'}" style="margin-left:auto;white-space:nowrap">${c.time}</span></div></div>${ask ? `<span class="v-row v-dim" style="width:92px;flex:none;height:36px;border-radius:10px;padding:0 9px;box-shadow:inset 0 0 0 1.5px #c7c7cc">${icon.call} Phone</span>` : ''}</div>`;
        const box = ([who, l]) => `<div class="v-card" style="padding:0 16px 2px;break-inside:avoid;margin-bottom:14px"><div class="v-row" style="height:52px"><b class="v-clip" style="font-size:16px">${who}</b>${l.length > 1 ? `<span class="v-dim">${l.length} cars</span>` : ''}<button class="${l.length > 1 ? 'v-btn v-ink' : 'v-round'}" style="margin-left:auto">${icon.chat}${l.length > 1 ? ' One message' : ''}</button></div>${l.map((c) => line(c)).join('')}</div>`;
        screen(`<div class="v-row v-sp" style="height:46px;margin-bottom:10px"><b style="font-size:20px">Customers <span class="v-dim" style="font-weight:500">${groups.length} · ${cars.length} cars</span></b><div class="v-row"><button class="v-round">${icon.find}</button><button class="v-round">${icon.dots}</button></div></div><div style="columns:4;column-gap:16px;height:920px;column-fill:auto"><div class="v-card" style="padding:0 16px 2px;margin-bottom:14px;break-inside:avoid"><div class="v-row" style="height:52px"><b style="font-size:16px">No customer</b><span class="v-dim">${lost.length} cars</span></div>${lost.map((c) => line(c, 1)).join('')}</div>${groups.map(box).join('')}</div>`);
      },
    },
    {
      name: 'План цеха', kind: 'place', fixes: [5, 6], against: '«Холст» вы убрали («Remove», v1.88). Здесь не свободная раскладка, а настоящие места: бокс или двор. Место ставят руками.',
      what: 'Самый смелый: доска — это ваш цех. Сверху боксы, видно, кто на подъёмнике, ниже двор, справа — кого ждём.',
      plus: 'свободный бокс сам предлагает, кого загнать следующим: первую согласованную машину. Видно, сколько машина занимает бокс.',
      dom: () => {
        const { by, cars, old, screen, icon, pic, make, mine, others } = V;
        void make; void mine; void others;
        const w = by('work', 'inspect');
        const M = ['Ravi', 'Imran', 'Ravi', 'Sunil', 'Imran'];
        const bay = (c, i) => c ? `<div class="v-card" style="padding:12px;height:206px"><div class="v-row v-sp v-dim" style="font-size:13px;font-weight:600"><span>Bay ${i + 1}</span><span class="v-num">${c.time}</span></div><div class="v-row" style="gap:16px;margin-top:9px;align-items:flex-start">${pic(c, 232, 148, 10)}<div style="min-width:0"><b style="font-size:18px">${c.name}</b><div class="v-row" style="margin-top:8px;zoom:1.2">${c.plate}</div><div class="v-clip" style="margin-top:10px;max-width:220px">${c.lines[0]?.name ?? 'Inspection'}</div><div class="v-row v-dim" style="margin-top:9px">${icon.wrench} ${M[i]}</div></div></div></div>` : `<div style="height:206px;border-radius:12px;border:2px dashed #c7c7cc;padding:12px 14px;display:flex;flex-direction:column"><b class="v-dim" style="font-size:13px">Bay ${i + 1} · Free</b><div class="v-row" style="margin:auto 0;gap:14px">${pic(cars.find((x) => x.number === '44381'), 150, 96, 10)}<div><div class="v-dim v-s">Next</div><b style="font-size:17px">Hyundai Tucson</b><div style="margin-top:10px"><span class="v-btn v-ink">${icon.ok} Put here</span></div></div></div></div>`;
        const yard = old(cars.filter((c) => !w.includes(c) && c.tab !== 'away' && c.number !== '44381'));
        const G = { me: '#1c1c1e', client: '#d08a1d', supplier: '#1f9c8f' };
        screen(`<div style="display:flex;gap:26px"><div style="flex:1"><div class="v-row" style="height:42px"><b style="font-size:19px">Workshop</b><span class="v-dim" style="font-size:17px">${w.length} of 6</span></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:4px">${[0, 1, 2, 3, 4, 5].map((i) => bay(w[i], i)).join('')}</div>
          <div class="v-row" style="height:42px;margin-top:14px"><b style="font-size:19px">Yard</b><span class="v-dim" style="font-size:17px">${yard.length}</span></div><div style="display:grid;grid-template-columns:repeat(8,1fr);gap:12px;margin-top:4px">${yard.map((c) => `<div class="v-card" style="border-radius:10px">${pic(c, '100%', 98, 0)}<div style="height:4px;background:${G[c.tab] ?? '#c7c7cc'}"></div><div class="v-row v-sp" style="padding:6px 9px 7px">${c.plate || `<b class="v-s v-clip">${c.name}</b>`}<b class="v-num v-s ${c.late ? 'v-red' : 'v-dim'}">${c.time}</b></div></div>`).join('')}</div></div>
          <div style="width:264px"><div class="v-row v-sp" style="height:42px"><b style="font-size:19px">Coming</b><button class="v-round">${icon.dots}</button></div>${cars.filter((c) => c.tab === 'away').sort((a, z) => (a.kind !== 'coming') - (z.kind !== 'coming') || a.time.localeCompare(z.time)).map((c) => `<div class="v-card" style="margin-top:4px;margin-bottom:12px">${pic(c, '100%', 128, 0)}<div style="padding:10px 12px"><b style="font-size:17px" class="v-num">${c.kind === 'coming' ? c.time : 'Not here'}</b><div>${c.name}</div><div class="v-row" style="height:26px">${c.plate}<span class="v-dim v-s v-clip">${c.who}</span></div></div></div>`).join('')}</div></div>`);
      },
    },
  ],
};
