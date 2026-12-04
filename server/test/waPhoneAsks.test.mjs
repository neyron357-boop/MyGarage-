import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { createAskLimit, PAGE_PHONE_GUARD, PHONE_LIMITS, PHONE_WINDOW_MS, phoneAsksSaid } from '../whatsapp/phoneAsks.mjs';

/*
 * 04/12 (the owner: «Finished syncing with WhatsApp Business… каждую секунду… чтобы ватсап не забанил»): what the
 * garage's WhatsApp Web asks of the phone — WhatsApp Web played: a made-up module, nothing of WhatsApp's.
 */

describe("the bridge's own asks of the phone (createAskLimit)", () => {
  it('one at least 20 s after the last, 20 in an hour, 60 in a day — past that not asked', () => {
    let t = 0;
    const limit = createAskLimit({ now: () => t });
    assert.equal(limit.take().ok, true);
    t += 5_000;
    assert.deepEqual(limit.take(), { ok: false, why: 'gap' });
    assert.equal(limit.wait(), 15_000);
    t += 15_000;
    assert.equal(limit.take().ok, true);
    // an ask every 20 s: the 21st in the hour is not asked
    for (let i = 0; i < 18; i++) {
      t += 20_000;
      assert.equal(limit.take().ok, true);
    }
    t += 20_000;
    assert.deepEqual(limit.take(), { ok: false, why: 'hour' });
    // the next hours: 60 in the day, then nothing until a day has passed
    let taken = 20;
    while (taken < 60) {
      t += 3 * 60_000;
      if (limit.take().ok) taken++;
    }
    t += 3_600_000;
    assert.deepEqual(limit.take(), { ok: false, why: 'day' });
    t += 24 * 3_600_000;
    assert.equal(limit.take().ok, true);
  });
});

describe("WhatsApp Web's asks of the phone (PAGE_PHONE_GUARD)", () => {
  afterEach(() => {
    delete globalThis.window;
  });

  function page() {
    const sent = [];
    const files = [];
    const mod = { sendPeerDataOperationRequest: (op, body) => (sent.push({ op, body }), Promise.resolve('ok')) };
    const reupload = { RequestMediaReuploadManager: { requestMediaReupload: (msg) => (files.push(msg), Promise.resolve('uploaded')) } };
    const mods = { WAWebSendNonMessageDataRequest: mod, WAWebRequestMediaReuploadManager: reupload };
    globalThis.window = { require: (n) => mods[n] };
    return { sent, mod, files, reupload: reupload.RequestMediaReuploadManager };
  }

  it('history asks of its own — held back; the bridge\'s own ask (the gate open) — goes; counted', async () => {
    const { sent, mod } = page();
    const r = PAGE_PHONE_GUARD(PHONE_LIMITS, PHONE_WINDOW_MS);
    assert.equal(r.installed, true);
    // installed again (the bridge looks every half minute) — not wrapped twice
    assert.equal(PAGE_PHONE_GUARD(PHONE_LIMITS, PHONE_WINDOW_MS).installed, false);
    await assert.rejects(mod.sendPeerDataOperationRequest(3, { chatId: 'x' }), /held back/);
    await assert.rejects(mod.sendPeerDataOperationRequest(9, {}), /held back/);
    assert.equal(sent.length, 0);
    window.__mgPhoneGate = Date.now() + 10_000;
    assert.equal(await mod.sendPeerDataOperationRequest(3, { chatId: 'x' }), 'ok');
    window.__mgPhoneGate = 0;
    assert.deepEqual(sent.map((s) => s.op), [3]);
    const seen = PAGE_PHONE_GUARD(PHONE_LIMITS, PHONE_WINDOW_MS);
    assert.deepEqual(seen.held, { 3: 1, 9: 1 });
    assert.deepEqual(seen.asked, { 'ours:3': 1 });
  });

  it('a loop of its own (a state snapshot asked again and again) — a few in ten minutes, the rest held back', async () => {
    const { sent, mod } = page();
    PAGE_PHONE_GUARD(PHONE_LIMITS, PHONE_WINDOW_MS);
    const tries = [];
    for (let i = 0; i < 30; i++) tries.push(mod.sendPeerDataOperationRequest(6, {}).then(() => 'sent', () => 'held'));
    const got = await Promise.all(tries);
    assert.equal(got.filter((g) => g === 'sent').length, PHONE_LIMITS[6]);
    assert.equal(sent.length, PHONE_LIMITS[6]);
    // a message to be sent again (one that did not decrypt) — as many as come
    for (let i = 0; i < 30; i++) await mod.sendPeerDataOperationRequest(4, {});
    assert.equal(sent.filter((s) => s.op === 4).length, 30);
  });

  it('a file asked again of the phone (the cause of 04/12) — never by itself; only with the gate this bridge opens', async () => {
    const { files, reupload } = page();
    PAGE_PHONE_GUARD(PHONE_LIMITS, PHONE_WINDOW_MS);
    for (let i = 0; i < 25; i++) await assert.rejects(reupload.requestMediaReupload({ id: i }), /held back/);
    assert.equal(files.length, 0);
    window.__mgReuploadGate = Date.now() + 5000;
    assert.equal(await reupload.requestMediaReupload({ id: 'x' }), 'uploaded');
    window.__mgReuploadGate = 0;
    const seen = PAGE_PHONE_GUARD(PHONE_LIMITS, PHONE_WINDOW_MS);
    assert.equal(seen.held.reupload, 25);
    assert.equal(seen.asked['ours:reupload'], 1);
    assert.equal(seen.missing, undefined);
    assert.deepEqual(phoneAsksSaid(null, seen), { asked: 'ours file again 1', held: 'file again 25' });
  });

  it('no such module on the page — said, nothing installed', () => {
    globalThis.window = { require: () => { throw new Error('no module'); } };
    assert.equal(PAGE_PHONE_GUARD(PHONE_LIMITS, PHONE_WINDOW_MS).missing, true);
  });
});

describe('the log of the asks (phoneAsksSaid)', () => {
  it('what changed since the last look, in words; a page loaded again — counted from nothing', () => {
    const a = { asked: { 'ours:3': 1 }, held: {}, at: 1 };
    const b = { asked: { 'ours:3': 2, 6: 1 }, held: { 3: 4 }, at: 1 };
    assert.deepEqual(phoneAsksSaid(a, b), { asked: 'state snapshot 1, ours history 1', held: 'history 4' });
    assert.deepEqual(phoneAsksSaid(b, b), { asked: '', held: '' });
    const c = { asked: { 6: 1 }, held: {}, at: 2 };
    assert.deepEqual(phoneAsksSaid(b, c), { asked: 'state snapshot 1', held: '' });
    assert.deepEqual(phoneAsksSaid(null, a), { asked: 'ours history 1', held: '' });
  });
});
