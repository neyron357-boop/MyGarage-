/* v1.124.3: the colours of the 19 places, as the boards taken anew have them (recolor.cjs learn). sel — on the old board (its own colours are
   the mark of what was at fault); to — the start tag as it was → as it is; only — the boards where it is seen. */
const c = (l, d, role = 'text') => `@@C{${l}|${d}|${role}}@@`;
const swap = (...pairs) => (tag) => pairs.reduce((s, [a, b]) => s.split(a).join(b), tag);
const has = (l, d, role = 'text') => `[style*="${c(l, d, role)}"]`;
/** A second picture for the dark theme: the class of the rule (`x2`) takes it, the board carries its bytes. */
const BLACK_TICK = { key: 'a9d07f0f13824', ext: 'svg', b64: 'undefined' };

module.exports = [
  { id: 'Я1', only: ['phone-board-pick'], sel: `button[aria-label="Отмена"]${has('#fffffff0', '#2c2c30f2', 'bg')}`, to: (t) => t.replace(/background-color: @@C\{[^}]*\}@@; box-shadow: @@S\{[^}]*\}@@/, `background-color: ${c('#1c1c1e', '#f2f2f7', 'bg')}`) },
  { id: 'Я2', sel: `:is(button, a)${has('#ffcc00', '#ffd60a', 'bg')}`, to: swap([`; color: ${c('#ffffff', '#ffffff')}`, `; color: ${c('#000000', '#000000')}`]) },
  { id: 'Я3', sel: `.chip${has('#1c1c1e', '#e5e5ea', 'bg')} .chip-count${has('#c4271c', '#ff645b')}`, to: swap(['opacity: 0.8; ', ''], [c('#c4271c', '#ff645b'), c('#ff645b', '#bd1d14')]) },
  { id: 'Я4', sel: '.tabler-icon-list-numbers', to: swap([c('#2c2c2e', '#2c2c2e'), c('#1c1c1e', '#e5e5ea')]) },
  { id: 'Я5', sel: '.plate-scan-pill', to: swap([c('#fffffff0', '#2c2c30f2', 'bg'), c('#2c2c30f2', '#2c2c30f2', 'bg')]) },
  { id: 'Я6', sel: `.shelf-radio${has('#1c1c1e', '#f2f2f7', 'bg')}`, dark: BLACK_TICK },
  { id: 'Я7', sel: `.chip${has('#dfdfe0', '#58585a', 'bg')}`, to: swap([c('#2c2c2e', '#000000'), c('#2c2c2e', '#ffffff')]) },
  { id: 'Я8', sel: '.service-chip', to: swap([c('#bd1d14', '#bd1d14'), c('#bd1d14', '#ff645b')], [c('#bd6d00', '#bd6d00'), c('#bd6d00', '#ff9f24')]) },
  { id: 'Я9', sel: `.choice-card${has('#1c1c1e', '#f2f2f7', 'bg')} span`, to: swap([c('#6d6d72', '#98989f'), c('#98989f', '#6d6d72')], [c('#1e7b3a', '#4fce77'), c('#4fce77', '#166c2c')]) },
  { id: 'Я9', sel: `.choice-card${has('#1c1c1e', '#f2f2f7', 'bg')} .tabler-icon-calendar-dollar`, to: swap([c('#34c759', '#34c759'), c('#34c759', '#1f8a39')]) },
  { id: 'Я10', sel: `.sheet-grouped .ios-group .chip${has('#7676801f', '#2c2c2e', 'bg')}`, to: swap([c('#7676801f', '#2c2c2e', 'bg'), c('#7676801f', '#7676803d', 'bg')]) },
  { id: 'Я11', sel: `.dtool${has('#1c1c1e', '#e5e5ea', 'bg')}`, to: swap([c('#ffffff', '#ffffff'), c('#ffffff', '#000000')]) },
  { id: 'Я12', sel: '.cp-msg', to: swap([c('#f2f2f7', '#1c1c1e', 'bg'), c('#f2f2f7', '#2c2c2e', 'bg')]) },
  { id: 'Я60', sel: `button[aria-label]${has('#1c1c1e', '#f2f2f7', 'bg')}:not([class])`, to: swap([`color: ${c('#ffffff', '#ffffff')}`, `color: ${c('#ffffff', '#000000')}`]) },
  { id: 'Я61', sel: '.notes-send', to: swap([c('#ffffff', '#ffffff'), c('#ffffff', '#000000')]) },
  { id: 'Я62', only: ['phone-job-vin', 'pc-job-vin'], sel: `button${has('#2c2c2e', '#3a3a3c')}`, to: swap([c('#2c2c2e', '#3a3a3c'), c('#1c1c1e', '#f2f2f7')]) },
  { id: 'Я63', only: ['phone-new-order-reading'], sel: `.car-shot-badge ${has('#ffffff', '#ffffff', 'line')}`, to: swap([c('#ffffff', '#ffffff', 'line'), c('#ffffff', '#000000', 'line')]) },
  { id: 'Я64', only: ['phone-wa-swipe-unread'], sel: `.swipe-action${has('#1c1c1e', '#e5e5ea', 'bg')} .swipe-btn`, to: swap([c('#ffffff', '#ffffff'), c('#ffffff', '#000000')]) },
  { id: 'Я67', only: ['phone-notes-media'], sel: '.note-voice i, .note-voice .voice-dot, .note-voice .voice-mic', to: swap([c('#ffffff6b', '#ffffff6b', 'bg'), c('#3c3c4399', '#ffffff6b', 'bg')], [c('#ffffff33', '#ffffff33', 'bg'), c('#7676801f', '#ffffff33', 'bg')], [c('#ffffff', '#ffffff', 'bg'), c('#1c1c1e', '#ffffff', 'bg')], [c('#ffffff', '#ffffff'), c('#1c1c1e', '#ffffff')]) },
  { id: 'Я66', sel: '.qa-added-name', to: swap([c('#1f8a39', '#1f8a39'), c('#1f8a39', '#3ccb6a')]) },
];
