import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { isToSend, liveLines } from '../domain/flow';
import { storyInput } from '../domain/clientPage';
import { copyableDraft, copyableLines } from '../domain/jobCopy';
import { chosenGroup, draftGroup, draftLines, groupGross, groupName, groupsToSend, isDraftGroup, movable, sectionsOf } from '../domain/lineGroups';
import { lineTwins, sameOnJob } from '../domain/lineTwins';
import { orderable } from '../domain/supplierOrder';
import { ensureLink, pageForSheet } from './clientPage';
import { setDiscount } from './discount';
import { quotationPdf } from './documents';
import { addItem, ensureLabourLine, sendVersion } from './estimate';
import { approveAll, refuseAll, removeLines, setUnconfirmed } from './flow';
import { addLineGroup, chooseLineGroup, draftBack, draftToJob, moveToGroup, removeLineGroup, restoreLineGroup } from './lineGroups';
import { duplicateJob } from './jobCopy';
import { quickInvoice } from './money';
import { forwardNotes } from './noteForward';
import { addNote, setCircleTitle } from './notes';
import { checkIn, loadOrderBundle, loadOrderBundles, loadRowBundles } from './orders';
import { jobProfit } from '../domain/profit';
import { ensureSeed } from './seed';
import { suppliersForJob } from './supplierRank';
import { makeRequestJob } from './waRequest';
import { requestPlan } from '../domain/waRequest';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/*
 * v1.108 — «Черновик» (the owner's note №122: «добавить возможность, при которой могу добавить вкладку черновик; черновик не должен
 * никак отправляться клиенту и т. д.»): a tab of the job for the manager alone. Played on made-up data.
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
  checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Toyota', model: 'Camry', name: 'Draft Test', phone: '050 333 4477', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const lines = async (orderId: string) => db.items.where('orderId').equals(orderId).toArray();
const order = async (id: string) => (await db.orders.get(id))!;

/** A job with pads on it and a draft of two lines, one priced. */
async function withDraft() {
  const o = await job();
  await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'DOOR HANDLE', unitPriceFils: 30000 });
  const d = (await addLineGroup(o.id, 'draft')).id;
  await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'SECRET TIMING CHAIN', unitPriceFils: 90000, group: d });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'SECRET INSPECTION', unitPriceFils: 0, group: d });
  return { o, d };
}

describe('v1.108: the draft', () => {
  it('one a job, after the work’s tabs and before the recommendations; its lines aside, out of every total, no labour of its own', async () => {
    const { o, d } = await withDraft();
    expect((await addLineGroup(o.id, 'draft')).id).toBe(d);
    const adv = (await addLineGroup(o.id, 'advice')).id;
    const g2 = (await addLineGroup(o.id)).id;
    const now = await order(o.id);
    expect(now.lineGroups!.map((g) => g.id).slice(1)).toEqual([g2, d, adv]);
    expect([isDraftGroup(now, d), draftGroup(now)?.id, groupName(now.lineGroups![2], 3, 'ru', true), groupName(now.lineGroups![2], 3, 'en', true)]).toEqual([true, d, 'Черновик', 'Draft']);
    await ensureLabourLine(o.id, d);
    const all = await lines(o.id);
    expect(draftLines(now, all).map((i) => i.titleEn)).toEqual(['SECRET TIMING CHAIN', 'SECRET INSPECTION']);
    expect(all.filter((i) => i.group === d).every((i) => i.unconfirmed === 'group' && i.approvalState === 'draft')).toBe(true);
    expect(liveLines(all).map((i) => i.titleEn)).toEqual(['DOOR HANDLE']);
    expect(all.filter(isToSend).map((i) => i.titleEn)).toEqual(['DOOR HANDLE']);
    expect(groupGross(now, all, d)).toBe(0);
    expect(sectionsOf(now, all)).toBeNull();
    // the job's alone: never chosen, never an alternative to send, its twin on the job is no twin
    await chooseLineGroup(o.id, d);
    expect(chosenGroup(await order(o.id))).not.toBe(d);
    expect(groupsToSend({ ...now, groupsAre: 'choice' }, all, 'en').some((x) => x.id === d)).toBe(false);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'DOOR HANDLE', group: d });
    expect(lineTwins(now, await lines(o.id)).size).toBe(0);
    expect(sameOnJob(now, await lines(o.id), 'SECRET TIMING CHAIN')).toBeUndefined();
    expect(sameOnJob(now, await lines(o.id), 'SECRET TIMING CHAIN', d)?.group).toBe(d);
  });

  it('nothing of it goes out with the job: the quote, the version sent, the invoice, the job’s request and order, the customer’s page, the copy', async () => {
    const { o } = await withDraft();
    const quote = await quotationPdf(o.id);
    expect(await pdfText(quote.blob)).not.toContain('SECRET');
    await db.suppliers.add({ id: 's1', name: 'Test Parts', phone: '+971501112233' } as never);
    const ask = (await suppliersForJob(o.id, 'en'))!;
    expect(ask.partLines.map((i) => i.titleEn)).toEqual(['DOOR HANDLE']);
    // v1.118 (№137): asked from the draft's own tab — its parts, and only them
    expect((await suppliersForJob(o.id, 'en', undefined, true))!.partLines.map((i) => i.titleEn)).toEqual(['SECRET TIMING CHAIN']);
    expect((await lines(o.id)).filter(orderable).map((i) => i.titleEn)).toEqual(['DOOR HANDLE']);
    const v = await sendVersion(o.id, { via: 'whatsapp' });
    expect(JSON.stringify(v)).not.toContain('SECRET');
    const link = await ensureLink((await order(o.id)).vehicleId);
    expect(JSON.stringify(await pageForSheet(link.id))).not.toContain('SECRET');
    expect(copyableLines(await order(o.id), await lines(o.id)).map((i) => i.titleEn)).toEqual(['DOOR HANDLE']);
    const copy = await duplicateJob(o.id);
    expect((await lines(copy.id)).map((i) => i.titleEn)).toEqual(['DOOR HANDLE']);
    // v1.132 (№154): the draft's lines go into a copy when picked — there they are the job's, counted; the draft stays as it was
    const draft = copyableDraft(await order(o.id), await lines(o.id));
    expect(draft.map((i) => i.titleEn)).toEqual(expect.arrayContaining(['SECRET TIMING CHAIN', 'SECRET INSPECTION']));
    const part = draft.find((i) => i.titleEn === 'SECRET TIMING CHAIN')!;
    const mixed = await duplicateJob(o.id, [part.id]);
    const got = (await lines(mixed.id)).filter((i) => i.titleEn === 'SECRET TIMING CHAIN');
    expect(got).toHaveLength(1);
    expect([got[0].group, got[0].unconfirmed, got[0].approvalState, got[0].unitPriceFils]).toEqual([undefined, undefined, 'draft', part.unitPriceFils]);
    expect(liveLines(await lines(mixed.id)).some((i) => i.id === got[0].id)).toBe(true);
    expect(draftLines(await order(o.id), await lines(o.id)).map((i) => i.id)).toEqual(draft.map((i) => i.id));
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    expect(JSON.stringify(inv)).not.toContain('SECRET');
    expect(inv.totalFils).toBe(31500);
    const b = (await loadOrderBundle(o.id))!;
    expect(jobProfit({ order: b.order, items: b.items, invoices: b.invoices, payments: b.payments, expenses: [] } as never)).toBeDefined();
  }, 60_000);

  it('«В заказ»: every line of it is the job’s from now, the labour with its parts; the tab goes; «Отменить» — all back', async () => {
    const { o, d } = await withDraft();
    const moved = (await draftToJob(o.id))!;
    expect(moved.were.lines).toHaveLength(2);
    let now = await order(o.id);
    let all = await lines(o.id);
    expect(draftGroup(now)).toBeUndefined();
    expect(liveLines(all).map((i) => i.titleEn)).toEqual(expect.arrayContaining(['DOOR HANDLE', 'SECRET TIMING CHAIN', 'SECRET INSPECTION']));
    expect(all.some((i) => i.unconfirmed)).toBe(false);
    await draftBack(moved);
    now = await order(o.id);
    all = await lines(o.id);
    expect(draftGroup(now)?.id).toBe(d);
    expect(draftLines(now, all).map((i) => i.titleEn)).toEqual(['SECRET TIMING CHAIN', 'SECRET INSPECTION']);
    expect(liveLines(all).filter((i) => i.titleEn?.startsWith('SECRET'))).toEqual([]);
    // v1.118: only some of them — the tab stays with the rest; put back — what was agreed to or ordered since stays the job's
    const chain = draftLines(now, all)[0];
    const one = (await draftToJob(o.id, [chain.id]))!;
    expect(one.were.lines.map((l) => l.id)).toEqual([chain.id]);
    expect(draftLines(await order(o.id), await lines(o.id)).map((i) => i.titleEn)).toEqual(['SECRET INSPECTION']);
    await db.items.update(chain.id, { procurementStatus: 'ordered' });
    await draftBack(one);
    expect((await db.items.get(chain.id))!.unconfirmed).toBeUndefined();
    await db.items.update(chain.id, { procurementStatus: 'needed' });
    await draftBack(one);
    expect((await db.items.get(chain.id))!.group).toBe(d);
    // …and a group made meanwhile is not lost with it
    const whole = (await draftToJob(o.id))!;
    const g2 = (await addLineGroup(o.id)).id;
    const adv = (await addLineGroup(o.id, 'advice')).id;
    await draftBack(whole);
    expect((await order(o.id)).lineGroups!.map((g) => g.id).slice(1)).toEqual([g2, d, adv]);
    // an empty draft — nothing to take
    const other = await job();
    await addLineGroup(other.id, 'draft');
    expect(await draftToJob(other.id)).toBeNull();
  });

  it('a round video named after a line of it: its name goes neither on the customer’s page, nor to the AI, nor with the video forwarded', async () => {
    const { o } = await withDraft();
    const secret = (await lines(o.id)).find((i) => i.titleEn === 'SECRET TIMING CHAIN')!;
    const video = { video: new Blob([new Uint8Array(10)], { type: 'video/mp4' }), round: true, seconds: 8 };
    const a = await addNote(o.id, video);
    await setCircleTitle(a.id, { title: secret.titleEn!, line: secret.id });
    const link = await ensureLink((await order(o.id)).vehicleId);
    expect(JSON.stringify(await pageForSheet(link.id))).not.toContain('SECRET');
    const notes = await db.notes.where('orderId').equals(o.id).toArray();
    expect(JSON.stringify(storyInput({ order: await order(o.id), items: await lines(o.id), notes } as never, 'en'))).not.toContain('SECRET');
    const queued: { items: { parts: unknown[] }[] }[] = [];
    setWaTransport(async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'G' } };
      if (path === 'outbox') return (queued.push(init.body as never), { items: (init.body as { items: { key: string }[] }).items.map((x) => ({ key: x.key, state: 'queued' })) });
      return { chats: [], messages: [] };
    });
    await refreshWa();
    await forwardNotes([(await db.notes.get(a.id))!], { chat: '971500000001@c.us' });
    expect(queued[0].items[0].parts).toEqual([{ media: a.mediaId, full: true, round: true }]);
    // in the job from now — it is named
    await draftToJob(o.id);
    await forwardNotes([(await db.notes.get(a.id))!], { chat: '971500000001@c.us' });
    expect(queued[1].items[0].parts[1]).toEqual({ text: 'SECRET TIMING CHAIN' });
  });

  it('the customer refuses: the draft stays — it was never asked about; a labour charge typed there and dropped says nothing of the job’s', async () => {
    const { o, d } = await withDraft();
    const charge = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 10000, group: d });
    await removeLines([charge.id]);
    expect((await order(o.id)).labourOff).toBeFalsy();
    await sendVersion(o.id, { via: 'whatsapp' });
    await refuseAll(o.id);
    const left = await lines(o.id);
    expect(draftLines(await order(o.id), left).map((i) => i.titleEn)).toEqual(['SECRET TIMING CHAIN', 'SECRET INSPECTION']);
    expect(liveLines(left)).toEqual([]);
  });

  it('a discount in percent is of the job’s lines only, whatever is done with the draft’s', async () => {
    const { o } = await withDraft();
    await setDiscount(o.id, { pctBp: 1000 });
    const off = async () => (await lines(o.id)).filter((i) => i.kind === 'discount' && i.approvalState !== 'cancelled').reduce((n, i) => n + Math.abs(i.unitGrossFils ?? i.unitPriceFils ?? 0), 0);
    const was = await off();
    expect(was).toBeGreaterThan(0);
    await setUnconfirmed(draftLines(await order(o.id), await lines(o.id)).map((i) => i.id), false);
    await setDiscount(o.id, { pctBp: 1000 });
    expect(await off()).toBe(was);
  });

  it('a device of before the draft took the flags off its lines: every reading puts them right, and what is counted for the customer', async () => {
    const { o } = await withDraft();
    const wipe = async () => {
      for (const i of draftLines(await order(o.id), await lines(o.id))) await db.items.update(i.id, { unconfirmed: undefined });
    };
    await wipe();
    for (const b of [await loadOrderBundle(o.id), (await loadRowBundles([await order(o.id)]))[0], (await loadOrderBundles([await order(o.id)]))[0]])
      expect(liveLines(b!.items).map((i) => i.titleEn)).toEqual(['DOOR HANDLE']);
    await approveAll(o.id);
    expect((await lines(o.id)).filter((i) => i.approvalState === 'approved').map((i) => i.titleEn)).toEqual(['DOOR HANDLE']);
    await wipe();
    const inv = await quickInvoice(o.id);
    expect(JSON.stringify(inv)).not.toContain('SECRET');
  });

  it('a request from WhatsApp for a part that is only in the draft: added to the job', async () => {
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'V', number: '45612' }, make: 'Nissan', model: 'Altima', name: 'Draft Test', phone: '050 333 4477', docLanguage: 'en', complaint: '', arrivedNow: true });
    const d = (await addLineGroup(o.id, 'draft')).id;
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ENGINE MOUNT', group: d });
    const plan = requestPlan({ isRequest: true, car: { make: 'Nissan', model: 'Altima', plate: { emirate: 'DXB', code: 'V', number: '45612' } }, items: [{ name: 'Engine mount', kind: 'part' }], confidence: 0.9 })!;
    const made = await makeRequestJob(plan, { id: '971503334477@c.us', name: 'Someone', phone: '971503334477' }, false, 'engine mount please', 'false_x_DRAFT');
    expect([made?.orderId, made?.added]).toEqual([o.id, 1]);
    expect(liveLines(await lines(o.id)).map((i) => i.titleEn)).toContain('ENGINE MOUNT');
  });

  it('a line put into the draft is aside; one the customer was told of does not go there; the tab deleted — with «Отменить»', async () => {
    const { o, d } = await withDraft();
    const pads = (await lines(o.id)).find((i) => i.titleEn === 'DOOR HANDLE')!;
    expect(movable(pads, await order(o.id), d)).toBe(true);
    await moveToGroup([pads.id], d);
    expect((await db.items.get(pads.id))!.unconfirmed).toBe('group');
    await moveToGroup([pads.id], chosenGroup(await order(o.id)));
    expect((await db.items.get(pads.id))!.unconfirmed).toBeUndefined();
    await sendVersion(o.id, { via: 'whatsapp' });
    const told = (await db.items.get(pads.id))!;
    expect(movable(told, await order(o.id), d)).toBe(false);
    const gone = await removeLineGroup(o.id, d);
    expect(gone.removed).toHaveLength(2);
    expect(draftGroup(await order(o.id))).toBeUndefined();
    await restoreLineGroup(gone);
    expect(draftLines(await order(o.id), await lines(o.id))).toHaveLength(2);
  });
});
