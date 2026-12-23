/*
 * A customer's answer to the quote, read without the AI (audit 27/11: the quote ends «Reply “YES” to approve, or tell us
 * which items you do not want» — and the manager read every answer and tapped «Согласен» himself). Only what the words
 * say for sure becomes a proposal; the manager's one tap decides (nothing is agreed by itself):
 *  - «yes / ok / go ahead / تمام / ماشي / haan / да / делайте» — all the lines;
 *  - «no / not now / لا / нет / не надо» — none;
 *  - «option 2 / вариант 2 / 2» (when options were sent) — that option;
 *  - «only the pads», «without discs», «no discs», «без дисков», «только колодки» — some of the lines, by their names;
 *  - a question («how much?», «why?», «когда?») or anything else — nothing proposed (the AI may look later).
 */

export interface ReplyLine {
  id: string;
  /** The line's name as the quote said it («FRONT BRAKE DISCS»). */
  name: string;
  /** The labour charge (named by the parts, v0.80): not decided by its words — it goes with the parts agreed. */
  labour?: boolean;
}

export type CustomerAnswer =
  | { kind: 'all' }
  | { kind: 'none' }
  | { kind: 'option'; option: number }
  | { kind: 'some'; agree: string[]; refuse: string[] }
  | { kind: 'question' }
  | { kind: 'unknown' };

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{N}?]+/gu, ' ')
    .trim();

const YES = [
  'yes', 'yess', 'yeah', 'yep', 'ya', 'ok', 'okay', 'okey', 'oky', 'k', 'kk', 'sure', 'fine', 'done', 'agree', 'agreed', 'approve', 'approved',
  'confirm', 'confirmed', 'proceed', 'go ahead', 'go on', 'do it', 'please do', 'carry on', 'alright', 'all right', 'good', 'perfect',
  'تمام', 'ماشي', 'موافق', 'اوكي', 'اوك', 'نعم', 'يلا', 'تم', 'اوكيه', 'اكيد', 'طيب',
  'haan', 'han', 'ha', 'ji', 'theek hai', 'thik hai', 'karo', 'kar do', 'kardo', 'ठीक है', 'हाँ', 'ہاں', 'ٹھیک ہے',
  'да', 'ок', 'окей', 'хорошо', 'делайте', 'делай', 'согласен', 'согласна', 'давай', 'давайте', 'подтверждаю', 'норм',
];
const NO = ['no', 'nope', 'not now', 'later', 'cancel', 'dont', 'do not', 'not needed', 'no need', 'leave it', 'لا', 'مو لازم', 'بعدين', 'نہیں', 'nahi', 'nahin', 'нет', 'не надо', 'не нужно', 'отмена', 'потом'];
const POLITE = ['please', 'pls', 'plz', 'thanks', 'thank you', 'thx', 'brother', 'bro', 'sir', 'habibi', 'шукран', 'спасибо', 'пожалуйста', 'شكرا', 'من فضلك', 'bhai'];
const QUESTION = /\?|؟|\b(how much|why|when|what|which|can you|price|cost|discount|сколько|почему|когда|зачем|какой|скидк)\b/i;

/** The phrase is one of these, and nothing else but polite words. */
function onlyOf(text: string, words: string[]): boolean {
  let t = ` ${text} `;
  for (const p of POLITE) t = t.replaceAll(` ${p} `, ' ');
  t = t.trim();
  if (!t) return false;
  // Every word of what is left belongs to one of the phrases.
  for (const w of [...words].sort((a, b) => b.length - a.length)) t = ` ${t} `.replaceAll(` ${w} `, ' ').trim();
  return !t || /^[!.\s👍🙏✅👌]*$/u.test(t);
}

const stem = (w: string) => w.replace(/(es|s)$/, '');
const RU_STEM = (w: string) => w.replace(/(ами|ями|ов|ев|ей|ам|ям|ах|ях|ы|и|а|я|у|ю|е|о)$/, '');
const EN_ALIAS: Record<string, string> = { pad: 'pad', disc: 'disc', disk: 'disc', rotor: 'disc', oil: 'oil', filter: 'filter', tyre: 'tire', tire: 'tire', battery: 'battery', wiper: 'wiper', plug: 'plug', belt: 'belt', bulb: 'bulb' };
const RU_ALIAS: Record<string, string> = { колодк: 'pad', диск: 'disc', масл: 'oil', фильтр: 'filter', шин: 'tire', аккумулятор: 'battery', дворник: 'wiper', свеч: 'plug', ремен: 'belt', ремн: 'belt', ламп: 'bulb' };
/** A word as a key: English stems and a few Russian names of parts in English. */
function keyOf(w: string): string {
  const e = stem(w);
  if (EN_ALIAS[e]) return EN_ALIAS[e];
  const r = RU_STEM(w);
  for (const [k, v] of Object.entries(RU_ALIAS)) if (r.startsWith(k) || w.startsWith(k)) return v;
  return e;
}
const SKIP = new Set(['the', 'a', 'an', 'and', 'only', 'just', 'without', 'except', 'no', 'not', 'dont', 'do', 'it', 'them', 'please', 'front', 'rear', 'only', 'и', 'без', 'только', 'кроме', 'не', 'надо', 'нужно', 'делайте', 'делай', 'передние', 'задние', 'ok', 'okay', 'yes', 'change', 'replace']);

/** The lines a few words name («the pads», «колодки») — by a part word they share. */
function linesNamed(words: string[], lines: ReplyLine[]): string[] {
  const keys = new Set(words.filter((w) => !SKIP.has(w) && w.length >= 3).map(keyOf));
  if (!keys.size) return [];
  return lines.filter((l) => !l.labour && norm(l.name).split(' ').some((w) => keys.has(keyOf(w)))).map((l) => l.id);
}

/** Some agreed: the labour charge with them; the rest refused. */
function some(agreeParts: string[], lines: ReplyLine[]): CustomerAnswer {
  const agree = [...agreeParts, ...lines.filter((l) => l.labour).map((l) => l.id)];
  return { kind: 'some', agree, refuse: lines.map((l) => l.id).filter((id) => !agree.includes(id)) };
}

/**
 * What the customer's message says about the quote's `lines`; `options` — how many options were sent (v0.90, #72), 0 if
 * none.
 */
export function readCustomerAnswer(text: string, lines: ReplyLine[], options = 0): CustomerAnswer {
  const t = norm(text);
  if (!t) return { kind: 'unknown' };
  // An option by its number: «option 2», «вариант 2», «2nd», a bare «2» — only when options were sent.
  if (options > 1) {
    const m = t.match(/^(?:option|opt|вариант|خيار|no|number|#)?\s*(\d)(?:st|nd|rd|th)?(?:\s*(?:option|вариант))?$/) ?? t.match(/\b(?:option|вариант|خيار)\s*(\d)\b/);
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= options) return { kind: 'option', option: n };
    }
  }
  if (onlyOf(t, YES)) return { kind: 'all' };
  if (onlyOf(t, NO)) return { kind: 'none' };
  const words = t.split(' ');
  // «only the pads» / «только колодки»: these agreed, the rest refused.
  const only = t.match(/^(?:(?:ok|okay|yes|да|ок)\s+)?(?:only|just|только|فقط)\s+(.+)$/);
  if (only) {
    const agree = linesNamed(only[1].split(' '), lines);
    if (agree.length && agree.length < lines.filter((l) => !l.labour).length) return some(agree, lines);
  }
  // «without discs», «no discs», «except discs», «без дисков», «кроме дисков», «discs not needed»: those refused.
  const without = t.match(/^(?:(?:ok|okay|yes|go ahead|да|ок|делайте)\s+)?(?:without|except|no|but not|без|кроме|не надо|بدون)\s+(.+)$/) ?? t.match(/^(.+?)\s+(?:not needed|no need|не надо|не нужно)$/);
  if (without) {
    const refuse = linesNamed(without[1].split(' '), lines);
    const parts = lines.filter((l) => !l.labour);
    if (refuse.length && refuse.length < parts.length) return some(parts.map((l) => l.id).filter((id) => !refuse.includes(id)), lines);
  }
  if (QUESTION.test(text) || words.some((w) => QUESTION.test(w))) return { kind: 'question' };
  return { kind: 'unknown' };
}

/*
 * v1.49 (AI audit Н6, package 2): what the rules above leave («brakes yes, tyres later», Arabic, a voice message written down) —
 * the garage's AI reads it (`/api/ai/answer`); its answer becomes a proposal only when it is sure and says which lines: the manager's
 * tap still decides. A labour charge goes with the parts agreed, as with the rules; a line it names neither way stays waiting.
 */
export interface AiAnswer {
  kind: 'all' | 'none' | 'some' | 'question' | 'other';
  /** The quote's lines by their numbers (1 — the first of `lines`). */
  agree: number[];
  refuse: number[];
  confidence: number;
}
/** How sure the AI must be of a customer's answer (`npm run ai:eval` — the garage's own answers). */
export const ANSWER_SURE = 0.8;

export function aiAnswerOf(ai: AiAnswer | undefined, lines: ReplyLine[]): CustomerAnswer | undefined {
  if (!ai || (ai.confidence ?? 0) < ANSWER_SURE) return undefined;
  if (ai.kind === 'all') return { kind: 'all' };
  if (ai.kind === 'none') return { kind: 'none' };
  if (ai.kind !== 'some') return undefined;
  const at = (ns: number[]) => [...new Set(ns)].map((n) => lines[n - 1]).filter((l): l is ReplyLine => !!l);
  const agreed = at(ai.agree).filter((l) => !l.labour);
  const refused = at(ai.refuse).filter((l) => !l.labour && !agreed.includes(l));
  if (!agreed.length && !refused.length) return undefined;
  const labour = lines.filter((l) => l.labour).map((l) => l.id);
  // the labour charge: with the parts when some are agreed, refused with them when none is
  const agree = [...agreed.map((l) => l.id), ...(agreed.length ? labour : [])];
  const refuse = [...refused.map((l) => l.id), ...(agreed.length ? [] : labour)];
  return { kind: 'some', agree, refuse };
}

/*
 * v1.49 (AI audit Н11): a customer's last message that waits for the garage's answer — a question, a request, something told, a voice
 * message; not «ok», «thanks», a sticker or a bare photo (the rules, no AI). «Сегодня» says it once it has waited a while.
 */
const THANKS = [...POLITE, 'thank', 'thanks a lot', 'many thanks', 'welcome', 'noted', 'received', 'got it', 'see you', 'bye', 'good night', 'спасибо большое', 'понял', 'поняла', 'принято', 'хорошо спасибо', 'شكرا جزيلا', 'تمام شكرا', 'shukriya'];
export function needsAnswer(last: { me: boolean; type: string; text: string }): boolean {
  if (last.me) return false;
  if (last.type === 'ptt' || last.type === 'audio') return true;
  if (['sticker', 'reaction', 'revoked', 'notification', 'e2e_notification', 'call_log', 'gp2', 'protocol'].includes(last.type)) return false;
  const t = norm(last.text ?? '');
  // a bare photo, a video, a document without words: shown, not asked
  if (!t) return false;
  if (onlyOf(t, YES) || onlyOf(t, THANKS) || onlyOf(t, [...YES, ...THANKS])) return false;
  if (QUESTION.test(last.text) || t.split(' ').some((w) => QUESTION.test(w))) return true;
  // something told or asked without a «?» — a few words at least
  return t.split(' ').filter((w) => w.length > 1).length >= 3;
}

/*
 * v1.110 (the calm-decisions audit, D2: one «ok» of a customer with two cars waiting showed «Согласовать» on both jobs): which of
 * the jobs his words are about. A job is named by the quote he answered to (the quoted message is ours and says its car and number),
 * the sum as he wrote it, the job's number, the plate, or the make and model when they tell it from the others. Two signs that name
 * different jobs — ambiguous; nothing named — «both», «all cars» are all of them, anything else ambiguous. No AI; the tap decides.
 */
export interface AskedJob {
  id: string;
  number?: string | number;
  make?: string;
  model?: string;
  plate?: { code?: string; number?: string };
  /** The totals the customer was told for it (fils, with VAT). */
  sums?: number[];
}

export interface SaidWhere {
  text: string;
  /** The message he answered to, when it is ours. */
  quote?: string;
  /** The last thing we wrote before his words: our «which car?» (`whichCarText`, services/messages.ts) is answered by a number. */
  before?: string;
}

/** `rest` — his words without the car, the sum and the number («ok for camry» → «ok»): what `readCustomerAnswer` reads. */
export type WhichJob = ({ kind: 'one'; id: string } | { kind: 'all' } | { kind: 'ambiguous' }) & { rest: string };

/** The cars as said here in Arabic and Russian — by the words a card has. */
const SPOKEN: [RegExp, string][] = [
  [/تويوتا|тойот\p{L}*/gu, 'toyota'],
  [/نيسان|нис+ан\p{L}*/gu, 'nissan'],
  [/لكزس|лексус\p{L}*/gu, 'lexus'],
  [/هوندا|хонд\p{L}*/gu, 'honda'],
  [/ميتسوبيشي|متسوبيشي|мицубис\p{L}*|митсубис\p{L}*/gu, 'mitsubishi'],
  [/هيونداي|هونداي|х[ёеу]нд\p{L}*/gu, 'hyundai'],
  [/كيا|(?<!\p{L})киа(?!\p{L})/gu, 'kia'],
  [/مرسيدس|мерседес\p{L}*/gu, 'mercedes'],
  [/فورد|(?<!\p{L})форд\p{L}*/gu, 'ford'],
  [/لاند ?كروزر|л[эе]нд ?кр[уо]*зер\p{L}*|(?<!\p{L})крузак\p{L}*/gu, 'land cruiser'],
  [/باترول|патрол\p{L}*/gu, 'patrol'],
  [/كامري|камри/gu, 'camry'],
  [/برادو|прадо/gu, 'prado'],
  [/يارس|ярис\p{L}*/gu, 'yaris'],
  [/كورولا|корол+\p{L}*/gu, 'corolla'],
  [/هايلكس|хайл[юу]кс\p{L}*/gu, 'hilux'],
  [/اكورد|аккорд\p{L}*/gu, 'accord'],
  [/سيفيك|цивик\p{L}*/gu, 'civic'],
  [/التيما|альтим\p{L}*/gu, 'altima'],
  [/صني|(?<!\p{L})санни(?!\p{L})/gu, 'sunny'],
];
const said = (s: string) => {
  let t = s
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[أإآ]/g, 'ا');
  for (const [re, w] of SPOKEN) t = t.replace(re, ` ${w} `);
  return t;
};
const L = '(?<![\\p{L}\\p{N}])';
const R = '(?![\\p{L}\\p{N}])';
const quoteRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A few words as they may be typed: «land cruiser», «landcruiser», «land-cruiser». */
const phraseRe = (words: string[]) => new RegExp(`${L}${words.map(quoteRe).join('[\\s-]*')}${R}`, 'gu');
const partsOf = (s: string | undefined) => (s ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** A number and nothing said of a car is no name: «300» of «Land Cruiser 300» may be a sum. */
const wordy = (w: string) => /\p{L}/u.test(w);

/** What names the jobs in a text: each sign — the jobs it fits; and the text without them. */
function signsIn(text: string, jobs: AskedJob[]): { signs: Set<string>[]; rest: string } {
  const signs: Set<string>[] = [];
  let t = ` ${said(text)} `;
  const take = (re: RegExp, ids: (m: RegExpMatchArray) => string[]) => {
    t = t.replace(re, (...a) => {
      const hit = ids(a as unknown as RegExpMatchArray);
      if (!hit.length) return a[0] as string;
      signs.push(new Set(hit));
      return ' ';
    });
  };
  // The plate with its code: «K 12345».
  for (const j of jobs) {
    const [code, number] = [j.plate?.code, j.plate?.number].map((x) => partsOf(x).join(''));
    if (code && number) take(phraseRe([code, number]), () => jobs.filter((x) => partsOf(x.plate?.code).join('') === code && partsOf(x.plate?.number).join('') === number).map((x) => x.id));
  }
  // The make and the model: whole, then by their words, the longest first.
  const words = new Map<string, { parts: string[]; ids: Set<string> }>();
  const put = (parts: string[], id: string) => {
    if (!parts.length || !parts.some(wordy)) return;
    const k = parts.join(' ');
    words.set(k, { parts, ids: (words.get(k)?.ids ?? new Set<string>()).add(id) });
  };
  for (const j of jobs) {
    const [make, model] = [partsOf(j.make), partsOf(j.model)];
    if (make.length && model.length) put([...make, ...model], j.id);
    put(make, j.id);
    put(model, j.id);
    for (const w of [...make, ...model]) if (wordy(w) && (w.length >= 4 || (w.length >= 2 && /\d/.test(w)) || make.length + model.length <= 2)) put([w], j.id);
  }
  for (const { parts, ids } of [...words.values()].sort((a, b) => b.parts.join('').length - a.parts.join('').length)) take(phraseRe(parts), () => [...ids]);
  // The job's number as we write it («job no. 431», «заказ №431»), a sum as written («420», «1,250», «1250.00 AED»), a plate's number.
  take(new RegExp(`${L}(?:job|order|заказ\\p{L}*)?\\s*(?:no\\.?|number|#|№)\\s*(\\d+)${R}`, 'gu'), (m) => jobs.filter((j) => String(j.number ?? '') === m[1]).map((j) => j.id));
  take(/(?<![\p{L}\p{N}.,])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s*(?:aed|dhs?|dirhams?|дирхам\p{L}*|درهم)(?!\p{L})|\s*\/-)?(?![\p{L}\p{N}])/gu, (m) => {
    const whole = m[1].replace(/,/g, '');
    const fils = Number(whole) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
    const plain = !m[2] && whole === m[1] && whole.length >= 3;
    return jobs.filter((j) => (fils >= 1000 && j.sums?.includes(fils)) || (plain && (String(j.number ?? '') === whole || partsOf(j.plate?.number).join('') === whole))).map((j) => j.id);
  });
  return { signs, rest: t };
}

/** The one job every sign fits; `clash` — two signs of different jobs. */
function namedBy(signs: Set<string>[], jobs: AskedJob[]): string | 'clash' | undefined {
  const left = jobs.map((j) => j.id).filter((id) => signs.every((s) => s.has(id)));
  if (!left.length) return 'clash';
  return signs.length && left.length === 1 ? left[0] : undefined;
}

/** Words that go with a car's name and answer nothing. */
const FILLER = new Set('for the my this that these those is it its of on car cars vehicle one job aed dh dhs and with about answer по за на о об для это эта эту моя мою с и машина машину машине машины машин машинам авто заказ заказу السيارة سيارة السيارات هذه هذا على و'.split(' '));
const BOTH = new Set(['both', 'обе', 'оба', 'обеим', 'обоим', 'dono', 'الاثنين', 'الاثنتين', 'الثنتين', 'كلاهما']);
const EVERY = new Set(['all', 'everything', 'every', 'все', 'всё', 'всем', 'sab', 'كلها', 'كلهم', 'الكل', 'كل', 'جميع']);
/** «all ok», «всё хорошо» — «it is fine», not «all the cars». */
const FINE = new Set(['ok', 'okay', 'good', 'fine', 'right', 'clear', 'ок', 'окей', 'хорошо', 'норм', 'нормально', 'верно']);

/** Our «which car?» (services/messages.ts `whichCarText`): its numbers → the jobs. Two numbered lines at least, each a car of theirs. */
export function carsAsked(text: string | undefined, jobs: AskedJob[]): Map<number, string> | undefined {
  const out = new Map<number, string>();
  for (const line of (text ?? '').split('\n')) {
    const m = line.match(/^\s*(\d{1,2})[.)]\s+(.+)$/);
    if (!m) continue;
    const id = namedBy(signsIn(m[2], jobs).signs, jobs);
    const j = jobs.find((x) => x.id === id);
    // (a line of a parts list with a sum like the job's names no car)
    if (j && signsIn(m[2], [{ id: j.id, make: j.make, model: j.model, plate: j.plate }]).signs.length) out.set(Number(m[1]), j.id);
  }
  return out.size >= 2 && new Set(out.values()).size === out.size ? out : undefined;
}

export function whichJob(s: SaidWhere, jobs: AskedJob[]): WhichJob {
  const { signs, rest: left } = signsIn(s.text, jobs);
  let words = norm(left).split(' ').filter((w) => w && !FILLER.has(w));
  // «both», «all»: every car of theirs (of three «both» says nothing sure).
  const every = words.filter((w, k) => (BOTH.has(w) && jobs.length === 2) || (EVERY.has(w) && !FINE.has(words[k + 1] ?? '')));
  words = words.filter((w) => !BOTH.has(w) && !EVERY.has(w));
  // The number on our own list, when it was the last thing we wrote.
  const asked = carsAsked(s.before, jobs);
  let all = every.length > 0;
  if (asked) {
    const numbers = words.filter((w) => asked.has(Number(w)) && /^\d{1,2}$/.test(w));
    if (numbers.length) {
      const ids = new Set(numbers.map((n) => asked.get(Number(n))!));
      if (ids.size === 1) signs.push(ids);
      else if (ids.size === jobs.length) all = true;
      words = words.filter((w) => !numbers.includes(w));
    }
  }
  const rest = words.join(' ');
  const named = namedBy(signs, jobs);
  if (named === 'clash') return { kind: 'ambiguous', rest };
  // The quote he answered to; one of several cars (our «which car?») names none.
  const quoted = s.quote ? namedBy(signsIn(s.quote, jobs).signs, jobs) : undefined;
  const byQuote = quoted === 'clash' ? undefined : quoted;
  if (named && byQuote && named !== byQuote) return { kind: 'ambiguous', rest };
  const id = named ?? byQuote ?? (jobs.length === 1 ? jobs[0].id : undefined);
  if (id) return { kind: 'one', id, rest };
  return { kind: all ? 'all' : 'ambiguous', rest };
}
