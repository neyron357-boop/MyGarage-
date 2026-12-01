/*
 * One reference photo per make and model of the car catalogue (domain/carCatalog.ts) — public/cars/ (v1.23). The
 * photos are the lead pictures of the models' Wikipedia articles (else a Commons file named in ARTICLE as «File:…»),
 * taken only when Wikimedia Commons gives them a free licence (CC0, public domain, CC BY, CC BY-SA; not GFDL alone);
 * each one's author, licence and source are listed in public/cars/README.md. A job without a photo of its own car shows
 * its model's (ui/StockCar.tsx, domain/stockCars.ts — display only).
 *
 * Every photo was looked at (01/12/2026, contact sheets): a classic of the same name (Giulia, Impala, Charger, Beetle…),
 * a namesake (Wikipedia's «MG3» is a machine gun, «Honda Odyssey» an ATV), an interior or a badge — fixed in ARTICLE.
 * Look at them again after a new pick.
 *
 *   node scripts/car-photos.cjs pick     — find each model's article and its photo (writes <work>/pick.json)
 *   node scripts/car-photos.cjs fetch    — download the photos picked (<work>/raw)
 *   node scripts/car-photos.cjs build    — 720 px JPEGs into public/cars, the credits, src/domain/stockCarIndex.ts
 *
 * <work> — CARS_WORK, else a folder in the system's temp. Run again: what is already there is not fetched again.
 * A model whose article is not "<make> <model>" — in ARTICLE below; a photo that is not the car — in NOT_THIS.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const work = process.env.CARS_WORK || path.join(os.tmpdir(), 'mygarage-cars');
const UA = 'MyGarageCarCatalog/1.0 (workshop app; one reference photo per car model)';
fs.mkdirSync(path.join(work, 'raw'), { recursive: true });

/** The catalogue, read from its source (no TypeScript runner needed). */
function catalogue() {
  const s = fs.readFileSync(path.join(root, 'src', 'domain', 'carCatalog.ts'), 'utf8');
  const body = s.slice(s.indexOf('= {') + 2, s.indexOf('\n};') + 2);
  return eval('(' + body + ')');
}

/** Articles that are not "<make> <model>" (or whose lead photo there is not the model). */
const ARTICLE = {
  'Toyota|Land Cruiser 70': 'Toyota Land Cruiser (J70)',
  'Toyota|86': 'Toyota 86',
  'Toyota|GR86': 'Toyota GR86',
  'Toyota|Echo': 'Toyota Platz',
  'Nissan|Sunny': 'Nissan Almera',
  'Nissan|Patrol Safari': 'Nissan Patrol',
  'Nissan|Patrol Pickup': 'Nissan Patrol',
  'Nissan|Z': 'Nissan Z (RZ34)',
  'Nissan|Urvan': 'Nissan NV350 Caravan',
  'Mitsubishi|Montero': 'Mitsubishi Pajero',
  'Mitsubishi|L200': 'Mitsubishi Triton',
  'Mitsubishi|Lancer EX': 'Mitsubishi Lancer (CY/CZ)',
  'Mitsubishi|Canter': 'Mitsubishi Fuso Canter',
  'Hyundai|H-1': 'Hyundai Starex',
  'Kia|Pegas': 'Kia Soluto',
  'Kia|Optima': 'Kia Optima',
  'Kia|K8': 'Kia K8',
  'Mazda|Mazda2': 'Mazda2',
  'Mazda|Mazda3': 'Mazda3',
  'Mazda|Mazda6': 'Mazda6',
  'Ford|Territory': 'Ford Territory (China)',
  'Ford|F-150 Raptor': 'Ford F-150 Raptor',
  'Ford|F-250': 'Ford Super Duty',
  'Ford|Ranger Raptor': 'Ford Ranger (T6)',
  'Chevrolet|Groove': 'Chevrolet Groove',
  'Chevrolet|Caprice': 'Chevrolet Caprice',
  'GMC|Yukon XL': 'GMC Yukon',
  'GMC|Hummer EV': 'GMC Hummer EV',
  'Dodge|Ram': 'Ram pickup',
  'RAM|1500': 'Ram pickup',
  'RAM|1500 TRX': 'Ram pickup',
  'RAM|2500': 'Ram Heavy Duty',
  'RAM|3500': 'Ram Heavy Duty',
  'Jeep|Gladiator': 'Jeep Gladiator (JT)',
  'Jeep|Grand Cherokee L': 'Jeep Grand Cherokee (WL)',
  'Jeep|Grand Wagoneer': 'Jeep Wagoneer (WS)',
  'Jeep|Wagoneer': 'Jeep Wagoneer (WS)',
  'Chrysler|300C': 'Chrysler 300',
  'Hummer|H1': 'Hummer H1',
  'Mercedes-Benz|G 63 AMG': 'Mercedes-AMG G 63',
  'Mercedes-Benz|AMG GT': 'Mercedes-AMG GT',
  'Mercedes-Benz|Maybach S-Class': 'Mercedes-Benz S-Class (W223)',
  'Mercedes-Benz|SL': 'Mercedes-Benz SL-Class',
  'Mercedes-Benz|CLA': 'Mercedes-Benz CLA',
  'Mercedes-Benz|CLS': 'Mercedes-Benz CLS',
  'Mercedes-Benz|GLA': 'Mercedes-Benz GLA',
  'Mercedes-Benz|GLB': 'Mercedes-Benz GLB',
  'Mercedes-Benz|GLC': 'Mercedes-Benz GLC',
  'Mercedes-Benz|GLE': 'Mercedes-Benz GLE',
  'Mercedes-Benz|GLS': 'Mercedes-Benz GLS',
  'Mercedes-Benz|EQE': 'Mercedes-Benz EQE',
  'Mercedes-Benz|EQS': 'Mercedes-Benz EQS',
  'BMW|M3': 'BMW M3',
  'BMW|M4': 'BMW M4',
  'BMW|M5': 'BMW M5',
  'BMW|i4': 'BMW i4',
  'BMW|i7': 'BMW 7 Series (G70)',
  'BMW|iX': 'BMW iX',
  'BMW|XM': 'BMW XM',
  'Audi|RS6': 'Audi RS 6',
  'Audi|RS Q8': 'Audi Q8',
  'Audi|e-tron': 'Audi Q8 e-tron',
  'Audi|e-tron GT': 'Audi e-tron GT',
  'Volkswagen|Golf GTI': 'Volkswagen Golf GTI',
  'Volkswagen|Teramont': 'Volkswagen Atlas',
  'Volkswagen|ID.4': 'Volkswagen ID.4',
  'Volkswagen|Transporter': 'Volkswagen Transporter',
  'Porsche|Cayenne Coupe': 'Porsche Cayenne',
  'Porsche|718': 'Porsche 718 Cayman',
  'Porsche|Cayman': 'Porsche Cayman',
  'Porsche|Boxster': 'Porsche Boxster',
  'Land Rover|Range Rover': 'Range Rover',
  'Land Rover|Range Rover Sport': 'Range Rover Sport',
  'Land Rover|Range Rover Velar': 'Range Rover Velar',
  'Land Rover|Range Rover Evoque': 'Range Rover Evoque',
  'Land Rover|LR4': 'Land Rover Discovery',
  'Land Rover|Defender': 'Land Rover Defender (L663)',
  'Mini|Cooper': 'Mini Hatch',
  'Mini|Cooper S': 'Mini Hatch',
  'Mini|Countryman': 'Mini Countryman',
  'Mini|Clubman': 'Mini Clubman',
  'Mini|Paceman': 'Mini Paceman',
  'Peugeot|Landtrek': 'Peugeot Landtrek',
  'Renault|Symbol': 'Renault Symbol',
  'Renault|Dokker': 'Dacia Dokker',
  'Citroen|C3': 'Citroën C3',
  'Citroen|C4': 'Citroën C4',
  'Citroen|C5': 'Citroën C5',
  'Citroen|C5 Aircross': 'Citroën C5 Aircross',
  'Citroen|Berlingo': 'Citroën Berlingo',
  'Citroen|Jumpy': 'Citroën Jumpy',
  'Infiniti|QX56': 'Infiniti QX80',
  'Infiniti|FX35': 'Infiniti FX',
  'Infiniti|Q60': 'File:2017 Infiniti Q60 (V37) front 4.24.18.jpg',
  'Suzuki|Dzire': 'Suzuki Dzire',
  'Suzuki|APV': 'Suzuki APV',
  'Subaru|XV': 'Subaru Crosstrek',
  'Subaru|WRX': 'Subaru WRX',
  'Isuzu|NPR': 'Isuzu Elf',
  'Isuzu|NQR': 'Isuzu Elf',
  'Isuzu|ELF': 'Isuzu Elf',
  'MG|MG4': 'MG4 EV',
  'MG|MG5': 'MG5',
  'MG|MG6': 'MG6',
  'MG|MG7': 'MG7',
  'MG|ZS': 'MG ZS',
  'MG|ZS EV': 'MG ZS EV',
  'MG|HS': 'MG HS',
  'MG|RX5': 'MG RX5',
  'MG|RX8': 'MG RX8',
  'MG|GT': 'MG GT',
  'MG|One': 'MG One',
  'MG|Whale': 'File:Roewe Whale 001.jpg',
  'Geely|Tugella': 'Geely Xingyue',
  'Geely|Monjaro': 'Geely Xingyue L',
  'Geely|Okavango': 'Geely Haoyue',
  'Geely|Azkarra': 'Geely Boyue',
  'Geely|Starray': 'Geely Xingyue L',
  'Geely|Geometry C': 'Geometry C',
  'Chery|Tiggo 4 Pro': 'Chery Tiggo 4',
  'Chery|Tiggo 7 Pro': 'Chery Tiggo 7',
  'Chery|Tiggo 8 Pro': 'Chery Tiggo 8',
  'Omoda|C5': 'Omoda 5',
  'Omoda|E5': 'Omoda E5',
  'Jaecoo|J7': 'Jaecoo J7',
  'Jaecoo|J8': 'Jaecoo J8',
  'Haval|H6 GT': 'Haval H6',
  'GWM|Wingle': 'Great Wall Wingle',
  'GWM|Poer': 'File:2021 Great Wall Poer.jpg',
  'GWM|Cannon': 'Great Wall Poer',
  'Tank|300': 'Tank 300',
  'Tank|500': 'Tank 500',
  'Changan|CS35 Plus': 'Changan CS35',
  'Changan|Hunter': 'Changan Hunter',
  'JAC|J7': 'JAC Jiayue A5',
  'JAC|JS3': 'File:JAC JS3 1.6 Advance 2023 (53570296866).jpg',
  'JAC|JS6': 'File:JAC JS6 PHEV Auto Zuerich 2025 DSC 3013.jpg',
  'Jetour|X70 Plus': 'Jetour X70',
  'Exeed|LX': 'Exeed LX',
  'Exeed|TXL': 'Exeed TX',
  'Exeed|VX': 'Exeed VX',
  'Exeed|RX': 'Exeed RX',
  'Hongqi|E-HS9': 'Hongqi E-HS9',
  'GAC|GS3': 'File:Trumpchi GS3 II IMG01.jpg',
  'GAC|GS4': 'GAC Trumpchi GS4',
  'GAC|GS8': 'File:Trumpchi GS8 II 2021081101.jpg',
  'GAC|GA4': 'File:GAC Trumpchi GA4 01 China 2018-03-20.jpg',
  'GAC|GA6': 'File:Trumpchi GA6 II IMG01.jpg',
  'GAC|GA8': 'File:Trumpchi GA8 IMG2023090801.jpg',
  'GAC|Emkoo': 'GAC Trumpchi Emkoo',
  'GAC|Empow': 'File:2021 GAC Trumpchi Empow (front).jpg',
  'GAC|M8': 'GAC Trumpchi M8',
  'BAIC|X55': 'File:BAIC X55 (3rd generation) DSC 8882.jpg',
  'BAIC|X7': 'BAIC X7',
  'BAIC|BJ40': 'BAIC BJ40',
  'BAIC|BJ60': 'File:2023 BAIC (Beijing) BJ60, front 8.17.23.jpg',
  'Bestune|T77': 'Bestune T77',
  'Bestune|T99': 'Bestune T99',
  'Bestune|B70': 'Bestune B70',
  'BYD|Song Plus': 'BYD Song Plus',
  'BYD|Qin Plus': 'BYD Qin Plus',
  'BYD|Shark': 'BYD Shark',
  'Zeekr|001': 'Zeekr 001',
  'Zeekr|007': 'Zeekr 007',
  'Zeekr|X': 'Zeekr X',
  'Lynk & Co|01': 'Lynk & Co 01',
  'Lynk & Co|03': 'Lynk & Co 03',
  'Lynk & Co|05': 'Lynk & Co 05',
  'Lynk & Co|09': 'Lynk & Co 09',
  'Tesla|Model 3': 'Tesla Model 3',
  'Polestar|2': 'Polestar 2',
  'Polestar|3': 'Polestar 3',
  'Polestar|4': 'Polestar 4',
  'Ferrari|812': 'Ferrari 812 Superfast',
  'Ferrari|488': 'Ferrari 488',
  'Ferrari|SF90': 'Ferrari SF90 Stradale',
  'McLaren|GT': 'McLaren GT',
  'Fiat|500': 'Fiat 500 (2007)',
  'Fuso|Canter': 'Mitsubishi Fuso Canter',
  'Fuso|Rosa': 'Mitsubishi Fuso Rosa',
  'Hino|300': 'Hino Dutro',
  'Hino|500': 'Hino Ranger',
  'Skoda|Rapid': 'File:Skoda Rapid facelift 005.jpg',
  'Ashok Leyland|Falcon': 'File:Air Arabia Ashok Leyland Falcon Sharjah 2025 (01).jpg',
  'Ashok Leyland|Oyster': 'Ashok Leyland Oyster',
  'Ashok Leyland|Partner': 'File:NISSAN ATLAS CABSTAR (F24) China.jpg',
  'Ashok Leyland|Dost': 'File:Ashok Leyland Dost (1).JPG',
  'Aston Martin|DBS': 'Aston Martin DBS Superleggera',
  'Aston Martin|Vantage': 'Aston Martin Vantage (2018)',
  'BAIC|X35': 'File:2018 BAIC Senova X35, front 8.11.18.jpg',
  'Chevrolet|Lumina': 'Holden Commodore (VE)',
  'Dodge|Charger': 'Dodge Charger (LX/LD)',
  'Dodge|Neon': 'Fiat Tipo (2015)',
  'Honda|Jazz': 'Honda Fit',
  'Honda|Odyssey': 'Honda Odyssey (North America)',
  'MG|MG3': 'File:MG 3 (3rd generation) Automesse Ludwigsburg 2024 IMG 1571 (cropped).jpg',
  'Rolls-Royce|Wraith': 'Rolls-Royce Wraith (2013)',
  'Suzuki|Baleno': 'Suzuki Baleno (2015)',
  'Toyota|Urban Cruiser': 'Toyota Urban Cruiser Hyryder',
  'Volkswagen|Beetle': 'Volkswagen Beetle (A5)',
  'Alfa Romeo|Giulia': 'File:2018 Alfa Romeo Giulia (952) sedan (2018-11-22) 01.jpg',
  'Toyota|Granvia': 'File:2019 Toyota Granvia Premium (front).jpg',
  'Chevrolet|Blazer': 'File:2019 Chevrolet Blazer RS 3.6L, front 8.18.19.jpg',
  'Chevrolet|Trailblazer': 'File:Chevrolet TrailBlazer 001.jpg',
  'Chevrolet|Impala': 'File:2018 Chevrolet Impala Premier front 4.7.19.jpg',
};

/** A lead photo that is not the car (a logo, an interior, a drawing): left out, the search goes on. («Black Badge» is a trim.) */
const NOT_THIS = /logo|emblem|interior|dashboard|cockpit|engine|\.svg$|\.gif$|\.tif|(^|[_ (-])map([_ .)-]|$)|diagram|sketch|crest|seal_of/i;
const FREE = /^(cc0|public domain|pd|cc[ -]by(-sa)?[ -]?[\d.]*|cc by(-sa)? [\d.]+|attribution)/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Wikimedia's rate limits (2025+) are strict for clients without an account: one request at a time, a pause between
 * them, and after a 429 the wait it asks for (else a minute and longer). Answers of the API are kept in <work>/api —
 * a second run asks only what it has not asked yet.
 */
const GAP = Number(process.env.CARS_GAP || 2500);
let last = 0;
async function politely(url) {
  for (let i = 0; i < 8; i++) {
    const wait = last + GAP - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(url, { headers: { 'User-Agent': UA } }).catch((e) => e);
    if (res instanceof Error) {
      process.stdout.write(`[${res.cause?.code ?? res.message}]`);
      await sleep(15000 * (i + 1));
      continue;
    }
    if (res.ok) return res;
    if (res.status !== 429 && res.status < 500) throw new Error(`${res.status}: ${url}`);
    const after = Number(res.headers.get('retry-after')) || 60 * (i + 1);
    process.stdout.write(`[${res.status}, ${after} s]`);
    await sleep(after * 1000);
  }
  throw new Error('gave up: ' + url);
}

async function api(host, params) {
  const url = `https://${host}/w/api.php?` + new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  const kept = path.join(work, 'api', require('crypto').createHash('sha1').update(url).digest('hex') + '.json');
  if (fs.existsSync(kept)) return JSON.parse(fs.readFileSync(kept, 'utf8'));
  const json = await (await politely(url)).json();
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.writeFileSync(kept, JSON.stringify(json));
  return json;
}

const keyOf = (make, model) => `${make}|${model}`;
const slug = (s) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Pages (after redirects) with their free lead photo: title asked → { title, image }. */
async function leadPhotos(titles) {
  const out = new Map();
  for (let i = 0; i < titles.length; i += 40) {
    const part = titles.slice(i, i + 40);
    const j = await api('en.wikipedia.org', { action: 'query', titles: part.join('|'), redirects: '1', prop: 'pageimages', piprop: 'name', pilicense: 'free' });
    const back = new Map();
    for (const n of j.query.normalized ?? []) back.set(n.to, [...(back.get(n.to) ?? []), n.from]);
    for (const r of j.query.redirects ?? []) back.set(r.to, [...(back.get(r.to) ?? []), ...(back.get(r.from) ?? [r.from])]);
    for (const p of j.query.pages ?? []) {
      const asked = new Set([p.title, ...(back.get(p.title) ?? [])]);
      for (const a of [...asked]) for (const b of back.get(a) ?? []) asked.add(b);
      for (const a of asked) if (part.includes(a)) out.set(a, { title: p.title, image: p.missing ? undefined : p.pageimage });
    }
  }
  return out;
}

/** The first search result about this make with a free lead photo. */
async function searched(make, model) {
  const j = await api('en.wikipedia.org', {
    action: 'query',
    generator: 'search',
    gsrsearch: `${make} ${model} car`,
    gsrlimit: '6',
    gsrnamespace: '0',
    prop: 'pageimages',
    piprop: 'name',
    pilicense: 'free',
  });
  const pages = (j.query?.pages ?? []).sort((a, b) => a.index - b.index);
  const first = make.split(/[\s-]/)[0].toLowerCase();
  const m = model.toLowerCase();
  for (const p of pages) {
    const t = p.title.toLowerCase();
    if (!t.includes(first) || !t.includes(m.split(' ')[0]) || !p.pageimage || NOT_THIS.test(p.pageimage)) continue;
    return { title: p.title, image: p.pageimage };
  }
  return undefined;
}

async function pick() {
  const cat = catalogue();
  const want = [];
  for (const [make, models] of Object.entries(cat)) for (const model of models) want.push({ make, model, title: ARTICLE[keyOf(make, model)] ?? `${make} ${model}` });
  const found = await leadPhotos([...new Set(want.map((w) => w.title).filter((t) => !t.startsWith('File:')))]);
  const out = [];
  for (const w of want) {
    // «File:…» — the model's photo named directly (a Commons file), where no article has the right one.
    let hit = w.title.startsWith('File:') ? { title: w.title, image: w.title.slice(5) } : found.get(w.title);
    let via = w.title.startsWith('File:') ? 'file' : 'article';
    if (via !== 'file' && (!hit?.image || NOT_THIS.test(hit.image))) {
      const s = await searched(w.make, w.model);
      if (s) [hit, via] = [s, 'search'];
      else hit = undefined;
    }
    out.push({ make: w.make, model: w.model, asked: w.title, page: hit?.title, image: hit?.image, via });
    process.stdout.write(hit ? '.' : 'x');
  }
  console.log();
  // Licence, author and a 960 px picture of each photo — from Commons (a photo kept only on Wikipedia is not free).
  const images = [...new Set(out.map((o) => o.image).filter(Boolean))];
  const info = new Map();
  for (let i = 0; i < images.length; i += 40) {
    const part = images.slice(i, i + 40).map((n) => 'File:' + n);
    const j = await api('commons.wikimedia.org', { action: 'query', titles: part.join('|'), prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: '960' });
    const back = new Map((j.query.normalized ?? []).map((n) => [n.to, n.from]));
    for (const p of j.query.pages ?? []) {
      const ii = p.imageinfo?.[0];
      if (!ii) continue;
      const md = ii.extmetadata ?? {};
      const text = (v) => (v?.value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      const name = (back.get(p.title) ?? p.title).replace(/^File:/, '');
      info.set(name, {
        thumb: ii.thumburl,
        commons: ii.descriptionurl,
        width: ii.width,
        height: ii.height,
        mime: ii.mime,
        licence: text(md.LicenseShortName),
        licenceUrl: text(md.LicenseUrl),
        author: text(md.Artist) || text(md.Credit) || 'unknown',
        nonFree: text(md.NonFree),
      });
    }
  }
  for (const o of out) {
    const i = o.image && info.get(o.image.replace(/_/g, ' '));
    const ii = i ?? (o.image && info.get(o.image));
    if (!ii) {
      o.skip = o.image ? 'not on commons' : 'no photo';
      continue;
    }
    Object.assign(o, ii);
    if (ii.nonFree || !FREE.test(ii.licence)) o.skip = 'licence: ' + ii.licence;
    // A PNG is a photo too: the car cut out on a clean ground (laid on a light one when built).
    else if (ii.mime !== 'image/jpeg' && ii.mime !== 'image/png') o.skip = 'not a photo: ' + ii.mime;
  }
  fs.writeFileSync(path.join(work, 'pick.json'), JSON.stringify(out, null, 1));
  const ok = out.filter((o) => !o.skip);
  console.log(`${ok.length} of ${out.length} models, ${new Set(ok.map((o) => o.image)).size} photos; skipped:`);
  for (const o of out.filter((o) => o.skip)) console.log(`  ${o.make} ${o.model} — ${o.skip}${o.page ? ` (${o.page})` : ''}`);
}

async function fetchAll() {
  const list = JSON.parse(fs.readFileSync(path.join(work, 'pick.json'), 'utf8')).filter((o) => !o.skip);
  const done = new Set();
  let n = 0;
  for (const o of list) {
    if (done.has(o.image)) continue;
    done.add(o.image);
    const file = path.join(work, 'raw', slug(o.image) + (o.mime === 'image/png' ? '.png' : '.jpg'));
    if (fs.existsSync(file)) continue;
    const res = await politely(o.thumb);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    n++;
    process.stdout.write('.');
  }
  console.log(`\nfetched ${n}, ${done.size} photos in all`);
}

async function build() {
  const { chromium } = require('playwright');
  const list = JSON.parse(fs.readFileSync(path.join(work, 'pick.json'), 'utf8')).filter((o) => !o.skip);
  const out = path.join(root, 'public', 'cars');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  let browser;
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try {
      browser = await chromium.launch(channel ? { channel } : {});
      break;
    } catch {}
  }
  const page = await browser.newPage();
  await page.setContent('<html><body></body></html>');
  // One file per photo, named after the first model that shows it; the others point to it.
  const fileOf = new Map();
  const credits = [];
  for (const o of list) {
    if (fileOf.has(o.image)) continue;
    const raw = path.join(work, 'raw', slug(o.image) + (o.mime === 'image/png' ? '.png' : '.jpg'));
    if (!fs.existsSync(raw)) continue;
    const name = slug(`${o.make} ${o.model}`);
    const b64 = fs.readFileSync(raw).toString('base64');
    // 720 px wide, no taller than 16 : 10 (the widest place shows 5 : 2 — the middle is kept), quality 0.72: ~55 KB a photo.
    const jpeg = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const w = 720;
      const sh = Math.min(img.naturalHeight, Math.round(img.naturalWidth / 1.6));
      const sy = Math.round((img.naturalHeight - sh) / 2);
      const h = Math.round((w * sh) / img.naturalWidth);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      // A cut-out (PNG) on the light grey of a studio, not on black.
      ctx.fillStyle = '#eceef1';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, sy, img.naturalWidth, sh, 0, 0, w, h);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.72));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, `data:${o.mime};base64,` + b64);
    fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(jpeg, 'base64'));
    fileOf.set(o.image, name);
    credits.push({ name, o });
  }
  await browser.close();

  const index = {};
  for (const o of list) if (fileOf.has(o.image)) index[keyOf(o.make, o.model)] = fileOf.get(o.image);
  const models = list.filter((o) => fileOf.has(o.image));
  const shows = new Map();
  for (const o of models) shows.set(fileOf.get(o.image), [...(shows.get(fileOf.get(o.image)) ?? []), `${o.make} ${o.model}`]);

  const esc = (s) => s.replace(/\|/g, '\\|');
  const md = [
    '# Car models — reference photos',
    '',
    'One photo per make and model of the car catalogue (`src/domain/carCatalog.ts`), made by `scripts/car-photos.cjs`.',
    'A job whose car has no photo of its own shows its model\'s photo from here (`src/domain/stockCars.ts`).',
    '',
    'Each photo is the lead picture of the model\'s Wikipedia article (where it has none that fits, a photo of the model',
    'chosen on Wikimedia Commons), only under a free licence. Changes: cropped to 16 : 10 at most, resized to 720 px,',
    'a cut-out laid on light grey, saved as JPEG. Each keeps its own licence. Authors, licences and sources:',
    '',
    '| File | Shown for | Author | Licence | Source |',
    '| --- | --- | --- | --- | --- |',
    ...credits.map(({ name, o }) =>
      `| ${name}.jpg | ${esc(shows.get(name).join(', '))} | ${esc(o.author)} | ${o.licenceUrl ? `[${esc(o.licence)}](${o.licenceUrl})` : esc(o.licence)} | [Commons](${o.commons}) |`,
    ),
    '',
  ].join('\n');
  fs.writeFileSync(path.join(out, 'README.md'), md);

  const ts = [
    '// Made by scripts/car-photos.cjs — do not edit by hand. "Make|Model" of the catalogue → its photo in public/cars.',
    'export const STOCK_CAR_FILES: Record<string, string> = {',
    ...Object.entries(index).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`),
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(root, 'src', 'domain', 'stockCarIndex.ts'), ts);
  const bytes = fs.readdirSync(out).reduce((s, f) => s + fs.statSync(path.join(out, f)).size, 0);
  console.log(`${credits.length} photos for ${models.length} models, ${(bytes / 1024 / 1024).toFixed(1)} MB`);
}

const step = process.argv[2];
({ pick, fetch: fetchAll, build })[step]?.().catch((e) => {
  console.error(e);
  process.exit(1);
}) ?? console.log('node scripts/car-photos.cjs pick | fetch | build');
