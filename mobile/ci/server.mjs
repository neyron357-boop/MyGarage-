import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * A garage's server for the checks — never the workshop's: the code of server/ as it is, in an empty folder, on this computer only, leaving
 * its address nowhere (RELAY_URL) and without a tunnel. And the garage's other device, invented: it pairs, sends and takes by plain HTTP.
 *   node ci/server.mjs <empty folder> <port>     the API on <port>, the computer's page on +1, the orders of the check (below) on +2
 */
const [dir, first] = [process.argv[2], Number(process.argv[3])];
const main = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../server/src/main.mjs');
const api = `http://127.0.0.1:${first}`;
let child;

async function start() {
  // Nothing of this process's own settings goes with it (a key, an address).
  const env = { PATH: process.env.PATH, DATA_DIR: dir, HOST: '127.0.0.1', PORT: String(first), ADMIN_PORT: String(first + 1), RELAY_URL: '', TUNNEL_EXE: '', PUBLIC_URL: '' };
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
const code = async () => (await (await fetch(`http://127.0.0.1:${first + 1}/code`, { method: 'POST' })).json()).code;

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
  file: async ({ id, variant }) => ({ status: (await fetch(`${api}/api/media/${id}/${variant}`, { headers: { Authorization: `Bearer ${other.token}` } })).status }),
};
await start();
createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const answer = await Promise.resolve(orders[req.url.slice(1)]?.(JSON.parse(body || '{}'))).then((r) => [200, r ?? {}], (e) => [500, { error: e.message }]);
  res.writeHead(answer[0], { 'Content-Type': 'application/json' }).end(JSON.stringify(answer[1]));
}).listen(first + 2, '127.0.0.1');
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => void stop().finally(() => process.exit(0)));
