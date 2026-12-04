import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { createAi, MODELS, RECEIPT_MODELS } from '../src/ai.mjs';
import { CASES } from './cases.mjs';
import { liveCases } from './live.mjs';
import { appRules } from './app.mjs';

/*
 * `npm run ai:eval` (v1.48, the AI audit У2): the garage's AI checked — every question against the garage's own answers (its base
 * on this computer, live.mjs) and the made-up examples (cases.mjs), with the real Gemini key of this computer. What it shows:
 * how many it got right by kind; «wrong» (the dangerous one: a wrong model, a wrong total) apart from «empty» (nothing said).
 * The totals go to Служебное/ai-eval.json — the server's page shows them beside the month's trust; each example's answer — to
 * Служебное/ai-eval-details.json, on this computer only (it holds the garage's own VINs and papers). Run it before a question's
 * words or the models change, and when Google brings a new model.
 *
 *   npm run ai:eval                       every example, the models as the server asks them
 *   npm run ai:eval -- --live | --made    only the garage's own answers | only the made-up examples
 *   npm run ai:eval -- --kind vin,car     only these questions
 *   npm run ai:eval -- --model gemini-3.5-flash-lite | --all-models   one model on its own | each model on its own
 *   npm run ai:eval -- --fresh            every question asked again (v1.50: the very same question — the model, its words, its
 *                                         pictures — is answered from Служебное/ai-eval-cache without tokens; a check re-run
 *                                         after one question's words changed asks only that one)
 */

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(k);
const value = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : undefined;
};
const { dataDir } = loadConfig();
const service = path.join(dataDir, 'Служебное');
let saved = {};
try {
  saved = JSON.parse(fs.readFileSync(path.join(service, 'ai.json'), 'utf8'));
} catch {
  // the key from the environment, then
}
const key = String(process.env.GEMINI_API_KEY || saved.key || '').trim();
if (!key) {
  console.error('Нет ключа Gemini: страница сервера → «ИИ (Gemini)» или GEMINI_API_KEY.');
  process.exit(1);
}

const kinds = value('--kind')?.split(',').filter(Boolean);
const live = !flag('--made');
const made = !flag('--live');
// What the app takes from an answer — its own rules (app/src/domain), so «wrong» is what would land in the data wrong.
const rules = await appRules().catch((e) => (console.error(`Правила приложения не собраны (${e.message}) — сравниваю сырые ответы.`), undefined));
const cases = [...(live ? liveCases(dataDir, rules) : []), ...(made ? CASES : [])].filter((c) => !kinds || kinds.includes(c.kind));
const chain = Array.isArray(saved.models) && saved.models.length ? saved.models : MODELS;
const runs = value('--model') ? [value('--model')] : flag('--all-models') ? [...new Set([...chain, ...RECEIPT_MODELS])] : [undefined];

// The questions asked from a folder of their own: the garage's counts and answers kept apart (the same models, the same key).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-ai-eval-'));
fs.mkdirSync(path.join(tmp, 'Служебное'), { recursive: true });
if (Array.isArray(saved.models)) fs.writeFileSync(path.join(tmp, 'Служебное', 'ai.json'), JSON.stringify({ models: saved.models }));

/*
 * v1.50 (the owner: «глубокая оптимизация расходов токенов… без урезания качества»): a whole check asked ~230 000 tokens — a
 * week of the garage's own questions. The same request (its address — the model — and its body: the words, the pictures, the
 * settings; never the key, which goes in a header) answered once is read back from Служебное/ai-eval-cache (this computer only,
 * like the details) — without its count of tokens, so the check's total is what it spent now.
 */
const cacheDir = path.join(service, 'ai-eval-cache');
const fresh = flag('--fresh');
let fromCache = 0;
async function cachingFetch(url, init) {
  const file = path.join(cacheDir, `${createHash('sha256').update(`${url}\n${init?.body ?? ''}`).digest('hex')}.json`);
  if (!fresh) {
    try {
      const body = fs.readFileSync(file, 'utf8');
      fromCache++;
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch {
      // not asked yet
    }
  }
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
}

const verdictOf = (v) => (v && typeof v === 'object' ? v : v === true ? { ok: true, how: 'right' } : { ok: false, how: 'wrong', note: String(v ?? '') });
const all = { live: cases.filter((c) => c.live).length, made: cases.filter((c) => !c.live).length };
console.log(`Примеров: ${cases.length} (живые данные мастерской — ${all.live}, придуманные — ${all.made}); моделей: ${runs.map((m) => m ?? 'как на сервере').join(', ')}\n`);

const file = path.join(service, 'ai-eval.json');
let kept = {};
try {
  kept = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch {
  // the first check
}
const details = [];
for (const model of runs) {
  const ai = createAi({ dataDir: tmp, env: { GEMINI_API_KEY: key }, fetchImpl: cachingFetch, ...(model ? { only: model } : {}) });
  fromCache = 0;
  const results = {};
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const c = cases[next++];
      const t = Date.now();
      let v;
      let got = '';
      try {
        const r = await c.run(ai);
        v = verdictOf(c.check(r));
        got = c.said ? c.said(r) : v.ok ? '' : v.note;
      } catch (e) {
        v = { ok: false, how: 'error', note: e.message };
      }
      const k = (results[c.kind] ??= { pass: 0, total: 0, wrong: 0, empty: 0, error: 0, live: 0, ms: 0 });
      k.total++;
      k.ms += Date.now() - t;
      if (c.live) k.live++;
      if (v.ok) k.pass++;
      else k[v.how === 'empty' ? 'empty' : v.how === 'error' ? 'error' : 'wrong']++;
      details.push({ model: model ?? 'chain', set: c.live ? 'live' : 'made', kind: c.kind, id: c.id, ok: v.ok, how: v.how, note: v.note ?? '', want: c.want ?? '', got: String(got).slice(0, 400) });
      process.stdout.write(v.ok ? '.' : v.how === 'empty' ? 'o' : 'x');
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const used = ai.status().usage.today;
  console.log(`\n\n${model ?? 'Как на сервере'} — токенов: ${(used.in + used.out + used.think).toLocaleString('ru-RU')}${fromCache ? ` (ответов из прошлых проверок: ${fromCache}, без токенов; спросить заново — --fresh)` : ''}`);
  console.log('вопрос'.padEnd(12), 'верно'.padStart(9), 'неверно'.padStart(8), 'не взято'.padStart(9), 'ошибка'.padStart(7), 'живых'.padStart(6), 'мс/вопр.'.padStart(9));
  for (const [kind, r] of Object.entries(results).sort((a, b) => a[0].localeCompare(b[0])))
    console.log(kind.padEnd(12), `${r.pass}/${r.total}`.padStart(9), String(r.wrong).padStart(8), String(r.empty).padStart(9), String(r.error).padStart(7), String(r.live).padStart(6), String(Math.round(r.ms / r.total)).padStart(9));
  const label = model ?? 'chain';
  // A check of some questions only (`--kind`) keeps the others' last results.
  kept.models = { ...(kept.models ?? {}), [label]: { ...(kept.models?.[label] ?? {}), ...results } };
  if (!model) kept.results = { ...(kept.results ?? {}), ...results };
  kept.tokens = { ...(kept.tokens ?? {}), [label]: used.in + used.out + used.think };
}
kept.at = new Date().toISOString();
kept.set = { live: Object.values(kept.results ?? {}).reduce((n, r) => n + (r.live ?? 0), 0), made: Object.values(kept.results ?? {}).reduce((n, r) => n + r.total - (r.live ?? 0), 0) };
fs.mkdirSync(service, { recursive: true });
fs.writeFileSync(file, JSON.stringify(kept, null, 1));
let before = [];
try {
  before = JSON.parse(fs.readFileSync(path.join(service, 'ai-eval-details.json'), 'utf8')).details ?? [];
} catch {
  // the first check
}
const redone = new Set(details.map((d) => `${d.model}|${d.kind}`));
fs.writeFileSync(path.join(service, 'ai-eval-details.json'), JSON.stringify({ at: kept.at, details: [...before.filter((d) => !redone.has(`${d.model}|${d.kind}`)), ...details] }, null, 1));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nИтоги — ${file}; ответы по каждому примеру — ai-eval-details.json рядом (только на этом компьютере).`);
