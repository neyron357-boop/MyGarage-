/*
 * The garage's WhatsApp, as one linked device of its account (v0.78, the user: «не через API, а через браузерный
 * метод, как связанные устройства»; «полная интеграция, профессиональная панель»): WhatsApp Web itself, run by
 * whatsapp-web.js in this computer's own Chrome without a window. A process of its own beside the server (the server
 * stays without dependencies): the server starts it (src/whatsapp.mjs), asks it over 127.0.0.1 with a secret only the
 * two know, and passes the app's calls on after checking the device's key. Nothing here is reachable from outside.
 *
 * What is kept on this computer (`<data>/Служебное/whatsapp`): the session (the whole account — never in the repo, the
 * app's data or a backup that leaves the computer), files the app opened (30 days) and contacts' pictures. Chats and
 * messages are not copied anywhere: they are read from WhatsApp Web when the app asks.
 *
 *   GET  /status                      — where it stands: off · starting · qr · loading · ready · offline
 *   POST /start · /restart · /logout  — begin linking (a QR appears), start again, unlink this computer
 *   POST /code {phone}                — link by a code typed on the phone instead of the QR
 *   GET  /chats?limit=                — the chats, the newest first
 *   GET  /messages?chat=&limit=       — a chat's last messages
 *   GET  /history?chat=&limit=&before= — a chat's history as the app studies it (v0.91.1): who, when, the kind and a few
 *        words of each message, as deep as WhatsApp Web has it; `end` — whether older messages are left on the phone
 *   POST /history-sync {chat}         — ask the phone for a chat's older messages (WhatsApp's own «get older messages
 *        from your phone»); one ask every few seconds at most; `older` — whether older messages did come
 *   GET  /history-state               — each person's chat and WhatsApp's word on its older messages (v0.91.3)
 *   GET  /media?id=                   — a message's file (in parts when asked: a video plays as it comes)
 *   GET  /avatar?id=                  — a chat's picture
 *   GET  /shot?chat=&id=&by=          — a screenshot of the chat as a phone shows it (v1.131, shot.mjs): at the message or at its
 *        end, `by` px from there; `{ data (JPEG, base64), by, up, down }` — kept nowhere
 *   POST /send {chat, text, quote}    — a text
 *   POST /file?chat=&name=&caption=&doc=&quote=&voice= — a file (the body is its bytes); voice=1 — a recording, sent as
 *        WhatsApp's own voice message (Opus in Ogg — voice.mjs)
 *   POST /seen {chat}                 — the chat is read
 *   GET  /number?phone=               — is this number on WhatsApp, and its chat
 *   GET  /events                      — a stream: a message, its ticks, a chat's unread, the state
 *
 * It writes only when the app asks: no bulk, nothing by itself (and no more than 25 sends a minute — an unofficial
 * client that floods is what WhatsApp bans).
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import QRCode from 'qrcode';
import wweb from 'whatsapp-web.js';
import { findBrowser } from './browser.mjs';
import { createHearing, MARK_TIED, PAGE_HEARS, TOLD_KINDS } from './hearing.mjs';
import { createAskLimit, GONE_MS, PAGE_PHONE_GUARD, PHONE_LIMITS, PHONE_WINDOW_MS, phoneAsksSaid } from './phoneAsks.mjs';
import { FORWARD_PARTS, forwardMark, NOT_FORWARDED, PAGE_FORWARD } from './forward.mjs';
import { flatVideo } from './mp4.mjs';
import { createOnce } from './once.mjs';
import { CHAT_ID, chatRow, lastRow, mentionIds, mentionName, MESSAGE_ID, messageRow, phoneOf, ser, sortChats } from './rows.mjs';
import { oggOpus, pageOpusCall } from './voice.mjs';
import { PAGE_ROUND, PAGE_ROUND_DONE, roundName } from './round.mjs';
import { createShooter, SHOT } from './shot.mjs';

const { Client, LocalAuth, Location, MessageMedia } = wweb;

const PORT = Number(process.env.WA_PORT) || 8790;
const SECRET = process.env.WA_SECRET || '';
const DATA = process.env.WA_DATA || path.join(process.env.DATA_DIR || (process.platform === 'win32' ? 'C:\\MyGarage' : '/data'), 'Служебное', 'whatsapp');
const SESSION = path.join(DATA, 'session-garage');
const MARK = path.join(DATA, 'linked.json');
const MEDIA = path.join(DATA, 'media');
const AVATARS = path.join(DATA, 'avatars');
// v1.19.3: 64 MB (a note's video forwarded; the page takes it whole, in base64)
const MAX_FILE = 64 * 1024 * 1024;

const browser = findBrowser();

for (const d of [DATA, MEDIA, AVATARS]) fs.mkdirSync(d, { recursive: true });

// No message's words and no number is ever written to the log.
const log = (...a) => console.log(a.join(' '));
const httpError = (status, message) => Object.assign(new Error(message), { status });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what}: no answer in ${ms / 1000} s`)), ms).unref())]);

/* ---------- The state ---------- */

const readMark = () => {
  try {
    return JSON.parse(fs.readFileSync(MARK, 'utf8'));
  } catch {
    return null;
  }
};
const state = {
  phase: 'off',
  /** This computer is a linked device of the account (it was linked and not unlinked since). */
  linked: !!readMark(),
  qr: '',
  qrAt: 0,
  /** The code to type on the phone (linking without the QR). */
  code: '',
  loading: 0,
  me: readMark()?.me ?? null,
  platform: '',
  web: '',
  browser: browser ? path.basename(browser) : '',
  error: browser ? '' : 'no browser',
  since: Date.now(),
  readyAt: 0,
  /** When a message was last heard from WhatsApp Web (v0.87: this computer's page shows how live it is). */
  heardAt: 0,
  chats: 0,
  unread: 0,
};
const publicState = () => ({ ...state });

const streams = new Set();
function emit(event) {
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of [...streams]) {
    try {
      res.write(line);
    } catch {
      streams.delete(res);
    }
  }
}
function set(phase, extra = {}) {
  const was = state.phase;
  Object.assign(state, extra, { phase });
  if (was !== phase) {
    state.since = Date.now();
    log(`state: ${phase}${extra.error ? ` (${extra.error})` : ''}`);
  }
  emit({ t: 'state', state: publicState() });
}
function mark(me) {
  state.linked = true;
  state.me = me;
  try {
    fs.writeFileSync(MARK, JSON.stringify({ me, at: new Date().toISOString() }));
  } catch {
    // said again at the next start
  }
}
function unmark() {
  state.linked = false;
  state.me = null;
  fs.rmSync(MARK, { force: true });
}

/* ---------- The client ---------- */

let client = null;
let retry = null;
let tries = 0;
let meId = '';

/**
 * A Chrome left behind by a bridge that was ended, still holding the session's folder: a new one could not open it.
 * (v1.30.1: a minute, not 20 s — on 02/12 the PC was at 100 % CPU, the search did not end in time, and the Chrome of 01/12
 * stayed.)
 */
function endStrays() {
  if (process.platform !== 'win32') return Promise.resolve();
  const like = SESSION.replace(/'/g, "''");
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${like}') -and $_.ProcessId -ne $PID } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  return new Promise((done) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 60_000 }, () => done()));
}

/**
 * v1.30.1: the session's folder is open in a Chrome still (its `lockfile`, held while it runs and gone with it, does not open).
 * A second Chrome on it was the end of the session on 02/12: WhatsApp Web said LOGOUT, the library removed the folder — the
 * garage had to link again. Never started over a busy folder.
 */
function profileBusy(dir = SESSION) {
  const lock = path.join(dir, 'lockfile');
  if (!fs.existsSync(lock)) return false;
  try {
    fs.closeSync(fs.openSync(lock, 'r+'));
    return false;
  } catch (e) {
    return e?.code === 'EBUSY' || e?.code === 'EPERM';
  }
}

/** The browser of a client that would not close in time: ended (a Chrome left running holds the session's folder). */
function endBrowser(c) {
  try {
    c?.pupBrowser?.process?.()?.kill('SIGKILL');
  } catch {
    // ended at the next start (endStrays)
  }
}

async function drop(c) {
  if (client === c) client = null;
  shooter.forget();
  index.clear();
  count();
  try {
    await within(c.destroy(), 15_000, 'close');
  } catch {
    // a browser that would not close: ended now (and what is left — at the next start, endStrays)
    endBrowser(c);
  }
}

function again(why) {
  clearTimeout(retry);
  tries++;
  // 10 s, 20 s, 40 s … up to 5 minutes: WhatsApp or the network back — the bridge is too.
  const ms = Math.min(5 * 60_000, 10_000 * 2 ** Math.min(tries - 1, 5));
  log(`again in ${Math.round(ms / 1000)} s (${why})`);
  retry = setTimeout(() => void start(), ms);
  retry.unref?.();
}

async function start() {
  if (client || !browser) return;
  clearTimeout(retry);
  set('starting', { error: '', qr: '', code: '', loading: 0 });
  await endStrays();
  if (client) return;
  // v1.30.1: still held by a Chrome that would not end — not now (a second browser on it unlinks the garage), again later.
  if (profileBusy()) {
    log('the session is open in another browser still: not started');
    set(state.linked ? 'offline' : 'off', { error: 'session busy' });
    again('session busy');
    return;
  }
  const c = new Client({
    authStrategy: new LocalAuth({ dataPath: DATA, clientId: 'garage' }),
    webVersionCache: { type: 'local', path: path.join(DATA, 'web-cache') },
    puppeteer: { executablePath: browser, headless: true, args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] },
    // (No `deviceName`/`browserName`, 04/12: on WhatsApp Web 2.3000.1056… the library's wrapper of
    // `WAWebMiscBrowserUtils.info` caught it undefined and made it throw at every call — the device was named
    // «Google Chrome (macOS)» on the phone anyway.)
    // Not linked and nobody scans: the QR is renewed some three minutes, then the browser is closed.
    qrMaxRetries: 8,
    // v1.33.1: the library waits for WhatsApp Web's page as long as the bridge does (`readyWithin`: 2.5, 5, 10 minutes), not its
    // own 30 s. 02/12 after a restart: WhatsApp Web had a new version, its page brought the garage's data up to it longer than
    // 30 s — the library gave up («Waiting failed: 30000ms exceeded»), its Chrome was ended in the middle of it, the next start
    // heard LOGOUT and the library removed the session: the garage had to link again. Not to come back to the library's default.
    authTimeoutMs: readyWithin(),
  });
  client = c;
  // A new WhatsApp Web: heard from scratch, and a start-again waiting for the last one is not needed any more.
  hearing.fresh();
  clearTimeout(deafTimer);
  deafTimer = null;
  halfWay = 0;
  watchTying(c);
  wire(c);
  c.initialize().catch(async (e) => {
    if (client !== c) return;
    const error = String(e?.message || e).slice(0, 200);
    log(`start failed: ${error}`);
    await drop(c);
    // Linked: tried again by itself. Not linked: it waits to be asked.
    if (state.linked) {
      set('offline', { error });
      again('start failed');
    } else set('off', { error });
  });
}

function wire(c) {
  const mine = (fn) => (...a) => {
    if (client !== c) return undefined;
    try {
      const r = fn(...a);
      if (r && typeof r.catch === 'function') r.catch((e) => log(`event: ${e?.message || e}`));
      return r;
    } catch (e) {
      log(`event: ${e?.message || e}`);
      return undefined;
    }
  };
  c.on(
    'qr',
    mine(async (qr) => {
      // Asked for a QR though it was linked: unlinked on the phone while this computer was off.
      if (state.linked) unmark();
      const picture = await QRCode.toDataURL(qr, { margin: 1, width: 360, errorCorrectionLevel: 'M' });
      set('qr', { qr: picture, qrAt: Date.now(), error: '' });
    }),
  );
  c.on(
    'code',
    mine((code) => {
      state.code = String(code || '');
      emit({ t: 'state', state: publicState() });
    }),
  );
  c.on(
    'authenticated',
    mine(() => {
      if (state.phase !== 'ready') set('loading', { qr: '', code: '' });
    }),
  );
  c.on(
    'loading_screen',
    mine((percent) => {
      // (WhatsApp Web says «loading» once more after it is ready: it stays ready.)
      if (state.phase === 'ready') return;
      set('loading', { loading: Number(percent) || 0, qr: '', code: '' });
    }),
  );
  c.on(
    'ready',
    mine(async () => {
      tries = 0;
      stalls = 0;
      notReady = 0;
      meId = c.info?.wid?._serialized || '';
      const me = { id: meId, phone: c.info?.wid?.user || '', name: c.info?.pushname || '' };
      let web = '';
      try {
        web = await within(c.getWWebVersion(), 10_000, 'version');
      } catch {
        // not said: nothing depends on it
      }
      mark(me);
      set('ready', { qr: '', code: '', error: '', loading: 100, readyAt: Date.now(), web, platform: c.info?.platform || '' });
      void loadIndex();
      // What it asks of the phone — counted, held back above its limits (04/12): from the first moment.
      void lookAtPhoneAsks(c);
      // (Whether it hears WhatsApp Web is asked every half minute from now on: `checkHearing`.)
      // How the page stands at this moment, for the log: what a later WhatsApp Web changes is seen against it.
      c.pupPage
        .evaluate(PAGE_STANDS)
        .then((seen) => log(`page: ${JSON.stringify(seen)}`))
        .catch(() => undefined);
    }),
  );
  c.on(
    'auth_failure',
    mine(async (m) => {
      unmark();
      await drop(c);
      set('off', { error: String(m || 'auth failure').slice(0, 200) });
    }),
  );
  c.on(
    'disconnected',
    mine(async (reason) => {
      const why = String(reason || '');
      log(`disconnected: ${why}`);
      await drop(c);
      if (why === 'LOGOUT') {
        // Unlinked on the phone («Связанные устройства» → выйти).
        unmark();
        set('off', { error: '', qr: '', code: '' });
      } else if (!state.linked) {
        // Nobody scanned the QR in time.
        set('off', { error: '', qr: '', code: '' });
      } else {
        set('offline', { error: why.slice(0, 200) });
        again('disconnected');
      }
    }),
  );
  c.on(
    'message_create',
    mine((m) => {
      // Heard (before anything is made of it: a notice the app does not show is heard too).
      hearing.heard(m?.timestamp ?? m?._data?.t);
      state.heardAt = hearing.heardAt;
      onMessage(m);
    }),
  );
  c.on(
    'message_ack',
    mine((m, ack) => {
      const id = m?.id?._serialized;
      if (!id) return;
      const chat = typeof m.id.remote === 'string' ? m.id.remote : m.id.remote?._serialized;
      const row = index.get(chat);
      if (row?.last?.id === id) row.last.ack = Number(ack) || 0;
      emit({ t: 'ack', chat, id, ack: Number(ack) || 0 });
    }),
  );
  c.on(
    'message_revoke_everyone',
    mine((after) => {
      const row = rowOf(after?._data);
      if (row) emit({ t: 'msg', msg: row, chat: index.get(row.chat) ?? null, was: true });
    }),
  );
  c.on(
    'message_reaction',
    mine(async (r) => {
      const id = ser(r?.msgId);
      if (!id || !MESSAGE_ID.test(id)) return;
      const m = await within(c.getMessageById(id), 20_000, 'message').catch(() => null);
      if (!m?._data) return;
      const reacts = await within(c.pupPage.evaluate(PAGE_REACTS, id), 15_000, 'reacts').catch(() => null);
      await knowFolk(c, [m._data]);
      const row = rowOf({ ...m._data, _reacts: reacts ?? [] });
      if (row) emit({ t: 'msg', msg: { ...row, reacts: row.reacts ?? [] }, chat: index.get(row.chat) ?? null, was: true });
    }),
  );
  c.on(
    'message_edit',
    mine(async (m) => {
      await knowFolk(c, [m?._data]);
      const row = rowOf(m?._data);
      if (row) emit({ t: 'msg', msg: row, chat: index.get(row.chat) ?? null, was: true });
    }),
  );
  c.on(
    'unread_count',
    mine((chat) => {
      const id = chat?.id?._serialized;
      const row = index.get(id);
      if (!row) return;
      row.unread = Math.max(0, Number(chat.unreadCount) || 0);
      if (!row.unread) delete row.at;
      count();
      emit({ t: 'chat', chat: row, unread: state.unread });
    }),
  );
}

/** Is WhatsApp Web still there? (It can stay «connected» and do nothing — then it is started again.) */
let silent = 0;
setInterval(async () => {
  const c = client;
  if (!c || state.phase !== 'ready') return;
  let ok = false;
  try {
    ok = (await within(c.getState(), 20_000, 'state')) === 'CONNECTED';
  } catch {
    ok = false;
  }
  if (client !== c) return;
  silent = ok ? 0 : silent + 1;
  if (silent >= 3) {
    silent = 0;
    log('no answer from WhatsApp Web: started again');
    await drop(c);
    set('offline', { error: 'no answer' });
    void start();
  }
}, 60_000).unref();

/**
 * WhatsApp Web is in, and the library has not heard of it: it waits for one event of the page, and a session that is
 * restored fast (or a WhatsApp Web newer than the library) is ready before the library listens — the bridge would stay
 * at «loading» for ever (seen on the garage's computer the first day). So the page itself is asked where it stands;
 * ready — the library is told so (its own «it has synced» call); still not ready after two and a half minutes — WhatsApp
 * Web is started again. What is written to the log is the page's state only.
 */
const PAGE_STANDS = () => {
  let bus = null;
  let sock = null;
  try {
    bus = window.require('WAWebBackendEventBus').BackendEventBus;
  } catch {
    bus = null;
  }
  try {
    sock = window.require('WAWebSocketModel').Socket;
  } catch {
    sock = null;
  }
  // Only a plain «true» counts (were one of these a function some day, it would not say «ready» by merely being there).
  const busReady = !!bus && bus.isMainStreamReadyMd === true;
  const sockSynced = !!sock && sock.hasSynced === true;
  return {
    version: (window.Debug && window.Debug.VERSION) || '',
    path: location.pathname,
    bus: bus ? String(bus.socketState) : 'none',
    busReady,
    sock: sock ? String(sock.state) : 'none',
    sockSynced,
    kinds: `${bus ? typeof bus.isMainStreamReadyMd : '-'}/${sock ? typeof sock.hasSynced : '-'}`,
    ready: busReady || sockSynced,
    canTell: typeof window.onAppStateHasSyncedEvent === 'function',
    // The library's helpers are on the page: it is on its own way to ready (v0.87).
    wwjs: typeof window.WWebJS !== 'undefined',
  };
};
let told = 0;
let stood = '';
/**
 * Half-way (v0.87): the library's helpers first seen on the page while it was not ready, and how many starts in a row
 * stopped there. Seen on the garage's computer 25/11: of the starts not ready in eight seconds, the library's own call had
 * stopped for good after its helpers were on (once after 11 of the 17 functions it ties) — told «ready» then, it was ready
 * and deaf; left alone, it never went on. Normally it is ready a second or two after its helpers are on.
 */
let halfWay = 0;
let stalls = 0;
const STALL_MS = 25_000;
/** Starts in a row that did not get ready (v1.15.1) — and how long the next one is given: 2.5 min, then 5, then 10. */
let notReady = 0;
const readyWithin = () => 150_000 * 2 ** Math.min(notReady, 2);
setInterval(async () => {
  const c = client;
  if (!c || !c.pupPage || (state.phase !== 'loading' && state.phase !== 'starting')) return;
  const waited = Date.now() - state.since;
  // (The library's own way takes a second or two: only after eight is the page asked.)
  if (waited < 8000) return;
  try {
    const seen = await within(c.pupPage.evaluate(PAGE_STANDS), 10_000, 'page');
    if (client !== c || state.phase === 'ready') return;
    // Written once for each way the page stands, not every five seconds.
    const now = JSON.stringify(seen);
    if (now !== stood) log(`still ${state.phase} after ${Math.round(waited / 1000)} s: ${now}`);
    stood = now;
    // Only a library that has not begun (v0.87): one whose helpers are on the page is on its own way — told «ready» then,
    // it says ready before its listeners are on (deaf, 25/11).
    if (seen.ready && seen.canTell && !seen.wwjs && Date.now() - told > 60_000) {
      told = Date.now();
      log('WhatsApp Web is ready: the library is told');
      await within(
        c.pupPage.evaluate(() => window.onAppStateHasSyncedEvent()),
        120_000,
        'ready',
      );
      return;
    }
    // On its way and stopped there: WhatsApp Web started again at once (three times in a row; then the usual waits).
    if (seen.wwjs) {
      halfWay ||= Date.now();
      if (Date.now() - halfWay > STALL_MS) {
        stalls++;
        log(`the library stopped half-way to ready (${stalls} in a row): WhatsApp Web started again`);
        await drop(c);
        set('offline', { error: 'stalled' });
        if (stalls <= 3) {
          clearTimeout(retry);
          retry = setTimeout(() => void start(), 2000);
          retry.unref?.();
        } else again('stalled');
        return;
      }
    }
  } catch (e) {
    log(`still ${state.phase}: ${e?.message || e}`);
  }
  // v1.15.1: each start that did not get ready gives the next one more time — 2.5, 5, 10 minutes. 30/11: WhatsApp Web's new
  // version, opened with the garage's session, kept its page busy longer than two and a half minutes (its own data brought up
  // to the new version); cut off there every time, it began again from scratch — an hour without WhatsApp, until one start
  // happened to be quick enough.
  if (client === c && state.phase !== 'ready' && waited > readyWithin()) {
    notReady++;
    log(`WhatsApp Web did not get ready in ${Math.round(waited / 1000)} s: started again (the next start waits ${Math.round(readyWithin() / 1000)} s)`);
    await drop(c);
    set('offline', { error: 'not ready' });
    again('not ready');
  }
}, 5000).unref();

/**
 * WhatsApp's own events on the page (v0.80.3: ready, and not one message, tick or unread heard; v0.87 — the same again on
 * 25/11, with the old check saying all was well). Whether the bridge hears WhatsApp Web is not judged by the library's
 * functions being on the page — they stay there when its call stops half-way, and when the page loads again — but by
 * what really happened (`hearing.mjs`): the page marked when the library's call has ended on it, and the page's newest
 * message against the newest one heard. Asked every half minute while ready; deaf — WhatsApp Web is started again.
 */
const hearing = createHearing();

/** The library's call that ties its listeners: the page is marked once it has ended — on this very page. */
function watchTying(c) {
  const attach = c.attachEventListeners;
  if (typeof attach !== 'function') return;
  c.attachEventListeners = async function tied(...args) {
    const r = await attach.apply(this, args);
    try {
      await within(c.pupPage.evaluate(MARK_TIED), 10_000, 'events');
    } catch {
      // not marked: the next look finds it so and starts WhatsApp Web again
    }
    return r;
  };
}

/* ---------- People named with «@» (v1.107) ---------- */

/** Who an id is: the name as this account knows it (the address book, else their own), the number when WhatsApp shows it. */
const PAGE_NAMES = (ids) => {
  const C = window.require('WAWebCollections');
  return ids.map((id) => {
    try {
      const ct = C.Contact.get(id);
      const pn = ct?.phoneNumber?._serialized ?? ct?.phoneNumber?.user ?? '';
      return { id, name: ct?.name || ct?.pushname || ct?.verifiedName || '', phone: String(pn || (id.endsWith('@c.us') ? id : '')).split('@')[0].replace(/\D/g, ''), me: !!ct?.isMe };
    } catch {
      return { id, name: '', phone: '', me: false };
    }
  });
};
/** id → { name, phone, me, till }: kept here (a day; one WhatsApp has no name for yet — ten minutes). */
const folk = new Map();
const rowOf = (d) => messageRow(d, { me: meId, names: folk });
/** The people these messages name, learnt before their rows are made. Not learnt in time — the rows go as they are written. */
async function knowFolk(c, list) {
  const now = Date.now();
  const ids = [...new Set((list ?? []).flatMap((d) => mentionIds(d)))].filter((id) => !(folk.get(id)?.till > now)).slice(0, 500);
  if (!ids.length || !c?.pupPage) return;
  try {
    const got = await within(c.pupPage.evaluate(PAGE_NAMES, ids), 5_000, 'names');
    if (folk.size > 5000) folk.clear();
    for (const x of got ?? []) if (x?.id) folk.set(x.id, { name: x.name, phone: x.phone, me: x.me, till: now + (mentionName(x) ? 24 * 3600_000 : 10 * 60_000) });
  } catch (e) {
    log(`names: ${e?.message || e}`);
  }
}

let hearingNow = false;
let deafTimer = null;
async function checkHearing(c) {
  if (hearingNow || deafTimer || client !== c || state.phase !== 'ready' || !c.pupPage) return;
  hearingNow = true;
  try {
    const seen = await within(c.pupPage.evaluate(PAGE_HEARS, hearing.since(state.readyAt), TOLD_KINDS), 15_000, 'hearing');
    if (client !== c || state.phase !== 'ready') return;
    const { verdict, why, reloaded } = hearing.judge(seen, { readyAt: state.readyAt });
    if (reloaded) log('page: WhatsApp Web loaded itself again');
    if (verdict !== 'deaf') return;
    const ms = hearing.again();
    const asked = Date.now();
    log(`events: WhatsApp Web is not heard (${why}) — started again${ms > 5000 ? ` in ${Math.round(ms / 60_000)} min` : ''}`);
    // Until then it stays as it is (deaf, it still reads and sends — better than none); heard meanwhile — left alone.
    deafTimer = setTimeout(async () => {
      deafTimer = null;
      if (client !== c || hearing.heardAt > asked) return;
      await drop(c);
      set('offline', { error: 'not heard' });
      void start();
    }, ms);
    deafTimer.unref?.();
  } catch (e) {
    log(`hearing: ${e?.message || e}`);
  } finally {
    hearingNow = false;
  }
}
setInterval(() => {
  const c = client;
  if (c) void checkHearing(c);
  if (c && state.phase === 'ready') void lookAtPhoneAsks(c);
}, 30_000).unref();

/*
 * 04/12 (the owner: «уведомления Finished syncing… каждую секунду… чтобы ватсап не забанил»): what WhatsApp Web
 * asks of the phone goes through `PAGE_PHONE_GUARD` (phoneAsks.mjs) — installed again whenever the page has loaded itself
 * — and what was asked or held back since the last look is written in the log, so who asked the phone is known.
 */
let phoneSeen = null;
async function lookAtPhoneAsks(c) {
  try {
    const now = await within(c.pupPage.evaluate(PAGE_PHONE_GUARD, PHONE_LIMITS, PHONE_WINDOW_MS), 10_000, 'phone guard');
    if (client !== c || !now) return;
    if (now.missing && !phoneSeen?.missing) log('phone: WhatsApp Web has no peer or file asks here — its asks of the phone not all watched');
    const { asked, held } = phoneAsksSaid(phoneSeen, now);
    if (asked) log(`phone: WhatsApp Web asked the phone: ${asked}`);
    if (held) log(`phone: held back (not asked of the phone): ${held}`);
    phoneSeen = now;
  } catch (e) {
    log(`phone guard: ${e?.message || e}`);
  }
}

/* ---------- The chats ---------- */

/** id → the chat's row. Read from WhatsApp Web when it is ready and every ten minutes; kept right by the events. */
const index = new Map();
let indexing = null;

function count() {
  let unread = 0;
  for (const r of index.values()) if (!r.archived && !r.muted) unread += r.unread;
  state.unread = unread;
  state.chats = index.size;
}

/**
 * The chats, read on the page — lightly: a group's members are not asked for (the library's own `getChats` asks
 * WhatsApp about every group), one chat that cannot be read does not lose the list.
 */
const PAGE_CHATS = async (previews) => {
  const C = window.require('WAWebCollections');
  const ser = (x) => (x && (x._serialized || x.$1)) || (typeof x === 'string' ? x : '');
  let toPn = null;
  try {
    toPn = window.require('WAWebLidMigrationUtils').toPn;
  } catch {
    // an older WhatsApp Web: numbers are in the ids
  }
  const out = [];
  for (const chat of C.Chat.getModelsArray()) {
    try {
      const id = ser(chat.id);
      if (!id || !/@(c\.us|g\.us|lid)$/.test(id) || !chat.t) continue;
      let phone = '';
      if (chat.id.server === 'c.us') phone = chat.id.user;
      else if (chat.id.server === 'lid' && toPn) {
        try {
          phone = toPn(chat.id)?.user || '';
        } catch {
          phone = '';
        }
      }
      let last = null;
      try {
        const list = chat.msgs.getModelsArray();
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].isNotification) continue;
          last = window.WWebJS.getMessageModel(list[i]);
          // (a file's preview picture is not needed in the list)
          if (last.type !== 'chat') last.body = '';
          delete last.mediaData;
          break;
        }
      } catch {
        last = null;
      }
      out.push({
        id,
        name: chat.formattedTitle || chat.name || '',
        group: !!chat.groupMetadata || chat.id.server === 'g.us',
        unread: chat.unreadCount > 0 ? chat.unreadCount : 0,
        at: !!chat.hasUnreadMention,
        t: chat.t,
        archived: !!chat.archive,
        pinned: !!chat.pin,
        muted: !!chat.mute && chat.mute.expiration !== 0 && chat.mute.expiration !== undefined,
        phone,
        last,
      });
    } catch {
      // this chat is not in the list this time
    }
  }
  // The newest chats' last message, where WhatsApp Web has not read it into memory yet (it does as a chat scrolls into
  // sight): asked of its own store by the message's key — the first `previews` chats, the rest show their time only.
  out.sort((a, b) => b.t - a.t);
  let asked = 0;
  for (const row of out) {
    if (row.last || asked >= previews) continue;
    asked++;
    try {
      const chat = C.Chat.get(row.id);
      const key = ser(chat && chat.lastReceivedKey);
      if (!key) continue;
      const m = C.Msg.get(key) || ((await C.Msg.getMessagesById([key])) || {}).messages?.[0];
      if (!m || m.isNotification) continue;
      const last = window.WWebJS.getMessageModel(m);
      if (last.type !== 'chat') last.body = '';
      delete last.mediaData;
      row.last = last;
    } catch {
      // no preview for this one
    }
  }
  return out;
};

const PAGE_MESSAGES = async (chatId, limit) => {
  const chat = await window.WWebJS.getChat(chatId, { getAsModel: false });
  if (!chat) return null;
  const ok = (m) => !m.isNotification;
  let msgs = chat.msgs.getModelsArray().filter(ok);
  let more = true;
  let rounds = 0;
  while (msgs.length < limit && rounds++ < 40) {
    const loaded = await window.require('WAWebChatLoadMessages').loadEarlierMsgs({ chat });
    if (!loaded || !loaded.length) {
      more = false;
      break;
    }
    msgs = [...loaded.filter(ok), ...msgs];
  }
  // (messages of the same second keep the order WhatsApp has them in)
  msgs.sort((a, b) => a.t - b.t);
  if (msgs.length > limit) msgs = msgs.slice(msgs.length - limit);
  // v1.58.2: the reactions under each message that has any (WhatsApp keeps them apart from the message).
  const R = window.require('WAWebCollections').Reactions;
  const rows = [];
  for (const m of msgs) {
    const d = window.WWebJS.getMessageModel(m);
    if (m.hasReaction && R) {
      try {
        const got = await R.find(m.id);
        d._reacts = (got?.reactions?.getModelsArray?.() ?? []).map((x) => ({ e: x.aggregateEmoji, n: x.senders?.length ?? 1, mine: !!x.hasReactionByMe }));
      } catch {
        // shown without them
      }
    }
    rows.push(d);
  }
  return { more, rows };
};

/** One message's reactions (v1.58.2), after a reaction came. */
const PAGE_REACTS = async (msgId) => {
  const R = window.require('WAWebCollections').Reactions;
  const got = await R?.find(msgId);
  return (got?.reactions?.getModelsArray?.() ?? []).map((x) => ({ e: x.aggregateEmoji, n: x.senders?.length ?? 1, mine: !!x.hasReactionByMe }));
};

/**
 * Who reacted to a message (v1.93, the owner: «нажатие на существующую реакцию открывает список пользователей, поставивших её —
 * как в WhatsApp»): each one's id, name as the account knows them, number when WhatsApp shows it, the emoji, when; ours marked.
 */
const PAGE_REACTORS = async (msgId) => {
  const C = window.require('WAWebCollections');
  const got = await C.Reactions?.find(msgId);
  let mine = [];
  try {
    const U = window.require('WAWebUserPrefsMeUser');
    mine = [U.getMaybeMePnUser?.(), U.getMaybeMeLidUser?.(), U.getMaybeMeUser?.()].filter(Boolean).map((x) => x._serialized);
  } catch {
    // only the contact's own word then
  }
  const out = [];
  for (const x of got?.reactions?.getModelsArray?.() ?? []) {
    const senders = x.senders?.getModelsArray?.() ?? (Array.isArray(x.senders) ? x.senders : []);
    for (const r of senders) {
      const jid = r.senderUserJid;
      const id = typeof jid === 'string' ? jid : (jid?._serialized ?? String(jid ?? ''));
      const ct = id ? C.Contact.get(id) : null;
      const me = !!ct?.isMe || mine.includes(id);
      const pn = ct?.phoneNumber?._serialized ?? ct?.phoneNumber?.user ?? '';
      out.push({ id, name: ct?.name || ct?.pushname || ct?.verifiedName || '', phone: String(pn || (id.endsWith('@c.us') ? id : '')).split('@')[0].replace(/\D/g, ''), e: r.reactionText || x.aggregateEmoji, t: Number(r.timestamp) || 0, me });
    }
  }
  return out;
};

/** A group's people for «@» (v1.58.2): id, name as the account knows them, number when WhatsApp shows it. */
const PAGE_PARTICIPANTS = async (chatId) => {
  const C = window.require('WAWebCollections');
  const meta = C.GroupMetadata.get(chatId) ?? (await C.GroupMetadata.find(chatId));
  const list = meta?.participants?.getModelsArray?.() ?? [];
  return list.map((p) => {
    const id = p.id?._serialized ?? '';
    const ct = C.Contact.get(id);
    return { id, name: ct?.name || ct?.pushname || ct?.verifiedName || '', me: !!ct?.isMe };
  });
};

/**
 * A chat's history as the app studies it (v0.91.1, the owner: «много чатов, более ранние истории которых не загружаются —
 * что сделать, чтобы ИИ посмотрел абсолютно все истории»): back from `before` (ms; none — from the newest), `limit` deep,
 * each message as who, when, its kind and a few of its words (a picture's preview never — a photo's `body` is its
 * preview, its words are its caption). `end` — WhatsApp's own word on what is left on the phone (0 or 2 — more there).
 */
const PAGE_HISTORY = async (chatId, limit, before) => {
  const chat = await window.WWebJS.getChat(chatId, { getAsModel: false });
  if (!chat) return null;
  // (v1.88: an HD copy of a photo or a video is not a message of its own — rows.mjs `isHdCopy`)
  const ok = (m) => !m.isNotification && !/_DUAL_UPLOAD$/.test(String(m.associationType ?? ''));
  const older = (m) => !before || m.t * 1000 < before;
  let msgs = chat.msgs.getModelsArray().filter(ok);
  let more = true;
  let rounds = 0;
  while (msgs.filter(older).length < limit && rounds++ < 200) {
    const loaded = await window.require('WAWebChatLoadMessages').loadEarlierMsgs({ chat });
    if (!loaded || !loaded.length) {
      more = false;
      break;
    }
    msgs = [...loaded.filter(ok), ...msgs];
  }
  msgs = msgs.filter(older).sort((a, b) => a.t - b.t);
  if (msgs.length > limit) msgs = msgs.slice(msgs.length - limit);
  const words = (m) => String((m.type === 'chat' ? m.body : m.caption) || '').slice(0, 300);
  return {
    more,
    end: typeof chat.endOfHistoryTransferType === 'number' ? chat.endOfHistoryTransferType : null,
    rows: msgs.map((m) => ({ id: m.id?._serialized || m.id?.$1 || '', t: (Number(m.t) || 0) * 1000, me: !!m.id?.fromMe, type: m.type || '', text: words(m) })),
  };
};

/**
 * The phone asked for a chat's older messages (v0.91.1) — exactly what WhatsApp Web's own «Click here to get older messages
 * from your phone» does (WAWebConversationLoadMoreMessagesHistorySync: `sendPeerDataOperationRequest(HISTORY_SYNC_ON_DEMAND,
 * { chatId })`), only where WhatsApp Web shows that line: `end` 0 — the first transfer left messages on the phone; 2 — they
 * are there, but this linked device was not given them (the phone: Linked devices → this device → Chat history → «All chat
 * history»). Its answer is WhatsApp's own event — `ok`, `failed` or none in `waitMs`.
 */
const PAGE_HISTORY_SYNC = async (chatId, waitMs) => {
  const C = window.require('WAWebCollections');
  const wid = window.require('WAWebWidFactory').createWid(chatId);
  const chat = C.Chat.get(wid) ?? (await C.Chat.find(wid));
  if (!chat) return { asked: false, end: null };
  const end = typeof chat.endOfHistoryTransferType === 'number' ? chat.endOfHistoryTransferType : null;
  let gate = null;
  try {
    gate = !!window.require('WAWebSyncGatingUtils').isHistorySyncOnDemandEnabled();
  } catch {
    // not said
  }
  let paused = false;
  try {
    paused = !!window.require('WAWebNonMessageDataRequestHistorySyncOnDemandUtils').historySyncOnDemandRequestsFailureRecord.disableRequestSending;
  } catch {
    // not said
  }
  if ((end !== 0 && end !== 2) || paused) return { asked: false, end, gate, paused };
  // The oldest message WhatsApp Web keeps of the chat (its own database): did older ones come with the answer?
  const oldest = async () => {
    try {
      const m = await window.require('WAWebNonMessageDataRequestHistorySyncOnDemandUtils').getOldestMsgInChatFromDB(chat.id);
      return m && typeof m.t === 'number' ? m.t : null;
    } catch {
      return null;
    }
  };
  const before = await oldest();
  const jid = typeof chat.id.toJid === 'function' ? chat.id.toJid() : chat.id._serialized;
  let events = null;
  try {
    events = window.require('WAWebHistorySyncOnDemandEvents').WAWebHistorySyncOnDemandEvents;
  } catch {
    // no events: the answer is not known
  }
  const OK = 'history_sync_on_demand_events:success_history_sync_od';
  const BAD = 'history_sync_on_demand_events:error_history_sync_od';
  const answer = new Promise((resolve) => {
    if (!events) return resolve('unknown');
    const on = (events.on ?? events.addListener).bind(events);
    const off = (events.off ?? events.removeListener ?? (() => {})).bind(events);
    let timer = 0;
    const done = (r) => {
      clearTimeout(timer);
      off(OK, ok);
      off(BAD, bad);
      resolve(r);
    };
    const ok = (t) => t === jid && done('ok');
    const bad = (t) => t === jid && done('failed');
    on(OK, ok);
    on(BAD, bad);
    timer = setTimeout(() => done('none'), waitMs);
  });
  // The guard lets this one ask through (04/12, phoneAsks.mjs): WhatsApp Web's own history asks it holds back.
  window.__mgPhoneGate = Date.now() + 10_000;
  try {
    await window.require('WAWebSendNonMessageDataRequest').sendPeerDataOperationRequest(3, { chatId: chat.id });
  } finally {
    window.__mgPhoneGate = 0;
  }
  const result = await answer;
  // What the answer brought is written a moment after it is said.
  if (result === 'ok') await new Promise((r) => setTimeout(r, 1500));
  const after = await oldest();
  return {
    asked: true,
    end,
    gate,
    result,
    endNow: typeof chat.endOfHistoryTransferType === 'number' ? chat.endOfHistoryTransferType : null,
    older: before !== null && after !== null ? after < before : null,
  };
};

/** Each person's chat (not a group, a channel, the status) and WhatsApp's word on its older messages (v0.91.3). */
const PAGE_HISTORY_STATE = () =>
  window
    .require('WAWebCollections')
    .Chat.getModelsArray()
    .map((c) => ({ id: c.id?._serialized || '', end: typeof c.endOfHistoryTransferType === 'number' ? c.endOfHistoryTransferType : null }))
    .filter((c) => /@(c\.us|lid)$/.test(c.id));
/**
 * One ask of the phone at a time — each is «syncing… / finished syncing» on it: 04/12 (the owner, «каждую секунду…
 * чтобы ватсап не забанил») at least 20 s apart, at most 20 in an hour and 60 in a day (`createAskLimit`); past that —
 * `limited`, nothing asked. Each ask is written in the log.
 */
const askLimit = createAskLimit();
let historyAsks = Promise.resolve();
function askHistory(c, chat) {
  const run = historyAsks.then(async () => {
    const wait = askLimit.wait();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const may = askLimit.take();
    if (!may.ok) {
      log(`phone: history ask not sent (limit: ${may.why})`);
      return { asked: false, limited: true, why: may.why, end: null };
    }
    await within(c.pupPage.evaluate(PAGE_PHONE_GUARD, PHONE_LIMITS, PHONE_WINDOW_MS), 10_000, 'phone guard');
    const got = await within(c.pupPage.evaluate(PAGE_HISTORY_SYNC, chat, 40_000), 60_000, 'history sync');
    log(`phone: history asked (${may.today} today): ${got?.asked ? got.result : 'not asked'}`);
    return got;
  });
  historyAsks = run.catch(() => undefined);
  return run;
}

function loadIndex() {
  if (indexing) return indexing;
  const c = client;
  if (!c || state.phase !== 'ready') return Promise.resolve();
  indexing = (async () => {
    try {
      const raw = await within(c.pupPage.evaluate(PAGE_CHATS, 150), 90_000, 'chats');
      if (client !== c) return;
      await knowFolk(c, raw.map((x) => x?.last));
      if (client !== c) return;
      const seen = new Set();
      for (const one of raw) {
        const row = chatRow(one, { me: meId, names: folk });
        if (!row) continue;
        seen.add(row.id);
        index.set(row.id, row);
      }
      for (const id of [...index.keys()]) if (!seen.has(id)) index.delete(id);
      count();
      emit({ t: 'chats', n: index.size, unread: state.unread });
    } catch (e) {
      log(`chats: ${e?.message || e}`);
    } finally {
      indexing = null;
    }
  })();
  return indexing;
}
setInterval(() => void loadIndex(), 10 * 60_000).unref();

let soon = null;
function loadIndexSoon() {
  clearTimeout(soon);
  soon = setTimeout(() => void loadIndex(), 4000);
  soon.unref?.();
}

/** A message heard. One that names a person not known yet («@», v1.107) waits for the name — a moment, once per person. */
function onMessage(m) {
  const c = client;
  const now = Date.now();
  if (mentionIds(m?._data).some((id) => !(folk.get(id)?.till > now))) void knowFolk(c, [m._data]).then(() => client === c && tellMessage(m));
  else tellMessage(m);
}
function tellMessage(m) {
  const row = rowOf(m?._data);
  if (!row) return;
  let chat = index.get(row.chat);
  if (!chat) {
    // A chat that was not in the list: shown at once by what the message says, named properly a moment later.
    const phone = phoneOf(row.chat);
    chat = { id: row.chat, name: (!row.me && m._data?.notifyName) || (phone ? `+${phone}` : ''), group: row.chat.endsWith('@g.us'), phone, unread: 0, t: 0, archived: false, pinned: false, muted: false, self: false, last: null };
    index.set(row.chat, chat);
    loadIndexSoon();
  }
  if (row.t >= chat.t) {
    chat.t = row.t;
    chat.last = lastRow(row);
  }
  if (!row.me && row.ments?.some((x) => x.me)) chat.at = true;
  count();
  emit({ t: 'msg', msg: row, chat });
  // A photo that came (v0.85, the owner: «фотографии отображаются ужасно»): brought here at once, one after another — when
  // the app asks for it, it is here (not the blurred preview while WhatsApp is asked).
  // Ours too: sent from the phone's own WhatsApp, the app has no copy of it.
  if (row.type === 'image' || row.type === 'sticker') bringAhead(row.id);
}

/** Photos brought ahead, one at a time (a busy group does not ask WhatsApp for many at once); a failure is left — asked later. */
let aheadLine = Promise.resolve();
let aheadQueued = 0;
function bringAhead(id) {
  if (aheadQueued > 40) return;
  aheadQueued++;
  aheadLine = aheadLine
    .then(() => mediaOf(id))
    .catch(() => undefined)
    .finally(() => void aheadQueued--);
}

/* ---------- Files ---------- */

const keyOf = (id) => crypto.createHash('sha1').update(id).digest('hex');
const fetching = new Map();
/** Files WhatsApp no longer has and the phone was not asked for (04/12, phoneAsks.mjs): key → when; not tried again for `GONE_MS`. */
const gone = new Map();

/** A message's file, brought from WhatsApp once and kept here (30 days): `{ abs, mime, name, size }` — none when WhatsApp no longer has it. */
function mediaOf(id) {
  const key = keyOf(id);
  const abs = path.join(MEDIA, key);
  try {
    const meta = JSON.parse(fs.readFileSync(`${abs}.json`, 'utf8'));
    if (fs.existsSync(abs)) return Promise.resolve({ abs, ...meta });
  } catch {
    // not here yet
  }
  if (fetching.has(key)) return fetching.get(key);
  if (Date.now() - (gone.get(key) ?? 0) < GONE_MS) return Promise.resolve(null);
  const c = need();
  const p = (async () => {
    const m = await within(c.getMessageById(id), 30_000, 'message');
    if (!m || !m.hasMedia) return null;
    // Never the phone asked to upload it again (04/12 — each ask is «Finished syncing…» on it): the guard first.
    await within(c.pupPage.evaluate(PAGE_PHONE_GUARD, PHONE_LIMITS, PHONE_WINDOW_MS), 10_000, 'phone guard');
    const media = await within(m.downloadMedia(), 180_000, 'file');
    if (!media?.data) {
      gone.set(key, Date.now());
      if (gone.size > 5000) gone.delete(gone.keys().next().value);
      return null;
    }
    const bytes = Buffer.from(media.data, 'base64');
    const meta = { mime: String(media.mimetype || 'application/octet-stream').split(';')[0], name: media.filename || m._data?.filename || '', size: bytes.length };
    fs.writeFileSync(abs, bytes);
    fs.writeFileSync(`${abs}.json`, JSON.stringify(meta));
    return { abs, ...meta };
  })().finally(() => fetching.delete(key));
  fetching.set(key, p);
  return p;
}

/** Files opened long ago leave this computer (WhatsApp and the phone still have them). */
function prune() {
  const old = Date.now() - 30 * 24 * 60 * 60_000;
  for (const dir of [MEDIA, AVATARS]) {
    try {
      for (const f of fs.readdirSync(dir)) {
        const abs = path.join(dir, f);
        if (fs.statSync(abs).mtimeMs < old) fs.rmSync(abs, { force: true });
      }
    } catch {
      // next time
    }
  }
}
prune();
setInterval(prune, 12 * 60 * 60_000).unref();

/** One at a time, a pause between: contacts' pictures are asked for as a person scrolling the list would see them. */
let avatarLine = Promise.resolve();
const avatarAsked = new Map();
function avatarOf(id) {
  const abs = path.join(AVATARS, `${keyOf(id)}.jpg`);
  try {
    const st = fs.statSync(abs);
    if (Date.now() - st.mtimeMs < 7 * 24 * 60 * 60_000) return Promise.resolve(st.size ? abs : null);
  } catch {
    // not asked yet
  }
  if (avatarAsked.has(id)) return avatarAsked.get(id);
  const c = need();
  const p = (avatarLine = avatarLine
    .catch(() => undefined)
    .then(async () => {
      let url = '';
      try {
        url = await within(c.getProfilePicUrl(id), 15_000, 'picture');
      } catch {
        url = '';
      }
      // Only WhatsApp's own picture servers.
      if (!url || !/^https:\/\/[a-z0-9.-]+\.(whatsapp\.net|whatsapp\.com)\//i.test(url)) {
        fs.writeFileSync(abs, '');
        return null;
      }
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) {
        fs.writeFileSync(abs, '');
        return null;
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > 2 * 1024 * 1024) return null;
      fs.writeFileSync(abs, bytes);
      await sleep(150);
      return abs;
    })
    .catch(() => null)
    .finally(() => avatarAsked.delete(id)));
  avatarAsked.set(id, p);
  return p;
}

/* ---------- A screenshot of a chat (v1.131, shot.mjs) ---------- */

const shooter = createShooter({
  within,
  log,
  // A chat opened shows its photos: WhatsApp Web may ask the phone for old ones — no more often than the guard lets it.
  before: (page) => within(page.evaluate(PAGE_PHONE_GUARD, PHONE_LIMITS, PHONE_WINDOW_MS), 10_000, 'phone guard'),
});

/* ---------- Sending ---------- */

const sent = [];
/** No more than 25 a minute: the app sends what a person sends — a flood is a fault somewhere, and WhatsApp bans it. */
function allow() {
  const now = Date.now();
  while (sent.length && sent[0] < now - 60_000) sent.shift();
  if (sent.length >= 25) throw httpError(429, 'too many messages a minute');
  sent.push(now);
}

function need() {
  if (!client || state.phase !== 'ready') throw httpError(409, 'whatsapp is not ready');
  return client;
}
const chatParam = (v) => {
  const id = String(v || '');
  if (!CHAT_ID.test(id)) throw httpError(400, 'bad chat');
  return id;
};
/**
 * A chat's own state, as WhatsApp Web's chat menu changes it (v1.57.1, the WhatsApp audit С3 — «правая кнопка по чату: архив,
 * без звука, закрепить»): only by a person's click in the app, one chat at a time; WhatsApp tells the phone itself. Pinned —
 * no more than WhatsApp's three (`pins`: none changed).
 */
const PAGE_CHAT_OP = async (chatId, op) => {
  const C = window.require('WAWebCollections');
  const chat = C.Chat.get(chatId) ?? (await C.Chat.find(chatId));
  if (!chat) return { ok: false, why: 'chat' };
  const Cmd = window.require('WAWebCmd').Cmd;
  if (op === 'pin' && !chat.pin) {
    if (C.Chat.getModelsArray().filter((x) => x.pin).length >= 3) return { ok: false, why: 'pins' };
    await Cmd.pinChat(chat, true);
  } else if (op === 'unpin' && chat.pin) await Cmd.pinChat(chat, false);
  else if (op === 'archive') await Cmd.archiveChat(chat, true);
  else if (op === 'unarchive') await Cmd.archiveChat(chat, false);
  else if (op === 'mute') await chat.mute.mute({ expiration: -1, sendDevice: true });
  else if (op === 'unmute') await chat.mute.unmute({ sendDevice: true });
  return { ok: true, pinned: !!chat.pin, archived: !!chat.archive, muted: chat.mute.expiration !== 0 };
};
const CHAT_OPS = new Set(['pin', 'unpin', 'archive', 'unarchive', 'mute', 'unmute']);

/**
 * The words of the messages, searched as WhatsApp Web's own search does (v1.57.1, the WhatsApp audit С4): its own index of
 * what it keeps on this computer — nothing is asked of the phone. The newest first, `limit` at most.
 */
const PAGE_SEARCH = async (q, limit, chatId) => {
  // One chat's (v1.58.1, the WhatsApp audit П1 — «лупа в шапке чата»): WhatsApp's own search, its `jid` argument.
  const got = await window.require('WAWebCollections').Msg.search(q, 1, limit, chatId || undefined);
  return (got?.messages ?? []).map((m) => window.WWebJS.getMessageModel(m));
};

/**
 * A chat's photos, videos, documents and links (v1.58.1, the WhatsApp audit М3 — «Медиа, ссылки и документы»): what WhatsApp
 * Web keeps of the chat on this computer, `depth` messages back at most (loaded as the chat's own scrolling loads them — the
 * phone is not asked); the newest first. Read when the panel asks, kept nowhere.
 */
const PAGE_CHAT_MEDIA = async (chatId, depth) => {
  const chat = await window.WWebJS.getChat(chatId, { getAsModel: false });
  if (!chat) return null;
  const ok = (m) => !m.isNotification;
  let msgs = chat.msgs.getModelsArray().filter(ok);
  let rounds = 0;
  while (msgs.length < depth && rounds++ < 40) {
    const loaded = await window.require('WAWebChatLoadMessages').loadEarlierMsgs({ chat });
    if (!loaded || !loaded.length) break;
    msgs = [...loaded.filter(ok), ...msgs];
  }
  const link = /https?:\/\/\S+/i;
  const wanted = (m) => m.type === 'image' || m.type === 'video' || m.type === 'ptv' || m.type === 'document' || (m.type === 'chat' && link.test(String(m.body || '')));
  return msgs
    .filter(wanted)
    .sort((a, b) => b.t - a.t)
    .slice(0, 240)
    .map((m) => window.WWebJS.getMessageModel(m));
};

/**
 * Whether the other side is typing or online (v1.58.1, the WhatsApp audit П7 — «печатает…» под именем): WhatsApp Web's own
 * presence of the chat open in the app, subscribed as WhatsApp Web subscribes when a chat is opened. Nothing is sent to anyone.
 */
const PAGE_PRESENCE = async (chatId) => {
  const C = window.require('WAWebCollections');
  const p = C.Presence.get(chatId) ?? (await C.Presence.find(chatId));
  if (!p) return null;
  try {
    if (!p.isSubscribed) await p.subscribe();
  } catch {
    // said as it is
  }
  const group = chatId.endsWith('@g.us');
  const states = group ? (p.chatstates?.getModelsArray?.() ?? []) : [p.chatstate];
  const types = states.map((x) => String(x?.type || ''));
  const typing = types.some((x) => /record/.test(x)) ? 'recording' : types.includes('typing') ? 'typing' : null;
  return { online: !group && !!p.isOnline, typing };
};

const quoteOpt = (v) => (v && MESSAGE_ID.test(String(v)) ? { quotedMessageId: String(v) } : {});

/** The app's key of a send (v0.84): the same key again — the same message (once.mjs). */
const once = createOnce();

const mentionsOf = (list) => (Array.isArray(list) ? list.map(String).filter((x) => /^\d{5,20}@(c\.us|lid)$/.test(x)).slice(0, 50) : []);

/** Sent by the server itself (v1.120): the library marks a chat read with every send — the manager has not read it, it stays unread. */
const unseenOpt = (on) => (on ? { sendSeen: false } : {});
const sendText = (body) => once(body?.key, () => sendTextNow(body), { again: body?.again === true });
async function sendTextNow(body) {
  const c = need();
  const chat = chatParam(body.chat);
  const text = String(body.text ?? '');
  if (!text.trim()) throw httpError(400, 'nothing to send');
  if (text.length > 20_000) throw httpError(413, 'too long');
  allow();
  // v1.58.2: «@» in a group — the people named, as WhatsApp marks them.
  const mentions = mentionsOf(body.mentions);
  const m = await within(c.sendMessage(chat, text, { ...quoteOpt(body.quote), ...(mentions.length ? { mentions } : {}), ...unseenOpt(body.unseen) }), 60_000, 'send');
  await knowFolk(c, [m?._data]);
  const row = rowOf(m?._data);
  if (!row) throw httpError(502, 'not sent');
  return { ok: true, msg: row };
}

/**
 * A message of ours taken back for everyone (v0.83, the owner: «добавить возможность удалять у всех сообщения»): WhatsApp's
 * own «Удалить у всех» — only our own, only while WhatsApp still allows it. The library would quietly delete it «for me»
 * (on every device of the account) once that time is over: asked first, and said no to instead.
 */
async function deleteMessage(body) {
  const c = need();
  const id = String(body.id ?? '');
  if (!MESSAGE_ID.test(id)) throw httpError(400, 'bad message');
  const m = await within(c.getMessageById(id), 20_000, 'message');
  if (!m) throw httpError(404, 'no message');
  if (!m.fromMe) throw httpError(403, 'not ours');
  // v0.91.7 (the owner: «удалить у всех по факту не удаляет»): WhatsApp Web 2.3000.105… has no Store.MsgActionChecks — the
  // check said «cannot check» and nothing was ever deleted. Its own module now (the library's way), the old one if there.
  const can = await within(
    c.pupPage.evaluate(async (mid) => {
      const req = (n) => {
        try {
          return window.require(n);
        } catch {
          return null;
        }
      };
      const coll = req('WAWebCollections')?.Msg ?? window.Store?.Msg;
      const msg = coll?.get?.(mid) ?? (await coll?.getMessagesById?.([mid]))?.messages?.[0];
      const checks = req('WAWebMsgActionCapability') ?? window.Store?.MsgActionChecks;
      if (!msg || typeof checks?.canSenderRevokeMsg !== 'function') return null;
      return !!(checks.canSenderRevokeMsg(msg) || checks.canAdminRevokeMsg?.(msg));
    }, id),
    15_000,
    'check',
  );
  if (can === null) throw httpError(502, 'cannot check');
  if (!can) throw httpError(409, 'too late');
  allow();
  await within(m.delete(true), 30_000, 'delete');
  // Deleted for everyone only when WhatsApp says so — the message became «revoked»; else said, not pretended.
  let after = null;
  for (let k = 0; k < 10; k++) {
    after = await within(c.getMessageById(id), 20_000, 'message').catch(() => null);
    if (after?._data?.type === 'revoked' || !after) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  if (after && after._data?.type !== 'revoked') throw httpError(502, 'not deleted');
  return { ok: true, msg: rowOf((after ?? m)?._data) };
}

/**
 * One message acted on by a person's click (v1.58.2, the WhatsApp audit П3, П4, В3): a reaction (`emoji` '' — taken
 * back), an edit of our own text (WhatsApp allows 15 minutes — said no to after), «удалить у себя». One at a time.
 */
async function oneMessage(what, body) {
  const c = need();
  const id = String(body.id ?? '');
  if (!MESSAGE_ID.test(id)) throw httpError(400, 'bad message');
  const m = await within(c.getMessageById(id), 20_000, 'message');
  if (!m) throw httpError(404, 'no message');
  allow();
  if (what === 'react') {
    const emoji = String(body.emoji ?? '').slice(0, 16);
    if (/[<>\w]/.test(emoji)) throw httpError(400, 'bad emoji');
    await within(m.react(emoji), 20_000, 'react');
    log(`react: ${emoji ? 'set' : 'taken back'}`);
    return { ok: true };
  }
  if (what === 'edit') {
    if (!m.fromMe) throw httpError(403, 'not ours');
    const text = String(body.text ?? '');
    if (!text.trim() || text.length > 20_000) throw httpError(400, 'bad text');
    if (Date.now() - (Number(m.timestamp) || 0) * 1000 > 15 * 60_000) throw httpError(409, 'too late');
    // v1.107: the people named stay named.
    const mentions = mentionsOf(body.mentions);
    const after = await within(m.edit(text, mentions.length ? { mentions } : {}), 30_000, 'edit');
    if (!after) throw httpError(409, 'too late');
    await knowFolk(c, [after._data ?? after]);
    return { ok: true, msg: rowOf(after._data ?? after) };
  }
  // «Удалить у себя»: this account's devices no longer show it — the other side keeps it.
  await within(m.delete(false), 30_000, 'delete');
  return { ok: true };
}

/**
 * A message of a chat forwarded to another (v0.80.3): WhatsApp's own forwarding — its file goes with it, marked «Пересланное»
 * (№140: the library asks for a module WhatsApp Web has not fetched — forward.mjs fetches it). Not to be had, or refused — the same
 * content anew, with the same mark. Not known what became of it — an error: never a second copy of what may have gone. Still on its way
 * (`late`) — said so: the chat's own ticks show the rest.
 */
async function forwardMessage(body) {
  const c = need();
  const id = String(body.id ?? '');
  if (!MESSAGE_ID.test(id)) throw httpError(400, 'bad message');
  const to = chatParam(body.to);
  allow();
  const m = await within(c.getMessageById(id), 20_000, 'message');
  if (!m) throw httpError(404, 'no message');
  if (NOT_FORWARDED.has(m.type)) throw httpError(422, 'nothing to forward');
  // (a file WhatsApp has no more may be asked of the phone: no more often than the guard lets it)
  await within(c.pupPage.evaluate(PAGE_PHONE_GUARD, PHONE_LIMITS, PHONE_WINDOW_MS), 10_000, 'phone guard');
  // (the page's own errors come as its answer: one that throws here — the page is gone, and what became of the message is not known)
  const r = await within(c.pupPage.evaluate(PAGE_FORWARD, to, id, FORWARD_PARTS, 8_000, 30_000), 60_000, 'forward').catch((e) => ({ how: 'unsure', why: String(e?.message ?? e).slice(0, 120) }));
  if (r?.how === 'gone') return { ok: true, how: 'forward' };
  if (r?.how === 'late') {
    log('forward: still on its way');
    return { ok: true, how: 'forward', late: true };
  }
  if (r?.how === 'unsure') {
    // (its own status: the app says «посмотрите в чате», not «Не отправлено» — sent again, it might be there twice)
    log(`forward: not known (${r.why ?? 'no word'})`);
    throw httpError(504, 'not known');
  }
  log(`forward: ${r?.how ?? '?'}${r?.why ? ` (${r.why})` : ''} — sent anew`);
  if (r?.how === 'refused' && r.id) {
    // (the copy WhatsApp did not take: only on this computer)
    await within(c.getMessageById(r.id).then((x) => x?.delete(false)), 30_000, 'delete').catch(() => {});
  }
  const extra = forwardMark(m);
  const mark = extra.isForwarded ? { extra } : {};
  // (WhatsApp has just refused it: the same chat may refuse the copy too — waited for, and what did not go is an error, not «Переслано»)
  let late = {};
  // (no answer in time: it may stand in that chat and go yet — as above, not «not sent»)
  const noAnswer = (e) => {
    throw /no answer in/.test(String(e?.message)) ? httpError(504, 'not known') : e;
  };
  const anew = async (content, opts, ms) => {
    const x = await within(c.sendMessage(to, content, { ...opts, ...mark, ...(r?.how === 'refused' ? { waitUntilMsgSent: true } : {}) }), ms, 'send').catch(noAnswer);
    if (x?._data && !(Number(x._data.ack) < 0) && !x._data.isSendFailure) {
      if (!(Number(x._data.ack) >= 1)) late = { late: true };
      return;
    }
    await within(Promise.resolve(x?.delete(false)), 30_000, 'delete').catch(() => {});
    throw httpError(502, 'not sent');
  };
  // v1.93 («ошибки отправки и пересылки геолокации»): a place is no file and its body is its picture — it went as letters of that
  // picture, or not at all. Sent anew as a place; a contact — as a contact (its vCard).
  const place = placeOf(m);
  if (place) {
    await anew(pin(place), {}, 60_000);
    return { ok: true, how: 'anew', ...late };
  }
  if (m.type === 'vcard' || m.type === 'multi_vcard') {
    const cards = m.type === 'vcard' ? [String(m.body || '')] : (m.vCards ?? []).map(String);
    const real = cards.filter((x) => /BEGIN:VCARD/i.test(x));
    if (!real.length) throw httpError(422, 'nothing to forward');
    for (const card of real) await anew(card, {}, 60_000);
    return { ok: true, how: 'anew', ...late };
  }
  if (m.hasMedia) {
    const media = await within(m.downloadMedia(), 120_000, 'media');
    if (!media) throw httpError(410, 'the file is no longer on WhatsApp');
    const caption = String(m.body || '').slice(0, 4000);
    // A circle forwarded anew — a circle again (20/12, #83): WhatsApp's round video; refused — an ordinary video.
    const round = m.type === 'ptv' && /^video\/mp4/.test(String(media.mimetype)) ? await sendRound(c, to, media, null, extra).catch(noAnswer) : null;
    if (round && !(Number(round._data.ack) >= 1)) late = { late: true };
    if (!round) {
      if (m.type === 'ptv') allow();
      await anew(media, { ...(caption ? { caption } : {}), ...(m.type === 'document' ? { sendMediaAsDocument: true } : {}) }, 300_000);
    }
  } else {
    const text = String(m.body || '').trim();
    if (!text) throw httpError(422, 'nothing to forward');
    await anew(text, {}, 60_000);
  }
  return { ok: true, how: 'anew', ...late };
}

/** A message's place (a location — WhatsApp's own or live), or none. */
function placeOf(m) {
  if (m?.type !== 'location' && !m?.location) return null;
  const d = m._data ?? {};
  const lat = Number(m.location?.latitude ?? d.lat);
  const lng = Number(m.location?.longitude ?? d.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const words = String(m.location?.description ?? d.loc ?? '').split('\n');
  return { lat, lng, name: words[0]?.trim() || undefined, address: words.slice(1).join(', ').trim() || undefined, url: m.location?.url || d.clientUrl || undefined };
}
/**
 * A place as WhatsApp's location message. Always with a link (the library reads it with WhatsApp Web's link finder, and no link
 * at all is what that finder does not take): the place's own, else its Google Maps one.
 */
function pin({ lat, lng, name, address, url }) {
  const link = /^https?:\/\//.test(String(url || '')) ? String(url) : `https://maps.google.com/?q=${lat},${lng}`;
  return new Location(lat, lng, { ...(name ? { name: String(name).slice(0, 200) } : {}), ...(address ? { address: String(address).slice(0, 400) } : {}), url: link });
}

/** A place sent (v1.93: the garage's place from «/» in a chat): WhatsApp's location message, once per key. */
const sendPlace = (body) => once(String(body.key || '') || null, () => sendPlaceNow(body));
async function sendPlaceNow(body) {
  const c = need();
  const chat = chatParam(body.chat);
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw httpError(400, 'bad place');
  allow();
  const m = await within(c.sendMessage(chat, pin({ lat, lng, name: body.name, address: body.address, url: body.url }), unseenOpt(body.unseen)), 60_000, 'send');
  const row = messageRow(m?._data, { me: meId });
  if (!row) throw httpError(502, 'not sent');
  return { ok: true, msg: row };
}

/** A recording as WhatsApp's voice message: Opus packets from this Chrome (WebCodecs), put in Ogg here. */
async function toVoice(c, bytes) {
  const r = await within(c.pupPage.evaluate(pageOpusCall(bytes.toString('base64'))), 60_000, 'voice');
  return oggOpus(r.packets.map((p) => Buffer.from(p, 'base64')), { samples: r.samples });
}

/** How long WhatsApp may take a file (v1.141.1): 50 MB up a narrow line is more than five minutes — given up on, it was sent a second time. */
const sendLimit = (size) => Math.max(300_000, size / 40);

const sendFile = (url, bytes, type) => once(url.searchParams.get('key'), () => sendFileNow(url, bytes, type));
async function sendFileNow(url, bytes, type) {
  const c = need();
  const chat = chatParam(url.searchParams.get('chat'));
  if (!bytes.length) throw httpError(400, 'empty file');
  let mime = String(type || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  const caption = String(url.searchParams.get('caption') || '').slice(0, 4000);
  // #83 (the owner: «при пересылке кружка на ватсап чат… также как кружки отправлялись»): a circle — WhatsApp's own round video
  // message. Such a message has no caption: asked with one — an ordinary video with it.
  const round = url.searchParams.get('round') === '1' && url.searchParams.get('doc') !== '1' && !caption;
  // A video recorded on an iPhone is a fragmented MP4 — WhatsApp's players on the phones freeze on it (v1.93): sent as a plain one, the
  // same frames and sound (mp4.mjs). A QuickTime one made so is an mp4 too. A circle — its frames on a steady beat as well (#83).
  if (mime === 'video/mp4' || mime === 'video/quicktime') {
    const flat = flatVideo(bytes, { steady: round });
    if (flat !== bytes) {
      bytes = flat;
      mime = 'video/mp4';
    }
  }
  const name = String(url.searchParams.get('name') || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180) || 'file';
  // A picture or an mp4 goes as WhatsApp shows them; anything else — and what is asked so — as a document.
  const shown = /^image\/(jpeg|png|webp)$/.test(mime) || mime === 'video/mp4' || /^audio\//.test(mime);
  const doc = url.searchParams.get('doc') === '1' || !shown;
  allow();
  let media = new MessageMedia(mime, bytes.toString('base64'), name, bytes.length);
  // A voice message (v0.81): Opus in Ogg, as WhatsApp records them (voice.mjs) — not made so, it goes as a sound file.
  const voice = url.searchParams.get('voice') === '1' && /^audio\//.test(mime);
  let asVoice = false;
  if (voice) {
    try {
      // Always through the page (v1.19): an Ogg recording is made loud too; the page failing — an Ogg goes as it is.
      const ogg = await toVoice(c, bytes).catch((e) => (/ogg/.test(mime) ? bytes : Promise.reject(e)));
      media = new MessageMedia('audio/ogg; codecs=opus', ogg.toString('base64'), 'voice.ogg', ogg.length);
      asVoice = true;
    } catch (e) {
      log('voice: sent as a sound file —', e?.message ?? e);
    }
  }
  // A circle (an mp4): WhatsApp's round video message first; refused — an ordinary video, a send of its own (`allow`).
  const tried = round && mime === 'video/mp4';
  let m = tried ? await sendRound(c, chat, media, url.searchParams.get('quote')) : null;
  if (!m) {
    if (tried) allow();
    m = await within(c.sendMessage(chat, media, { ...(caption ? { caption } : {}), sendMediaAsDocument: doc && !asVoice, ...(asVoice ? { sendAudioAsVoice: true } : {}), ...quoteOpt(url.searchParams.get('quote')), ...unseenOpt(url.searchParams.get('unseen') === '1') }), sendLimit(bytes.length), 'send');
  }
  const row = messageRow(m?._data, { me: meId });
  if (!row) throw httpError(502, 'not sent');
  // What was just sent is its own file here: the app shows it without asking WhatsApp for it back.
  try {
    const abs = path.join(MEDIA, keyOf(row.id));
    fs.writeFileSync(abs, bytes);
    fs.writeFileSync(`${abs}.json`, JSON.stringify({ mime, name, size: bytes.length }));
  } catch {
    // asked from WhatsApp then
  }
  return { ok: true, msg: row };
}

/**
 * A circle as WhatsApp's own round video message (#83): «ptv», as WhatsApp's own circle is — its file prepared as one (round.mjs:
 * the library's preparing, wrapped for this file's name; v1.97 told only the message «ptv», and it went a plain video). Waited
 * until WhatsApp answered: the page has no way to it, refused it (it threw) or WhatsApp did not take it (ack −1, the failed one
 * taken back from this computer) — `null`, it goes as an ordinary video. No answer in time, no message back — as any file (an
 * error): never a second copy of what may have gone. Gone, but not as a circle — said in the log (not sent again).
 */
async function sendRound(c, chat, media, quote, extra = {}) {
  const name = roundName(crypto.randomBytes(8).toString('hex'));
  const marked = await within(c.pupPage.evaluate(PAGE_ROUND, name), 10_000, 'round').catch(() => false);
  if (!marked) {
    log('round: the page has no way to it — sent as a video');
    return null;
  }
  const circle = new MessageMedia('video/mp4', media.data, name, media.filesize);
  let m;
  try {
    m = await within(c.sendMessage(chat, circle, { waitUntilMsgSent: true, extra: { ...extra, type: 'ptv' }, ...quoteOpt(quote) }), 300_000, 'send');
  } catch (e) {
    if (/no answer in/.test(String(e?.message))) throw e;
    log('round: sent as a video —', e?.message ?? e);
    return null;
  } finally {
    const said = await within(c.pupPage.evaluate(PAGE_ROUND_DONE, name), 10_000, 'round').catch(() => '?');
    if (said !== 'made') log(`round: the file was not made a circle (${said})`);
  }
  if (!m?._data) throw httpError(502, 'not sent');
  if (Number(m._data.ack) < 0 || m._data.isSendFailure) {
    log('round: not taken by WhatsApp — sent as a video');
    try {
      await within(m.delete(false), 30_000, 'delete');
    } catch {
      // only on this computer anyway
    }
    return null;
  }
  if (m._data.type !== 'ptv') log(`round: gone as «${m._data.type}», not a circle`);
  return m;
}

/* ---------- The door ---------- */

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function readBody(req, max) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw httpError(413, 'too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function readJson(req) {
  try {
    return JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}');
  } catch (e) {
    if (e.status) throw e;
    throw httpError(400, 'bad json');
  }
}
/** A file whole, or the part asked for (`Range`): a video starts as its first part is in. */
function sendBytes(req, res, f) {
  const size = fs.statSync(f.abs).size;
  const head = { 'Content-Type': f.mime || 'application/octet-stream', 'Cache-Control': 'private, max-age=2592000, immutable', 'Accept-Ranges': 'bytes' };
  if (f.name) head['X-File-Name'] = encodeURIComponent(f.name);
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  const pour = (rs) => pipeline(rs, res).catch(() => undefined);
  if (m && (m[1] !== '' || m[2] !== '')) {
    const start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
    const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (!(start <= end) || start >= size) {
      res.writeHead(416, { ...head, 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, { ...head, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
    return pour(fs.createReadStream(f.abs, { start, end }));
  }
  res.writeHead(200, { ...head, 'Content-Length': size });
  return pour(fs.createReadStream(f.abs));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  try {
    // Only the garage's server has the secret (given to this process when it was started).
    const given = Buffer.from(String(req.headers['x-bridge'] || ''));
    const want = Buffer.from(SECRET);
    if (!SECRET || given.length !== want.length || !crypto.timingSafeEqual(given, want)) throw httpError(403, 'forbidden');
    const p = url.pathname;
    if (req.method === 'GET') {
      if (p === '/status') return sendJson(res, 200, publicState());
      if (p === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write(`data: ${JSON.stringify({ t: 'state', state: publicState() })}\n\n`);
        streams.add(res);
        const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
        req.on('close', () => {
          clearInterval(ping);
          streams.delete(res);
        });
        return undefined;
      }
      if (p === '/chats') {
        need();
        if (!index.size) await loadIndex();
        const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get('limit')) || 400));
        const rows = sortChats([...index.values()]);
        return sendJson(res, 200, { chats: rows.slice(0, limit), total: rows.length, unread: state.unread });
      }
      if (p === '/messages') {
        const c = need();
        const chat = chatParam(url.searchParams.get('chat'));
        const limit = Math.min(400, Math.max(1, Number(url.searchParams.get('limit')) || 40));
        const got = await within(c.pupPage.evaluate(PAGE_MESSAGES, chat, limit), 90_000, 'messages');
        if (!got) return sendJson(res, 200, { messages: [], more: false });
        await knowFolk(c, got.rows);
        const messages = got.rows.map(rowOf).filter(Boolean);
        return sendJson(res, 200, { messages, more: got.more });
      }
      if (p === '/search') {
        const c = need();
        const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);
        if (q.length < 2) return sendJson(res, 200, { messages: [] });
        const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit')) || 30));
        const inChat = url.searchParams.get('chat') ? chatParam(url.searchParams.get('chat')) : '';
        const got = await within(c.pupPage.evaluate(PAGE_SEARCH, q, limit, inChat), 20_000, 'search');
        await knowFolk(c, got);
        const messages = (got ?? []).map(rowOf).filter(Boolean);
        return sendJson(res, 200, { messages: messages.map(({ file, ...m }) => (file ? { ...m, file: { mime: file.mime, name: file.name } } : m)) });
      }
      if (p === '/chat-media') {
        const c = need();
        const chat = chatParam(url.searchParams.get('chat'));
        const got = await within(c.pupPage.evaluate(PAGE_CHAT_MEDIA, chat, 800), 90_000, 'chat media');
        // The rows as the chat has them, without a file's preview of a document (only a photo's and a video's are drawn).
        await knowFolk(c, got);
        const messages = (got ?? []).map(rowOf).filter(Boolean);
        return sendJson(res, 200, { messages });
      }
      if (p === '/presence') {
        const c = need();
        const chat = chatParam(url.searchParams.get('chat'));
        const got = await within(c.pupPage.evaluate(PAGE_PRESENCE, chat), 10_000, 'presence');
        return sendJson(res, 200, got ?? { online: false, typing: null });
      }
      if (p === '/history-state') {
        const c = need();
        const chats = await within(c.pupPage.evaluate(PAGE_HISTORY_STATE), 30_000, 'history state');
        return sendJson(res, 200, { chats: (chats ?? []).filter((x) => CHAT_ID.test(x.id)) });
      }
      if (p === '/history') {
        const c = need();
        const chat = chatParam(url.searchParams.get('chat'));
        const limit = Math.min(3000, Math.max(1, Number(url.searchParams.get('limit')) || 500));
        const before = Math.max(0, Number(url.searchParams.get('before')) || 0);
        const got = await within(c.pupPage.evaluate(PAGE_HISTORY, chat, limit, before), 150_000, 'history');
        if (!got) return sendJson(res, 200, { messages: [], more: false, end: null });
        return sendJson(res, 200, { messages: got.rows, more: got.more, end: got.end });
      }
      if (p === '/media') {
        const id = String(url.searchParams.get('id') || '');
        if (!MESSAGE_ID.test(id)) throw httpError(400, 'bad message');
        const f = await mediaOf(id);
        if (!f) throw httpError(404, 'the file is no longer on WhatsApp');
        return sendBytes(req, res, f);
      }
      if (p === '/avatar') {
        const abs = await avatarOf(chatParam(url.searchParams.get('id')));
        if (!abs) throw httpError(404, 'no picture');
        return sendBytes(req, res, { abs, mime: 'image/jpeg' });
      }
      if (p === '/shot') {
        const c = need();
        const chat = chatParam(url.searchParams.get('chat'));
        const id = String(url.searchParams.get('id') || '');
        if (id && !MESSAGE_ID.test(id)) throw httpError(400, 'bad message');
        const by = Math.max(-60_000, Math.min(60_000, Math.round(Number(url.searchParams.get('by')) || 0)));
        const r = await shooter.take(c.pupPage, { chat, id, by });
        return sendJson(res, 200, { ok: true, mime: 'image/jpeg', data: r.bytes.toString('base64'), w: SHOT.w * SHOT.scale, h: SHOT.h * SHOT.scale, by: r.by, up: r.up, down: r.down });
      }
      if (p === '/number') {
        const c = need();
        const digits = String(url.searchParams.get('phone') || '').replace(/\D/g, '');
        if (digits.length < 7 || digits.length > 15) throw httpError(400, 'bad number');
        const id = await within(c.getNumberId(digits), 30_000, 'number');
        // The chat already in the list (WhatsApp keeps a person's chat under an id that hides the number): that one.
        const known = [...index.values()].find((r) => !r.group && r.phone === digits);
        return sendJson(res, 200, { ok: !!id || !!known, chat: known?.id || id?._serialized || '' });
      }
    }
    if (req.method === 'POST') {
      if (p === '/start') {
        if (!browser) throw httpError(409, 'no browser');
        void start();
        return sendJson(res, 200, publicState());
      }
      if (p === '/restart') {
        const c = client;
        if (c) await drop(c);
        tries = 0;
        void start();
        return sendJson(res, 200, publicState());
      }
      if (p === '/logout') {
        const c = client;
        clearTimeout(retry);
        if (c) {
          client = null;
          index.clear();
          try {
            // Said to WhatsApp: the phone's «Связанные устройства» no longer lists this computer.
            if (state.phase === 'ready') await within(c.logout(), 30_000, 'logout');
            else await within(c.destroy(), 15_000, 'close');
          } catch (e) {
            log(`logout: ${e?.message || e}`);
            try {
              await within(c.destroy(), 15_000, 'close');
            } catch {
              // ended at the next start
            }
          }
        }
        unmark();
        await endStrays();
        // The session's folder goes with the link (the library removes it at a logout; here — whatever is left).
        fs.rmSync(SESSION, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
        count();
        set('off', { qr: '', code: '', error: '', chats: 0, unread: 0 });
        return sendJson(res, 200, publicState());
      }
      if (p === '/code') {
        const body = await readJson(req);
        const c = client;
        if (!c || state.phase !== 'qr') throw httpError(409, 'not waiting to be linked');
        const digits = String(body.phone || '').replace(/\D/g, '');
        if (digits.length < 8 || digits.length > 15) throw httpError(400, 'bad number');
        const code = await within(c.requestPairingCode(digits, true), 60_000, 'code');
        state.code = String(code || '');
        emit({ t: 'state', state: publicState() });
        return sendJson(res, 200, publicState());
      }
      if (p === '/history-sync') return sendJson(res, 200, await askHistory(need(), chatParam((await readJson(req)).chat)));
      if (p === '/send') return sendJson(res, 200, await sendText(await readJson(req)));
      if (p === '/forward') return sendJson(res, 200, await forwardMessage(await readJson(req)));
      if (p === '/place') return sendJson(res, 200, await sendPlace(await readJson(req)));
      if (p === '/delete') return sendJson(res, 200, await deleteMessage(await readJson(req)));
      if (p === '/react' || p === '/edit' || p === '/delete-me') return sendJson(res, 200, await oneMessage(p.slice(1), await readJson(req)));
      if (p === '/reactors') {
        const c = need();
        const id = String(url.searchParams.get('id') || '');
        if (!MESSAGE_ID.test(id)) throw httpError(400, 'bad message');
        const got = await within(c.pupPage.evaluate(PAGE_REACTORS, id), 15_000, 'reactors');
        // timestamps: WhatsApp's in ms (a reaction's own) — told in ms
        return sendJson(res, 200, { people: (got ?? []).slice(0, 500).map((x) => ({ ...x, t: x.t > 1e12 ? x.t : x.t * 1000 })) });
      }
      if (p === '/participants') {
        const c = need();
        const chat = chatParam(url.searchParams.get('chat'));
        if (!chat.endsWith('@g.us')) return sendJson(res, 200, { people: [] });
        const got = await within(c.pupPage.evaluate(PAGE_PARTICIPANTS, chat), 15_000, 'participants');
        return sendJson(res, 200, { people: (got ?? []).filter((x) => x.id && !x.me).slice(0, 1100) });
      }
      if (p === '/file') return sendJson(res, 200, await sendFile(url, await readBody(req, MAX_FILE), req.headers['content-type']));
      if (p === '/chat-op') {
        const c = need();
        const body = await readJson(req);
        const chat = chatParam(body.chat);
        const op = String(body.op || '');
        if (!CHAT_OPS.has(op)) throw httpError(400, 'bad op');
        const got = await within(c.pupPage.evaluate(PAGE_CHAT_OP, chat, op), 20_000, 'chat op');
        const row = index.get(chat);
        if (got?.ok && row) {
          row.pinned = got.pinned;
          row.archived = got.archived;
          row.muted = got.muted;
          emit({ t: 'chat', chat: row, unread: state.unread });
        }
        log(`chat op: ${op} ${got?.ok ? 'ok' : got?.why || 'failed'}`);
        return sendJson(res, 200, got ?? { ok: false });
      }
      if (p === '/seen') {
        const c = need();
        const chat = chatParam((await readJson(req)).chat);
        await within(c.sendSeen(chat), 30_000, 'seen');
        const row = index.get(chat);
        if (row && row.unread) {
          row.unread = 0;
          delete row.at;
          count();
          emit({ t: 'chat', chat: row, unread: state.unread });
        }
        return sendJson(res, 200, { ok: true, unread: state.unread });
      }
    }
    throw httpError(404, 'not found');
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) log(`error ${req.method} ${url.pathname}: ${e?.message || e}`);
    if (!res.headersSent) sendJson(res, status, { ok: false, error: String(e?.message || e).slice(0, 300) });
    else res.destroy();
    return undefined;
  }
});
server.requestTimeout = 0;
server.keepAliveTimeout = 65_000;
server.listen(PORT, '127.0.0.1', () => {
  log(`bridge on 127.0.0.1:${PORT}, browser ${state.browser || 'none'}, ${state.linked ? 'linked' : 'not linked'}`);
  // Linked before: back by itself. Not linked: it waits to be asked (a QR nobody looks at is not made).
  if (state.linked) void start();
});

/* ---------- The end ---------- */

let ending = false;
async function stop(why) {
  if (ending) return;
  ending = true;
  log(`stopping (${why}): the link stays`);
  clearTimeout(retry);
  server.close();
  for (const res of streams) res.end();
  const c = client;
  client = null;
  if (c) {
    try {
      await within(c.destroy(), 10_000, 'close');
    } catch {
      // v1.30.1: not closed in time — ended (it stayed on 01/12 and took the session's folder from the next bridge)
      endBrowser(c);
    }
  }
  process.exit(0);
}
process.on('SIGINT', () => void stop('asked'));
process.on('SIGTERM', () => void stop('asked'));
// Started by the server: gone with it (a server ended by force says nothing — its end of the pipe closes).
if (process.env.WA_PARENT === '1') {
  process.stdin.on('end', () => void stop('the server is gone'));
  process.stdin.on('close', () => void stop('the server is gone'));
  process.stdin.resume();
}
process.on('unhandledRejection', (e) => log(`unhandled: ${e?.message || e}`));
process.on('uncaughtException', (e) => {
  log(`stopped by an error: ${e?.stack || e}`);
  process.exit(1);
});
