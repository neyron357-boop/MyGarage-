import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { isToSend, liveLines } from '../domain/flow';
import { itemAmounts } from '../domain/items';
import { groupGross, groupsChoice, groupsOf, groupsParts, groupsToSend, groupTitle, sectionsOf } from '../domain/lineGroups';
import { shownQuote } from '../domain/wholeQuote';
import { invoicePdf, quotationPdf } from './documents';
import { addItem, sendVersion } from './estimate';
import { approveAll } from './flow';
import { addLineGroup, chooseLineGroup, removeLineGroup, renameLineGroup, setGroupsAre } from './lineGroups';
import { quickInvoice } from './money';
import { checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.56 — the job's groups are its parts by default (the owner 07/12: «не варианты, а разделённые работы одного заказа… клиент
 * согласился, потом попросил сделать что-то ещё как дополнения… номер инвойса один, а дополнительные группы — в одном файле как
 * дополнения с общей суммой»). Played on made-up data: the first quote agreed, then an addition in its own group, one invoice.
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

const job = () =>
  checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Toyota', model: 'Camry', name: 'Parts Test', phone: '050 333 4455', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const lines = async (orderId: string) => db.items.where('orderId').equals(orderId).toArray();
const blobText = async (f: { blob: Blob } | Blob) => pdfText(f instanceof Blob ? f : f.blob);

describe('v1.56: the job’s groups are its parts (additions)', () => {
  it('agreed first, an addition after: it counts at once, goes as a quote with sections, one invoice with both and the total', async () => {
    const o = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000 });
    await sendVersion(o.id, { via: 'whatsapp' });
    await approveAll(o.id);

    // «＋» — an addition: every group counts.
    const g2 = await addLineGroup(o.id);
    let order = (await db.orders.get(o.id))!;
    expect([order.groupsAre, groupsParts(order), groupsChoice(order)]).toEqual(['parts', true, false]);
    expect(groupTitle(order, groupsOf(order)[0].id, 'en')).toBe('Main works');
    expect(groupTitle(order, g2.id, 'ru')).toBe('Дополнение');

    const wipers = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WIPER BLADES', unitPriceFils: 8000, group: g2.id });
    let all = await lines(o.id);
    const w = all.find((i) => i.id === wipers.id)!;
    expect(w.unconfirmed).toBeUndefined();
    expect(isToSend(w)).toBe(true);
    expect(liveLines(all).map((i) => i.id)).toContain(wipers.id);
    // Not options: nothing to choose, no «groups to the customer».
    expect(groupsToSend(order, all, 'en')).toEqual([]);
    expect((await chooseLineGroup(o.id, g2.id)).told).toBe(false);
    expect((await db.orders.get(o.id))!.groupOn).toBeUndefined();

    // The addition's quote: its lines asked, the whole job shown — a section each.
    const v = await sendVersion(o.id, { via: 'whatsapp' });
    expect(v.items.map((s) => [s.title, s.section])).toEqual([['WIPER BLADES', 'Additional works']]);
    expect(shownQuote(v).items.map((s) => s.section)).toEqual(['Main works', 'Additional works']);

    // The customer agrees the addition; «Готово» — one invoice: main works, then the addition, the total of both.
    await approveAll(o.id);
    order = (await db.orders.get(o.id))!;
    all = await lines(o.id);
    const main = groupGross(order, all, groupsOf(order)[0].id);
    const more = groupGross(order, all, g2.id);
    expect(main).toBe(itemAmounts((await db.items.get(pads.id))!).gross);
    const inv = await quickInvoice(o.id);
    expect(inv.lines.map((l) => [l.description, l.section])).toEqual([
      ['FRONT BRAKE PADS', 'Main works'],
      ['WIPER BLADES', 'Additional works'],
    ]);
    expect(inv.totalFils).toBe(main + more);

    // The invoice's PDF: one number, a heading and a total per section, the job's total.
    const text = await blobText(await invoicePdf(inv.id));
    expect(text).toContain('MAIN WORKS');
    expect(text).toContain('ADDITIONAL WORKS');
    expect(text).toContain('Total Main works (incl. VAT)');
    expect(text).toContain('Total Additional works (incl. VAT)');
    expect(text.match(/INV-\d{4}-\d+/g)?.every((n) => n === inv.number)).toBe(true);
  });

  it('a group the customer was told of stays: not deleted, not turned into options; drafts only — both', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'OIL FILTER', unitPriceFils: 4000 });
    const g2 = await addLineGroup(o.id);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'AIR FILTER', unitPriceFils: 6000, group: g2.id });

    // Drafts only: options and back — the addition aside, then counting again.
    expect(await setGroupsAre(o.id, 'choice')).toBe('parts');
    let b = (await loadOrderBundle(o.id))!;
    expect(liveLines(b.items).map((i) => i.titleEn)).toEqual(['OIL FILTER']);
    expect(await setGroupsAre(o.id, 'parts')).toBe('choice');
    b = (await loadOrderBundle(o.id))!;
    expect(liveLines(b.items).map((i) => i.titleEn).sort()).toEqual(['AIR FILTER', 'OIL FILTER']);

    // Told (quote sent): neither.
    await sendVersion(o.id, { via: 'whatsapp' });
    await expect(setGroupsAre(o.id, 'choice')).rejects.toThrow();
    await expect(removeLineGroup(o.id, g2.id)).rejects.toThrow();
    expect(groupsOf((await db.orders.get(o.id))!)).toHaveLength(2);
  });

  it('a quote of the whole job prints a section each; a job with lines in one group only — as always', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', unitPriceFils: 40000 });
    const g2 = await addLineGroup(o.id);
    let b = (await loadOrderBundle(o.id))!;
    expect(sectionsOf(b.order, b.items)).toBeNull();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'AC GAS REFILL', unitPriceFils: 15000, group: g2.id });
    b = (await loadOrderBundle(o.id))!;
    expect(sectionsOf(b.order, b.items)).not.toBeNull();
    const text = await blobText(await quotationPdf(o.id));
    expect(text).toContain('MAIN WORKS');
    expect(text).toContain('ADDITIONAL WORKS');
  });

  it('groups made before v1.56 stay options (a line aside never starts counting by itself)', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HEADLIGHT LEFT ORIGINAL', unitPriceFils: 90000 });
    const g2 = await addLineGroup(o.id, 'choice');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HEADLIGHT LEFT AFTERMARKET', unitPriceFils: 40000, group: g2.id });
    // As a job of before: groups, no word on what they are.
    await db.orders.update(o.id, { groupsAre: undefined });
    const b = (await loadOrderBundle(o.id))!;
    expect(groupsChoice(b.order)).toBe(true);
    expect(liveLines(b.items).map((i) => i.titleEn)).toEqual(['HEADLIGHT LEFT ORIGINAL']);
  });
});

describe('v1.93: the first group keeps its name when a second comes', () => {
  it('the only tab named, then «＋»: additions, the first as typed; not named — «Main works», never «Group 1»', async () => {
    const o = await job();
    await renameLineGroup(o.id, groupsOf((await db.orders.get(o.id))!)[0].id, 'Min work');
    let order = (await db.orders.get(o.id))!;
    expect([order.groupsAre, groupsChoice(order)]).toEqual(['parts', false]);
    const g2 = await addLineGroup(o.id);
    order = (await db.orders.get(o.id))!;
    expect(groupsChoice(order)).toBe(false);
    expect(groupTitle(order, groupsOf(order)[0].id, 'en')).toBe('Min work');
    expect(groupTitle(order, g2.id, 'en')).toBe('Additional works');

    // Written before v1.93: the only tab named with nothing said — one group of work is no choice, and «＋» says what they are.
    const o2 = await job();
    await db.orders.update(o2.id, { lineGroups: [{ id: 'g1', name: '', createdAt: '' }] });
    expect(groupsChoice((await db.orders.get(o2.id))!)).toBe(false);
    expect(groupTitle((await db.orders.get(o2.id))!, 'g1', 'ru')).toBe('Основные работы');
    const g3 = await addLineGroup(o2.id);
    const now = (await db.orders.get(o2.id))!;
    expect(now.groupsAre).toBe('parts');
    expect([groupTitle(now, 'g1', 'en'), groupTitle(now, g3.id, 'ru')]).toEqual(['Main works', 'Дополнение']);

    // Options (a WhatsApp «original or copy»): the first is still the main work, the next «Группа 2».
    const o3 = await job();
    const g4 = await addLineGroup(o3.id, 'choice');
    const ch = (await db.orders.get(o3.id))!;
    expect(groupsChoice(ch)).toBe(true);
    expect([groupTitle(ch, groupsOf(ch)[0].id, 'en'), groupTitle(ch, g4.id, 'ru')]).toEqual(['Main works', 'Группа 2']);
  });
});
