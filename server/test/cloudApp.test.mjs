import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openControl } from '../src/cloud/control.mjs';
import { cleanDir, jpeg, ORIGIN, startCloud, tmpDir } from '../test-help/cloud.mjs';

/* What the app asks of the commercial server beside the contract of before: what it is, what a code is for, what stands in a refusal. */

const AT = '2026-11-25T08:00:00.000Z';
const dirs = [tmpDir(), tmpDir()];
let s;
let shut;
before(async () => {
  s = await startCloud(dirs[0]);
  shut = await startCloud(dirs[1], { env: { SIGNUP: 'off' } });
});
after(async () => {
  await s.stop();
  await shut.stop();
  dirs.forEach(cleanDir);
});

describe('the app’s questions', () => {
  it('what it is: asked with no key, from the app’s own address', async () => {
    const r = await s.ask('/api/health', { headers: { Origin: ORIGIN } });
    assert.deepEqual([r.status, r.kind, r.api, r.signup], [200, 'cloud', 1, true]);
    assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal((await s.ok('/api/health', { via: true })).kind, 'cloud');
    assert.equal((await shut.ok('/api/health')).signup, false);
    assert.equal((await s.ask('/api/health', { headers: { Origin: 'https://other.example' } })).headers.get('access-control-allow-origin'), null);
  });

  it('what a code is for — and it is not spent by the asking; a wrong one is counted', async () => {
    const a = await s.signUp('owner.code');
    const { code } = await s.ok('/api/account/invite', { token: a.token, body: { role: 'mechanic' } });
    for (let i = 0; i < 2; i++) {
      const r = await s.ok('/api/account/code', { body: { code } });
      assert.deepEqual([r.kind, r.role, r.garage], ['member', 'mechanic', 'Garage of owner.code']);
    }
    const own = await s.ok('/api/account/device-code', { token: a.token, body: {} });
    assert.equal((await s.ok('/api/account/code', { body: { code: own.code } })).kind, 'device');
    assert.equal((await s.ok('/api/pair', { body: { code, name: 'Phone' } })).role, 'mechanic');
    const last = [];
    for (let i = 0; i < 12; i++) last.push((await shut.ask('/api/account/code', { body: { code: '000000000000' } })).code);
    assert.equal(last[0], 'wrong_code');
    assert.equal(last.at(-1), 'too_many');
  });

  it('a refusal to a mechanic has the record as he sees it, or none', async () => {
    const a = await s.signUp('owner.refused');
    await s.push(a, { t: 'orders', k: 'o1', d: { id: 'o1', number: 501, stage: 'in_progress', createdAt: AT } }, { t: 'items', k: 'i1', d: { id: 'i1', orderId: 'o1', kind: 'part', titleEn: 'PADS', unitPriceFils: 777777, createdAt: AT } }, { t: 'payments', k: 'p1', d: { id: 'p1', amountFils: 777777 } });
    const m = await s.member(a, 'mechanic', 'mech.refused');
    const gone = await s.push(m, { t: 'items', k: 'i1', d: null });
    assert.deepEqual([gone.status, gone.code, gone.d.titleEn], [403, 'no_delete', 'PADS']);
    for (const r of [gone, await s.push(m, { t: 'payments', k: 'p1', d: { id: 'p1' } }), await s.push(m, { t: 'items', k: 'i2', d: { id: 'i2', orderId: 'o1' } })]) assert.doesNotMatch(r.text, /777777|Fils/);
    assert.equal((await s.push(m, { t: 'payments', k: 'p1', d: { id: 'p1' } })).d, null);
  });

  it('copies sent after a base came back: a mechanic’s own notes are taken again, nobody else’s, nothing over what is there', async () => {
    const a = await s.signUp('owner.again');
    await s.push(a, { t: 'orders', k: 'o1', d: { id: 'o1', number: 501, stage: 'in_progress', createdAt: AT } });
    const m = await s.member(a, 'mechanic', 'mech.again');
    const note = (k, byUser, orderId = 'o1') => ({ t: 'notes', k, c: 1, d: { id: k, orderId, kind: 'text', text: 'pads are done', createdAt: AT, byUser } });
    const r = await s.push(m, note('n1', m.user.id), note('n2', a.user.id), note('n3', undefined), note('n4', m.user.id, 'not back yet'), { t: 'orders', k: 'o1', c: 1, d: { id: 'o1', stage: 'ready' } });
    assert.equal(r.status, 200);
    const all = (await s.pull(a)).changes;
    assert.deepEqual(all.filter((c) => c.t === 'notes').map((c) => [c.k, c.d.byUser]), [['n1', m.user.id]]);
    await s.push(a, { t: 'notes', k: 'n1', d: null });
    assert.equal((await s.push(m, note('n1', m.user.id))).status, 200);
    assert.equal(s.cloud.garages.get(a.garage.id).store.record('notes', 'n1'), undefined);
  });

  it('a garage made twice by the same words is the one there is, and it says so; a code says how long it is good', async () => {
    const words = { install: 'install-first-device' };
    const one = await s.signUp('owner.twice', words);
    await s.push(one, { t: 'settings', k: 'main', d: { id: 'main', trn: 'KEPT' } });
    const two = await s.signUp('owner.twice', { install: 'install-second-device' });
    assert.deepEqual([one.made, one.records, two.made, two.garage.id === one.garage.id, two.rejoined, two.records], [true, 0, false, true, false, 1]);
    const again = await s.signUp('owner.twice', words);
    assert.deepEqual([again.made, again.rejoined], [false, true]);
    assert.equal((await s.ok('/api/account/invite', { token: again.token, body: { role: 'admin' } })).minutes, 15);
  });

  it('a customer’s page says there is no assistant', async () => {
    const a = await s.signUp('owner.page');
    await s.ok('/api/client/page', { token: a.token, body: { id: 'pageNoAi01', page: { car: { title: 'Car' }, visits: [] }, media: [] } });
    assert.equal((await s.ok('/api/c/pageNoAi01')).ai, false);
  });
});

describe('a garage brought back from a copy, its mechanic the first to come', () => {
  it('what is of a job not back yet is named, all of it at once, and kept by his device; of a job deleted — refused for good', async () => {
    const dir = tmpDir();
    let x = await startCloud(dir);
    try {
      const a = await x.signUp('owner.back');
      const order = (k) => ({ t: 'orders', k, d: { id: k, number: 601, stage: 'in_progress', createdAt: AT } });
      const line = { t: 'items', k: 'i1', d: { id: 'i1', orderId: 'lost', kind: 'labor', titleEn: 'WORK', approvalState: 'approved', unitPriceFils: 500, done: false, createdAt: AT } };
      await x.push(a, order('here'), order('deleted'));
      await x.push(a, { t: 'orders', k: 'deleted', d: null });
      const m = await x.member(a, 'mechanic', 'mech.back');
      const note = (k, orderId, more) => ({ t: 'notes', k, ...more, d: { id: k, orderId, kind: 'text', text: 'done', createdAt: AT, byUser: m.user.id } });
      const moved = { t: 'orders', k: 'lost', d: { id: 'lost', number: 602, stage: 'quality_check', createdAt: AT } };
      const marked = { ...line, d: { id: 'i1', orderId: 'lost', kind: 'labor', titleEn: 'WORK', approvalState: 'approved', done: true, doneAt: AT, createdAt: AT } };
      // Never brought back: nobody else has such a job — refused, as ever.
      assert.equal((await x.push(m, moved)).code, 'no_create');
      await x.stop();
      const c = openControl(dir);
      c.wentBack(a.garage.id, 50);
      c.close();
      x = await startCloud(dir);

      const r = await x.push(m, note('ok', 'here'), note('n1', 'lost'), moved, marked, note('copy', 'lost', { c: 1 }), { ...note('other', 'lost', { c: 1 }), d: { ...note('other', 'lost').d, byUser: a.user.id } });
      assert.deepEqual([r.status, r.code, r.t, r.k, r.waits.map((w) => `${w.t} ${w.k}`)], [403, 'no_job', 'notes', 'n1', ['notes n1', 'orders lost', 'items i1', 'notes copy']]);
      assert.equal((await x.push(m, note('n2', 'deleted'))).code, 'no_create');
      const { store } = x.cloud.garages.get(a.garage.id);
      assert.equal(store.record('notes', 'ok'), undefined, 'nothing of such a batch is written');
      // His photo of that job: the record first, its file all the same.
      await x.push(m, { t: 'media', k: 'shot', d: { id: 'shot', ownerType: 'order', ownerId: 'lost', slot: 'photo', kind: 'photo', mime: 'image/jpeg', createdAt: AT } });
      assert.equal((await x.call('/api/media/shot/blob', { token: m.token, body: jpeg(1) })).status, 200);

      // The line back before its job: still waits; the job back — all of it goes.
      await x.push(a, line);
      assert.equal((await x.push(m, marked)).code, 'no_job');
      await x.push(a, { ...moved, d: { ...moved.d, stage: 'in_progress', customerId: 'c1' } });
      assert.equal((await x.push(m, note('n1', 'lost'), moved, marked)).status, 200);
      assert.deepEqual([store.record('orders', 'lost').stage, store.record('items', 'i1').done, store.record('items', 'i1').unitPriceFils, !!store.record('notes', 'n1')], ['quality_check', true, 500, true]);
    } finally {
      await x.stop();
      cleanDir(dir);
    }
  });
});
