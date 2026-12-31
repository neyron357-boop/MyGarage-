const patch = {
  job: [
    ["await s('phone-job-notes', 'Вкладка «История»', G, C, go);", "await s('phone-job-notes', 'Вкладка «История»', G, { ...C, h: 1800 }, go);"],
    ["code: 'GallerySheet.tsx', links: [['.mantine-Modal-close', 'phone-job-notes'], ['.gal button', 'phone-photo']] }", "code: 'GallerySheet.tsx', h: 1190, links: [['.mantine-Modal-close', 'phone-job-notes'], ['.gal button', 'phone-photo']] }"],
  ],
  jobout: [
    ["await s('phone-suppliers-ask', 'Спросить поставщиков', G, { code, links:", "await s('phone-suppliers-ask', 'Спросить поставщиков', G, { code, h: 960, links:"],
    ["await s('phone-suppliers-ask-all', 'Все сразу', G, { code, keep: true, links:", "await s('phone-suppliers-ask-all', 'Все сразу', G, { code, keep: true, h: 960, also: [], links:"],
    ["code: ['src/features/whatsapp/WaConfirm.tsx', 'src/services/supplierOrder.ts'], keep: true, h: 1100,", "code: ['src/features/whatsapp/WaConfirm.tsx', 'src/services/supplierOrder.ts'], keep: true, h: 1590,"],
    ["await s('phone-buy-by-hand', 'Без WhatsApp — открыть чат', G, { code, links:", "await s('phone-buy-by-hand', 'Без WhatsApp — открыть чат', G, { code, h: 1040, links:"],
    ["code: ['ClientLink.tsx', 'src/services/clientPage.ts'], h: 960,", "code: ['ClientLink.tsx', 'src/services/clientPage.ts'], h: 1890,"],
    ["await s('phone-warranty-empty', 'Гарантия — снять карточку', G, { code, links:", "await s('phone-warranty-empty', 'Гарантия — снять карточку', G, { code, h: 960, links:"],
    ["await s('phone-jobcard-point', 'Точка повреждения', G, { code, links: L }", "await s('phone-jobcard-point', 'Точка повреждения', G, { code, h: 1240, also: ['phone-jobcard-parts'], links: L }"],
    ["await s('phone-jobcard-parts', 'Другая деталь', G, { code, keep: true, links: L }", "await s('phone-jobcard-parts', 'Другая деталь', G, { code, h: 1340, keep: true, links: L }"],
    ["await page.locator('.jc-row[data-active] .jc-part').first().click();\n      await p.wait(900);", "await page.locator('.jc-row[data-active] .jc-part').first().click();\n      await p.wait(900);\n      await ev(() => { const x = document.querySelector('.jc-choose'); x.style.position = 'relative'; x.style.zIndex = '0'; });"],
  ],
  board: [
    ["const c = new OffscreenCanvas(700, 940);", "const c = new OffscreenCanvas(700, 800);"],
    ["g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, 700, 940); g.fillStyle = '#20242b'; g.font = 'bold 34px Arial'; g.fillText(title, 44, 80);", `const tone = { 'BF-20418': '#25476b', 'N-7705': '#2f6b4a', 11862: '#8a4b2a' }[no] || '#25476b';
          const T = (s, x, y, f, a = 'left', col = '#20242b') => { g.font = f; g.textAlign = a; g.fillStyle = col; g.fillText(s, x, y); };
          g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, 700, 800); g.fillStyle = tone; g.fillRect(0, 0, 700, 190);
          T(title.toUpperCase(), 40, 118, 'bold 40px Arial', 'left', '#fff'); T('Auto spare parts · Dubai, U.A.E.', 40, 158, '24px Arial', 'left', '#fff');`],
    ["g.font = '22px Arial'; g.fillText('TAX INVOICE  ' + no, 44, 150); g.fillText('FRONT BRAKE PADS 04465-33450', 44, 240); g.fillText('TOTAL AED  ' + sum, 44, 320);", `T('TAX INVOICE', 40, 256, 'bold 38px Arial'); T('No. ' + no, 660, 256, '30px Arial', 'right');
          g.fillStyle = '#e4e1d6'; g.fillRect(40, 284, 620, 54); T('DESCRIPTION', 54, 321, 'bold 26px Arial'); T('AMOUNT', 646, 321, 'bold 26px Arial', 'right');
          T('FRONT BRAKE PADS', 54, 386, 'bold 30px Arial'); T('04465-33450 × 1', 54, 424, '26px Arial', 'left', '#5a6068'); T((sum / 1.05).toFixed(2), 646, 386, '30px Arial', 'right');
          g.fillStyle = '#cfccc0'; for (const y of [450, 506, 562]) g.fillRect(40, y, 620, 2);
          T('VAT 5%', 54, 542, '28px Arial'); T((sum - sum / 1.05).toFixed(2), 646, 542, '28px Arial', 'right');
          g.fillStyle = tone; g.fillRect(40, 590, 620, 82); T('TOTAL AED', 60, 645, 'bold 38px Arial', 'left', '#fff'); T(sum.toFixed(2), 640, 645, 'bold 38px Arial', 'right', '#fff');`],
    ["return { h: 1740, code: 'src/features/money/RecordedExpense.tsx' };", "await page.locator('.mantine-Modal-content').last().getByText('Поделиться').waitFor({ timeout: 40000 });\n      return { h: 1890, code: 'src/features/money/RecordedExpense.tsx' };"],
  ],
};
/** The browser whose pages live in the evening of 25/12/2026. */
const evening = (b) => ({
  newContext: async (o) => {
    const c = await b.newContext(o);
    await c.addInitScript((to) => {
      const D = Date, off = to - D.now();
      const now = () => D.now() + off;
      window.Date = new Proxy(D, { construct: (t, a, nt) => Reflect.construct(t, a.length ? a : [now()], nt), apply: () => new D(now()).toString(), get: (t, k) => (k === 'now' ? now : Reflect.get(t, k)) });
    }, Date.parse(process.env.AT_TIME || '2026-12-25T15:35:00Z'));
    return c;
  },
});

/** A still picture in the place of a playing video (as cap-board.cjs does for its cameras). */
const poster = (page, sel, cls) => page.evaluate(async ({ sel, cls }) => {
  const v = document.querySelector(sel);
  const i = new Image(); i.className = cls; i.src = window.__still; await i.decode(); v.after(i); v.style.display = 'none';
}, { sel, cls });
/** A picture of the car's model as a phone held upright sees it: into window.__still, and as the stream of the camera. */
const film = (page, { car, zoom, dx, dy, w = 1080, h = 1440 }) => page.evaluate(async ({ car, zoom, dx, dy, w, h }) => {
  const im = await fetch('/cars/' + car + '.jpg').then((r) => r.blob()).then(createImageBitmap);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  window.__draw = (k = 0) => { const s = Math.max(w / im.width, h / im.height) * (zoom + k); g.imageSmoothingQuality = 'high'; g.drawImage(im, (w - im.width * s) * dx, (h - im.height * s) * dy, im.width * s, im.height * s); };
  window.__draw(); window.__canvas = c; window.__still = c.toDataURL('image/jpeg', 0.9);
  setInterval(() => window.__draw(), 60);
  navigator.mediaDevices.getUserMedia = async () => c.captureStream(20);
}, { car, zoom, dx, dy, w, h });

/* A voice note with the shape of speech. */
const SPEECH = `(sec) => {
  const rate = 8000, n = rate * sec, b = new DataView(new ArrayBuffer(44 + n * 2));
  const s = (o, x) => [...x].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const t = i / rate; const word = Math.max(0, Math.sin(t * 5.1) * Math.sin(t * 1.7 + 1) + 0.25 * Math.sin(t * 13)); b.setInt16(44 + i * 2, Math.sin(t * 900) * word * 22000, true); }
  return new Blob([b.buffer], { type: 'audio/wav' });
}`;

const job = ({ HEAD, DRAFT }) => ({
  async cam({ p, page, j, job, s }) {
    await s('phone-camera-history', 'Камера «Истории»', 'История и заметки', { code: ['src/ui/SnapCamera.tsx', 'src/ui/LiveCamera.tsx'], links: [['.cam-done', 'phone-job-notes'], ['.cam-top .cam-icon', 'phone-job-notes']] }, async () => {
      await film(page, { car: 'nissan-patrol', zoom: 1.25, dx: 0.62, dy: 0.7 });
      await job(j.work, 'notes', 1500);
      await p.sel('[data-note-shoot]').click();
      await page.locator('.cam[data-phase="live"]').waitFor();
      await p.wait(700);
      for (const n of [1, 2]) { await page.locator('.cam-shutter').click(); await page.locator('[data-cam-done="' + n + '"]').waitFor(); await p.wait(1000); }
      await poster(page, '.cam-video', 'cam-video');
      await p.wait(300);
    });
  },
  async video({ p, page, j, job, ev, s }) {
    await s('phone-video', 'Просмотр видео', 'История и заметки', { code: ['src/ui/VideoPlayer.tsx'], links: [['.vp-top .cam-icon:first-child', 'phone-job-notes']] }, async () => {
      await film(page, { car: 'nissan-patrol', zoom: 1.05, dx: 0.12, dy: 0.7, w: 960, h: 1280 });
      await ev(async (o) => {
        const rec = new MediaRecorder(window.__canvas.captureStream(20), { mimeType: 'video/webm' }); const bits = [];
        rec.ondataavailable = (e) => bits.push(e.data);
        const end = new Promise((r) => (rec.onstop = r));
        rec.start();
        for (let k = 0; k < 160; k++) { window.__draw(k * 0.0015); await new Promise((r) => setTimeout(r, 50)); }
        rec.stop(); await end;
        const poster = await new Promise((r) => window.__canvas.toBlob(r, 'image/jpeg', 0.9));
        await (await import('/src/services/notes.ts')).addNote(o, { video: new Blob(bits, { type: 'video/webm' }), poster, seconds: 8 });
      }, j.work);
      await job(j.work, 'notes', 1800);
      await p.sel('.hf-tile[data-shot="video"]').first().click();
      await page.locator('.vp').waitFor();
      await page.waitForFunction(() => (document.querySelector('.vp-video')?.currentTime ?? 0) > 2.6, null, { timeout: 12000 });
      await ev(() => document.querySelector('.vp-video').pause()); await page.waitForFunction(() => document.querySelector('.vp')?.dataset.chrome === 'true'); await page.locator('.vp-play').waitFor();
      await p.wait(700);
      await ev(() => { const v = document.querySelector('.vp-video'); const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); window.__still = c.toDataURL('image/jpeg', 0.92); });
      console.log('video', await ev(() => { const v = document.querySelector('.vp-video'); return [v.currentTime, v.duration, v.videoWidth, v.className, document.querySelector('.vp').dataset.chrome, document.querySelector('.vp-bottom').innerText.replace(/\s+/g, ' ')].join(' | '); }));
      await poster(page, '.vp-video', 'vp-video');
      await p.wait(300);
    });
  },
  async heard({ p, page, j, job, ev, s }) {
    await s('phone-job-notes-heard', 'История · разговор словами', 'История и заметки', { code: ['HistoryFeed.tsx', 'Notes.tsx', 'src/services/heardNotes.ts'], links: [...HEAD, ['[data-gallery-open]', 'phone-gallery'], ['.hf-media button', 'phone-photo'], ['.feed-shot', 'phone-photo']] }, async () => {
      await ev(async ({ o, speech }) => {
        const { addNote } = await import('/src/services/notes.ts');
        const { runAt } = await import('/src/domain/dates.ts');
        const { db } = await import('/src/db/db.ts');
        const voice = (0, eval)(speech)(42);
        const peaks = Array.from({ length: 48 }, (_, i) => Math.max(0.08, Math.min(1, Math.abs(Math.sin(i * 0.83) * Math.sin(i * 0.29 + 1)) + 0.2 * Math.abs(Math.sin(i * 1.7)))));
        const at = new Date(Date.now() - 25 * 60e3).toISOString();
        const n = await runAt(at, () => addNote(o, { voice, seconds: 42, peaks, heard: true }));
        await db.notes.update(n.id, { heardText: { brief: 'Поменять передние амортизаторы с обеих сторон, KYB\nСтарые детали оставить клиенту', text: 'Front shock absorbers, both sides, KYB. The left stabilizer link has play, look at it too. Keep the old parts for the customer, he wants to see them. After that the wheel alignment.', translated: 'Передние амортизаторы с обеих сторон, KYB. Левая стойка стабилизатора с люфтом, её тоже посмотреть. Старые детали оставить клиенту, он хочет их увидеть. После этого — развал.', at } });
      }, { o: j.work, speech: SPEECH });
      await job(j.work, 'notes', 1800);
      await p.sel('[data-note-heard-full]').first().click();
      await p.wait(600);
    });
  },
  async added({ p, page, j, job, s }) {
    await s('phone-add-line-added', 'Добавлено — часто вместе', 'Добавить и цена', { code: 'QuickAdd.tsx', links: [['.mantine-Modal-close', 'phone-job']] }, async () => {
      await job(j.look);
      await page.locator('.tab-plus').last().click();
      await page.locator('.qa-sheet').waitFor();
      await page.locator('[data-qa-templates] [data-qa-template]').first().waitFor();
      await p.wait(900);
      console.log('templates', JSON.stringify(await page.locator('[data-qa-templates] [data-qa-template]').allInnerTexts()));
      await page.locator('[data-qa-templates] [data-qa-template]').filter({ hasText: /масло и фильтр/i }).first().click();
      await page.waitForFunction(() => document.querySelectorAll('.qa-added-name').length >= 2, null, { timeout: 8000 });
      await page.locator('[data-qa-together]').waitFor({ timeout: 8000 });
      await p.wait(900);
    });
  },
  async checks({ p, page, j, job, ev, s }) {
    const G = 'Несколько позиций и проверка';
    await s('phone-job-qty-check', 'Проверьте количество', G, { code: ['QtyCheck.tsx', 'JobPage.tsx'], links: [['.mantine-Modal-close', 'phone-job-price']] }, async () => {
      await ev(async (o) => { const est = await import('/src/services/estimate.ts'); const { db } = await import('/src/db/db.ts'); const it = await est.addItem(o, { kind: 'part', block: 'A', titleEn: 'TYRE 235/45 R18 X4', qty: 1, unitPriceFils: 42000 }); await db.items.update(it.id, { titleEn: 'TYRE 235/45 R18 X4', titleRu: 'TYRE 235/45 R18 X4', qty: 1, qtyByName: undefined }); }, j.price);
      await job(j.price);
      await p.sel('.qty-short').first().click();
      await page.getByText('Проверьте количество').first().waitFor();
      await p.wait(700);
    });
    await s('phone-job-car-check', 'Фото или VIN?', 'Машина и визит — листы', { code: ['src/features/ai/CarCheck.tsx', 'src/services/carPhoto.ts'], links: [['.mantine-Modal-close', 'phone-job']] }, async () => {
      await page.route(/nhtsa|vpic/, (r) => r.abort());
      await ev(async () => { const { setAiTransport } = await import('/src/services/ai.ts'); const { setVinDecoder } = await import('/src/services/vinDecode.ts'); setVinDecoder(async () => null); setAiTransport(async (q, body) => { if (q === 'status') return { ok: true, on: true }; if (q === 'vin') return { vin: body.vin, make: 'Toyota', model: 'Veloz', year: 2023, confidence: 0.95 }; if (q === 'car') return { isCar: true, make: 'Toyota', model: 'Land Cruiser', confidence: 0.92 }; throw new Error('not played'); }); });
      const id = await ev(async () => {
        const { checkIn } = await import('/src/services/orders.ts');
        const { takePhotoCar } = await import('/src/services/carPhoto.ts');
        const { updateVehicle } = await import('/src/services/customers.ts');
        const { setCover } = await import('/src/services/cover.ts');
        const { db } = await import('/src/db/db.ts');
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'H', number: '26410' }, make: '', model: '', name: 'Omar Haddad', phone: '050 264 1000', docLanguage: 'en', complaint: 'A/C weak in traffic', arrivedNow: true });
        await setCover(o.vehicleId, new File([await fetch('/cars/toyota-land-cruiser.jpg').then((r) => r.blob())], 'car.jpg', { type: 'image/jpeg' }), o.id);
        await takePhotoCar(o.vehicleId, { make: 'Toyota', model: 'Land Cruiser' });
        await updateVehicle(o.vehicleId, { vin: 'MHFAB1BY4P3069309' });
        for (let i = 0; i < 100 && !(await db.vehicles.get(o.vehicleId))?.carCheck; i++) await new Promise((r) => setTimeout(r, 50));
        return o.id;
      });
      await job(id, '', 1600);
      await p.sel('[data-car-check]').first().click();
      await page.locator('[data-car-pick]').first().waitFor();
      await p.wait(900);
    });
  },
});

const jobout = ({ MAIN, X }) => ({
  async shelfdone({ p, page, j, job, ev, s, sh }) {
    await s('phone-job-done-shelf', '«Готово» — уйдёт с полки', 'Своё: склад и полка', { code: ['InvoiceConfirm.tsx', 'ShelfUse.tsx'], h: 960, links: [['.mantine-Modal-close', 'phone-job-shelf'], ['[data-shelf-out-row]', 'phone-shelf-use']] }, async () => {
      await ev(async (o) => {
        const { addShelfProduct, countShelf } = await import('/src/services/shelf.ts');
        const { addItem } = await import('/src/services/estimate.ts');
        const { approveAll, setUnconfirmed } = await import('/src/services/flow.ts');
        const oil = await addShelfProduct({ name: 'CASTROL EDGE 5W-30 4L', role: 'engineOil', brand: 'CASTROL', place: 'Shelf A' });
        const oil2 = await addShelfProduct({ name: 'TOTAL QUARTZ 5W-30 5L', role: 'engineOil', brand: 'TOTAL', place: 'Shelf A' });
        const filter = await addShelfProduct({ name: 'OIL FILTER 90915-YZZE1', role: 'oilFilter', brand: 'TOYOTA', partNumber: '90915-YZZE1', make: 'Toyota', model: 'Corolla', place: 'Shelf B' });
        await countShelf(oil.id, 20); await countShelf(oil2.id, 10); await countShelf(filter.id, 6);
        await addItem(o, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE + FILTER (10K)', qty: 1, unitPriceFils: 32000 });
        await addItem(o, { kind: 'part', block: 'A', titleEn: 'WIPER BLADES', qty: 1, unitPriceFils: 6000, costPriceFils: 3500 });
        await approveAll(o);
        const cabin = await addItem(o, { kind: 'part', block: 'A', titleEn: 'CABIN FILTER', qty: 1, unitPriceFils: 4500, costPriceFils: 2500 });
        await setUnconfirmed([cabin.id], true);
        await addItem(o, { kind: 'part', block: 'A', titleEn: 'WIPER BLADES', qty: 1, unitPriceFils: 6000, costPriceFils: 3500 });
      }, j.look);
      await job(j.look, '', 1800);
      await p.sel('[data-shelf-use="engineOil"]').first().click();
      await page.locator('[data-shelf-sheet]').waitFor();
      await sh('.shelf-pick').first().click();
      await sh('[data-shelf-litres] .chip').filter({ hasText: /^4\.5$/ }).click();
      await sh('[data-shelf-save]').click();
      await p.wait(1000);
      await page.locator('button').filter({ hasText: /^Готово/ }).last().click();
      await page.locator('[data-shelf-out]').waitFor();
      await p.wait(1000);
    });
  },
  async claim2({ p, page, j, ev, s }) {
    await s('phone-claim-warranty', 'Гарантийный заказ', 'Завершение, отказ, правка, претензия', { code: ['src/features/claims/ClaimPage.tsx', 'src/services/claims.ts'], links: X('phone-claim') }, async () => {
      await ev(async (o) => (await import('/src/services/claims.ts')).openClaim(o, 'Oil leaks again under the engine, two weeks after the repair'), j.closed);
      await p.go('#/', 700); await p.go('#/orders/' + j.closed + '/claim', 1800);
      await p.sel('button').filter({ hasText: /^Гарантийный заказ$/ }).last().click();
      await p.sheet().waitFor();
      await p.wait(900);
    });
  },
  async paid({ p, page, j, job, ev, s, sh }) {
    const code = ['src/features/money/PaymentSheets.tsx', 'src/services/money.ts'];
    await ev(async (o) => (await import('/src/services/money.ts')).quickInvoice(o), j.ready);
    await s('phone-payment-unpaid', 'Закрыть без денег', 'Оплата', { code, links: X('phone-job-pay') }, async () => {
      await job(j.ready, '', 1500);
      await page.locator('button').filter({ hasText: /^Оплата/ }).last().click();
      await page.locator('[data-pay-save]').waitFor();
      await p.wait(800);
      await sh('button').filter({ hasText: /^Без оплаты/ }).first().click();
      await p.wait(700);
    });
    await s('phone-celebration', 'Оплачено полностью', 'Оплата', { code: ['src/ui/components.tsx', 'src/ui/motion.ts'], links: [...MAIN, ['[data-hand-over]', 'phone-handover']] }, async () => {
      await ev(async (o) => { const { db } = await import('/src/db/db.ts'); const { addPayment } = await import('/src/services/money.ts'); const inv = await db.invoices.where('orderId').equals(o).first(); await addPayment(o, { kind: 'payment', method: 'card', amountFils: inv.totalFils }); }, j.ready);
      await job(j.ready, '', 1600);
      await ev(async () => {
        const st = document.createElement('style'); st.textContent = '.celebration-disc{animation:none!important}'; document.head.append(st);
        const { celebrate } = await import('/src/ui/motion.ts');
        const was = window.setTimeout;
        window.setTimeout = (f, ms, ...a) => (ms === 1500 ? 0 : was(f, ms, ...a));
        celebrate('Оплачено полностью');
        await new Promise((r) => was(r, 60));
        window.setTimeout = was;
      });
      await page.locator('.celebration').waitFor();
      await p.wait(1200);
    });
  },
});

const board = ({ day, open }) => ({
  async loading(b) {
    const p = await open(b, 'phone');
    await day(p);
    const { page } = p;
    try {
      await p.go('#/', 1500);
      await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const never = () => new Promise(() => 0);
        const T = Object.getPrototypeOf(db.orders);
        for (const k of ['toArray', 'get', 'bulkGet', 'count']) T[k] = never;
        const C = Object.getPrototypeOf(db.orders.toCollection());
        for (const k of ['toArray', 'first', 'last', 'count', 'each', 'sortBy', 'primaryKeys', 'keys']) C[k] = never;
      });
      await p.go('#/money', 400);
      await page.locator('.screen[data-role="top"] .skeleton-page').waitFor();
      await p.wait(900);
      await p.snap('phone-loading', { title: 'Экран загружается', group: 'Сообщения на доске', code: 'src/ui/components.tsx' });
    } catch (e) { console.log('FAIL phone-loading: ' + e.message.split('\n')[0]); await page.screenshot({ path: __dirname + '/tmp-fix1/fail-loading.png' }); }
    await p.ctx.close();
  },
});
const whole = async (p, h) => {
  const { page } = p;
  const size = page.viewportSize();
  if (h) { await page.setViewportSize({ width: size.width, height: h }); await page.waitForTimeout(600); }
  const said = await page.evaluate(() => {
    const c = [...document.querySelectorAll('.mantine-Modal-content')].pop();
    if (!c) return '';
    const a = c.getBoundingClientRect();
    const f = a.height % 1;
    if (f > 0.01 && f < 0.99) c.style.height = Math.ceil(a.height) + 'px';
    const b = c.getBoundingClientRect();
    return [a.top, a.height, '→', b.top, b.height].map((x) => (x.toFixed ? x.toFixed(2) : x)).join(' ');
  });
  if (said) console.log('  sheet', said);
};
/** REAL_DARK=1: no board — the living app put in its own dark theme (the setting itself, not the attribute), a picture only. */
const really = (p) => {
  p.snap = async (name) => {
    await p.page.evaluate(async () => (await import('/src/ui/scheme.ts')).setSchemePref('dark'));
    await p.page.waitForTimeout(900);
    await p.page.screenshot({ path: __dirname + '/tmp-fix1/real-' + name + '.png' });
    console.log('real', name, await p.page.evaluate(() => document.documentElement.getAttribute('data-mantine-color-scheme')));
    await p.page.evaluate(async () => (await import('/src/ui/scheme.ts')).setSchemePref('light'));
  };
  return p;
};
module.exports = { really, patch, evening, whole, job, jobout, board };
