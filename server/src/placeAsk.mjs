import { garagePlaceOf } from './gen/place.mjs';
import { talkOf, wordsOf } from './myReply.mjs';

/*
 * «Скиньте локацию» answered by itself (v1.120, the owner 24/12: «добавить автоматическую отправку, если кто-нибудь спрашивает про
 * локацию, но чтобы контекст понимал перед отправкой… не просто чтобы в словах прозвучала локация… конкретно просит локацию гаража…
 * и чтобы без меня сразу ему отправилась локация. Та же локация, которая появляется через слэш»). The only message to a person that
 * goes without a tap (docs/rules/wa-sending.md) — so it is this one message and nothing else, and only when all of it holds:
 *   1. a person wrote it, in a chat of his own (never a group), just now (an hour at most: WhatsApp may hand over old ones);
 *   2. his words may be about a place at all (`mayAskPlace` — free, most messages end here; a voice message is heard first);
 *   3. he stopped writing for a moment, the manager has not answered since, the garage's place is not in the chat already;
 *   4. the garage's AI read the talk and says he asks for THE GARAGE's place — and names his words, which are found in his messages.
 * No AI, not sure, words not found — nothing goes. It is made here, on the garage's computer: no app has to be open. It goes through
 * the outbox (once per message, before the others, the chat left unread), and the app shows the AI's card with «Отменить».
 */

const HOUR = 60 * 60_000;
/** He may go on writing («location» … «I send you mine»): looked at this long after his last word, never later than `MOST` after the first. */
export const WAIT_MS = 4000;
const MOST_MS = 20_000;
/** Older than this — not «at once» any more: the manager's own. */
export const FRESH_MS = HOUR;
/** The garage's place is in the chat since then — not sent a second time by itself. */
export const AGAIN_MS = 2 * HOUR;
/** How sure the AI has to be. */
export const SURE = 0.8;
/** A longer voice message is not a word «where are you». */
const VOICE_SEC = 60;

/*
 * Words a request for a place is made of — in the languages the garage's people write (English, Russian, Tajik, Arabic, Hindi/Urdu,
 * Tagalog). Wide on purpose: it only saves the AI's tokens, what is asked is the AI's to say.
 */
const ASKS = [
  /\b(?:loc|lo[ck]?ations?|loca[ct]ion|lokeshan|lokasyon|located|ad+res+|directions?|maps?|pin|gps|landmark)\b/i,
  /\bwhere\b.{0,40}\b(?:you|u|ur|your|yours|garage|work\s?shop|shop|office|place|come|bring|go|drop|deliver|send|located)\b/i,
  /\bhow\b.{0,20}\b(?:reach|come|get\s+(?:to|there)|find)\b/i,
  /\b(?:kaha+n?|kidh[ae]r|kithe|saan)\b/i,
  /(?<!\p{L})(?:локац|локатс|геолок|геопоз|геомет|адрес|координат|суро[гғ]|маршрут)|(?<!\p{L})гео(?!\p{L})|(?<!\p{L})карт[уые](?!\p{L})|(?<!\p{L})точк[уаи](?!\p{L})/iu,
  /(?<!\p{L})как\s.{0,20}(?:ехать|добрат|найти|попасть)/iu,
  /(?<!\p{L})(?:где|куда)(?!\p{L}).{0,40}(?<!\p{L})(?:вы|вас|ваш|находи|гараж|мастерск|сервис|ехать|подъе|приех|заех|привез|привест|пригн|достав)/iu,
  /(?<!\p{L})(?:куҷо|кучо|дар\s+ку[ҷчдҷ])/iu,
  /لوك[يی]?ش|لوكي|لوکیش|موقع|عنوان|خريط|خرائط|مكانك|مكان\s|وينك|وين\s|فين\s|پتہ|کہاں|كيف\s+(?:اوصل|أوصل|اجي|أجي)/,
  /लोकेशन|पता|कहाँ|कहां|किधर/,
];
/** May these words ask for a place? A link's own letters («maps.app.goo.gl») are not words. */
export function mayAskPlace(text) {
  const s = String(text ?? '').replace(/https?:\/\/\S+/gi, ' ').trim();
  return s.length >= 2 && ASKS.some((re) => re.test(s));
}

const fold = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]/gu, '');
/** The words the AI names as asking, said in one of these messages (letters and digits only) — else it made them up. */
export function saidIn(words, texts) {
  const w = fold(words);
  return w.length >= 2 && texts.some((t) => fold(t).includes(w));
}

/** Near enough to be the garage itself (a pin dropped by hand is some metres off): about 300 m. */
const near = (a, b) => !!a && !!b && Math.abs(a.lat - b.lat) < 0.003 && Math.abs(a.lng - b.lng) < 0.003;
/** The garage's place in the chat already: its pin, or a message of ours with one of its links. */
export function placeGiven(rows, place, since) {
  const links = place.text.match(/https?:\/\/\S+/g) ?? [];
  const head = place.text.split('\n')[0];
  return rows.some((m) => m.me && m.t >= since && ((m.place && near(m.place, place.pin)) || (!!m.text && (m.text.startsWith(head) || links.some((l) => m.text.includes(l))))));
}

/** A data URL's type and bytes (the garage's photo kept in the settings). */
function dataOf(url) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(String(url ?? ''));
  return m ? { mime: m[1], data: m[2] } : undefined;
}

/** The outbox item: the same as «/» sends — the photo with the words under it (no photo — the words), then WhatsApp's own pin. */
export function placeItem({ id, chat, title, place }) {
  const photo = dataOf(place.photo);
  return {
    key: `place:${id}`.replace(/[^A-Za-z0-9:._@-]/g, '-').slice(0, 200),
    chat,
    title,
    reply: true,
    parts: [photo ? { ...photo, name: 'garage.jpg', caption: place.text } : { text: place.text }, ...(place.pin ? [{ place: place.pin }] : [])],
  };
}

/** The kinds of messages that ask (his own pin, a contact, a sticker do not). */
const READ = new Set(['chat', 'image', 'video', 'document', 'ptt', 'audio']);
const isVoice = (m) => m.type === 'ptt' || m.type === 'audio';

/**
 * `settings` — the garage's settings as the base has them now; `messagesOf(chat, n)` — a chat's last messages; `hear(id)` — a voice
 * message's words; `ask({ talk, who, garage, now })` — the AI; `put(item)` — the outbox; `waiting(chat)` — an answer of this kind on
 * its way there.
 */
export function createPlaceAsk({ settings, messagesOf, hear, ask, put, waiting = () => false, log = () => {}, now = () => Date.now(), waitMs = WAIT_MS, again = [30_000, 120_000] }) {
  /** Chats being waited for: since when, the timer. */
  const chats = new Map();
  /** When the manager last wrote in a chat (while the AI reads it, he may have answered himself). */
  const mine = new Map();
  let stopped = false;

  const auto = () => settings()?.waAuto ?? {};
  // (v1.122: «Автоотправка» of the settings off — everything that goes by itself waits, this too)
  const on = () => auto().chats?.place !== false && auto().self?.paused !== true;
  /** Private voice messages are heard only where the to-do reader hears them anyway (the same hearing serves both, v1.86). */
  const voices = () => auto().todo?.on !== false && auto().todo?.personal !== false;

  function later(chat, ms, tries = 0) {
    const was = chats.get(chat.id);
    clearTimeout(was?.timer);
    const from = was?.from ?? now();
    const wait = tries ? ms : Math.max(0, Math.min(ms, from + MOST_MS - now()));
    const timer = setTimeout(() => {
      chats.delete(chat.id);
      void look(chat).catch((e) => {
        log(`place: not looked at — ${e?.message ?? e}`);
        // The AI or WhatsApp away for a moment: twice more, while it is still «at once».
        if (!stopped && tries < again.length) later(chat, again[tries], tries + 1);
      });
    }, wait);
    timer.unref?.();
    chats.set(chat.id, { from, timer });
  }

  /** A message as the bridge tells it. */
  function heard({ msg, chat } = {}) {
    if (stopped || !msg?.chat) return;
    if (msg.me) {
      if (msg.t > (mine.get(msg.chat) ?? 0)) {
        mine.delete(msg.chat);
        mine.set(msg.chat, msg.t);
        while (mine.size > 500) mine.delete(mine.keys().next().value);
      }
      return;
    }
    const id = msg.chat;
    if (!/@(c\.us|lid)$/.test(id) || chat?.group || chat?.self || !READ.has(msg.type)) return;
    // Waited for already: his next word moves the look a little.
    const face = { id, name: String(chat?.name || (chat?.phone ? `+${chat.phone}` : '')).slice(0, 80) };
    if (chats.has(id)) return later(face, waitMs);
    if (now() - msg.t > FRESH_MS || !on()) return;
    if (isVoice(msg) ? (msg.file?.sec ?? 0) <= VOICE_SEC && voices() : mayAskPlace(msg.text)) later(face, waitMs);
  }

  async function look(chat) {
    if (!on() || waiting(chat.id)) return;
    const s = settings();
    if (!garagePlaceOf(s, 'en')) return;
    const rows = (await messagesOf(chat.id, 24)).filter((m) => m && Number.isFinite(m.t)).sort((a, b) => a.t - b.t);
    const lastMine = Math.max(0, mine.get(chat.id) ?? 0, ...rows.filter((m) => m.me).map((m) => m.t));
    // What he wrote since the manager's last word: answered already — nothing to do.
    const fresh = rows.filter((m) => !m.me && m.t > lastMine && now() - m.t <= FRESH_MS && READ.has(m.type));
    if (!fresh.length || placeGiven(rows, garagePlaceOf(s, 'en'), now() - AGAIN_MS)) return;
    const said = {};
    if (voices())
      for (const m of fresh.filter((x) => isVoice(x) && (x.file?.sec ?? 0) <= VOICE_SEC).slice(-3)) said[m.id] = String((await hear(m.id)) ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);
    const wordsIn = (m) => (isVoice(m) ? said[m.id] ?? '' : String(m.text ?? ''));
    if (!fresh.some((m) => mayAskPlace(wordsIn(m)))) return;
    const at = fresh.at(-1).t;
    const r = await ask({ talk: talkOf(rows, { heard: said }), who: chat.name, garage: String(s.name ?? '').slice(0, 80), now: now() });
    if (r?.asks !== 'garage' || !(r.sure >= SURE)) return log(`place: asked of the AI — not the garage's (${r?.asks ?? '?'} ${r?.sure ?? ''})`);
    const asked = fresh.filter((m) => saidIn(r.words, [wordsIn(m)])).at(-1);
    if (!asked) return log('place: the words it names are not his — not sent');
    // The manager answered while it was read, or switched it off: his word goes first.
    if (stopped || !on() || (mine.get(chat.id) ?? 0) >= at || waiting(chat.id)) return;
    const place = garagePlaceOf(s, /\p{Script=Cyrillic}/u.test(wordsIn(asked)) ? 'ru' : 'en');
    put(placeItem({ id: asked.id, chat: chat.id, title: chat.name, place }));
    log('place: the garage’s place is asked for — sent');
  }

  return {
    heard,
    stop() {
      stopped = true;
      for (const c of chats.values()) clearTimeout(c.timer);
      chats.clear();
    },
  };
}
