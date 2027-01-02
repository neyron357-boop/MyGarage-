import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MECHANIC_TABLES, mergeChange, viewOf } from '../src/cloud/mechanic.mjs';
import { noContact, noMoney, unblot } from '../src/cloud/words.mjs';
import { mayCall, mayChangeRole, mayInvite, mayRemove, routeOf, suspendedMayAsk, suspendedMayCall } from '../src/cloud/policy.mjs';
import { cleanDir, jpeg, shaOf, startCloud, tmpDir } from '../test-help/cloud.mjs';

/* A mechanic's device: the work — and never money, a customer, a supplier; what it sends never erases what it was not shown. */

const AT = '2026-11-25T08:00:00.000Z';
/** Records with everything the app keeps in them (app/src/domain/types.ts), the sums and people invented. */
const SECRET = 'SECRET';
const R = {
  settings: { id: 'main', name: 'Example Auto', setupDone: true, phone: '+77010000001', bankDetails: SECRET, trn: SECRET, vatRateBp: 500, laborRateFils: 1234567, labourRates: { a: [1234567] }, owner: { name: SECRET } },
  customers: { id: 'c1', name: SECRET, phone: '+77010000002' },
  orders: {
    id: 'o1', number: 501, customerId: 'c1', vehicleId: 'v1', stage: 'in_progress', outcome: 'in_progress', complaint: 'noise, call +7 701 000 00 02, budget 1234567 KZT', mechanicIds: ['e1'], createdAt: AT,
    driver: { id: 'd1', name: SECRET, phone: '+77010000003' }, waived: { at: AT, fils: 1234567 }, asks: [{ to: SECRET }], waSent: [{ key: SECRET }], removedLines: [{ item: { unitPriceFils: 1234567 } }], imported: { totalFils: 1234567, paidFils: 1234567 },
    lineGroups: [{ id: 'g1', name: 'Front', createdAt: AT, secretFils: 1234567 }], obdScans: [{ id: 's1', importedAt: AT, codes: [{ code: 'P0100', secret: SECRET }], intoAct: { secret: SECRET } }], qcChecks: { brakes: false },
  },
  vehicles: { id: 'v1', make: 'Nissan', model: 'Patrol', plate: { emirate: 'DXB', code: 'A', number: '1' }, customerId: 'c1', notes: SECRET, createdAt: AT },
  items: {
    id: 'i1', orderId: 'o1', kind: 'part', block: 'A', titleEn: 'FRONT PADS 350 AED', qty: 2, unit: 'pcs', unitPriceFils: 1234567, unitGrossFils: 1234567, costPriceFils: 1234567, purchaseVatFils: 1234567, lineOff: { grossFils: 1234567 }, supplierId: SECRET,
    offers: [{ costFils: 1234567, who: SECRET }], costBy: { fils: 1234567 }, shopSaid: { price: { fils: 1234567 } }, outsource: { priceFils: 1234567 }, shelf: [{ role: 'engineOil', qty: 4, costFils: 1234567 }], approvalState: 'approved', done: false, mediaIds: ['m1'], receiptMediaId: 'm2', createdAt: AT,
  },
  notes: { id: 'n1', orderId: 'o1', kind: 'text', text: 'pads done, paid 1234567 тенге', createdAt: AT },
  employees: { id: 'e1', name: 'Timur', role: 'mechanic', active: true, monthlySalaryFils: 1234567, phone: '+77010000004', history: [{ salaryFils: 1234567 }] },
  inspections: { id: 'in1', orderId: 'o1', kind: 'intake', step: 1, signerName: SECRET, signatureMediaId: SECRET, conditions: { testDriveAllowed: true, noCallLimitFils: 1234567, diagnosticsFeeFils: 1234567 }, warningLights: ['abs'], functionChecks: { horn: 'ok' }, policeReportNo: SECRET, createdAt: AT },
  stock: { id: 'st1', name: 'OIL', qty: 4, costFils: 1234567, supplierId: SECRET, createdAt: AT },
  media: { id: 'm1', ownerType: 'item', ownerId: 'i1', slot: 'photo', kind: 'photo', mime: 'image/jpeg', name: SECRET, size: 400, sha256: shaOf(jpeg(1)), locked: false, createdAt: AT },
  payments: { id: 'p1', orderId: 'o1', amountFils: 1234567 },
};
/** More of them: kinds that are not shown though their table is. */
const MORE = [
  ['items', { id: 'i2', orderId: 'o1', kind: 'discount', titleEn: 'DISCOUNT', unitPriceFils: 1234567 }],
  ['notes', { id: 'n2', orderId: 'o1', kind: 'text', text: 'supplier wrote', said: { by: 'supplier', who: SECRET, msg: 'x' } }],
  ['notes', { id: 'n3', orderId: '', kind: 'text', text: 'the garage’s own' }],
  ['notes', { id: 'n4', orderId: 'o1', kind: 'text', text: 'the customer wrote', ai: { from: 'client', span: '' } }],
  ['notes', { id: 'n5', orderId: 'o1', kind: 'voice', heard: true, mediaId: 'm6' }],
  ['events', { id: 'ev1', orderId: 'o1', at: AT, type: 'payment', payload: { amount: 1234567 } }],
  ['events', { id: 'ev2', orderId: 'o1', at: AT, type: 'item_added', payload: { itemId: 'i1', title: 'PADS 350 AED', fils: 1234567 } }],
  ['media', { id: 'm2', ownerType: 'item', ownerId: 'i1', slot: 'receipt', kind: 'photo', mime: 'image/jpeg', createdAt: AT }],
  ['media', { id: 'm3', ownerType: 'payment', ownerId: 'p1', slot: 'proof', kind: 'photo', mime: 'image/jpeg', createdAt: AT }],
  ['media', { id: 'm4', ownerType: 'inspection', ownerId: 'in1', slot: 'signature', kind: 'signature', mime: 'image/png', createdAt: AT }],
  ['media', { id: 'm5', ownerType: 'invoice', ownerId: 'inv1', slot: 'document_pdf', kind: 'pdf', mime: 'application/pdf', createdAt: AT }],
  ['media', { id: 'm6', ownerType: 'note', ownerId: 'n5', slot: 'voice', kind: 'audio', mime: 'audio/mp4', createdAt: AT }],
  ['media', { id: 'm7', ownerType: 'vehicle', ownerId: 'v1', slot: 'mulkiya', kind: 'photo', mime: 'image/jpeg', createdAt: AT }],
];
const LEAK = /1234567|SECRET|7010000|7 701|Fils|supplier|phone|350 AED|bank|salary|cost|price|offers|driver|waived|"imported"/i;

const dir = tmpDir();
let s;
let owner;
let mech;
let admin;
const stored = (t, k) => s.cloud.garages.get(owner.garage.id).store.record(t, k);

before(async () => {
  s = await startCloud(dir);
  owner = await s.signUp('owner.one');
  const list = [...Object.entries(R), ...MORE].map(([t, d]) => ({ t, k: d.id, d }));
  assert.equal((await s.push(owner, ...list)).status, 200);
  for (let i = 1; i <= 7; i++) await s.call(`/api/media/m${i}/blob`, { token: owner.token, body: jpeg(i) });
  admin = await s.member(owner, 'admin', 'admin.one');
  mech = await s.member(owner, 'mechanic', 'mech.one');
});
after(async () => {
  await s.stop();
  cleanDir(dir);
});

describe('the rules by themselves', () => {
  const r = (p) => routeOf(p);
  it('a new address of the API is closed to a mechanic, open to an owner', () => {
    assert.equal(mayCall('mechanic', 'GET', r('/api/something/new')), false);
    assert.equal(mayCall('owner', 'GET', r('/api/something/new')), true);
    assert.equal(mayCall('boss', 'GET', r('/api/status')), false);
    assert.equal(mayCall('admin', 'POST', r('/api/sync/replace')), false);
    assert.equal(mayCall('owner', 'POST', r('/api/sync/replace')), true);
    assert.equal(mayCall('mechanic', 'POST', r('/api/sync/pull')), false);
    assert.equal(mayCall('mechanic', 'DELETE', r('/api/media/a/blob')), false);
  });
  it('every address the server has: what a mechanic may ask is this list and no more', () => {
    const src = fs.readFileSync(fileURLToPath(new URL('../src/api.mjs', import.meta.url)), 'utf8');
    const paths = new Set([...src.matchAll(/'(\/api\/[a-z/-]*[a-z])'/g)].map((m) => m[1]));
    assert.ok(paths.size > 15);
    const open = [...paths].flatMap((p) => ['GET', 'POST'].filter((m) => mayCall('mechanic', m, r(p))).map((m) => `${m} ${p}`));
    assert.deepEqual(open.sort(), ['GET /api/scanners/status', 'GET /api/status', 'GET /api/sync/events', 'GET /api/sync/poll', 'GET /api/sync/pull', 'POST /api/diagnostics/batch', 'POST /api/scanners/heartbeat', 'POST /api/sync/push']);
  });
  it('people: who asks in, lets go, gives a role', () => {
    assert.deepEqual(['owner', 'admin', 'mechanic'].map((x) => ['owner', 'admin', 'mechanic'].filter((y) => mayInvite(x, y)).length), [3, 1, 0]);
    assert.deepEqual(['owner', 'admin', 'mechanic'].map((x) => ['owner', 'admin', 'mechanic'].filter((y) => mayRemove(x, y)).length), [3, 1, 0]);
    assert.ok(mayRemove('mechanic', 'mechanic', true));
    assert.deepEqual(['owner', 'admin', 'mechanic'].map(mayChangeRole), [true, false, false]);
  });
  it('a garage suspended: reading, not writing', () => {
    for (const [m, p, ok] of [['GET', '/api/sync/pull', true], ['HEAD', '/api/media/a/blob', true], ['POST', '/api/forget', true], ['POST', '/api/sync/push', false], ['PUT', '/api/media/a/blob', false], ['POST', '/api/sync/replace', false], ['POST', '/api/push/news', false]]) assert.equal(suspendedMayCall(m, r(p)), ok, p);
    assert.equal(suspendedMayAsk('m', { do: 'confirm' }), false);
    assert.equal(suspendedMayAsk('m', { do: 'view' }), true);
    assert.equal(suspendedMayAsk('o', { do: 'sub' }), false);
  });
  it('sums with a currency and phones are blotted out, sizes and numbers of parts stay', () => {
    for (const [was, is] of [['oil 5 l, 350 AED', 'oil 5 l, •••'], ['$120', '•••'], ['1 200,50 тенге всего', '••• всего'], ['сомнение 5 л', 'сомнение 5 л'], ['5 сомнений', '5 сомнений'], ['цена 5к руб.', 'цена •••.']]) assert.equal(noMoney(was), is, was);
    for (const [was, is] of [['call +7 701 123-45-67', 'call •••'], ['050 123 4567', '•••'], ['(050) 123-4567', '(•••'], ['pads 04465-33450', 'pads 04465-33450'], ['on 2026-11-25 10:30', 'on 2026-11-25 10:30'], ['205/55 R16', '205/55 R16']]) assert.equal(noContact(was), is, was);
    for (const was of ['AED: 850', 'AED - 850', '850-AED', '850/- AED', '850 dollars', 'Rs 850', '500р', '500 р.', '5 тыс руб', '٨٥٠ درهم', '850 د.إ', '300-400 AED', '₽ 500', 'john@mail.example', '050/123/4567', '050 - 123 - 4567', '٠٥٠١٢٣٤٥٦٧', '2050-12-34567', '\u202a+971 50 123 4567\u202c']) assert.match(noContact(was), /^[\u202a\u202c]*•••[\u202a\u202c]*$/, was);
    for (const [was, is] of [['tel0501234567', 'tel•••'], ['тел0501234567 после 5', 'тел••• после 5'], ['50 раз', '50 раз'], ['Audi RS 6 2019', 'Audi RS 6 2019'], ['A2044100123', 'A2044100123'], ['215/60/16 и 25.11.2026 10.30', '215/60/16 и 25.11.2026 10.30'], ['25/11/2026', '25/11/2026'], ['VIN WDB2030461A123456', 'VIN WDB2030461A123456']]) assert.equal(noContact(was), is, was);
    for (const [was, is] of [['BOSCH 0986494123 2 pcs', 'BOSCH 0986494123 2 pcs'], ['PADS ask +971501234567', 'PADS ask •••']]) assert.equal(noMoney(was), is, was);
    assert.equal(unblot('pay ••• to •••, now', 'pay 5 AED to 0501234567'), 'pay 5 AED to 0501234567, now');
    assert.equal(unblot('to •••', 'pay 5 AED to 0501234567'), undefined);
    const t = Date.now();
    noContact('1 '.repeat(50_000));
    noContact('1'.repeat(100_000));
    noContact('a@'.repeat(50_000));
    noContact('050-'.repeat(25_000));
    assert.ok(Date.now() - t < 1000, 'a long line costs no more than its length');
  });
  it('a field added to the app later is not shown until it is listed', () => {
    for (const [t, d] of Object.entries(R)) {
      const v = viewOf(t, { ...d, brandNewThing: SECRET, brandNew: { inside: SECRET } });
      assert.doesNotMatch(JSON.stringify(v ?? {}), LEAK, t);
      assert.ok(!v || !('brandNewThing' in v));
      // …nor an object put in the place of a simple value.
      const odd = viewOf(t, Object.fromEntries(Object.keys(d).map((k) => [k, k === 'kind' || k === 'id' || k === 'ownerType' || k === 'slot' || k === 'orderId' ? d[k] : { deep: SECRET }])));
      assert.doesNotMatch(JSON.stringify(odd ?? {}), /SECRET/, t);
    }
    assert.equal(viewOf('constructor', {}), undefined);
    for (const t of ['customers', 'suppliers', 'payments', 'invoices', 'expenses', 'salaryPayments', 'debts', 'versions', 'priceBook', 'partChecks', 'news', 'todos', 'clientLinks', 'clientDocs', 'messages', 'drivers', 'moneyLog', 'counters']) assert.ok(!MECHANIC_TABLES.includes(t), t);
  });
});

describe('a mechanic’s device', () => {
  it('takes the work alone', async () => {
    const r = await s.pull(mech);
    assert.doesNotMatch(JSON.stringify(r.changes), LEAK);
    const by = new Map(r.changes.map((c) => [`${c.t}/${c.k}`, c.d]));
    assert.equal(by.get('orders/o1').complaint, 'noise, call •••, budget •••');
    assert.deepEqual(by.get('orders/o1').lineGroups, [{ id: 'g1', createdAt: AT, name: 'Front' }]);
    assert.equal(by.get('items/i1').titleEn, 'FRONT PADS •••');
    assert.equal(by.get('items/i1').qty, 2);
    assert.equal(by.get('vehicles/v1').model, 'Patrol');
    assert.deepEqual(by.get('employees/e1'), { id: 'e1', name: 'Timur', role: 'mechanic', active: true });
    assert.deepEqual(by.get('inspections/in1').conditions, { testDriveAllowed: true });
    for (const k of ['customers/c1', 'payments/p1']) assert.ok(!by.has(k), k);
    for (const k of ['items/i2', 'notes/n2', 'notes/n3', 'notes/n4', 'notes/n5', 'events/ev1', 'media/m2', 'media/m3', 'media/m4', 'media/m5', 'media/m7']) assert.ok(!by.has(k), `${k}: not even its id`);
    // (its own changes too: the same view)
    assert.doesNotMatch(JSON.stringify((await s.ok('/api/sync/pull?since=0&own=1', { token: mech.token, via: true })).changes), LEAK);
    for (const r2 of [mech, await s.ok('/api/status', { token: mech.token })]) {
      assert.ok(!('payments' in r2.byTable) && !('customers' in r2.byTable) && !('bytes' in r2));
      assert.equal(r2.records, Object.values(r2.byTable).reduce((x, y) => x + y, 0));
    }
  });

  it('opens the photos of the work, not the papers, whatever address he asks', async () => {
    const see = async (id) => [(await s.call(`/api/media/${id}/blob`, { token: mech.token })).status, (await s.call(`/api/media/${id}/blob?d=${mech.deviceId}&k=${mech.mediaKey}`)).status, (await s.call(`/api/media/${id}/blob`, { token: mech.token, via: true })).status];
    assert.deepEqual(await see('m1'), [200, 200, 200]);
    for (const id of ['m2', 'm3', 'm4', 'm5', 'm6', 'm7', 'nothing']) assert.deepEqual(await see(id), [404, 404, 404], id);
  });

  it('asks nothing else of the garage', async () => {
    const no = [['/api/owner'], ['/api/owner', { do: 'make' }], ['/api/parts', { do: 'state' }], ['/api/client/info'], ['/api/client/page', {}], ['/api/push/key'], ['/api/push/subscribe', {}], ['/api/push/plan', {}], ['/api/push/news', {}], ['/api/sync/replace', { keys: {} }], ['/api/sync/numbers', {}], ['/api/claim', { key: 'x' }], ['/api/ai/status'], ['/api/wa/chats'], ['/api/anything']];
    for (const [p, body] of no) for (const via of [false, true]) assert.equal((await s.ask(p, { token: mech.token, body, via })).status, 403, p);
    assert.equal((await s.ask('/api/sync/replace', { token: admin.token, body: { keys: {} } })).status, 403, 'nor does an admin replace the garage’s data');
    assert.equal((await s.ask('/api/owner', { token: admin.token })).status, 200);
  });

  it('marks a line done: the prices he was not shown stay', async () => {
    const mine = (await s.pull(mech)).changes.find((c) => c.k === 'i1').d;
    const r = await s.push(mech, { t: 'items', k: 'i1', d: { ...mine, done: true, doneAt: AT, mediaIds: ['m9'], qty: 50, approvalState: 'draft', unitPriceFils: 1, supplierId: 'x' } });
    assert.equal(r.status, 200);
    assert.deepEqual(stored('items', 'i1'), { ...R.items, done: true, doneAt: AT, mediaIds: ['m1', 'm9'] });
    // What was refused comes back to him as it is.
    const got = (await s.pull(mech, r.rev - 1)).changes.find((c) => c.k === 'i1').d;
    assert.equal(got.qty, 2);
    assert.ok(!('unitPriceFils' in got));
    // Undone again.
    await s.push(mech, { t: 'items', k: 'i1', d: { ...got, done: false, doneAt: undefined } });
    assert.deepEqual(stored('items', 'i1'), { ...R.items, mediaIds: ['m1', 'm9'] });
    // The same as it is — nothing is written.
    const rev = (await s.ok('/api/status', { token: owner.token })).rev;
    await s.push(mech, { t: 'items', k: 'i1', d: viewOf('items', stored('items', 'i1')) });
    assert.equal((await s.ok('/api/status', { token: owner.token })).rev, rev);
  });

  it('moves the job within the work; the money, the words, the customer stay', async () => {
    const view = () => viewOf('orders', stored('orders', 'o1'));
    await s.push(mech, { t: 'orders', k: 'o1', d: { ...view(), stage: 'ready', readyAt: AT, mileageKm: 120_500, qcChecks: { brakes: true }, number: 9, complaint: 'other', customerId: 'c9', waived: null } });
    assert.deepEqual(stored('orders', 'o1'), { ...R.orders, stage: 'ready', readyAt: AT, mileageKm: 120_500, qcChecks: { brakes: true } });
    await s.push(mech, { t: 'orders', k: 'o1', d: { ...view(), stage: 'closed', closedAt: AT, mileageKm: 'much' } });
    assert.equal(stored('orders', 'o1').stage, 'ready');
    assert.equal(stored('orders', 'o1').mileageKm, 120_500);
    // A job locked by the manager is not touched at all.
    await s.push(owner, { t: 'orders', k: 'o1', d: { ...stored('orders', 'o1'), locked: { at: AT } } });
    await s.push(mech, { t: 'orders', k: 'o1', d: { ...view(), mileageKm: 5, locked: null } }, { t: 'items', k: 'i1', d: { ...viewOf('items', stored('items', 'i1')), done: true } });
    assert.equal(stored('orders', 'o1').mileageKm, 120_500);
    assert.equal(stored('items', 'i1').done, false);
    await s.push(owner, { t: 'orders', k: 'o1', d: R.orders });
  });

  it('adds a note and a photo, signed by the server as his; changes his own note alone', async () => {
    const bytes = jpeg(42);
    assert.equal((await s.call('/api/media/pm1/blob', { token: mech.token, body: bytes })).status, 200, 'the file first, as the app sends it');
    const media = { id: 'pm1', ownerType: 'note', ownerId: 'nm1', slot: 'photo', kind: 'photo', mime: 'image/jpeg', size: 400, sha256: shaOf(bytes), locked: false, createdAt: AT, secret: SECRET };
    const note = { id: 'nm1', orderId: 'o1', kind: 'photo', text: 'worn', mediaId: 'pm1', createdAt: AT, byUser: owner.user.id, rating: { stars: 5 } };
    assert.equal((await s.push(mech, { t: 'media', k: 'pm1', d: media }, { t: 'notes', k: 'nm1', d: note }, { t: 'events', k: 'em1', d: { id: 'em1', orderId: 'o1', at: AT, type: 'done', payload: { itemId: 'i1', title: 'PADS', amount: 5 } } })).status, 200);
    assert.deepEqual(stored('notes', 'nm1'), { id: 'nm1', orderId: 'o1', kind: 'photo', text: 'worn', mediaId: 'pm1', createdAt: AT, byUser: mech.user.id });
    assert.ok(!('secret' in stored('media', 'pm1')));
    assert.deepEqual(stored('events', 'em1').payload, { itemId: 'i1', title: 'PADS' });
    assert.equal((await s.call('/api/media/pm1/blob', { token: owner.token })).status, 200);
    assert.equal((await s.call('/api/media/pm1/blob', { token: mech.token })).status, 200);
    // (sent again after an answer lost on the way)
    assert.equal((await s.call('/api/media/pm1/blob', { token: mech.token, body: bytes })).status, 200);
    await s.push(mech, { t: 'notes', k: 'nm1', d: { ...note, text: 'very worn' } }, { t: 'notes', k: 'n1', d: { ...viewOf('notes', R.notes), text: 'mine now' } });
    assert.equal(stored('notes', 'nm1').text, 'very worn');
    assert.equal(stored('notes', 'n1').text, R.notes.text);
  });

  it('puts no file in the place of another, nor one of another kind', async () => {
    for (const [id, body, type] of [['m1', jpeg(9), 'image/jpeg'], ['m2', jpeg(9), 'image/jpeg'], ['pm1', jpeg(9), 'image/jpeg'], ['new1', jpeg(9), 'application/pdf'], ['new2', jpeg(9), 'text/html']]) assert.equal((await s.call(`/api/media/${id}/blob`, { token: mech.token, body, headers: { 'Content-Type': type } })).status, 403, id);
    assert.equal((await s.call('/api/media/m2/card', { token: mech.token, body: jpeg(9) })).status, 403);
    assert.equal(Buffer.from(await (await s.call('/api/media/m1/blob', { token: owner.token })).arrayBuffer()).at(-1), 1);
    // A photo in parts goes the same way.
    const big = Buffer.from(jpeg(8, 3000));
    for (const at of [0, 2000]) {
      const r = await s.call(`/api/media/parts1/blob?at=${at}&total=3000`, { token: mech.token, body: new Uint8Array(big.subarray(at, at + 2000)) });
      assert.equal(r.status, 200);
    }
    assert.equal((await s.call('/api/media/parts1/blob', { token: owner.token })).headers.get('content-length'), '3000');
    const left = fs.readdirSync(path.join(dir, 'garages', owner.garage.id, 'Служебное', 'mechanics'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    assert.deepEqual(left.map((f) => f.name), [], 'nothing is left of what was refused');
  });

  it('a batch with something not his is refused whole, with a word for it', async () => {
    const good = { t: 'notes', k: 'nm2', d: { id: 'nm2', orderId: 'o1', kind: 'text', text: 'x', createdAt: AT } };
    const cases = [
      [{ t: 'payments', k: 'p9', d: { id: 'p9', amountFils: 1 } }, 'forbidden'],
      [{ t: 'customers', k: 'c1', d: { id: 'c1' } }, 'forbidden'],
      [{ t: 'partChecks', k: 'x', d: {} }, 'forbidden'],
      [{ t: 'constructor', k: 'x', d: {} }, 'forbidden'],
      [{ t: 'employees', k: 'e1', d: { id: 'e1', monthlySalaryFils: 0 } }, 'forbidden'],
      [{ t: 'scanDiags', k: 'x', d: {} }, 'forbidden'],
      [{ t: 'orders', k: 'o9', d: { id: 'o9', number: 502 } }, 'no_create'],
      [{ t: 'items', k: 'i9', d: { id: 'i9', orderId: 'o1', kind: 'part' } }, 'no_create'],
      [{ t: 'items', k: 'i2', d: { id: 'i2' } }, 'forbidden'],
      [{ t: 'notes', k: 'n2', d: { id: 'n2', text: 'x' } }, 'forbidden'],
      [{ t: 'notes', k: 'n1', d: null }, 'no_delete'],
      [{ t: 'notes', k: 'nm1', d: null }, 'no_delete'],
      [{ t: 'notes', k: 'n9', d: { id: 'n9', orderId: 'nothing', kind: 'text', createdAt: AT } }, 'no_create'],
      [{ t: 'notes', k: 'rate:o1', d: { id: 'rate:o1', orderId: 'o1', kind: 'text', createdAt: AT } }, 'no_create'],
      [{ t: 'notes', k: 'n9', d: { id: 'n9', orderId: 'o1', kind: 'text', createdAt: '../../..' } }, 'bad_record'],
      [{ t: 'media', k: 'm20', d: { id: 'm20', ownerType: 'order', ownerId: 'o1', slot: 'receipt', kind: 'photo', mime: 'image/jpeg', createdAt: AT } }, 'no_create'],
      [{ t: 'media', k: 'm21', d: { id: 'm21', ownerType: 'order', ownerId: 'o1', slot: 'photo', kind: 'photo', mime: 'text/html', createdAt: AT } }, 'bad_record'],
      [{ t: 'events', k: 'e9', d: { id: 'e9', orderId: 'o1', at: AT, type: 'payment' } }, 'no_create'],
      [{ t: 'settings', k: 'main', d: { id: 'main', name: 'x' } }, 'forbidden'],
    ];
    for (const [bad, code] of cases) {
      const r = await s.push(mech, good, bad);
      assert.equal(r.status, 403, JSON.stringify(bad));
      assert.equal(r.code, code, JSON.stringify(bad));
      assert.equal(stored('notes', 'nm2'), undefined);
    }
    assert.equal((await s.ask('/api/sync/push', { token: mech.token, body: {} })).status, 400);
    // A first connection's copies (what came from the server) are passed by, whatever they are.
    assert.equal((await s.push(mech, { t: 'orders', k: 'o1', d: { id: 'o1', stage: 'intake' }, c: 1 })).status, 200);
    assert.equal(stored('orders', 'o1').stage, 'in_progress');
  });

  it('what the garage deleted meanwhile he does not bring back', async () => {
    await s.push(owner, { t: 'notes', k: 'nm1', d: null });
    const { rev } = await s.push(mech, { t: 'notes', k: 'nm1', d: { id: 'nm1', orderId: 'o1', kind: 'text', text: 'again', createdAt: AT } });
    assert.equal(stored('notes', 'nm1'), undefined);
    assert.equal((await s.pull(mech, rev - 1)).changes.find((c) => c.k === 'nm1').d, null);
  });

  it('two changes of one record in a batch are laid one over the other', () => {
    const ctx = { user: 'u1', record: () => ({ ...R.items, done: true }), wasDeleted: () => false };
    const r = mergeChange({ t: 'items', k: 'i1', d: { ...viewOf('items', { ...R.items, done: true }), done: false } }, { ...ctx, record: (t) => (t === 'items' ? { ...R.items, done: true } : R.orders) });
    assert.equal(r.d.done, false);
    assert.equal(r.d.unitPriceFils, 1234567);
  });

  it('the scanner’s tablet, signed in as a mechanic, only sends', async () => {
    const item = { key: 'SN1:5:2026-11-25', hash: 'a'.repeat(64), vid: 5, vehicle: { make: 'Nissan' }, systems: [], dtcs: [] };
    const r = await s.ok('/api/diagnostics/batch', { token: mech.token, body: { items: [item] } });
    assert.equal(r.acks[0].state, 'stored');
    await s.ok('/api/scanners/heartbeat', { token: mech.token, body: { app: '1' } });
    assert.ok((await s.pull(owner)).changes.some((c) => c.t === 'scanDiags'));
  });

  it('a mechanic made an admin: his old key is over, the new one sees everything', async () => {
    const was = mech;
    await s.ok('/api/account/members/role', { token: owner.token, body: { user: mech.user.id, role: 'admin' } });
    assert.equal((await s.ask('/api/sync/pull', { token: was.token })).status, 401);
    const now = await s.ok('/api/account/login', { body: { login: 'mech.one', password: 'long enough 1' } });
    assert.match((await s.pull(now)).text, /unitPriceFils/);
  });
});
