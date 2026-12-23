import { PART_WORDS, partWordsIn, partWordsOf } from './partWords';
import { brandWord, kindOfWord, saysPrice, type OfferKind } from './supplierReply';
import { msgKey } from './whatsapp';

/*
 * Which of the garage's requests each message in a supplier's WhatsApp chat is about (v1.04, the owner: «ИИ не понимает
 * контекста ответов поставщиков и присваивает большинство из них к не тем заказам»). Until v1.04 an answer without a
 * quote went to the last request sent to that supplier — and the main supplier gets most requests, often several an
 * hour, while the manager also asks in the same chat by hand (a car's photo with «check same clamp», «gear filter, gear
 * oil», a list pasted from the app): «not avl» to a clamp was put on a Cadillac's three lines and, read again after that
 * job closed, on a truck's radiator cap and bottle.
 *
 * Read on the garage's own chats (28/11/2026: 13 jobs, 22 requests to the main supplier, ~80 answers), a chat goes like a
 * conversation and is read so, message by message:
 *   - our request (the words the app sent) opens its thread; the same words sent again — the same request;
 *   - a message that quotes another is in the quoted one's thread (by its id; else by its words);
 *   - a message naming a car — by its VIN, or its make and model — is about that car's job; a car of no open job, or a
 *     car whose request is not this one — not this request;
 *   - a message naming parts is about the request that has them; our words naming parts of an open job's car that no
 *     request has asked yet — a request of that job made by hand (`chat`); parts of no request — not one of ours;
 *   - anything else (a bare price, «na», «ok», «?», a voice message, a photo) goes on with the thread before it.
 * What our last words in a thread named («Here cap coming», «Brother check radiator bottle») is its `focus`: a bare
 * «20+TAX DUP» after it is the cap's, not the whole request's. Nothing is guessed: a message with no thread is put nowhere.
 */

export interface ThreadLine {
  id: string;
  name: string;
  /** Not bought yet: a line a supplier may still be asked about. */
  open: boolean;
}

/** An open job of the garage: its car and its part lines. */
export interface ThreadJob {
  orderId: string;
  vin?: string;
  make?: string;
  model?: string;
  lines: ThreadLine[];
}

/** A request kept on a job (`PartAsk`), sent to this supplier. */
export interface ThreadAsk {
  id: string;
  orderId: string;
  at: number;
  text: string;
  items: string[];
}

export interface ThreadMsg {
  id: string;
  t: number;
  me: boolean;
  text?: string;
  quote?: { id?: string; text?: string };
}

export interface Thread {
  /** The request kept on a job. */
  ask?: string;
  /** Our own words that asked for lines of an open job by hand (not through the app): the job, the lines, the message. */
  chat?: { orderId: string; items: string[]; msg: string; at: number; text: string };
  /** The lines our last words in the thread were about (item ids). */
  focus?: string[];
  /**
   * v1.94: the kind our last words asked about («Aftermarket», «Original available right ?», «CAN YOU CHECK USED»): a price
   * after them without a kind of its own is that kind.
   */
  kind?: OfferKind;
  /** v1.94: the message our kind question quoted («Original right ?» on a price): a «yes» is about its prices only. */
  kindMsg?: string;
  /**
   * v1.94: their answer right after our request (it quotes the request, or nothing of ours but photos came between): a bare
   * «no» to it is «not available» (read in the garage's chats 18/12: 16 such «no» were put nowhere).
   */
  direct?: true;
  /** Why (for the tests and the log): the request, a quote, a VIN or the car, the parts named, the talk before it. */
  why: 'request' | 'quote' | 'car' | 'parts' | 'before' | 'other' | 'none';
}

/** A thread that puts nothing anywhere: a car's talk with no line of it named yet, another car, parts of no request. */
const NOWHERE = (why: Thread['why']): Thread => ({ why });

/* ---------- Words ---------- */

const clean = (s: string) =>
  s
    .replace(/\r/g, '')
    .replace(/[*_~]/g, ' ')
    .replace(/[‒-―−]/g, '-')
    .toUpperCase();

const norm = (s: string) => clean(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const VIN_RE = /\b([A-HJ-NPR-Z0-9]{17})\b/;
export const vinIn = (s: string): string | undefined => {
  // (v1.94: not a link's code — a shop's autoreply with its maps link was read as another car's VIN)
  const m = VIN_RE.exec(clean(s.replace(/\b(?:https?:\/\/|www\.)\S+|\S+\.(?:com|gl|ae|net|org)\/\S*/gi, ' ')));
  // a VIN has letters and digits both (a long number is a phone or an account)
  return m && /[A-Z]/.test(m[1]) && /\d/.test(m[1]) ? m[1] : undefined;
};

/** The words a garage writes about a part's place, kind or quantity — not what the part is. */
const NOT_PART = new Set(
  'FRONT REAR LEFT RIGHT AND THE FOR WITH SET FULL ORIGINAL GENUINE OEM ORG DUP DUPL DUPLICATE AFTERMARKET AFTER MARKET COPY USED NEW OLD PCS PIECE PIECES LTR LITER LITRE LITERS LITRES BOTH SIDE SIDES UPPER LOWER INNER OUTER TOP BOTTOM BIG SMALL ONLY COMPLETE ASSY ASSEMBLY KIT PRICE AVAILABILITY PLEASE CHECK NEED SAME CAR VIN'.split(
    ' ',
  ),
);
const wordsOf = partWordsOf;

/** Part words that say what a part is for, not what it is: alone they name no line («gear oil» is not «TRANSMISSION OIL COOLER»). */
const GENERIC = new Set('OIL GEAR GEARBOX BRAKE ENGINE STEERING WHEEL TRANSMISSION POWER AIR FUEL WATER AXLE RADIATOR DOOR TIMING SPARK IGNITION EXHAUST'.split(' '));

/** The part words of a message (a request's own echo is matched against its lines before this is asked). */
export { partWordsIn };

/** A line's words that say what it is: no place, kind or quantity, no number, no maker («GEAR OIL NISSAN NS-3», «KYB»). */
function lineWords(name: string): string[] {
  return wordsOf(name.replace(/\(.*?\)/g, ' ')).filter((w) => w.length >= 3 && !/\d/.test(w) && !NOT_PART.has(w) && !brandWord(w));
}

const near = (words: Iterable<string>) => {
  const set = new Set(words);
  return (w: string) => set.has(w) || [...set].some((x) => x.length >= 4 && w.length >= 4 && (x.startsWith(w) || w.startsWith(x)));
};
const PLACES: [string, string][] = [
  ['FRONT', 'REAR'],
  ['LEFT', 'RIGHT'],
  ['UPPER', 'LOWER'],
  ['INNER', 'OUTER'],
];

/**
 * Does the message name this line: what the part is (its last word, or a part's word of it), or two of its words — and
 * no place it is not («FR SHOCK» is the front shock absorber, not the rear one).
 */
export function namesLine(text: string, name: string): boolean {
  const lw = lineWords(name);
  if (!lw.length) return false;
  const words = wordsOf(text);
  const has = near(words.filter((w) => w.length >= 3));
  const hits = lw.filter(has);
  if (!(has(lw[lw.length - 1]) || hits.length >= 2 || hits.some((w) => PART_WORDS.has(w) && !GENERIC.has(w)))) return false;
  const own = new Set(wordsOf(name));
  const said = new Set(words);
  return !PLACES.some(([a, b]) => (said.has(a) && !said.has(b) && own.has(b) && !own.has(a)) || (said.has(b) && !said.has(a) && own.has(a) && !own.has(b)));
}

/** A part word of the message that is on none of these lines. */
function offLines(text: string, names: string[]): string[] {
  const on = near(names.flatMap((n) => wordsOf(n)));
  return partWordsIn(text).filter((w) => !on(w));
}

/** v1.113: words of another part than these — «fuel pump» beside a WATER PUMP is not it, though both are pumps. */
export function strayWords(text: string, names: string[]): string[] {
  const on = near(names.flatMap((n) => wordsOf(n)));
  return wordsOf(text).filter((w) => (PART_WORDS.has(w) || GENERIC.has(w)) && !on(w)).concat(offLines(text, names));
}

/** The car a message names without its VIN: its model (four letters or more), or its make and its model. */
function namesCar(text: string, job: ThreadJob): boolean {
  const w = new Set(wordsOf(text));
  const model = (job.model ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter((x) => x.length >= 2);
  const make = (job.make ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter((x) => x.length >= 3);
  if (!model.length) return false;
  const hasModel = model.every((x) => w.has(x));
  if (!hasModel) return false;
  return model.some((x) => x.length >= 4 && /[A-Z]/.test(x)) || make.some((x) => w.has(x));
}

/* ---------- The chat, message by message ---------- */

/** How long a thread waits for an answer with nothing said in it (a supplier answers in hours, not days). */
const QUIET_MS = 3 * 24 * 60 * 60_000;

/**
 * Each message's thread, in the chat's order. `asks` — this supplier's requests kept on open jobs; `jobs` — the garage's
 * open jobs (their cars and part lines).
 */
export function readThreads(msgs: ThreadMsg[], asks: ThreadAsk[], jobs: ThreadJob[]): Map<string, Thread> {
  const out = new Map<string, Thread>();
  const list = [...msgs].sort((a, b) => a.t - b.t);
  const jobOf = new Map(jobs.map((j) => [j.orderId, j]));
  const byKey = new Map<string, Thread>();
  const said: { at: number; text: string; th: Thread }[] = [];
  // Before the first message read: the last request sent before it, if the chat's window starts after it.
  const first = list[0]?.t ?? 0;
  const lastBefore = [...asks].filter((a) => a.at < first).sort((a, b) => b.at - a.at)[0];
  let current: Thread | undefined = lastBefore && first - lastBefore.at < QUIET_MS ? { ask: lastBefore.id, why: 'request' } : undefined;
  let currentAt = lastBefore?.at ?? 0;

  const asksOf = (orderId: string, t: number) => asks.filter((a) => a.orderId === orderId && a.at <= t + 60_000).sort((a, b) => b.at - a.at);
  const jobOfThread = (th?: Thread) => (th?.ask ? asks.find((a) => a.id === th.ask)?.orderId : th?.chat?.orderId);
  const itemsOf = (th?: Thread) => (th?.ask ? (asks.find((a) => a.id === th.ask)?.items ?? []) : (th?.chat?.items ?? []));

  /** A kept request whose own words these are (sent by the app; the same words again — the same request). */
  const requestOf = (m: ThreadMsg) => {
    const n = norm(m.text ?? '').slice(0, 220);
    if (n.length < 12) return undefined;
    return [...asks].filter((a) => a.at <= m.t + 10 * 60_000 && norm(a.text).slice(0, 220) === n).sort((a, b) => b.at - a.at)[0];
  };

  /** The thread of what a message quotes: by its id, else by its words (a kept request's, an earlier message's). */
  const quoted = (m: ThreadMsg): Thread | undefined => {
    const q = m.quote;
    if (!q) return undefined;
    if (q.id) {
      const th = byKey.get(msgKey(q.id)) ?? byKey.get(q.id);
      if (th) return th;
    }
    const qt = norm(q.text ?? '');
    if (qt.length < 2) return undefined;
    const a = [...asks].filter((x) => x.at <= m.t + 60_000 && norm(x.text).startsWith(qt.slice(0, 60))).sort((x, y) => y.at - x.at)[0];
    if (a) return { ask: a.id, why: 'quote' };
    const s = [...said].reverse().find((x) => x.at <= m.t && norm(x.text).startsWith(qt.slice(0, 60)));
    return s?.th;
  };

  /** The lines of a job a message names (open ones; a request's own lines whatever they are). */
  const named = (text: string, orderId: string, among?: string[]) => {
    const job = jobOf.get(orderId);
    if (!job) return [];
    const said = near(wordsOf(text).filter((w) => w.length >= 3));
    const hits = job.lines
      .filter((l) => (among ? among.includes(l.id) : l.open) && namesLine(text, l.name))
      .map((l) => {
        const lw = lineWords(l.name);
        const w = new Set(lw.filter(said));
        return { id: l.id, w, cov: w.size / Math.max(1, lw.length) };
      });
    // v1.94: a line whose named words another named line has too, and more of them — or as many, of fewer words of its
    // own — is not what is meant («Shock Mounts ?» — the mounts, not the shock absorbers; «Coolant reservoir tank» — the
    // tank, not the coolant; «gear filter, gear oil» — not the oil pan's gear gasket)
    const under = (x: (typeof hits)[number], y: (typeof hits)[number]) =>
      y !== x && [...x.w].every((w) => y.w.has(w)) && (y.w.size > x.w.size || (y.w.size === x.w.size && y.cov > x.cov));
    return hits.filter((x) => !hits.some((y) => under(x, y))).map((x) => x.id);
  };

  /**
   * v1.94: the lines of our words in the order our words list them (a supplier numbers his answer by our list: until v1.94 the
   * job's own order — «1. FRONT BRAKE PADS» went on the rear pads).
   */
  const inOrder = (text: string, ids: string[], orderId: string) => {
    const job = jobOf.get(orderId);
    const rows = text.split('\n');
    const at = (id: string) => {
      const name = job?.lines.find((l) => l.id === id)?.name ?? '';
      const k = rows.findIndex((r) => namesLine(r, name));
      return k < 0 ? rows.length : k;
    };
    return ids.map((id, k) => ({ id, k, at: at(id) })).sort((x, y) => x.at - y.at || x.k - y.k).map((x) => x.id);
  };

  const linesOf = (orderId: string, ids: string[]) => ids.map((id) => jobOf.get(orderId)?.lines.find((l) => l.id === id)).filter((l): l is ThreadLine => !!l);

  /**
   * Another request of this supplier the message names: its open lines named (`plain` — by two of a line's words), every
   * part word of the message on it, and one job only.
   */
  const otherAsk = (m: ThreadMsg, base: Thread | undefined, plain: boolean): Thread | undefined => {
    const text = m.text ?? '';
    const said = near(wordsOf(text));
    const fits = asks
      // a day and a half back at most: an older request is done or forgotten
      .filter((a) => a.at <= m.t + 60_000 && m.t - a.at < 36 * 3600_000 && a.id !== base?.ask && jobOf.has(a.orderId))
      .map((a) => ({ a, lines: linesOf(a.orderId, named(text, a.orderId, a.items)).filter((l) => l.open && (!plain || lineWords(l.name).filter(said).length >= 2)) }))
      .filter((x) => x.lines.length && !offLines(text, linesOf(x.a.orderId, x.a.items).map((l) => l.name)).length);
    if (new Set(fits.map((x) => x.a.orderId)).size !== 1) return undefined;
    const { a, lines } = fits.sort((x, y) => y.a.at - x.a.at)[0];
    return { ask: a.id, why: 'parts', focus: m.me && lines.length < a.items.length ? lines.map((l) => l.id) : undefined };
  };

  /** What a message says it is about, against the thread it would go on with (`base`; `quote` — it is what it quotes). */
  const about = (m: ThreadMsg, base: Thread | undefined, quote: boolean): Thread => {
    const text = m.text ?? '';
    if (!text.trim()) return base ?? NOWHERE('none');
    const vin = vinIn(text);
    let car: ThreadJob | undefined;
    if (vin) {
      const same = jobs.filter((j) => j.vin && j.vin.toUpperCase() === vin);
      // A VIN of no open job: another car — not one of these requests.
      if (!same.length) return NOWHERE('other');
      // v1.94: a car back again has a job a visit (read in the garage's chats: a Lancer's answers went to its older job, and
      // from there nowhere): the thread's own job; else the one whose lines the message names most; else the one asked last.
      const asked = (j: ThreadJob) =>
        Math.max(asksOf(j.orderId, m.t)[0]?.at ?? 0, [...said].reverse().find((x) => x.th.chat?.orderId === j.orderId)?.at ?? 0);
      car =
        same.find((j) => j.orderId === jobOfThread(base)) ??
        same
          .map((j) => ({ j, n: named(text, j.orderId, j.lines.map((l) => l.id)).length, at: asked(j) }))
          .sort((x, y) => y.n - x.n || y.at - x.at)[0].j;
    } else {
      const cars = jobs.filter((j) => namesCar(text, j));
      if (cars.length === 1) car = cars[0];
    }
    const baseJob = jobOfThread(base);
    const words = partWordsIn(text);
    if (car && car.orderId !== baseJob) {
      // Another car than the thread's: its request that has the lines named (bought since or not); our words — else a
      // request made by hand (of lines still to buy).
      const kept = asksOf(car.orderId, m.t);
      const asked = named(text, car.orderId, [...new Set(kept.flatMap((a) => a.items))]);
      const has = asked.length ? (kept.find((a) => asked.every((id) => a.items.includes(id))) ?? kept.find((a) => asked.some((id) => a.items.includes(id)))) : undefined;
      if (has) {
        const on = asked.filter((id) => has.items.includes(id));
        return { ask: has.id, why: 'car', focus: m.me && on.length < has.items.length ? on : undefined };
      }
      const lines = named(text, car.orderId);
      if (m.me) return lines.length ? { chat: { orderId: car.orderId, items: inOrder(text, lines, car.orderId), msg: m.id, at: m.t, text: text.slice(0, 400) }, why: 'car' } : NOWHERE('car');
      // Theirs about that car: what was asked by hand for it in this chat; the car alone — its latest request.
      const hand = [...said].reverse().find((x) => x.th.chat?.orderId === car!.orderId)?.th;
      if (hand && (lines.length ? lines.some((id) => hand.chat!.items.includes(id)) : !words.length)) return { ...hand, why: 'car', focus: undefined };
      if (!words.length && !lines.length && kept[0]) return { ask: kept[0].id, why: 'car' };
      // A part of that car nobody asked for («MARKED CLIPS» under the car's photo): nothing of ours.
      return NOWHERE('car');
    }
    // The thread's own car, or none named. Their answer to what they quote stays with it.
    if (!words.length || (quote && !m.me && base)) return base ?? NOWHERE('none');
    const items = itemsOf(base);
    const own = baseJob ? linesOf(baseJob, items) : [];
    // v1.94: a request asked by hand had our own words too (a part the job has no line of — «Tyre bolts and nuts»): their
    // echo of it is still this thread
    // v1.94: our words naming none of the thread's lines but another line of its job («check front wheel bearing plz» in
    // the rear bearing's thread) — that line's talk, not this one's
    const elsewhere = m.me && !!baseJob && !named(text, baseJob, items).length && named(text, baseJob).some((id) => !items.includes(id));
    if (own.length && !elsewhere && !offLines(text, [...own.map((l) => l.name), ...(base?.chat ? [base.chat.text] : [])]).length) {
      if (!m.me) return base!;
      // Our words say which of the thread's lines the talk is about now.
      const mine = named(text, baseJob!, items);
      return { ...base!, why: 'parts', focus: mine.length ? (mine.length < items.length ? mine : undefined) : base!.focus };
    }
    // Something else is talked about.
    if (m.me) {
      // Our words: the same car's other lines (their request, else asked by hand), else another request's.
      if (baseJob) {
        const more = named(text, baseJob).filter((id) => !items.includes(id));
        if (more.length) {
          const kept = asksOf(baseJob, m.t).find((a) => more.some((id) => a.items.includes(id)));
          if (kept) {
            const on = more.filter((id) => kept.items.includes(id));
            return { ask: kept.id, why: 'parts', focus: on.length < kept.items.length ? on : undefined };
          }
          return { chat: { orderId: baseJob, items: inOrder(text, more, baseJob), msg: m.id, at: m.t, text: text.slice(0, 400) }, why: 'parts' };
        }
      }
      return otherAsk(m, base, false) ?? NOWHERE('parts');
    }
    // Theirs, quoting nothing: another request only when they name its line plainly; else parts of none of ours.
    return otherAsk(m, base, true) ?? NOWHERE('parts');
  };


  /** Our last words (a text, not a photo): their thread, and whether they were the request itself. */
  let lastMine: { th: Thread; request: boolean } | undefined;
  let lastMineAt = 0;
  const sameThread = (a: Thread, b: Thread) => (a.ask ? a.ask === b.ask : !!a.chat && a.chat.msg === b.chat?.msg);
  for (const m of list) {
    if (current && m.t - currentAt > QUIET_MS) current = undefined;
    let th: Thread;
    const request = m.me ? requestOf(m) : undefined;
    const text = (m.text ?? '').trim();
    if (request) th = { ask: request.id, why: 'request' };
    else {
      const q = quoted(m);
      const base: Thread | undefined = q ? { ...q, why: 'quote' } : current ? { ...current, why: current.why === 'none' ? 'none' : 'before' } : undefined;
      th = about(m, base, !!q);
      if (!m.me) {
        const { direct: _was, ...rest } = th;
        th = rest;
        if (th.ask || th.chat) {
          const qid = m.quote?.id;
          const qth = qid ? (byKey.get(msgKey(qid)) ?? byKey.get(qid)) : undefined;
          const quotesRequest = m.quote
            ? qth
              ? qth.why === 'request' || (!!qth.chat && msgKey(qth.chat.msg) === msgKey(qid ?? ''))
              : !!q?.ask && q.why === 'quote'
            : false;
          if (quotesRequest || (!m.quote && lastMine?.request && sameThread(lastMine.th, th))) th = { ...th, direct: true };
          // v1.94: their answer quoting words that name one line of the thread («80 PLUS TAX AFM» quoting «NO 50 HOSE»): that line
          const job = jobOfThread(th);
          const items = itemsOf(th);
          const qn = m.quote?.text && job ? named(m.quote.text, job, items) : [];
          if (!th.focus && qn.length === 1 && items.length > 1) th = { ...th, focus: qn };
        }
      }
    }
    if (m.me && text) {
      const { direct: _d, kind: _k, kindMsg: _q, ...rest } = th;
      const kind = askedKind(text);
      th = kind ? { ...rest, kind, ...(m.quote?.id ? { kindMsg: m.quote.id } : {}) } : rest;
      lastMine = { th, request: !!request || (!!th.chat && th.chat.msg === m.id) };
      lastMineAt = m.t;
    }
    out.set(m.id, th);
    byKey.set(msgKey(m.id), th);
    byKey.set(m.id, th);
    if ((m.text ?? '').trim()) said.push({ at: m.t, text: m.text ?? '', th });
    // (the kind our question asked is their next price's, not every price after it)
    const next = !m.me && th.kind && saysPrice(text) ? (({ kind: _k, kindMsg: _q, ...rest }) => rest)(th) : th;
    // v1.94: their message about nothing of ours within two minutes of our words (a shop's autoreply: its address, its
    // catalogue — read in the garage's chats, the «no» after it was put nowhere) does not end the talk before it
    const autoreply = !m.me && !th.ask && !th.chat && (th.why === 'other' || th.why === 'parts') && !!lastMineAt && m.t - lastMineAt < 2 * 60_000;
    if (!autoreply) current = next;
    currentAt = m.t;
  }
  return out;
}

/**
 * The kind our short words ask about («Aftermarket», «Original available right ?», «CAN YOU CHECK USED ORIGINAL ?» — used):
 * one kind said (used wins: a used original is a used part), no price in them.
 */
function askedKind(text: string): OfferKind | undefined {
  const ws = norm(text).split(' ').filter(Boolean);
  if (!ws.length || ws.length > 8 || /\d{2,}/.test(text)) return undefined;
  // a question or a request — «Original?», «Can you check used», «Aftermarket» — not a remark («Same price like new original one»)
  if (!/\?/.test(text) && ws.length > 2 && !/^(CAN|COULD|CHECK|PLS|PLEASE|PLZ|NEED|WANT|ANY|DO|IS|ARE|HAVE|GIVE|SEND|BRING)$/.test(ws[0])) return undefined;
  if (ws.includes('NEW') || ws.includes('SAME')) return undefined;
  const kinds = new Set(ws.map((w) => kindOfWord(w)).filter((k): k is OfferKind => !!k));
  if (kinds.has('used')) return 'used';
  return kinds.size === 1 ? [...kinds][0] : undefined;
}

/** The request lines' places a thread's focus is about (0 — the first line of the request). */
export function focusIndexes(th: Thread | undefined, items: string[]): number[] | undefined {
  if (!th?.focus?.length) return undefined;
  const at = th.focus.map((id) => items.indexOf(id)).filter((i) => i >= 0);
  return at.length && at.length < items.length ? at : undefined;
}
