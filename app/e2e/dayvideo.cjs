const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * The owner's video of a day, made whole: an invented day put into the app, its story, the voice, the frames, the MP4.
 *   BASE_URL=http://localhost:5196/ OUT=<folder> node e2e/dayvideo.cjs story            story.json (what is told) from the app's own books (TRAIL=1 — of one money that came in)
 *   … node e2e/dayvideo.cjs stills [seconds,seconds]                                    pictures of the frames
 *   … node e2e/dayvideo.cjs video                                                       day.mp4
 * The words and the voice: OUT/words.json ({ steps }) and OUT/voice/NN.wav — the lines said, in as many equal pieces; none — silence as long as the line.
 */
const BASE = process.env.BASE_URL || 'http://localhost:5196/';
const OUT = process.env.OUT;
const what = process.argv[2] || 'story';
fs.mkdirSync(OUT, { recursive: true });

const invoice = `<html><body style="margin:0;width:1000px;height:1414px;background:#fff;font:26px Arial;color:#1a1a1a"><div style="padding:70px 64px">
<div style="display:flex;justify-content:space-between;align-items:flex-start"><div><div style="font:700 46px Arial;color:#143a6b">STAR SPARES</div><div style="margin-top:8px">Auto Spare Parts Trading</div><div>Industrial Area 4, Dubai</div></div>
<div style="text-align:right"><div style="font:700 38px Arial">TAX INVOICE</div><div style="margin-top:10px">No. 550117</div><div>30/12/2026</div></div></div>
<div style="border-top:4px solid #143a6b;margin:36px 0 24px"></div><div>Bill to: <b>Workshop</b></div><div style="margin-top:6px">Vehicle: Nissan Patrol</div>
<table style="width:100%;border-collapse:collapse;margin-top:34px;font:25px Arial"><tr style="background:#143a6b;color:#fff"><td style="padding:14px">#</td><td>Description</td><td align="right">Qty</td><td align="right">Price</td><td align="right" style="padding:14px">Amount</td></tr>
${[['Brake pad set front', 1, '165.00', '165.00'], ['Brake disc rotor front', 2, '110.00', '220.00'], ['Brake fluid DOT 4', 1, '29.29', '29.29']].map((r, i) => `<tr style="border-bottom:1px solid #ccc"><td style="padding:16px 14px">${i + 1}</td><td>${r[0]}</td><td align="right">${r[1]}</td><td align="right">${r[2]}</td><td align="right" style="padding:14px">${r[3]}</td></tr>`).join('')}</table>
<div style="margin-top:40px;margin-left:520px;font:27px Arial"><div style="display:flex;justify-content:space-between;padding:8px 0"><span>Subtotal</span><span>414.29</span></div><div style="display:flex;justify-content:space-between;padding:8px 0"><span>VAT 5%</span><span>20.71</span></div><div style="display:flex;justify-content:space-between;padding:16px 0;border-top:3px solid #143a6b;font:700 36px Arial"><span>Total AED</span><span>435.00</span></div></div>
<div style="margin-top:70px;display:inline-block;border:6px solid #2b6fb5;color:#2b6fb5;font:700 48px Arial;padding:14px 38px;transform:rotate(-8deg);border-radius:12px;opacity:.8">PAID CASH</div></div></body></html>`;
const fuel = `<html><body style="margin:0;width:620px;height:900px;background:#fcfcfa;font:27px 'Courier New';color:#222"><div style="padding:48px 44px;text-align:center"><div style="font:700 38px 'Courier New'">CITY FUEL STATION</div><div>Al Quoz, Dubai</div><div style="margin:22px 0">--------------------------</div>
<div style="text-align:left;line-height:1.7">Date   30/12/2026  11:42<br>Pump   06<br>Grade  SPECIAL 95<br>Volume 21.05 L<br>Price  2.85 /L</div><div style="margin:22px 0">--------------------------</div><div style="font:700 44px 'Courier New'">TOTAL 60.00</div><div style="margin-top:10px">CASH</div><div style="margin:22px 0">--------------------------</div><div>Thank you, drive safely</div></div></body></html>`;

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('page:', e.message));
  const file = path.join(OUT, 'story.json');
  if (what === 'story') {
    const pics = {};
    for (const [name, html, w, h] of [['invoice', invoice, 1000, 1414], ['fuel', fuel, 620, 900]]) {
      const p = await ctx.newPage();
      await p.setViewportSize({ width: w, height: h });
      await p.setContent(html);
      pics[name] = (await p.screenshot({ type: 'jpeg', quality: 90 })).toString('base64');
      await p.close();
    }
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1500);
    const story = await page.evaluate(async ({ pics, trail }) => {
      const { db } = await import('/src/db/db.ts');
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addExpense, addPayment, addCashMovement, closeCashDay, paySalary } = await import('/src/services/money.ts');
      const { saveEmployee } = await import('/src/services/payroll.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const { dayStory } = await import('/src/services/dayVideo.ts');
      await ensureSeed();
      await db.settings.update('main', { cashStartFils: 115000, name: 'My Garage' });
      const date = dubaiDate();
      const cat = async (code) => (await db.expenseCategories.where('code').equals(code).first()).id;
      const photo = async (k) => (await fetch('data:image/jpeg;base64,' + pics[k])).blob();
      const job = (number, make, model, name) => checkIn({ plate: { emirate: 'DXB', code: 'K', number }, make, model, year: 2019, docLanguage: 'en', complaint: '', arrivedNow: true, name, phone: '050 1191' + number.slice(-3) });
      const patrol = await job('11902', 'Nissan', 'Patrol', 'Yusuf Karimov');
      const camry = await job('11901', 'Toyota', 'Camry', 'Ahmed Saleh');
      const lexus = await job('11903', 'Lexus', 'RX 350', 'Omar Haddad');
      const { addItem } = await import('/src/services/estimate.ts');
      for (const [o, kind, titleEn, fils] of [[patrol, 'labor', 'Replace front brake pads and discs', 25000], [patrol, 'labor', 'Cylinder head repair', 155000], [camry, 'labor', 'AC compressor clutch replacement and gas', 64000], [lexus, 'labor', 'Replace front suspension bushes', 95000]]) await addItem(o.id, { kind, block: 'main', titleEn, qty: 1, unitPriceFils: fils });
      const pause = () => new Promise((r) => setTimeout(r, 30));
      await addPayment(patrol.id, { kind: 'prepayment', method: 'cash', amountFils: 180000, note: 'advance for front brakes and engine head repair' });
      await pause();
      await addExpense({ date, categoryId: await cat('parts'), amountFils: 43500, vatFils: 2071, method: 'cash', vendor: 'STAR SPARES AUTO SPARE PARTS TRADING LLC', orderId: patrol.id, note: 'Invoice 550117. Front pads were finished to metal, the discs had deep grooves, customer agreed to change both discs, also took one brake fluid because the old one was dark', lines: [{ name: 'BRAKE PAD SET FRONT', qty: 1 }, { name: 'BRAKE DISC ROTOR FRONT', qty: 2 }, { name: 'BRAKE FLUID DOT 4', qty: 1 }], receipt: await photo('invoice') });
      await pause();
      await addExpense({ date, categoryId: await cat('other'), amountFils: 6000, vatFils: 0, method: 'cash', vendor: 'City Fuel Station', note: 'petrol 95 for our pickup, two trips to Sharjah for parts', noLimit: true, receipt: await photo('fuel') });
      await pause();
      await addPayment(camry.id, { kind: 'payment', method: 'card', amountFils: 64000, note: 'AC gas and compressor clutch, all paid' });
      await pause();
      await addExpense({ date, categoryId: await cat('subcontract'), amountFils: 28000, vatFils: 0, method: 'cash', vendor: 'Rashid Machine Shop', orderId: patrol.id, note: 'cylinder head skimming and pressure test, head was slightly bent after overheating, they also cleaned the valve seats, no bill given, will send later' });
      await pause();
      const emp = { id: crypto.randomUUID(), name: 'Karim', role: 'mechanic', monthlySalaryFils: 300000, active: true };
      const saved = await saveEmployee(emp);
      await paySalary({ employeeId: (saved ?? emp).id, month: date.slice(0, 7), kind: 'advance', amountFils: 50000, method: 'cash', note: 'asked before the holiday' });
      await pause();
      await addPayment(lexus.id, { kind: 'payment', method: 'cash', amountFils: 95000, note: 'suspension bushes changed, car collected' });
      await pause();
      await addCashMovement({ direction: 'out', amountFils: 150000, reason: 'collection', note: 'to the owner' });
      await pause();
      await closeCashDay(112500);
      if (!trail) return (await dayStory(date)).story;
      const { loadTrailData } = await import('/src/services/moneyTrail.ts');
      const { trailStory } = await import('/src/services/trailVideo.ts');
      const first = (await db.payments.toArray()).find((p) => p.orderId === patrol.id);
      return (await trailStory(await loadTrailData({ source: 'payment', id: first.id }))).story;
    }, { pics, trail: !!process.env.TRAIL });
    fs.writeFileSync(file, JSON.stringify(story));
    const short = { ...story, steps: story.steps.map((s) => ({ ...s, docs: s.docs.map((d) => d.length) })) };
    console.log(JSON.stringify(short, null, 1));
  } else {
    const story = JSON.parse(fs.readFileSync(file, 'utf8'));
    const wordsFile = path.join(OUT, 'words.json');
    const words = fs.existsSync(wordsFile) ? JSON.parse(fs.readFileSync(wordsFile, 'utf8')).steps : [];
    const dir = path.join(OUT, 'voice');
    const voice = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.wav')).sort().map((f) => fs.readFileSync(path.join(dir, f)).toString('base64')) : [];
    await page.goto(BASE + '#/');
    await page.waitForTimeout(800);
    const info = await page.evaluate(
      async ({ story, words, voice }) => {
        const { fitWords, nameParts, spokenLines } = await import('/src/video/story.ts');
        const { reelOf } = await import('/src/video/render.ts');
        // (asked as services/ownerVideo.ts asks: the steps, then those told together)
        const asked = [...story.steps, ...story.steps.flatMap((x) => x.many?.parts ?? [])].filter((x) => x.facts);
        const of = (x) => words[asked.indexOf(x)];
        const s = { ...story, steps: story.steps.map((x) => nameParts(fitWords(x, of(x)), of)) };
        const lines = spokenLines(s);
        const { clipsOf } = await import('/src/video/sound.ts');
        const { silent } = await import('/src/video/render.ts');
        const wavs = voice.map((v) => Uint8Array.from(atob(v), (ch) => ch.charCodeAt(0)).buffer);
        // A sound for so many lines, as the app asks for them (services/ownerVideo.ts); none — silence.
        const n = wavs.length;
        const parts = n ? await Promise.all(wavs.map((w, i) => clipsOf(w, lines.slice(Math.round((i * lines.length) / n), Math.round(((i + 1) * lines.length) / n))))) : [silent(lines)];
        if (parts.some((p) => !p)) throw new Error('not cut: ' + parts.map((p) => !!p));
        const clips = parts.flat();
        window.__reel = await reelOf(s, clips);
        return { ask: asked.map((x) => x.facts), lines, total: window.__reel.total, scenes: window.__reel.scenes, titles: s.steps.map((x) => x.title), own: s.steps.map((x, i) => x.say === story.steps[i].say) };
      },
      { story, words, voice },
    );
    console.log(info.lines.map((l, i) => `${info.scenes[i].at.toFixed(1)}s  ${l}`).join('\n'));
    fs.writeFileSync(path.join(OUT, 'lines.json'), JSON.stringify({ lines: info.lines }));
    fs.writeFileSync(path.join(OUT, 'ask.json'), JSON.stringify({ steps: info.ask }));
    console.log('titles:', info.titles.join(' | '), '\ntotal', info.total.toFixed(1), 's; the program’s own words at', info.own.map((o, i) => (o ? i + 1 : '')).filter(Boolean).join(','));
    if (what === 'stills') {
      const at = process.argv[3] ? process.argv[3].split(',').map(Number) : info.scenes.map((s) => s.at + Math.min(s.dur - 0.3, s.landAt - s.at + 1.3));
      // Sheets of five frames: seen side by side.
      const sheets = await page.evaluate(async (at) => {
        const { drawFrame, W, H } = await import('/src/video/draw.ts');
        const r = window.__reel;
        const one = document.createElement('canvas');
        one.width = W; one.height = H;
        const c = one.getContext('2d');
        const out = [];
        for (let i = 0; i < at.length; i += 4) {
          const part = at.slice(i, i + 4);
          const sheet = document.createElement('canvas');
          sheet.width = part.length * 500; sheet.height = 870;
          const x = sheet.getContext('2d');
          x.fillStyle = '#777'; x.fillRect(0, 0, sheet.width, sheet.height);
          part.forEach((t, k) => { drawFrame(c, r.story, r.scenes, r.total, t, r.pics); x.imageSmoothingQuality = 'high'; x.drawImage(one, k * 500 + 6, 0, 489, 870); });
          out.push(sheet.toDataURL('image/png').split(',')[1]);
        }
        return out;
      }, at);
      sheets.forEach((s, i) => fs.writeFileSync(path.join(OUT, `sheet${i + 1}.png`), Buffer.from(s, 'base64')));
      console.log('sheets', sheets.length);
    } else {
      const t0 = Date.now();
      const b64 = await page.evaluate(async () => {
        const { renderVideo } = await import('/src/video/render.ts');
        const blob = await renderVideo(window.__reel);
        return new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.readAsDataURL(blob); });
      });
      const out = path.join(OUT, process.env.NAME || 'day.mp4');
      fs.writeFileSync(out, Buffer.from(b64, 'base64'));
      console.log('made in', ((Date.now() - t0) / 1000).toFixed(1), 's;', (fs.statSync(out).size / 1e6).toFixed(1), 'MB', out);
    }
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
