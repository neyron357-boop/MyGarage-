import type { Lang } from './types';

/*
 * v1.59.2 (the owner 09/12: «транскрибция и перевод голосовых на таджикском… там говорят на смешанных диалектах и уличным
 * разговором, смешанным с русскими словами»): when a chat's words are worth translating for the manager, and what of the garage's
 * AI answer is in his language. No AI here: letters and words.
 */

/** Arabic, Urdu, Hindi letters (audit 27/11). */
const OTHER_SCRIPT = /[؀-ۿݐ-ݿऀ-ॿ]/;
/** Cyrillic letters Russian has not: Tajik (ғ ӣ қ ӯ ҳ ҷ), Uzbek (ў), Kazakh and Kyrgyz (ң ә ө ү ұ һ і). */
const OTHER_CYRILLIC = /[ғӣқӯҳҷўңәөүұһі]/i;

/**
 * Tajik as it is typed on a Russian keyboard — without ҳ қ ҷ ғ ӯ ӣ (х, к, ч, г, у, и in their place): its everyday words, none of
 * them a Russian word (not «не», «дар», «ха», «аз», «он»), nor a greeting or a form of address a Russian translation keeps or a
 * Russian speaker of Central Asia writes too («салом», «ассалому», «ака», «апа», «усто»).
 */
const TAJIK_WORDS = new Set(
  (
    'рахмат ташаккур бале майлаш хуб нагз нест хаст аст шуд шуда шудаст шудааст мешавад мешад мешава ' +
    'нашуд бошад бошем бошед чи чиз чизе чанд чандта кай кучо кани имруз пагох дируз хозир хамин хамон инро онро ин ман мо шумо ' +
    'барои агар баъд лекин вале тайёр мошин мошина мошинаи гап гапи гуфт гуфтам гуфтед лозим даркор кор кори бародар додар ' +
    'биёр биё биёред биёед омад омадам омадем рафт рафтам рафтем кардам кардем кардед кардан кадем кадам кунед кунам ' +
    'кунем куни кунад намешавад намедонам медонам медонед дорам дорем доред надорам надорем пул пулаш пулашро харид харидам ' +
    'фиристед фиристам равам равем меравам хабар хабари саломат ташаккур дуруст нахайр хайр'
  ).split(' '),
);
/** A Tajik verb: «ме-»/«наме-» and a Tajik stem (мекунам, мешавад, медиҳам, меоям, намедонам) — not Russian «меняем», «мешаем». */
const TAJIK_VERB = /^(на)?ме(кун|шав|шад|рав|рас|о[яём]|бин|дон|гир|гу[яйе]|ди[хҳ]|де[хҳ]|х[уӯ]р|фа[хҳ]м|пурс|тон|зан|хо[хҳ]|мон|тарс|шин|ист|ор[аеи]|ёб|фирист|пард|партой|парто)/;
/** Tajik endings Russian words do not have: «-ро» after «а», «ш», «ҳо» (машинаро, пулашро, запчастҳоро). */
const TAJIK_END = /\p{L}{2,}(аро|шро|[хҳ]оро)$/u;

/** Tajik in Latin letters (as some type it): the words no English or Russian speaker writes. */
const TAJIK_LATIN = new Set(
  (
    'salom assalomu rahmat raxmat tashakkur nagz meshavad meshad mekunam mekunem mekuned mekuni namekunad namedonam medonam shud shuda ' +
    'kardam kardem kardan kuned kunem pagoh pagox imruz hozir xozir kujo kucho mashinai moshin moshina moshinai lozim darkor ' +
    'hamin xamin inro onro barodar tayyor tayor meoyam meravam medihem medixam pulashro'
  ).split(' '),
);

/** v1.59.2: Tajik — by its own letters or, typed without them, by two of its words. */
export function looksTajik(text: string): boolean {
  const t = (text ?? '').toLowerCase();
  if (/[ӣӯҷ]/.test(t)) return true;
  let hits = 0;
  for (const w of t.split(/[^\p{L}]+/u)) {
    if (!w) continue;
    if (TAJIK_WORDS.has(w) || TAJIK_LATIN.has(w) || TAJIK_VERB.test(w) || TAJIK_END.test(w)) hits++;
    if (hits >= 2) return true;
  }
  return false;
}

/** A message the manager may want in his language (audit 27/11: Arabic, Urdu, Hindi; v1.59.2: Tajik, Uzbek, Kazakh…). */
export function worthTranslating(text: string): boolean {
  return !!text && (OTHER_SCRIPT.test(text) || OTHER_CYRILLIC.test(text) || looksTajik(text));
}

/**
 * v1.59.2: words the garage's AI wrote «in the manager's language» that really are — a light model once wrote the meaning of an
 * Arabic voice in Arabic: such words are not shown as his.
 */
export function inLanguage(text: string | undefined, lang: Lang): boolean {
  const t = (text ?? '').trim();
  if (!t || OTHER_SCRIPT.test(t)) return false;
  return lang === 'ru' ? /[а-яё]/i.test(t) && !OTHER_CYRILLIC.test(t) && !looksTajik(t) : /[a-z]/i.test(t);
}

/** What the garage's AI heard in a voice message (services/ai.ts `HeardVoice`). */
export interface Heard {
  text: string;
  clean?: string;
  translated?: string;
  english?: string;
  from: string;
}

/**
 * v1.59.2: a voice's words for the app's own readers — the work group's and a customer's notes, the customer's answer to an
 * estimate: as said; a Tajik one — in Russian (its dialect and Russian words read surer as the AI put them into Russian than as
 * its letters).
 */
export function voiceWords(v: Heard | undefined): string {
  if (!v) return '';
  const said = (v.text || v.clean || '').trim();
  if (v.from !== 'tg') return said;
  return (inLanguage(v.translated, 'ru') ? v.translated! : v.english || said).trim();
}
