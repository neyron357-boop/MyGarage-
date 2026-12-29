/*
 * What is read in the living app, theme by theme: the contrast of a word or a sign with what stands behind it, off the picture itself
 * (glass, tints and pictures under it included). Called by the capture recipes in the place of the capture: SNAP_HOOK (lib.cjs).
 * PLACES: board → [place, selector, the least contrast, the theme it was about]. A sign — 3 : 1, a word — 4.5 : 1 (in the theme
 * nobody complained of — 3 : 1), a tile — another shade than its group.
 */
const fs = require('fs');
const { createRequire } = require('module');
const { PNG } = createRequire(__dirname + '/../../package.json')('pngjs');

const SIGN = 3;
const WORD = 4.5;
const PLACES = {
  'phone-board-pick': [
    ['Я1 «×» выбора', '.nav-bar .mantine-ActionIcon-root[data-variant="filled"] svg', SIGN],
    ['Я2 «Стоит»', '.mantine-Button-root[style*="yellow-filled"] .mantine-Button-label', WORD],
  ],
  'phone-board-mech': [['Я3 просрочено на выбранной вкладке', '.chip[data-active="true"] .chip-count[data-late]', WORD]],
  'phone-board-menu': [['Я4 «В очередь»', '.mantine-Menu-dropdown .tabler-icon-list-numbers, .mantine-Modal-content .tabler-icon-list-numbers', SIGN]],
  'phone-camera': [['Я5 «Ищу номер»', '.plate-scan-pill svg', SIGN]],
  'phone-receipt-done': [['Я6 галочка «На полку»', '.shelf-radio[data-on]', SIGN]],
  'phone-line': [['Я7 вид детали', '.detail-grid .chip[data-active="true"]', WORD]],
  'pc-line': [['Я7 вид детали, ПК', '.detail-grid .chip[data-active="true"]', WORD]],
  'phone-service': [
    ['Я8 просрочено', '.service-chip[data-state="due"]', WORD, 'dark'],
    ['Я8 скоро', '.service-chip[data-state="soon"]', WORD, 'dark'],
  ],
  'phone-money-in-debt': [
    ['Я9 зачтённая сумма', '.choice-card[data-active="true"] .money[data-tint]', WORD],
    ['Я9 «AED» при ней', '.choice-card[data-active="true"] .money[data-tint] .cur', WORD],
    ['Я9 значок месяца', '.choice-card[data-active="true"] .tabler-icon-calendar-dollar', SIGN],
  ],
  'phone-shelf-new': [['Я10 «Открытая» 1 л — плитка', '.sheet-grouped .ios-group .chip:not([data-active="true"])', 'ground']],
  'pc-board': [['Я11 булавка', '.dtool[data-tool="pin"][data-on] svg', SIGN]],
  'client-ask-answer': [['Я12 пузырь помощника', '.cp-msg[data-who="a"]', 'ground']],
  'phone-new-order-time': [['Я60 выбранный день', '[class*="-day"][data-selected]', WORD]],
  'phone-notes-write': [['Я61 «отправить»', '.notes-send svg', SIGN]],
  'phone-job-vin': [['Я62 «Отмена»', '.vin-type-row .mantine-Button-root[data-variant="white"] .mantine-Button-label', WORD]],
  'phone-new-order-reading': [['Я63 «читаю номер»', '.car-shot[data-state="reading"] .mantine-Loader-root', SIGN]],
  'phone-wa-swipe-unread': [
    ['Я64 значок «Непрочитано»', '.swipe-action[style*="cobalt"] .swipe-btn svg', SIGN],
    ['Я64 «Непрочитано»', '.swipe-action[style*="cobalt"] .swipe-btn span', WORD],
  ],
  'phone-add-line-added': [['Я66 добавленное', '.qa-added-name .qa-added-text', WORD, 'dark']],
  'phone-notes-media': [
    ['Я67 волна записи', '.note-bubble .note-voice:not(.wa-voice) .voice-bars', SIGN],
    ['Я67 микрофон', '.note-bubble .note-voice:not(.wa-voice) .voice-mic svg', SIGN],
  ],
};

const lin = Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.03928 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const light = (k) => 0.2126 * lin[k >> 16] + 0.7152 * lin[(k >> 8) & 255] + 0.0722 * lin[k & 255];
const ratio = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
const hex = (k) => '#' + k.toString(16).padStart(6, '0');
/** The ground of a clip (its commonest colour) and what stands out on it the most (by at least 1 % of the points: not one stray). */
function read(png) {
  const n = new Map();
  for (let i = 0; i < png.data.length; i += 4) { const k = (png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2]; n.set(k, (n.get(k) || 0) + 1); }
  const bg = [...n].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  let sum = 0;
  let fg = bg;
  for (const [k, c] of [...n].sort((a, b) => ratio(b[0], bg) - ratio(a[0], bg))) { sum += c; fg = k; if (sum >= (png.width * png.height) / 100) break; }
  return { c: ratio(fg, bg), bg, fg };
}

module.exports = async (page, name, { raw }) => {
  const still = await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation-play-state:paused!important;caret-color:transparent!important}' });
  const flip = (t) => page.evaluate((t) => (window.__mgFlip || ((t) => document.documentElement.setAttribute('data-mantine-color-scheme', t)))(t), t);
  for (const theme of ['light', 'dark']) {
    await flip(theme);
    await page.waitForTimeout(150);
    for (const [what, sel, least, about] of PLACES[name] || []) {
      const at = await page.evaluate((sel) => {
        const seen = (r) => r.width > 3 && r.height > 3 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        const e = [...document.querySelectorAll(sel)].find((x) => { const r = x.getBoundingClientRect(); if (!seen(r)) return false; const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !t || x.contains(t) || t.contains(x); });
        if (!e) return null;
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }, sel);
      if (!at) { console.log(`FAIL ${what} · ${theme}: нет на экране (${sel})`); continue; }
      let c;
      let how;
      if (least === 'ground') {
        // a tile on its group: its own ground against what lies right outside its middle left edge
        const png = PNG.sync.read(await page.screenshot({ clip: { x: Math.floor(at.x) - 5, y: at.y + at.height / 2 - 1, width: 12, height: 2 } }));
        const px = (x) => { const i = (png.width + x) * 4; return (png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2]; };
        const [out, into] = [px(1), px(png.width - 2)];
        c = ratio(out, into);
        how = `${hex(into)} на ${hex(out)}`;
      } else {
        const r = read(PNG.sync.read(await page.screenshot({ clip: at })));
        c = r.c;
        how = `${hex(r.fg)} на ${hex(r.bg)}`;
      }
      // a tile is told by its shade alone, as everywhere in the app: it only must not be the very colour of its group
      const need = least === 'ground' ? 1.08 : about && about !== theme ? SIGN : least;
      console.log(`${c >= need ? 'ok' : 'FAIL'} ${what} · ${theme}: ${c.toFixed(2)} (${how})`);
    }
  }
  await flip('light');
  await still.evaluate((n) => n.remove());
  fs.mkdirSync(raw, { recursive: true });
  const o = { name, html: '', links: [], assets: [], warns: [] };
  fs.writeFileSync(`${raw}/${name}.json`, JSON.stringify(o));
  return o;
};
module.exports.PLACES = PLACES;
