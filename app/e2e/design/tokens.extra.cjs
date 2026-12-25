const fs = require('fs');
/* What the code mixes on the spot (calm.css): a step's pill — 16 % of its colour on white, its word 60 % with black; in the dark — 30 % on #1c1c1e, the word 55 %
   with white. A person's circle — 18 / 75 %, in the dark 32 / 45 %. */
const { palette } = require('./palette.cjs');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, k, b) => '#' + hex(a).map((x, i) => Math.round(x * k + hex(b)[i] * (1 - k)).toString(16).padStart(2, '0')).join('');
const N = (name, light, dark, usage, o = {}) => ({ name, light, dark, usage, own: true, ...o });
const STEPS = { indigo: 'смотрим', grape: 'цена, наш ход', orange: 'ждём ответа клиента', blue: 'в работе', green: 'ждём оплату', teal: 'выдать; ждём цену магазина', red: 'долг', gray: 'запись, закрыт, архив', yellow: 'стоит' };
const HUES = { blue: 'синий', indigo: 'индиго', grape: 'виноград', pink: 'розовый', orange: 'оранжевый', green: 'зелёный', teal: 'мятный', cyan: 'голубой', red: 'красный', gray: 'серый (без цвета)' };
const color = [];
for (const [c, what] of Object.entries(STEPS)) {
  const x = palette[c][6];
  color.push(N(`status-${c}-bg`, mix(x, 0.16, '#ffffff'), mix(x, 0.3, '#1c1c1e'), `Плашка статуса «${what}» — фон. В коде: color-mix 16 % от ${c}-6 на белом, в тёмной 30 % на #1c1c1e (calm.css, .job-mini-step, .row-phase, .phase-state)`));
  color.push(N(`status-${c}-text`, mix(x, 0.6, '#000000'), mix(x, 0.55, '#ffffff'), `Плашка статуса «${what}» — слово и значок. В коде: color-mix 60 % от ${c}-6 с чёрным, в тёмной 55 % с белым`));
}
for (const [c, what] of Object.entries(HUES)) {
  color.push(N(`avatar-${c}-bg`, mix(palette[c][5], 0.18, '#ffffff'), mix(palette[c][5], 0.32, '#1c1c1e'), `Кружок человека, ${what} — фон. Цвет человек получает по имени и не меняет (PersonAvatar)`));
  color.push(N(`avatar-${c}-text`, mix(c === 'orange' ? '#b25e00' : c === 'green' ? '#1e7b3a' : c === 'red' ? '#c4271c' : palette[c][7], 0.75, '#000000'), mix(palette[c][5], 0.45, '#ffffff'), `Кружок человека, ${what} — буквы (PersonAvatar)`));
}
color.push(
  N('plate-bg', '#ffffff', '#ffffff', 'Номерной знак ОАЭ — белое поле, одинаковое в обеих темах (PlateLine, .plate)', { ctx: '-' }),
  N('plate-ink', '#101318', '#101318', 'Номерной знак ОАЭ — цифры и рамка (PlateLine, .plate)'),
  N('zam-nut', '#a3a9b1', '#a3a9b1', 'Зам: тело гайки (ZamFace)'),
  N('zam-nut-shade', '#8d939c', '#8d939c', 'Зам: нижняя грань гайки (ZamFace)'),
);
color.push(
  N('app-label-4', '#3c3c4336', '#ebebf536', 'Едва видный значок: ручка «перетащить» (.sort-grip). Не для слов', { ctx: 'text' }),
  N('time-late', '#bd1d14', '#ff8a80', 'Время в плашке доски, когда машина стоит дольше суток (.job-mini-time)', { ctx: 'text' }),
  N('sheet-canvas', '#f2f2f7', '#1c1c1e', 'Фон листа с белыми группами (.sheet-grouped)', { ctx: 'bg' }),
  N('segment-thumb', '#ffffff', '#636366', 'Выбранная часть переключателя — белая таблетка на серой дорожке (.scroll-tabs-pill, SegmentedControl)', { ctx: 'bg' }),
  N('tab-lens', '#76768024', '#ebebf524', 'Пятно под выбранной вкладкой нижней капсулы (.tab-lens)', { ctx: 'bg' }),
  N('on-ink-soft', '#ffffff26', '#00000026', 'Подложка внутри графитовой кнопки: клавиша, счётчик', { ctx: 'bg' }),
  N('ink-line', '#1c1c1e24', '#f2f2f724', 'Короткая черта между группами чипов и кромка рядом с ними (.dboard-sep)'),
  N('pc-card-edge', '#1c1c1e1a', '#ffffff1a', 'ПК: кромка карточки доски (.dcard)', { ctx: 'line' }),
  N('pc-card-what', '#1c1c1ecc', '#f2f2f7cc', 'ПК: строка «что делаем» на карточке доски (.dcard-what)', { ctx: 'text' }),
  N('glass-edge', '#00000012', '#ffffff14', 'Кромка стеклянной капсулы 0,5 px (.tab-bar.glass)', { ctx: 'line' }),
  N('glass-rim', '#fffffff2', '#ffffff29', 'Блик по верхнему краю стекла, внутренняя тень (.tab-bar.glass)', { ctx: 'line' }),
  N('glass-shadow', '#0000001f', '#00000080', 'Большая тень капсулы над списком (.tab-bar.glass)', { ctx: 'line' }),
  N('glass-shadow-near', '#0000000f', '#0000004d', 'Ближняя тень капсулы (.tab-bar.glass)', { ctx: 'line' }),
  N('wa-shadow', '#0b141a21', '#00000059', 'Тень под пузырём, 1 px (.wa-bubble)', { ctx: 'line' }),
  N('wa-voice-idle', '#111b213d', '#eceded3d', 'Полоски голосового, которые ещё не прозвучали', { ctx: 'bg' }),
);

/* the app's own small paints, named by where they stand */
color.push(
  N('chip-bg', '#7676801f', '#2c2c2e', 'Невыбранный чип и круглая кнопка в шапке: в тёмной теме плотный, чтобы список не просвечивал (.chip)', { ctx: 'bg' }),
  N('close-bg', '#7676801f', '#39393d', 'Крестик листа и окна — кружок (CloseButton)', { ctx: 'bg' }),
  N('close-ink', '#6d6d72', '#c7c7cc', 'Крестик листа и окна — сам знак (CloseButton)', { ctx: 'text' }),
  N('search-bg', '#7676801f', '#1c1c1e', 'Поле и кнопка на белом экране списка', { ctx: 'bg' }),
  N('button-quiet', '#e9e9eb', '#2c2c2e', 'Вторая кнопка внизу листа: «Сохранить» рядом с «Дальше»', { ctx: 'bg' }),
  N('kbd-on-fill-line', '#ffffff4d', '#0000004d', 'ПК: клавиша на графитовой кнопке — рамка (.desk-kbd-on-fill)', { ctx: 'line' }),
  N('kbd-on-fill-bg', '#ffffff2e', '#0000002e', 'ПК: клавиша на графитовой кнопке — фон (.desk-kbd-on-fill)', { ctx: 'bg' }),
  N('kbd-bg', '#f7f7f9', '#2c2c2e', 'ПК: клавиша в подсказке — фон (kbd)', { ctx: 'bg' }),
  N('kbd-ink', '#48484a', '#f2f2f7', 'ПК: клавиша в подсказке — буква (kbd)', { ctx: 'text' }),
  N('kbd-line', '#d1d1d6', '#48484a', 'ПК: клавиша в подсказке — рамка (kbd)', { ctx: 'line' }),
  N('nav-active', '#1c1c1e1f', '#ebebf524', 'ПК: выбранный раздел бокового меню (.desk-nav-item[data-active])', { ctx: 'bg' }),
  N('board-tab', '#ffffff', '#ffffff24', 'ПК: выбранная вкладка доски на серой дорожке (.dboard-tab)', { ctx: 'bg' }),
  N('table-group', '#f2f2f7', '#252527', 'ПК: строка-заголовок группы в таблице (.dt-group-head, .dlist-head)', { ctx: 'bg' }),
  N('ink-strong-2', '#48484a', '#c7c7cc', 'Слово между основным и вторым: подпись, которую надо прочитать', { ctx: 'text' }),
  N('on-swipe', '#1c1c1e', '#000000', 'Знак на светлой плашке свайпа и отметки выбора', { ctx: 'text' }),
  N('row-picked', '#1c1c1e17', '#e5e5ea17', 'Строка, которую выбрали или держат пальцем', { ctx: 'bg' }),
  N('photo-empty', '#e5e5ea', '#48484a', 'Место фото, пока его нет', { ctx: 'bg' }),
  N('price-row', '#76768011', '#76768022', 'Строка итогов в карточке цены (.pb-results)', { ctx: 'bg' }),
  N('profit-ink', '#1f8a39', '#4fce77', 'Чистая прибыль, приход: слово и сумма (.fin-profit-sum, .fin-chip)', { ctx: 'text' }),
  N('profit-bg', '#1f8a3921', '#4fce7721', 'Приход: подложка чипа (.fin-chip)', { ctx: 'bg' }),
  N('profit-bar', '#1f8a39', '#4fce77', 'Чистая прибыль: полоса и точка (.fin-profit-rows)', { ctx: 'bg' }),
  N('picked-line', '#1c1c1e', '#f2f2f7', 'Рамка выбранной строки и карточки', { ctx: 'line' }),
  N('sheet-fade', '#f2f2f7', '#1c1c1e', 'Низ листа: содержимое уходит под кнопку (.sheet-footer)', { ctx: 'fx' }),
  N('spent-ink', '#bd1d14', '#ff645b', 'Расход: слово и сумма в учёте (.fin-op-sum)', { ctx: 'text' }),
  N('check-ink', '#bd6d00', '#ffaa3d', 'Учёт: «проверьте» — слово (.fin-op-flag)', { ctx: 'text' }),
  N('tint-gray-bg', '#6d6d721a', '#d1d1d626', 'Плитка значка, серая — подложка', { ctx: 'bg' }),
  N('tint-yellow-bg', '#ffcc001a', '#ffe06626', 'Плитка значка, жёлтая — подложка', { ctx: 'bg' }),
  N('tint-yellow-ink', '#a38300', '#ffd60a', 'Плитка значка, жёлтая — значок', { ctx: 'text' }),
  N('tint-teal-bg', '#00c7be1a', '#66ddd826', 'Плитка значка, мятная — подложка', { ctx: 'bg' }),
  N('tag-genuine-bg', '#ff950024', '#604015', 'Метка вида детали, выбранная оранжевая — фон', { ctx: 'bg' }),
  N('tag-genuine-ink', '#ff9500', '#ffc573', 'Метка вида детали, выбранная оранжевая — слово', { ctx: 'text' }),
  N('tag-violet-bg', '#eae3fd', '#382c5e', 'Фиолетовая плашка — фон', { ctx: 'bg' }),
  N('tag-violet-ink', '#493091', '#b59ff8', 'Фиолетовая плашка — слово', { ctx: 'text' }),
  N('wa-attention', '#ff3b30', '#ff645b', 'Чаты: сколько клиент ждёт ответа (.wa-row-side)', { ctx: 'text' }),
  N('wa-extra-bg', '#111b2112', '#eceded12', 'Чаты: кнопка под сообщением — «Текст», «Перевод» (.wa-extra-ask)', { ctx: 'bg' }),
  N('wa-tap', '#111b211f', '#eceded1f', 'Чаты: кружок знака и нажатая строка', { ctx: 'bg' }),
  N('wa-call-bg', '#111b2114', '#eceded14', 'Чаты: кружок звонка (.wa-call-icon)', { ctx: 'bg' }),
  N('wa-quote-name', '#15803d', '#8febbc', 'Чаты: имя в цитате (.wa-quote-who)', { ctx: 'text' }),
  N('wa-react-mine', '#cdecdc', '#264a38', 'Чаты: реакция, которую поставили мы (.wa-react-chip)', { ctx: 'bg' }),
  N('wa-map-land', '#e9e6df', '#34363a', 'Чаты: карта места — земля (.wa-place-map)'),
  N('wa-map-park', '#cfe3c4', '#2f4434', 'Чаты: карта места — парк (.wa-map-park)'),
  N('wa-map-water', '#b9dcf0', '#27404f', 'Чаты: карта места — вода (.wa-map-water)'),
  N('wa-map-way', '#f5d98a', '#7a6a3c', 'Чаты: карта места — шоссе (.wa-map-way)'),
  N('wa-map-street', '#ffffff', '#4a4d52', 'Чаты: карта места — улица (.wa-map-road)', { ctx: 'text' }),
);
/* the owner's app has a palette of its own (src/owner/app/owner.css); a name is the code's variable with «owner-» before it */
{
  const css = fs.readFileSync(__dirname + '/../../src/owner/app/owner.css', 'utf8');
  const blocks = [...css.matchAll(/--bg: [\s\S]*?--we: [^;]+;/g)].map((m) => Object.fromEntries([...m[0].matchAll(/--([\w-]+): ([^;]+);/g)].map((x) => [x[1], x[2]])));
  const hex = (v) => { let m; if ((m = /^#(\w)(\w)(\w)$/.exec(v))) return '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]; if ((m = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(v))) return '#' + [m[1], m[2], m[3], Math.round(m[4] * 255)].map((n) => (+n).toString(16).padStart(2, '0')).join(''); return v; };
  const OWN = { bg: 'фон экранов', card: 'белая карточка', ink: 'графит: главная кнопка', 'on-ink': ['слово на графите', 'text'], cash: ['чёрная карточка «Касса»', 'bg'], 'on-cash2': ['вторая строка на чёрной карточке', 'text'], label: ['основное слово', 'text'], label2: ['вторая строка', 'text'], label3: ['подсказка', 'text'], fils: ['филсы рядом с суммой', 'text'], chev: ['шеврон', '*'], sep: ['разделитель', '*'], fill: ['тихая кнопка', '*'], press: ['строка под пальцем', 'bg'], track: ['дорожка переключателя', 'bg'], tab: ['нижняя панель', '*'], thumb: ['выбранная часть переключателя', 'bg'], green: ['приход, прибыль — слово', 'text'], green2: ['филсы прихода', 'text'], 'green-bar': ['полоса прихода', '*'], 'green-bg': ['подложка прихода', 'bg'], red: ['ушло, долг — слово', 'text'], 'red-bar': ['полоса красная', '*'], 'red-bg': ['подложка красная', 'bg'], orange: ['ждёт — слово', 'text'], 'orange-bar': ['полоса оранжевая', '*'], 'orange-bg': ['подложка оранжевая', 'bg'], quiet: ['тихое слово', 'text'], 'quiet-bg': ['тихая подложка', 'bg'], 'out-bar': ['полоса расхода', '*'], photo: ['место фото', 'bg'], scrim: ['затемнение под листом', 'bg'], wb: 'доля расходов, вторая', wc: 'доля расходов, третья', wd: 'доля расходов, четвёртая', we: 'доля расходов, остальное' };
  for (const [k, d] of Object.entries(OWN)) { const [what, ctx] = Array.isArray(d) ? d : [d]; color.push(N('owner-' + k, hex(blocks[0][k]), hex(blocks[1][k]), `Приложение владельца: ${what}. Код: --${k} в src/owner/app/owner.css`, { ctx: ctx === '*' ? undefined : ctx, scope: 'owner' })); }
  const cl = (k, l, d, what) => color.push(N('client-' + k, l, d, `Страница клиента: ${what}. Код: --${k} в src/client/client.css`, { scope: 'client' }));
  cl('ink', '#1c1c1e', '#f2f2f7', 'графит'); cl('label', '#000000', '#ffffff', 'основное слово'); cl('label-2', '#8e8e93', '#8e8e93', 'вторая строка'); cl('label-3', '#c7c7cc', '#48484a', 'едва видное'); cl('sep', '#e5e5ea', '#38383a', 'разделитель');
  cl('ok', '#248a3d', '#30d158', 'готово'); cl('bad', '#d70015', '#ff453a', 'срочно'); cl('warn', '#c93400', '#ff9f0a', 'ждёт вас');
}
/* measured on the screens: the browser rounds these mixes the other way */
for (const [k, v] of Object.entries({ 'avatar-orange-text': '#854700', 'avatar-green-text': '#175c2b', 'avatar-gray-text': '#363637', 'avatar-grape-text': '#733692' })) color.find((x) => x.name === k).light = v;
const S = (name, light, dark, usage) => ({ name, light, dark, usage });
const shadow = [
  S('shadow-menu', '0 12px 32px 0 #00000029, 0 2px 6px 0 #00000014, 0 0 0 0.5px #3c3c4333', '0 12px 32px 0 #00000080, 0 0 0 0.5px #ffffff1f', 'ПК: меню правой кнопки (.desk-menu)'),
  S('shadow-camera', '0 4px 14px 0 #0000002e, 0 1px 3px 0 #0000001a', '0 4px 14px 0 #00000080', 'Большая кнопка камеры и «＋» рядом с нижней капсулой (.tab-plus)'),
  S('shadow-pop', '0 1px 2px 0 #0000000a, 0 8px 28px 0 #0000000f, 0 0 0 0.5px #0000000f', '0 10px 32px 0 #00000073, inset 0 0 0 0.5px #ffffff17', 'То, что лежит над экраном: карточка-подсказка, окно, меню'),
  S('shadow-thumb', '0 1px 2px 0 #0000001a, 0 0 0 0.5px #0000000f', 'none', 'Выбранная часть переключателя и маленькая белая плитка'),
];
module.exports = { color, shadow };
