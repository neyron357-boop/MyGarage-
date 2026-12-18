import { roundFils } from './money';
import { partWordsIn } from './partWords';
import { isSignatureLine } from './signature';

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
const NA = /\b(n\/?a|not\s*(?:available|availabl|avl|avail|in\s*stock|have|found|c[ou]+ming|deal(?:ing)?)|do\s*n[o']?t\s*(?:have|deal)|dont\s*(?:have|deal)|no\s*(?:have|stock|stok|available|deal(?:ing)?)|out\s*of\s*stock|nil|finished|only\s+(?!tomorrow|today|now|tonight|morning|evening|after|original|orginal|org|genuine|dup|dupl|duplicate|copy|used|one|1|this|dis|these|that|those|it|same|sample|photo|pic)\w+\s*$)\b/i;
/** v1.94: «NOW NO HAVE DELIVERY MEN» — no one to bring it, not no part. */
const NA_ELSE = /\b(deliver\w*|driver|men|payment|card|cash|location|address|machine)\b/i;
const isNa = (t: string) => (NA.test(t) && !NA_ELSE.test(t)) || AR_NA.test(t);
const AR_NA = /(ما\s*في|مافي|لا\s*يوجد|غير\s*متو?فر|ما\s*عند(?:نا|ي)|خلص)/;
const PENDING = /\b(checking|will\s+check|let\s+me\s+check|check(?:ing)?\s+and\s+(?:tell|update))\b/i;
const ACK = /^(ok(?:ay)?|okk?|sent|yes|yeah|sure|done|noted|thanks?|thank\s+you|👍|✅)[.!\s]*$/i;
const UNIT = /^\s*(l|lt|ltr|ltrs|liter|litre|liters|litres|litr|ml|gal|gals|gallons?|galon|galoon|pcs?|pieces?|psc|nos|hours?|hrs?|days?|mins?|minutes?|minuts?|kg|g|mm|cm|inch|v|w|amp|ah|k)\b/i;

const clean = (s: string) =>
  s
    .replace(/\r/g, '')
    .replace(/[‒-―−]/g, '-')
    .replace(/×/g, 'x')
    // v1.04 (read in the garage's chats): «140X× 2» — the sign typed twice; «× 2....265» — dots part the price as dashes do;
    // «295+TAX AFTER MARKET» — one word
    .replace(/(\d)\s*x\s*x\s*(?=\d)/gi, '$1x')
    .replace(/\bafter\s*-?\s*market\b/gi, 'aftermarket')
    .replace(/\.{2,}/g, ' --- ')
    // v1.94: «PLUS TAX»; WhatsApp's bold only around words — «395*2 / 75*2» is two products, not a bold «2 / 75»
    .replace(/\bplus\s*(vat|tax)\b/gi, '+$1')
    .replace(/(?<![\p{L}\p{N}])[*_~]{1,2}(?=\S)([^\n*_~]+?)(?<=\S)[*_~]{1,2}(?![\p{L}\p{N}])/gu, '$1');

const tokens = (s: string) =>
  s
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/** A name as the request listed it, without its quantity and number: «SPARK PLUG ORIGINAL × 4 (90919-01253)» → its words. */
function nameTokens(name: string) {
  return tokens(name.replace(/\(.*?\)/g, ' ').replace(/\s[x×]\s*\d+\s*(pcs?)?\b/gi, ' '));
}

/** The request's own lines in an answer (the car, the VIN, our last line): not the supplier's words. */
function ours(line: string): boolean {
  const l = line.trim();
  if (!l) return true;
  if (/^(vin\b|made in\b|price and availability|diagrams in the photos|photos of the car|used parts|part no\b|part:)/i.test(l)) return true;
  if (/^[A-HJ-NPR-Z0-9]{17}$/i.test(l)) return true;
  // v1.19: our signature under the request, pasted back with it
  if (isSignatureLine(l)) return true;
  // our car line, as we write it: «Toyota Camry 2019» (a model's year, no price words)
  // (v1.94: and its engine — «Toyota HiLux 2019 2.4L 2GD»: until v1.94 its year was read as a price)
  if (/^\*?[A-Za-z][\w -]{1,40}\s(19|20)\d{2}(\s+\d(\.\d)?\s*L)?(\s+(?=[\w-]*[A-Za-z])[\w-]{2,14})?\*?$/i.test(l) && !/\b(org|dup|vat|tax|aed)\b/i.test(l)) return true;
  return false;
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
function atoms(text: string): Atom[] {
  const out: Atom[] = [];
  const blank = (m: string) => ' '.repeat(m.length);
  // v1.94 (read in the garage's chats 18/12): a phone («971 56 …», «050 …», «DRIVER NUMBER» under it, a shop's autoreply) —
  // no price on its line; «820 x 2 = 1640» — the sum of the product is not a price of its own; «1p.50», «1p25» — a piece's price
  let t = text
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
    if (!m[2] && /^\s*(%|percent|per\s*cent|point|parts?\b|items?\b|spare|types?\b|kinds?\b|options?\b|brands?\b|models?\b|sizes?\b|(?:o'?\s*)?clock|am\b|pm\b|times?\b|st\b|nd\b|rd\b|th\b|model\b|year\b)/i.test(after)) continue;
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
  const t = text.toLowerCase();
  const d = /(\d{1,2})\s*(days?|d)\b/.exec(t);
  if (d) return Number(d[1]);
  if (/\btomorrow\b/.test(t)) return 1;
  if (/\b\d{1,2}\s*(hours?|hrs?|h)\b|\btoday\b|\bnow\b|\bin\s*stock\b|\bavailable\b|\bavl\b|\bready\b|\bhave\b/.test(t)) return 0;
  return undefined;
}

/** The offers of one part's piece of text. `wants` — the kind the line asked for (its name says «ORIGINAL»). */
function offersOf(text: string, ctx: { qty: number; wants?: OfferKind; make?: string; vatAll?: 'net' | 'gross'; name?: string[] }): ReplyOffer[] {
  const t = clean(text);
  if (!t.replace(/[\s\-.:]+/g, '')) return [];
  const found = atoms(t);
  const ws = wordsAt(t);
  if (!found.length) {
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
  const slashes = [...t.matchAll(/\//g)].map((m) => m.index ?? 0).filter((i) => !/b$/i.test(t.slice(0, i)));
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
  const used = new Set<number>();
  // v1.94: as many kinds as prices, one after the other — «60 ORG -----50 GERMAN», «ORIGINAL 390 -----KOREA----160»: each
  // kind is its own price's, whichever side the supplier writes it on
  const kindWords = ws.filter((w) => kindOfWord(w.w));
  const seq = [...found.map((x) => ({ at: x.at, p: true })), ...kindWords.map((w) => ({ at: w.at, p: false }))].sort((a, b) => a.at - b.at);
  const paired = !slashes.length && found.length >= 2 && kindWords.length === found.length && seq.every((x, i) => i === 0 || x.p !== seq[i - 1].p);
  ws.forEach((w, wi) => {
    const kind = kindOfWord(w.w);
    const lower = w.w.toLowerCase();
    if (kind) {
      const o = offers[paired ? kindWords.indexOf(w) : optionOf(w.at, w.w.length)];
      // v1.94: «700 used original» — a used part (of the car's maker)
      if (!(o.kindSaid && o.kind === 'used' && kind !== 'used')) o.kind = kind;
      o.kindSaid = true;
      used.add(wi);
    } else if (BRANDS.has(lower) && !/^\d+$/.test(lower)) {
      const o = offers[optionOf(w.at)];
      o.brand = w.w.toUpperCase();
      // the car's own make: its original; any other maker: aftermarket
      if (!o.kindSaid) {
        o.kind = ctx.make && lower === ctx.make.toLowerCase() ? 'oem' : 'aftermarket';
        o.kindSaid = true;
      }
      used.add(wi);
    } else if (/^(vat|tax|aed|dhs|dh|dirham|dirhams|each|per|pc|pcs|price|rate)$/i.test(w.w)) used.add(wi);
  });
  // v1.94: «ONE OTHER BRAND 295» — another maker's part
  const otherBrand = /\bother\s+brands?\b/i.exec(t);
  if (otherBrand) {
    const o = offers[optionOf(otherBrand.index)];
    if (!o.kindSaid) Object.assign(o, { kind: 'aftermarket', kindSaid: true });
  }
  // A brand name «555» is a number too: not a price when a kind's words are around it only.
  const d = daysOf(t);
  const n = note(t, ws, [...used], found, ctx.name);
  offers.forEach((o, k) => {
    if (d !== undefined) o.days = d;
    // a set priced part by part: the parts' prices kept with the sum
    const said = [found[k].sum, n].filter(Boolean).join(' ');
    if (said) o.note = said.slice(0, 80);
  });
  return offers;
}

/** What is left of the words once prices, kinds, brands and our own words are taken: the supplier's note. */
const TIME_WORDS = /^(today|tomorrow|now|available|avl|avail|ready|stock|in|have|day|days|hour|hours|hr|hrs|order|ordr|l|lt|ltr|ltrs|liter|litre|liters|litres|litr|ml|pcs|pc)$/i;
function note(t: string, ws: WordAt[], used: number[], found: Atom[] = [], name: string[] = []): string {
  const inPrice = (at: number) => found.some((x) => at >= x.at && at < x.end);
  const own = new Set(name);
  const left = ws.filter((w, i) => !used.includes(i) && !inPrice(w.at) && !/\d/.test(w.w) && !own.has(w.w.toUpperCase()) && !TIME_WORDS.test(w.w)).map((w) => w.w);
  // how soon, as the supplier said it: «1 HOUR ORDER»
  const hour = /\b(\d{1,2})\s*(hours?|hrs?)\b(\s*order)?/i.exec(t);
  const s = [hour ? hour[0].toUpperCase().replace(/\s+/g, ' ') : '', ...left].join(' ').trim();
  return s.length > 1 ? s.slice(0, 80) : '';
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
  return s.length >= 3 ? s.slice(0, 80) : '';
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
  let rest = m[2];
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
export function saysPrice(text: string): boolean {
  const t = clean(text);
  return !BILL_TALK.test(t) && atoms(t).length > 0;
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
  const raw = all.split('\n').map((l) => l.trim());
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
  const ctx = (i: number) => ({ qty: ask[i].qty || 1, wants: wantsOf(ask[i]), make: opts.make, vatAll: out.vatAll, name: nameTokens(ask[i].name) });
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
  for (const l of lines) {
    const n = numbered(l, ask);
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
  const priced = free.filter((l) => atoms(l).length || isNa(l) || PENDING.test(l));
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
    for (const l of free) if (!priced.includes(l) && l) out.unmatched.push(l);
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
    const allNa = left.length && left.every((l) => !atoms(l).length && (isNa(l) || /\bsor+y\b/i.test(l)));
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
    for (const l of free) if (!priced.includes(l) && l && !ACK.test(l)) out.unmatched.push(l);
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
