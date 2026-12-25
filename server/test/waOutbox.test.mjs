import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { cleanItem, createOutbox, NA_WORDS, requestOf } from '../src/waOutbox.mjs';

/*
 * What goes by itself (v0.79): reports and requests kept on this computer and sent when WhatsApp answers — once, in
 * order, unhurried. The bridge is played here; nothing reaches WhatsApp.
 */

const fast = { message: [0, 0], chats: [0, 0] };

function setup({ media, waitMedia = 50 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-outbox-'));
  const said = [];
  const told = [];
  let up = true;
  let failWith = 0;
  const bridge = {
    async json(p, init = {}) {
      if (failWith) throw Object.assign(new Error('bridge says no'), { status: failWith });
      said.push({ p, body: init.body });
      if (p.startsWith('/number')) return p.includes('971500009999') ? { ok: false, chat: '' } : { ok: true, chat: '55512345678901@lid' };
      return { ok: true };
    },
    async file(x) {
      if (failWith) throw Object.assign(new Error('bridge says no'), { status: failWith });
      said.push({ p: '/file', name: x.name, caption: x.caption, mime: x.mime, doc: x.doc, size: x.bytes.length, chat: x.chat });
      return { ok: true };
    },
  };
  const store = { file: (id, variant) => (media?.[`${id}:${variant}`] ? { abs: media[`${id}:${variant}`], type: 'image/jpeg' } : undefined) };
  const box = createOutbox({ dir, store, bridge, ready: () => up, tell: (e) => told.push(e), pace: fast, waitMedia });
  /** The waiting item made due now (its «later» passed). */
  const due = () => {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'sent.json')) {
      const it = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      fs.writeFileSync(path.join(dir, f), JSON.stringify({ ...it, next: 0 }));
    }
  };
  return { dir, box, said, told, due, setUp: (v) => (up = v), failWith: (s) => (failWith = s), done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

describe('whatsapp outbox', () => {
  it('an item is checked: a key, a chat or a number, parts', () => {
    assert.throws(() => cleanItem({ key: 'x', chat: 'a@c.us', parts: [{ text: 'hi' }] }), /bad key/);
    assert.throws(() => cleanItem({ key: 'boss:1', parts: [{ text: 'hi' }] }), /no chat/);
    assert.throws(() => cleanItem({ key: 'boss:1', chat: 'not a chat', parts: [{ text: 'hi' }] }), /bad chat/);
    assert.throws(() => cleanItem({ key: 'boss:1', chat: '971500000001@c.us', parts: [] }), /bad parts/);
    assert.deepEqual(cleanItem({ key: 'boss:1', phone: '+971 50 000 0001', parts: [{ text: ' hi ' }], extra: 1 }), { key: 'boss:1', chat: '', phone: '971500000001', parts: [{ text: 'hi' }], gap: 0, title: '' });
  });

  it('v0.91.7 (#76): later — kept until its time, then sent; a time over a week ahead refused', async () => {
    assert.throws(() => cleanItem({ key: 'ask:1', chat: '971500000001@c.us', parts: [{ text: 'hi' }], after: Date.now() + 8 * 24 * 3600_000 }), /bad time/);
    // A time already past — at once, as an item without one.
    assert.equal(cleanItem({ key: 'ask:1', chat: '971500000001@c.us', parts: [{ text: 'hi' }], after: Date.now() - 1000 }).after, undefined);
    const t = setup();
    try {
      const at = Date.now() + 3600_000;
      const r = t.box.put({ key: 'ask:job1:b1:s1', phone: '971500000001', parts: [{ text: '1. FRONT BUMPER' }], after: at });
      assert.equal(r.state, 'queued');
      assert.equal(r.after, at);
      await t.box.tick();
      assert.deepEqual(t.said, []);
      assert.equal(t.box.list(['ask:job1:b1:s1'])[0].after, at);
      // Its time came: sent.
      t.due();
      await t.box.tick();
      assert.deepEqual(t.said.map((x) => x.p), ['/number?phone=971500000001', '/send']);
    } finally {
      t.done();
    }
  });

  it('v1.124: not after its time — «tomorrow at ten» is not said the day after, WhatsApp here or not; a person’s own time has no end', async () => {
    const t = setup();
    const late = (key) => {
      for (const f of fs.readdirSync(t.dir).filter((x) => x.endsWith('.json') && x !== 'sent.json')) {
        const it = JSON.parse(fs.readFileSync(path.join(t.dir, f), 'utf8'));
        if (it.key === key) fs.writeFileSync(path.join(t.dir, f), JSON.stringify({ ...it, next: 0, after: undefined, until: Date.now() - 1000 }));
      }
    };
    try {
      const put = (key) => t.box.put({ key, phone: '971500000001', parts: [{ text: 'We expect you tomorrow at 10:00' }], after: Date.now() + 900_000, until: Date.now() + 3 * 3600_000 });
      put('remind:booking:c1:o1:1');
      t.setUp(false);
      late('remind:booking:c1:o1:1');
      await t.box.tick();
      const it1 = t.box.list(['remind:booking:c1:o1:1'])[0];
      assert.deepEqual([it1.state, it1.error], ['failed', 'expired']);
      t.setUp(true);
      await t.box.tick();
      assert.deepEqual(t.said, []);
      // a tap on «Повторить» the next morning does not send it either
      assert.equal(t.box.retry('remind:booking:c1:o1:1').state, 'failed');
      t.due();
      await t.box.tick();
      assert.deepEqual(t.said, []);
      // asked again with a new end — it goes
      put('remind:booking:c1:o1:1');
      t.due();
      await t.box.tick();
      assert.deepEqual(t.said.map((x) => x.p), ['/number?phone=971500000001', '/send']);
      // «Отправить сейчас» — now, and not tomorrow either; a time past its end picked by hand — no end any more
      const ends = () => fs.readdirSync(t.dir).filter((f) => f !== 'sent.json' && JSON.parse(fs.readFileSync(path.join(t.dir, f), 'utf8')).until).length;
      for (const [key, change, end] of [['remind:follow:c1:o2', (k) => t.box.update(k, { after: 0 }), 1], ['remind:follow:c1:o3', (k) => t.box.update(k, { after: Date.now() + 20 * 3600_000 }), 0]]) {
        put(key);
        change(key);
        assert.equal(ends(), end);
        t.due();
        await t.box.tick();
        assert.equal(t.box.list([key])[0].state, 'sent');
      }
      assert.throws(() => cleanItem({ key: 'ask:1', chat: '971500000001@c.us', parts: [{ text: 'hi' }], until: Infinity }), /bad time/);
    } finally {
      t.done();
    }
  });

  it('sent once, in order, and never again under the same key — over a restart too', async () => {
    const t = setup();
    try {
      const pdf = Buffer.from('%PDF-1.4').toString('base64');
      const first = t.box.put({ key: 'boss:invoice:INV1', chat: '971500000001@c.us', parts: [{ text: 'Invoice INV-2026-351' }, { data: pdf, name: 'INV-2026-351.pdf', mime: 'application/pdf', doc: true, caption: 'PDF' }], title: 'Инвойс' }, 'iPhone');
      assert.equal(first.state, 'queued');
      assert.equal(t.box.put({ key: 'boss:invoice:INV1', chat: '971500000001@c.us', parts: [{ text: 'again' }] }).state, 'queued');
      await t.box.tick();
      assert.deepEqual(
        t.said.map((x) => x.p),
        ['/send', '/file'],
      );
      assert.deepEqual([t.said[1].name, t.said[1].doc, t.said[1].mime], ['INV-2026-351.pdf', true, 'application/pdf']);
      assert.equal(t.box.put({ key: 'boss:invoice:INV1', chat: '971500000001@c.us', parts: [{ text: 'again' }] }).state, 'sent');
      assert.equal(t.box.list(['boss:invoice:INV1'])[0].state, 'sent');
      assert.equal(t.told.at(-1).item.state, 'sent');
      assert.deepEqual(t.box.counts(), { queued: 0, failed: 0, sent: 1 });
      const again = createOutbox({ dir: t.dir, store: null, bridge: {}, ready: () => true, pace: fast });
      assert.equal(again.put({ key: 'boss:invoice:INV1', chat: '971500000001@c.us', parts: [{ text: 'x' }] }).state, 'sent');
    } finally {
      t.done();
    }
  });

  it("a number is found its chat first; one not on WhatsApp is said so and not tried again; retried and dropped by hand", async () => {
    const t = setup();
    try {
      t.box.put({ key: 'ask:job1:sup1:1', phone: '971507776655', parts: [{ text: '1. BRAKE PADS' }], gap: 0 });
      t.box.put({ key: 'ask:job1:sup2:1', phone: '971500009999', parts: [{ text: '1. BRAKE PADS' }] });
      await t.box.tick();
      await t.box.tick();
      assert.equal(t.said.find((x) => x.p === '/send').body.chat, '55512345678901@lid');
      const [a, b] = t.box.list(['ask:job1:sup1:1', 'ask:job1:sup2:1']);
      assert.equal(a.state, 'sent');
      assert.deepEqual([b.state, b.error], ['failed', 'the number is not on WhatsApp']);
      // v1.18.7 (the stress audit of 30/11, Е2): asked again under the same key after it failed — queued anew, not «failed».
      assert.equal(t.box.put({ key: 'ask:job1:sup2:1', phone: '971500009998', parts: [{ text: '1. BRAKE PADS' }] }).state, 'queued');
      await t.box.tick();
      assert.equal(t.box.list(['ask:job1:sup2:1'])[0].state, 'sent');
      t.box.put({ key: 'ask:job1:sup3:1', phone: '971500009999', parts: [{ text: '1. BRAKE PADS' }] });
      await t.box.tick();
      assert.equal(t.box.retry('ask:job1:sup3:1').state, 'queued');
      assert.equal(t.box.drop('ask:job1:sup3:1').state, 'dropped');
      assert.equal(t.box.list(['ask:job1:sup3:1'])[0].state, 'none');
    } finally {
      t.done();
    }
  });

  it('WhatsApp not answering: it waits and it is not a try; the item refused: failed', async () => {
    const t = setup();
    try {
      t.setUp(false);
      t.box.put({ key: 'wash:job1', chat: '120363000000000001@g.us', parts: [{ text: 'CAR WASH' }] });
      await t.box.tick();
      assert.equal(t.said.length, 0);
      t.setUp(true);
      t.failWith(503);
      await t.box.tick();
      let it = t.box.list(['wash:job1'])[0];
      assert.deepEqual([it.state, it.tries], ['queued', 0]);
      t.failWith(400);
      t.due();
      await new Promise((r) => setTimeout(r, 5));
      await t.box.tick();
      it = t.box.list(['wash:job1'])[0];
      assert.equal(it.state, 'failed');
      assert.deepEqual(t.box.counts(), { queued: 0, failed: 1, sent: 0 });
    } finally {
      t.done();
    }
  });

  it('a photo the server keeps goes as a picture; one still on the phone is waited for, then its words go', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-outbox-media-'));
    const jpg = path.join(dir, 'car.jpg');
    fs.writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
    // (the wait for a photo is long enough here for the first picture to be read and sent on a slow disk)
    const t = setup({ media: { 'car1:card': jpg }, waitMedia: 1500 });
    try {
      t.box.put({ key: 'work:checkin:job1', chat: '120363000000000002@g.us', parts: [{ media: 'car1', caption: 'Toyota Camry · DXB A 12345' }] });
      t.box.put({ key: 'work:checkin:job2', chat: '120363000000000002@g.us', parts: [{ media: 'notHere', caption: 'Nissan Patrol', fallback: 'Nissan Patrol (no photo)' }] });
      await t.box.tick();
      assert.deepEqual([t.said[0].p, t.said[0].caption, t.said[0].size], ['/file', 'Toyota Camry · DXB A 12345', 7]);
      await t.box.tick();
      assert.equal(t.box.list(['work:checkin:job2'])[0].error, 'waiting for the photo');
      await new Promise((r) => setTimeout(r, 1600));
      t.due();
      await t.box.tick();
      assert.equal(t.said.at(-1).body.text, 'Nissan Patrol (no photo)');
      assert.equal(t.box.list(['work:checkin:job2'])[0].state, 'sent');
    } finally {
      t.done();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('v1.19.3: a note forwarded — its own file (not the card), a video by its type, a recording as a voice message; over 64 MB — not sent', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-outbox-note-'));
    const put = (name, bytes) => (fs.writeFileSync(path.join(dir, name), bytes), path.join(dir, name));
    const files = {
      'p1:card': { abs: put('p1c.jpg', Buffer.alloc(5)), type: 'image/jpeg' },
      'p1:blob': { abs: put('p1.jpg', Buffer.alloc(9)), type: 'image/jpeg' },
      'v1:blob': { abs: put('v1.mp4', Buffer.alloc(11)), type: 'video/mp4' },
      'a1:blob': { abs: put('a1.m4a', Buffer.alloc(7)), type: 'audio/mp4' },
      'big:blob': { abs: put('big.mp4', Buffer.alloc(3)), type: 'video/mp4', size: 65 * 1024 * 1024 },
    };
    const said = [];
    const bridge = {
      json: async (p, init) => (said.push({ p, body: init?.body }), { ok: true }),
      file: async (x) => (said.push({ p: '/file', name: x.name, mime: x.mime, size: x.bytes.length, voice: x.voice, round: x.round }), { ok: true }),
    };
    const box = createOutbox({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-outbox-')), store: { file: (id, v) => files[`${id}:${v}`] }, bridge, ready: () => true, pace: fast, waitMedia: 50 });
    try {
      // #83: a circle — `round`, WhatsApp's round video message
      box.put({ key: 'note:fwd:1', chat: '971500000001@c.us', parts: [{ media: 'p1', full: true, caption: 'brake' }, { media: 'v1', full: true }, { media: 'a1', voice: true }, { media: 'v1', full: true, round: true }] });
      await box.tick();
      assert.deepEqual(
        said.map((x) => [x.name, x.mime, x.size, x.voice, x.round]),
        [
          ['p1.jpg', 'image/jpeg', 9, false, false],
          ['v1.mp4', 'video/mp4', 11, false, false],
          ['a1.m4a', 'audio/mp4', 7, true, false],
          ['v1.mp4', 'video/mp4', 11, false, true],
        ],
      );
      box.put({ key: 'note:fwd:2', chat: '971500000001@c.us', parts: [{ media: 'big', full: true }] });
      await box.tick();
      assert.equal(box.list(['note:fwd:2'])[0].state, 'failed');
      assert.equal(said.length, 4);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('an item left half-sent by a stopped server goes on from the part it reached', async () => {
    const t = setup();
    try {
      t.box.put({ key: 'client:job1', chat: '120363000000000003@g.us', parts: [{ text: 'one' }, { text: 'two' }, { text: 'three' }] });
      const f = fs.readdirSync(t.dir).find((x) => x.endsWith('.json') && x !== 'sent.json');
      const it = JSON.parse(fs.readFileSync(path.join(t.dir, f), 'utf8'));
      fs.writeFileSync(path.join(t.dir, f), JSON.stringify({ ...it, state: 'sending', done: 2 }));
      const box = createOutbox({ dir: t.dir, store: null, bridge: { json: async (p, init) => (t.said.push({ p, body: init?.body }), { ok: true }) }, ready: () => true, pace: fast });
      await box.tick();
      assert.deepEqual(
        t.said.map((x) => x.body?.text),
        ['three'],
      );
    } finally {
      t.done();
    }
  });
  it('v1.10: in turn — the next supplier asked at its time; held when one before it wrote; changed by the app, it goes', async () => {
    const t = setup();
    try {
      const since = Date.now();
      t.box.put({ key: 'ask:job1:b1:s1', phone: '971500001111', parts: [{ text: 'brake pads' }] });
      await t.box.tick();
      assert.equal(t.box.list(['ask:job1:b1:s1'])[0].state, 'sent');
      const gate = { keys: ['ask:job1:b1:s1'], phones: ['971500001111'], since };
      t.box.put({ key: 'ask:job1:b1:s2', phone: '971500002222', parts: [{ text: 'brake pads' }], after: Date.now() + 20 * 60_000, gate });
      t.box.put({ key: 'ask:job1:b1:s3', phone: '971500003333', parts: [{ text: 'brake pads' }], after: Date.now() + 40 * 60_000, gate });
      // somebody else wrote: nothing held
      t.box.heard({ chat: '971509999999@c.us', t: Date.now() });
      assert.deepEqual(t.box.list(['ask:job1:b1:s2', 'ask:job1:b1:s3']).map((x) => x.state), ['queued', 'queued']);
      // the first supplier answered (WhatsApp named its chat by the id it sent to): both steps after it held
      t.box.heard({ chat: '55512345678901@lid', t: Date.now() + 1 });
      assert.deepEqual(t.box.list(['ask:job1:b1:s2', 'ask:job1:b1:s3']).map((x) => x.state), ['held', 'held']);
      t.due();
      await t.box.tick();
      assert.equal(t.said.filter((x) => x.p === '/send').length, 1, 'held — not sent by itself');
      // the app read «not available»: the next one now, for what is still missing; the one after — later, gated anew
      const now2 = Date.now() + 5;
      t.box.update('ask:job1:b1:s2', { after: 0, parts: [{ text: 'brake pads only' }], gate: { ...gate, since: now2 } });
      t.box.update('ask:job1:b1:s3', { after: Date.now() + 20 * 60_000, gate: { keys: ['ask:job1:b1:s1', 'ask:job1:b1:s2'], phones: [], since: now2 } });
      await t.box.tick();
      assert.equal(t.box.list(['ask:job1:b1:s2'])[0].state, 'sent');
      assert.equal(t.said.at(-1).body.text, 'brake pads only');
      assert.equal(t.box.list(['ask:job1:b1:s3'])[0].state, 'queued');
      assert.throws(() => t.box.update('ask:job1:b1:s2', { after: 0 }), /no such item/);
    } finally {
      t.done();
    }
  });

  it('v1.10: at its time a step asks WhatsApp whether one before it wrote (a server restarted heard nothing)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-outbox-'));
    const sentTexts = [];
    let answer = [];
    const bridge = {
      async json(p, init = {}) {
        if (p.startsWith('/number')) return { ok: true, chat: `${p.split('=')[1]}@c.us` };
        if (p.startsWith('/messages')) return { messages: answer };
        if (p === '/send') sentTexts.push(init.body.text);
        return { ok: true };
      },
    };
    try {
      const box = createOutbox({ dir, store: null, bridge, ready: () => true, pace: fast });
      const since = Date.now() - 60_000;
      box.put({ key: 'ask:job2:b:s2', phone: '971500002222', parts: [{ text: 'mirror' }], gate: { keys: [], phones: ['971500001111'], since } });
      answer = [{ id: 'a', me: false, t: since + 10_000, text: 'checking' }];
      await box.tick();
      assert.equal(box.list(['ask:job2:b:s2'])[0].state, 'held');
      assert.equal(box.list(['ask:job2:b:s2'])[0].heard, since + 10_000);
      box.update('ask:job2:b:s2', { gate: { keys: [], phones: ['971500001111'], since: since + 10_000 } });
      // only our own message since — it goes
      answer = [{ id: 'b', me: true, t: since + 20_000, text: 'ok' }];
      await box.tick();
      assert.deepEqual(sentTexts, ['mirror']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('v1.10.1: held for the manager (a late price) — not sent at its time; who wrote is said; changed again — it goes', async () => {
    const t = setup();
    try {
      t.box.put({ key: 'ask:job3:b:s1', phone: '971500001111', parts: [{ text: 'pads' }] });
      await t.box.tick();
      t.box.put({ key: 'ask:job3:b:s2', phone: '971500002222', parts: [{ text: 'pads' }], after: Date.now() + 20 * 60_000, gate: { keys: ['ask:job3:b:s1'], phones: ['971500001111'], since: Date.now() - 1000 } });
      t.box.heard({ chat: '971500001111@c.us', phone: '971500001111', t: Date.now() });
      assert.equal(t.box.list(['ask:job3:b:s2'])[0].heardFrom, '971500001111');
      t.box.update('ask:job3:b:s2', { hold: true, after: 0 });
      t.due();
      await t.box.tick();
      assert.equal(t.box.list(['ask:job3:b:s2'])[0].state, 'held');
      assert.equal(t.said.filter((x) => x.p === '/send').length, 1);
      t.box.update('ask:job3:b:s2', { after: 0, gate: { keys: ['ask:job3:b:s1'], phones: [], since: Date.now() + 5 } });
      await t.box.tick();
      assert.equal(t.box.list(['ask:job3:b:s2'])[0].state, 'sent');
    } finally {
      t.done();
    }
  });
  it('v1.10.3: a held step decided here — the AI reads the supplier before it: «no» — it goes now, the next one timed from now; only the next one in the queue is decided', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-outbox-'));
    const texts = [];
    const chats = {};
    let asked = null;
    let says = 'no';
    const bridge = {
      async json(p, init = {}) {
        if (p.startsWith('/number')) return { ok: true, chat: `${p.split('=')[1]}@c.us` };
        if (p.startsWith('/messages')) return { messages: chats[decodeURIComponent(p.split('chat=')[1].split('&')[0])] ?? [] };
        if (p === '/send') texts.push([init.body.chat, init.body.text]);
        return { ok: true };
      },
    };
    const think = async (q) => ((asked = q), { parts: q.parts.map((_, n) => ({ n: n + 1, state: says })) });
    try {
      const box = createOutbox({ dir, store: null, bridge, ready: () => true, pace: fast, think });
      const text = '*Nissan Patrol 2018*\nVIN: JN1TANY62U0000000\n\n1. STEERING PUMP MOTOR (49110-XX000)\n\nPrice and availability, please: original / aftermarket?';
      const t0 = Date.now() - 5 * 60_000;
      box.put({ key: 'ask:job9:q1:s1', phone: '971500001111', parts: [{ text }] });
      await box.tick();
      const k1 = 'ask:job9:q1:s1';
      box.put({ key: 'ask:job9:q1:s2', phone: '971500002222', parts: [{ text }], after: Date.now() + 15 * 60_000, gate: { keys: [k1], phones: ['971500001111'], since: t0, min: 20 } });
      box.put({ key: 'ask:job9:q1:s3', phone: '971500003333', parts: [{ text }], after: Date.now() + 35 * 60_000, gate: { keys: [k1, 'ask:job9:q1:s2'], phones: ['971500001111', '971500002222'], since: t0, min: 20 } });
      // the first one writes «NISSAN NOT HAVE»: both held, the next one decided, the one after it back to waiting
      chats['971500001111@c.us'] = [
        { id: 'a', me: true, t: Date.now(), text },
        { id: 'b', me: false, t: Date.now(), text: 'NISSAN NOT HAVE' },
      ];
      box.heard({ chat: '971500001111@c.us', phone: '971500001111', t: Date.now() });
      await box.judge('ask:job9:q1:s3');
      await box.judge('ask:job9:q1:s2');
      assert.deepEqual(asked, { car: 'Nissan Patrol 2018', parts: ['STEERING PUMP MOTOR'], talk: [`G: ${text.replace(/\s+/g, ' ').trim()}`, 'S: NISSAN NOT HAVE'] });
      const [s2, s3] = box.list(['ask:job9:q1:s2', 'ask:job9:q1:s3']);
      assert.equal(s2.state, 'queued');
      assert.equal(s2.after, undefined);
      assert.equal(s3.state, 'queued');
      assert.ok(Math.abs(s3.after - (Date.now() + 20 * 60_000)) < 5000, 'the one after it — 20 minutes from now');
      await box.tick();
      assert.equal(box.list(['ask:job9:q1:s2'])[0].state, 'sent');
      // the second one: «checking» — its time again from that word; the third one after it
      says = 'checking';
      chats['971500002222@c.us'] = [{ id: 'c', me: false, t: Date.now(), text: 'let me check bro' }];
      box.heard({ chat: '971500002222@c.us', phone: '971500002222', t: Date.now() });
      await box.judge('ask:job9:q1:s3');
      const s3b = box.list(['ask:job9:q1:s3'])[0];
      assert.equal(s3b.state, 'queued');
      assert.ok(Math.abs(s3b.after - (Date.now() + 20 * 60_000)) < 5000);
      // the first one (its turn passed) says «not have» again, late: the third one keeps its time
      says = 'no';
      const was = s3b.after;
      chats['971500001111@c.us'].push({ id: 'd', me: false, t: Date.now() + 5, text: 'not have' });
      box.heard({ chat: '971500001111@c.us', phone: '971500001111', t: Date.now() + 5 });
      await box.judge('ask:job9:q1:s3');
      assert.deepEqual([box.list(['ask:job9:q1:s3'])[0].state, box.list(['ask:job9:q1:s3'])[0].after], ['queued', was]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('v1.10.3: «has» — held for the manager; no AI — «not available» in words still lets it go; a step held by the app is never judged', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-outbox-'));
    const chats = {};
    let think = async () => ({ parts: [{ n: 1, state: 'has' }] });
    const bridge = {
      async json(p) {
        if (p.startsWith('/number')) return { ok: true, chat: `${p.split('=')[1]}@c.us` };
        if (p.startsWith('/messages')) return { messages: chats[decodeURIComponent(p.split('chat=')[1].split('&')[0])] ?? [] };
        return { ok: true };
      },
    };
    try {
      const box = createOutbox({ dir, store: null, bridge, ready: () => true, pace: fast, think: (q) => think(q) });
      const text = '*Toyota Hilux 2020*\n\n1. HEAD LAMP LEFT\n\nPrice and availability, please: original / aftermarket?';
      box.put({ key: 'ask:job8:q:s1', phone: '971500001111', parts: [{ text }] });
      await box.tick();
      const gate = { keys: ['ask:job8:q:s1'], phones: ['971500001111'], since: Date.now() - 60_000, min: 20 };
      box.put({ key: 'ask:job8:q:s2', phone: '971500002222', parts: [{ text }], after: Date.now() + 15 * 60_000, gate });
      chats['971500001111@c.us'] = [{ id: 'a', me: false, t: Date.now(), text: 'available 350' }];
      box.heard({ chat: '971500001111@c.us', phone: '971500001111', t: Date.now() });
      await box.judge('ask:job8:q:s2');
      assert.equal(box.list(['ask:job8:q:s2'])[0].state, 'held');
      // no AI: «sorry not available» — it goes
      think = async () => {
        throw new Error('ai off');
      };
      box.update('ask:job8:q:s2', { after: Date.now() + 15 * 60_000, gate: { ...gate, since: Date.now() } });
      chats['971500001111@c.us'] = [{ id: 'b', me: false, t: Date.now() + 1, text: 'sorry not available' }];
      box.heard({ chat: '971500001111@c.us', phone: '971500001111', t: Date.now() + 1 });
      await box.judge('ask:job8:q:s2');
      assert.equal(box.list(['ask:job8:q:s2'])[0].state, 'queued');
      assert.equal(box.list(['ask:job8:q:s2'])[0].after, undefined);
      // held by the app (a late price): left to the manager
      box.update('ask:job8:q:s2', { hold: true });
      await box.judge('ask:job8:q:s2');
      assert.equal(box.list(['ask:job8:q:s2'])[0].state, 'held');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('v1.10.3: a request’s car and parts out of its words; «not available» as suppliers write it', () => {
    assert.deepEqual(requestOf('*Toyota Camry 2018*\nVIN: X\n\n1. FRONT BRAKE PADS (04465-33471)\n2. TIE ROD END × 2\n\nPrice?'), { car: 'Toyota Camry 2018', parts: ['FRONT BRAKE PADS', 'TIE ROD END'] });
    for (const w of ['NISSAN NOT HAVE', 'NOT HAVE THIS', 'no', 'S: no', 'sorry', 'out of stock', 'we dont have', 'مافي']) assert.ok(NA_WORDS.test(w), w);
    for (const w of ['have 350', 'available', 'checking', 'no problem, i will check']) assert.ok(!NA_WORDS.test(w), w);
  });

  it('v1.120: an answer — a place among its parts, before what waits, the chat left unread, once by its keys; stale — not sent late', async () => {
    assert.throws(() => cleanItem({ key: 'place:1', chat: 'a@c.us', parts: [{ place: { lat: 'x', lng: 1 } }] }), /bad (chat|place)/);
    assert.throws(() => cleanItem({ key: 'place:1', chat: '971500000001@c.us', parts: [{ place: { lat: 95, lng: 1 } }] }), /bad place/);
    const t = setup();
    try {
      t.box.put({ key: 'boss:1', chat: '971500000002@c.us', parts: [{ text: 'report' }] });
      t.box.put({ key: 'place:m1', chat: '971500000001@c.us', reply: true, title: 'Ali', parts: [{ text: 'here' }, { place: { lat: 25.2, lng: 55.3, name: 'Garage', extra: 1 } }] });
      assert.equal(t.box.answering('971500000001@c.us', 'place:', Date.now() - 1000), true);
      assert.equal(t.box.answering('971500000002@c.us', 'place:', 0), false);
      await t.box.tick();
      assert.deepEqual(t.said.map((x) => x.p), ['/send', '/place']);
      assert.equal(t.said[0].body.unseen, true);
      assert.match(t.said[0].body.key, /^o:[0-9a-f]{40}$/);
      assert.notEqual(t.said[0].body.key, t.said[1].body.key);
      assert.deepEqual({ ...t.said[1].body, key: '' }, { chat: '971500000001@c.us', lat: 25.2, lng: 55.3, name: 'Garage', unseen: true, key: '' });
      // gone — still answered
      assert.equal(t.box.answering('971500000001@c.us', 'place:', Date.now() - 1000), true);
      assert.equal(t.box.answering('971500000001@c.us', 'place:', Date.now() + 1000), false);
      assert.deepEqual([t.box.went('971500000001@c.us', 'place:', Date.now() - 1000), t.box.went('971500000001@c.us', 'place:', Date.now() + 1000), t.box.went('971500000002@c.us', 'place:', 0)], [1, 0, 0]);
    } finally {
      t.done();
    }
    // an ordinary report goes as before: no word of «unread», no key
    const r = setup();
    try {
      r.box.put({ key: 'boss:2', chat: '971500000002@c.us', parts: [{ text: 'report' }] });
      await r.box.tick();
      assert.deepEqual(r.said[0].body, { chat: '971500000002@c.us', text: 'report' });
    } finally {
      r.done();
    }
    const u = setup();
    try {
      u.box.put({ key: 'place:m2', chat: '971500000001@c.us', reply: true, parts: [{ text: 'here' }] });
      for (const f of fs.readdirSync(u.dir).filter((x) => x.endsWith('.json'))) {
        const it = JSON.parse(fs.readFileSync(path.join(u.dir, f), 'utf8'));
        fs.writeFileSync(path.join(u.dir, f), JSON.stringify({ ...it, at: it.at - 61 * 60_000 }));
      }
      await u.box.tick();
      assert.deepEqual(u.said, []);
      assert.equal(u.box.list(['place:m2'])[0].state, 'failed');
    } finally {
      u.done();
    }
  });
});
