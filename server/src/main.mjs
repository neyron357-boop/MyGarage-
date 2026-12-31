import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { createAdmin } from './admin.mjs';
import { CACHE_KEYS, createAi } from './ai.mjs';
import { createClientPages } from './client.mjs';
import { createApi, createPairing } from './api.mjs';
import { createCards } from './cards.mjs';
import { createEvents } from './events.mjs';
import { createMirror } from './mirror.mjs';
import { createOutage } from './outage.mjs';
import { createOwner } from './owner.mjs';
import { createParts } from './parts.mjs';
import { createPush } from './push.mjs';
import { createRelay } from './relay.mjs';
import { loadConfig, VERSION } from './config.mjs';
import { DIRS, openStore } from './store.mjs';
import { createTunnel } from './tunnel.mjs';
import { createWhatsApp } from './whatsapp.mjs';

/*
 * MyGarage's server: the app's data and files in one folder on this computer, synced to every paired device.
 * Runs in Docker (docker-compose.yml, with Tailscale for the address from any network) or straight on Windows with
 * Node (windows/…). Two ports: the app's API (reached through the tunnel) and this computer's own page.
 */

const config = loadConfig();
fs.mkdirSync(path.join(config.dataDir, DIRS.service), { recursive: true });
const logFile = path.join(config.dataDir, DIRS.service, 'server.log');
function log(msg) {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5 * 1024 * 1024) fs.renameSync(logFile, `${logFile}.1`);
    fs.appendFileSync(logFile, `${line}\n`);
  } catch {
    // the log is a help, not a need
  }
}

let store;
try {
  store = openStore(config.dataDir, { keepBackups: config.keepBackups, log });
} catch (e) {
  // v1.143.5: why — in the log: the hidden launcher shows nobody what is said on the screen.
  log(`the server does not start: ${e?.message || e}`);
  process.exit(1);
}
const pairing = createPairing();
const events = createEvents();
const cards = createCards({ store, dataDir: config.dataDir, log });
// The address, sealed, where the devices find it after it changes (a reboot gives the tunnel a new one).
// v1.46: and for the customers' pages of their cars (client.mjs), under the garage's link secret.
let clientPages;
// v1.109: and for the owner's app (owner.mjs), under its link's key.
let owner;
const relay = createRelay({ store, base: config.relayUrl, log, extra: () => [...(clientPages?.relayHash() ?? []), ...(owner?.relayHash() ?? [])] });
// The garage's AI (v0.48): Gemini with the key kept on this computer (Служебное/ai.json); its answers kept in the
// store (v0.49) — a year's worth.
const ai = createAi({ dataDir: config.dataDir, log, store });
// (the news of a rating — through push, made below; called only later)
clientPages = createClientPages({ store, ai, log, relay, events, news: (body) => push.news('', body) });
try {
  const gone = store.aiCachePrune(Date.now() - 366 * 24 * 60 * 60_000);
  if (gone) log(`ai: ${gone} old answers forgotten`);
  // v1.86 (the AI audit Т5): the answers of questions asked no more (a new version of a question, the part search gone since v0.85)
  const dead = store.aiCacheDropDead(CACHE_KEYS);
  if (dead.rows) log(`ai: ${dead.rows} answers of questions asked no more let go (${(dead.bytes / 1e6).toFixed(1)} MB)`);
} catch (e) {
  log(`ai cache: ${e.message}`);
}
// Notifications on the phones (v0.74): the plan the app leaves here, sent through the browsers' push services.
const push = createPush({ store, log, contact: config.pushContact });
push.start();
// The owner's money app (v1.109): his feed made here from the garage's records, a notification of every operation.
owner = createOwner({ store, push, relay, log });
owner.start();
// v1.133: which part it is, said by the mechanic before it is bought — the journal, the links, his page (parts.mjs).
const mechanics = createParts({ store, ai, push, events, cards, clientPages, log });
mechanics.start();
// The garage's WhatsApp (v0.78): this computer as a linked device of it — a bridge of its own beside the server,
// started when it was linked (server/whatsapp, whatsapp.mjs).
const wa = createWhatsApp({ config, store, log, events, ai, mayOrder: mechanics.mayOrder });
wa.start();
pairing.issue();

/** The address the phone uses: given, the Cloudflare tunnel's, learnt from a request through a tunnel, or Tailscale's. */
let learnt = store.metaGet('publicHost') || '';
let tunnelUrl = '';
// The quick tunnel's own address is read from cloudflared (tunnel.mjs), not learnt from requests (v0.62.3): a request
// through one left running beside it had flipped the address in server.log every minute — and, while the tunnel
// started again, given the devices that one.
const QUICK = /\.trycloudflare\.com$/i;
const ownTunnel = (host) => tunnel.on() && QUICK.test(host);
const publicUrl = () => config.publicUrl || tunnelUrl || (learnt && !ownTunnel(learnt) ? `https://${learnt}` : '');
const tunnel = createTunnel({
  exe: config.tunnelExe,
  port: config.port,
  log,
  onUrl: (u) => {
    tunnelUrl = u;
    if (u) relay?.publish(config.publicUrl || u);
  },
});
function onSeen(host) {
  if (host === learnt || /:\d+$/.test(host) || ownTunnel(host)) return;
  learnt = host;
  store.metaSet('publicHost', host);
  log(`address: https://${host}`);
  relay?.publish(publicUrl());
}
function askTailscale() {
  if (config.publicUrl) return;
  const exe = process.platform === 'win32' ? 'C:\\Program Files\\Tailscale\\tailscale.exe' : 'tailscale';
  execFile(exe, ['status', '--json'], { timeout: 5000, windowsHide: true }, (err, out) => {
    if (err) return;
    try {
      const name = String(JSON.parse(out)?.Self?.DNSName || '').replace(/\.$/, '');
      if (name) onSeen(name);
    } catch {
      // not running yet
    }
  });
}

function backupNow() {
  try {
    if (store.backup()) log('database copied to «Резервные копии»');
    store.metaSet('lastBackup', new Date().toLocaleDateString('sv'));
  } catch (e) {
    log(`backup failed: ${e.message}`);
  }
}

const api = createServer(createApi({ store, config, pairing, log, onSeen, events, cards, relay, ai, push, wa, clientPages, owner, mechanics }));
// Streams stay open (events): no idle cut-off on this side.
api.keepAliveTimeout = 65_000;
api.requestTimeout = 0;
api.listen(config.port, config.host, () => {
  log(`MyGarage server ${VERSION}: API http://${config.host}:${config.port}, data ${config.dataDir}`);
  // Turned on by the owner on this computer's page: on again with the server (the one still running is kept).
  if (store.metaGet('tunnel') === 'on' && config.tunnelExe) tunnel.start();
  // A permanent address (Docker and Tailscale, or given): the devices have it from the start.
  if (config.publicUrl) relay?.publish(config.publicUrl);
  // (after the tunnel is asked to start: one not started yet looks like one turned off by hand, and its failure would be forgotten)
  outage.start();
});
// v1.06: the base every hour, and a second copy of everything on a disk or the OneDrive (mirror.mjs).
const mirror = createMirror({ store, dataDir: config.dataDir, log });
const admin = createServer(createAdmin({ store, config, pairing, publicUrl, tunnel, events, relay, ai, push, wa, mirror, mechanics, log }));
admin.listen(config.adminPort, config.adminHost, () => log(`this computer's page: http://localhost:${config.adminPort}`));

// v1.136: a failure said once, when it is over (outage.mjs).
const outage = createOutage({ store, push, events, log, reachable: () => tunnel.reachable(), whatsapp: () => wa.status() });

askTailscale();
setInterval(askTailscale, 5 * 60_000).unref();
backupNow();
setInterval(backupNow, 60 * 60_000).unref();
// The copies a minute after the start (the phones first), then every hour.
setTimeout(() => void mirror.run(), 60_000).unref();
setInterval(() => void mirror.run(), 60 * 60_000).unref();
// Photos kept before v0.41.3 get their card (a third of the bytes for the board and the viewer).
cards.later(3000);
setInterval(() => cards.later(0), 30 * 60_000).unref();

function stop() {
  log('stopping');
  // The tunnel goes on: the server started next keeps it, and its address.
  tunnel.detach();
  push.stop();
  outage.stop();
  owner.stop();
  mechanics.stop();
  wa.stop();
  relay?.stop();
  events.closeAll();
  api.close();
  admin.close();
  store.close();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
// Nothing stops the server unseen (v0.42.1, the user: «пишет нет связи с сервером»): a promise no one waited for is
// written down and the server goes on; anything worse is written down, and the server ends — the Windows launcher
// (windows/install-autostart.ps1) or Docker starts it again at once.
process.on('unhandledRejection', (e) => log(`unhandled: ${e?.stack || e}`));
process.on('uncaughtException', (e) => {
  log(`stopped by an error: ${e?.stack || e}`);
  process.exit(1);
});
