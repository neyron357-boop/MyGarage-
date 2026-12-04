import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/*
 * The garage's own answers to the AI's questions (v1.48, the owner: «работай с сервером с живыми данными реальными для обучения
 * ии»): read from its base on this computer, read-only, and held in memory for one check — never written into the repository.
 * The right answer is what a person kept or put right after the AI:
 *   vin     — a car's VIN and the make and model a person wrote in its card (not what the AI filled and nobody touched);
 *   car     — a car's photo and its make and model (not the photo's own guess that nobody checked);
 *   receipt — a supplier's paper photographed for an expense and the expense as recorded: its total and its day;
 *   name    — a job's line as typed and as it stayed.
 * Judged by what the app takes from the answer (`rules` — app/src/domain, app.mjs): «wrong» — it would land in the data wrong;
 * «not taken» — nothing, or taken as unsure (orange, for the manager to look at). The cards' own words have typos («Civik»,
 * «Hillux») — a model one or two letters off is the same model.
 * What the base does not keep the right answer of (a supplier's words, a chat's status…) — the made-up examples (cases.mjs).
 */

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const words = (s) => String(s ?? '').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ALIAS = { mercedesbenz: 'mercedes', benz: 'mercedes', vw: 'volkswagen', chevy: 'chevrolet', fuso: 'mitsubishi', mitsubishifuso: 'mitsubishi', rangerover: 'landrover' };
const say = (make, model) => [make, model].filter(Boolean).join(' ') || '—';

/** Letters to change from one word to the other. */
function distance(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}

export function liveCases(dataDir, rules) {
  const file = path.join(dataDir, 'Служебное', 'garage.db');
  if (!fs.existsSync(file)) return [];
  const makeKey = (s) => {
    const k = norm(rules?.canonicalMake ? rules.canonicalMake(String(s ?? '').trim()) : s);
    return ALIAS[k] ?? k;
  };
  /** The same model: one starts as the other («Land Cruiser» — «Land Cruiser 200»), or a letter or two off (a card's typo). */
  const sameModel = (a, b) => {
    const x = norm(a).replace(/^(mitsubishi)?fuso/, '');
    const y = norm(b).replace(/^(mitsubishi)?fuso/, '');
    return !!x && !!y && (x.startsWith(y) || y.startsWith(x) || (Math.min(x.length, y.length) >= 4 && distance(x, y) <= 2));
  };
  /** What the app put in the card compared with the person's card: right · wrong · empty (nothing taken). */
  const carVerdict = (got, want) => {
    const make = String(got?.make ?? '').trim();
    const model = String(got?.model ?? '').trim();
    if (!make && !model) return { ok: false, how: 'empty' };
    if (make && makeKey(make) !== makeKey(want.make)) return { ok: false, how: 'wrong', note: 'марка' };
    if (!model) return { ok: false, how: 'empty', note: 'только марка' };
    return sameModel(model, want.model) ? { ok: true, how: 'right' } : { ok: false, how: 'wrong', note: 'модель' };
  };
  const db = new DatabaseSync(file, { readOnly: true });
  const all = (t) => db.prepare('select data from records where tbl = ? and deleted = 0').all(t).map((r) => JSON.parse(r.data));
  const files = new Map(db.prepare('select id, variant, path, type from files').all().map((r) => [`${r.id}/${r.variant}`, r]));
  const vehicles = all('vehicles');
  const media = all('media');
  const items = all('items');
  const spent = all('expenses');
  const orders = new Map(all('orders').map((o) => [o.id, o]));
  db.close();
  const cars = new Map(vehicles.map((v) => [v.id, v]));
  const picture = (id, variant) => {
    const f = files.get(`${id}/${variant}`);
    if (!f) return undefined;
    const p = path.join(dataDir, f.path);
    return fs.existsSync(p) ? { type: f.type || 'image/jpeg', data: fs.readFileSync(p).toString('base64') } : undefined;
  };
  const empty = { make: '', model: '', year: undefined, engine: '', type: undefined };
  const out = [];

  // A VIN and the car a person wrote (v0.88: «верный Veloz, ИИ написала Land Cruiser»)
  const seen = new Set();
  for (const v of vehicles) {
    const vin = String(v.vin ?? '').toUpperCase();
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) || seen.has(vin) || !v.make || !v.model) continue;
    const filled = v.vinAi?.filled ?? [];
    if (filled.includes('model') || filled.includes('make')) continue;
    seen.add(vin);
    const want = { make: v.make, model: v.model };
    // What the app writes into an empty card (domain/ai.ts `vinFill`: sure enough, the VIN's own maker)
    const taken = (r) => (rules ? rules.vinFill(empty, vin, { ...r, vin }) : r);
    out.push({ kind: 'vin', id: `vin-${vin.slice(-6)}`, live: true, want: say(want.make, want.model), run: (ai) => ai.vin(vin), check: (r) => carVerdict(taken(r), want), said: (r) => `${say(r.make, r.model)} (${r.confidence ?? '?'}, ${r.by ?? ''}) → ${say(taken(r).make, taken(r).model)}` });
  }

  // A car's photo and its card — not the photo's own guess nobody checked
  const covers = new Map();
  for (const m of media) if (m.ownerType === 'vehicle' && m.slot === 'cover' && (!covers.get(m.ownerId) || covers.get(m.ownerId).createdAt < m.createdAt)) covers.set(m.ownerId, m);
  for (const [vid, m] of covers) {
    const v = cars.get(vid);
    if (!v?.make || !v.model) continue;
    const guessOnly = v.photoAi && !v.photoAi.checked && makeKey(v.photoAi.make) === makeKey(v.make) && sameModel(v.photoAi.model, v.model) && !(v.vin && v.vinAi);
    if (guessOnly) continue;
    const image = picture(m.id, 'card') ?? picture(m.id, 'thumb');
    if (!image) continue;
    const want = { make: v.make, model: v.model };
    // What the app writes into an empty card (domain/carPhoto.ts `photoCar`, `photoFill`)
    const taken = (r) => {
      if (!rules) return r;
      const p = rules.photoCar(r);
      return p ? rules.photoFill({ make: '', model: '' }, p) : {};
    };
    out.push({ kind: 'car', id: `car-${vid.slice(0, 6)}`, live: true, want: say(want.make, want.model), run: (ai) => ai.car({ image }), check: (r) => carVerdict(taken(r), want), said: (r) => `${say(r.make, r.model)} (${r.confidence ?? '?'}) → ${say(taken(r).make, taken(r).model)}` });
  }

  // A supplier's paper and the expense recorded off it (its parts — one total)
  const expenses = new Map();
  for (const e of spent) {
    if (!e.receiptMediaId) continue;
    // Its parts (a split, a paper recorded twice): the sum of their amounts, any of their days
    const x = expenses.get(e.receiptMediaId) ?? { fils: 0, date: e.date, dates: new Set(), vendor: e.vendor ?? '' };
    x.fils += e.amountFils ?? 0;
    x.dates.add(e.date);
    expenses.set(e.receiptMediaId, x);
  }
  for (const [mid, x] of expenses) {
    const image = picture(mid, 'blob');
    if (!image || !(x.fils > 0)) continue;
    // What the app records (domain/receipt.ts `receiptExpense`): its sum, its day — and whether it marks the day to look at
    const taken = (r) => (rules ? rules.receiptExpense(r) : { ok: !!r.isReceipt, amountFils: Math.round(Number(r.total ?? 0) * 100), date: r.date, dateSure: r.dateSure !== false });
    out.push({
      kind: 'receipt',
      id: `receipt-${mid.slice(0, 6)}`,
      live: true,
      want: `${(x.fils / 100).toFixed(2)} · ${[...x.dates].join(' / ')}`,
      // v1.50: an expense's receipt is asked as the app's «Расход» camera asks it — the light model first
      run: (ai) => ai.receipt({ image, light: true }),
      check: (r) => {
        const e = taken(r);
        if (!e.ok || !(e.amountFils > 0)) return { ok: false, how: 'empty', note: 'не прочитан' };
        const total = Math.abs(e.amountFils - x.fils) <= 1;
        const day = x.dates.has(e.date);
        if (total && day) return { ok: true, how: 'right' };
        // A day the app marks to look at (orange) is not taken as sure — the manager sees it
        if (total && !day && !e.dateSure) return { ok: false, how: 'empty', note: 'день под вопросом' };
        return { ok: false, how: 'wrong', note: [total ? '' : 'сумма', day ? '' : 'день'].filter(Boolean).join(', ') };
      },
      said: (r) => {
        const e = taken(r);
        return `${(Number(r.total ?? 0)).toFixed(2)} · ${r.date || '—'} [${r.dateText ?? ''}] → ${(e.amountFils / 100).toFixed(2)} · ${e.date}${e.dateSure ? '' : '?'}`;
      },
    });
  }

  // A line as typed and as it stayed
  const names = new Set();
  for (const i of items) {
    if (!i.aiName?.from || i.kind === 'discount') continue;
    const typed = i.aiName.from;
    const order = orders.get(i.orderId);
    const v = order ? cars.get(order.vehicleId) : undefined;
    const key = `${norm(typed)}|${norm(v?.make)}|${norm(v?.model)}`;
    if (names.has(key)) continue;
    names.add(key);
    const now = i.titleRu || i.titleEn || '';
    const english = i.titleRu && i.titleEn ? i.titleEn : '';
    const kept = words(now) === words(typed);
    // What the app puts (domain/ai.ts `nameFix`: sure enough, only typing mistakes)
    const taken = (r) => {
      const f = rules ? rules.nameFix(typed, r, !i.titleRu) : { title: r.fixed, english: r.english };
      return { title: f.title ?? typed, english: f.english ?? '' };
    };
    out.push({
      kind: 'name',
      id: `name-${i.id.slice(0, 6)}`,
      live: true,
      want: words(now) + (english && english !== now ? ` / ${words(english)}` : ''),
      run: (ai) => ai.partName({ name: typed, make: v?.make ?? '', model: v?.model ?? '', year: v?.year ?? '' }),
      check: (r) => {
        const t = taken(r);
        const title = words(t.title);
        // Kept as typed by the person: the app may still put a typing mistake right (`onlyTypos` — its own rule of what a typo is)
        if (kept) return title === words(typed) ? { ok: true, how: 'right' } : { ok: true, how: 'right', note: 'исправил опечатку' };
        const ok = title === words(now) || (!!english && words(t.english) === words(english));
        return { ok, how: ok ? 'right' : 'wrong', note: ok ? '' : 'не как человек' };
      },
      said: (r) => `${words(r.fixed)}${r.english ? ` / ${words(r.english)}` : ''} (${r.confidence ?? '?'}) → ${words(taken(r).title)}`,
    });
  }
  return out;
}
