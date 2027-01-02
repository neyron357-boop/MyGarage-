import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { formatDateTime } from '../domain/dates';
import { AHMED, Play } from '../domain/parts/play';
import { buildPartsReport, type PartsReport } from '../domain/parts/report';
import { PRODUCT } from '../product';
import { foldPart } from '../domain/parts/state';

/*
 * v1.133 — the paper of the parts confirmation says the events themselves, and long stories go over the sheets whole: no heading without
 * a row under it, no event lost or said twice. Made-up data.
 */

const fontDir = decodeURIComponent(new URL('./fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('./fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('./fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('./fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('./fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));
vi.mock('./fonts/NotoSans-Regular.ttf?url', () => ({ default: fontDir + 'NotoSans-Regular.ttf' }));
vi.mock('./fonts/NotoSans-Bold.ttf?url', () => ({ default: fontDir + 'NotoSans-Bold.ttf' }));

const FRONT = '90001-AA111';
const REAR = '90002-BB222';
const JOB = { number: 9001, car: 'Hyundai Sonata 2016', plate: 'Dubai K 10203', vin: 'TESTVIN0000000001' };
/** A real one-dot PNG: a picture for the place of a photo. */
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface Said {
  text: string;
  x: number;
  y: number;
}
async function sheets(blob: Blob): Promise<Said[][]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const out: Said[][] = [];
  for (let p = 1; p <= doc.numPages; p++) out.push((await (await doc.getPage(p)).getTextContent()).items.flatMap((i) => ('str' in i && i.str.trim() ? [{ text: i.str, x: i.transform[4] as number, y: i.transform[5] as number }] : [])));
  await task.destroy();
  return out;
}
const words = (pages: Said[][]) => pages.map((p) => p.map((x) => x.text).join(' ')).join(' ').replace(/\s+/g, ' ');
async function draw(report: PartsReport, photos: Record<string, string> = {}): Promise<Blob> {
  const { partsReportPdf } = await import('./partsReport');
  const { DEFAULT_SETTINGS } = await import('../services/settings');
  return partsReportPdf({ report, garage: { ...DEFAULT_SETTINGS, name: 'EXAMPLE GARAGE LLC', nameAr: undefined, address: 'Industrial Area 0, Dubai', addressAr: undefined, phone: '+971500000000', logoDataUrl: undefined }, photos });
}

const long = (times: number) => {
  const g = new Play({ name: 'FRONT MAIN SEAL', pn: FRONT }).says({ do: 'confirm' });
  for (let i = 0; i < times; i += 1) {
    g.says({ do: 'correct', spots: [i % 2 ? 'FRONT' : 'REAR'], note: `time ${i + 1}: ${'the oil comes from another side of the engine '.repeat(1 + (i % 4) * 3)}` } as never).look({ name: i % 2 ? 'FRONT MAIN SEAL' : 'REAR MAIN SEAL', pn: i % 2 ? FRONT : REAR });
    g.does({ do: 'order' }).does({ do: 'receive', partPn: REAR }).says({ do: 'gotcheck', ok: false, code: 'other_part' } as never).does({ do: 'return', reason: 'Wrong part' });
  }
  return foldPart(g.p!.events.map((e) => ({ ...e, n: e.n + 7000 })))!;
};

describe('the parts confirmation report on paper', () => {
  it('prints what is on record: the «yes», the number, the order, the photos there are', async () => {
    const g = new Play({ name: 'FRONT MAIN SEAL', pn: FRONT }).does({ do: 'ask', to: AHMED }).says({ do: 'confirm' }).does({ do: 'oem', ok: true, pn: FRONT, source: 'catalogue', vin: true });
    g.look({ bought: 'ordered', shop: { id: 's1', name: 'Invented Parts Shop' } }).does({ do: 'receive', boxPn: FRONT, partPn: REAR, media: ['here', 'webp', 'gone'], note: '85 AED' }).says({ do: 'gotcheck', ok: false, code: 'box_differs' } as never);
    const text = words(await sheets(await draw(buildPartsReport([g.p!], JOB, { now: '2027-01-12T08:30:00Z' }), { here: DOT, webp: 'data:image/webp;base64,UklGRgAA' })));
    const conf = g.p!.confs[0];
    // The title is set in spaced letters.
    expect(text.replace(/ /g, '')).toContain('PARTSCONFIRMATIONREPORT');
    for (const x of ['EXAMPLE GARAGE LLC', '№ 9001', 'TESTVIN0000000001', '12/01/2027 12:30', 'CONFIRMED BY THE MECHANIC', 'Ahmed (Mechanic)', formatDateTime(conf.at), 'I confirm that this is the part required for the repair of this vehicle.', 'Checked against: catalogue', FRONT, REAR, 'WRONG PART: the box and the part inside differ', 'COMPARISON', 'not a finding of fault', `Source: ${PRODUCT.name} append-only event log`])
      expect(text.replace(/№\s*/, '№ '), x).toContain(x);
    // One picture is there; what a PDF cannot hold and what nobody has are said so.
    expect(text.match(/Image unavailable/g)).toHaveLength(2);
    expect(text).not.toMatch(/AED|Invented Parts|\b85\b/);
  }, 60_000);

  it('an order without the mechanic: in its frame, no word of a confirmation; a part from before', async () => {
    const g = new Play({ name: 'WATER PUMP' }).does({ do: 'override', reason: 'Customer waits' }).look({ bought: 'ordered' });
    const text = words(await sheets(await draw(buildPartsReport([g.p!], JOB))));
    expect(text).toContain('ORDERED WITHOUT MECHANIC CONFIRMATION');
    expect(text).toContain('Reason: Customer waits.');
    expect(text).not.toMatch(/CONFIRMED BY|Confirmed by|CONFIRMED VERSION|I confirm/);
    const old = words(await sheets(await draw(buildPartsReport([new Play({ name: 'ALTERNATOR BELT', bought: 'ordered' }, true).p!], JOB))));
    expect(old).toContain('LEGACY / NO CONFIRMATION RECORD');
    expect(old).not.toMatch(/CONFIRMED BY|WITHOUT MECHANIC|I confirm/);
  }, 60_000);

  it('a long story goes over the sheets whole, wherever the sheet ends', async () => {
    for (const times of [2, 3, 4, 5, 6, 9]) {
      const p = long(times);
      const pages = await sheets(await draw(buildPartsReport([p], JOB)));
      const heads = ['No.', 'Version', 'Record', 'Cause'];
      const numbers: string[] = [];
      for (const [i, page] of pages.entries()) {
        expect(page.some((x) => x.text.replace(/\s/g, '') === `${i + 1}/${pages.length}`), `foot of ${i + 1}`).toBe(true);
        // Under each table's heading — a row of it on the same sheet: the next words at the left edge are not another heading's.
        const left = page.filter((x) => Math.abs(x.x - 34.5) < 1 && x.y > 40).sort((a, b) => b.y - a.y);
        for (const [k, x] of left.entries()) if (heads.includes(x.text.trim())) expect(left[k + 1]?.text, `${times}: after «${x.text}» on ${i + 1}`).toMatch(/^(70\d\d|Version \d|Requested|Confirmed|Ordered|Received|Asked now|The |Not enough)/);
        // A label is not the last on its sheet.
        expect(left[left.length - 1]?.text, `${times}: the end of ${i + 1}`).not.toMatch(/^[A-Z][A-Z ,()0-9]+$/);
        numbers.push(...left.filter((x) => /^70\d\d$/.test(x.text)).map((x) => x.text));
        // Nothing runs into the foot or over the edge.
        for (const x of page) if (x.y > 40) expect(x.y, x.text).toBeGreaterThan(44);
      }
      expect(numbers).toEqual(p.events.map((e) => String(e.n)));
    }
    expect(long(6).events.length).toBeGreaterThan(30);
  }, 120_000);
});
