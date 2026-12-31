/*
 * №20 — лист «Владельцу на проверку»: четыре плитки, сообщение, «Открыть PDF», «В WhatsApp владельцу». Чувство: лишнее.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-20.cjs   Заказ — тот же придуманный, что у №19.
 */
const nineteen = require('./2026-12-31-19.cjs');

/** The garage's WhatsApp is played (nothing leaves the page), as he has it linked; then the sheet by its tile. */
async function open(page) {
  await page.locator('.screen[data-role="top"] .add-extras').waitFor();
  await page.evaluate(async () => {
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    setWaTransport(async (p) => {
      if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
      if (p === 'chats') return { chats: [], total: 0, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      return {};
    });
    await refreshWa();
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const box = document.querySelector('.screen[data-role="top"] .screen-scroll');
    box.scrollTo(0, 99999);
    box.scrollTop -= 60;
  });
  await page.waitForTimeout(400);
  await page.locator('.screen[data-role="top"] .add-extras .add-extra').last().tap();
  await page.locator('[data-owner-check]').waitFor();
  await page.waitForFunction(() => document.querySelector('textarea[data-owner-text]')?.value.length > 20);
}

/** The figures — the app's own count of this job (domain/ownerCheck.ts), the PDF — its own first page. */
async function tools() {
  const sheet = document.querySelector('.mantine-Modal-content');
  const body = sheet.querySelector('.mantine-Modal-body');
  const stack = body.querySelector('.mantine-Stack-root');
  const figures = stack.querySelector('.owner-figures');
  const warn = figures.nextElementSibling;
  const field = stack.querySelector('[data-owner-text]').closest('.mantine-Textarea-root');
  const pdfBtn = stack.querySelector('[data-owner-pdf]');
  const wa = stack.querySelector('[data-owner-wa]');
  const foot = wa.closest('.mantine-Stack-root');
  const share = wa.nextElementSibling;
  const id = location.hash.match(/orders\/([^?]+)/)[1];
  const { ownerCheckFile } = await import('/src/services/ownerCheck.ts');
  const { check, pdf } = await ownerCheckFile(id, 'ru');
  const { loadPdfjs } = await import('/src/services/pdfText.ts').then((x) => (x.loadPdfjs ? x : { loadPdfjs: null }));
  let paper = '';
  if (loadPdfjs) {
    const js = await loadPdfjs();
    const doc = await js.getDocument({ data: new Uint8Array(await pdf.blob.arrayBuffer()) }).promise;
    const page = await doc.getPage(1);
    const view = page.getViewport({ scale: 1.3 });
    const c = Object.assign(document.createElement('canvas'), { width: view.width, height: view.height });
    await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: view }).promise;
    paper = c.toDataURL('image/jpeg', 0.9);
  }
  const m = (n) => { const [a, b] = Math.abs(n / 100).toFixed(2).split('.'); return `${n < 0 ? '−' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`; };
  const p = (n) => (n / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
  const S = (d, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const copy = (el, size) => { const s = el.querySelector('svg').cloneNode(true); s.setAttribute('width', size); s.setAttribute('height', size); return s.outerHTML; };
  const icon = {
    wa: copy(wa, 22), pdf: copy(pdfBtn, 21), share: copy(share, 21),
    ok: S('<path d="m5 12 5 5L20 7"/>', 18), go: S('<path d="m9 6 6 6-6 6"/>', 18), x: S('<path d="M18 6 6 18M6 6l12 12"/>', 18), pen: S('<path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16v4M13.5 6.5l4 4"/>', 18),
    wait: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 18), warn: S('<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>', 19), eye: S('<path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.4 5.2A9.5 9.5 0 0 1 12 5c5 0 8.3 4.7 9 7-.3 1-1.2 2.7-2.7 4.2M6.3 6.7C4.4 8.1 3.3 10.4 3 12c.7 2.3 4 7 9 7 1.6 0 3-.5 4.2-1.2"/>', 18),
  };
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstElementChild; };
  const drop = (...els) => els.forEach((e) => { if (e) e.style.display = 'none'; });
  // «Открыть PDF» — a round button beside «Поделиться», not a bar of its own.
  const round = () => { drop(pdfBtn); share.before(make(`<button class="v-round" style="width:50px;height:50px;border-radius:25px;border:0;background:var(--app-fill)" aria-label="PDF">${icon.pdf}</button>`)); word('Отправить'); };
  const word = (t) => { wa.querySelector('.mantine-Button-label').textContent = t; };
  window.V = { sheet, body, stack, figures, warn, field, pdfBtn, wa, foot, share, c: check, m, p, icon, make, drop, round, word, paper, title: sheet.querySelector('.mantine-Modal-title') };
  const css = document.createElement('style');
  css.textContent = `.v,.v *{box-sizing:border-box} .v{font-size:16px;line-height:1.3;color:var(--mantine-color-text);font-variant-numeric:tabular-nums} .v i{font-style:normal;font-size:.76em;color:var(--app-label-2)} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;cursor:pointer}
    .v-card,.v button.v-card{background:var(--app-card);border-radius:18px;overflow:hidden} .v-r{position:relative;display:flex;align-items:center;gap:12px;min-height:52px;padding:8px 16px} .v-r + .v-r::before{content:'';position:absolute;left:16px;right:0;top:0;height:.5px;background:var(--app-hairline)}
    .v-b{flex:1;min-width:0} .v-t{font-weight:600} .v-s{font-size:13px;color:var(--app-label-2);margin-top:1px} .v-o{color:#b25e00} .v-g,.v .v-g i{color:#1e7b3a} .v-n{font-weight:600}
    .v .v-pill{height:44px;padding:0 16px;border-radius:22px;background:var(--app-fill);font-weight:600;font-size:15px;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:7px;flex-shrink:0} .v-round{width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;flex-shrink:0;color:inherit} .v .v-ink{background:#1c1c1e;color:#fff} .v button.v-r{padding:8px 16px}
    .v-bub{background:#d9fdd3;border-radius:16px 16px 4px 16px;padding:10px 12px;color:#111}`;
  document.head.append(css);
}

const VAT_AGAINST = 'вы просили «где доход без налога — также с налогом» (v1.62). Здесь эта сумма остаётся в PDF.';

module.exports = {
  n: 20,
  title: 'Лист «Владельцу на проверку»',
  page: 'Заказ · «Владельцу»',
  feel: ['лишнее'],
  get route() { return nineteen.route; },
  el: '.mantine-Modal-content',
  seed: nineteen.seed,
  open,
  tools,
  now: 'Четыре плитки, под ними те же цифры словами, широкая кнопка PDF и отправка.',
  cut: { y: 290, h: 554 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день: для выводов мало. Внутри листа касаний ещё не записано, это экран заказа.',
      items: [
        { what: '«Доска»', n: 10 },
        { what: 'Вкладка «Машина»', n: 3 },
        { what: 'Строка позиции', n: 3 },
        { what: 'Вкладка «История»', n: 2 },
        { what: 'Плитка «Владельцу»', n: 1 },
      ],
    },
    logic: [
      { bad: 'Каждая сумма написана дважды: в плитке и тут же в сообщении. На одном листе 19 чисел.', fix: 'Цифры один раз.' },
      { bad: 'Сам вопрос владельцу, «проверьте, пожалуйста», спрятан под нижним краем поля. Видны только цифры.', fix: 'Вопрос первым и целиком.' },
      { bad: '«Без закупки: 1» не говорит, какая строка, и не нажимается. Прибыль 832.38 завышена, а в сообщении об этом ни слова.', fix: 'Назвать строку и дать вписать закупку здесь же.' },
      { bad: '«VAT к уплате» 41.62 стоит дважды, а «С VAT: 874.00» под прибылью читается как заработок. Эти 41.62 уйдут налогом.', fix: 'Прибыль одной суммой.' },
      { bad: 'После отправки следа нет: в истории заказа о ней ни слова, лист открывается таким же. Спросили или нет, не понять.', fix: 'Показывать, когда спросили и что он ответил.' },
    ],
    less: ['Плитку «VAT к уплате».', 'Серое поле с сообщением: цифры в нём те же, что в плитках.', 'Кнопку PDF во всю ширину: хватит значка.'],
  },
  variants: [
    {
      name: 'Одна цифра', kind: 'look', fixes: [1, 3, 4], against: VAT_AGAINST,
      what: 'Убрано почти всё. Крупно прибыль, под ней из чего она сложилась, и кнопка. Текст сообщения приложение пишет само.',
      plus: 'строка без закупки названа по имени, и касание сразу ведёт к её цене. Рядом с прибылью её доля в процентах.',
      dom: () => {
        const { figures, warn, field, round, make, m, c, icon, drop } = V;
        drop(warn, field);
        round();
        figures.replaceWith(make(`<div class="v" style="padding:6px 0 8px"><div class="v-s" style="font-size:15px">Прибыль без VAT</div><div style="display:flex;align-items:baseline;gap:12px;margin-top:2px"><span class="v-g" style="font-size:44px;font-weight:700;line-height:1.1;letter-spacing:-.02em">${m(c.profit.net)}</span><span style="font-size:20px;font-weight:600;color:var(--app-label-2)">${Math.round((c.profit.net / c.sale.net) * 100)} %</span></div>
          <div class="v-s" style="font-size:16px;margin-top:8px">${m(c.sale.net)} клиент − ${m(c.buy.net)} расход</div>
          <button class="v-card v-r" style="width:100%;margin-top:18px;text-align:left"><span class="v-o">${icon.warn}</span><span class="v-b"><span class="v-t" style="display:block">SPARK PLUG SET</span><span class="v-s v-o" style="display:block">нет закупки, прибыль завышена</span></span><span style="color:var(--app-label-3)">${icon.go}</span></button></div>`));
      },
    },
    {
      name: 'Сначала вопрос', kind: 'act', fixes: [1, 2, 3, 4], against: VAT_AGAINST,
      what: 'Лист спрашивает, что вам нужно от владельца. Коснулись вопроса, и сообщение готово. Плиток с цифрами нет: они в самом сообщении.',
      plus: 'на «Скидку» приложение считает прибыль после неё и пишет обе цифры владельцу.',
      cut: { y: 376, h: 468 },
      dom: () => {
        const { figures, warn, field, round, make, p, c, drop } = V;
        drop(warn, field);
        round();
        const chip = (t, on) => `<button class="v-pill ${on ? 'v-ink' : ''}" style="padding:0 14px">${t}</button>`;
        figures.replaceWith(make(`<div class="v" id="v2"><div style="display:flex;gap:6px" id="v2c">${chip('Цены', 1)}${chip('За работу')}${chip('Скидка')}</div>
          <div class="v-card" style="padding:14px 16px;margin-top:12px" id="v2m"><div style="font-size:18px;font-weight:700">Проверьте цены, пожалуйста</div><div class="v-s" style="font-size:15px;margin-top:8px;line-height:1.5">Mazda CX-5 · №358<br>Клиенту ${p(c.sale.net)} · расход ${p(c.buy.net)}<br>Прибыль ${p(c.profit.net)}<br><span class="v-o">Нет закупки: SPARK PLUG SET</span></div></div></div>`));
      },
      steps: [{ say: 'Коснулись «Скидка»: до какой суммы?', do: async (page) => {
        await page.evaluate(() => {
          const { p, c } = V;
          const net = Math.round(160000 / 1.05) - c.buy.net;
          const chip = (t, on) => `<button class="v-pill ${on ? 'v-ink' : ''}" style="padding:0 14px">${t}</button>`;
          document.querySelector('#v2c').innerHTML = chip('Цены') + chip('За работу') + chip('Скидка', 1);
          document.querySelector('#v2m').innerHTML = `<div style="display:flex;gap:6px;margin:0 0 14px">${chip('1,600')}${chip('1,580')}${chip('1,550')}</div><div style="font-size:18px;font-weight:700">Клиент просит скидку. Отдать за 1,600.00?</div><div class="v-s" style="font-size:15px;margin-top:8px;line-height:1.5">Mazda CX-5 · №358<br>Сейчас ${p(c.sale.gross)} с VAT<br>Прибыль ${p(c.profit.net)} → ${p(net)}<br><span class="v-o">Нет закупки: SPARK PLUG SET</span></div>`;
          document.querySelector('#v2m .v-pill').classList.add('v-ink');
        });
      } }],
    },
    {
      name: 'Как увидит он', kind: 'look', fixes: [1, 2], against: VAT_AGAINST,
      what: 'На листе ровно то, что придёт владельцу в WhatsApp: страница PDF и короткая подпись под ней. Коснулись PDF, и он открылся.',
      plus: 'касание строки в подписи убирает её из сообщения. Например, расход: он и так есть в PDF.',
      dom: () => {
        const { figures, warn, field, pdfBtn, make, p, c, drop, paper, icon } = V;
        drop(warn, field, pdfBtn);
        const l = (t, off) => `<div style="min-height:30px;display:flex;align-items:center;gap:8px;${off ? 'color:#8a9a86;text-decoration:line-through' : ''}"><span style="flex:1">${t}</span>${off ? icon.eye : ''}</div>`;
        figures.replaceWith(make(`<div class="v" style="background:#efeae2;border-radius:18px;padding:14px 12px 14px 44px"><div class="v-bub" style="padding:5px 5px 10px"><div style="height:236px;overflow:hidden;border-radius:12px;background:#fff"><img src="${paper}" style="width:100%;display:block"></div>
          <div style="padding:8px 8px 0;font-size:15px"><div style="font-weight:700;font-size:16px;padding-bottom:4px">Проверьте, пожалуйста</div>${l('Mazda CX-5 · №358')}${l(`Клиенту ${p(c.sale.net)}`)}${l(`Расход ${p(c.buy.net)}`, 1)}${l(`Прибыль ${p(c.profit.net)}`)}${l('Нет закупки: SPARK PLUG SET')}</div></div></div>`));
      },
    },
    {
      name: 'VAT одним касанием', kind: 'act', fixes: [1, 4], against: 'вы просили «где доход без налога — также с налогом» (v1.62). Здесь суммы с VAT открывает переключатель.',
      what: 'Три строки вместо четырёх плиток. Суммы либо без VAT, либо с VAT, как выберете наверху. Мелких строк под цифрами нет.',
      plus: 'с VAT налог стоит отдельной строкой, и столбик сходится: клиент минус расход минус налог равно прибыль.',
      cut: { y: 350, h: 494 },
      dom: () => {
        const { figures, warn, field, round, make, m, c, drop } = V;
        drop(warn, field);
        round();
        window.V.rows = (vat) => {
          const r = (t, s, cls) => `<div class="v-r"><span class="v-b">${t}</span><span class="v-n ${cls ?? ''}" style="font-size:18px">${s}</span></div>`;
          const seg = (t, on) => `<button style="flex:1;height:40px;border-radius:20px;font-weight:600;font-size:15px;${on ? 'background:var(--app-card);box-shadow:0 1px 3px rgba(0,0,0,.12)' : ''}">${t}</button>`;
          return `<div style="display:flex;padding:2px;border-radius:22px;background:var(--app-fill)">${seg('Без VAT', !vat)}${seg('С VAT', vat)}</div><div class="v-card" style="margin-top:12px">${r('Клиент платит', m(vat ? c.sale.gross : c.sale.net))}${r('Расход', m(-(vat ? c.buy.gross : c.buy.net)))}${vat ? r('Налог', m(-c.vat.due)) : ''}<div class="v-r" style="min-height:64px"><span class="v-b v-t">Прибыль</span><span class="v-g" style="font-size:26px;font-weight:700">${m(c.profit.net)}</span></div></div>
            <div class="v-s" style="font-size:15px;padding:12px 16px 0"><span class="v-o">Без закупки: SPARK PLUG SET</span></div>`;
        };
        figures.replaceWith(make(`<div class="v" id="v4">${window.V.rows(false)}</div>`));
      },
      steps: [{ say: 'Коснулись «С VAT»', do: async (page) => { await page.evaluate(() => { document.querySelector('#v4').innerHTML = V.rows(true); }); } }],
    },
    {
      name: 'Сначала закупка', kind: 'act', fixes: [3, 4], against: VAT_AGAINST,
      what: 'Пока у строки нет закупки, лист начинается с неё. Вписали цену, прибыль пересчиталась, и только потом отправляете.',
      plus: 'закупка вписывается прямо здесь и сразу ложится в строку заказа. Возвращаться и искать её не нужно.',
      cut: { y: 356, h: 488 },
      dom: () => {
        const { figures, warn, field, round, make, m, c, drop } = V;
        drop(warn, field);
        round();
        window.V.sum = (buy, profit, was) => {
          const r = (t, s) => `<div class="v-r"><span class="v-b">${t}</span><span class="v-n" style="font-size:18px">${s}</span></div>`;
          return `<div class="v-card" style="margin-top:12px">${r('Клиент платит', m(c.sale.net))}${r('Расход', m(buy))}<div class="v-r" style="min-height:64px"><span class="v-b"><span class="v-t" style="display:block">Прибыль</span>${was ? `<span class="v-s" style="display:block">было ${m(was)}</span>` : '<span class="v-s v-o" style="display:block">без одной закупки</span>'}</span><span class="${was ? 'v-g' : 'v-o'}" style="font-size:26px;font-weight:700">${was ? '' : '≈ '}${m(profit)}</span></div></div>`;
        };
        figures.replaceWith(make(`<div class="v" id="v5"><div class="v-card" style="padding:14px 16px"><div class="v-t">SPARK PLUG SET</div><div class="v-s v-o">За сколько взяли?</div><div style="display:flex;gap:8px;margin-top:10px"><div style="flex:1;height:48px;border-radius:14px;background:var(--app-fill);display:flex;align-items:center;justify-content:space-between;padding:0 14px"><span style="width:2px;height:24px;background:#1c1c1e"></span><span class="v-s">AED без VAT</span></div><button class="v-pill" style="height:48px;border-radius:24px">Записать</button></div></div>${window.V.sum(c.buy.net, c.profit.net)}</div>`));
      },
      steps: [{ say: 'Вписали 120: прибыль стала настоящей', do: async (page) => {
        await page.evaluate(() => {
          const { c, m, icon } = V;
          document.querySelector('#v5').innerHTML = `<div class="v-card v-r" style="min-height:60px"><span class="v-g">${icon.ok}</span><span class="v-b"><span class="v-t" style="display:block">SPARK PLUG SET</span><span class="v-s" style="display:block">закупка записана</span></span><span class="v-n" style="font-size:18px">${m(12000)}</span></div>${V.sum(c.buy.net + 12000, c.profit.net - 12000, c.profit.net)}`;
        });
      } }],
    },
    {
      name: 'Окно по центру', kind: 'place', fixes: [1, 2, 4], against: VAT_AGAINST,
      what: 'Не лист снизу, а небольшое окно посередине: кому, вопрос, три цифры и отправка. Заказ виден вокруг.',
      plus: 'удержали плитку «Владельцу» — вместо окна полоска внизу: кому, прибыль и «Отправить». Без касания ничего не уходит.',
      cut: { y: 230, h: 536 },
      css: '.mantine-Modal-inner{align-items:center!important;padding:0 24px!important} .mantine-Modal-content{border-radius:28px!important;max-width:342px;margin:auto!important;flex:0 0 100%!important} .mantine-Modal-content .sheet-grip,.mantine-Modal-content [class*="grip"]{display:none!important}',
      dom: () => {
        const { figures, warn, field, round, make, m, c, drop, title } = V;
        drop(warn, field);
        round();
        title.textContent = 'Владельцу · Khalid';
        const r = (t, s, cls) => `<div class="v-r" style="min-height:44px;padding:4px 14px"><span class="v-b">${t}</span><span class="v-n ${cls ?? ''}">${s}</span></div>`;
        figures.replaceWith(make(`<div class="v"><div style="font-size:18px;font-weight:600;padding:0 2px 12px">Проверьте, пожалуйста</div><div class="v-card">${r('Клиент платит', m(c.sale.net))}${r('Расход', m(c.buy.net))}${r('Прибыль<span class="v-s v-o" style="display:block">нет закупки у 1 строки</span>', m(c.profit.net), 'v-g')}</div></div>`));
      },
      steps: [{ say: 'Или удержали плитку: полоска вместо окна', do: async (page) => {
        await page.evaluate(() => {
          const { make, icon, p, c } = V;
          document.querySelectorAll('.mantine-Modal-root,[data-portal]').forEach((x) => { if (x.querySelector('.mantine-Modal-content')) x.style.display = 'none'; });
          document.querySelector('.screen[data-role="top"] .add-extras').lastElementChild.style.background = '#dcdce0';
          document.querySelector('.screen[data-role="top"]').append(make(`<div class="v" style="position:absolute;z-index:60;left:16px;right:16px;bottom:88px;background:#1c1c1e;color:#fff;border-radius:22px;padding:8px 8px 8px 18px;display:flex;align-items:center;gap:12px">${icon.wa}<span class="v-b"><span class="v-t" style="display:block">Khalid</span><span style="display:block;font-size:13px;opacity:.75">прибыль ≈ ${p(c.profit.net)}</span></span><button class="v-pill" style="background:#fff;color:#000">Отправить</button></div>`));
        });
      } }],
    },
    {
      name: 'Прямо на заказе', kind: 'place', fixes: [1, 5], against: VAT_AGAINST,
      what: 'Листа нет совсем. Плитка «Владельцу» раскрывается под собой, над «Итого»: три цифры и отправка. Уходить с заказа не нужно.',
      plus: 'после отправки на заказе остаётся строка «Цены у владельца» с временем. Видно, спросили вы его или нет.',
      cut: { y: 280, h: 380 },
      dom: () => {
        const { make, m, c, icon } = V;
        document.querySelectorAll('[data-portal]').forEach((x) => { if (x.querySelector('.mantine-Modal-content')) x.style.display = 'none'; });
        const scr = document.querySelector('.screen[data-role="top"]');
        const tiles = scr.querySelector('.add-extras');
        const own = tiles.lastElementChild;
        for (const x of [own, ...own.querySelectorAll('*')]) x.style.transition = 'none';
        own.style.setProperty('background', '#1c1c1e', 'important');
        own.style.setProperty('color', '#fff', 'important');
        own.querySelector('svg').style.setProperty('color', '#fff', 'important');
        own.querySelector('.add-extra-word').style.setProperty('color', '#fff', 'important');
        const f = (t, s, cls) => `<div style="flex:1;min-width:0"><div class="v-s">${t}</div><div class="v-n ${cls ?? ''}" style="font-size:17px;margin-top:2px">${s}</div></div>`;
        tiles.after(make(`<div class="v v-card" id="v7" style="margin-top:8px;padding:14px 16px 16px;border-radius:22px"><div style="display:flex;gap:10px">${f('Клиент', m(c.sale.net))}${f('Расход', m(c.buy.net))}${f('Прибыль', m(c.profit.net), 'v-g')}</div><div class="v-s v-o" style="margin-top:8px">Нет закупки: SPARK PLUG SET</div>
          <div style="display:flex;gap:8px;margin-top:14px"><button class="v-pill" style="flex:1;background:#e2f6e8;color:#1e7b3a">${icon.wa.replace(/22/g, '20')}Отправить · Khalid</button><button class="v-round">${icon.pdf}</button></div></div>`));
        const box = scr.querySelector('.screen-scroll');
        window.V.low = () => { const s = scr.querySelector('.job-sums-box'); box.scrollTo(0, 99999); box.scrollTop += s.getBoundingClientRect().bottom - 752; };
        window.V.low();
      },
      steps: [{ say: 'Отправили: осталась строка с временем', do: async (page) => {
        await page.evaluate(() => {
          const { make, icon } = V;
          const own = document.querySelector('.screen[data-role="top"] .add-extras').lastElementChild;
          for (const x of [own, own.querySelector('svg'), own.querySelector('.add-extra-word')]) x.removeAttribute('style');
          document.querySelector('#v7').replaceWith(make(`<div class="v v-card v-r" style="margin-top:8px;border-radius:22px;min-height:60px"><span class="v-o">${icon.wait}</span><span class="v-b"><span class="v-t" style="display:block">Цены у владельца</span><span class="v-s v-o" style="display:block">ждём ответ · 14:20</span></span><span style="color:var(--app-label-3)">${icon.go}</span></div>`));
          V.low();
        });
      } }],
    },
    {
      name: 'Ответ здесь же', kind: 'act', pick: true, fixes: [1, 2, 3, 5], against: VAT_AGAINST,
      what: 'До отправки вопрос, три цифры и строка без закупки: касание ведёт к её цене. Потом лист помнит, когда спросили и что ответил владелец.',
      plus: 'приложение находит его ответ в WhatsApp и предлагает поставить цену в заказ. Без вашего касания ничего не меняется.',
      cut: { y: 380, h: 464 },
      dom: () => {
        const { figures, warn, field, round, make, m, c, drop, icon } = V;
        drop(warn, field);
        round();
        const r = (t, s, cls) => `<div class="v-r"><span class="v-b">${t}</span><span class="v-n ${cls ?? ''}" style="font-size:17px">${s}</span></div>`;
        figures.replaceWith(make(`<div class="v" id="v8"><button class="v-card v-r" style="width:100%;text-align:left;min-height:56px"><span class="v-b" style="font-size:17px;font-weight:600">Проверьте, пожалуйста</span><span style="color:var(--app-label-2)">${icon.pen}</span></button><div class="v-card" style="margin-top:12px">${r('Клиент платит', m(c.sale.net))}${r('Расход', m(c.buy.net))}${r('Прибыль', m(c.profit.net), 'v-g')}<button class="v-r" style="width:100%;text-align:left"><span class="v-b v-o">Нет закупки: SPARK PLUG SET</span><span style="color:var(--app-label-3)">${icon.go}</span></button></div></div>`));
      },
      steps: [{ say: 'Владелец ответил: открыли лист снова', do: async (page) => {
        await page.evaluate(() => {
          const { m, foot, drop, make, icon } = V;
          drop(foot);
          document.querySelector('#v8').replaceWith(make(`<div class="v"><div class="v-r" style="padding:0 2px 10px;min-height:0"><span class="v-g">${icon.ok}</span><span class="v-b v-s" style="font-size:15px;margin:0">Отправлено 14:20 · ответил 14:32</span></div>
            <div class="v-card" style="padding:12px 16px 14px;border-radius:18px 18px 18px 6px"><div class="v-s">Khalid</div><div style="font-size:18px;margin-top:2px">Ok. Labour make 400</div></div>
            <div class="v-card" style="margin-top:12px"><div class="v-r" style="min-height:64px"><span class="v-b"><span class="v-t" style="display:block">LABOUR CHARGE</span><span class="v-s" style="display:block">без VAT</span></span><span style="font-size:18px"><span style="color:var(--app-label-2)">350 →</span> <b>${m(40000)}</b></span></div></div>
            <div style="display:flex;gap:8px;margin-top:16px"><button class="v-pill v-ink" style="flex:1;height:50px;border-radius:25px;font-size:16px">Поставить 400.00</button><button class="v-pill" style="height:50px;border-radius:25px">Нет</button></div></div>`));
        });
      } }],
    },
    {
      name: 'Где смотреть', kind: 'look', fixes: [1, 3], against: VAT_AGAINST,
      what: 'Лист показывает только странные строки и говорит, что в них не так. Остальные позиции свёрнуты в одну.',
      plus: 'приложение сравнивает наценку каждой детали с обычной из ваших настроек и само находит дешёвые и дорогие.',
      dom: async () => {
        const { figures, warn, field, round, make, m, c, drop, icon } = V;
        drop(warn, field);
        round();
        const { markupFor } = await import('/src/domain/markup.ts');
        const { db } = await import('/src/db/db.ts');
        const s = await db.settings.get('main');
        const odd = c.parts.map((l) => {
          const cost = l.each?.buy ?? l.buy?.net;
          const sale = l.each?.sale ?? l.sale.net;
          return { l, cost, sale, is: cost ? Math.round((sale / cost - 1) * 100) : undefined, usual: cost ? Math.round(markupFor(cost, s) / 100) : undefined };
        });
        const list = odd.filter((x) => x.cost && Math.abs(x.is - x.usual) >= 24).sort((a, b) => Math.abs(b.is - b.usual) - Math.abs(a.is - a.usual)).slice(0, 3);
        const row = (name, sub, right, cls) => `<div class="v-r" style="min-height:64px"><span class="v-b"><span class="v-t" style="display:block">${name}</span><span class="v-s ${cls ?? ''}" style="display:block">${sub}</span></span><span class="v-n" style="font-size:17px">${right}</span></div>`;
        const none = odd.filter((x) => !x.cost);
        figures.replaceWith(make(`<div class="v"><div class="v-t" style="padding:0 2px 8px">Посмотреть: ${list.length + none.length}</div><div class="v-card">${none.map((x) => row(x.l.name, 'нет закупки', m(x.sale), 'v-o')).join('')}${list.map((x) => row(x.l.name, `наценка ${x.is} %, обычно ${x.usual} %`, m(x.sale))).join('')}<div class="v-r"><span class="v-b" style="color:var(--app-label-2)">Остальные ${odd.length + c.work.length - list.length - none.length} в порядке</span><span style="color:var(--app-label-3)">${icon.go}</span></div></div>
          <div style="display:flex;justify-content:space-between;align-items:baseline;padding:16px 16px 0"><span>Прибыль без VAT</span><b class="v-g" style="font-size:22px">${m(c.profit.net)}</b></div></div>`));
      },
    },
    {
      name: 'Тот же лист, короче', kind: 'look', fixes: [1, 2, 4], against: VAT_AGAINST,
      what: 'Ближе всего к нынешнему. Прибыль крупно, «Клиенту» и «Расход» рядом. Сообщение свёрнуто до вопроса, PDF стал значком.',
      plus: 'полоска показывает, какая часть денег клиента остаётся вам. Считать в уме не нужно.',
      dom: () => {
        const { figures, field, round, make, m, c, icon, drop } = V;
        drop(field);
        round();
        const part = Math.round((c.profit.net / c.sale.net) * 100);
        const f = (t, a) => `<div class="v-card" style="padding:12px 14px;border-radius:16px"><div class="v-s">${t}</div><div style="font-size:20px;font-weight:700;margin-top:2px">${m(a.net)}</div><div class="v-s">с VAT ${m(a.gross)}</div></div>`;
        figures.replaceWith(make(`<div class="v"><div class="v-card" style="padding:14px 16px 16px;border-radius:16px"><div class="v-s">Прибыль без VAT</div><div class="v-g" style="font-size:32px;font-weight:700;line-height:1.15;margin-top:2px">${m(c.profit.net)}</div><div style="display:flex;gap:3px;height:10px;margin-top:12px"><span style="flex:${100 - part};background:#c7c7cc;border-radius:5px"></span><span style="flex:${part};background:#1e7b3a;border-radius:5px"></span></div><div style="display:flex;justify-content:space-between" class="v-s"><span style="margin-top:6px">расход ${100 - part} %</span><span style="margin-top:6px">вам ${part} %</span></div></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">${f('Клиенту', c.sale)}${f('Расход', c.buy)}</div></div>`));
        field.after(make(`<div class="v"><button class="v-card v-r" style="width:100%;text-align:left;min-height:56px"><span class="v-b">Проверьте, пожалуйста</span><span style="color:var(--app-label-2)">${icon.pen}</span></button></div>`));
      },
    },
  ],
};
