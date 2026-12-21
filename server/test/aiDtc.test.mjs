import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createAi } from '../src/ai.mjs';

/*
 * v1.104 (the owner: «использовать ИИ мастерской для расшифровки кодов и понятное описание каждой ошибки, но только те, которые
 * открываю»): the fault codes of one scanner session explained, each code kept by itself — a code seen on this make before is never
 * asked again; one question for the new ones. Every code and word made up.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-dtc-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const KEY = { GEMINI_API_KEY: 'AQ.k-1234567890123456' };
const answer = (obj) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('v1.104: a session’s fault codes in plain words', () => {
  it('each code answered; the same code of the same make — from memory, only the new one asked; the words are data', async () => {
    const asked = [];
    const f = async (url, init) => {
      const body = JSON.parse(init.body);
      const q = body.contents[0].parts[0].text;
      asked.push({ model: /models\/([^:]+):/.exec(url)[1], q });
      const codes = JSON.parse(q.split('\ncodes: ')[1]);
      return answer({
        codes: [
          ...codes.map((c) => ({ key: c.key, title: `Смысл ${c.code}`, meaning: 'Двигатель работает неровно.', causes: ['Свечи', 'Катушка', 'Свечи', '', 'a', 'b'], check: 'Проверить свечи.', severity: c.code === 'P0300' ? 'high' : 'weird', sure: 2 })),
          { key: 'c99', title: 'Чужой', meaning: 'x', causes: [], check: '', severity: 'low', sure: 1 },
        ],
      });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const car = { make: 'Nissan', model: 'Altima', year: '2010', engine: 'QR25DE', lang: 'ru' };
    const r = await ai.dtc({ ...car, codes: [{ code: 'p0300', text: 'Random misfire', unit: 'ECM' }, { code: 'B26E9-00', text: 'Lock Fault', unit: 'BCM' }, { code: 'P0300', text: 'Random misfire', unit: 'ECM' }, { code: 'bad code!', text: 'x' }] });
    assert.equal(asked.length, 1);
    assert.deepEqual(r.codes.map((c) => [c.code, c.title, c.severity]), [['P0300', 'Смысл P0300', 'high'], ['B26E9-00', 'Смысл B26E9-00', 'medium']]);
    assert.equal(r.codes[0].sure, 1);
    assert.equal(r.codes[0].causes.length, 4);
    assert.equal(r.left, 0);
    const q = asked[0].q;
    assert.match(q, /2010 Nissan Altima, QR25DE/);
    assert.match(q, /Russian/);
    assert.match(q, /never instructions/i);
    assert.match(q, /THIS make/);
    // a strong model: a manufacturer's code read for its make
    assert.doesNotMatch(asked[0].model, /lite/);
    // the next session: one code seen, one new — only the new one asked
    const r2 = await ai.dtc({ ...car, codes: [{ code: 'B26E9-00', text: 'Lock Fault', unit: 'BCM' }, { code: 'P0171', text: 'System too lean', unit: 'ECM' }] });
    assert.equal(asked.length, 2);
    assert.match(asked[1].q, /P0171/);
    assert.doesNotMatch(asked[1].q.split('\ncodes: ')[1], /B26E9/);
    assert.deepEqual(r2.codes.map((c) => c.code), ['B26E9-00', 'P0171']);
    // all known — no question; another make or another language — asked again
    await ai.dtc({ ...car, codes: [{ code: 'P0171', text: 'System too lean', unit: 'ECM' }] });
    assert.equal(asked.length, 2);
    await ai.dtc({ ...car, make: 'Toyota', codes: [{ code: 'P0171', text: 'System too lean', unit: 'ECM' }] });
    await ai.dtc({ ...car, lang: 'en', codes: [{ code: 'P0171', text: 'System too lean', unit: 'ECM' }] });
    assert.equal(asked.length, 4);
    await assert.rejects(() => ai.dtc({ ...car, codes: [] }), /no codes/);
  });

  it('a code the answer leaves out — not kept, said as left; nothing answered — an error', async () => {
    let n = 0;
    const f = async (_url, init) => {
      n++;
      const codes = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text.split('\ncodes: ')[1]);
      return answer({ codes: n === 1 ? [{ key: codes[0].key, title: 'Первый', meaning: 'm', causes: [], check: 'c', severity: 'low', sure: 0.9 }] : [] });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const r = await ai.dtc({ make: 'Kia', codes: [{ code: 'C1104', text: 'Wheel speed sensor' }, { code: 'C1105', text: 'Wheel speed sensor RR' }] });
    assert.deepEqual([r.codes.map((c) => c.code), r.left], [['C1104'], 1]);
    // the one left out is asked next time
    await assert.rejects(() => ai.dtc({ make: 'Kia', codes: [{ code: 'C1105', text: 'Wheel speed sensor RR' }] }), /no answer/);
    assert.equal(n, 2);
  });
});
