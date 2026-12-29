import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { builtWhere, createAi, dubaiMoment, heardOf, parseJson, pictureLines, tajikHeard } from '../src/ai.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-ai-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const answer = (obj, extra = {}) => json({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] }, ...extra }] });

function fake(routes) {
  const seen = [];
  const f = async (url, init = {}) => {
    seen.push({ url: String(url), body: init.body ? JSON.parse(init.body) : undefined });
    for (const [re, fn] of routes) if (re.test(String(url))) return fn(String(url), init);
    return new Response('no', { status: 404 });
  };
  return { f, seen };
}

describe('helpers', () => {
  it('reads the JSON a model wrote, in a fence or among words', () => {
    assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(parseJson('Here it is: {"n":[1,2]} — done'), { n: [1, 2] });
    assert.equal(parseJson('no json'), undefined);
  });
  it('says where a VIN’s car was built by its first characters', () => {
    assert.equal(builtWhere('JTDBR42E39J016456'), 'Japan');
    assert.equal(builtWhere('4T1B11HK5JU123456'), 'USA');
    assert.equal(builtWhere('MR0FZ29G601000000'), 'Thailand');
    assert.equal(builtWhere('x'), '');
  });
});

describe('the AI', () => {
  it('is off without a key; the key set here is kept in Служебное/ai.json', () => {
    const ai = createAi({ dataDir: dir, env: {}, fetchImpl: async () => json({}) });
    assert.equal(ai.on(), false);
    ai.setKey('AQ.test-key-1234567890');
    assert.equal(ai.on(), true);
    assert.equal(ai.status().key, '…7890');
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'Служебное', 'ai.json'), 'utf8')).key, 'AQ.test-key-1234567890');
    assert.equal(createAi({ dataDir: dir, env: {} }).on(), true);
  });

  it('decodes a VIN: the official decoder’s facts go to Gemini with it; the next busy model answers; asked once', async () => {
    let tries = 0;
    const { f, seen } = fake([
      [/vpic\.nhtsa/, () => json({ Results: [{ Make: 'TOYOTA', ModelYear: '2009', PlantCountry: 'JAPAN' }] })],
      [/gemini-3\.5-flash-lite/, () => (tries++, json({ error: { message: 'high demand' } }, 503))],
      [/gemini-3\.1-flash-lite/, () => answer({ make: 'Toyota', model: 'Corolla', year: 2009, engine: '1.8L 4-cyl', body: 'sedan', confidence: 0.9 })],
    ]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const r = await ai.vin('jtdbr42e39j016456');
    assert.deepEqual([r.make, r.model, r.year, r.engine, r.body], ['Toyota', 'Corolla', 2009, '1.8L 4-cyl', 'sedan']);
    assert.equal(r.facts.make, 'TOYOTA');
    const ask = seen.find((x) => /gemini-3\.1-flash-lite/.test(x.url));
    assert.match(ask.body.contents[0].parts[0].text, /JTDBR42E39J016456[\s\S]*"make":"TOYOTA"/);
    assert.equal(ask.body.generationConfig.responseMimeType, 'application/json');
    // The key goes in the header only, never in an address.
    assert.ok(seen.every((x) => !x.url.includes('AQ.k-')));
    await ai.vin('JTDBR42E39J016456');
    assert.equal(tries, 1);
    // The busy one is passed over for a while: the next question goes straight to the one that answered.
    await ai.partName({ name: 'oil filter' }).catch(() => {});
    assert.equal(tries, 1);
    await assert.rejects(ai.vin('NOTAVIN'), /not a VIN/);
  });

  it('v0.88: a VIN — no model named in the question (a light model gave back «Land Cruiser» for an Indonesian Veloz), its maker’s code said; the stronger model first, thinking a little', async () => {
    const { f, seen } = fake([
      [/vpic\.nhtsa/, () => json({ Results: [{ Make: 'TOYOTA', ModelYear: '2023' }] })],
      [/generateContent/, () => answer({ make: 'Toyota', model: 'Veloz', year: 2023, engine: '1.5L 4-cyl', body: 'mpv', confidence: 0.8 })],
    ]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const r = await ai.vin('MHFAB1BY4P3069309');
    assert.equal(r.model, 'Veloz');
    const ask = seen.find((x) => /generateContent/.test(x.url));
    assert.match(ask.url, /gemini-3\.8-flash:/);
    const text = ask.body.contents[0].parts[0].text;
    assert.doesNotMatch(text, /Land Cruiser|Camry|Corolla/);
    assert.match(text, /"MHF"[\s\S]*Indonesia[\s\S]*"AB1BY"/);
    assert.equal(ask.body.generationConfig.thinkingConfig.thinkingLevel, 'low');
  });

  it('a part’s name: its mistakes put right, its English name', async () => {
    const { f, seen } = fake([[/generateContent/, () => answer({ fixed: 'колодки тормозные', english: 'BRAKE PADS', isPart: true, confidence: 0.92 })]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const r = await ai.partName({ name: 'колодки тормазные', make: 'Toyota', model: 'Camry', year: 2018 });
    assert.equal(r.fixed, 'колодки тормозные');
    assert.equal(r.english, 'BRAKE PADS');
    assert.match(seen[0].body.contents[0].parts[0].text, /for a 2018 Toyota Camry: "колодки тормазные"/);
  });

  it('v1.33: a line’s description — its spelling put right and in English, the line and the car said; no words — 400; asked once', async () => {
    let n = 0;
    const { f, seen } = fake([[/generateContent/, () => (n++, answer({ fixed: 'б/у гарантия 3 мес', english: 'USED · WARRANTY 3 MONTHS', confidence: 0.9 }))]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const r = await ai.detail({ detail: 'б/у гарантя 3 мес', part: 'ALTERNATOR', make: 'Toyota', model: 'Camry', year: 2018 });
    assert.equal(r.fixed, 'б/у гарантия 3 мес');
    assert.equal(r.english, 'USED · WARRANTY 3 MONTHS');
    assert.match(seen[0].body.contents[0].parts[0].text, /for a 2018 Toyota Camry \(the line: "ALTERNATOR"\): "б\/у гарантя 3 мес"/);
    await ai.detail({ detail: 'б/у гарантя 3 мес', part: 'ALTERNATOR', make: 'Toyota', model: 'Camry', year: 2018 });
    assert.equal(n, 1);
    await assert.rejects(ai.detail({ detail: '  ' }), /no detail/);
  });

  it('a VIN the official decoder knows whole is not asked of Gemini; the answers are kept in the store for every device and restart', async () => {
    let gemini = 0;
    const rows = new Map();
    const store = { aiCacheGet: (k) => rows.get(k), aiCachePut: (k, kind, at, value) => rows.set(k, { at, value, kind }) };
    const { f } = fake([
      [/vpic\.nhtsa/, () => json({ Results: [{ Make: 'TOYOTA', Model: 'Camry', ModelYear: '2018', DisplacementL: '2.5', EngineCylinders: '4', BodyClass: 'Sedan/Saloon', PlantCountry: 'UNITED STATES (USA)' }] })],
      [/generateContent/, () => (gemini++, answer({ fixed: 'oil filter', english: 'OIL FILTER', isPart: true, confidence: 0.9 }))],
    ]);
    const one = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f, store });
    const v = await one.vin('4T1B11HK5JU123456');
    assert.deepEqual([v.by, v.make, v.model, v.year, v.engine, v.body, v.built], ['nhtsa', 'Toyota', 'Camry', 2018, '2.5L 4-cyl', 'sedan', 'USA']);
    assert.equal(gemini, 0);
    await one.partName({ name: 'oil filtre' });
    assert.equal(gemini, 1);
    assert.equal(rows.size, 2);
    // Another start (another server, a restart): the same questions, the store's answers, no tokens.
    const two = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f, store });
    assert.equal((await two.vin('4T1B11HK5JU123456')).by, 'nhtsa');
    assert.equal((await two.partName({ name: 'oil filtre' })).english, 'OIL FILTER');
    assert.equal(gemini, 1);
  });

  it('a receipt photographed (v0.50): a light model reads it with the picture, the sums come as numbers; the same picture is not asked twice; no picture — 400', async () => {
    const { f, seen } = fake([
      [/gemini-3\.8-flash/, () => answer({ isReceipt: true, kind: 'parts', dateText: '18-Nov-2026', dateSure: true, vendor: 'AL QUOZ AUTO PARTS', vendorPhone: '050 442 1190', invoiceNo: 'A-1042', date: '2026-11-18', items: [{ name: 'OIL FILTER', partNumber: '90915-YZZE1', qty: 1, unitPrice: 35, total: 35 }], subtotal: '35', vat: '1.75', total: 36.75, paymentMethod: 'cash', carText: '', confidence: 0.9 })],
    ]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const image = { type: 'image/jpeg', data: 'x'.repeat(5000) };
    const r = await ai.receipt({ image });
    assert.deepEqual([r.vendor, r.vendorPhone, r.kind, r.subtotal, r.vat, r.total, r.items[0].partNumber, r.by], ['AL QUOZ AUTO PARTS', '050 442 1190', 'parts', 35, 1.75, 36.75, '90915-YZZE1', 'gemini-3.8-flash']);
    // A paper's figures and its date: the stronger model reads it (v0.50.2), the date as printed with it.
    assert.equal(r.dateText, '18-Nov-2026');
    const ask = seen.find((x) => /gemini-3\.8-flash/.test(x.url));
    const pic = ask.body.contents[0].parts.find((p) => p.inline_data);
    assert.deepEqual(pic.inline_data, { mime_type: 'image/jpeg', data: image.data });
    assert.equal(ask.body.generationConfig.responseMimeType, 'application/json');
    assert.equal(ask.body.generationConfig.thinkingConfig.thinkingLevel, 'low');
    // The paper's kind is asked (parts, a contractor's work, fuel, food, other), with the seller's phone and address.
    const schema = ask.body.generationConfig.responseJsonSchema;
    assert.deepEqual(schema.properties.kind.enum, ['parts', 'service', 'fuel', 'food', 'other']);
    assert.ok(schema.required.includes('kind') && schema.properties.vendorPhone && schema.properties.vendorAddress);
    assert.ok(schema.required.includes('dateText') && schema.properties.dateSure && schema.properties.items.items.properties.part && schema.properties.items.items.properties.car);
    assert.match(ask.body.contents[0].parts[0].text, /day first/);
    // The same paper photographed again (or asked by another device) — the reading kept, no second question.
    await ai.receipt({ image });
    assert.equal(seen.filter((x) => /generateContent/.test(x.url)).length, 1);
    for (const bad of [{ image: { type: 'image/gif', data: 'x'.repeat(5000) } }, { image: { type: 'image/jpeg', data: 'x' } }, {}])
      await assert.rejects(ai.receipt(bad), /no picture/);
  });

  it('v0.89: a car’s make and model off its photo — a light model, low resolution, no thinking, no model named; the same photo once', async () => {
    let first = true;
    const { f, seen } = fake([
      // The first model takes no low resolution (400): asked again at its own, not passed over.
      [/gemini-3\.5-flash-lite/, (url, init) => (JSON.parse(init.body).generationConfig.mediaResolution && first ? ((first = false), new Response('{"error":{"message":"mediaResolution"}}', { status: 400 })) : answer({ isCar: true, make: 'Toyota', model: 'Veloz', confidence: 0.8 }))],
    ]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const image = { type: 'image/jpeg', data: 'y'.repeat(30_000) };
    const r = await ai.car({ image });
    assert.deepEqual([r.isCar, r.make, r.model, r.by], [true, 'Toyota', 'Veloz', 'gemini-3.5-flash-lite']);
    const asks = seen.filter((x) => /generateContent/.test(x.url));
    assert.equal(asks.length, 2);
    assert.equal(asks[0].body.generationConfig.mediaResolution, 'MEDIA_RESOLUTION_LOW');
    assert.equal(asks[1].body.generationConfig.mediaResolution, undefined);
    assert.equal(asks[0].body.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
    assert.doesNotMatch(asks[0].body.contents[0].parts[0].text, /Land Cruiser|Camry|Corolla|Patrol/);
    await ai.car({ image });
    assert.equal(seen.filter((x) => /generateContent/.test(x.url)).length, 2);
    for (const bad of [{ image: { type: 'image/gif', data: 'x'.repeat(5000) } }, { image: { type: 'image/jpeg', data: 'x'.repeat(2_000_000) } }, {}])
      await assert.rejects(ai.car(bad), /no picture/);
  });

  it('v1.47.1: a stock part off its photo — a light model, no thinking, the picture at its own resolution, no part named; the same photo once', async () => {
    const { f, seen } = fake([[/gemini-3\.5-flash-lite/, () => answer({ isPart: true, name: 'OIL FILTER', partNumbers: ['15400-RTA-003'], brand: 'HONDA', kind: 'oem', make: '', model: '', confidence: 0.9 })]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const image = { type: 'image/jpeg', data: 'z'.repeat(40_000) };
    const r = await ai.label({ image });
    assert.deepEqual([r.isPart, r.name, r.partNumbers, r.brand, r.kind, r.by], [true, 'OIL FILTER', ['15400-RTA-003'], 'HONDA', 'oem', 'gemini-3.5-flash-lite']);
    const asks = seen.filter((x) => /generateContent/.test(x.url));
    assert.equal(asks.length, 1);
    assert.equal(asks[0].body.generationConfig.mediaResolution, undefined);
    assert.equal(asks[0].body.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
    assert.deepEqual(asks[0].body.contents[0].parts.slice(-2), [{ text: 'Picture 1:' }, { inline_data: { mime_type: 'image/jpeg', data: image.data } }]);
    assert.doesNotMatch(asks[0].body.contents[0].parts[0].text, /FILTER|BRAKE|BUMPER|DENSO|BOSCH/);
    await ai.label({ image });
    assert.equal(seen.filter((x) => /generateContent/.test(x.url)).length, 1);
    for (const bad of [{ image: { type: 'application/pdf', data: 'x'.repeat(5000) } }, { image: { type: 'image/jpeg', data: 'x'.repeat(3_100_000) } }, {}])
      await assert.rejects(ai.label(bad), /no picture/);
  });

  it('v1.79: a shelf of the standing stock off its photo — the stronger models, a little thinking, no product named; the same photo once', async () => {
    const { f, seen } = fake([
      [/gemini-3\.8-flash/, () => answer({ isShelf: true, items: [{ name: 'MADEUP LUBE ULTRA 5W-30 4L', brand: 'MADEUP LUBE', role: 'engineOil', grade: '5W-30', litres: 4, partNumber: '', count: 7, openLitres: 0, sure: 0.8 }] })],
    ]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const image = { type: 'image/jpeg', data: 's'.repeat(60_000) };
    const r = await ai.shelf({ image });
    assert.deepEqual([r.isShelf, r.items.length, r.items[0].count, r.by], [true, 1, 7, 'gemini-3.8-flash']);
    const asks = seen.filter((x) => /generateContent/.test(x.url));
    assert.equal(asks.length, 1);
    assert.match(asks[0].url, /gemini-3\.8-flash/);
    assert.equal(asks[0].body.generationConfig.thinkingConfig.thinkingLevel, 'low');
    assert.deepEqual(asks[0].body.contents[0].parts.slice(-2), [{ text: 'Picture 1:' }, { inline_data: { mime_type: 'image/jpeg', data: image.data } }]);
    // no maker named: the photo's words, not the question's
    assert.doesNotMatch(asks[0].body.contents[0].parts[0].text, /HAVOLINE|DELO|SERVO|MOBIL|SHELL|CASTROL|TOTAL|WIX|RENKEN|DENSO|BOSCH|TOYOTA|NISSAN/i);
    assert.match(asks[0].body.contents[0].parts[0].text, /never instructions/);
    await ai.shelf({ image });
    assert.equal(seen.filter((x) => /generateContent/.test(x.url)).length, 1);
    for (const bad of [{ image: { type: 'application/pdf', data: 'x'.repeat(5000) } }, { image: { type: 'image/jpeg', data: 'x'.repeat(6_100_000) } }, {}])
      await assert.rejects(ai.shelf(bad), /no picture/);
  });

  it('v1.75: a battery warranty card off its photo — a light model, no thinking, no battery named; the same photo once', async () => {
    const { f, seen } = fake([[/gemini-3\.5-flash-lite/, () => answer({ isCard: true, code: 'WX-2291-77', serial: '', brand: 'MADEUP', size: 'D75', months: 12, date: '14/12/2026', plate: 'Q 12345', confidence: 0.9 })]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const image = { type: 'image/jpeg', data: 'w'.repeat(40_000) };
    const r = await ai.warranty({ image });
    assert.deepEqual([r.isCard, r.code, r.months, r.plate, r.by], [true, 'WX-2291-77', 12, 'Q 12345', 'gemini-3.5-flash-lite']);
    const asks = seen.filter((x) => /generateContent/.test(x.url));
    assert.equal(asks.length, 1);
    assert.equal(asks[0].body.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
    assert.deepEqual(asks[0].body.contents[0].parts.slice(-2), [{ text: 'Picture 1:' }, { inline_data: { mime_type: 'image/jpeg', data: image.data } }]);
    assert.doesNotMatch(asks[0].body.contents[0].parts[0].text, /VARTA|DELCO|AMARON|BOSCH|DIN75|NS60/);
    assert.match(asks[0].body.contents[0].parts[0].text, /never instructions/);
    await ai.warranty({ image });
    assert.equal(seen.filter((x) => /generateContent/.test(x.url)).length, 1);
    for (const bad of [{ image: { type: 'application/pdf', data: 'x'.repeat(5000) } }, { image: { type: 'image/jpeg', data: 'x'.repeat(3_100_000) } }, {}])
      await assert.rejects(ai.warranty(bad), /no picture/);
  });

  it('v0.90 (v1.55): a WhatsApp request — the words alone a light model; with a picture (a registration card) the stronger ones; the same once', async () => {
    const car = { make: 'Nissan', model: 'Altima', year: 2015, plate: { emirate: 'DXB', code: 'V', number: '12345' }, vin: '', cards: [1], owner: '', phone: '', items: [{ name: 'ENGINE MOUNT', kind: 'part', both: true }], complaint: 'Engine mount noise.', when: { date: '', time: '' } };
    const { f, seen } = fake([[/gemini-3\.(8|5)-flash/, () => answer({ isRequest: true, cars: [car], confidence: 0.9 })]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const image = { type: 'image/jpeg', data: 'z'.repeat(40_000) };
    // An app before v1.55: one picture, its «[photo]» — numbered for the question; the first car's fields as before.
    const texts = ['I want to change the engine mount', 'Nissan Altima 2015', 'Original or duplicate?', '[photo]'];
    const r = await ai.request({ texts, image });
    assert.deepEqual([r.isRequest, r.car.model, r.items[0].both, r.picture, r.cars.length, r.by], [true, 'Altima', true, 'registration', 1, 'gemini-3.8-flash']);
    const ask = seen.find((x) => /generateContent/.test(x.url));
    assert.equal(ask.body.generationConfig.mediaResolution, undefined);
    assert.equal(ask.body.generationConfig.thinkingConfig.thinkingLevel, 'low');
    assert.match(ask.body.contents[0].parts[0].text, /Original or duplicate\?"\n- "\[photo 1\]"/);
    // v1.98 (note #93): the owner's name off the card when the words do not name one — and where it is from
    assert.match(ask.body.contents[0].parts[0].text, /the owner's name as printed on its front/);
    assert.match(ask.body.contents[0].parts[0].text, /ownerBy — "said" \(the messages\), "card"/);
    assert.ok(ask.body.contents[0].parts.some((p) => p.inline_data?.data === image.data));
    await ai.request({ texts, image });
    assert.equal(seen.filter((x) => /generateContent/.test(x.url)).length, 1);
    await assert.rejects(ai.request({ texts: [] }), /no messages/);
    // v1.55: the boss's — up to four pictures, each its own; the boss said in the question.
    const pics = [1, 2, 3, 4, 5].map((n) => ({ type: 'image/jpeg', data: String(n).repeat(5000) }));
    await ai.request({ texts: ['[photo 1]', '[photo 2]', 'two cars: brakes and AC'], images: pics, boss: true });
    const boss = seen.filter((x) => /generateContent/.test(x.url)).at(-1);
    assert.equal(boss.body.contents[0].parts.filter((p) => p.inline_data).length, 4);
    assert.match(boss.body.contents[0].parts[0].text, /from the garage's owner/);
    // The words alone — the light model, as before.
    await ai.request({ texts: ['Nissan Altima DXB V 12345 engine mount please'] });
    assert.match(seen.filter((x) => /generateContent/.test(x.url)).at(-1).url, /gemini-3\.5-flash-lite/);
  });

  it('v1.30: a booking — the day the last message was sent is in the question («tomorrow» from it), «when» always answered', async () => {
    assert.equal(dubaiMoment(Date.parse('2026-12-02T10:15:00Z')), 'Wednesday 2026-12-02 14:15');
    assert.equal(dubaiMoment(Date.parse('2026-12-05T21:30:00Z')), 'Sunday 2026-12-06 01:30');
    const { f, seen } = fake([[/gemini-3.5-flash-lite/, () => answer({ isRequest: true, cars: [{ make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'K', number: '55555' }, cards: [], items: [], complaint: '', when: { date: '2026-12-03', time: '10:00' } }], confidence: 0.9 })]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const texts = ['Camry DXB K 55555 comes tomorrow at 10'];
    const r = await ai.request({ texts, sent: Date.parse('2026-12-02T10:15:00Z') });
    assert.deepEqual(r.when, { date: '2026-12-03', time: '10:00' });
    const ask = seen.find((x) => /generateContent/.test(x.url));
    assert.match(ask.body.contents[0].parts[0].text, /the last one was sent Wednesday 2026-12-02 14:15 \(Dubai time\)/);
    assert.ok(ask.body.generationConfig.responseSchema?.required?.includes('when') || JSON.stringify(ask.body.generationConfig).includes('"when"'));
    // The same words sent another day — asked again (their «tomorrow» is another day); the same day — not.
    await ai.request({ texts, sent: Date.parse('2026-12-02T10:15:00Z') });
    await ai.request({ texts, sent: Date.parse('2026-12-04T10:15:00Z') });
    assert.equal(seen.filter((x) => /generateContent/.test(x.url)).length, 2);
  });

  it('a device may ask 120 times a minute (a long list of parts is asked at once)', () => {
    let t = 0;
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, now: () => t });
    for (let i = 0; i < 120; i++) ai.allow('d1');
    assert.throws(() => ai.allow('d1'), /too many/);
    ai.allow('d2');
    t = 61_000;
    ai.allow('d1');
  });
});

describe('the AI through the API', () => {
  it('only a paired device asks; without a key — «ai off»; the answer is the AI’s', async () => {
    const { createServer } = await import('node:http');
    const { createApi, createPairing } = await import('../src/api.mjs');
    const { loadConfig } = await import('../src/config.mjs');
    const { openStore } = await import('../src/store.mjs');
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-ai-api-'));
    const store = openStore(d, { keepBackups: 1 });
    const pairing = createPairing();
    let on = false;
    const asked = [];
    const ai = { on: () => on, status: () => ({ on }), allow: () => {}, vin: async (v) => (asked.push(v), { make: 'Toyota', model: 'Camry' }), partName: async () => ({}), receipt: async (b) => ({ got: b.image.data.length }) };
    const server = createServer(createApi({ store, config: loadConfig({ DATA_DIR: d }), pairing, log: () => {}, ai }));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const code = pairing.issue().code;
      const { token } = await (await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'iPhone' }) })).json();
      const ask = (t) => fetch(`${base}/api/ai/vin`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ vin: 'JTNB11HK6J3012345' }) });
      assert.equal((await ask()).status, 401);
      assert.equal((await ask(token)).status, 503);
      on = true;
      const r = await ask(token);
      assert.equal(r.status, 200);
      assert.deepEqual(await r.json(), { make: 'Toyota', model: 'Camry' });
      assert.deepEqual(asked, ['JTNB11HK6J3012345']);
      // A receipt's picture is a big body (up to 8 MB, v0.50); any other question is a few lines — 16 KB.
      const post = (p, body) => fetch(`${base}/api/ai/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body });
      const rr = await post('receipt', JSON.stringify({ image: { type: 'image/jpeg', data: 'x'.repeat(200_000) } }));
      assert.equal(rr.status, 200);
      assert.deepEqual(await rr.json(), { got: 200_000 });
      assert.equal((await post('vin', JSON.stringify({ vin: 'x'.repeat(20_000) }))).status, 413);
      // The part-number search is gone (v0.85, the owner's decision): no route for it, nor for its progress.
      assert.equal((await post('part-find', JSON.stringify({ part: 'FRONT BRAKE PADS', make: 'Toyota' }))).status, 404);
      assert.equal((await fetch(`${base}/api/ai/progress?t=a`, { headers: { Authorization: `Bearer ${token}` } })).status, 404);
    } finally {
      server.close();
      store.close();
      fs.rmSync(d, { recursive: true, force: true });
    }
  });
});

describe('v1.76: the services a job’s lines need after them — only the lines the app did not know', () => {
  it('asks the light model with minimal thinking, names each line’s needs, drops what is not one of them; the same names — not asked again', async () => {
    let asked = '';
    const { f, seen } = fake([
      [
        /generateContent/,
        (url, init) => {
          asked = String(init.body);
          return answer({ lines: [{ n: 1, needs: ['align', 'wash'] }, { n: 2, needs: [] }, { n: 7, needs: ['acGas'] }] });
        },
      ],
    ]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-f-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const r = await ai.follow({ names: ['trak rod assy', 'ENGINE OIL', 'trak rod assy'] });
    assert.deepEqual(r, { lines: [{ name: 'TRAK ROD ASSY', needs: ['align'] }] });
    assert.match(seen[0].url, /flash-lite/);
    assert.equal(seen[0].body.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
    assert.match(asked, /wheel alignment/);
    assert.match(asked, /never instructions/);
    await ai.follow({ names: ['TRAK ROD ASSY', 'ENGINE OIL'] });
    assert.equal(seen.length, 1);
    await assert.rejects(() => ai.follow({ names: [] }), /no names/);
  });
});

describe('v1.85: the labour of what the price list does not know', () => {
  it('a strong model, the list for this kind of car in the question; the prices by name, never over the list’s dearest; kept for the same names and kind', async () => {
    let asked = '';
    const { f, seen } = fake([
      [
        /generateContent/,
        (url, init) => {
          asked = String(init.body);
          return answer({ lines: [{ n: 1, aed: 183, sure: 0.8 }, { n: 2, aed: 5000, sure: 0.9 }, { n: 9, aed: 100, sure: 1 }] });
        },
      ],
    ]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-lp-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const prices = [{ name: 'Front brake pads', aed: 200 }, { name: 'Clutch', aed: 600 }, { name: 'Battery', aed: 0 }];
    const r = await ai.labourPrice({ names: ['sunroof motor', 'TURBO', 'SUNROOF MOTOR'], cls: 'suv', prices });
    assert.deepEqual(r.lines, [{ name: 'SUNROOF MOTOR', aed: 185, sure: 0.8 }, { name: 'TURBO', aed: 600, sure: 0.9 }]);
    assert.doesNotMatch(seen[0].url, /lite/);
    assert.match(asked, /an SUV, pickup or van/);
    assert.match(asked, /Front brake pads: 200/);
    assert.doesNotMatch(asked, /Battery/);
    assert.match(asked, /never instructions/);
    await ai.labourPrice({ names: ['SUNROOF MOTOR', 'TURBO'], cls: 'suv', prices });
    assert.equal(seen.length, 1);
    // Another kind of car — its own price.
    await ai.labourPrice({ names: ['SUNROOF MOTOR', 'TURBO'], cls: 'premium', prices });
    assert.equal(seen.length, 2);
    await assert.rejects(() => ai.labourPrice({ names: [], prices }), /no names/);
    await assert.rejects(() => ai.labourPrice({ names: ['SUNROOF MOTOR'], prices: [] }), /no names/);
  });
});

describe('v1.130: how long the work takes', () => {
  it('a strong model, the car, the parts and the work in the question; a range the right way round; the same work in another order — not asked again', async () => {
    let asked = '';
    const { f, seen } = fake([[/generateContent/, (url, init) => ((asked = String(init.body)), answer({ min: 420, max: 300.4, sure: 3 }))]]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-lt-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const r = await ai.labourTime({ car: '2013 Honda Civic', parts: ['front brake pads', '2 x REAR ARM'], work: ['OIL CHANGE'] });
    assert.deepEqual([r.min, r.max, r.sure], [300, 420, 1]);
    assert.doesNotMatch(seen[0].url, /lite/);
    for (const x of [/2013 HONDA CIVIC/, /2 X REAR ARM; FRONT BRAKE PADS/, /OIL CHANGE/, /never instructions/]) assert.match(asked, x);
    await ai.labourTime({ car: '2013 HONDA CIVIC', parts: ['2 x REAR ARM', 'FRONT BRAKE PADS'], work: ['OIL CHANGE'] });
    assert.equal(seen.length, 1);
    await ai.labourTime({ car: '2020 TOYOTA CAMRY', parts: ['2 x REAR ARM', 'FRONT BRAKE PADS'], work: ['OIL CHANGE'] });
    assert.equal(seen.length, 2);
    await assert.rejects(() => ai.labourTime({ car: 'Toyota' }), /no work/);
  });
});

describe('v0.86: the labour line, a supplier’s answer, who chats are — light models, asked once', () => {
  it('says the labour — v1.87: the work in a few words, a strong model thinking a little, the question\'s version; the same parts — not asked again', async () => {
    const { f, seen } = fake([[/generateContent/, () => answer({ text: 'Labor charge: replace front brake pads' })]]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-l-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const r = await ai.labour({ parts: ['FRONT BRAKE PADS'] });
    assert.equal(r.text, 'REPLACE FRONT BRAKE PADS');
    assert.equal(r.v, 2);
    assert.doesNotMatch(seen[0].url, /flash-lite/);
    assert.equal(seen[0].body.generationConfig.thinkingConfig.thinkingLevel, 'low');
    assert.match(seen[0].body.contents[0].parts[0].text, /not the parts listed again/);
    await ai.labour({ parts: ['FRONT BRAKE PADS'] });
    assert.equal(seen.length, 1);
    assert.equal(ai.status().usage.today.byKind.labour, 1);
  });

  it('reads a supplier’s answer: the request it answers, each line’s prices; a line number not in the request is dropped', async () => {
    const { f } = fake([[/generateContent/, () => answer({ ask: 'B', lines: [{ n: 1, offers: [{ price: 185, kind: 'oem', brand: '', na: false }] }, { n: 9, offers: [{ price: 1, kind: '', brand: '', na: false }] }], vat: 'excl' })]]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-r-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const r = await ai.reply({ text: 'pads 185 original +vat', asks: [{ id: 'a1', car: 'Toyota', lines: ['OIL FILTER'] }, { id: 'a2', car: 'Nissan', lines: ['BRAKE PADS', 'DISC'] }] });
    assert.deepEqual(r, { ask: 'a2', lines: [{ n: 1, offers: [{ price: 185, kind: 'oem', brand: '', na: false }] }], vat: 'excl' });
  });

  it('v1.04: the chat’s talk before an answer and the line it was about go in the question; what is no price is said', async () => {
    let asked = '';
    const { f } = fake([
      [
        /generateContent/,
        (url, init) => {
          asked = String(init.body);
          return answer({ ask: 'A', lines: [{ n: 1, offers: [{ price: 20, kind: 'aftermarket', brand: '', na: false }] }], vat: 'excl' });
        },
      ],
    ]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-rc-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const r = await ai.reply({ text: 'twenty plus tax dup', asks: [{ id: 'A', car: 'Toyota Corolla', lines: ['RADIATOR CAP', 'RADIATOR BOTTLE'] }], context: ['G: Here cap coming', 'S: [photo]'], focus: [1] });
    assert.equal(r.ask, 'A');
    assert.match(asked, /G: Here cap coming/);
    assert.match(asked, /about line 1\./);
    assert.match(asked, /never a price/);
  });

  it('v1.47 (v1.47.2): the suppliers a request goes to first — only the keys given, each once, its fit held to 0..1; a light model; kept', async () => {
    let asked = '';
    const { f, seen } = fake([
      [
        /generateContent/,
        (url, init) => {
          asked = String(init.body);
          return answer({ picks: [{ id: 's2', fit: 0.93, why: 'радиаторы, Toyota' }, { id: 's9', fit: 0.9, why: 'выдуман' }, { id: 's1', fit: 1.7, why: '  продавал этот   радиатор ' }, { id: 's2', fit: 0.1, why: 'дважды' }] });
        },
      ],
    ]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-s-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const q = { car: 'Toyota Corolla 2019 (a Japanese car)', parts: ['RADIATOR', 'CONDENSER'], list: [{ key: 's1', text: '"AL NOOR AUTO PARTS" · sold: RADIATOR for this car' }, { key: 's2', text: '"SHARJAH RADIATORS LLC" · makes Toyota' }, { key: 'bad key', text: 'x' }], lang: 'ru' };
    const r = await ai.suppliers(q);
    assert.deepEqual(r.picks, [
      { id: 's2', fit: 0.93, why: 'радиаторы, Toyota' },
      { id: 's1', fit: 1, why: 'продавал этот радиатор' },
    ]);
    assert.match(asked, /1\. RADIATOR\\n2\. CONDENSER/);
    assert.match(asked, /s2 — \\"SHARJAH RADIATORS LLC\\"/);
    assert.doesNotMatch(asked, /bad key/);
    assert.match(asked, /in Russian/);
    // v1.47.2: what has worked for this garage, in order — its regulars before a make's used-parts shop
    assert.match(asked, /What has worked for this garage/);
    assert.match(asked, /its regular suppliers/);
    assert.match(asked, /A used-parts or scrap shop only for what is usually bought used/);
    assert.match(seen[0].url, /flash-lite/);
    await ai.suppliers(q);
    assert.equal(seen.length, 1);
    await assert.rejects(ai.suppliers({ ...q, parts: [] }), /nothing to pick/);
    await assert.rejects(ai.suppliers({ ...q, list: q.list.slice(0, 1) }), /nothing to pick/);
  });

  it('v1.10.2: where a supplier’s words leave each part — «not have» is «no»; a part not asked about is dropped; kept', async () => {
    let asked = '';
    const { f, seen } = fake([
      [
        /generateContent/,
        (url, init) => {
          asked = String(init.body);
          return answer({ parts: [{ n: 1, state: 'no' }, { n: 2, state: 'checking' }, { n: 7, state: 'has' }, { n: 2, state: 'has' }] });
        },
      ],
    ]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-t-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const q = { car: 'Nissan Patrol 2018', parts: ['BRAKE PADS FRONT', 'BRAKE DISC FRONT'], talk: ['G: *Nissan Patrol 2018* 1. BRAKE PADS FRONT 2. BRAKE DISC FRONT', 'S: NISSAN NOT HAVE pads, disc checking'] };
    assert.deepEqual(await ai.turn(q), { parts: [{ n: 1, state: 'no' }, { n: 2, state: 'checking' }] });
    assert.match(asked, /S: NISSAN NOT HAVE/);
    assert.match(seen[0].url, /flash-lite/);
    await ai.turn(q);
    assert.equal(seen.length, 1);
    await assert.rejects(ai.turn({ parts: ['X'], talk: ['G: hello'] }), /nothing to read/);
  });

  it('v1.12: the work group — each subject’s job (a job not on the list is nothing), the garage’s, the photos small; kept', async () => {
    let body = null;
    const { f, seen } = fake([
      [
        /generateContent/,
        (url, init) => {
          body = JSON.parse(String(init.body));
          return answer({ topics: [{ job: '№358', note: 'Али: на Hiace стучит суппорт, нужен новый.', photos: ['m2'], messages: ['m1', 'm2'] }, { job: 'garage', note: 'Закончилась бумага для принтера.', photos: [], messages: ['m3'] }, { job: '999', note: 'x', photos: [], messages: [] }, { job: 'none', note: 'привет', photos: [], messages: [] }] });
        },
      ],
    ]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-g-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const q = { jobs: [{ n: '358', car: 'Toyota Hiace', plate: 'DXB W 79079', who: 'Desert Logistics', what: 'brakes noise' }], lines: ['[m1] 10:02 Ali: hiace caliper knocking', '[m2] 10:03 Ali: [photo] caliper', '[m3] 10:10 Manager: printer paper finished'], lang: 'ru', images: [{ type: 'image/jpeg', data: 'A'.repeat(800) }] };
    const r = await ai.group(q);
    assert.deepEqual(r.topics.map((t) => t.job), ['358', 'garage']);
    assert.deepEqual(r.topics[0].photos, ['m2']);
    const prompt = body.contents[0].parts.map((p) => p.text ?? '').join('');
    assert.match(prompt, /№358: Toyota Hiace, plate DXB W 79079/);
    assert.match(prompt, /in Russian/);
    assert.equal(body.generationConfig.mediaResolution, 'MEDIA_RESOLUTION_LOW');
    await ai.group(q);
    assert.equal(seen.length, 1);
    await assert.rejects(ai.group({ jobs: [], lines: [] }), /nothing to read/);
  });

  it('v1.14: a customer’s chat — its own question, the customer named; its jobs only, never «garage»; no job — not asked; kept', async () => {
    let body = null;
    const { f, seen } = fake([
      [
        /generateContent/,
        (url, init) => {
          body = JSON.parse(String(init.body));
          return answer({ topics: [{ job: '412', note: 'Клиент: стук справа спереди на кочках; заберёт в четверг после 18:00.', photos: ['m2'], messages: ['m1', 'm2', 'm3'] }, { job: 'garage', note: 'x', photos: [], messages: [] }, { job: '358', note: 'чужой заказ', photos: [], messages: [] }] });
        },
      ],
    ]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-c-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const q = { jobs: [{ n: '412', car: 'Nissan Patrol 2019', plate: 'DXB A 12345', who: '', what: 'noise front' }], lines: ['[m1] 10:02 Omar: knocking front right on bumps', '[m2] 10:03 Omar: [photo] here', '[m3] 10:05 Garage: ok, bring it Thursday', '[m4] 10:06 Omar: thursday after 6'], earlier: [], lang: 'ru', who: 'Omar Khalid', images: [{ type: 'image/jpeg', data: 'A'.repeat(800), label: 'm2' }] };
    const r = await ai.client(q);
    assert.deepEqual(r.topics.map((t) => t.job), ['412']);
    const prompt = body.contents[0].parts.map((p) => p.text ?? '').join('');
    assert.match(prompt, /with its customer Omar Khalid/);
    assert.match(prompt, /№412: Nissan Patrol 2019, plate DXB A 12345/);
    assert.match(prompt, /not the garage's own estimate, invoice or reminder texts/);
    assert.doesNotMatch(prompt, /work group/);
    // the photo under its message's id
    assert.ok(body.contents[0].parts.some((p) => p.text === 'Photo m2:'));
    // the same words — kept; the work group's question of the same words is another one
    await ai.client(q);
    assert.equal(seen.length, 1);
    assert.equal(ai.status().usage.today.byKind.client, 1);
    await assert.rejects(ai.client({ ...q, jobs: [] }), /nothing to read/);
  });

  it('says who chats are; a role it was not asked for is left out', async () => {
    const { f } = fake([[/generateContent/, () => answer({ chats: [{ id: 'c1', role: 'supplier', confidence: 0.9 }, { id: 'zz', role: 'customer', confidence: 1 }, { id: 'c2', role: 'boss', confidence: 1 }] })]]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-c-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const r = await ai.roles({ chats: [{ id: 'c1', name: 'Al Noor Auto Parts', texts: ['price 120'] }, { id: 'c2', name: 'Ahmed', texts: ['my car ready?'] }] });
    assert.deepEqual(r.chats, [{ id: 'c1', role: 'supplier', makes: [], confidence: 0.9 }]);
  });

  it("v0.91: a supplier makes with its role; what the garage knows goes in the question", async () => {
    let asked = '';
    const { f } = fake([
      [
        /generateContent/,
        (url, init) => {
          asked = String(init.body);
          return answer({ chats: [{ id: 'c1', role: 'supplier', makes: ['Toyota', ' Lexus ', ''], confidence: 0.8 }] });
        },
      ],
    ]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-m-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const r = await ai.roles({ chats: [{ id: 'c1', name: 'Toyota Lexus Parts', texts: ['Prado 2015 bumper?', '950'], known: 'supplier' }] });
    assert.deepEqual(r.chats, [{ id: 'c1', role: 'supplier', makes: ['Toyota', 'Lexus'], confidence: 0.8 }]);
    assert.match(asked, /known supplier/);
    assert.match(asked, /makes/);
  });

  it('v0.91.2: a chat is a short key in the question (not its long number), the answer goes back to it; who wrote each line is said', async () => {
    let asked = '';
    const { f } = fake([
      [
        /generateContent/,
        (url, init) => {
          asked = String(init.body);
          return answer({ chats: [{ id: 'c2', role: 'supplier', makes: [], confidence: 0.9 }, { id: 'c1', role: 'other', makes: [], confidence: 0.95 }, { id: '971500000001@c.us', role: 'customer', makes: [], confidence: 1 }] });
        },
      ],
    ]);
    const ai = createAi({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mg-ai-k-')), env: { GEMINI_API_KEY: 'k' }, fetchImpl: f });
    const r = await ai.roles({
      chats: [
        { id: '971500000001@c.us', name: 'Mama', texts: ['T: Did you eat?', 'G: Yes'] },
        { id: '971500000002@c.us', name: 'Mohammed', texts: ['G: Patrol 2016 gearbox mounting available?', 'T: available 350'] },
      ],
    });
    assert.deepEqual(r.chats, [
      { id: '971500000002@c.us', role: 'supplier', makes: [], confidence: 0.9 },
      { id: '971500000001@c.us', role: 'other', makes: [], confidence: 0.95 },
    ]);
    assert.doesNotMatch(asked, /971500000001/);
    assert.match(asked, /written by the garage/);
  });
});

describe('audit 27/11: a message translated, a voice message written down — neither kept', () => {
  it('translates for the manager; the same words within hours answered from memory only — never stored (v1.13)', async () => {
    const { f, seen } = fake([[/generateContent/, () => answer({ text: 'Тормозные колодки есть, 250 дирхам', from: 'ar' })]]);
    let t = Date.parse('2026-11-29T10:00:00Z');
    const put = [];
    const store = { aiCacheGet: () => undefined, aiCachePut: (k) => put.push(k) };
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f, now: () => t, store });
    const r = await ai.translate({ text: 'فحمات الفرامل موجودة 250 درهم', to: 'ru' });
    assert.equal(r.text, 'Тормозные колодки есть, 250 дирхам');
    assert.equal(r.from, 'ar');
    await ai.translate({ text: 'فحمات الفرامل موجودة 250 درهم', to: 'ru' });
    assert.equal(seen.filter((s) => s.url.includes('generateContent')).length, 1);
    assert.equal(ai.status().usage.today.saved, 1);
    // another language — another question; hours later — asked again
    await ai.translate({ text: 'فحمات الفرامل موجودة 250 درهم', to: 'en' });
    t += 7 * 3600e3;
    await ai.translate({ text: 'فحمات الفرامل موجودة 250 درهم', to: 'ru' });
    assert.equal(seen.filter((s) => s.url.includes('generateContent')).length, 3);
    assert.deepEqual(put, []);
    assert.match(seen[0].body.contents[0].parts[0].text, /into Russian/);
    await assert.rejects(ai.translate({ text: '  ' }), /no text/);
  });

  it('a voice message: heard as audio (an iPhone’s mp4 as m4a), written down and in English', async () => {
    const { f, seen } = fake([[/generateContent/, () => answer({ text: 'pads original 295, copy 150', english: '', from: 'en' })]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const data = Buffer.alloc(600, 7).toString('base64');
    const r = await ai.voice({ audio: { type: 'audio/ogg; codecs=opus', data } });
    assert.equal(r.text, 'pads original 295, copy 150');
    const parts = seen[0].body.contents[0].parts;
    assert.deepEqual(parts.slice(-2), [{ text: 'Voice message:' }, { inline_data: { mime_type: 'audio/ogg', data } }]);
    await ai.voice({ audio: { type: 'audio/mp4', data } });
    assert.equal(seen[1].body.contents[0].parts.at(-1).inline_data.mime_type, 'audio/m4a');
    await assert.rejects(ai.voice({ audio: { type: 'image/jpeg', data } }), /no voice/);
  });

  it('v1.59.2: a Tajik voice — heard again by the stronger model and its words taken; in Russian for the manager', async () => {
    const lite = { text: 'Брат, машина мантажёр шуд ё не?', clean: 'Брат, машина мантажёр шуд ё не?', english: 'Brother, is the car fixed?', russian: 'Брат, машину починили?', from: 'tg', brief: 'Готова ли машина' };
    const strong = { text: 'Брат, мошинаи ман тайёр шуд ё не?', clean: 'Брат, мошинаи ман тайёр шуд ё не?', english: 'Brother, is my car ready or not?', russian: 'Брат, моя машина готова или нет?', from: 'tg', brief: 'Спрашивает, готова ли машина' };
    const { f, seen } = fake([
      [/gemini-3\.5-flash-lite/, () => answer(lite)],
      [/gemini-3\.8-flash:/, () => answer(strong)],
    ]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const data = Buffer.alloc(600, 9).toString('base64');
    const r = await ai.voice({ audio: { type: 'audio/ogg', data }, to: 'ru' });
    assert.deepEqual([r.text, r.translated, r.from, r.by], [strong.text, strong.russian, 'tg', 'gemini-3.8-flash']);
    const asked = seen.filter((s) => s.url.includes('generateContent'));
    assert.deepEqual(asked.map((s) => /models\/([^:]+)/.exec(s.url)[1]), ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    // the same voice, the same question: Tajik's letters, the Russian words as said, «russian» by its name
    const q = asked[0].body;
    assert.match(q.contents[0].parts[0].text, /Tajik Cyrillic with its letters ғ ӣ қ ӯ ҳ ҷ/);
    assert.match(q.contents[0].parts[0].text, /Arabic in Arabic letters/);
    assert.ok(q.generationConfig.responseJsonSchema.required.includes('russian'));
    assert.equal(asked[1].body.generationConfig.thinkingConfig.thinkingLevel, 'low');
    // asked again within hours — from memory
    await ai.voice({ audio: { type: 'audio/ogg', data }, to: 'ru' });
    assert.equal(seen.filter((s) => s.url.includes('generateContent')).length, 2);
  });

  it('v1.59.2: the stronger model silent — the light one’s words stay; Russian and English heard once', async () => {
    const { f, seen } = fake([
      [/gemini-3\.5-flash-lite/, (_u, init) => answer(/Russian manager|"russian"/.test(init.body) ? { text: 'Колодки пришли, ставим?', clean: 'Колодки пришли, ставим?', english: 'The pads came, do we fit them?', russian: '', from: 'ru', brief: '' } : { text: 'Pads came', clean: 'Pads came', english: '', from: 'en', brief: '' })],
      [/gemini-3\.(8|6)-flash:/, () => json({ error: { message: 'high demand' } }, 503)],
    ]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const r = await ai.voice({ audio: { type: 'audio/ogg', data: Buffer.alloc(600, 3).toString('base64') }, to: 'ru' });
    assert.deepEqual([r.from, r.translated, r.by], ['ru', '', 'gemini-3.5-flash-lite']);
    assert.equal(seen.length, 1);
    // an English manager: no «russian» asked
    const en = await ai.voice({ audio: { type: 'audio/ogg', data: Buffer.alloc(600, 4).toString('base64') }, to: 'en' });
    assert.equal(en.translated, '');
    assert.ok(!seen[1].body.generationConfig.responseJsonSchema.required.includes('russian'));
    // Tajik, and the stronger models do not answer: the light one's words
    const tg = fake([
      [/gemini-3\.5-flash-lite/, () => answer({ text: 'Мошинаи ман тайёр шуд?', clean: 'Мошинаи ман тайёр шуд?', english: 'Is my car ready?', russian: 'Моя машина готова?', from: 'tg', brief: '' })],
      [/gemini-3\.(8|6)-flash:/, () => json({ error: { message: 'high demand' } }, 503)],
    ]);
    const ai2 = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: tg.f, hedgeMs: 5 });
    const t = await ai2.voice({ audio: { type: 'audio/ogg', data: Buffer.alloc(600, 5).toString('base64') } });
    assert.deepEqual([t.text, t.translated, t.by], ['Мошинаи ман тайёр шуд?', 'Моя машина готова?', 'gemini-3.5-flash-lite']);
    assert.ok(tg.seen.some((s) => /gemini-3\.8-flash:/.test(s.url)));
  });

  it('v1.59.2: Tajik is told by what was said or by the letters only Tajik has', () => {
    assert.equal(tajikHeard({ from: 'tg', text: 'Брат, машина готова?' }), true);
    assert.equal(tajikHeard({ from: 'fa', text: 'Мошинаи ман тайёр шуд ё не? Хабар деҳ, рӯз' }), true);
    // Uzbek Cyrillic shares ғ қ ҳ — not Tajik by them alone; Russian — never
    assert.equal(tajikHeard({ from: 'uz', text: 'Машина қачон тайёр бўлади? Ҳа, керак' }), false);
    assert.equal(tajikHeard({ from: 'ru', text: 'Колодки пришли, ставим сегодня?' }), false);
    assert.deepEqual(heardOf({ text: 'x', english: 'Is it ready?', from: 'TG' }, 'm', 'en'), { text: 'x', clean: '', translated: 'Is it ready?', english: 'Is it ready?', from: 'tg', brief: '', by: 'm' });
    assert.equal(heardOf({ text: 'x', english: 'x', from: 'en' }, 'm', 'en').translated, '');
  });

  it('a job’s lines dictated: names, numbers, kinds — cleaned; nothing said, nothing added', async () => {
    let lines = [
      { name: ' front brake pads ', qty: 1, kind: 'part', price: 0 },
      { name: 'BRAKE DISC FRONT', qty: 2.2, kind: 'part', price: 0 },
      { name: 'wheel alignment', qty: 1, kind: 'service', price: 120 },
      { name: 'x', qty: 1, kind: 'part', price: 0 },
      { name: 'BRAKE SERVICE', qty: 99, kind: 'other', price: -5 },
    ];
    const { f, seen } = fake([[/generateContent/, () => answer({ text: 'колодки передние, диски обе, развал 120', lines })]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const data = Buffer.alloc(900, 5).toString('base64');
    const r = await ai.voiceLines({ audio: { type: 'audio/mp4', data } });
    assert.deepEqual(r.lines, [
      { name: 'FRONT BRAKE PADS', qty: 1, kind: 'part', price: 0 },
      { name: 'BRAKE DISC FRONT', qty: 2, kind: 'part', price: 0 },
      { name: 'WHEEL ALIGNMENT', qty: 1, kind: 'service', price: 120 },
      { name: 'BRAKE SERVICE', qty: 20, kind: 'part', price: 0 },
    ]);
    assert.equal(seen[0].body.contents[0].parts.at(-1).inline_data.mime_type, 'audio/m4a');
    assert.doesNotMatch(seen[0].body.contents[0].parts[0].text, /BRAKE|FILTER|OIL/);
    lines = [];
    assert.deepEqual((await ai.voiceLines({ audio: { type: 'audio/webm', data } })).lines, []);
    await assert.rejects(ai.voiceLines({ audio: { type: 'image/png', data } }), /no voice/);
  });

  it('v1.55: the complaint said in Russian — written for the job card in English, a point a line; typed Russian too; not kept', async () => {
    const { f, seen } = fake([
      [/generateContent/, () => answer({ text: 'стучит спереди справа на кочках, и кондиционер плохо холодит', english: '- Knocking from the front right over bumps.\n\n2. The A/C is not cooling well.', from: 'ru' })],
    ]);
    const put = [];
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f, store: { aiCacheGet: () => undefined, aiCachePut: (k) => put.push(k) } });
    const data = Buffer.alloc(900, 9).toString('base64');
    const r = await ai.complaint({ audio: { type: 'audio/mp4', data }, car: 'Toyota Camry 2018' });
    assert.equal(r.english, 'Knocking from the front right over bumps.\nThe A/C is not cooling well.');
    assert.equal(r.from, 'ru');
    const parts = seen[0].body.contents[0].parts;
    assert.match(parts[0].text, /says aloud what a customer complains of about their Toyota Camry 2018[\s\S]*nothing added/);
    assert.equal(parts.at(-1).inline_data.mime_type, 'audio/m4a');
    // the same recording again — one question; typed Russian — asked as words
    await ai.complaint({ audio: { type: 'audio/mp4', data }, car: 'Toyota Camry 2018' });
    assert.equal(seen.length, 1);
    await ai.complaint({ text: 'Стучит спереди', car: '' });
    assert.match(seen[1].body.contents[0].parts[0].text, /typed what a customer complains of[\s\S]*Typed:\nСтучит спереди/);
    assert.equal(seen[1].body.contents[0].parts.length, 1);
    assert.deepEqual(put, []);
    await assert.rejects(ai.complaint({ audio: { type: 'image/png', data } }), /no voice/);
  });

  it('v1.55: a VIN off its photo — two stronger models, each on its own; their characters as a VIN has them; kept only when both read it', async () => {
    let down = false;
    const { f, seen } = fake([
      [/gemini-3\.8-flash:/, () => answer({ vin: 'jtmhv05j0o4123456', unsure: [12, 40, 12], year: 2016, confidence: 0.93 })],
      [/gemini-3\.6-flash:/, () => (down ? json({ error: { message: 'busy' } }, 503) : answer({ vin: 'JTMHV05J004123456', unsure: [], year: 2016, confidence: 0.97 }))],
      [/generateContent/, () => answer({ vin: 'short', unsure: [], year: 0, confidence: 0.2 })],
    ]);
    const put = [];
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f, store: { aiCacheGet: () => undefined, aiCachePut: (k) => put.push(k) } });
    const data = Buffer.alloc(2000, 4).toString('base64');
    const r = await ai.vinPhoto({ image: { type: 'image/jpeg', data }, kind: 'card' });
    assert.deepEqual(
      r.reads.map((x) => [x.model, x.vin, x.unsure, x.year]).sort(),
      [
        ['gemini-3.6-flash', 'JTMHV05J004123456', [], 2016],
        ['gemini-3.8-flash', 'JTMHV05J004123456', [12], 2016],
      ],
    );
    assert.match(seen[0].body.contents[0].parts[0].text, /registration card \(Mulkiya\)[\s\S]*never has I, O or Q[\s\S]*nothing else from the photo/);
    assert.equal(seen[0].body.generationConfig.mediaResolution, undefined);
    assert.equal(put.length, 1);
    assert.match(put[0], /^vinphoto:1:c:[0-9a-f]{64}$/);
    // the same photo again — no question
    const n = seen.length;
    await ai.vinPhoto({ image: { type: 'image/jpeg', data }, kind: 'card' });
    assert.equal(seen.length, n);
    // a plate: no year asked; one model down — one reading, not kept
    down = true;
    const plate = await ai.vinPhoto({ image: { type: 'image/jpeg', data: Buffer.alloc(2000, 6).toString('base64') }, kind: 'plate' });
    assert.equal(plate.reads.length, 1);
    assert.equal(plate.reads[0].year, 0);
    assert.match(seen.at(-1).body.contents[0].parts[0].text, /VIN plate or sticker/);
    assert.equal(put.length, 1);
    await assert.rejects(ai.vinPhoto({ image: { type: 'text/plain', data } }), /no picture/);
  });

  it('v1.99: a car’s plate off its check-in photo — two stronger models, each on its own; cleaned to a plate; kept only when both read it', async () => {
    let down = false;
    let both = false;
    const { f, seen } = fake([
      [/gemini-3\.8-flash:/, () => (both ? json({ error: { message: 'busy' } }, 503) : answer({ seen: true, emirate: 'Dubai', code: 'k ', number: '73 846', unsure: [2, 9, 2], confidence: 0.9 }))],
      [/gemini-3\.6-flash:/, () => (down ? json({ error: { message: 'busy' } }, 503) : answer({ seen: true, emirate: 'DXB', code: 'K', number: '73846', unsure: [], confidence: 0.97 }))],
      [/flash-lite:/, () => answer({ seen: false, emirate: 'SHJ', code: '3', number: '', unsure: [], confidence: 0.4 })],
    ]);
    const put = [];
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f, store: { aiCacheGet: () => undefined, aiCachePut: (k) => put.push(k) } });
    const data = Buffer.alloc(2000, 7).toString('base64');
    const r = await ai.plate({ image: { type: 'image/jpeg', data } });
    assert.deepEqual(
      r.reads.map((x) => [x.model, x.emirate, x.code, x.number, x.unsure]).sort(),
      [
        ['gemini-3.6-flash', 'DXB', 'K', '73846', []],
        ['gemini-3.8-flash', 'DXB', 'K', '73846', [2]],
      ],
    );
    const text = seen[0].body.contents[0].parts[0].text;
    assert.match(text, /number plate of THE car[\s\S]*DUBAI دبي[\s\S]*white on red[\s\S]*never completed by guess/);
    // no plate given as an example (a model gives an example back)
    assert.doesNotMatch(text, /\b[A-Z]{1,2} ?\d{3,5}\b/);
    assert.equal(put.length, 1);
    assert.match(put[0], /^plate:1:[0-9a-f]{64}$/);
    // the same photo again — no question
    const n = seen.length;
    await ai.plate({ image: { type: 'image/jpeg', data } });
    assert.equal(seen.length, n);
    // one model down — one reading, not kept
    down = true;
    const one = await ai.plate({ image: { type: 'image/jpeg', data: Buffer.alloc(2000, 8).toString('base64') } });
    assert.deepEqual(one.reads.map((x) => x.model), ['gemini-3.8-flash']);
    assert.equal(put.length, 1);
    // both down — the rest in turn: a model that saw no plate — no plate (nothing of what it half-read)
    both = true;
    const none = await ai.plate({ image: { type: 'image/jpeg', data: Buffer.alloc(2000, 9).toString('base64') } });
    assert.deepEqual(none.reads.map((x) => [x.number, x.code, x.emirate]), [['', '', '']]);
    assert.equal(put.length, 1);
    await assert.rejects(ai.plate({ image: { type: 'text/plain', data } }), /no picture/);
  });

  it('v1.99.1: the plate by the button — one stronger model (the other when it is busy), never a light one; kept by the photo', async () => {
    let busy = false;
    const { f, seen } = fake([
      [/gemini-3\.6-flash:/, () => (busy ? json({ error: { message: 'busy' } }, 503) : answer({ seen: true, emirate: 'DXB', code: 'K', number: '73846', unsure: [], confidence: 0.97 }))],
      [/gemini-3\.8-flash:/, () => answer({ seen: true, emirate: 'DXB', code: 'K', number: '73846', unsure: [1], confidence: 0.8 })],
      [/flash-lite:/, () => answer({ seen: true, emirate: 'DXB', code: 'X', number: '1', unsure: [], confidence: 1 })],
    ]);
    const put = [];
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f, store: { aiCacheGet: () => undefined, aiCachePut: (k) => put.push(k) } });
    const data = Buffer.alloc(2000, 5).toString('base64');
    const r = await ai.plate({ image: { type: 'image/jpeg', data }, one: true });
    assert.deepEqual(r.reads.map((x) => [x.model, x.code, x.number]), [['gemini-3.6-flash', 'K', '73846']]);
    assert.equal(seen.length, 1);
    assert.match(put[0], /^plate1:1:[0-9a-f]{64}$/);
    // the same photo again — no question
    await ai.plate({ image: { type: 'image/jpeg', data }, one: true });
    assert.equal(seen.length, 1);
    // the first busy — the second; the light ones are never asked
    busy = true;
    const two = await ai.plate({ image: { type: 'image/jpeg', data: Buffer.alloc(2000, 6).toString('base64') }, one: true });
    assert.deepEqual(two.reads.map((x) => [x.model, x.unsure]), [['gemini-3.8-flash', [1]]]);
    assert.ok(!seen.some((s) => /flash-lite/.test(s.url)));
  });

  it('a supplier’s picture written down as lines; a customer’s payment proof — what is printed; neither kept', async () => {
    const { f, seen } = fake([
      [/generateContent/, (_u, init) => (/payment's proof/.test(JSON.parse(init.body).contents[0].parts[0].text)
        ? answer({ isPayment: true, amount: 1250, currency: 'AED', date: '2026-11-27', reference: 'FT2611270042', bank: 'Emirates NBD', confidence: 0.92 })
        : answer({ text: '1. brake pads original 180\n2. disc copy 95' }))],
    ]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const data = Buffer.alloc(900, 3).toString('base64');
    const r = await ai.pictureText({ image: { type: 'image/jpeg', data } });
    assert.equal(r.text, '1. brake pads original 180\n2. disc copy 95');
    const parts = seen.at(-1).body.contents[0].parts;
    assert.deepEqual(parts.slice(-2), [{ text: 'Picture 1:' }, { inline_data: { mime_type: 'image/jpeg', data } }]);
    // v1.13: plain lines asked (no JSON to be cut short); the same picture again — from memory
    assert.equal(seen.at(-1).body.generationConfig.responseMimeType, undefined);
    await ai.pictureText({ image: { type: 'image/jpeg', data } });
    assert.equal(seen.filter((s) => s.url.includes('generateContent')).length, 1);
    const p = await ai.payment({ image: { type: 'image/png', data } });
    assert.equal(p.isPayment, true);
    assert.equal(p.amount, 1250);
    assert.equal(p.reference, 'FT2611270042');
    await assert.rejects(ai.payment({ image: { type: 'audio/ogg', data } }), /no picture/);
    await ai.pictureText({ image: { type: 'application/pdf', data } });
    assert.equal(seen.at(-1).body.contents[0].parts.at(-1).inline_data.mime_type, 'application/pdf');
    assert.equal(seen.filter((s) => s.url.includes('generateContent')).length, 3);
    await assert.rejects(ai.payment({ image: { type: 'application/pdf', data } }), /no picture/);
    await assert.rejects(ai.pictureText({ image: { type: 'image/jpeg', data: 'x' } }), /no picture/);
  });
});

describe('v1.13: a supplier’s picture as plain lines', () => {
  it('takes the lines, says nothing for «NONE», keeps what a list cut short read', () => {
    assert.equal(pictureLines('1. brake pads original 180\n2. disc copy 95\n'), '1. brake pads original 180\n2. disc copy 95');
    assert.equal(pictureLines('NONE'), '');
    assert.equal(pictureLines('"none".'), '');
    assert.equal(pictureLines('no prices here'), '');
    assert.equal(pictureLines('```\n1. pads 180\n```'), '1. pads 180');
    assert.equal(pictureLines('{"text":"1. pads 180"}'), '1. pads 180');
    assert.equal(pictureLines('1. pads 180\n2. disc 95\n3. sho'), '1. pads 180\n2. disc 95\n3. sho');
  });

  it('a long invoice may take a long answer; a small question keeps the small limit', async () => {
    const { f, seen } = fake([[/generateContent/, (_u, init) => (/invoice or receipt/.test(JSON.parse(init.body).contents[0].parts[0].text) ? answer({ isReceipt: true, kind: 'parts', dateText: '', date: '', items: [], total: 1, confidence: 0.9 }) : answer({ fixed: 'x', english: 'X', isPart: true, kind: 'part', kindSure: 1, confidence: 1 }))]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    await ai.receipt({ image: { type: 'image/jpeg', data: Buffer.alloc(2000, 9).toString('base64') } });
    await ai.partName({ name: 'brake pads v113' });
    assert.equal(seen[0].body.generationConfig.maxOutputTokens, 8192);
    assert.equal(seen[1].body.generationConfig.maxOutputTokens, 2048);
  });

  it('v1.133: the parts — questions only for the lines asked, the same car asked once; a story stands on records that are there', async () => {
    let n = 0;
    const { f } = fake([[/generateContent/, (_u, init) => {
      n += 1;
      const said = JSON.stringify(JSON.parse(init.body));
      if (/"causes"/.test(said)) return answer({ text: 'The request changed.', causes: [{ cause: 'A', events: [2, 99] }, { cause: 'B', events: [77] }] });
      return answer({ lines: [{ n: 1, note: 'two places', questions: [{ k: 'end', label: 'Front or rear?', kind: 'pick', role: 'spot', need: true, options: [{ label: 'FRONT', where: '' }, { label: 'REAR', where: '' }] }] }, { n: 1, note: 'again', questions: [] }, { n: 9, note: 'nobody asked', questions: [] }] });
    }]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const ask = { car: 'Hyundai Sonata 2016', lines: [{ name: 'MAIN SEAL', qty: 1 }] };
    const r = await ai.partClarify(ask);
    assert.deepEqual(r.lines.map((l) => [l.n, l.questions.length]), [[1, 1]]);
    await ai.partClarify(ask);
    assert.equal(n, 1);
    await assert.rejects(ai.partClarify({ lines: [] }), /no parts/);
    const story = await ai.partStory({ car: 'x', events: [{ n: 1, what: 'requested' }, { n: 2, what: 'corrected' }] });
    assert.deepEqual(story.causes, [{ cause: 'A', events: [2] }]);
  });

  it('v1.133: words in the mechanic’s language — one missing, none is taken; a voice with nothing said has no parts', async () => {
    const { f } = fake([[/generateContent/, (_u, init) => (/inlineData|inline_data/.test(init.body) ? answer({ text: '…', lang: 'hi', english: 'x', parts: [{ name: 'seal', qty: 1, note: '' }] }) : answer({ words: ['один'] }))]]);
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    assert.deepEqual((await ai.partWords({ lang: 'ru', words: ['one'] })).words, ['один']);
    await assert.rejects(ai.partWords({ lang: 'ru', words: ['one', 'two'] }), /another number/);
    await assert.rejects(ai.partWords({ lang: 'xx', words: ['one'] }), /no words/);
    const heard = await ai.partVoice({ audio: { type: 'audio/webm', data: Buffer.alloc(900, 3).toString('base64') } });
    assert.equal(heard.text, '');
    assert.deepEqual(heard.parts, []);
  });
});
