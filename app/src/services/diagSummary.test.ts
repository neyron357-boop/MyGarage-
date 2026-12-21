import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { diagInput } from '../domain/diagSummary';
import type { ScanDiag } from '../domain/types';
import { setAiTransport } from './ai';
import { askSummary, forgetDiagSummaries, knownSummary } from './diagSummary';
import { scanDiagPdf } from './scanDiags';
import { ensureSeed } from './seed';

/*
 * v1.105 — the AI Diagnostic Summary on made-up sessions: one question per session and language, kept on the device; the AI away —
 * nothing, the codes and the comparison stay; the PDF in the chosen language with the summary, the comparison and the parts.
 */

const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

async function pdfText(blob: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const parts: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) for (const it of (await (await doc.getPage(p)).getTextContent()).items) if ('str' in it) parts.push(it.str);
  await task.destroy();
  return parts.join(' ');
}

const VIN = 'JN1AB0000AB000777';
const at = (h: number) => new Date(Date.UTC(2026, 11, 20, h)).toISOString();
const diag = (p: Partial<ScanDiag>): ScanDiag => ({
  id: 'sd_' + uid(),
  key: 'sn:1:' + uid(),
  hash: 'c'.repeat(64),
  vid: 1,
  sn: '1',
  startedRaw: 'today',
  startedAt: at(7),
  receivedAt: at(7),
  firstReceivedAt: at(7),
  vin: VIN,
  vehicle: { make: 'NISSAN', model: 'ALTIMA', mileage: '' },
  vinInfo: null,
  systems: [{ id: 1, name: 'Engine', nameId: 'ECM' }, { id: 2, name: 'ABS', nameId: 'ABS' }],
  dtcs: [],
  ...p,
});

const first = diag({
  startedAt: at(7),
  dtcs: [
    { id: 1, systemId: 1, code: 'P0562', description: 'System voltage low', status: 'Current' },
    { id: 2, systemId: 1, code: 'P2135', description: 'Throttle position sensor correlation', status: 'Current' },
    { id: 3, systemId: 2, code: 'C1A20', description: 'Wheel sensor', status: 'History' },
  ],
});
const second = diag({
  startedAt: at(8),
  dtcs: [{ id: 1, systemId: 1, code: 'P0562', description: 'System voltage low', status: 'Current' }],
});

const answer = {
  headline: 'Low system voltage is still reported; the throttle and wheel sensor codes were not reported again.',
  picture: 'Battery and charging first.',
  likelyCauses: [{ cause: 'Weak battery or charging fault', likelihood: 'high', codes: ['c1'], why: 'Voltage low is current.' }],
  links: [],
  effects: [],
  separate: [],
  checks: [{ what: 'Test the battery and the alternator output', area: 'battery', why: 'Voltage low', codes: ['c1'] }],
  parts: [{ name: 'Battery', confidence: 62, basis: 'some', status: 'checkFirst', codes: ['c1'], why: 'Only after a load test.', alternatives: ['Alternator'], checks: ['Load test'] }],
  dynamics: 'P0562 persists; the others were not reported again.',
  next: 'Load-test the battery.',
};

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  forgetDiagSummaries();
});
afterEach(() => setAiTransport(undefined));

describe('v1.105: the AI Diagnostic Summary', () => {
  it('one question per session and language; kept; the AI away — nothing', async () => {
    const input = diagInput(second, [first], 'km');
    expect(input.comparison?.persistent).toHaveLength(1);
    expect(input.comparison?.notDetectedAgain.map((x) => x.code)).toEqual(['P2135', 'C1A20']);
    expect(await askSummary(input, 'en')).toBeUndefined(); // no server, no question
    const asked: unknown[] = [];
    setAiTransport(async (path, body) => {
      asked.push([path, body]);
      return { summary: answer };
    });
    const s = await askSummary(input, 'en');
    expect(s?.parts[0]).toMatchObject({ name: 'Battery', codes: ['c1'], status: 'checkFirst' }); // keys in lists, codes on the screen (codeWords);
    expect(s?.headline).toContain('not reported again');
    await askSummary(input, 'en');
    expect(knownSummary(input, 'en')?.next).toBe('Load-test the battery.');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject(['diag-summary', { lang: 'en' }]);
    expect(knownSummary(input, 'ru')).toBeUndefined();
    setAiTransport(async () => {
      throw new Error('ai down');
    });
    await expect(askSummary(input, 'ru')).rejects.toThrow('ai down');
    expect(knownSummary(input, 'en')).toBeTruthy(); // what was kept stays
  });

  it('the PDF: English by default with the comparison; Russian with the AI’s words, VIN and codes as written', async () => {
    await db.scanDiags.bulkPut([first, second]);
    const en = await pdfText((await scanDiagPdf(second.id))!.blob);
    for (const w of ['Comparison with the previous scan', VIN, 'P0562', 'Fault codes', 'P2135 (Engine)', 'C1A20 (ABS)', '1 code ']) expect(en).toContain(w);
    expect(en).toContain('is not a confirmed repair');
    const ru = {
      ...answer,
      headline: 'Низкое напряжение бортовой сети всё ещё есть; коды дроссельной заслонки и датчика колеса повторно не обнаружены.',
      next: 'Проверить аккумулятор под нагрузкой.',
      parts: [{ ...answer.parts[0], name: 'Аккумулятор', why: 'Только после проверки под нагрузкой.' }],
    };
    setAiTransport(async (_p, body) => ({ summary: (body as { lang: string }).lang === 'ru' ? ru : answer }));
    await askSummary(diagInput(second, [first], 'km'), 'ru');
    const ruPdf = (await scanDiagPdf(second.id, { lang: 'ru' }))!.blob;
    const text = await pdfText(ruPdf);
    // DIAGPDF_OUT=<folder> — the Russian PDF on disk (pages to pictures: node e2e/pdfpages.cjs).
    if (process.env.DIAGPDF_OUT) (await import('node:fs')).writeFileSync(process.env.DIAGPDF_OUT + '/diag-ru.pdf', new Uint8Array(await ruPdf.arrayBuffer()));
    for (const w of ['Сравнение', VIN, 'P0562', 'Аккумулятор', 'Проверить аккумулятор под нагрузкой', 'Низкое напряжение']) expect(text).toContain(w);
    expect(text).toMatch(/62\s*%/);
  }, 60_000);
});
