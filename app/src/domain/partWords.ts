/*
 * The words that say what a part is, as the garage and its suppliers write them (shared by domain/supplierThread.ts —
 * which request a message is about — and domain/supplierReply.ts — which line a price is for; until v1.94 they lived in
 * supplierThread.ts only).
 */

const norm = (s: string) =>
  s
    .replace(/\r/g, '')
    .replace(/[*_~]/g, ' ')
    .replace(/[‒-―−]/g, '-')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Short forms the garage's suppliers write («FR SHOCK», «RR BRAKE PAD»). v1.94: «RESERVOIR» is the tank («Coolant reservoir
 * tank» is the line «COOLANT TANK», not another part).
 */
const SHORT: Record<string, string> = {
  FR: 'FRONT',
  FRT: 'FRONT',
  RR: 'REAR',
  LH: 'LEFT',
  RH: 'RIGHT',
  BRK: 'BRAKE',
  PADS: 'PAD',
  BUSHING: 'BUSH',
  BUSHES: 'BUSH',
  BEARINGS: 'BEARING',
  ABSORBERS: 'ABSORBER',
  SHOCKS: 'SHOCK',
  RESERVOIR: 'TANK',
};

/** A word as a part's word: its short form spelled out, no plural «S». */
export const partWord = (w: string): string => {
  const s = SHORT[w] ?? w;
  return s.length > 4 && s.endsWith('S') && !s.endsWith('SS') ? s.slice(0, -1) : s;
};

/** A text's words, upper case, as part words are compared. */
export const partWordsOf = (s: string): string[] => norm(s).split(' ').filter(Boolean).map(partWord);

/**
 * The words that name a part (a dictionary of what the garage's suppliers are asked for, its parts' head words): a
 * message with one of them not on a request is about something else.
 */
export const PART_WORDS = new Set(
  (
    'ABSORBER ACTUATOR ALTERNATOR ARM AXLE BALL BATTERY BEARING BELT BLADE BLOWER BOLT BONNET BOOSTER BOOT BOTTLE BRAKE BULB BUMPER BUSH CABLE CALIPER CAMSHAFT CAP CARBURETOR CARTRIDGE CATALYTIC CHAIN CLAMP CLIP CLUTCH COIL COMPRESSOR CONDENSER COOLANT COOLER COVER CRANKSHAFT CYLINDER DIFFERENTIAL DISC DISK DRUM EVAPORATOR EXPANSION FAN FENDER FILTER FLUID FLYWHEEL FUSE GASKET GEAR GEARBOX GLASS GREASE GRILLE HANDLE HEADLIGHT HEATER HORN HOSE HUB IGNITION INJECTOR JOINT KNUCKLE LAMP LIGHT LINK MANIFOLD MIRROR MOTOR MOUNT MOUNTING MUFFLER NUT OIL PAD PAN PIPE PISTON PLATE PLUG PULLEY PUMP RACK RADIATOR RELAY RESERVOIR RING RIM ROD ROTOR SEAL SENSOR SHAFT SHOCK SILICON SILICONE SPRING STABILIZER STARTER STRUT SWITCH TANK THERMOSTAT THROTTLE TIE TYRE TIRE TURBO VALVE WASHER WIPER'
  ).split(' '),
);

/** The part words of a text. */
export function partWordsIn(text: string): string[] {
  return [...new Set(partWordsOf(text).filter((w) => PART_WORDS.has(w) || PART_WORDS.has(w.replace(/S$/, ''))))];
}
