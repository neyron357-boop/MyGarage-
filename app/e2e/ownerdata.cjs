/*
 * An invented garage for the owner's money app (v1.109): the raw records of the garage's server for the last 38 days — every kind of money
 * there is. No name, sum, plate or paper here is anybody's. `records(today)` → { table: [rows] } and the ids of the photos.
 */
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

function records(today) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (l) => l[Math.floor(rnd() * l.length)];
  const r = {};
  const put = (t, d) => ((r[t] ??= []).push(d), d);
  const at = (d, hhmm) => new Date(`${d}T${hhmm}:00+04:00`).toISOString();
  const photos = [];
  const signs = [];
  /** The cars' photos: the id, and which car it is. */
  const covers = [];
  const shot = (ownerType, ownerId, slot, when, id) => {
    put('media', { id, ownerType, ownerId, slot, kind: slot === 'signature' ? 'signature' : 'photo', createdAt: when });
    (slot === 'signature' ? signs : photos).push(id);
  };

  put('settings', { id: 'main', name: 'Palm Hill Garage', nameAr: 'كراج تلة النخيل', address: 'Industrial Area 4, Dubai', addressAr: 'المنطقة الصناعية الرابعة، دبي', phone: '+97140000000', docFooter: { en: 'Thank you for your business.', ru: '' }, bankDetails: '', cashStartFils: 250_000, cashStartAt: undefined, owner: { name: 'Hamdan', categories: ['hamdan'], confirmedAt: at(today, '08:00') } });
  const cats = { parts: 'Spare parts', subcontract: 'Outside work', salaries: 'Salaries', rent: 'Rent', fuel: 'Fuel', tools: 'Tools', utilities: 'Water and electricity', other: 'Other' };
  const ru = { parts: 'Запчасти', subcontract: 'Работы на стороне', salaries: 'Зарплаты', rent: 'Аренда', fuel: 'Топливо', tools: 'Инструмент', utilities: 'Вода и свет', other: 'Прочее' };
  for (const [code, nameEn] of Object.entries(cats)) put('expenseCategories', { id: `cat:${code}`, code, nameEn, nameRu: ru[code], active: true });
  put('incomeCategories', { id: 'inc:hamdan', code: 'hamdan', nameEn: 'Hamdan', nameRu: 'Hamdan', active: true });
  put('incomeCategories', { id: 'inc:scrap', code: 'scrap', nameEn: 'Scrap metal sold', nameRu: 'Металлолом', active: true });

  const CARS = [
    ['Toyota', 'Camry'], ['Nissan', 'Patrol'], ['Honda', 'Accord'], ['Mitsubishi', 'Canter'], ['Toyota', 'Hiace'], ['Hyundai', 'H-1'], ['Mercedes-Benz', 'E-Class'], ['Lexus', 'LX 570'], ['Kia', 'Sportage'], ['Ford', 'Explorer'],
  ];
  const PEOPLE = ['Omar Khalid', 'Yusuf Karimov', 'Rashid Al Farsi', 'Daniel Okoye', 'Sara Mansoor', 'Anil Verma'];
  const companies = [
    put('customers', { id: 'c:desert', name: 'Samir', companyName: 'Desert Line Transport LLC', type: 'company', billing: 'month', payDay: 15 }),
    put('customers', { id: 'c:palm', name: '', companyName: 'Blue Palm Laundry LLC', type: 'company', billing: 'month', payDay: 25 }),
  ];
  const people = PEOPLE.map((name, i) => put('customers', { id: `c:p${i}`, name, type: 'person' }));
  const SHOPS = ['Al Noor Auto Spare Parts Trading LLC', 'Falcon Used Parts', 'City Lubricants', 'Star AC Parts'].map((name, i) => put('suppliers', { id: `s:${i}`, name }));
  const STAFF = ['Rustam Alimov', 'Bilal Hussain'].map((name, i) => put('employees', { id: `e:${i}`, name, role: 'mechanic', active: true, monthlySalaryFils: 300_000 }));
  const PARTS = [['FRONT BRAKE PADS', 2], ['ALTERNATOR', 1], ['WHEEL BEARING LEFT AND RIGHT', 2], ['RADIATOR', 1], ['ENGINE OIL 5W30', 4], ['AC COMPRESSOR', 1], ['SUSPENSION ARM', 1], ['OIL FILTER', 1], ['WATER PUMP WITH GASKET', 1]];

  // The cash box, as the garage counts it.
  let box = 250_000;
  let open = [];
  let opened = box;
  const move = (when, dir, f, x) => {
    box += dir === 'in' ? f : -f;
    open.push(put('cashMovements', { id: `m:${r.cashMovements?.length ?? 0}`, at: when, direction: dir, amountFils: f, reason: 'manual', ...x }));
  };
  let n = 0;
  const id = (p) => `${p}-${(n++).toString(36).padStart(3, '0')}`;
  let number = 400;
  const t0 = Date.parse(`${today}T00:00:00Z`);
  const clock = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

  const job = (d, customer, gross) => {
    const [make, model] = pick(CARS);
    const v = put('vehicles', { id: id('v'), make, model, customerId: customer.id, plate: { emirate: 'DXB', code: pick(['A', 'F', 'K', 'L', 'M']), number: String(10_000 + Math.floor(rnd() * 89_000)) } });
    // Most cars were photographed when they came.
    const pic = number % 4 ? `cv-${v.id}` : undefined;
    if (pic) covers.push([pic, `${make}-${model.replace(' 570', '')}`.toLowerCase().replace(/ /g, '-')]);
    if (pic) put('media', { id: pic, ownerType: 'vehicle', ownerId: v.id, slot: 'cover', kind: 'photo', createdAt: at(d, '09:01') });
    return put('orders', { id: id('o'), number: number++, customerId: customer.id, vehicleId: v.id, stage: 'in_work', createdAt: at(d, '09:00'), arrivedAt: at(d, '09:00'), gross });
  };
  // (its own dice: the rest of the garage stays as it was)
  let seed2 = 11;
  const rnd2 = () => ((seed2 = (seed2 * 1103515245 + 12345) % 2147483648) / 2147483648);
  const LINES = [['FRONT BRAKE PADS', 1, 'AFTERMARKET'], ['ENGINE OIL 5W30', 4, ''], ['RADIATOR', 1, 'GENUINE'], ['WHEEL BEARING LEFT AND RIGHT', 2, ''], ['COOLANT', 2, ''], ['OIL FILTER', 1, 'GENUINE · DENSO'], ['AC COMPRESSOR WITH MAGNETIC CLUTCH AND SEAL KIT', 1, 'USED · 1 MONTH WARRANTY']];
  /** Lines that come to the job's sum, its labour last. */
  const linesOf = (gross) => {
    const n = 1 + Math.floor(rnd2() * 4);
    const from = Math.floor(rnd2() * LINES.length);
    let left = gross;
    const row = (description, kind, qty, f, detail) => ({ description, kind, qty, unit: 'pcs', unitPriceFils: Math.round(f / 1.05 / qty), net: Math.round(f / 1.05), vatRateBp: 500, vat: f - Math.round(f / 1.05), gross: f, ...(detail ? { detail } : {}) });
    const out = [];
    for (let i = 0; i < n; i++) {
      const [name, qty, detail] = LINES[(from + i) % LINES.length];
      const f = Math.round((gross * (0.1 + rnd2() * 0.1)) / 105) * 105;
      left -= f;
      out.push(row(name, 'part', qty, f, detail));
    }
    return [...out, row(`LABOUR CHARGES: ${out.map((x) => x.description).slice(0, 2).join(', ')}`, 'labor', 1, left)];
  };
  const invoice = (o, d, hhmm) => {
    const c = r.customers.find((x) => x.id === o.customerId);
    const lines = linesOf(o.gross);
    const sum = (k) => lines.reduce((a, l) => a + l[k], 0);
    put('invoices', { id: `i-${o.id}`, orderId: o.id, type: 'tax_invoice', number: `INV-${d.slice(0, 4)}-${o.number}`, status: 'issued', currency: 'AED', issuedAt: at(d, hhmm), seller: { name: 'PALM HILL AUTO REPAIR GARAGE LLC', nameAr: 'كراج تلة النخيل', address: 'Industrial Area 4, Dubai', phone: '+97140000000', trn: '100000000000003' }, buyer: { name: c.companyName || c.name, phone: '+971500000000' }, lines, subtotalFils: sum('net'), vatFils: sum('vat'), totalFils: o.gross });
    o.stage = 'closed';
    o.closedAt = at(d, hhmm);
  };
  const pay = (o, d, hhmm, f, method) => {
    const p = put('payments', { id: id('p'), orderId: o.id, customerId: o.customerId, kind: r.invoices?.some((i) => i.orderId === o.id) ? 'payment' : 'prepayment', method, amountFils: f, receiptNumber: `RC-${n}`, receivedAt: at(d, hhmm), typedAt: at(d, hhmm) });
    if (method === 'cash') move(at(d, hhmm), 'in', f, { reason: 'payment', paymentId: p.id, orderId: o.id });
    return p;
  };
  const spend = (d, hhmm, f, method, x = {}, photo = true) => {
    const e = put('expenses', { id: id('x'), date: d, categoryId: 'cat:parts', amountFils: f, vatFils: 0, method, createdAt: at(d, hhmm), ...x });
    if (method === 'cash') move(at(d, hhmm), 'out', f, { reason: 'expense', expenseId: e.id });
    if (photo) shot('expense', e.id, 'receipt', at(d, hhmm), `ph-${e.id}`);
    return e;
  };
  const buy = (d, hhmm, o, method, f = 5_000 + Math.floor(rnd() * 900) * 100) => {
    const [name, qty] = pick(PARTS);
    const shop = pick(SHOPS);
    return spend(d, hhmm, f, method, { vendor: shop.name, supplierId: shop.id, ...(o ? { orderId: o.id } : {}), lines: rnd() > 0.6 ? [{ name, qty }, { name: 'GASKET', qty: 2 }, { name: 'COOLANT', qty: 1 }] : [{ name, qty }] });
  };

  const credits = [];
  // (what falls on the day off is done the day after)
  const due = new Set();
  for (let back = 38; back >= 0; back--) {
    const ms = t0 - back * DAY;
    const d = iso(ms);
    const w = new Date(ms).getUTCDay();
    for (const x of [20, 16, 12, 9, 7, 5, 4, 2]) if (x === back) due.add(x);
    if (w === 0 && back) continue; // the garage's day off
    const falls = (x) => due.delete(x);
    let h = 8.6;
    const step = () => clock((h += 0.35 + rnd() * 0.9));
    if (back % 13 === 12) {
      const f = 300_000;
      const i = put('incomes', { id: id('inc'), date: d, category: 'hamdan', amountFils: f, method: 'cash', createdAt: at(d, '08:20') });
      move(at(d, '08:20'), 'in', f, { reason: 'income', incomeId: i.id });
    }
    const jobs = 1 + Math.floor(rnd() * 2);
    for (let j = 0; j < jobs; j++) {
      const company = rnd() > 0.68;
      const c = company ? pick(companies) : pick(people);
      const o = job(d, c, 21_000 + Math.floor(rnd() * 1800) * 105);
      if (rnd() > 0.55 && !company && h < 15) pay(o, d, step(), 20_000, 'cash');
      if (h < 16) buy(d, step(), o, rnd() > 0.35 ? 'cash' : 'card');
      if (rnd() > 0.6 && h < 16) credits.push(buy(d, step(), o, 'credit'));
      if (!back && j === 0) continue; // still in work today
      const done = step();
      invoice(o, d, done);
      if (company) continue; // on its account, a month at a time
      const had = (r.payments ?? []).filter((p) => p.orderId === o.id).reduce((s, p) => s + p.amountFils, 0);
      if (rnd() > 0.88) {
        // Left on a debt.
        put('debts', { id: id('d'), orderId: o.id, customerId: c.id, amountFils: o.gross - had, dueDate: iso(ms + 7 * DAY), signatureMediaId: 'none', signedAt: at(d, done), status: 'open' });
        o.stage = 'delivered';
      } else pay(o, d, done, o.gross - had, pick(['cash', 'cash', 'card', 'transfer']));
    }
    if (back % 5 === 2 && credits.length > 2) {
      const e = credits.shift();
      const f = back % 10 === 2 ? Math.round(e.amountFils / 200) * 100 : e.amountFils;
      const cp = put('creditPayments', { id: id('cp'), expenseId: e.id, method: 'cash', amountFils: f, date: d, paidAt: at(d, step()) });
      move(cp.paidAt, 'out', f, { reason: 'expense', creditPaymentId: cp.id });
      if (f < e.amountFils) credits.push(e);
    }
    if (back % 6 === 3) spend(d, step(), 10_000, 'cash', { categoryId: 'cat:fuel', note: 'Petrol for the garage car' });
    if (falls(20)) spend(d, step(), 450_000, 'transfer', { categoryId: 'cat:rent', note: 'WORKSHOP RENT' }, false);
    if (falls(9)) spend(d, step(), 98_000, 'outside', { categoryId: 'cat:utilities', note: 'DEWA bill' }, false);
    const advance = falls(16);
    if (advance || back === 2) {
      for (const e of STAFF) {
        const f = advance ? 50_000 : 120_000;
        const x = spend(d, step(), f, 'cash', { categoryId: 'cat:salaries' }, false);
        const s = put('salaryPayments', { id: id('sp'), employeeId: e.id, month: d.slice(0, 7), kind: advance ? 'advance' : 'salary', amountFils: f, method: 'cash', paidAt: x.createdAt, expenseId: x.id, date: d, signatureMediaId: `sg-${x.id}` });
        shot('salary', s.id, 'signature', x.createdAt, `sg-${x.id}`);
      }
    }
    if (falls(5)) {
      // A customer paid him directly.
      const o = job(d, people[4], 157_500);
      invoice(o, d, '15:10');
      o.waived = { at: at(d, '15:12'), fils: 157_500, via: 'owner' };
    }
    if (falls(2)) {
      // Done, a part of it paid, the car still here.
      const o = job(d, people[2], 156_450);
      invoice(o, d, '16:20');
      Object.assign(o, { stage: 'ready', closedAt: undefined });
      pay(o, d, '16:25', 50_000, 'card');
    }
    if (falls(4)) {
      // One purchase, two ways.
      const split = 'split-1';
      spend(d, step(), 30_000, 'cash', { splitId: split, vendor: SHOPS[3].name, supplierId: 's:3', lines: [{ name: 'AC COMPRESSOR', qty: 1 }] });
      credits.push(spend(d, step(), 70_000, 'credit', { splitId: split, vendor: SHOPS[3].name, supplierId: 's:3', lines: [{ name: 'AC COMPRESSOR', qty: 1 }] }));
    }
    if (falls(7)) {
      const i = put('incomes', { id: id('inc'), date: d, category: 'scrap', amountFils: 35_000, method: 'cash', note: 'Old batteries and rims', createdAt: at(d, step()) });
      move(i.createdAt, 'in', i.amountFils, { reason: 'income', incomeId: i.id });
    }
    if (falls(12)) {
      // The company paid for its month before: several jobs in one.
      const jobs = r.orders.filter((o) => o.customerId === 'c:desert' && r.invoices.some((v) => v.orderId === o.id)).slice(0, 2);
      if (jobs.length) {
        const when = at(d, step());
        const f = jobs.reduce((s, o) => s + o.gross, 0);
        const i = put('incomes', { id: id('inc'), date: d, category: 'debt', customerId: 'c:desert', amountFils: f, method: 'cheque', createdAt: when });
        for (const o of jobs) put('payments', { id: id('p'), orderId: o.id, customerId: 'c:desert', kind: 'payment', method: 'cheque', amountFils: o.gross, receiptNumber: `RC-${n}`, receivedAt: when, incomeId: i.id });
        shot('income', i.id, 'proof', when, `ph-${i.id}`);
      }
    }
    if (back % 11 === 8) move(at(d, step()), 'out', Math.max(100_000, Math.floor(box / 300_000) * 100_000), { reason: 'collection', note: 'handed over' });
    if (back % 7 === 1) {
      const short = back === 8 ? -500 : 0;
      const c = put('cashClosings', { id: id('cc'), date: d, openingFils: opened, cashInFils: 0, cashOutFils: 0, expectedFils: box, actualFils: box + short, diffFils: short, ...(short ? { comment: 'Change given wrong' } : {}), cardTotalFils: 0, transferTotalFils: 0, closedAt: at(d, '21:30') });
      for (const m of open) m.closingId = c.id;
      open = [];
      box += short;
      opened = box;
    }
  }
  return { tables: r, photos, signs, covers, box };
}
module.exports = { records };
