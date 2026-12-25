/* The WhatsApp boards taken again (and the new ones). node fix-phone-2-wa.cjs <part>…  (ONLY=name) */
const fs = require('fs');
const scene = fs.existsSync(__dirname + '/cap-wa-zam-scene.cjs') ? require('./cap-wa-zam-scene.cjs') : null;
/** How tall the frame must be for the whole sheet. */
const tall = async (p, page) => { await page.setViewportSize({ width: 390, height: 2000 }); await p.wait(900); const h = await page.evaluate(() => Math.ceil([...document.querySelectorAll('.mantine-Modal-content')].pop().getBoundingClientRect().height)); await page.setViewportSize({ width: 390, height: 844 }); await p.wait(500); console.log('sheet', h); return h + 44; };
module.exports = ({ X, APP }) => {
  const T = ['ChatThread.tsx', 'MessageParts.tsx', 'WhatsAppPage.tsx'];
  const HEAD = [['.nav-back', 'phone-wa'], ['[data-wa-plus]', 'phone-wa-plus'], ['[data-wa-mic]', 'phone-wa-recording'], ['[data-wa-mine-btn]', 'phone-wa-mine']];
  const CHAT = [...HEAD, ['[data-wa-head]', 'phone-wa-info'], ['[data-wa-head-job]', 'phone-job'], ['.wa-pic-open', 'phone-wa-photo'], ['.wa-doc-body', 'phone-pdf']];
  return {
    async undo({ p, page, s, swipe }) {
      const row = (name) => p.sel(`.list-row:has-text("${name}")`).first();
      await s('phone-wa-undo', 'Убрано в архив', 'Действия с чатом', { toasts: true }, async () => {
        await page.addStyleTag({ content: '.mantine-Notifications-root{display:block!important}' });
        await p.go('#/', 400); await p.go('#/whatsapp', 1100); await p.scrollBy('top'); await p.wait(500);
        await swipe(row('Fatima Hassan'), 372, 250);
        await p.sel('.swipe-action[aria-hidden="false"] .swipe-btn').first().click();
        await row('Fatima Hassan').waitFor({ state: 'detached', timeout: 5000 });
        await p.wait(900);
      });
    },
    async forward({ p, page, ev, s, chat, rows, hold, C }) {
      await s('phone-wa-forward-to', 'Переслать: проверить', 'Сообщение', { code: ['ChatPicker.tsx'], links: [...X('phone-wa-select'), ['[data-chat-confirm]', 'phone-wa-group']] }, async () => {
        await ev(async (id) => { const m = await import('/src/services/whatsapp.ts'); await m.sendWaText(id, 'You can come after 6 pm, the car is washed and ready'); }, C);
        await chat(C);
        const n = await rows().count();
        await hold(rows().nth(n - 3), 750, 0.12); await page.locator('[data-wa-focus]').waitFor(); await p.wait(450);
        await page.locator('[data-wa-menu-item="select"]').click(); await p.wait(700);
        await p.sel('.wa-row .wa-check').nth(n - 2).click(); await p.wait(400);
        await p.sel('[data-wa-select-forward]').click(); await page.locator('[data-chat-picker]').waitFor(); await p.wait(900);
        await page.locator('[data-chat-picker] input, .mantine-Modal-content input').first().fill('Omar'); await p.wait(700);
        await page.locator('[data-chat-pick]').filter({ hasText: 'Omar' }).first().click(); await p.wait(700);
      });
    },
    async plus({ p, page, s, chat, S }) {
      const o = { code: ['ChatQuick.tsx'], links: [...X('phone-wa-supplier')] };
      await s('phone-wa-plus-supplier', '«＋» у поставщика', 'Приложить', o, async () => { await chat(S); await p.sel('[data-wa-plus]').last().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(1400); o.h = await tall(p, page); });
    },
    async place({ p, page, ev, s, chat, C }) {
      await ev(async () => {
        const { db } = await import('/src/db/db.ts');
        /* a garage's front as a phone would photograph it in the evening light: two roller doors, one open, a sign without a name */
        const W = 1200, H = 675, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d');
        const lin = (x0, y0, x1, y1, cs) => { const l = g.createLinearGradient(x0, y0, x1, y1); cs.forEach(([k, v]) => l.addColorStop(k, v)); return l; };
        const box = (x, y, w, h, f) => { g.fillStyle = f; g.fillRect(x, y, w, h); };
        box(0, 0, W, H, lin(0, 0, 0, 260, [[0, '#8fb4d6'], [1, '#e9e2d3']]));
        box(0, 96, W, 450, lin(0, 96, 0, 546, [[0, '#ded3bf'], [1, '#c9bba3']])); // the wall
        box(0, 90, W, 14, '#b5a88f'); box(0, 104, W, 5, 'rgba(0,0,0,.18)');
        box(0, 500, W, 46, '#8d8371'); // the plinth
        box(120, 132, 960, 88, lin(0, 132, 0, 220, [[0, '#24405f'], [1, '#1b324c']])); box(120, 220, 960, 6, 'rgba(0,0,0,.25)');
        g.fillStyle = '#f4f1ea'; g.font = '600 50px "Segoe UI", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('AUTO REPAIR  ·  كراج تصليح', 600, 177);
        const door = (x, w, up) => {
          box(x - 12, 250, w + 24, 296, '#9b907c');
          box(x, 262, w, 284, lin(0, 262, 0, 546, [[0, '#1b1d20'], [0.75, '#34373b'], [1, '#4a4d50']]));
          if (up) { // inside: a lamp, a lift, tool chest
            const r = g.createRadialGradient(x + w / 2, 300, 10, x + w / 2, 300, 260); r.addColorStop(0, 'rgba(255,240,205,.75)'); r.addColorStop(1, 'rgba(255,240,205,0)'); g.fillStyle = r; g.fillRect(x, 262, w, 284);
            box(x + w / 2 - 70, 296, 140, 7, '#fff7e2');
            box(x + 56, 330, 16, 206, '#2c63a8'); box(x + w - 72, 330, 16, 206, '#2c63a8'); box(x + 44, 528, 40, 12, '#1d4579'); box(x + w - 84, 528, 40, 12, '#1d4579');
            box(x + w / 2 - 44, 442, 88, 92, '#a02c26'); for (let i = 0; i < 4; i++) box(x + w / 2 - 38, 450 + i * 21, 76, 3, '#6d1c18');
          }
          const to = up ? 292 : 546; for (let y = 262; y < to; y += 14) { box(x, y, w, 14, lin(0, y, 0, y + 14, [[0, '#d3d5d6'], [0.55, '#b6b9bb'], [1, '#8f9395']])); }
          if (!up) { box(x + w / 2 - 22, 520, 44, 8, '#5b5f62'); }
          const sh = lin(0, 262, 0, 300, [[0, 'rgba(0,0,0,.42)'], [1, 'rgba(0,0,0,0)']]); g.fillStyle = sh; g.fillRect(x, 262, w, 38);
        };
        door(150, 400, true); door(650, 400, false);
        box(570, 330, 60, 216, '#5d6b74'); box(576, 338, 48, 90, '#a9bfca'); box(614, 440, 6, 18, '#e8e8e8'); // the small door
        box(0, 546, W, 129, lin(0, 546, 0, 675, [[0, '#8b8780'], [1, '#6c6962']])); // the ground
        g.fillStyle = 'rgba(255,236,190,.22)'; g.beginPath(); g.moveTo(150, 546); g.lineTo(550, 546); g.lineTo(620, 675); g.lineTo(60, 675); g.fill();
        box(0, 546, W, 8, 'rgba(0,0,0,.28)');
        for (const x of [60, 1085]) { g.fillStyle = '#26282a'; for (const y of [532, 504, 476]) { g.beginPath(); g.ellipse(x + 28, y, 44, 15, 0, 0, 7); g.fill(); g.fillStyle = '#3a3d40'; g.beginPath(); g.ellipse(x + 28, y - 5, 40, 10, 0, 0, 7); g.fill(); g.fillStyle = '#26282a'; } }
        g.strokeStyle = 'rgba(245,240,225,.6)'; g.lineWidth = 5; for (const [a, b] of [[640, 600], [840, 850], [1060, 1120]]) { g.beginPath(); g.moveTo(a, 560); g.lineTo(b, 675); g.stroke(); }
        const v = g.createRadialGradient(600, 330, 300, 600, 330, 760); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(20,14,4,.34)'); g.fillStyle = v; g.fillRect(0, 0, W, H);
        const im = g.getImageData(0, 0, W, H); let q = 7; for (let i = 0; i < im.data.length; i += 4) { q = (q * 16807) % 2147483647; const d = (q % 15) - 7; im.data[i] += d; im.data[i + 1] += d; im.data[i + 2] += d; } g.putImageData(im, 0, 0);
        const o = Object.assign(document.createElement('canvas'), { width: W, height: H }); const k = o.getContext('2d'); k.filter = 'blur(0.9px)'; k.drawImage(c, 0, 0);
        await db.settings.update('main', { place: { point: { lat: 25.2712, lng: 55.3921 }, landmarks: 'Next to the tyre shop, behind the petrol station', photo: o.toDataURL('image/jpeg', 0.88) } });
      });
      await s('phone-wa-place', 'Отправить локацию', 'Приложить', { code: ['GaragePlace.tsx', 'src/domain/garagePlace.ts'], h: 1000, links: [...X('phone-wa-chat'), ['[data-wa-place-send]', 'phone-wa-chat']] }, async () => {
        await chat(C); await p.sel('[data-wa-field]').last().click(); await page.keyboard.type('/'); await page.locator('[data-wa-slash]').waitFor(); await p.wait(600);
        await page.locator('[data-wa-slash-place]').click(); await page.locator('[data-wa-place-send]').waitFor(); await p.wait(1200);
      });
    },
    async voice({ p, page, ev, s, chat, touch, C }) {
      // the microphone hears words, not the test browser's beeps
      await ev(async () => {
        const ctx = new AudioContext(); await ctx.resume();
        const n = ctx.sampleRate * 24, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
        let e = 0, to = 0, left = 0, q = 11; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < n; i++) { if (left-- <= 0) { to = rnd() < 0.36 ? 0.006 : rnd() < 0.4 ? 0.06 + rnd() * 0.12 : 0.35 + rnd() * 0.55; left = ctx.sampleRate * (0.3 + rnd() * 0.7); } e += (to - e) * 0.0016; d[i] = Math.sin((i / ctx.sampleRate) * 1300) * e * 0.55; }
        navigator.mediaDevices.getUserMedia = async () => { const dst = ctx.createMediaStreamDestination(); const src = ctx.createBufferSource(); src.buffer = b; src.loop = true; src.connect(dst); src.start(); return dst.stream; };
      });
      const R = 'Написать';
      const mic = async () => { const b = await p.sel('[data-wa-mic]').last().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
      let at;
      await s('phone-wa-recording', 'Запись голосового', R, { code: ['ChatThread.tsx'], also: ['phone-wa-rec-locked', 'phone-wa-voice-review'] }, async () => { await chat(C); at = await mic(); await touch('touchStart', [at]); await page.locator('[data-wa-rec]').waitFor(); await p.wait(3200); });
      await s('phone-wa-rec-locked', 'Запись без рук', R, { code: ['ChatThread.tsx'], keep: true, also: ['phone-wa-voice-review'] }, async () => { for (let i = 1; i <= 8; i++) { await touch('touchMove', [{ x: at.x, y: at.y - i * 14 }]); await p.wait(20); } await touch('touchEnd', []); await page.locator('[data-wa-rec-locked]').waitFor(); await p.wait(2600); });
      await s('phone-wa-voice-review', 'Прослушать до отправки', R, { code: ['ChatThread.tsx'], keep: true, links: [['[data-wa-voice-send]', 'phone-wa-chat'], ['[data-wa-voice-drop]', 'phone-wa-chat']] }, async () => { await p.wait(5200); await page.locator('[data-wa-rec-stop]').click(); await page.locator('[data-wa-voice-review]').waitFor(); await p.wait(1500); });
      await page.locator('[data-wa-voice-drop]').click().catch(() => 0);
    },
    async kinds({ p, page, ev, s, chat, C }) {
      await s('phone-wa-chat-kinds', 'Видео, контакт, документ', 'Переписка', { code: T, links: CHAT }, async () => {
        await ev(async (id) => {
          const w = window.__wa, now = Date.now(), min = 60e3; const l = w.messages[id];
          const im = await fetch('/cars/toyota-camry.jpg').then((r) => r.blob()).then(createImageBitmap);
          const f = Object.assign(document.createElement('canvas'), { width: 960, height: 540 }); f.getContext('2d').drawImage(im, 70, 95, 288, 162, 0, 0, 960, 540);
          const d = Object.assign(document.createElement('canvas'), { width: 900, height: 1273 }), g = d.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 1273); g.fillStyle = '#1b1b1d'; g.font = 'bold 34px "Times New Roman"'; g.fillText('AUTO REPAIR GARAGE LLC', 56, 88); g.font = '20px "Times New Roman"'; g.fillStyle = '#555'; g.fillText('Industrial Area, Dubai', 56, 120); g.fillText('TRN 100000000000003', 56, 148);
          g.fillStyle = '#e9e9ec'; g.fillRect(56, 178, 788, 46); g.fillStyle = '#1b1b1d'; g.font = 'bold 26px "Times New Roman"'; g.textAlign = 'center'; g.fillText('TAX INVOICE   INV-2026-355', 450, 210); g.textAlign = 'left';
          g.font = '22px "Times New Roman"'; g.fillText('Toyota Camry 2019 · A 12345', 56, 268); g.fillText('Ahmed Al Mansoori', 56, 300);
          g.fillStyle = '#e9e9ec'; g.fillRect(56, 330, 788, 38); g.fillStyle = '#1b1b1d'; g.font = 'bold 20px "Times New Roman"'; g.fillText('Description', 70, 356); g.fillText('Amount', 750, 356); g.font = '20px "Times New Roman"';
          [['FRONT BRAKE PADS', '450.00'], ['FRONT DISCS', '620.00'], ['LABOUR CHARGE', '180.00']].forEach(([a, b], i) => { g.fillText(a, 70, 402 + i * 40); g.fillText(b, 760, 402 + i * 40); g.fillStyle = '#ddd'; g.fillRect(56, 416 + i * 40, 788, 1); g.fillStyle = '#1b1b1d'; });
          g.fillText('VAT 5%', 610, 540); g.fillText('62.50', 760, 540); g.font = 'bold 24px "Times New Roman"'; g.fillText('TOTAL AED', 580, 580); g.fillText('1,312.50', 742, 580);
          const b64 = (c) => c.toDataURL('image/jpeg', 0.86).split(',')[1];
          const add = (o) => l.push({ id: `${o.me ? 'true' : 'false'}_${id}_Q${l.length}`, chat: id, me: false, type: 'chat', text: '', ack: o.me ? 3 : 0, ...o });
          add({ t: now - 18 * min, fwd: true, text: 'Dear customer, your insurance claim for the front bumper is approved' });
          add({ t: now - 17 * min, type: 'video', file: { mime: 'video/mp4', sec: 18, size: 6_400_000, w: 960, h: 540, thumb: b64(f), here: true } });
          add({ t: now - 15 * min, type: 'vcard', text: '', card: { name: 'Khalid Al Mansoori', phone: '971501230077' } });
          add({ t: now - 14 * min, me: true, type: 'document', file: { mime: 'application/pdf', name: 'INV-2026-355.pdf', size: 96_400, thumb: b64(d), here: true } });
          add({ t: now - 12 * min, me: true, star: true, edited: true, text: 'Khalid can collect it after 6 pm, gate 3', ack: 3 });
          const m = l.at(-1); Object.assign(w.chats.find((c) => c.id === id), { t: m.t, last: { id: m.id, t: m.t, me: true, type: 'chat', text: m.text, ack: 3 } });
          const wa = await import('/src/services/whatsapp.ts'); await wa.loadChats(true); await wa.loadMessages(id);
        }, C);
        await chat(C); await p.wait(900);
      });
    },
    async crop({ p, page, s, chat, C }) {
      // the pen's picture as it was, its crop button leading to the new board
      await s('phone-wa-draw', 'Отметить на фото', 'Переписка', { code: ['src/ui/PhotoDraw.tsx'], also: ['phone-draw-crop'], links: [['[data-draw-send]', 'phone-wa-chat'], ['[data-draw-crop-open]', 'phone-draw-crop']] }, async () => { await chat(C); await p.sel('.wa-pic-open').first().click(); await page.locator('.viewer').waitFor(); await p.wait(1600); await page.locator('[data-photo-draw-open]').first().click(); await page.locator('[data-photo-draw]').waitFor(); await p.wait(1200); const b = await page.locator('[data-draw-canvas]').first().boundingBox(); await page.mouse.move(b.x + b.width * 0.72, b.y + b.height * 0.5); await page.mouse.down(); for (let i = 0; i <= 30; i++) await page.mouse.move(b.x + b.width * (0.5 + 0.22 * Math.cos((i / 30) * 6.5)), b.y + b.height * (0.5 + 0.2 * Math.sin((i / 30) * 6.5))); await page.mouse.up(); await p.wait(700); });
      await s('phone-draw-crop', 'Обрезать и повернуть фото', 'Переписка', { keep: true, code: ['src/ui/PhotoDraw.tsx'], links: [['[data-draw-crop-done]', 'phone-wa-draw']] }, async () => {
        await page.locator('[data-draw-undo]').click(); await p.wait(400);
        await page.locator('[data-draw-crop-open]').click(); await page.locator('[data-draw-crop]').waitFor(); await p.wait(600);
        const drag = async (h, dx, dy) => { const b = await page.locator(`.pd-crop-h[data-h="${h}"]`).boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 8 }); await page.mouse.up(); await p.wait(250); };
        await drag('nw', 74, 82); await drag('se', -58, -40); await p.wait(400);
      });
    },
    async notify({ p, page, ev, s }) {
      if (scene) await ev(scene, {});
      await s('phone-notify', 'Уведомления', 'Уведомления', { code: ['src/features/notify/NotifyPage.tsx'], fit: true, max: 3000, links: [['.nav-back', 'phone-more'], ['.list-row:has([data-rule="ready"]), .list-row:has([data-rule="reply"])', 'phone-notify-rule'], ['.list-row:has([data-reminder-new])', 'phone-reminder-new']] }, async () => { await p.go('#/notify', 2000); });
    },
  };
};
