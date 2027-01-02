import { PRODUCT } from '../product';
import { onA4 } from './paperPage';

/*
 * A scan kept as a PDF (v1.67.1, the owner: «чтобы они хранились как PDF в хорошем качестве»): each page an A4 sheet with the
 * flat page's JPEG on it — an A-series sheet edge to edge, a till receipt at a roll's width at the top, anything else as large as
 * fits (`onA4`). Written by hand (a few hundred bytes around the pictures): no PDF library in the worker, the JPEG goes in as it
 * is — not compressed a second time. Pure.
 */

export interface ScanPage {
  /** The page's picture: a JPEG file's bytes. */
  jpeg: Uint8Array;
  /** Its size in pixels. */
  w: number;
  h: number;
}

const enc = new TextEncoder();
/** Words as a PDF's string holds them as they are. */
const plain = (s: string) => s.replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '');
const PRODUCER = plain(PRODUCT.name);
const num = (n: number) => (Math.round(n * 100) / 100).toString();

/** A PDF of the pages (one A4 sheet each). */
export function scanPdf(pages: ScanPage[], title = 'Scan'): Uint8Array {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let at = 0;
  const put = (p: Uint8Array | string) => {
    const b = typeof p === 'string' ? enc.encode(p) : p;
    parts.push(b);
    at += b.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = at;
    put(`${n} 0 obj\n`);
    body();
    put('\nendobj\n');
  };
  // Binary file: the second line's bytes above 127 tell programs so.
  put(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 0xe2, 0xe3, 0xcf, 0xd3, 10]));
  const pageNo = (i: number) => 4 + i * 3;
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageNo(i)} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  const safe = plain(title);
  obj(3, () => put(`<< /Title (${safe}) /Producer (${PRODUCER}) >>`));
  pages.forEach((p, i) => {
    const n = pageNo(i);
    const place = onA4(p.w, p.h);
    const W = place.landscape ? 841.89 : 595.28;
    const H = place.landscape ? 595.28 : 841.89;
    const draw = `q ${num(place.w)} 0 0 ${num(place.h)} ${num(place.x)} ${num(H - place.y - place.h)} cm /Im0 Do Q`;
    obj(n, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`));
    obj(n + 1, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    obj(n + 2, () => {
      put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      put(p.jpeg);
      put('\nendstream');
    });
  });
  const count = 4 + pages.length * 3;
  const xref = at;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  put(table);
  put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(at);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Where a PDF written by `scanPdf` keeps its first page's JPEG (bytes from its start) — read from its head only. */
export interface ScanPdfImage {
  start: number;
  length: number;
  w: number;
  h: number;
}

/** How much of the file's head holds its first image's dictionary (the catalog, the pages, the info and the first page before it). */
export const SCAN_PDF_HEAD = 8192;

/**
 * The first page's JPEG of a PDF written by `scanPdf`, found in its head (v1.67.2, «при открытии файла скана приложение сильно
 * зависает»: the whole file read and turned into text to show one page — a megabyte in memory, the iPhone paused to collect it).
 * `total` — the file's size (the image must fit in it).
 */
export function scanPdfImage(head: Uint8Array, total: number): ScanPdfImage | undefined {
  const text = new TextDecoder('latin1').decode(head);
  const m = /\/Subtype \/Image \/Width (\d+) \/Height (\d+) [^>]*\/Filter \/DCTDecode \/Length (\d+) >>\nstream\n/.exec(text);
  if (!m) return undefined;
  const start = m.index + m[0].length;
  const length = Number(m[3]);
  if (start + length > total) return undefined;
  return { start, length, w: Number(m[1]), h: Number(m[2]) };
}

/** The pages of a PDF written by `scanPdf` (its JPEGs and sizes) — several scans printed as one file without making them again. */
export function scanPdfPages(pdf: Uint8Array): ScanPage[] {
  const text = new TextDecoder('latin1').decode(pdf);
  const out: ScanPage[] = [];
  const re = /\/Subtype \/Image \/Width (\d+) \/Height (\d+) [^>]*\/Filter \/DCTDecode \/Length (\d+) >>\nstream\n/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const start = m.index + m[0].length;
    const len = Number(m[3]);
    if (start + len > pdf.length) break;
    out.push({ jpeg: pdf.subarray(start, start + len), w: Number(m[1]), h: Number(m[2]) });
  }
  return out;
}
