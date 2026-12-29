/*
 * The tokens of the design: names are the code's own variables (without «--»), so that a var(--app-card) of an artboard is the
 * var(--app-card) of the app. New names — only where the code writes a value or a color-mix by hand.
 *   V(name, usage, {ctx, no})      — the values are read from the running app (vars.json)
 *   N(name, light, dark, usage)    — a value the code has no variable for
 */
const V = (name, usage, o = {}) => ({ name, usage, ...o });
const N = (name, light, dark, usage, o = {}) => ({ name, light, dark, usage, own: true, ...o });
const color = [
  // surfaces
  V('app-canvas', 'Фон экранов-форм, карточек и листов (в DESIGN.md — canvas-2). На ПК в тёмной теме чуть светлее чёрного. Код: --app-canvas'),
  N('app-canvas-list', '#ffffff', '#000000', 'Фон экранов со сплошным списком: доска, чаты, клиенты (в DESIGN.md — canvas). В коде это тот же --app-canvas, переопределённый на экране списка', { ctx: 'bg' }),
  V('app-card', 'Белая группа строк, карточка, окно, лист. Код: --app-card'),
  V('mantine-color-default', 'Белая кнопка и поле на сером фоне. Код: --mantine-color-default'),
  V('app-soft', 'Тихая подложка внутри белой карточки: плитка, вложенная строка. Код: --app-soft'),
  V('app-fill', 'Поле поиска, невыбранный чип, круглая кнопка шапки. Код: --app-fill'),
  V('app-press', 'Строка под пальцем и под мышью. Код: --app-press'),
  V('app-hairline', 'Разделитель 0,5 px между строками, с отступом от начала текста. Код: --app-hairline'),
  // words
  V('mantine-color-text', 'Основной текст: названия, суммы, заголовки. Код: --mantine-color-text', { ctx: 'text' }),
  V('app-label-2', 'Вторая строка, подпись, филсы. На ПК плотнее — читают с полуметра. Код: --app-label-2'),
  V('app-label-3', 'Шеврон, неактивное, подсказка в пустом поле. Не для слов, которые надо прочитать. Код: --app-label-3'),
  V('mantine-color-dimmed', 'Подписи Mantine c="dimmed": счётчики, пояснения под полем. Код: --mantine-color-dimmed'),
  V('mantine-color-placeholder', 'Подсказка внутри поля. Код: --mantine-color-placeholder'),
  // ink
  V('app-pill', 'Залитая графитом главная кнопка, выбранный чип, «＋»; в тёмной теме — светлая. Код: --app-pill (кнопка Mantine — cobalt-filled)', { ctx: 'bg' }),
  V('app-pill-text', 'Слово и значок на графите: белое, в тёмной теме — чёрное. Код: --app-pill-text'),
  V('mantine-color-cobalt-6', 'Графит в словах и значках: ссылка-действие, галочка, выделение. Код: --mantine-color-cobalt-6'),
  V('mantine-color-cobalt-5', 'Графит нажатый и под мышью. Код: --mantine-color-cobalt-5'),
  V('mantine-color-cobalt-light', 'Тихая графитовая подложка выбранного. Код: --mantine-color-cobalt-light'),
  V('mantine-color-white', 'Белое на фотографии и на цветной заливке — в обеих темах. Код: --mantine-color-white'),
  V('mantine-color-black', 'Графит, одинаковый в обеих темах: на белом номере, на жёлтом. Код: --mantine-color-black'),
  // money and trouble
  V('mantine-color-red-7', 'Красное слово: просрочка, «мы должны», ошибка. Код: --mantine-color-red-7'),
  V('mantine-color-red-6', 'Красная точка, число непрочитанного, значок. Не для слов на белом. Код: --mantine-color-red-6'),
  V('mantine-color-red-filled', 'Залитая красная кнопка — только «Удалить». Код: --mantine-color-red-filled'),
  V('mantine-color-red-light', 'Бледная красная подложка предупреждения. Код: --mantine-color-red-light'),
  V('mantine-color-orange-7', 'Оранжевое слово: ждём, не хватает, под вопросом. Код: --mantine-color-orange-7'),
  V('mantine-color-orange-6', 'Оранжевая точка и значок. Не для слов на белом. Код: --mantine-color-orange-6'),
  V('mantine-color-orange-filled', 'Залитая оранжевая кнопка. Код: --mantine-color-orange-filled'),
  V('mantine-color-orange-light', 'Бледная оранжевая подложка: «проверьте». Код: --mantine-color-orange-light'),
  V('mantine-color-orange-light-color', 'Слово на оранжевой подложке. Код: --mantine-color-orange-light-color'),
  V('mantine-color-green-7', 'Зелёное слово: оплачено, прибыль, пришло. Код: --mantine-color-green-7'),
  V('mantine-color-green-6', 'Зелёная точка, галочка, переключатель. Не для слов на белом. Код: --mantine-color-green-6'),
  V('mantine-color-green-filled', 'Залитая зелёная кнопка шага: «Готово», «Согласен», «Оплата». Код: --mantine-color-green-filled'),
  V('mantine-color-green-light', 'Бледная зелёная подложка. Код: --mantine-color-green-light'),
  V('mantine-color-green-light-color', 'Слово на зелёной подложке. Код: --mantine-color-green-light-color'),
  V('mantine-color-teal-filled', 'Мятная кнопка «Выдать». Код: --mantine-color-teal-filled'),
  V('mantine-color-teal-light-color', 'Слово на мятной подложке. Код: --mantine-color-teal-light-color'),
  V('mantine-color-blue-6', 'Цвет значка: запчасть, документ. Код: --mantine-color-blue-6'),
  V('mantine-color-grape-6', 'Цвет значка: работа на стороне. Код: --mantine-color-grape-6'),
  V('mantine-color-indigo-6', 'Цвет шага «Смотрим». Код: --mantine-color-indigo-6'),
  V('mantine-color-teal-6', 'Цвет шага «Выдать». Код: --mantine-color-teal-6'),
  V('mantine-color-yellow-6', 'Звезда, закреплённое. Код: --mantine-color-yellow-6'),
  V('mantine-color-pink-6', 'Цвет значка. Код: --mantine-color-pink-6'),
  V('mantine-color-cyan-6', 'Цвет значка: кондиционер, запись. Код: --mantine-color-cyan-6'),
  V('mantine-color-gray-6', 'Серый значок, шаг без срочности. Код: --mantine-color-gray-6'),
  // glass over moving content
  V('glass-bg', 'Нижняя панель вкладок поверх списка (с размытием 18 px). Код: --glass-bg'),
  V('glass-bg-strong', 'Меню и плотное стекло. Код: --glass-bg-strong'),
  V('glass-solid', 'Стекло без размытия — мелкие кнопки над списком. Код: --glass-solid'),
  // status pills (measured on the screens: color-mix of a step's colour in calm.css)
  // …filled in from the captures: see STATUS below
  // whatsapp
  V('wa-ink', 'Слова переписки. Код: --wa-ink'),
  V('wa-meta', 'Время и подписи в чате. Код: --wa-meta'),
  V('wa-meta-out', 'Время на зелёном пузыре. Код: --wa-meta-out'),
  V('wa-in', 'Пузырь собеседника. Код: --wa-in'),
  V('wa-out', 'Пузырь мастерской. Код: --wa-out'),
  V('wa-bar', 'Шапка и низ чата. Код: --wa-bar'),
  V('wa-bar-line', 'Линия под шапкой чата. Код: --wa-bar-line'),
  V('wa-wall-bg', 'Фон обоев переписки. Код: --wa-wall-bg'),
  V('wa-field', 'Поле сообщения. Код: --wa-field'),
  V('wa-field-line', 'Кромка поля сообщения. Код: --wa-field-line'),
  V('wa-accent', 'Зелёный WhatsApp: непрочитанное, «отправить». Код: --wa-accent'),
  V('wa-accent-ink', 'Зелёное слово WhatsApp: время непрочитанного. Код: --wa-accent-ink'),
  V('wa-badge-ink', 'Число на зелёном кружке. Код: --wa-badge-ink'),
  V('wa-voice', 'Полоски прослушанного голосового. Код: --wa-voice'),
  V('wa-read', 'Две синие галочки «прочитано». Код: --wa-read'),
  V('wa-link', 'Ссылка в сообщении. Код: --wa-link'),
  V('wa-icon', 'Значки поля и шапки чата. Код: --wa-icon'),
  V('wa-day-ink', 'Слово на пилюле дня. Код: --wa-day-ink'),
  V('wa-doc-bg', 'Подложка документа в пузыре. Код: --wa-doc-bg'),
  V('wa-quote-bg-in', 'Подложка цитаты. Код: --wa-quote-bg-in'),
  V('wa-quote-me', 'Полоса и имя цитаты «Вы». Код: --wa-quote-me'),
];
/** Pills, tints and paints that the code mixes on the spot; the values are those seen on the screens. */
const STATUS = require('./tokens.extra.cjs').color;
const { shadow } = require('./tokens.extra.cjs');
module.exports = { color: [...color, ...STATUS], shadow };
