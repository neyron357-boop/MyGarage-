import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { VERSION } from './config.mjs';
import { fileHead } from './fileType.mjs';
import { DIRS, httpError } from './store.mjs';
import { createUploads } from './uploads.mjs';
import { withAsker } from './ai.mjs';
import { createScanner } from './scanner.mjs';
import { createMyReply } from './myReply.mjs';

/*
 * The API the app calls (through the tunnel, from any network):
 *
 *   GET  /api/health                     — is it there (no sign-in)
 *   POST /api/pair    {code, name}       — a new device with the code shown on this computer → its key
 *   GET  /api/status                     — how much is kept here
 *   POST /api/sync/push {changes}        — the device's changes
 *   GET  /api/sync/pull?since=N          — other devices' changes after N
 *   GET  /api/sync/events                — a stream: told at once when other devices' changes are kept (v0.41.2)
 *   GET  /api/sync/poll?after=N&boot=B   — the same, asked for: what was said after N, at once or in 25 s (v0.88 —
 *                                          a Cloudflare quick tunnel does not pass a stream on)
 *   POST /api/sync/replace {keys, counters} — the main device's data becomes the garage's (what it lacks is deleted)
 *   POST /api/sync/numbers               — job numbers kept for this device, for jobs made without the server (v0.84.2)
 *   POST /api/forget                     — this device leaves (its key no longer works)
 *   POST /api/o {k, v, do}               — the owner's money app (v1.109, owner.mjs): open to who has the link's key, in the body
 *   GET/POST /api/owner {do}             — his link, as the manager sees it: made, turned off, the phones it is on
 *   POST /api/claim {key, max?, lease?} — the first device to ask takes a piece of work (v0.98: a request made a job once)
 *   POST /api/claim/release {key, tried?} — its AI did not answer: the work let go for any device's next pass (v1.86)
 *   GET  /api/ai/status, POST /api/ai/vin {vin}, /api/ai/part-name {name, make, model, year}, /api/ai/detail {detail, part, make, model, year},
 *        /api/ai/receipt {image, light?}  — the garage's AI (v0.48, ai.mjs; the part-number search — gone, v0.85)
 *        /api/ai/day-video {steps}        — the gist of each money for the owner's video: a title, a sentence (v1.142)
 *        /api/ai/story-voice {lines}      — its words said by Gemini's voice, one WAV (v1.142)
 *        /api/ai/trust {day, kinds}       — how the AI's work was taken: taken · undone · edited by kind (v1.48)
 *        /api/ai/answer {lines, texts}   — a customer's answer read (v1.49; the reply drafted for them — gone, v1.56.7; its route, v1.86)
 *        /api/ai/labour {parts, work}, /api/ai/reply {text, quote, asks}, /api/ai/roles {chats} — v0.86, light models
 *        /api/ai/follow {names} — v1.76: which lines need an alignment, a disc skimming, the AC's gas after them
 *        /api/ai/labour-time {car, parts, work} — v1.130: how long the work takes one mechanic on this car, {min, max, sure} in minutes
 *        /api/ai/labour-price {names, cls, prices} — v1.85: the labour of the works the garage's price list does not know, by its measure
 *        /api/ai/car {image}              — a car's make and model off a small photo (v0.89)
 *        /api/ai/label {image}            — a stock part off its photo: name, numbers, maker (v1.47.1)
 *        /api/ai/warranty {image}         — a battery's warranty card off its photo: code, battery, months, plate (v1.75)
 *        /api/ai/dtc {make, model, year, engine, lang, codes} — a scanner session's fault codes in plain words (v1.104)
 *        /api/ai/line-check {lang, car, complaint, lines} — a job's lines looked at before the customer sees them (v1.106)
 *        /api/ai/detail-auto {name, text, make, model} — what a supplier's message says of a part, for its description (v1.106)
 *        /api/ai/expense-cats {cats, expenses} — expenses with no category sorted: the garage's categories, or a new one (v1.107)
 *        /api/ai/diag-summary {lang, input} — a scanner session as a whole: causes, links, checks, parts, the comparison (v1.105)
 *        /api/ai/shelf {image}            — a shelf of the standing stock off its photo: each oil, fluid, filter and how many (v1.79)
 *        /api/ai/group-photos {kind, pieces} — the work group's oil photos, the wash's photos and prices (v1.80; photos from the bridge)
 *        /api/ai/request {texts, image?}  — a customer’s request in WhatsApp: the car and what is asked (v0.90)
 *        /api/ai/translate {text, to}, /api/ai/voice {id, to} — a chat message translated, a voice message (or a video's speech,
 *        v1.58.2) written down — word for word, readable, a long one's point; /api/ai/dictate {audio} — the manager's recording
 *        as a message to send (v1.58.2)
 *        /api/ai/picture {id}, /api/ai/payment {id} — a supplier's prices in a picture; a customer's payment proof
 *        /api/ai/lines {audio}            — a job's lines dictated: name, number, kind, a price when said
 *        /api/ai/complaint {audio | text, car} — the customer's complaint said in Russian, for the job card in English (v1.55)
 *        /api/ai/heard {id, to}           — a job's talk recorded while its lines were added, written down off its file here (v1.78)
 *        /api/ai/vin-photo {image, kind}  — a VIN read off its photo (a plate, a label, the Mulkiya) by two models (v1.55)
 *        /api/ai/plate {image}            — a car's number plate off its check-in photo, by two models (v1.99)
 *        /api/ai/suppliers {car, parts, list, lang} — the suppliers a job's request goes to first (v1.47)
 *        /api/ai/todo {chats, lang}       — the manager's things to do off a few chats' new messages (v1.64)
 *        /api/ai/zam {stories, lang, when}, /api/ai/zam-voice {text, lang} — the assistant: a story's headline, its words and how
 *                                         much it matters; the words said by Gemini's voice (v1.82)
 *        /api/ai/group, /api/ai/client {jobs, lines, earlier, lang, photos, who?} — the work group's talk (v1.12), a
 *                                         customer's chat (v1.14) into the jobs' notes
 *                                         (audit 27/11; neither kept — the chat's words are never stored)
 *   GET  /api/push/key                   — this server's key for notifications, and whether this device takes them (v0.74, push.mjs)
 *   POST /api/push/subscribe {subscription} · /api/push/unsubscribe — this device takes notifications, or no more
 *   POST /api/push/plan {plan}           — what to remind of and when (made by the app from the garage's data)
 *   POST /api/push/test {title, body}    — one notification to this device now
 *   POST /api/push/news {key, title, body, url, except} — news said now to the other devices (v0.97; the same key once)
 *   /api/wa/…                            — the garage's WhatsApp, this computer a linked device of it (v0.78, whatsapp.mjs)
 *   (pair, status and pull also give `relay`: where the server leaves its address, sealed — relay.mjs, v0.42.2)
 *   GET  /api/client/info · POST /api/client/page {id, page, media} · POST /api/client/off {id, off} — a customer's page of
 *                                          their car (v1.46, client.mjs): the link secret, the page as the app made it
 *   POST /api/ai/story {lang, visit}     — a visit's work in the customer's words (v1.46)
 *   GET  /api/c/:id · GET /api/c/:id/f/:media/:variant · POST /api/c/:id/ask {q, h} · POST /api/c/:id/rate {visit, stars, text}
 *                                          — the page itself, its files, its
 *                                          questions: by the link's id alone, from any page (no device key)
 *   PUT  /api/media/:id/:variant         — a photo's (PDF's…) file: blob | thumb | card (1080 px, v0.41.3)
 *   GET  /api/media/:id/:variant         — the file back, in parts when asked (Range: a video plays as it comes);
 *                                          by the device's key, or by `?d=<device>&k=<media key>` — a picture or a
 *                                          video element's own address (it cannot send a key; this one reads files only)
 *
 *   ANY  /api/via  (X-Path: /api/…)      — any of the above at one address (v1.89, the server audit 17/12): a browser asks
 *                                          leave (CORS) once per address — the app's every call at its own address cost
 *                                          the tunnel a second round trip (77 000 of 165 000 in three days); `X-Via-Ok` on
 *                                          each answer tells the app this server takes it
 *
 * Every call but the first two needs the device's key (`Authorization: Bearer …`). Only the app's own address may call
 * it from a page (CORS). A JSON answer of 1.5 KB and more goes packed when the asker takes gzip (v1.89: the garage's
 * upload is the narrow road to every device — the chats' list 152 KB → 37 KB).
 */

const VARIANTS = new Set(['blob', 'thumb', 'card']);
/** v1.78: a recording longer than this (~13 MB — about twenty minutes of an iPhone's) is not written down: Gemini takes 20 MB a question. */
const HEARD_MAX = 13 * 1024 * 1024;
/**
 * The app's sync rules this server needs (v0.41.2): an older app (no `X-Sync: 2`) sends everything it has at
 * connecting, before the choice, and over newer records — it may not send or connect; it is told to update.
 */
const SYNC = 2;
const UPDATE = 'Обновите приложение: закройте его и откройте снова';
const ID = /^[A-Za-z0-9._-]{1,120}$/;

/**
 * The file's bytes to the device. A device that stops listening mid-file (a picture scrolled away, a video closed, the
 * app gone to the background) only ends this answer: v0.41.3 left the broken pipe unhandled, and it stopped the server.
 */
function pour(rs, res) {
  return pipeline(rs, res).catch(() => {
    // the device went away: nothing more to send
  });
}

/** A file sent whole, or the part asked for (`Range: bytes=a-b`): a video starts as soon as its first part is in. */
function sendFile(req, res, f) {
  const head = {
    // v1.143.5 (the audit Б-05): only what a browser shows or plays keeps its type — the rest is a file to save.
    ...fileHead(f.type),
    // through `/api/via` (v1.89) every file has the one address: kept by nobody, or another file's bytes could come back
    'Cache-Control': req.via ? 'no-store' : 'private, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
  };
  const size = Number(f.size) || fs.statSync(f.abs).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (m && (m[1] !== '' || m[2] !== '')) {
    let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
    const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (!(start <= end) || start >= size) {
      res.writeHead(416, { ...head, 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    start = Math.max(0, start);
    res.writeHead(206, { ...head, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
    if (req.method === 'HEAD') return res.end();
    return pour(fs.createReadStream(f.abs, { start, end }), res);
  }
  res.writeHead(200, { ...head, 'Content-Length': size });
  if (req.method === 'HEAD') return res.end();
  return pour(fs.createReadStream(f.abs), res);
}

/** v1.89: under this a JSON answer goes as it is — packing it saves less than its header costs. */
export const PACK_FROM = 1500;

function send(res, status, body, headers = {}) {
  const json = JSON.stringify(body);
  // Packed when the asker takes it (v1.89): every answer to a device leaves through the garage's upload, its narrowest road.
  if (json.length >= PACK_FROM && /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] || ''))) {
    const packed = zlib.gzipSync(json, { level: 5 });
    const vary = [res.getHeader('Vary'), 'Accept-Encoding'].filter(Boolean).join(', ');
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers, 'Content-Encoding': 'gzip', Vary: vary, 'Content-Length': packed.length });
    res.end(packed);
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(json);
}

/**
 * v1.89: the one address every call of the app may come to — its real one in `X-Path`. Only the API's own addresses, never
 * this one again nor a customer's page (that has its own, open to any page).
 */
const VIA = '/api/via';
export function viaPath(header) {
  const p = String(header || '');
  if (p.length > 4096 || !/^\/api\/[A-Za-z0-9/_.~%-]*(\?[\x21-\x7e]*)?$/.test(p)) return null;
  const pathname = p.split('?')[0];
  if (pathname === VIA || pathname.startsWith('/api/c/') || pathname === '/api/o' || pathname === '/api/m' || pathname.includes('..')) return null;
  return p;
}

async function readJson(req, max = 64 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw httpError(413, 'too large');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw httpError(400, 'bad json');
  }
}

/** Pairing codes: one at a time, for 15 minutes; wrong tries are counted (after 10 — no pairing for 10 minutes). */
export function createPairing() {
  let current = null;
  let fails = [];
  return {
    issue() {
      current = { code: String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'), until: Date.now() + 15 * 60_000 };
      return current;
    },
    current: () => (current && current.until > Date.now() ? current : null),
    take(code) {
      const t = Date.now();
      fails = fails.filter((x) => x > t - 10 * 60_000);
      if (fails.length >= 10) throw httpError(429, 'too many tries, wait 10 minutes');
      const ok = current && current.until > t && typeof code === 'string' && code.replace(/\D/g, '') === current.code;
      if (!ok) {
        fails.push(t);
        throw httpError(403, 'wrong or expired code');
      }
      current = null;
    },
  };
}

export function createApi({ store, config, pairing, log, onSeen, events, cards, relay, ai, push, wa, clientPages, owner, mechanics, hideErrors = false }) {
  /** What went wrong, for the asker: `hideErrors` — a fault of the server's own is said without its words (a path, a base's error). */
  const sayOf = (e) => (hideErrors && !e.status ? { ok: false, code: 'error', error: 'error' } : undefined);
  // v1.60 («Ответ как я»): the reply the manager would send, written in his manner (myReply.mjs) — read, asked, never sent here.
  // The garage's LAUNCH scanner (v1.102, scanner.mjs): its diagnostics, written as records every device syncs.
  const scanner = createScanner({ store, log, events });
  const myReply = ai && wa?.historyOf ? createMyReply({ wa, ai, dataDir: store.dataDir, log }) : null;
  /**
   * A big file in parts (v1.19, the owner: «видео выше 50 МБ… до 200 МБ в оригинальном качестве»): a Cloudflare quick
   * tunnel takes no request over 100 MB, so a device sends a file over 40 MB in parts of 16 MB — `?at=<offset>&total=`.
   * Each part goes on the end of the file being made (`<id>.<variant>.upload`); a part not where the file ends — 409 with
   * what is here (`have`: the device goes on from there); the last one — the file kept as a whole one is (hash, place).
   */
  const takePart = createUploads();
  /** Files just made whole of their parts: part's path → its size, place, when. */
  const kept = new Map();
  async function putPart(req, res, url, id, variant) {
    for (const [k, v] of kept) if (Date.now() - v.t > 10 * 60_000) kept.delete(k);
    const type = String(req.headers['content-type'] || 'application/octet-stream').slice(0, 100);
    const at = Number(url.searchParams.get('at'));
    const total = Number(url.searchParams.get('total'));
    if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(total) || total <= 0 || at >= total) throw httpError(400, 'bad part');
    if (total > config.maxFileBytes) throw httpError(413, 'file too large');
    const dir = path.join(store.dataDir, DIRS.tmp);
    fs.mkdirSync(dir, { recursive: true });
    const part = path.join(dir, `${id}.${variant}.upload`);
    const got = await takePart(part, req, {
      at,
      total,
      whole: async () => {
        const h = crypto.createHash('sha256');
        await pipeline(fs.createReadStream(part), async function (source) {
          for await (const chunk of source) h.update(chunk);
        });
        try {
          const rel = store.keepFile(id, variant, type, part, total, h.digest('hex'));
          kept.set(part, { total, rel, t: Date.now() });
          return rel;
        } finally {
          fs.rmSync(part, { force: true });
        }
      },
    });
    if (got.done) return send(res, 200, { ok: true, size: total, path: got.done });
    if (!got.moved) return send(res, 200, { ok: true, partial: true, have: got.have, exact: true });
    // The last part came and its answer was lost on the way: the file is here, it is not asked for again.
    const was = got.have === 0 ? kept.get(part) : null;
    if (was && was.total === total && Date.now() - was.t < 10 * 60_000) return send(res, 200, { ok: true, size: total, path: was.rel });
    // `exact` (v1.141.1): nobody else writes this file — the device may go on from any byte of it.
    return send(res, 409, { ok: false, error: 'part out of place', have: got.have, exact: true });
  }

  /**
   * A customer's page (v1.46, client.mjs): `GET /api/c/:id` — the page; `GET|HEAD /api/c/:id/f/:media/:variant` — one of its
   * files; `POST /api/c/:id/ask` — a question to the garage's AI. Any page may read them (the link's id is the permission);
   * nothing else of the server answers here.
   */
  async function pageRoute(req, res) {
    const open = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '600' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, open);
      return res.end();
    }
    for (const [k, v] of Object.entries(open)) res.setHeader(k, v);
    const url = new URL(req.url, 'http://local');
    const parts = url.pathname.split('/').filter(Boolean);
    try {
      const id = parts[2];
      // Who asks (behind the tunnel — the address Cloudflare saw): links guessed one after another are not answered.
      const who = String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
      if ((req.method === 'GET' || req.method === 'HEAD') && parts.length === 3) return send(res, 200, clientPages.page(id, who), open);
      if ((req.method === 'GET' || req.method === 'HEAD') && parts.length === 6 && parts[3] === 'f') return await sendFile(req, res, clientPages.file(id, parts[4], parts[5]));
      if (req.method === 'POST' && parts.length === 4 && parts[3] === 'ask') return send(res, 200, await clientPages.ask(id, await readJson(req, 32 * 1024)), open);
      // v1.46.2: the owner's rating of a visit.
      if (req.method === 'POST' && parts.length === 4 && parts[3] === 'rate') return send(res, 200, clientPages.rate(id, await readJson(req, 8 * 1024)), open);
      throw httpError(404, 'not found');
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500 && status !== 503) log(`error ${req.method} ${url.pathname.replace(/\/c\/[^/]+/, '/c/…')}: ${e.stack || e.message}`);
      if (!res.headersSent) send(res, status, e.body ?? sayOf(e) ?? { ok: false, error: e.message }, open);
      else res.destroy();
    }
  }

  /**
   * The owner's app (v1.109, owner.mjs): one address, everything in the question's body — the link's key is never in an address (they
   * are written down on the way), and a question sent as plain text needs no leave of the browser first (CORS): one round trip less.
   */
  async function ownerRoute(req, res) {
    const open = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '7200' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, open);
      return res.end();
    }
    for (const [k, v] of Object.entries(open)) res.setHeader(k, v);
    const left = new AbortController();
    res.on('close', () => left.abort());
    try {
      if (req.method !== 'POST') throw httpError(404, 'not found');
      const who = String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
      const r = await owner.ask(await readJson(req, 64 * 1024), { who, agent: String(req.headers['user-agent'] || ''), signal: left.signal });
      if (left.signal.aborted) return res.destroy();
      if (r.file) return await sendFile(req, res, r.file);
      return send(res, 200, r, open);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) log(`error owner: ${e.stack || e.message}`);
      if (!res.headersSent && !left.signal.aborted) send(res, status, e.body ?? { ok: false, error: status >= 500 ? 'error' : e.message }, open);
      else res.destroy();
    }
  }

  /**
   * The mechanic's page (v1.133, parts.mjs): one address, everything in the question's body, as the owner's app — the link's key, the
   * PIN and the visit's key are never in an address. His photos come with it (up to 13 MB of text).
   */
  async function mechanicRoute(req, res) {
    const open = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '7200', 'Cache-Control': 'no-store' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, open);
      return res.end();
    }
    for (const [k, v] of Object.entries(open)) res.setHeader(k, v);
    try {
      if (req.method !== 'POST') throw httpError(404, 'not found');
      const who = String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
      const r = await mechanics.mechanic(await readJson(req, 13 * 1024 * 1024), { who, agent: String(req.headers['user-agent'] || '') });
      if (r.file) return await sendFile(req, res, r.file);
      return send(res, 200, r, open);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) log(`error mechanic: ${e.stack || e.message}`);
      if (!res.headersSent) send(res, status, e.body ?? { ok: false, code: status >= 500 ? 'error' : 'bad' }, open);
      else res.destroy();
    }
  }

  /**
   * The garage's AI questions of a paired device (v0.48, ai.mjs) — v1.86: run under the signal of its request (`withAsker`): the device
   * gone, its question is stopped. Sends its answer, or nothing (not an AI path — the next routes).
   */
  async function aiRoute(req, res, url, parts, device) {
    if (!ai?.on()) throw httpError(503, 'ai off');
    if (req.method === 'GET' && parts[2] === 'status') return send(res, 200, ai.status());
    // v1.47.1 (note #41): a stock part's photo — its name, numbers and maker; a picture of ~1600 px, up to 3 MB.
    // v1.55: a VIN read off its photo (a plate, a label, the Mulkiya) by two models — a picture of ~2400 px, up to 6 MB.
    if (req.method === 'POST' && parts[2] === 'vin-photo') {
      const body = await readJson(req, 6 * 1024 * 1024);
      ai.allow(device.id);
      return send(res, 200, await ai.vinPhoto(body));
    }
    // v1.99: a car's plate off its check-in photo, by two models — a picture of ~1600 px, up to 4 MB.
    if (req.method === 'POST' && parts[2] === 'plate') {
      const body = await readJson(req, 4 * 1024 * 1024);
      ai.allow(device.id);
      return send(res, 200, await ai.plate(body));
    }
    if (req.method === 'POST' && parts[2] === 'label') {
      const body = await readJson(req, 3 * 1024 * 1024);
      ai.allow(device.id);
      return send(res, 200, await ai.label(body));
    }
    // v1.78 (the owner's note #55): a job's talk recorded while its lines were added (a voice note, v1.62) written down — its file
    // read off this server by the media's id (an iPhone's recording is ~170 kbit/s: half an hour would not pass as a request's
    // body); not here yet (the device has not sent it) — 404, asked again later; longer than Gemini takes at once — `long`.
    if (req.method === 'POST' && parts[2] === 'heard') {
      const body = await readJson(req, 4096);
      ai.allow(device.id);
      const id = String(body.id ?? '');
      const f = /^[\w-]{6,80}$/.test(id) ? store.file(id, 'blob') : undefined;
      if (!f) throw httpError(404, 'not here yet');
      if (!/^audio\//.test(String(f.type ?? ''))) throw httpError(400, 'no voice');
      if (f.size > HEARD_MAX) return send(res, 200, { long: true });
      const data = fs.readFileSync(f.abs).toString('base64');
      return send(res, 200, await ai.heard({ audio: { type: f.type, data }, to: body.to === 'en' ? 'en' : 'ru', key: `${id}:${f.sha256 ?? f.size}` }));
    }
    // v1.82 («Зам»): what a story of the assistant says, in Gemini's own voice — only on the manager's tap; the voice not
    // given — nothing (the device says the words with its own voice).
    if (req.method === 'POST' && parts[2] === 'zam-voice') {
      const body = await readJson(req, 8 * 1024);
      ai.allow(device.id);
      return send(res, 200, { audio: await ai.speech({ text: body.text, lang: body.lang }) });
    }
    // v1.142: the owner's video — the gist of each money told, and the whole of it said aloud. Asked again with the same words (the line
    // lost, the tunnel's own limit), it is the same sound: kept a while (ai.mjs, `briefly`).
    if (req.method === 'POST' && (parts[2] === 'day-video' || parts[2] === 'story-voice')) {
      const body = await readJson(req, 128 * 1024);
      ai.allow(device.id);
      return send(res, 200, parts[2] === 'day-video' ? await ai.dayVideo(body) : await ai.storyVoice(body));
    }
    // v1.79: a shelf of the standing stock off its photo (~2400 px) — the stocktaking, the boxes that came.
    if (req.method === 'POST' && parts[2] === 'shelf') {
      const body = await readJson(req, 6 * 1024 * 1024);
      ai.allow(device.id);
      return send(res, 200, await ai.shelf(body));
    }
    // v1.75: a car battery's warranty card off its photo — the same picture as a stock part's label (~1600 px).
    if (req.method === 'POST' && parts[2] === 'warranty') {
      const body = await readJson(req, 3 * 1024 * 1024);
      ai.allow(device.id);
      return send(res, 200, await ai.warranty(body));
    }
    if (req.method === 'POST') {
      // A receipt comes as a picture (v0.50): up to 8 MB; the other questions are a few lines.
      const body = await readJson(req, parts[2] === 'receipt' ? 8 * 1024 * 1024 : parts[2] === 'car' ? 2 * 1024 * 1024 : parts[2] === 'request' ? 10 * 1024 * 1024 : parts[2] === 'lines' || parts[2] === 'complaint' || parts[2] === 'dictate' ? 6 * 1024 * 1024 : parts[2] === 'group' || parts[2] === 'client' || parts[2] === 'story' || parts[2] === 'todo' || parts[2] === 'group-photos' || parts[2] === 'diag-summary' ? 256 * 1024 : parts[2] === 'suppliers' || parts[2] === 'my-reply' || parts[2] === 'zam' || parts[2] === 'dtc' || parts[2] === 'line-check' ? 64 * 1024 : 16 * 1024);
      ai.allow(device.id);
      // v1.48 (audit У1): what a device did with the AI's work — numbers by kind (taken, undone, edited), nothing else.
      if (parts[2] === 'trust') return send(res, 200, ai.trust(body));
      if (parts[2] === 'vin') return send(res, 200, await ai.vin(body.vin));
      if (parts[2] === 'receipt') return send(res, 200, await ai.receipt(body));
      // v0.89: the car's make and model off a small photo.
      if (parts[2] === 'car') return send(res, 200, await ai.car(body));
      if (parts[2] === 'part-name') return send(res, 200, await ai.partName(body));
      // v1.33: a line's description, its spelling put right.
      if (parts[2] === 'detail') return send(res, 200, await ai.detail(body));
      // v1.106: a job's lines looked at before the customer sees them (doubles, mistakes); a supplier's words of a part for its description.
      if (parts[2] === 'line-check') return send(res, 200, await ai.lineCheck(body));
      if (parts[2] === 'detail-auto') return send(res, 200, await ai.detailAuto(body));
      // v1.107: expenses saved with no category — sorted into the garage's categories, or a new one named.
      if (parts[2] === 'expense-cats') return send(res, 200, await ai.expenseCats(body));
      // v1.104: the fault codes of one scanner session, explained — only the session a person opened.
      if (parts[2] === 'dtc') return send(res, 200, await ai.dtc(body));
      // v1.105: a scanner session as a whole — asked once its codes are explained, kept by its input and language.
      if (parts[2] === 'diag-summary') return send(res, 200, await ai.diagSummary(body));
      // v1.46: a visit's work in the customer's words, for the page of their car (client.mjs).
      if (parts[2] === 'story') return send(res, 200, await ai.story(body));
      // v0.86: the labour line said by the parts; a supplier's answer; who chats are.
      if (parts[2] === 'labour') return send(res, 200, await ai.labour(body));
      // v1.76: the services a job's lines need after them (an alignment, a skimming, the AC's gas) — for lines the app's rules did not know.
      if (parts[2] === 'follow') return send(res, 200, await ai.follow(body));
      if (parts[2] === 'labour-price') return send(res, 200, await ai.labourPrice(body));
      // v1.130: how long a job's work takes on this car — a range.
      if (parts[2] === 'labour-time') return send(res, 200, await ai.labourTime(body));
      if (parts[2] === 'reply') return send(res, 200, await ai.reply(body));
      // v1.10.2: where a supplier's words leave each part of a request — the queue of suppliers asked in turn.
      if (parts[2] === 'turn') return send(res, 200, await ai.turn(body));
      // v1.49 (AI audit, package 2): a customer's answer to the estimate the rules could not read.
      if (parts[2] === 'answer') return send(res, 200, await ai.answer(body));
      if (parts[2] === 'my-reply') {
        if (!myReply) throw httpError(503, 'whatsapp is off');
        return send(res, 200, await myReply.write(body));
      }
      if (parts[2] === 'roles') return send(res, 200, await ai.roles(body));
      // v1.64: the manager's things to do off the new messages of a few chats (work and personal).
      if (parts[2] === 'todo') return send(res, 200, await ai.todo(body));
      if (parts[2] === 'zam') return send(res, 200, await ai.zam(body));
      // v1.47: the suppliers a job's request goes to first — the rules' list weighed by the AI.
      if (parts[2] === 'suppliers') return send(res, 200, await ai.suppliers(body));
      // v0.90: a customer's request in WhatsApp — the car and what is asked.
      if (parts[2] === 'request') return send(res, 200, await ai.request(body));
      // Audit 27/11: a message translated; a voice message (its bytes from the bridge on this computer) written down.
      if (parts[2] === 'translate') return send(res, 200, await ai.translate(body));
      // Audit 27/11: the job's lines dictated — the recording comes from the device itself.
      if (parts[2] === 'lines') return send(res, 200, await ai.voiceLines(body));
      // v1.58.2: the manager's recording as a well-written message for the chat's field.
      if (parts[2] === 'dictate') return send(res, 200, await ai.dictate(body));
      // v1.55: the customer's complaint said aloud (or typed in Russian) — written for the job card in English.
      if (parts[2] === 'complaint') return send(res, 200, await ai.complaint(body));
      // Audit 27/11: a supplier's prices in a picture; a customer's payment proof — the picture from the bridge too.
      // v1.12: the work group's talk — whose job it is; its photos fetched here (from the bridge), small
      // v1.14: a customer's chat — the same, with its customer's jobs only
      if (parts[2] === 'group' || parts[2] === 'client') {
        const images = [];
        // v1.14: each photo as the app gives it — `{ id, label }` (its message, its short id in the lines; until v1.14 the
        // object was taken for an id, and no photo ever reached the AI) or a bare id
        for (const p of (Array.isArray(body.photos) ? body.photos : []).slice(0, 8)) {
          const id = typeof p === 'string' ? p : String(p?.id ?? '');
          const label = typeof p === 'string' ? '' : String(p?.label ?? '').slice(0, 12);
          if (!id) continue;
          try {
            const m = await wa?.mediaBytes?.(id);
            if (m && /^image\/(jpeg|png|webp)$/.test(m.type)) images.push({ type: m.type, data: m.bytes.toString('base64'), label });
          } catch {
            // a photo no longer on WhatsApp's servers: its caption speaks for it
          }
        }
        return send(res, 200, await (parts[2] === 'client' ? ai.client({ ...body, images }) : ai.group({ ...body, images })));
      }
      // v1.80 (notes #57, #58): the work group's oil photos, the wash's photos with their price — the photos from the bridge.
      if (parts[2] === 'group-photos') {
        if (!wa?.mediaBytes) throw httpError(503, 'whatsapp is off');
        const pieces = (Array.isArray(body.pieces) ? body.pieces : []).slice(0, 6);
        const images = [];
        for (const p of pieces) {
          const id = String(p?.photo ?? '');
          if (!id) continue;
          try {
            const m = await wa.mediaBytes(id);
            if (m && /^image\/(jpeg|png|webp)$/.test(m.type)) images.push({ type: m.type, data: m.bytes.toString('base64'), label: String(p?.key ?? '').slice(0, 6) });
          } catch {
            // a photo no longer on WhatsApp's servers: not asked about
          }
        }
        return send(res, 200, await ai.groupPhotos({ kind: body.kind === 'wash' ? 'wash' : 'oil', pieces, images }));
      }
      if (parts[2] === 'picture' || parts[2] === 'payment') {
        if (!wa?.mediaBytes) throw httpError(503, 'whatsapp is off');
        const m = await wa.mediaBytes(String(body.id ?? ''));
        const image = { type: m.type, data: m.bytes.toString('base64') };
        return send(res, 200, parts[2] === 'picture' ? await ai.pictureText({ image }) : await ai.payment({ image }));
      }
      if (parts[2] === 'voice') {
        if (!wa?.mediaBytes) throw httpError(503, 'whatsapp is off');
        const id = String(body.id ?? '');
        // v1.86 (the AI audit Т1, Т2): only what the reader needs (`need`), and the memory by the message's id — its sound fetched from
        // WhatsApp only when it is not heard yet
        const load = async () => {
          const m = await wa.mediaBytes(id);
          return { type: m.type, data: m.bytes.toString('base64') };
        };
        return send(res, 200, await ai.voice({ id, load, need: body.need, to: body.to === 'en' ? 'en' : 'ru' }));
      }
    }
  }

  return async function api(req, res) {
    const origin = req.headers.origin;
    const allowed = origin && config.origins.includes(origin);
    const cors = allowed
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Size, X-Sync, X-Path',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
          // v1.89: kept as long as a browser keeps it (Chrome — 2 h, Safari — less): `/api/via` is asked about once.
          'Access-Control-Max-Age': '7200',
          'Access-Control-Expose-Headers': 'X-Via-Ok',
          Vary: 'Origin',
        }
      : {};
    // A customer's page of their car (v1.46, client.mjs): open to any page that has the link's id — the id is the permission.
    if (clientPages && req.url.startsWith('/api/c/')) return pageRoute(req, res);
    // The owner's app (v1.109, owner.mjs): the same, by the owner's link.
    if (owner && req.url.split('?')[0] === '/api/o') return ownerRoute(req, res);
    // The mechanic's page (v1.133, parts.mjs): by his link and his PIN.
    if (mechanics && req.url.split('?')[0] === '/api/m') return mechanicRoute(req, res);
    if (req.method === 'OPTIONS') {
      // The app on this same computer asks it straight (v0.42.3, Chrome's Private / Local Network Access).
      const near = allowed && req.headers['access-control-request-private-network'] ? { 'Access-Control-Allow-Private-Network': 'true' } : {};
      res.writeHead(allowed ? 204 : 403, { ...cors, ...near });
      return res.end();
    }
    for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
    // v1.89: this server takes `/api/via` — the app's calls come there from now on (an older server never says so).
    res.setHeader('X-Via-Ok', '1');
    if (req.url.split('?')[0] === VIA) {
      const real = viaPath(req.headers['x-path']);
      if (!real) return send(res, 400, { ok: false, error: 'bad X-Path' });
      req.url = real;
      req.via = true;
    }
    const url = new URL(req.url, 'http://local');
    const parts = url.pathname.split('/').filter(Boolean);
    try {
      // The address the phone uses (seen once it comes through the tunnel): shown on this computer's page.
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (host && !/^(localhost|127\.|\[::1\])/.test(String(host))) onSeen?.(String(host));

      if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true, app: 'mygarage-server', version: VERSION });

      if ((req.method === 'GET' || req.method === 'HEAD') && parts[0] === 'api' && parts[1] === 'media' && parts.length === 4 && url.searchParams.has('k')) {
        const [, , id, variant] = parts;
        if (!ID.test(id) || !VARIANTS.has(variant)) throw httpError(400, 'bad media address');
        if (!store.mediaDevice(url.searchParams.get('d'), url.searchParams.get('k'))) throw httpError(401, 'not paired');
        const f = store.file(id, variant);
        if (!f) throw httpError(404, 'no such file');
        // The key is the permission (v0.42.3): any page may read it — the same answer, kept once by the browser, serves a
        // picture element and the app's own fetch alike.
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.removeHeader('Vary');
        return sendFile(req, res, f);
      }

      // WhatsApp (v0.78): a message's file, a chat's picture — for a picture or a video element, by the device's media key.
      if ((req.method === 'GET' || req.method === 'HEAD') && wa && parts[0] === 'api' && parts[1] === 'wa' && parts.length === 3 && (parts[2] === 'media' || parts[2] === 'avatar') && url.searchParams.has('k')) {
        if (!store.mediaDevice(url.searchParams.get('d'), url.searchParams.get('k'))) throw httpError(401, 'not paired');
        res.removeHeader('Vary');
        res.removeHeader('Access-Control-Allow-Origin');
        return await wa.file(req, res, { url, parts });
      }

      const modern = Number(req.headers['x-sync']) >= SYNC;
      if (req.method === 'POST' && url.pathname === '/api/pair') {
        if (!modern) throw httpError(426, UPDATE);
        const body = await readJson(req, 4096);
        pairing.take(String(body.code ?? ''));
        const d = store.addDevice(body.name, body.install);
        for (const old of d.was) events?.drop(old);
        log(`paired: ${body.name ?? 'device'} (${d.id})${d.rejoined ? ` — the same app again (was ${d.was.join(', ')})` : ''}`);
        relay?.paired(d.token);
        return send(res, 200, { token: d.token, deviceId: d.id, mediaKey: store.mediaKey(d.id), relay: relay?.info(), rejoined: d.rejoined, main: store.mainDevice(), ...store.counts() });
      }

      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const device = store.deviceOf(token);
      if (!device) throw httpError(401, 'not paired');

      if (req.method === 'GET' && url.pathname === '/api/status') return send(res, 200, { ok: true, version: VERSION, device: device.name, mediaKey: store.mediaKey(device.id), relay: relay?.info(), main: store.mainDevice(), ...store.counts() });

      // MyGarage Scanner Sync (v1.102): the LAUNCH tablet — a paired device that only sends diagnostics.
      if (req.method === 'POST' && url.pathname === '/api/diagnostics/batch') return send(res, 200, scanner.batch(device, await readJson(req, 8 * 1024 * 1024)));
      if (req.method === 'POST' && url.pathname === '/api/scanners/heartbeat') return send(res, 200, scanner.heartbeat(device, await readJson(req, 16 * 1024)));
      if (req.method === 'GET' && url.pathname === '/api/scanners/status') return send(res, 200, { ...scanner.status(device), version: VERSION });

      // The main device's data becomes the garage's: only it may do this (or any device, while there is none).
      if (req.method === 'POST' && url.pathname === '/api/sync/replace') {
        if (!modern) throw httpError(426, UPDATE);
        const main = store.mainDevice();
        if (main && main.id !== device.id) throw httpError(409, `the main device is ${main.name}`);
        const body = await readJson(req);
        const r = store.replace(device.id, body.keys, body.counters);
        events?.changed(r.rev, device.id);
        log(`main device: ${device.name} (${device.id}); ${r.removed} records it did not have deleted`);
        return send(res, 200, { ok: true, ...r });
      }

      // The garage's AI (v0.48, ai.mjs): this computer asks Gemini with its own key — the device never has the key.
      // v1.86 (the AI audit С8): the device gone before its answer (it gave up waiting, the app closed) — the question is stopped
      // (ai.mjs `withAsker`: its models are aborted, nothing more is paid for it).
      if (parts[0] === 'api' && parts[1] === 'ai' && parts.length === 3) {
        const left = new AbortController();
        res.on('close', () => {
          if (!res.writableEnded) left.abort();
        });
        // how long the device waits (`?wait=` ms, an app since v1.86): the answer comes before it gives up, or the question is stopped —
        // never paid for after nobody waits (its sending and the tunnel — the rest)
        const wait = Number(url.searchParams.get('wait')) || 0;
        const signal = wait >= 10_000 ? AbortSignal.any([left.signal, AbortSignal.timeout(Math.round(wait * 0.9 - 3000))]) : left.signal;
        await withAsker(signal, () => aiRoute(req, res, url, parts, device));
        if (res.headersSent || res.writableEnded) return;
      }
      // A customer's page of their car (v1.46, client.mjs): the link secret, a page left or turned off.
      // The owner's link (v1.109, owner.mjs), as the manager sees it: made, sent, turned off; his phones.
      if (owner && url.pathname === '/api/owner') {
        if (req.method === 'GET') return send(res, 200, owner.state());
        if (req.method === 'POST') return send(res, 200, owner.manage(await readJson(req, 4096)));
      }
      if (clientPages && parts[0] === 'api' && parts[1] === 'client' && parts.length === 3) {
        if (req.method === 'GET' && parts[2] === 'info') return send(res, 200, { ok: true, g: clientPages.secret(), c: clientPages.code() });
        if (req.method === 'POST' && parts[2] === 'page') return send(res, 200, clientPages.put(await readJson(req, 3 * 1024 * 1024)));
        if (req.method === 'POST' && parts[2] === 'off') return send(res, 200, clientPages.off(await readJson(req, 4096)));
      }

      // The parts' confirmations (v1.133, parts.mjs): what the manager asks and does of them.
      if (mechanics && req.method === 'POST' && url.pathname === '/api/parts') return send(res, 200, await mechanics.device(await readJson(req, 256 * 1024), device));

      // Notifications (v0.74, push.mjs): the device's subscription, the plan the app made, a test.
      if (parts[0] === 'api' && parts[1] === 'push' && parts.length === 3 && push) {
        if (req.method === 'GET' && parts[2] === 'key') return send(res, 200, { ok: true, key: push.publicKey(), subscribed: push.subscribed(device.id), v: push.version });
        if (req.method === 'POST') {
          const body = await readJson(req, 2 * 1024 * 1024);
          if (parts[2] === 'subscribe') {
            push.subscribe(device.id, body.subscription);
            log(`push: ${device.name} takes notifications`);
            return send(res, 200, { ok: true });
          }
          if (parts[2] === 'unsubscribe') return send(res, 200, { ok: true, was: push.unsubscribe(device.id) });
          if (parts[2] === 'plan') return send(res, 200, { ok: true, ...push.setPlan(body.plan) });
          if (parts[2] === 'news') return send(res, 200, await push.news(device.id, body, { except: !!body.except }));
          if (parts[2] === 'test') {
            const r = await push.test(device.id, body);
            return send(res, 200, { ok: r.ok, status: r.status, gone: r.gone, error: r.error || undefined });
          }
        }
      }

      // The garage's WhatsApp (v0.78, whatsapp.mjs): asked of the bridge on this computer — the device never talks to it.
      if (wa && parts[0] === 'api' && parts[1] === 'wa' && (await wa.api(req, res, { url, parts, send, readJson, device }))) return;

      // v0.98: one piece of work for one device (a request in WhatsApp made a job by whichever device saw it first).
      // v1.86 (the AI audit Н6, Н7): its own table; a device whose AI did not answer lets it go (`/api/claim/release`) — the next pass
      // of any device takes it (`max` — how many tries a piece of work is worth; past them nobody takes it: `spent`).
      if (req.method === 'POST' && (url.pathname === '/api/claim' || url.pathname === '/api/claim/release')) {
        const body = await readJson(req, 4096);
        const key = String(body.key ?? '').slice(0, 160);
        if (!key) throw httpError(400, 'no key');
        if (url.pathname === '/api/claim/release') return send(res, 200, { ok: true, released: store.claimRelease(key, device.id, { tried: body.tried !== false }) });
        const max = Math.max(0, Math.min(20, Math.round(Number(body.max) || 0)));
        const lease = Math.max(0, Math.min(86_400_000, Math.round(Number(body.lease) || 0)));
        const r = store.claim(key, device.id, { max, lease });
        if (r.spent) log(`claim: ${key.split(':')[0]} given up after ${max} tries`);
        return send(res, 200, { ok: true, ...r });
      }
      if (req.method === 'POST' && url.pathname === '/api/forget') {
        push?.unsubscribe(device.id);
        store.revoke(device.id);
        events?.drop(device.id);
        log(`left: ${device.name} (${device.id})`);
        return send(res, 200, { ok: true });
      }

      if (req.method === 'POST' && url.pathname === '/api/sync/push') {
        if (!modern) throw httpError(426, UPDATE);
        const body = await readJson(req);
        const rev = store.push(device.id, body.changes);
        // The other devices are told at once: they take it now, not at the minute's check.
        if (body.changes.length) events?.changed(rev, device.id);
        return send(res, 200, { ok: true, rev, n: body.changes.length });
      }

      if (req.method === 'POST' && url.pathname === '/api/sync/numbers') {
        if (!modern) throw httpError(426, UPDATE);
        const before = store.lastRev();
        const numbers = store.reserveNumbers(device.id, 3);
        // The counter moved past them: the other devices take it now, not at the minute's check.
        if (store.lastRev() !== before) events?.changed(store.lastRev(), device.id);
        return send(res, 200, { ok: true, numbers });
      }

      if (req.method === 'GET' && url.pathname === '/api/sync/events' && events) {
        events.open(req, res, device.id, store.lastRev());
        return;
      }
      // The same, asked for (v0.88): a Cloudflare quick tunnel does not pass a stream on (events.mjs).
      if (req.method === 'GET' && url.pathname === '/api/sync/poll' && events) {
        events.poll(res, device.id, store.lastRev(), { after: url.searchParams.get('after'), boot: url.searchParams.get('boot') }, (body) => send(res, 200, body));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/sync/pull') {
        return send(res, 200, { ...store.pull(device.id, url.searchParams.get('since'), url.searchParams.get('limit'), url.searchParams.get('own') === '1'), main: store.mainDevice(), mediaKey: store.mediaKey(device.id), relay: relay?.info() });
      }

      if (parts[0] === 'api' && parts[1] === 'media' && parts.length === 4) {
        const [, , id, variant] = parts;
        if (!ID.test(id) || !VARIANTS.has(variant)) throw httpError(400, 'bad media address');
        if (req.method === 'PUT' && url.searchParams.has('at')) return await putPart(req, res, url, id, variant);
        if (req.method === 'PUT') {
          const type = String(req.headers['content-type'] || 'application/octet-stream').slice(0, 100);
          const expected = Number(req.headers['x-size']);
          const tmp = path.join(store.dataDir, DIRS.tmp, `${id}.${variant}.${crypto.randomBytes(4).toString('hex')}`);
          const h = crypto.createHash('sha256');
          let size = 0;
          try {
            await pipeline(
              req,
              async function* (source) {
                for await (const chunk of source) {
                  size += chunk.length;
                  if (size > config.maxFileBytes) throw httpError(413, 'file too large');
                  h.update(chunk);
                  yield chunk;
                }
              },
              fs.createWriteStream(tmp),
            );
            if (Number.isFinite(expected) && expected !== size) throw httpError(400, `size ${size} ≠ ${expected}`);
            const sha256 = h.digest('hex');
            const rel = store.keepFile(id, variant, type, tmp, size, sha256);
            // A photo sent without its card (an older app): this computer makes one.
            if (variant === 'blob' && /^image\/jpeg/.test(type) && !store.file(id, 'card')) cards?.later();
            return send(res, 200, { ok: true, size, sha256, path: rel });
          } finally {
            fs.rmSync(tmp, { force: true });
          }
        }
        if (req.method === 'GET' || req.method === 'HEAD') {
          const f = store.file(id, variant);
          if (!f) throw httpError(404, 'no such file');
          return sendFile(req, res, f);
        }
      }
      throw httpError(404, 'not found');
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) log(`error ${req.method} ${url.pathname}: ${e.stack || e.message}`);
      if (!res.headersSent) send(res, status, e.body?.code ? { ...e.body, error: e.message } : sayOf(e) ?? { ok: false, error: e.message });
      else res.destroy();
    }
  };
}
