import { kindClash } from './autoDetail';
import { itemTitle, unitGross } from './items';
import { tidyDetail } from './lineDetail';
import { groupOf, groupsOf, groupTitle } from './lineGroups';
import { countedLines, lineTwins } from './lineTwins';
import { isLabourCharge } from './linePrices';
import { partName } from './partMatch';
import { nameCount } from './sides';
import type { Lang, Order, OrderItem, Vehicle } from './types';

/*
 * The job's lines looked at before the customer sees them (v1.106, the owner's note №105: «сделай так чтобы ИИ находил дубли и ошибки в
 * позициях. также не логичность. Например сегодня я клиенту отправил смету с передними амортизаторами где один копия и другой оригинал
 * в одной смете 2 раза передних амортизаторов. такое не должно быть»). The app's own rules first, at once and for nothing:
 *   twice    — one line twice (its name, v1.101 `lineTwins`);
 *   samePart — one part on two lines billed together in other words or as two kinds («FRONT SHOCK ABSORBER» GENUINE and «FRONT SHOCK
 *              ABSORBERS LEFT AND RIGHT» AFTERMARKET): what the part is, word for word (domain/partMatch.ts `partName`, every word the
 *              same — «ENGINE OIL» is not «GEAR OIL»), its place not another (front/rear, upper/lower, left/right said apart);
 *   kinds    — a line's name says one kind, its description another («BRAKE PADS ORIGINAL» · «AFTERMARKET»).
 * Then the garage's AI for what the rules cannot see — the same part in other words, a quantity, a part not for this car, lines that
 * contradict each other, a mistyped price (services/lineCheck.ts asks; here — what of its answer is taken). Each said once: «Всё верно»
 * keeps its key on the job (`Order.lineCheckOk`). Pure.
 */

export type IssueKind = 'twice' | 'samePart' | 'kinds' | 'qty' | 'fit' | 'logic' | 'price';

export interface LineIssue {
  /** The same issue of the same lines — one key (what «Всё верно» keeps). */
  key: string;
  kind: IssueKind;
  /** The lines it is about, in the job's order. */
  ids: string[];
  by: 'rule' | 'ai';
  /** The AI's words for the manager (its language). */
  text?: string;
  /** `kinds`: the name's kind and the description's. */
  clash?: { name: string; detail: string };
  /** `qty`: what the AI says the one line needs. */
  qty?: number;
}

const keyOf = (by: 'rule' | 'ai', kind: IssueKind, ids: string[]) => `${by}:${kind}:${[...ids].sort().join(',')}`;

/** The sides a part's name says: L, R, both; none said — undefined. */
export function sidesOf(name: string): Set<'L' | 'R'> | undefined {
  const n = ` ${name.toUpperCase().replace(/[^A-ZА-ЯЁ0-9&/+]+/g, ' ')} `;
  if (/\b(BOTH|L\s*[&/+]\s*R|LH\s*[&/+]\s*RH|LEFT\s*(?:AND|&|\/|\+)\s*RIGHT|RIGHT\s*(?:AND|&|\/|\+)\s*LEFT|ЛЕВ\S*\s*(?:И|&|\/|\+)\s*ПРАВ\S*|ПРАВ\S*\s*(?:И|&|\/|\+)\s*ЛЕВ\S*)\b/.test(n)) return new Set(['L', 'R']);
  const l = /\b(LEFT|LH|L\/H|ЛЕВ\S*)\b/.test(n);
  const r = /\b(RIGHT|RH|R\/H|ПРАВ\S*)\b/.test(n);
  if (!l && !r) return undefined;
  const out = new Set<'L' | 'R'>();
  if (l) out.add('L');
  if (r) out.add('R');
  return out;
}

/** One part, the two names say: every word of what it is the same, no place set against another, the sides not apart. */
/*
 * What tells two of one part apart (the garage's live jobs, 21/12: «AC PIPE BIG» and «AC PIPE SMALL», «ENGINE MOUNTING BIG» and
 * «… SMALL», «GEAR OIL 4LTR» and «GEAR OIL 1LTR» — two parts, not one twice): its size word, its volume. Both names say one and they
 * differ — not one part.
 */
const SIZE_WORDS =
  /(?<![\p{L}\p{N}])(BIG|SMALL|LARGE|LONG|SHORT|MAIN|THICK|THIN|HIGH|LOW|TOP|BOTTOM|MIDDLE|CENT(?:ER|RE)|PRIMARY|SECONDARY|1ST|2ND|3RD|4TH|БОЛЬШ\p{L}*|МАЛ\p{L}*|ДЛИНН\p{L}*|КОРОТК\p{L}*|ВЕРХН\p{L}*|НИЖН\p{L}*)(?![\p{L}\p{N}])/gu;
const VOLUME = /(?<![\p{L}\p{N}.])(\d+(?:[.,]\d+)?)\s*(L|LT|LTR|LTRS|LITRES?|LITERS?|ML|MM|CM|KG|Л|МЛ)(?![\p{L}\p{N}])/gu;
export function sizeMarks(name: string): Set<string> {
  const n = name.toUpperCase();
  const out = new Set<string>();
  for (const m of n.matchAll(SIZE_WORDS)) out.add(m[1]);
  for (const m of n.matchAll(VOLUME)) {
    const unit = /^(L|LT|LTR|LTRS|LITRES?|LITERS?|Л)$/.test(m[2]) ? 'L' : m[2] === 'МЛ' ? 'ML' : m[2];
    out.add(`${Number(m[1].replace(',', '.'))}${unit}`);
  }
  return out;
}

export function samePart(a: string, b: string): boolean {
  const ma = sizeMarks(a);
  const mb = sizeMarks(b);
  if (ma.size && mb.size && (ma.size !== mb.size || [...ma].some((m) => !mb.has(m)))) return false;
  const x = partName(a);
  const y = partName(b);
  if (!x.tokens.length || !y.tokens.length) return false;
  if (x.tokens.length !== y.tokens.length || !x.tokens.every((w) => y.tokens.includes(w))) return false;
  // front/rear, upper/lower, inner/outer — both said and not the same
  const opposite: [string, string][] = [
    ['front', 'rear'],
    ['upper', 'lower'],
    ['inner', 'outer'],
  ];
  if (opposite.some(([p, q]) => (x.pos.includes(p) && y.pos.includes(q)) || (x.pos.includes(q) && y.pos.includes(p)))) return false;
  // (one says a place the other does not — still one part: «SHOCK ABSORBER» and «FRONT SHOCK ABSORBER»)
  const sa = sidesOf(a);
  const sb = sidesOf(b);
  if (sa && sb && ![...sa].some((s) => sb.has(s))) return false;
  return true;
}

const perGroup = (i: OrderItem) => !!i.autoLabour || !!i.follow || [i.titleEn, i.titleRu].some((n) => !!n && isLabourCharge(n));

/** What the app's own rules find in the job's lines (each issue once). */
export function ruleIssues(order: Pick<Order, 'lineGroups'>, items: OrderItem[]): LineIssue[] {
  const counted = countedLines(order, items);
  const order1 = new Map(counted.map((i, n) => [i.id, n] as const));
  const sorted = (ids: string[]) => [...ids].sort((a, b) => (order1.get(a) ?? 0) - (order1.get(b) ?? 0));
  const out: LineIssue[] = [];
  // one line twice (v1.101)
  const twins = lineTwins(order, items);
  const seen = new Set<string>();
  for (const [id, others] of twins) {
    if (seen.has(id)) continue;
    const ids = sorted([id, ...others.map((o) => o.id)]);
    ids.forEach((x) => seen.add(x));
    out.push({ key: keyOf('rule', 'twice', ids), kind: 'twice', ids, by: 'rule' });
  }
  // one part on two lines (other words, another kind) — gathered: three lines of one part are one issue
  const parts = counted.filter((i) => i.kind === 'part' && !perGroup(i));
  const name = (i: OrderItem) => i.titleEn || i.titleRu || '';
  const sets: OrderItem[][] = [];
  for (const a of parts) {
    const set = sets.find((s) => s.some((b) => samePart(name(a), name(b))));
    if (set) set.push(a);
    else sets.push([a]);
  }
  for (const set of sets) {
    if (set.length < 2) continue;
    // all of them one line's twins — said as «twice» above
    if (set.every((a) => set.every((b) => a === b || twins.get(a.id)?.some((o) => o.id === b.id)))) continue;
    const ids = sorted(set.map((i) => i.id));
    out.push({ key: keyOf('rule', 'samePart', ids), kind: 'samePart', ids, by: 'rule' });
  }
  // the name's kind against the description's
  for (const i of counted) {
    if (i.kind !== 'part') continue;
    const clash = kindClash(i);
    if (clash) out.push({ key: keyOf('rule', 'kinds', [i.id]), kind: 'kinds', ids: [i.id], by: 'rule', clash });
  }
  return out;
}

/* ---------- The AI's look ---------- */

export interface CheckLine {
  n: number;
  name: string;
  detail?: string;
  kind: 'part' | 'labour' | 'service';
  qty: number;
  /** The customer's price for one with VAT, AED; 0 — not priced yet. */
  aed: number;
  /** The group it is in (when the job's lines are in groups). */
  group?: string;
  /** The customer was told of it already (sent, agreed, done). */
  told?: true;
}
export interface CheckInput {
  car: string;
  complaint: string;
  lines: CheckLine[];
  /** `lines[k]` is the job's line `ids[k]`. */
  ids: string[];
  /** What the question is — the same lines, the same answer (kept by it). */
  sig: string;
}

/** A short hash of a text (FNV-1a, 32 bits) — the key of what was asked. */
export function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** What the AI is shown of a job: its car, what the customer came with, the lines it bills (in English, as the quote is). */
export function checkInput(order: Pick<Order, 'lineGroups' | 'groupsAre' | 'complaint'>, items: OrderItem[], vehicle?: Pick<Vehicle, 'make' | 'model' | 'year' | 'engine'>, lang: Lang = 'en'): CheckInput {
  const counted = countedLines(order, items).sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.createdAt.localeCompare(b.createdAt));
  const groups = groupsOf(order);
  const many = new Set(counted.map((i) => groupOf(i, groups))).size > 1;
  const lines: CheckLine[] = counted.map((i, k) => {
    const name = itemTitle(i, 'en');
    const labour = i.kind === 'labor' && [i.titleEn, i.titleRu].some((t) => !!t && isLabourCharge(t));
    const line: CheckLine = { n: k + 1, name, kind: i.kind === 'part' ? 'part' : labour ? 'labour' : 'service', qty: i.qty, aed: Math.round(unitGross(i)) / 100 };
    const d = tidyDetail(i.detail);
    if (d) line.detail = d;
    if (many) line.group = groupTitle(order, groupOf(i, groups), 'en');
    if (i.approvalState !== 'draft') line.told = true;
    return line;
  });
  const car = [vehicle?.make, vehicle?.model, vehicle?.year, vehicle?.engine].filter(Boolean).join(' ').trim();
  const complaint = (order.complaint ?? '').trim().slice(0, 300);
  const sig = hashText(JSON.stringify([lang, car, complaint, lines]));
  return { car, complaint, lines, ids: counted.map((i) => i.id), sig };
}

const AI_KINDS: Record<string, IssueKind> = { samePart: 'samePart', twice: 'samePart', qty: 'qty', fit: 'fit', logic: 'logic', price: 'price' };
/** How sure the AI must be of an issue to say it. */
export const ISSUE_SURE = 0.7;
const MAX_AI = 5;

/**
 * What of the AI's answer is said (v1.106): an issue of a known kind, about lines of the job (their numbers), its words — one short
 * sentence, sure enough; a quantity only for one line, a whole number other than its own. Its lines already an issue of the rules — the
 * rules' say it.
 */
export function aiIssuesOf(answer: unknown, input: Pick<CheckInput, 'lines' | 'ids'>, rules: LineIssue[] = []): LineIssue[] {
  const list = (answer as { issues?: unknown })?.issues;
  if (!Array.isArray(list)) return [];
  const out: LineIssue[] = [];
  for (const raw of list) {
    if (out.length >= MAX_AI || !raw || typeof raw !== 'object') continue;
    const a = raw as { kind?: unknown; lines?: unknown; text?: unknown; qty?: unknown; sure?: unknown };
    const kind = AI_KINDS[String(a.kind ?? '')];
    if (!kind || !(Number(a.sure) >= ISSUE_SURE)) continue;
    const ns = [...new Set((Array.isArray(a.lines) ? a.lines : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= input.lines.length))];
    if (!ns.length || (kind === 'samePart' && ns.length < 2)) continue;
    // the labour charge names the job's works (the app writes them from its lines): with a service or a part — not one billed twice
    if (kind === 'samePart' && ns.some((n) => input.lines[n - 1].kind === 'labour' || isLabourCharge(input.lines[n - 1].name))) continue;
    const text = String(a.text ?? '').replace(/\s+/g, ' ').trim();
    if (text.length < 4 || text.length > 300) continue;
    const ids = ns.sort((x, y) => x - y).map((n) => input.ids[n - 1]);
    // the rules said it already
    if (rules.some((r) => ids.every((id) => r.ids.includes(id)) && (r.kind === kind || (kind === 'samePart' && r.kind === 'twice')))) continue;
    const issue: LineIssue = { key: keyOf('ai', kind, ids), kind, ids, by: 'ai', text };
    if (kind === 'qty') {
      const q = Number(a.qty);
      const line = input.lines[ns[0] - 1];
      // the name says how many and the line has them («REAR BEARING LEFT AND RIGHT» ×2): never fewer — the AI misread it (live jobs 21/12)
      const said = ns.length === 1 ? nameCount(line.name) : undefined;
      if (said && line.qty >= said && Number.isInteger(q) && q < said) continue;
      if (ns.length === 1 && Number.isInteger(q) && q >= 1 && q <= 99 && q !== line.qty) issue.qty = q;
    }
    out.push(issue);
  }
  return out;
}

/** The issues not said right by the manager yet («Всё верно» — `Order.lineCheckOk`), of lines still on the job. */
export function openIssues(issues: LineIssue[], order: Pick<Order, 'lineCheckOk'>, items: Pick<OrderItem, 'id'>[]): LineIssue[] {
  const ok = new Set(order.lineCheckOk ?? []);
  const here = new Set(items.map((i) => i.id));
  return issues.filter((x) => !ok.has(x.key) && x.ids.every((id) => here.has(id)));
}

/** The lines that may go off at «Оставить …» of a part on two lines: the others — drafts only (a line told of stays). */
export function keepOne(issue: Pick<LineIssue, 'ids'>, keep: string, items: Pick<OrderItem, 'id' | 'approvalState'>[]): string[] {
  return issue.ids.filter((id) => id !== keep && items.find((i) => i.id === id)?.approvalState === 'draft');
}
