import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { docKindOfLine, docKindsOfJob, docMatches, docState, docTitle, nextDocKind } from '../domain/clientDocs';
import { paperKindOf } from './paperScan';
import { docById, docsOf, keepDoc, kindForJob, loadDocs, removeDoc, restoreDoc, undoKeepDoc } from './clientDocs';
import { addItem } from './estimate';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.101 — the owner's note №99: «добавить тут модуль документы клиента для хранения, чтобы потом можно было легко найти, разные
 * документы, например делаем за клиента пассинг или страховку и т.д.». Played on made-up data: a job doing a passing and an insurance
 * for its customer, the documents kept with their files, found by plate, phone, words and kind, taken off and back.
 */

const job = (number = String(Math.floor(Math.random() * 90000) + 10000), phone = '050 111 2233') =>
  checkIn({ plate: { emirate: 'DXB', code: 'K', number }, make: 'Kia', model: 'Carnival', name: 'Docs Test', phone, docLanguage: 'en', complaint: 'RTA', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const pdf = (name: string) => new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], name, { type: 'application/pdf' });

describe('v1.101: a customer’s documents', () => {
  it('what a job’s lines say: an insurance, a passing, a registration — the next new document the first not kept yet', async () => {
    expect(docKindOfLine('COMPREHENSIVE MOTOR INSURANCE')).toBe('insurance');
    expect(docKindOfLine('INCSURANCE/RTA')).toBe('insurance');
    expect(docKindOfLine('RTA PASSING')).toBe('passing');
    expect(docKindOfLine('VEHICLE REGISTRATION RENEWAL (RTA)')).toBe('registration');
    expect(docKindOfLine('Страховка КАСКО')).toBe('insurance');
    expect(docKindOfLine('FRONT BRAKE PADS')).toBeUndefined();
    // «PASSING» only as a word
    expect(docKindOfLine('BYPASSING HOSE')).toBeUndefined();
    const lines = [
      { titleEn: 'FRONT WHEEL BEARING', kind: 'part' as const, approvalState: 'approved' as const },
      { titleEn: 'RTA PASSING', kind: 'labor' as const, approvalState: 'approved' as const },
      { titleEn: 'ADAMJEE INSURANCE', kind: 'labor' as const, approvalState: 'draft' as const },
      { titleEn: 'VEHICLE REGISTRATION RENEWAL', kind: 'labor' as const, approvalState: 'cancelled' as const },
    ];
    expect(docKindsOfJob(lines)).toEqual(['passing', 'insurance']);
    expect(nextDocKind(lines, [{ kind: 'passing' }])).toBe('insurance');
    expect(nextDocKind(lines, [{ kind: 'passing' }, { kind: 'insurance' }])).toBe('other');
    expect(nextDocKind(lines, [{ kind: 'passing', goneAt: '2026-12-20T10:00:00Z' }])).toBe('passing');
  });

  it('until when: in force, its last month, ended; the words in capitals', () => {
    expect(docState({}, '2026-12-20')).toBe('none');
    expect(docState({ until: '2027-12-20' }, '2026-12-20')).toBe('ok');
    expect(docState({ until: '2027-01-10' }, '2026-12-20')).toBe('soon');
    expect(docState({ until: '2026-12-19' }, '2026-12-20')).toBe('over');
    expect(docTitle('  adamjee   policy 2026 ')).toBe('ADAMJEE POLICY 2026');
    expect(docTitle('  ')).toBeUndefined();
  });

  it('kept on a job: its kind by the lines, its files (a photo — a paper, a PDF as it came); «Отменить» takes it away', async () => {
    const o = await job('74885', '050 765 4321');
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'RTA PASSING', unitPriceFils: 17000 });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ADAMJEE INSURANCE', unitPriceFils: 168000 });
    expect(await kindForJob(o.id)).toBe('passing');
    const order = (await db.orders.get(o.id))!;
    const done = await keepDoc({ customerId: order.customerId, vehicleId: order.vehicleId, orderId: o.id, kind: 'passing', title: ' rta test 2026 ', until: '2027-12-19', add: [pdf('passing.pdf')], drop: [] });
    const row = (await docById(done.id))!;
    expect([row.d.kind, row.d.title, row.d.until, row.order?.number]).toEqual(['passing', 'RTA TEST 2026', '2027-12-19', order.number]);
    expect(row.files.map((m) => [m.kind, m.name, m.slot, m.ownerType])).toEqual([['pdf', 'passing.pdf', 'clientDoc', 'clientDoc']]);
    // a photo of a document is a paper (its scan to print)
    expect(paperKindOf({ kind: 'photo', slot: 'clientDoc' })).toBe('sure');
    // the next on this job: the insurance
    expect(await kindForJob(o.id)).toBe('insurance');
    await undoKeepDoc(done);
    expect(await db.clientDocs.get(done.id)).toBeUndefined();
    expect(await db.media.get(done.added[0])).toBeUndefined();
  });

  it('found again: by plate, phone, words, kind, job — a customer’s all, a car’s own; taken off and back', async () => {
    const a = await job('74885', '050 765 4321');
    const b = await job('11223', '055 000 1122');
    const oa = (await db.orders.get(a.id))!;
    const ob = (await db.orders.get(b.id))!;
    const ins = await keepDoc({ customerId: oa.customerId, vehicleId: oa.vehicleId, orderId: a.id, kind: 'insurance', title: 'Adamjee', add: [], drop: [] });
    const eid = await keepDoc({ customerId: oa.customerId, kind: 'emiratesId', add: [pdf('eid.pdf')], drop: [] });
    await keepDoc({ customerId: ob.customerId, vehicleId: ob.vehicleId, kind: 'passing', add: [pdf('p.pdf')], drop: [] });
    const all = await loadDocs();
    expect(all).toHaveLength(3);
    const find = (q: string) => all.filter((r) => docMatches(r.d, r.who, q, r.d.kind === 'insurance' ? 'Страховка insurance' : r.d.kind)).map((r) => r.d.id);
    expect(find('74885')).toEqual([ins.id]);
    expect(find('K74885')).toEqual([ins.id]);
    expect(find('0507654')).toEqual(expect.arrayContaining([ins.id, eid.id]));
    expect(find('adamjee')).toEqual([ins.id]);
    expect(find('страховка')).toEqual([ins.id]);
    expect(find(`№${oa.number}`)).toEqual([ins.id]);
    // a customer's: all theirs; a car's: its own and the customer's asked with it
    expect((await docsOf({ customerId: oa.customerId })).map((r) => r.d.id).sort()).toEqual([ins.id, eid.id].sort());
    expect((await docsOf({ vehicleId: oa.vehicleId })).map((r) => r.d.id)).toEqual([ins.id]);
    // the car asked about first
    expect((await docsOf({ customerId: oa.customerId, vehicleId: oa.vehicleId }))[0].d.id).toBe(ins.id);
    await removeDoc(ins.id);
    expect((await loadDocs()).map((r) => r.d.id)).not.toContain(ins.id);
    await restoreDoc(ins.id);
    expect((await loadDocs()).map((r) => r.d.id)).toContain(ins.id);
  });

  it('a change: the words and day as typed, a file taken off and put back by «Отменить»', async () => {
    const a = await job();
    const oa = (await db.orders.get(a.id))!;
    const first = await keepDoc({ customerId: oa.customerId, vehicleId: oa.vehicleId, kind: 'insurance', title: 'AXA', until: '2027-01-01', add: [pdf('a.pdf')], drop: [] });
    const again = await keepDoc({ id: first.id, kind: 'insurance', title: '', until: undefined, add: [pdf('b.pdf')], drop: [first.added[0]] });
    let row = (await docById(first.id))!;
    expect([row.d.title, row.d.until, row.d.customerId, row.files.map((m) => m.name)]).toEqual([undefined, undefined, oa.customerId, ['b.pdf']]);
    await undoKeepDoc(again);
    row = (await docById(first.id))!;
    expect([row.d.title, row.d.until, row.files.map((m) => m.name)]).toEqual(['AXA', '2027-01-01', ['a.pdf']]);
  });
});
