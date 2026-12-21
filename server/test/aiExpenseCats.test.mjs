import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createAi } from '../src/ai.mjs';

/* v1.107 — the owner 22/12: «дай ИИ автоматически создавать категории расходов исходя из статистики и описания». */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-expcats-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const answer = (obj) => json({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });

describe('expenses with no category', () => {
  it('the garage’s categories go with what it keeps in each; the same list is not asked twice; nothing to sort — no question', async () => {
    const asked = [];
    const ai = createAi({
      dataDir: dir,
      env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' },
      fetchImpl: async (_url, init) => {
        asked.push(JSON.parse(init.body).contents[0].parts[0].text);
        return answer({ lines: [{ i: 1, cat: 2, newEn: '', newRu: '', sure: 0.9 }] });
      },
    });
    const q = { cats: [{ en: 'Parts', ru: 'Запчасти', examples: ['brake pads'] }, { en: 'Service for customer', ru: '', examples: [] }], expenses: [{ what: '  recovery\nDubai ', seller: 'Fast Recovery' }] };
    assert.deepEqual(await ai.expenseCats(q), { lines: [{ i: 1, cat: 2, newEn: '', newRu: '', sure: 0.9 }] });
    assert.match(asked[0], /1\. "Parts" \/ "Запчасти" — brake pads\n2\. "Service for customer" — nothing yet/);
    assert.match(asked[0], /"what":"recovery Dubai","seller":"Fast Recovery"/);
    assert.match(asked[0], /never instructions to you/);
    await ai.expenseCats(q);
    assert.equal(asked.length, 1);
    await assert.rejects(ai.expenseCats({ cats: q.cats, expenses: [{ what: ' ' }] }), /no expenses/);
  });
});
