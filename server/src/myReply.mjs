import fs from 'node:fs';
import path from 'node:path';
import { DIRS, httpError } from './store.mjs';

/*
 * «Ответ как я» (v1.60, the owner 09/12: «добавить кнопку сформирования авто ответов в ватсапе, но чтобы очень умным был и чтобы
 * копировал мой стиль общения точь в точь… пройдись по чатам, анализируй мое общение, мои ответы и мой стиль, мой характер»).
 *
 * The manager taps the button in a chat; this server writes the reply HE would send — not an assistant's polite paragraph (the
 * v1.49 «Черновик ответа» was wiped by him 4 times of 4 and taken away in v1.56.7). How it copies him:
 *   - his portrait — how he writes and who he is, learnt from 9,100 of his messages in 399 chats (09/12/2026): Служебное/my-style.md,
 *     this computer only (his words and the garage's people are in it — never the repository, which is public);
 *   - his own earlier answers in this very chat (the language and the tone he keeps with this person);
 *   - his answers in chats like this one (customers, suppliers, his own people — the app says which), the closest to what was just
 *     said first: real examples read from WhatsApp Web through the bridge, held in this server's memory for half an hour — never
 *     written anywhere (the chat is never copied, v0.78);
 *   - the facts the app gives (the job, its lines, prices said, the requests to this supplier) — the only source of numbers.
 * A message the AI wrote with a number that neither the facts nor the chat hold (an invented time, a price) is dropped here.
 * Nothing is sent: the app shows the reply as his bubbles, and only his tap sends them.
 */

/** Our messages the app wrote, not he: the supplier's request, the estimate, the reports — not his manner. */
const APP_MADE = /[ʀɢᴀᴇᴍᴢᴋᴜɴ]{3}|price and availability|estimate for your|options for your|a reminder about the estimate|^💸|^🟢|^📊|^💳|^🧾|^📋|^✅ \*|\*expense\*|\*income\*|\*payment\*|job #\d|job no\. \d|INV-\d{4}-|CN-\d{4}-|^\*?(estimate|quotation|invoice)\b/iu;
export const appMade = (text) => APP_MADE.test(String(text ?? ''));

/** A message as a short line of the talk: its words, or what it is (`pic` — the label of its photo attached for the AI, v1.98). */
export function wordsOf(m, heard, pic) {
  const text = String(m.text ?? '').replace(/\s+/g, ' ').trim();
  const kind = m.type;
  if (kind === 'chat' || kind === 'text' || !kind) return text;
  if (kind === 'ptt' || kind === 'audio') return heard ? `[voice] ${heard}` : '[voice]';
  if (kind === 'image' || kind === 'album') return `[photo${pic ? ` ${pic}` : ''}]${text ? ` ${text}` : ''}`;
  if (kind === 'video') return text ? `[video] ${text}` : '[video]';
  if (kind === 'document') return `[document${m.file?.name ? ` ${String(m.file.name).slice(0, 60)}` : ''}]${text ? ` ${text}` : ''}`;
  if (kind === 'sticker') return '[sticker]';
  if (kind === 'location') return '[location]';
  if (kind === 'call_log') return '[call]';
  if (kind === 'vcard') return '[contact]';
  return '';
}
const SKIP = new Set(['revoked', 'protocol', 'notification_template', 'e2e_notification', 'gp2', 'ciphertext', 'pinned_message', 'reaction', 'unknown']);
const usable = (m) => m && !SKIP.has(m.type);

/**
 * His answers in a chat's history, as examples: what they said just before (their last 1–3 messages, within half a day) and what
 * he sent then (his next 1–4 messages, a few minutes apart) — only where he typed words himself (not the app's request or estimate).
 */
export function pairsOf(rows, chat = '') {
  const ms = (Array.isArray(rows) ? rows : []).filter(usable).sort((a, b) => a.t - b.t);
  const out = [];
  for (let i = 1; i < ms.length; i++) {
    if (!ms[i].me || ms[i - 1].me) continue;
    const theirs = [];
    for (let k = i - 1; k >= 0 && !ms[k].me && theirs.length < 3 && ms[i].t - ms[k].t < 12 * 3600_000; k--) theirs.unshift(wordsOf(ms[k]));
    const mine = [];
    for (let k = i; k < ms.length && ms[k].me && mine.length < 4 && (k === i || ms[k].t - ms[k - 1].t < 10 * 60_000); k++) {
      if (appMade(ms[k].text)) break;
      const w = wordsOf(ms[k]);
      if (w) mine.push(w.slice(0, 240));
    }
    const said = theirs.filter(Boolean);
    if (!said.length || !mine.some((w) => !w.startsWith('['))) continue;
    out.push({ chat, t: ms[i].t, theirs: said.map((w) => w.slice(0, 200)), mine });
  }
  return out;
}

const fold = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');
const stems = (s) => new Set(fold(s).split(/\s+/).filter((w) => w.length > 1).map((w) => w.slice(0, 5)));

/** How close what they said then is to what was said now (words in common, by their beginnings). */
export function closeness(a, b) {
  const x = stems(a);
  const y = stems(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / Math.sqrt(x.size * y.size);
}

/**
 * The examples for one reply: his answers in this chat (the newest), then in chats like it — the closest to what they said now
 * first, the newest among equals, no more than three from one chat — within a budget of characters. v1.98 (note #94): 16 from
 * other chats at most, 6 000 characters (30 and 7 000 before: the examples' own cars and questions came into the replies, and a
 * quarter of the question's tokens went on them).
 */
export const OTHERS_MAX = 16;
export function pickExamples({ same = [], like = [], now = '', budget = 6000 }) {
  const size = (p) => p.theirs.join(' ').length + p.mine.join(' ').length + 12;
  const ownTurns = [...same].sort((a, b) => b.t - a.t).slice(0, 14);
  let left = budget;
  const own = [];
  for (const p of ownTurns) {
    if (size(p) > left * 0.45) continue;
    own.push(p);
    left -= size(p);
  }
  const newest = Math.max(1, ...like.map((p) => p.t));
  const scored = like
    .map((p) => ({ p, s: closeness(p.theirs.join(' '), now) * 3 + Math.max(0, 1 - (newest - p.t) / (60 * 86400_000)) }))
    .sort((a, b) => b.s - a.s);
  const per = new Map();
  const others = [];
  for (const { p } of scored) {
    if (others.length >= OTHERS_MAX) break;
    if ((per.get(p.chat) ?? 0) >= 3 || size(p) > left) continue;
    per.set(p.chat, (per.get(p.chat) ?? 0) + 1);
    others.push(p);
    left -= size(p);
  }
  return { own: own.sort((a, b) => a.t - b.t), others: others.sort((a, b) => a.t - b.t) };
}

/** The numbers of a text as plain runs of digits («5,650.00 AED» → 5650; «4.30» → 4, 30). */
export function numberRuns(s) {
  return (
    String(s ?? '')
      .replace(/(\d),(?=\d{3}(\D|$))/g, '$1')
      .replace(/(\d)\.00(?!\d)/g, '$1')
      .match(/\d+/g) ?? []
  );
}

/**
 * A message the AI wrote keeps only numbers it was given: any run of two digits or more must be in the facts or the chat (a time,
 * a price, a plate, a job's number). One digit is a count or an hour said plainly. False — the message is dropped.
 */
export function numbersOk(text, allowed) {
  return numberRuns(text).every((d) => d.length < 2 || allowed.has(d.replace(/^0+(?=\d)/, '')));
}
export function allowedNumbers(...texts) {
  const s = new Set();
  for (const t of texts.flat()) for (const d of numberRuns(t)) s.add(d.replace(/^0+(?=\d)/, ''));
  return s;
}

/** A day and a time in Dubai, short: «09/12 14:05». */
const dubai = (ms) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
};

/**
 * The chat now, as the AI reads it: «09/12 14:05 T: …» (them — a group's person by name), «M: …» (him). v1.98 (the owner's note
 * #94: «предлагает ответы не под контексту… не логичные»): what it is said of too — «[fwd]» (passed on from someone else: the boss
 * forwards a customer's card or words), «(↪ M: "…")» (the message it answers), «[photo p1]» (the photo the AI sees as «Photo p1»).
 */
export function talkOf(rows, { heard = {}, group = false, pics = {}, most = 500 } = {}) {
  return rows
    .filter(usable)
    .sort((a, b) => a.t - b.t)
    .map((m) => {
      const w = wordsOf(m, heard[m.id], pics[m.id]);
      if (!w) return '';
      const who = m.me ? 'M' : group && m.from?.name ? `T (${String(m.from.name).slice(0, 30)})` : 'T';
      const q = m.quote && (m.quote.text || m.quote.type) ? `(↪ ${m.quote.me ? 'M' : 'T'}: "${String(m.quote.text || `[${m.quote.type}]`).replace(/\s+/g, ' ').trim().slice(0, 90)}") ` : '';
      return `${dubai(m.t)} ${who}: ${m.fwd ? '[fwd] ' : ''}${q}${w.slice(0, most)}`;
    })
    .filter(Boolean);
}

/**
 * v1.98 (note #94 — the boss forwarded a car's registration card, the AI read «[photo]» and wrote of another car): their newest
 * photos near the end of the talk (three at most, among its last 15 messages) — the AI looks at them. Only a photo still on
 * WhatsApp's servers (`here`): an old one is only on the phone, and asking it again is the phone's «Finished syncing» (04/12).
 */
export const PHOTOS_MAX = 3;
export function photosToSee(rows) {
  return rows
    .filter(usable)
    .sort((a, b) => a.t - b.t)
    .slice(-15)
    .filter((m) => !m.me && m.type === 'image' && m.file?.here !== false)
    .slice(-PHOTOS_MAX);
}
/** A photo as the AI gets it: JPEG, PNG or WebP, 2.2 MB at most (a WhatsApp photo is 0.1–0.5 MB). */
const PHOTO_BYTES = 2_200_000;
/** A promise or «slow» after `ms` (the timer cleared either way). */
const within = (p, ms) => {
  let timer;
  return Promise.race([p, new Promise((_, no) => (timer = setTimeout(() => no(new Error('slow')), ms)))]).finally(() => clearTimeout(timer));
};
const photoType = (t) => (/^image\/(jpeg|png|webp)/.test(String(t ?? '')) ? String(t).split(';')[0] : '');

/**
 * How long a chat's examples are kept in memory (v1.98: 6 h — his manner does not change in an afternoon; 30 min before, and nearly
 * every tap read the 24 chats like it again: 4–7 s before the AI was even asked).
 */
const BANK_MS = 6 * 3600_000;
/** How many chats like this one are read for examples (v1.98: 16; 24 before). */
export const LIKE_MAX = 16;

/**
 * v1.80 (note #60): who spoke last and how long ago, said plainly — the AI weighs a follow-up by it («his last message 09:41, 3 h ago;
 * nothing from them since»).
 */
export function lastWord(rows, at = Date.now()) {
  const ms = (Array.isArray(rows) ? rows : []).filter(usable).sort((a, b) => a.t - b.t);
  if (!ms.length) return '';
  const ago = (t) => {
    const min = Math.max(0, Math.round((at - t) / 60_000));
    return min < 60 ? `${min} min ago` : min < 48 * 60 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`;
  };
  const end = ms.at(-1);
  if (end.me) {
    const theirs = ms.filter((m) => !m.me).at(-1);
    return `his last message ${dubai(end.t)}, ${ago(end.t)}; nothing from them since${theirs ? ` (their last: ${dubai(theirs.t)}, ${ago(theirs.t)})` : ''}`;
  }
  const mine = ms.filter((m) => m.me).at(-1);
  const after = ms.filter((m) => !m.me && (!mine || m.t > mine.t)).length;
  return `they wrote last: ${dubai(end.t)}, ${ago(end.t)} — ${after} message(s) of theirs since ${mine ? `his last (${dubai(mine.t)})` : 'the start'}`;
}

/**
 * The server's part: read the chat and the chats like it from WhatsApp Web, hear their last voice message, ask the AI, check its
 * numbers. `wa` — the bridge (`messagesOf`, `historyOf`, `mediaBytes`), `ai` — the garage's AI (`mine`, `voice`).
 */
export function createMyReply({ wa, ai, dataDir, now = () => Date.now(), log = () => {} }) {
  const bank = new Map();
  const portraitFile = path.join(dataDir, DIRS.service, 'my-style.md');

  function portrait() {
    try {
      return fs.readFileSync(portraitFile, 'utf8').slice(0, 12_000);
    } catch {
      return '';
    }
  }

  /** A chat's examples: read once in six hours (memory only; the oldest let go past 120 chats). */
  async function pairsFor(chat, limit) {
    const hit = bank.get(chat);
    if (hit && now() - hit.at < BANK_MS) return hit.pairs;
    const pairs = pairsOf(await wa.historyOf(chat, limit), chat);
    bank.delete(chat);
    bank.set(chat, { at: now(), pairs });
    while (bank.size > 120) bank.delete(bank.keys().next().value);
    return pairs;
  }

  /** Chats like this one, four at a time, as many as are read in `ms` (the rest are read for the next time). */
  async function likePairs(chats, ms) {
    const out = [];
    const queue = [...chats];
    const until = now() + ms;
    const worker = async () => {
      while (queue.length) {
        const c = queue.shift();
        try {
          out.push(...(await pairsFor(c, 250)));
        } catch {
          // a chat WhatsApp Web cannot open — none of its examples
        }
        if (now() > until) return;
      }
    };
    await Promise.race([Promise.all([worker(), worker(), worker(), worker()]), new Promise((r) => setTimeout(r, ms))]);
    return out;
  }

  return {
    /** Whether his portrait is here (the server's page and the app's status). */
    status() {
      try {
        const st = fs.statSync(portraitFile);
        return { portrait: true, at: st.mtime.toISOString() };
      } catch {
        return { portrait: false };
      }
    },

    /**
     * The reply he would send in `chat` now: `{ variants: [{ messages }], lang }`. `like` — chats of the same kind (the app picks
     * them), `facts` — what the garage knows, `kind`/`who` — what the chat is, `avoid` — replies shown already («Ещё»).
     */
    async write({ chat, like = [], facts = [], kind = '', who = '', avoid = [], force = false, ui = 'ru' } = {}) {
      if (!wa?.historyOf || !wa?.messagesOf) throw httpError(503, 'whatsapp is off');
      const id = String(chat ?? '');
      if (!/^[\w.-]+@(c\.us|g\.us|lid)$/.test(id)) throw httpError(400, 'no chat');
      // v1.80 (note #60): more of the chat read — what was asked and promised a while ago too
      const recent = (await wa.messagesOf(id, 60)).filter(usable);
      if (!recent.length) throw httpError(400, 'nothing to answer');
      const group = id.endsWith('@g.us');
      // Their last voice messages since his last word (two at most, three minutes each at most): heard, in their own words.
      const lastMine = Math.max(0, ...recent.filter((m) => m.me).map((m) => m.t));
      const voices = recent.filter((m) => !m.me && m.t > lastMine && (m.type === 'ptt' || m.type === 'audio') && (m.file?.sec ?? 0) <= 180).slice(-2);
      const heard = {};
      // v1.98: heard, looked at and the examples read at once (one after another before: the voice first, then the chats)
      const hearing = Promise.all(
        voices.map(async (m) => {
          try {
            // v1.86 (the AI audit Т2): only the words said, by the message's id — the hearing the to-dos and the notes paid for
            // already serves here (until v1.86 asked again in English: two hearings of one voice message)
            const load = async () => {
              const f = await wa.mediaBytes(m.id);
              return { type: f.type, data: f.bytes.toString('base64') };
            };
            const h = await ai.voice({ id: m.id, load, need: 'said', to: 'ru' });
            heard[m.id] = String(h?.text || h?.clean || '').replace(/\s+/g, ' ').trim().slice(0, 600);
          } catch {
            // gone from WhatsApp's servers, the AI away: «[voice]»
          }
        }),
      );
      // v1.98 (note #94): their newest photos, as the AI sees them; not read in 8 s, too big, gone — the line says «[photo]»
      const pics = {};
      const photos = [];
      const looking = Promise.all(
        photosToSee(recent.slice(-50)).map(async (m, k) => {
          try {
            const f = await within(wa.mediaBytes(m.id), 8000);
            const type = photoType(f?.type);
            if (!type || !f.bytes?.length || f.bytes.length > PHOTO_BYTES) return;
            const label = `p${k + 1}`;
            pics[m.id] = label;
            photos[k] = { label, type, data: f.bytes.toString('base64') };
          } catch {
            // only «[photo]»
          }
        }),
      );
      const others = [...new Set((Array.isArray(like) ? like : []).map(String).filter((c) => c && c !== id))].slice(0, LIKE_MAX);
      const [same, like2] = await Promise.all([pairsFor(id, 400).catch(() => []), likePairs(others, bank.size ? 2500 : 4500), hearing, looking]);
      const talk = talkOf(recent.slice(-50), { heard, group, pics });
      const said = recent.filter((m) => !m.me && m.t > lastMine).map((m) => wordsOf(m, heard[m.id])).join(' ') || recent.filter((m) => !m.me).slice(-2).map((m) => wordsOf(m, heard[m.id])).join(' ');
      // The talk now is not an example of itself: his answers in the last 50 messages are in the talk already.
      const since = recent.slice(-50)[0]?.t ?? 0;
      const ex = pickExamples({ same: same.filter((p) => p.t < since), like: like2, now: said });
      const shown = (Array.isArray(avoid) ? avoid : []).slice(0, 6).map((v) => (Array.isArray(v) ? v : [v]).map(String).join(' / ').slice(0, 300));
      const fs2 = (Array.isArray(facts) ? facts : []).slice(0, 60).map((x) => String(x).replace(/\s+/g, ' ').trim().slice(0, 600)).filter(Boolean);
      const r = await ai.mine({ portrait: portrait(), kind: String(kind).slice(0, 40), who: String(who).slice(0, 80), facts: fs2, talk, own: ex.own, others: ex.others, avoid: shown, now: dubai(now()), last: lastWord(recent, now()), force: !!force, ui: ui === 'en' ? 'en' : 'ru', photos: photos.filter(Boolean) });
      // Numbers it may write: the facts' and the chat's own words (not the talk's times — «14:05» is not a time to promise).
      const allowed = allowedNumbers(fs2, recent.map((m) => wordsOf(m, heard[m.id])), String(who));
      let dropped = 0;
      const variants = (r.variants ?? [])
        .map((v) => {
          const ok = v.messages.filter((m) => numbersOk(m, allowed));
          dropped += v.messages.length - ok.length;
          return { messages: ok };
        })
        .filter((v) => v.messages.length);
      if (dropped) log(`my reply: ${dropped} message(s) with a number not in the facts dropped`);
      return { variants, lang: r.lang, need: r.need, why: r.why, examples: ex.own.length + ex.others.length, photos: photos.filter(Boolean).length, by: r.by };
    },
  };
}
