import { describe, expect, it } from 'vitest';
import { SCAN_PDF_HEAD, scanPdf, scanPdfImage, scanPdfPages } from './scanPdf';

/* v1.67.1: a scan kept as a PDF written by hand — a reader finds every object where the table says, the pictures come back whole. */

const fakeJpeg = (n: number, seed: number) => {
  const b = new Uint8Array(n);
  b[0] = 0xff;
  b[1] = 0xd8;
  for (let i = 2; i < n - 2; i++) b[i] = (i * seed) & 0xff;
  b[n - 2] = 0xff;
  b[n - 1] = 0xd9;
  return b;
};

describe('a scan as a PDF', () => {
  const pages = [
    { jpeg: fakeJpeg(5000, 7), w: 1414, h: 2000 },
    { jpeg: fakeJpeg(3000, 13), w: 500, h: 1600 },
  ];
  const pdf = scanPdf(pages, 'Receipt 2026-12-10 АЛЬ (test)');
  const text = new TextDecoder('latin1').decode(pdf);

  it('a PDF file: its header, one A4 page a scan, its end', () => {
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g)?.length).toBe(2);
    // Its name in plain letters only (no brackets that would end it).
    expect(text).toContain('/Title (Receipt 2026-12-10  test)');
  });

  it('every object where the table says it is', () => {
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');
    const rows = text.slice(xref).split('\n').slice(3);
    const count = Number(/xref\n0 (\d+)/.exec(text.slice(xref))![1]);
    for (let n = 1; n < count; n++) {
      const at = Number(rows[n - 1].slice(0, 10));
      expect(text.slice(at, at + `${n} 0 obj`.length)).toBe(`${n} 0 obj`);
    }
  });

  it('the pictures come back as they went in, with their sizes', () => {
    const back = scanPdfPages(pdf);
    expect(back.length).toBe(2);
    expect(back[0].w).toBe(1414);
    expect(back[1].h).toBe(1600);
    expect([...back[0].jpeg]).toEqual([...pages[0].jpeg]);
    expect([...back[1].jpeg]).toEqual([...pages[1].jpeg]);
  });

  it('v1.67.2: the first page found from the file’s head alone — the picture a slice of the file, as it went in', () => {
    const at = scanPdfImage(pdf.subarray(0, SCAN_PDF_HEAD), pdf.length);
    expect(at).toBeDefined();
    expect([at!.w, at!.h, at!.length]).toEqual([1414, 2000, 5000]);
    expect([...pdf.subarray(at!.start, at!.start + at!.length)]).toEqual([...pages[0].jpeg]);
    // A long title does not push it out of the head.
    const named = scanPdf(pages, 'R'.repeat(400));
    const at2 = scanPdfImage(named.subarray(0, SCAN_PDF_HEAD), named.length);
    expect(at2 && [...named.subarray(at2.start, at2.start + at2.length)]).toEqual([...pages[0].jpeg]);
    // Cut short (a file that did not all come) — nothing, not a broken picture.
    expect(scanPdfImage(pdf.subarray(0, SCAN_PDF_HEAD), 1000)).toBeUndefined();
    expect(scanPdfImage(new TextEncoder().encode('%PDF-1.4 nothing here'), 100)).toBeUndefined();
  });

  it('a receipt sits at the top of its page at a roll’s width', () => {
    const draws = [...text.matchAll(/q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm/g)];
    expect(Number(draws[0][1])).toBeCloseTo(595.28, 1);
    expect(Number(draws[1][1])).toBeCloseTo(226.8, 1);
    // Its top 20 pt under the page's top.
    expect(Number(draws[1][4]) + Number(draws[1][2])).toBeCloseTo(841.89 - 20, 1);
  });
});
