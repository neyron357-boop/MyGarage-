import { garagePlaceOf } from './gen/place.mjs';
import { talkOf, wordsOf } from './myReply.mjs';

/*
 * «Скиньте локацию» answered by itself (v1.120, the owner 24/12: «добавить автоматическую отправку, если кто-нибудь спрашивает про
 * локацию, но чтобы контекст понимал перед отправкой… не просто чтобы в словах прозвучала локация… конкретно просит локацию гаража…
 * и чтобы без меня сразу ему отправилась локация. Та же локация, которая появляется через слэш»). The only message to a person that
 * goes without a tap (docs/rules/wa-sending.md) — so it is this one message and nothing else, and only when all of it holds:
 *   1. a person wrote it, in a chat of his own (never a group), just now (an hour at most: WhatsApp may hand over old ones);
 *   2. his words may be about a place at all (`mayAskPlace` — free, most messages end here; a voice message is heard first, whatever
 *      the to-do reader's settings are — v1.124.1);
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
/** What he writes this soon after the garage's place came was written while it was on its way — not a new request. */
export const JUST_MS = 60_000;
/** A new request gets it again (v1.124.2) — so many times in `AGAIN_MS`: two machines never go on answering each other. */
export const AGAIN_MS = 2 * HOUR;
export const GIVEN_MOST = 5;
/** …and in a day. */
export const GIVEN_DAY = 10;
/** How sure the AI has to be. */
export const SURE = 0.8;
/** A longer voice message is not a word «where are you». */
const VOICE_SEC = 60;
/** A line of the talk for the AI: a minute's voice message whole (its request may stand anywhere in it), with the words it answers. */
export const LINE_MOST = 1500;
/** Of a few voice messages in a row — the last so many are heard. */
const VOICES = 6;
/** Asked for already (in words, or in a voice message heard): the other voice messages are waited for this long — a request does not wait for them. */
export const HEAR_MS = 15_000;
/** Nothing asked yet: a voice message is waited for this long, then looked at again a little later. */
const HEAR_MOST = 60_000;

/*
 * Words a request for a place is made of — in the languages the garage's people write (English, Russian, Tajik, Arabic, Hindi/Urdu,
 * Tagalog). Wide on purpose: it only saves the AI's tokens, what is asked is the AI's to say.
 */
const ASKS = [
  /\b(?:loc|lo[ck]?ations?|loca[ct]ion|lokeshan|lokasyon|located|ad+res+|directions?|maps?|pin|gps|landmark)\b/i,
  /\bwhere\b.{0,40}\b(?:you|u|ur|your|yours|garage|work\s?shop|shop|office|place|come|bring|go|drop|deliver|send|located)\b/i,
  /\bhow\b.{0,20}\b(?:reach|come|get\s+(?:to|there)|find)\b/i,
  // («which area is your garage», «в каком районе вы», «дар кадом ҷо» — v1.124.1)
  /\b(?:which|what)\s+(?:area|place|location)\b/i,
  /(?<!\p{L})(?:район|как(?:ом|ой)\s+мест|какой\s+стороне|кадом\s+(?:[ҷч]о|тараф|к[уӯ]ча))/iu,
  /(?:کس|کون).{0,8}(?:جگہ|ایریا|علاق)|لوکشن|لکیشن|(?:किस|कौन).{0,8}(?:जगह|एरिया)|लुकेशन/,
  /\b(?:kaha+n?|kidh[ae]r|kithe|saan)\b/i,
  /(?<!\p{L})(?:локац|локатс|геолок|геопоз|геомет|адрес|координат|суро[гғ]|маршрут)|(?<!\p{L})гео(?!\p{L})|(?<!\p{L})карт[уые](?!\p{L})|(?<!\p{L})точк[уаи](?!\p{L})/iu,
  /(?<!\p{L})как\s.{0,20}(?:ехать|добрат|найти|попасть)/iu,
  /(?<!\p{L})(?:где|куда)(?!\p{L}).{0,40}(?<!\p{L})(?:вы|вас|ваш|находи|гараж|мастерск|сервис|ехать|подъе|приех|заех|привез|привест|пригн|достав)/iu,
  /(?<!\p{L})(?:куҷо|кучо|дар\s+ку[ҷчдҷ])/iu,
  /لوك[يی]?ش|لوكي|لوکیش|موقع|عنوان|خريط|خرائط|مكانك|وينك|پت[ہاه]|کہاں|کدھر|کتھے|راستہ|كيف\s+(?:اوصل|أوصل|اجي|أجي)/,
  /(?<!\p{L})(?:مكان|وين|فين|[أا]ين)(?:كم|ك)?(?!\p{L})|(?<!\p{L})[أا]ي\s+منطق/u,
  /लोके|एड्र|ऐड्र|अड्रेस|पता|ठिकान|ठेगान|कहाँ|कहां|किधर|रास्ता/,
  // v1.124.1: Persian, Urdu and Pashto «address» and «where»; Punjabi, Bengali, Malayalam, Tamil, Telugu, Gujarati, Kannada, Sinhala —
  // the trade's «location», «address», «where» in their own letters (their beginnings: the endings and the marks are written many ways).
  /[اآ]درس|[اآ]ی?ڈر[یے]س|ایڈر|کجا|چیرته|چېرته|چرته/,
  /ਲੋਕੇ|ਲੁਕੇ|ਐਡਰ|ਅਡਰ|ਪਤਾ|ਕਿੱਥ|ਕਿਥ|ਕਿੱਧਰ|ਕਿਧਰ/,
  /লোকেশ|লোকেস|ঠিকান|অ্যাড্রে|এড্রে|কোথা|কোনখান/,
  /ലൊക്കേ|ലോക്കേ|ലൊകേ|അഡ്രസ|എവിട/,
  /லொக்கே|லொகே|லோகே|அட்ரஸ|முகவரி|எங்கே|எங்கிரு|எங்க\s+(?:இருக|வர)/,
  /లొకే|లోకే|అడ్రస|చిరునామా|ఎక్కడ/,
  /લોકે|એડ્રે|સરનામ|ક્યાં/,
  /ಲೊಕೇ|ಲೋಕೇ|ಅಡ್ರೆ|ವಿಳಾಸ|ಎಲ್ಲಿ/,
  /ලොකේ|ලෝකේ|ලිපින|කොහෙ/,
  /\b(?:lokats|lokaci|locali[sz]a|ubicaci|manzil|qayer|qatta|nasaan)/i,
  /(?<!\p{L})(?:[қк]аер|манзил)/iu,
];
/**
 * The languages whose words for it are known well enough to say «not about a place» (ISO 639, as the hearing names them). A voice
 * message in any other one goes to the AI: a request is not lost for the language it was said in.
 */
const WORDS_KNOWN = new Set(['en', 'ru', 'tg', 'ar', 'hi', 'ur']);
/** May these words ask for a place? A link's own letters («maps.app.goo.gl») are not words. */
export function mayAskPlace(text) {
  // (one form of a letter: «আ + mark» and the letter with it are the same word)
  const s = String(text ?? '').normalize('NFC').replace(/https?:\/\/\S+/gi, ' ').trim();
  return s.length >= 2 && ASKS.some((re) => re.test(s));
}

const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]/gu, '');
/** May this voice message ask for a place: its words, their translation (a Tajik one's), or a language whose words are not known here. */
export function mayAskAloud({ text = '', translated = '', from = '' } = {}) {
  if (!text) return false;
  const lang = /^[a-z]{2,3}/.exec(from)?.[0];
  return mayAskPlace(text) || mayAskPlace(translated) || (!!lang && !WORDS_KNOWN.has(lang));
}

/** The words the AI names as asking, said in one of these messages (letters and digits only) — else it made them up. */
export function saidIn(words, texts) {
  const w = fold(words);
  return w.length >= 2 && texts.some((t) => fold(t).includes(w));
}

/** Near enough to be the garage itself (a pin dropped by hand is some metres off): about 300 m. */
const near = (a, b) => !!a && !!b && Math.abs(a.lat - b.lat) < 0.003 && Math.abs(a.lng - b.lng) < 0.003;
/** When the garage's place was given in the chat: its pin, or a message of ours with one of its links (the photo and the pin — once). */
export function placeGiven(rows, place, since) {
  const links = place.text.match(/https?:\/\/\S+/g) ?? [];
  const head = place.text.split('\n')[0];
  const ours = rows.filter((m) => m.me && m.t >= since && ((m.place && near(m.place, place.pin)) || (!!m.text && (m.text.startsWith(head) || links.some((l) => m.text.includes(l))))));
  const times = [];
  for (const t of ours.map((m) => m.t).sort((a, b) => a - b)) {
    if (times.length && t - times.at(-1) < JUST_MS) times[times.length - 1] = t;
    else times.push(t);
  }
  return times;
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
const short = (m) => (m.file?.sec ?? 0) <= VOICE_SEC;

/**
 * `went(chat, since)` — how many times it went by itself to a chat (the outbox remembers; the chat's last messages may not show it);
 * `settings` — the garage's settings as the base has them now; `messagesOf(chat, n)` — a chat's last messages; `hear(id)` — what a
 * voice message says (`{ text, translated, from }`); `ask({ talk, who, garage, now })` — the AI; `put(item)` — the outbox; `waiting(chat)` — an answer of this kind on
 * its way there.
 */
export function createPlaceAsk({ settings, messagesOf, hear, ask, put, waiting = () => false, went = () => 0, log = () => {}, now = () => Date.now(), waitMs = WAIT_MS, hearMs = HEAR_MS, hearMost = HEAR_MOST, again = [30_000, 120_000] }) {
  /** Chats being waited for: since when, the timer. */
  const chats = new Map();
  /** When the manager last wrote in a chat (while the AI reads it, he may have answered himself). */
  const mine = new Map();
  /** …and when he wrote himself (while it is heard and read, he may have found it). */
  const his = new Map();
  const wrote = (map, chat, t) => {
    if (!(t > (map.get(chat) ?? 0))) return;
    map.delete(chat);
    map.set(chat, t);
    while (map.size > 500) map.delete(map.keys().next().value);
  };
  let stopped = false;

  const auto = () => settings()?.waAuto ?? {};
  // (v1.122: «Автоотправка» of the settings off — everything that goes by itself waits, this too)
  const on = () => auto().chats?.place !== false && auto().self?.paused !== true;
  /**
   * What the voice messages say, by their ids, and which are not heard yet. (v1.124.1, the owner's note №143: «по голосовому сообщению
   * не поняла, сработало только когда написали текстом» — they were heard only with the to-dos' «Личные чаты» on. This has a switch of
   * its own; what the to-do reader heard serves here too, v1.86.) Once something asks, the slow ones are not waited for long.
   */
  async function hearAll(list, written) {
    const said = new Map();
    let failed;
    let timer;
    let stop;
    let asked = written;
    const enough = new Promise((r) => (stop = r));
    const limit = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(stop, ms);
    };
    const line = (x) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, LINE_MOST);
    const hearOne = async (m) => {
      try {
        const h = await hear(m.id);
        const v = { text: line(h?.text), translated: line(h?.translated), from: String(h?.from ?? '').trim().toLowerCase() };
        said.set(m.id, v);
        if (asked || !timer || !mayAskAloud(v)) return;
        asked = true;
        limit(hearMs);
      } catch (e) {
        failed ??= e;
      }
    };
    if (list.length) {
      limit(asked ? hearMs : hearMost);
      await Promise.race([Promise.all(list.map(hearOne)), enough]);
      clearTimeout(timer);
      timer = undefined;
    }
    // (as it is at this moment: one heard later is of the next look)
    const got = new Map(said);
    return { said: got, unheard: list.some((m) => !got.has(m.id)) ? failed ?? new Error('a voice message not heard yet') : undefined };
  }

  function later(chat, ms, tries = 0) {
    const was = chats.get(chat.id);
    clearTimeout(was?.timer);
    const from = was?.from ?? now();
    const wait = tries ? ms : Math.max(0, Math.min(ms, from + MOST_MS - now()));
    const timer = setTimeout(() => {
      chats.delete(chat.id);
      void look(chat).catch((e) => {
        log(`place: not looked at — ${e?.message ?? e}`);
        // The AI or WhatsApp away for a moment: twice more, while it is still «at once». (He wrote meanwhile — that look reads the same
        // messages, sooner and with tries of its own.)
        if (!stopped && tries < again.length && !chats.has(chat.id)) later(chat, again[tries], tries + 1);
      });
    }, wait);
    timer.unref?.();
    // (a try of ours is not his writing: his next words get their whole pause)
    chats.set(chat.id, { from: tries ? undefined : from, timer });
  }

  /** A message as the bridge tells it. */
  function heard({ msg, chat } = {}) {
    if (stopped || !msg?.chat) return;
    if (msg.me) return wrote(mine, msg.chat, msg.t);
    const id = msg.chat;
    if (!/@(c\.us|lid)$/.test(id) || chat?.group || chat?.self || !READ.has(msg.type)) return;
    wrote(his, id, msg.t);
    // Waited for already: his next word moves the look a little.
    const face = { id, name: String(chat?.name || (chat?.phone ? `+${chat.phone}` : '')).slice(0, 80) };
    if (chats.has(id)) return later(face, waitMs);
    if (now() - msg.t > FRESH_MS || !on()) return;
    if (isVoice(msg) ? short(msg) : mayAskPlace(msg.text)) later(face, waitMs);
  }

  // (v1.124.2: whatever stops it says so in the log, without a name or a word of the chat — «не приходит» was a silent `return`)
  async function look(chat, twice = false) {
    if (!on()) return;
    // (looked at again a little later, as when the AI is away: asked anew just after it — not lost)
    if (waiting(chat.id)) throw new Error('its answer is on its way or just given');
    const s = settings();
    if (!garagePlaceOf(s, 'en')) return log('place: the garage has no place in the settings');
    const rows = (await messagesOf(chat.id, 24)).filter((m) => m && Number.isFinite(m.t)).sort((a, b) => a.t - b.t);
    const lastMine = Math.max(0, mine.get(chat.id) ?? 0, ...rows.filter((m) => m.me).map((m) => m.t));
    // Given a while ago and asked for anew — given again (the owner 25/12: «не приходит» — two hours of silence after the first one);
    // what crossed with it on the way is not a new request.
    const given = placeGiven(rows, garagePlaceOf(s, 'en'), now() - AGAIN_MS);
    const times = Math.max(given.length, went(chat.id, now() - AGAIN_MS));
    if (times >= GIVEN_MOST) return log(`place: given ${times} times in two hours — left to the manager`);
    if (went(chat.id, now() - 24 * HOUR) >= GIVEN_DAY) return log(`place: given ${GIVEN_DAY} times in a day — left to the manager`);
    // What he wrote since the manager's last word: answered already — nothing to do.
    const just = given.length ? given.at(-1) + JUST_MS : 0;
    const since = Math.max(lastMine, just);
    const fresh = rows.filter((m) => !m.me && m.t > since && now() - m.t <= FRESH_MS && READ.has(m.type));
    if (!fresh.length) return log(since > lastMine ? 'place: just given — not a second one' : 'place: the manager answered already');
    const aloud = fresh.filter((x) => isVoice(x) && short(x)).slice(-VOICES);
    const written = fresh.some((m) => !isVoice(m) && mayAskPlace(m.text));
    const { said, unheard } = await hearAll(aloud, written);
    const wordsIn = (m) => (isVoice(m) ? said.get(m.id)?.text ?? '' : String(m.text ?? ''));
    if (!written && !aloud.some((m) => mayAskAloud(said.get(m.id)))) {
      // (not heard now — looked at again a little later, as when the AI is away)
      if (unheard) throw unheard;
      // (its language — never its words: №143 left nothing in the log to tell why)
      if (!said.size) log('place: nothing new asks for it');
      else log(`place: a voice message heard — nothing about a place in it (${[...said.values()].map((h) => (h.text ? h.from || '?' : 'no words')).join(', ')})`);
      return;
    }
    const at = fresh.at(-1).t;
    const heardText = Object.fromEntries([...said].map(([id, h]) => [id, h.text]));
    // (a request that crossed with the answer is not shown: the AI would name its words, not the new one's)
    const talk = rows.filter((m) => m.me || m.t <= (given.at(-1) ?? 0) || m.t > just || isVoice(m) || !mayAskPlace(m.text));
    const r = await ask({ talk: talkOf(talk, { heard: heardText, most: LINE_MOST }), who: chat.name, garage: String(s.name ?? '').slice(0, 80), now: now() });
    const no = r?.asks !== 'garage' || !(r.sure >= SURE);
    const asked = no ? undefined : fresh.filter((m) => saidIn(r.words, [wordsIn(m)])).at(-1);
    // (what is not heard yet may be the very request: looked at again with it)
    if (!asked && unheard) throw unheard;
    if (no) return log(`place: asked of the AI — not the garage's (${r?.asks ?? '?'} ${r?.sure ?? ''})`);
    if (!asked) return log('place: the words it names are not his — not sent');
    // The manager answered while it was read, or switched it off: his word goes first.
    if (stopped || !on()) return;
    if ((mine.get(chat.id) ?? 0) >= at || waiting(chat.id)) return log('place: answered while it was read');
    // He wrote on while it was heard and read («no need, found it»): never answered without that — the look his words are waiting for
    // reads all of it; no such look — read once more here.
    if ((his.get(chat.id) ?? 0) > at) {
      if (chats.has(chat.id)) return;
      if (!twice) return look(chat, true);
    }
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
