const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
/*
 * «Parts confirmation report» (v1.133) drawn from a made-up job and turned into pictures to look at (needs a running dev server):
 *   node e2e/partsreport.cjs [folder] [base]  → parts-report.pdf, parts-report-p1.png… parts-report-one.pdf (one part, a clean
 * story), parts-report-worst.pdf (the longest words)
 * People, cars and numbers are invented; the «photos» are drawn cards that say they are test pictures.
 */
const OUT = path.resolve(process.argv[2] || path.join(require('os').tmpdir(), 'mygarage-partsreport'));
const BASE = process.argv[3] || process.env.BASE_URL || 'http://localhost:5173/';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE, { waitUntil: 'commit', timeout: 120_000 });
  const made = await page.evaluate(async () => {
    const { Play, AHMED } = await import('/src/domain/parts/play.ts');
    const { foldPart } = await import('/src/domain/parts/state.ts');
    const { buildPartsReport } = await import('/src/domain/parts/report.ts');
    const { partsReportPdf } = await import('/src/pdf/partsReport.tsx');
    const { DEFAULT_SETTINGS } = await import('/src/services/settings.ts');
    const FRONT = '90001-AA111';
    const REAR = '90002-BB222';
    const phone = { ...AHMED, via: 'Android' };
    const boss = { kind: 'manager', id: 'b1', name: 'Rashid', role: 'Manager', via: 'Front desk PC' };

    const seal = new Play({ name: 'MAIN SEAL', pn: FRONT }).does({ do: 'ask', to: phone }, boss);
    seal.says({ do: 'confirm', answers: { end: { v: 'front' } } }, phone).look({ name: 'FRONT MAIN SEAL', pn: FRONT });
    seal.does({ do: 'proof', media: ['old_1'], kind: 'old', note: 'Oil on the timing side' }, boss);
    seal.does({ do: 'oem', ok: true, pn: FRONT, source: 'catalogue', vin: true }, boss);
    seal.look({ bought: 'ordered', shop: { id: 's1', name: 'Invented Parts Shop' }, kind: 'GENUINE' });
    seal.does({ do: 'receive', boxPn: FRONT, partPn: REAR, packed: 'other', media: ['box_1', 'part_1', 'lost_1'], kinds: { box_1: 'box', part_1: 'part', lost_1: 'label' }, note: 'Invented Parts Shop sent it, 85 AED' }, boss);
    seal.says({ do: 'gotcheck', ok: false, code: 'box_differs', note: 'Rear seal in the box of the front one' }, phone);
    seal.does({ do: 'dispute', note: 'Who pays for the second delivery' }, boss).does({ do: 'disputeNote', note: 'The shop was sent the photos' }, boss);
    seal.does({ do: 'disputeClose', causes: ['H'], note: 'The shop changes it', lossFils: 12500, minutes: 90 }, boss);

    const pads = new Play({}).add({ name: 'brake pads', spots: ['FRONT'], voice: 'voice_1', text: 'आगे के ब्रेक पैड चाहिए', lang: 'hi', english: 'Front brake pads are needed' }, phone);
    const pump = new Play({ name: 'WATER PUMP', pn: '25100-ZZ900' }).does({ do: 'override', reason: 'Customer waits, the mechanic is off today' }, boss).look({ bought: 'ordered' });
    const old = new Play({ name: 'ALTERNATOR BELT', bought: 'ordered' }, true);
    const arm = new Play({ name: 'FRONT LOWER CONTROL ARM LEFT WITH BALL JOINT AND BOTH BUSHES COMPLETE ASSEMBLY', pn: '54500-LONGNUMBER-WITHOUT-ANY-SPACE-0000001', qty: 1 }).does({ do: 'ask', to: phone }, boss);
    // A long story: said, changed, bought and brought back several times.
    const long = new Play({ name: 'FRONT MAIN SEAL', pn: FRONT }).says({ do: 'confirm' }, phone);
    for (let i = 0; i < 4; i += 1) {
      long.says({ do: 'correct', spots: [i % 2 ? 'FRONT' : 'REAR'], note: `Looked again, time ${i + 1}: the oil comes from the ${i % 2 ? 'timing' : 'gearbox'} side of the engine, seen with the lower cover off` }, phone);
      long.look({ name: i % 2 ? 'FRONT MAIN SEAL' : 'REAR MAIN SEAL', pn: i % 2 ? FRONT : REAR }).does({ do: 'order' }, boss);
      long.does({ do: 'receive', boxPn: REAR, partPn: REAR }, boss).says({ do: 'gotcheck', ok: false, code: 'other_part' }, phone).does({ do: 'return', reason: 'Wrong part' }, boss);
    }
    long.look({ bought: 'ordered' }).does({ do: 'receive', boxPn: REAR }, boss).says({ do: 'gotcheck', ok: false, code: 'other_part' }, phone).does({ do: 'dispute', note: 'The same wrong number came again' }, boss);
    const good = new Play({ name: 'FRONT MAIN SEAL', pn: FRONT }).does({ do: 'ask', to: phone }, boss).says({ do: 'confirm' }, phone).does({ do: 'oem', ok: true, pn: FRONT, source: 'catalogue', vin: true }, boss).look({ bought: 'ordered' });
    good.does({ do: 'receive', boxPn: FRONT, partPn: FRONT, packed: 'same', media: ['part_1'] }, boss).says({ do: 'gotcheck', ok: true }, phone).says({ do: 'installed' }, phone);

    // The hardest words: a long note, Urdu, letters no face has, signs, a number longer than its column, marks on a picture.
    const words = 'The seal was looked at again with the cover off and the oil comes from behind the pulley. '.repeat(22);
    const worst = new Play({}).add({ name: 'front brake pads with a very long name written by somebody in a hurry so that it does not fit in one line of anything', text: 'اگلے بریک پیڈ چاہئیں 2 عدد', lang: 'ur', english: 'Front brake pads needed, 2 pieces', note: 'Seen 👍 on the lift ✓ 45°' }, phone);
    worst.look({ name: worst.p.spec.name, pn: 'B1C2D3E4F5'.repeat(6) });
    worst.does({ do: 'proof', media: ['old_1', 'lost_2', 'part_1', 'box_1', 'old_2'], kind: 'marked', note: words.slice(0, 400), spots: [{ x: 0.5, y: 0.5, label: 'leak here' }, { x: 0.2, y: 0.4, label: 'pulley' }] }, boss);
    worst.says({ do: 'correct', note: words.slice(0, 1000) }, phone).says({ do: 'reject', code: 'not_needed', reason: 'தமிழ்' }, phone);
    for (let i = 0; i < 6; i += 1) worst.does({ do: 'disputeNote', note: words }, boss);
    worst.does({ do: 'dispute', note: words }, boss);

    let n = 1040;
    const own = (g, part) => {
      const n0 = n;
      n += g.p.events.length;
      const later = (at) => new Date(Date.parse(at) + (n0 - 1040) * 60_000).toISOString();
      return foldPart(g.p.events.map((e) => ({ ...e, part, id: `${part}-${e.id}`, n: n0 + e.n, at: later(e.at) })));
    };
    const card = (text, color) => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 480;
      const x = c.getContext('2d');
      x.fillStyle = color;
      x.fillRect(0, 0, 640, 480);
      x.fillStyle = '#ffffff';
      x.font = 'bold 44px sans-serif';
      x.textAlign = 'center';
      x.fillText('TEST PICTURE', 320, 225);
      x.fillText(text, 320, 285);
      return c.toDataURL('image/jpeg', 0.8);
    };
    const photos = { old_1: card('OLD PART', '#6b7280'), box_1: card('BOX', '#475569'), part_1: card('PART', '#57534e') };
    const garage = { ...DEFAULT_SETTINGS, name: 'EXAMPLE GARAGE LLC', nameAr: 'كراج المثال', address: 'Industrial Area 0, Dubai', addressAr: 'المنطقة الصناعية', phone: '+971500000000', logoDataUrl: undefined };
    const job = { number: 9001, car: 'Hyundai Sonata 2016', plate: 'Dubai K 10203', vin: 'TESTVIN0000000001' };
    const b64 = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(blob); });
    const now = '2027-01-12T08:30:00Z';
    const all = buildPartsReport([own(seal, 'p1'), own(pads, 'p2'), own(pump, 'p3'), own(old, 'p4'), own(arm, 'p5'), own(long, 'p6')], job, { now });
    const one = buildPartsReport([own(good, 'p7')], job, { now, suppliers: true });
    const hard = buildPartsReport([own(worst, 'p8')], job, { now });
    return { hard: await b64(await partsReportPdf({ report: hard, garage, photos })), all: await b64(await partsReportPdf({ report: all, garage, photos })), one: await b64(await partsReportPdf({ report: one, garage, photos })), line: all.summaryLine, source: all.source };
  });
  await browser.close();
  for (const [name, data] of [['parts-report', made.all], ['parts-report-one', made.one], ['parts-report-worst', made.hard]]) {
    const file = path.join(OUT, `${name}.pdf`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(name, execFileSync(process.execPath, [path.join(__dirname, 'pdfpages.cjs'), file, BASE, '1.6']).toString().trim());
  }
  console.log(made.line, '|', made.source);
  if (errors.length) console.log('console errors:', errors.slice(0, 10));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
