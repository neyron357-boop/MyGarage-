import { CAR_MAKES } from './carCatalog';
import { anyCountryPart } from './carOrigin';
import { roundFils } from './money';
import { PART_WORDS, partWordsIn, partWordsOf } from './partWords';
import { isSignatureLine } from './signature';
import { isShopHead, isShopTotal, isShopWord } from './shopTalk';
import { cutWords } from './cutWords';

/*
 * A supplier's answer to the garage's parts request, read without AI (v0.79, the user: «прочитать переписки с
 * поставщиками и понять, в каких форматах они отправляют цены и наличие, чтобы приложение сразу выставляло цены к
 * позициям заказа — без ИИ»). The formats are the ones the garage's own suppliers write (read in its WhatsApp,
 * 2026-11-24: 16 suppliers, 33 requests, 51 answers):
 *
 *   - our list copied back, a price on each line:  «1. GEAR FILTER ---165  1 HOUR ORDER» · «2. … --- NA» · «+TAX»
 *   - price × quantity either way round:           «55x2» · «4X20+VAT» · «25*4» · «50+50=100»
 *   - several kinds on a line:                     «org 295x1/dupl 155x1» · «25x4 org  15x4  ngk» · «440+VAT ORG---DUP-495+VAT»
 *   - the lines in order, without names:           «440+VAT ORG ⏎ 290+VAT ORG»
 *   - a word of the line instead of its number:    «gasket 85 ⏎ seal 55»
 *   - one price for a one-part request:            «40» · «60  1 LITER»
 *   - none:                                        «NOT AVAILABLE» · «no have» · «Soryy out of stock» · «na» · «21606-00X0B----NA»
 *   - the kind alone, in a message of its own:     «original»
 *   - (v1.04, the garage's chats 28/11) a set priced part by part: «150+80+75+80» (385, one price) · «55+35 +VAT»;
 *     not prices: «std/0.50/0.25» (sizes), «× 2....265» (our quantity — the price is 265), «2 point something percentage»
 *   - (v1.110) not prices: «17:00», «5 pm», the car's year («camry 2018»), «7 days return», our own order sent back; a tyre's
 *     size, index and year («205/55/16 91V 2025 japan 240» — 240); «only left» — that side is there
 *
 * What is not sure is not guessed: a line that cannot be told which part it is about is left as words (`unmatched`).
 * Which request a message is about — domain/supplierThread.ts (the chat read as a conversation).
 */

/** The numbers a message says (prices, quantities, sums of a set): what the AI's reading of it may take a price from. */
export function numbersSaid(text: string): number[] {
  const t = clean(text);
  const out = new Set<number>();
  for (const m of t.matchAll(/\d{1,3}(?:,\d{3})+|\d{1,7}(?:[.,]\d{1,2})?/g)) out.add(num(m[0]));
  for (const x of atoms(t)) {
    out.add(x.a);
    if (x.b !== undefined) {
      out.add(x.a * x.b);
      out.add(x.b);
    }
  }
  return [...out].filter((n) => n > 0);
}

export type OfferKind = 'oem' | 'aftermarket' | 'used';

/** A requested line, as the request listed it (its place in the list is its number). */
export interface AskLine {
  name: string;
  qty: number;
  number?: string;
}

export interface ReplyOffer {
  kind: OfferKind;
  /** The supplier said which kind (else it is the kind the line asked for, or aftermarket). */
  kindSaid: boolean;
  /** A unit's price, fils, as said (`vat` says what it holds). */
  unitFils?: number;
  /** How many the price was said for («55x2» — 2). */
  qty?: number;
  vat: 'net' | 'gross' | 'unsaid';
  brand?: string;
  /** Days until it is here: 0 — today (in stock, «1 hour order»). */
  days?: number;
  /** The supplier's own words that are none of the above («need sample», «set», «1 hour order»). */
  note?: string;
  /** Not available. */
  na?: boolean;
  /** «Checking»: an answer still to come. */
  pending?: boolean;
}

export interface ReplyLine {
  /** The requested line's place (0 — the first). */
  index: number;
  offers: ReplyOffer[];
}

export interface ParsedReply {
  lines: ReplyLine[];
  /** The kind said for the whole message (a line «ORIGINAL» of its own). */
  kindAll?: OfferKind;
  /** «+TAX» on a line of its own: every price is without VAT. */
  vatAll?: 'net' | 'gross';
  /** Only an acknowledgement («ok», «sent», «yes»). */
  ack?: boolean;
  /**
   * «Not available» said to the whole request («na», «no have»): for the parts this supplier has not answered yet —
   * an «na» after prices is about what was left (seen: three priced, then «na» to the question about the fourth).
   */
  naAll?: boolean;
  /** The message lists more parts than the request had: it answers another request (none of it is put on this one). */
  other?: boolean;
  /** Lines with something in them that could not be put on a part. */
  unmatched: string[];
  /**
   * v1.94: the lines the talk was about when the message says only a kind («Ball joint original ?» — «ORIGINAL»): the kind is
   * theirs, not every line's (set by services/waAsk.ts from the thread).
   */
  focus?: number[];
  /**
   * v1.113: the lines (their indexes) whose old price we asked him about just before («is your price still the same?»): what he says of one
   * takes that price's place — a number without a kind is of the kind he sold it as, «not available» — none of it any more.
   */
  still?: { index: number; fils?: number; kind?: OfferKind }[];
  /** v1.94: the message whose prices a kind alone is about (our kind question quoted it — services/waAsk.ts). */
  kindMsg?: string;
}

/* ---------- Words ---------- */

// v1.94 (read in the garage's chats 18/12): «ORIGIANL», «Oragnal»; «company» — the dealer's own part («Both company order»,
// «COMPANY NOT AVAILABLE YOU NEED DUPLI»); «GERMAN» («GERMn», «garman») — a German maker's part, not the car maker's (its
// «ORG» is quoted beside it); «AFM» — aftermarket; «TIWAN»
const OEM = /^(org|orig|orginal|original|origina|origional|orignal|origianl|oragnal|origanal|orignl|genuine|genuin|gen|oem|oe|company|compny)$/i;
const AFTER = /^(dup|dupl|dupli|duplicate|duplicat|dupicate|copy|aftermarket|aftermrkt|afm|commercial|taiwan|tiwan|taiwn|tw|china|chinese|thailand|korea|german|germany|germn|garman|replacement|replace|compatible)$/i;
const USED = /^(used|second|2nd|scrap|secondhand|бу)$/i;
/** Makers of parts and oils the garage's suppliers name: a brand is an aftermarket part (the car's own make — the original). */
const BRANDS = new Set(
  'ngk denso bosch valeo aisin kyb tokico mobil shell castrol total motul liqui moly mann mahle sakura febi lemforder trw brembo akebono nisshinbo mintex ctr 555 gates dayco contitech skf ntn nsk koyo fag hella osram philips varta acdelco delco motorcraft mopar moog sachs exedy luk valvoline petronas adnoc eneos idemitsu depo amaron toyota nissan honda mitsubishi hyundai kia mazda lexus suzuki subaru isuzu ford chevrolet gmc jeep renault peugeot mg infiniti'.split(' '),
);
/** A maker of parts or a car's make (a line's «KYB», «GEAR OIL NISSAN NS-3» — not what the part is). */
export const brandWord = (w: string): boolean => BRANDS.has(w.toLowerCase());
// «ONLY HONDA» is none for this car; «ONLY TOMORROW» is when (v1.04, read in the garage's chats)
// v1.10.2: «NISSAN NOT HAVE» (a queue stood 20 minutes on it), «don't have», «not found» — and the Arabic «ما في», «مافي»,
// «لا يوجد», «غير متوفر», «ما عندنا» (`AR_NA`: no \b around Arabic letters)
// v1.94: «GEAR FILTER NOT CUMING», «no dealing», «not dealing»; «send only dis» is not «only Honda»
// v1.110 (the calm-decisions audit, A20): «only left» — the left one is there (`onlyThere`), not «not available»
const NA = /\b(n\/?a|not\s*(?:available|availabl|avl|avail|in\s*stock|have|found|c[ou]+ming|deal(?:ing)?)|do\s*n[o']?t\s*(?:have|deal)|dont\s*(?:have|deal)|no\s*(?:have|stock|stok|available|deal(?:ing)?)|out\s*of\s*stock|nil|finished|only\s+(?!tomorrow|today|now|tonight|morning|evening|after|original|orginal|org|genuine|dup|dupl|duplicate|copy|used|one|1|this|dis|these|that|those|it|same|sample|photo|pic|left|right|front|rear|back|upper|lower|inner|outer|lh\b|rh\b|frt?\b|rr\b)\w+\s*$)\b/i;
/** v1.94: «NOW NO HAVE DELIVERY MEN» — no one to bring it, not no part. */
const NA_ELSE = /\b(deliver\w*|driver|men|payment|card|cash|location|address|machine)\b/i;
/** v1.110: «nothing left», «no more left» — none; not «no left side», «not left, right». */
const NONE_LEFT = /\b(?:no|not|nothing|none)\s+(?:any\s+|more\s+)?left\b(?!\s*(?:side|hand|only|and|or|right|[&,/]|\d))/i;
const isNa = (t: string) => ((NA.test(t) || NONE_LEFT.test(t)) && !NA_ELSE.test(t)) || AR_NA.test(t);
const AR_NA = /(ما\s*في|مافي|لا\s*يوجد|غير\s*متو?فر|ما\s*عند(?:نا|ي)|خلص)/;
const PENDING = /\b(checking|will\s+check|let\s+me\s+check|check(?:ing)?\s+and\s+(?:tell|update))\b/i;
const ACK = /^(ok(?:ay)?|okk?|sent|yes|yeah|sure|done|noted|thanks?|thank\s+you|👍|✅)[.!\s]*$/i;
const UNIT = /^\s*(l|lt|ltr|ltrs|liter|litre|liters|litres|litr|ml|gal|gals|gallons?|galon|galoon|pcs?|pieces?|psc|nos|hours?|hrs?|days?|mins?|minutes?|minuts?|kg|g|mm|cm|inch|v|w|amp|ah|k)\b/i;

const clean = (s: string) =>
  s
    .replace(/\r/g, '')
    .replace(/[‒-―−]/g, '-')
    // v1.113: our question on a line of two sides, sent back with it
    .replace(/\(\s*both sides in stock\s*\??\s*\)/gi, ' ')
    .replace(/×/g, 'x')
    // v1.04 (read in the garage's chats): «140X× 2» — the sign typed twice; «× 2....265» — dots part the price as dashes do;
    // «295+TAX AFTER MARKET» — one word
    .replace(/(\d)\s*x\s*x\s*(?=\d)/gi, '$1x')
    .replace(/\bafter\s*-?\s*market\b/gi, 'aftermarket')
    .replace(/\.{2,}/g, ' --- ')
    // v1.94: «PLUS TAX»; WhatsApp's bold only around words — «395*2 / 75*2» is two products, not a bold «2 / 75»
    .replace(/\bplus\s*(vat|tax)\b/gi, '+$1')
    .replace(/(?<![\p{L}\p{N}])[*_~]{1,2}(?=\S)([^\n*_~]+?)(?<=\S)[*_~]{1,2}(?![\p{L}\p{N}])/gu, '$1');

/* ---------- Numbers that are not prices (v1.110) ---------- */

/** What the numbers of a message may be besides prices: our car's words and year, our own words' numbers, a tyre asked. */
interface About {
  /** The words a car is called by: any make, our car's model — a year beside them is the car's. */
  car?: Set<string>;
  /** Our car's year, when our words said it. */
  year?: number;
  /** The numbers of our own message («order 512»). */
  sent?: Set<string>;
  /** The line is a tyre: its size, index and year are its own. */
  tyre?: boolean;
  /** …and the size asked («205-55-16»): «205/55» alone is it. */
  size?: string;
}

const blank = (m: string) => ' '.repeat(m.length);

/** «17:00», «5:30pm»; «at 17.00», «driver coming at 6»; «5 to 6 pm» (the last one's «pm» — `atoms`). */
const CLOCK = /(?<![\d:.,])(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?![\d:])/g;
const CLOCK_RANGE = /(?<![\d:.,])(?:1[0-2]|0?[1-9])(?:[.:]\d{2})?(?=\s*(?:to|or|and|till|-)\s*\d{1,2}(?:[.:]\d{2})?\s*(?:am|pm|a\.m|p\.m)\b)/gi;
const CLOCK_AFTER = /\b(at|by|before|after|till|until|around)\s+((?:1[0-2]|0?\d|(?:1[3-9]|2[0-3])(?=\.(?:00|15|30|45)))(?:\.(00|15|30|45))?)(?![\d.,:/]*\d)(?!\s*(?:[x*+]|\/-|org|orig\w*|genuine|dup\w*|copy|used|aed\b|dhs?\b|each\b|only\b|per\b|minu?\w*\b|hours?\b|hrs?\b|days?\b))/gi;
/** «by 14.10», «until 05/12»: a date. */
const DAY_MONTH = /\b(?:by|until|till|before)\s+(?:[0-2]?\d|3[01])[./](?:0[1-9]|1[0-2])(?![\d.,/]*\d)(?!\s*(?:[x*+]|aed\b|dhs?\b|each\b))/gi;
/** Talk of when something comes or is open: only then is a bare «at 6», «after 5» a time («after 20» may be «aftermarket 20»). */
const WHEN_TALK = /\b(driver|deliver\w*|com(?:e|ing)|collect\w*|pick\w*|reach\w*|send\w*|clos(?:e|ed|ing)|open\w*|shop|today|tomorrow|morning|evening|night|afternoon)\b/i;

/** «7 days return», «return within 10 days», «6 months warranty»: terms — neither when it comes nor a price. */
const TERMS = /\b\d{1,3}\s*(?:days?|weeks?|months?|years?|yrs?)\s*(?:(?:of|for|full|checking|check|money)\s+)*(?:return(?:able)?|exchange|warr?[ae]nty|guarant(?:ee|y)|refund)\b|\b(?:return(?:able)?|exchange|warr?[ae]nty|guarant(?:ee|y)|refund)(?:\s+(?:policy|period|time|within|in|is|for|only))*\s*:?\s*\d{1,3}\s*(?:days?|weeks?|months?|years?|yrs?)\b/gi;

const YEAR = /(?<![\d.,/*])((?:19[89]|20[0-3])\d)(?!\d|[.,]\d|\s*[x*]\s*\d|\s*\+|\s*(?:aed|dhs?|dirhams?|each)\b)/gi;
/** The makes' own words («TOYOTA», «LAND ROVER»); a word that is a part's («TANK») — not one of them. */
const MAKE_WORDS = new Set(CAR_MAKES.flatMap((m) => m.toUpperCase().split(/[^A-Z]+/)).filter((w) => w.length >= 3 && !PART_WORDS.has(w)));

/** «2015-2018», «2015 to 2018», «2018/2019», «2016, 2017, 2018» — the years a part fits, in their order: none of them a price. */
const YEARS = /(?<![\d.,*])(?:(?:19[89]|20[0-3])\d\s*(?:[-/,&]|to|till|and|or)\s*)+(?:19[89]|20[0-3])\d(?!\d|[.,]\d|\s*[x*]\s*\d|\s*\+|\s*(?:aed|dhs?|dirhams?|each)\b)/gi;

/** The car's years out: «camry 2018», «2018 camry», «mazda 6 2018», «camry 2015 to 2018»; «original toyota 2000» — a price. */
function blankYears(t: string, about: About): string {
  const one = t.replace(YEARS, (m: string) => {
    const ys = m.match(/\d{4}/g)!.map(Number);
    return ys.every((y, i) => !i || y > ys[i - 1]) ? blank(m) : m;
  });
  t = one;
  return t.replace(YEAR, (m: string, y: string, at: number) => {
    const word = (w?: string) => {
      const W = (w ?? '').toUpperCase();
      return (y !== '2000' || about.year === 2000) && (MAKE_WORDS.has(W) || !!about.car?.has(W));
    };
    const before = /([\p{L}\p{N}]+)[\s,.:('-]*?(?:\s([\p{L}\d]{1,4}))?[\s,.:('-]*$/u.exec(t.slice(0, at));
    const next = /^[\s,)-]*([\p{L}][\p{L}\p{N}]*)/u.exec(t.slice(at + m.length))?.[1];
    const prev = /([\p{L}\p{N}]+)[\s,.:('-]*$/u.exec(t.slice(0, at))?.[1];
    // «MAZDA 6 2018», «CRUISER 200 2018»: the model's own number between
    const past = before?.[2] && /\d/.test(before[2]) && !/^\d{4}$/.test(before[2]) ? before[1] : undefined;
    // (the very year of our car needs no word beside it: «2018 available»)
    const ownYear = about.year === Number(y) && y !== '2000';
    if (!ownYear && !word(prev) && !word(past) && !word(next)) return m;
    // «org toyota 1990» with no other number on its line, «org 1990»: a price, when it is not our car's year
    if (!ownYear) {
      const line = t.slice(t.lastIndexOf('\n', at) + 1, (t.indexOf('\n', at) + 1 || t.length + 1) - 1).replace(/^\s*\d{1,2}\s*[.)]\s*/, '')
        // (when it comes, how many — no other price)
        .replace(/\b\d{1,3}\s*(?:hours?|hrs?|days?|minu?t?e?s?|weeks?|pcs?|pieces?)\b/gi, '');
      if ([prev, next].some((w) => w && kindOfWord(w.toUpperCase()))) return m;
      if ((line.match(/\d+/g) ?? []).length === 1 && line.split(/[^\p{L}]+/u).some((w) => w && kindOfWord(w.toUpperCase()))) return m;
    }
    return blank(m);
  });
}

/** The words our own message and the job call the car by, and its year. */
function aboutCar(opts: { make?: string; car?: string; sent?: string }): About {
  const car = new Set<string>();
  const add = (words: string) => {
    for (const w of words.toUpperCase().split(/[^\p{L}\p{N}]+/u)) if (w.length >= 2 && /\p{L}/u.test(w) && !PART_WORDS.has(w) && !kindOfWord(w) && !SKIP.has(w)) car.add(w);
  };
  add(`${opts.make ?? ''} ${opts.car ?? ''}`);
  let year: number | undefined;
  const sent = clean(opts.sent ?? '');
  for (const l of sent.split('\n')) {
    // our car line — «Toyota Camry 2018»; by hand «camry 2018 brake pads»
    const m = /^\s*(?!\d{1,2}\s*[.)])(\D{2,40}?)\s*\b((?:19[89]|20[0-3])\d)\b/.exec(l);
    if (!m) continue;
    add(m[1].trim().split(/\s+/).slice(-3).join(' '));
    year ??= Number(m[2]);
  }
  return { car, year, sent: new Set(sent.match(/(?<![\p{L}\p{N}.,-])\d{2,6}(?![\p{L}\p{N}.,-])/gu) ?? []) };
}

/* ---------- Tyres (v1.110, Н2) ---------- */

const TYRE = /\b(?:tyres?|tires?)\b|(?:^|[^а-яё])шин[аыу]?(?![а-яё])|покрышк/i;
/** (A sign or a space before the rim: «245 2024» is a price and a year.) A tyre's size: 205/55R16 · 205/55/16 · 195/65 R15 · 205 55 16, its index after it («91V», «121/118 S», «XL»). */
const TYRE_SIZE = /(?<![\d.,])([1-3]\d5)\s*[/\s-]\s*([2-9][05])\s*(?:[/\s-]\s*(?:Z?RF?\s*[-/]?\s*)?|Z?RF?\s*[-/]?\s*)(1[2-9]|2[0-4])(?:\.5)?(?!\d)(?:\s*C\b)?(?:\s*(?:\d{2,3}\/)?(?:6[5-9]|[7-9]\d|1[01]\d|12[0-6])\s?[HTSVWYQR]\b)?(?:\s*XL\b)?/gi;
/** Its other ways: 31x10.5R15 · 35x12.5-20; 195R15C · 11R22.5 · 7.50R16; an index 121/118S; «10 PR»; «week 12»; «rim 16». */
const TYRE_OTHER = [
  /(?<![\d.,])\d{2}(?:\.\d)?\s*[x/]\s*\d{1,2}(?:\.\d{1,2})?\s*(?:[-/]?\s*R\s*-?|-)\d{2}(?!\d)/gi,
  /(?<![\d.,])\d{1,3}(?:\.\d{1,2})?Z?R\s?-?(?:1[2-9]|2[0-4])(?:\.5)?C?(?![\p{L}\d])/giu,
  /(?<![\d.,])\d{2,3}\/\d{2,3}[HTSVWYQRNLMPK]\b/gi,
  /\b\d{1,2}\s*(?:pr|ply)\b/gi,
  /\bweek\s*[-:]?\s*\d{1,2}(?!\d)/gi,
  /\b(?:rim|ring|size|r)\s*[-:]?\s*(?:1[2-9]|2[0-4])(?![\d.,x*])/gi,
];
/** «DOT 2024», «DOT 1224», «12/2024», «Y26»; a year alone — not «2025 AED». */
const TYRE_DATE = /\bdot\b[\s:.-]*(\d{4}|\d{2}\s?\/\s?\d{2,4}|\d{2})(?!\d)|(?<![\d/])((?:0?[1-9]|[1-4]\d|5[0-3])\/20[12]\d)(?![\d/])|\by['’]?\s?(1[5-9]|2\d|30)\b|(?<![\d.,/]|(?<!\d\s*)\b(?:aed|dhs?|price)[\s:.]*)(20(?:1[5-9]|2\d|30))(?!\d|[.,]\d|\s*\+|\s*(?:aed|dhs?|dirhams?)\b)/gi;
const TYRE_LANDS: [string, RegExp][] = (
  [
    ['China', 'china|chinese|chaina'], ['Japan', 'japan|japanese'], ['Thailand', 'thailand|thai'], ['Indonesia', 'indonesian?'], ['Korea', 'korean?'], ['Vietnam', 'vietnam'], ['Taiwan', 'taiwan|tiwan'],
    ['Turkey', 'turkey|turkish'], ['India', 'indian?'], ['Germany', 'german|germany'], ['Poland', 'poland'], ['Philippines', 'philippines?'], ['Malaysia', 'malaysian?'], ['Serbia', 'serbian?'], ['Slovakia', 'slovakia'],
    ['Czechia', 'czech|czechia'], ['Hungary', 'hungary'], ['Romania', 'romania'], ['Spain', 'spain'], ['Italy', 'italy|italian'], ['France', 'france|french'], ['Russia', 'russian?'], ['USA', 'usa|american?'], ['Europe', 'europe|european'],
  ] as [string, string][]
).map(([name, words]) => [name, new RegExp(`\\b(?:${words})\\b`, 'gi')]);
/** Makers of tyres: a maker's name only on a tyre's line («general», «cooper», «triangle» are words elsewhere). */
const TYRE_BRANDS = new Set(
  'bridgestone bridgeston michelin michlin yokohama dunlop goodyear continental conti pirelli hankook kumho toyo nexen maxxis falken bfgoodrich cooper firestone general apollo mrf roadstone sailun triangle linglong westlake goodride nankang accelera achilles gt giti zeetex doublestar aeolus roadx joyroad landsail otani nitto kenda laufenn petlas lassa arivo windforce habilead comforser federal sumitomo uniroyal radar austone rovelo royalblack boto kapsen annaite ceat davanti longmarch samson arisun prinx haida grenlander'.split(' '),
);

/** Is a line asked a tyre (its name, or a tyre's size alone): not its valve, sensor, bolts. */
export function isTyre(name: string): boolean {
  if (/\b(bolts?|nuts?|studs?|repair|puncture|balanc\w*|inflator|carrier|jack|rods?|ends?)\b/i.test(name)) return false;
  return (TYRE.test(name) && anyCountryPart(name)) || !!sizeOf(name);
}
/** A tyre's size as compared: «205/55R16», «205 55 16» — «205-55-16». */
function sizeOf(text: string): string | undefined {
  const m = new RegExp(TYRE_SIZE.source, 'i').exec(text);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}
const blankSizes = (t: string) => TYRE_OTHER.reduce((x, re) => x.replace(re, blank), t.replace(TYRE_SIZE, blank));

/** A tyre's year and country, as the supplier said them, and where. */
function tyreFacts(t: string): { at: number; end: number; land: boolean; say: string }[] {
  const q = blankSizes(t);
  const out = [...q.matchAll(TYRE_DATE)].map((m) => {
    const code = m[1]?.replace(/\s+/g, '');
    return { at: m.index, end: m.index + m[0].length, land: false, say: code ? (/^20\d\d$/.test(code) ? code : /^\d\d$/.test(code) ? `20${code}` : `DOT ${code}`) : m[3] ? `20${m[3]}` : (m[2] ?? m[4]) };
  });
  for (const [say, re] of TYRE_LANDS) for (const m of q.matchAll(re)) out.push({ at: m.index, end: m.index + m[0].length, land: true, say });
  return out.sort((a, b) => a.at - b.at);
}

/**
 * The words of a number taken out go with it — «at 5 pm», «year 2018», «2024 model»: left alone beside a price they made it a time or a
 * year too («180 at 5 pm delivery» lost its 180).
 */
function withWords(was: string, now: string): string {
  const marks = [...now].map((c, i) => (c === ' ' && was[i] !== ' ' ? '\u0001' : c)).join('');
  return marks.replace(/(?:\b(?:year|model|modal|yr|mfg|dot)\s*[:.-]?\s*)?\u0001[\u0001 ]*(?:\b(?:year|model|modal|yr|am|pm|a\.m\b\.?|p\.m\b\.?|hrs?|o['’]?clock)(?![\p{L}\d]))?/giu, blank);
}

/** The message with the numbers that cannot be prices blanked (its length kept: the words around keep their places). */
function notPrices(text: string, about: About): string {
  return withWords(text, blankOut(text, about));
}
function blankOut(text: string, about: About): string {
  let t = text.replace(TERMS, blank).replace(CLOCK_RANGE, blank).replace(CLOCK, blank).replace(DAY_MONTH, blank);
  const when = WHEN_TALK.test(t);
  t = t.replace(CLOCK_AFTER, (m: string, prep: string, _h: string, min?: string) => (when || (min && !/after/i.test(prep)) ? blank(m) : m));
  // «open 9 to 6», «from 9 to 6»
  t = t.replace(/(\bfrom\s+)?(?<![\d.,:/x*])(?:1[0-2]|0?\d)(?:\.(?:00|15|30|45))?\s*(?:to|till)\s*(?:1?\d|2[0-4])(?:\.(?:00|15|30|45))?(?![\d.,]*\d)(?!\s*(?:aed|dhs?|each)\b)/gi, (m: string, from?: string) => (when || from ? blank(m) : m));
  // «only 6 left»: how many there are
  t = t.replace(/\bonly\s+(?:1?\d|20)\s+(?:pcs?\s+|pieces?\s+)?left\b/gi, blank);
  t = blankYears(t, about);
  // our order's number said back («order 512») — only when our own words had it
  if (about.sent?.size) t = t.replace(/\b(?:order|job|invoice|ref)\s+(\d{2,6})(?![\d.,]*\d)/gi, (m: string, n: string) => (about.sent!.has(n) ? blank(m) : m));
  if (!about.tyre) return t;
  // «245/2024», «245 2024+vat»: the price, then the year it was made
  t = blankSizes(t)
    .replace(/(?<![\d.,/])(\d{3})(\s*\/\s*|\s+)(20(?:1[5-9]|2\d|30))(?!\d|[.,]\d)/g, (_m, p: string, gap: string, y: string) => p + blank(gap) + blank(y))
    .replace(TYRE_DATE, blank);
  const [w, a] = about.size?.split('-') ?? [];
  return w ? t.replace(new RegExp(`(?<![\\d.,])${w}\\s*/\\s*${a}(?![\\d.,])`, 'g'), blank) : t;
}

const SIDES = 'left|right|front|rear|back|upper|lower|inner|outer|lh|rh|frt?|rr|(?:driver|passenger)(?=\\s+side)';
/** v1.110: «only left», «right side only», «only 1 left» — there, that side or so many (not «only right now», «only lower price», not a question — «only that one, right?»). */
const ONLY_THERE = new RegExp(
  `\\bonly\\s+(?:the\\s+)?(?:${SIDES})(?:\\s+(?:side|one|hand))*(?=\\s*(?:$|[^\\p{L}\\s?]|(?:available|avail|avl|have|there|in\\s+stock|bro|brother|boss|sir)(?!\\p{L})))|\\b(?:${SIDES})(?:\\s+(?:side|one|hand))*\\s+only\\b(?!\\s*\\?)|\\bonly\\s+(?:one|two|1?\\d|20)\\s+(?:pcs?\\s+|pieces?\\s+)?left\\b`,
  'iu',
);
/** The words that say it — nothing when the rest of them says «not available» of no side («right NA, only left» — the left is there). */
function onlyThere(t: string): string | undefined {
  const m = ONLY_THERE.exec(t);
  if (!m) return undefined;
  const rest = t.replace(m[0], ' ');
  return isNa(rest) && !placesOf(rest).size ? undefined : m[0].replace(/\s+/g, ' ').trim();
}

const tokens = (s: string) =>
  s
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/** A name as the request listed it, without its quantity and number: «SPARK PLUG ORIGINAL × 4 (90919-01253)» → its words. */
function nameTokens(name: string) {
  return tokens((isTyre(name) ? blankSizes(name) : name).replace(/\(.*?\)/g, ' ').replace(/\s[x×]\s*\d+\s*(pcs?)?\b/gi, ' '));
}

/** The request's own lines in an answer (the car, the VIN, our last line): not the supplier's words. */
function ours(line: string): boolean {
  const l = line.trim();
  if (!l) return true;
  if (/^(vin\b|made in\b|price and availability|diagrams in the photos|photos of the (?:car|parts)|used parts|part no\b|part:|tyres: size, year\b)/i.test(l)) return true;
  // v1.113: our order, our question about an old price, «PRICE ONLY» of the requests before v1.118 (domain/shopTalk.ts)
  if (isShopWord(l)) return true;
  if (/^[A-HJ-NPR-Z0-9]{17}$/i.test(l)) return true;
  // v1.19: our signature under the request, pasted back with it
  if (isSignatureLine(l)) return true;
  // v1.110: our order (domain/supplierOrder.ts): its car line, when we come
  if (/·\s*VIN\s+[A-Z0-9]{8,17}$/i.test(l)) return true;
  // our car line, as we write it: «Toyota Camry 2019» (a model's year, no price words)
  // (v1.94: and its engine — «Toyota HiLux 2019 2.4L 2GD»: until v1.94 its year was read as a price)
  if (/^\*?[A-Za-z][\w -]{1,40}\s(19|20)\d{2}(\s+\d(\.\d)?\s*L)?(\s+(?=[\w-]*[A-Za-z])[\w-]{2,14})?\*?$/i.test(l) && !/\b(org|dup|vat|tax|aed)\b|--/i.test(l)) return true;
  return false;
}

/**
 * v1.110 (the calm-decisions audit, A20): our own order sent back («ORDER 512 — please send: ⏎ 1. BRAKE PADS (original) — 180.00 AED
 * + VAT») — our words, not an answer (read as three prices: 180, the car's year, the hour we come). What he wrote after a line of it
 * is his. v1.113: `mine` — the lines as we sent them: one with the price changed in it («… — 190.00 AED + VAT») is his answer.
 */
const ownLine = (l: string): string => clean(l).toUpperCase().replace(/[^\p{L}\p{N}.+]+/gu, ' ').trim();
/** Our order's and price question's part lines, as they are compared (`parseReply` `mine`). */
export const ownLines = (texts: string[]): Set<string> => new Set(texts.flatMap((t) => clean(t).split('\n')).filter((l) => /^\s*\d{1,2}\.\s.*\sAED\b/i.test(l)).map(ownLine));

function withoutOrder(lines: string[], mine?: ReadonlySet<string>): string[] {
  if (!lines.some(isShopHead)) return lines;
  return lines.flatMap((l) => {
    if (/^\s*thank you!?\s*$/i.test(l) || isShopTotal(l)) return [];
    const m = /^(\s*\d{1,2}\.\s.*?)\s+-\s+([\d,]+(\.\d{2})?\s*AED\b(?:\s*\+\s*VAT\b)?(?:\s*each\b)?(?:,\s*no\s+VAT\b)?)(.*)$/i.exec(l);
    // (we write two decimals: a round number is his)
    if (m && !m[3] && !mine?.size) return [l];
    if (m && mine?.size && !mine.has(ownLine(`${m[1]} - ${m[2]}`))) return [`${m[1].replace(/\([^()]*\)/g, ' ').replace(/x\s*\d+\s*$/i, '')} ${m[2].replace(/\bAED\b|\beach\b|,\s*no\s+VAT\b/gi, ' ')} ${m[4].trim()}`.trim()];
    if (m) return m[4].trim() ? [`${m[1]} ${m[4].trim()}`] : [];
    // (a line with no price of ours, nothing after it)
    return /^\s*\d{1,2}\.\s[^()]*(?:\([^()]*\))?\s*(?:x\s*\d+)?\s*$/i.test(l) && !atoms(l.replace(/^\s*\d{1,2}\./, '').replace(/x\s*\d+\s*$/i, '')).length && !isNa(l) ? [] : [l];
  });
}

/* ---------- An answer to «is your price still the same?» ---------- */

const set = (s: string): ReadonlySet<string> => new Set(s.split(' '));
const CALL = 'bro brother boss sir dear my friend habibi sorry now it is its the this ya please pls thanks thank you today';
const CALLS = set(CALL);
const NO_WORDS = set(`${CALL} no not na n nil available availble avilable avail avl avbl have stock out of finish finished we i dont`);
const PRICE_WORDS = set(`${CALL} yes ok okay okk yeah sure aed dh dhs dhm dirham dirhams vat tax plus each pc pcs piece only price new last final best rate available avl have increased changed become becomes became for will be`);
/** «Left not available» — of which part? A side is on more lines than one, or half of one. */
const SIDE = set('left right front rear back upper lower inner outer lh rh fr rr both one');
const OF_NO = /(?:^|[^a-z])(?:n\/?a|nil|not?|dont|out of stock|finish\w*)(?:[^a-z]|$)/i;

/**
 * v1.113: the whole of his answer is plain — one price a line («235», «sorry now 235+vat», «2. pump 190»), each price with its kind
 * («235 org 90 dup»), or «not available» of a named line or of everything. Such an answer takes the place of the price we asked about;
 * any other («235 copy 130», «only pump», «120 total», «pump no have, thermostat same») is left to the manager: four reviews of
 * exceptions kept finding one more, so every word is to be known, as in `termsSaid` (domain/shopTalk.ts).
 */
export function plainAnswer(text: string, titles: string[], o: { mine?: ReadonlySet<string>; brands?: string[]; car?: string } = {}): boolean {
  const names = titles.map((t) => new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1)));
  const known = new Set([...names.flatMap((n) => [...n]), ...(o.brands ?? []).flatMap((b) => b.toLowerCase().split(/[^a-z0-9]+/))]);
  // («Total» is an oil's name too: «120 total» — of what?)
  known.delete('total');
  // («+10» — how much it moved)
  if (/(?:^|\s)\+\s?\d/.test(text)) return false;
  let no = 0;
  let noAll = false;
  let rows = 0;
  let same = false;
  /** The kinds of prices on lines that name no part. */
  const loose = new Set<string>();
  for (const raw of withoutOrder(clean(text).split('\n'), o.mine)) {
    const line = raw.toLowerCase().trim();
    if (!line || isShopWord(line) || isShopHead(line) || isSignatureLine(raw) || /·\s*vin\s/.test(line) || (o.car && line.startsWith(o.car.toLowerCase()))) continue;
    const at = /^\d{1,2}\s*(?:[.):]|-)\s+(?=\S)/.exec(line);
    const body = line.slice(at?.[0].length ?? 0).replace(/['’]/g, '');
    const said: string[] = body.match(/\d[\d,]*(?:\.\d+)?|[a-z]+|[^\x00-\x7f\s]+/g) ?? [];
    const about = names.filter((n) => said.some((w) => n.has(w))).length;
    if (titles.length > 1 && about > 1) return false;
    const rest = said.filter((w) => !known.has(w));
    if (rest.some((w) => w === 'same')) same = true;
    if (!rest.length || rest.every((w) => /^(?:ok|okay|yes|same|bro|brother|boss|sir)$/.test(w))) continue;
    rows++;
    const nums = rest.filter((w) => /^\d/.test(w));
    if (!nums.length) {
      if (!at && said.some((w) => SIDE.has(w))) return false;
      // («no have copy» — the copy; «not finished» — there is)
      if (/\bnot\s+(?:finish\w*|out)\b/.test(body)) return false;
      const k = rest.findIndex((w) => !!kindOfWord(w.toUpperCase()));
      if (k >= 0 && rest.slice(0, k).some((w) => NO_WORDS.has(w) && !CALLS.has(w))) return false;
      if (!OF_NO.test(body) || !rest.every((w) => NO_WORDS.has(w) || !!kindOfWord(w.toUpperCase()))) return false;
      no++;
      if (!at && !about) noAll = true;
      continue;
    }
    const kinds = rest.map((w) => (/^\d/.test(w) ? '#' : kindOfWord(w.toUpperCase()) ? 'K' : PRICE_WORDS.has(w) ? '' : '?')).join('');
    if (kinds.includes('?') || !(nums.length === 1 ? /^K*#K*$/ : /^(?:(?:#K)+|(?:K#)+)$/).test(kinds)) return false;
    if (!at && !about) for (const w of rest) loose.add(kindOfWord(w.toUpperCase()) ?? '');
  }
  // («not available» of everything beside another answer; «one same, one not»)
  // («org 235», «copy 130» on two lines — of one part or of two?)
  loose.delete('');
  return !(no && same) && !(noAll && rows > 1) && !(titles.length > 1 && loose.size > 1);
}

/* ---------- Prices ---------- */

interface Atom {
  at: number;
  end: number;
  a: number;
  b?: number;
  vat?: 'net' | 'gross';
  /** A set's parts priced one by one, as the supplier wrote them («150+80+75+80»): `a` is their sum. */
  sum?: string;
}

const num = (s: string) => {
  // «1,250» — thousands; «12,5» — a decimal comma
  const t = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  return Number(t);
};

/** The prices of a piece of text: plain («165»), with a product («55x2», «4X20», «25*4»), with «+VAT», «+», «incl vat». */
function atoms(text: string, about: About = {}): Atom[] {
  const out: Atom[] = [];
  // v1.94 (read in the garage's chats 18/12): a phone («971 56 …», «050 …», «DRIVER NUMBER» under it, a shop's autoreply) —
  // no price on its line; «820 x 2 = 1640» — the sum of the product is not a price of its own; «1p.50», «1p25» — a piece's price
  let t = notPrices(text, about)
    .split('\n')
    .map((l) => (/\b(driver|mobile|contact|phone|my)\s*(no|number|num)\b|\b(call|whatsapp|tel)\b|📲|☎/i.test(l) || /(?:\+|\b00)?971[\s-]?\d|\b05\d[\s-]?\d{3}[\s-]?\d{4}\b/.test(l) ? blank(l) : l))
    .join('\n')
    .replace(/(\d{1,6}(?:[.,]\d{1,2})?)\s*[x*]\s*(\d{1,4})(\s*=\s*(\d{1,7}(?:[.,]\d{1,2})?))(?![\d.,])/gi, (m: string, a: string, b: string, eq: string, c: string) =>
      Math.abs(num(a) * num(b) - num(c)) < 0.01 ? m.slice(0, m.length - eq.length) + blank(eq) : m,
    )
    .replace(/\b(\d{1,2})p\.?(?=\d{2,6}\b)/gi, blank);
  // «50+50=100»: a unit's price said as many times as the parts, and their sum.
  t = t.replace(/\b(\d{1,6})(?:\s*\+\s*\1)+\s*=\s*\d{1,7}\b/g, (m, a: string) => `${a}x${m.split('=')[0].split('+').length}`);
  // v1.04: «150+80+75+80» for an engine mount set, «55+35» for two clips — the parts of one line priced one by one: the
  // line's price is their sum (until v1.04 — four options, the cheapest, 75, put as the set's cost). «a+b=c» — c. Each
  // term a price (two digits and more), not «+» for VAT. The text keeps its length: the words around keep their places.
  const sums = new Map<number, string>();
  t = t.replace(/(?<![\d.,])(\d{2,6})((?:\s*\+\s*\d{2,6})+)(\s*=\s*(\d{1,7}))?(?![\d.,])/g, (m: string, a: string, more: string, _eq: string, total: string, at: number) => {
    const terms = [a, ...more.split('+').slice(1)].map((x) => Number(x.trim()));
    const sum = total ? Number(total) : terms.reduce((x, y) => x + y, 0);
    sums.set(at, m.replace(/\s+/g, ''));
    return String(sum).padEnd(m.length, ' ');
  });
  // (v1.94: dashes after a price are a price's dashes — «185X2------145X2»; a dash and a letter or digit — a part number)
  // («20x 2pcs» — the quantity with its word)
  const re = /(\d{1,3}(?:,\d{3})+|\d{1,6}(?:[.,]\d{1,2})?)(?:\s*[x*]\s*(\d{1,4}(?:[.,]\d{1,2})?)(?:\s*(?:pcs?|nos)\b)?)?(?![\p{L}\p{N}]|-[\p{L}\p{N}]|[.,]\d)(\s*\+\s*(?:vat|tax)\b|\s*\+(?![\s\d]*\d)|\s*(?:incl\.?|including|with)\s*(?:vat|tax)\b)?/giu;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const before = t.slice(0, m.index);
    const after = t.slice(m.index + m[0].length);
    // attached to a word or a number before it: a part of a part number («K0000001»); «3:30» — a time («Dh:190» — a price)
    if (/[\p{L}\p{N}.,]$/u.test(before) || /\d:$/.test(before)) continue;
    if (/-$/.test(before)) {
      // after dashes: «---165», «DUP-295» — a price; «90919-01253», «PE01-10» — a part number. v1.94 (the garage's chats
      // 18/12: 30 prices lost so): two dashes and more after a word, or one after a word of letters — «Gear oil ----240»,
      // «SEAL-----50+TAX», «GASKET-155», «VALVE-70X12», «FILTER-80», «4LTR-105» — a price too; a maker and four digits and
      // more («SKF-6205») — its part
      const dashes = /-+$/.exec(before)![0].length;
      const word = /([\p{L}\p{N}]+)$/u.exec(before.slice(0, before.length - dashes))?.[1];
      // («DIN-80», «DOT-4» — a size; «45-------------20» — two prices)
      const sizeWord = !!word && /^(din|dot|no|model|year|size|part|pn|ref|code|number|item|vin)$/i.test(word);
      const letters = !!word && /^\p{L}{2,}$/u.test(word) && !(BRANDS.has(word.toLowerCase()) && m[1].replace(/\D/g, '').length >= 4);
      const amount = !!word && /^\d+(l|lt|ltr|litre|liter|pcs?)$/i.test(word);
      const twoPrices = !!word && /^\d{2,5}$/.test(word) && dashes >= 3;
      if (word && (sizeWord || (!kindOfWord(word) && !(dashes >= 2 && !/^\d+$/.test(word)) && !letters && !amount && !twoPrices))) continue;
    }
    // a quantity, a size, a time — not a price: «4 LITR», «1 HOUR», «DOT 3», «500ml» (attached ones never match)
    if (!m[2] && UNIT.test(after)) continue;
    // v1.04: «2 point something is percentage» (a voice message about a card machine), «10 spare parts»
    if (!m[2] && /^\s*(%|percent|per\s*cent|point|parts?\b|items?\b|spare|types?\b|kinds?\b|options?\b|brands?\b|models?\b|sizes?\b|(?:o'?\s*)?clock|am\b|pm\b|[ap]\.m\b|(?:working|business)\s+days?\b|weeks?\b|months?\b|times?\b|st\b|nd\b|rd\b|th\b|model\b|year\b)/i.test(after)) continue;
    // («DIN 100» — a battery's size)
    if (/\b(dot|no|#|qty|quantity|year|model|din)\s*$/i.test(before)) continue;
    const a = num(m[1]);
    const b = m[2] ? num(m[2]) : undefined;
    // v1.04: «std/0.50/0.25» — a bearing's sizes, not prices of half a dirham. v1.94: no part is priced under 5 dirhams
    // («U CAN TAKE 1», «1 INNER», «After. 2. Hour», «1.5 turbo»), «5.30» — a time
    if (!(a >= 1) || Math.max(a, b ?? 0) < 5) continue;
    if (!m[2] && /^\d{1,2}\.[0-5]\d$/.test(m[1]) && a <= 12 && !/\.(00|25|50|75)$/.test(m[1])) continue;
    // «× 2....265»: our quantity echoed before the price — not a price itself
    if (!m[2] && Number.isInteger(a) && a <= 12 && /\bx\s*$/i.test(before)) continue;
    const vatWord = (m[3] ?? '').toLowerCase();
    out.push({ at: m.index, end: m.index + m[0].length, a, b, vat: vatWord ? (/incl|including|with/.test(vatWord) ? 'gross' : 'net') : undefined, sum: sums.get(m.index) });
  }
  return out;
}

/** «a x b»: the unit's price and how many — whichever side is the requested quantity, or the small one, is the quantity. */
function unitOf(x: Atom, askedQty: number): { unit: number; qty?: number } {
  if (x.b === undefined) return { unit: x.a };
  const { a, b } = x;
  if (b === askedQty && a !== askedQty) return { unit: a, qty: b };
  if (a === askedQty && b !== askedQty) return { unit: b, qty: a };
  const small = (n: number) => Number.isInteger(n) && n <= 12;
  if (small(b) && !small(a)) return { unit: a, qty: b };
  if (small(a) && !small(b)) return { unit: b, qty: a };
  return { unit: a, qty: b };
}

/* ---------- A piece of text about one part ---------- */

interface WordAt {
  at: number;
  w: string;
}
function wordsAt(text: string): WordAt[] {
  const out: WordAt[] = [];
  // (no «/» inside a word: it parts the options — «org 295x1/dupl 155x1»)
  const re = /[\p{L}\d]+/gu;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push({ at: m.index, w: m[0] });
  return out;
}

export const kindOfWord = (w: string): OfferKind | undefined => (OEM.test(w) ? 'oem' : AFTER.test(w) ? 'aftermarket' : USED.test(w) || /^b\/u$/i.test(w) || /^б\/у$/i.test(w) ? 'used' : undefined);

/** Days from the words: «1 hour order», «today», «tomorrow», «2 days», «available». */
function daysOf(text: string): number | undefined {
  // (v1.110: «7 days return» is not when it comes)
  const t = text.replace(TERMS, ' ').toLowerCase();
  const d = /(\d{1,2})\s*(days?|d)\b/.exec(t);
  if (d) return Number(d[1]);
  if (/\btomorrow\b/.test(t)) return 1;
  if (/\b\d{1,2}\s*(hours?|hrs?|h)\b|\btoday\b|\bnow\b|\bin\s*stock\b|\bavailable\b|\bavl\b|\bready\b|\bhave\b/.test(t)) return 0;
  return undefined;
}

/** The offers of one part's piece of text. `wants` — the kind the line asked for (its name says «ORIGINAL»). */
function offersOf(text: string, ctx: { qty: number; wants?: OfferKind; make?: string; vatAll?: 'net' | 'gross'; name?: string[]; asked?: string; about?: About }): ReplyOffer[] {
  const t = clean(text);
  if (!t.replace(/[\s\-.:]+/g, '')) return [];
  const found = atoms(t, ctx.about);
  const ws = wordsAt(t);
  if (!found.length) {
    // v1.110: «only left» — that side is there, no price yet; the other side than the line's («only rear» to the front pads) — not
    const only = onlyThere(t);
    const own = partWordsOf(ctx.asked ?? '');
    if (only && partWordsIn(t).every((w) => own.includes(w))) {
      const mine = placesOf(ctx.asked ?? '');
      const other = [...placesOf(only)].some((p) => mine.has(OPPOSITE[p]) && !mine.has(p));
      const k = ws.map((w) => kindOfWord(w.w)).find(Boolean);
      return [{ kind: k ?? ctx.wants ?? 'aftermarket', kindSaid: !!k, vat: 'unsaid', ...(other ? { na: true } : {}), note: only }];
    }
    if (isNa(t) || /^\s*-*\s*(na|n\/a|no)\s*$/i.test(t) || (/\bsor+y+\b/i.test(t) && !NA_ELSE.test(t))) {
      // v1.94: «COPY NA», «COMPANY NOT AVAILABLE» — none of that kind
      const at = t.search(NA);
      const k = at > 0 ? wordsAt(t.slice(0, at)).map((w) => kindOfWord(w.w)).filter(Boolean).pop() : undefined;
      return [{ kind: k ?? ctx.wants ?? 'aftermarket', kindSaid: !!k, vat: 'unsaid', na: true, note: naNote(t) || undefined }];
    }
    if (PENDING.test(t)) return [{ kind: ctx.wants ?? 'aftermarket', kindSaid: false, vat: 'unsaid', pending: true }];
    return [];
  }
  // Options: split at «/», else each price with the words nearest to it (a kind word goes to the closer price).
  const offers: ReplyOffer[] = found.map((x) => {
    const u = unitOf(x, ctx.qty);
    // v1.94: a price to a line asked «USED» is a used part's, unless it says «new»
    return { kind: ctx.wants ?? 'aftermarket', kindSaid: ctx.wants === 'used' && !/\bnew\b/i.test(t), unitFils: roundFils(u.unit * 100), qty: u.qty, vat: x.vat ?? ctx.vatAll ?? 'unsaid' };
  });
  // (a tyre's «205/55/16» parts no options)
  const slashes = [...(ctx.about?.tyre ? notPrices(t, ctx.about) : t).matchAll(/\//g)].map((m) => m.index ?? 0).filter((i) => !/b$/i.test(t.slice(0, i)));
  const optionOf = (at: number, len = 0) => {
    // v1.94: a kind's word followed by dashes is the next price's («ORIGINAL 390+VAT -----KOREA----160», «AFTER MARKET--65»)
    const next = /^\s*-{2,}\s*/.exec(t.slice(at + len));
    if (next) {
      const k = found.findIndex((x) => x.at === at + len + next[0].length);
      if (k >= 0) return k;
    }
    if (slashes.length) {
      // between the slashes
      const k = slashes.filter((s) => s < at).length;
      const sameSide = found.map((x, i) => ({ i, k: slashes.filter((s) => s < x.at).length })).filter((x) => x.k === k);
      if (sameSide.length === 1) return sameSide[0].i;
    }
    let best = 0;
    let dist = Infinity;
    found.forEach((x, i) => {
      const d = at < x.at ? x.at - at : at >= x.end ? at - x.end + 0.5 : 0;
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    return best;
  };
  // v1.110: a tyre is written as «maker year country price», the next one after it — or each price first: what is said of it goes
  // to its own price, not to the nearest («… 240 linglong 2024 130»)
  const tyre = !!ctx.about?.tyre;
  const facts = tyre ? tyreFacts(t) : [];
  const isBrand = (w: string) => (BRANDS.has(w) || (tyre && TYRE_BRANDS.has(w))) && !/^\d+$/.test(w);
  const lead = tyre && (facts.some((x) => x.at < found[0].at) || ws.some((w) => w.at < found[0].at && isBrand(w.w.toLowerCase())));
  const placeOf = (at: number, len = 0) => {
    if (!tyre || found.length < 2 || slashes.length) return optionOf(at, len);
    const k = lead ? found.findIndex((x) => x.at > at) : found.filter((x) => x.at < at).length - 1;
    return k >= 0 ? k : lead ? found.length - 1 : 0;
  };
  const used = new Set<number>();
  // v1.94: as many kinds as prices, one after the other — «60 ORG -----50 GERMAN», «ORIGINAL 390 -----KOREA----160»: each
  // kind is its own price's, whichever side the supplier writes it on
  const kindWords = ws.filter((w) => kindOfWord(w.w));
  const seq = [...found.map((x) => ({ at: x.at, p: true })), ...kindWords.map((w) => ({ at: w.at, p: false }))].sort((a, b) => a.at - b.at);
  const paired = !tyre && !slashes.length && found.length >= 2 && kindWords.length === found.length && seq.every((x, i) => i === 0 || x.p !== seq[i - 1].p);
  ws.forEach((w, wi) => {
    const kind = kindOfWord(w.w);
    const lower = w.w.toLowerCase();
    if (kind) {
      const o = offers[paired ? kindWords.indexOf(w) : placeOf(w.at, w.w.length)];
      // v1.94: «700 used original» — a used part (of the car's maker)
      if (!(o.kindSaid && o.kind === 'used' && kind !== 'used')) o.kind = kind;
      o.kindSaid = true;
      used.add(wi);
    } else if (isBrand(lower)) {
      const o = offers[placeOf(w.at)];
      o.brand = w.w.toUpperCase();
      // the car's own make: its original; any other maker: aftermarket
      if (!o.kindSaid) {
        o.kind = ctx.make && lower === ctx.make.toLowerCase() ? 'oem' : 'aftermarket';
        o.kindSaid = true;
      }
      used.add(wi);
    } else if (facts.some((x) => w.at >= x.at && w.at < x.end)) used.add(wi);
    else if (/^(vat|tax|aed|dhs|dh|dirham|dirhams|each|per|pc|pcs|price|rate)$/i.test(w.w)) used.add(wi);
  });
  // v1.94: «ONE OTHER BRAND 295» — another maker's part
  const otherBrand = /\bother\s+brands?\b/i.exec(t);
  if (otherBrand) {
    const o = offers[optionOf(otherBrand.index)];
    if (!o.kindSaid) Object.assign(o, { kind: 'aftermarket', kindSaid: true });
  }
  // A brand name «555» is a number too: not a price when a kind's words are around it only.
  const d = daysOf(tyre ? blankSizes(t) : t);
  // (a tyre's size leaves its letters — «R», «V», «XL» — out of the note)
  const n = note(t, tyre ? wordsAt(blankSizes(t)).filter((w) => ws.some((x, i) => x.at === w.at && x.w === w.w && !used.has(i))) : ws, tyre ? [] : [...used], found, ctx.name);
  const factsOf = (k: number) => [...new Set(facts.filter((x) => placeOf(x.at, x.end - x.at) === k).sort((a, b) => Number(a.land) - Number(b.land)).map((x) => x.say))].join(' · ');
  offers.forEach((o, k) => {
    if (d !== undefined) o.days = d;
    // a set priced part by part: the parts' prices kept with the sum
    const said = [factsOf(k), [found[k].sum, n].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
    if (said) o.note = cutWords(said, 160);
  });
  return offers;
}

/** What is left of the words once prices, kinds, brands and our own words are taken: the supplier's note. */
const TIME_WORDS = /^(today|tomorrow|now|available|avl|avail|ready|stock|in|have|day|days|hour|hours|hr|hrs|order|ordr|l|lt|ltr|ltrs|liter|litre|liters|litres|litr|ml|pcs|pc)$/i;
function note(t: string, ws: WordAt[], used: number[], found: Atom[] = [], name: string[] = []): string {
  const inPrice = (at: number) => found.some((x) => at >= x.at && at < x.end);
  const own = new Set(name);
  // v1.110: said whole, in its own words — «7 days return», «only 6 left», «only left» (the line's own name may have the side in it)
  const only = onlyThere(t) ? ONLY_THERE.exec(t) : null;
  const whole = [...t.matchAll(TERMS), ...(only ? [only] : [])].map((m) => ({ at: m.index, end: m.index + m[0].length, say: m[0].replace(/\s+/g, ' ') }));
  const inWhole = (at: number) => whole.some((x) => at >= x.at && at < x.end);
  const left = ws.filter((w, i) => !used.includes(i) && !inPrice(w.at) && !inWhole(w.at) && !/\d/.test(w.w) && !own.has(w.w.toUpperCase()) && !TIME_WORDS.test(w.w)).map((w) => w.w);
  // how soon, as the supplier said it: «1 HOUR ORDER»
  const hour = /\b(\d{1,2})\s*(hours?|hrs?)\b(\s*order)?/i.exec(t);
  const s = [hour ? hour[0].toUpperCase().replace(/\s+/g, ' ') : '', ...left, ...whole.map((x) => x.say)].filter(Boolean).join(' ').trim();
  return s.length > 1 ? cutWords(s, 80) : '';
}

/** «Not available» with something more said («for this car», «only Honda»): that, without the «sorry». */
function naNote(t: string): string {
  const s = t
    .replace(/\b(n\/?a|not\s*(?:available|availabl|avl|avail|in\s*stock)|no\s*(?:have|stock|stok|available)|out\s*of\s*stock|nil|finished)\b/gi, ' ')
    .replace(/\bsor+y+\b/gi, ' ')
    // a part number said with it is not a word of the note
    .split(/[\s\-]+/)
    .filter((w) => w && !/\d/.test(w))
    .map((w) => w.replace(/[^\p{L}]/gu, ''))
    .filter((w) => w && !/^(na|no|not|n)$/i.test(w))
    .join(' ')
    .trim();
  return s.length >= 3 ? cutWords(s, 80) : '';
}

/* ---------- Which part a line is about ---------- */

const SKIP = new Set(['LEFT', 'RIGHT', 'AND', 'FRONT', 'REAR', 'SIDE', 'THE', 'FOR', 'WITH', 'SET', 'FULL', 'ORIGINAL', 'GENUINE', 'PCS', 'LTR', 'X']);

const PLACE_SHORT: Record<string, string> = { FR: 'FRONT', FRT: 'FRONT', RR: 'REAR', LH: 'LEFT', RH: 'RIGHT' };
const OPPOSITE: Record<string, string> = { FRONT: 'REAR', REAR: 'FRONT', LEFT: 'RIGHT', RIGHT: 'LEFT' };
const placesOf = (s: string) => new Set(tokens(s).map((w) => PLACE_SHORT[w] ?? w).filter((w) => w in OPPOSITE));

/**
 * The parts a free line names by words of their own («gasket 85» → VALVE COVER GASKET): the most words named; v1.94 (read
 * in the garage's chats 18/12) — as many, the part more of whose words are named («Gear oil. 60 x 8» — GEAR OIL, not OIL
 * PAN GEAR GASKET), and then its place («Fr shock», «Rr shock» — the front and the rear shock absorbers).
 */
function nameCandidates(line: string, ask: AskLine[]): number[] {
  // v1.110: two tyres asked — told apart by their size, however it is written
  const size = sizeOf(line);
  const sized = size ? ask.map((a, i) => ({ i, s: sizeOf(a.name) })).filter((x) => x.s === size) : [];
  if (sized.length) return sized.map((x) => x.i);
  const lt = new Set(tokens(line).filter((w) => w.length >= 3 && !/^\d+$/.test(w)));
  const scored = ask
    .map((a, i) => {
      const nt = nameTokens(a.name).filter((w) => w.length >= 3 && !SKIP.has(w));
      const hits = nt.filter((w) => [...lt].some((x) => x === w || (x.length >= 4 && (w.startsWith(x) || x.startsWith(w))))).length;
      return { i, hits, cov: hits / Math.max(1, nt.length), places: placesOf(a.name) };
    })
    .filter((x) => x.hits > 0);
  if (!scored.length) {
    // v1.94: litres with no name («5L  140», «4l aisin cvt----135») — the one oil or fluid line
    if (!/\b\d+(\.\d)?\s*(l|lt|ltr|ltrs|liter|litre|liters|litres)\b|\b(atf|cvt)\b/i.test(line)) return [];
    const fluid = ask.map((a, i) => ({ a, i })).filter((x) => /\b(OIL|FLUID|COOLANT|ATF|LTR|LITRE|LITER)\b|\d\s*LTR?\b/i.test(x.a.name));
    return fluid.length === 1 ? [fluid[0].i] : [];
  }
  const most = Math.max(...scored.map((x) => x.hits));
  let top = scored.filter((x) => x.hits === most);
  // (only a part all of whose words are named: «gear oil» names no GEAR FILTER more than a TRANSMISSION OIL COOLER)
  const whole = top.filter((x) => x.cov === 1);
  if (top.length > 1 && whole.length === 1) top = whole;
  if (top.length > 1) {
    const said = [...placesOf(line)];
    const fit = top.filter((x) => said.length && said.every((p) => !x.places.has(OPPOSITE[p])) && said.some((p) => x.places.has(p)));
    if (fit.length) top = fit;
  }
  return top.map((x) => x.i);
}

/** The part a free line names by a word of its own; none — or two — say nothing (`any`: does it name any of them). */
function byName(line: string, ask: AskLine[], any = false): number | undefined {
  const c = nameCandidates(line, ask);
  if (any) return c[0];
  return c.length === 1 ? c[0] : undefined;
}

/**
 * v1.94: a numbered line about another part than the request's line of its number: another of ours it names (its index),
 * or a part we did not ask (-1); `undefined` — it is the line of its number (or it says no part at all).
 */
function nameOther(line: string, index: number, ask: AskLine[]): number | undefined {
  const words = partWordsIn(line);
  const own = partWordsIn(ask[index].name);
  if (!words.length || !own.length || words.some((w) => own.includes(w))) return undefined;
  const j = byName(line, ask);
  return j !== undefined && j !== index ? j : -1;
}

/** A numbered line: its place and what follows our echoed name («1. SPARK PLUG ORIGINAL × 4  25x4 org» → «25x4 org»). */
function numbered(line: string, ask: AskLine[]): { index: number; rest: string } | undefined {
  const m = /^\s*(\d{1,2})\s*[.)\-:]\s*(.*)$/.exec(line);
  if (!m) return undefined;
  const index = Number(m[1]) - 1;
  if (index < 0 || index >= ask.length) return undefined;
  let rest = isTyre(ask[index].name) ? blankSizes(m[2]).trimStart() : m[2];
  const want = nameTokens(ask[index].name);
  // Our name, echoed: its words taken off the front as far as they go (the supplier may cut it short).
  const re = /[\p{L}\p{N}]+/gu;
  let k = 0;
  let cut = 0;
  for (let w = re.exec(rest); w && k < want.length; w = re.exec(rest)) {
    if (w[0].toUpperCase() !== want[k]) break;
    k++;
    cut = w.index + w[0].length;
  }
  if (k >= Math.min(2, want.length)) rest = rest.slice(cut);
  // …and our quantity and number after it: «× 4», «x 4pcs», «(90919-01253)»
  rest = rest.replace(/^\s*[x×]\s*\d+\s*(pcs?)?\b/i, '').replace(/^\s*\([^)]*\)/, '');
  if (ask[index].number) rest = rest.split(ask[index].number).join(' ');
  return { index, rest };
}

const wantsOf = (a: AskLine): OfferKind | undefined => (/\b(ORIGINAL|GENUINE|OEM)\b/i.test(a.name) ? 'oem' : /\bUSED\b/i.test(a.name) ? 'used' : undefined);

/** A message that only says the kind («original», «Original better»): its kind. */
export function kindOnly(text: string): OfferKind | undefined {
  // v1.94: «COPY NA» — no copy, not the kind of all; «6. all Germany» — the list's number is not a price
  const t = clean(text).replace(/^\s*\d{1,2}\s*[.)]\s*/, '');
  if (isNa(t) || PENDING.test(t)) return undefined;
  const ws = tokens(t);
  if (!ws.length || ws.length > 3) return undefined;
  const kinds = ws.map((w) => kindOfWord(w)).filter(Boolean) as OfferKind[];
  return kinds.length === 1 && !atoms(t).length ? kinds[0] : undefined;
}

/** v1.94: does a message say a price at all (not a time, a phone, a quantity, a bill): only then is the AI asked about it. */
export function saysPrice(text: string, lines: AskLine[] = [], opts: { make?: string; car?: string; sent?: string } = {}): boolean {
  // (v1.110: nor our own order and signature sent back, the car's year, a tyre's size)
  const t = withoutOrder(clean(text).split('\n')).filter((l) => !isSignatureLine(l) && !/·\s*VIN\s|^\s*we will collect\b/i.test(l)).join('\n');
  if (BILL_TALK.test(t)) return false;
  if (atoms(t, { ...aboutCar(opts), tyre: lines.length > 0 && lines.every((l) => isTyre(l.name)) }).length > 0) return true;
  // Nothing but a number our rules took for a year or an hour, beside words of a price: not sure — the AI looks.
  return /\b(org|orig\w*|genuine|agency|dup\w*|copy|used|each|price)\b/i.test(t) && /(?<!\d)\d{3,6}(?!\d)/.test(t);
}

/**
 * v1.04: «CAN YOU SEND ME RECIPE FOR 358 PLZ», bank details — the money of a bill, not a part's price («TRANSFER CASE OIL»
 * is a part).
 */
const BILL_TALK = /\b(receipts?|recipe|reciept|invoices?|bills?|payments?|iban|bank|balance|paid|account\s*(?:no|number|details))\b|\btransfer(?:red)?\s+(?:the|money|amount|it|from|to)\b/i;
export const billTalk = (text: string): boolean => BILL_TALK.test(clean(text));

/**
 * A supplier's message read against the request it answers: for each part — its offers (price, kind, VAT, when, a
 * note) or «not available». `make` — the car's make (its own brand is the original).
 */
export function parseReply(
  text: string,
  ask: AskLine[],
  opts: {
    make?: string;
    /** v1.110: the job's car («Toyota Camry»): a year beside its words is the car's, not a price. */
    car?: string;
    focus?: number[];
    /** v1.94: their answer right after our request (domain/supplierThread.ts): a bare «no» is «not available». */
    direct?: boolean;
    /** v1.94: the kind our last words asked about («Aftermarket», «Original available right ?»): a price without its own. */
    kind?: OfferKind;
    /**
     * v1.94: our request's own words: a number in our line, sent back with it, is ours, not a price («3. Gear Oil 6 ltr» —
     * «3. Gear Oil 6»; «1. ENGINE BELT 1432»).
     */
    sent?: string;
    /** v1.113: the part lines of our own orders and price questions in this chat (`ownLines`). */
    mine?: ReadonlySet<string>;
  } = {},
): ParsedReply {
  const out: ParsedReply = { lines: [], unmatched: [] };
  if (!ask.length) return out;
  const all = clean(text);
  // v1.94: «YES» to our «Original?» — the kind asked is the kind of what he said before it (services/waAsk.ts: his offers
  // without a kind of their own)
  if (opts.kind && /^(yes+|yeah|yup|yes\s+(?:bro|brother|boss|sir|habibi)|correct|right|sure|haa?n?)[\s.!]*$/i.test(all.trim())) return { ...out, ack: true, kindAll: opts.kind };
  if (ACK.test(all.trim())) return { ...out, ack: true };
  if (BILL_TALK.test(all)) return { ...out, unmatched: [all.trim()] };
  const raw = withoutOrder(all.split('\n'), opts.mine).map((l) => l.trim());
  const car = aboutCar(opts);
  /** v1.110: a line's numbers read before its part is known: as a tyre's only when nothing else was asked. */
  const about: About = { ...car, tyre: ask.every((a) => isTyre(a.name)) };
  // What holds for the whole message: «+TAX» or «ORIGINAL» on a line of its own.
  let lines: string[] = [];
  const oneKind = (l: string) => {
    const ks = new Set(tokens(l).map((w) => kindOfWord(w)).filter((k): k is OfferKind => !!k));
    return ks.size === 1 ? [...ks][0] : undefined;
  };
  for (const l of raw) {
    // v1.94 (read in the garage's chats 18/12): our request's last line sent back cut to one kind («…please: original»,
    // «…please: aftermarket?») — the kind of the prices in it
    const tail = /^price and availability\b[^:]*:(.*)$/i.exec(l);
    if (tail) {
      const k = oneKind(tail[1]);
      if (k) out.kindAll = k;
      continue;
    }
    if (ours(l)) continue;
    if (/^\+?\s*(vat|tax)\s*$/i.test(l) || /^\+\s*(vat|tax)\b/i.test(l)) {
      out.vatAll = 'net';
      // v1.94: «+TAX DUPLICATE 1 HOUR ORDER» — the kind said with it is the kind of all
      const k = oneKind(l);
      if (k) out.kindAll = k;
      continue;
    }
    if (/^(incl\.?|including|with)\s*(vat|tax)\s*$/i.test(l)) {
      out.vatAll = 'gross';
      continue;
    }
    const k = kindOnly(l);
    if (k) {
      out.kindAll = k;
      continue;
    }
    lines.push(l);
  }
  // A list numbered past the request's own parts answers another request — v1.94: unless its numbers name our parts (a
  // part added at its end, «3. COOLANT TANK CAP»): that one is left as words.
  const past = lines.filter((l) => Number(/^\s*(\d{1,2})\s*[.)]\s+\p{L}/u.exec(l)?.[1] ?? 0) > ask.length);
  if (past.length) {
    const echo = lines.some((l) => {
      const n = numbered(l, ask);
      return !!n && nameOther(l, n.index, ask) === undefined && partWordsIn(l).length > 0;
    });
    if (!echo) return { ...out, other: true, unmatched: lines };
    out.unmatched.push(...past);
    lines = lines.filter((l) => !past.includes(l));
  }
  const byIndex = new Map<number, ReplyOffer[]>();
  const add = (index: number, offers: ReplyOffer[]) => {
    if (!offers.length) return;
    byIndex.set(index, [...(byIndex.get(index) ?? []), ...offers]);
  };
  const ctx = (i: number) => ({ qty: ask[i].qty || 1, wants: wantsOf(ask[i]), make: opts.make, vatAll: out.vatAll, name: nameTokens(ask[i].name), asked: ask[i].name, about: { ...car, tyre: isTyre(ask[i].name), size: sizeOf(ask[i].name) } });
  // v1.94: «no» alone, right after our request — none of it (read in the garage's chats: the most common «not available»)
  if (opts.direct && lines.length === 1 && /^(no+|nope|no\s+(?:bro|brother|boss|sorry|habibi|dear|sir)|sorry\s*,?\s*no)[\s.!]*$/i.test(lines[0])) {
    ask.forEach((_, i) => add(i, offersOf('na', ctx(i))));
    out.naAll = true;
    lines = [];
  }
  // our request's numbered lines: the numbers in each (no «× 2» — the quantity is read as such)
  const sentLines = new Map<number, string[]>();
  for (const s of clean(opts.sent ?? '').split('\n')) {
    const m = /^\s*(\d{1,2})\s*[.)]\s+(.*)$/.exec(s);
    if (!m) continue;
    const nums = (m[2].replace(/\s[x×]\s*\d+\s*(pcs?)?\b/gi, ' ').match(/(?<![\p{L}\d.,])\d{1,6}(?![\d.,])/gu) ?? []).filter((x) => Number(x) > 0);
    if (nums.length) sentLines.set(Number(m[1]), nums);
  }
  const free: string[] = [];
  // v1.110: «5:30» alone to a list of five parts — the hour, not the fifth one's price («1:130 ⏎ 2:45» — a list; «2:45 org» — a price)
  const hour = (l: string) => /^\d{1,2}:[0-5]\d(?!\d)/.test(l) && !oneKind(l) && !/vat|tax|aed|dh|\+|x\s*\d/i.test(l) && (/^\d{1,2}:\d\d\s*(?:am|pm|a\.m|p\.m)\b/i.test(l) || WHEN_TALK.test(l) || (lines.length === 1 && /^\d{1,2}:(?:00|15|30|45)\s*$/.test(l)) || Number(/^\d+/.exec(l)![0]) > ask.length) && lines.filter((x) => /^\d{1,2}\s*[.):-]/.test(x)).length === 1;
  for (const l of lines) {
    const n = hour(l) ? undefined : numbered(l, ask);
    if (n) {
      // v1.94: a numbered line naming another of our parts goes on that one (the supplier numbered his own way); one
      // naming a part we did not ask about («2. Tyre bolts and nuts ---20» — our list by hand had it, the job has not) —
      // on none
      const other = nameOther(l, n.index, ask);
      if (other === -1) {
        out.unmatched.push(l);
        continue;
      }
      const index = other ?? n.index;
      let rest = other === undefined ? n.rest : l.replace(/^\s*\d{1,2}\s*[.)\-:]\s*/, '');
      const mine = sentLines.get(index + 1);
      if (mine) for (const x of mine) rest = rest.replace(new RegExp(`(^|[^\\d.,])${x}(?![\\d.,])`), '$1 ');
      const offers = offersOf(rest, ctx(index));
      if (offers.length) add(index, offers);
      else if (n.rest.replace(/[\s\-.:]+/g, '')) out.unmatched.push(l);
    } else free.push(l);
  }
  // Lines without numbers: one part asked — all of them are its; else by a word of the part's name; else, as many
  // priced lines as parts, in their order.
  const sizes = ask.map((a) => sizeOf(a.name));
  const says = (l: string) => atoms(l, sizes.includes(sizeOf(l) ?? '') ? { ...about, tyre: true } : about).length > 0;
  const priced = free.filter((l) => says(l) || isNa(l) || PENDING.test(l) || !!onlyThere(l));
  // v1.110: tyres are listed under their size («205/55R16 ⏎ roadx china 2026 @230 ⏎ dunlop japan 2026 @360»): the lines under a size
  // asked are its line's; under a size not asked — another tyre's (only when the message has a size of ours)
  let head: string | undefined;
  const taken = new Set<number>();
  const under = free.map((l) => {
    const own = sizeOf(l);
    if (own) head = says(l) ? undefined : own;
    return own ?? head;
  });
  if (under.some((x) => x && sizes.includes(x))) {
    free.forEach((l, k) => {
      const at = under[k] ? sizes.indexOf(under[k]) : -1;
      if (!under[k] || !priced.includes(l) || (at >= 0 && sizes.lastIndexOf(under[k]) !== at)) return;
      // (a line naming another of our parts is that one's, wherever it stands)
      if (!sizeOf(l) && nameCandidates(l, ask).some((i) => i !== at)) return;
      priced.splice(priced.indexOf(l), 1);
      taken.add(k);
      if (at >= 0) add(at, offersOf(l, ctx(at)));
      else out.unmatched.push(l);
    });
  }
  if (ask.length === 1) {
    // v1.94: a line naming another part than ours («TAPPET COVER SENSOR SEAL ----- 40» under the bearing's price) is not
    // ours, when another line names ours
    const own = partWordsIn(ask[0].name);
    const elsewhere = (l: string) => {
      const w = partWordsIn(l);
      return own.length > 0 && w.length > 0 && !w.some((x) => own.includes(x));
    };
    const naming = priced.some((l) => partWordsIn(l).some((x) => own.includes(x)));
    for (const l of priced) {
      if (naming && elsewhere(l)) out.unmatched.push(l);
      else add(0, offersOf(l, ctx(0)));
    }
    for (const [k, l] of free.entries()) if (!priced.includes(l) && l && !taken.has(k)) out.unmatched.push(l);
  } else {
    const left: string[] = [];
    const alike: { l: string; c: number[] }[] = [];
    for (const l of priced) {
      const c = nameCandidates(l, ask);
      if (c.length === 1) add(c[0], offersOf(l, ctx(c[0])));
      else if (c.length > 1) alike.push({ l, c });
      else left.push(l);
    }
    // v1.94: a line naming two of the parts alike — the one no other line named («Front shock - 820 x 2» beside «Shock
    // mount - 240 x 2»)
    for (const x of alike) {
      const open = x.c.filter((i) => !byIndex.has(i));
      if (open.length === 1) add(open[0], offersOf(x.l, ctx(open[0])));
      else left.push(x.l);
    }
    const allNa = left.length && left.every((l) => !says(l) && (isNa(l) || /\bsor+y\b/i.test(l)));
    // v1.04: what the talk before it was about (our «Here cap coming», «Brother check radiator bottle» — services/waAsk.ts
    // from domain/supplierThread.ts): a bare price or «na» is about those lines, not the whole request.
    // Only a line that names no part goes there («GEAR OIL 240» after «Here cap coming» is not the cap's).
    const focus = opts.focus?.filter((i) => i >= 0 && i < ask.length);
    const bare = left.every((l) => byName(l, ask, true) === undefined);
    if (left.length && !byIndex.size && focus?.length && bare && (left.length === focus.length || (allNa && left.length === 1))) {
      if (left.length === focus.length) left.forEach((l, k) => add(focus[k], offersOf(l, ctx(focus[k]))));
      else focus.forEach((i) => add(i, offersOf(left[0], ctx(i))));
    } else if (left.length && !byIndex.size && allNa && left.length === 1) {
      // «NOT AVAILABLE» to the whole request
      ask.forEach((_, i) => add(i, offersOf(left[0], ctx(i))));
      out.naAll = true;
    } else if (left.length && left.length === ask.length && !byIndex.size) {
      left.forEach((l, i) => add(i, offersOf(l, ctx(i))));
    } else out.unmatched.push(...left);
    for (const [k, l] of free.entries()) if (!priced.includes(l) && l && !ACK.test(l) && !taken.has(k)) out.unmatched.push(l);
  }
  // The kind said for the whole message: on the offers that did not say theirs. v1.94: then the kind our question asked
  // («Aftermarket» → «375»; «CAN YOU CHECK USED» → «200 new» is not used)
  const asked = opts.kind === 'used' && /\bnew\b/i.test(all) ? undefined : opts.kind;
  for (const [index, offers] of [...byIndex.entries()].sort((a, b) => a[0] - b[0])) {
    if (out.kindAll) for (const o of offers) if (!o.kindSaid && !o.na) Object.assign(o, { kind: out.kindAll, kindSaid: true });
    if (asked) for (const o of offers) if (!o.kindSaid) Object.assign(o, { kind: asked, kindSaid: true });
    if (out.vatAll) for (const o of offers) if (o.vat === 'unsaid' && !o.na) o.vat = out.vatAll;
    out.lines.push({ index, offers });
  }
  return out;
}

/** A unit's price without VAT, fils, as the line's cost is kept: a price «with VAT» has it taken out (5 % — `vatBp`). */
export function netUnit(o: Pick<ReplyOffer, 'unitFils' | 'vat'>, assume: 'net' | 'gross', vatBp: number): number | undefined {
  if (o.unitFils === undefined) return undefined;
  const gross = o.vat === 'gross' || (o.vat === 'unsaid' && assume === 'gross');
  return gross ? roundFils((o.unitFils * 10000) / (10000 + vatBp)) : o.unitFils;
}

/* ---------- Which request an answer is to ---------- */
// v1.04: read from the chat as a conversation — domain/supplierThread.ts (until v1.04 `askFor`: the quote, the VIN, else
// the last request sent; the main supplier gets most requests, and that put most answers on the wrong jobs).
