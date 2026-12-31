import { describe, expect, it, vi } from 'vitest';
import type { OwnerCheck, OwnerLine } from '../domain/ownerCheck';
import { ru } from '../i18n/ru';
import type { OwnerCheckView } from './ownerCheck';

/*
 * v1.115.1 — «Владельцу на проверку» is one page however many lines the job has (the owner, v0.88: «помещать всё в одной странице»), with
 * every line and every figure on it: as designed, the VAT beside its sum, less air, and past what an A4 holds — a taller page.
 * Made-up data. `OWNERCHECK_OUT=<folder>` keeps the PDFs to look at (node e2e/pdfpages.cjs).
 */

const fontDir = decodeURIComponent(new URL('./fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('./fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('./fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('./fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('./fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

const amounts = (net: number) => ({ net, vat: Math.round(net * 0.05), gross: net + Math.round(net * 0.05) });
const NAMES = ['WATER PUMP', 'FRONT SHOCK ABSORBER LEFT AND RIGHT', 'ENGINE MOUNTING RIGHT', 'RADIATOR HOSE UPPER AND LOWER WITH CLAMPS', 'BRAKE PADS FRONT', 'DRIVE BELT', 'COOLANT', 'THERMOSTAT HOUSING WITH GASKET'];
const view = (parts: number, work: number, more: Partial<OwnerCheck> = {}): OwnerCheckView => {
  const line = (k: number, kind: OwnerLine['kind']): OwnerLine => {
    const qty = k % 3 === 1 ? 2 : 1;
    const buy = amounts((11_000 + k * 1_700) * qty);
    return {
      name: `${NAMES[k % NAMES.length]} ${k + 1}`,
      qty,
      kind,
      off: 0,
      sale: amounts((16_000 + k * 2_300) * qty),
      ...(kind === 'part' ? { buy, supplierId: k % 2 ? 's1' : 's2' } : {}),
      ...(qty > 1 ? { each: { ...(kind === 'part' ? { buy: 11_000 + k * 1_700 } : {}), sale: 16_000 + k * 2_300 } } : {}),
    };
  };
  const p = Array.from({ length: parts }, (_, k) => line(k, 'part'));
  const w = Array.from({ length: work }, (_, k) => line(parts + k, 'labor'));
  const sum = (list: { net: number; vat: number; gross: number }[]) => list.reduce((a, b) => ({ net: a.net + b.net, vat: a.vat + b.vat, gross: a.gross + b.gross }), { net: 0, vat: 0, gross: 0 });
  const sale = sum([...p, ...w].map((l) => l.sale));
  const buy = sum(p.map((l) => l.buy!));
  const check: OwnerCheck = { parts: p, work: w, extra: [], discount: { net: 0, vat: 0, gross: 0 }, sale, buy, vat: { out: sale.vat, in: buy.vat, due: sale.vat - buy.vat }, profit: { gross: sale.gross - buy.gross, net: sale.net - buy.net }, unpriced: 0, noCost: 0, gaps: [], tooHigh: false, sellers: [], askLabour: false, ...more };
  return {
    garage: 'TEST GARAGE LLC',
    number: '№501',
    date: '23/12/2026',
    car: 'Nissan Patrol 2019',
    plate: 'Dubai K 12345',
    customer: 'Fleet Co · +971 50 111 2233',
    check,
    sellers: new Map([
      ['s1', { name: 'Al Noor Auto Spare Parts Trading' }],
      ['s2', { name: 'Gulf Radiators' }],
    ]),
    words: ru.ownerCheck.pdf as unknown as OwnerCheckView['words'],
  };
};

async function read(blob: Blob, name: string) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (process.env.OWNERCHECK_OUT) (await import('node:fs')).writeFileSync(`${process.env.OWNERCHECK_OUT}/${name}.pdf`, bytes);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes });
  const doc = await task.promise;
  let text = '';
  let height = 0;
  let lowest = Infinity;
  const at = new Map<string, number>();
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    height = page.getViewport({ scale: 1 }).height;
    for (const it of (await page.getTextContent()).items)
      if ('str' in it && it.str.trim()) {
        text += `${it.str} `;
        lowest = Math.min(lowest, it.transform[5]);
        for (const word of it.str.trim().split(/\s+/)) if (!at.has(word)) at.set(word, Math.round(it.transform[5]));
      }
  }
  const pages = doc.numPages;
  await task.destroy();
  return { pages, text: text.replace(/\s+/g, ' '), height, lowest, rows: (word: string) => at.get(word) };
}

describe('the owner’s check is one page', () => {
  it.each([
    [2, 1, 842],
    [6, 1, 842],
    [10, 4, 842],
    [13, 3, 842],
    [15, 3, 842],
    [18, 4, 960],
    [32, 6, 1480],
    [60, 10, 2500],
  ])('%i parts and %i of work', async (parts, work, tallest) => {
    const { renderOwnerCheck } = await import('./ownerCheck');
    const v = view(parts, work);
    const r = await read(await renderOwnerCheck(v), `lines-${parts + work}`);
    expect([r.pages, r.height <= tallest, r.height >= 841]).toEqual([1, true, true]);
    // Nothing is lost: each line, its price, its VAT and the sum with it, what it comes to.
    const n = (f: number) => (f / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
    for (const l of [...v.check.parts, ...v.check.work]) {
      expect(r.text.replace(/ /g, '')).toContain(l.name.replace(/ /g, ''));
      expect(r.text).toContain(n(l.sale.net));
      expect(r.text).toContain(`= ${n(l.sale.gross)}`);
      if (l.buy) expect(r.text).toContain(`= ${n(l.buy.gross)}`);
    }
    expect(r.text).toContain(n(v.check.profit.net));
    expect(r.lowest).toBeGreaterThan(10);
  });

  it('five-figure sums, the photo, an expense, a discount and what is missing — each amount’s VAT and its sum still on one row', async () => {
    const { renderOwnerCheck } = await import('./ownerCheck');
    const v = view(11, 3, { extra: [{ name: 'Towing', buy: amounts(15_000) }], discount: { net: -47_620, vat: -2_380, gross: -50_000 }, unpriced: 2, noCost: 1 });
    v.check.parts[0] = { ...v.check.parts[0], name: 'ENGINE ASSEMBLY COMPLETE', sale: amounts(8_250_000), buy: amounts(7_125_050) };
    v.photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const r = await read(await renderOwnerCheck(v), 'mixed');
    expect([r.pages, Math.round(r.height)]).toEqual([1, 842]);
    for (const s of ['+ VAT 4,125.00 = 86,625.00', '+ VAT 3,562.53 = 74,813.03', '− VAT 23.80 = −500.00', 'Towing']) expect(r.text).toContain(s);
    expect(r.rows('86,625.00')).toBe(r.rows('4,125.00'));
  });
}, 60_000);
