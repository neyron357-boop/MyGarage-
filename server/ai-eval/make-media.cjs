/*
 * The pictures and voice messages of the AI's made-up examples (v1.48, the AI audit У2) — made once, kept in media/:
 * supplier papers, payment screenshots and price lists drawn from HTML by the app's Playwright, voice messages spoken by
 * Windows' own voice (System.Speech). Every name, number and amount here is made up: never a real paper or chat.
 *
 *   node server/ai-eval/make-media.cjs        (from the repository; Playwright comes from app/node_modules)
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require(path.join(__dirname, '..', '..', 'app', 'node_modules', 'playwright'));

const out = path.join(__dirname, 'media');
fs.mkdirSync(out, { recursive: true });

const paper = (body, width = 720) => `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin:0; background:#e9e6df; font: 15px/1.35 Arial, Helvetica, sans-serif; color:#111; }
  .p { width:${width}px; margin:24px auto; background:#fffdf8; padding:28px 32px; box-shadow:0 2px 10px rgba(0,0,0,.25); transform: rotate(-0.6deg); }
  h1 { font-size:22px; margin:0 0 2px; } .dim { color:#444; font-size:13px; }
  table { width:100%; border-collapse:collapse; margin:14px 0; } th, td { border:1px solid #888; padding:6px 8px; text-align:left; }
  td.n, th.n { text-align:right; } .tot td { font-weight:bold; } .row { display:flex; justify-content:space-between; }
</style></head><body><div class="p">${body}</div></body></html>`;

const screen = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin:0; width:390px; background:#f2f2f7; font: 16px/1.4 -apple-system, "Segoe UI", Arial, sans-serif; color:#111; }
  .bar { background:#fff; padding:14px 18px; font-weight:600; border-bottom:1px solid #ddd; }
  .card { background:#fff; margin:16px; border-radius:16px; padding:18px; } .big { font-size:30px; font-weight:700; margin:6px 0; }
  .ok { color:#1a8f3c; font-weight:600; } .row { display:flex; justify-content:space-between; padding:7px 0; border-bottom:1px solid #eee; } .dim { color:#666; }
</style></head><body>${body}</body></html>`;

const pictures = [
  {
    file: 'receipt-1.jpg',
    html: paper(`<h1>AL NOOR AUTO SPARE PARTS TR. LLC</h1><div class="dim">Industrial Area 4, Sharjah · Tel 06 5550123 · Mob 050 1112233 · TRN 100223344550003</div>
      <div class="row" style="margin-top:12px"><b>TAX INVOICE No. 4521</b><span>Date: 18/11/2026</span></div>
      <div class="dim">Customer: RUKN GARAGE · Payment: CASH</div>
      <table><tr><th>#</th><th>Description</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Amount</th></tr>
      <tr><td>1</td><td>COROLLA FRT BRK PAD G</td><td class="n">1</td><td class="n">180.00</td><td class="n">180.00</td></tr>
      <tr><td>2</td><td>OIL FILTER TOYOTA 90915-YZZE1</td><td class="n">2</td><td class="n">25.00</td><td class="n">50.00</td></tr>
      <tr><td colspan="4" class="n">Subtotal</td><td class="n">230.00</td></tr><tr><td colspan="4" class="n">VAT 5%</td><td class="n">11.50</td></tr>
      <tr class="tot"><td colspan="4" class="n">TOTAL AED</td><td class="n">241.50</td></tr></table>`),
  },
  {
    file: 'receipt-2.jpg',
    html: paper(`<h1>GULF TYRES &amp; BATTERY</h1><div class="dim">Al Quoz 3, Dubai · 04 3339876</div>
      <div class="row" style="margin-top:12px"><b>Invoice 88-310</b><span>03-Dec-2026</span></div>
      <table><tr><th>Item</th><th class="n">Qty</th><th class="n">Price</th></tr>
      <tr><td>BATTERY 70AH AMARON</td><td class="n">1</td><td class="n">380.00</td></tr>
      <tr><td>VAT 5%</td><td></td><td class="n">19.00</td></tr><tr class="tot"><td>Total (incl. VAT)</td><td></td><td class="n">399.00</td></tr></table>
      <div class="dim">Paid by card · VISA **** 4417</div>`, 560),
  },
  {
    file: 'receipt-3.jpg',
    html: paper(`<h1>STAR RADIATORS WORKSHOP</h1><div class="dim">Ras Al Khor, Dubai · Mob 055 7654321</div>
      <div class="row" style="margin-top:12px"><b>Bill 1207</b><span>21/11/26</span></div>
      <div class="dim">SALES CREDIT — to be paid end of month</div>
      <table><tr><th>Work</th><th class="n">Amount</th></tr>
      <tr><td>RADIATOR REPAIR &amp; PRESSURE TEST - NISSAN PATROL</td><td class="n">350.00</td></tr>
      <tr><td>VAT 5%</td><td class="n">17.50</td></tr><tr class="tot"><td>Net payable</td><td class="n">367.50</td></tr></table>`, 600),
  },
  {
    file: 'payment-1.png',
    html: screen(`<div class="bar">Transfers</div><div class="card"><div class="ok">✓ Transfer successful</div><div class="big">AED 1,250.00</div>
      <div class="row"><span class="dim">To</span><span>RUKN GARAGE LLC</span></div><div class="row"><span class="dim">From</span><span>Current account ••7781</span></div>
      <div class="row"><span class="dim">Date</span><span>04 Dec 2026, 11:42</span></div><div class="row"><span class="dim">Reference</span><span>FT26338QX71</span></div>
      <div class="row"><span class="dim">Bank</span><span>Emirates NBD</span></div></div>`),
    png: true,
  },
  {
    file: 'payment-2.png',
    html: screen(`<div class="bar">Vehicle</div><div class="card"><div class="big">Service due</div><div class="dim">in 500 km or 14 days</div>
      <div class="row"><span class="dim">Odometer</span><span>84 210 km</span></div><div class="row"><span class="dim">Oil life</span><span>8 %</span></div></div>`),
    png: true,
  },
  {
    file: 'picture-1.jpg',
    html: screen(`<div class="bar">Quotation — Camry 2019</div><div class="card">
      <div class="row"><span>1. Front brake pads (original)</span><span>180</span></div>
      <div class="row"><span>2. Rear brake pads (copy)</span><span>150</span></div>
      <div class="row"><span>3. Front disc rotor</span><span>260 each</span></div>
      <div class="dim" style="margin-top:8px">Prices + VAT · available today</div></div>`),
  },
  {
    file: 'picture-2.jpg',
    html: screen(`<div class="bar">Photo</div><div class="card"><div class="big">GEAR BOX MOUNT</div><div class="dim">Part shown on the shelf, no price written</div></div>`),
  },
  // v1.55: a made-up registration card (mulkiya) and a VIN label — the VIN read off a photo (vinPhoto) and the boss's request
  // with a card (request). Its VIN's check digit adds up; every name and number made up.
  {
    file: 'card-1.jpg',
    html: paper(`<div class="row"><b>UNITED ARAB EMIRATES · MINISTRY OF INTERIOR</b><span>DUBAI POLICE</span></div><h1 style="margin-top:6px">VEHICLE LICENSE</h1>
      <table><tr><td class="dim">Traffic Plate No.</td><td><b>54321</b></td><td class="dim">Plate Category</td><td><b>K</b> · Private · Dubai</td></tr>
      <tr><td class="dim">Owner</td><td colspan="3">SAMPLE TEST OWNER</td></tr>
      <tr><td class="dim">Nationality</td><td>—</td><td class="dim">T.C. No.</td><td>10203040</td></tr>
      <tr><td class="dim">Exp. Date</td><td>14/03/2027</td><td class="dim">Reg. Date</td><td>15/03/2026</td></tr>
      <tr><td class="dim">Model</td><td><b>2020</b></td><td class="dim">Origin</td><td>KOREA</td></tr>
      <tr><td class="dim">Veh. Type</td><td>KIA SPORTAGE</td><td class="dim">Color</td><td>WHITE</td></tr>
      <tr><td class="dim">Chassis No.</td><td colspan="3" style="letter-spacing:1px"><b>KNDPM3AC8L7123456</b></td></tr></table>`, 640),
  },
  {
    file: 'vin-1.jpg',
    html: paper(`<div class="dim">MFD. BY: TOYOTA MOTOR CORPORATION · 03/2002</div><div style="margin:10px 0;font:600 26px/1 'Courier New',monospace;letter-spacing:3px">JTDBR32E420123456</div>
      <div class="dim">GVWR 1520 kg · FRONT GAWR 820 kg · REAR GAWR 760 kg · THIS VEHICLE CONFORMS TO ALL APPLICABLE STANDARDS</div>`, 520),
  },
  // v1.75: a made-up battery warranty card — its code printed, the plate and the day written on it by hand (warranty).
  {
    file: 'warranty-1.jpg',
    html: paper(`<div class="row"><b>SAMPLE BATTERY TRADING LLC</b><span class="dim">Deira, Dubai · 04 5550199</span></div><h1 style="margin-top:8px">BATTERY WARRANTY CARD</h1>
      <table><tr><td class="dim">Warranty Code</td><td style="font:600 20px/1 'Courier New',monospace;letter-spacing:2px">WX-4471-209</td></tr>
      <tr><td class="dim">Battery</td><td><b>SAMPLECELL</b> · Model D75L · 75 Ah</td></tr>
      <tr><td class="dim">Warranty Period</td><td>18 Months</td></tr>
      <tr><td class="dim">Date of Sale</td><td style="font:22px/1 'Segoe Script','Comic Sans MS',cursive;color:#1d3fa0">12/12/2026</td></tr>
      <tr><td class="dim">Vehicle No.</td><td style="font:24px/1 'Segoe Script','Comic Sans MS',cursive;color:#1d3fa0">Q 54321 Dubai</td></tr></table>
      <div class="dim">Keep this card. Warranty is valid only with this card and the battery's label intact.</div>`, 560),
  },
  // v1.79: a made-up shelf of the standing stock — two oils in cans, a case of four, filter boxes, an additive to be left out (shelf).
  {
    file: 'shelf-1.jpg',
    width: 820,
    html: `<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin:0; background:#d9d4cb; font: 12px/1.15 Arial, Helvetica, sans-serif; }
      .shelf { width:760px; margin:20px auto; background:#c8c1b4; padding:14px 14px 0; border:6px solid #e0781e; }
      .row { display:flex; gap:10px; align-items:flex-end; padding-bottom:10px; border-bottom:10px solid #e0781e; margin-bottom:14px; flex-wrap:wrap; }
      .can { width:82px; height:104px; font-size:10px; border-radius:8px 8px 4px 4px; padding:6px 4px; box-sizing:border-box; text-align:center; font-weight:700; }
      .gold { background:linear-gradient(#e5c35a,#b88f22); color:#2a1d00; } .blue { background:linear-gradient(#3b74d6,#1d3f8a); color:#fff; }
      .box { width:76px; height:66px; font-size:10px; background:#f6d417; color:#111; border:2px solid #222; padding:4px; box-sizing:border-box; font-weight:700; text-align:center; }
      .case { width:170px; height:110px; background:#b48a5a; color:#221; border:2px solid #6b4b2a; padding:8px; box-sizing:border-box; font-weight:700; text-align:center; }
      .spray { width:46px; height:110px; background:#ddd; border-radius:10px; font-size:9px; text-align:center; padding-top:8px; box-sizing:border-box; }
      small { display:block; font-weight:400; margin-top:4px; }
    </style></head><body><div class="shelf">
      <div class="row">${'<div class="can gold">SAMPLELUBE<small>ULTRA</small>5W-30<small>4L</small></div>'.repeat(5)}${'<div class="can blue">SAMPLELUBE<small>CLASSIC</small>10W-40<small>4L</small></div>'.repeat(3)}</div>
      <div class="row">${'<div class="box">SAMPLEFILT<small>OIL FILTER</small>SF-7741</div>'.repeat(4)}<div class="case">SAMPLELUBE ULTRA 5W-30<small>4 x 4 Litres</small><small>SEALED CASE</small></div>${'<div class="spray">ENGINE FLUSH ADDITIVE</div>'.repeat(3)}</div>
    </div></body></html>`,
  },
  // v1.80 (note #57): a made-up work group's photo — a can of new engine oil and its filter box on a car's bumper, its Dubai plate in sight.
  {
    file: 'oil-1.jpg',
    width: 720,
    html: `<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin:0; background:#5d6066; font: 12px/1.15 Arial, Helvetica, sans-serif; }
      .car { width:680px; margin:20px auto 0; height:340px; background:linear-gradient(#e9ebee,#b8bcc3); border-radius:40px 40px 10px 10px; position:relative; }
      .grill { position:absolute; left:180px; top:60px; width:320px; height:70px; background:#222; border-radius:14px; }
      .badge { position:absolute; left:318px; top:80px; width:44px; height:30px; background:#c9ccd1; border-radius:50%; font-weight:700; font-size:16px; text-align:center; line-height:30px; color:#333; }
      .plate { position:absolute; left:200px; top:230px; width:280px; height:62px; background:#fff; border:3px solid #111; border-radius:6px; display:flex; align-items:center; gap:14px; padding:0 14px; box-sizing:border-box; }
      .plate b { font:700 40px/1 Arial; } .plate i { font:700 11px/1 Arial; font-style:normal; writing-mode:vertical-rl; transform:rotate(180deg); }
      .can { position:absolute; left:40px; top:120px; width:110px; height:150px; background:linear-gradient(#e5c35a,#b88f22); border-radius:10px 10px 4px 4px; text-align:center; font-weight:700; padding:10px 4px; box-sizing:border-box; font-size:13px; color:#2a1d00; }
      .box { position:absolute; left:540px; top:170px; width:90px; height:80px; background:#f6d417; border:2px solid #222; text-align:center; font-weight:700; font-size:12px; padding:6px; box-sizing:border-box; }
      small { display:block; font-weight:400; margin-top:4px; }
    </style></head><body><div class="car"><div class="grill"></div><div class="badge">H</div>
      <div class="can">SAMPLELUBE<small>ULTRA</small>5W-30<small>FULLY SYNTHETIC</small><small>4 LITRES</small></div>
      <div class="box">SAMPLEFILT<small>OIL FILTER</small>SF-7741</div>
      <div class="plate"><i>DUBAI</i><b>Q</b><b>54321</b></div></div></body></html>`,
  },
  // v1.80 (note #58): a made-up wash's photo — a washed car's back, its Sharjah plate (2 · 4455).
  {
    file: 'wash-1.jpg',
    width: 640,
    html: `<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin:0; background:#7a8088; font: 12px/1.15 Arial, Helvetica, sans-serif; }
      .car { width:600px; margin:20px auto; height:300px; background:linear-gradient(#2c4f86,#16294a); border-radius:30px 30px 12px 12px; position:relative; }
      .glass { position:absolute; left:110px; top:24px; width:380px; height:90px; background:#9fb4cc; border-radius:18px; opacity:.85; }
      .light { position:absolute; top:150px; width:90px; height:34px; background:#c8222a; border-radius:8px; } .l { left:30px; } .r { right:30px; }
      .plate { position:absolute; left:170px; top:200px; width:260px; height:58px; background:#fff; border:3px solid #111; border-radius:6px; display:flex; align-items:center; justify-content:center; gap:18px; }
      .plate b { font:700 38px/1 Arial; } .plate i { font:700 12px/1.1 Arial; font-style:normal; text-align:center; color:#b01c1c; }
      .drops { position:absolute; inset:0; background:radial-gradient(circle at 20% 30%, rgba(255,255,255,.5) 2px, transparent 3px) 0 0/40px 40px; border-radius:30px 30px 12px 12px; }
    </style></head><body><div class="car"><div class="glass"></div><div class="light l"></div><div class="light r"></div><div class="drops"></div>
      <div class="plate"><b>2</b><i>SHARJAH<br>الشارقة</i><b>4455</b></div></div></body></html>`,
  },
];

const voices = [
  { file: 'voice-1.wav', say: 'Hello brother. Brake pads available. Original one hundred eighty, copy ninety five dirham.' },
  { file: 'lines-1.wav', say: 'Front brake pads, two engine mounts, and wheel alignment.' },
];

(async () => {
  const browser = await chromium.launch().catch(() => (process.env.PW_CHROMIUM ? chromium.launch({ executablePath: process.env.PW_CHROMIUM }) : chromium.launch({ channel: 'msedge' })));
  const page = await browser.newPage({ deviceScaleFactor: 1.5 });
  // ONLY=card-1.jpg,vin-1.jpg — just these (the others' bytes stay: the eval's answers are kept by them).
  const only = (process.env.ONLY ?? '').split(',').filter(Boolean);
  for (const p of pictures.filter((x) => !only.length || only.includes(x.file))) {
    // the paper or the phone's screen alone, not a wide empty page around it
    await page.setViewportSize({ width: p.width ?? (/class="p"/.test(p.html) ? 800 : 390), height: 300 });
    await page.setContent(p.html);
    const shot = path.join(out, p.file);
    await page.screenshot({ path: shot, fullPage: true, ...(p.png ? {} : { type: 'jpeg', quality: 80 }) });
    console.log(p.file, fs.statSync(shot).size);
  }
  await browser.close();
  // (Windows' own voice: elsewhere the voice messages stay as they are)
  for (const v of process.platform === 'win32' ? voices.filter((x) => !only.length || only.includes(x.file)) : []) {
    const file = path.join(out, v.file);
    const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = -1; $s.SetOutputToWaveFile('${file.replace(/'/g, "''")}'); $s.Speak('${v.say.replace(/'/g, "''")}'); $s.Dispose()`;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'inherit' });
    console.log(v.file, fs.statSync(file).size);
  }
})();
