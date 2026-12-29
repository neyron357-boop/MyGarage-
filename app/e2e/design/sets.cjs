/* Five canvases: one holds at most 512 files, and a smaller one opens sooner */
const SETS = {
  a: { title: 'MyGarage · Телефон: доска и заказ', areas: ['board', 'job', 'jobout'], main: 'phone-board' },
  b: { title: 'MyGarage · Телефон: деньги, WhatsApp, разделы', areas: ['money', 'wa', 'more'], main: 'phone-money' },
  c: { title: 'MyGarage · ПК: доска и заказ', areas: ['pc1'], main: 'pc-board' },
  e: { title: 'MyGarage · ПК: деньги, WhatsApp, разделы', areas: ['pc2'], main: 'pc-money' },
  d: { title: 'MyGarage · Владелец, клиент, документы', areas: ['owner', 'client', 'docs'], main: 'owner-home' },
};
module.exports = { SETS };
