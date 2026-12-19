/*
 * The plate read off the garage's own check-in photos (v1.99, the owner: «точность только 4 из 10… мне нужно 10 из 10… Работай
 * напрямую с сервером… более сотни фотографий автомобилей»): every car photo kept on this computer's server (the car's cover — what
 * «Фото номера» takes), read as «Новый заказ» reads it — the phone's reader alone (`readPhonePlate`, as sure as it says: what the
 * form shows first) and, as if «Проверить ИИ» were tapped on every photo, the garage's AI beside it (`checkPlateByAi`: the server's own
 * `plate` question, one model, this computer's key; `pickPlateRead`) — against the plate in the car's card. What the AI spent — its
 * tokens and dollars, at the server's prices (`priceOf`), the answers kept from earlier runs counted as they were paid.
 *
 * Read-only: the base is opened read-only, the photos are read into the page in memory; nothing is written to the garage's data. The
 * screen gets numbers only (no plate, no name); each photo's readings — Служебное/plate-eval-details.json on this computer (never into
 * the repository). The AI's answers are kept where `npm run ai:eval` keeps its own (Служебное/ai-eval-cache): a check run again asks
 * only the photos not asked yet (`--fresh` — all of them).
 *
 * On the garage's computer, with the app's dev server running (`npm run dev -- --port 5173` in app/):
 *   node e2e/platelive.cjs [папка данных, по умолчанию C:\MyGarage] [--no-ai] [--limit N] [--fresh] [--base http://localhost:5173/]
 *
 * The card's plate is the answer — and a card can be wrong itself (19/12: of 113 photos, five cards had another code or emirate than
 * the plate on the photo, one car no plate on the photo at all): «уверенно, но неверно» is to be looked at in the details first —
 * with the photo (its id is there).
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
const FRESH = flag('--fresh');
const named = argv.filter((a, i) => !a.startsWith('--') && !['--base', '--limit'].includes(argv[i - 1]));
const DATA = named[0] || process.env.DATA_DIR || (process.platform === 'win32' ? 'C:\\MyGarage' : '/data');
const SERVICE = path.join(DATA, 'Служебное');

/** The garage's car photos and their cards' plates — out of its base, read-only. */
function photosOf() {
  const { DatabaseSync } = require('node:sqlite');
  const file = path.join(SERVICE, 'garage.db');
  if (!fs.existsSync(file)) throw new Error(`нет базы: ${file}`);
  const db = new DatabaseSync(file, { readOnly: true });
  const all = (t) => db.prepare('select data from records where tbl = ? and deleted = 0').all(t).map((r) => JSON.parse(r.data));
  const files = new Map(db.prepare('select id, variant, path, type from files').all().map((r) => [`${r.id}/${r.variant}`, r]));
  const vehicles = new Map(all('vehicles').map((v) => [v.id, v]));
  const media = all('media');
  db.close();
  const out = [];
  for (const m of media) {
    if (m.kind !== 'photo' || m.ownerType !== 'vehicle' || m.slot !== 'cover') continue;
    const v = vehicles.get(m.ownerId);
    const number = String(v?.plate?.number ?? '').replace(/\D/g, '');
    if (!v || !number) continue;
    // The photo as taken (the phone keeps only its smaller copies once the server has it — the app reads the original)
    const f = files.get(`${m.id}/blob`) ?? files.get(`${m.id}/card`);
    if (!f) continue;
    const p = path.join(DATA, f.path);
    if (!fs.existsSync(p)) continue;
    out.push({ id: m.id, car: v.id, at: m.createdAt ?? '', file: p, type: f.type || 'image/jpeg', want: { emirate: v.plate.emirate ?? '', code: String(v.plate.code ?? '').toUpperCase(), number }, small: !files.has(`${m.id}/blob`) });
  }
  return out.sort((a, b) => a.car.localeCompare(b.car) || a.at.localeCompare(b.at));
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
  const { createAi, priceOf } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'server', 'src', 'ai.mjs')).href);
  // Its own folder (the garage's counts kept apart), the same models
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-plate-eval-'));
  fs.mkdirSync(path.join(tmp, 'Служебное'), { recursive: true });
  if (Array.isArray(saved.models)) fs.writeFileSync(path.join(tmp, 'Служебное', 'ai.json'), JSON.stringify({ models: saved.models }));
  const cacheDir = path.join(SERVICE, 'ai-eval-cache');
  const counts = { asked: 0, kept: 0, in: 0, out: 0, usd: 0 };
  // What an answer cost (kept answers keep their tokens, so a run again says the same price)
  const paid = (url, j) => {
    const u = j?.usageMetadata;
    if (!u) return;
    counts.in += u.promptTokenCount ?? 0;
    counts.out += (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
    counts.usd += priceOf(/models\/([^:]+):/.exec(url)?.[1] ?? '', u);
  };
  const fetchImpl = async (url, init) => {
    const file = path.join(cacheDir, `${crypto.createHash('sha256').update(`${url}\n${init?.body ?? ''}`).digest('hex')}.json`);
    if (!FRESH) {
      try {
        const body = fs.readFileSync(file, 'utf8');
        counts.kept++;
        paid(url, JSON.parse(body));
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
      paid(url, j);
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

/** A reading against the card: green and right · green and WRONG · orange, right · orange, another · nothing. */
function verdict(got, want) {
  if (!got?.number) return 'none';
  const same = got.number === want.number && (got.code ?? '') === want.code;
  if (got.sure && got.codeSure) return same ? 'right' : 'wrong';
  return same ? 'shown' : 'other';
}
const WORDS = { right: 'зелёный, верно', wrong: 'ЗЕЛЁНЫЙ, НЕВЕРНО', shown: 'оранжевый, верно', other: 'оранжевый, иначе', none: 'ничего' };

(async () => {
  let photos = photosOf();
  console.log(`Фото машин: ${photos.length}, машин: ${new Set(photos.map((p) => p.car)).size}${photos.some((p) => p.small) ? `; без оригинала (карточка 1080): ${photos.filter((p) => p.small).length}` : ''}`);
  if (Number.isFinite(LIMIT)) photos = photos.slice(0, LIMIT);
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
  if (g) await page.exposeFunction('__plate', (body) => g.ai.plate(body).catch((e) => ({ error: e.message })));
  await page.goto(BASE + '#/', { timeout: 240000, waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await page.evaluate(async (ai) => {
    const m = await import(window.__url('services/ai.ts'));
    m.setAiTransport(ai ? async (p, body) => (p === 'plate' ? window.__plate(body) : Promise.reject(new Error('not here'))) : undefined);
  }, !!g);

  const rows = [];
  const t0 = Date.now();
  for (const [i, p] of photos.entries()) {
    const data = fs.readFileSync(p.file).toString('base64');
    const r = await page.evaluate(
      async ({ data, type, ai }) => {
        const blob = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type });
        const pa = await import(window.__url('services/plateAi.ts'));
        const slim = (x) => (x ? { emirate: x.emirate ?? '', code: x.code ?? '', number: x.number ?? '', sure: !!x.sure, codeSure: !!x.codeSure, by: x.by } : undefined);
        const t = performance.now();
        const phone = await pa.readPhonePlate(blob).catch(() => undefined);
        const tPhone = performance.now() - t;
        const t2 = performance.now();
        const checked = ai ? await pa.checkPlateByAi(blob, phone) : undefined;
        return { phone: slim(phone), both: checked ? slim(checked.found) : undefined, failed: ai && !checked, ms: Math.round(performance.now() - t2), msPhone: Math.round(tPhone) };
      },
      { data, type: p.type, ai: !!g },
    );
    rows.push({ ...p, ...r });
    process.stdout.write(`\r${i + 1}/${photos.length}`);
  }
  await browser.close();
  g?.done();
  console.log(`\r${photos.length} фото за ${Math.round((Date.now() - t0) / 1000)} с${g ? ` · ИИ спрошен ${g.counts.asked}, из прошлых проверок ${g.counts.kept}` : ''}\n`);

  const readers = [{ key: 'phone', label: 'телефон' }, ...(g ? [{ key: 'both', label: 'ИИ кнопкой' }] : [])];
  console.log(''.padEnd(20), ...readers.map((r) => r.label.padStart(10)));
  for (const k of Object.keys(WORDS)) console.log(WORDS[k].padEnd(20), ...readers.map((r) => String(rows.filter((x) => verdict(x[r.key], x.want) === k).length).padStart(10)));
  const ms = (k) => {
    const list = rows.map((x) => x[k]).sort((a, b) => a - b);
    return `${list[list.length >> 1] ?? 0} / ${list[Math.floor(list.length * 0.9)] ?? 0} мс`;
  };
  console.log(`\nВремя (середина / 9 из 10): телефон ${ms('msPhone')}${g ? `, ИИ по кнопке ${ms('ms')}` : ''}`);
  if (g) {
    const failed = rows.filter((x) => x.failed).length;
    console.log(`ИИ: токенов на входе ${g.counts.in}, на выходе ${g.counts.out}; ~${g.counts.usd.toFixed(3)} $ — ~${(g.counts.usd / Math.max(1, rows.length - failed)).toFixed(4)} $ за фото${failed ? `; не ответил: ${failed}` : ''}`);
  }
  const emirates = g ? rows.filter((x) => x.both?.number && x.both.emirate && x.both.emirate !== x.want.emirate).length : 0;
  if (g) console.log(`Эмират с ИИ не как в карточке: ${emirates}`);

  // Each photo's readings — this computer only
  const details = rows.map((r) => ({
    photo: r.id,
    car: r.car,
    want: r.want,
    small: r.small || undefined,
    ms: r.ms,
    phone: r.phone,
    both: r.both,
    verdict: Object.fromEntries(readers.map((x) => [x.key, verdict(r[x.key], r.want)])),
  }));
  fs.writeFileSync(path.join(SERVICE, 'plate-eval-details.json'), JSON.stringify({ at: new Date().toISOString(), photos: details }, null, 1));
  console.log(`Подробно — ${path.join(SERVICE, 'plate-eval-details.json')} (только на этом компьютере).`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
