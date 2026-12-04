import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createAi, paperProven, RECEIPT_MODELS } from '../src/ai.mjs';

/*
 * v1.50 (the owner: «глубокая оптимизация расходов токенов ии мастерской, максимальная экономия без урезания качества»): a
 * paper is read by a light model first and kept only when it proves itself; anything else — the strong model, as before.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-ai-save-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const KEY = { GEMINI_API_KEY: 'AQ.k-1234567890123456' };
const TODAY = '2026-12-04';
const answer = (obj) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });

/** A paper that adds up: two lines, before VAT, VAT, total. */
const PAPER = {
  isReceipt: true,
  vendor: 'AL NOOR AUTO SPARE PARTS',
  kind: 'parts',
  dateText: '02/12/2026',
  date: '2026-12-02',
  dateSure: true,
  items: [
    { name: 'CAMRY FRT BRK PAD G', part: 'FRONT BRAKE PADS', qty: 2, unitPrice: 80, total: 160 },
    { name: 'OIL FILTER', part: 'OIL FILTER', qty: 1, unitPrice: 40, total: 40 },
  ],
  subtotal: '200',
  vat: '10',
  total: 210,
  confidence: 0.9,
};
const image = { type: 'image/jpeg', data: 'A'.repeat(2000) };

describe('a paper that proves itself (paperProven)', () => {
  it('the sums add up, the date is printed and sure', () => {
    assert.equal(paperProven(PAPER, TODAY), true);
    // lines with VAT in them adding up to the total; no subtotal printed, VAT on top of the lines
    assert.equal(paperProven({ ...PAPER, subtotal: '', vat: '', items: [{ name: 'A', qty: 1, unitPrice: 210, total: 210 }] }, TODAY), true);
    assert.equal(paperProven({ ...PAPER, subtotal: '', vat: '10' }, TODAY), true);
    assert.equal(paperProven({ ...PAPER, subtotal: '', vat: '' }, TODAY), true);
  });
  it('a digit misread breaks it', () => {
    // the total read 240 for 210
    assert.equal(paperProven({ ...PAPER, total: 240 }, TODAY), false);
    // a line's price read 60 for 80 (its total still 160)
    assert.equal(paperProven({ ...PAPER, items: [{ ...PAPER.items[0], unitPrice: 60 }, PAPER.items[1]] }, TODAY), false);
    // a line's total read 100 for 160 — the lines no longer make the subtotal
    assert.equal(paperProven({ ...PAPER, items: [{ ...PAPER.items[0], unitPrice: 50, total: 100 }, PAPER.items[1]] }, TODAY), false);
    // the subtotal and the total agree, the VAT read 15
    assert.equal(paperProven({ ...PAPER, vat: '15' }, TODAY), false);
    // no VAT printed and a total that is neither the subtotal nor it with 5 %
    assert.equal(paperProven({ ...PAPER, vat: '', total: 250 }, TODAY), false);
  });
  it('a date not sure, not printed, after today or not a day — not proven', () => {
    assert.equal(paperProven({ ...PAPER, dateSure: false }, TODAY), false);
    assert.equal(paperProven({ ...PAPER, dateText: '' }, TODAY), false);
    assert.equal(paperProven({ ...PAPER, date: '2026-12-05' }, TODAY), false);
    assert.equal(paperProven({ ...PAPER, date: '2026-02-30' }, TODAY), false);
  });
  it('no seller, no lines, a line without its total, not a paper — not proven', () => {
    assert.equal(paperProven({ ...PAPER, vendor: ' ' }, TODAY), false);
    assert.equal(paperProven({ ...PAPER, items: [] }, TODAY), false);
    assert.equal(paperProven({ ...PAPER, items: [{ name: 'A' }, ...PAPER.items] }, TODAY), false);
    assert.equal(paperProven({ ...PAPER, isReceipt: false }, TODAY), false);
    assert.equal(paperProven(undefined, TODAY), false);
  });
  it('a discount line the sums do not show — not proven (the strong model reads it)', () => {
    assert.equal(paperProven({ ...PAPER, items: [...PAPER.items, { name: 'DISCOUNT', total: 20 }] }, TODAY), false);
  });
});

describe('an expense receipt read cheaply first (light)', () => {
  const now = () => Date.parse('2026-12-04T08:00:00Z');
  it('proven by the light model — the strong one is not asked', async () => {
    const asked = [];
    const f = async (url) => {
      asked.push(url.split('/models/')[1].split(':')[0]);
      return answer(PAPER);
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f, now });
    const r = await ai.receipt({ image: { ...image, data: 'B'.repeat(2000) }, light: true });
    assert.equal(asked.length, 1);
    assert.match(asked[0], /lite/);
    assert.equal(r.total, 210);
    assert.equal(r.by, asked[0]);
  });
  it('not proven — the strong model reads it, and its reading is the answer', async () => {
    const asked = [];
    const f = async (url) => {
      const model = url.split('/models/')[1].split(':')[0];
      asked.push(model);
      return answer(/lite/.test(model) ? { ...PAPER, total: 240 } : PAPER);
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f, now });
    const r = await ai.receipt({ image: { ...image, data: 'C'.repeat(2000) }, light: true });
    assert.deepEqual(asked.length, 2);
    assert.equal(asked[1], RECEIPT_MODELS[0]);
    assert.equal(r.total, 210);
    assert.equal(r.by, RECEIPT_MODELS[0]);
  });
  it('the light models silent — the strong one reads it', async () => {
    const asked = [];
    const f = async (url) => {
      const model = url.split('/models/')[1].split(':')[0];
      asked.push(model);
      if (/lite/.test(model)) return new Response('{"error":{"message":"busy"}}', { status: 503 });
      return answer(PAPER);
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f, now });
    const r = await ai.receipt({ image: { ...image, data: 'D'.repeat(2000) }, light: true });
    assert.equal(r.by, RECEIPT_MODELS[0]);
    assert.equal(asked.at(-1), RECEIPT_MODELS[0]);
  });
  it('a supplier’s paper (no light) — the strong model only, as before', async () => {
    const asked = [];
    const f = async (url) => {
      asked.push(url.split('/models/')[1].split(':')[0]);
      return answer(PAPER);
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f, now });
    await ai.receipt({ image: { ...image, data: 'F'.repeat(2000) } });
    assert.deepEqual(asked, [RECEIPT_MODELS[0]]);
    // the same picture asked light — its own reading (a supplier’s paper never gets the light one’s from the cache)
    await ai.receipt({ image: { ...image, data: 'F'.repeat(2000) }, light: true });
    assert.equal(asked.length, 2);
    assert.match(asked[1], /lite/);
  });
  it('one model checked on its own (`only`) — one reading, as before', async () => {
    const asked = [];
    const f = async (url) => {
      asked.push(url);
      return answer({ ...PAPER, total: 240 });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f, now, only: 'gemini-3.5-flash-lite' });
    await ai.receipt({ image: { ...image, data: 'E'.repeat(2000) }, light: true });
    assert.equal(asked.length, 1);
  });
});
