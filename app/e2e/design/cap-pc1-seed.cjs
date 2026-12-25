/* A busy day of the made-up garage for the PC's board (the same as the phone's board has). Every name, number and sum is invented. */
exports.day = async function day(p) {
  p.page.setDefaultTimeout(9000);
  return p.page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
    const { runAt, addDays, nowIso, dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { quickInvoice, addPayment, createDebt } = await import('/src/services/money.ts');
    const { setHold, archiveJob } = await import('/src/services/flow.ts');
    const { setQueue } = await import('/src/services/workQueue.ts');
    const { demoSignature } = await import('/src/services/demoPhotos.ts');
    const at = (h, fn) => runAt(addDays(nowIso(), -h / 24), fn);
    const today = dubaiDate();
    const ids = {};
    const plate = (emirate, code, number) => ({ emirate, code, number });
    const line = (o, titleEn, aed, kind = 'part', x = {}) => addItem(o, { kind, block: 'A', titleEn, unitPriceFils: Math.round(aed * 100), ...x });
    await muteLocalWrites(async () => {
      const fleet = (await db.customers.toArray()).find((c) => c.companyName === 'Desert Logistics LLC');
      const job = (o) => checkIn({ name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, ...o });
      // a company's second car, with its driver and the time promised
      ids.hiace = await at(3.4, async () => {
        const v = await createVehicle(fleet.id, { plate: plate('DXB', 'Y', '40218'), make: 'Toyota', model: 'Hiace', year: 2021, color: 'White' });
        const o = await job({ vehicleId: v.id, complaint: 'Service 80,000 km, front brakes', driver: { name: 'Bilal Aslam', phone: '052 700 1144' } });
        await line(o.id, 'ENGINE OIL 5W-30', 165);
        await line(o.id, 'OIL FILTER', 45);
        await line(o.id, 'FRONT BRAKE PADS', 220);
        await line(o.id, 'LABOUR CHARGE', 180, 'labor');
        await db.orders.update(o.id, { promisedReadyAt: `${today}T20:30:00+04:00` });
        return o.id;
      });
      // asked of suppliers, no price yet
      ids.merc = await at(1.2, async () => {
        const o = await job({ plate: plate('DXB', 'W', '18422'), make: 'Mercedes-Benz', model: 'C-Class', year: 2022, name: 'Khalid Al Suwaidi', phone: '050 818 2204', complaint: 'Steering vibrates at 100 km/h' });
        await line(o.id, 'FRONT LOWER CONTROL ARM', 0, 'part', { qty: 2 });
        await line(o.id, 'STABILIZER LINK', 0, 'part', { qty: 2 });
        const items = await db.items.where('orderId').equals(o.id).toArray();
        const sup = (await db.suppliers.toArray()).filter((s) => s.phone).slice(0, 3);
        await db.orders.update(o.id, { asks: sup.map((s, i) => ({ id: `ask${i}`, supplierId: s.id, phone: s.phone.replace(/\D/g, ''), at: nowIso(), items: items.filter((x) => x.kind === 'part').map((x) => x.id), text: '', via: 'server' })) });
        return o.id;
      });
      // to be paid
      ids.bmw = await at(6, async () => {
        const o = await job({ plate: plate('DXB', 'H', '90317'), make: 'BMW', model: 'X5', year: 2020, name: 'Сергей Волков', phone: '058 331 9042', complaint: 'Замена аккумулятора' });
        await line(o.id, 'BATTERY 95AH AGM', 1150);
        await line(o.id, 'LABOUR CHARGE', 150, 'labor');
        return o.id;
      });
      await at(1.5, () => quickInvoice(ids.bmw));
      // paid, to be picked up
      ids.lc = await at(30, async () => {
        const o = await job({ plate: plate('DXB', 'D', '4471'), make: 'Toyota', model: 'Land Cruiser', year: 2023, name: 'Mariam Al Hashimi', phone: '050 662 7710', complaint: 'A/C weak' });
        await line(o.id, 'A/C GAS R134A', 180);
        await line(o.id, 'CABIN FILTER', 90);
        await line(o.id, 'LABOUR CHARGE', 200, 'labor');
        return o.id;
      });
      await at(2.2, async () => {
        const inv = await quickInvoice(ids.lc);
        await addPayment(ids.lc, { kind: 'payment', method: 'card', amountFils: inv.totalFils });
      });
      // just in: to look at
      ids.tucson = await at(0.6, async () => (await job({ plate: plate('SHJ', '2', '63180'), make: 'Hyundai', model: 'Tucson', year: 2021, name: 'Noura Saeed', phone: '056 240 1188', complaint: 'Knocking from the front left on bumps' })).id);
      // a price to find
      ids.xtrail = await at(2.6, async () => {
        const o = await job({ plate: plate('DXB', 'N', '55207'), make: 'Nissan', model: 'X-Trail', year: 2019, name: 'Deepak Nair', phone: '055 419 6603', complaint: 'Radiator leaks' });
        await line(o.id, 'RADIATOR', 0);
        await line(o.id, 'COOLANT 4L', 60);
        await line(o.id, 'LABOUR CHARGE', 250, 'labor');
        return o.id;
      });
      // stands: a part on its way, a warranty job, work outside
      ids.explorer = await at(50, async () => {
        const o = await job({ plate: plate('DXB', 'T', '21760'), make: 'Ford', model: 'Explorer', year: 2018, name: 'James Carter', phone: '052 903 4471', complaint: 'Gearbox jerks when cold' });
        await line(o.id, 'TRANSMISSION SOLENOID', 1240);
        await line(o.id, 'LABOUR CHARGE', 600, 'labor');
        return o.id;
      });
      await at(20, () => setHold(ids.explorer, 'part'));
      {
        const it = (await db.items.where('orderId').equals(ids.explorer).toArray())[0];
        await db.items.update(it.id, { outsource: { state: 'out', sentAt: nowIso() } });
        const old = (await db.orders.toArray()).find((o) => o.stage === 'closed');
        if (old) await db.orders.update(ids.explorer, { warrantyOfOrderId: old.id });
      }
      // to come tomorrow
      ids.sorento = await at(8, async () => (await job({ plate: plate('DXB', 'P', '7718'), make: 'Kia', model: 'Sorento', year: 2020, name: 'Layla Qasim', phone: '054 771 0932', complaint: 'Brake service', arrivedNow: false, bookedFor: `${shiftDay(today, 1)}T10:00:00+04:00` })).id);
      // debts
      const debt = async (h, o, lines, due) => {
        const x = await at(h, () => job(o));
        await at(h - 1, async () => {
          for (const [n, s, k] of lines) await line(x.id, n, s, k);
          const inv = await quickInvoice(x.id);
          await createDebt(x.id, inv.totalFils, due, await demoSignature(4));
        });
        await at(h - 2, async () => { const { changeStage } = await import('/src/services/orders.ts'); await db.orders.update(x.id, { stage: 'delivered', deliveredAt: nowIso(), stageChangedAt: nowIso() }); void changeStage; });
        return x.id;
      };
      const palm = await at(24 * 40, () => createCustomer({ name: 'Yusuf Rahman', phone: '052 610 4477', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'Blue Palm Rent a Car', source: 'other' }));
      const altima = await at(24 * 40, () => createVehicle(palm.id, { plate: plate('DXB', 'M', '30966'), make: 'Nissan', model: 'Altima', year: 2023, color: 'Black' }));
      const corolla = await at(24 * 40, () => createVehicle(palm.id, { plate: plate('DXB', 'M', '30971'), make: 'Toyota', model: 'Corolla', year: 2022, color: 'White' }));
      await debt(24 * 12, { vehicleId: altima.id, complaint: 'Front brakes' }, [['FRONT BRAKE PADS', 240, 'part'], ['FRONT BRAKE DISCS', 520, 'part'], ['LABOUR CHARGE', 180, 'labor']], shiftDay(today, 6));
      await debt(24 * 9, { vehicleId: corolla.id, complaint: 'Service' }, [['ENGINE OIL 0W-20', 190, 'part'], ['OIL FILTER', 35, 'part'], ['LABOUR CHARGE', 90, 'labor']], shiftDay(today, 6));
      await debt(24 * 16, { plate: plate('AJM', 'C', '2204'), make: 'Mitsubishi', model: 'Pajero', year: 2015, name: 'Рашид Каримов', phone: '058 120 7745', complaint: 'Стартер' }, [['STARTER MOTOR', 680, 'part'], ['LABOUR CHARGE', 200, 'labor']], shiftDay(today, -4));
      // the archive
      const done = async (h, o, lines) => {
        const x = await at(h, () => job(o));
        await at(h - 2, async () => {
          for (const [n, s, k] of lines) await line(x.id, n, s, k);
          const inv = await quickInvoice(x.id);
          await addPayment(x.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
        });
        await at(h - 3, () => db.orders.update(x.id, { stage: 'closed', deliveredAt: nowIso(), closedAt: nowIso(), stageChangedAt: nowIso() }));
        return x.id;
      };
      await done(28, { plate: plate('DXB', 'F', '61044'), make: 'Lexus', model: 'LX', year: 2020, name: 'Hamad Al Ketbi', phone: '050 977 3120', complaint: 'Service' }, [['ENGINE OIL 5W-30', 320, 'part'], ['OIL FILTER', 85, 'part'], ['LABOUR CHARGE', 150, 'labor']]);
      await done(54, { plate: plate('DXB', 'L', '87340'), make: 'Toyota', model: 'Corolla', year: 2021, name: 'Grace Mendoza', phone: '056 118 9930', complaint: 'Rear brakes' }, [['REAR BRAKE PADS', 160, 'part'], ['LABOUR CHARGE', 120, 'labor']]);
      await done(80, { plate: plate('SHJ', '1', '20915'), make: 'Mitsubishi', model: 'Pajero', year: 2017, name: 'Tariq Mahmoud', phone: '055 602 8814', complaint: 'Front shocks' }, [['FRONT SHOCK ABSORBER', 760, 'part'], ['LABOUR CHARGE', 300, 'labor']]);
      ids.off = await at(26 * 3, async () => {
        const o = await job({ plate: plate('DXB', 'S', '11873'), make: 'Nissan', model: 'Altima', year: 2016, name: 'Peter Novak', phone: '058 505 2261', complaint: 'Paint of the bumper' });
        await line(o.id, 'FRONT BUMPER PAINT', 450, 'labor');
        return o.id;
      });
      await at(26 * 2, () => archiveJob(ids.off, true));
      const all = await db.orders.toArray();
      const veh = new Map((await db.vehicles.toArray()).map((v) => [v.id, v]));
      const of = (make, model, stage) => all.filter((o) => veh.get(o.vehicleId)?.make === make && veh.get(o.vehicleId)?.model === model && !['closed', 'delivered', 'cancelled'].includes(o.stage) && (!stage || o.stage === stage))[0]?.id;
      ids.patrol = of('Nissan', 'Patrol');
      ids.rx = of('Lexus', 'RX 350');
      ids.camry = of('Toyota', 'Camry');
      ids.accord = of('Honda', 'Accord');
      ids.sportage = of('Kia', 'Sportage');
      ids.fleet = fleet.id;
      ids.palm = palm.id;
      await setQueue([ids.rx, ids.patrol, ids.hiace]);
    });
    (await import('/src/ui/deskBoard.ts')).togglePinned(ids.accord);
    // the demo's cars photographed anew at the gate: a photo of the board drawn before keeps its old address
    {
      const { stockCarFile } = await import('/src/domain/stockCars.ts');
      const { setCover } = await import('/src/services/cover.ts');
      const demo = [ids.patrol, ids.rx, ids.camry, ids.accord, ids.sportage, (await db.orders.toArray()).find((o) => o.stage === 'booked' && o.customerId === ids.fleet)?.id].filter(Boolean);
      for (const id of demo) {
        const o = await db.orders.get(id);
        const v = await db.vehicles.get(o.vehicleId);
        const name = stockCarFile(v.make, v.model);
        if (name) await setCover(v.id, await fetch('/cars/' + name + '.jpg').then((r) => r.blob()), id);
      }
    }
    return ids;
  });
};
