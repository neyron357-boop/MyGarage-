/* The made-up garage of «Клиенты, склад, настройки»: customers with their past visits, batteries, papers, a shelf, the shops. Every name, number and sum is invented. */
module.exports = async function rich(p) {
  p.page.setDefaultTimeout(9000);
  const ids = await p.page.evaluate(async () => {
    localStorage.setItem('mygarage.swipeHint', '1');
    const { db, uid } = await import('/src/db/db.ts');
    const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
    const { runAt, nowIso, dubaiDate, addDays } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { createCustomer, createVehicle, updateCustomer } = await import('/src/services/customers.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { quickInvoice, addPayment, createDebt } = await import('/src/services/money.ts');
    const parts = await import('/src/services/parts.ts');
    const { setJobDriver } = await import('/src/services/drivers.ts');
    const { keepDoc } = await import('/src/services/clientDocs.ts');
    const { addCardPhotos, cardForLine, saveWarranty } = await import('/src/services/warranties.ts');
    const { addStockPart, takeFromStock } = await import('/src/services/stock.ts');
    const { addShelfProduct, countShelf, restockShelf } = await import('/src/services/shelf.ts');
    const { demoSignature } = await import('/src/services/demoPhotos.ts');
    const { addMedia } = await import('/src/services/media.ts');
    const today = dubaiDate();
    const D = (n) => addDays(today, n).slice(0, 10);
    const when = (ago, hm) => new Date(`${D(-ago)}T${hm}:00+04:00`).toISOString();
    const at = (ago, hm, fn) => runAt(when(ago, hm), fn);
    const aed = (x) => Math.round(x * 100);
    const plate = (emirate, code, number) => ({ emirate, code, number });
    const ids = {};
    const canvas = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d')]; };
    const jpg = (c) => c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    /** A paper on a table: a coloured head, its rows. */
    const paper = async (head, color, title, rows, { stamp, land } = {}) => {
      const [w, h] = land ? [1200, 780] : [1000, 1360];
      const [c, g] = canvas(w, h);
      g.fillStyle = '#a9a396'; g.fillRect(0, 0, w, h);
      g.save(); g.translate(w / 2, h / 2); g.rotate(-0.01); g.translate(-w / 2, -h / 2);
      g.fillStyle = '#fbfaf6'; g.beginPath(); g.roundRect(44, 38, w - 88, h - 76, land ? 30 : 6); g.fill();
      g.fillStyle = color; g.fillRect(44, land ? 92 : 38, w - 88, land ? 84 : 140); g.fillStyle = '#fff'; g.font = `bold ${land ? 38 : 44}px Arial`; g.fillText(head, 84, land ? 148 : 122);
      g.fillStyle = '#1d2228'; g.font = 'bold 34px Arial'; g.fillText(title, 84, land ? 232 : 250);
      rows.forEach(([a, x], i) => { const y = (land ? 300 : 330) + i * (land ? 62 : 74); g.fillStyle = '#6a7077'; g.font = '28px Arial'; g.fillText(a, 84, y); g.fillStyle = '#1d2228'; g.font = 'bold 30px Arial'; g.fillText(x, land ? 440 : 420, y); g.fillStyle = '#e2dfd6'; g.fillRect(84, y + 18, w - 168, 2); });
      if (stamp) { g.strokeStyle = '#2c57a5'; g.lineWidth = 7; g.beginPath(); g.ellipse(w - 250, h - 210, 150, 76, -0.16, 0, 7); g.stroke(); g.fillStyle = '#2c57a5'; g.font = 'bold 40px Arial'; g.textAlign = 'center'; g.fillText(stamp, w - 250, h - 196); }
      g.restore();
      return jpg(c);
    };
    const file = async (b, name) => new File([await b], name, { type: 'image/jpeg' });
    /** The battery shop's warranty card. */
    const card = async (shop, code, pl, date, months) => {
      const [c, g] = canvas(1200, 780);
      g.fillStyle = '#8d8478'; g.fillRect(0, 0, 1200, 780);
      g.save(); g.translate(600, 390); g.rotate(0.018); g.translate(-600, -390);
      g.fillStyle = '#fff6d6'; g.beginPath(); g.roundRect(70, 60, 1060, 660, 18); g.fill();
      g.fillStyle = '#c8202f'; g.fillRect(70, 60, 1060, 130); g.fillStyle = '#fff'; g.font = 'bold 56px Arial'; g.fillText(shop, 110, 146);
      g.fillStyle = '#c8202f'; g.font = 'bold 38px Arial'; g.fillText('BATTERY WARRANTY CARD', 110, 256);
      [['Code', code], ['Plate No.', pl], ['Date', date], ['Warranty', `${months} months`]].forEach(([a, x], i) => { g.fillStyle = '#6d5f3a'; g.font = '32px Arial'; g.fillText(a, 110, 340 + i * 84); g.fillStyle = '#1c3f94'; g.font = 'italic 42px Georgia'; g.fillText(x, 360, 340 + i * 84); g.fillStyle = '#d8c68d'; g.fillRect(340, 354 + i * 84, 640, 3); });
      g.restore();
      return jpg(c);
    };
    const partPic = async (what) => {
      const [c, g] = canvas(1000, 1000);
      const bg = g.createLinearGradient(0, 0, 1000, 1000); bg.addColorStop(0, '#c3bcae'); bg.addColorStop(1, '#918a7e'); g.fillStyle = bg; g.fillRect(0, 0, 1000, 1000);
      const lin = (x0, x1, cs) => { const l = g.createLinearGradient(x0, 0, x1, 0); cs.forEach((k, i) => l.addColorStop(i / (cs.length - 1), k)); return l; };
      g.translate(500, 500); g.rotate(what === 'shock' ? 0.8 : -0.12); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 46; g.shadowOffsetY = 24;
      if (what === 'shock') { g.fillStyle = lin(-26, 26, ['#6d737a', '#f4f6f7', '#7b8187']); g.fillRect(-26, -430, 52, 420); g.fillStyle = lin(-80, 80, ['#0d0f11', '#4a5158', '#1a1d20', '#0d0f11']); g.beginPath(); g.roundRect(-80, -90, 160, 470, 26); g.fill(); g.fillStyle = '#d9342b'; g.fillRect(-80, 60, 160, 110); }
      else if (what === 'lamp') { g.fillStyle = '#23272c'; g.beginPath(); g.roundRect(-360, -170, 720, 340, 120); g.fill(); g.shadowColor = 'transparent'; g.fillStyle = lin(-320, 320, ['#e9eef3', '#aebbc7', '#f7fafc', '#94a3b1']); g.beginPath(); g.roundRect(-326, -138, 652, 276, 100); g.fill(); for (const x of [-170, 40]) { g.fillStyle = '#33393f'; g.beginPath(); g.arc(x, 0, 92, 0, 7); g.fill(); g.fillStyle = '#dfe8ef'; g.beginPath(); g.arc(x, 0, 62, 0, 7); g.fill(); } }
      else { for (const [x, y] of [[-190, -170], [190, -170], [-190, 190], [190, 190]]) { g.fillStyle = '#2d3135'; g.beginPath(); g.roundRect(x - 160, y - 100, 320, 210, 46); g.fill(); g.fillStyle = '#6f5a49'; g.beginPath(); g.roundRect(x - 124, y - 70, 248, 146, 30); g.fill(); } }
      return jpg(c);
    };

    await muteLocalWrites(async () => {
      const cs = await db.customers.toArray();
      const who = (n) => cs.find((c) => c.name === n);
      const [ahmed, ivan, omar, anna, rahul, fatima] = ['Ahmed Al Mansoori', 'Иван Петров', 'Omar Khalid', 'Анна Смирнова', 'Rahul Mehta', 'Fatima Hassan'].map(who);
      const cars = await db.vehicles.toArray();
      const carOf = (c) => cars.find((v) => v.customerId === c.id);
      const [camry, patrol, hilux, sportage, accord, rx] = [ahmed, ivan, omar, anna, rahul, fatima].map(carOf);
      Object.assign(ids, { ahmed: ahmed.id, ivan: ivan.id, omar: omar.id, anna: anna.id, camry: camry.id, patrol: patrol.id, hilux: hilux.id });
      const man = (ago, o) => at(ago, '10:00', () => createCustomer({ preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual', source: 'other', ...o }));
      const car = (c, pl, make, model, year, color, x = {}) => createVehicle(c.id, { plate: pl, make, model, year, color, ...x });
      // the people of the list
      const palm = await man(260, { name: 'Yusuf Rahman', phone: '052 610 4477', type: 'company', companyName: 'Blue Palm Rent a Car', trn: '100555000100003', address: 'Al Barsha 1, Dubai', email: 'fleet@bluepalm.example', source: 'referral', notes: 'Машины привозят водители. Счёт — раз в месяц' });
      ids.palm = palm.id;
      const altima = await car(palm, plate('DXB', 'M', '30966'), 'Nissan', 'Altima', 2023, 'Black', { vin: '1N4BL4DV9PN000966' });
      const corolla = await car(palm, plate('DXB', 'M', '30971'), 'Toyota', 'Corolla', 2022, 'White');
      const sunny = await car(palm, plate('DXB', 'M', '30984'), 'Nissan', 'Sunny', 2021, 'Silver');
      const k5 = await car(palm, plate('DXB', 'M', '31002'), 'Kia', 'K5', 2022, 'Red');
      Object.assign(ids, { altima: altima.id, corolla: corolla.id, sunny: sunny.id, k5: k5.id });
      const karimov = await man(200, { name: 'Рашид Каримов', phone: '058 120 7745', docLanguage: 'ru', source: 'referral' });
      const pajero = await car(karimov, plate('AJM', 'C', '2204'), 'Mitsubishi', 'Pajero', 2015, 'White');
      const james = await man(150, { name: 'James Carter', phone: '052 903 4471', source: 'google_maps' });
      const explorer = await car(james, plate('DXB', 'T', '21760'), 'Ford', 'Explorer', 2018, 'Blue');
      const noura = await man(120, { name: 'Noura Saeed', phone: '056 240 1188', source: 'social' });
      await car(noura, plate('DXB', 'J', '71463'), 'Hyundai', 'Tucson', 2020, 'Grey');
      const sanjay = await man(90, { name: 'Sanjay Menon', phone: '055 730 2219', source: 'signage' });
      const pathfinder = await car(sanjay, plate('DXB', 'Q', '15830'), 'Nissan', 'Pathfinder', 2018, 'Brown');
      const mariam = await man(60, { name: 'Mariam Al Hashimi', phone: '050 662 7710', source: 'repeat' });
      const lc = await car(mariam, plate('DXB', 'D', '4471'), 'Toyota', 'Land Cruiser', 2023, 'White');
      // a second car of Ahmed's
      const lx = await car(ahmed, plate('DXB', 'F', '61044'), 'Lexus', 'LX', 2020, 'Black', { vin: 'JTJHY7AX5L4061044', regExpires: D(19) });
      ids.lx = lx.id;
      await db.vehicles.update(camry.id, { regExpires: D(148) });

      // ---- the past visits
      let no = 214;
      const visit = async (ago, hm, v, complaint, km, lines, { pay = 'cash', due, driver } = {}) => {
        const o = await at(ago, hm, () => checkIn({ vehicleId: v.id, name: '', phone: '', docLanguage: 'en', complaint, arrivedNow: true }));
        await db.orders.update(o.id, { number: no++, mileageKm: km });
        const end = hm.replace(/^(\d+)/, (h) => String(Number(h) + 3).padStart(2, '0'));
        const made = await at(ago, end, async () => {
          const list = [];
          for (const [t, s, k, cost, x] of lines) list.push(await addItem(o.id, { kind: k ?? 'part', block: 'A', titleEn: t, unitPriceFils: aed(s), ...(cost ? { costPriceFils: aed(cost) } : {}), ...x }));
          if (driver) await setJobDriver(o.id, driver);
          const i = await quickInvoice(o.id);
          if (due) await createDebt(o.id, i.totalFils, D(due), await demoSignature(4));
          else await addPayment(o.id, { kind: 'payment', method: pay, amountFils: i.totalFils });
          await db.orders.update(o.id, { stage: due ? 'delivered' : 'closed', deliveredAt: nowIso(), ...(due ? {} : { closedAt: nowIso() }), stageChangedAt: nowIso() });
          return list;
        });
        return { id: o.id, lines: made };
      };
      const labour = (s) => ['LABOUR CHARGE', s, 'labor'];
      const quoz = (await db.suppliers.toArray()).find((s) => s.name === 'Al Quoz Auto Parts');
      const sharjah = (await db.suppliers.toArray()).find((s) => s.name === 'Sharjah Spares Market');
      // the shops: seven more
      const shop = (o) => at(120, '09:00', () => parts.saveSupplier(o));
      const map = 'https://maps.google.com/?q=';
      const falcon = await shop({ name: 'Blue Falcon Auto Parts', phone: '+971501110021', makes: ['Nissan', 'Infiniti'], parts: 'engine, suspension', condition: 'new', reliability: 5, address: 'Industrial Area 11, Sharjah', locationUrl: map + 'Sharjah+Industrial+Area+11', origins: ['jp'], mark: 'good' });
      const oasis = await shop({ name: 'Oasis Spare Parts', phone: '+971501110022', makes: ['Toyota', 'Lexus', 'Honda'], parts: 'brakes, filters', condition: 'new', reliability: 4, address: 'Al Quoz Industrial Area 3, Dubai', locationUrl: map + 'Al+Quoz+3', origins: ['jp'] });
      const seoul = await shop({ name: 'Seoul Parts Trading', phone: '+971501110024', makes: ['Hyundai', 'Kia', 'Genesis'], parts: 'body, electrics', condition: 'both', reliability: 4, address: 'Industrial Area 6, Sharjah', origins: ['kr'] });
      const euro = await shop({ name: 'Euro Line Used Spares', phone: '+971501110025', makes: ['BMW', 'Mercedes-Benz', 'Audi'], parts: 'used engines, gearboxes', condition: 'used', reliability: 3, address: 'Mussafah M-12, Abu Dhabi', origins: ['de'], cashOnly: D(-34) });
      const noor = await shop({ name: 'Noor Radiators', phone: '+971506113380', parts: 'radiators, hoses', condition: 'new', reliability: 5, address: 'Al Quoz Industrial Area 1, Dubai' });
      const align = await shop({ name: 'Star Alignment', phone: '+971559024471', service: true, parts: 'wheel alignment, balancing', reliability: 5, address: 'Al Quoz Industrial Area 4, Dubai' });
      const paint = await shop({ name: 'Palm Paint & Body', phone: '+971501110027', service: true, parts: 'painting, dent repair', reliability: 4, address: 'Industrial Area 17, Sharjah' });
      const power = await shop({ name: 'Desert Power Batteries', phone: '+971501110028', parts: 'batteries', condition: 'new', reliability: 4, address: 'Ras Al Khor, Dubai' });
      await db.suppliers.update(quoz.id, { address: 'Al Quoz Industrial Area 3, Dubai', makes: ['Toyota', 'Nissan', 'Lexus'], parts: 'engine, brakes, suspension', condition: 'new', reliability: 5, origins: ['jp'], whatsapp: '+971501110020', waBy: 'hand' });
      await db.suppliers.update(sharjah.id, { address: 'Industrial Area 5, Sharjah', parts: 'used parts', condition: 'used', reliability: 3 });
      Object.assign(ids, { quoz: quoz.id, falcon: falcon.id, oasis: oasis.id, euro: euro.id, power: power.id });
      const from = (s) => ({ supplierId: s.id });

      const bilal = { name: 'Bilal Aslam', phone: '052 700 1144' }, sunil = { name: 'Sunil Thapa', phone: '055 318 7720' };
      await visit(196, '10:00', altima, 'Service', 38200, [['ENGINE OIL 0W-20', 190, 'part', 120, from(oasis)], ['OIL FILTER', 35, 'part', 18, from(oasis)], labour(90)], { pay: 'transfer', driver: bilal });
      await visit(188, '11:00', corolla, 'Service', 51400, [['ENGINE OIL 0W-20', 190, 'part', 120, from(oasis)], ['OIL FILTER', 35, 'part', 18, from(oasis)], ['CABIN FILTER', 60, 'part', 30, from(oasis)], labour(90)], { pay: 'transfer', driver: sunil });
      await visit(181, '10:30', sunny, 'Service, front brakes', 66900, [['ENGINE OIL 5W-30', 165, 'part', 100, from(quoz)], ['OIL FILTER', 35, 'part', 18, from(quoz)], ['FRONT BRAKE PADS', 210, 'part', 140, from(quoz)], labour(180)], { pay: 'transfer', driver: bilal });
      await visit(176, '15:00', k5, 'Service', 44100, [['ENGINE OIL 5W-30', 165, 'part', 100, from(seoul)], ['OIL FILTER', 35, 'part', 18, from(seoul)], labour(80)], { pay: 'transfer', driver: sunil });
      await visit(371, '10:00', camry, 'Annual service', 41900, [['ENGINE OIL 5W-30', 165, 'part', 100, from(oasis)], ['OIL FILTER', 35, 'part', 18, from(oasis)], ['FRONT BRAKE PADS', 220, 'part', 140, from(oasis)], labour(180)], { pay: 'cash' });
      const oldCamry = await visit(184, '10:00', camry, 'Oil service, A/C weak', 51300, [['ENGINE OIL 5W-30', 165, 'part', 100, from(oasis)], ['OIL FILTER', 35, 'part', 18, from(oasis)], ['A/C GAS R134A', 180, 'part', 90, from(noor)], labour(120)], { pay: 'card' });
      ids.oldCamry = oldCamry.id;
      await visit(205, '12:00', lx, 'Service', 61200, [['ENGINE OIL 5W-30', 320, 'part', 210, from(oasis)], ['OIL FILTER', 85, 'part', 45, from(oasis)], ['SPARK PLUG', 480, 'part', 300, from(oasis)], labour(250)], { pay: 'card' });
      await visit(178, '09:30', pajero, 'Масло, развал', 142800, [['ENGINE OIL 10W-40', 150, 'part', 90, from(quoz)], ['OIL FILTER', 30, 'part', 15, from(quoz)], ['WHEEL ALIGNMENT', 100, 'labor', 60, from(align)], labour(80)], { pay: 'cash' });
      await visit(174, '10:00', explorer, 'Suspension', 98100, [['LOWER CONTROL ARM', 540, 'part', 350, from(sharjah)], ['ENGINE OIL 5W-20', 180, 'part', 110, from(quoz)], labour(260)], { pay: 'card' });
      await visit(58, '10:00', lc, 'Service', 21800, [['ENGINE OIL 0W-20', 280, 'part', 180, from(quoz)], ['OIL FILTER', 60, 'part', 35, from(quoz)], labour(120)], { pay: 'card' });
      await visit(40, '10:00', pathfinder, 'Overheats', 118300, [['RADIATOR', 620, 'part', 380, from(noor)], ['COOLANT 4L', 60, 'part', 30, from(noor)], labour(250)], { pay: 'transfer' });

      // ---- the batteries
      const bat = async (ago, v, km, name, code, brand, size, months, sum, cost, pic, seller = power, x = { pay: 'cash' }) => {
        const o = await visit(ago, '11:00', v, 'Battery', km, [[name, sum, 'part', cost, from(seller)], labour(40)], x);
        if (!code) return o;
        const w = await at(ago, '14:00', () => cardForLine(o.lines[0].id));
        await saveWarranty(w.id, { code, brand, size, ...(months ? { months } : {}) });
        if (pic) await addCardPhotos(w.id, [await card('DESERT POWER', code, `${v.plate.code} ${v.plate.number}`, D(-ago).split('-').reverse().join('/'), months)]);
        return { ...o, w: w.id };
      };
      ids.battery = (await bat(9, sportage, 71400, 'BATTERY 75AH DIN', 'DP-20418', 'AC DELCO', 'DIN75', 12, 420, 310, true)).w;
      await bat(345, patrol, 141200, 'BATTERY 100AH', 'DP-18837', 'VARTA', '100AH', 12, 620, 460, true);
      const claimed = await bat(212, sunny, 65600, 'BATTERY 60AH', 'DP-19260', 'AMARON', 'NS60', 18, 340, 240, true);
      await db.warranties.update(claimed.w, { claims: [{ at: when(2, '16:00'), result: 'sent', note: 'Не держит заряд' }] });
      await bat(131, corolla, 53900, 'BATTERY 55AH', 'DP-19871', 'AMARON', 'NS60L', 18, 320, 230, true);
      await bat(402, explorer, 84100, 'BATTERY 80AH', 'DP-18211', 'VARTA', 'DIN80', 12, 540, 400, false);
      await bat(430, pajero, 131900, 'BATTERY 70AH', 'DP-17904', 'AC DELCO', '70AH', 12, 390, 280, false);
      await bat(3, k5, 50900, 'BATTERY 70AH EFB', undefined, '', '', 0, 460, 340, false, power, { due: 21 });

      // ---- the customers' papers
      const doc = async (o, pics) => keepDoc({ add: await Promise.all(pics), drop: [], ...o });
      ids.doc = (await at(6, '12:00', async () => doc({ customerId: ahmed.id, vehicleId: lx.id, kind: 'insurance', title: 'ORIENT · COMPREHENSIVE', until: D(19) }, [file(paper('ORIENT INSURANCE', '#0d5c63', 'MOTOR POLICY', [['Policy No.', 'P-2041-88213'], ['Insured', 'AHMED AL MANSOORI'], ['Vehicle', 'LEXUS LX 2020'], ['Plate', 'DUBAI F 61044'], ['Valid until', D(19).split('-').reverse().join('/')], ['Type', 'Comprehensive']], { stamp: 'PAID' }), 'policy.jpg'), file(paper('ORIENT INSURANCE', '#0d5c63', 'TERMS AND CONDITIONS', [['1', 'Own damage covered'], ['2', 'Agency repair'], ['3', 'Roadside assistance']]), 'policy-2.jpg')]))).id;
      await at(5, '12:00', async () => doc({ customerId: ahmed.id, vehicleId: camry.id, kind: 'registration', title: 'MULKIYA', until: D(148) }, [file(paper('VEHICLE LICENSE', '#3c6e52', 'UNITED ARAB EMIRATES', [['Traffic Plate No.', 'A 12345'], ['Place of Issue', 'Dubai'], ['Model', 'TOYOTA CAMRY 2018'], ['Exp. Date', D(148).split('-').reverse().join('/')]], { land: true }), 'mulkiya.jpg')]));
      await at(14, '12:00', async () => doc({ customerId: palm.id, vehicleId: sunny.id, kind: 'passing', title: 'TASJEEL · PASSED', until: D(8) }, [file(paper('VEHICLE TEST CERTIFICATE', '#22577a', 'RESULT: PASSED', [['Plate', 'DUBAI M 30984'], ['Vehicle', 'NISSAN SUNNY 2021'], ['Brakes', 'OK'], ['Emission', 'OK'], ['Lights', 'OK']], { stamp: 'PASSED' }), 'passing.jpg')]));
      await at(16, '12:00', async () => doc({ customerId: palm.id, vehicleId: altima.id, kind: 'insurance', title: 'FLEET POLICY 2026', until: D(96) }, [file(paper('GULF UNION INSURANCE', '#5b3a8c', 'FLEET POLICY', [['Insured', 'BLUE PALM RENT A CAR'], ['Vehicles', '4'], ['Valid until', D(96).split('-').reverse().join('/')]], { stamp: 'PAID' }), 'fleet.jpg')]));
      await at(30, '12:00', async () => doc({ customerId: ivan.id, vehicleId: patrol.id, kind: 'passing', title: 'SHAMIL · PASSED', until: D(-4) }, [file(paper('VEHICLE TEST CERTIFICATE', '#22577a', 'RESULT: PASSED', [['Vehicle', 'NISSAN PATROL 2016'], ['Brakes', 'OK'], ['Emission', 'OK']], { stamp: 'PASSED' }), 'passing-2.jpg')]));
      await at(33, '12:00', async () => doc({ customerId: ivan.id, kind: 'licence', title: '', until: D(610) }, [file(paper('DRIVING LICENSE', '#8a3324', 'UNITED ARAB EMIRATES', [['Name', 'IVAN PETROV'], ['License No.', '2841170'], ['Place of Issue', 'Dubai']], { land: true }), 'licence.jpg')]));
      await at(41, '12:00', async () => doc({ customerId: karimov.id, kind: 'emiratesId' }, [file(paper('RESIDENT IDENTITY CARD', '#7a6a2f', 'UNITED ARAB EMIRATES', [['Name', 'RASHID KARIMOV'], ['Nationality', 'Tajikistan']], { land: true }), 'id.jpg')]));

      // ---- the shelf that never ends: oils, fluids, filters
      const S = async (o, n) => { const x = await at(40, '09:00', () => addShelfProduct(o)); await at(38, '10:00', () => countShelf(x.id, n)); return x; };
      const oil = await S({ name: 'HAVOLINE 5W-30 4L', role: 'engineOil', brand: 'HAVOLINE', grade: '5W-30', packL: 4, costFils: 2100, place: 'Полка 1' }, 44);
      const oil20 = await S({ name: 'TOYOTA 0W-20 4L', role: 'engineOil', brand: 'TOYOTA', grade: '0W-20', packL: 4, costFils: 2600, minQty: 12, place: 'Полка 1' }, 8);
      await S({ name: 'SHELL HELIX 10W-40 4L', role: 'engineOil', brand: 'SHELL', grade: '10W-40', packL: 4, costFils: 1700, place: 'Полка 1' }, 28);
      await S({ name: 'TOYOTA ATF WS 4L', role: 'gearOil', brand: 'TOYOTA', packL: 4, costFils: 3400, place: 'Полка 2' }, 16);
      await S({ name: 'COOLANT GREEN 5L', role: 'coolant', brand: 'PRESTONE', packL: 5, costFils: 700, place: 'Полка 2' }, 25);
      await S({ name: 'BRAKE FLUID DOT4 1L', role: 'brakeFluid', brand: 'BOSCH', packL: 1, costFils: 1800, minQty: 6, place: 'Полка 2' }, 3);
      const f1 = await S({ name: 'OIL FILTER TOYOTA', role: 'oilFilter', brand: 'TOYOTA', partNumber: '90915-YZZD4', make: 'Toyota', costFils: 1800, place: 'Полка 3' }, 9);
      await S({ name: 'OIL FILTER NISSAN', role: 'oilFilter', brand: 'NISSAN', partNumber: '15208-65F0E', make: 'Nissan', costFils: 1700, minQty: 4, place: 'Полка 3' }, 2);
      await S({ name: 'CABIN FILTER CAMRY', role: 'cabinFilter', brand: 'DENSO', partNumber: '87139-06080', make: 'Toyota', model: 'Camry', costFils: 2500, place: 'Полка 3' }, 5);
      await S({ name: 'AIR FILTER ALTIMA', role: 'airFilter', brand: 'SAKURA', partNumber: 'A-1868', make: 'Nissan', model: 'Altima', costFils: 2200, place: 'Полка 3' }, 3);
      await at(12, '11:00', () => restockShelf(oil.id, 16, { costFils: 2050 }));
      await at(3, '18:00', () => countShelf(oil.id, 56));
      Object.assign(ids, { oil: oil.id, oil20: oil20.id, oilFilter: f1.id });
      // ---- own parts
      const pic = async (id, what) => (await import('/src/services/stock.ts')).saveStockPhotos(id, [new File([await partPic(what)], what + '.jpg', { type: 'image/jpeg' })]);
      const own = (ago, o) => at(ago, '16:00', () => addStockPart(o));
      const pads = await own(21, { name: 'FRONT BRAKE PADS', make: 'Honda', model: 'Accord', kind: 'aftermarket', brand: 'BREMBO', partNumber: 'P28072', qty: 1, costFils: 8500, place: 'Полка 4', supplierId: oasis.id });
      const shock = await own(33, { name: 'REAR SHOCK ABSORBER', make: 'Toyota', model: 'Hilux', kind: 'aftermarket', brand: 'KYB', qty: 2, costFils: 14500, place: 'Склад', supplierId: quoz.id });
      const lamp = await own(47, { name: 'HEADLIGHT LEFT', make: 'Nissan', model: 'Patrol', kind: 'used', qty: 1, costFils: 32000, place: 'Склад' });
      await own(52, { name: 'ALTERNATOR 12V 120A', make: 'Honda', model: 'Civic', kind: 'oem', brand: 'DENSO', partNumber: '31100-5BA-A01', qty: 1, costFils: 52000, place: 'Полка 4', supplierId: oasis.id });
      await own(64, { name: 'DRIVE BELT 6PK2100', kind: 'aftermarket', brand: 'GATES', qty: 3, costFils: 3500, place: 'Полка 4' });
      await pic(pads.id, 'pads'); await pic(shock.id, 'shock'); await pic(lamp.id, 'lamp');
      Object.assign(ids, { pads: pads.id, shock: shock.id });

      // ---- what goes back to the shops
      const all = await db.orders.toArray();
      const spItem = (await db.items.toArray()).find((i) => i.titleEn === 'LOWER CONTROL ARM');
      const rad = (await db.items.toArray()).find((i) => i.titleEn === 'RADIATOR');
      await at(4, '12:00', () => parts.createReturn(spItem.id, { reason: 'Не подошла: левая вместо правой', expectedRefundFils: 35000, refundType: 'money' }));
      await at(8, '12:00', () => parts.createReturn(rad.id, { reason: 'Брак: течёт по шву', expectedRefundFils: 38000, refundType: 'replacement' }));
      await db.items.update(spItem.id, { procurementStatus: 'returned' });
      void all;

      // ---- the prices the shops said
      const pr = [
        ['FRONT BRAKE PADS', 'Honda', 'Accord', 2017, [[falcon, 135, 'oem', 'HONDA', 1], [oasis, 85, 'aftermarket', 'BREMBO', 1], [quoz, 78, 'aftermarket', 'KASHIYAMA', 2]]],
        ['FRONT BRAKE PADS', 'Toyota', 'Camry', 2018, [[oasis, 210, 'oem', 'TOYOTA', 9], [quoz, 140, 'aftermarket', 'BREMBO', 9]]],
        ['A/C COMPRESSOR', 'Nissan', 'Altima', 2018, [[falcon, 680, 'oem', '', 12], [quoz, 410, 'aftermarket', 'DENSO', 12], [sharjah, 250, 'used', '', 13]]],
        ['FRONT SHOCK ABSORBER', 'Nissan', 'Patrol', 2016, [[falcon, 290, 'aftermarket', 'KYB', 5], [quoz, 460, 'oem', '', 5]]],
        ['RADIATOR', 'Nissan', 'Pathfinder', 2018, [[noor, 380, 'aftermarket', '', 40], [falcon, 720, 'oem', '', 41]]],
        ['LOWER CONTROL ARM', 'Ford', 'Explorer', 2018, [[sharjah, 350, 'aftermarket', '', 60]]],
        ['WATER PUMP', 'Toyota', 'Land Cruiser', 2017, [[oasis, 390, 'oem', 'AISIN', 18], [quoz, 260, 'aftermarket', 'GMB', 18]]],
        ['ALTERNATOR', 'Kia', 'Sportage', 2019, [[seoul, 480, 'oem', '', 26], [seoul, 290, 'used', '', 26]]],
        ['THERMOSTAT', 'Mercedes-Benz', 'E-Class', 2017, [[euro, 160, 'aftermarket', 'MAHLE', 33]]],
        ['REAR BRAKE DISC', 'BMW', 'X5', 2020, [[euro, undefined, 'oem', '', 35]]],
        ['OXYGEN SENSOR', 'Hyundai', 'Tucson', 2020, [[seoul, 220, 'oem', '', 44]]],
        ['SPARK PLUG', 'Lexus', 'LX', 2020, [[oasis, 75, 'oem', 'DENSO', 70]]],
      ];
      const live = await db.orders.toArray();
      let n = 0;
      for (const [part, make, model, year, list] of pr) for (const [s, sum, kind, brand, ago] of list) {
        const id = `mp${++n}`;
        await db.priceBook.put({ id, part, make, model, year, supplierId: s.id, ...(sum ? { costFils: aed(sum) } : { na: true }), kind, ...(brand ? { brand } : {}), via: 'wa', ai: true, at: when(ago, '12:30'), orderId: live[n % live.length].id, itemId: '', updatedAt: when(ago, '12:30') });
      }
      // the shops' papers
      for (const [s, no2, ago, make, model, rows] of [[quoz, '7741', 16, 'Toyota', 'Land Cruiser', [['WATER PUMP', 1, 260], ['DRIVE BELT', 1, 85]]], [quoz, '7655', 47, 'Nissan', 'Patrol', [['FRONT BRAKE DISC', 2, 230]]], [quoz, '7502', 90, 'Toyota', 'Corolla', [['WHEEL BEARING FRONT', 1, 145]]]]) {
        const id = 'mpaper' + no2;
        const net = rows.reduce((a, [, q, u]) => a + q * u, 0);
        const m = await addMedia({ ownerType: 'paper', ownerId: id, slot: 'receipt', file: new File([await paper(s.name.toUpperCase(), '#1d3557', 'TAX INVOICE No. ' + no2, [...rows.map(([t, q, u]) => [t, `${q} × ${u.toFixed(2)}`]), ['TOTAL AED', (net * 1.05).toFixed(2)]], { stamp: 'PAID' })], 'p.jpg', { type: 'image/jpeg' }) });
        await db.papers.put({ id, hash: id, mediaId: m.id, by: 'ai', kind: 'parts', state: 'done', adds: true, supplierId: s.id, vendor: s.name, invoiceNo: no2, date: D(-ago), dateSure: true, totalFils: aed(net * 1.05), vatFils: aed(net * 0.05), make, model, car: `${make} ${model}`, lines: rows.map(([name, qty, u]) => ({ name, qty, unitFils: aed(u), totalFils: aed(u * qty), kind: 'aftermarket', make, model })), v: 99, createdAt: when(ago, '13:00'), updatedAt: when(ago, '13:00') });
        for (const [name, qty, u] of rows) await db.priceBook.put({ id: `paper:${id}:${name}`, part: name, make, model, supplierId: s.id, costFils: aed(u), kind: 'aftermarket', via: 'paper', at: when(ago, '09:00'), orderId: '', itemId: '', name, paper: id, invoiceNo: no2, qty, updatedAt: when(ago, '09:00') });
      }
      void takeFromStock; void updateCustomer; void paint;

      // ---- the company's invoices from before the app
      const hist = (id, ago, v, text, lines, k) => { const L = lines.map(([d, s]) => ({ description: d, qty: 1, unitNetFils: aed(s), netFils: aed(s), vatFils: aed(s * 0.05), grossFils: aed(s * 1.05) })); const net = L.reduce((a, l) => a + l.netFils, 0); return { id: 'mhist-' + id, customerId: palm.id, vehicleId: v.id, template: 'B', numberKind: 'job', number: String(100 + k), date: D(-ago), time: '4:50 PM', plateRaw: `M ${v.plate.number}`, plate: `M-${v.plate.number}`, vehicleText: text, lines: L, netFils: net, vatFils: Math.round(net * 0.05), totalFils: Math.round(net * 1.05), source: { file: 'old-invoices.pdf', sha256: 'f'.repeat(64), page: k }, importedAt: when(30, '10:00') }; };
      await db.historyInvoices.bulkPut([
        hist(1, 232, sunny, 'Nissan Sunny (Silver)', [['COMPRESSOR REPLACEMENT', 820], ['AC GAS', 150]], 1),
        hist(2, 226, altima, 'Nissan Altima (Black)', [['FRONT TYRES 215/55 R17', 640]], 2),
        hist(3, 219, k5, 'Kia K5 (Red)', [['REAR BRAKE PADS', 180], ['LABOUR CHARGE', 100]], 3),
      ]);

      // the people
      const staff = (await db.employees.toArray()).sort((x, y) => x.name.localeCompare(y.name));
      const { saveEmployee } = await import('/src/services/payroll.ts');
      if (staff[0]) await db.employees.update(staff[0].id, { name: 'Faisal Khan', role: 'mechanic', monthlySalaryFils: aed(3200), phone: '+971502218830' });
      if (staff[1]) await db.employees.update(staff[1].id, { name: 'Imran Sabri', role: 'electrician', monthlySalaryFils: aed(2800), phone: '+971554402917' });
      await at(60, '09:00', () => saveEmployee({ id: uid(), name: 'Suresh Kumar', role: 'helper', monthlySalaryFils: aed(1800), active: true, phone: '+971526017745' }));

      // the old months of the company paid; the last visit on its account
      const { addDebtPayment } = await import('/src/services/debts.ts');
      const oldMonths = [...new Set((await db.historyInvoices.toArray()).map((h) => h.date.slice(0, 7)))];
      const oldSum = (await db.historyInvoices.toArray()).reduce((a, h) => a + h.totalFils, 0);
      await at(170, '12:00', () => addDebtPayment({ customerId: palm.id, date: D(-170), amountFils: oldSum, method: 'transfer', months: oldMonths })).catch((e) => console.log('old months', e.message));
      for (const o of await db.ownerships.toArray()) { const v = await db.vehicles.get(o.vehicleId); const first = (await db.orders.where('vehicleId').equals(o.vehicleId).toArray()).map((x) => x.createdAt).sort()[0]; if (v && first && o.from && first < o.from) await db.ownerships.update(o.id, { from: first }); }

      // ---- the garage itself
      const logo = (() => { const c = document.createElement('canvas'); c.width = c.height = 320; const g = c.getContext('2d'); g.fillStyle = '#1f3a5f'; g.beginPath(); g.roundRect(0, 0, 320, 320, 64); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 20; g.lineCap = 'round'; g.beginPath(); g.moveTo(70, 210); g.lineTo(70, 130); g.lineTo(160, 78); g.lineTo(250, 130); g.lineTo(250, 210); g.stroke(); g.fillStyle = '#f2a33a'; g.beginPath(); g.roundRect(108, 172, 104, 62, 16); g.fill(); return c.toDataURL('image/png'); })();
      await db.settings.update('main', { logoDataUrl: logo, name: 'MY GARAGE LLC', nameAr: 'ماي كراج ش.ذ.م.م', address: 'Al Quoz Industrial Area 3, Dubai, U.A.E.', addressAr: 'القوز الصناعية 3، دبي، الإمارات العربية المتحدة', phone: '+971 4 555 0100', email: 'garage@example.com', trn: '100000000000003', bankDetails: 'Emirates Bank · MY GARAGE LLC\nIBAN AE00 0000 0000 0000 0000 000', googleMapsUrl: map + 'Al+Quoz+Industrial+Area+3', followUps: { align: { fils: 10000 } } });
    });
    return ids;
  });
  p.ids = ids;
  return ids;
};

/** The scanner's sessions (invented cars, codes and VINs) and the garage's AI that sums them up. */
module.exports.scans = async function scans(p) {
  const out = await p.page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { settleScanDiags, saveScannerPrefs } = await import('/src/services/scanDiags.ts');
    const { setAiTransport } = await import('/src/services/ai.ts');
    const now = Date.now(), H = 3600e3, DAY = 24 * H;
    const iso = (ms) => new Date(ms).toISOString();
    const VIN = '1N4AL3AP8JC120846';
    const o = await runAt(iso(now - 4 * H), () => checkIn({ plate: { emirate: 'SHJ', code: '2', number: '61930' }, make: 'Nissan', model: 'Altima', year: 2018, vin: VIN, name: 'Yousef Karim', phone: '055 619 3000', docLanguage: 'en', complaint: 'Check engine light, loses power', arrivedNow: true }));
    const cars = await db.vehicles.toArray();
    const cust = await db.customers.toArray();
    const carOf = (n) => cars.find((v) => v.customerId === cust.find((c) => c.name === n)?.id);
    const patrol = carOf('Иван Петров'), camry = cars.find((v) => v.model === 'Camry' && v.vin), kia = carOf('Анна Смирнова');
    if (!patrol.vin) await db.vehicles.update(patrol.id, { vin: 'JN8AY2NY5G9004518' });
    if (!kia.vin) await db.vehicles.update(kia.id, { vin: 'KNDPM3AC9K7551204' });
    const units = [['Engine Control Module (ECM)', 'ECM'], ['Transmission Control Module (TCM)', 'TCM'], ['Anti-lock Braking System (ABS)', 'ABS'], ['Airbag (SRS)', 'SRS'], ['Body Control Module (BCM)', 'BCM'], ['Electric Power Steering (EPS)', 'EPS'], ['Air Conditioning (HVAC)', 'HVAC'], ['Instrument Cluster (METER)', 'METER'], ['Intelligent Key (I-KEY)', 'I-KEY']].map(([name, nameId], i) => ({ id: i + 1, name, nameId }));
    const s = (n, ms, dtcs, x = {}) => ({ id: `sd_mg_${n}`, key: `sn:mg:${n}`, hash: String(n).repeat(64).slice(0, 64), vid: 9000 + n, sn: 'MG1', startedRaw: iso(ms + 4 * H).slice(0, 19).replace('T', ' '), startedAt: iso(ms), receivedAt: iso(ms + 60_000), firstReceivedAt: iso(ms + 60_000), vin: VIN, vehicle: { make: 'NISSAN', model: 'ALTIMA', year: '2018', mileage: '96450' }, vinInfo: { carBrand: 'Nissan', model: 'ALTIMA', year: '2018', engine: 'QR25DE', displacement: '2.5L' }, systems: units, dtcs, scannerName: 'LAUNCH X431', ...x });
    const list = [
      s(1, now - 3.2 * H, [{ id: 1, systemId: 1, code: 'P0300', description: 'Multiple cylinder misfire detected', status: 'CRNT' }, { id: 2, systemId: 1, code: 'P0171', description: 'Fuel system too lean (bank 1)', status: 'Pending' }, { id: 3, systemId: 5, code: 'B2562', description: 'Low voltage', status: 'Stored' }]),
      s(2, now - 0.4 * H, [{ id: 4, systemId: 1, code: 'P0300', description: 'Multiple cylinder misfire detected', status: 'CRNT' }, { id: 5, systemId: 1, code: 'P0302', description: 'Cylinder 2 misfire detected', status: 'CRNT' }, { id: 6, systemId: 1, code: 'P0171', description: 'Fuel system too lean (bank 1)', status: 'CRNT' }, { id: 7, systemId: 1, code: 'P0420', description: 'Catalyst system efficiency below threshold (bank 1)', status: 'Pending' }, { id: 8, systemId: 3, code: 'C1104', description: 'Wheel speed sensor front left, signal', status: 'Stored' }]),
      s(3, now - 1.4 * H, [], { vin: camry.vin, vehicle: { make: 'TOYOTA', model: 'CAMRY', year: '2018', mileage: '61240' }, vinInfo: null }),
      s(4, now - 26 * H, [{ id: 9, systemId: 1, code: 'P0016', description: 'Crankshaft / camshaft correlation', status: 'CRNT' }, { id: 10, systemId: 2, code: 'P0741', description: 'Torque converter clutch circuit', status: 'Stored' }, { id: 11, systemId: 4, code: 'B1000', description: 'Control unit malfunction', status: 'History' }], { vin: 'WDDWF4KB9HR214406', vehicle: { make: 'MERCEDES-BENZ', model: 'C-CLASS', year: '2017', mileage: '118900' }, vinInfo: null }),
      s(5, now - 28 * H, [{ id: 12, systemId: 1, code: 'P0128', description: 'Coolant thermostat temperature below regulating', status: 'Stored' }], { vin: patrol.vin || 'JN8AY2NY5G9004518', vehicle: { make: 'NISSAN', model: 'PATROL', year: '2016', mileage: '149870' }, vinInfo: null }),
      s(6, now - 6 * DAY, [{ id: 13, systemId: 7, code: 'B1231', description: 'A/C pressure sensor circuit', status: 'CRNT' }, { id: 14, systemId: 1, code: 'P0532', description: 'A/C refrigerant pressure sensor low', status: 'CRNT' }], { vin: kia.vin || 'KNDPM3AC9K7551204', vehicle: { make: 'KIA', model: 'SPORTAGE', year: '2019', mileage: '71380' }, vinInfo: null }),
    ];
    await db.scanDiags.bulkPut(list);
    await db.scanners.put({ id: 'dev_mg', name: 'LAUNCH X431', lastSeenAt: iso(now - 120_000), pending: 0 });
    await saveScannerPrefs({ lang: 'ru' }).catch((e) => console.log('prefs', e.message));
    const T = {
      P0300: ['Пропуски зажигания в нескольких цилиндрах', 'Мотор неровно работает и теряет тягу', 'high', 'Осмотреть свечи и катушки, поменять катушку 2-го цилиндра местами'],
      P0302: ['Пропуски зажигания во 2-м цилиндре', 'Второй цилиндр работает с перебоями', 'high', 'Переставить катушку и свечу на другой цилиндр и посмотреть, куда уйдёт ошибка'],
      P0171: ['Бедная смесь (банк 1)', 'Воздуха в мотор попадает больше, чем посчитал датчик', 'medium', 'Проверить впуск дымогенератором, почистить датчик расхода воздуха'],
      P0420: ['Катализатор работает хуже нормы', 'Часто следствие пропусков зажигания', 'medium', 'Сначала устранить пропуски, потом проверить снова'],
      C1104: ['Датчик скорости переднего левого колеса', 'Сигнал пропадал', 'low', 'Осмотреть разъём и провод у ступицы'],
    };
    const R = (k, lang) => (lang === 'ru' || !lang ? k : k);
    window.__sum = null;
    setAiTransport(async (path, body) => {
      if (path === 'status') return { ok: true, on: true };
      if (path === 'dtc') {
        const cs = body?.input?.codes ?? body?.codes ?? [];
        window.__dtc = body;
        return { codes: cs.map((c) => { const k = c.code ?? c; const x = T[k]; return x ? { code: k, text: c.description ?? c.text ?? '', title: x[0], meaning: x[1], causes: [], check: x[3], severity: x[2], sure: 0.9 } : null; }).filter(Boolean), left: 0 };
      }
      if (path === 'diag-summary') {
        window.__sum = body;
        const key = (c) => body.input.codes.find((x) => x.code === c)?.key;
        const K = (...a) => a.map(key).filter(Boolean);
        return {
          summary: {
            headline: 'Пропуски зажигания во 2-м цилиндре и бедная смесь',
            picture: 'Мотор работает неровно и теряет тягу. Смесь бедная, поэтому второй цилиндр срабатывает с перебоями; катализатор, скорее всего, страдает от этого.',
            causes: [{ title: 'Подсос воздуха во впуске', codes: K('P0171', 'P0300'), why: 'Бедная смесь и пропуски сразу в нескольких цилиндрах появились вместе', likelihood: 'high' }, { title: 'Катушка или свеча 2-го цилиндра', codes: K('P0302'), why: 'Отдельный код указывает именно на этот цилиндр', likelihood: 'medium' }],
            links: [{ codes: K('P0300', 'P0420'), text: 'Несгоревшее топливо перегревает катализатор' }], effects: [], separate: [{ codes: K('C1104'), text: 'Датчик скорости колеса с мотором не связан' }],
            checks: [{ what: 'Проверить впуск дымогенератором', why: 'Найти подсос воздуха', codes: K('P0171'), area: 'mechanical' }, { what: 'Поменять местами катушки 2-го и 3-го цилиндров', why: 'Понять, катушка это или нет', codes: K('P0302'), area: 'power' }, { what: 'Осмотреть разъём датчика скорости', why: 'Сигнал пропадал', codes: K('C1104'), area: 'connector' }],
            parts: [
              { name: 'IGNITION COIL', confidence: 78, basis: 'strong', status: 'checkFirst', codes: K('P0302', 'P0300'), why: 'Пропуски именно во 2-м цилиндре', alternatives: ['Свеча', 'Форсунка'], checks: ['Поменять катушку местами с соседней'] },
              { name: 'SPARK PLUG', confidence: 64, basis: 'some', status: 'mayReplace', codes: K('P0300', 'P0302'), why: 'Пробег 96 000 км, свечи этого мотора служат около 100 000', alternatives: [], checks: ['Выкрутить и осмотреть электроды'] },
              { name: 'MASS AIR FLOW SENSOR', confidence: 46, basis: 'some', status: 'checkFirst', codes: K('P0171'), why: 'Занижает воздух — смесь бедная', alternatives: ['Подсос воздуха'], checks: ['Почистить и сравнить показания'] },
              { name: 'WHEEL SPEED SENSOR FRONT LEFT', confidence: 38, basis: 'weak', status: 'checkWiring', codes: K('C1104'), why: 'Сигнал пропадал', alternatives: ['Разъём'], checks: ['Осмотреть провод у ступицы'] },
            ],
            dynamics: 'После первой проверки добавился код 2-го цилиндра, а смесь стала бедной постоянно.', next: 'Сначала впуск и катушка 2-го цилиндра, потом повторная диагностика.',
          },
          by: 'gemini',
        };
      }
      return { ok: false };
    });
    await muteLocalWrites(() => settleScanDiags()).catch((e) => console.log('settle', e.message));
    return { order: o.id, first: list[0].id, last: list[1].id, stranger: list[3].id, clean: list[2].id };
  });
  p.scan = out;
  return out;
};
