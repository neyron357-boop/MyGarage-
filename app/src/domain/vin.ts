/*
 * A car's VIN (ISO 3779): 17 characters of A–Z and 0–9 — never I, O or Q — the last four always digits. Read off
 * a photo it comes with the usual slips of reading — O for 0, I for 1, a space in the middle, a 5 for an S — that
 * its own rules catch: the length, the letters it never has, the digits at its end, the check digit (the 9th: on
 * every VIN made for North America and on many others), the maker's code (its first characters), the model year
 * (the 10th). A VIN is taken as read only when it proves itself — its check digit adding up, read so more than
 * once, or the same VIN read off two photos (the plate and the Mulkiya); anything less is offered to be looked at,
 * never written by itself. v1.55: the garage's AI reads the photo too, two of its models apart — a reader that errs otherwise
 * than the phone (`pickVin`: «both», «ai»).
 */

/** The characters a VIN is made of. */
export const VIN_CHARS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';
const VIN_RE = /^[A-HJ-NPR-Z0-9]{13}[0-9]{4}$/;

export const isVin = (s: string): boolean => VIN_RE.test(s);

const VALUE: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
  S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const WEIGHT = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

/** The check digit a VIN should carry in its 9th place ("X" for ten). */
export function vinCheckDigit(vin: string): string {
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const c = vin[i];
    sum += (c >= '0' && c <= '9' ? Number(c) : VALUE[c] ?? 0) * WEIGHT[i];
  }
  const r = sum % 11;
  return r === 10 ? 'X' : String(r);
}

export const checkDigitOk = (vin: string): boolean => isVin(vin) && vin[8] === vinCheckDigit(vin);

/** In how many places two VINs differ. */
const apart = (a: string, b: string) => [...a].filter((c, i) => c !== b[i]).length;

/**
 * A piece of read text in a VIN's own characters: upper case, no spaces, dashes or dots; the letters a VIN never
 * has read as the digits they must have been (O, Q → 0; I → 1).
 */
export function vinChars(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[OQ]/g, '0')
    .replace(/I/g, '1')
    .replace(/[^A-Z0-9]/g, '');
}

/** Words of a VIN's label, glued to the VIN by a reading ("CHASSISNO.JTM…", "VIN:JTM…"). */
const LABEL = /(CHASSIS|CHASS1S|VIN|V1N|FRAME|NUMBER|NO\.)(?=[A-Z0-9])/g;

const plausible = (v: string) => isVin(v) && /[A-Z]/.test(v) && (v.match(/\d/g)?.length ?? 0) >= 5;

/**
 * Every VIN in a text read off a photo, each once: whole words of 17 characters, or a VIN split by spaces into a
 * few whole words; a word longer than 17 only at its start or its end (a label or a stray mark glued to it) —
 * never a window cut across words, which only makes up VINs that are not there. `cut` — taken out of a longer
 * word (v0.25): a guess at where the VIN begins, not a reading of it; a word two or three too long (a plate's
 * stars read as a letter on each side) gives only a VIN that adds up — at its ends or in its middle.
 */
export function vinsRead(text: string): { vin: string; cut?: true }[] {
  const out = new Map<string, { vin: string; cut?: true }>();
  for (const line of text.split(/\r?\n/)) {
    const words = line
      .toUpperCase()
      .replace(LABEL, '$1 ')
      .split(/[\s:;,|/\\]+/)
      .map(vinChars)
      .filter(Boolean);
    for (let a = 0; a < words.length; a++) {
      const w = words[a];
      if (w.length > 17) {
        // One character over: a mark glued at one end. More: a VIN only where it adds up (a tyre's or a part's
        // long number holds a "VIN" at either end).
        for (const v of [w.slice(0, 17), w.slice(-17)]) if (plausible(v) && (w.length === 18 || checkDigitOk(v)) && !out.has(v)) out.set(v, { vin: v, cut: true });
        if (w.length <= 20)
          for (let k = 1; k < w.length - 17; k++) {
            const v = w.slice(k, k + 17);
            if (plausible(v) && checkDigitOk(v) && !out.has(v)) out.set(v, { vin: v, cut: true });
          }
        continue;
      }
      let joined = '';
      for (let b = a; b < words.length && b < a + 4 && joined.length < 17; b++) joined += words[b];
      // Read whole somewhere: no longer only a guess.
      if (joined.length === 17 && plausible(joined)) out.set(joined, { vin: joined });
    }
  }
  return [...out.values()];
}

export const vinsInText = (text: string): string[] => vinsRead(text).map((x) => x.vin);

/**
 * The characters a reading mixes up most — each with what it may really have been (both are VIN characters). Kept
 * short on purpose: every extra pair is one more way to "fix" a VIN into a wrong one that still adds up.
 */
const LOOKALIKE: Record<string, string> = {
  '0': 'D', D: '0', '8': 'B', B: '8', '5': 'S', S: '5', '2': 'Z', Z: '2', '6': 'G', G: '6',
  '1': '7L', '7': '1', L: '1', U: 'V', V: 'U', M: 'N', N: 'M',
};

/**
 * A VIN read with a check digit that does not add up: the one look-alike swap (or the check digit itself misread)
 * that makes it right — only when there is exactly one; otherwise nothing.
 */
export function fixByCheckDigit(vin: string): string | undefined {
  if (!isVin(vin) || checkDigitOk(vin)) return undefined;
  const fixes = new Set<string>();
  for (let i = 0; i < 17; i++) {
    for (const c of LOOKALIKE[vin[i]] ?? '') {
      const v = vin.slice(0, i) + c + vin.slice(i + 1);
      if (checkDigitOk(v)) fixes.add(v);
    }
  }
  return fixes.size === 1 ? [...fixes][0] : undefined;
}

/**
 * Several readings of the same VIN that each got a character or two wrong — in different places — voted into
 * one: at each place the character the readings were surest of (by how sure each was, or one vote each). Only
 * readings close to the most common one take part (another VIN on the photo does not). The vote never looks at
 * the check digit: a voted VIN that adds up proves itself as much as one read whole.
 */
export function voteVin(reads: { vin: string; conf?: number[] }[]): string | undefined {
  if (reads.length < 2) return undefined;
  const count = new Map<string, number>();
  for (const r of reads) count.set(r.vin, (count.get(r.vin) ?? 0) + 1);
  const common = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  const near = reads.filter((r) => apart(r.vin, common) <= 4);
  if (near.length < 2) return undefined;
  let out = '';
  for (let i = 0; i < 17; i++) {
    const score = new Map<string, number>();
    for (const r of near) score.set(r.vin[i], (score.get(r.vin[i]) ?? 0) + (r.conf?.[i] ?? 60));
    out += [...score.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  }
  return isVin(out) ? out : undefined;
}

/** The model year a VIN's 10th character tells — only the latest it may be that is not past next year. */
export function vinYear(vin: string, now = new Date()): number | undefined {
  const codes = 'ABCDEFGHJKLMNPRSTVWXY123456789';
  const i = codes.indexOf(vin[9] ?? '');
  if (!isVin(vin) || i < 0) return undefined;
  const last = now.getUTCFullYear() + 1;
  let year = 1980 + i;
  while (year + 30 <= last) year += 30;
  return year;
}

/** Makers by the first characters of their VINs — the ones a garage in the UAE sees most; brands of one maker together. */
const MAKERS: [makes: string[], prefixes: string[]][] = [
  [['toyota', 'lexus'], ['JT', '2T', '4T', '5T', 'MR0', 'MR1', 'MR2', '6T1', 'VNK', 'SB1', 'AHT', 'NMT', 'LTV', 'LFM', 'MHF', 'RKL', 'MBJ', '8AJ']],
  [['nissan', 'infiniti'], ['JN', '1N', '3N', '5N', 'MNT', 'VSK', 'SJN', 'MDH', 'VNV']],
  [['mitsubishi'], ['JA3', 'JA4', 'JA7', 'JMB', 'JMY', 'JMA', 'JMF', 'ML3', 'MMB', 'MMC', 'MMT', 'MMA', 'MME', '4A3', '4A4']],
  // Mitsubishi Fuso's trucks — a Mitsubishi to most of their owners.
  [['fuso', 'mitsubishi fuso', 'mitsubishi'], ['JL5', 'JL6', 'JL7']],
  [['honda', 'acura'], ['JH', '1HG', '2HG', '5FN', '5J6', '5J8', '19X', '19U', 'MRH', 'SHH', 'SHS', 'LUC', '7FA']],
  // v1.11: JM7, JM8 — the garage's Mazda SUVs (their VINs were «no maker known»)
  [['mazda'], ['JM1', 'JM3', 'JMZ', 'JM7', 'JM8', '1YV', '4F2', 'MM7', 'MM8', '3MZ', '3MD', '3MV', 'PE1']],
  [['hyundai', 'genesis'], ['KMH', 'KM8', 'KMF', 'KMT', 'KMJ', '5NP', '5NM', 'MAL', 'NLH', 'TMA', 'KMC']],
  [['kia'], ['KNA', 'KNC', 'KND', 'KNE', '5XY', '3KP', 'U5Y', 'U6Y', 'MZB', 'KNM']],
  [['suzuki'], ['JS', 'MA3', 'TSM', 'MBH', 'MMS']],
  [['isuzu'], ['JAA', 'JAL', 'JAC', 'MPA', 'MP1', '4S1']],
  [['subaru'], ['JF1', 'JF2', '4S3', '4S4']],
  [['ford', 'lincoln'], ['1F', '2F', '3F', 'WF0', 'MAJ', 'MNB', '6FP', 'NM0', '1L', '5L', '2L', '1Z', 'LVS']],
  // v1.11: 2CT — GM's Canadian plant (a GMC of the garage's was taken for a Chrysler by «2C»)
  [['chevrolet', 'gmc', 'cadillac', 'buick', 'hummer'], ['1G', '2G', '3G', 'KL', '5GA', '5GT', 'LSG', '6G', '2CT']],
  [['dodge', 'chrysler', 'jeep', 'ram'], ['1C', '2C', '3C', '1J', '1D', '2D', '3D', 'ZAC']],
  [['mercedes-benz', 'mercedes'], ['WDB', 'WDC', 'WDD', 'WDF', 'WMX', 'W1K', 'W1N', 'W1V', 'W1W', '4JG', '55S']],
  [['bmw', 'mini'], ['WBA', 'WBS', 'WBX', 'WBY', '5UX', '5YM', '4US', 'WMW']],
  [['audi'], ['WAU', 'WA1', 'TRU', 'WUA']],
  [['volkswagen', 'vw'], ['WVW', 'WVG', 'WV1', 'WV2', '3VW', '1VW', '9BW', 'AAV']],
  [['porsche'], ['WP0', 'WP1']],
  [['land rover', 'range rover'], ['SAL']],
  [['jaguar'], ['SAJ', 'SAD']],
  [['volvo'], ['YV1', 'YV4', 'LYV']],
  [['peugeot'], ['VF3', 'VR3']],
  [['renault', 'dacia'], ['VF1', 'VF6', 'UU1']],
  [['citroen'], ['VF7']],
  [['fiat'], ['ZFA']],
  [['alfa romeo'], ['ZAR']],
  [['maserati'], ['ZAM']],
  [['ferrari'], ['ZFF']],
  [['lamborghini'], ['ZHW']],
  [['bentley'], ['SCB']],
  [['rolls-royce', 'rolls royce'], ['SCA']],
  [['aston martin'], ['SCF']],
  [['tesla'], ['5YJ', '7SA', 'LRW', 'XP7']],
  [['mg'], ['LSJ', 'SAR']],
  [['geely'], ['LB3', 'L6T']],
  [['chery'], ['LVV']],
  [['haval', 'great wall', 'gwm'], ['LGW']],
  [['changan'], ['LS5']],
  [['byd'], ['LGX', 'LC0']],
  [['ssangyong'], ['KPT']],
  // v1.11: a JAC of the garage's
  [['jac'], ['LJ1', 'LJ8']],
];

const plainMake = (s: string) => s.toLowerCase().replace(/[-_.]/g, ' ').replace(/\s+/g, ' ').trim();

function makersOf(vin: string): string[] | undefined {
  let best: [string[], number] | undefined;
  for (const [makes, prefixes] of MAKERS)
    for (const p of prefixes) if (vin.startsWith(p) && (!best || p.length > best[1])) best = [makes, p.length];
  return best?.[0];
}

/** The maker a VIN's first characters belong to, when it is one of those known. */
export const vinMaker = (vin: string): string | undefined => makersOf(vin)?.[0];

/**
 * Where the VIN says the car was built (ISO 3780: its first character is the region, the second narrows it to a country) —
 * as a country's code (ISO 3166). For the parts catalogues (v0.49: a Camry built in Japan for the Gulf and one built in the
 * USA take different numbers) and, v1.11, said with the car — on the job and to the suppliers («Made in Japan»): the
 * owner — «узнавать… страну производителя, то есть японский, корейский, американский… при отправке запроса поставщикам —
 * чтобы это тоже отображалось». The VIN tells where the car was built, not the market it was made for (a Tahoe built in the
 * USA may be a Gulf one). A pair no country has — none.
 */
export function vinCountry(vin: string): string | undefined {
  const v = vin.trim().toUpperCase();
  if (v.length < 3) return undefined;
  const a = v[0];
  const i = ISO_ORDER.indexOf(v[1]);
  if (i < 0) return undefined;
  for (const [first, from, to, code] of ISO_REGIONS) if (first === a && i >= ISO_ORDER.indexOf(from) && i <= ISO_ORDER.indexOf(to)) return code;
  return undefined;
}

/** The order of a VIN's second character in ISO 3780's ranges: the letters, then 1 to 9, then 0. */
const ISO_ORDER = 'ABCDEFGHJKLMNPRSTUVWXYZ1234567890';

/** ISO 3780's regions: the first character, the second's range, the country. */
const ISO_REGIONS: [string, string, string, string][] = [
  ['A', 'A', 'H', 'ZA'], ['A', 'J', 'N', 'CI'],
  ['B', 'A', 'E', 'AO'], ['B', 'F', 'K', 'KE'], ['B', 'L', 'R', 'TZ'],
  ['C', 'A', 'E', 'BJ'], ['C', 'F', 'K', 'MG'], ['C', 'L', 'R', 'TN'],
  ['D', 'A', 'E', 'EG'], ['D', 'F', 'K', 'MA'], ['D', 'L', 'R', 'ZM'],
  ['E', 'A', 'E', 'ET'], ['E', 'F', 'K', 'MZ'],
  ['F', 'A', 'E', 'GH'], ['F', 'F', 'K', 'NG'],
  ['J', 'A', '0', 'JP'],
  ['K', 'A', 'E', 'LK'], ['K', 'F', 'K', 'IL'], ['K', 'L', 'R', 'KR'], ['K', 'S', '0', 'KZ'],
  ['L', 'A', '0', 'CN'],
  ['M', 'A', 'E', 'IN'], ['M', 'F', 'K', 'ID'], ['M', 'L', 'R', 'TH'], ['M', 'S', '0', 'MM'],
  ['N', 'A', 'E', 'IR'], ['N', 'F', 'K', 'PK'], ['N', 'L', 'R', 'TR'],
  ['P', 'A', 'E', 'PH'], ['P', 'F', 'K', 'SG'], ['P', 'L', 'R', 'MY'],
  ['R', 'A', 'E', 'AE'], ['R', 'F', 'K', 'TW'], ['R', 'L', 'R', 'VN'], ['R', 'S', '0', 'SA'],
  ['S', 'A', 'M', 'GB'], ['S', 'N', 'T', 'DE'], ['S', 'U', 'Z', 'PL'], ['S', '1', '4', 'LV'],
  ['T', 'A', 'H', 'CH'], ['T', 'J', 'P', 'CZ'], ['T', 'R', 'V', 'HU'], ['T', 'W', '1', 'PT'],
  ['U', 'H', 'M', 'DK'], ['U', 'N', 'T', 'IE'], ['U', 'U', 'Z', 'RO'], ['U', '5', '7', 'SK'],
  ['V', 'A', 'E', 'AT'], ['V', 'F', 'R', 'FR'], ['V', 'S', 'W', 'ES'], ['V', 'X', '2', 'RS'], ['V', '3', '5', 'HR'], ['V', '6', '0', 'EE'],
  ['W', 'A', '0', 'DE'],
  ['X', 'A', 'E', 'BG'], ['X', 'F', 'K', 'GR'], ['X', 'L', 'R', 'NL'], ['X', 'S', 'W', 'RU'], ['X', 'X', '2', 'LU'], ['X', '3', '0', 'RU'],
  ['Y', 'A', 'E', 'BE'], ['Y', 'F', 'K', 'FI'], ['Y', 'L', 'R', 'MT'], ['Y', 'S', 'W', 'SE'], ['Y', 'X', '2', 'NO'], ['Y', '3', '5', 'BY'], ['Y', '6', '0', 'UA'],
  ['Z', 'A', 'R', 'IT'], ['Z', 'X', '2', 'SI'], ['Z', '3', '5', 'LT'], ['Z', '6', '0', 'RU'],
  ['1', 'A', '0', 'US'], ['4', 'A', '0', 'US'], ['5', 'A', '0', 'US'],
  ['2', 'A', '0', 'CA'],
  ['3', 'A', 'W', 'MX'], ['3', 'X', '7', 'CR'], ['3', '8', '9', 'KY'],
  ['6', 'A', 'W', 'AU'],
  ['7', 'A', 'E', 'NZ'], ['7', 'F', '0', 'US'],
  ['8', 'A', 'E', 'AR'], ['8', 'F', 'K', 'CL'], ['8', 'L', 'R', 'EC'], ['8', 'S', 'W', 'PE'], ['8', 'X', '2', 'VE'],
  ['9', 'A', 'E', 'BR'], ['9', 'F', 'K', 'CO'], ['9', 'L', 'R', 'PY'], ['9', 'S', 'W', 'UY'], ['9', 'X', '2', 'TT'], ['9', '3', '9', 'BR'],
];

/** The countries the catalogues are ordered by, in English (v0.49). */
const BUILT_NAMES: Record<string, string> = { US: 'USA', CA: 'Canada', MX: 'Mexico', JP: 'Japan', KR: 'Korea', CN: 'China', IN: 'India', ID: 'Indonesia', TH: 'Thailand', DE: 'Germany', GB: 'UK', FR: 'France', AU: 'Australia', SE: 'Sweden', IT: 'Italy', TR: 'Turkey', ZA: 'South Africa', AE: 'UAE', TW: 'Taiwan', ES: 'Spain' };

/** Where the VIN says the car was built, in English (the catalogues' order — domain/vinCatalogs.ts). */
export function vinBuilt(vin: string): string | undefined {
  const c = vinCountry(vin);
  return c ? (BUILT_NAMES[c] ?? c) : undefined;
}

/**
 * Where the car was built, said only when sure (v1.11: «если не уверен — не показывать поставщику»): the VIN whole, and its
 * maker's code the card's own make — or, the maker's code not known, the VIN adding up by its check digit. A maker's code of
 * another make, a VIN that neither matches its make nor adds up — not said.
 */
export function builtIn(vin: string | undefined, make?: string): string | undefined {
  const v = (vin ?? '').trim().toUpperCase();
  if (!isVin(v)) return undefined;
  const m = makeMatches(v, make);
  if (m === false || (m !== true && !checkDigitOk(v))) return undefined;
  return vinCountry(v);
}

/** Whether the table knows this make's maker codes (v1.11). */
export function knownMake(make?: string): boolean {
  const m = make ? plainMake(make) : '';
  return !!m && MAKERS.some(([makes]) => makes.some((x) => m === x || m.startsWith(`${x} `)));
}

/** Whether the VIN is one of the car's maker's: yes, no — or not known (the code or the car's make unknown). */
export function makeMatches(vin: string, make?: string): boolean | undefined {
  const makes = makersOf(vin);
  const m = make ? plainMake(make) : '';
  if (!makes || !m) return undefined;
  return makes.some((x) => m === x || m.startsWith(`${x} `));
}

/**
 * The model year printed on a Mulkiya ("Model 2016", "Model Year: 2016"), out of the text read off it — only a
 * year beside its label (the card's other years are dates: registration, expiry, insurance).
 */
export function mulkiyaYear(text: string, now = new Date()): number | undefined {
  const last = now.getUTCFullYear() + 1;
  const words = text
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    if (!/^(MODEL|MODE1|M0DEL|YEAR)$/.test(words[i])) continue;
    // The value follows its label within a few words (the card's two columns may put another label between).
    for (let k = i + 1; k < words.length && k <= i + 4; k++) {
      const y = /^(19|20)\d{2}$/.test(words[k]) ? Number(words[k]) : NaN;
      if (y >= 1970 && y <= last) return y;
    }
  }
  return undefined;
}

/**
 * One VIN read off one photo (`source` — the photo; `from` — as it was read, when its check digit made it right;
 * `conf` — how sure the reading was of each character, 0–100, when known; `cut` — taken out of a longer word:
 * where it begins was guessed, so it is a VIN to look at, never one read plainly).
 */
export interface VinRead {
  vin: string;
  source: string;
  from?: string;
  conf?: number[];
  cut?: boolean;
  /** Read by the characters' shapes (v0.35, domain/vinGlyphs.ts): one reader — however many of its readings say it, they are one. */
  shapes?: boolean;
  /**
   * v1.55: read by the garage's AI (the model that read it — `aiVinReads`): a reader of its own beside the phone's. Its `source` is
   * the photo (two models on one photo are one photo).
   */
  ai?: string;
}

/**
 * How many times a VIN was read plainly (not fitted to its check digit, not cut out of a longer word): the shapes'
 * readings of it count once — and when the shapes read it, the engine's reading that held it in a longer word ("…552TT":
 * a screw read as letters) counts too: the shapes found where it begins and ends, the engine read the same seventeen.
 */
export function plainReads(reads: VinRead[], vin: string): number {
  let n = 0;
  let shaped = false;
  let held = false;
  for (const r of reads) {
    // (v1.55: the AI's readings are counted on their own — `aiReaders`)
    if (r.vin !== vin || r.from || r.ai) continue;
    if (r.shapes) shaped ||= !r.cut;
    else if (r.cut) held = true;
    else n++;
  }
  return n + (shaped ? 1 + (held ? 1 : 0) : 0);
}

/**
 * The shapes read the same line otherwise (v0.35): a reading of theirs a character or three off this VIN — two readers
 * that disagree. The check digit cannot settle it where the two read look-alikes it weighs the same (J and 1, S and B):
 * the engine's J read as a 1 twice adds up all the same.
 */
export function shapesDisagree(reads: VinRead[], vin: string): boolean {
  return reads.some((r) => r.shapes && !r.cut && !r.from && r.vin !== vin && apart(r.vin, vin) <= 3);
}

/** v1.55: the models of the garage's AI that read this VIN (two models — two readers). */
export function aiReaders(reads: VinRead[], vin: string): Set<string> {
  return new Set(reads.filter((r) => r.ai && r.vin === vin).map((r) => r.ai!));
}

/**
 * v1.55: the places a reading of the garage's AI said it could not read for certain (its `conf` under 80) — looked at first.
 */
function aiUnsure(reads: VinRead[], vin: string): number[] {
  const out = new Set<number>();
  for (const r of reads) if (r.ai && r.vin === vin && r.conf?.length === 17) r.conf.forEach((c, i) => c < 80 && out.add(i));
  return [...out];
}

/**
 * v1.55: the phone read nearly this VIN (a character or two off — the usual slips of reading, never another VIN): what it read
 * stands beside the AI's, character by character.
 */
function phoneNear(reads: VinRead[], vin: string): boolean {
  return reads.some((r) => !r.ai && !r.cut && r.vin !== vin && apart(r.vin, vin) <= 2);
}

/**
 * The AI's answer about a photo of a VIN (server: `vinPhoto`) as the readings `pickVin` weighs: each model's VIN — its characters
 * as a VIN has them, 17 or nothing — on `source` (the photo), the places it was unsure of with a low `conf`; the printed model year.
 */
export function aiVinReads(answer: { reads?: { vin?: string; unsure?: number[]; year?: number; model?: string }[] } | undefined, source: string, now = new Date()): { reads: VinRead[]; years: number[] } {
  const reads: VinRead[] = [];
  const years: number[] = [];
  const last = now.getUTCFullYear() + 1;
  for (const [k, r] of (answer?.reads ?? []).entries()) {
    const vin = vinChars(String(r?.vin ?? ''));
    const model = String(r?.model ?? '').trim() || `ai${k + 1}`;
    if (isVin(vin)) {
      const unsure = new Set((Array.isArray(r?.unsure) ? r.unsure : []).map(Number).filter((n) => n >= 1 && n <= 17));
      reads.push({ vin, source, ai: model, conf: Array.from({ length: 17 }, (_, i) => (unsure.has(i + 1) ? 40 : 97)) });
    }
    const y = Number(r?.year);
    if (Number.isInteger(y) && y >= 1970 && y <= last) years.push(y);
  }
  return { reads, years };
}

export interface VinPick {
  vin?: string;
  year?: number;
  /** The VIN proved itself: its check digit, or two photos read the same. */
  sure: boolean;
  /** The year is the Mulkiya's printed one (agreeing with the VIN's), or a sure VIN's own. */
  yearSure: boolean;
  /**
   * How it proved itself. v1.55: «both» — the phone and the garage's AI read it the same; «ai» — two of the AI's models read it the
   * same, and its check digit adds up, its maker's code is the car's make's, or the phone read it a character or two off.
   */
  why?: 'check' | 'photos' | 'both' | 'ai';
  /** v1.55: the garage's AI read this VIN (on the sheet — its mark). */
  ai?: boolean;
  /** The VIN's maker by its code, and whether it is the car's. */
  maker?: string;
  makeOk?: boolean;
  /** Places where the reads differ or a look-alike was swapped: to look at first. */
  doubt: number[];
}

/**
 * The VIN and the year out of all that was read off a car's photos. A VIN is sure when its check digit adds up
 * and it was read so more than once (one lucky misreading may add up too) — its maker not another make's — or two
 * different photos read the same VIN; a VIN fixed by its check digit needs a second photo too. The year: the
 * Mulkiya's, when the VIN does not say otherwise; else a sure VIN's own — only one that carries a check digit (a
 * VIN made for elsewhere may not tell its year in the 10th place).
 */
export function pickVin(reads: VinRead[], years: number[], car: { make?: string } = {}, now = new Date()): VinPick {
  const by = new Map<string, { votes: number; plain: number; sources: Set<string> }>();
  for (const r of reads) {
    const e = by.get(r.vin) ?? { votes: 0, plain: 0, sources: new Set<string>() };
    e.votes++;
    e.sources.add(r.source);
    by.set(r.vin, e);
  }
  // Read as it is: not fitted to its check digit, not cut out of a longer word (the shapes' readings once).
  for (const [vin, e] of by) e.plain = plainReads(reads, vin);
  const scored = [...by.entries()].map(([vin, e]) => {
    const adds = checkDigitOk(vin);
    const check = adds && e.plain >= 2;
    const fixed = !e.plain;
    const make = makeMatches(vin, car.make);
    // v1.11: a VIN whose first two characters are no country's (ISO 3780) is no VIN — a card's other numbers read as one
    // and adding up by chance (the garage's photos: a Mulkiya's front, its plate, dates and policy number, «proved» so).
    const real = !!vinCountry(vin);
    // …and a car whose make the table knows proves only a VIN of that make's codes: a maker code nobody has is a card's
    // numbers read as a VIN (measured on the garage's 46 photos: it took away the one false proof, none of the right ones).
    const strange = make === undefined && knownMake(car.make);
    // v1.55 (the owner: «каждый третий VIN считается неправильным… комбинировано с ИИ мастерской… чтобы прям на 100 % точно»): the
    // garage's AI reads the photo too — a reader of its own. The phone's reading and the AI's the same — two readers that err
    // differently agree (`both`); two of the AI's models the same — and something of the car's own says yes too: the check digit,
    // the maker's code of the car's make, or the phone's reading a slip or two off (`twoAi`); one of them unsure of a character —
    // not proven by the AI.
    const ai = aiReaders(reads, vin);
    const both = ai.size >= 1 && e.plain >= 1;
    const twoAi = ai.size >= 2 && !aiUnsure(reads, vin).length && (adds || make === true || (!!vinMaker(vin) && phoneNear(reads, vin)));
    // Two photos read the same; or it adds up, read so twice — and the shapes did not read it otherwise.
    const proven = real && !strange && make !== false && ((check && !shapesDisagree(reads, vin)) || e.sources.size >= 2 || both || twoAi);
    // A VIN that adds up only once fitted (a look-alike swapped) still ranks above the misreading it was fitted from —
    // unless that was read so again and again (v0.25): a line read the same however its picture was prepared, by both
    // engines, is read right, and its VIN one made for elsewhere, with no check digit (a Gulf Toyota's "JTMHV05J…").
    const source = fixed ? Math.max(0, ...reads.filter((r) => r.vin === vin && r.from).map((r) => by.get(r.from!)?.plain ?? 0)) : 0;
    const fitting = fixed ? 2 + 3 * Math.max(0, source - 1) : 0;
    // Adding up counts for nothing in a guess cut out of a longer word, and only that (it was taken because it adds up).
    const guessed = reads.every((r) => r.vin !== vin || r.cut);
    // (v1.55: the AI reads a line as a person does — its VIN first among the phone's misreadings of the same line)
    const score = e.votes + 4 * e.sources.size + (check ? 12 : adds && !guessed ? 6 : 0) + (make === true ? 4 : make === false ? -8 : 0) - fitting - (real ? 0 : 20) + 10 * ai.size;
    return { vin, e, check, make, proven, score, both, twoAi, ai: ai.size > 0 };
  });
  // …and above one the other reads are farther from (v0.25): of two that add up only once fitted, the one most reads
  // are a character or two off (a misreading here and there) — not the one fitted from a single reading.
  for (const x of scored) for (const [vin, e] of by) if (vin !== x.vin && apart(vin, x.vin) <= 2) x.score += e.votes;
  scored.sort((a, b) => b.score - a.score || a.vin.localeCompare(b.vin));
  const top = scored[0];
  // The Mulkiya's printed year: sure only when every read of it says the same, and more than one did.
  const tally = new Map<number, number>();
  for (const y of years) tally.set(y, (tally.get(y) ?? 0) + 1);
  const printed = [...tally.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0];
  const printedSure = printed !== undefined && tally.size === 1 && (tally.get(printed) ?? 0) >= 2;
  if (!top) return { year: printed, yearSure: printedSure, sure: false, doubt: [] };

  // Proven, and no other VIN proven beside it (two photos of two cars, two VINs that both add up: ask).
  const sure = top.proven && !scored.slice(1).some((x) => x.proven);
  const why = !sure ? undefined : top.check ? 'check' : top.e.sources.size >= 2 ? 'photos' : top.both ? 'both' : 'ai';
  // To look at first: where other reads of it disagree (a different VIN altogether marks nothing), and where a
  // look-alike was swapped to make it add up.
  const doubt = new Set<number>();
  for (const other of scored.slice(1)) if (apart(other.vin, top.vin) <= 4) for (let i = 0; i < 17; i++) if (other.vin[i] !== top.vin[i]) doubt.add(i);
  for (const r of reads) if (r.vin === top.vin && r.from) for (let i = 0; i < 17; i++) if (r.from[i] !== r.vin[i]) doubt.add(i);
  // …and characters the reading itself was unsure of (in every read of it that says how sure it was).
  const confident = reads.filter((r) => r.vin === top.vin && r.conf?.length === 17);
  if (confident.length) for (let i = 0; i < 17; i++) if (confident.every((r) => r.conf![i] < 80)) doubt.add(i);
  // …and (v1.55) what the AI said it could not read for certain.
  for (const i of aiUnsure(reads, top.vin)) doubt.add(i);

  // A VIN with a check digit tells its model year in the 10th place; one made for elsewhere may not.
  const own = top.check ? vinYear(top.vin, now) : undefined;
  const year = printed ?? (sure ? own : undefined);
  // The printed year read the same over and over (and not against the VIN's), or once and just what a sure VIN says
  // — two things that agree; with no printed year, a sure VIN's own.
  const yearSure =
    printed !== undefined ? (printedSure && (own === undefined || own === printed)) || (sure && own === printed) : sure && own !== undefined;
  return { vin: top.vin, year, sure, yearSure, why, ...(top.ai ? { ai: true } : {}), maker: vinMaker(top.vin), makeOk: top.make, doubt: [...doubt].sort((a, b) => a - b) };
}

/** The fewest single-character changes between two strings, with where each character of `ref` went in `text` (−1 — nowhere). */
function alignTo(ref: string, text: string): { cost: number; at: number[] } {
  const n = ref.length;
  const m = text.length;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => [i, ...new Array<number>(m).fill(0)]);
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] === text[j - 1] ? 0 : 1));
  const at = new Array<number>(n).fill(-1);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (d[i][j] === d[i - 1][j - 1] + (ref[i - 1] === text[j - 1] ? 0 : 1)) (at[i - 1] = j - 1), i--, j--;
    else if (d[i][j] === d[i - 1][j] + 1) i--;
    else j--;
  }
  return { cost: d[n][m], at };
}

/**
 * How many of the readings of lines say nearly this (v0.25; within `within` characters changed, dropped or added).
 * A VIN's line reads much the same however its picture is prepared; a line that is not one — bars, a pattern,
 * words upside down — reads differently every time, and what it once read as 17 characters is no VIN.
 */
export function readingsNear(vin: string, texts: string[], within = 3): number {
  let n = 0;
  for (const raw of texts) {
    const t = vinChars(raw);
    if (Math.abs(t.length - 17) <= within && alignTo(vin, t).cost <= within) n++;
  }
  return n;
}

/**
 * One VIN out of many imperfect readings of the same line (v0.25) — two engines, several ways of preparing the
 * picture, each wrong in a place or two but not the same ones: the readings are laid over the 17-character one that
 * most of them are near (a dropped or doubled character does not shift the rest; a reading of another line — the
 * engine's number, a line read upside down — is near nothing and stays out), every place keeps what was read there, and of all the
 * ways to pick one character a place, the best-supported one whose check digit adds up is the VIN — if no other that
 * adds up comes close. Every character of it was read by something; only their meeting in one VIN is new — so it is
 * a VIN to look at (`from` — the commonest reading), proven only when something else says the same (a barcode,
 * another photo).
 */
export function solveVin(texts: string[]): { vin: string; from: string } | undefined {
  const all = texts.map(vinChars).filter((t) => t.length >= 15 && t.length <= 19);
  const whole = all.filter((t) => t.length === 17);
  if (all.length < 2 || !whole.length) return undefined;
  // The reading the others are laid over: the one most of them are near, then the nearest to them all.
  const near = [...new Set(whole)]
    .map((ref) => {
      const laid = all.map((t) => ({ t, a: alignTo(ref, t) })).filter((x) => x.a.cost <= 5);
      return { ref, laid, cost: laid.reduce((sum, x) => sum + x.a.cost, 0) };
    })
    .sort((a, b) => b.laid.length - a.laid.length || a.cost - b.cost || a.ref.localeCompare(b.ref))[0];
  const { ref, laid } = near;
  const used = laid.length;
  if (used < 2) return undefined;
  const seen: Map<string, number>[] = Array.from({ length: 17 }, () => new Map());
  for (const { t, a } of laid) a.at.forEach((j, i) => j >= 0 && seen[i].set(t[j], (seen[i].get(t[j]) ?? 0) + 1));
  // What each place may be: what was read there, best supported first — at most three; the last four are digits.
  const options = seen.map((m, i) =>
    [...m.entries()]
      .filter(([c]) => VIN_CHARS.includes(c) && (i < 13 || (c >= '0' && c <= '9')))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([c, n]) => ({ c, w: Math.log((n + 0.5) / (used + 1.5)) })),
  );
  if (options.some((o) => !o.length)) return undefined;
  let ways = 1;
  for (const o of options) ways *= o.length;
  if (ways > 20_000) return undefined;
  const found: { vin: string; w: number }[] = [];
  const walk = (i: number, vin: string, w: number) => {
    if (i === 17) {
      if (checkDigitOk(vin)) found.push({ vin, w });
      return;
    }
    for (const o of options[i]) walk(i + 1, vin + o.c, w + o.w);
  };
  walk(0, '', 0);
  found.sort((a, b) => b.w - a.w);
  // The only one that adds up, or clearly better supported than the next.
  if (!found.length || (found[1] && found[0].w - found[1].w < Math.log(2))) return undefined;
  return { vin: found[0].vin, from: ref };
}
