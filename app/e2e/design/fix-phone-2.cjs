/* Boards of money and more taken again, and the new ones.  node fix-phone-2.cjs <part>…   (the WhatsApp ones — fix-phone-2-wa.cjs) */
const fs = require('fs');
const { launch, open, RAW } = require('./lib.cjs');
const clock = require('./fix2-clock.cjs');
const { start, tag, F, TOP } = require('./cap-money.cjs');
const more = require('./cap-more-seed.cjs');
/** The code's list of the old board (put right after the capture) stays. */
const same = (name) => { const o = `${__dirname}/tmp-fix2/${name}.json`; if (!fs.existsSync(o) || !fs.existsSync(`${RAW}/${name}.json`)) return; const was = JSON.parse(fs.readFileSync(o, 'utf8')); const raw = JSON.parse(fs.readFileSync(`${RAW}/${name}.json`, 'utf8')); Object.assign(raw, { code: was.code, title: was.title, group: was.group }); fs.writeFileSync(`${RAW}/${name}.json`, JSON.stringify(raw)); };
const L = F + 'LedgerTab.tsx';
const parts = {
  async op(b) {
    const { p, h } = await start(b);
    await h.take('phone-money-op-sum', 'Поправить сумму', 'Операция', async () => {
      await p.go('#/money', 1100);
      const r = p.page.locator(`${TOP} .list-row`).filter({ hasText: /Вода и чай/ }).first();
      for (let i = 0; i < 8 && !(await r.count()); i++) { await p.scrollBy('end'); await p.wait(350); }
      await r.scrollIntoViewIfNeeded(); await p.wait(250); await r.click(); await p.sheet().waitFor();
      for (let i = 0, calm = 0; i < 60 && calm < 5; i++) { await p.wait(500); calm = (await p.page.evaluate(() => { const x = document.querySelector('.mantine-Modal-content [data-share-entry]'); return !!x && !x.hasAttribute('data-loading'); })) ? calm + 1 : 0; }
      await p.sheet().locator('.price-tap, .amount-cell').first().click();
      await p.wait(800);
      return { h: 1272, code: L };
    });
    same('phone-money-op-sum');
    await p.page.close();
  },
  async papers(b) {
    const { p, h, ids } = await start(b);
    const G = 'Расходы и инвойсы поставщиков', code = F + 'Papers.tsx';
    await p.go(`#/money/papers?open=${ids.paper}`, 1500);
    await h.take('phone-money-paper', 'Инвойс поставщика', G, async () => {
      await p.page.locator('[data-paper-sheet]').waitFor();
      await p.wait(700);
      return { h: 1262, links: [['.papers-photo', 'phone-money-paper-photo'], ['[data-paper-seller]', 'phone-money-paper-seller'], ['[data-paper-expense]', 'phone-money-op-expense'], ['[data-paper-remove]', 'phone-money-papers']], code };
    });
    same('phone-money-paper');
    await h.take('phone-money-paper-photo', 'Фото инвойса', G, async () => {
      await p.page.locator('.papers-photo').click();
      await p.page.locator('.viewer [data-scan-corners]').waitFor({ timeout: 15000 });
      await p.wait(1600);
      return { links: [['.viewer [data-scan-corners]', 'phone-scan-corners']], code: 'src/ui/PaperImage.tsx' };
    });
    same('phone-money-paper-photo');
    await h.take('phone-scan-corners', 'Углы листа на фото чека', G, async () => {
      await p.page.locator('.viewer [data-scan-corners]').click();
      await p.page.locator('[data-paper-corners]').waitFor();
      await p.page.locator('.pc-photo').waitFor();
      await p.wait(1200);
      if ((await p.page.locator('.pc-handle').count()) !== 4) throw new Error('no four corners');
      const X = await p.page.evaluate(() => { for (const e of document.querySelectorAll('[data-paper-corners] button')) if (/Готово|Отмена/.test(e.textContent) || /Закрыть|Назад/.test(e.getAttribute('aria-label') || '')) e.dataset.mg = 'back'; return [...document.querySelectorAll('[data-paper-corners] button')].map((e) => e.textContent + '|' + e.getAttribute('aria-label')); });
      console.log(JSON.stringify(X));
      return { links: [['[data-mg="back"]', 'phone-money-paper-photo']], code: 'src/ui/PaperCorners.tsx, src/ui/PaperImage.tsx' };
    });
    await p.page.close();
  },
  async advance(b) {
    const { p, h } = await start(b);
    await h.take('phone-money-salary-advance', 'Аванс с подписью', 'Зарплаты', async () => {
      await p.go('#/money?tab=salaries', 1600);
      await p.page.setViewportSize({ width: 390, height: 1000 });
      await p.wait(700);
      await p.sel('[data-salaries] .list-row').first().click();
      await p.page.locator('[data-salary-sheet]').waitFor();
      await p.page.locator('[data-kind="advance"]').click();
      await h.sum(500);
      await h.blur();
      const c = p.page.locator('.sig-pad canvas').last();
      await c.scrollIntoViewIfNeeded();
      // the box of a pad that stands: the sheet has come to rest
      let was = '', box; for (let i = 0; i < 20; i++) { box = await c.boundingBox(); const k = JSON.stringify(box); if (k === was) break; was = k; await p.wait(350); }
      const at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
      const { mouse } = p.page;
      await mouse.move(...at(0.2, 0.66)); await mouse.down(); await mouse.move(...at(0.205, 0.63), { steps: 2 });
      // the first touch of the pen moves the sheet: its box is read again
      await p.wait(700); { const n = await c.boundingBox(); console.log('pad moved', Math.round(n.y - box.y), 'px, height', Math.round(box.height), '→', Math.round(n.height)); box = n; }
      for (const [x, y] of [[0.24, 0.36], [0.28, 0.3], [0.3, 0.52], [0.32, 0.74], [0.36, 0.5], [0.41, 0.44], [0.43, 0.62], [0.47, 0.46], [0.52, 0.58], [0.56, 0.42], [0.6, 0.6], [0.66, 0.48], [0.74, 0.54], [0.82, 0.46]]) await mouse.move(...at(x, y), { steps: 4 });
      await mouse.up();
      await p.wait(600);
      return { links: [['[data-salary-give]', 'phone-money-staff']], code: F + 'Salaries.tsx' };
    });
    same('phone-money-salary-advance');
    await p.page.close();
  },
  /** The list of the people who owe — with people in it (for this picture only). */
  async debtors(b) {
    const { p, h } = await start(b);
    await p.page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
      const { runAt, nowIso } = await import('/src/domain/dates.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { quickInvoice, addPayment, createDebt } = await import('/src/services/money.ts');
      const { demoSignature } = await import('/src/services/demoPhotos.ts');
      const aed = (x) => Math.round(x * 100);
      const rows = [
        [3, 'Hassan Al Marri', '050 337 9021', 'Toyota', 'Fortuner', 2018, 'SHJ', '2', '48116', 'Gearbox mount', [['GEARBOX MOUNT', 380], ['LABOUR CHARGE', 220]], 200, '2026-12-28'],
        [6, 'Olga Petrenko', '058 774 1290', 'Kia', 'Sorento', 2020, 'DXB', 'S', '77402', 'A/C compressor', [['A/C COMPRESSOR', 1350], ['A/C GAS R134A', 180], ['LABOUR CHARGE', 320]], 900, '2027-01-05'],
        [13, 'Joseph Mathew', '055 218 6647', 'Honda', 'CR-V', 2017, 'DXB', 'K', '29053', 'Rear shocks', [['REAR SHOCK ABSORBER', 460], ['LABOUR CHARGE', 160]], 0, '2026-12-30'],
        [15, 'Khalifa Al Suwaidi', '050 902 5518', 'Nissan', 'Armada', 2019, 'AUH', '15', '6620', 'Radiator', [['RADIATOR', 890], ['COOLANT 4L', 60], ['LABOUR CHARGE', 250]], 500, '2027-01-10'],
        [19, 'Bilal Farooq', '052 660 3184', 'Suzuki', 'Swift', 2016, 'AJM', 'B', '8874', 'Clutch', [['CLUTCH KIT', 540], ['LABOUR CHARGE', 400]], 300, '2027-01-02'],
      ];
      const day = (d, hm) => new Date(`2026-12-${String(d).padStart(2, '0')}T${hm}:00+04:00`).toISOString();
      await muteLocalWrites(async () => {
        for (const [d, name, phone, make, model, year, emirate, code, number, complaint, lines, part, due] of rows) {
          const o = await runAt(day(d, '10:00'), () => checkIn({ name, phone, docLanguage: 'en', complaint, arrivedNow: true, plate: { emirate, code, number }, make, model, year }));
          await runAt(day(d, '15:00'), async () => {
            for (const [titleEn, s] of lines) await addItem(o.id, { kind: /LABOUR/.test(titleEn) ? 'labor' : 'part', block: 'A', titleEn, unitPriceFils: aed(s) });
            const inv = await quickInvoice(o.id);
            if (part) await addPayment(o.id, { kind: 'payment', method: 'card', amountFils: aed(part) });
            await createDebt(o.id, inv.totalFils - aed(part), due, await demoSignature(d));
            await db.orders.update(o.id, { stage: 'delivered', deliveredAt: nowIso(), stageChangedAt: nowIso() });
          });
        }
      });
    });
    await h.take('phone-money-debtors-pdf', 'Список должников PDF', 'Нам должны', async () => {
      await p.go('#/', 450); await p.go('#/money?tab=debts', 1600);
      await p.sel('[data-debtors-pdf]').click();
      await p.page.locator('.pdfv-page canvas').first().waitFor({ timeout: 25000 });
      await p.wait(1600);
      return { links: [['[data-pdf-close]', 'phone-money-debts']], code: F + 'Debts.tsx, src/pdf' };
    });
    same('phone-money-debtors-pdf');
    await p.page.close();
  },
  /** The returns: parts changed for others. */
  async returns(b) {
    const p = await open(b, 'phone');
    await more(p);
    const n = await p.page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
      const { runAt } = await import('/src/domain/dates.ts');
      const { createReturn } = await import('/src/services/parts.ts');
      return muteLocalWrites(async () => {
        const open = await db.supplierReturns.where('status').equals('open').toArray();
        for (const r of open) if (r.refundType === 'money') await db.supplierReturns.update(r.id, { refundType: 'replacement', reason: 'Не та сторона: левая вместо правой' });
        const had = new Set(open.map((r) => r.itemId));
        const items = (await db.items.toArray()).filter((i) => i.kind === 'part' && !had.has(i.id) && i.supplierId);
        const S = (await db.suppliers.toArray()).filter((s) => !s.archivedAt);
        const all = (await db.items.toArray()).filter((i) => i.kind === 'part' && !had.has(i.id));
        const pick = (re) => (items.find((i) => re.test(i.titleEn)) ?? all.find((i) => re.test(i.titleEn)));
        const out = [];
        for (const [re, reason, sum, ago, shop] of [[/BRAKE PADS/, 'Другой размер', 21000, 2, 0], [/ALTERNATOR|BATTERY|SENSOR|SHOCK/, 'Брак: шумит', 34000, 6, 1]]) {
          const it = pick(re); if (!it) continue; had.add(it.id);
          if (!it.supplierId) await db.items.update(it.id, { supplierId: S[shop].id });
          await runAt(new Date(Date.now() - ago * 864e5).toISOString(), () => createReturn(it.id, { reason, expectedRefundFils: sum, refundType: 'replacement' }));
          out.push(it.titleEn);
        }
        return out;
      });
    });
    console.log('returns', JSON.stringify(n));
    await p.go('#/', 500); await p.go('#/parts?tab=returns', 1500);
    await p.snap('phone-returns', { title: 'Возвраты поставщикам', group: 'Склад', fit: true, code: 'src/features/parts/PartsPage.tsx', links: [['[role="tab"]:nth-of-type(1)', 'phone-parts'], ['[role="tab"]:nth-of-type(3)', 'phone-suppliers'], ['[role="tab"]:nth-of-type(4)', 'phone-prices']] });
    same('phone-returns');
    await p.page.close();
  },
  /** The garage's notes with a photo, a film, a voice and an answer. */
  async notes(b) {
    const p = await open(b, 'phone');
    await p.page.evaluate(async () => {
      const { addNote, GARAGE_NOTES } = await import('/src/services/notes.ts');
      const { runAt } = await import('/src/domain/dates.ts');
      const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
      const at = (hrs, fn) => runAt(new Date(Date.now() - hrs * 3600e3).toISOString(), fn);
      // the shelf of the workshop: tins and boxes, as a phone would see them
      const shelf = Object.assign(document.createElement('canvas'), { width: 1280, height: 960 }), g = shelf.getContext('2d');
      const lin = (x0, y0, x1, y1, cs) => { const l = g.createLinearGradient(x0, y0, x1, y1); cs.forEach((c, i) => l.addColorStop(i / (cs.length - 1), c)); return l; };
      const wall = lin(0, 0, 0, 960, ['#8f8c86', '#6f6c67']); g.fillStyle = wall; g.fillRect(0, 0, 1280, 960);
      for (const y of [470, 900]) {
        const tins = y === 470 ? [['#1d6b3a', 170, 250], ['#1d6b3a', 170, 250], ['#c62f2a', 150, 230], ['#c62f2a', 150, 230], ['#23272c', 190, 270], ['#e0a21b', 160, 210]] : [['#2856a6', 210, 280], ['#2856a6', 210, 280], ['#d8d9da', 200, 200], ['#d8d9da', 200, 200], ['#7a2b26', 190, 250]];
        let x = 60; for (const [c, w, h] of tins) { g.fillStyle = c; g.beginPath(); g.roundRect(x, y - h, w, h, 14); g.fill(); g.fillStyle = lin(x, 0, x + w, 0, ['rgba(255,255,255,.28)', 'rgba(255,255,255,0)', 'rgba(0,0,0,.32)']); g.beginPath(); g.roundRect(x, y - h, w, h, 14); g.fill(); g.fillStyle = 'rgba(255,255,255,.86)'; g.fillRect(x + 18, y - h * 0.62, w - 36, h * 0.3); g.fillStyle = '#2a2a2a'; g.fillRect(x + w * 0.36, y - h - 20, w * 0.28, 22); x += w + 26; }
        g.fillStyle = lin(0, y, 0, y + 34, ['#5a5650', '#38352f']); g.fillRect(0, y, 1280, 34); g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, y + 34, 1280, 20);
      }
      const v = g.createRadialGradient(560, 380, 240, 640, 480, 860); v.addColorStop(0, 'rgba(255,244,220,.12)'); v.addColorStop(1, 'rgba(10,8,4,.5)'); g.fillStyle = v; g.fillRect(0, 0, 1280, 960);
      const photo = await new Promise((r) => shelf.toBlob(r, 'image/jpeg', 0.88));
      // a short film: a wheel on the balancer, seen a little closer and closer
      const im = await fetch('/cars/toyota-camry.jpg').then((r) => r.blob()).then(createImageBitmap);
      const c = Object.assign(document.createElement('canvas'), { width: 640, height: 480 }), k = c.getContext('2d');
      const draw = (z) => k.drawImage(im, 330 - 100 / z + 60, 150 - 40 / z, 200 / z, 150 / z, 0, 0, 640, 480);
      draw(1);
      const rec = new MediaRecorder(c.captureStream(25), { mimeType: 'video/webm' }); const bits = []; rec.ondataavailable = (e) => bits.push(e.data);
      const end = new Promise((r) => (rec.onstop = r)); rec.start(200);
      for (let i = 0; i < 60; i++) { draw(1 + i / 200); await new Promise((r) => setTimeout(r, 50)); }
      rec.stop(); await end; draw(1);
      const poster = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
      const rate = 8000, sec = 19, w = new DataView(new ArrayBuffer(44 + rate * sec * 2)); const s = (o, x) => [...x].forEach((ch, i) => w.setUint8(o + i, ch.charCodeAt(0)));
      s(0, 'RIFF'); w.setUint32(4, 36 + rate * sec * 2, true); s(8, 'WAVEfmt '); w.setUint32(16, 16, true); w.setUint16(20, 1, true); w.setUint16(22, 1, true); w.setUint32(24, rate, true); w.setUint32(28, rate * 2, true); w.setUint16(32, 2, true); w.setUint16(34, 16, true); s(36, 'data'); w.setUint32(40, rate * sec * 2, true);
      const peaks = Array.from({ length: 36 }, (_, i) => Math.max(0.12, Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * 0.9 + (i % 5 === 0 ? 0.1 : 0)));
      await muteLocalWrites(async () => {
        const n = await at(26.4, () => addNote(GARAGE_NOTES, { photo }));
        await at(26.2, () => addNote(GARAGE_NOTES, { text: 'Заказать масло 5W-30, осталось две канистры', replyTo: n.id }));
        await at(4.1, () => addNote(GARAGE_NOTES, { video: new Blob(bits, { type: 'video/webm' }), poster }));
        await at(1.2, () => addNote(GARAGE_NOTES, { voice: new Blob([w.buffer], { type: 'audio/wav' }), seconds: sec, peaks }));
      });
    });
    await p.page.evaluate(() => { const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'duration'); Object.defineProperty(HTMLMediaElement.prototype, 'duration', { ...d, get() { const v = d.get.call(this); return v === Infinity ? 12 : v; } }); });
    await p.page.setViewportSize({ width: 390, height: 1190 });
    await p.go('#/', 400); await p.go('#/notes', 2600);
    await p.scrollBy('end'); await p.wait(900);
    // the serializer takes a video's poster: the frame on the screen becomes it
    await p.page.evaluate(async () => { for (const v of document.querySelectorAll('.note-video video')) { const c = Object.assign(document.createElement('canvas'), { width: v.videoWidth, height: v.videoHeight }); c.getContext('2d').drawImage(v, 0, 0); v.poster = c.toDataURL('image/jpeg', 0.92); } });
    await p.wait(500);
    await p.snap('phone-notes-media', { title: 'Заметки: фото, видео, голос', group: 'Ещё', code: 'src/features/more/GarageNotes.tsx, src/features/job/Notes.tsx', links: [['.nav-back', 'phone-more']] });
    await p.page.close();
  },
  /** A screen that broke (the last thing done to this base). */
  async crash(b) {
    const p = await open(b, 'phone');
    const id = await p.page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); const it = (await db.items.toArray()).find((i) => i.titleEn); await db.items.update(it.id, { titleEn: { a: 1 }, titleRu: { a: 1 } }); return it.orderId; });
    await p.go('#/orders/' + id, 2600);
    await p.page.getByText('что-то пошло не так').first().waitFor();
    await tag(p, { 'На доску': 'home', 'На главную': 'home' });
    await p.snap('phone-crash', { title: 'Экран с ошибкой', group: 'Пустые экраны', code: 'src/ui/ErrorBoundary.tsx, src/App.tsx', links: [['[data-mg="home"]', 'phone-board']] });
    await p.page.close();
  },
};
(async () => {
  const b = await launch();
  for (const k of process.argv.slice(2)) { const t = Date.now(); try { await parts[k](clock(b)); } catch (e) { console.log(`PART ${k}: ${String(e.stack).split('\n').slice(0, 5).join(' | ')}`); } console.log(`part ${k} ${((Date.now() - t) / 1000) | 0}s`); }
  await b.close();
})();
