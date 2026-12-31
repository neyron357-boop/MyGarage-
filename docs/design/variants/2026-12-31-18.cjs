/*
 * №18 (31/12/2026): лист «Добавить» у вкладок заказа — «Дополнение · Черновик · Рекомендации». Данные придуманы.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-18.cjs
 */

async function seed(page) {
  const id = await page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { getOrCreateInspection, addInspectionPhoto } = await import('/src/services/inspections.ts');
    const { demoPhoto } = await import('/src/services/demoPhotos.ts');
    const { db } = await import('/src/db/db.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '10203' }, make: 'Mazda', model: '3', year: 2010, name: 'Demo Customer', phone: '+971500000199', docLanguage: 'en', complaint: 'Brakes squeak', arrivedNow: true });
    const insp = await getOrCreateInspection(o.id, 'intake');
    await addInspectionPhoto(insp.id, 'front', await demoPhoto('front', '#c9ccd1'));
    await db.orders.update(o.id, { labourOff: true });
    const add = (kind, titleEn, unitPriceFils) => addItem(o.id, { kind, block: 'A', titleEn, unitPriceFils });
    await add('part', 'BRAKE PADS', 18000);
    await add('part', 'BRAKE DISCS', 40000);
    await add('labor', 'BRAKE SERVICE', 12000);
    await add('part', 'WIPER BLADES', 6000);
    return o.id;
  });
  module.exports.route = `/orders/${id}`;
}

async function open(page) {
  await page.locator('[data-line]').first().waitFor();
  await page.waitForTimeout(900);
  await page.locator('[data-group-add]').tap();
  await page.locator('[data-group-add-sheet]').waitFor();
  // (risen to its place: on a busy PC the picture was taken while it still came up)
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-group-add-sheet]').closest('.mantine-Modal-content');
    const y = Math.round(c.getBoundingClientRect().bottom);
    const o = getComputedStyle(c).opacity;
    window.__still = y <= innerHeight && o === '1' && window.__at === y ? (window.__still ?? 0) + 1 : 0;
    window.__at = y;
    return window.__still > 6;
  }, null, { polling: 100 });
}

/** The pieces every option takes, put into the page once. */
function tools() {
  const S = (d, w = 20, k = 2) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="${k}" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0">${d}</svg>`;
  const P = {
    plus: '<path d="M12 5v14M5 12h14"/>', add: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 9v6M9 12h6"/>', pen: '<path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', ok: '<path d="m5 12 5 5L20 7"/>', go: '<path d="m9 6 6 6-6 6"/>',
    bulb: '<path d="M3 12h1M12 3v1M20 12h1M5.6 5.600l.7.7M18.4 5.600l-.7.7M9 16a5 5 0 1 1 6 0 3.5 3.5 0 0 0-1 3 2 2 0 0 1-4 0 3.5 3.5 0 0 0-1-3M9.7 17h4.6"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/>',
  };
  const icon = (n, w, k) => S(P[n], w, k);
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const box = document.querySelector('[data-group-add-sheet]');
  const content = box.closest('.mantine-Modal-content');
  const tabs = document.querySelector('.lg-row');
  const list = document.querySelector('.job-lines');
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;color:var(--mantine-color-text);letter-spacing:-.01em} .v *{box-sizing:border-box} .v button{border:0;font:inherit;color:inherit;background:none;padding:0}
    .v-row{display:flex;align-items:center;gap:12px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2)} .v-sub{font-size:14px;line-height:1.3;color:var(--app-label-2)}
    .v .v-btn{height:44px;padding:0 16px;border-radius:22px;background:var(--app-fill);font-weight:600;font-size:15px;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:7px;flex-shrink:0} .v .v-ink{background:#1c1c1e;color:#fff}
    .v .v-main{height:52px;border-radius:26px;width:100%;background:#1c1c1e;color:#fff;font-weight:600;font-size:17px;display:flex;align-items:center;justify-content:center;gap:8px}
    .v-group{background:var(--app-card);border-radius:24px;overflow:hidden} .v-group>.v-row{min-height:56px;padding:6px 16px;border-bottom:.5px solid var(--app-hairline)} .v-group>.v-row:last-child{border-bottom:0}
    .v-tick{width:24px;height:24px;border-radius:12px;border:2px solid var(--app-label-3);display:grid;place-items:center;flex-shrink:0;color:#fff} .v-tick.on{background:#1c1c1e;border-color:#1c1c1e}
    .v-field{height:52px;border-radius:16px;background:var(--app-card);border:1px solid #1c1c1e;padding:0 14px;display:flex;align-items:center;gap:10px} .v-caret{width:2px;height:22px;background:currentColor;display:inline-block}
    .v-ghost{height:44px;border-radius:22px;border:1.5px dashed var(--app-label-3);display:inline-flex;align-items:center;justify-content:center;color:var(--app-label-2);flex-shrink:0}`;
  document.head.append(css);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.V = {
    icon, make, box, content, tabs, list, plus: tabs.querySelector('.lg-add'), screen: tabs.closest('.screen'), title: content.querySelector('.mantine-Modal-title'), sleep,
    /** The sheet closed as a finger does it. */
    close: async () => {
      content.querySelector('.mantine-Modal-close').click();
      for (let k = 0; k < 40 && document.querySelector('.mantine-Modal-content'); k++) await sleep(100);
      await sleep(500);
    },
    /** The list held still (the app moves its rows as they come and go). */
    still: () => {
      const copy = list.cloneNode(true);
      list.after(copy);
      list.style.display = 'none';
      return copy;
    },
  };
}

module.exports = {
  n: 18,
  title: 'Лист «Добавить»',
  page: 'Заказ · ＋ у вкладок',
  route: '/',
  seed,
  open,
  el: '.mantine-Modal-content:has([data-group-add-sheet])',
  now: 'Спрашивает, какую вкладку завести. Главное — кто увидит и войдёт ли в итог — мелким серым текстом.',
  cut: { y: 90, h: 754 },
  tools,
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день: для выводов мало. На экране заказа за день 43 касания.',
      items: [{ what: '«Закрыть» на листах заказа', n: 10 }, { what: 'Чёрный ＋: «Работа»', n: 4 }, { what: 'Чёрный ＋: микрофон', n: 4 }, { what: 'Выбор в этом листе', n: 0 }],
    },
    logic: [
      { bad: 'На экране два ＋, и оба открывают лист «Добавить». Серый заводит вкладку, чёрный — позицию.', fix: 'Один ＋ или разные слова.' },
      { bad: 'Выбрали «Черновик» — открылась пустая вкладка. Чтобы записать строку, нужен второй ＋ внизу.', fix: 'После выбора сразу писать.' },
      { bad: 'Самое важное, увидит ли клиент и войдёт ли в итог, спрятано в сером тексте на три строки.', fix: 'Показать знаком или одним словом.' },
      { bad: 'Есть черновик и рекомендации — тот же ＋ уже не спрашивает, а сразу делает пустое «Дополнение».', fix: 'Одна кнопка всегда делает одно.' },
      { bad: 'Готовую строку в новый черновик не перенести: лист «В группу» предлагает только «Новая группа».', fix: 'Брать и готовые строки.' },
    ],
    less: ['Серые пояснения под каждым словом.', 'Заголовок и крестик ради трёх строк.', 'Второй ＋ рядом с вкладками.'],
  },
  variants: [
    {
      name: 'Один ＋', kind: 'place', pick: true, fixes: [1, 2, 3, 4], cut: { y: 80, h: 470 },
      against: 'плюс у вкладок вы просили сами (№40), рекомендации — «по этой же кнопке, которую я группы создавал» (v1.63). Здесь кнопка другая, чёрная.',
      what: 'Серого ＋ и этого листа больше нет. Жмёте чёрный ＋, как всегда, и сверху выбираете, куда лягут строки.',
      plus: 'пустых вкладок не бывает: вкладка появляется вместе с первой строкой.',
      dom: async () => {
        await V.close();
        V.plus.remove();
      },
      say: 'Серого ＋ у вкладок нет',
      steps: [{ say: 'Чёрный ＋, сверху выбрали «Черновик»', do: async (page) => {
        await page.locator('.tab-plus').tap();
        await page.locator('.qa-body').waitFor();
        await page.waitForTimeout(900);
        await page.evaluate(() => {
          const { make, icon } = V;
          const seg = ['В заказ', 'Дополнение', 'Черновик', 'Совет'].map((x) => `<button style="flex:${x.length > 7 ? 1.45 : 1};height:40px;border-radius:20px;font-size:14px;font-weight:600;${x === 'Черновик' ? 'background:#1c1c1e;color:#fff' : ''}">${x}</button>`).join('');
          document.querySelector('.qa-body').prepend(make(`<div class="v" style="padding:2px 0 10px;flex-shrink:0"><div style="display:flex;background:var(--app-fill);border-radius:22px;padding:2px">${seg}</div><div class="v-row v-sub" style="gap:6px;margin:8px 4px 0">${icon('lock', 15)} Видите только вы</div></div>`));
        });
      } }],
    },
    {
      name: 'Кружки у вкладок', kind: 'place', fixes: [1, 2, 4], cut: { y: 200, h: 320 },
      what: 'Листа нет. Три пунктирных кружка стоят рядом с вкладкой: дополнение, черновик, совет. Одно касание вместо двух.',
      plus: 'кружок становится вкладкой, и сразу открыта строка для текста. Ушли, не записав, — он снова кружок.',
      dom: async () => {
        const { close, plus, make, icon } = V;
        await close();
        plus.replaceWith(make(`<div class="v v-row" id="v-dots" style="gap:8px">${['plus', 'pen', 'bulb'].map((x) => `<button class="v-ghost" style="width:44px;border:1.5px dashed var(--app-label-3)">${icon(x, 20)}</button>`).join('')}</div>`));
      },
      steps: [{ say: 'Коснулись карандаша', do: async (page) => {
        await page.evaluate(() => {
          const { tabs, make, icon, still } = V;
          const list = still();
          tabs.replaceWith(make(`<div class="v v-row" style="gap:8px;margin-bottom:12px"><div style="flex:1;min-width:0;overflow:hidden;display:flex;gap:8px;justify-content:flex-end;-webkit-mask-image:linear-gradient(to right,transparent,#000 24px)"><button class="v-btn" style="background:var(--app-card);height:40px">Основные работы</button><button class="v-btn v-ink" style="height:40px">${icon('pen', 16)} Черновик</button></div><button class="v-ghost" style="width:44px;border:1.5px dashed var(--app-label-3)">${icon('plus', 20)}</button><button class="v-ghost" style="width:44px;border:1.5px dashed var(--app-label-3)">${icon('bulb', 20)}</button></div>`));
          // (the draft's tab has no tiles, no total and no «Клиенту»)
          for (let up = list; !up.classList.contains('job-panel'); up = up.parentElement) for (let x = up.nextElementSibling; x; x = x.nextElementSibling) x.style.display = 'none';
          document.querySelector('.bar-swap').style.visibility = 'hidden';
          list.replaceWith(make(`<div class="v"><div class="v-field"><span style="flex:1;font-weight:600">WHEEL ALIGN<span class="v-caret" style="vertical-align:-5px;margin-left:2px"></span></span>${icon('mic', 20)}</div><div class="v-row v-sub" style="gap:6px;margin:10px 4px 0">${icon('lock', 15)} Видите только вы</div></div>`));
        });
      } }],
    },
    {
      name: 'Маленькое меню', kind: 'place', fixes: [3], cut: { y: 200, h: 420 },
      what: 'Почти всё убрано: ни листа, ни заголовка, ни пояснений. Три слова у самой кнопки, экран не темнеет.',
      plus: 'советы с прошлого визита не теряются: касание — и они в этом заказе. Сейчас возвращаются только отказы.',
      dom: async () => {
        const { close, plus, make, icon } = V;
        await close();
        const r = plus.getBoundingClientRect();
        const li = (i, a, b) => `<div class="v-row"><span style="display:grid">${icon(i, 22)}</span><span style="flex:1;font-weight:600">${a}</span><span class="v-sub">${b}</span></div>`;
        document.body.append(make(`<div class="v v-group" style="position:fixed;z-index:200;left:72px;top:${r.bottom + 8}px;width:290px;border-radius:22px;box-shadow:0 10px 34px rgba(0,0,0,.2)">${li('add', 'Дополнение', 'в итог')}${li('pen', 'Черновик', 'только вам')}${li('bulb', 'Совет', '2 с прошлого раза')}</div>`));
      },
    },
    {
      name: 'Полки под заказом', kind: 'place', fixes: [1, 3, 4],
      against: 'вкладки вы просили сами: «наверху вкладочки групп… и кнопка плюс» (№40). Здесь их нет.',
      what: 'Самый смелый. Ни вкладок, ни листа: под позициями всегда лежат три полки. Плюс у каждой свой.',
      plus: 'у черновика видно, каким станет итог, если взять его в заказ.',
      dom: async () => {
        const { close, tabs, still, make, icon } = V;
        await close();
        tabs.remove();
        const list = still();
        const li = (i, a, b, right) => `<div class="v-row" style="min-height:62px"><span style="display:grid" class="v-dim">${icon(i, 22)}</span><span style="flex:1"><b style="font-weight:600">${a}</b><div class="v-sub">${b}</div></span>${right}<button style="width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;margin-right:-6px">${icon('plus', 20)}</button></div>`;
        list.after(make(`<div class="v v-group" style="margin-top:12px">${li('add', 'Дополнение', 'в общий счёт', '')}${li('pen', 'Черновик · 1', 'с ним станет 955.50', '<b class="tnum" style="font-weight:600">157<span style="font-size:.78em;color:var(--app-label-2)">.50</span></b>')}${li('bulb', 'Советуем', 'без цены', '')}</div>`));
      },
    },
    {
      name: 'Три плитки', kind: 'look', fixes: [3],
      what: 'Вместо трёх строк текста — три крупные плитки. Под словом стоит только главное: в итог, только вам, без цены.',
      plus: 'дополнение можно назвать сразу: под плитками частые имена, касание — и вкладка готова.',
      dom: () => {
        const { box, make, icon } = V;
        const tile = (i, a, b) => `<button style="flex:1;min-width:0;height:116px;border-radius:22px;background:var(--app-card);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px">${icon(i, 26, 1.8)}<b style="font-weight:600;font-size:15px;margin-top:6px">${a}</b><span class="v-dim" style="font-size:13px">${b}</span></button>`;
        box.replaceWith(make(`<div class="v"><div style="display:flex;gap:8px">${tile('add', 'Дополнение', 'в итог')}${tile('pen', 'Черновик', 'только вам')}${tile('bulb', 'Совет', 'без цены')}</div><div class="v-sub" style="margin:16px 4px 8px">Дополнение сразу с именем</div><div style="display:flex;gap:8px">${['Кузов', 'Электрика', 'A/C', 'Шины'].map((x) => `<button class="v-btn" style="padding:0 15px">${x}</button>`).join('')}</div></div>`));
      },
    },
    {
      name: 'Два столбца', kind: 'look', fixes: [3, 4],
      what: 'Близко к нынешнему: тот же лист и те же строки. Текста нет, вместо него две галочки: видит ли клиент и входит ли в итог.',
      plus: 'лист всегда один и тот же: черновик уже есть — видно, сколько в нём строк, касание откроет его.',
      dom: () => {
        const { box, make, icon } = V;
        const c = (on) => `<span style="width:56px;display:grid;place-items:center;${on ? 'color:#1e7b3a' : 'color:var(--app-label-3)'}">${icon(on ? 'ok' : 'x', on ? 22 : 18, on ? 2.6 : 2.2)}</span>`;
        const li = (i, a, b, x, y) => `<div class="v-row" style="min-height:60px;padding-right:8px;gap:10px"><span style="display:grid" class="v-dim">${icon(i, 22)}</span><span style="flex:1"><b style="font-weight:600">${a}</b>${b ? `<div class="v-sub">${b}</div>` : ''}</span>${c(x)}${c(y)}</div>`;
        box.replaceWith(make(`<div class="v"><div class="v-row v-sub" style="gap:10px;padding:0 8px 8px 16px;font-size:13px"><span style="flex:1"></span><span style="width:56px;text-align:center">клиент</span><span style="width:56px;text-align:center">итог</span></div><div class="v-group">${li('add', 'Дополнение', '', 1, 1)}${li('pen', 'Черновик', '2 строки', 0, 0)}${li('bulb', 'Рекомендации', '', 1, 0)}</div></div>`));
        V.tabs.querySelector('.lg-tabs').after(make(`<span class="v v-btn" style="height:40px;background:var(--app-card);display:inline-flex;margin-left:-4px;font-size:15px;font-weight:600;align-items:center;gap:6px;padding:0 14px;border-radius:20px">${icon('pen', 15)} Черновик</span>`));
      },
    },
    {
      name: 'Три листочка', kind: 'look', fixes: [3],
      what: 'Видно, где это окажется: ниже в счёте, на вашем листке с замком или на второй странице у клиента.',
      plus: 'живой просмотр: на листке настоящие строки этого заказа, и видно, куда встанет новая, ещё до того, как её написали.',
      dom: () => {
        const { box, make, icon } = V;
        const t = (w, dark) => `<i style="display:block;height:5px;border-radius:3px;width:${w}%;background:${dark ? '#1c1c1e' : 'var(--app-label-3)'}"></i>`;
        const ln = (s) => `<div style="display:flex;justify-content:space-between;font-size:12px;line-height:1.35;font-weight:600;color:var(--app-label-2)"><span>${s[0]}</span><span>${s[1]}</span></div>`;
        const paper = (html, name, say, on) => `<button style="flex:1;min-width:0;text-align:center"><div style="height:158px;border-radius:12px;background:var(--app-card);padding:11px 9px;text-align:left;display:flex;flex-direction:column;gap:4px;${on ?? ''}">${html}</div><b style="display:block;font-weight:600;font-size:15px;margin-top:10px">${name}</b><span class="v-dim" style="font-size:13px">${say}</span></button>`;
        const spot = (i, h) => `<div style="height:${h}px;border-radius:7px;background:#1c1c1e;color:#fff;display:grid;place-items:center">${icon(i, 17)}</div>`;
        const old = [['PADS', '189'], ['DISCS', '420'], ['SERVICE', '126'], ['WIPERS', '63']].map(ln).join('');
        box.replaceWith(make(`<div class="v" style="display:flex;gap:10px">${paper(`${t(46, 1)}${old}${spot('plus', 28)}<div style="margin-top:auto">${t(60, 1)}</div>`, 'Дополнение', 'в счёт', '')}${paper(`<div style="margin:auto;display:grid;justify-items:center;gap:10px">${icon('lock', 30, 1.8)}</div>`, 'Черновик', 'только вам', 'background:none;border:1.5px dashed var(--app-label-3);')}${paper(`${t(70, 1)}<div style="height:4px"></div>${spot('bulb', 44)}${t(90)}${t(64)}${t(78)}<div style="margin-top:auto;font-size:12px;font-weight:600;text-align:center" class="v-dim">стр. 2</div>`, 'Совет', 'без цены', '')}</div>`));
      },
    },
    {
      name: 'Сразу пишем', kind: 'act', fixes: [2], cut: { y: 462, h: 382 }, say: 'Лист без пояснений',
      what: 'Выбрали «Дополнение» — тот же лист становится полем. Пишете строки подряд, одна кнопка заканчивает.',
      plus: 'новый итог виден до сохранения: понятно, что назвать клиенту по телефону.',
      dom: () => {
        const { box } = V;
        for (const x of box.querySelectorAll('.ask-row-name > *')) x.remove();
        for (const x of box.querySelectorAll('.ask-row')) x.style.minHeight = '56px';
      },
      steps: [{ say: 'Коснулись «Дополнение», записали две строки', do: async (page) => {
        await page.evaluate(() => {
          const { title, make, icon } = V;
          title.textContent = 'Дополнение';
          const li = (a, b) => `<div class="v-row v-sp"><b style="font-weight:600">${a}</b><b class="tnum" style="font-weight:600">${b}</b></div>`;
          document.querySelector('[data-group-add-sheet]').replaceWith(make(`<div class="v"><div class="v-group">${li('WHEEL ALIGNMENT', '105.00')}${li('CABIN FILTER', '52.50')}</div><div class="v-field" style="margin:12px 0 14px"><span style="flex:1" class="v-dim"><span class="v-caret" style="vertical-align:-5px;margin-right:3px;color:#1c1c1e"></span>Ещё строка</span>${icon('mic', 20)}</div><div class="v-row v-sp" style="margin:0 4px 14px"><span class="v-dim">Было 798.00</span><b>Станет 955.50 AED</b></div><button class="v-main">${icon('ok', 20, 2.4)} Готово</button></div>`));
        });
      } }],
    },
    {
      name: 'Из готовых строк', kind: 'act', fixes: [2, 5], cut: { y: 394, h: 450 }, say: 'Лист без пояснений',
      what: 'После выбора лист показывает строки заказа. Отметили лишнее — оно переехало. Новую строку пишут там же, внизу.',
      plus: 'клиент отложил диски — касание, и они в советах. Новый итог виден ещё до переноса.',
      dom: () => {
        const { box } = V;
        for (const x of box.querySelectorAll('.ask-row-name > *')) x.remove();
        for (const x of box.querySelectorAll('.ask-row')) x.style.minHeight = '56px';
      },
      steps: [{ say: 'Коснулись «Рекомендации», отметили диски', do: async (page) => {
        await page.evaluate(() => {
          const { title, make, icon } = V;
          title.textContent = 'В рекомендации';
          const li = (a, b, on) => `<div class="v-row" style="min-height:50px"><span class="v-tick${on ? ' on' : ''}">${on ? icon('ok', 15, 3) : ''}</span><b style="flex:1;font-weight:600">${a}</b><span class="tnum" style="font-weight:600">${b}</span></div>`;
          document.querySelector('[data-group-add-sheet]').replaceWith(make(`<div class="v"><div class="v-group">${li('BRAKE PADS', '189.00')}${li('BRAKE DISCS', '420.00', 1)}${li('BRAKE SERVICE', '126.00')}${li('WIPER BLADES', '63.00')}<div class="v-row v-dim" style="min-height:50px"><span style="display:grid;width:24px;place-items:center">${icon('plus', 20)}</span>Новая строка</div></div><div class="v-row v-sp" style="margin:14px 4px"><span class="v-dim">Итог без неё</span><b>378.00 AED</b></div><button class="v-main">Перенести · 1</button></div>`));
        });
      } }],
    },
    {
      name: 'Перетащить строку', kind: 'act', fixes: [1, 2, 5], cut: { y: 200, h: 420 },
      against: 'плюс у вкладок вы просили сами (№40). Здесь его нет: новая вкладка начинается только с готовой строки.',
      what: 'Серого ＋ и листа нет. Взяли строку за ручку справа и повели вверх: на месте вкладок открылись три места.',
      plus: 'одно движение и переносит строку, и заводит вкладку. Передумали — «Отменить» внизу.',
      dom: async () => {
        await V.close();
        V.plus.remove();
      },
      steps: [{ say: 'Взяли BRAKE DISCS и поднесли к «Совет»', do: async (page) => {
        await page.evaluate(() => {
          const { tabs, still, make, icon } = V;
          const list = still();
          const row = [...list.querySelectorAll('.list-row')].find((x) => x.querySelector('[data-line]')?.textContent === 'BRAKE DISCS');
          const lift = row.cloneNode(true);
          const w = row.getBoundingClientRect().width;
          row.style.opacity = '.25';
          const spot = (i, a, on) => `<div style="flex:1;height:64px;border-radius:18px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:14px;font-weight:600;${on ? 'background:#1c1c1e;color:#fff' : 'border:1.5px dashed var(--app-label-3);color:var(--app-label-2)'}">${icon(i, 20)}${a}</div>`;
          tabs.replaceWith(make(`<div class="v" id="v-spots" style="display:flex;gap:8px;margin-bottom:12px">${spot('add', 'Дополнение')}${spot('pen', 'Черновик')}${spot('bulb', 'Совет', 1)}</div>`));
          const at = document.querySelector('#v-spots').getBoundingClientRect();
          const f = make(`<div class="list job-lines" style="position:fixed;z-index:200;left:26px;top:${at.bottom + 4}px;width:${w - 6}px;border-radius:20px;box-shadow:0 12px 30px rgba(0,0,0,.24);background:var(--app-card);transform:rotate(-1.5deg)"></div>`);
          f.append(lift);
          document.body.append(f);
        });
      } }],
    },
  ],
};
