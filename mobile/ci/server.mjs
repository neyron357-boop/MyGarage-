import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { channelOf, sealAddress } from '../../server/src/relay.mjs';
import { DIRS } from '../../server/src/store.mjs';

/*
 * A garage's server for the checks — never the workshop's: the code of server/ as it is, in an empty folder, on this computer only, leaving
 * its address nowhere but in the stand-in of its relay here (RELAY_URL) and without a tunnel. And the garage's other device, invented: it
 * pairs, sends and takes by plain HTTP.
 *   node ci/server.mjs <empty folder> <port>     the API on <port>, the computer's page on +1, the orders of the check (below) on +2, the
 *   relay on +3, a bad road to the API on +4, the API's other address on +5, somebody else's server on +6, one that sends there on +7
 */
const [dir, first] = [process.argv[2], Number(process.argv[3])];
const local = (n) => `http://localhost:${first + n}`;
const main = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../server/src/main.mjs');
let port = first;
let api = `http://127.0.0.1:${port}`;
let child;

async function start() {
  // Nothing of this process's own settings goes with it (a key, an address).
  const env = { PATH: process.env.PATH, DATA_DIR: dir, HOST: '127.0.0.1', PORT: String(port), ADMIN_PORT: String(first + 1), RELAY_URL: local(3), TUNNEL_EXE: '', PUBLIC_URL: local(port - first) };
  child = spawn(process.execPath, [main], { env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${api}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the server did not start');
}
async function stop() {
  if (child.exitCode !== null || child.signalCode) return;
  const gone = new Promise((r) => child.once('exit', r));
  child.kill('SIGTERM');
  await gone;
}
const code = async () => (await (await fetch(`http://127.0.0.1:${first + 1}/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json()).code;

/** The other device: its key, what it has. */
const other = { token: '', since: 0, has: new Map() };
async function call(where, body) {
  const r = await fetch(api + where, { method: body ? 'POST' : 'GET', headers: { 'X-Sync': '2', 'Content-Type': 'application/json', Authorization: `Bearer ${other.token}` }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${where}: ${r.status}`);
  return r.json();
}
const keep = (list) => list.forEach((c) => (c.d ? other.has.set(`${c.t} ${c.k}`, c.d) : other.has.delete(`${c.t} ${c.k}`)));
async function take() {
  for (let more = true; more; ) {
    const r = await call(`/api/sync/pull?since=${other.since}&limit=1000`);
    keep(r.changes);
    [other.since, more] = [r.cursor, r.more];
  }
}
const send = async (changes) => (await call('/api/sync/push', { changes }), keep(changes));

/** In place of ntfy: what is left under a topic, given back as ntfy does. */
const left = new Map();
let relayAsked = 0;
const leave = (topic, message) => left.set(topic, [...(left.get(topic) ?? []), message]);
createServer(async (req, res) => {
  const [, topic, what] = req.url.split('?')[0].split('/');
  let body = '';
  for await (const c of req) body += c;
  if (req.method === 'POST') return leave(topic, body), res.end('{}');
  if (what !== 'json') return res.writeHead(404).end();
  relayAsked++;
  res.end((left.get(topic) ?? []).map((message, i) => `${JSON.stringify({ id: String(i), event: 'message', topic, message })}\n`).join(''));
}).listen(first + 3, '127.0.0.1');

/** A road to the API that breaks each time `every` more bytes went up it, and lets `pace` bytes a second up in all. */
const road = { up: 0, cuts: 0, every: 0, pace: 0 };
let free = 0;
const roads = new Set();
net.createServer((a) => {
  let mine = 0;
  const b = net.connect(port, '127.0.0.1');
  const end = () => (a.destroy(), b.destroy());
  a.on('data', (d) => {
    road.up += d.length;
    mine += d.length;
    if (road.every && mine > road.every) {
      road.cuts++;
      return end();
    }
    const full = !b.write(d);
    free = Math.max(free, Date.now()) + (road.pace ? (d.length / road.pace) * 1000 : 0);
    const wait = free - Date.now();
    if (!full && wait < 5) return;
    a.pause();
    Promise.all([full && new Promise((r) => b.once('drain', r)), new Promise((r) => setTimeout(r, wait))]).then(() => a.resume());
  });
  b.on('data', (d) => a.write(d));
  for (const s of [a, b]) s.on('error', end).on('close', end);
}).on('connection', (s) => (roads.add(s), s.once('close', () => roads.delete(s)))).listen(first + 4, '127.0.0.1');

/** Not this garage's server: it knows no key. */
let strangers = 0;
let keyTold = false;
createServer((req, res) => (strangers++, (keyTold ||= req.headers.authorization === 'Bearer invented'), req.resume(), res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"unknown"}'))).listen(first + 6, '127.0.0.1');
let sentOn = 0;
createServer((req, res) => (sentOn++, req.resume(), res.writeHead(307, { Location: local(6) + req.url }).end())).listen(first + 7, '127.0.0.1');

const sha = (b) => createHash('sha256').update(b).digest('hex');
const orders = {
  start,
  stop,
  code: async () => ({ code: await code() }),
  /** The other device paired. */
  pair: async () => void (other.token = (await call('/api/pair', { code: await code(), name: 'Other', install: 'other' })).token),
  send: ({ changes }) => send(changes),
  /** One field of a record changed on it. */
  edit: async ({ t, k, set }) => (await take(), send([{ t, k, d: { ...other.has.get(`${t} ${k}`), ...set } }])),
  get: async ({ t, k }) => (await take(), { row: other.has.get(`${t} ${k}`) ?? null }),
  counts: async () => (await call('/api/status')).byTable,
  /** A file as the other device gets it. */
  file: async ({ id, variant }) => {
    const r = await fetch(`${api}/api/media/${id}/${variant}`, { headers: { Authorization: `Bearer ${other.token}` } });
    const b = Buffer.from(await r.arrayBuffer());
    return { status: r.status, ...(r.ok ? { size: b.length, sha: sha(b), type: r.headers.get('content-type') } : {}) };
  },
  /** A photo taken on it: its files first, then its record, as the app does. */
  photo: async ({ orderId, files }) => {
    const id = randomUUID();
    for (const [variant, text] of Object.entries(files)) {
      const body = Buffer.from(text, 'base64');
      const r = await fetch(`${api}/api/media/${id}/${variant}`, { method: 'PUT', headers: { Authorization: `Bearer ${other.token}`, 'Content-Type': 'image/jpeg', 'X-Size': String(body.length) }, body });
      if (!r.ok) throw new Error(`${variant}: ${r.status}`);
    }
    const blob = Buffer.from(files.blob, 'base64');
    await send([{ t: 'media', k: id, d: { id, ownerType: 'order', ownerId: orderId, slot: 'front', kind: 'photo', mime: 'image/jpeg', size: blob.length, sha256: sha(blob), locked: false, createdAt: new Date().toISOString() } }]);
    return { id };
  },
  road: async ({ every, pace = 0 }) => (every === undefined ? { ...road } : Object.assign(road, { up: 0, cuts: 0, every, pace })),
  /** Everything on the road now is cut off. */
  drop: async () => ((free = 0), roads.forEach((s) => s.destroy()), {}),
  /** Started again, the server has another address; the one before leads nowhere. */
  move: async () => {
    await stop();
    port = port === first ? first + 5 : first;
    api = `http://127.0.0.1:${port}`;
    await start();
    return { url: local(port - first) };
  },
  /** What somebody without the devices' keys could leave on the relay, newer than all; and what only a thief of the keys' prints could: a stranger's address. */
  forge: async () => {
    const db = new DatabaseSync(path.join(dir, DIRS.service, 'garage.db'), { readOnly: true });
    const prints = db.prepare('SELECT token_hash FROM devices WHERE revoked = 0').all().map((d) => d.token_hash);
    db.close();
    const later = Date.now() + 60_000;
    for (const print of prints) {
      const { topic, key } = channelOf(print);
      const real = sealAddress(key, topic, 'https://changed.example', later);
      const at = real.length - 30;
      leave(topic, 'not sealed at all https://plain.example');
      leave(topic, sealAddress(randomBytes(32).toString('base64url'), topic, 'https://other-key.example', later));
      leave(topic, sealAddress(key, 'another-topic', 'https://other-topic.example', later));
      leave(topic, real.slice(0, at) + (real[at] === 'A' ? 'B' : 'A') + real.slice(at + 1));
      leave(topic, sealAddress(key, topic, local(6), Date.now()));
    }
    return { devices: prints.length };
  },
  relay: () => ({ asked: relayAsked, strangers, sentOn, keyTold }),
};
await start();
createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const answer = await Promise.resolve(orders[req.url.slice(1)]?.(JSON.parse(body || '{}'))).then((r) => [200, r ?? {}], (e) => [500, { error: e.message }]);
  res.writeHead(answer[0], { 'Content-Type': 'application/json' }).end(JSON.stringify(answer[1]));
}).listen(first + 2, '127.0.0.1');
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => void stop().finally(() => process.exit(0)));
