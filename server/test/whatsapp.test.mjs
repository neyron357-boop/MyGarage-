import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApi, createPairing } from '../src/api.mjs';
import { loadConfig } from '../src/config.mjs';
import { createEvents } from '../src/events.mjs';
import { openStore } from '../src/store.mjs';
import { createWhatsApp } from '../src/whatsapp.mjs';
import { applyHunks, applyPatches, parseDiff, patchName } from '../whatsapp/patch.mjs';
import { chatRow, lastRow, liteRow, mentionIds, mentionName, messageRow, phoneOf, reactsOf, slimRow, sortChats } from '../whatsapp/rows.mjs';

/* ---------- What the bridge says of chats and messages ---------- */

const id = (fromMe, remote, key) => ({ fromMe, remote, id: key, _serialized: `${fromMe}_${remote}_${key}` });
const THUMB = `/9j/${'A'.repeat(400)}`;

describe('whatsapp rows', () => {
  it('a text', () => {
    const r = messageRow({ id: id(false, '971501234567@c.us', 'AA1'), type: 'chat', body: 'Hello', t: 1_700_000_000, ack: 1 });
    assert.deepEqual(r, { id: 'false_971501234567@c.us_AA1', chat: '971501234567@c.us', t: 1_700_000_000_000, me: false, type: 'chat', text: 'Hello', ack: 1 });
  });

  it('a photo: its caption is the words, its small preview comes with it — the file does not', () => {
    const r = messageRow({ id: id(true, '971501234567@c.us', 'AA2'), type: 'image', body: THUMB, caption: 'Brake pads', mimetype: 'image/jpeg', size: 120_000, width: 1280, height: 960, directPath: '/v/x', t: 1, ack: 3, mediaKey: 'secret' });
    assert.equal(r.text, 'Brake pads');
    assert.deepEqual(r.file, { mime: 'image/jpeg', name: undefined, size: 120_000, sec: undefined, w: 1280, h: 960, thumb: THUMB, here: true });
    assert.equal(JSON.stringify(r).includes('secret'), false);
  });

  it('a preview that is not a JPEG is not passed on', () => {
    const r = messageRow({ id: id(false, '971501234567@c.us', 'AA3'), type: 'image', body: '<script>', directPath: '/v/x', t: 1 });
    assert.equal(r.file.thumb, undefined);
  });

  it('a document: its name once, not as its words too; an old file is said to be gone from WhatsApp', () => {
    const r = messageRow({ id: id(false, '971501234567@c.us', 'AA4'), type: 'document', caption: 'INV-2026-319.pdf', filename: 'INV-2026-319.pdf', mimetype: 'application/pdf', size: 90_000, t: 1 });
    assert.equal(r.text, '');
    assert.equal(r.file.name, 'INV-2026-319.pdf');
    assert.equal(r.file.here, false);
  });

  it('a voice message: how long', () => {
    const r = messageRow({ id: id(false, '971501234567@c.us', 'AA5'), type: 'ptt', duration: '12', mimetype: 'audio/ogg; codecs=opus', directPath: '/v/x', t: 1 });
    assert.equal(r.file.sec, 12);
  });

  it('#83: a round video message — a file with its length, as a video', () => {
    const r = messageRow({ id: id(true, '971501234567@c.us', 'AA9'), type: 'ptv', duration: '8', mimetype: 'video/mp4', size: 900000, directPath: '/v/x', t: 1 });
    assert.equal(r.type, 'ptv');
    assert.equal(r.file.sec, 8);
    assert.equal(r.file.mime, 'video/mp4');
  });

  it('in a group: who wrote it; the number only where WhatsApp shows it', () => {
    const a = messageRow({ id: id(false, '120363000000000001@g.us', 'AA6'), type: 'chat', body: 'ok', t: 1, author: { _serialized: '971509998877@c.us' }, notifyName: 'Ahmed' });
    assert.deepEqual(a.from, { id: '971509998877@c.us', name: 'Ahmed', phone: '971509998877' });
    const b = messageRow({ id: id(false, '120363000000000001@g.us', 'AA7'), type: 'chat', body: 'ok', t: 1, author: '55512345678901@lid', notifyName: 'Sam' });
    assert.deepEqual(b.from, { id: '55512345678901@lid', name: 'Sam', phone: undefined });
  });

  it('an answer: the message answered, and whose it was', () => {
    const r = messageRow(
      { id: id(false, '971501234567@c.us', 'AA8'), type: 'chat', body: 'Yes, do it', t: 1, quotedStanzaID: 'QQ1', quotedParticipant: { _serialized: '971500000001@c.us' }, quotedMsg: { type: 'chat', body: 'Brake pads — 450 AED' } },
      { me: '971500000001@c.us' },
    );
    assert.deepEqual(r.quote, { id: 'QQ1', type: 'chat', text: 'Brake pads — 450 AED', me: true, thumb: undefined });
  });

  it('a contact card and a place', () => {
    const card = messageRow({ id: id(false, '971501234567@c.us', 'AA9'), type: 'vcard', t: 1, vcardFormattedName: 'Parts Shop', body: 'BEGIN:VCARD\nFN:Parts Shop\nTEL;type=CELL;waid=971507776655:+971 50 777 6655\nEND:VCARD' });
    assert.deepEqual(card.card, { name: 'Parts Shop', phone: '971507776655' });
    const place = messageRow({ id: id(false, '971501234567@c.us', 'AB1'), type: 'location', t: 1, lat: 25.2, lng: 55.3, loc: 'Al Quoz' });
    assert.deepEqual(place.place, { lat: 25.2, lng: 55.3 });
    assert.equal(place.text, 'Al Quoz');
  });

  it("WhatsApp's own notices and the status feed are not messages", () => {
    assert.equal(messageRow({ id: id(false, '971501234567@c.us', 'AB2'), type: 'e2e_notification', t: 1 }), null);
    assert.equal(messageRow({ id: id(false, '971501234567@c.us', 'AB3'), type: 'gp2', t: 1 }), null);
    assert.equal(messageRow({ id: id(false, 'status@broadcast', 'AB4'), type: 'chat', body: 'x', t: 1 }), null);
    assert.equal(messageRow(null), null);
  });

  it('an id WhatsApp now writes as `$1` reads the same', () => {
    const r = messageRow({ id: { fromMe: true, remote: { $1: '971501234567@c.us' }, $1: 'true_971501234567@c.us_AB5' }, type: 'chat', body: 'x', t: 1 });
    assert.equal(r.id, 'true_971501234567@c.us_AB5');
    assert.equal(r.chat, '971501234567@c.us');
  });

  it('a chat of the list: its number, its unread, its last message in a few words', () => {
    const c = chatRow(
      { id: { _serialized: '971501234567@c.us' }, name: ' Ali ', unread: 2, t: 1_700_000_100, pinned: 1, last: { id: id(false, '971501234567@c.us', 'AC1'), type: 'image', body: '', caption: 'look', directPath: '/v', t: 1_700_000_100 } },
      { me: '971500000001@c.us' },
    );
    assert.equal(c.name, 'Ali');
    assert.equal(c.phone, '971501234567');
    assert.equal(c.unread, 2);
    assert.equal(c.t, 1_700_000_100_000);
    assert.equal(c.pinned, true);
    assert.equal(c.self, false);
    assert.deepEqual(c.last, { id: 'false_971501234567@c.us_AC1', t: 1_700_000_100_000, me: false, type: 'image', text: 'look', ack: 0, name: undefined, sec: undefined, from: undefined });
    assert.equal(chatRow({ id: 'status@broadcast', t: 1 }), null);
    assert.equal(chatRow({ id: '120363000000000001@g.us', t: 1, phone: '123' }).phone, '');
    assert.equal(chatRow({ id: '971500000001@c.us', t: 1 }, { me: '971500000001@c.us' }).self, true);
    // A person whose number WhatsApp hides in the id: the number the page found.
    assert.equal(chatRow({ id: '55512345678901@lid', t: 1, phone: '971 50 111 2233' }).phone, '971501112233');
  });

  it('the newest chat first', () => {
    const rows = sortChats([{ id: 'a@c.us', t: 1 }, { id: 'b@c.us', t: 3 }, { id: 'c@c.us', t: 2 }]);
    assert.deepEqual(rows.map((r) => r.id), ['b@c.us', 'c@c.us', 'a@c.us']);
    assert.equal(phoneOf('120363000000000001@g.us'), '');
    assert.equal(lastRow(null), null);
  });

  it('v0.91: a message as a chat is studied — who, when, the kind and the words only', () => {
    const row = { id: 'true_1@c.us_A', t: 5000, me: true, type: 'image', text: 'x'.repeat(900), ack: 3, file: { thumb: 'AAAA', here: true }, quote: { type: 'chat', text: 'q', me: false, thumb: 'BB' } };
    assert.deepEqual(Object.keys(liteRow(row)), ['id', 't', 'me', 'type', 'text']);
    assert.ok(liteRow(row).text.length <= 601);
    assert.equal(liteRow(null), null);
  });

  it('v1.89: a message as the app\'s readers take it — all of it but the preview pictures', () => {
    const row = { id: 'false_1@g.us_B', t: 5000, me: false, type: 'image', text: 'brake pads', from: { id: '9715@c.us', name: 'Ali' }, file: { mime: 'image/jpeg', thumb: 'AAAA', here: true }, quote: { id: 'q1', type: 'chat', text: 'q', me: true, thumb: 'BB' }, link: { title: 't', url: 'https://x.test', thumb: 'CC' } };
    const slim = JSON.parse(JSON.stringify(slimRow(row)));
    assert.deepEqual(slim, { id: 'false_1@g.us_B', t: 5000, me: false, type: 'image', text: 'brake pads', from: { id: '9715@c.us', name: 'Ali' }, file: { mime: 'image/jpeg', here: true }, quote: { id: 'q1', type: 'chat', text: 'q', me: true }, link: { title: 't', url: 'https://x.test' } });
    // the row itself is not touched (the bridge keeps its own)
    assert.equal(row.file.thumb, 'AAAA');
    assert.deepEqual(slimRow({ id: 'x', t: 1, type: 'chat', text: 'hi' }), { id: 'x', t: 1, type: 'chat', text: 'hi' });
    assert.equal(slimRow(null), null);
  });
});

/* ---------- The library's fix, kept as a patch ---------- */

const DIFF = `diff --git a/src/Client.js b/src/Client.js
index 62de539..fd8e316 100644
--- a/src/Client.js
+++ b/src/Client.js
@@ -2,5 +2,5 @@ class Client {
   start() {
     const a = 1;
-    const state = old();
+    const state = fresh();
     return state;
   }
@@ -9,4 +9,5 @@ class Client {
   stop() {
     const b = 2;
+    extra();
     return b;
`;
const FILE = ['class Client {', '  start() {', '    const a = 1;', '    const state = old();', '    return state;', '  }', '', '  stop() {', '    const b = 2;', '    return b;', '  }', '}', ''].join('\n');

describe('whatsapp patch', () => {
  it('a diff put on, part by part', () => {
    const [f] = parseDiff(DIFF);
    assert.equal(f.path, 'src/Client.js');
    assert.equal(f.hunks.length, 2);
    const r = applyHunks(FILE, f.hunks);
    assert.deepEqual([r.applied, r.already, r.failed], [2, 0, 0]);
    assert.match(r.text, /const state = fresh\(\);/);
    assert.match(r.text, /const b = 2;\n {4}extra\(\);\n {4}return b;/);
    // Put on again: nothing changes.
    const again = applyHunks(r.text, f.hunks);
    assert.deepEqual([again.applied, again.already, again.failed], [0, 2, 0]);
    assert.equal(again.text, r.text);
  });

  it('Windows line ends stay', () => {
    const [f] = parseDiff(DIFF);
    const r = applyHunks(FILE.replace(/\n/g, '\r\n'), f.hunks);
    assert.equal(r.failed, 0);
    assert.equal(r.text.includes('fresh();\r\n'), true);
    assert.equal(/[^\r]\n/.test(r.text), false);
  });

  it('a part that finds no place: the file is left as it was', () => {
    const [f] = parseDiff(DIFF);
    const other = FILE.replace('const b = 2;', 'const b = 3;');
    const r = applyHunks(other, f.hunks);
    assert.equal(r.failed, 1);
    assert.equal(r.text, other);
  });

  it('only on the version it was read against, only inside the package', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-wa-patch-'));
    try {
      const pkg = path.join(dir, 'node_modules', 'lib');
      fs.mkdirSync(path.join(pkg, 'src'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'patches'));
      fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ version: '1.0.0' }));
      fs.writeFileSync(path.join(pkg, 'src', 'Client.js'), FILE);
      fs.writeFileSync(path.join(dir, 'patches', 'lib+1.0.0+fix.diff'), DIFF);
      fs.writeFileSync(path.join(dir, 'patches', 'lib+2.0.0+other.diff'), DIFF);
      fs.writeFileSync(path.join(dir, 'patches', 'lib+1.0.0+out.diff'), DIFF.replace(/src\/Client\.js/g, '../../outside.js'));
      assert.deepEqual(patchName('lib+1.0.0+fix.diff'), { pkg: 'lib', version: '1.0.0', what: 'fix' });
      const done = applyPatches(path.join(dir, 'patches'), path.join(dir, 'node_modules'));
      assert.deepEqual(done.map((d) => [d.name, d.state]), [['lib+1.0.0+fix.diff', 'applied'], ['lib+1.0.0+out.diff', 'failed'], ['lib+2.0.0+other.diff', 'skipped']]);
      assert.match(fs.readFileSync(path.join(pkg, 'src', 'Client.js'), 'utf8'), /fresh\(\)/);
      assert.equal(applyPatches(path.join(dir, 'patches'), path.join(dir, 'node_modules'))[0].state, 'already');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

/* ---------- The server between the app and the bridge ---------- */

describe('whatsapp through the server', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-wa-'));
  const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: 'https://app.example' });
  const store = openStore(dir, { keepBackups: 2 });
  const pairing = createPairing();
  const events = createEvents({ pingMs: 200 });
  const SECRET = 'bridge-secret';
  const FILE_BYTES = Buffer.from('0123456789');
  /** What the bridge was asked (a test's bridge: it plays WhatsApp Web). */
  const asked = [];
  let bridgeStreams = [];
  let state = { phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 2, unread: 1 };
  let bridge;
  let server;
  let wa;
  let base = '';
  let token = '';
  let device = '';
  let mediaKey = '';
  /** The bridge busy with a file till this ends; the bridge refusing it. */
  let fileWait = null;
  let fileFails = null;

  before(async () => {
    bridge = createServer(async (req, res) => {
      const url = new URL(req.url, 'http://local');
      if (req.headers['x-bridge'] !== SECRET) {
        res.writeHead(403);
        return res.end('{}');
      }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks);
      asked.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), type: req.headers['content-type'], range: req.headers.range, body });
      const json = (b, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(b));
      };
      if (url.pathname === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({ t: 'state', state })}\n\n`);
        bridgeStreams.push(res);
        return undefined;
      }
      if (url.pathname === '/status' || url.pathname === '/start' || url.pathname === '/restart') return json(state);
      if (url.pathname === '/logout') {
        state = { ...state, phase: 'off', linked: false, me: null };
        return json(state);
      }
      if (url.pathname === '/chats') return json({ chats: [{ id: '971501234567@c.us', name: 'Ali' }], total: 1, unread: 1 });
      if (url.pathname === '/messages') return json({ messages: [{ id: 'false_971501234567@c.us_AA1', text: 'Hello' }], more: false });
      if (url.pathname === '/send') return json({ ok: true, msg: { id: 'true_971501234567@c.us_BB1', text: JSON.parse(body).text } });
      if (url.pathname === '/file' && fileWait) await fileWait;
      if (url.pathname === '/file' && fileFails) return json({ ok: false, error: fileFails.error }, fileFails.status);
      if (url.pathname === '/file') return json({ ok: true, msg: { id: 'true_971501234567@c.us_BB2' }, size: body.length });
      if (url.pathname === '/number') return json({ ok: true, chat: '971501234567@c.us' });
      if (url.pathname === '/forward') return json({ ok: true });
      if (url.pathname === '/media') {
        if (url.searchParams.get('id') === 'gone') return json({ ok: false, error: 'the file is no longer on WhatsApp' }, 404);
        const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
        if (m) {
          res.writeHead(206, { 'Content-Type': 'image/jpeg', 'Content-Range': `bytes ${m[1]}-${m[2]}/${FILE_BYTES.length}`, 'Content-Length': Number(m[2]) - Number(m[1]) + 1, 'Accept-Ranges': 'bytes' });
          return res.end(FILE_BYTES.subarray(Number(m[1]), Number(m[2]) + 1));
        }
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': FILE_BYTES.length, 'X-File-Name': 'photo.jpg' });
        return res.end(FILE_BYTES);
      }
      return json({ ok: false, error: 'not found' }, 404);
    });
    await new Promise((r) => bridge.listen(0, '127.0.0.1', r));
    wa = createWhatsApp({ config, store, events, bridge: { url: `http://127.0.0.1:${bridge.address().port}`, secret: SECRET, goingMs: 60 } });
    wa.start();
    server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, wa }));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const code = pairing.issue().code;
    const paired = await (await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'Test phone', install: 'i1' }) })).json();
    token = paired.token;
    device = paired.deviceId;
    mediaKey = paired.mediaKey;
  });
  after(() => {
    wa.stop();
    for (const s of bridgeStreams) s.destroy();
    events.closeAll();
    server.close();
    bridge.closeAllConnections?.();
    bridge.close();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const call = (p, { method = 'GET', body, headers = {}, auth = true } = {}) =>
    fetch(base + p, {
      method,
      headers: { 'X-Sync': '2', ...(auth ? { Authorization: `Bearer ${token}` } : {}), ...(body && !(body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined,
    });

  it('only a paired device asks', async () => {
    assert.equal((await call('/api/wa/status', { auth: false })).status, 401);
    assert.equal((await call('/api/wa/chats', { auth: false })).status, 401);
  });

  it('not linked: the state is said, nothing else is answered', async () => {
    const s = await (await call('/api/wa/status')).json();
    assert.equal(s.available, true);
    assert.equal(s.on, false);
    const r = await call('/api/wa/chats');
    assert.equal(r.status, 409);
  });

  it('linked: the bridge is asked with the secret, the answer comes back', async () => {
    const s = await (await call('/api/wa/link', { method: 'POST' })).json();
    assert.equal(s.on, true);
    assert.equal(s.phase, 'ready');
    assert.equal(s.me.phone, '971500000001');
    assert.equal(store.metaGet('whatsapp'), 'on');
    const chats = await (await call('/api/wa/chats?limit=50&x=1')).json();
    assert.equal(chats.chats[0].name, 'Ali');
    // Only the words the bridge knows go through.
    assert.deepEqual(asked.at(-1).query, { limit: '50' });
    const msgs = await (await call(`/api/wa/messages?chat=${encodeURIComponent('971501234567@c.us')}&limit=40`)).json();
    assert.equal(msgs.messages[0].text, 'Hello');
    assert.deepEqual(asked.at(-1).query, { chat: '971501234567@c.us', limit: '40' });
  });

  it('v0.80.3: a message forwarded to another chat — only its id and where to, by the device’s key', async () => {
    const r = await (await call('/api/wa/forward', { method: 'POST', body: { id: 'false_971501234567@c.us_AA1', to: '120363000000000001@g.us', extra: 'no' } })).json();
    assert.equal(r.ok, true);
    assert.deepEqual(JSON.parse(asked.at(-1).body), { id: 'false_971501234567@c.us_AA1', to: '120363000000000001@g.us' });
  });

  it('v0.84: the app’s key of a send goes to the bridge — with a text and with a file', async () => {
    await call('/api/wa/send', { method: 'POST', body: { chat: '971501234567@c.us', text: 'Once', key: 'p:k1a2b3' } });
    assert.deepEqual(JSON.parse(asked.at(-1).body), { chat: '971501234567@c.us', text: 'Once', key: 'p:k1a2b3' });
    await call(`/api/wa/file?chat=${encodeURIComponent('971501234567@c.us')}&name=a.jpg&key=p%3Ak4c5d6`, { method: 'POST', body: new Uint8Array([9]), headers: { 'Content-Type': 'image/jpeg' } });
    assert.equal(asked.at(-1).query.key, 'p:k4c5d6');
  });

  it('a text and a file are sent', async () => {
    const sent = await (await call('/api/wa/send', { method: 'POST', body: { chat: '971501234567@c.us', text: 'Ready', extra: 'no' } })).json();
    assert.equal(sent.msg.text, 'Ready');
    assert.deepEqual(JSON.parse(asked.at(-1).body), { chat: '971501234567@c.us', text: 'Ready' });
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const r = await call(`/api/wa/file?chat=${encodeURIComponent('971501234567@c.us')}&name=${encodeURIComponent('INV 319.pdf')}&caption=${encodeURIComponent('Invoice')}`, { method: 'POST', body: bytes, headers: { 'Content-Type': 'application/pdf' } });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).size, 5);
    const last = asked.at(-1);
    assert.equal(last.type, 'application/pdf');
    assert.deepEqual(last.query, { chat: '971501234567@c.us', name: 'INV 319.pdf', caption: 'Invoice' });
    assert.deepEqual([...last.body], [1, 2, 3, 4, 5]);
    // #83: a circle — `round` goes on to the bridge
    const c = await call(`/api/wa/file?chat=${encodeURIComponent('971501234567@c.us')}&name=c1.mp4&round=1`, { method: 'POST', body: bytes, headers: { 'Content-Type': 'video/mp4' } });
    assert.equal(c.status, 200);
    assert.deepEqual(asked.at(-1).query, { chat: '971501234567@c.us', name: 'c1.mp4', round: '1' });
  });

  describe('v1.141.1: a big file in parts (the owner: «почему большие файлы не получается отправить по ватсапу»)', () => {
    const chat = encodeURIComponent('971501234567@c.us');
    const part = (key, at, total, bytes) => call(`/api/wa/part?key=${encodeURIComponent(key)}&at=${at}&total=${total}`, { method: 'POST', body: new Uint8Array(bytes), headers: { 'Content-Type': 'application/octet-stream' } }).then((r) => r.json());
    const go = (key, total) => call(`/api/wa/file?chat=${chat}&name=v.mp4&key=${encodeURIComponent(key)}&total=${total}&mime=video%2Fmp4`, { method: 'POST' });
    const files = () => asked.filter((a) => a.path === '/file').length;
    /** Asked till it is said how it ended (a busy computer: «going» first). */
    const end = async (key, total, more = '') => {
      for (;;) {
        const r = await call(`/api/wa/file?chat=${chat}&name=v.mp4&key=${encodeURIComponent(key)}&total=${total}&mime=video%2Fmp4${more}`, { method: 'POST' });
        const b = await r.json();
        if (!b.going) return { ...b, status: r.status };
      }
    };
    const lastFile = () => asked.filter((a) => a.path === '/file').at(-1);

    it('its parts, then the sending: the bridge has the whole file once, with its type', async () => {
      assert.deepEqual(await part('p:aaaaaa1', 0, 5, [1, 2]), { ok: true, have: 2 });
      // a part said twice (its answer was lost): where the file ends, nothing doubled
      assert.deepEqual(await part('p:aaaaaa1', 1, 5, [2, 3]), { ok: true, have: 2 });
      // asked to send too early: what is here
      assert.deepEqual(await (await go('p:aaaaaa1', 5)).json(), { ok: false, have: 2 });
      assert.deepEqual(await part('p:aaaaaa1', 2, 5, [3, 4, 5]), { ok: true, have: 5 });
      const before = files();
      const r = await end('p:aaaaaa1', 5);
      assert.equal(r.size, 5);
      const last = lastFile();
      assert.deepEqual([...last.body], [1, 2, 3, 4, 5]);
      assert.equal(last.type, 'video/mp4');
      assert.deepEqual(last.query, { chat: '971501234567@c.us', name: 'v.mp4', key: 'p:aaaaaa1' });
      // the answer lost, asked again: the same one, not a second message
      assert.equal((await end('p:aaaaaa1', 5)).size, 5);
      assert.equal(files(), before + 1);
    });

    it('WhatsApp takes it long: «going», asked again — one message', async () => {
      await part('p:aaaaaa2', 0, 3, [7, 8, 9]);
      let done;
      fileWait = new Promise((r) => (done = r));
      const before = files();
      assert.deepEqual(await (await go('p:aaaaaa2', 3)).json(), { ok: true, going: true });
      assert.deepEqual(await (await go('p:aaaaaa2', 3)).json(), { ok: true, going: true });
      done();
      fileWait = null;
      assert.equal((await end('p:aaaaaa2', 3)).size, 3);
      assert.equal(files(), before + 1);
    });

    it('refused by WhatsApp: said so, and the file is still here for the next try', async () => {
      await part('p:aaaaaa3', 0, 3, [7, 8, 9]);
      fileFails = { status: 409, error: 'not ready' };
      assert.equal((await end('p:aaaaaa3', 3)).status, 409);
      fileFails = null;
      assert.equal((await end('p:aaaaaa3', 3)).size, 3);
    });

    it('a part cut off halfway stays: the next one goes from there, the late one does not mix in', async () => {
      const u = new URL(base);
      const cut = httpRequest({ host: u.hostname, port: u.port, path: '/api/wa/part?key=p%3Aaaaaaa4&at=0&total=6', method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Length': 6 } });
      cut.on('error', () => undefined);
      cut.write(Buffer.from([1, 2, 3]));
      await new Promise((r) => setTimeout(r, 150));
      // the old request still hangs; the newer one takes its place
      // (a part of nothing asks how much came; the beginning of the file stays)
      assert.equal((await part('p:aaaaaa4', 0, 6, [])).have, 3);
      assert.deepEqual(await part('p:aaaaaa4', 3, 6, [4, 5, 6]), { ok: true, have: 6 });
      await end('p:aaaaaa4', 6);
      assert.deepEqual([...lastFile().body], [1, 2, 3, 4, 5, 6]);
    });

    it('sent, and asked again after the server was started anew: the same answer from the disk, no second message', async () => {
      await part('p:aaaaaa6', 0, 3, [7, 8, 9]);
      const { status: _s, ...first } = await end('p:aaaaaa6', 3);
      const before = files();
      const again = createWhatsApp({ config, store, events: null, bridge: { url: `http://127.0.0.1:${bridge.address().port}`, secret: SECRET, goingMs: 60 } });
      let out;
      await again.api({ method: 'POST', headers: {} }, null, { url: new URL('http://x/api/wa/file?key=p%3Aaaaaaa6&total=3&chat=c'), parts: ['api', 'wa', 'file'], send: (_r, _s, b) => (out = b), readJson: async () => ({}), device: null });
      again.stop();
      assert.deepEqual(out, first);
      assert.equal((await part('p:aaaaaa6', 0, 3, [7])).have, 3);
      assert.equal(files(), before);
    });

    it('the bridge had all of it and failed: not known — not sent again by itself, only by a person’s own try', async () => {
      await part('p:aaaaaa7', 0, 3, [7, 8, 9]);
      fileFails = { status: 500, error: 'send: no answer in 300 s' };
      const before = files();
      assert.equal((await end('p:aaaaaa7', 3)).unsure, true);
      fileFails = null;
      assert.equal((await end('p:aaaaaa7', 3)).unsure, true);
      assert.equal(files(), before + 1);
      assert.equal((await end('p:aaaaaa7', 3, '&again=t1')).size, 3);
      assert.equal(files(), before + 2);
    });

    it('a mark that cannot be read (the computer went off as it was written): not known, not sent by itself', async () => {
      await part('p:aaaaaa8', 0, 3, [7, 8, 9]);
      const tmp = path.join(dir, 'Служебное', 'tmp');
      const kept = fs.readdirSync(tmp).filter((f) => /^wa-.*\.upload$/.test(f)).map((f) => path.join(tmp, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
      fs.writeFileSync(kept.replace('.upload', '.json'), Buffer.alloc(40));
      const before = files();
      assert.equal((await end('p:aaaaaa8', 3)).unsure, true);
      assert.equal(files(), before);
    });

    it('the disk does not take the mark once: that try fails, the next one goes', async () => {
      await part('p:aaaaaa9', 0, 3, [7, 8, 9]);
      const was = fs.renameSync;
      fs.renameSync = () => {
        throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      };
      try {
        assert.equal((await end('p:aaaaaa9', 3)).status, 500);
      } finally {
        fs.renameSync = was;
      }
      assert.equal((await end('p:aaaaaa9', 3)).size, 3);
    });

    it('a bad key, a part past the end, a file too big — refused', async () => {
      const st = (q, body = [1]) => call(`/api/wa/part?${q}`, { method: 'POST', body: new Uint8Array(body) }).then((r) => r.status);
      assert.equal(await st('key=..%2Fx&at=0&total=5'), 400);
      assert.equal(await st('key=p%3Aaaaaaa5&at=5&total=5'), 400);
      assert.equal(await st('key=p%3Aaaaaaa5&at=0&total=2', [1, 2, 3]), 413);
      assert.equal(await st('key=p%3Aaaaaaa5&at=0&total=99999999'), 413);
    });
  });

  it("a message's file: by the device's key, or by its media key for a picture element — in parts when asked", async () => {
    const whole = await call('/api/wa/media?id=x1');
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get('content-type'), 'image/jpeg');
    assert.equal(whole.headers.get('x-file-name'), 'photo.jpg');
    assert.equal(Buffer.from(await whole.arrayBuffer()).toString(), '0123456789');
    const part = await fetch(`${base}/api/wa/media?id=x1&d=${device}&k=${mediaKey}`, { headers: { Range: 'bytes=2-5' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(part.headers.get('access-control-allow-origin'), '*');
    assert.equal(Buffer.from(await part.arrayBuffer()).toString(), '2345');
    assert.equal((await fetch(`${base}/api/wa/media?id=x1&d=${device}&k=wrong`)).status, 401);
    const gone = await call('/api/wa/media?id=gone');
    assert.equal(gone.status, 404);
  });

  it('what WhatsApp says reaches the device on its open stream', async () => {
    const ctl = new AbortController();
    const res = await fetch(`${base}/api/sync/events`, { headers: { Authorization: `Bearer ${token}` }, signal: ctl.signal });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const next = async (want) => {
      for (;;) {
        const i = buf.indexOf('\n\n');
        if (i >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
          if (data) {
            const j = JSON.parse(data);
            if (want(j)) return j;
          }
          continue;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        buf += dec.decode(value, { stream: true });
      }
    };
    // (the server's own first word: the data's last change)
    await next((j) => 'rev' in j);
    for (const s of bridgeStreams) s.write(`data: ${JSON.stringify({ t: 'msg', msg: { id: 'false_971501234567@c.us_CC1', chat: '971501234567@c.us', text: 'Hi' }, chat: { id: '971501234567@c.us', unread: 1 } })}\n\n`);
    const got = await next((j) => j.wa?.t === 'msg');
    assert.equal(got.wa.msg.text, 'Hi');
    assert.equal(got.rev, undefined);
    // v0.87: the bridge's stream cut — opened again by itself, and the devices told they may have missed something.
    const was = bridgeStreams.length;
    for (const s of bridgeStreams) s.destroy();
    const gap = await next((j) => j.wa?.t === 'gap');
    assert.deepEqual(gap, { wa: { t: 'gap' } });
    assert.equal(bridgeStreams.length, was + 1);
    // …and what is said on the new one reaches the device as before.
    bridgeStreams.at(-1).write(`data: ${JSON.stringify({ t: 'ack', chat: '971501234567@c.us', id: 'true_971501234567@c.us_BB1', ack: 3 })}\n\n`);
    assert.equal((await next((j) => j.wa?.t === 'ack')).wa.ack, 3);
    ctl.abort();
  });

  it('unlinked: off again, and nothing more is answered', async () => {
    const s = await (await call('/api/wa/logout', { method: 'POST' })).json();
    assert.equal(s.on, false);
    assert.equal(store.metaGet('whatsapp'), 'off');
    assert.equal((await call('/api/wa/chats')).status, 409);
    assert.equal((await fetch(`${base}/api/wa/media?id=x1&d=${device}&k=${mediaKey}`)).status, 503);
  });

  it('a server without the bridge installed says so', async () => {
    const none = createWhatsApp({ config, store, events, dir: path.join(dir, 'nowhere') });
    assert.equal(none.status().installed, false);
    assert.equal(none.status().available, false);
    assert.equal(none.status().phase, 'off');
    none.stop();
  });
});

describe('a message row: edited, a link, reactions (v1.58.2)', () => {
  const base = { id: { _serialized: 'true_971501234567@c.us_ABC123', remote: '971501234567@c.us', fromMe: true }, t: 1700000000, type: 'chat', body: 'see https://example.com/x', ack: 2 };
  it('says edited and the link card WhatsApp made, never a script address', () => {
    const r = messageRow({ ...base, latestEditMsgKey: { id: 'x' }, title: 'Example', description: 'A page', canonicalUrl: 'https://example.com/x' });
    assert.equal(r.edited, true);
    assert.deepEqual(r.link, { title: 'Example', desc: 'A page', url: 'https://example.com/x', thumb: undefined });
    const bad = messageRow({ ...base, title: 'X', canonicalUrl: 'javascript:alert(1)' });
    assert.equal(bad.link.url, undefined);
    assert.equal(messageRow(base).link, undefined);
    assert.equal(messageRow(base).edited, undefined);
  });
  it('keeps the reactions as an emoji, a count and whether one is ours', () => {
    const r = messageRow({ ...base, _reacts: [{ e: '👍', n: 2, mine: true }, { e: '<b>', n: 1 }, { e: '', n: 3 }] });
    assert.deepEqual(r.reacts, [{ e: '👍', n: 2, mine: true }]);
    assert.equal(reactsOf([]), undefined);
    assert.equal(reactsOf('x'), undefined);
  });
});

describe('a video sent in HD — one message, not two (v1.88, note #75)', () => {
  it('the HD copy tied to the message WhatsApp shows is not a row; the message itself is', () => {
    const chat = '160404277854261@lid';
    const video = { id: id(true, chat, '2ABD8F925DD887342FD5'), t: 1797431886, type: 'video', duration: '40', size: 6998509, mimetype: 'video/mp4', directPath: '/v/x' };
    const copy = { ...video, id: id(true, chat, '2ACB5D0000000000000'), t: 1797431901, size: 9572840, associationType: 'HD_VIDEO_DUAL_UPLOAD', parentMsgKey: video.id };
    assert.equal(messageRow(video).type, 'video');
    assert.equal(messageRow(copy), null);
    assert.equal(messageRow({ ...copy, type: 'image', associationType: 'HD_IMAGE_DUAL_UPLOAD' }), null);
    // an album's photo (tied to its album) stays a photo of the chat
    assert.equal(messageRow({ ...video, type: 'image', associationType: 'MEDIA_ALBUM' }).type, 'image');
  });
});

/* ---------- «@» — people named in a message (v1.107, the owner: «если отмечают кого-то символом @ — не обрабатывается») ---------- */

it('a person named with «@» is said by name: in the words, the caption, the quote and the chats’ list', () => {
  const lid = { server: 'lid', user: '19283746556473', _serialized: '19283746556473@lid' };
  const names = new Map([
    ['19283746556473@lid', { name: 'Ahmed *Ali*', phone: '971501112233', me: false }],
    ['971500000001@c.us', { name: '', phone: '971500000001', me: true }],
    ['55555555555@lid', { name: '', phone: '', me: false }],
  ]);
  const base = { id: { fromMe: false, remote: 'g10@g.us', _serialized: 'false_g10@g.us_A1_x@lid' }, t: 1, author: '1@lid' };
  const d = { ...base, type: 'chat', body: '@19283746556473 and @971500000001 bring the car, @55555555555 too. Not @192837465564731', mentionedJidList: [lid, '971500000001@c.us', '55555555555@lid'] };
  assert.deepEqual(mentionIds(d), ['19283746556473@lid', '971500000001@c.us', '55555555555@lid']);
  const row = messageRow(d, { names });
  assert.equal(row.text, '@Ahmed Ali and @+971500000001 bring the car, @55555555555 too. Not @192837465564731');
  assert.deepEqual(row.ments, [
    { id: '19283746556473@lid', name: 'Ahmed Ali', phone: '971501112233', me: undefined },
    { id: '971500000001@c.us', name: '+971500000001', phone: '971500000001', me: true },
  ]);
  // not known yet — as WhatsApp wrote it, nobody named
  const bare = messageRow(d);
  assert.equal(bare.text, d.body);
  assert.equal(bare.ments, undefined);
  // a photo's caption; the message quoted
  assert.equal(messageRow({ ...base, type: 'image', caption: 'for @19283746556473', mentionedJidList: [lid] }, { names }).text, 'for @Ahmed Ali');
  const q = messageRow({ ...base, type: 'chat', body: 'ok', quotedMsg: { type: 'chat', body: '@19283746556473 call', mentionedJidList: [lid] } }, { names });
  assert.equal(q.quote.text, '@Ahmed Ali call');
  assert.equal(q.ments, undefined);
  // the list's line; we are named in what is not read
  const chat = chatRow({ id: 'g10@g.us', name: 'Work', group: true, unread: 2, at: true, t: 1, last: d }, { names });
  assert.match(chat.last.text, /^@Ahmed Ali and/);
  assert.equal(chat.at, true);
  assert.equal('at' in chatRow({ id: 'g10@g.us', name: 'Work', group: true, unread: 0, at: true, t: 1 }, { names }), false);
  // a name takes no marks of WhatsApp's own and stays on one line
  assert.equal(mentionName({ name: '_Bob_\n~the~  `best`' }), 'Bob the best');
});
