/* The canvas draws at most 40 boards of one page at once (the rest stay striped), so an area is several pages.
   Each page starts at the row named here; a new row stays on the page it stands in. */
const LIVE = 40;
const PAGES = {
  board: [['Доска', 'Доска'], ['Приёмка', '«＋» и камера']],
  job: [['Заказ', 'Заказ'], ['Позиции и цены', 'Позиция · запчасть'], ['Группы, машина и визит', 'Группы и варианты'], ['История, завершение', 'История и заметки']],
  jobout: [['Поставщики, смета, закупка', 'Спросить цены у поставщиков'], ['Job card, инвойс, выдача', 'Job card: машина в 3D и её повреждения']],
  money: [['Учёт, расход, приход', 'Учёт'], ['Касса, инвойсы, зарплаты', 'Касса и закрытие дня'], ['Долги и выписки', 'Нам должны'], ['Money Tracker', 'Money Tracker']],
  wa: [['WhatsApp: чаты', 'Чаты'], ['WhatsApp: написать и отправить', 'Написать'], ['Подключение, «Зам», дела', 'Подключение']],
  more: [['Клиенты и машины', 'Ещё'], ['Диагностика, склад, поставщики', 'Диагностика'], ['Настройки', 'Настройки']],
  pc1: [['Доска и новый заказ', 'Доска'], ['Заказ', 'Заказ — чей ход'], ['Позиции и группы', 'Добавить и цена'], ['Клиент, день, закупка', 'Клиент, машина, механик'], ['Смета, инвойс, выдача', 'Смета и инвойс']],
  pc2: [['Учёт, касса, инвойсы', 'Деньги · Учёт'], ['Долги, зарплаты, Money Tracker', 'Долги'], ['WhatsApp: чаты', 'WhatsApp: чаты'], ['WhatsApp: отправка, «Зам»', 'Написать и приложить'], ['Клиенты и диагностика', 'Клиенты'], ['Склад и поставщики', 'Склад'], ['Настройки', 'Настройки']],
  owner: [['Владелец: главная, история', 'Главная'], ['Владелец: инвойсы, месяц', 'Инвойсы']],
};
/** area → [{ id, page, rows }] */
function split(area) {
  const def = PAGES[area.id];
  if (!def) return [area];
  const out = [];
  for (const r of area.rows) {
    const k = def.findIndex(([, first]) => first === r.title);
    if (k >= 0) out.push({ ...area, id: k ? `${area.id}-${k + 1}` : area.id, page: def[k][0], rows: [] });
    if (!out.length) throw new Error(`${area.id}: «${r.title}» stands before the first page`);
    out[out.length - 1].rows.push(r);
  }
  if (out.length !== def.length) console.log('PAGES', area.id, 'made', out.length, 'of', def.length);
  for (const p of out) { const n = p.rows.reduce((s, r) => s + r.boards.length, 0); if (n > LIVE) console.log('OVER', LIVE, p.id, p.page, n); }
  return out;
}
module.exports = { split };
if (require.main === module) for (const id of [...Object.keys(PAGES), 'client', 'docs']) for (const p of split({ id, ...JSON.parse(require('fs').readFileSync(`${__dirname}/areas/${id}.json`, 'utf8')) })) console.log(p.id.padEnd(9), String(p.rows.reduce((s, r) => s + r.boards.length, 0)).padStart(3), p.page);
