/*
 * The VIN read off the garage's own photos (v1.55.1, the owner: «Возьми реальные фото из сервера» — after «каждый третий VIN-код
 * считается неправильным… пару цифр, пару букв»): every photo of a VIN plate or label and of a Mulkiya side kept on this computer's
 * server, read as the app reads it — the phone's reader (`readPhoto`), the garage's AI (`aiVinOfPhoto`, the server's own question
 * with this computer's key), and the two together (`pickVin`) — against the VIN in the car's card. Each car too, as its card's
 * «VIN» reads it (`readCarVin`: the plate, the Mulkiya's back, its front only when the back said nothing).
 *
 * Read-only: the base is opened read-only, the photos are read into the page in memory; nothing is written to the garage's data. The
 * screen gets numbers only (and the characters the phone mistook for others — no VIN, no plate, no name); each photo's readings —
 * Служебное/vin-eval-details.json on this computer (never into the repository). The AI's answers are kept where `npm run ai:eval`
 * keeps its own (Служебное/ai-eval-cache): a check run again asks only the photos not asked yet (`--fresh` — all of them).
 *
 * On the garage's computer, with the app's dev server running (`npm run dev -- --port 5173` in app/):
 *   node e2e/vinlive.cjs [папка данных, по умолчанию C:\MyGarage] [--no-ai] [--no-learned] [--limit N] [--fresh] [--base http://localhost:5173/]
 *
 * The phone's reader reads with the shapes of characters the garage's plates taught it (`learnVin` → the synced `books` record
 * «vinGlyphs», as every phone of the garage has it); `--no-learned` — with the typefaces' alone, to see what the learning gives.
 *
 * The card's VIN is the answer — a person's or one the readers proved; a card can be wrong itself (29/11: one Mercedes, two
 * characters): «уверенно, но неверно» is to be looked at in the details first.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(k);
const value = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : undefined;
};
const BASE = value('--base') || process.env.BASE_URL || 'http://localhost:5173/';
const LIMIT = Number(value('--limit')) || Infinity;
const NO_AI = flag('--no-ai');
const NO_LEARNED = flag('--no-learned');
const FRESH = flag('--fresh');
const named = argv.filter((a, i) => !a.startsWith('--') && !['--base', '--limit'].includes(argv[i - 1]));
const DATA = named[0] || process.env.DATA_DIR || (process.platform === 'win32' ? 'C:\\MyGarage' : '/data');
const SERVICE = path.join(DATA, 'Служебное');
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const SLOTS = { vin: 'plate', mulkiya_back: 'card', mulkiya: 'card' };

/** The garage's photos of VINs and their cars' VINs — out of its base, read-only. */
function photosOf() {
  const { DatabaseSync } = require('node:sqlite');
  const file = path.join(SERVICE, 'garage.db');
  if (!fs.existsSync(file)) throw new Error(`нет базы: ${file}`);
  const db = new DatabaseSync(file, { readOnly: true });
  const all = (t) => db.prepare('select data from records where tbl = ? and deleted = 0').all(t).map((r) => JSON.parse(r.data));
  const files = new Map(db.prepare('select id, variant, path, type from files').all().map((r) => [`${r.id}/${r.variant}`, r]));
  const vehicles = new Map(all('vehicles').map((v) => [v.id, v]));
  const orders = new Map(all('orders').map((o) => [o.id, o]));
  const acts = new Map(all('inspections').map((i) => [i.id, i]));
  const media = all('media');
  const learned = all('books').find((b) => b.id === 'vinGlyphs');
  db.close();
  const carOf = (m) => {
    if (vehicles.has(m.ownerId)) return vehicles.get(m.ownerId);
    // A Mulkiya photographed in a check-in act (before v0.21): the act's job's car
    const act = acts.get(m.ownerId);
    const order = act && orders.get(act.orderId);
    return order ? vehicles.get(order.vehicleId) : undefined;
  };
  const out = [];
  for (const m of media) {
    if (m.kind !== 'photo' || !SLOTS[m.slot]) continue;
    const v = carOf(m);
    const vin = String(v?.vin ?? '').toUpperCase();
    if (!v || !VIN_RE.test(vin)) continue;
    // The photo as taken (the phone keeps only its smaller copies once the server has it — the app reads the original)
    const f = files.get(`${m.id}/blob`) ?? files.get(`${m.id}/card`);
    if (!f) continue;
    const p = path.join(DATA, f.path);
    if (!fs.existsSync(p)) continue;
    out.push({ id: m.id, car: v.id, slot: m.slot, kind: SLOTS[m.slot], at: m.createdAt ?? '', file: p, type: f.type || 'image/jpeg', vin, make: v.make ?? '', model: v.model ?? '', small: !files.has(`${m.id}/blob`) });
  }
  return { photos: out.sort((a, b) => a.car.localeCompare(b.car) || a.at.localeCompare(b.at)), learned };
}

/** The garage's AI as its server asks it (the same question, this computer's key) — the answers kept like `npm run ai:eval`'s. */
async function garageAi() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(path.join(SERVICE, 'ai.json'), 'utf8'));
  } catch {
    // the key from the environment, then
  }
  const key = String(process.env.GEMINI_API_KEY || saved.key || '').trim();
  if (!key) throw new Error('нет ключа Gemini: страница сервера → «ИИ (Gemini)» или GEMINI_API_KEY (или --no-ai)');
  const { createAi } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'server', 'src', 'ai.mjs')).href);
  // Its own folder (the garage's counts kept apart), the same models
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-vin-eval-'));
  fs.mkdirSync(path.join(tmp, 'Служебное'), { recursive: true });
  if (Array.isArray(saved.models)) fs.writeFileSync(path.join(tmp, 'Служебное', 'ai.json'), JSON.stringify({ models: saved.models }));
  const cacheDir = path.join(SERVICE, 'ai-eval-cache');
  const counts = { asked: 0, kept: 0 };
  const fetchImpl = async (url, init) => {
    const file = path.join(cacheDir, `${crypto.createHash('sha256').update(`${url}\n${init?.body ?? ''}`).digest('hex')}.json`);
    if (!FRESH) {
      try {
        const body = fs.readFileSync(file, 'utf8');
        counts.kept++;
        return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
      } catch {
        // not asked yet
      }
    }
    counts.asked++;
    const res = await fetch(url, init);
    if (!res.ok) return res;
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      delete j.usageMetadata;
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(j));
    } catch {
      // not JSON — not kept
    }
    return new Response(text, { status: res.status, headers: { 'Content-Type': 'application/json' } });
  };
  const ai = createAi({ dataDir: tmp, env: { GEMINI_API_KEY: key }, fetchImpl });
  return { ai, counts, done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // next
    }
  }
  throw new Error('нет браузера');
}

/** What a reader made of a photo (or a car) against the card: proven and right · proven and WRONG · shown first · somewhere · nothing. */
function verdict(pick, want) {
  if (!pick?.vin) return 'none';
  if (pick.sure) return pick.vin === want ? 'right' : 'wrong';
  return pick.vin === want ? 'shown' : 'other';
}
const WORDS = { right: 'уверенно верно', wrong: 'УВЕРЕННО НЕВЕРНО', shown: 'верно, на проверку', other: 'неверно, на проверку', none: 'ничего' };

(async () => {
  const base = photosOf();
  let photos = base.photos;
  const cars = new Set(photos.map((p) => p.car));
  console.log(`Фото: ${photos.length} (табличек VIN ${photos.filter((p) => p.slot === 'vin').length}, Mulkiya ${photos.filter((p) => p.slot !== 'vin').length}), машин: ${cars.size}${photos.some((p) => p.small) ? `; без оригинала (карточка 1080): ${photos.filter((p) => p.small).length}` : ''}`);
  if (Number.isFinite(LIMIT)) {
    const keep = new Set([...cars].slice(0, LIMIT));
    photos = photos.filter((p) => keep.has(p.car));
  }
  const g = NO_AI ? undefined : await garageAi();
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  await ctx.addInitScript(() => {
    localStorage.setItem('mygarage.feedback', '0');
    // (the module's URL as the dev server gives it — after an edit it carries «?t=»)
    window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`страница: ${e.message}`));
  if (g) await page.exposeFunction('__vinPhoto', (body) => g.ai.vinPhoto(body).catch((e) => ({ error: e.message })));
  await page.goto(BASE + '#/');
  await page.waitForTimeout(2500);
  const shapes = await page.evaluate(
    async ({ ai, learned }) => {
      const m = await import(window.__url('services/ai.ts'));
      if (ai) m.setAiTransport(async (p, body) => (p === 'vin-photo' ? window.__vinPhoto(body) : undefined));
      // The shapes the garage's plates taught its phones (this page's own base — not the garage's); nothing learned between photos
      // here: `readPhoto` reads, only `readCarVin` and the sheet teach.
      const { db } = await import(window.__url('db/db.ts'));
      if (learned) await db.books.put(learned);
      else await db.books.delete('vinGlyphs');
      return learned ? JSON.parse(learned.data).length : 0;
    },
    { ai: !!g, learned: NO_LEARNED ? undefined : base.learned },
  );
  console.log(`Формы знаков, выученные с табличек мастерской: ${NO_LEARNED ? 'не взяты (--no-learned)' : shapes}`);

  const rows = [];
  const t0 = Date.now();
  for (const [i, p] of photos.entries()) {
    const data = fs.readFileSync(p.file).toString('base64');
    const r = await page.evaluate(
      async ({ data, type, kind, src, make, ai }) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const blob = new Blob([bytes], { type });
        const vr = await import(window.__url('services/vinReader.ts'));
        const va = await import(window.__url('services/vinAi.ts'));
        const t = performance.now();
        const [phone, garage] = await Promise.all([vr.readPhoto(blob, src, kind), ai ? va.aiVinOfPhoto(blob, src, kind) : undefined]);
        return { phone: { reads: phone.reads, years: phone.years }, ai: garage ? { reads: garage.reads, years: garage.years } : undefined, ms: Math.round(performance.now() - t), make };
      },
      { data, type: p.type, kind: p.kind, src: p.id, make: p.make, ai: !!g },
    );
    rows.push({ ...p, ...r });
    process.stdout.write(`\r${i + 1}/${photos.length}`);
  }
  console.log(`\r${photos.length} фото за ${Math.round((Date.now() - t0) / 1000)} с${g ? ` · ИИ спрошен ${g.counts.asked}, из прошлых проверок ${g.counts.kept}` : ''}\n`);

  // The verdicts: each photo by each reader, each car as its card reads it
  const judged = await page.evaluate(
    async ({ rows, ai }) => {
      const { pickVin } = await import(window.__url('domain/vin.ts'));
      const out = { photos: [], cars: [] };
      const slim = (pk) => (pk ? { vin: pk.vin, sure: pk.sure, why: pk.why, ai: pk.ai, doubt: pk.doubt, year: pk.year, yearSure: pk.yearSure } : undefined);
      for (const r of rows) {
        const car = { make: r.make };
        const phone = pickVin(r.phone.reads, r.phone.years, car);
        const garage = r.ai ? pickVin(r.ai.reads, r.ai.years, car) : undefined;
        const both = pickVin([...r.phone.reads, ...(r.ai?.reads ?? [])], [...r.phone.years, ...(r.ai?.years ?? [])], car);
        out.photos.push({ id: r.id, phone: slim(phone), ai: slim(garage), both: slim(both) });
      }
      // A car as `readCarVin` reads it: the plate, the Mulkiya's back, its front only when the back said nothing; it stops once
      // a VIN proved itself on its own photo with its year.
      const byCar = new Map();
      for (const r of rows) byCar.set(r.car, [...(byCar.get(r.car) ?? []), r]);
      const order = { vin: 0, mulkiya_back: 1, mulkiya: 2 };
      for (const [car, list] of byCar) {
        const latest = new Map();
        for (const r of list) if (!latest.get(r.slot) || latest.get(r.slot).at < r.at) latest.set(r.slot, r);
        const queue = [...latest.values()].sort((a, b) => order[a.slot] - order[b.slot]);
        const make = { make: queue[0].make };
        const read = (withAi) => {
          const reads = [];
          const years = [];
          for (const r of queue) {
            const back = latest.get('mulkiya_back');
            if (r.slot === 'mulkiya' && back && (reads.some((x) => x.source.startsWith(back.id)) || years.length)) break;
            reads.push(...r.phone.reads);
            years.push(...r.phone.years);
            if (withAi && r.ai) {
              reads.push(...r.ai.reads);
              years.push(...r.ai.years);
            }
            const p = pickVin(reads, years, make);
            if (p.sure && p.why !== 'photos' && p.yearSure) break;
          }
          return pickVin(reads, years, make);
        };
        out.cars.push({ car, want: queue[0].vin, phone: slim(read(false)), both: ai ? slim(read(true)) : undefined });
      }
      return out;
    },
    { rows, ai: !!g },
  );
  await browser.close();
  g?.done();

  const table = (title, list, readers) => {
    console.log(title);
    console.log(''.padEnd(22), ...readers.map((r) => r.label.padStart(12)));
    for (const k of Object.keys(WORDS)) console.log(WORDS[k].padEnd(22), ...readers.map((r) => String(list.filter((x) => verdict(x[r.key], x.want) === k).length).padStart(12)));
    console.log();
  };
  const photosJudged = judged.photos.map((j, i) => ({ ...j, want: rows[i].vin, slot: rows[i].slot }));
  const readers = [{ key: 'phone', label: 'телефон' }, ...(g ? [{ key: 'ai', label: 'ИИ' }, { key: 'both', label: 'вместе' }] : [])];
  for (const [title, slots] of [
    ['Таблички и наклейки VIN', ['vin']],
    ['Mulkiya (обе стороны)', ['mulkiya', 'mulkiya_back']],
  ]) {
    const list = photosJudged.filter((x) => slots.includes(x.slot));
    if (list.length) table(`${title} — ${list.length} фото`, list, readers);
  }
  table(`Машины, как их читает «VIN» карточки — ${judged.cars.length}`, judged.cars, [{ key: 'phone', label: 'телефон' }, ...(g ? [{ key: 'both', label: 'вместе' }] : [])]);

  // What the phone mistook for what (no VIN — only the pairs of characters): where its reader errs
  const pairs = new Map();
  let near = 0;
  for (const x of photosJudged) {
    const got = x.phone?.vin;
    if (!got || got === x.want) continue;
    const off = [...got].map((c, i) => [c, x.want[i]]).filter(([a, b]) => a !== b);
    if (off.length > 4) continue;
    near++;
    for (const [a, b] of off) pairs.set(`${b}→${a}`, (pairs.get(`${b}→${a}`) ?? 0) + 1);
  }
  if (pairs.size)
    console.log(
      `Телефон ошибся в 1–4 знаках на ${near} фото; знаки (как надо → как прочитал): ${[...pairs]
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `${k} ×${n}`)
        .join(', ')}\n`,
    );

  // Each photo's readings — this computer only
  const details = rows.map((r, i) => ({
    photo: r.id,
    car: r.car,
    slot: r.slot,
    make: r.make,
    model: r.model,
    want: r.vin,
    small: r.small || undefined,
    ms: r.ms,
    phone: { pick: photosJudged[i].phone, reads: [...new Set(r.phone.reads.map((x) => x.vin))].slice(0, 8), years: r.phone.years },
    ai: r.ai ? { pick: photosJudged[i].ai, reads: r.ai.reads.map((x) => `${x.vin}${x.ai ? ` (${x.ai})` : ''}`), years: r.ai.years } : undefined,
    both: photosJudged[i].both,
    verdict: Object.fromEntries(readers.map((x) => [x.key, verdict(photosJudged[i][x.key], r.vin)])),
  }));
  fs.writeFileSync(path.join(SERVICE, 'vin-eval-details.json'), JSON.stringify({ at: new Date().toISOString(), photos: details, cars: judged.cars }, null, 1));
  console.log(`Подробно — ${path.join(SERVICE, 'vin-eval-details.json')} (только на этом компьютере).`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
