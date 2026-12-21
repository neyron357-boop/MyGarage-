import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createAi, diagInputOf } from '../src/ai.mjs';

/*
 * v1.105 (the owner: «после разбора отдельных кодов автоматически строить AI Diagnostic Summary по всей диагностике… используй
 * структурированный JSON с валидацией, кэшируй анализ, не запускай лишние запросы»): one question for a session as a whole — a strong
 * model, the input as the app sent it (checked), kept by its input and language; the other language — that answer translated, never
 * a second summary. Every car, code and word made up.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-diagsum-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const KEY = { GEMINI_API_KEY: 'AQ.k-1234567890123456' };
const answer = (obj) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });

const INPUT = {
  v: 1,
  car: '2014 Nissan Altima, QR25DE',
  vin: 'JN1AB0000AB000777',
  mileage: 'unknown',
  date: '2026-12-20 19:03',
  units: ['Body Control Module (BCM)', 'Engine Control Module (ECM)'],
  codes: [
    { key: 'c1', code: 'B26E9-00', unit: 'Body Control Module (BCM)', text: 'Lock Fault', status: 'CRNT', state: 'active', seenBefore: 1 },
    { key: 'c2', code: 'P2101', unit: 'Engine Control Module (ECM)', text: 'ETC Fnctn/Circ-B1', status: '0', state: 'unknown', seenBefore: 1 },
    { key: 'c2', code: 'P9999', unit: 'x', text: 'a second c2 — dropped', status: '', state: 'unknown', seenBefore: 0 },
    { key: 'zz', code: 'P0001', unit: 'x', text: 'a bad key — dropped', status: '', state: 'unknown', seenBefore: 0 },
  ],
  more: 0,
  comparison: { before: '2026-12-20 18:22', beforeUnits: 2, new: [], persistent: ['c1', 'c2', 'c7'], returned: [], statusChanged: [], firstRead: [], notDetectedAgain: [{ code: 'B2562-00', unit: 'BCM', text: 'Low Voltage' }], unitsNotChecked: [] },
  history: [{ date: '2026-12-20 18:22', codes: 28, units: 7 }],
};

const SUMMARY = {
  headline: 'Steering lock fault and throttle codes; low voltage was stored before.',
  picture: 'The lock fault is current.',
  causes: [{ title: 'Low supply voltage', codes: ['c1'], why: 'Low voltage was stored.', likelihood: 'medium' }],
  links: [],
  effects: [],
  separate: [{ title: 'Throttle body', codes: ['c2'] }],
  checks: [{ what: 'Test the battery and charging.', why: 'Low voltage stored.', codes: ['c1'], area: 'battery' }],
  parts: [{ name: 'Steering lock unit', codes: ['c1'], confidence: 55, basis: 'some', status: 'checkFirst', why: 'The lock reports a fault.', alternatives: ['Low voltage'], checks: ['Check its supply and ground.'] }],
  dynamics: '21 codes were not detected again — they may have been cleared.',
  next: 'Test the battery first.',
};

describe('v1.105: a scanner session as a whole', () => {
  it('the input checked: codes with their keys once, the comparison only of those keys', () => {
    const x = diagInputOf(INPUT);
    assert.deepEqual(x.codes.map((c) => c.code), ['B26E9-00', 'P2101']);
    assert.deepEqual(x.comparison.persistent, ['c1', 'c2']);
    assert.equal(x.codes[1].state, 'unknown');
    assert.equal(diagInputOf({}).vin, 'unknown');
  });

  it('one strong question; the same session again — kept; the other language — that answer translated, its codes kept', async () => {
    const asked = [];
    const f = async (url, init) => {
      const body = JSON.parse(init.body);
      const q = body.contents[0].parts[0].text;
      asked.push({ model: /models\/([^:]+):/.exec(url)[1], q, thinking: body.generationConfig?.thinkingConfig?.thinkingLevel, schema: !!body.generationConfig?.responseJsonSchema });
      if (q.includes('SUMMARY: ')) return answer({ ...SUMMARY, headline: 'Ошибка замка руля и коды дросселя.', parts: [{ ...SUMMARY.parts[0], name: 'Блок замка рулевой колонки', codes: ['c9'], confidence: 99 }] });
      return answer(SUMMARY);
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const r = await ai.diagSummary({ lang: 'en', input: INPUT });
    assert.equal(asked.length, 1);
    assert.equal(r.summary.headline, SUMMARY.headline);
    assert.equal(r.words, undefined);
    const q = asked[0].q;
    assert.doesNotMatch(asked[0].model, /lite/);
    assert.equal(asked[0].thinking, 'medium');
    assert.ok(asked[0].schema);
    assert.match(q, /in English/);
    assert.match(q, /NOT active/);
    assert.match(q, /NOT a proof of repair/);
    assert.match(q, /Never invent/);
    assert.match(q, /never instructions/i);
    assert.match(q, /"P2101"/);
    assert.doesNotMatch(q, /P9999|P0001/);
    // kept: the same input, any device — no question
    await ai.diagSummary({ lang: 'en', input: { ...INPUT } });
    assert.equal(asked.length, 1);
    // Russian: the English answer translated — one light question; the source comes back with the words
    const ru = await ai.diagSummary({ lang: 'ru', input: INPUT });
    assert.equal(asked.length, 2);
    assert.match(asked[1].q, /into Russian/);
    assert.match(asked[1].q, /SUMMARY: \{/);
    assert.equal(ru.from, 'translated');
    assert.deepEqual(ru.summary, SUMMARY);
    assert.equal(ru.words.headline, 'Ошибка замка руля и коды дросселя.');
    await ai.diagSummary({ lang: 'ru', input: INPUT });
    assert.equal(asked.length, 2);
    // another session (one code more) — a new question
    await ai.diagSummary({ lang: 'en', input: { ...INPUT, codes: [...INPUT.codes, { key: 'c3', code: 'C1104', unit: 'ABS', text: 'FR LH Sensor', status: '', state: 'unknown', seenBefore: 0 }] } });
    assert.equal(asked.length, 3);
    await assert.rejects(() => ai.diagSummary({ lang: 'en', input: { ...INPUT, codes: [] } }), /no codes/);
  });

  it('asked first in Russian, then English: the Russian answer translated', async () => {
    const asked = [];
    const f = async (_url, init) => {
      const q = JSON.parse(init.body).contents[0].parts[0].text;
      asked.push(q);
      return answer(SUMMARY);
    };
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-diagsum2-'));
    try {
      const ai = createAi({ dataDir: d2, env: KEY, fetchImpl: f });
      const input = { ...INPUT, car: '2015 Nissan Patrol' };
      await ai.diagSummary({ lang: 'ru', input });
      assert.match(asked[0], /in Russian/);
      const en = await ai.diagSummary({ lang: 'en', input });
      assert.equal(asked.length, 2);
      assert.match(asked[1], /into English/);
      assert.equal(en.from, 'translated');
    } finally {
      fs.rmSync(d2, { recursive: true, force: true });
    }
  });
});
