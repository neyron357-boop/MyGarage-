import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/*
 * What the garage sends through WhatsApp by itself (v0.79): reports to the work group, a company's group, the boss and
 * the wash; parts requests to the suppliers the manager picked. The app hands each message over here once; this server
 * keeps it (one file each in `Служебное/whatsapp/outbox`) and sends it when WhatsApp is linked and answering — the app
 * may be closed by then, the phone offline, the server restarted in between: nothing is lost and nothing goes twice.
 *
 * An item: `{ key, chat | phone, parts: [{ text } | { media: id, caption, full?, voice?, round? } | { data, name, mime, caption, doc }], gap }`.
 * Its key is the app's own (`boss:invoice:<id>`, `ask:<job>:<supplier>:<n>`…): an item whose key was sent or is waiting
 * is not taken again (`sent.json`, kept 120 days). `media` — a photo the garage's server keeps (its card, else the
 * photo): a photo taken on the phone and not here yet is waited for (two hours), then the item goes without it.
 *
 * Unhurried, as a person would send (an unofficial client that floods is what WhatsApp bans): a pause after every
 * message, a longer one between chats (`gap`, the manager's setting for suppliers), never two items at once.
 *
 * Later (v0.91.7, task #76, the owner: «если нажать и удержать — окно с установкой таймера отправки, чтобы вставить время,
 * когда сообщение должно отправиться автоматически»): `after` — not before this moment (ms; up to a week ahead); the item
 * waits here, the app may be closed by then. Its three days to go count from that moment.
 *
 * In turn (v1.10, the owner: «чтобы отправка не сразу была, а по очередности… первому поставщику отправил заявку, приложение
 * ждёт где-то 20 минут, если поставщик не отвечает, следующему отправляют… если нет в наличии, то запрос уходит следующему»):
 * a step of a suppliers' queue has its time (`after`) and a gate — the steps before it (`gate.keys`, their numbers
 * `gate.phones`) and since when (`gate.since`). One of those suppliers wrote after that (heard as it comes, and asked of
 * WhatsApp at the step's time — a server restarted in between heard nothing): the step is held (`held`) — not sent by
 * itself; the app reads what was said (prices, «not available», «checking») and updates it (`update`: its parts, its time,
 * a new gate) or drops it. Nobody wrote: it goes at its time — the next supplier is asked.
 *
 * v1.10.3 (the owner: «автоотправка по очередям нормально не работает… нажимаю Next — не отправляет… важная система»): a held
 * step waited for an open app — a phone in a pocket stopped the queue. This server decides it itself now (`judge`): the chat
 * of the supplier that wrote, since its request, read and asked of the garage's AI (`think`, ai.mjs `turn`) — «no» to all
 * of the step's parts: it goes now, the steps after it timed from now; «checking» or a question: its time again from that
 * word; «has» (a price, «available»): held for the manager; nothing about the parts: its time as it was. No AI — «not
 * available» in so many words (`NA_WORDS`) still lets it go. The app's own decision, when it comes, changes it as before.
 *
 * Not after (v1.124, the customers' reminders put on «Авто»): `until` — «tomorrow at ten» handed over at five and this computer switched
 * off till the morning is not said on the very day: past it the item is `expired`, WhatsApp here or not. Its time changed by a person —
 * no such end any more.
 *
 * An answer (v1.120, placeAsk.mjs: the garage's location a person asked for): `reply` — before whatever else waits, and the chat
 * stays unread (his other words are still the manager's to read). A part may be a place: `{ place: { lat, lng, name, address, url } }`.
 */

const DAY = 24 * 60 * 60_000;
/** An answer (v1.120) not gone in this long is no answer any more: said «не ушло», not sent late. */
const REPLY_LIFE = 60 * 60_000;
const KEY = /^[A-Za-z0-9:._@-]{3,200}$/;
const CHAT = /^[0-9A-Za-z._-]{3,80}@(c\.us|g\.us|lid)$/;
const MAX_ITEM = 24 * 1024 * 1024;
/** A stored file sent by its id (v1.19.3): WhatsApp Web takes it whole through the page — no more than this. */
export const MAX_MEDIA = 64 * 1024 * 1024;
/** A file's ending by its type (WhatsApp shows the name of a document). */
export const extOf = (mime) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'application/pdf': 'pdf' })[String(mime).split(';')[0]] ?? 'bin';

const httpError = (status, message) => Object.assign(new Error(message), { status });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a, b) => a + Math.random() * (b - a);

/** An item as the app hands it over: checked, nothing else kept. */
/** A queue step's gate (v1.10): the steps before it, their numbers, since when a word of theirs holds it; v1.10.3 — a supplier's time (minutes). */
function cleanGate(g) {
  if (!g || typeof g !== 'object') return undefined;
  const keys = (Array.isArray(g.keys) ? g.keys : []).map(String).filter((k) => KEY.test(k)).slice(0, 15);
  const phones = (Array.isArray(g.phones) ? g.phones : []).map((p) => String(p).replace(/\D/g, '')).filter((p) => p.length >= 8 && p.length <= 15).slice(0, 15);
  const since = Number(g.since) || 0;
  if ((!keys.length && !phones.length) || !Number.isFinite(since) || since <= 0) return undefined;
  const min = Math.round(Number(g.min) || 0);
  return { keys, phones, since, ...(min >= 1 && min <= 240 ? { min } : {}) };
}

/** «Not available», as suppliers here write it (v1.10.3: the server's own word, when the AI cannot say). */
export const NA_WORDS = /^\s*(?:S:\s*)?no\.?\s*$|\b(n\/?a|not\s*(?:available|avail|in\s*stock|have|found)|do\s*n[o']?t\s*have|dont\s*have|no\s*(?:have|stock|available)|out\s*of\s*stock|sor+y|finished)\b|ما\s*في|مافي|لا\s*يوجد|غير\s*متو?فر|ما\s*عند(?:نا|ي)/i;

/** A request's parts and car, out of its own words («*Toyota Camry 2018*», «1. FRONT BRAKE PADS (04465-…) × 2»). */
export function requestOf(text) {
  const t = String(text ?? '');
  const car = (t.match(/^\*([^*\n]+)\*/m) ?? [])[1]?.trim() ?? '';
  const parts = t
    .split('\n')
    .map((l) => l.match(/^\s*\d+\.\s+(.+)$/)?.[1])
    .filter(Boolean)
    .map((l) => l.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s*[×x]\s*\d+\s*$/i, '').trim());
  return { car, parts };
}

export function cleanItem(x) {
  if (!x || typeof x !== 'object') throw httpError(400, 'bad item');
  const key = String(x.key ?? '');
  if (!KEY.test(key)) throw httpError(400, 'bad key');
  const chat = x.chat ? String(x.chat) : '';
  const phone = String(x.phone ?? '').replace(/\D/g, '');
  if (chat && !CHAT.test(chat)) throw httpError(400, 'bad chat');
  if (!chat && (phone.length < 8 || phone.length > 15)) throw httpError(400, 'no chat');
  if (!Array.isArray(x.parts) || !x.parts.length || x.parts.length > 12) throw httpError(400, 'bad parts');
  const parts = x.parts.map((p) => {
    if (typeof p?.text === 'string') {
      const text = p.text.trim();
      if (!text || text.length > 20_000) throw httpError(400, 'bad text');
      return { text };
    }
    const caption = typeof p?.caption === 'string' ? p.caption.slice(0, 4000) : undefined;
    // v1.19.3: `full` — the file as it was taken (a note's photo or video forwarded), not its card; `voice` — a recording as
    // WhatsApp's own voice message; #83: `round` — a circle as WhatsApp's own round video message
    if (typeof p?.media === 'string' && /^[A-Za-z0-9._-]{1,120}$/.test(p.media))
      return { media: p.media, caption, fallback: typeof p.fallback === 'string' ? p.fallback.slice(0, 4000) : undefined, ...(p.full ? { full: true } : {}), ...(p.voice ? { voice: true } : {}), ...(p.round ? { round: true } : {}) };
    if (typeof p?.data === 'string' && p.data.length) {
      const mime = String(p.mime || 'application/octet-stream').split(';')[0].slice(0, 100);
      const name = String(p.name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180);
      return { data: p.data, mime, name, caption, doc: !!p.doc };
    }
    if (p?.place && typeof p.place === 'object') {
      const lat = Number(p.place.lat);
      const lng = Number(p.place.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw httpError(400, 'bad place');
      const word = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
      return { place: { lat, lng, name: word(p.place.name, 200), address: word(p.place.address, 400), url: word(p.place.url, 1000) } };
    }
    throw httpError(400, 'bad part');
  });
  const size = parts.reduce((n, p) => n + (p.data?.length ?? 0), 0);
  if (size > MAX_ITEM) throw httpError(413, 'item too large');
  const gap = Math.min(120, Math.max(0, Number(x.gap) || 0));
  const title = typeof x.title === 'string' ? x.title.slice(0, 120) : '';
  const after = Number(x.after) || 0;
  if (after && (!Number.isFinite(after) || after > Date.now() + 7 * DAY)) throw httpError(400, 'bad time');
  const until = Number(x.until) || 0;
  if (until && !Number.isFinite(until)) throw httpError(400, 'bad time');
  const gate = cleanGate(x.gate);
  // v1.133: the job's lines an order to a shop is for (parts.mjs `mayOrder`)
  const items = Array.isArray(x.items) && key.startsWith('buy:') ? x.items.filter((i) => typeof i === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(i)).slice(0, 200) : [];
  return { key, chat, phone, parts, gap, title, ...(items.length ? { items } : {}), ...(after > Date.now() ? { after } : {}), ...(until ? { until } : {}), ...(gate ? { gate } : {}), ...(x.reply ? { reply: true } : {}) };
}

export function createOutbox({ may, dir, store, bridge, ready, tell = () => {}, log = () => {}, now = () => Date.now(), pace = { message: [1200, 2200], chats: [4000, 8000] }, waitMedia = 2 * 60 * 60_000, think = null }) {
  fs.mkdirSync(dir, { recursive: true });
  const sentFile = path.join(dir, 'sent.json');
  const fileOf = (key) => path.join(dir, `${crypto.createHash('sha1').update(key).digest('hex')}.json`);
  const read = (file) => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  };
  let sent = read(sentFile) ?? {};
  const keepSent = () => {
    const old = now() - 120 * DAY;
    for (const [k, v] of Object.entries(sent)) if (!v || v.at < old) delete sent[k];
    fs.writeFileSync(sentFile, JSON.stringify(sent));
  };
  const save = (item) => {
    const tmp = `${fileOf(item.key)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(item));
    fs.renameSync(tmp, fileOf(item.key));
  };
  const items = () =>
    fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'sent.json')
      .map((f) => read(path.join(dir, f)))
      .filter(Boolean)
      .sort((a, b) => a.at - b.at);

  /** What an item is now, for the app (no message's words beyond its title). */
  const face = (it) => ({ key: it.key, state: it.state, at: it.at, after: it.after || undefined, ...(it.until ? { until: it.until } : {}), title: it.title, chat: it.chat || undefined, error: it.error || undefined, tries: it.tries || 0, parts: it.parts.length, done: it.done || 0, ...(it.heard ? { heard: it.heard } : {}), ...(it.heardFrom ? { heardFrom: it.heardFrom } : {}), ...(it.gate ? { gated: true } : {}) });

  function put(raw, by) {
    const x = cleanItem(raw);
    if (sent[x.key]) return { key: x.key, state: 'sent', at: sent[x.key].at };
    const have = read(fileOf(x.key));
    // Failed or taken off, then asked again (v1.18.7, stress audit 30/11, Е2: the same key was answered «failed» and nothing
    // went — the app said «sent»): queued anew.
    if (have && have.state !== 'failed' && have.state !== 'dropped') return { key: x.key, state: have.state, at: have.at };
    // v1.133: an order to a shop with a part nobody has confirmed is not taken (parts.mjs `mayOrder`).
    const stop = may?.(x);
    // (said as «failed» with its reason, not thrown: a batch after a lost connection would never go because of one of it)
    if (stop) {
      const no = { ...x, at: now(), state: 'failed', error: stop, tries: 0, done: 0, next: 0, by: by || '' };
      save(no);
      tell({ t: 'outbox', item: face(no) });
      return { key: no.key, state: 'failed', at: no.at, error: stop };
    }
    const item = { ...x, at: now(), state: 'queued', tries: 0, done: 0, next: x.after || 0, by: by || '' };
    save(item);
    tell({ t: 'outbox', item: face(item) });
    return { key: item.key, state: 'queued', at: item.at, ...(item.after ? { after: item.after } : {}) };
  }

  function list(keys) {
    const all = items();
    if (keys?.length) {
      const by = new Map(all.map((it) => [it.key, it]));
      return keys.map((k) => (by.has(k) ? face(by.get(k)) : sent[k] ? { key: k, state: 'sent', at: sent[k].at, chat: sent[k].chat } : { key: k, state: 'none' }));
    }
    const recent = Object.entries(sent)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 40)
      .map(([k, v]) => ({ key: k, state: 'sent', at: v.at, title: v.title, chat: v.chat }));
    return [...all.map(face), ...recent];
  }

  function retry(key) {
    const it = read(fileOf(String(key)));
    if (!it) throw httpError(404, 'no such item');
    // («tomorrow at ten» whose day has passed is not sent, whoever taps)
    if (it.until && now() > it.until) return face(it);
    Object.assign(it, { state: 'queued', tries: 0, next: it.after && it.after > now() ? it.after : 0, error: '' });
    save(it);
    tell({ t: 'outbox', item: face(it) });
    return face(it);
  }

  /* ---------- In turn (v1.10) ---------- */

  /** The chats a gate looks at: the chats the steps before went to (as WhatsApp named them), and their numbers. */
  const gateChats = (g) => [...new Set([...(g.keys ?? []).map((k) => sent[k]?.chat).filter(Boolean), ...(g.phones ?? []).map((p) => `${p}@c.us`)])];

  /** Held: who wrote (a number's digits or a chat — the app moves only the current supplier's time by its word). */
  function hold(it, t, who) {
    it.state = 'held';
    it.heard = t;
    it.heardFrom = who || undefined;
    delete it.decided;
    save(it);
    log(`outbox: ${it.key} held — a supplier before it wrote`);
    tell({ t: 'outbox', item: face(it) });
    // v1.10.3: decided here, not waiting for an open app
    void judge(it.key).catch((e) => log(`outbox: ${it.key} not judged — ${e?.message ?? e}`));
  }

  /**
   * The steps of a queue after the one at `pos` (its batch: «ask:<job>:<batch>:»; a step's place — how many steps its gate
   * names), waiting — timed from `from`, a supplier's time apart, in their order. One held stays held.
   */
  function retime(key, pos, from, min) {
    const batch = batchOf(key);
    let at = from;
    const later = items()
      .filter((y) => y.key !== key && y.key.startsWith(batch) && (y.state === 'queued' || y.state === 'held') && placeOf(y) > pos)
      .sort((a, b) => placeOf(a) - placeOf(b));
    for (const x of later) {
      at += min * 60_000;
      if (x.state === 'held') continue;
      x.after = at;
      x.next = at;
      save(x);
      tell({ t: 'outbox', item: face(x) });
    }
  }

  /** A queue's steps share «ask:<job>:<batch>:»; a step's place — how many steps come before it. */
  const batchOf = (key) => key.split(':').slice(0, 3).join(':') + ':';
  const placeOf = (y) => y.gate?.keys?.length ?? y.place ?? 0;

  /** The steps being decided now — asked again, the same deciding is waited for. */
  const judging = new Map();
  /**
   * v1.10.3: a held step decided by this server — the supplier that wrote, its chat since its request, the AI's word on each
   * of this step's parts (no AI: «not available» in so many words). Not decided (nothing read, «has») — held for the app and
   * the manager.
   */
  function judge(key) {
    if (judging.has(key)) return judging.get(key);
    const p = judgeNow(key).finally(() => judging.delete(key));
    judging.set(key, p);
    return p;
  }

  async function judgeNow(key) {
    {
      const it = read(fileOf(key));
      // held by the manager's app (a late price) or for a part a supplier has — theirs to decide
      if (!it || it.state !== 'held' || !it.gate || it.decided === 'has' || it.decided === 'manager') return;
      // only the next one in the queue is decided; one after it waits for its own time again
      const pos = placeOf(it);
      const before = items().some((y) => y.key !== key && y.key.startsWith(batchOf(key)) && (y.state === 'queued' || y.state === 'held') && placeOf(y) < pos);
      if (before) {
        Object.assign(it, { state: 'queued', next: it.after || 0, gate: { ...it.gate, since: it.heard || now() } });
        delete it.heard;
        delete it.heardFrom;
        save(it);
        tell({ t: 'outbox', item: face(it) });
        return;
      }
      const { car, parts } = requestOf(it.parts.find((p) => p.text)?.text);
      if (!parts.length) return;
      // the supplier that wrote: its step (the keys and the numbers go in the queue's order), its chat, when it was asked
      const who = String(it.heardFrom || '');
      const g = it.gate;
      let i = g.phones.findIndex((p) => p && (p === who || who.split('@')[0] === p));
      if (i < 0) i = g.keys.findIndex((k) => sent[k]?.chat && sent[k].chat === who);
      if (i < 0) return;
      const k = g.keys[i];
      const chat = sent[k]?.chat || (g.phones[i] ? `${g.phones[i]}@c.us` : '');
      const since = sent[k]?.at || g.since;
      if (!chat) return;
      const r = await bridge.json(`/messages?chat=${encodeURIComponent(chat)}&limit=30`);
      const msgs = (r?.messages ?? []).filter((m) => m.t >= since - 60_000).sort((a, b) => a.t - b.t);
      const talk = msgs.slice(-12).map((m) => `${m.me ? 'G' : 'S'}: ${String(m.text || `[${m.type || 'message'}]`).replace(/\s+/g, ' ').trim().slice(0, 300)}`);
      const theirs = talk.filter((t) => t.startsWith('S:'));
      if (!theirs.length) return;
      let states;
      try {
        const said = think ? await think({ car, parts, talk }) : null;
        if (said?.parts) states = parts.map((_, n) => said.parts.find((p) => p.n === n + 1)?.state ?? 'none');
      } catch {
        states = undefined;
      }
      // no AI: only «not available» in so many words, every word of theirs
      if (!states && theirs.every((t) => NA_WORDS.test(t))) states = parts.map(() => 'no');
      if (!states) return;
      const now0 = read(fileOf(key));
      if (!now0 || now0.state !== 'held') return;
      const min = g.min || 20;
      const heardAt = now0.heard || now();
      // the one asked right before it (its turn now) — or one whose turn passed: its «no» changes nothing (v1.10.1), its «has» stops the queue
      const current = i === g.keys.length - 1;
      if (current && states.every((s) => s === 'no')) {
        // not available: the next one now, the ones after it from now
        Object.assign(now0, { state: 'queued', next: 0, error: '', decided: 'no', place: g.keys.length });
        delete now0.after;
        delete now0.gate;
        delete now0.heard;
        delete now0.heardFrom;
        save(now0);
        log(`outbox: ${key} released — the supplier before it has none`);
        tell({ t: 'outbox', item: face(now0) });
        retime(key, g.keys.length, now(), min);
      } else if (states.some((s) => s === 'has')) {
        now0.decided = 'has';
        save(now0);
        log(`outbox: ${key} held — the supplier before it has a part (the manager decides)`);
      } else {
        const busy = current && states.some((s) => s === 'checking' || s === 'question');
        const after = busy ? Math.max(heardAt + min * 60_000, now() + 60_000) : now0.after || 0;
        Object.assign(now0, { state: 'queued', next: after > now() ? after : 0, error: '', gate: { ...g, since: heardAt }, decided: busy ? 'wait' : 'none' });
        if (after > now()) now0.after = after;
        else delete now0.after;
        delete now0.heard;
        delete now0.heardFrom;
        save(now0);
        log(`outbox: ${key} back in the queue — ${busy ? 'the supplier before it is checking' : 'nothing about its parts'}`);
        tell({ t: 'outbox', item: face(now0) });
        if (busy) retime(key, g.keys.length, after, min);
      }
    }
  }

  /** A message from someone (not the garage): a step waiting on that supplier is held until the app says what next. */
  function heard({ chat = '', phone = '', t = 0 } = {}) {
    const digits = String(phone || (/@c\.us$/.test(chat) ? chat.split('@')[0] : '')).replace(/\D/g, '');
    for (const it of items()) {
      if (it.state !== 'queued' || !it.gate || !(t > it.gate.since)) continue;
      if ((digits && it.gate.phones.includes(digits)) || (chat && gateChats(it.gate).includes(chat))) hold(it, t, digits || chat);
    }
  }

  /** At a step's time: did one of the suppliers before it write since? Asked of WhatsApp (nothing heard over a restart). */
  async function spoke(g) {
    let last = 0;
    let who = '';
    for (const chat of gateChats(g)) {
      try {
        const r = await bridge.json(`/messages?chat=${encodeURIComponent(chat)}&limit=8`);
        for (const m of r?.messages ?? []) if (!m.me && m.t > g.since && m.t > last) (last = m.t), (who = chat);
      } catch (e) {
        // a chat WhatsApp does not have — nothing said there; anything else — not known now
        if (!(e?.status >= 400 && e?.status < 500)) throw e;
      }
    }
    return { t: last, who };
  }

  /**
   * A step changed by the app (v1.10): its parts (the request for what is still missing), its time (none — now), its gate;
   * held or waiting — waiting again; `hold` (v1.10.1, a late price — the manager decides) — held until changed again. Sent or
   * sending — refused.
   */
  function update(key, patch = {}) {
    const it = read(fileOf(String(key)));
    if (!it) throw httpError(404, 'no such item');
    if (it.state === 'sending') throw httpError(409, 'sending now');
    const x = cleanItem({ key: it.key, chat: it.chat, phone: it.phone, gap: it.gap, title: patch.title ?? it.title, parts: patch.parts ?? it.parts, after: 'after' in patch ? patch.after : it.after, gate: 'gate' in patch ? patch.gate : it.gate });
    const held = !!patch.hold;
    const next = { ...it, parts: x.parts, title: x.title, after: x.after, gate: x.gate, state: held ? 'held' : 'queued', next: x.after || 0, error: '', tries: 0, decided: held ? 'manager' : undefined };
    if (!held) delete next.decided;
    if (!next.after) delete next.after;
    // («Отправить сейчас» keeps its end — this computer may be off for the night; a time picked past it is the person's own)
    if (next.until && next.after > next.until) delete next.until;
    if (!next.gate) delete next.gate;
    if (held) next.heard ||= now();
    else {
      delete next.heard;
      delete next.heardFrom;
    }
    save(next);
    tell({ t: 'outbox', item: face(next) });
    return face(next);
  }

  function drop(key) {
    const file = fileOf(String(key));
    const it = read(file);
    if (!it) throw httpError(404, 'no such item');
    if (it.state === 'sending') throw httpError(409, 'sending now');
    fs.rmSync(file, { force: true });
    tell({ t: 'outbox', item: { key: it.key, state: 'dropped' } });
    return { key: it.key, state: 'dropped' };
  }

  /* ---------- Sending ---------- */

  let busy = false;
  /** Not before this moment: the pause after the last item. */
  let calm = 0;
  let lastChat = '';

  function fail(it, error, { final = false, wait = 0 } = {}) {
    it.error = String(error).slice(0, 200);
    if (final) it.state = 'failed';
    else {
      it.state = 'queued';
      it.next = now() + wait;
    }
    save(it);
    log(`outbox: ${it.key} ${it.state} — ${it.error}`);
    tell({ t: 'outbox', item: face(it) });
  }

  async function sendOne(it) {
    // Taken in time, but the part has been changed or refused while it waited: it does not go.
    const stop = !it.done && may?.(it);
    if (stop) return fail(it, stop, { final: true });
    let chat = it.chat;
    if (!chat) {
      const r = await bridge.json(`/number?phone=${it.phone}`);
      if (!r.ok || !r.chat) return fail(it, 'the number is not on WhatsApp', { final: true });
      chat = it.chat = r.chat;
      save(it);
    }
    // A pause before another chat: a person goes from one to the next.
    if (lastChat && lastChat !== chat) await sleep(Math.max(0, it.gap ? it.gap * 1000 * jitter(0.85, 1.25) : jitter(...pace.chats)));
    // An answer: the chat left unread, each part once (its own key — asked again after a silence, it is not sent twice).
    const how = (i) => (it.reply ? { unseen: true, key: `o:${crypto.createHash('sha1').update(`${it.key}:${i}`).digest('hex')}` } : {});
    for (let i = it.done || 0; i < it.parts.length; i++) {
      const p = it.parts[i];
      let r;
      if (p.text) r = await bridge.json('/send', { method: 'POST', body: { chat, text: p.text, ...how(i) } });
      else if (p.place) r = await bridge.json('/place', { method: 'POST', body: { chat, ...p.place, ...how(i) } });
      else if (p.media) {
        const f = p.full || p.voice ? store?.file(p.media, 'blob') : store?.file(p.media, 'card') || store?.file(p.media, 'blob');
        if (!f) {
          // The photo is still on the phone: waited for, then the item goes on without it (its words, if it has some).
          if (now() - it.at < waitMedia) return fail(it, 'waiting for the photo', { wait: 60_000 });
          if (p.caption || p.fallback) await bridge.json('/send', { method: 'POST', body: { chat, text: p.fallback || p.caption } });
        } else {
          // WhatsApp Web takes a file whole through the page: over 64 MB it is not sent from here (the phone's «Поделиться» does it)
          if ((f.size ?? fs.statSync(f.abs).size) > MAX_MEDIA) return fail(it, 'the file is too large for WhatsApp from the app', { final: true });
          const bytes = fs.readFileSync(f.abs);
          const mime = f.type || 'image/jpeg';
          await bridge.file({ chat, name: `${p.media}.${extOf(mime)}`, caption: p.caption, mime, bytes, voice: !!p.voice, round: !!p.round });
        }
      } else if (p.data) {
        r = await bridge.file({ chat, name: p.name, caption: p.caption, mime: p.mime, doc: p.doc, bytes: Buffer.from(p.data, 'base64'), ...how(i) });
      }
      // (what went, by its id: the app's «Отменить» takes it back)
      if (it.reply && r?.msg?.id) it.msgs = [...(it.msgs ?? []), r.msg.id];
      it.done = i + 1;
      save(it);
      lastChat = chat;
      if (i < it.parts.length - 1) await sleep(jitter(...pace.message));
    }
    fs.rmSync(fileOf(it.key), { force: true });
    const msgs = it.msgs?.length ? { msgs: it.msgs } : {};
    sent[it.key] = { at: now(), chat, title: it.title || undefined, ...msgs };
    keepSent();
    log(`outbox: ${it.key} sent (${it.parts.length})`);
    tell({ t: 'outbox', item: { key: it.key, state: 'sent', at: sent[it.key].at, chat, title: it.title, ...msgs } });
  }

  async function tick() {
    if (busy) return;
    for (const it of items()) if (it.state === 'queued' && it.until && now() > it.until) fail(it, 'expired', { final: true });
    if (!ready() || now() < calm) return;
    const due = items().filter((it) => it.state === 'queued' && (it.next || 0) <= now());
    // Waited three days and still not gone (WhatsApp unlinked meanwhile): said so, not sent late.
    for (const it of due) if (now() - Math.max(it.at, it.after || 0) > (it.reply ? REPLY_LIFE : 3 * DAY)) fail(it, 'expired', { final: true });
    // Held and never decided (no device opened in three days): not sent late.
    for (const it of items()) if (it.state === 'held' && now() - Math.max(it.at, it.after || 0, it.heard || 0) > 3 * DAY) fail(it, 'expired', { final: true });
    const it = due.find((x) => x.state === 'queued' && x.reply) ?? due.find((x) => x.state === 'queued');
    if (!it) return;
    // v1.10: a queue's step — one of the suppliers before it wrote: held, the app decides.
    if (it.gate) {
      busy = true;
      try {
        const said = await spoke(it.gate);
        if (said.t) return hold(it, said.t, said.who);
      } catch (e) {
        return fail(it, e?.message || 'later', { wait: 30_000 });
      } finally {
        busy = false;
      }
    }
    busy = true;
    it.state = 'sending';
    save(it);
    try {
      await sendOne(it);
    } catch (e) {
      const status = e?.status || 0;
      it.tries = (it.tries || 0) + 1;
      // Not ready, too many a minute, the network: later, without counting it as a try of the item.
      if (status === 409 || status === 503 || status === 429 || status === 0) {
        it.tries -= 1;
        fail(it, e.message || 'later', { wait: status === 429 ? 60_000 : 30_000 });
      } else if (status >= 400 && status < 500) fail(it, e.message, { final: true });
      else if (it.tries >= 6) fail(it, e.message || 'failed', { final: true });
      else fail(it, e.message || 'failed', { wait: 30_000 * it.tries });
    } finally {
      busy = false;
      calm = now() + jitter(...pace.message);
    }
  }

  // An item left «sending» by a server that stopped mid-way: queued again (it goes on from the part it reached).
  for (const it of items()) if (it.state === 'sending') save({ ...it, state: 'queued' });

  let timer = null;
  let judgeTimer = null;
  return {
    put,
    list,
    retry,
    drop,
    update,
    heard,
    judge,
    tick,
    /** An answer of this kind (`place:`) to a chat on its way, or gone since then (v1.120): not a second one. */
    answering(chat, kind, since) {
      return items().some((x) => x.key.startsWith(kind) && x.chat === chat && x.state !== 'failed') || Object.entries(sent).some(([k, v]) => k.startsWith(kind) && v.chat === chat && v.at >= since);
    },
    /** …and how many of them went since then (v1.124.2). */
    went(chat, kind, since) {
      return Object.entries(sent).filter(([k, v]) => k.startsWith(kind) && v.chat === chat && v.at >= since).length;
    },
    /** How many wait and how many did not go (this computer's page). */
    counts() {
      const all = items();
      return { queued: all.filter((x) => x.state !== 'failed').length, failed: all.filter((x) => x.state === 'failed').length, sent: Object.keys(sent).length };
    },
    start(ms = 3000) {
      timer ??= setInterval(() => void tick(), ms);
      timer.unref?.();
      // v1.10.3: steps held and not decided (a restart in between, the AI away) — looked at again every five minutes
      judgeTimer ??= setInterval(() => {
        if (!ready()) return;
        for (const it of items()) if (it.state === 'held' && it.gate && it.decided !== 'has') void judge(it.key).catch(() => undefined);
      }, 5 * 60_000);
      judgeTimer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = null;
      clearInterval(judgeTimer);
      judgeTimer = null;
    },
  };
}
