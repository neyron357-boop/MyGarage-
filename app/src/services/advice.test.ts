import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { liveLines } from '../domain/flow';
import { adviceGroup, adviceLines, groupsToSend, isAdvice } from '../domain/lineGroups';
import { invoicePdf, quotationPdf } from './documents';
import { addItem, ensureLabourLine, sendVersion } from './estimate';
import { approveAll } from './flow';
import { addLineGroup, chooseLineGroup, removeLineGroup } from './lineGroups';
import { quickInvoice } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.63 — «Рекомендации» (the owner 09/12: «этой же кнопкой можно было создать рекомендации… позиции без цены, пока я сам не
 * добавлю… в смете и в инвойсе второй страницей… на сайте клиента ниже смет»). Played on made-up data.
 */

const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

async function pdfPages(blob: Blob): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) // Without spaces: the title is letter-spaced («R E C O M M E N D…»).
    pages.push((await (await doc.getPage(p)).getTextContent()).items.map((it) => ('str' in it ? it.str : '')).join('').replace(/\s+/g, ''));
  await task.destroy();
  return pages;
}

const job = () =>
  checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Toyota', model: 'Camry', name: 'Advice Test', phone: '050 333 4466', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const lines = async (orderId: string) => db.items.where('orderId').equals(orderId).toArray();

describe('v1.63: recommendations', () => {
  it('one advice group a job; its lines stay aside, unpriced, without labour; out of every total', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000 });
    const adv = (await addLineGroup(o.id, 'advice')).id;
    expect((await addLineGroup(o.id, 'advice')).id).toBe(adv);
    let order = (await db.orders.get(o.id))!;
    expect(isAdvice(order, adv)).toBe(true);
    expect(adviceGroup(order)?.id).toBe(adv);

    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'TIMING BELT', group: adv });
    await ensureLabourLine(o.id, adv);
    const all = await lines(o.id);
    const belt = all.find((i) => i.titleEn === 'TIMING BELT')!;
    expect([belt.group, belt.unconfirmed, belt.unitPriceFils]).toEqual([adv, 'group', 0]);
    expect(all.filter((i) => i.group === adv).map((i) => i.titleEn)).toEqual(['TIMING BELT']);
    expect(liveLines(all).some((i) => i.id === belt.id)).toBe(false);
    expect(adviceLines(order, all).map((i) => i.id)).toEqual([belt.id]);

    // A new addition goes before the recommendations; they never go as a group of their own.
    const g = (await addLineGroup(o.id)).id;
    order = (await db.orders.get(o.id))!;
    expect(order.lineGroups!.at(-1)!.id).toBe(adv);
    expect(order.lineGroups!.some((x) => x.id === g)).toBe(true);
    expect(groupsToSend(order, await lines(o.id), 'en').some((x) => x.id === adv)).toBe(false);

    // Never chosen as the job's group; removed — fine; the last group of work — not.
    await chooseLineGroup(o.id, adv);
    expect((await db.orders.get(o.id))!.groupOn).not.toBe(adv);
  });

  it('the quote and the invoice carry them as a page of their own; the invoice total does not', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000 });
    const adv = (await addLineGroup(o.id, 'advice')).id;
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'TIMING BELT', group: adv });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'COOLANT FLUSH', unitPriceFils: 20000, group: adv });

    const quote = await pdfPages((await quotationPdf(o.id)).blob);
    const advPage = quote.find((p) => p.includes('RECOMMENDATIONS'));
    expect(advPage).toBeDefined();
    expect(advPage).toContain('TIMINGBELT');
    expect(advPage).toContain('COOLANTFLUSH');
    expect(advPage).toContain('210.00');
    expect(quote[0]).not.toContain('TIMINGBELT');

    await sendVersion(o.id, { via: 'whatsapp' });
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    expect(inv.totalFils).toBe(31500);
    const pages = await pdfPages((await invoicePdf(inv.id)).blob);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages.at(-1)).toContain('RECOMMENDATIONS');
    expect(pages.at(-1)).toContain('TIMINGBELT');
    expect(pages[0]).not.toContain('TIMINGBELT');
  }, 60_000);

  it('the job’s last group of work cannot go; the recommendations can', async () => {
    const o = await job();
    const adv = (await addLineGroup(o.id, 'advice')).id;
    const order = (await db.orders.get(o.id))!;
    const work = order.lineGroups!.find((g) => g.id !== adv)!;
    await expect(removeLineGroup(o.id, work.id)).rejects.toThrow();
    await removeLineGroup(o.id, adv);
    expect((await db.orders.get(o.id))!.lineGroups?.some((g) => g.id === adv) ?? false).toBe(false);
  });
});
