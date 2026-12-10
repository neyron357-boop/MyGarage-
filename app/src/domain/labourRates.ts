import { nameCount } from './sides';
import { matchPartName } from './partsVocab';
import { vehicleTypeOf } from './vehicleType';
import { fromNet, netFromGross } from './vat';
import type { VehicleType } from './types';

/*
 * The garage's labour price list (v1.66, the owner 10/12: «сделать аудит прямо на сервере, анализировать все существующие
 * данные, инвойсы… разработать прайс лист оплаты труда за что сколько, например сколько ставим цену, если меняем 2 передних
 * подшипника или колодок… и умную вставку цен в оплаты труда»).
 *
 * Read off the garage's own jobs and invoices (10/12/2026: 376 jobs and pre-app invoices, 183 with a labour charge — Eaglecart
 * July–November, the app since November, the PDFs of May–June): what it charged for each work on its own, and what it charged
 * when works came together. Each work is known by the words of the part line it goes with (English as the garage types them,
 * Russian stems, the dictionary's English for a Russian name); its price is net, for three kinds of car:
 *  - `car`  — a sedan, a hatchback, a small crossover or MPV (Corolla, Civic, Sunny, Ertiga, Creta);
 *  - `suv`  — an SUV, a pickup, an MPV, a van (Hilux, L200, Pajero, Prado, Urvan, HiAce);
 *  - `big`  — a truck, a bus, a premium car (Canter, Coaster, Mercedes, BMW, Range Rover, Lexus).
 * How a job's labour is put together (`listPrice`):
 *  - a work by the piece (a shock absorber, a wheel bearing, a link rod) — the first piece its price, each next one `more`
 *    of it (both front wheel bearings — one and three quarters: the car is up and the tools out once);
 *  - works of one place of the car (`zone`: the front suspension, the AC, the cooling, the belt drive…) share the taking
 *    apart — the dearest whole, each other one `LABOUR_RULES.zone` of its price;
 *  - things fitted with no labour of their own (`free`: a battery, tyres, wiper blades, fluids, an oil filter, bolts) —
 *    nothing; a job of them only has no labour charge (the garage's 24 battery jobs have none);
 *  - a big job (several works) is not charged in full past `bulkFrom`: the garage's own big jobs say each further dirham
 *    of the list is `bulkShare` of one.
 * The owner changes any price («Настройки → Оплата труда», `Settings.labourRates`); the app's labour charge follows it
 * (services/labourLine.ts). Parts the list does not know are priced by the garage's history, as before (domain/labourPrice.ts).
 */

export type LabourClass = 'car' | 'suv' | 'big';
export const LABOUR_CLASSES: LabourClass[] = ['car', 'suv', 'big'];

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
  /** Net fils for a car · an SUV, pickup or van · a truck, bus or premium car — one piece, or the work. */
  rates: [number, number, number];
  /** Each further piece: this share of one (default `LABOUR_RULES.more`). */
  more?: number;
  /** Pieces counted at least (spark plugs: a set of four) and at most. */
  min?: number;
  max?: number;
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
  /** Past this much of the list (fils) a job of several works is big… */
  bulkFrom: number;
  /** …and each further dirham of the list counts this much. */
  bulkShare: number;
}
export const LABOUR_RULES: LabourRules = { more: 0.75, zone: 0.6, bulkFrom: 60_000, bulkShare: 0.6 };

const A = (car: number, suv: number, big: number): [number, number, number] => [car * 100, suv * 100, big * 100];

/**
 * The works, in the order a line is matched (the first that says it): the narrower before the wider — a shock absorber's
 * mount before the shock absorber, the rear one before any; a seal of the axle before the axle.
 */
export const LABOUR_WORKS: LabourWork[] = [
  // A service typed as a part (a wash, skimming, a repair, painting): its own price is its work — no labour of its own.
  {
    id: 'service',
    group: 'small',
    per: 'job',
    rates: A(0, 0, 0),
    free: true,
    hidden: true,
    words: /\bWASH|\bSKIM|\bALIGN|\bALIGH?N?MENT|\bBALANCING|\bRECO?VERY|\bPUNCTURE|\bREPAIR|\bDIAGNOS|\bSCAN+ING|\bCLEANING|\bPAINT|\bDENT|\bPOLISH|\bDETAILING|\bCALIBRAT|\bPASSING|\bDELIVERY|\bFLUSH|\bFLASHING|\bCHANGE\s*OIL|\bOIL\s*CHANGE|\bSERVICES?\b|мойк|проточк|развал|эвакуат|ремонт|диагност|покраск|промывк/i,
  },
  // ---- brakes ----
  { id: 'padsRear', group: 'brakes', zone: 'brakes', per: 'job', rates: A(150, 200, 300), words: /\bREAR\b.*\b(BRA?KE?D?|BREAK)\s*PADS?\b|\bBRAKE\s*SHOES?\b|\bREAR\s*PADS?\b|задн\S*\s+(тормозн\S*\s+)?колодк|колодк\S*\s+задн/i },
  { id: 'padsFront', group: 'brakes', zone: 'brakes', per: 'job', rates: A(150, 200, 250), words: /\b(BRA?KE?D?|BREAK)\s*PADS?\b|\bFRONT\s*PADS?\b|\bFRONT\s*BRAKE\b(?!\s*(DIS[CK]|FLUID|PIPE|HOSE|CLEAN|CALIPER|LIGHT))|колодк/i },
  { id: 'discs', group: 'brakes', zone: 'brakes', per: 'job', rates: A(100, 150, 200), words: /\b(BRAKE\s*)?DIS[CK]S?\b|\bROTORS?\b|тормозн\S*\s+диск|диск\S*\s+тормоз/i, not: /SKIM|CLUTCH|проточк/i },
  { id: 'caliper', group: 'brakes', zone: 'brakes', per: 'piece', rates: A(150, 175, 250), words: /\bCALIPER|суппорт/i },
  { id: 'brakePipe', group: 'brakes', zone: 'brakes', per: 'piece', rates: A(100, 150, 200), more: 0.5, max: 4, words: /\bBRAKE\s*(PIPE|HOSE|LINE)|тормозн\S*\s+(шланг|трубк)/i },
  { id: 'brakeFluid', group: 'brakes', zone: 'brakes', per: 'job', rates: A(75, 75, 100), words: /\bBRAKE\s*(FLUID|OIL)\b|\bDOT\s*[34]\b|тормозн\S*\s+жидк/i },
  // ---- suspension, wheels, axles ----
  { id: 'shockMount', group: 'suspension', zone: 'front', per: 'piece', rates: A(50, 60, 80), max: 4, words: /\bSHOCK\S*(\s*ABSORBERS?)?\s*MOUNT|\bSTRUT\s*MOUNT|\bTOP\s*MOUNT|опор\S*\s+(амортизатор|стойк)|чашк/i },
  { id: 'shockRear', group: 'suspension', zone: 'rear', per: 'piece', rates: A(100, 125, 150), max: 4, words: /\bREAR\b.*\b(SHOCK|STRUT)|задн\S*\s+(амортизатор|стойк)|амортизатор\S*\s+задн/i, not: /MOUNT/i },
  { id: 'shock', group: 'suspension', zone: 'front', per: 'piece', rates: A(100, 125, 175), max: 4, words: /\bSHOCK|\bSTRUT\b|амортизатор|стойк[аи]?(?!\s+стабил)/i, not: /MOUNT|стабил/i },
  { id: 'airSusp', group: 'suspension', zone: 'air', per: 'piece', rates: A(250, 300, 300), max: 4, words: /\bAIR\s*(SUSPENSION|SPRING|BAG|STRUT)|\bBALL?OON\b|\bBALLON\b|пневмо/i },
  { id: 'linkRod', group: 'suspension', zone: 'front', per: 'piece', rates: A(50, 60, 75), max: 4, words: /\bLINK\s*RODS?\b|\bSTABILI[SZ]ER\s*LINK|\bSWAY\s*BAR\s*LINK|стойк\S*\s+стабил|тяг\S*\s+стабил/i },
  { id: 'armBush', group: 'suspension', zone: 'front', per: 'piece', rates: A(60, 75, 100), max: 4, words: /\bBUSH(ES|ING|INGS)?\b|\bD\s*BUSH|сайлентблок|втулк/i },
  { id: 'lowerArm', group: 'suspension', zone: 'front', per: 'piece', rates: A(120, 150, 200), max: 4, words: /\bLOW(ER)?\s*(CONTROL\s*)?ARMS?\b|\bCONTROL\s*ARMS?\b|\bTRACK\s*CONTROL|нижн\S*\s+рычаг|рычаг/i, not: /BUSH|сайлент|втулк/i },
  { id: 'upperArm', group: 'suspension', zone: 'front', per: 'piece', rates: A(120, 150, 200), max: 4, words: /\bUPPER\s*ARMS?\b|верхн\S*\s+рычаг/i, not: /BUSH|сайлент|втулк/i },
  { id: 'ballJoint', group: 'suspension', zone: 'front', per: 'piece', rates: A(100, 125, 175), max: 4, words: /\bBALL\s*JOINT|шаров/i },
  { id: 'bumpStop', group: 'suspension', zone: 'front', per: 'piece', rates: A(60, 75, 100), max: 4, words: /\bBUMP\s*STOP|отбойник/i },
  { id: 'spring', group: 'suspension', zone: 'rear', per: 'piece', rates: A(150, 200, 250), max: 4, words: /\b(COIL|LEAF|LIP)\s*SPRINGS?\b|\bSPRINGS?\b|пружин|рессор/i, not: /CLOCK|AIR/i },
  { id: 'axleSeal', group: 'suspension', zone: 'rear', per: 'piece', rates: A(150, 175, 250), max: 2, words: /\bAXLE\s*SEAL|\bDIFF?E?R?E?N?TIAL\s*.*SEAL|\bDEFE?R?E?N?TIAL\s*.*SEAL|\bSHAFT\s*SEAL|сальник\S*\s+(полуос|привод|моста)/i },
  { id: 'axleBoot', group: 'suspension', zone: 'front', per: 'piece', rates: A(125, 150, 250), max: 4, words: /\bAXLE\s*BOOT|\bCV\s*BOOT|\bBOOT\s*(INNER|OUTER)|пыльник\S*\s+(шрус|привод)/i },
  { id: 'axle', group: 'suspension', zone: 'front', per: 'piece', rates: A(150, 200, 250), max: 2, words: /\bAXLES?\b|\bDRIVE\s*SHAFT|\bCV\s*(JOINT|AXLE)|шрус|привод|полуос/i, not: /BOOT|SEAL|REPAIR|пыльник|сальник/i },
  { id: 'wheelBearingRear', group: 'suspension', zone: 'rear', per: 'piece', rates: A(150, 200, 250), max: 2, words: /\bREAR\b.*\b(WHEEL|HUB)\s*BEARING|задн\S*\s+(ступичн\S*\s+)?подшипник|подшипник\S*\s+задн/i },
  { id: 'wheelBearing', group: 'suspension', zone: 'front', per: 'piece', rates: A(150, 200, 250), max: 2, words: /\b(WHEEL|HUB)\s*BEARING|\bHUB\s*ASS|ступиц|ступичн|подшипник\S*\s+(передн|ступ)|передн\S*\s+подшипник/i },
  // ---- steering ----
  { id: 'tieRod', group: 'steering', zone: 'front', per: 'piece', rates: A(60, 75, 150), max: 4, words: /\bTIE\s*ROD|\bTIRE\s*ROD|\bRACK\s*END|\bDRAG?E?\s*LINK|\bSTEERING\s*(LINK|ROD)|рулев\S*\s+(наконечник|тяг)|наконечник/i },
  { id: 'steerBoot', group: 'steering', zone: 'front', per: 'piece', rates: A(75, 100, 125), max: 2, words: /\bSTEERING\s*BOOT|\bRACK\s*BOOT|пыльник\S*\s+(рейк|рул)/i },
  { id: 'steerRack', group: 'steering', zone: 'steer', per: 'job', rates: A(350, 450, 600), words: /\bSTEERING\s*(BOX|RACK|ROCK|GEAR)|\bRACK\s*AND\s*PINION|рулев\S*\s+(рейк|редуктор)/i },
  { id: 'steerPump', group: 'steering', zone: 'steer', per: 'job', rates: A(300, 350, 450), words: /\b(POWER\s*)?STEERING\s*PUMP|насос\S*\s+(гур|гидроусил)/i },
  { id: 'steerPipe', group: 'steering', zone: 'steer', per: 'piece', rates: A(100, 150, 200), more: 0.5, max: 3, words: /\bSTEERING\s*(PIPE|HOSE)|\bPOWER\s*STEERING\s*(PIPE|HOSE)|шланг\S*\s+гур|трубк\S*\s+гур/i },
  { id: 'clockSpring', group: 'steering', zone: 'dash', per: 'job', rates: A(100, 125, 150), words: /\bCLOCK\s*SPRING|\bSPIRAL\s*CABLE|улитк|шлейф\S*\s+руля/i },
  // ---- engine ----
  { id: 'engineMount', group: 'engine', zone: 'mounts', per: 'piece', rates: A(100, 120, 150), more: 1, max: 4, words: /\bENGINE\s*MOUNT|опор\S*\s+(двигател|двс)|подушк\S*\s+(двигател|двс)/i },
  { id: 'gearMount', group: 'engine', zone: 'mounts', per: 'piece', rates: A(100, 120, 150), more: 1, max: 2, words: /\b(GEAR|GEARBOX|TRANSMISSION)\s*MOUNT|опор\S*\s+(кпп|коробк)|подушк\S*\s+(кпп|коробк)/i },
  { id: 'timingBelt', group: 'engine', zone: 'belt', per: 'job', rates: A(500, 600, 800), words: /\bTIMING\s*(BELT|CHAIN|KIT)|грм/i },
  { id: 'waterPump', group: 'engine', zone: 'belt', per: 'job', rates: A(300, 350, 450), words: /\bWATER\s*PUMP|помп|водян\S*\s+насос/i },
  { id: 'tensioner', group: 'engine', zone: 'belt', per: 'piece', rates: A(150, 150, 200), more: 0.5, max: 3, words: /\bTENSIONER|\bPULLEY|\bPULLY|\bIDLER|натяжител|ролик/i },
  { id: 'belt', group: 'engine', zone: 'belt', per: 'piece', rates: A(150, 150, 200), more: 0.5, max: 3, words: /\bBELTS?\b|ремень|ремня/i, not: /TIMING|SEAT|грм/i },
  { id: 'alternator', group: 'electrical', zone: 'belt', per: 'job', rates: A(200, 200, 250), words: /\bALTERN?ATOR|\bALTERNETOR|\bDYNAMO|генератор/i },
  { id: 'plugs', group: 'engine', zone: 'top', per: 'piece', rates: A(30, 40, 50), more: 1, min: 4, max: 8, words: /\bSPARK\s*PLUGS?\b|\bSPARKPLUGS?\b|\bPLUGS?\b.*\bSPARK|свеч/i, not: /SEAL|CLEAN|GLOW|накал/i },
  { id: 'coil', group: 'engine', zone: 'top', per: 'piece', rates: A(30, 40, 50), more: 1, max: 8, words: /\bIGNITION\s*COILS?\b|\bCOILS?\b|катушк/i },
  { id: 'valveCover', group: 'engine', zone: 'top', per: 'job', rates: A(150, 200, 250), words: /\bVALVE\s*COVER|\bTAPPET\s*(GASKET|COVER)|\bROCKER\s*COVER|\bHEAD\s*COVER|клапанн\S*\s+крышк/i },
  { id: 'sensor', group: 'engine', zone: 'top', per: 'piece', rates: A(100, 125, 150), more: 0.5, max: 4, words: /\bSENSOR|\bMAF\b|\bMAP\b|\bO2\b|датчик/i, not: /CLEAN|TIRE|TYRE|TPMS|PARKING|RUBBER/i },
  { id: 'throttle', group: 'engine', zone: 'top', per: 'job', rates: A(150, 150, 200), words: /\bTH?RO?T+LE\s*BODY|дроссел/i, not: /CLEAN/i },
  { id: 'injector', group: 'engine', zone: 'top', per: 'job', rates: A(200, 250, 350), words: /\bINJECTORS?\b|форсунк/i, not: /CLEAN/i },
  { id: 'fuelPump', group: 'engine', per: 'job', rates: A(300, 350, 450), words: /\bFUEL\s*PUMP|топливн\S*\s+насос|бензонасос/i },
  { id: 'starter', group: 'electrical', per: 'job', rates: A(200, 250, 350), words: /\bSTARTER\b|\bSELF\s*MOTOR|стартер/i },
  { id: 'oilPan', group: 'engine', zone: 'bottom', per: 'job', rates: A(150, 200, 250), words: /\bOIL\s*PAN\b|\bSUMP\b|поддон/i, not: /BOLT|болт|пробк/i },
  { id: 'oilSeal', group: 'engine', zone: 'bottom', per: 'piece', rates: A(150, 200, 250), more: 0.5, max: 3, words: /\b(MAIN|CRANK\S*|CAM\S*|OIL|VTEC|V-TECH|TIMING)\s*(SEAL|RING)\b|\bCAMSHAFT\s*RING|сальник\S*\s+(колен|распред|двигател)/i },
  { id: 'oilCooler', group: 'engine', zone: 'cool', per: 'job', rates: A(350, 400, 500), words: /\b(ENGINE\s*)?OIL\s*COOLER|\bENGINE\s*COOLER|теплообменник|масл\S*\s+радиатор/i, not: /TRANSMISSION|GEAR/i },
  { id: 'headGasket', group: 'engine', zone: 'engine', per: 'job', rates: A(800, 1000, 1500), words: /\bHEAD\s*GASKET|\bCYLINDER\s*HEAD|\bHEAD\s*VALVE|\bVALVE\s*SEALS?\b|прокладк\S*\s+(гбц|головк)|гбц/i },
  { id: 'overhaul', group: 'engine', zone: 'engine', per: 'job', rates: A(2000, 2500, 3500), words: /\bPISTON|\bCONNECTING\s*ROD|\bENGINE\s*(KIT|OVERHAUL)|\bOVERHAUL\b|\bCRANK\S*\s*BEARING|\bCON\s*ROD|поршн|вкладыш|капремонт|капитальн/i, not: /GEAR|TRANSMISSION|коробк|кпп/i },
  { id: 'engineSwap', group: 'engine', zone: 'engine', per: 'job', rates: A(1200, 1500, 2000), words: /\b(COMPLETE\s*)?ENGINE\s*(USED|NEW|ASSY|ASSEMBLY|COMPLETE)\b|\bCOMPLETE\s*ENGINE\b|\bENGINE\s*REPLACEMENT|двигател\S*\s+(в\s+сборе|контрактн|б\/у)/i },
  // ---- cooling ----
  { id: 'radiator', group: 'cooling', zone: 'cool', per: 'job', rates: A(250, 300, 400), words: /\bRADIATOR\b(?!\s*(HOSE|PIPE|CAP|BOTTLE|TANK|FAN|CLEANER|FLASH|FLUSH|COOLER))|радиатор(?!\S*\s+(кондиц|печк))/i, not: /TRANSMISSION|GEAR|OIL\s*COOLER|масл/i },
  { id: 'fan', group: 'cooling', zone: 'cool', per: 'piece', rates: A(200, 250, 350), more: 0.4, max: 2, words: /\bFAN\s*MOTOR|\bRADIATOR\s*FAN|\bCONDENSER\s*FAN|\bCHILLER\s*FAN|\bCOOLING\s*FAN|\bFAN\s*ASS|вентилятор/i, not: /BLOWER|AC\s*FAN|печк/i },
  { id: 'thermostat', group: 'cooling', zone: 'cool', per: 'job', rates: A(100, 125, 150), words: /\bTHERMOSTAT|термостат/i },
  { id: 'radHose', group: 'cooling', zone: 'cool', per: 'piece', rates: A(100, 125, 150), more: 0.5, max: 3, words: /\b(RADIATOR|WATER|COOLANT|LOWER|UPPER|HEATER)\s*(HOSE|PIPE)|\bWATER\s*OUTLET|\bHOSE\b|патрубок|патрубк/i, not: /\bAC\b|STEERING|BRAKE|VACUUM|AIR\s*CON|CLAMP|CLIP|гур|тормоз|хомут/i },
  { id: 'coolantTank', group: 'cooling', zone: 'cool', per: 'job', rates: A(50, 50, 75), words: /\b(RADIATOR|COOLANT|RESERVOIR|EXPANSION)\s*(BOTTLE|TANK)|\bRESERVOIR\b|\bWATER\s*TANK\b|расширительн\S*\s+бач/i, not: /WIPER|WASHER/i },
  // ---- AC ----
  { id: 'acEvaporator', group: 'ac', zone: 'dash', per: 'job', rates: A(700, 800, 1000), words: /\bEVAPORATOR|испарител/i },
  { id: 'acBlower', group: 'ac', zone: 'dash', per: 'job', rates: A(150, 200, 300), words: /\bBLOWER|\bAC\s*B\s*LOWER|\bAC\s*FAN\s*MOTOR|\bHEATER\s*(FAN|MOTOR)|мотор\S*\s+печк|вентилятор\S*\s+печк/i },
  { id: 'acCompressor', group: 'ac', zone: 'ac', per: 'job', rates: A(250, 300, 450), words: /\bCOMPRESSOR\b|компрессор/i, not: /OIL|VACUUM|масл/i },
  { id: 'acCondenser', group: 'ac', zone: 'ac', per: 'job', rates: A(250, 250, 350), words: /\bCONDENSER\b|конденсер|радиатор\S*\s+кондиц/i, not: /FAN/i },
  { id: 'acValve', group: 'ac', zone: 'ac', per: 'job', rates: A(100, 100, 150), words: /\bEXPANSION\s*VALVE|\bAC\s*VALVE|\bTXV\b|расширительн\S*\s+клапан|клапан\S*\s+кондиц/i },
  { id: 'acDrier', group: 'ac', zone: 'ac', per: 'job', rates: A(75, 75, 100), words: /\bDRIER|\bDRYER|\bRECEIVER|осушител/i },
  { id: 'acPipe', group: 'ac', zone: 'ac', per: 'piece', rates: A(125, 125, 200), more: 0.5, max: 3, words: /\b(AC|A\/C)\s*(PIPE|HOSE|LINE)|трубк\S*\s+кондиц|шланг\S*\s+кондиц/i, not: /O\s*-?RING|ORING|VACUUM|CLEAN/i },
  // ---- transmission, clutch, drive ----
  { id: 'gearbox', group: 'transmission', zone: 'gear', per: 'job', rates: A(1000, 1200, 1600), words: /\b(GEAR|GEARBOX|TRANSMISSION)\s*(USED|NEW|REPLACEMENT|ASSY|ASSEMBLY|OVERHAUL\S*|REPAIR)|\bGEAR\s*BOX\b|\bGEARBOX\b|коробк\S*\s+(в\s+сборе|контрактн|б\/у)|ремонт\S*\s+(кпп|коробк)/i },
  { id: 'transCooler', group: 'transmission', zone: 'gear', per: 'job', rates: A(200, 250, 300), words: /\bTRANSMISSION\s*(OIL\s*)?(COOLER|RADIATOR)|\bGEAR\s*(OIL\s*)?COOLER|радиатор\S*\s+(кпп|коробк)/i },
  { id: 'gearFilter', group: 'transmission', zone: 'gear', per: 'job', rates: A(150, 150, 200), words: /\b(GEAR|TRANSMISSION|ATF|CVT)\s*FILTER|фильтр\S*\s+(кпп|коробк|акпп)/i },
  { id: 'gearOil', group: 'transmission', zone: 'gear', per: 'job', rates: A(150, 200, 250), words: /\bGEAR\s*OIL|\bATF\b|\bCVT\s*(OIL|FLUID)|\bTRANSMISSION\s*(OIL|FLUID)|\bMATIC\b|масл\S*\s+(в\s+)?(кпп|коробк|акпп)/i, not: /FILTER|COOLER|фильтр/i },
  { id: 'differential', group: 'transmission', zone: 'drive', per: 'job', rates: A(400, 500, 700), words: /\bDIFF?E?R?E?N?TIAL\b|\bDEFE?R?E?N?TIAL\b|\bTRANSFER\s*CASE|дифференциал|редуктор\S*\s+моста|раздатк/i, not: /OIL|SEAL|масл|сальник/i },
  { id: 'clutch', group: 'transmission', zone: 'gear', per: 'job', rates: A(500, 600, 800), words: /\bCLUTCH\s*(FULL\s*SET|SET|KIT|PLATE|DISC|COVER)|\bFULL\s*SET\s*CLUTCH|\bCLUTHC|\bFLYWHEEL|\bPRESSURE\s*PLATE|\bRELEASE\s*BEARING|сцеплени|маховик/i, not: /CYLINDER|MASTER|SLAVE|цилиндр/i },
  { id: 'clutchCyl', group: 'transmission', zone: 'gear', per: 'piece', rates: A(150, 175, 250), max: 3, words: /\bCLUTCH\s*(CYLINDER|MASTER|SLAVE|PUMP)|\bDUMPER\s*ASSY\s*CLUTCH|цилиндр\S*\s+сцеплен/i },
  // ---- electrical ----
  { id: 'lamp', group: 'electrical', per: 'piece', rates: A(75, 100, 100), max: 4, words: /\b(HEAD|TAIL|STOP|FOG|PARKING|REVERSE|SIDE)\s*(LIGHT|LAMP)S?\b|\bSTOPLIGHT|\bHEADLIGHT|\bTAILLIGHT|\bHEADLAMP|фар|фонар/i, not: /BULB|CLEAN|RESTOR|ламп/i },
  { id: 'wiperMotor', group: 'electrical', per: 'job', rates: A(100, 100, 150), words: /\bWIPER\s*MOTOR|мотор\S*\s+дворник|трапеци/i },
  { id: 'horn', group: 'electrical', per: 'job', rates: A(75, 100, 200), words: /\bHORN\b|сигнал/i },
  { id: 'door', group: 'body', zone: 'door', per: 'piece', rates: A(150, 150, 200), more: 0.75, max: 4, words: /\bDOOR\s*(LOCK|HANDLE|ACTUATOR)|\bWINDOW\s*(MOTOR|REGULATOR|LIFTER)|\bPOWER\s*WINDOW|замок\S*\s+двер|стеклоподъ|ручк\S*\s+двер/i },
  { id: 'mirror', group: 'body', per: 'piece', rates: A(50, 75, 100), max: 2, words: /\bSIDE\s*MIRROR|\bMIRROR\b|зеркал/i, not: /COVER/i },
  { id: 'bumper', group: 'body', per: 'piece', rates: A(100, 150, 200), max: 2, words: /\bBUMPER\b|бампер/i, not: /PAINT|DENT|BUMP\s*STOP/i },
  { id: 'fenderLiner', group: 'body', per: 'piece', rates: A(50, 50, 75), max: 4, words: /\bFENDER\s*LINER|\bSPLASH\s*SHIELD|подкрылок/i },
  // ---- small: what a job's fitting costs little or nothing ----
  { id: 'filter', group: 'small', per: 'piece', rates: A(25, 30, 40), more: 1, max: 3, words: /\b(AC|A\/C|CABIN|AIR|POLLEN|FUEL)\s*(CABIN\s*)?FILTER|салонн\S*\s+фильтр|воздушн\S*\s+фильтр|топливн\S*\s+фильтр/i, not: /DRIER|DRYER|OIL|DIESEL\s*OIL/i },
  { id: 'bulb', group: 'small', per: 'piece', rates: A(25, 30, 75), more: 1, max: 4, words: /\bBULBS?\b|ламп/i },
  { id: 'battery', group: 'small', per: 'job', rates: A(0, 0, 0), free: true, words: /\bBATTERY\b|\bAMARON\b|аккумулятор|акб/i, not: /CLAMP|TERMINAL|FUSE|клемм/i },
  { id: 'tyre', group: 'small', per: 'piece', rates: A(0, 0, 0), free: true, words: /\bTIRES?\b|\bTYRES?\b|\bRIMS?\b|\bWHEEL\s*(BOLT|NUT)|шин[аыу]?|резин|покрышк/i, not: /REPAIR|PUNCTURE|ROD|прокол/i },
  { id: 'fluids', group: 'small', per: 'job', rates: A(0, 0, 0), free: true, words: /\bCOOLANT|\bOIL\b|\bFLUID\b|\bTOP\s*UP|\b\d+W-?\d+\b|\bENOC\b|\bBLUE\s*WATER|\bLIQUI\s*MOLY|\bADDITIVE|\bCLEANER|\bFREON|\bGAS\b|антифриз|тосол|масл|жидкост|присадк/i },
  { id: 'hardware', group: 'small', per: 'job', rates: A(0, 0, 0), free: true, along: true, words: /\bWIPER\b|\bOIL\s*FILTER|\bDIESEL\s*(OIL\s*)?FILTER|\bFILTER\b|\bCLAMPS?\b|\bCLIPS?\b|\bBOLTS?\b|\bNUTS?\b|\bSCREWS?\b|\bO\s*-?RINGS?\b|\bORING|\bGASKET\b|\bSEALS?\b|\bSEALANT|\bSILICON|\bFUSE|\bCAP\b|\bRUBBER|\bVALVE\b|\bCONSUMABLE|\bMUD\s*(GUARD|FLAP)|\bPLUG\b|\bCOVER\b|\bTAPE\b|дворник|щетк|хомут|болт|гайк|прокладк|предохран|крышк|фильтр/i },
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

/** The work a part line is (none — the list does not know it). */
export function workOfLine(title: string): LabourWork | undefined {
  const t = textOf(title);
  if (!t.trim()) return undefined;
  // A fixing of a part is not the part's work («ENGINE MOUNT BOLT», «BRAKE PAD CLIP»): it goes with it.
  if (FIXINGS.test(t) && !/\bWHEEL\s*(BOLT|NUT)/.test(t)) return BY_ID.get('hardware');
  return LABOUR_WORKS.find((w) => w.words.test(t) && !w.not?.test(t));
}

/** How many pieces a line is: its quantity, or what its name says (one line «… LEFT & RIGHT» × 1 is two); «FULL SET» of mounts — three. */
function piecesOf(w: LabourWork, title: string, qty: number): number {
  let n = Math.max(1, Math.round(qty || 1), nameCount(title) ?? 1);
  if (w.id === 'engineMount' && /FULL\s*SET|COMPLETE\s*SET|\bSET\b|комплект/i.test(title)) n = Math.max(n, 3);
  return n;
}

/** The kind of car for the price list: by the car's body (the one set by hand first) and its make. */
const PREMIUM = /\b(MERCEDES|BENZ|BMW|AUDI|LAND\s*ROVER|RANGE\s*ROVER|PORSCHE|LEXUS|INFINITI|CADILLAC|JAGUAR|VOLVO|MASERATI|BENTLEY|GENESIS|LINCOLN|TESLA|MINI)\b/i;
/** Small crossovers and MPVs: a car's labour. */
const SMALL = /\b(ERTIGA|CRETA|KICKS|ECOSPORT|JUKE|KONA|VENUE|RAIZE|C-?HR|HR-?V|JIMNY|SWIFT|CELERIO|XL7|SELTOS|SOUL|STONIC|CAPTUR|DUSTER|AVANZA|SPACIO|MOKKA)\b/i;
export function labourClassOf(car?: { type?: VehicleType; make?: string; model?: string }): LabourClass {
  const name = `${car?.make ?? ''} ${car?.model ?? ''}`;
  const type = car?.type ?? vehicleTypeOf(car?.make ?? '', car?.model ?? '');
  if (type === 'truck' || type === 'bus' || PREMIUM.test(name)) return 'big';
  if (SMALL.test(name)) return 'car';
  if (type === 'suv' || type === 'mpv' || type === 'pickup' || type === 'van') return 'suv';
  return 'car';
}
const CLASS_AT: Record<LabourClass, 0 | 1 | 2> = { car: 0, suv: 1, big: 2 };

/** The owner's own prices over the list's (fils, the three kinds of car) — `Settings.labourRates`. */
export type LabourRates = Record<string, [number, number, number]>;

/** A work's price for a kind of car: the owner's, else the list's. */
export function rateOf(w: LabourWork, cls: LabourClass, own?: LabourRates): number {
  const r = own?.[w.id] ?? w.rates;
  return Math.max(0, Math.round(r[CLASS_AT[cls]] ?? 0));
}

/** A work's price for so many pieces (the first whole, each next `more` of it). */
export function piecesPrice(w: LabourWork, rate: number, pieces: number, rules: LabourRules = LABOUR_RULES): number {
  if (w.per === 'job') return rate;
  const n = Math.min(Math.max(pieces, w.min ?? 1), w.max ?? 4);
  return Math.round(rate * (1 + (w.more ?? rules.more) * (n - 1)));
}

/** One work of a job as the list prices it. */
export interface ListedWork {
  id: string;
  pieces: number;
  /** Its price for so many pieces, before the sharing. */
  full: number;
  /** What it adds to the labour charge (after the sharing of its place, before the big job's share). */
  fils: number;
  /** Shares the taking apart with a dearer work of its place. */
  shared?: boolean;
  /** Its further pieces at a share of the first (a figure the list put together). */
  more?: boolean;
}

export interface ListPrice {
  /** The labour of the works the list knows (net fils, not rounded). */
  fils: number;
  works: ListedWork[];
  /** The part lines it does not know (priced by the garage's history). */
  unknown: string[];
  /** Every part is fitted with no labour of its own (a battery, tyres, fluids) — no labour charge. */
  free: boolean;
  /** The big job's share was taken (`LabourRules.bulkFrom`). */
  bulk?: boolean;
}

/** A part line of the job: its name and quantity. */
export interface PartLine {
  title: string;
  qty: number;
}

/** Which kind of a part a name says («ENGINE MOUNT ORIGINAL», «… AFTERMARKET» — one mount, the customer picks one). */
const KIND_WORDS = /(?<![\p{L}])(ORIGINAL|GENUINE|OEM|DUPLICATE|AFTERMARKET|COPY|USED|ОРИГИНАЛ|КОПИЯ|ДУБЛИКАТ)(?![\p{L}])/giu;

/** The labour of a job's parts by the price list. */
export function listPrice(parts: PartLine[], cls: LabourClass, own?: LabourRates, rules: LabourRules = LABOUR_RULES): ListPrice {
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
    byRaw.set(raw, was ? { title: was.title, qty: (was.qty || 1) + (p.qty || 1) } : p);
    kinds.set(key, byRaw);
  }
  const once = [...kinds.values()].map((byRaw) => [...byRaw.values()].reduce((a, b) => ((b.qty || 1) > (a.qty || 1) ? b : a)));
  for (const p of once) {
    const title = p.title.trim();
    if (!title) continue;
    anyPart = true;
    const w = workOfLine(title);
    if (!w) {
      unknown.push(title);
      continue;
    }
    if (w.along) along.push(title);
    pieces.set(w.id, (pieces.get(w.id) ?? 0) + piecesOf(w, title, p.qty));
  }
  const all: ListedWork[] = [...pieces].map(([id, n]) => {
    const w = BY_ID.get(id)!;
    const full = piecesPrice(w, rateOf(w, cls, own), n, rules);
    const pieces = w.per === 'job' ? 1 : Math.min(Math.max(n, w.min ?? 1), w.max ?? 4);
    return { id, pieces, full, fils: full, ...(pieces > 1 && (w.more ?? rules.more) !== 1 ? { more: true } : {}) };
  });
  // One place of the car: the dearest whole, the others a share — the car is taken apart there once.
  const zones = new Map<string, ListedWork[]>();
  for (const x of all) {
    const z = BY_ID.get(x.id)!.zone;
    if (z) zones.set(z, [...(zones.get(z) ?? []), x]);
  }
  for (const list of zones.values()) {
    list.sort((a, b) => b.full - a.full);
    list.slice(1).forEach((x) => {
      if (x.full > 0) {
        x.fils = Math.round(x.full * rules.zone);
        x.shared = true;
      }
    });
  }
  const works = all.filter((x) => x.full > 0).sort((a, b) => b.fils - a.fils);
  // Fixings with no work of the job's beside them: not known on their own.
  if (!works.length) unknown.push(...along);
  const sum = works.reduce((s, x) => s + x.fils, 0);
  // A big job of several works — not one dear work (an evaporator is what it is).
  const bulk = works.length > 1 && sum > rules.bulkFrom;
  const fils = bulk ? Math.max(works[0].fils, Math.round(rules.bulkFrom + (sum - rules.bulkFrom) * rules.bulkShare)) : sum;
  return { fils, works, unknown, free: anyPart && !unknown.length && !works.length, ...(bulk ? { bulk } : {}) };
}

/**
 * Rounded as the garage writes its labour (its jobs, 10/12/2026): to 10 AED under 150 AED, to 50 AED from 150 — as accurate
 * as any other step, and the most of its prices to the dirham.
 */
export function roundLabour(fils: number): number {
  if (fils <= 0) return 0;
  return fils < 15_000 ? Math.max(1000, Math.round(fils / 1000) * 1000) : Math.round(fils / 5000) * 5000;
}

/** One work of the labour charge, as the job's line keeps it (`OrderItem.labourGuess.works`). */
export interface LabourPart {
  id: string;
  /** Pieces counted. */
  n: number;
  /** What it adds (net fils, after the sharing). */
  fils: number;
  shared?: boolean;
}

/** The labour charge priced by the list (and the history for the parts the list does not know). */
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
  /** The history's labour for the parts the list does not know (net). */
  other?: number;
  /** A big job: what the list's share past `bulkFrom` took off its works (net fils). */
  bulk?: number;
}

/**
 * The labour charge of a job by the list: its works, plus the history's labour for the parts it does not know (`rest`, priced
 * by the history for those parts alone), rounded as the garage writes it. None — the list knows no work of the job (the
 * history prices it, or — every part fitted free — there is no labour). Checked on the garage's jobs (10/12/2026): each priced
 * only by the jobs before it, the list came out at the garage's own figure (median 1.00, within 20 % for 55 %), the history
 * alone 30 % over (within 20 % for 22 %) — the same work before too (1.05 against 1.67).
 */
export function listGuess(
  list: ListPrice,
  cls: LabourClass,
  rest: { fils: number; jobs: number } | undefined,
  rateBp: number,
  incl: boolean,
): ListGuess | undefined {
  if (!list.works.length) return undefined;
  const other = list.unknown.length && rest && rest.fils > 0 ? rest.fils : 0;
  const net = list.fils + other;
  const works = list.works.map((w) => ({ id: w.id, n: w.pieces, fils: w.fils, ...(w.shared ? { shared: true } : {}) }));
  const base = { jobs: other ? rest?.jobs ?? 0 : 0, basis: 'list' as const, cls, works, ...(other ? { other } : {}), ...(list.bulk ? { bulk: list.works.reduce((s, w) => s + w.fils, 0) - list.fils } : {}) };
  // The list's own prices (and the owner's) as they are; only a figure the list put together — a further piece, a shared taking
  // apart, a big job, the history's part — is rounded (as accurate on the garage's jobs as rounding all, 55 % within 20 %).
  const composed = other > 0 || !!list.bulk || list.works.some((w) => w.shared || w.more || w.fils % 500 !== 0);
  if (incl && rateBp > 0) {
    if (!composed) return { fils: net, gross: fromNet(net, rateBp).gross, ...base };
    const gross = roundLabour(fromNet(net, rateBp).gross);
    return { fils: netFromGross(gross, rateBp), gross, ...base };
  }
  return { fils: composed ? roundLabour(net) : net, ...base };
}
