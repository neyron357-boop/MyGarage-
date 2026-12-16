import { nameCount } from './sides';
import { matchPartName } from './partsVocab';
import { vehicleTypeOf } from './vehicleType';
import { fromNet, netFromGross } from './vat';
import type { VehicleType } from './types';

/*
 * The garage's labour price list (v1.66, the owner 10/12: «сделать аудит прямо на сервере, анализировать все существующие
 * данные, инвойсы… разработать прайс лист оплаты труда за что сколько… и умную вставку цен в оплаты труда»; v1.85, the owner 16/12:
 * «очень глубоко изучить цены за оплаты труда… в зависимости от авто… чтобы приложение само вставляло умные цены, которых редко
 * потом пришлось бы менять… по каким признакам колеблется цена»).
 *
 * v1.85 — read again off every labour charge on the garage's server (16/12/2026: 213 of them, 178 jobs whose works the list knows):
 * what moves the garage's price, in this order —
 *  1. what is done, and how many of it;
 *  2. what is already taken apart for another work of the job (`takes`): the belt comes off with the tensioner, the gear oil with the
 *     clutch, the hoses and the fan with the radiator — the garage adds next to nothing for them (the list before v1.85 added 60 %);
 *  3. the kind of car: a sedan · an SUV, pickup or van · a truck or bus · a premium car. A truck and a premium car are far apart (the
 *     dashboard off for an evaporator — twice as much on a premium car), they were one kind before;
 *  4. a whole figure: 100, 150, 200… in 50s, never under 100.
 * A company or a private customer, the month, the customer — nothing to be seen. The result on those jobs: the garage's own figure to
 * the dirham in 43 %, within 50 AED in 69 %, within a fifth in 73 % — as often as the garage itself charges the same twice for the same
 * work on the same kind of car (40 %, 74 %, 68 %): there is nothing more to be had out of them. The list of v1.66 on the jobs it could
 * price — 23 %, 55 %, 54 %.
 *
 * Each work is known by the words of the part line it goes with (English as the garage types them, its spelling mistakes too, Russian
 * stems, the dictionary's English for a Russian name); one line naming two works («WHEEL BEARINGS & SHOCK ABSORBERS») is both.
 * How a job's labour is put together (`listPrice`):
 *  - a work by the piece (a shock absorber, a wheel bearing, a link rod) — the first piece its price, each next one `more` of it;
 *  - a work another one of the job takes with it (`takes`) — `LABOUR_RULES.taken` of its price;
 *  - works of one place of the car (`zone`: the front suspension, the AC, the cooling, the belt drive…) share the taking apart — the
 *    dearest whole, each other one `LABOUR_RULES.zone` of its price; works of another place — `LABOUR_RULES.place`;
 *  - things fitted with no labour of their own (`free`: a battery, tyres, wiper blades, fluids, filters, bulbs, bolts) — nothing; a job
 *    of them only has no labour charge (the garage's 24 battery jobs have none, nor 21 of 23 with a bulb or a cabin filter only);
 *  - a big job (several works) is not charged in full past `bulkFrom`: each further dirham of the list is `bulkShare` of one.
 * The owner changes any price («Настройки → Оплата труда», `Settings.labourRates`); the garage's newest jobs move one by themselves
 * (domain/labourLearn.ts: the last two of a work agree); the app's labour charge follows (services/labourLine.ts). Parts the list does
 * not know are priced by the garage's history or its AI (domain/labourPrice.ts, services/labourAi.ts).
 */

export type LabourClass = 'car' | 'suv' | 'big' | 'premium';
/** `car` a sedan, hatchback, small crossover · `suv` an SUV, pickup, MPV, van · `big` a truck, bus · `premium` Mercedes, BMW, Lexus… */
export const LABOUR_CLASSES: LabourClass[] = ['car', 'suv', 'big', 'premium'];

/** A work's price for the four kinds of car (net fils), in `LABOUR_CLASSES`' order. */
export type LabourRow = [number, number, number, number];

/** The groups of the price list, in its order. */
export type LabourGroup = 'brakes' | 'suspension' | 'steering' | 'engine' | 'cooling' | 'ac' | 'transmission' | 'electrical' | 'body' | 'small';
export const LABOUR_GROUPS: LabourGroup[] = ['brakes', 'suspension', 'steering', 'engine', 'cooling', 'ac', 'transmission', 'electrical', 'body', 'small'];

export interface LabourWork {
  id: string;
  group: LabourGroup;
  /** Works of one place of the car share the taking apart; none — a work on its own. */
  zone?: string;
  /** The words of a part line that say it (upper case, Russian stems too). */
  words: RegExp;
  /** …unless they say this. */
  not?: RegExp;
  /** `piece` — each piece counts (the count is the line's quantity or what its name says: «LEFT & RIGHT»); `job` — once. */
  per: 'piece' | 'job';
  /** Net fils: a car · an SUV, pickup or van · a truck or bus · a premium car — one piece, or the work. */
  rates: LabourRow;
  /** Each further piece: this share of one (default `LABOUR_RULES.more`). */
  more?: number;
  /** Pieces counted at most. */
  max?: number;
  /** `job` works of a set (spark plugs): the price is for so many; more of them (a V6, a V8) — a third more. */
  set?: number;
  /** The works already half done once this one is (v1.85): the belt with the tensioner, the hoses with the radiator. */
  takes?: string[];
  /** Fitted with no labour of its own (a battery, a tyre, a fluid). */
  free?: boolean;
  /**
   * Free beside a work (a bolt, a clip, a gasket, a valve, a plug that goes with it); on its own the list does not know it —
   * an «EGR VALVE» or a «GLOW PLUG» alone is a work the history prices.
   */
  along?: boolean;
  /** Not on the price list's screen (a service typed as a part). */
  hidden?: boolean;
}

/** How the works of a job are put together. */
export interface LabourRules {
  /** Each further piece of a work (the second wheel bearing, shock absorber, link rod), unless the work says its own. */
  more: number;
  /** Each further work of one place of the car: the taking apart is shared. */
  zone: number;
  /** The works of another place of the car than the dearest one's: the car is in and up already. */
  place: number;
  /** A work another one takes with it (`LabourWork.takes`). */
  taken: number;
  /** Past this much of the list (fils) a job of several works is big… */
  bulkFrom: number;
  /** …and each further dirham of the list counts this much. */
  bulkShare: number;
  /** The garage's least labour charge (fils): under 100 AED — three jobs of two hundred. */
  least: number;
}
export const LABOUR_RULES: LabourRules = { more: 0.75, zone: 0.6, place: 0.8, taken: 0.15, bulkFrom: 50_000, bulkShare: 0.6, least: 10_000 };
/** A dearer work takes another with it only when it is not much cheaper than that one (a work of 100 does not swallow one of 400). */
const TAKER = 0.8;

const A = (car: number, suv: number, big: number, premium: number): LabourRow => [car * 100, suv * 100, big * 100, premium * 100];

/**
 * The works, in the order a line is matched (the first that says it): the narrower before the wider — a shock absorber's
 * mount before the shock absorber, the rear one before any; a seal of the axle before the axle.
 */
export const LABOUR_WORKS: LabourWork[] = [
  { id: 'flush', group: 'cooling', zone: 'cool', per: 'job', rates: A(100, 100, 150, 150), words: /\bLIQUI\s*MOLI?Y?\b|\b(RADIATOR|COOLANT|COOLING)\s*(SYSTEM\s*)?(CLEAN|FLUSH|FLASH)|\bFLUSHING\s*WITH\s*COOLANT|промывк\S*\s+(радиатор|систем)/i, not: /ENGINE|OIL|5W|10W/i },
  // A service typed as a part (a wash, skimming, a repair, painting): its own price is its work — no labour of its own.
  {
    id: 'service',
    group: 'small',
    per: 'job',
    rates: A(0, 0, 0, 0),
    free: true,
    hidden: true,
    words: /WASH\b|\bWASH|\bSKIM|\bALIGN|\bAL+IGH?N?MENT|\bALINMENT|\bBALANCING|\bREC[OE]+V+E?RY|\bFLASH|\bCLEAN\b|\bPUNCTURE|\bREPAIR|\bDIAGNOS|\bSCAN+ING|\bCLEANING|\bPAINT|\bDENT|\bPOLISH|\bDETAILING|\bCALIBRAT|\bPASSING|\bDELIVERY|\bFLUSH|\bFLASHING|\bCHANGE\s*OIL|\bOIL\s*CHANGE|\bSERVICES?\b|мойк|проточк|развал|эвакуат|ремонт|диагност|покраск|промывк/i,
  },
  // ---- brakes ----
  { id: 'padsRear', group: 'brakes', zone: 'brakes', per: 'job', rates: A(150, 200, 250, 250), takes: ['brakeFluid'], words: /\bREAR\b.*\b(BRA?KE?D?|BREAK)\s*PADS?\b|\bBRAKE\s*SHOES?\b|\bREAR\s*PADS?\b|задн\S*\s+(тормозн\S*\s+)?колодк|колодк\S*\s+задн/i },
  { id: 'padsFront', group: 'brakes', zone: 'brakes', per: 'job', rates: A(150, 200, 250, 250), takes: ['brakeFluid'], words: /\b(BRA?KE?D?|BREAK)\s*PADS?\b|\bFRONT\s*PADS?\b|\bFRONT\s*BRAKE\b(?!\s*(DIS[CK]|FLUID|PIPE|HOSE|CLEAN|CALIPER|LIGHT))|колодк/i },
  { id: 'discs', group: 'brakes', zone: 'brakes', per: 'job', rates: A(100, 150, 200, 200), words: /\b(BRAKE\s*)?DIS[CK]S?\b|\bROTORS?\b|тормозн\S*\s+диск|диск\S*\s+тормоз/i, not: /SKIM|CLUTCH|проточк/i },
  { id: 'caliper', group: 'brakes', zone: 'brakes', per: 'piece', rates: A(150, 175, 250, 250), takes: ['brakeFluid'], words: /\bCALIPER|суппорт/i },
  { id: 'brakePipe', group: 'brakes', zone: 'brakes', per: 'piece', rates: A(100, 150, 200, 200), more: 0.5, max: 4, words: /\bBRAKE\s*(PIPE|HOSE|LINE)|тормозн\S*\s+(шланг|трубк)/i },
  { id: 'abs', group: 'brakes', zone: 'brakes', per: 'job', rates: A(200, 250, 300, 400), words: /\bABS\b|блок\S*\s+абс|\bBRAKE\s*(BOOSTER|MASTER)/i, not: /SENSOR|датчик/i },
  { id: 'brakeFluid', group: 'brakes', zone: 'brakes', per: 'job', rates: A(75, 75, 100, 100), words: /\bBRAKE\s*(FLUID|OIL)\b|\bDOT\s*[34]\b|тормозн\S*\s+жидк/i },
  // ---- suspension, wheels, axles ----
  { id: 'shockMount', group: 'suspension', zone: 'front', per: 'piece', rates: A(50, 60, 80, 80), max: 4, words: /\bSHOCK\S*(\s*ABSORBERS?)?\s*MOUNT|\bSTRUT\s*MOUNT|\bTOP\s*MOUNT|опор\S*\s+(амортизатор|стойк)|чашк/i },
  { id: 'shockRear', group: 'suspension', zone: 'rear', per: 'piece', rates: A(100, 125, 150, 150), max: 4, words: /\bREAR\b.*\b(SHOCK|STRUT)|задн\S*\s+(амортизатор|стойк)|амортизатор\S*\s+задн/i, not: /MOUNT/i },
  { id: 'shock', group: 'suspension', zone: 'front', per: 'piece', rates: A(100, 125, 175, 200), max: 4, takes: ['shockMount'], words: /\bSHOCK|\bSTRUT\b|амортизатор|стойк[аи]?(?!\s+стабил)/i, not: /MOUNT|стабил/i },
  { id: 'airSusp', group: 'suspension', zone: 'air', per: 'piece', rates: A(250, 300, 300, 300), max: 4, words: /\bAIR\s*(SUSPENSION|SPRING|BAG|STRUT)|\bBALL?OON\b|\bBALLON\b|пневмо/i },
  { id: 'linkRod', group: 'suspension', zone: 'front', per: 'piece', rates: A(50, 60, 75, 75), max: 4, words: /\bLINK\s*RODS?\b|\bSTABILI[SZ]ER\s*LINK|\bSWAY\s*BAR\s*LINK|стойк\S*\s+стабил|тяг\S*\s+стабил/i },
  { id: 'armBush', group: 'suspension', zone: 'front', per: 'piece', rates: A(60, 75, 100, 100), max: 4, words: /\bBUSH(ES|ING|INGS)?\b|\bD\s*BUSH|сайлентблок|втулк/i },
  { id: 'ballJoint', group: 'suspension', zone: 'front', per: 'piece', rates: A(100, 125, 175, 175), max: 4, words: /\bBALL\s*JOINT|шаров/i, not: /\bARMS?\s*(COMPLETE|ASS)/i },
  { id: 'lowerArm', group: 'suspension', zone: 'front', per: 'piece', rates: A(120, 150, 200, 200), max: 4, words: /\bLOW(ER)?\s*(CONTROL\s*)?ARMS?\b|\bCONTROL\s*ARMS?\b|\bTRACK\s*CONTROL|нижн\S*\s+рычаг|рычаг/i, not: /BALL\s*JOINT(?!.*COMPLETE)|BUSH|сайлент|втулк/i },
  { id: 'upperArm', group: 'suspension', zone: 'front', per: 'piece', rates: A(120, 150, 200, 200), max: 4, words: /\bUPPER\s*ARMS?\b|верхн\S*\s+рычаг/i, not: /BUSH|сайлент|втулк/i },
  { id: 'bumpStop', group: 'suspension', zone: 'front', per: 'piece', rates: A(60, 75, 100, 100), max: 4, words: /\bBUMP\s*STOP|отбойник/i },
  { id: 'spring', group: 'suspension', zone: 'rear', per: 'piece', rates: A(150, 150, 200, 250), max: 4, words: /\b(COIL|LEAF|LIP)\s*SPRINGS?\b|\bSPRINGS?\b|пружин|рессор/i, not: /CLOCK|AIR/i },
  { id: 'axleSeal', group: 'suspension', zone: 'rear', per: 'piece', rates: A(150, 175, 250, 250), max: 2, words: /\bAXLE\s*SEAL|\bDIFF?E?R?E?N?TIAL\s*.*SEAL|\bDEFE?R?E?N?TIAL\s*.*SEAL|\bSHAFT\s*SEAL|сальник\S*\s+(полуос|привод|моста)/i },
  { id: 'axleBoot', group: 'suspension', zone: 'front', per: 'piece', rates: A(125, 150, 250, 250), max: 4, words: /\bAXLE\s*(INNER\s*|OUTER\s*)?BOOT|\bCV\s*BOOT|\bBOOT\s*(INNER|OUTER)|пыльник\S*\s+(шрус|привод)/i },
  { id: 'axle', group: 'suspension', zone: 'front', per: 'piece', rates: A(150, 200, 250, 250), max: 2, words: /\bAXLES?\b|\bDRIVE\s*SHAFT|\bCV\s*(JOINT|AXLE)|шрус|привод|полуос/i, not: /BOOT|SEAL|REPAIR|пыльник|сальник/i },
  { id: 'wheelBearingRear', group: 'suspension', zone: 'rear', per: 'piece', rates: A(125, 175, 250, 250), max: 2, words: /\bREAR\b.*\b((WHEEL|HUB)\s*)?BEARING|\bREAR\b.*\bWHEEL\s*HUB|задн\S*\s+(ступичн\S*\s+)?подшипник|подшипник\S*\s+задн/i },
  { id: 'wheelBearing', group: 'suspension', zone: 'front', per: 'piece', rates: A(125, 175, 250, 250), max: 2, words: /\b(WHEEL|HUB)\s*BEARING|\bHUB\s*ASS|\bWHEEL\s*HUB|\bFRONT\s*BEARING|ступиц|ступичн|подшипник\S*\s+(передн|ступ)|передн\S*\s+подшипник/i },
  // ---- steering ----
  { id: 'tieRod', group: 'steering', zone: 'front', per: 'piece', rates: A(60, 75, 150, 125), max: 4, words: /\bTIE\s*ROD|\bTIRE\s*ROD|\bRACK\s*END|\bDRAG?E?\s*LINK|\bSTEERING\s*(LINK|ROD)|рулев\S*\s+(наконечник|тяг)|наконечник/i },
  { id: 'steerBoot', group: 'steering', zone: 'front', per: 'piece', rates: A(75, 100, 125, 125), max: 2, words: /\bSTEERING\s*BOOT|\bRACK\s*BOOT|пыльник\S*\s+(рейк|рул)/i },
  { id: 'steerRack', group: 'steering', zone: 'steer', per: 'job', rates: A(350, 450, 600, 700), takes: ['steerPipe', 'tieRod', 'steerBoot'], words: /\bSTEERING\s*(BOX|RACK|ROCK|GEAR)|\bRACK\s*AND\s*PINION|рулев\S*\s+(рейк|редуктор)/i },
  { id: 'steerPump', group: 'steering', zone: 'steer', per: 'job', rates: A(250, 350, 450, 450), takes: ['steerPipe'], words: /\b(POWER\s*)?STEERING\s*PUMP|насос\S*\s+(гур|гидроусил)/i },
  { id: 'steerPipe', group: 'steering', zone: 'steer', per: 'piece', rates: A(100, 150, 200, 200), more: 0.5, max: 3, words: /\bSTEERING\s*(PIPE|HOSE)|\bPOWER\s*STEERING\s*(PIPE|HOSE)|шланг\S*\s+гур|трубк\S*\s+гур/i },
  { id: 'clockSpring', group: 'steering', zone: 'dash', per: 'job', rates: A(100, 125, 150, 200), words: /\bCLOCK\s*SPRING|\bSPIRAL\s*CABLE|улитк|шлейф\S*\s+руля/i },
  // ---- engine ----
  { id: 'engineMount', group: 'engine', zone: 'mounts', per: 'piece', rates: A(100, 120, 150, 200), more: 1, max: 4, words: /\bENGINE\s*((&|AND)\s*GEAR\s*)?MOUNT|опор\S*\s+(двигател|двс)|подушк\S*\s+(двигател|двс)/i },
  { id: 'gearMount', group: 'engine', zone: 'mounts', per: 'piece', rates: A(100, 120, 150, 200), more: 1, max: 2, words: /\b(GEAR|GEARBOX|TRANSMISSION)\s*MOUNT|опор\S*\s+(кпп|коробк)|подушк\S*\s+(кпп|коробк)/i },
  { id: 'timingBelt', group: 'engine', zone: 'belt', per: 'job', rates: A(550, 600, 800, 1000), takes: ['waterPump', 'tensioner', 'belt', 'oilSeal'], words: /\bTIMING\s*(BELT|CHAIN|KIT)|грм/i },
  { id: 'waterPump', group: 'engine', zone: 'belt', per: 'job', rates: A(300, 350, 450, 600), takes: ['belt', 'tensioner', 'thermostat', 'radHose'], words: /\bWATER\s*PUMP|помп|водян\S*\s+насос/i },
  { id: 'tensioner', group: 'engine', zone: 'belt', per: 'piece', rates: A(150, 150, 200, 250), more: 0.5, max: 3, takes: ['belt'], words: /\bTENSIONER|\bPULLEY|\bPULLY|\bIDLER|натяжител|ролик/i },
  { id: 'belt', group: 'engine', zone: 'belt', per: 'job', rates: A(150, 150, 150, 200), words: /\bBELTS?\b|ремень|ремня/i, not: /TIMING|SEAT|грм/i },
  { id: 'alternator', group: 'electrical', zone: 'belt', per: 'job', rates: A(200, 200, 250, 250), words: /\bALTERN?ATOR|\bALTERNETOR|\bDYNAMO|генератор/i },
  { id: 'plugs', group: 'engine', zone: 'top', per: 'job', rates: A(150, 150, 200, 200), set: 4, takes: ['coil'], words: /\bSPARK\s*PLUGS?\b|\bSPARKPLUGS?\b|\bPLUGS?\b.*\bSPARK|свеч/i, not: /SEAL|CLEAN|GLOW|накал/i },
  { id: 'coil', group: 'engine', zone: 'top', per: 'job', rates: A(100, 100, 150, 150), words: /\bIGNITION\s*COILS?\b|\bCOILS?\b|катушк/i },
  { id: 'valveCover', group: 'engine', zone: 'top', per: 'job', rates: A(200, 200, 250, 350), words: /\bVALVE\s*COVER|\bTAPPET\s*(GASKET|COVER)|\bROCKER\s*COVER|\bHEAD\s*COVER|клапанн\S*\s+крышк/i, not: /SENSOR/i },
  { id: 'sensor', group: 'engine', zone: 'top', per: 'piece', rates: A(100, 100, 125, 150), more: 0.5, max: 4, words: /\bSENSOR|\bMAF\b|\bMAP\b|\bO2\b|датчик/i, not: /CLEAN|TIRE|TYRE|TPMS|PARKING|RUBBER|SEAL/i },
  { id: 'throttle', group: 'engine', zone: 'top', per: 'job', rates: A(200, 250, 250, 300), words: /\bTH?RO?T+LE\s*BODY|дроссел/i, not: /CLEAN/i },
  { id: 'injector', group: 'engine', zone: 'top', per: 'job', rates: A(250, 300, 400, 500), words: /\bINJECTORS?\b|форсунк/i, not: /CLEAN/i },
  { id: 'fuelPump', group: 'engine', per: 'job', rates: A(300, 300, 450, 500), words: /\bFUEL\s*PUMP|топливн\S*\s+насос|бензонасос/i },
  { id: 'starter', group: 'electrical', per: 'job', rates: A(200, 250, 350, 350), words: /\bSTARTER\b|\bSELF\s*MOTOR|стартер/i },
  { id: 'oilPan', group: 'engine', zone: 'bottom', per: 'job', rates: A(150, 200, 250, 350), words: /\bOIL\s*PAN\b|\bSUMP\b|поддон/i, not: /BOLT|GEAR|TRANSMISSION|болт|пробк/i },
  { id: 'crankSeal', group: 'engine', zone: 'bottom', per: 'job', rates: A(400, 450, 600, 700), words: /\b(MAIN|CRANK\S*)\s*(MAIN\s*)?SEAL\b|сальник\S*\s+колен/i },
  { id: 'oilSeal', group: 'engine', zone: 'bottom', per: 'piece', rates: A(150, 150, 200, 200), more: 0.5, max: 3, words: /\b(MAIN|CRANK\S*|CAM\S*|OIL|VTEC|V-TECH|TIMING)\s*(SEAL|RING)\b|\bCAMSHAFT\s*RING|сальник\S*\s+(колен|распред|двигател)/i },
  { id: 'oilCooler', group: 'engine', zone: 'cool', per: 'job', rates: A(400, 400, 500, 600), words: /\b(ENGINE\s*)?OIL\s*COOLER|\bENGINE\s*COOLER|теплообменник|масл\S*\s+радиатор/i, not: /TRANSMISSION|GEAR/i },
  { id: 'headGasket', group: 'engine', zone: 'engine', per: 'job', rates: A(700, 900, 1400, 2000), takes: ['plugs', 'coil', 'valveCover', 'sensor', 'throttle', 'thermostat', 'radHose', 'timingBelt', 'belt', 'tensioner'], words: /\bHEAD\s*GASKET|\bCYLINDER\s*HEAD|\bHEAD\s*VALVE|\bVALVE\s*SEALS?\b|прокладк\S*\s+(гбц|головк)|гбц/i },
  { id: 'overhaul', group: 'engine', zone: 'engine', per: 'job', rates: A(2000, 2500, 3500, 4500), takes: ['plugs', 'coil', 'valveCover', 'sensor', 'throttle', 'belt', 'tensioner', 'oilSeal', 'crankSeal', 'oilPan', 'waterPump', 'timingBelt', 'headGasket', 'thermostat', 'radHose', 'oilCooler', 'engineMount'], words: /\bPISTON|\bCONNECTING\s*ROD|\bENGINE\s*(KIT|OVERHAUL)|\bOVERHAUL\b|\bCRANK\S*\s*BEARING|\bCON\s*ROD|поршн|вкладыш|капремонт|капитальн/i, not: /GEAR|TRANSMISSION|коробк|кпп/i },
  { id: 'engineSwap', group: 'engine', zone: 'engine', per: 'job', rates: A(1200, 1500, 2000, 2500), takes: ['plugs', 'coil', 'valveCover', 'sensor', 'throttle', 'belt', 'tensioner', 'alternator', 'starter', 'fan', 'radiator', 'radHose', 'pipe', 'thermostat', 'coolantTank', 'gearOil', 'gearFilter', 'engineMount', 'gearMount', 'oilSeal', 'crankSeal', 'oilPan', 'waterPump', 'flush', 'clutch'], words: /\b(COMPLETE\s*)?ENGINE\s*(USED|NEW|ASSY|ASSEMBLY|COMPLETE)\b|\bCOMPLETE\s*ENGINE\b|\bENGINE\s*REPLACEMENT|двигател\S*\s+(в\s+сборе|контрактн|б\/у)/i },
  // ---- cooling ----
  { id: 'radiator', group: 'cooling', zone: 'cool', per: 'job', rates: A(250, 275, 350, 600), takes: ['fan', 'radHose', 'pipe', 'thermostat', 'coolantTank', 'flush'], words: /\bRADIATOR\b(?!\s*(HOSE|PIPE|CAP|BOTTLE|TANK|FAN|CLEANER|FLASH|FLUSH|COOLER))|радиатор(?!\S*\s+(кондиц|печк))/i, not: /TRANSMISSION|GEAR|OIL\s*COOLER|масл/i },
  { id: 'fan', group: 'cooling', zone: 'cool', per: 'piece', rates: A(200, 250, 300, 400), more: 0.4, max: 2, words: /\bFAN\s*MOTOR|\bRADIATOR\s*FAN|\bCONDENSER\s*FAN|\bCHILLER\s*FAN|\bCOOLING\s*FAN|\bFAN\s*ASS|вентилятор/i, not: /BLOWER|AC\s*FAN|печк/i },
  { id: 'thermostat', group: 'cooling', zone: 'cool', per: 'job', rates: A(100, 125, 150, 200), words: /\bTHERMOSTAT|термостат/i },
  { id: 'radHose', group: 'cooling', zone: 'cool', per: 'piece', rates: A(150, 175, 200, 300), more: 0.5, max: 3, words: /\b(RADIATOR|WATER|COOLANT|LOWER|UPPER|HEATER)\s*(HOSE|PIPE)|\bWATER\s*OUTLET|\bHOSE\b|патрубок|патрубк/i, not: /\bAC\b|STEERING|BRAKE|VACUUM|AIR\s*CON|CLAMP|CLIP|гур|тормоз|хомут/i },
  { id: 'coolantTank', group: 'cooling', zone: 'cool', per: 'job', rates: A(75, 75, 125, 150), words: /\b(RADIATOR|COOLANT|RESERVOIR|EXPANSION)\s*(BOTTLE|TANK)|\bRESERVOIR\b|\bWATER\s*TANK\b|расширительн\S*\s+бач/i, not: /WIPER|WASHER/i },
  // ---- AC ----
  { id: 'acEvaporator', group: 'ac', zone: 'dash', per: 'job', rates: A(750, 900, 650, 1300), takes: ['acBlower', 'acValve'], words: /\bEVAPORATOR|испарител/i },
  { id: 'acBlower', group: 'ac', zone: 'dash', per: 'piece', rates: A(150, 175, 300, 250), more: 0.25, max: 2, words: /\bBLOWER|\bAC\s*B\s*LOWER|\bAC\s*FAN\s*MOTOR|\bHEATER\s*(FAN|MOTOR)|мотор\S*\s+печк|вентилятор\S*\s+печк/i },
  { id: 'acCompressor', group: 'ac', zone: 'ac', per: 'job', rates: A(200, 250, 400, 650), words: /\bCOMPRE?R?S+OR\b|компрессор/i, not: /OIL|VACUUM|масл/i },
  { id: 'acCondenser', group: 'ac', zone: 'ac', per: 'job', rates: A(250, 225, 300, 450), words: /\bCONDENSER\b|конденсер|радиатор\S*\s+кондиц/i, not: /FAN/i },
  { id: 'acValve', group: 'ac', zone: 'ac', per: 'job', rates: A(75, 75, 100, 150), words: /\bEXPANSION\s*VALVE|\bAC\s*VALVE|\bTXV\b|расширительн\S*\s+клапан|клапан\S*\s+кондиц/i },
  { id: 'acDrier', group: 'ac', zone: 'ac', per: 'job', rates: A(60, 60, 75, 100), words: /\bDRIER|\bDRYER|\bRECEIVER|осушител/i },
  { id: 'acPipe', group: 'ac', zone: 'ac', per: 'piece', rates: A(125, 125, 200, 200), more: 0.5, max: 3, words: /\b(AC|A\/C)\s*(PIPE|HOSE|LINE)|трубк\S*\s+кондиц|шланг\S*\s+кондиц/i, not: /O\s*-?RING|ORING|VACUUM|CLEAN/i },
  // ---- transmission, clutch, drive ----
  { id: 'gearbox', group: 'transmission', zone: 'gear', per: 'job', rates: A(1000, 1200, 1600, 2500), takes: ['gearOil', 'gearFilter', 'gearMount', 'clutch', 'crankSeal', 'axleSeal', 'transCooler'], words: /\b(GEAR|GEARBOX|TRANSMISSION)\s*(USED|NEW|REPLACEMENT|ASSY|ASSEMBLY|OVERHAUL\S*|REPAIR)|\bGEAR\s*BOX\b|\bGEARBOX\b|коробк\S*\s+(в\s+сборе|контрактн|б\/у)|ремонт\S*\s+(кпп|коробк)/i },
  { id: 'transCooler', group: 'transmission', zone: 'gear', per: 'job', rates: A(250, 300, 300, 400), words: /\bTRANSMISSION\s*(OIL\s*)?(COOLER|RADIATOR)|\bGEAR\s*(OIL\s*)?COOLER|радиатор\S*\s+(кпп|коробк)/i },
  { id: 'gearFilter', group: 'transmission', zone: 'gear', per: 'job', rates: A(150, 150, 200, 200), words: /\b(GEAR|TRANSMISSION|ATF|CVT)\s*FILTER|\bPAN\s*GEAR|\b(GEAR|TRANSMISSION)\s*(OIL\s*)?PAN|фильтр\S*\s+(кпп|коробк|акпп)/i },
  { id: 'diffOil', group: 'transmission', zone: 'gear', per: 'job', rates: A(75, 100, 100, 150), words: /\b(DIFF?E?R?E?N?TIAL|DEFE?R?E?N?TIAL|TRANSFER(\s*CASE)?)\b.*\bOIL|масл\S*.*(мост|редуктор|раздатк)/i, not: /SEAL|COOLER/i },
  { id: 'gearOil', group: 'transmission', zone: 'gear', per: 'job', rates: A(150, 200, 250, 250), takes: ['gearFilter'], words: /\bGEAR\s*OIL|\bATF\b|\bCVT\s*(OIL|FLUID)|\bTRANSMISSION\s*(OIL|FLUID)|\bMATIC\b|масл\S*\s+(в\s+)?(кпп|коробк|акпп)/i, not: /FILTER|COOLER|фильтр/i },
  { id: 'differential', group: 'transmission', zone: 'drive', per: 'job', rates: A(400, 550, 700, 800), takes: ['gearOil', 'axleSeal'], words: /\bDIFF?E?R?E?N?TIAL\b|\bDEFE?R?E?N?TIAL\b|\bTRANSFER\s*CASE|дифференциал|редуктор\S*\s+моста|раздатк/i, not: /OIL|SEAL|масл|сальник/i },
  { id: 'clutch', group: 'transmission', zone: 'gear', per: 'job', rates: A(500, 600, 800, 1200), takes: ['gearOil', 'diffOil', 'gearMount', 'crankSeal', 'oilSeal'], words: /\bCLUTCH\s*(FULL\s*SET|SET|KIT|PLATE|DISC|COVER)|\bFULL\s*SET\s*CLUTCH|\bCLUTHC|\bFLYWHEEL|\bPRESSURE\s*PLATE|\bRELEASE\s*BEARING|сцеплени|маховик/i, not: /CYLINDER|MASTER|SLAVE|цилиндр/i },
  { id: 'clutchCyl', group: 'transmission', zone: 'gear', per: 'piece', rates: A(150, 200, 250, 300), max: 3, takes: ['brakeFluid'], words: /\bCLUTCH\s*(CYLINDER|MASTER|SLAVE|PUMP)|\bDUMPER\s*ASSY\s*CLUTCH|цилиндр\S*\s+сцеплен/i },
  // ---- electrical ----
  { id: 'lamp', group: 'electrical', per: 'piece', rates: A(75, 100, 100, 150), max: 4, words: /\b(HEAD|TAIL|STOP|FOG|PARKING|REVERSE|SIDE|BRAKE)\s*(LIGHT|LAMP)S?\b|\bSTOPLIGHT|\bHEADLIGHT|\bTAILLIGHT|\bHEADLAMP|фар|фонар/i, not: /BULB|CLEAN|RESTOR|ламп/i },
  { id: 'wiperMotor', group: 'electrical', per: 'job', rates: A(100, 100, 150, 200), words: /\bWIPER\s*MOTOR|мотор\S*\s+дворник|трапеци/i },
  { id: 'horn', group: 'electrical', per: 'job', rates: A(75, 100, 200, 150), words: /\bHORN\b|сигнал/i },
  { id: 'door', group: 'body', zone: 'door', per: 'piece', rates: A(150, 150, 200, 250), more: 0.75, max: 4, words: /\bDOOR\s*(LOCK|HANDLE|ACTUATOR)|\bWINDOW\s*(MOTOR|REGULATOR|LIFTER)|\bPOWER\s*WINDOW|замок\S*\s+двер|стеклоподъ|ручк\S*\s+двер/i },
  { id: 'mirror', group: 'body', per: 'piece', rates: A(50, 75, 100, 150), max: 2, words: /\bSIDE\s*MIRROR|\bMIRROR\b|зеркал/i, not: /COVER/i },
  { id: 'bumper', group: 'body', per: 'piece', rates: A(100, 150, 200, 250), max: 2, words: /\bBUMPER\b|бампер/i, not: /PAINT|DENT|BUMP\s*STOP/i },
  { id: 'fenderLiner', group: 'body', per: 'piece', rates: A(50, 50, 75, 100), max: 4, words: /\bFENDER\s*LINER|\bSPLASH\s*SHIELD|подкрылок/i },
  // ---- small: what a job's fitting costs little or nothing ----
  { id: 'filter', group: 'small', per: 'job', rates: A(0, 0, 0, 0), free: true, words: /\b(AC|A\/C|CABIN|AIR|POLLEN)\s*(CABIN\s*)?FILTER|салонн\S*\s+фильтр|воздушн\S*\s+фильтр/i, not: /DRIER|DRYER|OIL|DIESEL\s*OIL/i },
  { id: 'bulb', group: 'small', per: 'job', rates: A(0, 0, 0, 0), free: true, words: /\bBULBS?\b|ламп/i },
  { id: 'pipe', group: 'cooling', zone: 'cool', per: 'piece', rates: A(100, 125, 150, 200), more: 0.5, max: 3, hidden: true, words: /\bPIPE\b|\bHOSE\b/i, not: /RING|VACUUM|CLAMP|CLIP/i },
  { id: 'battery', group: 'small', per: 'job', rates: A(0, 0, 0, 0), free: true, words: /\bBATTERY\b|\bAMARON\b|аккумулятор|акб/i, not: /CLAMP|TERMINAL|FUSE|клемм/i },
  { id: 'tyre', group: 'small', per: 'piece', rates: A(0, 0, 0, 0), free: true, words: /\bTIRES?\b|\bTYRES?\b|\bRIMS?\b|\bWHEEL\s*(BOLT|NUT)|шин[аыу]?|резин|покрышк/i, not: /REPAIR|PUNCTURE|ROD|прокол/i },
  { id: 'fluids', group: 'small', per: 'job', rates: A(0, 0, 0, 0), free: true, words: /\bCOO+LANT|\bOIL\b|\bFLUID\b|\bTOP\s*UP|\b\d+W-?\d+\b|\bENOC\b|\bBLUE\s*WATER|\bLIQUI\s*MOLY|\bADDITIVE|\bCLEANER|\bFREON|\bGAS\b|антифриз|тосол|масл|жидкост|присадк/i },
  { id: 'hardware', group: 'small', per: 'job', rates: A(0, 0, 0, 0), free: true, along: true, words: /\bWIPER\b|\bOIL\s*FILTER|\bDIESEL\s*(OIL\s*)?FILTER|\bFILTER\b|\bCLAMPS?\b|\bCLIPS?\b|\bBOLTS?\b|\bNUTS?\b|\bSCREWS?\b|\bO\s*-?RINGS?\b|\bORING|\bGASKET\b|\bSEALS?\b|\bSEALANT|\bSILICON|\bFUSE|\bCAP\b|\bRUBBER|\bVALVE\b|\bCONSUMABLE|\bMUD\s*(GUARD|FLAP)|\bPLUG\b|\bCOVER\b|\bTAPE\b|дворник|щетк|хомут|болт|гайк|прокладк|предохран|крышк|фильтр/i },
];

const BY_ID = new Map(LABOUR_WORKS.map((w) => [w.id, w]));
export const labourWork = (id: string): LabourWork | undefined => BY_ID.get(id);

/** The words of a line as matched: upper case, one space, the dictionary's English beside a Russian name. */
function textOf(title: string): string {
  const up = title.toLocaleUpperCase('en').replace(/[^\p{L}\p{N}&/+\- ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!/[Ѐ-ӿ]/.test(up)) return ` ${up} `;
  const en = matchPartName(title).english;
  return ` ${up} ${en ? en.toLocaleUpperCase('en') : ''} `;
}

const FIXINGS = /\bBOLTS?\b|\bNUTS?\b|\bSCREWS?\b|\bCLIPS?\b|\bWASHERS?\b|\bCLAMPS?\b|болт|гайк|винт|клипс|шайб|хомут/i;

const seen = new Map<string, LabourWork | null>();

/** The work a part line is (none — the list does not know it). */
export function workOfLine(title: string): LabourWork | undefined {
  // v1.85: a name looked at once (the garage's jobs are read again for what they charged — thousands of lines, hundreds of names).
  const was = seen.get(title);
  if (was !== undefined) return was ?? undefined;
  const w = readLine(title);
  if (seen.size > 5000) seen.clear();
  seen.set(title, w ?? null);
  return w;
}
function readLine(title: string): LabourWork | undefined {
  const t = textOf(title);
  if (!t.trim()) return undefined;
  // A fixing of a part is not the part's work («ENGINE MOUNT BOLT», «BRAKE PAD CLIP»): it goes with it.
  if (FIXINGS.test(t) && !/\bWHEEL\s*(BOLT|NUT)/.test(t)) return BY_ID.get('hardware');
  return LABOUR_WORKS.find((w) => w.words.test(t) && !w.not?.test(t));
}

/**
 * A line naming several works, each by itself (v1.85: «FRONT WHEEL BEARINGS & SHOCK ABSORBERS», «A/C COMPRESSOR, CONDENSER») —
 * when every half is a work of the list and they are not one («LEFT & RIGHT» is one work, two pieces).
 */
export function splitWorks(title: string): string[] {
  const bits = title
    .split(/\s*(?:&|\+|,|;|(?<![\p{L}])(?:AND|И)(?![\p{L}]))\s*/iu)
    .map((x) => x.trim())
    .filter(Boolean);
  if (bits.length < 2) return [title];
  const works = bits.map((b) => workOfLine(b));
  return works.every((w) => w && !w.along && !w.hidden) && new Set(works.map((w) => w!.id)).size > 1 ? bits : [title];
}

/** How many pieces a line is: its quantity, or what its name says (one line «… LEFT & RIGHT» × 1 is two); «FULL SET» of mounts — three. */
function piecesOf(w: LabourWork, title: string, qty: number): number {
  let n = Math.max(1, Math.round(qty || 1), nameCount(title) ?? 1);
  if (/\bBOTH\b/i.test(title)) n = Math.max(n, 2);
  const said = /\((\d)\s*PIECES?\)/i.exec(title);
  if (said) n = Math.max(n, Number(said[1]));
  if (w.id === 'engineMount' && /FULL\s*SET|COMPLETE|\bSET\b|комплект/i.test(title)) n = Math.max(n, 3);
  return n;
}

/** The kind of car for the price list: by the car's body (the one set by hand first) and its make. */
const PREMIUM = /\b(MERCEDES|BENZ|BMW|AUDI|LAND\s*ROVER|RANGE\s*ROVER|PORSCHE|LEXUS|INFINITI|JAGUAR|VOLVO|MASERATI|BENTLEY|GENESIS|TESLA|MINI)\b/i;
/** Small crossovers and MPVs: a car's labour. */
const SMALL = /\b(ERTIGA|CRETA|KICKS|ECOSPORT|JUKE|KONA|VENUE|RAIZE|C-?HR|HR-?V|JIMNY|SWIFT|CELERIO|XL7|SELTOS|SOUL|STONIC|CAPTUR|DUSTER|AVANZA|SPACIO|MOKKA)\b/i;
export function labourClassOf(car?: { type?: VehicleType; make?: string; model?: string }): LabourClass {
  const name = `${car?.make ?? ''} ${car?.model ?? ''}`;
  const type = car?.type ?? vehicleTypeOf(car?.make ?? '', car?.model ?? '');
  if (type === 'truck' || type === 'bus') return 'big';
  if (PREMIUM.test(name)) return 'premium';
  if (SMALL.test(name)) return 'car';
  if (type === 'suv' || type === 'mpv' || type === 'pickup' || type === 'van') return 'suv';
  return 'car';
}
const classAt = (cls: LabourClass) => LABOUR_CLASSES.indexOf(cls);

/** The owner's own prices over the list's (fils, the kinds of car) — `Settings.labourRates`. Three of them (before v1.85) — the heavy car's was the premium one's too. */
export type LabourRates = Record<string, number[]>;
export const ownRow = (r: number[] | undefined): LabourRow | undefined =>
  r && r.length >= 3 ? [r[0], r[1], r[2], r[3] ?? r[2]] : undefined;

/** A work's price the garage's newest jobs say (domain/labourLearn.ts), by «work|kind of car»: the price and the jobs it is from. */
export type LearntRates = Record<string, { fils: number; jobs: string[] }>;
export const learntKey = (id: string, cls: LabourClass) => `${id}|${cls}`;

/** A work's price for a kind of car: the owner's, else what the newest jobs say, else the list's. */
export function rateOf(w: LabourWork, cls: LabourClass, own?: LabourRates, learnt?: LearntRates): number {
  const at = classAt(cls);
  const r = ownRow(own?.[w.id])?.[at] ?? learnt?.[learntKey(w.id, cls)]?.fils ?? w.rates[at];
  return Math.max(0, Math.round(r ?? 0));
}

/** A work's price for so many pieces (the first whole, each next `more` of it; a set's — a third more past the set). */
export function piecesPrice(w: LabourWork, rate: number, pieces: number, rules: LabourRules = LABOUR_RULES): number {
  if (w.per === 'job') return w.set && pieces > w.set ? Math.round((rate * 4) / 3) : rate;
  const n = Math.min(Math.max(pieces, 1), w.max ?? 4);
  return Math.round(rate * (1 + (w.more ?? rules.more) * (n - 1)));
}

/** One work of a job as the list prices it. */
export interface ListedWork {
  id: string;
  pieces: number;
  /** Its price for so many pieces, before the sharing. */
  full: number;
  /** What it adds to the labour charge (after the sharing, before the big job's share). */
  fils: number;
  /** Shares the taking apart with a dearer work of its place. */
  shared?: boolean;
  /** Already taken apart for another work of the job (v1.85). */
  taken?: boolean;
  /** Of another place of the car than the dearest work (v1.85). */
  apart?: boolean;
}

export interface ListPrice {
  /** The labour of the works the list knows (net fils, not rounded). */
  fils: number;
  works: ListedWork[];
  /** The part lines it does not know (priced by the garage's history or its AI). */
  unknown: string[];
  /** Every part is fitted with no labour of its own (a battery, tyres, fluids) — no labour charge. */
  free: boolean;
  /** The big job's share was taken (`LabourRules.bulkFrom`). */
  bulk?: boolean;
  /** One work of it at the owner's own price: the figure is his. */
  own?: boolean;
}

/** A part line of the job: its name and quantity; `paid` — what the customer pays for the line itself (net fils). */
export interface PartLine {
  title: string;
  qty: number;
  paid?: number;
}

/** A cooling flush at this price or more is paid by itself; a bottle of cleaner for 45 is not — its work is in the labour charge. */
const FLUSH_PAID = 10_000;

/** Which kind of a part a name says («ENGINE MOUNT ORIGINAL», «… AFTERMARKET» — one mount, the customer picks one). */
const KIND_WORDS = /(?<![\p{L}])(ORIGINAL|GENUINE|OEM|DUPLICATE|DUPLI|DUP|AFTERMARKET|COPY|USED|ОРИГИНАЛ|КОПИЯ|ДУБЛИКАТ)(?![\p{L}])/giu;

/** The labour of a job's parts by the price list. */
export function listPrice(parts: PartLine[], cls: LabourClass, own?: LabourRates, learnt?: LearntRates, rules: LabourRules = LABOUR_RULES): ListPrice {
  const pieces = new Map<string, number>();
  const unknown: string[] = [];
  const along: string[] = [];
  let anyPart = false;
  // An original and its copy side by side are one part to fit (as the labour charge's name says — domain/labourName.ts).
  // The same name twice is two pieces (one line a side); names that differ only by the kind — the most pieces of one of them.
  const kinds = new Map<string, Map<string, PartLine>>();
  for (const p of parts) {
    const raw = textOf(p.title);
    const key = raw.replace(KIND_WORDS, ' ').replace(/\s+/g, ' ').trim();
    const byRaw = kinds.get(key) ?? new Map<string, PartLine>();
    const was = byRaw.get(raw);
    byRaw.set(raw, was ? { ...p, title: was.title, qty: (was.qty || 1) + (p.qty || 1) } : p);
    kinds.set(key, byRaw);
  }
  const once = [...kinds.values()].map((byRaw) => [...byRaw.values()].reduce((a, b) => ((b.qty || 1) > (a.qty || 1) ? b : a)));
  for (const p of once) {
    for (const bit of splitWorks(p.title.trim())) {
      const title = bit.trim();
      if (!title) continue;
      anyPart = true;
      const w = workOfLine(title);
      if (!w) {
        unknown.push(title);
        continue;
      }
      if (w.along) along.push(title);
      if (w.id === 'flush' && (p.paid ?? 0) >= FLUSH_PAID) continue;
      pieces.set(w.id, (pieces.get(w.id) ?? 0) + piecesOf(w, title, p.qty));
    }
  }
  const rate = (id: string) => rateOf(BY_ID.get(id)!, cls, own, learnt);
  const all: ListedWork[] = [...pieces]
    .map(([id, n]): ListedWork => {
      const w = BY_ID.get(id)!;
      const full = piecesPrice(w, rate(id), n, rules);
      return { id, pieces: w.per === 'piece' ? Math.min(Math.max(n, 1), w.max ?? 4) : w.set ? n : 1, full, fils: full };
    })
    .filter((x) => x.full > 0);
  // Already taken apart for another work of the job.
  for (const x of all)
    if (all.some((y) => y !== x && BY_ID.get(y.id)!.takes?.includes(x.id) && rate(y.id) >= rate(x.id) * TAKER)) {
      x.fils = Math.round(x.full * rules.taken);
      x.taken = true;
    }
  // One place of the car: the dearest whole, the others a share — the car is taken apart there once.
  const zones = new Map<string, ListedWork[]>();
  for (const x of all) {
    const z = BY_ID.get(x.id)!.zone ?? x.id;
    zones.set(z, [...(zones.get(z) ?? []), x]);
  }
  for (const list of zones.values())
    list
      .filter((x) => !x.taken)
      .sort((a, b) => b.full - a.full)
      .slice(1)
      .forEach((x) => {
        x.fils = Math.round(x.full * rules.zone);
        x.shared = true;
      });
  // The dearest place whole, the works of the others a share.
  const sumOf = (list: ListedWork[]) => list.reduce((s, x) => s + x.fils, 0);
  [...zones.values()]
    .sort((a, b) => sumOf(b) - sumOf(a))
    .slice(1)
    .forEach((list) =>
      list.forEach((x) => {
        x.fils = Math.round(x.fils * rules.place);
        if (!x.taken && !x.shared) x.apart = true;
      }),
    );
  const works = all.sort((a, b) => b.fils - a.fils);
  // Fixings with no work of the job's beside them: not known on their own.
  if (!works.length) unknown.push(...along);
  const sum = sumOf(works);
  // A big job of several works — not one dear work (an evaporator is what it is).
  const bulk = works.length > 1 && sum > rules.bulkFrom;
  const fils = bulk ? Math.max(works[0].fils, Math.round(rules.bulkFrom + (sum - rules.bulkFrom) * rules.bulkShare)) : sum;
  const mine = works.some((x) => !!own?.[x.id]);
  return { fils, works, unknown, free: anyPart && !unknown.length && !works.length, ...(bulk ? { bulk } : {}), ...(mine ? { own: true } : {}) };
}

/**
 * Rounded as the garage writes its labour (v1.85, its 213 charges): whole 50s — 100, 150, 200…, never under `least`. `own` — put
 * together of the owner's own prices: under 125 AED to 10 (his 60 for a small thing stays his).
 */
export function roundLabour(fils: number, own = false): number {
  if (fils <= 0) return 0;
  if (own && fils < 12_500) return Math.max(1000, Math.round(fils / 1000) * 1000);
  return Math.max(LABOUR_RULES.least, Math.round(fils / 5000) * 5000);
}

/** One work of the labour charge, as the job's line keeps it (`OrderItem.labourGuess.works`). */
export interface LabourPart {
  id: string;
  /** Pieces counted. */
  n: number;
  /** What it adds (net fils, after the sharing). */
  fils: number;
  shared?: boolean;
  taken?: boolean;
  apart?: boolean;
}

/** The labour charge priced by the list (and the history or the AI for the parts the list does not know). */
export interface ListGuess {
  /** Net, rounded as the garage writes it. */
  fils: number;
  /** With VAT, when prices are typed with it (rounded so; the net follows). */
  gross?: number;
  /** The earlier jobs the history's part came from. */
  jobs: number;
  basis: 'list';
  cls: LabourClass;
  works: LabourPart[];
  /** The labour for the parts the list does not know (net) — the history's, or the AI's (`ai`). */
  other?: number;
  /** A big job: what the list's share past `bulkFrom` took off its works (net fils). */
  bulk?: number;
  /** `other` is the garage's AI's word (v1.85): to be looked at. */
  ai?: true;
}

/**
 * The labour charge of a job by the list: its works, plus the labour for the parts it does not know (`rest`: priced by the history, or
 * by the AI, for those parts alone), rounded as the garage writes it. None — the list knows no work of the job and the AI said
 * nothing (the history prices it, or — every part fitted free — there is no labour).
 */
export function listGuess(
  list: ListPrice,
  cls: LabourClass,
  rest: { fils: number; jobs: number; ai?: boolean } | undefined,
  rateBp: number,
  incl: boolean,
): ListGuess | undefined {
  const known = list.works.length > 0;
  const said = rest && rest.fils > 0 ? rest.fils : 0;
  if (!known && !(rest?.ai && said)) return undefined;
  // Beside the list's works — as a work of another place.
  const other = known ? Math.round(said * LABOUR_RULES.place) : said;
  const net = list.fils + other;
  const works = list.works.map((w) => ({ id: w.id, n: w.pieces, fils: w.fils, ...(w.shared ? { shared: true } : {}), ...(w.taken ? { taken: true } : {}), ...(w.apart ? { apart: true } : {}) }));
  const base = {
    jobs: other ? rest?.jobs ?? 0 : 0,
    basis: 'list' as const,
    cls,
    works,
    ...(other ? { other } : {}),
    ...(list.bulk ? { bulk: list.works.reduce((s, w) => s + w.fils, 0) - list.fils } : {}),
    ...(other && rest?.ai ? { ai: true as const } : {}),
  };
  // The owner's own price of the only work as it is; everything else in the garage's whole figures.
  const asIs = !!list.own && !other && list.works.length === 1 && list.works[0].pieces === 1;
  if (incl && rateBp > 0) {
    if (asIs) return { fils: net, gross: fromNet(net, rateBp).gross, ...base };
    const gross = roundLabour(fromNet(net, rateBp).gross, list.own);
    return { fils: netFromGross(gross, rateBp), gross, ...base };
  }
  return { fils: asIs ? net : roundLabour(net, list.own), ...base };
}

/** What a labour line says it is for, in words (after «LABOUR CHARGE FOR», «ОПЛАТА ТРУДА:»), the words of doing it left out. */
export function labourPhrase(title: string): string {
  return title
    .replace(/^.*?(?:LAB[A-Z]*R|LABOUT|WORKMANSHIP)S?(?![A-Z])\s*(?:CHARGE?S?|CHAGES|COSTS?|FEES?)?\s*(?:FOR\b|:|-|–|\()?/i, '')
    .replace(/^.*?ОПЛАТА\s+ТРУДА\s*(?:ЗА(?![\p{L}])|:|-|–|\()?/iu, '')
    .replace(/[()]/g, ' ')
    .replace(/(?<![\p{L}])(?:REPLACEMENTS?|REPLACE|REPLACING|CHANGING|CHANGE|INSTALL(?:ATION|ING)?|REMOVED?|FITTING|ЗАМЕН[АЫИУ]?|ЗАМЕНИТЬ|УСТАНОВК[АИУ])(?![\p{L}])/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The works a labour line names in its own words (v1.85: «LABOUR CHARGE FOR WIPER MOTOR FIX», «LABOUR CHARGES FOR REPLACEMENT SPARK
 * PLUGS AND IGNITION COILS» — a fifth of the garage's labour lines have no parts on the job), as part lines for `listPrice`.
 */
export function worksInWords(title: string): PartLine[] {
  return labourPhrase(title)
    .split(/\s*(?:&|\+|,|;|\.|\/(?!C\b)|(?<![\p{L}])(?:AND|WITH|И|С)(?![\p{L}]))\s*/iu)
    // (a repair of it, a fix — as the part's own work: «DOOR HANDLE REPAIR»)
    .map((x) => x.replace(/(?<![\p{L}])(?:REPAIR(?:ING|ED)?|FIX(?:ING|ED)?|РЕМОНТ[АЕ]?)(?![\p{L}])/giu, ' ').replace(/\s+/g, ' ').trim())
    .filter((x) => {
      // (its wiring, an adjustment — less work than the part's: not the list's price)
      const w = x && !/\bWIRING|\bADJUS|\bCHECK|проводк|регулиров|проверк/i.test(x) ? workOfLine(x) : undefined;
      return !!w && !w.free;
    })
    .map((x) => ({ title: x, qty: 1 }));
}

/** Services with a price of their own (their line says it): the labour charge named so is not asked about. */
const OWN_PRICE = /WASH|\bSKIM|\bALIGN|\bAL+IGH?N?MENT|\bBALANC|\bREC[OE]+V|\bPUNCTURE|\bOIL\s*(?:AND\s*FILTER\s*)?CHANGE|\bCHANGE\s*OIL|\bPAINT|\bDENT|\bPOLISH|мойк|развал|эвакуат|покраск|замен\S*\s+масл/i;

/** A labour line's own words when nothing in them is a work of the list — to be asked about as one work (v1.85). Empty — nothing to ask. */
export function workToAsk(title: string): string {
  const said = labourPhrase(title);
  return said.length >= 4 && !OWN_PRICE.test(title) ? said.slice(0, 120) : '';
}
