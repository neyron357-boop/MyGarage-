/* The made-up garage of the «Заказ» area: the demo's jobs made rich (photos, sellers, costs, notes, papers) and a few more. Every name, number and sum is invented. */
exports.seed = (page) =>
  page.evaluate(async () => {
    localStorage.setItem('mygarage.swipeHint', '1');
    const { db } = await import('/src/db/db.ts');
    const { runAt, dubaiDate, shiftDay } = await import('/src/domain/dates.ts').then(async (d) => ({ ...d, shiftDay: d.shiftDay ?? ((day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10)) }));
    const est = await import('/src/services/estimate.ts');
    const flow = await import('/src/services/flow.ts');
    const orders = await import('/src/services/orders.ts');
    const parts = await import('/src/services/parts.ts');
    const { addNote, keepSupplierWords } = await import('/src/services/notes.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const hours = (h, fn) => runAt(new Date(Date.now() - h * 3600e3).toISOString(), fn);

    /* pictures: cuts of the models' photos */
    const imgs = {};
    const pic = async (car, zoom, dx, dy, w = 1200, h = 900) => {
      imgs[car] ??= await fetch('/cars/' + car + '.jpg').then((r) => r.blob()).then(createImageBitmap);
      const im = imgs[car];
      const c = new OffscreenCanvas(w, h);
      const s = Math.max(w / im.width, h / im.height) * zoom;
      c.getContext('2d').drawImage(im, (w - im.width * s) * dx, (h - im.height * s) * dy, im.width * s, im.height * s);
      return c.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
    };
    /** Parts as a phone sees them on the bench (drawn): a filter, a shock absorber, brake pads. */
    const part = async (what, turn = 0) => {
      const c = new OffscreenCanvas(1000, 1000); const g = c.getContext('2d');
      const bg = g.createLinearGradient(0, 0, 1000, 1000); bg.addColorStop(0, '#b9b2a6'); bg.addColorStop(1, '#8c857a'); g.fillStyle = bg; g.fillRect(0, 0, 1000, 1000);
      for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(' + (i % 2 ? '255,255,255' : '60,50,40') + ',0.05)'; g.fillRect((i * 197) % 1000, (i * 331) % 1000, 30, 3); }
      const lin = (x0, x1, cs) => { const l = g.createLinearGradient(x0, 0, x1, 0); cs.forEach((k, i) => l.addColorStop(i / (cs.length - 1), k)); return l; };
      g.translate(500, 500); g.rotate(turn); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 50; g.shadowOffsetY = 26;
      if (what === 'filter') {
        g.fillStyle = lin(-210, 210, ['#7f868d', '#f7f8f8', '#dfe3e6', '#8a9198']); g.beginPath(); g.roundRect(-210, -260, 420, 540, 40); g.fill(); g.shadowColor = 'transparent';
        g.fillStyle = lin(-210, 210, ['#12406e', '#2f7fc4', '#1d5f9c', '#0f3256']); g.fillRect(-210, -120, 420, 240); g.fillStyle = '#fff'; g.font = 'bold 62px Arial'; g.textAlign = 'center'; g.fillText('OIL FILTER', 0, 5); g.font = '34px Arial'; g.fillText('15208-31U0B', 0, 60);
        g.fillStyle = lin(-210, 210, ['#33383d', '#777d83', '#33383d']); g.fillRect(-210, 250, 420, 40); for (let i = -200; i < 200; i += 40) { g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(i, -260, 8, 130); }
      } else if (what === 'shock') {
        g.fillStyle = lin(-26, 26, ['#6d737a', '#f4f6f7', '#7b8187']); g.fillRect(-26, -430, 52, 420); g.fillStyle = lin(-80, 80, ['#0d0f11', '#4a5158', '#1a1d20', '#0d0f11']); g.beginPath(); g.roundRect(-80, -90, 160, 470, 26); g.fill(); g.shadowColor = 'transparent';
        g.fillStyle = '#d9342b'; g.fillRect(-80, 60, 160, 110); g.fillStyle = '#fff'; g.font = 'bold 58px Arial'; g.textAlign = 'center'; g.fillText('KYB', 0, 135); g.fillStyle = '#1b1e21'; g.beginPath(); g.arc(0, 405, 60, 0, 7); g.fill(); g.fillStyle = '#9aa0a6'; g.beginPath(); g.arc(0, 405, 24, 0, 7); g.fill(); g.fillStyle = '#2b2f33'; g.beginPath(); g.roundRect(-95, -440, 190, 46, 14); g.fill();
      } else {
        for (const [x, y] of [[-190, -170], [190, -170], [-190, 190], [190, 190]]) { g.fillStyle = '#2d3135'; g.beginPath(); g.moveTo(x - 165, y + 110); g.lineTo(x - 140, y - 90); g.quadraticCurveTo(x, y - 160, x + 140, y - 90); g.lineTo(x + 165, y + 110); g.quadraticCurveTo(x, y + 60, x - 165, y + 110); g.fill(); g.fillStyle = '#6f5a49'; g.beginPath(); g.moveTo(x - 125, y + 70); g.lineTo(x - 108, y - 66); g.quadraticCurveTo(x, y - 118, x + 108, y - 66); g.lineTo(x + 125, y + 70); g.quadraticCurveTo(x, y + 30, x - 125, y + 70); g.fill(); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - 6, y - 90, 12, 135); }
      }
      return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    };
    /** A shop's till receipt / invoice drawn on paper. */
    const paper = async (title, rows, sum, no) => {
      const c = new OffscreenCanvas(700, 860);
      const g = c.getContext('2d');
      g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, 700, 860);
      g.fillStyle = '#25476b'; g.fillRect(0, 0, 700, 128); g.fillStyle = '#fff'; g.font = 'bold ' + (title.length > 20 ? 38 : 46) + 'px Arial'; g.fillText(title, 40, 66);
      g.font = '24px Arial'; g.fillText('Auto spare parts · Dubai, U.A.E.', 40, 104); g.fillStyle = '#20242b'; g.font = 'bold 34px Arial'; g.fillText('TAX INVOICE', 40, 196); g.font = '30px Arial'; g.textAlign = 'right'; g.fillText('No. ' + no, 660, 196);
      g.textAlign = 'left'; g.fillStyle = '#20242b'; g.fillRect(40, 226, 620, 3);
      rows.forEach(([n, q, x], i) => { g.font = '29px Arial'; g.textAlign = 'left'; g.fillText(n, 40, 290 + i * 66); g.fillText('× ' + q, 480, 290 + i * 66); g.textAlign = 'right'; g.fillText(x, 660, 290 + i * 66); g.fillStyle = '#d9d6cc'; g.fillRect(40, 312 + i * 66, 620, 2); g.fillStyle = '#20242b'; });
      g.font = 'bold 44px Arial'; g.textAlign = 'left'; g.fillText('TOTAL AED', 40, 400 + rows.length * 66); g.textAlign = 'right'; g.fillText(sum, 660, 400 + rows.length * 66);
      g.strokeStyle = '#3c62b0'; g.lineWidth = 6; g.beginPath(); g.ellipse(180, 740, 120, 62, -0.15, 0, 7); g.stroke(); g.fillStyle = '#3c62b0'; g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.fillText('PAID', 180, 752);
      return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    };
    /** A sound with the shape of speech. */
    const speech = (sec) => {
      const rate = 8000, n = rate * sec, b = new DataView(new ArrayBuffer(44 + n * 2));
      const s = (o, x) => [...x].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)));
      s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) { const t = i / rate; const word = Math.max(0, Math.sin(t * 5.1) * Math.sin(t * 1.7 + 1) + 0.25 * Math.sin(t * 13)); b.setInt16(44 + i * 2, Math.sin(t * 900) * word * 22000, true); }
      return new Blob([b.buffer], { type: 'audio/wav' });
    };
    const peaks = (n = 48) => Array.from({ length: n }, (_, i) => Math.max(0.08, Math.min(1, Math.abs(Math.sin(i * 0.71) * Math.sin(i * 0.23 + 1)) + 0.2 * Math.abs(Math.sin(i * 1.9)))));

    /** A plate with the VIN stamped on it, as the phone photographs it. */
    const vinPlate = async (vin, make) => {
      const c = new OffscreenCanvas(1200, 800); const g = c.getContext('2d');
      const bg = g.createLinearGradient(0, 0, 1200, 800); bg.addColorStop(0, '#3a3f45'); bg.addColorStop(1, '#23272c'); g.fillStyle = bg; g.fillRect(0, 0, 1200, 800);
      g.fillStyle = '#c9ced4'; g.beginPath(); g.roundRect(110, 190, 980, 420, 18); g.fill(); g.fillStyle = '#1c2026';
      g.font = 'bold 46px Arial'; g.fillText(make, 160, 270); g.font = '30px Arial'; g.fillText('DATE  07/16      GVM  3500 KG', 160, 330); g.font = 'bold 66px Consolas'; g.fillText(vin, 160, 440); g.font = '30px Arial'; g.fillText('CHASSIS NO.', 160, 500); g.fillText('COLOR  K23   TRIM  G', 160, 560);
      return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    };
    /** A registration card (Mulkiya), invented. */
    const card = async (plate, model, vin) => {
      const c = new OffscreenCanvas(1200, 760); const g = c.getContext('2d');
      g.fillStyle = '#7b8188'; g.fillRect(0, 0, 1200, 760); g.fillStyle = '#f3efe2'; g.beginPath(); g.roundRect(60, 50, 1080, 660, 34); g.fill();
      g.fillStyle = '#3c6e52'; g.fillRect(60, 120, 1080, 74); g.fillStyle = '#fff'; g.font = 'bold 40px Arial'; g.fillText('UNITED ARAB EMIRATES — VEHICLE LICENSE', 100, 171);
      g.fillStyle = '#2a2f35'; g.font = '32px Arial';
      [['Traffic Plate No.', plate], ['Place of Issue', 'Sharjah'], ['Model', model], ['Vehicle Type', 'Station wagon'], ['Chassis No.', vin], ['Exp. Date', '23/07/2027']].forEach(([a, x], i) => { g.fillStyle = '#6a7077'; g.fillText(a, 110, 262 + i * 72); g.fillStyle = '#1d2228'; g.fillText(x, 470, 262 + i * 72); });
      return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    };

    /* the people */
    const emp = await db.employees.toArray();
    const m1 = emp.find((e) => /1/.test(e.name)) ?? emp[0], m2 = emp.find((e) => e.id !== m1.id);
    await db.employees.update(m1.id, { name: 'Rashid', phone: '+971559990000' });
    await db.employees.update(m2.id, { name: 'Imran', phone: '+971551112233' });
    const sup = (await db.suppliers.toArray());
    const alq = sup.find((s) => /Al Quoz/.test(s.name)), shj = sup.find((s) => /Sharjah/.test(s.name));
    const falcon = await parts.saveSupplier({ name: 'Blue Falcon Auto Parts', phone: '+971501110021', makes: ['Nissan', 'Honda', 'Toyota'] });
    const oasis = await parts.saveSupplier({ name: 'Oasis Spare Parts', phone: '+971501110022', makes: ['Honda', 'Toyota', 'Nissan'] });
    const align = await parts.saveSupplier({ name: 'Precision Wheel Alignment', phone: '+971501110023', kind: 'service', service: true, makes: [] }).catch(() => null);

    const all = await db.orders.toArray();
    const by = (n) => all.find((o) => o.number === n);
    const set = (o, patch) => db.orders.update(o.id, patch);

    /* ---- №353, the Patrol in work */
    const work = by(353);
    await set(work, { docLanguage: 'en', complaint: 'Service 60,000 km, knocking noise from the front suspension', mechanicIds: [m1.id, m2.id], mechanicId: m1.id, mileageKm: 149870 });
    await db.vehicles.update(work.vehicleId, { vin: 'JN8AY2NY5G9004518', color: 'Silver', regExpires: shiftDay(dubaiDate(), 210) });
    const ids = {};
    const cover = await import('/src/services/cover.ts');
    await cover.setVinPhoto(work.vehicleId, await vinPlate('JN8AY2NY5G9004518', 'NISSAN')).catch((e) => console.log('vin', e.message));
    await cover.setMulkiya(work.vehicleId, 'mulkiya', await card('3 45678', 'Nissan Patrol 2016', 'JN8AY2NY5G9004518')).catch((e) => console.log('mulkiya', e.message));
    await hours(20, async () => {
      const shock = await est.addItem(work.id, { kind: 'part', block: 'A', titleEn: 'FRONT SHOCK ABSORBER', qty: 2, unitPriceFils: 38000, costPriceFils: 29000, supplierId: falcon.id, partNumber: 'E6110-1LB0A', detail: 'AFTERMARKET · KYB' });
      await est.setLinePhotos(shock.id, [], [await part('shock', 0.9)]);
      const labour = await est.addItem(work.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', unitPriceFils: 35000 });
      const al = await est.addItem(work.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', unitPriceFils: 12000, ...(align ? { outsource: { state: 'todo', supplierId: align.id, costFils: 7000 }, supplierId: align.id } : {}) });
      ids.shock = shock.id; ids.labour = labour.id; ids.align = al.id;
      await flow.agreeLines(work.id, [shock.id, labour.id, al.id], 'messenger');
    });
    const wi = await db.items.where('orderId').equals(work.id).toArray();
    const oil = wi.find((i) => i.titleEn === 'ENGINE OIL 5W-30'), filt = wi.find((i) => i.titleEn === 'OIL FILTER');
    await est.setLinePhotos(filt.id, [], [await part('filter', -0.2)]);
    ids.oil = oil.id; ids.filter = filt.id;
    await hours(3, async () => { await est.setDone(ids.filter, true).catch(() => 0); await est.setDone(ids.oil, true).catch(() => 0); });

    /* the notes of the Patrol: yesterday and today */
    await hours(25.4, async () => { for (const a of [[1.1, 0.5, 0.5], [1.8, 0.1, 0.6], [2.2, 0.9, 0.7], [3, 0.24, 0.83]]) await addNote(work.id, { photo: await pic('nissan-patrol', ...a) }); });
    await hours(25.2, () => addNote(work.id, { text: 'Oil leak at the left front shock absorber, both to change. Brake pads 60 %, OK' }));
    await hours(24.6, () => addNote(work.id, { voice: speech(14), seconds: 14, peaks: peaks() }));
    const talk = await hours(22, () => addNote(work.id, { text: 'The customer agreed to change both shock absorbers, asks to finish by Thursday evening', ai: { from: 'client', span: '18:02–18:20', msgs: ['m1'] } }));
    await hours(21.5, () => keepSupplierWords(work.id, Date.now() - 21.5 * 3600e3, 'Shock absorber KYB 290 each, available today', { by: 'supplier', who: 'BLUE FALCON AUTO PARTS', supplierId: falcon.id, msg: 'false_1@c.us_E1' }));
    await hours(4.2, async () => { for (const a of [[3.4, 0.24, 0.83], [2.6, 0.75, 0.8]]) await addNote(work.id, { photo: await pic('nissan-patrol', ...a) }); });
    await hours(4, () => addNote(work.id, { text: 'New shock absorbers fitted, old ones kept for the customer' }));
    await hours(1.2, () => addNote(work.id, { text: 'Front stabilizer link is worn, left side', ai: { from: 'work', span: '17:40–17:52', msgs: ['g1'], found: [{ name: 'Front stabilizer link', kind: 'part' }], done: [ids.shock] } }));
    void talk;

    /* its money */
    const cat = Object.fromEntries((await db.expenseCategories.toArray()).map((c) => [c.code, c.id]));
    const link = { orderId: work.id, vehicleId: work.vehicleId, customerId: work.customerId };
    await hours(19, () => addExpense({ date: dubaiDate(), categoryId: cat.parts, amountFils: 60900, vatFils: 2900, method: 'card', vendor: 'Blue Falcon Auto Parts', supplierId: falcon.id, note: '#88213', lines: [{ name: 'FRONT SHOCK ABSORBER KYB', qty: 2 }], ...link }));
    await hours(3, async () => addExpense({ date: dubaiDate(), categoryId: cat.subcontract ?? cat.parts, amountFils: 7000, vatFils: 0, method: 'cash', vendor: 'Precision Wheel Alignment', note: 'wheel alignment', receipt: await paper('PRECISION WHEEL ALIGNMENT', [['4 WHEEL ALIGNMENT', 1, '70.00']], '70.00', '5521'), ...link }));
    await hours(19, async () => addExpense({ date: dubaiDate(), categoryId: cat.parts, amountFils: 13020, vatFils: 620, method: 'cash', vendor: 'Al Quoz Auto Parts', supplierId: alq.id, note: '#4410', lines: [{ name: 'ENGINE OIL 5W-30', qty: 6 }, { name: 'OIL FILTER', qty: 1 }], receipt: await paper('AL QUOZ AUTO PARTS', [['ENGINE OIL 5W-30 1L', 6, '94.20'], ['OIL FILTER', 1, '29.80']], '130.20', '4410'), ...link }));

    /* ---- №356, the Accord: the quote being made */
    const price = by(356);
    await set(price, { mechanicIds: [m2.id], mechanicId: m2.id, mileageKm: 104300 });
    await db.vehicles.update(price.vehicleId, { vin: '1HGCR2F53HA027719' });
    const pi = await db.items.where('orderId').equals(price.id).toArray();
    const pads = pi.find((i) => /PADS \(SET\)/.test(i.titleEn));
    const now = Date.now();
    await est.setLinePhotos(pads.id, [], [await part('pads', 0.12), await pic('honda-accord', 2.6, 0.5, 0.795)]);
    const offer = (id, kind, costFils, s, days, more = {}) => ({ id, kind, costFils, supplierId: s?.id, days, msg: 'false_1@c.us_' + id, ...more });
    await est.updateItem(pads.id, {
      titleEn: 'FRONT BRAKE PADS', partNumber: '45022-T2G-A01', supplierId: falcon.id, costPriceFils: 13500, unitPriceFils: 18000,
      offers: [offer('of1', 'oem', 13500, falcon, 0, { brand: 'HONDA' }), offer('of2', 'aftermarket', 8500, oasis, 0, { brand: 'BREMBO', note: 'last price' }), offer('of3', 'aftermarket', 7800, alq, 1, { brand: 'KASHIYAMA' }), offer('of4', 'used', undefined, shj, undefined, { na: true })],
    });
    ids.pads = pads.id;
    ids.padsWork = pi.find((i) => /PADS REPLACEMENT/.test(i.titleEn)).id;
    ids.skim = pi.find((i) => /SKIMMING/.test(i.titleEn)).id;
    await set(price, { asks: [
      { id: 'ask1', supplierId: falcon.id, phone: '971501110021', at: new Date(now - 50 * 60e3).toISOString(), items: [pads.id], text: 'Honda Accord 2017\nVIN: 1HGCR2F53HA027719\n\n1. FRONT BRAKE PADS', via: 'server', replies: [{ id: 'false_1@c.us_of1', at: new Date(now - 31 * 60e3).toISOString(), text: 'Genuine 135 available', lines: 1 }] },
      { id: 'ask2', supplierId: oasis.id, phone: '971501110022', at: new Date(now - 50 * 60e3).toISOString(), items: [pads.id], text: 'Honda Accord 2017\nVIN: 1HGCR2F53HA027719\n\n1. FRONT BRAKE PADS', via: 'server', replies: [{ id: 'false_1@c.us_of2', at: new Date(now - 24 * 60e3).toISOString(), text: 'BREMBO 85 last price', lines: 1 }] },
      { id: 'ask3', supplierId: alq.id, phone: '97143334455', at: new Date(now - 50 * 60e3).toISOString(), items: [pads.id], text: '1. FRONT BRAKE PADS', via: 'server', replies: [{ id: 'false_1@c.us_of3', at: new Date(now - 40 * 60e3).toISOString(), text: 'Kashiyama 78, tomorrow', lines: 1 }] },
      { id: 'ask4', supplierId: shj.id, phone: '97165556677', at: new Date(now - 50 * 60e3).toISOString(), items: [pads.id], text: '1. FRONT BRAKE PADS', via: 'server', replies: [{ id: 'false_1@c.us_of4', at: new Date(now - 45 * 60e3).toISOString(), text: 'Not available', lines: 1 }] },
    ] });
    /* what the garage bought before: papers of the sellers and their prices */
    const { savePhoto } = await import('/src/services/media.ts').catch(() => ({}));
    void savePhoto;
    const old = [
      ['pp1', falcon, 'Honda', 'Accord', 'FRONT BRAKE PADS', 13200, 'oem', 'HONDA', 62, '87741'],
      ['pp2', alq, 'Honda', 'Accord', 'FRONT BRAKE PADS', 7500, 'aftermarket', 'KASHIYAMA', 118, '3902'],
      ['pp3', oasis, 'Honda', 'Civic', 'FRONT BRAKE PADS', 9000, 'aftermarket', 'BREMBO', 23, '1187'],
      ['pp4', falcon, 'Nissan', 'Altima', 'A/C COMPRESSOR', 68000, 'oem', undefined, 44, '87902'],
      ['pp5', oasis, 'Nissan', 'Altima', 'A/C COMPRESSOR', 41000, 'aftermarket', 'DENSO', 95, '1102'],
      ['pp6', alq, 'Nissan', 'Sentra', 'A/C COMPRESSOR', 39000, 'aftermarket', undefined, 130, '3811'],
    ];
    for (const [id, seller, make, model, name, fils, kind, brand, days, no] of old) {
      const date = shiftDay(dubaiDate(), -days);
      const m = await import('/src/services/media.ts');
      const media = await (m.addMedia ?? m.saveMedia ?? (async () => null))({ blob: await paper(seller.name.toUpperCase(), [[name, 1, (fils / 100).toFixed(2)]], ((fils * 1.05) / 100).toFixed(2), no), kind: 'receipt', ownerType: 'paper', ownerId: id }).catch(() => null);
      await db.papers.put({ id, hash: 'h' + id, mediaId: media?.id ?? 'none', state: 'done', by: 'ai', supplierId: seller.id, vendor: seller.name, invoiceNo: no, date, dateSure: true, totalFils: Math.round(fils * 1.05), vatFils: Math.round(fils * 0.05), kind: 'parts', make, model, lines: [], adds: true, v: 99, createdAt: date + 'T09:00:00.000Z', updatedAt: date + 'T09:00:00.000Z' });
      await db.priceBook.put({ id: 'paper:' + id, part: name, make, model, supplierId: seller.id, costFils: fils, kind, ...(brand ? { brand } : {}), via: 'paper', at: date + 'T09:00:00.000Z', orderId: '', itemId: '', name, paper: id, invoiceNo: no, qty: 1, updatedAt: date + 'T09:00:00.000Z' });
    }

    /* ---- the demo's others */
    await set(by(355), { mechanicIds: [m2.id], mechanicId: m2.id });

    /* ---- a car just looked at: no lines yet; it was here three months ago and its owner said no to two things */
    const was = await hours(24 * 96, () => orders.checkIn({ plate: { emirate: 'DXB', code: 'F', number: '20417' }, make: 'Toyota', model: 'Corolla', year: 2019, name: 'Sara Ali', phone: '050 220 4170', docLanguage: 'en', complaint: 'Service', arrivedNow: true }));
    await hours(24 * 96 - 1, async () => {
      await est.addItem(was.id, { kind: 'part', block: 'A', titleEn: 'REAR BRAKE PADS', unitPriceFils: 18000 });
      await est.addItem(was.id, { kind: 'part', block: 'A', titleEn: 'REAR WHEEL BEARING LEFT', unitPriceFils: 26000 });
      await est.addItem(was.id, { kind: 'part', block: 'A', titleEn: 'CABIN FILTER', unitPriceFils: 4500 });
      const { db: d2 } = { db };
      const lines = await d2.items.where('orderId').equals(was.id).toArray();
      await est.sendVersion(was.id, { via: 'whatsapp' });
      await flow.answerLines(lines.filter((i) => /CABIN/.test(i.titleEn)).map((i) => i.id), 'approve');
      await flow.answerLines(lines.filter((i) => !/CABIN/.test(i.titleEn)).map((i) => i.id), 'decline');
      const money = await import('/src/services/money.ts');
      const inv = await money.quickInvoice(was.id);
      await money.addPayment(was.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
      await db.orders.update(was.id, { stage: 'closed', mileageKm: 61200, deliveredAt: new Date(Date.now() - 95 * 864e5).toISOString() });
    });
    const look = await hours(0.6, () => orders.checkIn({ vehicleId: was.vehicleId, docLanguage: 'en', complaint: 'Shakes at 100 km/h, noise from the rear left wheel', arrivedNow: true }));
    await set(look, { mechanicIds: [m1.id], mechanicId: m1.id });

    /* ---- a big quote in groups: the Land Cruiser */
    const lc = await hours(6, () => orders.checkIn({ plate: { emirate: 'DXB', code: 'M', number: '8045' }, make: 'Toyota', model: 'Land Cruiser', year: 2017, vin: 'JTMHY7AJ5H4012088', name: 'Khalid Mansour', phone: '050 804 5080', docLanguage: 'en', complaint: 'Oil leak from the engine, check before a long trip', arrivedNow: true }));
    await set(lc, { mechanicIds: [m1.id], mechanicId: m1.id });
    await hours(5, async () => {
      for (const [k, kind, titleEn, fils, cost, s, qty] of [['cover', 'part', 'VALVE COVER GASKET', 24000, 17500, falcon, 1], ['pump', 'part', 'WATER PUMP', 52000, 39000, falcon, 1], ['belt', 'part', 'DRIVE BELT', 16000, 11500, oasis, 1], ['cool', 'part', 'COOLANT', 6000, 4000, alq, 2]]) {
        const it = await est.addItem(lc.id, { kind, block: 'A', titleEn, unitPriceFils: fils, costPriceFils: cost, supplierId: s.id, qty });
        ids[k] = it.id;
      }
      ids.lcLabour = (await est.addItem(lc.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', unitPriceFils: 45000 })).id;
    });

    /* ---- a request from the chat with parts that have no price */
    const miss = await hours(2.2, () => orders.checkIn({ plate: { emirate: 'SHJ', code: '2', number: '61930' }, make: 'Nissan', model: 'Altima', year: 2018, vin: '1N4AL3AP8JC120846', name: 'Yousef Karim', phone: '055 619 3000', docLanguage: 'en', complaint: 'A/C not cooling, noise when the compressor starts', arrivedNow: true }));
    await hours(2, async () => {
      ids.comp = (await est.addItem(miss.id, { kind: 'part', block: 'A', titleEn: 'A/C COMPRESSOR', unitPriceFils: 0, supplierId: falcon.id })).id;
      ids.valve = (await est.addItem(miss.id, { kind: 'part', block: 'A', titleEn: 'EXPANSION VALVE', unitPriceFils: 0 })).id;
      ids.gas = (await est.addItem(miss.id, { kind: 'labor', block: 'A', titleEn: 'A/C GAS REFILL', unitPriceFils: 18000 })).id;
      ids.missLabour = (await est.addItem(miss.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', unitPriceFils: 40000 })).id;
    });

    return { work: work.id, price: price.id, wait: by(355).id, ready: by(352).id, belt: by(354).id, booked: by(357).id, debt: by(351).id, closed: by(350).id, look: look.id, lc: lc.id, miss: miss.id, ids, sup: { falcon: falcon.id, oasis: oasis.id, alq: alq.id, shj: shj.id, align: align?.id } };
  });
