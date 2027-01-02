import { notAskedYet, type AskedBefore } from './askedBefore';
import { openAfter, turnAt } from './askTurns';
import type { ChatSeen } from './chatStudy';
import type { Ranked } from './supplierRank';
import type { OrderItem, PartAsk } from './types';

/*
 * «Спросить цену» (v1.157, the owner's №32: «Одна кнопка»): what the low sheet has chosen before he looks —
 *   the parts — those no shop has named a price of yet (`partsToAsk`);
 *   whom — the best three not asked about them yet (`nextToAsk`);
 *   when the first word is to be waited for, by how fast these very shops answered before (`firstAnswerAt`);
 * and what each shop asked already said (`askWord`): its price, «нет», or that it is silent — not one green «ответил» for all. How many of
 * those asked have answered (`answersOf`) stands on the truck over the job's lines (№41). Pure; too little known — nothing is said.
 */

type Part = Pick<OrderItem, 'id' | 'kind' | 'customerSupplied' | 'procurementStatus' | 'costPriceFils' | 'offers'>;

/** What a part costs, as far as known: the cost on the line, else the lowest a shop named. */
export function shopPrice(i: Pick<Part, 'costPriceFils' | 'offers'>): number | undefined {
  if (i.costPriceFils) return i.costPriceFils;
  const said = (i.offers ?? []).flatMap((o) => (!o.na && o.costFils ? [o.costFils] : []));
  return said.length ? Math.min(...said) : undefined;
}

/** Not ordered, not here: still to be found. */
export const notBought = (i: Pick<Part, 'procurementStatus'>) => !i.procurementStatus || i.procurementStatus === 'needed';

/** The parts to ask about by themselves: not bought, not on the garage's own shelf, no price of a shop's yet. `only` — the one it was opened on. */
export function partsToAsk<T extends Part>(lines: T[], x: { onShelf?: (id: string) => boolean; only?: string } = {}): T[] {
  const one = x.only ? lines.filter((i) => i.id === x.only) : [];
  if (one.length) return one;
  return lines.filter((i) => i.kind === 'part' && !i.customerSupplied && notBought(i) && !x.onShelf?.(i.id) && shopPrice(i) === undefined);
}

/**
 * The best ones to ask now, in their order: nobody asked about any of these parts — he who has the others' request already would be asked
 * piecemeal; all of them asked — those who do not know of some. Not one who does not answer, sells for other countries only, or said «нет».
 * `sells` (v1.166, №7) — it does sell for this car, whatever countries its card names: bought from for its make, or any shop's part.
 */
export function nextToAsk(ranked: Ranked[], items: { id: string }[], x: { before: (r: Ranked) => AskedBefore | undefined; reachable: (r: Ranked) => boolean; sells?: (r: Ranked) => boolean }, n = 3): Ranked[] {
  if (!items.length) return [];
  const fit = (r: Ranked) => r.supplier.mark !== 'off' && r.supplier.mark !== 'silent' && (r.fit !== 'other' || !!x.sells?.(r)) && !r.why.some((w) => w.kind === 'saidNo') && x.reachable(r);
  const fresh: Ranked[] = [];
  const some: Ranked[] = [];
  for (const r of ranked) {
    if (!fit(r)) continue;
    const left = notAskedYet(x.before(r), items).length;
    if (left === items.length) fresh.push(r);
    else if (left) some.push(r);
    if (fresh.length === n) break;
  }
  return fresh.length ? fresh : some.slice(0, n);
}

/** Its usual answering time, minutes — only when it answered twice or more, and at least every other time it was asked. */
export const usualReply = (seen: Pick<ChatSeen, 'replyMin' | 'answered' | 'turns'> | undefined): number | undefined =>
  seen?.replyMin !== undefined && seen.answered >= 2 && seen.answered * 2 >= seen.turns ? seen.replyMin : undefined;

const MIN = 60_000;
/** Further than this it is no «около …»: nothing is said. */
const FAR = 36 * 60 * MIN;

/**
 * About when the first word comes (`replies` — each one's usual time, in the order asked; `turnMin` — asked in turn, so many minutes each;
 * none — all at once): in the shops' hours only, a request of the night is answered in the morning. In turn it is the first one's to answer —
 * his time not known, nothing is promised.
 */
export function firstAnswerAt(replies: (number | undefined)[], now: number, turnMin?: number): number | undefined {
  if (!replies.length || (turnMin && replies[0] === undefined)) return undefined;
  let start = now;
  let first: number | undefined;
  for (const [k, r] of replies.entries()) {
    if (k && turnMin) start = turnAt(start, turnMin);
    if (r === undefined) continue;
    const at = openAfter(start, r * MIN);
    if (first === undefined || at < first) first = at;
  }
  return first !== undefined && first - now <= FAR ? first : undefined;
}

/** What a shop asked on this job has said of the parts it was asked about. */
export type AskWord =
  /** Its prices, in the parts' order; `no` — how many of the others it has not. */
  | { kind: 'price'; fils: number[]; no: number }
  | { kind: 'no' }
  /** «Есть», «ищет», a question — no price named (the AI's reading, v1.10.2). */
  | { kind: 'has' | 'checking' | 'question' }
  /** It wrote something the app could not put on a part. */
  | { kind: 'answered' }
  /** Nothing since `at`. */
  | { kind: 'silent'; at: string };

/** `mine` — is it this shop (a shop may have two cards with one number); `items` — the job's lines. */
export function askWord(was: AskedBefore, mine: (supplierId: string, phone?: string) => boolean, items: Pick<OrderItem, 'id' | 'offers'>[], asks: Pick<PartAsk, 'supplierId' | 'phone' | 'items' | 'heard' | 'replies' | 'at'>[]): AskWord {
  const own = asks.filter((a) => mine(a.supplierId, a.phone));
  const ids = new Set([...own.map((a) => a.supplierId), was.supplierId]);
  const fils: number[] = [];
  const said: (string | undefined)[] = [];
  for (const i of items.filter((x) => was.items.includes(x.id))) {
    const offers = (i.offers ?? []).filter((o) => !!o.supplierId && ids.has(o.supplierId));
    const price = shopPrice({ offers });
    if (price !== undefined) fils.push(price);
    else said.push(offers.some((o) => o.na) ? 'no' : own.filter((a) => a.items.includes(i.id)).map((a) => a.heard?.parts[i.id]).filter((w) => !!w && w !== 'none').at(-1));
  }
  const no = said.filter((w) => w === 'no').length;
  if (fils.length) return { kind: 'price', fils, no };
  if (no && no === said.length) return { kind: 'no' };
  for (const kind of ['has', 'question', 'checking'] as const) if (said.includes(kind)) return { kind };
  return no || was.answered ? { kind: 'answered' } : { kind: 'silent', at: was.at };
}

/** «3/4» on the truck: how many shops were asked about these parts, how many of them have answered. Nobody asked — none. */
export function answersOf(list: AskedBefore[], parts: string[], items: Pick<OrderItem, 'id' | 'offers'>[], asks: Parameters<typeof askWord>[3]): { of: number; answered: number } | undefined {
  // (a request prepared and not sent yet, or whose turn has not come, does not count — the shop's others, gone before it, do: v1.164.1)
  const went = list.filter((e) => e.went.some((id) => parts.includes(id))).map((e) => ({ ...e, items: e.went }));
  if (!went.length) return undefined;
  return { of: went.length, answered: went.filter((e) => askWord(e, (id, phone) => id === e.supplierId || (!!phone && e.phones.includes(phone)), items, asks).kind !== 'silent').length };
}
