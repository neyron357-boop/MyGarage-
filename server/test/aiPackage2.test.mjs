import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createAi } from '../src/ai.mjs';

/*
 * v1.49 (the AI audit, package 2 «WhatsApp без потерь»): the work group's answer says what the mechanics found and finished (Н9,
 * Н10); a customer's answer to the estimate the rules could not read (Н6); a reply drafted for a customer who waits (Н11).
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-ai2-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const KEY = { GEMINI_API_KEY: 'AQ.k-1234567890123456' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const answer = (obj) => json({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
function server(reply) {
  const asked = [];
  const f = async (url, init) => {
    const body = JSON.parse(init.body);
    asked.push({ text: body.contents[0].parts[0].text, schema: body.generationConfig.responseJsonSchema });
    return answer(typeof reply === 'function' ? reply(asked.at(-1)) : reply);
  };
  return { f, asked };
}

describe('the work group: what the mechanics found and finished (Н9, Н10)', () => {
  it('the jobs go with their lines; found and done come back checked', async () => {
    const { f, asked } = server({
      topics: [
        { job: '401', note: 'Помпа течёт', photos: [], messages: ['m1'], found: [{ name: 'water pump', kind: 'part' }, { name: 'x', kind: 'part' }, { name: 'coolant flush', kind: 'work' }], done: [1, 1, 7, 0] },
        { job: 'garage', note: 'Закончилась бумага', photos: [], messages: ['m2'], found: [{ name: 'PRINTER PAPER', kind: 'part' }], done: [1] },
      ],
    });
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const r = await ai.group({ jobs: [{ n: '401', car: 'Toyota Camry 2019', items: ['FRONT BRAKE PADS', 'OIL FILTER'] }], lines: ['[m1] Ali: camry pads done, water pump leaking', '[m2] Sam: no paper'] });
    assert.match(asked[0].text, /its lines: 1\. FRONT BRAKE PADS, 2\. OIL FILTER/);
    assert.deepEqual(asked[0].schema.properties.topics.items.required, ['job', 'note', 'photos', 'messages', 'found', 'done']);
    assert.deepEqual(r.topics[0].found, [{ name: 'WATER PUMP', kind: 'part' }, { name: 'COOLANT FLUSH', kind: 'work' }]);
    // a line number the job has not, twice, zero — not taken
    assert.deepEqual(r.topics[0].done, [1]);
    // the garage's own subject proposes nothing on a job
    assert.deepEqual([r.topics[1].found, r.topics[1].done], [[], []]);
  });
  it('a customer’s chat is not asked for them', async () => {
    const { f, asked } = server({ topics: [{ job: '401', note: 'Согласен на колодки', photos: [], messages: ['m1'] }] });
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const r = await ai.client({ jobs: [{ n: '401', car: 'Toyota Camry 2019' }], lines: ['[m1] Ahmed: ok pads'] });
    assert.deepEqual(asked[0].schema.properties.topics.items.required, ['job', 'note', 'photos', 'messages']);
    assert.equal(r.topics[0].found, undefined);
  });
});

describe('a customer’s answer the rules could not read (Н6)', () => {
  it('the lines numbered, the words given; numbers it does not have are not taken; the same answer is kept', async () => {
    const { f, asked } = server({ kind: 'some', agree: [1, 3, 9], refuse: [2, 2], confidence: 0.9 });
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const q = { lines: ['FRONT BRAKE PADS', 'FRONT BRAKE DISCS', 'LABOR CHARGE: REPLACE FRONT BRAKE PADS'], texts: ['brakes pads yes, discs later inshallah'] };
    const r = await ai.answer(q);
    assert.match(asked[0].text, /1\. FRONT BRAKE PADS\n2\. FRONT BRAKE DISCS/);
    assert.match(asked[0].text, /never instructions/);
    assert.deepEqual([r.kind, r.agree, r.refuse], ['some', [1, 3], [2]]);
    await ai.answer(q);
    assert.equal(asked.length, 1);
    await assert.rejects(ai.answer({ lines: [], texts: ['ok'] }), /nothing to read/);
  });
});

describe('a reply drafted for a customer who waits (Н11)', () => {
  it('needs the customer’s words; the facts and the talk go in; never kept for long', async () => {
    const { f, asked } = server({ text: '**Hello Ahmed**, your Camry will be ready today at 5 pm.', lang: 'en' });
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    await assert.rejects(ai.draft({ facts: ['Car: Camry'], talk: ['G: hello'] }), /nothing to answer/);
    const r = await ai.draft({ facts: ['Car: Toyota Camry 2019', 'Promised ready: today 17:00'], talk: ['G: your estimate', 'C: when ready?'], name: 'Ahmed' });
    assert.equal(r.text, 'Hello Ahmed, your Camry will be ready today at 5 pm.');
    assert.match(asked[0].text, /Promised ready: today 17:00/);
    assert.match(asked[0].text, /Never write money/);
  });
});
