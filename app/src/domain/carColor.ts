/*
 * The car's colour on the job card's 3D car (v1.38, the owner: «в зависимости от цвета автомобиля цвет 3D-модельки должен быть
 * таким же; дай ИИ для определения цвета»). The car's card keeps its colour as words (`Vehicle.color` — typed, from Eaglecart,
 * from a document, or the garage's AI off the car's photo); here those words become a paint: one of a garage's palette, its
 * colour and how metallic it is. Words the palette does not know — no paint (the car stays the app's light grey).
 */

/** The paints the job card draws a car in. */
export type PaintKey =
  | 'white'
  | 'pearl'
  | 'silver'
  | 'grey'
  | 'darkgrey'
  | 'black'
  | 'red'
  | 'maroon'
  | 'blue'
  | 'navy'
  | 'lightblue'
  | 'green'
  | 'beige'
  | 'brown'
  | 'gold'
  | 'yellow'
  | 'orange'
  | 'purple';

export interface Paint {
  /** The paint's colour (sRGB). */
  hex: string;
  /** How metallic: 0 a solid paint … 1 a strong metallic. */
  metal: number;
  /** As the car's card writes it (English — a customer's documents are in English). */
  en: string;
}

export const PAINTS: Record<PaintKey, Paint> = {
  white: { hex: '#f3f4f1', metal: 0.05, en: 'White' },
  pearl: { hex: '#ebe8df', metal: 0.35, en: 'Pearl White' },
  silver: { hex: '#bfc4ca', metal: 0.75, en: 'Silver' },
  grey: { hex: '#7c8289', metal: 0.6, en: 'Grey' },
  darkgrey: { hex: '#454a51', metal: 0.6, en: 'Dark Grey' },
  black: { hex: '#141618', metal: 0.3, en: 'Black' },
  red: { hex: '#b0121b', metal: 0.25, en: 'Red' },
  maroon: { hex: '#5a1119', metal: 0.45, en: 'Maroon' },
  blue: { hex: '#1f4f9e', metal: 0.5, en: 'Blue' },
  navy: { hex: '#1a2745', metal: 0.5, en: 'Dark Blue' },
  lightblue: { hex: '#86a9cc', metal: 0.45, en: 'Light Blue' },
  green: { hex: '#2e6638', metal: 0.4, en: 'Green' },
  beige: { hex: '#cbb895', metal: 0.45, en: 'Beige' },
  brown: { hex: '#5a3f2d', metal: 0.5, en: 'Brown' },
  gold: { hex: '#b59a5c', metal: 0.75, en: 'Gold' },
  yellow: { hex: '#e5bf17', metal: 0.15, en: 'Yellow' },
  orange: { hex: '#dc661a', metal: 0.2, en: 'Orange' },
  purple: { hex: '#4a2a68', metal: 0.5, en: 'Purple' },
};

/** The order the job card offers them in. */
export const PAINT_KEYS = Object.keys(PAINTS) as PaintKey[];

/**
 * The words of each paint in English, Russian and Arabic — the longer first (a «dark blue» is not «blue», a «pearl white» not
 * «white»). Matched as whole words or word starts (Russian endings: «белая», «серебристый»).
 */
const WORDS: [PaintKey, RegExp][] = [
  ['pearl', /\b(pearl|perl)\b|жемчуж|لؤلؤ/],
  ['navy', /\b(navy|dark\s*blue|midnight\s*blue)\b|т[её]мно[\s-]*син|كحلي|أزرق\s*غامق/],
  ['lightblue', /\b(light\s*blue|sky\s*blue|baby\s*blue)\b|голуб|светло[\s-]*син|سماوي|أزرق\s*فاتح/],
  ['darkgrey', /\b(dark\s*gr[ae]y|gun\s*metal|gunmetal|graphite|charcoal)\b|т[её]мно[\s-]*сер|графит|رمادي\s*غامق|فحمي/],
  ['maroon', /\b(maroon|burgundy|wine|bordeaux)\b|бордов|вишн|عنابي|خمري/],
  ['beige', /\b(beige|champagne|cream|sand)\b|беж|шампан|كريمي|بيج|شمبانيا/],
  ['white', /\b(white|wht)\b|бел|أبيض|ابيض/],
  ['silver', /\b(silver|slv)\b|серебр|فضي/],
  ['grey', /\b(gr[ae]y|gry)\b|сер(ый|ая|ого|ой|ые)?(?![а-яё])|мокрый\s*асфальт|رمادي|سكني/],
  ['black', /\b(black|blk)\b|ч[её]рн|أسود|اسود/],
  ['red', /\b(red)\b|красн|أحمر|احمر/],
  ['blue', /\b(blue)\b|син(ий|яя|его|ей)?(?![а-яё])|أزرق|ازرق/],
  ['green', /\b(green)\b|зел[её]н|أخضر|اخضر/],
  ['brown', /\b(brown|bronze)\b|коричн|бронз|بني/],
  ['gold', /\b(gold|golden)\b|золот|ذهبي/],
  ['yellow', /\b(yellow)\b|ж[её]лт|أصفر|اصفر/],
  ['orange', /\b(orange)\b|оранж|برتقالي/],
  ['purple', /\b(purple|violet)\b|фиолет|сирен|بنفسجي/],
];

/** The paint the car's colour words name (none — empty, or words the palette does not know). */
export function paintOf(color?: string): PaintKey | undefined {
  const text = (color ?? '').trim().toLowerCase();
  if (!text) return undefined;
  if ((PAINT_KEYS as string[]).includes(text)) return text as PaintKey;
  return WORDS.find(([, re]) => re.test(text))?.[0];
}

/** The garage's AI on the car's photo: its colour (one of the palette's keys) when it is a car. */
export function photoPaint(ai: { isCar?: boolean; color?: string } | undefined): PaintKey | undefined {
  if (!ai?.isCar) return undefined;
  return paintOf(ai.color);
}

/** A paint's light: how bright it is (0 black … 1 white) — the seams between panels drawn so that they still show. */
export function paintLight(key: PaintKey | undefined): number {
  const hex = key ? PAINTS[key].hex : '#e9ecef';
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
