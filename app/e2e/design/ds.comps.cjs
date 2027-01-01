/* What the design system shows: each state is cut from a taken screen of the living app. */
const fs = require('fs');
const { find } = require('./cut.cjs');
// a button that leads somewhere is a link on the board
const btn = (raw, text, cap, o = {}) => ({ raw, sel: find(raw, 'button', { text }) ? 'button' : 'a', text, cap, ...o });
const bottom = 'padding-top: 0;';
const comps = [
  /* ---------- frame ---------- */
  { id: 'ScreenHeader', group: 'Каркас', title: 'Шапка экрана', code: '`PageHeader`, `PhoneHeader` в `src/ui/components.tsx`; стили — `src/calm.css`, `src/styles.css` (`.nav-bar`)',
    states: [
      { raw: 'phone-board', sel: '.screen-nav', cap: 'Раздел: аватар Зама, название 20/700, «Ещё»', w: 390, h: 64, on: 'list' },
      { raw: 'phone-job', sel: '.screen-nav', cap: 'Заказ: «‹», машина 17/700 и номер, звонок и «…»', w: 390, h: 64, on: 'canvas' },
      { raw: 'phone-money', sel: '.screen-nav', cap: 'Раздел с действием справа', w: 390, h: 64, on: 'canvas' },
    ],
    md: `# ScreenHeader
Одна компактная строка сверху: «‹» (если есть куда), название слева, справа — круглые кнопки.

- Название — \`t-screen-title\` (20/700), слева. На заказе — машина \`t-order-title\` и под ней мелко номер и дата.
- Круглые кнопки — 40–44, на \`app-fill\`, значок \`mantine-color-text\`. Справа не больше двух.
- Высота — \`bar-top\` (52) плюс вырез телефона. Фон — тот же, что у экрана: ни линии, ни стекла, пока список не поехал.
- Аватар Зама — только в разделах нижней панели, 38, слева от названия.

**Нельзя:** крупный заголовок 34, цветная дата над ним, свечение, название по центру раздела.` },
  { id: 'TabBar', group: 'Каркас', title: 'Нижняя панель', code: '`src/ui/TabBar.tsx`, `.tab-bar`, `.tab-plus` в `src/styles.css`',
    states: [
      { raw: 'phone-board', sel: '.tab-bar-wrap', cap: 'Разделы: капсула и камера', w: 390, h: 104, on: 'list' },
      { raw: 'phone-money', sel: '.tab-bar-wrap', cap: 'Выбраны «Деньги»', w: 390, h: 104, on: 'canvas' },
    ],
    md: `# TabBar
Капсула с тремя разделами — «Доска · Деньги · WhatsApp» — и большая круглая кнопка рядом.

- Капсула — \`glass-bg\` с размытием, кромка \`glass-edge\`, тени \`glass-shadow\` и \`glass-shadow-near\`; высота \`bar-bottom\` (62).
- Выбранная вкладка — пятно \`tab-lens\` на треть капсулы и залитый значок; цвет не меняется.
- Круглая кнопка 62 — \`app-pill\`, тень \`shadow-camera\`. В разделах это камера (новый заказ по фото), на заказе — «＋» (позиция). Знак меняется на месте.
- Число непрочитанного — \`mantine-color-red-6\`, белые цифры.

**Нельзя:** четвёртая вкладка, цвет у выбранной, подпись у круглой кнопки.` },
  { id: 'DeskMenu', group: 'Каркас', title: 'Меню ПК', code: '`src/ui/desk.tsx` (`DeskSide`), `src/desk.css` (`.desk-side`)',
    states: [{ raw: 'pc-side-open', sel: '.desk-side', cap: 'Развёрнуто', w: 268, h: 900 }, { raw: 'pc-board', sel: '.desk-side', cap: 'Свёрнуто до значков — так на экране 1440', w: 90, h: 900 }],
    md: `# DeskMenu
Постоянное меню слева на компьютере: поиск, «Новый заказ», разделы, внизу — Зам и вид.

- Поиск (Ctrl K) и «Новый заказ» (N) — всегда сверху; подсказка клавиши — прямо в кнопке.
- Пункт — \`t-pc-body\`, высота 34, угол \`pc-radius-nav\`; выбранный — тихая заливка \`nav-active\`, слово полужирное.
- Число справа — \`t-pc-caption\`; красное только там, где непрочитанное.
- Меню сворачивается до значков; на экране WhatsApp оно свёрнуто само.` },
  { id: 'DeskBar', group: 'Каркас', title: 'Шапка страницы ПК', code: '`PageHeader` (ветка ПК) в `src/ui/components.tsx`, `.desk-bar` в `src/desk.css`',
    states: [
      { raw: 'pc-board', sel: '.desk-bar', cap: 'Доска', w: 780 },
      { raw: 'pc-money', sel: '.desk-bar', cap: 'Деньги: действия справа', w: 780 },
    ],
    md: `# DeskBar
Название страницы слева, действия справа, без фона и линии.

- Название — \`t-pc-title\` (19/700), под ним — короткая подпись \`app-label-2\`.
- Действия — кнопки \`pc-button\` (34) на \`app-fill\`; главная — одна, графитом.` },
  { id: 'Sheet', group: 'Каркас', title: 'Лист снизу', code: '`src/ui/Sheet.tsx` (`.mg-sheet`), жест закрытия — `src/ui/gestures`',
    states: [
      { raw: 'phone-job-status', sel: '.mg-sheet', nth: 'last', cap: 'Лист над экраном', w: 390, h: 844, on: 'canvas', round: '24px' },
      { raw: 'phone-board-menu', sel: '.mg-sheet', nth: 'last', cap: 'Меню карточки', w: 390, h: 844, on: 'canvas', round: '24px' },
    ],
    md: `# Sheet
Лист выезжает снизу и закрывается пальцем вниз. Для того, где несколько полей или список выбора.

- Верхние углы — \`radius-xl\` (34), фон — \`sheet-canvas\`, группы внутри — \`app-card\` с углом \`radius-lg\`.
- Сверху — ручка и строка: название \`t-order-title\` слева, круглое «×» справа. Главная кнопка — одна, внизу.
- Экран под листом темнеет; за листом виден край экрана.
- Короткий вопрос («Удалить?», способ оплаты) — окно по центру, а не лист.

**Нельзя:** лист поверх листа, прокрутка вбок, кнопка «Закрыть» словом.` },
  { id: 'Dialog', group: 'Каркас', title: 'Окно по центру', code: '`confirmAsk`, `Alert` в `src/ui/Sheet.tsx` (`.mg-alert`)',
    states: [
      { raw: 'phone-board-delete', sel: '.mg-alert section', cap: 'Вопрос перед удалением', w: 340, round: '28px', edit: (h) => h.replace(/max-height: [^;"]*;?/, '') },
      { raw: 'phone-board-delete-papers', sel: '.mg-alert section', cap: 'Удаляется вместе с документами', w: 340, round: '28px', edit: (h) => h.replace(/max-height: [^;"]*;?/, '') },
    ],
    md: `# Dialog
Короткий вопрос по центру экрана: что будет и одна кнопка.

- Ширина 340, фон \`app-card\`, угол \`radius-lg\`, тень \`shadow-pop\`; экран под ним темнеет.
- Заголовок — вопрос с именем вещи: «Удалить заказ №362?». Ниже — одна-две строки, что пропадёт и можно ли вернуть.
- Удаление — \`mantine-color-red-filled\` словом «Удалить заказ», под ним «Отмена» без фона.
- Нужен ввод или список — это **Sheet**, а не окно.` },
  { id: 'EmptyState', group: 'Каркас', title: 'Пусто', code: '`EmptyState` в `src/ui/components.tsx` (`.empty-state`)',
    states: [
      { raw: 'phone-board-empty', sel: '.empty-state', cap: 'Ещё ничего нет', w: 358, on: 'list' },
      { raw: 'phone-board-find-none', sel: '.empty-state', cap: 'Не нашлось', w: 358, on: 'list' },
    ],
    md: `# EmptyState
Пустой экран говорит одной строкой, чего нет, и даёт одну кнопку.

- Значок 24 на тихом квадрате \`app-fill\`, слово \`t-order-title\`, пояснение — не длиннее двух строк.
- Кнопка — то, с чего начать: «Новый заказ». Картинок и шуток нет.` },
  /* ---------- lists ---------- */
  { id: 'JobRow', group: 'Списки', title: 'Строка заказа на доске', code: '`JobRow` (`variant="row"`) в `src/features/board/JobRow.tsx`, `.job-mini` в `src/calm.css`',
    states: [
      { raw: 'phone-board', sel: '.job-row', text: 'Honda', cap: 'Обычная: сумма справа, плашка — чей ход', w: 390, on: 'list' },
      { raw: 'phone-board', sel: '.job-row', text: 'Nissan', cap: 'Стоит дольше суток — красное только время', w: 390, on: 'list' },
      { raw: 'phone-board-away', sel: '.job-row', cap: 'Машины ещё нет', w: 390, on: 'list' },
      { raw: 'phone-board-supplier', sel: '.job-row', cap: 'Ждём поставщика', w: 390, on: 'list' },
      { raw: 'phone-board-archive', sel: '.job-row', cap: 'Архив', w: 390, on: 'list' },
      { raw: 'phone-board-swipe-archive', sel: '.job-row', text: 'Nissan Patrol', cap: 'Под пальцем: влево — в архив', w: 390, on: 'list' },
      { raw: 'phone-board-swipe-whatsapp', sel: '.job-row', text: 'Lexus', cap: 'Под пальцем: вправо — WhatsApp', w: 390, on: 'list' },
    ],
    md: `# JobRow
Одна машина на доске — три строки: машина и сумма · номер и клиент · плашка «чей ход».

- Фото 88×60, угол \`radius-sm\`. Своего фото нет — эталонное фото модели, не значок.
- Машина — \`t-row-title\` (16/600), сумма — \`t-row-sum\` цифрами одной ширины, филсы \`app-label-2\`.
- Номер — всегда \`Plate\`, рядом клиент \`t-row-second\` серым.
- Плашка — \`StatusPill\`. Опоздание красит только время (\`time-late\`), не всю плашку.
- Строки идут сплошным списком на \`app-canvas-list\`, между ними \`app-hairline\` от начала текста. Свайп вправо — WhatsApp, влево — архив.

**Нельзя:** белые карточки на сером, текст поверх фото, вторая плашка.` },
  { id: 'DeskJobCard', group: 'Списки', title: 'Карточка доски на ПК', code: '`src/features/board/DeskBoard.tsx`, `.dcard` в `src/desk.css`',
    states: [
      { raw: 'pc-board', sel: '.dcard', cap: 'Сказать цену', nth: 0, w: 270 },
      { raw: 'pc-board', sel: '.dcard', cap: 'В работе', text: 'В работе', w: 270 },
      { raw: 'pc-board', sel: '.dcard', cap: 'Запись', text: 'Ждём машину', w: 270 },
    ],
    md: `# DeskJobCard
Карточка заказа на компьютере: фото сверху, под ним статус, машина, номер, что делаем, клиент и сумма.

- Все карточки одного размера; фон \`app-card\`, кромка \`pc-card-edge\`, угол \`pc-radius-lg\`, без тени и свечения.
- Статус — та же \`StatusPill\`, стоит в тексте, не на фото.
- «Что делаем» — одна строка \`pc-card-what\`, длинное уходит в «…».
- Под мышью появляются мелкие кнопки на фото (\`dtool\`) — ничего не сдвигается.` },
  { id: 'LineRow', group: 'Списки', title: 'Позиция заказа', code: '`src/features/job/OrderLines.tsx`, `.job-lines .list-row` в `src/calm.css`',
    states: [
      { raw: 'phone-job', sel: '.job-lines .list-row', text: 'SUSPENSION', cap: 'Работа', w: 390, on: 'card' },
      { raw: 'phone-job', sel: '.job-lines .list-row', text: 'KYB', cap: 'Запчасть: марка, количество', w: 390, on: 'card' },
      { raw: 'phone-job-price-missing', sel: '.job-lines .list-row', text: 'Цена', cap: 'Цены ещё нет', w: 390, on: 'card' },
      { raw: 'phone-job', sel: '.job-lines .list-row', text: 'OIL FILTER 36', cap: 'Сделано', w: 390, on: 'card' },
    ],
    md: `# LineRow
Работа или запчасть в заказе: значок вида, название, сумма.

- Название — \`t-row-title\`, до двух строк, не режется. Сумма — \`t-row-sum\`, справа, на своей вертикали.
- Слева — фото детали или значок вида: запчасть \`mantine-color-blue-6\`, работа \`mantine-color-gray-6\`, на стороне \`mantine-color-grape-6\`.
- Нет цены — тихая оранжевая кнопка «＋ Цена» на месте суммы, а не «0.00».
- Сделано — зелёная метка у строки; свайп вправо — «Сделано». Количество — «× 2» у названия, только если не 1.` },
  { id: 'InfoRows', group: 'Списки', title: 'Белая группа строк', code: '`src/features/job/CarTab.tsx` (`.car-rows`, `.paper-row`), общая группа — `.surface`, `.list` в `src/styles.css`',
    states: [{ raw: 'phone-job-car', sel: '.car-group', nth: 0, cap: 'Машина и её бумаги', w: 358 }],
    md: `# InfoRows
Группа строк «значок — подпись — значение — ›», как «Настройки» iPhone.

- Карточка \`app-card\`, угол \`radius-lg\`; строка не ниже \`touch-min\` (44), между строками \`app-hairline\` от начала текста.
- Значок — белый на цветном квадрате 30; есть фото — оно в квадрате.
- Подпись — \`t-body\`, значение — \`app-label-2\` справа. Пусто — действие словом: «Добавить», «Снять».
- Одна строка — одно касание.` },
  { id: 'LedgerRow', group: 'Списки', title: 'Операция денег', code: '`src/features/money/Ledger.tsx`, `.list-row` в `src/styles.css`',
    states: [
      { raw: 'phone-money', sel: '.list-row', nth: 0, cap: 'Приход', w: 358, on: 'card' },
      { raw: 'phone-money', sel: '.list-row', nth: 1, cap: 'Расход', w: 358, on: 'card' },
    ],
    md: `# LedgerRow
Одна операция: за что, по какой машине и как — слева, сумма — справа.

- Приход — «+» и \`mantine-color-green-7\`; расход — «−» обычным цветом. Красным расход не бывает.
- Вторая строка — номер машины, способ, № заказа, кто: \`t-row-second\`.
- Операции собраны по дням: день словами, справа — сколько за день.` },
  /* ---------- actions ---------- */
  { id: 'MainButton', group: 'Действия', title: 'Главная кнопка', code: '`MainAction` в `src/ui/components.tsx`, `.mantine-Button-root` в `src/calm.css`',
    states: [
      btn('phone-job-booked', 'Приехал', 'Шаг заказа — графит', { w: 358 }),
      btn('phone-job-actions', 'Готово', 'Работы сделаны — зелёная, с суммой', { w: 358 }),
      btn('phone-job-out', 'Выдать', 'Выдача — мятная', { w: 358 }),
      btn('phone-job-actions-closed', 'Возобновить', 'Второстепенная той же высоты', { w: 358 }),
    ],
    md: `# MainButton
Одна на экран: следующий шаг. Капсула во всю ширину, \`button-main\` (52).

- Фон — \`app-pill\`, слово и значок — \`app-pill-text\`, 17/600, без тени.
- Шаги заказа своего цвета: «Готово» — \`mantine-color-green-filled\`, «Выдать» — \`mantine-color-teal-filled\`.
- На кнопке — глагол и, если это про деньги, сумма: «Готово · 1,643.25 AED».
- Рядом может стоять одна круглая кнопка (✓, WhatsApp) на \`app-fill\`.

**Нельзя:** синяя кнопка, две главные, «ОК», серая неактивная без объяснения.` },
  { id: 'Buttons', group: 'Действия', title: 'Мелкие кнопки', code: 'Mantine `Button`, `ActionIcon` с темой `src/ui/theme.ts`; ПК — `src/desk.css`',
    states: [
      btn('phone-money', 'Excel', 'Капсула 40 в шапке'),
      { raw: 'phone-board', sel: '.nav-right a', cap: 'Круглая 44' },
      btn('phone-job-debt', 'Отправить', 'Мелкая 30 в строке'),
      btn('phone-job-price-missing', /^Цена$/, 'Нужно действие'),
      btn('phone-money', /^Приход$/, 'Приход', { edit: (h) => h.replace(/max-width: calc\([^;]*; /, '') }),
      btn('phone-money', /^Расход$/, 'Расход', { edit: (h) => h.replace(/max-width: calc\([^;]*; /, '') }),
      { raw: 'pc-money', sel: '.desk-bar-right a', text: 'Excel', cap: 'ПК, 34' },
    ],
    md: `# Buttons
Всё, что не главное: тихая серая капсула или круг.

- Фон — \`app-fill\`, слово — \`mantine-color-text\`. Высота 30 · 36 · 40 · 44; касание — не меньше \`touch-min\`, даже если кнопка на вид ниже.
- «Нужно действие» — слово \`mantine-color-orange-7\` на \`mantine-color-orange-light\`.
- Разрушительное — слово \`mantine-color-red-7\`, без заливки; залитая красная — только в окне подтверждения.
- На ПК — 34, тоже капсула; клавиша — на \`on-ink-soft\`.` },
  { id: 'Chip', group: 'Действия', title: 'Чипы', code: '`Chips` в `src/ui/components.tsx`, `.chip`, `.chip-row` в `src/styles.css`',
    states: [
      { raw: 'phone-board', sel: '.board-quick', cap: 'Списки доски — один выбран', w: 390, h: 60, on: 'list' },
      { raw: 'phone-money', sel: '.ledger-filters', cap: 'Отбор операций', w: 358, h: 44 },
    ],
    md: `# Chip
Быстрый отбор и быстрый выбор: ряд капсул, едет вбок, край тает.

- Невыбранный — \`app-fill\` и \`mantine-color-text\`; выбранный — графит с белым словом. Цветных чипов нет.
- Число — рядом со словом, \`app-label-2\`; ноль не показывается.
- Выбранный подъезжает в вид сам.` },
  { id: 'Segmented', group: 'Действия', title: 'Переключатель', code: '`ScrollTabs` в `src/ui/ScrollTabs.tsx`, `.scroll-tabs`',
    states: [
      { raw: 'phone-job', sel: '.job-tabs', cap: 'Вкладки заказа', w: 358 },
      { raw: 'phone-money', sel: '.scroll-tabs', cap: 'Разделы денег', w: 358 },
    ],
    md: `# Segmented
Две–пять частей одного экрана на серой дорожке; выбранная — белая таблетка.

- Дорожка — \`app-fill\`, таблетка — \`segment-thumb\` с тенью \`shadow-thumb\`; она переезжает, а не мигает.
- Слова короткие, одно; не влезают — ряд едет вбок.
- Свайп по экрану листает части, где это не мешает строкам.` },
  { id: 'ActionTile', group: 'Действия', title: 'Плитка действия', code: '`ActionTile` в `src/ui/components.tsx`, лист «Действия» — `src/features/job/JobActions.tsx`',
    states: [
      { raw: 'phone-job-actions', sel: '.job-acts-card', nth: 0, cap: 'Ряд листа «Действия»', w: 358, on: 'card', round: '24px' },
      { raw: 'phone-job', sel: '.add-extras', cap: 'Под строками заказа', w: 358 },
    ],
    md: `# ActionTile
Действие со значком: значок 22 на тихом квадрате 36, под ним слово 12.

- По четыре в ряд на белой карточке; без цвета. «Отказ» и «Удалить» — последними, отдельно; красное — только «Удалить».
- Слово одно, не переносится.` },
  { id: 'UndoToast', group: 'Действия', title: '«Отменить» внизу', code: '`undoToast` в `src/ui/undo.tsx`, `.undo-toast`',
    states: [{ raw: 'phone-board-undo', sel: '.undo-toast', cap: 'После действия — пять секунд', w: 358 }],
    md: `# UndoToast
Короткий ответ на действие: что сделано и «Отменить».

- Тёмная капсула над нижней панелью, белое слово; уходит сама. Цвета успеха нет.
- Говорит результат: «№365 в архиве», а не «Успешно».
- Всё, что пишет деньги, решение клиента или убирает из вида, — с «Отменить».` },
  /* ---------- signs ---------- */
  { id: 'StatusPill', group: 'Знаки', title: 'Плашка «чей ход»', code: '`PhasePill`, `PHASE_META` в `src/features/job/phase.tsx`; `.job-mini-step`, `.phase-state`, `.row-phase` в `src/calm.css`', gap: 14,
    states: [
      ['phone-board-mech', '.job-mini-step', 'Осмотр', 'Смотрим'], ['phone-board-me', '.job-mini-step', 'Сказать цену', 'Цена — мой ход'], ['phone-board-client', '.job-mini-step', 'Ждём ответа', 'Ждём клиента'],
      ['phone-board', '.job-mini-step', 'В работе', 'В работе'], ['phone-board-client', '.job-mini-step', 'Ждём оплату', 'Оплата'], ['phone-board-client', '.job-mini-step', 'забрать', 'Выдать'],
      ['phone-board-supplier', '.job-mini-step', 'Деталь', 'Поставщик'], ['phone-board-away', '.job-mini-step', 'Ждём машину', 'Запись'], ['phone-board-find', '.row-phase', 'должен', 'Долг'], ['phone-board-find', '.row-phase', 'оплачен', 'Архив'], ['phone-job', '.phase-state', '', 'На заказе — с касанием'],
    ].map(([raw, sel, text, cap]) => ({ raw, sel, text, cap })),
    md: `# StatusPill
Одна плашка на весь проект: чей сейчас ход и сколько ждём.

| Ход | Фон | Слово |
| --- | --- | --- |
| смотрим | \`status-indigo-bg\` | \`status-indigo-text\` |
| цена, мой ход | \`status-grape-bg\` | \`status-grape-text\` |
| ждём ответа клиента | \`status-orange-bg\` | \`status-orange-text\` |
| в работе | \`status-blue-bg\` | \`status-blue-text\` |
| ждём оплату | \`status-green-bg\` | \`status-green-text\` |
| выдать; ждём цену магазина | \`status-teal-bg\` | \`status-teal-text\` |
| долг, отказ | \`status-red-bg\` | \`status-red-text\` |
| стоит: деталь едет, клиент думает | \`status-yellow-bg\` | \`status-yellow-text\` |
| запись, архив | \`status-gray-bg\` | \`status-gray-text\` |

- Высота 22, \`t-pill\` (12/600), капсула, значок шага 14 слева. Дольше срока — красным (\`time-late\`) только время.
- На заказе у плашки шеврон: касание меняет ход.

**Нельзя:** залитая насыщенная плашка, точка со словом, вторая плашка рядом, статусы закупки.` },
  { id: 'Plate', group: 'Знаки', title: 'Номерной знак', code: '`PlateLine`, `PlateText` в `src/ui/PlateBadge.tsx`; формат — `src/domain/plates.ts`', gap: 14,
    states: [['7720', 'Дубай'], ['45678', 'Шарджа'], ['9876', 'Абу-Даби'], ['55120', 'Аджман']].map(([text, cap]) => ({ raw: 'phone-board', sel: '.plate', text, cap })),
    md: `# Plate
Номер машины — всегда рисунком знака ОАЭ, не текстом.

- Белое поле \`plate-bg\`, цифры и рамка \`plate-ink\` в обеих темах; цифры — \`t-plate\` (Oswald).
- Вид — по эмирату: Дубай, Шарджа, Абу-Даби, Аджман и другие стоят по-разному, как на дороге.
- Номера может не быть — тогда вместо знака конец VIN или ничего.` },
  { id: 'Avatar', group: 'Знаки', title: 'Человек', code: '`Avatar` в `src/ui/components.tsx`; цвета — `src/calm.css` (`.person-avatar`)', gap: 14,
    states: [
      { raw: 'pc-wa-chat', sel: '.wa-row-left', text: 'ИП', cap: 'Клиент' }, { raw: 'phone-board', sel: '.board-quick-customer .person-avatar', cap: 'Компания' }, { raw: 'phone-board-debts', sel: '.person-avatar', text: 'РК', cap: 'Другой цвет' }, { raw: 'phone-board-debts', sel: '.person-avatar', text: 'BP', cap: 'Компания крупнее' }, { raw: 'pc-wa-chat', sel: '.wa-row-left', text: 'АС', cap: 'Есть фото' },
    ],
    md: `# Avatar
Инициалы на ровном тоне своего цвета.

- Цвет выбирается по имени и не меняется: фон \`avatar-*-bg\`, буквы \`avatar-*-text\`.
- Человек — круг, компания — квадрат с углом \`radius-sm\`. Есть фото — фото.
- Выбранный механик — графит \`app-pill\` с белыми буквами.` },
  { id: 'Money', group: 'Знаки', title: 'Сумма', code: '`Money` в `src/ui/components.tsx`, `formatAed` в `src/domain/money.ts`', gap: 28,
    states: [
      { raw: 'phone-board', sel: '.money', nth: 0, cap: 'В строке' }, { raw: 'phone-job', sel: '.money.display', nth: 0, cap: 'Итог заказа' }, { raw: 'phone-money', sel: '.list-row .money', nth: 0, cap: 'Приход' }, { raw: 'phone-money', sel: '.list-row .money', nth: 1, cap: 'Расход' }, { raw: 'pc-money', sel: '.money-glance-value', nth: 0, cap: 'Крупная на ПК' },
    ],
    md: `# Money
Сумма в дирхамах: \`1,240.00\` — запятая между тысячами, точка перед филсами.

- Цифры одной ширины (tabular-nums), сумма не переносится и не режется. Филсы тише и мельче, «AED» — мелко и серым.
- Знак — «+» и «−» (минус, не дефис). Зелёный — пришло или прибыль; красный — долг и минус в прибыли.
- Крупные суммы — \`t-cash\`, \`t-figure\` округлым шрифтом.` },
  /* ---------- fields ---------- */
  { id: 'SearchField', group: 'Ввод', title: 'Поиск', code: '`SearchBar` в `src/ui/components.tsx`, `.search-field`',
    states: [
      { raw: 'phone-board', sel: '.search-bar', cap: 'Пусто', w: 358 },
      { raw: 'phone-board-find', sel: '.search-bar', cap: 'Набрано', w: 358 },
    ],
    md: `# SearchField
Поле поиска раздела: лупа слева, «×» — когда набрано.

- Капсула 44 на \`app-fill\`, шрифт 17 (мельче 16 нельзя: iPhone увеличит экран), подсказка \`mantine-color-placeholder\`.
- Подсказка говорит, что можно ввести: «Номер, имя, телефон».
- Ищет сразу, без кнопки; кириллицу и латиницу номера понимает одинаково.` },
  { id: 'PlateInput', group: 'Ввод', title: 'Номер машины', code: '`src/ui/PlateInput.tsx`, приёмка — `src/features/intake/NewOrder.tsx`',
    states: [
      { raw: 'phone-new-order-car', sel: '.surface', nth: 0, cap: 'Набран', w: 358 },
      { raw: 'phone-new-order', sel: '.surface', nth: 0, cap: 'Пусто', w: 358 },
    ],
    md: `# PlateInput
Номер набирают так, как он выглядит: сверху — живой знак, под ним эмират, код и цифры.

- Знак — \`Plate\` крупно; пустой — бледный образец. Рядом камера: номер читается с фото.
- Эмират — ряд \`Chip\`; тот, что бывает чаще, стоит первым.
- Поля — \`app-fill\`, угол \`radius-md\`, высота 44, цифры 17/600.` },
  { id: 'Fields', group: 'Ввод', title: 'Поля', code: '`src/ui/components.tsx` (`IosRow`, `MoneyInput`), `.ios-group`, Mantine `TextInput` с темой `src/ui/theme.ts`',
    states: [
      { raw: 'phone-new-order-car', sel: '.ios-group', nth: 0, cap: 'Строка: подпись и значение', w: 358 },
      { raw: 'phone-new-order-car', sel: '.complaint-field', cap: 'Большое поле', w: 358, on: 'card', pad: '12px', round: '24px' },
      { raw: 'phone-new-order-car', sel: '.vin-block', cap: 'VIN: прочитан и верен', w: 358, on: 'card', pad: '12px', round: '24px' },
      { raw: 'phone-new-order-name', sel: '.ios-group', nth: 'last', cap: 'Группа строк', w: 358 },
    ],
    md: `# Fields
Поле — строка белой группы: подпись слева, набранное справа. Отдельное поле — серая плашка.

- Шрифт 17, не мельче 16. Высота — от \`touch-min\`. Рамки нет; ошибка — рамка \`mantine-color-orange-6\` и слово под полем.
- Необязательное подписано внутри серым: «необязательно». Звёздочек нет.
- Деньги — цифровая клавиатура, «AED» справа; набирают как удобно, показывается \`1,240.00\`.` },
  { id: 'Toggle', group: 'Ввод', title: 'Выключатель', code: 'Mantine `Switch` с темой `src/ui/theme.ts`',
    states: [{ raw: 'phone-board-view', sel: '.board-tabs-list', cap: 'Строки с выключателем и ручкой', w: 358, on: 'card', round: '24px' }],
    md: `# Toggle
Включено или нет — сразу, без «Сохранить».

- Дорожка 51×31: включено \`mantine-color-green-filled\`, выключено \`app-fill\`; кружок белый.
- Стоит справа в строке; нажимается вся строка.
- Порядок меняют ручкой \`app-label-4\` справа.` },
  { id: 'PriceSheet', group: 'Ввод', title: 'Цена позиции', code: '`src/features/job/PriceSheet.tsx` (`PriceBlock`), `src/domain/priceChoices.ts`',
    states: [{ raw: 'phone-price-typed', sel: '.price-sheet', cap: 'Закупка набрана — цены клиенту предложены', w: 374, on: 'canvas', round: '34px', edit: (h) => h.replace(/max-height: [^;"]*;?/, '') }],
    md: `# PriceSheet
Закупка → плитки наценки с готовой ценой клиенту → «Дальше» к следующей строке без цены.

- Наценка — плитки «+20 · +30 · +40 %» с ценой; «Округлить» — круглые суммы рядом. Стоят на своих местах до того, как их можно нажать.
- Деньги — одна таблица: закупка, цена клиенту, количество над тем, во что сложилось. Неизвестное — «—».
- Прибыль — \`mantine-color-green-7\`, убыток — \`mantine-color-red-7\`.
- Ничего не сдвигается, пока набирают.` },
  { id: 'MoneyTill', group: 'Деньги', title: 'Касса в заголовке', code: '`src/features/money/MoneyTill.tsx` (`.money-till`)',
    states: [
      { raw: 'phone-money', sel: '.nav-bar', cap: 'Сколько в кассе и насколько изменилась с утра', w: 390 },
      { raw: 'phone-money-cash', sel: '.nav-bar', cap: 'На «Кассе» — имя раздела', w: 390 },
    ],
    md: `# MoneyTill
Заголовок «Денег» на телефоне — сама касса; касание ведёт к «Кассе».

- Сумма 22/700, филсы мельче и тише; длинная — меньше, целиком; минус — красная.
- Под ней «с утра +148.50»: сколько касса изменилась с начала дня. Не изменилась — строки нет.
- Одна шапка на всех вкладках; на «Кассе» сумма стоит в карточке, в заголовке — слово «Деньги».` },
  { id: 'DeskTable', group: 'Списки', title: 'Таблица ПК', code: '`src/ui/DataTable.tsx` (`.dt`), `src/desk.css`',
    states: [
      { raw: 'pc-customers', sel: 'table', cap: 'Клиенты', w: 860, on: 'card', round: '16px', edit: (h) => h.replace(/position: sticky; (top: [^;"]+; )?/g, 'position: relative; ') },
    ],
    md: `# DeskTable
Список на компьютере — таблица: столбцы сортируются, строка открывается целиком.

- Заголовок столбца — \`t-pc-caption\`; стрелка только у того, по которому отсортировано.
- Строка 46, заголовок 36 (стоит на месте при прокрутке); первый столбец — главное слово \`t-pc-row-title\`, остальное \`app-label-2\`; числа справа, цифры одной ширины.
- Под мышью — \`app-press\`; группы внутри таблицы — строка \`table-group\`.
- Линии — только между строками, без сетки.` },
  { id: 'DeskWindow', group: 'Каркас', title: 'Окно ПК', code: '`src/ui/Sheet.tsx` (на ПК лист — окно по центру), `src/desk.css`',
    states: [{ raw: 'pc-money-out', sel: '.mg-sheet section', nth: 'last', cap: 'Новая запись', w: 520, round: '18px', edit: (h) => h.replace(/max-height: [^;"]*;?/, '') }],
    md: `# DeskWindow
На компьютере лист — окно по центру: то же содержимое, та же одна главная кнопка внизу.

- Угол \`pc-radius-window\`, ширина 520 (вопрос — 340); поля 36, кнопки 34, главная 40.
- Esc и щелчок мимо закрывают; Ctrl Enter — главная кнопка.
- Если набрано — окно спросит, прежде чем закрыться.` },
  { id: 'Zam', group: 'Зам', title: 'Зам', code: '`src/features/zam/` (`ZamFace.tsx`, `ZamScreen.tsx`), `src/domain/zam.ts`',
    states: [
      { raw: 'phone-zam', sel: '.zam-top', cap: 'Есть дела', w: 358 },
      { raw: 'phone-zam', sel: '.zam-say', cap: 'Одно дело — одна карточка', w: 358 },
      { raw: 'phone-zam-calm', sel: '.zam-top', cap: 'Всё спокойно', w: 358 },
    ],
    md: `# Zam
Помощник приложения: говорит одно главное дело сейчас и даёт одну кнопку.

- Лицо — гайка \`zam-nut\` с тёмным экраном; настроение видно по глазам. Плоское, без свечения.
- Реплика — \`t-zam\`, пояснение — не длиннее трёх строк, дальше — кто и что сделать.
- Дела идут по одному; полоски сверху — сколько их. Списком — на экране «Все дела».
- В углу шапки телефона — то же лицо и число дел.` },
  { id: 'OwnerCards', group: 'Другие приложения', title: 'Владелец: карточки', code: '`src/owner/app/`, стили `src/owner/app/owner.css`',
    states: [
      { raw: 'owner-home', sel: '.cash', cap: 'Касса', w: 358 },
      { raw: 'owner-home', sel: '.month', cap: 'Месяц по дням', w: 358 },
      { raw: 'owner-home', sel: '.two', cap: 'Долги', w: 358 },
      { raw: 'owner-home', sel: '.billed', cap: 'Инвойсы месяца', w: 358 },
    ],
    md: `# OwnerCards
Приложение владельца только показывает деньги: ничего не меняет, английский первым.

- Палитра своя, с «owner-»: фон \`owner-bg\`, белые карточки с углом 22, одна чёрная — касса.
- Цифра говорит сама: крупная сумма, тихая подпись, филсы мельче. Приход \`owner-green\`, уход — основным цветом, просрочка \`owner-red\`.
- Полосы и столбики — сплошные цвета без сетки и подписей осей; выбранный день — полужирный.` },
  /* ---------- whatsapp ---------- */
  { id: 'ChatRow', group: 'WhatsApp', title: 'Строка чата', code: '`src/features/whatsapp/ChatList.tsx` (`.wa-row`)',
    states: [
      { raw: 'phone-wa', sel: '.list-row.swipe-row', nth: 2, cap: 'Непрочитанное, машина в работе', w: 390, on: 'list' },
      { raw: 'phone-wa', sel: '.list-row.swipe-row', nth: 4, cap: 'Наше последнее, прочитано', w: 390, on: 'list' },
      { raw: 'phone-wa', sel: '.list-row.swipe-row', nth: 0, cap: 'Нет в базе', w: 390, on: 'list' },
      { raw: 'phone-wa-swipe-archive', sel: '.list-row.swipe-row', text: 'В архив', cap: 'Под пальцем: в архив', w: 390, on: 'list' },
    ],
    md: `# ChatRow
Чат в списке: кто, последнее сообщение и что с его машиной.

- Кружок 52; имя \`t-row-title\`; сообщение — одна строка \`app-label-2\`.
- Третья строка — машина и её статус с цветной точкой; красным — только сколько ждёт (\`wa-attention\`).
- Справа время; непрочитанное — зелёное время \`wa-accent-ink\` и число на \`wa-accent\`.` },
  { id: 'Composer', group: 'WhatsApp', title: 'Поле сообщения', code: '`src/features/whatsapp/Composer.tsx` (`.wa-composer`)',
    states: [
      { raw: 'phone-wa-chat', sel: '.sticky-bar', cap: 'Пусто', w: 390, on: 'wall' },
      { raw: 'phone-wa-mine', sel: '.sticky-bar', cap: '«Ответ как я» — предложен, но не отправлен', w: 390, on: 'wall' },
      { raw: 'phone-wa-recording', sel: '.sticky-bar', cap: 'Идёт запись', w: 390, on: 'wall', pad: '30px 0 0' },
    ],
    md: `# Composer
Низ переписки: «＋», поле, знак ИИ «Ответ как я», камера, голос.

- Панель \`wa-bar\`, поле \`wa-field\` с углом 19; набрано хоть слово — справа зелёное «отправить».
- Ответ ИИ стоит карточкой над полем: прочитать, изменить, отправить самому. Сам он не уходит.
- Запись: время, отмена влево, замок вверх.` },
  { id: 'Bubble', group: 'WhatsApp', title: 'Сообщение', code: '`src/features/whatsapp/Bubble.tsx`, `src/whatsapp.css` (`.wa-bubble`)',
    states: [
      { raw: 'phone-wa-chat', sel: '.wa-row', nth: 0, cap: 'Собеседник', w: 390, on: 'wall', pad: '8px 12px' },
      { raw: 'phone-wa-chat', sel: '.wa-row', nth: 1, cap: 'Мастерская', w: 390, on: 'wall', pad: '8px 12px' },
      { raw: 'phone-wa-chat', sel: '.wa-row', text: 'QUO-', nth: 0, cap: 'Документ', w: 390, on: 'wall', pad: '8px 12px' },
      { raw: 'phone-wa-chat', sel: '.wa-row', text: '0:37', cap: 'Голосовое', w: 390, on: 'wall', pad: '8px 12px' },
      { raw: 'phone-wa-chat', sel: '.wa-album', cap: 'Фото подряд', w: 300, on: 'wall', pad: '8px 12px' },
    ],
    md: `# Bubble
Сообщение переписки — узнаётся как WhatsApp.

- Собеседник — \`wa-in\` слева, мастерская — \`wa-out\` справа; слова \`wa-ink\`, время \`wa-meta\` / \`wa-meta-out\` 11 px в углу последней строки.
- Угол 18 (ПК — 12), хвостик — у последнего в серии; поля 6 · 10 · 7 · 11; тень \`wa-shadow\` 1 px.
- Документ, ссылка, цитата — карточка \`wa-doc-bg\` внутри пузыря. Фото подряд — блоком 2 · 3 · 4 и «+N».
- Две галочки \`wa-read\` — прочитано. «Отправлено» — только когда сервер это подтвердил.` },
];
const readme = fs.existsSync(__dirname + '/ds.readme.md') ? fs.readFileSync(__dirname + '/ds.readme.md', 'utf8') : '# MyGarage\n';
module.exports = { comps, readme };
