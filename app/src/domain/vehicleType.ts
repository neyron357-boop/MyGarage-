import type { VehicleType } from './types';

/*
 * A car's body by its make and model (v0.45 — a fleet's reports: Pickup, Van / Minibus, Bus, Truck, SUV, MPV, Sedan;
 * v1.31 — the job card draws the car by it, and knows more models, hatchbacks among them).
 * Only a guess for a car brought in without one; the car's card keeps what is set by hand.
 */

const RULES: [VehicleType, RegExp][] = [
  ['bus', /\b(COASTER|ROSA|CIVILIAN|BUS)\b/],
  ['truck', /\b(CANTER|FUSO|ASHOK|LEYLAND|DYNA|NKR|NPR|NQR|ELF|ATEGO|ACTROS|HOWO|SINOTRUK|TRUCK|TIPPER|PICK\s*UP\s*TRUCK)\b/],
  ['van', /\b(URVAN|HI\s*ACE|HIACE|SPRINTER|TRANSIT|H-?1|STAREX|STARIA|NV350|CARAVAN|SUNRAY|VAN|MINIBUS|EXPRESS|SAVANA)\b/],
  ['pickup', /\b(HIL+UX|L200|TRITON|NAVARA|NP\s*300|RAM|D-?MAX|RANGER|F-?150|F-?250|TACOMA|TUNDRA|SILVERADO|SIERRA|GLADIATOR|CANYON|COLORADO|BT-?50|PICK\s*UP|PICKUP)\b/],
  ['mpv', /\b(ERTIGA|X?PANDER|EXPANDER|INNOVA|CARNIVAL|SIENNA|ODYSSEY|APV|SERENA|PREVIA|GRANVIA|AVANZA|VELOZ|CARENS|LM|SPACIO)\b/],
  [
    'suv',
    /\b(PAJERO|PRADO|LAND\s*CRUISER|LC|FORTUNER|RAV\s*4|SPORTAGE|TUCSON|XTERRA|PATROL|RANGE\s*ROVER|LAND\s*ROVER|DISCOVERY|DEFENDER|X-?TRAIL|ASX|CROSS|JS3|S3|SUV|OUTLANDER|CRETA|DUSTER|EDGE|EXPLORER|TAHOE|SUBURBAN|YUKON|ESCALADE|LX|GX|RX|NX|UX|X[1-7]|Q[2-8]|GL[ABCES]|G-?CLASS|G\s*63|CAYENNE|MACAN|TOUAREG|TIGUAN|PATHFINDER|ARMADA|QASHQAI|KICKS|JUKE|KONA|PALISADE|SANTA\s*FE|SORENTO|TELLURIDE|SELTOS|MOHAVE|CR-?V|HR-?V|ZR-?V|PILOT|PASSPORT|CX-?\d{1,2}|ESCAPE|EXPEDITION|EVEREST|BRONCO|TERRITORY|TRAVERSE|BLAZER|EQUINOX|CAPTIVA|TRAILBLAZER|ACADIA|TERRAIN|XT[456]|DURANGO|WRANGLER|CHEROKEE|COMPASS|4\s*RUNNER|SEQUOIA|HIGHLANDER|FJ|RUSH|RAIZE|C-?HR|URBAN\s*CRUISER|MONTERO|JIMNY|VITARA|GRAND\s*VITARA|TERRA|AIRCROSS|JS6|HS|SRX)\b/,
  ],
  ['hatch', /\b(PICANTO|GRAND\s*I10|I10|I20|I30|JAZZ|MICRA|SPARK|MIRAGE|SWIFT|BALENO|CELERIO|ALTO|POLO|GOLF|FIESTA|VELOSTER|LEAF|MINI|COOPER|CLIO|208|KWID|HATCH|HATCHBACK)\b/],
  [
    'sedan',
    /\b(A[3-8]|CAMRY|COROLLA|ACCORD|ALTIMA|SUNNY|YARIS|ELANTRA|ACCENT|CIVIC|SONATA|CERATO|SEDAN|CHARGER|AVALON|CROWN|MAXIMA|SENTRA|LANCER|ATTRAGE|AZERA|GRANDEUR|PEGAS|K[358]|OPTIMA|CADENZA|CITY|MAZDA\s*[36]|TAURUS|FUSION|MALIBU|IMPALA|CAPRICE|CRUZE|AVEO|ES|LS|GS|PASSAT|JETTA|[CES]-?CLASS|[CES]\s*\d{3})\b/,
  ],
];

/** The body a car's make and model say (none — they do not say). */
export function vehicleTypeOf(make: string, model: string): VehicleType | undefined {
  const text = ` ${make} ${model} `.toUpperCase();
  return RULES.find(([, re]) => re.test(text))?.[0];
}

/** The order the bodies are listed in. */
export const VEHICLE_TYPES: VehicleType[] = ['sedan', 'hatch', 'suv', 'mpv', 'pickup', 'van', 'bus', 'truck'];

/** As a fleet's report names it. */
export const VEHICLE_TYPE_EN: Record<VehicleType, string> = {
  pickup: 'Pickup',
  van: 'Van / Minibus',
  bus: 'Bus',
  truck: 'Truck',
  suv: 'SUV',
  mpv: 'MPV',
  sedan: 'Sedan',
  hatch: 'Hatchback',
};
