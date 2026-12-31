/* «Доска и приёмка» — the board, the search, the camera and «Новый заказ» of the phone.  node cap-board.cjs <part>…  (parts — at the end) */
const fs = require('fs');
const path = require('path');
const { open, launch } = require('./lib.cjs');
const TMP = path.join(__dirname, 'tmp-board');
const car64 = (n) => fs.readFileSync(path.join(__dirname, 'pics', n)).toString('base64');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);

/** A busier day than the demo's: a company with two cars, a car waiting on suppliers, one that stands, invoices to pay, debts, an archive. */
async function day(p) {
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
    // «Зам»'s count comes a few seconds after the scene
    for (let i = 0; i < 40 && !/^[5-9]/.test(document.querySelector('.zam-corner')?.textContent.trim() ?? ''); i++) await new Promise((r) => setTimeout(r, 400));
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
}

/** The camera films a picture of ours (a made-up plate, a made-up receipt). */
async function camera(p, b64) {
  await p.page.evaluate(async (b64) => {
    const im = new Image();
    im.src = 'data:image/jpeg;base64,' + b64;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    const g = c.getContext('2d');
    let n = 0;
    const paint = () => (g.drawImage(im, 0, 0), (g.fillStyle = n++ % 2 ? '#222' : '#232323'), g.fillRect(0, c.height - 2, 2, 2));
    paint();
    clearInterval(window.__camT);
    window.__camT = setInterval(paint, 80);
    const s = c.captureStream(15);
    window.__camPoster = c.toDataURL('image/jpeg', 0.88);
    navigator.mediaDevices.getUserMedia = async () => s.clone();
  }, b64);
}
/** The live picture as a still one: a picture of its own in the camera's place (the serializer turns a video into an img without its `object-fit: contain`). */
const poster = (p) => p.page.evaluate(async () => {
  document.querySelectorAll('img[data-still-cam]').forEach((e) => e.remove());
  const v = document.querySelector('.cam-video');
  if (!v) return;
  const i = new Image();
  i.className = 'cam-video';
  i.dataset.stillCam = '';
  i.src = window.__camPoster;
  await i.decode();
  v.after(i);
  v.style.display = 'none';
});
/** The AI card's ring: the app cuts it with `mask-composite: exclude`, which the serializer drops — here the same ring by clip-path. */
const ring = (p) => p.page.evaluate(() => {
  const b = document.querySelector('.ai-toast') ?? document.querySelector('[data-ai-notice]');
  const host = [b, ...b.querySelectorAll('*'), b.parentElement, b.parentElement.parentElement].find((e) => /conic/.test(getComputedStyle(e, '::after').backgroundImage) || /conic/.test(getComputedStyle(e, '::before').backgroundImage));
  const at = /conic/.test(getComputedStyle(host, '::after').backgroundImage) ? '::after' : '::before';
  const c = getComputedStyle(host, at);
  const w = parseFloat(c.width), h = parseFloat(c.height), r = parseFloat(c.borderTopLeftRadius), d = parseFloat(c.paddingTop);
  const box = (x, W, H, R) => `M${x + R} ${x}H${x + W - R}A${R} ${R} 0 0 1 ${x + W} ${x + R}V${x + H - R}A${R} ${R} 0 0 1 ${x + W - R} ${x + H}H${x + R}A${R} ${R} 0 0 1 ${x} ${x + H - R}V${x + R}A${R} ${R} 0 0 1 ${x + R} ${x}Z`;
  host.dataset.mgRing = '';
  const s = document.createElement('style');
  s.textContent = `[data-mg-ring]${at}{-webkit-mask:none!important;mask:none!important;clip-path:path(evenodd,"${box(0, w, h, r)}${box(d, w - 2 * d, h - 2 * d, r - d)}")!important}`;
  document.head.append(s);
});

const TOP = '.screen[data-role="top"]';
const CODE = { board: 'src/features/board/BoardPage.tsx, src/features/board/JobRow.tsx', neu: 'src/features/orders/NewOrderPage.tsx, src/features/orders/PlateBlock.tsx', quick: 'src/features/quick/QuickActions.tsx' };
const ROWS = [['.job-card-open', 'phone-job'], ['.zam-corner', 'phone-zam'], ['[data-more]', 'phone-more'], ['.tab-plus', 'phone-camera'], ['[data-board-queue]', 'phone-board-queue'], ['[data-quick="me"]', 'phone-board-me'], ['[data-quick="client"]', 'phone-board-client'], ['[data-quick="supplier"]', 'phone-board-supplier'], ['[data-quick="mech"]', 'phone-board-mech'], ['[data-quick="away"]', 'phone-board-away'], ['[data-quick="debts"]', 'phone-board-debts'], ['[data-quick="archive"]', 'phone-board-archive'], ['[data-quick="all"]', 'phone-board'], ['[data-quick-customer]', 'phone-board-customer']];

function hands(p) {
  const { page } = p;
  let cdp;
  const touch = async (type, pts) => {
    cdp ??= await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  };
  const box = async (sel) => {
    await page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); if (r.top < 150 || r.bottom > 720) el.scrollIntoView({ block: 'center' }); });
    await page.waitForTimeout(350);
    return page.locator(sel).first().boundingBox();
  };
  const hold = async (sel, ms = 750) => {
    const b = await box(sel);
    const pt = { x: b.x + b.width * 0.55, y: b.y + b.height / 2 };
    await touch('touchStart', [pt]);
    await page.waitForTimeout(ms);
    await touch('touchEnd', []);
    await page.waitForTimeout(700);
  };
  const swipe = async (sel, from, to) => {
    const b = await box(sel);
    const y = b.y + b.height / 2;
    await touch('touchStart', [{ x: from, y }]);
    for (let i = 1; i <= 10; i++) {
      await touch('touchMove', [{ x: from + ((to - from) * i) / 10, y }]);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(120);
    await touch('touchEnd', []);
    await page.waitForTimeout(700);
  };
  const row = (id) => `${TOP} .job-row:has([data-x="${id}"])`;
  const blur = () => page.evaluate(() => document.activeElement?.blur?.());
  /** One screen: alone in its try — a miss does not lose the rest. */
  const take = async (name, title, group, fn) => {
    if (ONLY.length && !ONLY.includes(name)) return;
    try {
      const o = (await fn()) || {};
      await p.snap(name, { title, group, ...o });
    } catch (e) {
      console.log(`FAIL ${name}: ${String(e.message).split('\n').slice(0, 3).join(' | ')}`);
      await page.screenshot({ path: `${TMP}/fail-${name}.png` }).catch(() => 0);
      await p.close().catch(() => 0);
    }
  };
  return { touch, hold, swipe, row, blur, take, box };
}
/** Marks what is tapped by its words (a link needs a selector). */
const tag = (p, m) => p.page.evaluate((m) => { for (const [w, k] of Object.entries(m)) for (const e of document.querySelectorAll('.mantine-Modal-content button, .mantine-Modal-content a, .screen[data-role="top"] button')) if (e.textContent.trim() === w) e.dataset.mg = k; }, m);
const toastsOn = (p) => p.page.evaluate(() => { const s = document.createElement('style'); s.id = 'mg-toasts'; s.textContent = '.mantine-Notifications-root{display:block!important}'; document.head.append(s); });
const toastsOff = (p) => p.page.evaluate(() => document.getElementById('mg-toasts')?.remove());
/** The row of the car named so. */
const rowOf = (name) => `${TOP} .job-row:has(.job-mini-name:text-is("${name}"))`;

const parts = {
  /** The board itself and what comes over it. */
  async board(b) {
    const p = await open(b, 'phone');
    await day(p);
    const h = hands(p);
    const G = 'Доска';
    await p.go('#/', 1600);
    await h.take('phone-board', 'Доска', G, async () => ({ fit: true, links: ROWS, code: CODE.board }));
    await h.take('phone-board-scrolled', 'Доска · прокручена', G, async () => {
      await p.scrollBy(420);
      await p.wait(600);
      return { links: ROWS, code: `${CODE.board}, src/ui/components.tsx` };
    });
    await p.scrollBy('top');
    await p.wait(300);
    await h.take('phone-board-swipe-archive', 'Свайп влево — в архив', G, async () => {
      await h.swipe(rowOf('Nissan Patrol'), 372, 250);
      return { links: ROWS, code: CODE.board };
    });
    await p.go('#/money', 900);
    await p.go('#/', 1300);
    await h.take('phone-board-swipe-whatsapp', 'Свайп вправо — WhatsApp', G, async () => {
      await h.swipe(rowOf('Lexus RX 350'), 18, 140);
      return { links: [...ROWS, ['.swipe-action.lead .swipe-btn', 'phone-wa-chat']], code: CODE.board };
    });
    await p.go('#/money', 900);
    await p.go('#/', 1300);
    await h.take('phone-board-menu', 'Меню машины · удержание', G, async () => {
      await h.hold(rowOf('Nissan Patrol'));
      await p.sheet().waitFor();
      await tag(p, { 'Выбрать несколько': 'pick', 'Удалить заказ': 'del', 'Открыть': 'open' });
      return { h: 1000, links: [['[data-card-quick] > :nth-child(2)', 'phone-wa-chat'], ['[data-mg="pick"]', 'phone-board-pick'], ['[data-mg="queue"]', 'phone-board-queue'], ['[data-mg="del"]', 'phone-board-delete'], ['[data-mg="open"]', 'phone-job']], code: CODE.board };
    });
    await p.close();
    await h.take('phone-board-view', 'Вид доски', G, async () => {
      await h.hold(`${TOP} [data-quick="all"]`);
      await p.sheet().locator('.board-tabs-list').waitFor();
      return { links: [['.mantine-SegmentedControl-label:first-of-type', 'phone-board-large']], code: 'src/features/board/BoardViewSheet.tsx' };
    });
    await p.close();
    await h.take('phone-board-queue', 'Очередь машин', G, async () => {
      await p.sel('[data-board-queue]').click();
      await p.page.locator('[data-queue-sheet]').waitFor();
      await p.wait(600);
      return { h: 1290, code: 'src/features/board/QueueSheet.tsx' };
    });
    await p.close();
    await h.take('phone-board-pick', 'Выбор нескольких машин', G, async () => {
      await h.hold(rowOf('Lexus RX 350'));
      await p.page.getByText('Выбрать несколько').last().click();
      await p.wait(700);
      await p.sel('.job-row:has(.job-mini-name:text-is("Nissan Patrol")) .job-card-open').click();
      await p.wait(500);
      return { links: [['[data-put="hold"]', 'phone-board-hold']], code: CODE.board };
    });
    await h.take('phone-board-hold', '«Стоит» для выбранных', G, async () => {
      await p.page.locator('[data-put="hold"]').click();
      await p.sheet().waitFor();
      await p.wait(500);
      return { code: CODE.board };
    });
    await p.close();
    await h.take('phone-board-undo', 'Убрана в архив · «Отменить»', G, async () => {
      await p.go('#/money', 800);
      await p.go('#/', 1300);
      await toastsOn(p);
      await h.swipe(rowOf('Kia Sorento'), 372, 250);
      await p.page.locator(rowOf('Kia Sorento') + ' .swipe-action:not(.lead) .swipe-btn').click();
      await p.page.locator('.mantine-Notification-root').first().waitFor();
      await p.wait(700);
      return { toasts: true, links: ROWS, code: `${CODE.board}, src/ui/undo.tsx` };
    });
    await p.page.locator('.mantine-Notification-root button').first().click().catch(() => 0);
    await toastsOff(p);
    await p.go('#/money', 800);
    await p.go('#/', 1300);
    const x = p.page.locator('[data-board-pick]');
    if (await x.count()) await x.first().click();
    await p.wait(400);
    await h.take('phone-board-large', 'Доска · крупно', G, async () => {
      await p.page.evaluate(async () => (await import('/src/ui/boardView.ts')).setBoardView({ size: 'large' }));
      await p.wait(1200);
      await p.scrollBy('top');
      await p.page.evaluate(() => document.querySelectorAll('.screen[data-role="top"] [data-board-quick], .screen[data-role="top"] [data-board-quick] *').forEach((e) => (e.scrollLeft = 0)));
      await p.wait(500);
      return { fit: true, max: 1500, links: ROWS, code: CODE.board };
    });
    await p.ctx.close();
  },
  /** Every list of the board. */
  async tabs(b) {
    const p = await open(b, 'phone');
    await day(p);
    const h = hands(p);
    const G = 'Списки доски';
    await p.page.evaluate(async () => (await import('/src/ui/boardView.ts')).setBoardView({ hidden: [] }));
    await p.go('#/', 1600);
    const tab = (k) => async () => {
      await p.sel(`[data-quick="${k}"]`).click();
      await p.wait(k === 'debts' || k === 'archive' ? 1600 : 1000);
      return { fit: k === 'archive', links: [...ROWS, ...(k === 'debts' ? [['.debt-cards button', 'phone-money-debt']] : [])], code: k === 'debts' ? `${CODE.board}, src/features/money/Debts.tsx` : CODE.board };
    };
    await h.take('phone-board-me', 'Доска · Мне', G, tab('me'));
    await h.take('phone-board-client', 'Доска · Клиент', G, tab('client'));
    await h.take('phone-board-supplier', 'Доска · Поставщик', G, tab('supplier'));
    await h.take('phone-board-mech', 'Доска · Механики', G, tab('mech'));
    await h.take('phone-board-away', 'Доска · Машины нет', G, tab('away'));
    await h.take('phone-board-debts', 'Доска · Долги', G, tab('debts'));
    await h.take('phone-board-archive', 'Доска · Архив', G, tab('archive'));
    await h.take('phone-board-customer', 'Доска · машины клиента', G, async () => {
      await p.sel('[data-quick-customer]').first().click();
      await p.wait(1000);
      return { links: [...ROWS, ['[data-board-customer]', 'phone-customer']], code: CODE.board };
    });
    await h.take('phone-board-tab-empty', 'Доска · вкладка пуста', G, async () => {
      await p.page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); await db.orders.filter((o) => ['booked'].includes(o.stage)).modify({ archivedAt: new Date().toISOString() }); });
      await p.go('#/money', 800);
      await p.go('#/', 1000);
      await p.sel('[data-quick="away"]').click();
      await p.wait(900);
      return { links: ROWS, code: CODE.board };
    });
    await h.take('phone-board-empty', 'Доска · пусто', G, async () => {
      await p.page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        await db.orders.toCollection().modify((o) => { if (!['closed', 'delivered', 'cancelled'].includes(o.stage)) { o.stage = 'cancelled'; } delete o.archivedAt; });
        (await import('/src/ui/boardView.ts')).setBoardView({ hidden: ['debts'] });
      });
      await p.go('#/money', 800);
      await p.go('#/', 1500);
      return { links: [['.empty-state button:first-of-type', 'phone-new-order']], code: CODE.board };
    });
    await p.ctx.close();
  },
  /** The board's search and the search's own screen. */
  async search(b) {
    const p = await open(b, 'phone');
    await day(p);
    const h = hands(p);
    const G = 'Поиск';
    const code = 'src/features/search/SearchPage.tsx';
    const L = [['.job-card-open', 'phone-job'], ['.list-row[data-route^="/orders/"]', 'phone-job'], ['.list-row[data-route^="/vehicles/"]', 'phone-vehicle'], ['.list-row[data-route^="/parts"] > .body', 'phone-suppliers']];
    await p.go('#/', 1500);
    await h.take('phone-board-find', 'Поиск на доске', G, async () => {
      await p.sel('.board-find input').fill('toyota');
      await p.wait(1600);
      await h.blur();
      await p.wait(400);
      return { fit: true, max: 1900, links: L, code: `src/features/board/BoardPage.tsx, ${code}` };
    });
    await h.take('phone-board-find-none', 'Поиск · ничего нет', G, async () => {
      await p.sel('.board-find input').fill('88410');
      await p.wait(1500);
      await h.blur();
      await p.wait(400);
      return { links: [['.empty-state button', 'phone-new-order']], code };
    });
    await p.go('#/search', 1400);
    await h.take('phone-search', 'Поиск', G, async () => ({ fit: true, links: L, code }));
    await h.take('phone-search-results', 'Поиск · найдено', G, async () => {
      await p.sel('.search-field input').fill('brake');
      await p.wait(1800);
      await h.blur();
      await p.wait(400);
      return { fit: true, max: 1900, links: L, code };
    });
    await h.take('phone-search-car', 'Поиск · машина и её визиты', G, async () => {
      await p.sel('.search-field input').fill('Ahmed');
      await p.wait(1600);
      await h.blur();
      await p.wait(400);
      return { fit: true, links: L, code };
    });
    await h.take('phone-search-number', 'Поиск · номер детали', G, async () => {
      await p.page.evaluate(async () => {
        const { db, uid } = await import('/src/db/db.ts');
        const { dubaiDate, shiftDay, nowIso } = await import('/src/domain/dates.ts');
        const { addMedia } = await import('/src/services/media.ts');
        const paper = async (title, no, sum) => {
          const c = new OffscreenCanvas(700, 940);
          const g = c.getContext('2d');
          g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, 700, 940); g.fillStyle = '#20242b'; g.font = 'bold 34px Arial'; g.fillText(title, 44, 80);
          g.font = '22px Arial'; g.fillText('TAX INVOICE  ' + no, 44, 150); g.fillText('FRONT BRAKE PADS 04465-33450', 44, 240); g.fillText('TOTAL AED  ' + sum, 44, 320);
          return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
        };
        const add = async (name, phone, fils, days, kind, brand, no) => {
          const s = uid();
          await db.suppliers.add({ id: s, name, phone, makes: ['Toyota', 'Lexus'], createdAt: nowIso() });
          const id = uid();
          const day = shiftDay(dubaiDate(), -days);
          const m = await addMedia({ ownerType: 'paper', ownerId: id, slot: 'paper', file: await paper(name, no, (fils * 1.05) / 100) });
          await db.papers.add({ id, hash: id, mediaId: m.id, state: 'done', supplierId: s, vendor: name, invoiceNo: no, date: day, totalFils: Math.round(fils * 1.05), createdAt: nowIso(), updatedAt: nowIso() });
          await db.priceBook.add({ id: `paper:${id}:0`, part: 'FRONT BRAKE PADS', partRu: 'Колодки передние', make: 'Toyota', model: 'Camry', year: 2019, supplierId: s, costFils: fils, kind, ...(brand ? { brand } : {}), via: 'paper', at: day + 'T08:00:00.000Z', orderId: '', itemId: '', paper: id, invoiceNo: no, partNumber: '0446533450', updatedAt: nowIso() });
        };
        await add('Blue Falcon Auto Parts', '+971505551820', 21500, 24, 'oem', undefined, 'BF-20418');
        await add('Noor Spare Parts', '+971505557340', 13200, 61, 'aftermarket', 'ADVICS', 'N-7705');
        await add('Karama Auto Spares', '+971505553391', 9800, 118, 'aftermarket', 'HI-Q', '11862');
      });
      await p.sel('.search-field input').fill('04465-33450');
      await p.wait(1600);
      await h.blur();
      await p.wait(400);
      if (!(await p.sel('[data-search-by-number]').count())) throw new Error('no hits');
      return { fit: true, links: L, code };
    });
    await p.ctx.close();
  },
  /** «＋»: held — the ring of actions; tapped — the camera on the car; «Расход» — the camera on the receipt. */
  async plus(b) {
    const p = await open(b, 'phone');
    await day(p);
    const h = hands(p);
    const { page } = p;
    const G = '«＋» и камера';
    const code = CODE.quick;
    await p.go('#/', 1500);
    const at = await page.locator('.tab-plus').boundingBox();
    const cx = at.x + at.width / 2, cy = at.y + at.height / 2;
    const QL = [['[data-quick="out"]', 'phone-camera-receipt'], ['[data-quick="order"]', 'phone-new-order'], ['[data-quick="in"]', 'phone-money']];
    await h.take('phone-plus', '«＋» · удержание', G, async () => {
      await page.mouse.click(cx, cy, { button: 'right' });
      await page.locator('.quick-layer[data-mode="sticky"]').waitFor();
      await p.wait(900);
      return { links: QL, code };
    });
    await page.keyboard.press('Escape');
    await p.wait(700);
    const aim = async (pic) => {
      await camera(p, pic);
      await page.mouse.click(cx, cy);
      await page.locator('.cam[data-phase="live"]').waitFor();
      await p.wait(900);
      await poster(p);
    };
    const shut = async () => { await page.keyboard.press('Escape'); await p.wait(500); if (await page.locator('.cam').count()) await page.locator('.cam button').first().click().catch(() => 0); await p.wait(900); };
    const CL = [['.cam-shutter', 'phone-new-order-photo'], ['.cam [aria-label="Закрыть"]', 'phone-board']];
    await h.take('phone-camera', 'Камера · ищет номер', G, async () => {
      await aim(car64('noplate.jpg'));
      await page.locator('.plate-scan').waitFor();
      return { links: CL, code: `${code}, src/features/quick/SnapCamera.tsx, src/features/quick/PlateScan.tsx` };
    });
    await shut();
    await h.take('phone-camera-plate', 'Камера · номер прочитан', G, async () => {
      await aim(car64('fortuner.jpg'));
      await page.locator('.plate-scan[data-state="stable"]').waitFor({ timeout: 40000 });
      await p.wait(700);
      return { links: CL, code: 'src/features/quick/SnapCamera.tsx, src/features/quick/PlateScan.tsx' };
    });
    await shut();
    await h.take('phone-camera-denied', 'Камера · нет доступа', G, async () => {
      await page.evaluate(() => { clearInterval(window.__camT); navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
      const { forgetCamera } = await page.evaluate(async () => { const m = await import('/src/ui/camera.ts'); return { forgetCamera: Object.keys(m).join() }; });
      void forgetCamera;
      await page.mouse.click(cx, cy);
      await page.locator('.cam-card').waitFor();
      await p.wait(700);
      return { code: 'src/features/quick/SnapCamera.tsx, src/ui/camera.ts' };
    });
    await shut();
    await p.ctx.close();
  },
  /** The receipt: its camera, the reading, what was recorded. */
  async receipt(b) {
    const p = await open(b, 'phone');
    await day(p);
    const h = hands(p);
    const { page } = p;
    const G = '«＋» и камера';
    await p.go('#/', 1500);
    const at = await page.locator('.tab-plus').boundingBox();
    const cx = at.x + at.width / 2, cy = at.y + at.height / 2;
    const paper = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 1512; c.height = 2016;
      const g = c.getContext('2d');
      const bg = g.createLinearGradient(0, 0, 1512, 2016);
      bg.addColorStop(0, '#5b4a3c'); bg.addColorStop(1, '#3b3028');
      g.fillStyle = bg; g.fillRect(0, 0, 1512, 2016);
      for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(0,0,0,${0.03 + (i % 5) * 0.012})`; g.fillRect(0, i * 34 + (i % 3) * 6, 1512, 3 + (i % 4)); }
      g.translate(756, 1008); g.rotate(-0.012); g.translate(-590, -830);
      g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 50; g.shadowOffsetY = 18;
      g.fillStyle = '#faf8f2'; g.fillRect(0, 0, 1180, 1660); g.shadowColor = 'transparent';
      const T = (s, x, y, f = '34px Arial', a = 'left', col = '#1d2026') => { g.font = f; g.textAlign = a; g.fillStyle = col; g.fillText(s, x, y); };
      T('BLUE FALCON AUTO PARTS', 590, 130, 'bold 56px Arial', 'center');
      T('Al Quoz Industrial Area 4, Dubai, U.A.E.', 590, 184, '32px Arial', 'center', '#4a5058');
      T('Tel 050 555 1820   TRN 100000000000003', 590, 230, '32px Arial', 'center', '#4a5058');
      T('TAX INVOICE', 590, 330, 'bold 44px Arial', 'center');
      T('Invoice No  BF-20763', 70, 410); T('Date  25/12/2026', 1110, 410, '34px Arial', 'right');
      T('Vehicle  TOYOTA HIACE 2021', 70, 462);
      g.fillStyle = '#1d2026'; g.fillRect(70, 500, 1040, 3);
      T('DESCRIPTION', 70, 552, 'bold 30px Arial'); T('QTY', 760, 552, 'bold 30px Arial', 'right'); T('RATE', 930, 552, 'bold 30px Arial', 'right'); T('AMOUNT', 1110, 552, 'bold 30px Arial', 'right');
      g.fillRect(70, 576, 1040, 2);
      [['FRONT BRAKE PADS', '1', '140.00', '140.00'], ['OIL FILTER', '1', '25.00', '25.00'], ['AIR FILTER', '1', '45.00', '45.00']].forEach(([a, q, r, s], i) => { const y = 650 + i * 74; T(a, 70, y); T(q, 760, y, '34px Arial', 'right'); T(r, 930, y, '34px Arial', 'right'); T(s, 1110, y, '34px Arial', 'right'); });
      g.fillStyle = '#1d2026'; g.fillRect(70, 860, 1040, 2);
      T('Subtotal', 700, 930); T('210.00', 1110, 930, '34px Arial', 'right');
      T('VAT 5%', 700, 984); T('10.50', 1110, 984, '34px Arial', 'right');
      T('TOTAL AED', 700, 1064, 'bold 44px Arial'); T('220.50', 1110, 1064, 'bold 44px Arial', 'right');
      T('PAID CASH', 70, 1064, 'bold 40px Arial');
      T('Goods once sold are exchanged within 3 days', 590, 1240, '28px Arial', 'center', '#6a7078');
      g.strokeStyle = '#2b4c9b'; g.lineWidth = 5; g.beginPath(); g.moveTo(760, 1400); g.bezierCurveTo(800, 1290, 840, 1480, 890, 1370); g.bezierCurveTo(930, 1300, 950, 1440, 1040, 1350); g.stroke();
      T('Signature', 900, 1470, '28px Arial', 'center', '#6a7078');
      const ai = await import('/src/services/ai.ts');
      window.__hold = true;
      ai.setAiTransport(async (path) => {
        if (path === 'status') return { ok: true, on: true };
        if (path !== 'receipt') throw new Error('not here');
        while (window.__hold) await new Promise((r) => setTimeout(r, 200));
        return { isReceipt: true, kind: 'parts', vendor: 'BLUE FALCON AUTO PARTS', vendorPhone: '050 555 1820', vendorAddress: 'Al Quoz Industrial Area 4', vendorTrn: '100000000000003', invoiceNo: 'BF-20763', dateText: '25/12/2026', date: '2026-12-25', items: [{ name: 'FRONT BRAKE PADS', partNumber: '', qty: 1, unitPrice: 140, total: 140 }, { name: 'OIL FILTER', partNumber: '', qty: 1, unitPrice: 25, total: 25 }, { name: 'AIR FILTER', partNumber: '', qty: 1, unitPrice: 45, total: 45 }], subtotal: 210, vat: 10.5, total: 220.5, paymentMethod: 'cash', carText: 'TOYOTA HIACE 2021', confidence: 0.95 };
      });
      return c.toDataURL('image/jpeg', 0.88).split(',')[1];
    });
    await h.take('phone-camera-receipt', 'Камера · чек расхода', G, async () => {
      await camera(p, paper);
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx, cy - 30, { steps: 3 });
      await page.locator('.quick-menu').waitFor();
      const o = await page.locator('[data-quick="out"]').boundingBox();
      await page.mouse.move(o.x + o.width / 2, o.y + o.height / 2, { steps: 5 });
      await page.mouse.up();
      await page.locator('.cam[data-phase="live"]').waitFor();
      await p.wait(1100);
      await poster(p);
      return { links: [['.cam-shutter', 'phone-receipt-reading']], code: 'src/features/quick/SnapCamera.tsx' };
    });
    await h.take('phone-receipt-reading', 'Чек читается', G, async () => {
      await page.getByRole('button', { name: 'Снять фото' }).click();
      await page.locator('[data-ai-scanning]').waitFor({ timeout: 15000 });
      await p.wait(1200);
      return { links: [['[data-ai-scanning]', 'phone-receipt-done'], ...ROWS], toasts: true, code: 'src/features/quick/QuickActions.tsx, src/services/receipts.ts' };
    });
    await h.take('phone-receipt-done', 'Чек записан расходом', G, async () => {
      await page.evaluate(() => (window.__hold = false));
      await page.getByRole('dialog').getByText(/BLUE FALCON/i).first().waitFor({ timeout: 90000 });
      await p.wait(1500);
      await h.blur();
      return { h: 1740, code: 'src/features/money/RecordedExpense.tsx' };
    });
    await p.ctx.close();
  },
  /** «Новый заказ»: empty, by the photo, a car of the base. */
  async new1(b) {
    const p = await open(b, 'phone');
    await day(p);
    await quiet(p);
    const h = hands(p);
    const { page } = p;
    const G = 'Новый заказ';
    const code = CODE.neu;
    const fresh = fresh_(p, h);
    const fill = fill_(p, h);
    await h.take('phone-new-order', 'Новый заказ', G, async () => {
      await fresh();
      return { fit: true, code, links: [['.plate-cam', 'phone-camera'], ['[data-no-plate-chip]', 'phone-new-order-noplate']] };
    });
    const shot = (file, plate) => page.evaluate(async ({ b64, plate }) => {
      const { holdCarShot } = await import('/src/features/orders/carShot.ts');
      const blob = await fetch('data:image/jpeg;base64,' + b64).then((r) => r.blob());
      return holdCarShot(new File([blob], 'car.jpg', { type: 'image/jpeg' }), plate);
    }, { b64: car64(file), plate });
    const PL = { emirate: 'DXB', code: 'B', number: '70415', sure: true, codeSure: true, box: { x: 0.43, y: 0.7, w: 0.33, h: 0.05 } };
    await h.take('phone-new-order-photo', 'Новый заказ · по фото', G, async () => {
      await fresh('?photo=' + (await shot('fortuner.jpg', PL)));
      await page.locator('[data-by-photo]').waitFor();
      await p.wait(600);
      return { fit: true, code, links: [['.car-shot-img', 'phone-camera-plate']] };
    });
    await h.take('phone-new-order-check', 'Новый заказ · проверьте номер', G, async () => {
      await fresh('?photo=' + (await shot('fortuner.jpg', { ...PL, sure: false, codeSure: false })));
      await page.locator('.car-shot[data-state="check"]').first().waitFor().catch(() => 0);
      await p.wait(900);
      return { fit: true, code };
    });
    await h.take('phone-new-order-reading', 'Новый заказ · номер читается', G, async () => {
      await page.evaluate(async () => { const m = await import('/src/services/ai.ts'); m.setAiTransport(async (path) => (path === 'status' ? { ok: true, on: true } : new Promise(() => 0))); });
      await fresh('?photo=' + (await shot('noplate.jpg', undefined)));
      await page.locator('.car-shot[data-state="reading"]').waitFor();
      return { code };
    });
    await quiet(p);
    await h.take('phone-new-order-known', 'Новый заказ · машина из базы', G, async () => {
      await fresh();
      await fill({ code: 'L', number: '87340' });
      await page.locator('[aria-label="Эта машина уже в базе"]').waitFor();
      await p.wait(1000);
      return { fit: true, code, links: [['[data-other-customer]', 'phone-new-order-phone']] };
    });
    await h.take('phone-new-order-inwork', 'Новый заказ · машина уже в работе', G, async () => {
      await fresh();
      await fill({ code: 'A', number: '12345' });
      await page.locator('[data-second-job]').waitFor();
      await p.wait(900);
      return { fit: true, code, links: [['[data-open-active]', 'phone-job'], ['.suggest[data-route]', 'phone-job']] };
    });
    await h.take('phone-new-order-number', 'Новый заказ · номер без кода', G, async () => {
      await fresh();
      await fill({ number: '87340' });
      await page.locator('[data-take-known]').waitFor();
      await p.wait(900);
      return { fit: true, code, links: [['[data-take-known]', 'phone-new-order-known'], ['.suggest', 'phone-new-order-known']] };
    });
    await p.ctx.close();
  },
  /** «Новый заказ»: the car by hand, the customer, the booking. */
  async new2(b) {
    const p = await open(b, 'phone');
    await day(p);
    await quiet(p);
    const h = hands(p);
    const { page } = p;
    const G = 'Новый заказ';
    const code = CODE.neu;
    const fresh = fresh_(p, h);
    const fill = fill_(p, h);
    await h.take('phone-new-order-car', 'Новый заказ · марка, VIN, жалоба', G, async () => {
      await fresh();
      await fill({ code: 'K', number: '52918', make: 'Nissan', model: 'Patrol', year: '2021', complaint: 'Engine light on, loses power uphill', phone: '050 555 7319', name: 'Saif Al Mazrouei', km: '88 400' });
      await page.locator('.vin-type-btn').click().catch(() => 0);
      const vin = await page.evaluate(async () => { const { vinCheckDigit } = await import('/src/domain/vin.ts'); const v = 'JN8AY2NY0M9000417'; return v.slice(0, 8) + vinCheckDigit(v) + v.slice(9); });
      await page.getByRole('textbox', { name: 'VIN' }).fill(vin);
      await p.wait(1500);
      await h.blur();
      await p.wait(400);
      return { fit: true, code };
    });
    await h.take('phone-new-order-clash', 'Новый заказ · фото и VIN расходятся', G, async () => {
      const id = await page.evaluate(async (b64) => {
        const { holdCarShot } = await import('/src/features/orders/carShot.ts');
        const blob = await fetch('data:image/jpeg;base64,' + b64).then((r) => r.blob());
        return holdCarShot(new File([blob], 'car.jpg', { type: 'image/jpeg' }), { emirate: 'DXB', code: 'B', number: '70415', sure: true, codeSure: true, box: { x: 0.43, y: 0.7, w: 0.33, h: 0.05 } });
      }, car64('fortuner.jpg'));
      await fresh('?photo=' + id);
      await page.locator('[data-by-photo]').waitFor();
      await page.locator('.vin-type-btn').click();
      const vin = await page.evaluate(async () => { const { vinCheckDigit } = await import('/src/domain/vin.ts'); const v = 'JN8AY2NY0M9000417'; return v.slice(0, 8) + vinCheckDigit(v) + v.slice(9); });
      await page.getByRole('textbox', { name: 'VIN' }).fill(vin);
      await page.locator('[data-car-clash]').waitFor();
      await h.blur();
      await p.wait(700);
      return { fit: true, code };
    });
    await h.take('phone-new-order-phone', 'Новый заказ · чей телефон', G, async () => {
      await fresh();
      await fill({ code: 'K', number: '52918', make: 'Toyota', model: 'Yaris', name: 'Deepak', phone: '055 419 6603' });
      await page.locator('[data-phone-owner]').waitFor();
      await p.wait(700);
      return { fit: true, code };
    });
    await h.take('phone-new-order-name', 'Новый заказ · клиенты по имени', G, async () => {
      await fresh();
      await fill({ code: 'K', number: '52918', name: 'Ahm' });
      await p.wait(1200);
      if (!(await p.sel('.suggest').count())) throw new Error('no suggestions');
      return { fit: true, code };
    });
    await h.take('phone-new-order-company', 'Новый заказ · компания и её машины', G, async () => {
      const id = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.customers.toArray()).find((c) => c.companyName === 'Blue Palm Rent a Car').id);
      await fresh('?customerId=' + id);
      await page.locator('[data-own-cars]').waitFor();
      await p.wait(900);
      return { fit: true, code };
    });
    await h.take('phone-new-order-noplate', 'Новый заказ · без номера', G, async () => {
      await fresh();
      await p.sel('[data-no-plate-chip]').click();
      await fill({ make: 'Audi' });
      await p.wait(700);
      return { fit: true, code };
    });
    await h.take('phone-new-order-time', 'Запись · день и время', G, async () => {
      await fresh();
      await fill({ code: 'K', number: '52918', make: 'Kia', model: 'Sportage', complaint: 'Service 40,000 km', phone: '050 555 7319', name: 'Saif Al Mazrouei' });
      await p.sel('.mantine-Switch-track').last().click();
      await p.wait(900);
      await p.sel('.mantine-DateTimePicker-input').click();
      await page.locator('.mantine-DateTimePicker-day').first().waitFor();
      await p.wait(500);
      const n = await page.evaluate(async () => { const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts'); return String(+shiftDay(dubaiDate(), 1).slice(8)); });
      await page.locator('.mantine-DateTimePicker-day:not([data-outside])').filter({ hasText: new RegExp('^' + n + '$') }).first().click();
      await page.locator('input[aria-label="time"]').fill('10:30');
      await p.wait(400);
      await h.blur();
      await p.wait(300);
      return { code: 'src/ui/DateFields.tsx', links: [['[aria-label="ok"]', 'phone-new-order-later']] };
    });
    await h.take('phone-new-order-later', 'Новый заказ · запись на время', G, async () => {
      await page.locator('[aria-label="ok"]').click();
      await p.wait(900);
      await h.blur();
      return { fit: true, code, links: [['.mantine-DateTimePicker-input', 'phone-new-order-time']] };
    });
    await h.take('phone-new-order-day', 'Новый заказ · прошлым днём', G, async () => {
      const d = await page.evaluate(async () => { const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts'); return shiftDay(dubaiDate(), -2); });
      await fresh('?day=' + d);
      await fill({ code: 'K', number: '52918', make: 'Kia', model: 'Sportage', complaint: 'Service 40,000 km', phone: '050 555 7319', name: 'Saif Al Mazrouei' });
      await p.wait(500);
      return { fit: true, code };
    });
    await h.take('phone-new-order-draft', 'Новый заказ · продолжить набранное', G, async () => {
      await p.go('#/money', 900);
      await page.evaluate(() => localStorage.setItem('mygarage.newOrderDraft', JSON.stringify({ plate: { emirate: 'DXB', code: 'K', number: '52918' }, complaint: 'Engine light on', name: 'Saif Al Mazrouei', phone: '050 555 7319', make: 'Nissan', model: 'Patrol', km: '88 400', at: Date.now() })));
      await p.go('#/orders/new', 1500);
      await page.locator('[data-draft]').waitFor();
      await h.blur();
      await p.wait(400);
      return { code, links: [['[data-draft]', 'phone-new-order-car']] };
    });
    await p.ctx.close();
  },
  /** The plate, the VIN, the mileage and the place of a car on its job. */
  async job(b) {
    const p = await open(b, 'phone');
    const ids = await day(p);
    await quiet(p);
    const h = hands(p);
    const { page } = p;
    const G = 'Номер, VIN, пробег';
    const pics = await page.evaluate(async () => {
      const dash = document.createElement('canvas');
      dash.width = 1200; dash.height = 800;
      const g = dash.getContext('2d');
      g.fillStyle = '#0c0e11'; g.fillRect(0, 0, 1200, 800);
      const dial = (x, y, r, n, max, at) => {
        const q = g.createRadialGradient(x, y, r * 0.2, x, y, r); q.addColorStop(0, '#1b1f25'); q.addColorStop(1, '#0a0b0d');
        g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.strokeStyle = '#6d757f'; g.lineWidth = 8; g.stroke();
        for (let i = 0; i <= n; i++) { const a = (0.75 + (1.5 * i) / n) * Math.PI; const c = Math.cos(a), s = Math.sin(a); g.strokeStyle = '#e9edf2'; g.lineWidth = i % 2 ? 3 : 6; g.beginPath(); g.moveTo(x + c * r * 0.9, y + s * r * 0.9); g.lineTo(x + c * r * 0.8, y + s * r * 0.8); g.stroke(); if (!(i % 2)) { g.fillStyle = '#e9edf2'; g.font = 'bold 26px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String((max / n) * i), x + c * r * 0.66, y + s * r * 0.66); } }
        const a = (0.75 + 1.5 * at) * Math.PI; g.strokeStyle = '#e5462f'; g.lineWidth = 9; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78); g.stroke(); g.fillStyle = '#23272d'; g.beginPath(); g.arc(x, y, 26, 0, 7); g.fill();
      };
      dial(310, 370, 260, 8, 8, 0.1); dial(890, 370, 260, 12, 240, 0);
      g.fillStyle = '#0f2430'; g.beginPath(); g.roundRect(470, 560, 260, 110, 12); g.fill();
      g.fillStyle = '#bfe8ff'; g.font = 'bold 22px Arial'; g.textAlign = 'left'; g.fillText('ODO', 492, 588); g.fillText('km', 684, 646); g.font = 'bold 50px Consolas'; g.textAlign = 'center'; g.fillText('60120', 590, 628);
      const vin = document.createElement('canvas');
      vin.width = 1200; vin.height = 800;
      const v = vin.getContext('2d');
      const bg = v.createLinearGradient(0, 0, 1200, 800); bg.addColorStop(0, '#41474e'); bg.addColorStop(1, '#262a2f'); v.fillStyle = bg; v.fillRect(0, 0, 1200, 800);
      v.fillStyle = '#c9ced4'; v.beginPath(); v.roundRect(90, 170, 1020, 460, 18); v.fill();
      v.fillStyle = '#1c2026'; v.font = 'bold 46px Arial'; v.fillText('KIA MOTORS CORPORATION', 140, 255); v.font = '30px Arial'; v.fillText('GVWR  2050 KG     03 / 2020', 140, 315); v.font = 'bold 68px Consolas'; v.fillText('KNAPM81ABL7004162', 140, 430); v.font = '30px Arial'; v.fillText('VEHICLE IDENTIFICATION NO.', 140, 490); v.fillText('COLOR  UD     TRIM  WK', 140, 555);
      return { dash: dash.toDataURL('image/jpeg', 0.9).split(',')[1], vin: vin.toDataURL('image/jpeg', 0.9).split(',')[1] };
    });
    await page.evaluate(async ({ pics, car, ids }) => {
      const { db } = await import('/src/db/db.ts');
      const blob = (x) => fetch('data:image/jpeg;base64,' + x).then((r) => r.blob());
      const { setOdometerPhoto } = await import('/src/services/mileage.ts');
      const { setCover, setVinPhoto } = await import('/src/services/cover.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
      await muteLocalWrites(async () => {
        await setOdometerPhoto(ids.camry, await blob(pics.dash));
        await db.orders.update(ids.camry, { mileageOffered: [60120, 50120], mileageKm: undefined });
        const old = (await db.orders.toArray()).find((o) => o.stage === 'closed' && o.vehicleId);
        void old;
        const o = await checkIn({ plate: { emirate: 'DXB', code: '', number: '' }, make: 'Toyota', model: 'Fortuner', name: 'Saif Al Mazrouei', phone: '050 555 7319', docLanguage: 'en', complaint: 'Noise from the rear axle', arrivedNow: true });
        const n = await db.orders.get(o.id);
        window.__noPlate = o.id;
        await setCover(n.vehicleId, new File([await blob(car)], 'car.jpg', { type: 'image/jpeg' }), o.id);
        const s = await db.orders.get(ids.sportage);
        await setVinPhoto(s.vehicleId, new File([await blob(pics.vin)], 'vin.jpg', { type: 'image/jpeg' }));
        await db.vehicles.update(s.vehicleId, { vin: undefined });
      });
    }, { pics, car: car64('fortuner.jpg'), ids });
    await h.take('phone-plate-read', 'Номер по фото машины', G, async () => {
      const id = await page.evaluate(() => window.__noPlate);
      await p.go('#/orders/' + id, 2500);
      if (!(await page.locator('[data-plate-sheet]').count())) await p.sel('[data-add-plate]').click();
      await page.locator('[data-plate-sheet]').waitFor();
      await page.waitForFunction(() => !document.querySelector('[data-plate-sheet] .car-shot[data-state="reading"]'), null, { timeout: 60000 }).catch(() => 0);
      await p.wait(1200);
      await h.blur();
      return { code: 'src/features/job/PlateRead.tsx' };
    });
    await h.take('phone-plate-taken', 'Номер у другой машины', G, async () => {
      const box = (n) => page.locator(`[data-plate-sheet] input[aria-label="${n}"]`);
      await box('Номер').fill('12345');
      await box('Код').fill('A');
      await page.locator('[data-plate-taken]').waitFor();
      await h.blur();
      await p.wait(700);
      return { h: 920, code: 'src/features/job/PlateRead.tsx', links: [['[data-plate-taken]', 'phone-vehicle']] };
    });
    await p.close();
    await h.take('phone-odometer', 'Пробег по фото', G, async () => {
      await p.go('#/orders/' + ids.camry, 2200);
      await chip(p, 'Машина');
      await p.sel('.odo-chip').click();
      await p.sheet().waitFor();
      await p.wait(1300);
      await h.blur();
      return { code: 'src/features/job/Odometer.tsx' };
    });
    await p.close();
    await h.take('phone-odometer-empty', 'Пробег · вписать', G, async () => {
      await p.go('#/orders/' + ids.tucson, 2200);
      await chip(p, 'Машина');
      await p.sel('.odo-chip').click();
      // (v1.148: the empty mark is the camera; closed without a photo — the sheet)
      await p.sel('.car-stage input[data-camera-input]').nth(1).evaluate((el) => el.dispatchEvent(new Event('cancel')));
      await p.sheet().waitFor();
      await p.wait(900);
      await h.blur();
      return { code: 'src/features/job/Odometer.tsx' };
    });
    await p.close();
    await h.take('phone-vin-read', 'VIN · проверить прочитанное', G, async () => {
      await page.evaluate(async () => { const m = await import('/src/services/ai.ts'); m.setAiTransport(async (path) => (path === 'status' ? { ok: true, on: true } : path === 'vin-photo' ? { reads: [{ vin: 'KNAPM81A8L7004162', unsure: [8], year: 2020, model: 'a' }] } : Promise.reject(new Error('no')))); });
      await p.go('#/orders/' + ids.sportage, 2200);
      await chip(p, 'Машина');
      const v = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).vehicleId, ids.sportage);
      await page.evaluate(async (v) => { const m = await import('/src/features/job/VinRead.tsx'); m.readVin(v, (k) => k); }, v);
      for (let i = 0; i < 60; i++) {
        await p.wait(1000);
        await page.evaluate(async (v) => (await import('/src/features/job/VinRead.tsx')).openVinCheck(v), v);
        if (await page.locator('.mantine-Modal-content').count()) break;
      }
      await p.sheet().waitFor();
      await p.wait(1200);
      await h.blur();
      return { code: 'src/features/job/VinRead.tsx' };
    });
    await p.close();
    await h.take('phone-board-place', 'Статус заказа · где машина', 'Доска', async () => {
      await p.go('#/orders/' + ids.patrol, 2200);
      await p.sel('[data-job-status]').click();
      await p.sheet().waitFor();
      await p.wait(700);
      return { code: 'src/features/board/PlaceSheet.tsx' };
    });
    await p.close();
    await p.ctx.close();
  },
  /** What slides in over the board by itself, and the question before a job is deleted. */
  async notices(b) {
    const p = await open(b, 'phone');
    const ids = await day(p);
    const h = hands(p);
    const { page } = p;
    const G = 'Сообщения на доске';
    await p.go('#/', 1500);
    await h.take('phone-board-delete', 'Удалить заказ', G, async () => {
      await h.hold(rowOf('Hyundai Tucson'));
      await page.getByText('Удалить заказ').last().click();
      await p.wait(1200);
      return { code: 'src/features/board/DeleteJob.tsx' };
    });
    await p.close();
    await h.take('phone-board-delete-papers', 'Удалить заказ с документами', G, async () => {
      await p.go('#/money', 800);
      await p.go('#/', 1200);
      await h.hold(rowOf('Toyota Land Cruiser'));
      await page.getByText('Удалить заказ').last().click();
      await page.locator('.delete-holds').waitFor();
      await p.wait(900);
      return { code: 'src/features/board/DeleteJob.tsx' };
    });
    await p.close();
    await p.go('#/money', 800);
    await p.go('#/', 1300);
    await toastsOn(p);
    await h.take('phone-ai-notice', 'ИИ завёл заказ из чата', G, async () => {
      await page.evaluate(async (ids) => {
        const { db } = await import('/src/db/db.ts');
        const o = await db.orders.get(ids.tucson);
        const v = await db.vehicles.get(o.vehicleId);
        (await import('/src/services/ai.ts')).notifyAi({ kind: 'request', orderId: o.id, number: o.number, car: v.make + ' ' + v.model, undo: async () => {} });
      }, ids);
      await page.locator('[data-ai-notice]').first().waitFor();
      await p.wait(900);
      await ring(p);
      return { toasts: true, links: [['[data-ai-notice]', 'phone-job'], ...ROWS], code: 'src/ui/AiNotices.tsx' };
    });
    await page.evaluate(async () => { const { notifications } = await import('/node_modules/@mantine/notifications/esm/index.mjs').catch(() => ({})); notifications?.clean?.(); });
    await h.take('phone-update-bar', 'Вышла новая версия', G, async () => {
      await toastsOff(p);
      await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })));
      await page.locator('.update-bar').waitFor();
      await p.wait(800);
      return { links: ROWS, code: 'src/app/UpdatePrompt.tsx' };
    });
    await p.ctx.close();
  },
};

/** The AI of the garage, played: what car the photo shows; the rest — not here. The VIN tables of the net — never asked. */
async function quiet(p) {
  await p.page.route(/nhtsa|vpic/, (r) => r.abort());
  await p.page.evaluate(async () => {
    const m = await import('/src/services/ai.ts');
    m.setAiTransport(async (path) => {
      if (path === 'status') return { ok: true, on: true };
      if (path === 'car') return { isCar: true, make: 'Toyota', model: 'Fortuner', color: 'White', confidence: 0.96 };
      throw new Error('not here');
    });
  });
}
const fresh_ = (p, h) => async (q = '') => {
  await p.go('#/money', 700);
  await p.page.evaluate(() => localStorage.removeItem('mygarage.newOrderDraft'));
  await p.go('#/orders/new' + q, 1500);
  await p.sel('textarea[aria-label="Жалоба клиента"]').waitFor();
  await h.blur();
  await p.wait(500);
};
const fill_ = (p, h) => async (v) => {
  const box = (name) => p.sel(`input[aria-label="${name}"]`);
  if (v.number) await box('Номер').first().fill(v.number);
  if (v.code) await box('Код').first().fill(v.code);
  await p.wait(500);
  for (const [k, label] of [['make', 'Марка'], ['model', 'Модель']]) if (v[k]) {
    const chips = p.sel(`.chip-row[aria-label="${label}"] .chip`).filter({ hasText: v[k] });
    if (await chips.count()) await chips.first().evaluate((e) => (e.scrollIntoView({ block: 'nearest', inline: 'center' }), e.click()));
    else await box(label).first().fill(v[k]);
    await p.wait(400);
  }
  if (v.year) await box('Год').first().fill(v.year).catch(() => 0);
  if (v.km) await p.sel('[data-new-km]').first().fill(v.km).catch(() => 0);
  if (v.complaint) await p.sel('textarea[aria-label="Жалоба клиента"]').fill(v.complaint);
  if (v.phone) await box('Телефон').first().fill(v.phone);
  if (v.name) await box('Имя').first().fill(v.name).catch(async () => p.sel('input[placeholder="Имя клиента"]').fill(v.name));
  await p.wait(700);
  await h.blur();
  await p.wait(500);
};
/** A tab of the job by its word. */
const chip = async (p, word) => { await p.sel('.job-tabs').getByText(word, { exact: true }).first().click().catch(() => 0); await p.wait(1200); };

(async () => {
  const want = process.argv.slice(2);
  const b = await launch();
  for (const k of want.length ? want : Object.keys(parts)) {
    try { await parts[k](b); } catch (e) { console.log(`PART ${k}: ${e.stack}`); }
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
module.exports = { parts, day, hands, camera, poster };
