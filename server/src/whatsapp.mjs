import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../whatsapp/browser.mjs';
import { SEND_KEY } from '../whatsapp/once.mjs';
import { liteRow, slimRow } from '../whatsapp/rows.mjs';
import { fileHead } from './fileType.mjs';
import { DIRS, httpError } from './store.mjs';
import { createHistoryLoader } from './waHistory.mjs';
import { createMyPhrases } from './myPhrases.mjs';
import { JUST_MS, createPlaceAsk } from './placeAsk.mjs';
import { createOutbox } from './waOutbox.mjs';
import { createUploads, sizeOf } from './uploads.mjs';

/*
 * The garage's WhatsApp for the app (v0.78): this server starts the bridge (server/whatsapp/bridge.mjs — WhatsApp Web
 * as a linked device, a process of its own with its own dependencies; this server has none) and stands between it and
 * the app. The app's calls come here with the device's key, as every call does; the bridge listens on 127.0.0.1 only
 * and answers only to the secret made here at each start.
 *
 *   GET  /api/wa/status                         — where it stands (and the QR while waiting to be linked)
 *   POST /api/wa/link · /logout · /restart      — link this computer, unlink it, start WhatsApp Web again
 *   POST /api/wa/code {phone}                   — link by a code typed on the phone
 *   GET  /api/wa/chats · /messages?chat= · /number?phone=
 *   GET  /api/wa/history?chat=&limit=&before= — a chat's history, light, as deep as WhatsApp Web has it (v0.91.1)
 *   POST /api/wa/history-sync {chat}         — ask the phone for a chat's older messages (v0.91.1)
 *   GET  /api/wa/search?q=[&chat=] — the messages' words, as WhatsApp Web searches them (v1.57.1; one chat's — v1.58.1)
 *   GET  /api/wa/presence?chat= — the other side typing or online (v1.58.1)
 *   GET  /api/wa/chat-media?chat= — a chat's photos, videos, documents and links (v1.58.1)
 *   POST /api/wa/chat-op {chat, op} — pin · unpin · mute · unmute · archive · unarchive, by a person's click (v1.57.1)
 *   POST /api/wa/react {id, emoji} · /edit {id, text} · /delete-me {id} — one message, by a person's click (v1.58.2)
 *   GET  /api/wa/participants?chat= — a group's people for «@» (v1.58.2)
 *   GET  /api/wa/reactors?id= — who reacted to a message, and with what (v1.93)
 *   POST /api/wa/phrases {folders, fresh} — the manager's frequent phrases by the app's four folders of chats (v1.93, myPhrases.mjs)
 *   POST /api/wa/place {chat, lat, lng, name, address, url, key} — a place as WhatsApp's location message (v1.93)
 *   GET  /api/wa/history-state · POST /api/wa/history-run — this server fetching the older messages by itself (v0.91.3,
 *        waHistory.mjs): where it stands; a pass now
 *   POST /api/wa/send {chat, text, quote} · /seen {chat} · /forward {id, to} (v0.80.3) · /delete {id} (v0.83: ours, for
 *        everyone — while WhatsApp allows it)
 *   POST /api/wa/file?chat=&name=&caption=      — a file (the body is its bytes)
 *   POST /api/wa/part?key=&at=&total=           — a part of a bigger one (v1.141.1); then /file?…&key=&total=&mime= with no body
 *        `key` on a send or a file (v0.84) — the app's own: the same key again is the same message, never a second one
 *   GET  /api/wa/shot?chat=&id=&by=             — a screenshot of a chat, WhatsApp Web's own, a phone's size (v1.131); kept nowhere
 *   GET  /api/wa/media?id= · /avatar?id=        — a message's file, a chat's picture: by the device's key, or by
 *                                                 `?d=<device>&k=<media key>` (a picture element sends no key)
 *
 * What WhatsApp says (a message, its ticks, the state) goes to every device on its open stream (events.mjs `tell`).
 * Not installed (no `npm install` in server/whatsapp), no browser, Docker — said as a state, nothing is started.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
// v1.19.3: 64 MB (a note's video forwarded) — WhatsApp Web takes a file whole through its page
const MAX_FILE = 64 * 1024 * 1024;

export function createWhatsApp({ config, store, log = () => {}, events, ai = null, placeWait, port = Number(process.env.WA_PORT) || 8790, bridge = null, dir = path.join(here, '..', 'whatsapp') }) {
  /** A test's own bridge (already running): nothing is started here. */
  const given = bridge;
  const base = given?.url ?? `http://127.0.0.1:${port}`;
  const secret = given?.secret ?? crypto.randomBytes(24).toString('hex');
  const installed = () => !!given || fs.existsSync(path.join(dir, 'node_modules', 'whatsapp-web.js', 'package.json'));
  const browser = given ? 'test' : findBrowser();
  const available = () => installed() && !!browser;
  const turnedOn = () => store.metaGet('whatsapp') === 'on';

  let child = null;
  let stopping = false;
  let respawn = null;
  let pause = 2000;
  /** What the bridge last said of itself. */
  let last = null;
  let listening = null;

  /* ----- The bridge's process ----- */

  function run() {
    if (given || child || stopping || !available()) return;
    const started = Date.now();
    child = spawn(process.execPath, ['bridge.mjs'], {
      cwd: dir,
      env: { ...process.env, WA_PORT: String(port), WA_SECRET: secret, WA_DATA: path.join(config.dataDir, DIRS.service, 'whatsapp'), WA_PARENT: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const said = (buf) => {
      for (const line of String(buf).split(/\r?\n/)) if (line.trim()) log(`wa: ${line.trim().slice(0, 400)}`);
    };
    child.stdout.on('data', said);
    child.stderr.on('data', said);
    child.stdin.on('error', () => undefined);
    const me = child;
    me.on('exit', (code) => {
      if (child === me) child = null;
      last = null;
      listening?.destroy();
      listening = null;
      if (stopping) return;
      log(`wa: the bridge ended (${code})`);
      tell({ t: 'state', state: status() });
      if (!turnedOn()) return;
      // Ran a while: again at once. Ended right away again and again: less often, up to a minute.
      pause = Date.now() - started > 60_000 ? 2000 : Math.min(60_000, pause * 2);
      respawn = setTimeout(run, pause);
      respawn.unref?.();
    });
    me.on('error', (e) => log(`wa: the bridge did not start: ${e.message}`));
    listen();
  }

  /** The bridge told to go: its end of the pipe closes — it closes the browser and ends; by force if it does not. */
  function end() {
    clearTimeout(respawn);
    const me = child;
    if (!me) return;
    try {
      me.stdin.end();
    } catch {
      // gone already
    }
    const force = setTimeout(() => me.exitCode === null && me.kill(), 12_000);
    force.unref?.();
  }

  /* ----- Asking the bridge ----- */

  /** `unsure` — once asked, it may have been done though no answer came (a forward): said so (504), not «starting», which is asked again. */
  async function call(pathname, { method = 'GET', body, timeout = 100_000, unsure = false } = {}) {
    let res;
    try {
      res = await fetch(base + pathname, {
        method,
        headers: { 'X-Bridge': secret, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeout),
      });
    } catch (e) {
      if (unsure && e?.cause?.code !== 'ECONNREFUSED') throw httpError(504, 'not known');
      // Not up yet (it starts in a second or two), or ended: the app asks again.
      throw httpError(503, 'whatsapp is starting');
    }
    let json = {};
    try {
      json = await res.json();
    } catch {
      json = {};
    }
    if (!res.ok) throw httpError(res.status, json.error || `whatsapp ${res.status}`);
    return json;
  }
  // v1.93: the manager's frequent phrases (myPhrases.mjs) — his chats' light history, read through the bridge, kept in memory only.
  const phrases = createMyPhrases({
    historyOf: async (chat, limit) => {
      const got = await call(`/history?${new URLSearchParams({ chat, limit: String(limit) })}`, { timeout: 60_000 });
      return Array.isArray(got?.messages) ? got.messages : [];
    },
    log,
  });

  /** The bridge is up and answering (it takes a second after it is started). */
  async function up(ms = 15_000) {
    const until = Date.now() + ms;
    for (;;) {
      try {
        return await call('/status', { timeout: 3000 });
      } catch (e) {
        if (Date.now() > until) throw e;
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  /** A file through: the app's request to the bridge, the bridge's answer back (in parts when asked). */
  function pipe(req, res, pathname, { headers = {}, body = false } = {}) {
    return new Promise((resolve) => {
      const out = http.request(
        base + pathname,
        {
          method: req.method,
          headers: {
            'X-Bridge': secret,
            ...(req.headers.range ? { Range: req.headers.range } : {}),
            ...(body && req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}),
            ...(body && req.headers['content-length'] ? { 'Content-Length': req.headers['content-length'] } : {}),
          },
        },
        (got) => {
          const pass = {};
          for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'x-file-name']) if (got.headers[h]) pass[h] = got.headers[h];
          // v1.143.5 (the audit Б-05): a file's type is its sender's word — fileType.mjs says what a browser may show.
          const file = /^\/(media|avatar)\b/.test(pathname) && (got.statusCode === 200 || got.statusCode === 206);
          res.writeHead(got.statusCode || 502, { ...pass, ...(file ? fileHead(pass['content-type']) : {}), ...headers });
          got.pipe(res);
          got.on('end', resolve);
          got.on('error', () => {
            res.destroy();
            resolve();
          });
        },
      );
      out.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
          res.end(JSON.stringify({ ok: false, error: 'whatsapp is starting' }));
        } else res.destroy();
        resolve();
      });
      // The device went away mid-file: the bridge is not kept waiting.
      res.on('close', () => out.destroy());
      if (body) req.pipe(out);
      else out.end();
    });
  }

  /* ----- A file for a chat, in parts (v1.141.1) ----- */

  // The device brings it here first, part by part (a line that breaks costs one part, not the file); then the bridge has it
  // from this disk at once, and the device asks how it went — as often as it likes: one key, one message.
  const takePart = createUploads();
  const tmp = path.join(config.dataDir, DIRS.tmp);
  /** (The key has «:» — no name for a file.) */
  const partOf = (key) => {
    if (!SEND_KEY.test(key || '')) throw httpError(400, 'bad key');
    return path.join(tmp, `wa-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 32)}.upload`);
  };
  /**
   * What became of a file, beside it on the disk: `going` — given to the bridge, `sent` — with WhatsApp's answer. Kept for days: a
   * phone asleep for an hour, or this server started anew, asks again — and hears it, the file is not sent a second time. «going»
   * with nobody sending it — not known whether it went: only a person sends it again (`again` — their own try, a new one each time).
   */
  const markOf = (file) => file.replace(/\.upload$/, '.json');
  const readMark = (file) => {
    try {
      const mark = JSON.parse(fs.readFileSync(markOf(file), 'utf8'));
      return mark?.state ? mark : { state: 'going' };
    } catch (e) {
      // There, and not to be read (the computer went off while it was written): something was sent, or was about to be.
      return e.code === 'ENOENT' ? null : { state: 'going' };
    }
  };
  const writeMark = (file, mark) => {
    fs.writeFileSync(`${markOf(file)}.new`, JSON.stringify(mark));
    fs.renameSync(`${markOf(file)}.new`, markOf(file));
  };
  /** Files nobody came back for in a day; what became of the sent ones — a week. */
  function sweepParts() {
    for (const f of fs.readdirSync(tmp)) {
      const days = /^wa-\w+\.upload$/.test(f) ? 1 : /^wa-\w+\.json(\.new)?$/.test(f) ? 7 : 0;
      if (!days) continue;
      const abs = path.join(tmp, f);
      const st = fs.statSync(abs, { throwIfNoEntry: false });
      if (st && Date.now() - st.mtimeMs > days * 24 * 3600_000) fs.rmSync(abs, { force: true });
    }
  }
  /**
   * The file from this disk to the bridge, its answer back. No time limit of its own: the bridge has one, by the file's size.
   * `unsure` on an error — the bridge had all of it: it may have gone.
   */
  const fromDisk = (file, size, pathname, type) =>
    new Promise((resolve, reject) => {
      let handed = false;
      const rs = fs.createReadStream(file);
      const no = (status, message) => {
        rs.destroy();
        reject(Object.assign(httpError(status, message), { unsure: handed && status >= 500 }));
      };
      const out = http.request(base + pathname, { method: 'POST', headers: { 'X-Bridge': secret, 'Content-Type': type || 'application/octet-stream', 'Content-Length': size } }, (got) => {
        let text = '';
        got.setEncoding('utf8');
        got.on('data', (c) => (text += c));
        got.on('error', () => no(503, 'whatsapp is starting'));
        got.on('end', () => {
          let body = {};
          try {
            body = JSON.parse(text);
          } catch {
            // said as not sent below
          }
          if (got.statusCode === 200 && body.msg) resolve(body);
          else no(got.statusCode && got.statusCode !== 200 ? got.statusCode : 502, body.error || `whatsapp ${got.statusCode}`);
        });
      });
      out.on('finish', () => (handed = true));
      out.on('error', () => no(503, 'whatsapp is starting'));
      rs.on('error', (e) => {
        out.destroy();
        no(500, e.message);
      });
      rs.pipe(out);
    });
  /** The sends on their way: file → its promise. */
  const live = new Map();
  /** The file sent, or what is known of it: `{ ok, msg }`, `{ have }` — not all of it is here, `{ unsure }`. */
  function sendKept(file, total, again, pathname, type) {
    const going = live.get(file);
    if (going) return going;
    const mark = readMark(file);
    if (mark?.state === 'sent') return Promise.resolve(mark.answer);
    if (mark && (!again || mark.again === again)) return Promise.resolve({ ok: false, unsure: true });
    const have = sizeOf(file);
    if (!have || have !== total) {
      if (mark) fs.rmSync(markOf(file), { force: true });
      return Promise.resolve({ ok: false, have });
    }
    const p = (async () => {
      const began = Date.now();
      try {
        // (after `live.set`: a disk that does not write it is this try's failure, the next one begins anew)
        await null;
        writeMark(file, { state: 'going', again, at: Date.now() });
        const answer = await fromDisk(file, have, pathname, type);
        // It went: whatever the disk says now, the answer is that. Not written — the mark stays «going», never sent by itself.
        try {
          writeMark(file, { state: 'sent', at: Date.now(), answer });
          fs.rmSync(file, { force: true });
        } catch (e) {
          log(`wa: a sent file's mark: ${e.message}`);
        }
        log(`wa: a file of ${(have / 1e6).toFixed(1)} MB sent in ${Math.round((Date.now() - began) / 1000)} s`);
        return answer;
      } catch (e) {
        log(`wa: a file of ${(have / 1e6).toFixed(1)} MB not sent${e.unsure ? ' (or not known)' : ''}: ${e.message}`);
        if (e.unsure) return { ok: false, unsure: true };
        fs.rmSync(markOf(file), { force: true });
        throw e;
      } finally {
        live.delete(file);
      }
    })();
    live.set(file, p);
    // (nobody may be waiting when it ends)
    p.catch(() => undefined);
    return p;
  }

  /* ----- What the bridge says, to the devices ----- */

  function tell(event) {
    events?.tell?.({ wa: event });
  }

  /** The bridge's stream was closed (or went silent) and is open again: what it said meanwhile was not heard (v0.87). */
  let missed = false;
  function listen() {
    if (listening || stopping) return;
    // The bridge says something every 15 s at least: silent for 50 — a stream that is there and dead; opened anew.
    let heard = Date.now();
    const req = http.get(`${base}/events`, { headers: { 'X-Bridge': secret } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return;
      }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        heard = Date.now();
        if (missed) {
          // The devices read again what they show (v0.87): a message said while nobody listened is not lost.
          missed = false;
          tell({ t: 'gap' });
        }
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = block
            .split('\n')
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trim())
            .join('');
          if (!data) continue;
          try {
            const ev = JSON.parse(data);
            if (ev.t === 'state') {
              const was = last?.phase;
              last = ev.state;
              tell({ t: 'state', state: status() });
              // Ready again (v0.91.3): the older messages fetched from the phone a minute later.
              if (ev.state?.phase === 'ready' && was !== 'ready') history.ready();
            } else {
              // The garage wrote from its phone: WhatsApp is open there — the phone may answer now (v0.91.3).
              if (ev.t === 'msg' && ev.msg?.me && !ev.was) history.nudge();
              // A supplier wrote (v1.10): the next step of a queue waiting on it is held until the app decides.
              if (ev.t === 'msg' && ev.msg && !ev.msg.me && !ev.was) outbox.heard({ chat: ev.msg.chat, phone: ev.chat?.phone, t: ev.msg.t });
              // v1.120: asked where the garage is — its location goes by itself (placeAsk.mjs)
              if (ev.t === 'msg' && ev.msg && !ev.was && ai?.on?.()) placeAsk.heard(ev);
              // How many chats there are and how many messages wait: kept with the state (this computer's page shows them).
              if (last && ev.t === 'chats') last = { ...last, chats: ev.n, unread: ev.unread };
              if (last && ev.t === 'chat' && typeof ev.unread === 'number') last = { ...last, unread: ev.unread };
              // When WhatsApp was last heard (v0.87): this computer's page sees whether it is live.
              if (last && ev.t === 'msg' && !ev.was) last = { ...last, heardAt: Date.now() };
              tell(ev);
            }
          } catch {
            // not ours
          }
        }
      });
    });
    listening = req;
    const quiet = setInterval(() => {
      if (Date.now() - heard > 50_000) req.destroy();
    }, 10_000);
    quiet.unref?.();
    const closed = () => {
      clearInterval(quiet);
      if (listening !== req) return;
      listening = null;
      missed = true;
      // The bridge still there (or a test's): heard again in a moment.
      if (!stopping && (child || given)) setTimeout(listen, 1500).unref?.();
    };
    req.on('error', closed);
    req.on('close', closed);
  }

  /** Where it stands, for the app and this computer's page. */
  function status() {
    const off = { phase: 'off', linked: false, qr: '', qrAt: 0, code: '', loading: 0, me: null, platform: '', web: '', error: '', chats: 0, unread: 0 };
    return {
      ok: true,
      /** The bridge can run here: its packages are installed and there is a browser. */
      available: available(),
      installed: installed(),
      browser: !!browser,
      on: turnedOn(),
      /** v1.136: the phase is the bridge's own word («off» with no bridge running is not «unlinked»: it starts again by itself). */
      told: !!last,
      ...(last ?? off),
      // What waits to go by itself, what did not go (v0.79).
      outbox: outbox.counts(),
      // v0.91.7: an item may wait for its time (`after`) — the app offers «send later» only to a server that keeps it.
      later: true,
      // v1.124: …and not after another (`until`) — «tomorrow at ten» is not said the day after.
      until: true,
      // v1.10: a queue's steps — held while a supplier before them speaks, changed by the app (`outbox-update`).
      turns: true,
      // v1.120: «скиньте локацию» answered by this server itself (placeAsk.mjs) — the app shows its switch.
      placeAsk: !!ai?.on?.(),
      // v1.131: a chat's screenshot (`shot`) — the app offers it only to a server that takes it.
      shot: true,
      // Started and not heard yet: starting, not off.
      ...(!last && (child || given) && turnedOn() ? { phase: 'starting' } : {}),
    };
  }

  /* ----- What goes by itself (v0.79, waOutbox.mjs) ----- */

  const outbox = createOutbox({
    dir: path.join(config.dataDir, DIRS.service, 'whatsapp', 'outbox'),
    store,
    // v1.10.3: a held queue step decided here — the garage's AI reads what the supplier before it wrote
    think: (q) => (ai?.on?.() ? ai.turn(q) : Promise.reject(new Error('ai off'))),
    ready: () => available() && turnedOn() && last?.phase === 'ready',
    tell,
    log,
    bridge: {
      json: (p, init = {}) => call(p, { ...init, timeout: 90_000 }),
      async file({ chat, name, caption, mime, doc, bytes, voice, round, unseen, key }) {
        const q = new URLSearchParams({ chat, name: name || 'file' });
        if (caption) q.set('caption', caption);
        if (doc) q.set('doc', '1');
        if (voice) q.set('voice', '1');
        // #83: a circle — WhatsApp's own round video message (the bridge: sendFileNow)
        if (round) q.set('round', '1');
        // v1.120: an answer sent by itself — the chat stays unread; once under its key
        if (unseen) q.set('unseen', '1');
        if (key) q.set('key', key);
        let res;
        try {
          res = await fetch(`${base}/file?${q}`, { method: 'POST', headers: { 'X-Bridge': secret, 'Content-Type': mime || 'application/octet-stream' }, body: bytes, signal: AbortSignal.timeout(300_000) });
        } catch {
          throw httpError(503, 'whatsapp is starting');
        }
        if (!res.ok) throw httpError(res.status, (await res.json().catch(() => ({}))).error || `whatsapp ${res.status}`);
        return res.json();
      },
    },
  });

  /* ----- Asked where the garage is (v1.120, placeAsk.mjs) ----- */

  const placeAsk = createPlaceAsk({
    settings: () => store.record('settings', 'main'),
    messagesOf: async (chat, limit) => (await call(`/messages?${new URLSearchParams({ chat, limit: String(limit) })}`, { timeout: 60_000 }))?.messages ?? [],
    hear: async (id) => {
      const load = async () => {
        const m = await mediaBytes(id);
        return { type: m.type, data: m.bytes.toString('base64') };
      };
      const h = await ai.voice({ id, load, need: 'said', to: 'ru' });
      return { text: h?.text || h?.clean || '', translated: h?.translated, from: h?.from };
    },
    ask: (q) => ai.placeAsk(q),
    put: (item) => outbox.put(item, 'placeAsk'),
    waiting: (chat) => outbox.answering(chat, 'place:', Date.now() - JUST_MS),
    went: (chat, since) => outbox.went(chat, 'place:', since),
    log,
    ...(placeWait !== undefined ? { waitMs: placeWait } : {}),
  });

  /* ----- The app's calls ----- */

  const query = (url, keys) => {
    const q = new URLSearchParams();
    for (const k of keys) if (url.searchParams.has(k)) q.set(k, url.searchParams.get(k));
    const s = q.toString();
    return s ? `?${s}` : '';
  };

  /**
   * `/api/wa/…` for a device already known (`send`, `readJson` — the API's own). True when the call was this module's.
   */
  async function api(req, res, { url, parts, send, readJson, device }) {
    if (parts[0] !== 'api' || parts[1] !== 'wa' || parts.length !== 3) return false;
    const what = parts[2];
    const get = req.method === 'GET' || req.method === 'HEAD';
    if (get && what === 'status') {
      // Fresh from the bridge when it is there (the stream may have missed a word).
      if (child || given) {
        try {
          last = await call('/status', { timeout: 4000 });
        } catch {
          // as last heard
        }
      }
      send(res, 200, status());
      return true;
    }
    if (!available()) throw httpError(503, installed() ? 'whatsapp: no browser on the server' : 'whatsapp is not installed on the server');

    // What goes by itself (v0.79): taken even while WhatsApp is not answering — it waits here.
    if (req.method === 'POST' && what === 'outbox') {
      const body = await readJson(req, 32 * 1024 * 1024);
      const list = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
      send(res, 200, { ok: true, items: list.map((x) => outbox.put(x, device?.name)) });
      return true;
    }
    if (get && what === 'outbox') {
      const keys = (url.searchParams.get('keys') || '').split(',').filter(Boolean).slice(0, 200);
      send(res, 200, { ok: true, items: outbox.list(keys), ...outbox.counts() });
      return true;
    }
    if (req.method === 'POST' && what === 'outbox-update') {
      const body = await readJson(req, 4 * 1024 * 1024);
      send(res, 200, { ok: true, item: outbox.update(body.key, body.patch ?? {}) });
      return true;
    }
    if (req.method === 'POST' && (what === 'outbox-retry' || what === 'outbox-drop')) {
      const body = await readJson(req, 4096);
      send(res, 200, { ok: true, item: what === 'outbox-retry' ? outbox.retry(body.key) : outbox.drop(body.key) });
      return true;
    }

    if (req.method === 'POST' && what === 'link') {
      store.metaSet('whatsapp', 'on');
      run();
      await up();
      last = await call('/start', { method: 'POST' });
      log(`wa: linking asked by ${device?.name ?? 'this computer'}`);
      send(res, 200, status());
      return true;
    }
    if (req.method === 'POST' && what === 'logout') {
      try {
        if (child || given) last = await call('/logout', { method: 'POST', timeout: 60_000 });
      } finally {
        // Unlinked: nothing runs until it is linked again.
        store.metaSet('whatsapp', 'off');
        end();
        last = null;
      }
      log(`wa: unlinked by ${device?.name ?? 'this computer'}`);
      tell({ t: 'state', state: status() });
      send(res, 200, status());
      return true;
    }
    if (req.method === 'POST' && what === 'restart') {
      if (!turnedOn()) throw httpError(409, 'whatsapp is off');
      run();
      await up();
      last = await call('/restart', { method: 'POST' });
      send(res, 200, status());
      return true;
    }
    if (!turnedOn()) throw httpError(409, 'whatsapp is off');

    if (req.method === 'POST' && what === 'code') {
      const body = await readJson(req, 4096);
      last = await call('/code', { method: 'POST', body: { phone: body.phone }, timeout: 70_000 });
      send(res, 200, status());
      return true;
    }
    if (get && what === 'chats') return send(res, 200, await call(`/chats${query(url, ['limit'])}`)), true;
    if (get && what === 'messages') {
      const got = await call(`/messages${query(url, ['chat', 'limit'])}`);
      // `lite` (v0.91): only who, when, the kind and the words — a chat studied by the app (services/chatStudy.ts).
      if (url.searchParams.get('lite') === '1' && Array.isArray(got?.messages)) got.messages = got.messages.map(liteRow).filter(Boolean);
      // `slim` (v1.89): all but the preview pictures — the app's readers of chats in the background.
      else if (url.searchParams.get('slim') === '1' && Array.isArray(got?.messages)) got.messages = got.messages.map(slimRow).filter(Boolean);
      return send(res, 200, got), true;
    }
    // v1.57.1 (the WhatsApp audit С3, С4): the messages' words searched; a chat's own menu.
    if (get && what === 'search') return send(res, 200, await call(`/search${query(url, ['q', 'limit', 'chat'])}`, { timeout: 25_000 })), true;
    // v1.58.1 (the WhatsApp audit П7, М3): whether the other side types; a chat's photos, documents and links (read, kept nowhere).
    if (get && what === 'presence') return send(res, 200, await call(`/presence${query(url, ['chat'])}`, { timeout: 12_000 })), true;
    if (get && what === 'chat-media') return send(res, 200, await call(`/chat-media${query(url, ['chat'])}`, { timeout: 95_000 })), true;
    // v1.58.2 (the WhatsApp audit П3, П4, В3, В6): a reaction, an edit of our own, «удалить у себя» — one message, one click; a group's people.
    if (req.method === 'POST' && (what === 'react' || what === 'edit' || what === 'delete-me')) {
      const body = await readJson(req, 64 * 1024);
      return send(res, 200, await call(`/${what}`, { method: 'POST', body: { id: body.id, emoji: body.emoji, text: body.text }, timeout: 40_000 })), true;
    }
    if (get && what === 'participants') return send(res, 200, await call(`/participants${query(url, ['chat'])}`, { timeout: 20_000 })), true;
    if (req.method === 'POST' && what === 'chat-op') {
      const body = await readJson(req, 4096);
      return send(res, 200, await call('/chat-op', { method: 'POST', body: { chat: body.chat, op: body.op }, timeout: 25_000 })), true;
    }
    // v1.131 (№153): the chat as WhatsApp Web shows it, a phone's size — taken when a person asks, given to them, kept nowhere.
    if (get && what === 'shot') return send(res, 200, await call(`/shot${query(url, ['chat', 'id', 'by'])}`, { timeout: 90_000 })), true;
    if (get && what === 'number') return send(res, 200, await call(`/number${query(url, ['phone'])}`, { timeout: 40_000 })), true;
    // v0.91.1 (the owner: «чтобы ИИ посмотрел абсолютно все истории»): a chat read deep, and its older messages asked of the phone.
    if (get && what === 'history-state') return send(res, 200, history.summary()), true;
    if (req.method === 'POST' && what === 'history-run') return send(res, 200, history.run()), true;
    if (get && what === 'history') return send(res, 200, await call(`/history${query(url, ['chat', 'limit', 'before'])}`, { timeout: 160_000 })), true;
    if (req.method === 'POST' && what === 'history-sync') {
      const body = await readJson(req, 4096);
      send(res, 200, await call('/history-sync', { method: 'POST', body: { chat: body.chat }, timeout: 90_000 }));
      return true;
    }
    if (req.method === 'POST' && what === 'send') {
      const body = await readJson(req, 256 * 1024);
      // `key` (v0.84): the app's own key of this send — sent again under it, it is not sent twice (whatsapp/once.mjs).
      // v1.169 (№13): a slow one is written down — how long the bridge took, no words of it
      const began = Date.now();
      const slow = (end) => Date.now() - began > 5000 && log(`wa: a message ${end} in ${Math.round((Date.now() - began) / 1000)} s`);
      const sent = await call('/send', { method: 'POST', body: { chat: body.chat, text: body.text, quote: body.quote, key: body.key, mentions: body.mentions, ...(body.again === true ? { again: true } : {}) }, timeout: 70_000 }).then(
        (r) => (slow('sent'), r),
        (e) => {
          slow('not sent');
          throw e;
        },
      );
      send(res, 200, sent);
      return true;
    }
    if (req.method === 'POST' && what === 'phrases') {
      const body = await readJson(req, 64 * 1024);
      send(res, 200, await phrases.phrases({ folders: body.folders, fresh: !!body.fresh }));
      return true;
    }
    if (get && what === 'reactors') return send(res, 200, await call(`/reactors${query(url, ['id'])}`, { timeout: 20_000 })), true;
    if (req.method === 'POST' && what === 'place') {
      const body = await readJson(req, 8192);
      send(res, 200, await call('/place', { method: 'POST', body: { chat: body.chat, lat: body.lat, lng: body.lng, name: body.name, address: body.address, url: body.url, key: body.key }, timeout: 70_000 }));
      return true;
    }
    if (req.method === 'POST' && what === 'forward') {
      const body = await readJson(req, 4096);
      send(res, 200, await call('/forward', { method: 'POST', body: { id: body.id, to: body.to }, timeout: 85_000, unsure: true }));
      return true;
    }
    if (req.method === 'POST' && what === 'delete') {
      const body = await readJson(req, 4096);
      send(res, 200, await call('/delete', { method: 'POST', body: { id: body.id }, timeout: 60_000 }));
      return true;
    }
    if (req.method === 'POST' && what === 'seen') {
      const body = await readJson(req, 4096);
      send(res, 200, await call('/seen', { method: 'POST', body: { chat: body.chat }, timeout: 40_000 }));
      return true;
    }
    // v1.141.1: a part of a file for a chat — put on the end of what is here; not in its place — where the file ends.
    if (req.method === 'POST' && what === 'part') {
      const file = partOf(url.searchParams.get('key'));
      const at = Number(url.searchParams.get('at'));
      const total = Number(url.searchParams.get('total'));
      if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(total) || total <= 0 || at >= total) throw httpError(400, 'bad part');
      if (total > MAX_FILE) throw httpError(413, 'file too large');
      fs.mkdirSync(tmp, { recursive: true });
      if (at === 0) sweepParts();
      // Sent already, or being sent: nothing more of it is wanted.
      if (live.has(file) || readMark(file)) {
        req.resume();
        send(res, 200, { ok: true, have: total });
        return true;
      }
      const got = await takePart(file, req, { at, total });
      send(res, 200, { ok: true, have: got.have });
      return true;
    }
    // …and the file, all here, sent. Longer than a tunnel waits for an answer — «going», and the device asks again.
    if (req.method === 'POST' && what === 'file' && url.searchParams.has('total')) {
      const file = partOf(url.searchParams.get('key'));
      const going = sendKept(file, Number(url.searchParams.get('total')), url.searchParams.get('again') || '', `/file${query(url, ['chat', 'name', 'caption', 'doc', 'quote', 'voice', 'round', 'key'])}`, url.searchParams.get('mime'));
      let timer;
      try {
        const got = await Promise.race([going, new Promise((r) => (timer = setTimeout(() => r(null), given?.goingMs ?? 45_000)))]);
        send(res, 200, got ?? { ok: true, going: true });
      } finally {
        clearTimeout(timer);
      }
      return true;
    }
    if (req.method === 'POST' && what === 'file') {
      if (Number(req.headers['content-length']) > MAX_FILE) throw httpError(413, 'file too large');
      await pipe(req, res, `/file${query(url, ['chat', 'name', 'caption', 'doc', 'quote', 'voice', 'round', 'key'])}`, { body: true });
      return true;
    }
    if (get && (what === 'media' || what === 'avatar')) {
      await pipe(req, res, `/${what}${query(url, ['id'])}`);
      return true;
    }
    return false;
  }

  /* ----- The older messages, fetched from the phone by this server itself (v0.91.3, waHistory.mjs) ----- */

  const history = createHistoryLoader({
    file: path.join(config.dataDir, DIRS.service, 'whatsapp', 'history.json'),
    ready: () => available() && turnedOn() && last?.phase === 'ready',
    tell,
    log,
    bridge: { json: (p, init = {}) => call(p, { ...init, timeout: 90_000 }) },
  });

  /** A message's file or a chat's picture for an element of the page: the device's media key is the permission. */
  async function file(req, res, { url, parts }) {
    const what = parts[2];
    if (!available() || !turnedOn()) throw httpError(503, 'whatsapp is off');
    // Any page may read it with the key (as the garage's own photos): the browser keeps one answer for all.
    await pipe(req, res, `/${what}${query(url, ['id'])}`, { headers: { 'Access-Control-Allow-Origin': '*' } });
  }

  /** A message's file as bytes, for this server itself (audit 27/11: a voice message to the AI) — never to a device. */
  async function mediaBytes(id) {
    if (!available() || !turnedOn()) throw httpError(503, 'whatsapp is off');
    if (!id) throw httpError(400, 'no id');
    let res;
    try {
      res = await fetch(`${base}/media?${new URLSearchParams({ id })}`, { headers: { 'X-Bridge': secret }, signal: AbortSignal.timeout(60_000) });
    } catch {
      throw httpError(503, 'whatsapp is starting');
    }
    if (!res.ok) throw httpError(res.status === 404 ? 404 : 502, 'no file');
    return { type: res.headers.get('content-type') || '', bytes: Buffer.from(await res.arrayBuffer()) };
  }

  return {
    mediaBytes,
    /** v1.60 («Ответ как я», myReply.mjs): a chat's last messages, as the app gets them — read, kept nowhere. */
    async messagesOf(chat, limit = 40) {
      const got = await call(`/messages?${new URLSearchParams({ chat, limit: String(limit) })}`, { timeout: 60_000 });
      return Array.isArray(got?.messages) ? got.messages : [];
    },
    /** v1.60: a chat's history, light (who, when, the kind, the words) — his earlier answers in it; read, kept nowhere. */
    async historyOf(chat, limit = 300) {
      const got = await call(`/history?${new URLSearchParams({ chat, limit: String(limit) })}`, { timeout: 60_000 });
      return Array.isArray(got?.messages) ? got.messages : [];
    },
    /** With the server: back, if it was on. */
    start() {
      if (turnedOn() && available()) run();
      if (given) listen();
      outbox.start();
      history.start();
    },
    stop() {
      stopping = true;
      placeAsk.stop();
      outbox.stop();
      history.stop();
      clearTimeout(respawn);
      listening?.destroy();
      end();
    },
    status,
    available,
    api,
    outbox,
    history,
    file,
    /** This computer's page: link, unlink, start again — as the app does. */
    async admin(what) {
      const fake = { method: 'POST', headers: {} };
      let out = null;
      await api(fake, null, { url: new URL('http://local/'), parts: ['api', 'wa', what], send: (_res, _status, body) => (out = body), readJson: async () => ({}), device: null });
      return out ?? status();
    },
  };
}
