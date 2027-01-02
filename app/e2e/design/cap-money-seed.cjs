/* A made-up December of a garage with money in it: jobs paid, companies on account, credits, salaries, closings, papers. All names and sums are invented. */
module.exports = async function month(p) {
  p.page.setDefaultTimeout(9000);
  const ids = await p.page.evaluate(async () => {
    const { db, uid } = await import('/src/db/db.ts');
    const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
    const { runAt, nowIso, dubaiDate } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const M = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { addDebtPayment, payCredit } = await import('/src/services/debts.ts');
    const { payDebtTo } = await import('/src/services/debtPay.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const { saveEmployee, addDeduction } = await import('/src/services/payroll.ts');
    const { saveOwner } = await import('/src/services/finance.ts');
    const { addMedia } = await import('/src/services/media.ts');
    const { notePaperPrices } = await import('/src/services/papers.ts');
    const { demoSignature } = await import('/src/services/demoPhotos.ts');
    const { quickInvoice, addPayment, createDebt, addExpense, paySalary, closeCashDay, cashState, addCashMovement } = M;
    const today = dubaiDate();
    const T = Number(today.slice(8));
    const mon = (n) => { const [y, m] = today.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
    const day = (d, n = 0) => `${mon(n)}-${String(d).padStart(2, '0')}`;
    const when = (d, hm, n = 0) => { const iso = new Date(`${day(d, n)}T${hm}:00+04:00`).toISOString(); return iso > new Date().toISOString() ? new Date(Date.now() - 60_000).toISOString() : iso; };
    const at = (d, hm, fn, n = 0) => runAt(when(d, hm, n), fn);
    const aed = (x) => Math.round(x * 100);
    const plate = (emirate, code, number) => ({ emirate, code, number });
    const line = (o, titleEn, price, kind = 'part', x = {}) => addItem(o, { kind, block: 'A', titleEn, unitPriceFils: aed(price), ...x });
    const ids = {};
    /** A shop's paper: its name, the rows, the sum — drawn on a page a little askew, as a phone photographs it. */
    const paper = async (shop, no, date, rows, { sub = 'Auto spare parts · Industrial Area', total } = {}) => {
      const c = Object.assign(document.createElement('canvas'), { width: 1000, height: 1414 });
      const g = c.getContext('2d');
      g.fillStyle = '#b9b3a7'; g.fillRect(0, 0, 1000, 1414);
      g.save(); g.translate(500, 707); g.rotate(-0.012); g.translate(-500, -707);
      g.fillStyle = '#fbfaf6'; g.fillRect(46, 40, 908, 1334);
      g.fillStyle = '#1d3557'; g.font = 'bold 44px Arial'; g.fillText(shop, 96, 130);
      g.fillStyle = '#555'; g.font = '24px Arial'; g.fillText(sub, 96, 168);
      g.fillStyle = '#111'; g.font = 'bold 30px Arial'; g.fillText('TAX INVOICE', 96, 250);
      g.font = '24px Arial'; g.fillText(`No. ${no}`, 640, 250); g.fillText(date.split('-').reverse().join('/'), 640, 286);
      g.fillStyle = '#1d3557'; g.fillRect(96, 330, 808, 44); g.fillStyle = '#fff'; g.font = 'bold 22px Arial';
      g.fillText('Description', 112, 360); g.fillText('Qty', 600, 360); g.fillText('Price', 690, 360); g.fillText('Amount', 800, 360);
      g.fillStyle = '#111'; g.font = '24px Arial';
      let y = 420, s = 0;
      for (const [n, q, u] of rows) { g.fillText(n, 112, y); g.fillText(String(q), 610, y); g.fillText(u.toFixed(2), 690, y); g.fillText((q * u).toFixed(2), 800, y); g.fillStyle = '#ccc'; g.fillRect(96, y + 16, 808, 1); g.fillStyle = '#111'; y += 54; s += q * u; }
      const t = total ?? s * 1.05;
      y += 40; g.fillText('Subtotal', 600, y); g.fillText(s.toFixed(2), 800, y); y += 40; g.fillText('VAT 5%', 600, y); g.fillText((t - s).toFixed(2), 800, y); y += 46; g.font = 'bold 28px Arial'; g.fillText('TOTAL AED', 600, y); g.fillText(t.toFixed(2), 800, y);
      g.fillStyle = '#6b6b6b'; g.font = '22px Arial'; g.fillText('Received by ____________________', 96, 1240);
      g.restore();
      return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    };
    await muteLocalWrites(async () => {
      const cats = await db.expenseCategories.toArray();
      const cat = (code) => cats.find((c) => c.code === code).id;
      // (the demo's own cash of five days ago waits for its day)
      const demoCash = await db.cashMovements.toArray();
      await db.cashMovements.clear();
      await db.settings.update('main', { cashStartFils: aed(4200), cardStartFils: aed(38500) });
      // the owner's own money in
      await (await import('/src/testGarage.ts')).addOwnerCategory();
      const own = (await db.incomeCategories.toArray()).find((c) => c.code === 'c_oscar');
      if (own) await db.incomeCategories.put({ ...own, nameRu: 'Omar', nameEn: 'Omar' });
      await saveOwner({ name: 'Omar', categories: ['c_oscar'] });
      // the people
      const staff = (await db.employees.toArray()).sort((a, b) => a.name.localeCompare(b.name));
      const [e1, e2] = staff;
      await db.employees.put({ ...e1, name: 'Faisal Khan', role: 'mechanic', monthlySalaryFils: aed(3200), phone: '+971502218830', active: true, since: mon(-1), history: [{ from: mon(-1), role: 'mechanic', salaryFils: aed(3000), at: when(1, '09:00', -1) }, { from: mon(0), role: 'mechanic', salaryFils: aed(3200), at: when(1, '09:00') }] });
      await db.employees.put({ ...e2, name: 'Imran Sabri', role: 'electrician', monthlySalaryFils: aed(2800), phone: '+971554402917', active: true, since: mon(-1), history: undefined });
      const third = await runAt(when(1, '09:00', -1), () => saveEmployee({ id: uid(), name: 'Suresh Kumar', role: 'helper', monthlySalaryFils: aed(1800), active: true, phone: '+971526017745' }));
      ids.faisal = e1.id; ids.imran = e2.id; ids.suresh = third.id;
      // the shops
      const shops = await db.suppliers.toArray();
      const quoz = shops.find((s) => s.name === 'Al Quoz Auto Parts'); const sharjah = shops.find((s) => s.name === 'Sharjah Spares Market');
      const noor = await saveSupplier({ name: 'Noor Radiators', phone: '+971506113380' });
      const star = await saveSupplier({ name: 'Star Alignment', phone: '+971559024471' });
      ids.quoz = quoz.id; ids.sharjah = sharjah.id; ids.noor = noor.id;
      // two companies on account and a person who owes
      const palm = await at(5, '10:00', () => createCustomer({ name: 'Yusuf Rahman', phone: '052 610 4477', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'Blue Palm Rent a Car', trn: '100555000100003', source: 'referral' }), -3);
      ids.palm = palm.id;
      const palmCar = (n, make, model, year, color) => at(5, '10:10', () => createVehicle(palm.id, { plate: plate('DXB', 'M', n), make, model, year, color }), -3);
      const [altima, corolla, sunny, k5] = [await palmCar('30966', 'Nissan', 'Altima', 2023, 'Black'), await palmCar('30971', 'Toyota', 'Corolla', 2022, 'White'), await palmCar('30984', 'Nissan', 'Sunny', 2021, 'Silver'), await palmCar('31002', 'Kia', 'K5', 2022, 'Red')];
      const job = (d, hm, o, n) => at(d, hm, () => checkIn({ name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, ...o }), n);
      const later = (hm, h) => { const [a, b] = hm.split(':').map(Number); return `${String(a + h).padStart(2, '0')}:${String(b).padStart(2, '0')}`; };
      /** A car done: its lines, its invoice; `pay` — how it was paid; `due` — gone on credit till that day. */
      const done = async (d, hm, o, lines, { pay, part, due, sold, n = 0 } = {}) => {
        const x = await job(d, hm, o, n);
        const inv = await at(d, later(hm, 2), async () => {
          for (const [t, s, k, cost] of lines) await line(x.id, t, s, k ?? 'part', cost ? { costPriceFils: aed(cost) } : {});
          const i = await quickInvoice(x.id);
          if (pay) await addPayment(x.id, { kind: 'payment', method: pay, amountFils: part ? aed(part) : i.totalFils });
          if (due) await createDebt(x.id, i.totalFils - (part ? aed(part) : 0), due, await demoSignature(4));
          return i;
        }, n);
        await at(d, later(hm, 3), () => db.orders.update(x.id, pay && !due ? { stage: 'closed', deliveredAt: nowIso(), closedAt: nowIso(), stageChangedAt: nowIso() } : { stage: 'delivered', deliveredAt: nowIso(), stageChangedAt: nowIso() }), n);
        void sold;
        return { id: x.id, inv };
      };
      const spend = (d, hm, o, n = 0) => at(d, hm, () => addExpense({ date: day(d, n), vatFils: 0, ...o, categoryId: cat(o.cat), amountFils: aed(o.sum), ...(o.vat ? { vatFils: aed(o.vat) } : {}) }), n);
      const count = (d, diff = 0, why = '') => at(d, '20:15', async () => { const s = await cashState(); const c = await closeCashDay(s.expected + aed(diff), why || undefined); await db.cashClosings.update(c.id, { date: day(d) }); });
      const labour = (s) => ['LABOUR CHARGE', s, 'labor'];
      // ---- two months ago and the last one: the company's months
      await db.historyInvoices.put({ id: 'hist-1', customerId: palm.id, vehicleId: sunny.id, template: 'B', numberKind: 'job', number: '214', date: day(18, -3), plateRaw: 'M 30984', plate: 'M-30984', vehicleText: 'Nissan Sunny', lines: [{ description: 'COMPRESSOR REPLACEMENT', qty: 1, unitNetFils: aed(820), netFils: aed(820), vatFils: aed(41), grossFils: aed(861) }, { description: 'AC GAS', qty: 1, unitNetFils: aed(150), netFils: aed(150), vatFils: aed(7.5), grossFils: aed(157.5) }, { description: 'LABOUR CHARGE', qty: 1, unitNetFils: aed(250), netFils: aed(250), vatFils: aed(12.5), grossFils: aed(262.5) }], netFils: aed(1220), vatFils: aed(61), totalFils: aed(1281), source: { file: 'old.pdf', sha256: 'x', page: 1 }, importedAt: when(20, '10:00', -3) });
      const P = (v, complaint) => ({ vehicleId: v.id, complaint });
      await done(6, '10:00', P(sunny, 'Service'), [['ENGINE OIL 5W-30', 165], ['OIL FILTER', 35], labour(80)], { due: day(15, -1), n: -2 });
      await done(19, '11:00', P(altima, 'Tyres'), [['TYRE 215/55 R17', 640], labour(80)], { due: day(15, -1), n: -2 });
      await done(9, '10:00', P(corolla, 'Front brakes'), [['FRONT BRAKE PADS', 210], ['FRONT BRAKE DISCS', 480], labour(180)], { due: day(15), n: -1 });
      await done(21, '12:00', P(k5, 'A/C'), [['A/C GAS R134A', 180], ['CABIN FILTER', 60], labour(150)], { due: day(15), n: -1 });
      await done(27, '12:00', P(sunny, 'Battery'), [['BATTERY 60AH', 340], labour(40)], { due: day(15), n: -1 });
      // (September and October paid; October closed with a lock)
      await at(12, '12:00', () => addDebtPayment({ customerId: palm.id, date: day(12, -2), amountFils: aed(1281), method: 'transfer', months: [mon(-3)] }), -2);
      await at(14, '12:00', () => addDebtPayment({ customerId: palm.id, date: day(14, -1), amountFils: aed(1050), method: 'transfer', months: [mon(-2)] }), -1);
      await db.customers.update(palm.id, { lockedMonths: [mon(-3), mon(-2)] });
      // the last month's salaries
      const sal = (d, hm, employeeId, month, kind, sum, method, more = {}) => at(d, hm, () => paySalary({ employeeId, month, kind, amountFils: aed(sum), method, date: day(d, more.n ?? 0), ...more }), more.n ?? 0);
      await sal(12, '18:00', e1.id, mon(-1), 'advance', 600, 'cash', { signature: await demoSignature(5), n: -1 });
      await sal(1, '18:00', e1.id, mon(-1), 'salary', 2400, 'transfer');
      await sal(1, '18:05', e2.id, mon(-1), 'salary', 2800, 'transfer');
      await sal(1, '18:10', third.id, mon(-1), 'salary', 1800, 'cash', { signature: await demoSignature(6) });
      // ---- this month
      await spend(1, '11:00', { cat: 'rent', sum: 6500, method: 'transfer', vendor: 'Al Waha Properties', note: 'Аренда гаража' });
      await at(1, '11:30', () => addIncome({ date: day(1), category: 'c_oscar', amountFils: aed(5000), method: 'transfer', note: 'На аренду и зарплаты' }));
      await done(2, '10:00', { plate: plate('DXB', 'F', '61044'), make: 'Lexus', model: 'LX', year: 2020, name: 'Hamad Al Ketbi', phone: '050 977 3120', complaint: 'Service' }, [['ENGINE OIL 5W-30', 320, 'part', 210], ['OIL FILTER', 85, 'part', 45], labour(150)], { pay: 'card' });
      await spend(2, '10:40', { cat: 'parts', sum: 267.75, vat: 12.75, method: 'cash', vendor: 'Al Quoz Auto Parts', supplierId: quoz.id, orderId: (await db.orders.toArray()).sort((a, b) => b.number - a.number)[0].id });
      await count(2);
      await done(4, '12:00', { plate: plate('DXB', 'L', '87340'), make: 'Toyota', model: 'Corolla', year: 2021, name: 'Grace Mendoza', phone: '056 118 9930', complaint: 'Rear brakes' }, [['REAR BRAKE PADS', 160, 'part', 95], labour(120)], { pay: 'cash' });
      await spend(4, '12:30', { cat: 'utilities', sum: 742.3, vat: 35.35, method: 'card', vendor: 'DEWA', note: 'Свет и вода, ноябрь' });
      await count(4);
      await done(7, '11:00', P(altima, 'Front brakes'), [['FRONT BRAKE PADS', 240, 'part', 150], ['FRONT BRAKE DISCS', 520, 'part', 340], labour(180)], { due: day(15, 1) });
      const paj = await done(8, '10:00', { plate: plate('SHJ', '1', '20915'), make: 'Mitsubishi', model: 'Pajero', year: 2017, name: 'Tariq Mahmoud', phone: '055 602 8814', complaint: 'Front shocks' }, [['FRONT SHOCK ABSORBER', 760, 'part', 480], labour(240)], { pay: 'cash' });
      await spend(8, '11:00', { cat: 'parts', sum: 504, vat: 24, method: 'credit', vendor: 'Sharjah Spares Market', supplierId: sharjah.id, orderId: paj.id, lines: [{ name: 'FRONT SHOCK ABSORBER LH', qty: 1, unitFils: aed(240) }, { name: 'FRONT SHOCK ABSORBER RH', qty: 1, unitFils: aed(240) }], receipt: await paper('SHARJAH SPARES MARKET', '30418', day(8), [['FRONT SHOCK ABSORBER LH', 1, 240], ['FRONT SHOCK ABSORBER RH', 1, 240]]), scanned: true });
      await count(8);
      await sal(10, '17:00', e1.id, mon(0), 'advance', 500, 'cash', { signature: await demoSignature(5) });
      await spend(10, '12:00', { cat: 'consumables', sum: 186, vat: 8.86, method: 'cash', vendor: 'Ace Hardware', note: 'Перчатки, ветошь, WD-40' });
      await done(9, '10:00', { plate: plate('DXB', 'R', '52718'), make: 'Nissan', model: 'Patrol', year: 2019, name: 'Saif Al Mazrouei', phone: '050 441 7096', complaint: 'Gearbox jerks' }, [['GEARBOX OVERHAUL KIT', 4600, 'part', 2900], ['GEARBOX OIL', 420, 'part', 260], labour(3200)], { pay: 'transfer' });
      await spend(9, '12:00', { cat: 'parts', sum: 3318, vat: 158, method: 'transfer', vendor: 'Sharjah Spares Market', supplierId: sharjah.id, orderId: (await db.orders.toArray()).sort((a, b) => b.number - a.number)[0].id, note: '#30431' });
      const kar = await done(11, '10:00', { plate: plate('AJM', 'C', '2204'), make: 'Mitsubishi', model: 'Pajero', year: 2015, name: 'Рашид Каримов', phone: '058 120 7745', complaint: 'Стартер', docLanguage: 'ru' }, [['STARTER MOTOR', 680, 'part', 450], labour(200)], { pay: 'cash', part: 400, due: day(18) });
      ids.karimov = (await db.orders.get(kar.id)).customerId;
      await spend(11, '11:30', { cat: 'parts', sum: 472.5, vat: 22.5, method: 'credit', vendor: 'Al Quoz Auto Parts', supplierId: quoz.id, orderId: kar.id, lines: [{ name: 'STARTER MOTOR 12V', qty: 1, unitFils: aed(450) }], receipt: await paper('AL QUOZ AUTO PARTS', '7741', day(11), [['STARTER MOTOR 12V', 1, 450]]), scanned: true });
      await count(11);
      const corJob = await done(14, '10:00', P(corolla, 'Service'), [['ENGINE OIL 0W-20', 190, 'part', 120], ['OIL FILTER', 35, 'part', 18], labour(90)], { due: day(15, 1) });
      await spend(14, '10:30', { cat: 'parts', sum: 144.9, vat: 6.9, method: 'credit', vendor: 'Al Quoz Auto Parts', supplierId: quoz.id, orderId: corJob.id });
      await at(14, '15:00', () => addDebtPayment({ customerId: palm.id, date: day(14), amountFils: aed(1200), method: 'transfer', months: [mon(-1)] }));
      await sal(15, '17:00', third.id, mon(0), 'advance', 300, 'cash');
      const pt = await done(16, '11:00', { plate: plate('DXB', 'Q', '15830'), make: 'Nissan', model: 'Pathfinder', year: 2018, name: 'Sanjay Menon', phone: '055 730 2219', complaint: 'Overheats' }, [['RADIATOR', 620, 'part', 380], ['COOLANT 4L', 60, 'part', 30], labour(250)], { pay: 'transfer' });
      // a radiator another man paid for
      await spend(16, '12:00', { cat: 'parts', sum: 399, vat: 19, method: 'credit', vendor: 'Noor Radiators', supplierId: noor.id, orderId: pt.id, owedTo: { kind: 'new', name: 'Bilal Aslam', phone: '052 700 1144' } });
      ids.bilal = (await db.lenders.toArray())[0]?.id;
      await count(16, -20, 'Такси за запчастью');
      const ex = await done(18, '10:00', { plate: plate('DXB', 'T', '21760'), make: 'Ford', model: 'Explorer', year: 2018, name: 'James Carter', phone: '052 903 4471', complaint: 'Suspension' }, [['LOWER CONTROL ARM', 540, 'part', 350], labour(260), ['WHEEL ALIGNMENT', 120, 'labor', 80]], { pay: 'card' });
      await spend(18, '12:00', { cat: 'subcontract', sum: 84, vat: 4, method: 'cash', vendor: 'Star Alignment', supplierId: star.id, orderId: ex.id });
      await sal(18, '18:00', e2.id, mon(0), 'advance', 800, 'transfer');
      await at(19, '12:00', () => addDeduction({ employeeId: e1.id, month: mon(0), amountFils: aed(150), note: 'Прогул 17/12', date: day(19) }));
      // the demo's day: its cash back in its place
      await db.cashMovements.bulkPut(demoCash);
      await at(20, '16:00', () => addIncome({ date: day(20), category: 'sales', amountFils: aed(350), method: 'cash', note: 'Старые диски 17"' }));
      await spend(20, '13:00', { cat: 'parts', sum: 194.25, vat: 9.25, method: 'card', vendor: 'Gulf Bearings', note: '#4410' });
      await count(20);
      // a part of what is owed to Al Quoz paid
      const q = (await db.expenses.toArray()).filter((e) => e.supplierId === quoz.id && e.method === 'credit').sort((a, b) => a.date.localeCompare(b.date));
      await at(21, '15:00', () => payCredit(q[0].id, { amountFils: aed(200), method: 'cash', date: day(21) }));
      ids.credit = q[0].id;
      // a debt given back to a man, his signature under it
      await at(22, '13:00', async () => payDebtTo({ to: { kind: 'lender', id: ids.bilal }, amountFils: aed(150), method: 'cash', date: day(22), signature: await demoSignature(7) }));
      const x5 = await done(22, '10:00', { plate: plate('DXB', 'H', '90317'), make: 'BMW', model: 'X5', year: 2020, name: 'Сергей Волков', phone: '058 331 9042', complaint: 'Аккумулятор', docLanguage: 'ru' }, [['BATTERY 95AH AGM', 1150, 'part', 860], labour(150)], { pay: 'card' });
      // one purchase, two ways
      await spend(22, '11:00', { cat: 'parts', sum: 903, vat: 43, method: 'cash', parts: [{ method: 'cash', amountFils: aed(500) }, { method: 'credit', amountFils: aed(403) }], vendor: 'Al Quoz Auto Parts', supplierId: quoz.id, orderId: x5.id, note: '#7802', lines: [{ name: 'BATTERY 95AH AGM', qty: 1, unitFils: aed(860) }], receipt: await paper('AL QUOZ AUTO PARTS', '7802', day(22), [['BATTERY 95AH AGM', 1, 860]]), scanned: true });
      await count(22);
      await done(23, '10:00', P(k5, 'Rear brakes'), [['REAR BRAKE PADS', 170, 'part', 105], labour(120)], { due: day(15, 1) });
      await done(17, '09:30', { plate: plate('DXB', 'V', '13904'), make: 'Mercedes-Benz', model: 'GLE', year: 2019, name: 'Victor Hansen', phone: '058 206 3349', complaint: 'Engine oil leak' }, [['ENGINE GASKET SET', 1900, 'part', 1250], ['TIMING CHAIN KIT', 1450, 'part', 980], labour(4800)], { pay: 'card' });
      await spend(17, '12:00', { cat: 'parts', sum: 2341.5, vat: 111.5, method: 'card', vendor: 'Al Quoz Auto Parts', supplierId: quoz.id, orderId: (await db.orders.toArray()).sort((a, b) => b.number - a.number)[0].id, note: '#7790' });
      await done(24, '11:00', { plate: plate('DXB', 'D', '4471'), make: 'Toyota', model: 'Land Cruiser', year: 2023, name: 'Mariam Al Hashimi', phone: '050 662 7710', complaint: 'A/C weak' }, [['A/C GAS R134A', 180, 'part', 110], ['CABIN FILTER', 90, 'part', 50], labour(200)], { pay: 'card' });
      await count(24);
      // ---- today
      ids.xtrail = (await done(T, '09:20', { plate: plate('DXB', 'N', '55207'), make: 'Nissan', model: 'X-Trail', year: 2019, name: 'Deepak Nair', phone: '055 419 6603', complaint: 'Radiator leaks' }, [['RADIATOR', 640, 'part', 390], ['COOLANT 4L', 60, 'part', 30], labour(250)], { pay: 'cash' })).id;
      await spend(T, '10:05', { cat: 'parts', sum: 441, vat: 21, method: 'cash', vendor: 'Noor Radiators', supplierId: noor.id, orderId: ids.xtrail, note: '#2290', lines: [{ name: 'RADIATOR X-TRAIL T32', qty: 1, unitFils: aed(390) }, { name: 'COOLANT 4L', qty: 1, unitFils: aed(30) }], receipt: await paper('NOOR RADIATORS', '2290', day(T), [['RADIATOR X-TRAIL T32', 1, 390], ['COOLANT 4L', 1, 30]]), scanned: true });
      ids.receipt = (await db.expenses.toArray()).find((e) => e.note === '#2290')?.id;
      await at(T, '12:10', () => addDebtPayment({ customerId: ids.karimov, amountFils: aed(300), method: 'cash' }));
      await spend(T, '13:20', { cat: 'other', sum: 38, method: 'cash', note: 'Вода и чай' });
      ids.tiida = (await done(T, '14:10', { plate: plate('DXB', 'J', '71463'), make: 'Hyundai', model: 'Tucson', year: 2020, name: 'Noura Saeed', phone: '056 240 1188', complaint: 'Spark plugs' }, [['SPARK PLUG', 120, 'part', 72], labour(100)], { pay: 'card' })).id;
      await at(T, '16:30', () => addCashMovement({ direction: 'out', amountFils: aed(1500), reason: 'collection', note: 'Omar' }));
      // the shops' papers read before
      const pap = async (o, rows, k) => {
        const id = uid();
        const m = await addMedia({ ownerType: 'paper', ownerId: id, slot: 'receipt', file: new File([await paper(o.vendor.toUpperCase(), o.invoiceNo ?? '—', o.date, rows)], 'p.jpg', { type: 'image/jpeg' }) });
        const net = rows.reduce((s, [, q, u]) => s + aed(q * u), 0);
        await db.papers.put({ id, hash: id, mediaId: m.id, by: 'ai', kind: 'parts', state: 'done', adds: true, dateSure: true, totalFils: Math.round(net * 1.05), vatFils: Math.round(net * 0.05), lines: rows.map(([name, qty, u, make, model, partNumber]) => ({ name, qty, unitFils: aed(u), totalFils: aed(u * qty), kind: 'aftermarket', make, model, partNumber })), createdAt: when(23, `1${k}:00`), updatedAt: when(23, `1${k}:05`), ...o });
        if (o.supplierId) await notePaperPrices(id);
        return id;
      };
      ids.paper = await pap({ vendor: 'Al Quoz Auto Parts', supplierId: quoz.id, invoiceNo: '7655', date: day(19, -1), car: 'Toyota Land Cruiser', make: 'Toyota', model: 'Land Cruiser' }, [['FRONT BRAKE PADS', 1, 185, 'Toyota', 'Land Cruiser', '04465-60320'], ['FRONT BRAKE DISC', 2, 260, 'Toyota', 'Land Cruiser', '43512-60190'], ['BRAKE FLUID DOT4', 2, 18]], 1);
      await pap({ vendor: 'Sharjah Spares Market', supplierId: sharjah.id, invoiceNo: '30122', date: day(6, -1), car: 'Nissan Patrol', make: 'Nissan', model: 'Patrol' }, [['LOWER CONTROL ARM RH', 1, 340, 'Nissan', 'Patrol'], ['STABILIZER LINK', 2, 55, 'Nissan', 'Patrol']], 2);
      ids.look = await pap({ vendor: 'Golden Gate Auto Spare', invoiceNo: '0912', date: day(12, -1), state: 'look', dateSure: false }, [['ALTERNATOR 12V 120A', 1, 520, 'Honda', 'Accord'], ['DRIVE BELT 6PK', 1, 65, 'Honda', 'Accord']], 3);
      await pap({ vendor: 'Noor Radiators', supplierId: noor.id, invoiceNo: '2214', date: day(28, -2), added: true }, [['RADIATOR CAP', 1, 25], ['UPPER HOSE', 1, 60, 'Kia', 'Sportage']], 4);

    });
    return ids;
  });
  p.ids = ids;
  return ids;
};
