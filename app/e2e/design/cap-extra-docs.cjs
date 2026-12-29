/* The papers the garage gives, drawn by the app itself over the invented December → docs/<name>-<page>.png (A4 ×2).  node cap-extra.cjs docs [names…] */
const fs = require('fs');
const path = require('path');
const { open, launch, HERE } = require('./lib.cjs');
const month = require('./cap-money-seed.cjs');
const more = require('./cap-more-seed.cjs');
const OUT = path.join(__dirname, 'docs');
void HERE;
module.exports = async (_part, names) => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await launch();
  const p = await open(b, 'phone');
  const { page } = p;
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
    await muteLocalWrites(async () => {
      // the invented garage
      const l = Object.assign(document.createElement('canvas'), { width: 320, height: 320 }), g = l.getContext('2d');
      g.fillStyle = '#1f3a5f'; g.beginPath(); g.roundRect(0, 0, 320, 320, 64); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 20; g.lineCap = 'round'; g.beginPath(); g.moveTo(70, 210); g.lineTo(70, 130); g.lineTo(160, 78); g.lineTo(250, 130); g.lineTo(250, 210); g.stroke(); g.fillStyle = '#f2a33a'; g.beginPath(); g.roundRect(108, 172, 104, 62, 16); g.fill();
      await db.settings.update('main', { logoDataUrl: l.toDataURL('image/png'), name: 'MY GARAGE LLC', nameAr: 'ماي كراج ش.ذ.م.م', address: 'Al Quoz Industrial Area 3, Dubai, U.A.E.', addressAr: 'القوز الصناعية 3، دبي، الإمارات العربية المتحدة', phone: '+971 4 555 0100', email: 'garage@example.com', trn: '100000000000003', bankDetails: 'Emirates Bank · MY GARAGE LLC\nIBAN AE00 0000 0000 0000 0000 000' });
    });
  });
  await month(p);
  await more.scans(p);
  const base = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
    const { runAt, dubaiDate } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { demoSignature } = await import('/src/services/demoPhotos.ts');
    const est = await import('/src/services/estimate.ts');
    const flow = await import('/src/services/flow.ts');
    const M = await import('/src/services/money.ts');
    const G = await import('/src/services/lineGroups.ts');
    const Q = await import('/src/services/quoteOptions.ts');
    const I = await import('/src/services/inspections.ts');
    const today = dubaiDate();
    const ids = {};
    const hours = (h, fn) => runAt(new Date(Date.now() - h * 3600e3).toISOString(), fn);
    const plate = (emirate, code, number) => ({ emirate, code, number });
    await muteLocalWrites(async () => {
      const car = (o) => checkIn({ docLanguage: 'en', arrivedNow: true, ...o });
      const add = (o, titleEn, aed, kind = 'part', x = {}) => est.addItem(o, { kind, block: 'A', titleEn, unitPriceFils: Math.round(aed * 100), ...x });
      // ---- a quote with recommendations
      const q = await hours(6, () => car({ plate: plate('DXB', 'M', '8045'), make: 'Toyota', model: 'Land Cruiser', year: 2017, vin: 'JTMHY7AJ5H4012088', name: 'Khalid Mansour', phone: '050 804 5080', complaint: 'Oil leak from the engine, check before a long trip', mileageKm: 151200 }));
      await db.orders.update(q.id, { mileageKm: 151200 });
      await hours(5, async () => {
        await add(q.id, 'VALVE COVER GASKET', 240, 'part', { detail: 'GENUINE' });
        await add(q.id, 'WATER PUMP', 520, 'part', { detail: 'OEM' });
        await add(q.id, 'DRIVE BELT', 160);
        await add(q.id, 'COOLANT', 60, 'part', { qty: 2 });
        await add(q.id, 'LABOUR CHARGE', 450, 'labor');
        const adv = await G.addLineGroup(q.id, 'advice');
        await add(adv.id && q.id, 'FRONT SHOCK ABSORBERS', 0, 'part', { qty: 2, group: adv.id });
        await add(q.id, 'REAR BRAKE PADS', 180, 'part', { group: adv.id, detail: 'GENUINE' });
      });
      ids.quote = (await hours(4, () => est.sendVersion(q.id, { via: 'whatsapp' }))).id;
      // ---- two groups of work
      const gr = await hours(9, () => car({ plate: plate('DXB', 'K', '39127'), make: 'Nissan', model: 'Patrol', year: 2020, vin: 'JN8AY2NY5L9014477', name: 'Salem Al Nuaimi', phone: '050 312 9040', complaint: 'Service and front brakes' }));
      await add(gr.id, 'ENGINE OIL 5W-30', 45, 'part', { qty: 7, detail: 'GENUINE' }); await add(gr.id, 'OIL FILTER', 55, 'part', { detail: 'GENUINE' }); await add(gr.id, 'LABOUR CHARGE', 100, 'labor');
      const second = await G.addLineGroup(gr.id, 'parts');
      await G.renameLineGroup(gr.id, second.id, 'Front brakes');
      await add(gr.id, 'FRONT BRAKE PADS', 420, 'part', { group: second.id, detail: 'GENUINE' }); await add(gr.id, 'FRONT BRAKE DISCS', 380, 'part', { group: second.id, qty: 2 }); await add(gr.id, 'BRAKE SERVICE', 200, 'labor', { group: second.id });
      ids.groups = gr.id;
      await G.setGroupsAre(gr.id, 'choice');
      const pr = await hours(9, () => car({ plate: plate('DXB', 'P', '60283'), make: 'Audi', model: 'Q7', year: 2019, vin: 'WAUZZZ4M2KD004418', name: 'Martin Keller', phone: '054 220 7718', complaint: 'Service, suspension noise' }));
      await add(pr.id, 'ENGINE OIL 5W-40', 60, 'part', { qty: 8, detail: 'GENUINE' }); await add(pr.id, 'OIL FILTER', 95, 'part', { detail: 'GENUINE' }); await add(pr.id, 'LABOUR CHARGE', 120, 'labor');
      const susp = await G.addLineGroup(pr.id, 'parts');
      await G.renameLineGroup(pr.id, susp.id, 'Suspension');
      await add(pr.id, 'LOWER CONTROL ARM', 640, 'part', { group: susp.id, detail: 'OEM', qty: 2 }); await add(pr.id, 'WHEEL ALIGNMENT', 180, 'labor', { group: susp.id }); await add(pr.id, 'LABOUR CHARGE', 350, 'labor', { group: susp.id });
      ids.parts = (await hours(4, () => est.sendVersion(pr.id, { via: 'whatsapp' }))).id;
      // ---- two more people who owe
      for (const [d, o, lines, paid] of [[12, { plate: plate('DXB', 'S', '18846'), make: 'Mazda', model: 'CX-5', year: 2018, name: 'Elena Popescu', phone: '055 903 7712', complaint: 'Clutch' }, [['ENGINE MOUNT', 460], ['LABOUR CHARGE', 240, 'labor']], 300], [6, { plate: plate('SHJ', '1', '77350'), make: 'Toyota', model: 'Hilux', year: 2016, name: 'Arjun Pillai', phone: '050 771 2093', complaint: 'Alternator' }, [['ALTERNATOR', 780], ['LABOUR CHARGE', 180, 'labor']], 0]]) {
        const x = await hours(d * 24, () => car(o));
        await hours(d * 24 - 3, async () => { for (const [t, a, k] of lines) await add(x.id, t, a, k); const i = await M.quickInvoice(x.id); if (paid) await M.addPayment(x.id, { kind: 'payment', method: 'cash', amountFils: paid * 100 }); await M.createDebt(x.id, i.totalFils - paid * 100, new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10), await demoSignature(3)); await db.orders.update(x.id, { stage: 'delivered', deliveredAt: new Date(Date.now() - d * 864e5).toISOString() }); });
      }
      // ---- genuine or not: the options
      const op = await hours(8, () => car({ plate: plate('SHJ', '3', '40718'), make: 'Honda', model: 'Accord', year: 2017, vin: '1HGCR2F53HA027719', name: 'Hana Suzuki', phone: '055 214 6680', complaint: 'Squeak when braking' }));
      const gp = await add(op.id, 'FRONT BRAKE PADS', 380, 'part', { detail: 'GENUINE' }); const ap = await add(op.id, 'FRONT BRAKE PADS', 190, 'part', { detail: 'AFTERMARKET · BREMBO' }); const lb = await add(op.id, 'LABOUR CHARGE', 120, 'labor');
      await Q.addQuoteOption(op.id); await Q.addQuoteOption(op.id);
      const now = (await db.orders.get(op.id)).quoteOptions;
      await db.orders.update(op.id, { quoteOptions: now.map((x, i) => ({ ...x, name: i ? 'Aftermarket' : 'Genuine', itemIds: [i ? ap.id : gp.id, lb.id] })) });
      ids.options = op.id;
      // ---- an invoice: a discount, an advance, and one of lines without VAT
      const inv = await hours(50, () => car({ plate: plate('AUH', '11', '70418'), make: 'Lexus', model: 'RX', year: 2021, vin: '2T2HZMDA5MC287716', name: 'Layla Haddad', phone: '056 770 4120', complaint: 'Rear brakes, engine mount' }));
      await hours(48, async () => {
        await add(inv.id, 'REAR BRAKE PADS', 340, 'part', { detail: 'GENUINE' }); await add(inv.id, 'REAR BRAKE DISCS', 460, 'part', { qty: 2, detail: 'OEM' }); await add(inv.id, 'ENGINE MOUNT', 780, 'part', { detail: 'GENUINE' }); await add(inv.id, 'WHEEL ALIGNMENT', 120, 'labor'); await add(inv.id, 'LABOUR CHARGE', 420, 'labor');
        const { setDiscount } = await import('/src/services/discount.ts').catch(() => ({}));
        await setDiscount(inv.id, { pctBp: 500 });
        await M.addPayment(inv.id, { kind: 'payment', method: 'transfer', amountFils: 100000 });
        ids.invoice = (await M.quickInvoice(inv.id)).id;
      });
      const nv = await hours(30, () => car({ plate: plate('DXB', 'B', '14402'), make: 'Hyundai', model: 'Tucson', year: 2019, name: 'Peter Novak', phone: '058 440 1193', complaint: 'Used mirror' }));
      await hours(29, async () => { await add(nv.id, 'SIDE MIRROR LEFT', 350, 'part', { detail: 'USED', vatRateBp: 0 }); await add(nv.id, 'LABOUR CHARGE', 80, 'labor', { vatRateBp: 0 }); ids.noVat = (await M.quickInvoice(nv.id)).id; });
      // ---- an invoice taken back
      const cn = await hours(76, () => car({ plate: plate('DXB', 'C', '55190'), make: 'Kia', model: 'Sportage', year: 2020, name: 'Desert Logistics LLC', phone: '052 555 3434', complaint: 'Battery', type: 'company', companyName: 'Desert Logistics LLC' }));
      await hours(74, async () => { await add(cn.id, 'BATTERY 70AH', 420); await add(cn.id, 'LABOUR CHARGE', 40, 'labor'); const i = await M.quickInvoice(cn.id); ids.credit = (await M.issueCreditNote(i.id, 'Wrong battery billed, returned to the shop')).id; });
      // ---- the car's points
      const all = await db.orders.toArray();
      const by = (n) => all.find((o) => o.number === n);
      const jc = by(356);
      const jv = await db.vehicles.get(jc.vehicleId);
      const x5 = await hours(3, () => car({ plate: plate('DXB', 'W', '26618'), make: 'BMW', model: 'X5', year: 2021, vin: '5UXCR6C05M9F44120', color: 'Black', name: 'Nadia Karim', phone: '050 118 7742', complaint: 'Polishing, check the bumper' }));
      await db.vehicles.update(x5.vehicleId, { color: 'Black' });
      void jv;
      const im = await fetch('/cars/bmw-x5.jpg').then((r) => r.blob()).then(createImageBitmap);
      const pic = async (z, dx, dy) => { const c = new OffscreenCanvas(1200, 900); const s = Math.max(1200 / im.width, 900 / im.height) * z; c.getContext('2d').drawImage(im, (1200 - im.width * s) * dx, (900 - im.height * s) * dy, im.width * s, im.height * s); return c.convertToBlob({ type: 'image/jpeg', quality: 0.88 }); };
      const card = await I.getOrCreateInspection(x5.id, 'intake');
      const m1 = await I.addDamageMark(card.id, { view: 'left', x: 0.36, y: 0.55, type: 'scratch', part: 'doorFront.l' });
      const m2 = await I.addDamageMark(card.id, { view: 'front', x: 0.3, y: 0.62, type: 'dent', part: 'bumperFront' });
      await I.addDamageMark(card.id, { view: 'top', x: 0.5, y: 0.2, type: 'chip', part: 'bonnet' }).catch((e) => console.log(e.message));
      await I.addMarkPhoto(m1.id, await pic(2.4, 0.62, 0.62)); await I.addMarkPhoto(m1.id, await pic(3.2, 0.7, 0.7)); await I.addMarkPhoto(m2.id, await pic(2.6, 0.12, 0.72));
      ids.card = x5.id;
      const insp = await db.inspections.toArray();
      const act = (n, k) => insp.find((i) => i.orderId === by(n)?.id && i.kind === k)?.id;
      ids.intake = act(351, 'intake'); ids.handover = act(350, 'handover');
      ids.profit = by(371).id;
      { const shops = await db.suppliers.toArray(); const of = (n) => shops.find((x) => x.name === n)?.id; for (const i of await db.items.where('orderId').equals(ids.profit).toArray()) if (i.costPriceFils) await db.items.update(i.id, { supplierId: of(/ALIGN/.test(i.titleEn) ? 'Star Alignment' : 'Al Quoz Auto Parts') }); }
      const invs = await db.invoices.toArray();
      ids.paid = invs.find((i) => i.orderId === by(363).id).id;
      ids.companyInvoice = invs.find((i) => i.orderId === by(365).id).id;
      ids.part = invs.find((i) => i.orderId === by(368).id).id;
      ids.receipt = (await db.payments.toArray()).find((x) => x.orderId === by(371).id).id;
      ids.debt = (await db.debts.toArray()).find((d) => d.orderId === by(368).id).id;
      const debtIn = (await db.incomes.toArray()).filter((i) => i.category === 'debt').sort((a, z) => z.date.localeCompare(a.date));
      ids.companyPaid = debtIn.find((i) => i.amountFils === 120000)?.id ?? debtIn[0].id;
      void flow; void demoSignature; void today;
    });
    // ---- the scanner's sums in English, asked for as its screen does
    const { askSummary } = await import('/src/services/diagSummary.ts');
    const { explainDiag } = await import('/src/services/dtcAi.ts');
    const { diagInput } = await import('/src/domain/diagSummary.ts');
    const { getScannerPrefs } = await import('/src/services/scanDiags.ts');
    const d = await db.scanDiags.get('sd_mg_2');
    const others = (await db.scanDiags.where('vin').equals(d.vin).toArray()).filter((x) => x.id !== d.id);
    ids.sum = !!(await askSummary(diagInput(d, others, (await getScannerPrefs()).unit), 'ru'));
    ids.explained = (await explainDiag(d, 'ru')).got.size;
    return ids;
  });
  const ids = { ...p.ids, ...base };
  console.log('ai', base.sum, base.explained);
  const mon = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 7);
  /* name, title, code, what makes it; `max` — so many of its pages */
  const DOCS = [
    ['quotation', 'Смета (и рекомендации)', 'src/pdf/documents.tsx, src/pdf/advice.tsx', `(await D.versionPdf(ids.quote)).blob`],
    ['quotation-parts', 'Смета: части ремонта', 'src/pdf/documents.tsx', `(await D.versionPdf(ids.parts)).blob`],
    ['quotation-groups', 'Смета: группы на выбор', 'src/pdf/documents.tsx', `(await D.quotationGroupsPdf(ids.groups)).blob`],
    ['quotation-options', 'Смета: варианты', 'src/pdf/documents.tsx', `(await D.quoteOptionsPdf(ids.options)).blob`],
    ['invoice', 'Инвойс компании, с VAT', 'src/pdf/invoicePage.tsx, src/pdf/garage.tsx', `(await D.invoicePdf(ids.companyInvoice)).blob`],
    ['invoice-paid', 'Инвойс оплачен', 'src/pdf/invoicePage.tsx, src/pdf/garage.tsx', `(await D.invoicePdf(ids.paid)).blob`],
    ['invoice-part', 'Инвойс: скидка и аванс', 'src/pdf/invoicePage.tsx, src/pdf/garage.tsx', `(await D.invoicePdf(ids.invoice)).blob`],
    ['invoice-no-vat', 'Инвойс без VAT', 'src/pdf/invoicePage.tsx, src/pdf/garage.tsx', `(await D.invoicePdf(ids.noVat)).blob`],
    ['credit-note', 'Кредит-нота', 'src/pdf/invoicePage.tsx, src/pdf/documents.tsx', `(await D.invoicePdf(ids.credit)).blob`],
    ['receipt', 'Квитанция оплаты заказа', 'src/pdf/documents.tsx', `(await D.receiptPdf(ids.receipt)).blob`],
    ['debt-receipt', 'Квитанция оплаты долга', 'src/pdf/documents.tsx', `(await D.debtReceiptPdf(ids.companyPaid)).blob`],
    ['debt', 'Расписка о долге', 'src/pdf/documents.tsx', `(await D.debtPdf(ids.debt)).blob`],
    ['statement', 'Выписка компании', 'src/pdf/statement.tsx', `(await B.statementPdf(ids.palm, undefined, { invoices: false })).blob`],
    ['debtors', 'Нам должны', 'src/pdf/debtors.tsx', `(await B.debtorsPdf()).blob`],
    ['customer-report', 'Отчёт клиенту за период', 'src/pdf/customerReport.tsx', `(await (await import('/src/pdf/customerReport.tsx')).renderCustomerReport(ids.palm, from2, today)).blob`, 3],
    ['job-card', 'Job card: повреждения', 'src/pdf/jobCard.tsx', `(await D.jobCardPdf(ids.card)).blob`],
    ['check-in', 'Акт приёмки', 'src/pdf/documents.tsx', `(await D.inspectionPdf(ids.intake)).blob`],
    ['hand-over', 'Акт выдачи', 'src/pdf/documents.tsx', `(await D.inspectionPdf(ids.handover)).blob`],
    ['diagnostic', 'Диагностика сканером', 'src/pdf/scanDiag.tsx', `(await S.scanDiagPdf('sd_mg_2', { lang: 'en' })).blob`],
    ['diagnostic-ai', 'Диагностика с выводом ИИ', 'src/pdf/scanDiag.tsx', `(await S.scanDiagPdf('sd_mg_2', { lang: 'ru' })).blob`],
    ['payslip', 'Расчётный лист', 'src/pdf/payslip.tsx', `(await (await import('/src/services/payroll.ts')).payslipPdf(ids.faisal, mon)).blob`],
    ['owner-check', 'Проверка владельцу', 'src/pdf/ownerCheck.tsx', `(await (await import('/src/services/ownerCheck.ts')).ownerCheckFile(ids.profit, 'en')).pdf`],
    ['day', 'Отчёт дня', 'src/pdf/dayReport.tsx', `(await (await import('/src/services/dayReport.ts')).dayReportFile(today)).pdf.blob`],
    ['finance', 'Отчёт за период', 'src/pdf/finance.tsx', `(await (await (await import('/src/services/financePdf.ts')).reportFiles({ from: mon + '-01', to: today }, 'en')).pdf())`, 4],
    ['owe', 'Долг поставщику — владельцу', 'src/pdf/owePaper.tsx', `(await (await import('/src/services/owePaper.ts')).owePdf({ expenseId: ids.credit0 })).blob`],
    ['papers', 'Чек магазина с нашим инвойсом', 'src/pdf/documents.tsx', `(await D.expenseFilePdf(ids.shopPaper)).blob`],
  ];
  ids.credit0 = p.ids.credit;
  ids.shopPaper = p.ids.receipt;
  const listFile = path.join(__dirname, 'tmp-extra', 'docs.json');
  const known = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8')) : {};
  for (const [name, title, code, expr, max = 9] of DOCS) {
    if (names.length && !names.includes(name)) continue;
    try {
      const pages = await page.evaluate(
        async ({ ids, expr, mon, scale }) => {
          const run = new Function('imp', 'ids', 'mon', 'today', 'last', 'from2', `return (async () => { const [D, B, S] = await Promise.all(['/src/services/documents.ts', '/src/services/debtDocs.ts', '/src/services/scanDiags.ts'].map(imp)); return ${expr.replace(/await import\(/g, 'await imp(')}; })()`);
          const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
          const back = (n) => { const [y, m] = mon.split('-').map(Number); return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7); };
          const got = await run((s) => import(s), ids, mon, today, back(1), `${back(2)}-01`);
          const blob = got instanceof Blob ? got : (got?.blob ?? got?.pdf);
          if (!(blob instanceof Blob)) throw new Error(`not a file: ${got && Object.keys(got)}`);
          const { loadPdfjs } = await import('/src/services/pdfText.ts');
          const pdfjs = await loadPdfjs();
          const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
          const out = [];
          for (let i = 1; i <= doc.numPages; i++) {
            const pg = await doc.getPage(i);
            const one = pg.getViewport({ scale: 1 });
            const vp = pg.getViewport({ scale });
            const c = Object.assign(document.createElement('canvas'), { width: Math.round(vp.width), height: Math.round(vp.height) });
            await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
            out.push({ u: c.toDataURL('image/png'), w: Math.round(one.width), h: Math.round(one.height) });
          }
          return out;
        },
        { ids, expr, mon, scale: 2 },
      );
      for (const f of fs.readdirSync(OUT)) if (new RegExp(`^${name}-\\d+\\.png$`).test(f)) fs.unlinkSync(path.join(OUT, f));
      const some = pages.slice(0, max);
      some.forEach((x, i) => fs.writeFileSync(path.join(OUT, `${name}-${i + 1}.png`), Buffer.from(x.u.split(',')[1], 'base64')));
      known[`doc-${name}`] = { title, code, pages: some.map((_, i) => `docs/${name}-${i + 1}.png`), w: some[0].w, h: Math.max(...some.map((x) => x.h)), of: pages.length };
      console.log(`doc ${name} pages ${pages.length} ${pages.map((x) => `${x.w}×${x.h}`).join(' ')}`);
    } catch (e) {
      console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' | ')}`);
    }
  }
  fs.writeFileSync(listFile, JSON.stringify(known, null, 1));
  await b.close();
  process.exit(0);
};
