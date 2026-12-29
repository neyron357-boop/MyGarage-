/* tokens.def + vars.json → tokens.json, tokens.css, tokens-map.json (what the build replaces). Prints the pairs that stay without a name. */
const fs = require('fs');
const def = require('./tokens.def.cjs');
const vars = JSON.parse(fs.readFileSync('vars.json', 'utf8'));
const THEMES = [['light', 'Телефон · светлая'], ['dark', 'Телефон · тёмная'], ['pc-light', 'ПК · светлая'], ['pc-dark', 'ПК · тёмная']];
const val = (name, th) => {
  const w = vars[th.startsWith('pc') ? 'desk' : 'phone'];
  const k = '--' + name, t = th.endsWith('dark') ? 'dark' : 'light';
  return (name.startsWith('wa-') ? w.wa_wa[k] ?? w.root[k] : name.startsWith('app-label') || name === 'app-canvas' ? w.root[k] : w.root[k])?.[t];
};
const tokens = [];
const map = { color: {}, shadow: {}, family: {}, radius: { phone: {}, desk: {} } };
const seen = new Set();
for (const d of def.color) {
  if (seen.has(d.name)) throw new Error('twice: ' + d.name);
  seen.add(d.name);
  const value = {};
  for (const [th] of THEMES) value[th] = d.own ? (th.endsWith('dark') ? d.dark : d.light) : val(d.name, th);
  if (Object.values(value).some((x) => !x || /^S:/.test(x))) { console.log('no value', d.name, JSON.stringify(value)); continue; }
  tokens.push({ name: d.name, value, usage: d.usage });
  if (d.ctx === '-') continue;
  if (d.scope) { map.color[d.ctx ? `${d.scope}|${value.light}|${value.dark}|${d.ctx}` : `${d.scope}|${value.light}|${value.dark}`] ??= d.name; continue; }
  for (const [where, a, b] of [['phone', value.light, value.dark], ['desk', value['pc-light'], value['pc-dark']]]) {
    const k = d.ctx ? `${where}|${a}|${b}|${d.ctx}` : `${where}|${a}|${b}`;
    map.color[k] ??= d.name;
  }
}
const FAM = JSON.parse(fs.readFileSync('families.json', 'utf8'));
map.family = FAM.map;
const R = { phone: { '5px': 'radius-xs', '8px': 'radius-icon', '10px': 'radius-sm', '12px': 'radius-md', '18px': 'radius-tile', '22px': 'owner-radius-card', '24px': 'radius-lg', '34px': 'radius-xl', '999px': 'radius-pill' }, desk: { '6px': 'pc-radius-xs', '8px': 'pc-radius-sm', '9px': 'pc-radius-nav', '10px': 'pc-radius-md', '12px': 'pc-radius-tile', '16px': 'pc-radius-lg', '18px': 'pc-radius-window', '20px': 'pc-radius-xl', '999px': 'radius-pill' } };
map.radius = R;
const T = (name, fontSize, lineHeight, fontWeight, usage, more = {}) => ({ name, fontSize, lineHeight, fontWeight, ...more, usage });
const json = {
  color: { themes: THEMES.map(([id, name]) => ({ id, name })), tokens },
  type: {
    fonts: [{ family: 'Oswald', file: 'fonts/oswald-latin-600-normal.woff2', weight: 600 }],
    families: { ui: FAM.ui, display: FAM.display, rounded: FAM.rounded, plate: FAM.plate, mono: FAM.mono },
    groups: [
      { name: 'Телефон', family: 'ui', styles: [
        T('t-screen-title', '20px', '1.25', 700, 'Название экрана в шапке, слева'), T('t-order-title', '17px', '1.3', 700, 'Машина в шапке заказа, название листа'),
        T('t-total', '17px', '1.45', 600, 'Итог: «Итого», остаток'), T('t-body', '17px', '1.45', 400, 'Поле ввода, строка меню'), T('t-row-title', '16px', '1.3', 600, 'Название в строке: машина, позиция, человек'),
        T('t-button', '16px', '1', 600, 'Слово на кнопке 44; на главной 52 — 17'), T('t-row-sum', '15px', '1.4', 600, 'Сумма в строке, цифры одной ширины'), T('t-secondary', '15px', '1.4', 400, 'Обычный второстепенный текст'),
        T('t-row-second', '13px', '1.35', 400, 'Вторая строка: номер · клиент, подпись'), T('t-section', '13px', '1.35', 600, 'Заголовок группы над карточкой'), T('t-pill', '12px', '1', 600, 'Плашка статуса, чип'), T('t-caption', '12px', '1.35', 400, 'Самая мелкая подпись'), T('t-tab', '11px', '1.2', 600, 'Слово под значком нижней панели, время в пузыре') ] },
      { name: 'Крупные цифры', family: 'rounded', styles: [T('t-cash', '36px', '1.05', 700, 'Сумма кассы'), T('t-figure', '22px', '1.25', 700, 'Вторая по величине цифра'), T('t-zam', '28px', '1.14', 700, 'Что случилось — реплика Зама')] },
      { name: 'ПК', family: 'ui', styles: [
        T('t-pc-title', '19px', '1.3', 700, 'Название страницы'), T('t-pc-window', '16px', '1.3', 700, 'Название окна'), T('t-pc-row-title', '14px', '1.4', 600, 'Название в строке таблицы и карточки'), T('t-pc-body', '14px', '1.45', 400, 'Обычный текст, поле, кнопка 34'),
        T('t-pc-secondary', '13px', '1.4', 400, 'Вторая строка, подпись'), T('t-pc-caption', '12px', '1.35', 400, 'Заголовок столбца, плашка, подсказка') ] },
      { name: 'Номерной знак', family: 'plate', styles: [T('t-plate', '16px', '1', 600, 'Только номер машины ОАЭ (PlateLine)')] },
    ],
  },
  spacing: { tokens: [
    { name: 'space-1', value: '4px', usage: 'Шаг сетки: между значком и словом' }, { name: 'space-2', value: '8px', usage: 'Между чипами и плитками' }, { name: 'space-row', value: '10px', usage: 'Сверху и снизу строки списка' }, { name: 'space-3', value: '12px', usage: 'Между фото и текстом, между карточками' },
    { name: 'space-page', value: '16px', usage: 'Края экрана телефона, поля карточки. Код: --page-pad' }, { name: 'space-5', value: '20px', usage: 'Между группами' }, { name: 'space-6', value: '28px', usage: 'Перед новым разделом' },
    { name: 'touch-min', value: '44px', usage: 'Наименьшая высота того, что нажимают пальцем' }, { name: 'button-main', value: '52px', usage: 'Главная кнопка телефона' }, { name: 'bar-top', value: '52px', usage: 'Шапка экрана телефона. Код: --app-nav-h' }, { name: 'bar-bottom', value: '62px', usage: 'Капсула нижней панели. Код: --app-bottom-h' },
    { name: 'pc-button', value: '34px', usage: 'Кнопка и поле ПК' }, { name: 'pc-button-main', value: '40px', usage: 'Главная кнопка ПК' }, { name: 'pc-space-1', value: '6px', usage: 'ПК: между мелким' }, { name: 'pc-space-2', value: '10px', usage: 'ПК: между строками формы' }, { name: 'pc-space-3', value: '14px', usage: 'ПК: поля карточки' }, { name: 'pc-space-4', value: '18px', usage: 'ПК: края страницы' }, { name: 'pc-space-5', value: '24px', usage: 'ПК: между разделами' } ] },
  radius: { tokens: [
    { name: 'radius-xs', value: '5px', usage: 'Телефон и ПК: номерной знак в строке' }, { name: 'radius-icon', value: '8px', usage: 'Телефон: плитка значка 30' }, { name: 'radius-sm', value: '10px', usage: 'Телефон: фото машины 88×60 в строке' }, { name: 'radius-md', value: '12px', usage: 'Телефон: поле 44, фото заказа' }, { name: 'radius-tile', value: '18px', usage: 'Телефон: плитка действия, пузырь сообщения' }, { name: 'radius-lg', value: '24px', usage: 'Телефон: группа строк, карточка. Код: --radius-group' }, { name: 'radius-xl', value: '34px', usage: 'Телефон: лист снизу' }, { name: 'radius-pill', value: '999px', usage: 'Кнопка, чип, плашка — телефон и ПК' },
    { name: 'pc-radius-xs', value: '6px', usage: 'ПК: клавиша в подсказке' }, { name: 'pc-radius-sm', value: '8px', usage: 'ПК: плитка значка, мелкий инструмент' }, { name: 'pc-radius-nav', value: '9px', usage: 'ПК: пункт бокового меню' }, { name: 'pc-radius-md', value: '10px', usage: 'ПК: поле, фото, поиск' }, { name: 'pc-radius-tile', value: '12px', usage: 'ПК: карточка доски, плитка действия' }, { name: 'pc-radius-lg', value: '16px', usage: 'ПК: группа строк, карточка' }, { name: 'pc-radius-window', value: '18px', usage: 'ПК: окно' }, { name: 'pc-radius-xl', value: '20px', usage: 'ПК: боковое меню' },
    { name: 'owner-radius-card', value: '22px', usage: 'Приложение владельца: карточка' }] },
  shadow: { tokens: def.shadow.map((s) => ({ name: s.name, value: s.value ?? { light: s.light, dark: s.dark, 'pc-light': s.light, 'pc-dark': s.dark }, usage: s.usage })) },
};
for (const s of def.shadow) if (!s.value) map.shadow[`${s.light}|${s.dark}`] = s.name;
fs.writeFileSync('tokens.json', JSON.stringify(json, null, 1));
fs.writeFileSync('tokens-map.json', JSON.stringify(map));
let css = '/* MyGarage — generated from tokens.json */\n@font-face{font-family:"Oswald";src:url("fonts/oswald-latin-600-normal.woff2") format("woff2");font-weight:600;font-style:normal;font-display:swap}\n';
const flat = [...json.spacing.tokens, ...json.radius.tokens].map((t) => `  --${t.name}: ${t.value};`).join('\n');
const fams = Object.entries(json.type.families).map(([k, v]) => `  --font-${k}: ${v};`).join('\n');
THEMES.forEach(([th], i) => {
  css += `${i ? '' : ':root,\n'}[data-theme="${th}"] {\n${tokens.map((t) => `  --${t.name}: ${t.value[th]};`).join('\n')}\n${json.shadow.tokens.map((t) => `  --${t.name}: ${typeof t.value === 'string' ? t.value : t.value[th]};`).join('\n')}\n${i ? '' : flat + '\n' + fams + '\n'}}\n`;
});
for (const g of json.type.groups) for (const s of g.styles) css += `.${s.name} { font-family: var(--font-${g.family}); font-size: ${s.fontSize}; line-height: ${s.lineHeight}; font-weight: ${s.fontWeight}; }\n`;
fs.writeFileSync('tokens.css', css);
console.log('colours', tokens.length, 'css', (css.length / 1024) | 0, 'K');
