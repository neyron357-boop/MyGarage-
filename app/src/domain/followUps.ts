import { liveLines } from './flow';
import { byPosition } from './items';
import { isLabourCharge } from './linePrices';
import { groupsChoice, groupsOf, groupOf, isWork, linesByGroup } from './lineGroups';
import { matchPartName } from './partsVocab';
import { workOfLine } from './labourRates';
import { serviceCircle, type ServiceFrom } from './servicePrice';
import type { HistJob, HistLine, PriceContext } from './linePrices';
import { daysBetween, dubaiDate } from './dates';
import type { Order, OrderItem } from './types';

/*
 * The services a part brings by itself (v1.76, the owner 14/12: «если в карточке заказа добавляю… позиции, которые связаны с рулевым
 * управлением, и после их снятия обязательно нужна балансировка, alignment… часто его забываю… приложение должно понимать это… сумма
 * фиксированная, 100 дирхамов»; «если я указываю колодки, автоматически, чтобы указывал диск скимминг… на каждый диск… передние колодки —
 * 2 диска по 30 дирхамов, 60»; «ещё что-то там можешь придумать… максимально умным»). Without the AI first — the words of the job's lines:
 *  - `align` — WHEEL ALIGNMENT, once a job (100 AED): a part whose fitting moves the wheels' geometry — the steering's rods and joints
 *    (a tie rod and its end, a rack end, a drag or centre link, an idler or pitman arm, the rack, a knuckle, the rack's boot — its rod
 *    end comes off), the suspension's arms and joints (a control arm and its bushes, a ball joint, a trailing, radius or toe arm), a
 *    front strut and its mount, a front spring, the subframe. Not a stabilizer link («LINK ROD», «стойка стабилизатора»), not a rear
 *    shock, not a wheel bearing or an axle; not a line that only checks («TIE ROD END CHECK»);
 *  - `skim` — DISC SKIMMING, each disc (30 AED): new pads sit on old discs skimmed — two discs an axle; the axle with new discs
 *    is not skimmed («FRONT BRAKE PADS & DISCS» — nothing); pads with no axle said are the front ones (as the garage writes them);
 *    brake shoes (drums) — no discs;
 *  - `acGas` — AC GAS REFILL, once: the AC's circuit opened (a compressor, condenser, evaporator, expansion valve, drier, an AC pipe,
 *    a leak) is filled again; its price — the history's, as a service's (v1.73), none said by the owner.
 *  - `machine` — MACHINE SHOP, once (450 AED; v1.107, the owner: «если в заказе позиции для overhaul engine — сразу чтобы приложение
 *    добавляло machine shop за 450 по умолчанию»): the engine opened — an overhaul said, its gasket kit, pistons and rings, main and
 *    connecting-rod bearings, valve seals and guides, a head gasket (the head goes to be planed); not a valve cover's gasket, a
 *    caliper's piston, a gearbox overhaul;
 * The service is there already (typed by hand, refused by the customer, archived) — nothing; taken off by hand — not again on that job
 * (`Order.followOff`); the owner turns each off or prices it in «Настройки → Оплата труда» (`Settings.followUps`). The app's own line
 * follows its parts while nobody touched it: more pads — more discs; the parts gone — it goes too.
 * The garage's AI (services/ai.ts `aiFollowUps`) is asked only about a line whose words the rules do not know at all (`followUnknown`);
 * its word is kept on the line (`OrderItem.followAi`) and read here as the words are.
 */

export type FollowId = 'align' | 'skim' | 'acGas' | 'machine';
export const FOLLOW_IDS: FollowId[] = ['align', 'skim', 'machine', 'acGas'];
export type Axle = 'front' | 'rear';

export interface FollowRule {
  id: FollowId;
  /** Its name when the garage's history has none of its own. */
  titleEn: string;
  titleRu: string;
  /** The service's own line, whatever it is called (on the job, in the history). */
  is: RegExp;
  /** `disc` — each disc counted (two an axle); `job` — once. */
  per: 'job' | 'disc';
  /** Its price (fils, as the garage types prices) unless the owner says another; none — the history's. */
  fils?: number;
}

export const FOLLOW_RULES: FollowRule[] = [
  { id: 'align', titleEn: 'WHEEL ALIGNMENT', titleRu: 'РАЗВАЛ-СХОЖДЕНИЕ', is: /\bAL+I[GN]H?N?MENT|\bALIGN|\bALINMENT|развал|сход\S*\s*-?\s*развал|схождени/i, per: 'job', fils: 10_000 },
  { id: 'skim', titleEn: 'DISC SKIMMING', titleRu: 'ПРОТОЧКА ДИСКОВ', is: /^(?!.*\b(HEAD|CYLINDER|BLOCK|ENGINE)\b).*(SKIM|\bRESURFAC)|\bDIS[CK]S?\s*MACHINING|\bMACHINING\s*(OF\s*)?(BRAKE\s*)?DIS[CK]|проточк/i, per: 'disc', fils: 3_000 },
  {
    id: 'acGas',
    titleEn: 'AC GAS REFILL',
    titleRu: 'ЗАПРАВКА КОНДИЦИОНЕРА',
    is: /\b(AC|A\/C)\s*GAS|\bGAS\s*(RE)?\s*-?\s*FILL|\bGAS\s*CHARG|\bFREON|\bREFRIGERANT|\bR\s*-?\s*134|\bR\s*-?\s*1234|\bRECHARG|\b(AC|A\/C)\s*(SERVICE|REFILL|RE-?FILLING|CHARGE)|заправк|фреон|хладагент/i,
    per: 'job',
  },
  {
    id: 'machine',
    titleEn: 'MACHINE SHOP',
    titleRu: 'СТАНОЧНЫЕ РАБОТЫ',
    is: /\bMACHINE?\s*-?\s*SHOPS?\b|^(?!.*DIS[CK]).*\bMACHINING\b|\b(CYLINDER\s*)?(HEAD|BLOCK)\s*(SKIM|RE-?SURFAC|GRIND|PLAN(E|ING))|\b(SKIM\w*|RE-?SURFAC\w*|GRIND\w*|PLANING)\s*(OF\s*)?(THE\s*)?(CYLINDER\s*)?(HEAD|BLOCK)\b|\bCRANK\s*SHAFT\s*GRIND|станочн|токарн|шлифов\S*\s+(гбц|головк|блок|колен)|расточ/i,
    per: 'job',
    fils: 45_000,
  },
];
const RULE = new Map(FOLLOW_RULES.map((r) => [r.id, r]));
export const followRule = (id: FollowId): FollowRule => RULE.get(id)!;

/** The owner's word on each (`Settings.followUps`): off, or his price (fils, as he types prices). */
export type FollowSettings = Partial<Record<FollowId, { off?: true; fils?: number }>>;
export const followOn = (id: FollowId, own?: FollowSettings): boolean => !own?.[id]?.off;
/** Its price as the garage types it: the owner's, else the rule's; none — the history's. */
export function followFils(id: FollowId, own?: FollowSettings): number | undefined {
  const f = own?.[id]?.fils;
  return f !== undefined && Number.isFinite(f) && f >= 0 ? Math.round(f) : followRule(id).fils;
}

/** A line's words as matched: capitals, the dictionary's English beside a Russian name. */
export function followText(i: Pick<OrderItem, 'titleEn' | 'titleRu'>): string {
  const ru = i.titleRu?.trim() ?? '';
  const en = /[Ѐ-ӿ]/.test(ru) && !i.titleEn ? matchPartName(ru).english ?? '' : '';
  return ` ${[i.titleEn, ru, en].filter(Boolean).join(' ')} `.toLocaleUpperCase('en').replace(/\s+/g, ' ');
}

/** Words that only look at the part — no part comes off. */
const ONLY_LOOKS = /\bCHECK(ING|UP)?\b|\bINSPECT|\bDIAGNOS|\bTEST(ING)?\b|\bSCAN|\bGREAS(E|ING)\b|\bTIGHTEN|провер|диагност|осмотр|смазк|протяжк|подтяжк/i;
/** A stabilizer's link or bush — the geometry does not move. */
const STABILIZER = /STABIL|\bSWAY|\bANTI\s*-?\s*ROLL|\bLINK\s*RODS?\b|\bD\s*-?\s*BUSH|стабил/i;
/** A part of the rear (its shock absorber, its spring: the geometry stays). */
const REAR = /\bREAR\b|\bRR\b|задн/i;
const FRONT = /\bFRONT\b|\bFRT\b|\bFR\b|передн/i;
const BOTH_AXLES = /\bF\s*[&/+]\s*R\b|\bFRONT\s*(&|AND|\+|\/)\s*REAR\b|\bREAR\s*(&|AND|\+|\/)\s*FRONT\b|\bALL\s*(4|FOUR)\b|\b(4|FOUR)\s*WHEELS?\b|\bBOTH\s*AXLES?\b|передн\S*\s+и\s+задн|задн\S*\s+и\s+передн|на\s+(все\s+)?4\s+колес/i;

/** The steering: its rods, joints, box — any axle. */
const STEERING =
  /\bTIE\s*-?\s*RODS?\b|\bTIEROD|\bTIRE\s*RODS?\b|\bTRACK\s*RODS?\b|\bRACK\s*ENDS?\b|\bINNER\s*RODS?\b|\bDRAG\s*LINK|\bCENT(ER|RE)\s*LINK|\bRELAY\s*ROD|\bIDLER\s*ARM|\bPITMAN\s*ARM|\bSTEERING\s*(RACK|BOX|GEAR|ROCK|LINK|RODS?|ARM|KNUCKLE|BOOT)|\bRACK\s*(AND|&)\s*PINION|\bRACK\s*BOOT|\bKNUCKLE|рулев\S*\s+(тяг|наконечник|рейк|редуктор|механизм|сошк|кулак)|тяг\S*\s+рулев|наконечник|маятник\S*\s+рычаг|поворотн\S*\s+кулак|кулак|пыльник\S*\s+рейк/i;
/** The suspension's arms and joints — any axle (a rear arm sets the rear wheels' toe). */
const ARMS =
  /\b(LOWER|UPPER|LOW|UP)\s*(CONTROL\s*)?ARMS?\b|\bCONTROL\s*ARMS?\b|\bTRACK\s*CONTROL|\bWISHBONES?\b|\bTRAILING\s*ARMS?\b|\bRADIUS\s*(ARM|ROD)S?\b|\bLATERAL\s*(ARM|LINK|ROD)S?\b|\bTOE\s*(ARM|LINK|ROD)S?\b|\bCAMBER\s*(ARM|LINK|BOLT|KIT)S?\b|\bPANHARD|\bTRACK\s*BAR\b|\bBALL\s*JOINTS?\b|\bARM\s*BUSH|\bBUSH\S*\s*(OF\s*)?(LOWER|UPPER|CONTROL)?\s*ARM|\bSUB\s*-?\s*FRAME|\bCROSS\s*-?\s*MEMBER|\bTORSION\s*BAR|рычаг|шаров|сайлентблок|подрамник|торсион/i;
/** A strut, its mount or spring — the front only. */
const FRONT_STRUT = /\bSHOCK|\bSTRUTS?\b|\bTOP\s*MOUNT|\bCOIL\s*SPRINGS?\b|\bSPRINGS?\b|амортизатор|стойк|опор\S*\s+(стойк|амортизатор)|чашк|пружин/i;
const NOT_SPRING = /\bCLOCK\s*SPRING|\bLEAF\s*SPRING|\bAIR\s*SPRING|\bVALVE\s*SPRING|\bBRAKE\s*SPRING|\bDOOR|\bBONNET|\bHOOD|\bTRUNK|\bTAIL\s*GATE|\bBOOT\s*(LID|DOOR)|капот|багажн|двер/i;

/** The line takes the wheels' geometry apart: an alignment after it. */
export function needsAlignment(text: string): boolean {
  if (ONLY_LOOKS.test(text)) return false;
  if (STEERING.test(text)) return !/\bSTEERING\s*(BOX|RACK|GEAR)\s*(OIL|FLUID)|\bCOLUMN|\bWHEEL\s*COVER/i.test(text);
  if (STABILIZER.test(text)) return false;
  if (ARMS.test(text)) return !/\bWIPER|\bDOOR|\bWINDOW|\bGEAR\s*(LEVER|SHIFT)|дворник|стеклоочист|двер|кпп|коробк|ручник|переключ|стояноч/i.test(text);
  if (FRONT_STRUT.test(text) && !REAR.test(text) && !NOT_SPRING.test(text)) return !/\bGAS\s*STRUT|\bBONNET|\bHOOD|\bTRUNK|\bTAIL\s*GATE|\bBOOT\b|\bDOOR|\bLIFTER|упор|газов/i.test(text);
  return false;
}

/** Brake pads (disc brakes; not shoes — drums). */
const PADS = /\b(BRA?KE?D?|BREAK|DIS[CK])\s*PADS?\b|\b(FRONT|REAR|FRT|FR|RR)\s*PADS?\b|\bPADS?\s*(FRONT|REAR|F\s*\/\s*R|SET)\b|^\s*PADS?\s*$|колодк(?!\S*\s+(разъ|провод|фишк|электр|предохран))/i;
const SHOES = /\bSHOES?\b|\bDRUM|барабан/i;
/** Discs replaced (not «DISC PADS», not skimming, not a clutch's). */
const DISCS = /\b(DIS[CK]S?|ROTORS?)\b(?!\s*(BRA?KE\s*)?PADS?)|тормозн\S*\s+диск|диск\S*\s+тормоз|диск\S*\s+передн|диск\S*\s+задн|передн\S*\s+диск|задн\S*\s+диск/i;
const NOT_DISCS = /SKIM|CLUTCH|\bWHEEL\s*DIS|проточк|сцеплен|колесн|литой|литые/i;

/** The axles a line says (none said — `none`). */
function axlesOf(text: string): Axle[] | 'none' {
  if (BOTH_AXLES.test(text)) return ['front', 'rear'];
  const f = FRONT.test(text);
  const r = REAR.test(text);
  if (f && r) return ['front', 'rear'];
  if (r) return ['rear'];
  if (f) return ['front'];
  return 'none';
}

/** New pads on these axles (none — no pads; shoes are not pads). */
export function padsAxles(text: string): Axle[] {
  if (!PADS.test(text) || ONLY_LOOKS.test(text)) return [];
  if (SHOES.test(text) && !/\bPADS?\b|колодк\S*\s+дисков/i.test(text)) return [];
  const a = axlesOf(text);
  return a === 'none' ? ['front'] : a;
}

/** New discs on these axles (`none` — the axle is not said). */
export function discAxles(text: string): Axle[] | 'none' | undefined {
  if (!DISCS.test(text) || NOT_DISCS.test(text) || ONLY_LOOKS.test(text)) return undefined;
  return axlesOf(text);
}

/** The AC's circuit opened (its gas is gone). */
const AC_PARTS =
  /\b(AC|A\/C)\s*(COMPRESSOR|CONDENSER|EVAPORATOR|VALVE|PIPE|HOSE|LINE|DRIER|DRYER|LEAK)|\bCOMPRESSOR\b|\bCONDENSER\b|\bEVAPORATOR|\bEXPANSION\s*VALVE|\bTXV\b|\bRECEIVER\s*(DRIER|DRYER)|\b(DRIER|DRYER)\b|компрессор\S*\s+кондиц|кондиц\S*\s+компрессор|конденсер|конденсатор\S*\s+кондиц|радиатор\S*\s+кондиц|испарител|осушител|(трубк|шланг|клапан)\S*\s+кондиц|утечк\S*\s+(фреон|кондиц)/i;
const NOT_AC = /\bAIR\s*(SUSPENSION|COMPRESSOR|BAG)|\bVACUUM|\bOIL\b|\bFAN\b|\bBLOWER|\bFILTER|\bCLEAN|\bSWITCH|\bSENSOR|\bRELAY|\bFUSE|\bBELT|\bCLUTCH|\bCOIL\b|\bPULLEY|\bBEARING|\bMAGNET|\bHAIR|\bCLOTH|пневмо|вентилятор|фильтр|чистк|датчик|реле|ремень|муфт|шкив|подшипник/i;
export const opensAc = (text: string): boolean => AC_PARTS.test(text) && !NOT_AC.test(text) && !ONLY_LOOKS.test(text);

/** The engine overhauled, in so many words. */
const OVERHAUL =
  /\bOVER\s*-?\s*HAUL\w*\s+(THE\s+|OF\s+|COMPLETE\s+|FULL\s+)*(ENGINE|CYLINDER\s*HEAD)|\b(ENGINE|CYLINDER\s*HEAD)\s+(FULL\s+|COMPLETE\s+|TOP\s+)*(OVER\s*-?\s*HAUL|RE\s*-?\s*BUILD)|\bRE\s*-?\s*BUILD\w*\s+(THE\s+)?ENGINE|(капремонт|капитальн\S*\s+ремонт|переборк\S*)\s+(двигател|двс|мотор)|(ремкомплект|рем\S*\s+комплект)\s+(двигател|двс|мотор)/i;
/** What is inside it: with one of these changed, the head or the block goes to the machine shop. */
const ENGINE_INSIDE =
  /\bPISTONS?\b|\bPISTON\s*RINGS?\b|\b(MAIN|CRANK(\s*SHAFT)?|CON(NECTING)?\s*-?\s*ROD|BIG\s*END|ENGINE)\s*(METAL\s*)?BEARINGS?\b|\bCON(NECTING)?\s*-?\s*RODS?\b|\b(CYLINDER|ENGINE)\s*(LINER|SLEEVE)S?\b|\bVALVE\s*(STEM\s*|OIL\s*)?SEALS?\b|\bVALVE\s*GUIDES?\b|\bENGINE\s*VALVES?\b|\bENGINE\s*(FULL\s*|COMPLETE\s*)?(GASKETS?|SEALS?)\s*(KIT|SET)|\b(FULL|COMPLETE|OVERHAUL)\s*(ENGINE\s*)?(GASKETS?\s*)(KIT|SET)|\bGASKETS?\s*(KIT|SET)\s*(FOR\s*|OF\s*)?ENGINE|\b(CYLINDER\s*)?HEAD\s*GASKETS?\b|\bGASKETS?\s*(OF\s*)?(CYLINDER\s*)HEAD|поршн|коренн\S*\s+вкладыш|шатунн\S*\s+вкладыш|вкладыш\S*\s+(колен|коренн|шатунн)|маслос\S*мн\S*\s+колпач|направляющ\S*\s+клапан|прокладк\S*\s+(гбц|головки)|(комплект|набор)\s+прокладок\s+(двигател|двс|мотор)|гильз\S*\s+(цилиндр|блок)/i;
const NOT_ENGINE =
  /\bBRAKE|\bCALIPER|\bCLUTCH|\bMASTER|\bSLAVE|\bWHEEL|\bGEAR|\bTRANSMISSION|\bSTEERING|\bPUMP|\bCOMPRESSOR|\bTURBO|\bSHOCK|\bCOVER|\bSENSOR|\bPULLEY|\bCRANK\s*SHAFT\s*SEAL|тормоз|суппорт|сцеплен|крышк|датчик|коробк|насос|турбин/i;

/** The line opens the engine: its head or block to the machine shop. */
export function opensEngine(text: string): boolean {
  if (ONLY_LOOKS.test(text)) return false;
  return OVERHAUL.test(text) || (ENGINE_INSIDE.test(text) && !NOT_ENGINE.test(text));
}

/** What the garage's AI said a line needs (`OrderItem.followAi.needs`). */
export type FollowNeed = 'align' | 'skimFront' | 'skimRear' | 'acGas';
export const FOLLOW_NEEDS: FollowNeed[] = ['align', 'skimFront', 'skimRear', 'acGas'];

/** What a line brings: by its words, and the AI's word kept for its name as it is now. */
export interface LineNeeds {
  align: boolean;
  pads: Axle[];
  discs?: Axle[] | 'none';
  ac: boolean;
  /** The engine is opened (v1.107). */
  engine: boolean;
  /** Said by the AI (not by the words). */
  ai?: FollowId[];
}

/** A line that brings nothing and is not looked at: a discount, the labour charge, a service of these rules, the app's own. */
function quiet(i: OrderItem): boolean {
  if (i.kind === 'discount' || i.follow) return true;
  const t = followText(i);
  if (!t.trim() || isLabourCharge(t.trim())) return true;
  return FOLLOW_RULES.some((r) => r.is.test(t));
}

export function lineNeeds(i: OrderItem): LineNeeds {
  const text = followText(i);
  const out: LineNeeds = { align: needsAlignment(text), pads: padsAxles(text), discs: discAxles(text), ac: opensAc(text), engine: opensEngine(text) };
  const said = i.followAi && i.followAi.name === nameOf(i) ? i.followAi.needs : [];
  const ai: FollowId[] = [];
  if (said.includes('align') && !out.align) (out.align = true), ai.push('align');
  for (const [need, axle] of [
    ['skimFront', 'front'],
    ['skimRear', 'rear'],
  ] as const)
    if (said.includes(need) && !out.pads.includes(axle)) {
      out.pads = [...out.pads, axle];
      if (!ai.includes('skim')) ai.push('skim');
    }
  if (said.includes('acGas') && !out.ac) (out.ac = true), ai.push('acGas');
  if (ai.length) out.ai = ai;
  return out;
}

/** A line's name as the AI was asked it (its English, else its Russian — capitals). */
export const nameOf = (i: Pick<OrderItem, 'titleEn' | 'titleRu'>): string => (i.titleEn || i.titleRu || '').trim().toLocaleUpperCase('en');

/** The lines whose words the rules do not know at all — the garage's AI is asked about them (once a name). */
export function followUnknown(items: OrderItem[]): OrderItem[] {
  return liveLines(items).filter((i) => {
    if (quiet(i) || (i.kind !== 'part' && i.kind !== 'labor') || i.followAi?.name === nameOf(i)) return false;
    const t = followText(i);
    if (ONLY_LOOKS.test(t)) return false;
    const n = lineNeeds(i);
    if (n.align || n.pads.length || n.discs || n.ac || n.engine) return false;
    // a work the labour list knows (a wheel bearing, an oil filter, a battery) — known not to need any of these
    return !workOfLine(t.trim());
  });
}

/** One job's lines a service is counted over: the job's (no groups, or its parts — v1.56), or one option's (v1.45). */
export interface FollowScope {
  /** The group a new service goes to (an option's); none — the group of the first line that brings it. */
  group?: string;
  /** Its lines that count (as if they were the job's). */
  lines: OrderItem[];
  /** Every line of it, in any state (a service refused, archived — there all the same). */
  all: OrderItem[];
}

export function followScopes(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, unsorted: OrderItem[]): FollowScope[] {
  // (the lines in the job's order: the first that brings a service names it first)
  const items = [...unsorted].sort(byPosition);
  const groups = groupsOf(order);
  if (groups.length < 2) return [{ lines: liveLines(items), all: items.filter((i) => i.kind !== 'discount') }];
  // (the recommendations and the draft bring none and take none — v1.63, v1.108)
  const apart = new Set(groups.filter((g) => !isWork(g)).map((g) => g.id));
  const inWork = (i: OrderItem) => i.kind !== 'discount' && !apart.has(groupOf(i, groups));
  if (!groupsChoice(order)) {
    // The job's parts (v1.56): one car, one visit — one alignment over every group of work.
    const lines = linesByGroup(order, items).flat();
    return [{ lines: liveLines(lines.filter(inWork)), all: items.filter(inWork) }];
  }
  const by = linesByGroup(order, items);
  return groups
    .map((g, k) => ({ group: g.id, lines: liveLines(by[k] ?? []), all: items.filter((i) => i.kind !== 'discount' && groupOf(i, groups) === g.id) }))
    .filter((s) => !apart.has(s.group));
}

/** A service a scope wants: how many, the lines that bring it (their names), the group it goes to. */
export interface FollowWant {
  id: FollowId;
  qty: number;
  causes: string[];
  group?: string;
  /** Brought only by the AI's word. */
  ai?: boolean;
}

export const causeName = (i: OrderItem) => (i.titleEn || i.titleRu || '').trim().toLocaleUpperCase('en');

/** What a scope wants of each service, by its lines (the owner's switches and the job's «taken off» read). */
export function followWants(scope: FollowScope, opts: { own?: FollowSettings; off?: FollowId[] } = {}): FollowWant[] {
  const lines = scope.lines.filter((i) => !quiet(i));
  const needs = lines.map((i) => ({ i, n: lineNeeds(i) }));
  const out: FollowWant[] = [];
  const on = (id: FollowId) => followOn(id, opts.own) && !opts.off?.includes(id);
  const want = (id: FollowId, qty: number, by: { i: OrderItem; n: LineNeeds }[]) => {
    if (!on(id) || qty <= 0 || !by.length) return;
    const causes = [...new Set(by.map((x) => causeName(x.i)).filter(Boolean))];
    out.push({ id, qty, causes, group: scope.group ?? by[0].i.group, ...(by.every((x) => x.n.ai?.includes(id)) ? { ai: true } : {}) });
  };
  want('align', 1, needs.filter((x) => x.n.align));
  // The discs: two an axle with new pads and old discs.
  const padded = needs.filter((x) => x.n.pads.length);
  const padAxles = new Set(padded.flatMap((x) => x.n.pads));
  const newDiscs = new Set<Axle>();
  for (const x of needs) {
    const d = x.n.discs;
    if (!d) continue;
    if (d !== 'none') d.forEach((a) => newDiscs.add(a));
    // An axle not said: the pads' own (the rear, when only the rear has pads), else the front.
    else newDiscs.add(padAxles.size === 1 && padAxles.has('rear') ? 'rear' : 'front');
  }
  const skimmed = [...padAxles].filter((a) => !newDiscs.has(a));
  want(
    'skim',
    skimmed.length * 2,
    padded.filter((x) => x.n.pads.some((a) => skimmed.includes(a))),
  );
  want('acGas', 1, needs.filter((x) => x.n.ac));
  // v1.107: the engine's parts — or the labour charge the manager himself named so («LABOUR CHARGES: OVERHAUL ENGINE», the parts
  // the customer's own). One named by the app follows its parts: it is not read here.
  const typed = scope.lines.filter((i) => i.kind !== 'discount' && !!i.ownName && isLabourCharge(followText(i).trim()) && OVERHAUL.test(followText(i)));
  want('machine', 1, [...needs.filter((x) => x.n.engine), ...typed.map((i) => ({ i, n: lineNeeds(i) }))]);
  return out;
}

/** The app's own line of a service nobody has touched since: it follows its parts. */
export function untouched(i: OrderItem): boolean {
  const f = i.follow;
  return !!f && i.approvalState === 'draft' && i.unconfirmed !== true && (i.qty || 1) === f.qty && i.unitPriceFils === f.fils && !i.lineOff && !i.mediaIds?.length;
}

/** What to do about a scope's services: add, put the app's own line's count right, take the app's own off. */
export type FollowStep =
  | { do: 'add'; want: FollowWant }
  | { do: 'qty'; id: string; want: FollowWant }
  | { do: 'off'; id: string; item: OrderItem };

export function followSteps(scope: FollowScope, wants: FollowWant[]): FollowStep[] {
  const steps: FollowStep[] = [];
  for (const rule of FOLLOW_RULES) {
    const want = wants.find((w) => w.id === rule.id);
    const own = scope.all.filter((i) => i.follow?.id === rule.id);
    // A line of it the app did not add — typed, refused, archived: the person's; nothing by itself.
    const hand = scope.all.some((i) => !i.follow && rule.is.test(followText(i)));
    if (want) {
      if (hand) continue;
      // The app's own there in any state (refused, dropped) — there; only its untouched one follows the parts.
      if (!own.length) steps.push({ do: 'add', want });
      const mine = own.find(untouched);
      if (mine && ((mine.qty || 1) !== want.qty || mine.follow!.for.join('|') !== want.causes.join('|'))) steps.push({ do: 'qty', id: mine.id, want });
    } else for (const i of own) if (untouched(i)) steps.push({ do: 'off', id: i.id, item: i });
  }
  return steps;
}

/** The rules a line taken off by hand says (the app's own of it, or a service typed): not again on that job. */
export function followOfLine(i: Pick<OrderItem, 'follow' | 'titleEn' | 'titleRu' | 'kind'>): FollowId | undefined {
  if (i.follow) return i.follow.id;
  if (i.kind === 'discount') return undefined;
  const t = followText(i);
  return FOLLOW_RULES.find((r) => r.is.test(t))?.id;
}

/**
 * The service's name as the garage writes it: its history's most usual one (the same words, no side or count — «DISC SKIMMING»,
 * not «FRONT DISC SKIMMING 2 PCS»), else the rule's.
 */
export function followTitle(id: FollowId, history: Pick<HistLine, 'titleEn' | 'titleRu' | 'kind'>[]): string {
  const rule = followRule(id);
  const seen = new Map<string, number>();
  for (const l of history) {
    if (l.kind === 'discount') continue;
    const name = (l.titleEn || '').trim().toLocaleUpperCase('en').replace(/\s+/g, ' ');
    if (!name || name.length > 32 || !rule.is.test(name) || /\d|\bFRONT\b|\bREAR\b|\bLEFT\b|\bRIGHT\b|\bLH\b|\bRH\b|\bPCS\b|\bAND\b|&|\+|,|:/i.test(name) || isLabourCharge(name)) continue;
    seen.set(name, (seen.get(name) ?? 0) + 1);
  }
  const best = [...seen].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0];
  return best && best[1] >= 1 ? best[0] : rule.titleEn;
}

/** A service's price by the history (a rule with no price of its own): as v1.73 — the nearest car, the newest in its circle. */
export interface FollowPrice {
  fils: number;
  gross?: number;
  rate?: number;
  from: ServiceFrom;
  at: string;
  car?: string;
  orderId: string;
}
const RANK: Record<ServiceFrom, number> = { car: 5, fleet: 4, model: 3, customer: 2, kind: 1 };
/** As old as a service's price is still put (v1.73 `STALE_DAYS`). */
const STALE_DAYS = 548;

export function followHistPrice(id: FollowId, lines: HistLine[], jobs: Map<string, HistJob>, ctx: PriceContext, today: string = dubaiDate()): FollowPrice | undefined {
  const rule = followRule(id);
  let best: FollowPrice | undefined;
  for (const l of lines) {
    if (l.kind === 'discount' || !(l.unitPriceFils > 0) || l.approvalState === 'declined' || l.approvalState === 'cancelled' || !l.createdAt) continue;
    if (ctx.orderId && l.orderId === ctx.orderId) continue;
    const t = ` ${[l.titleEn, l.titleRu].filter(Boolean).join(' ')} `.toLocaleUpperCase('en');
    if (!rule.is.test(t) || isLabourCharge(t.trim())) continue;
    const job = jobs.get(l.orderId);
    const from = serviceCircle(job, ctx);
    if (!from) continue;
    const at = dubaiDate(l.createdAt);
    if (daysBetween(at, today) > STALE_DAYS) continue;
    if (best && (RANK[from] < RANK[best.from] || (RANK[from] === RANK[best.from] && at <= best.at))) continue;
    best = {
      fils: l.unitPriceFils,
      ...(l.unitGrossFils !== undefined ? { gross: l.unitGrossFils } : {}),
      ...(l.vatRateBp !== undefined ? { rate: l.vatRateBp } : {}),
      from,
      at,
      ...(from !== 'car' && (job?.model || job?.make) ? { car: (job!.model || job!.make)!.trim() } : {}),
      orderId: l.orderId,
    };
  }
  return best;
}
