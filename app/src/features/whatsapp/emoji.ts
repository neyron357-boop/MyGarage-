/**
 * Emoji for a PC's message field (v1.58.2, the WhatsApp audit В1): the ones a garage writes with, in WhatsApp's groups,
 * each with words to find it by (English and Russian — the search and «:слово» in the field). Recent ones are kept on
 * this device (`mygarage.wa.emoji`).
 */

export interface EmojiGroup {
  key: 'smileys' | 'people' | 'hands' | 'things' | 'cars' | 'symbols';
  icon: string;
  list: [string, string][];
}

export const EMOJI: EmojiGroup[] = [
  {
    key: 'smileys',
    icon: '😀',
    list: [
      ['😀', 'grin smile happy улыбка радость'],
      ['😃', 'smile happy улыбка'],
      ['😄', 'smile laugh улыбка смех'],
      ['😁', 'grin beam улыбка'],
      ['😆', 'laugh смех'],
      ['😅', 'sweat smile пот неловко'],
      ['😂', 'joy tears laugh lol смех слёзы ржу'],
      ['🤣', 'rofl laugh смех катаюсь'],
      ['😊', 'blush smile улыбка румянец'],
      ['🙂', 'smile slight улыбка'],
      ['😉', 'wink подмигивание'],
      ['😍', 'love heart eyes любовь влюблён'],
      ['🥰', 'love hearts любовь'],
      ['😘', 'kiss поцелуй'],
      ['😋', 'yum вкусно'],
      ['😎', 'cool sunglasses круто очки'],
      ['🤩', 'star struck восторг'],
      ['🥳', 'party праздник'],
      ['🤔', 'thinking think думаю хм'],
      ['🤨', 'raised eyebrow сомнение'],
      ['😐', 'neutral нейтрально'],
      ['😑', 'expressionless без эмоций'],
      ['🙄', 'eye roll закатил глаза'],
      ['😏', 'smirk ухмылка'],
      ['😬', 'grimace неловко'],
      ['🤐', 'zipper молчу'],
      ['😴', 'sleep сон сплю'],
      ['😌', 'relieved облегчение'],
      ['🤤', 'drool слюни'],
      ['😷', 'mask sick маска болею'],
      ['🤒', 'sick ill болею температура'],
      ['🤕', 'hurt bandage травма'],
      ['🤯', 'mind blown шок взрыв мозга'],
      ['😳', 'flushed смущение'],
      ['🥺', 'pleading please умоляю пожалуйста'],
      ['😢', 'cry sad плачу грусть'],
      ['😭', 'sob cry рыдаю плач'],
      ['😤', 'triumph huff злюсь'],
      ['😠', 'angry злой злость'],
      ['😡', 'rage angry ярость злость'],
      ['🤬', 'swear ругаюсь'],
      ['😱', 'scream shock ужас шок'],
      ['😨', 'fear страх'],
      ['😰', 'anxious тревога'],
      ['😥', 'sad relieved грусть'],
      ['😓', 'sweat пот'],
      ['🤗', 'hug обнимаю'],
      ['🤭', 'oops упс'],
      ['🤫', 'shush тихо'],
      ['🤥', 'lie врёт'],
      ['😶', 'no mouth молчу'],
      ['😮', 'wow surprised удивление вау'],
      ['😯', 'hushed удивлён'],
      ['😲', 'astonished изумление'],
      ['🥱', 'yawn зеваю'],
      ['🤑', 'money деньги'],
      ['🤠', 'cowboy ковбой'],
      ['😇', 'angel ангел'],
      ['🙃', 'upside down перевёрнутый'],
      ['🫡', 'salute есть'],
      ['😵', 'dizzy голова кругом'],
      ['🤮', 'vomit тошнит'],
      ['🤧', 'sneeze чихаю'],
      ['🥵', 'hot жарко'],
      ['🥶', 'cold холодно'],
      ['💩', 'poop какашка'],
      ['🤡', 'clown клоун'],
      ['👀', 'eyes look смотрю глаза'],
    ],
  },
  {
    key: 'hands',
    icon: '👍',
    list: [
      ['👍', 'thumbs up ok yes like да хорошо ок лайк'],
      ['👎', 'thumbs down no dislike нет плохо'],
      ['👌', 'ok perfect окей отлично'],
      ['✌️', 'peace victory победа'],
      ['🤞', 'fingers crossed удачи'],
      ['🤝', 'handshake deal договорились сделка рукопожатие'],
      ['🙏', 'pray please thanks спасибо пожалуйста молюсь'],
      ['👏', 'clap браво хлопаю'],
      ['🙌', 'raise hands ура'],
      ['👋', 'wave hello bye привет пока'],
      ['✋', 'hand stop стоп'],
      ['🤚', 'raised back hand рука'],
      ['👊', 'fist bump кулак'],
      ['✊', 'fist кулак'],
      ['💪', 'strong muscle сила'],
      ['👆', 'up вверх'],
      ['👇', 'down вниз'],
      ['👉', 'right вправо'],
      ['👈', 'left влево'],
      ['☝️', 'one index один'],
      ['🤙', 'call me позвони'],
      ['🫶', 'heart hands сердце'],
      ['✍️', 'write пишу'],
      ['🤷', 'shrug не знаю'],
      ['🤦', 'facepalm фейспалм'],
      ['🙋', 'raise hand я'],
      ['🙅', 'no нельзя'],
      ['🙆', 'ok хорошо'],
    ],
  },
  {
    key: 'people',
    icon: '❤️',
    list: [
      ['❤️', 'heart love сердце любовь'],
      ['🧡', 'orange heart сердце'],
      ['💛', 'yellow heart сердце'],
      ['💚', 'green heart сердце'],
      ['💙', 'blue heart сердце'],
      ['🖤', 'black heart сердце'],
      ['🤍', 'white heart сердце'],
      ['💔', 'broken heart разбитое сердце'],
      ['💯', 'hundred 100 сто'],
      ['🔥', 'fire hot огонь'],
      ['✨', 'sparkles блеск'],
      ['⭐', 'star звезда'],
      ['🌟', 'star glow звезда'],
      ['🎉', 'party tada праздник ура'],
      ['🎁', 'gift подарок'],
      ['🎂', 'cake birthday торт день рождения'],
      ['☕', 'coffee кофе'],
      ['🍵', 'tea чай'],
      ['🍔', 'burger бургер еда'],
      ['🍕', 'pizza пицца'],
      ['🌙', 'moon night луна ночь'],
      ['☀️', 'sun солнце'],
      ['🌧️', 'rain дождь'],
      ['🕌', 'mosque мечеть'],
      ['🤲', 'dua palms дуа'],
      ['👨‍🔧', 'mechanic механик мастер'],
      ['👷', 'worker рабочий'],
      ['🧑‍💼', 'manager менеджер'],
    ],
  },
  {
    key: 'cars',
    icon: '🚗',
    list: [
      ['🚗', 'car машина авто'],
      ['🚙', 'suv jeep джип'],
      ['🚕', 'taxi такси'],
      ['🚐', 'van минивэн'],
      ['🚚', 'truck delivery грузовик доставка'],
      ['🚛', 'lorry фура'],
      ['🛻', 'pickup пикап'],
      ['🏎️', 'race гонка'],
      ['🚌', 'bus автобус'],
      ['🚑', 'ambulance скорая'],
      ['🚓', 'police полиция'],
      ['🏍️', 'motorcycle мотоцикл'],
      ['🛵', 'scooter скутер'],
      ['🚲', 'bike велосипед'],
      ['🛞', 'wheel tyre tire колесо шина'],
      ['⛽', 'fuel petrol бензин заправка'],
      ['🔧', 'wrench spanner ключ ремонт'],
      ['🔩', 'bolt болт'],
      ['🛠️', 'tools инструменты ремонт'],
      ['⚙️', 'gear шестерня'],
      ['🔋', 'battery аккумулятор батарея'],
      ['🪫', 'low battery разряжен'],
      ['🛢️', 'oil масло'],
      ['🧰', 'toolbox ящик инструменты'],
      ['🧽', 'sponge wash мойка губка'],
      ['🚿', 'wash мойка'],
      ['🅿️', 'parking стоянка'],
      ['🚦', 'traffic light светофор'],
      ['🛣️', 'road дорога'],
      ['🗺️', 'map карта'],
      ['📍', 'pin location место'],
    ],
  },
  {
    key: 'things',
    icon: '📄',
    list: [
      ['📄', 'document page документ'],
      ['🧾', 'receipt invoice чек инвойс'],
      ['💵', 'cash money деньги наличные'],
      ['💰', 'money bag деньги'],
      ['💳', 'card карта'],
      ['🏦', 'bank банк'],
      ['📞', 'phone call звонок телефон'],
      ['📱', 'mobile телефон'],
      ['💻', 'laptop ноутбук'],
      ['📷', 'camera photo фото камера'],
      ['🎥', 'video видео'],
      ['📦', 'package box посылка коробка'],
      ['📬', 'mail почта'],
      ['📅', 'calendar date дата календарь'],
      ['⏰', 'alarm time время будильник'],
      ['⏳', 'hourglass wait ждём'],
      ['⌛', 'done time время'],
      ['🔑', 'key ключ'],
      ['🔒', 'lock замок'],
      ['💡', 'idea идея лампа'],
      ['📌', 'pin закрепить'],
      ['📎', 'clip скрепка'],
      ['✏️', 'pencil карандаш'],
      ['📝', 'memo заметка'],
      ['🏠', 'home дом'],
      ['🏢', 'office офис'],
    ],
  },
  {
    key: 'symbols',
    icon: '✅',
    list: [
      ['✅', 'check done yes готово да'],
      ['✔️', 'check ok галочка'],
      ['☑️', 'checkbox галочка'],
      ['❌', 'cross no нет отмена'],
      ['❎', 'cross нет'],
      ['⚠️', 'warning внимание'],
      ['❗', 'exclamation важно'],
      ['❓', 'question вопрос'],
      ['‼️', 'double exclamation срочно'],
      ['🆗', 'ok окей'],
      ['🆕', 'new новое'],
      ['🆘', 'sos помощь'],
      ['⛔', 'no entry запрет'],
      ['🚫', 'prohibited нельзя'],
      ['🔴', 'red красный'],
      ['🟢', 'green зелёный'],
      ['🟡', 'yellow жёлтый'],
      ['🔵', 'blue синий'],
      ['⬆️', 'up вверх'],
      ['⬇️', 'down вниз'],
      ['➡️', 'right вправо'],
      ['⬅️', 'left влево'],
      ['🔄', 'repeat повтор'],
      ['➕', 'plus плюс'],
      ['➖', 'minus минус'],
      ['💲', 'dollar доллар'],
      ['🇦🇪', 'uae emirates оаэ эмираты'],
      ['🇷🇺', 'russia россия'],
    ],
  },
];

const ALL: [string, string][] = EMOJI.flatMap((g) => g.list);

/** Emoji whose words begin with what was typed (each word of the query), best first. */
export function findEmoji(query: string, max = 40): string[] {
  const q = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!q.length) return [];
  const out: string[] = [];
  for (const [e, words] of ALL) {
    const w = words.toLowerCase().split(/\s+/);
    if (q.every((x) => w.some((y) => y.startsWith(x)))) out.push(e);
    if (out.length >= max) break;
  }
  return out;
}

const RECENT_KEY = 'mygarage.wa.emoji';
export function recentEmoji(): string[] {
  try {
    const got = JSON.parse(globalThis.localStorage?.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(got) ? got.filter((x) => typeof x === 'string').slice(0, 24) : [];
  } catch {
    return [];
  }
}
export function noteEmoji(e: string) {
  try {
    const list = [e, ...recentEmoji().filter((x) => x !== e)].slice(0, 24);
    globalThis.localStorage?.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // remembered next time
  }
}

/** Text wrapped as WhatsApp marks it (Ctrl+B · I · Shift+X): the picked part, or the marks put around the caret. */
export function wrapMark(text: string, from: number, to: number, mark: string): { text: string; from: number; to: number } {
  const a = Math.min(from, to);
  const b = Math.max(from, to);
  const inner = text.slice(a, b);
  // Already marked so — the marks taken off.
  if (a >= mark.length && text.slice(a - mark.length, a) === mark && text.slice(b, b + mark.length) === mark) {
    return { text: text.slice(0, a - mark.length) + inner + text.slice(b + mark.length), from: a - mark.length, to: b - mark.length };
  }
  return { text: text.slice(0, a) + mark + inner + mark + text.slice(b), from: a + mark.length, to: b + mark.length };
}

/** The word being typed just before the caret, if it begins with `sign` («@», «:»): its start and its letters. */
export function tokenBefore(text: string, caret: number, sign: string): { at: number; word: string } | null {
  const before = text.slice(0, caret);
  const m = new RegExp(`(^|\\s)${sign === ':' ? ':' : '@'}([\\p{L}\\p{N}_+.-]*)$`, 'u').exec(before);
  if (!m) return null;
  return { at: before.length - m[2].length - 1, word: m[2] };
}
