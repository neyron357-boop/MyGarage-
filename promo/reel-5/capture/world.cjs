/*
 * Придуманный день для части 5 — 31/12/2026: в кассе с утра 1,150, деньги приходят и уходят, вечером приложение собирает из этого видео
 * владельцу. Имена, машины, номера, магазины и суммы придуманы (Prado Тимура — из частей 2–4: помпа 340, термостат 95, оплата 882).
 * Видео — настоящее: его собирает код приложения (app/src/video), здесь сыграны только ответы ИИ мастерской — короткие названия и голос.
 */
const fs = require('fs'), path = require('path');
const { open, BASE, CSS } = require('../../reel-1/capture/rec.cjs');
const ROOT = path.join(__dirname, '..', '..');
const CARS = { patrol: 'reel-1/assets/photos/patrol.jpg', camry: 'reel-1/assets/photos/camry.jpg', lexus: 'reel-1/assets/photos/lexus.jpg', prado: 'reel-2/assets/photos/prado.jpg' };
const VOICE = path.join(__dirname, '..', 'assets', 'voice');

/** Бумага на столе: магазин, строки и итог — те же, что в записи. */
const slip = (s) => {
  const f = (x) => (x / 100).toFixed(2), total = s.lines.reduce((a, l) => a + l[2], 0);
  return `<body style="margin:0;background:#fffefa"><div style="width:640px;box-sizing:border-box;padding:58px 48px 66px;background:linear-gradient(100deg,#fffefa,#f5f2ea 60%,#fbf9f3);font:600 26px/1.55 'Liberation Mono','Courier New',monospace;color:#26262a">
<div style="text-align:center;font-size:42px;line-height:1.2">${s.shop.toUpperCase()}</div><div style="text-align:center;font-size:22px">${s.kind} · DUBAI</div>
<div style="font-size:22px;margin:24px 0;border-block:2px dashed #777;padding:9px 0;display:flex;justify-content:space-between"><span>No. ${s.no}</span><span>31/12/2026</span></div>
<style>td{vertical-align:top;padding:4px 0}td:nth-child(2){width:56px;text-align:center}td:last-child{text-align:right;width:130px}</style><table style="margin:28px 0 34px;width:100%;border-collapse:collapse">${s.lines.map((l) => `<tr><td>${l[0]}</td><td>${l[1]}</td><td>${f(l[2])}</td></tr>`).join('')}</table>
<div style="border-top:2px dashed #777;padding-top:14px;display:flex;justify-content:space-between;font-size:44px;font-weight:700"><span>TOTAL</span><span>${f(total)}</span></div><div style="text-align:center;font-size:23px;margin-top:28px">PAID CASH · THANK YOU</div>
<svg width="300" height="70" style="display:block;margin:26px auto 0">${Array.from({ length: 46 }, (_, i) => `<rect x="${i * 6.5}" width="${[2, 4, 1.5, 3, 5][(i * 7 + s.no) % 5]}" height="70" fill="#26262a"/>`).join('')}</svg></div>`;
};
const SLIPS = {
  pump: { shop: 'Kite Parts', kind: 'TAX INVOICE', no: 1043, lines: [['WATER PUMP PRADO', 1, 34000]] },
  thermo: { shop: 'Dune Spares', kind: 'TAX INVOICE', no: 2218, lines: [['THERMOSTAT', 1, 9500]] },
  fuel: { shop: 'City Fuel', kind: 'RECEIPT', no: 7306, lines: [['SPECIAL 95 · 21.05 L', 1, 6000]] },
};
async function slips(ctx) {
  const p = await ctx.browser().newPage({ viewport: { width: 640, height: 900 }, deviceScaleFactor: 2 }), out = {};
  for (const [k, s] of Object.entries(SLIPS)) { await p.setContent(slip(s)); out[k] = 'data:image/jpeg;base64,' + (await p.screenshot({ fullPage: true, type: 'jpeg', quality: 92 })).toString('base64'); }
  await p.close(); return out;
}

/** Слова ИИ о каждой записи — как их даёт сервер (server/src/ai.mjs, dayVideo): приложение берёт их, только если сумма та же. */
const WORDS = [
  [/MONEY IN[\s\S]*882/, 'Water pump and thermostat', 'Timur paid 882 dirhams for the Toyota Prado repair.'],
  [/WATER PUMP/, 'Water pump', '340 dirhams went to Kite Parts for a water pump for the Prado.'],
  [/THERMOSTAT/, 'Thermostat', '95 dirhams were paid to Dune Spares for a thermostat for the Prado.'],
  [/City Fuel/, 'Petrol for the pickup', '60 dirhams were spent on petrol for the pickup.'],
  [/Camry[\s\S]*640|640[\s\S]*Camry/, 'AC gas and compressor clutch', 'The customer of the Toyota Camry paid 640 dirhams by card for the air conditioner repair.'],
  [/advance[\s\S]*Patrol|Patrol[\s\S]*advance/, 'Advance for front brakes', 'The customer of the Nissan Patrol paid 500 dirhams in advance for the front brakes.'],
  [/Falcon/, 'Front discs skimming', '120 dirhams went to Falcon Machine Shop for skimming the front discs of the Patrol.'],
  [/Karim/, 'Salary advance for Karim', '300 dirhams were given to Karim as a salary advance.'],
];

/** Пустая мастерская, день из записей, WhatsApp владельца и ИИ, сыгранные на странице. upto — до какой записи (все — без него). */
async function world({ clock = '19:42', before } = {}) {
  const o = await open({ clock }); const { page } = o; await before?.(page); page.setDefaultTimeout(40000);
  await page.route(/\/promo-photo\/(\w+)$/, (r) => r.fulfill({ path: path.join(ROOT, CARS[r.request().url().split('/').pop()]), contentType: 'image/jpeg' }));
  await o.ctx.addInitScript(() => { localStorage.setItem('mygarage.swipeHint', '1'); localStorage.setItem('mygarage.lang', 'ru'); });
  const bills = await slips(o.ctx);
  await page.goto(BASE + '#/'); await page.addStyleTag({ content: CSS }); await page.waitForTimeout(1500);
  const voice = fs.existsSync(VOICE) ? fs.readdirSync(VOICE).filter((f) => /^\d+\.wav$/.test(f)).sort().map((f) => fs.readFileSync(path.join(VOICE, f)).toString('base64')) : [];
  await page.evaluate(async ({ bills, words, voice, texts }) => {
    const { db } = await import('/src/db/db.ts');
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { saveSettings } = await import('/src/services/settings.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { addExpense, addPayment, paySalary } = await import('/src/services/money.ts');
    const { saveEmployee } = await import('/src/services/payroll.ts');
    const { setCover } = await import('/src/services/cover.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const { runAt, dubaiDate } = await import('/src/domain/dates.ts');
    const wa = await import('/src/services/whatsapp.ts');
    await ensureSeed();
    const logo = await new Promise(async (ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(await (await fetch('/icon-512.png')).blob()); });
    await saveSettings({ name: 'MY GARAGE', address: 'Al Quoz Industrial 3, Dubai UAE', phone: '+971500000000', logoDataUrl: logo });
    await db.settings.update('main', { cashStartFils: 115000 });
    const date = dubaiDate(), at = (h, f) => runAt(new Date(`${date}T${h}:00+04:00`).toISOString(), f);
    const cat = async (code) => (await db.expenseCategories.where('code').equals(code).first()).id, get = async (u) => (await fetch(u)).blob();
    const job = async (h, name, make, model, year, plate, phone, pic, lines) => at(h, async () => {
      const j = await checkIn({ plate, make, model, year, docLanguage: 'en', complaint: '', arrivedNow: true, name, phone });
      for (const [kind, titleEn, unitPriceFils] of lines) await addItem(j.id, { kind, block: 'main', titleEn, qty: 1, unitPriceFils });
      await setCover(j.vehicleId, await get('/promo-photo/' + pic), j.id); return j;
    });
    const patrol = await job('09:20', 'Ivan', 'Nissan', 'Patrol', 2016, { emirate: 'DXB', code: 'K', number: '73519' }, '+971500000001', 'patrol', [['labor', 'FRONT BRAKE PADS AND DISCS SKIMMING', 95000]]);
    const prado = await job('10:40', 'Timur', 'Toyota', 'Prado', 2018, { emirate: 'DXB', code: 'F', number: '24618' }, '+971500000011', 'prado', [['part', 'WATER PUMP', 37500], ['part', 'THERMOSTAT', 11500], ['labor', 'LABOUR CHARGES', 35000]]);
    const camry = await job('11:05', 'Anna', 'Toyota', 'Camry', 2019, { emirate: 'DXB', code: 'M', number: '40627' }, '+971500000012', 'camry', [['labor', 'AC GAS AND COMPRESSOR CLUTCH', 60952]]);
    await at('09:35', () => addPayment(patrol.id, { kind: 'prepayment', method: 'cash', amountFils: 50000, note: 'advance for front brakes' }));
    const buy = async (h, code, fils, vendor, more) => at(h, async () => addExpense({ date, categoryId: await cat(code), amountFils: fils, vatFils: 0, method: 'cash', vendor, noLimit: true, ...more }));
    await buy('10:52', 'parts', 34000, 'Kite Parts', { orderId: prado.id, lines: [{ name: 'WATER PUMP', qty: 1 }], receipt: await get(bills.pump) });
    await buy('11:20', 'parts', 9500, 'Dune Spares', { orderId: prado.id, lines: [{ name: 'THERMOSTAT', qty: 1 }], receipt: await get(bills.thermo) });
    await buy('12:10', 'other', 6000, 'City Fuel', { note: 'petrol for the pickup', receipt: await get(bills.fuel) });
    await buy('13:25', 'subcontract', 12000, 'Falcon Machine Shop', { orderId: patrol.id, note: 'front discs skimming' });
    await at('14:30', () => addPayment(camry.id, { kind: 'payment', method: 'card', amountFils: 64000, note: 'AC gas and compressor clutch' }));
    await at('16:05', async () => { const e = await saveEmployee({ id: crypto.randomUUID(), name: 'Karim', role: 'mechanic', monthlySalaryFils: 300000, active: true }); await paySalary({ employeeId: (e ?? (await db.employees.toArray())[0]).id, month: date.slice(0, 7), kind: 'advance', amountFils: 30000, method: 'cash', note: 'salary advance' }); });
    await at('17:41', () => addPayment(prado.id, { kind: 'payment', method: 'cash', amountFils: 88200, note: 'water pump and thermostat replaced' }));
    // WhatsApp мастерской, сыгранный: чат владельца
    const B = '971500000099@c.us', w = (window.__wa = { sent: [], messages: { [B]: [] } }), now = () => Date.now(), pics = {};
    const said = (id, me, ago, text) => ({ id: `${me}_${B}_${id}`, chat: B, t: now() - ago * 60e3, me, type: 'chat', text, ack: me ? 3 : 0 });
    w.messages[B] = [said('1', false, 26 * 60, 'Ну что, как день?'), said('2', false, 25 * 60, 'Сколько в кассе осталось и на что потратили?'), said('3', true, 24.6 * 60, 'Сейчас посчитаю, скину')];
    const face = (m) => m && { id: m.id, t: m.t, me: m.me, type: m.type, text: m.text, ack: m.ack };
    const chat = () => ({ id: B, name: 'Владелец', group: false, phone: B.split('@')[0], unread: 0, t: w.messages[B].at(-1).t, archived: false, pinned: false, muted: false, self: false, last: face(w.messages[B].at(-1)) });
    wa.setWaTransport(async (p, init = {}) => {
      await new Promise((r) => setTimeout(r, 40));
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000000@c.us', phone: '971500000000', name: 'MY GARAGE' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true };
      if (p === 'chats') return { chats: [chat()], total: 1, unread: 0 };
      if (p === 'messages') return { messages: [...w.messages[B]], more: false };
      if (p === 'number') return { ok: true, chat: B };
      if (p === 'seen') return { ok: true, unread: 0 };
      if (p === 'presence') return { online: false, typing: null };
      if (p === 'participants') return { people: [] };
      if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
      if (p === 'file') {
        const v = document.querySelector('[data-video-sheet="ready"] video'); // уменьшенный кадр самого видео — как его прикладывает WhatsApp
        if (v) { const c = Object.assign(document.createElement('canvas'), { width: 270, height: 480 }); c.getContext('2d').drawImage(v, 0, 0, 270, 480); window.__thumb = c.toDataURL('image/jpeg', 0.8).split(',')[1]; }
        const id = `true_${B}_V${w.sent.length}`, m = { id, chat: B, t: now(), me: true, type: 'video', text: init.query.caption ?? '', ack: 2, file: { mime: 'video/mp4', name: init.query.name, size: init.file.size, w: 1080, h: 1920, sec: 88, thumb: window.__thumb, here: true } };
        pics[id] = URL.createObjectURL(init.file); w.sent.push({ name: init.query.name, caption: init.query.caption, size: init.file.size }); w.messages[B].push(m);
        await new Promise((r) => setTimeout(r, 700)); return { ok: true, msg: m };
      }
      return { ok: true, messages: [] };
    }, (kind, id) => (kind === 'media' ? (pics[id] ?? '') : ''));
    await saveWaAuto('boss', { to: { chat: B, name: 'Владелец' }, on: false });
    await wa.refreshWa(); await wa.loadChats(true);
    // ИИ мастерской, сыгранный: названия и голос отчёта (он сгенерирован заранее, assets/voice)
    const { setAiTransport } = await import('/src/services/ai.ts');
    window.__asked = [];
    // куски голоса — подряд, с тишиной между ними, как их отдаёт сервер; какая строка — по её словам (texts)
    const pcm = voice.map((v) => { const b = Uint8Array.from(atob(v), (c) => c.charCodeAt(0)); return b.subarray(44); });
    const joined = (lines) => {
      const gap = new Uint8Array(24000 * 2 * 0.7), parts = lines.flatMap((l) => { const k = texts.indexOf(l); if (k < 0) throw new Error('нет голоса: ' + l); return [pcm[k], gap]; }), n = parts.reduce((a, x) => a + x.length, 0), b = new Uint8Array(44 + n), d = new DataView(b.buffer);
      const put = (at, t) => [...t].forEach((ch, i) => (b[at + i] = ch.charCodeAt(0)));
      put(0, 'RIFF'); d.setUint32(4, 36 + n, true); put(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 24000, true); d.setUint32(28, 48000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); put(36, 'data'); d.setUint32(40, n, true);
      let at = 44; for (const x of parts) { b.set(x, at); at += x.length; }
      let raw = ''; for (let i = 0; i < b.length; i += 0x8000) raw += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(raw);
    };
    const list = words.map(([re, title, say]) => [new RegExp(re), title, say]);
    setAiTransport(async (p, body) => {
      window.__asked.push({ p, body });
      if (p === 'status') return { ok: true, on: true };
      if (p === 'day-video') { await new Promise((r) => setTimeout(r, 500)); return { steps: body.steps.map((s) => { const x = list.find(([re]) => re.test(s)); return x ? { title: x[1], say: x[2] } : { title: '', say: '' }; }) }; }
      if (p === 'story-voice' && voice.length) { await new Promise((r) => setTimeout(r, 1400)); return { type: 'audio/wav', data: joined(body.lines) }; }
      throw new Error('off');
    });
  }, { bills, words: WORDS.map(([re, t, s]) => [re.source, t, s]), voice, texts: fs.existsSync(path.join(VOICE, 'lines.json')) ? JSON.parse(fs.readFileSync(path.join(VOICE, 'lines.json'), 'utf8')) : [] });
  o.goto = async (h, ms = 1500) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(ms); };
  o.voice = voice;
  return o;
}
module.exports = { world, WORDS, VOICE, SLIPS, slip };
