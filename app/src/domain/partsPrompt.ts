/*
 * A prompt for an AI agent instead of a bare list (v1.93, the owner: «в разделе отправки запросов поставщикам заменить кнопку
 * копирования на генерацию промпта для ИИ-агента: марка, модель, год, характеристики, VIN, список деталей; задача — поиск в
 * оригинальных электронных каталогах, проверка совместимости по VIN, OEM номера, точные заводские схемы, выделение деталей на
 * схемах, реальные фото деталей; ожидаемый результат — один PDF на английском для механика, минимум текста, крупные понятные схемы,
 * отмеченные детали, OEM номера, реальные фото»). Pure: the car and the parts in, the words to paste out — in English (the agent's
 * and the trade's language), only what the garage knows (nothing guessed: no VIN — no VIN line).
 */

export interface PromptCar {
  make?: string;
  model?: string;
  year?: number;
  engine?: string;
  type?: string;
  color?: string;
  vin?: string;
  /** Where the VIN says it was built — only when sure (domain/vin.ts `builtIn`). */
  built?: string;
}

export interface PromptPart {
  name: string;
  qty: number;
  detail?: string;
  partNumber?: string;
}

/**
 * v1.98 (the owner's note #89: «добавить в промпте для ии, чтобы также предоставлял контакты ближайших магазинов по этой детали, до 10
 * контактов»): where the garage is — its address (short, as on the requests) and its map link; the shops are looked for near it.
 * v1.107 (the owner: «сделать, чтобы контакты предоставил не в PDF, а в тексте»): the contacts are the agent's answer in words —
 * numbers to tap and copy — and the PDF is the mechanic's alone.
 */
export interface PromptGarage {
  address?: string;
  map?: string;
}

/** How many shops' contacts the agent gives (the owner's «до 10»). */
export const NEAR_SHOPS = 10;

const BODY: Record<string, string> = { pickup: 'Pickup', van: 'Van', bus: 'Bus', truck: 'Truck', suv: 'SUV', mpv: 'MPV / minivan', sedan: 'Sedan', hatch: 'Hatchback' };

export function partsAgentPrompt(car: PromptCar, parts: PromptPart[], garage: PromptGarage = {}): string {
  const vin = car.vin?.trim().toUpperCase();
  const name = [car.make, car.model].filter(Boolean).join(' ').trim();
  const where = garage.address?.trim();
  const map = garage.map?.trim();
  const lines: string[] = [];
  lines.push('You are an automotive parts research agent. Find the exact original (OEM) parts for the vehicle below: ONE PDF for a mechanic, and the nearest shops’ contacts as text in your reply.');
  lines.push('');
  lines.push('VEHICLE');
  if (car.make) lines.push(`- Make: ${car.make}`);
  if (car.model) lines.push(`- Model: ${car.model}`);
  if (car.year) lines.push(`- Year: ${car.year}`);
  if (car.engine?.trim()) lines.push(`- Engine: ${car.engine.trim()}`);
  if (car.type && BODY[car.type]) lines.push(`- Body: ${BODY[car.type]}`);
  if (car.color?.trim()) lines.push(`- Colour: ${car.color.trim()}`);
  if (vin) lines.push(`- VIN: ${vin}${car.built ? ` (built in ${car.built})` : ''}`);
  if (!name && !vin) lines.push('- (not known — ask before searching)');
  lines.push('- Market: UAE / GCC');
  lines.push('');
  lines.push('PARTS NEEDED');
  parts.forEach((p, i) => {
    const extra = [p.detail?.trim(), p.partNumber?.trim() ? `number on the job: ${p.partNumber.trim()}` : ''].filter(Boolean).join('; ');
    lines.push(`${i + 1}. ${p.name.trim()} — qty ${p.qty}${extra ? ` (${extra})` : ''}`);
  });
  lines.push('');
  lines.push('THE GARAGE');
  lines.push(`- Location: ${where || 'Dubai, UAE'}`);
  if (map) lines.push(`- Map: ${map}`);
  lines.push('');
  lines.push('TASK');
  const steps = [
    vin
      ? 'Decode the VIN and confirm the exact vehicle: model code, production date, engine, transmission, drive, market/region.'
      : 'Confirm the exact vehicle (model code, engine, transmission, market) from the data above; ask for the VIN if it is needed.',
    'Search each part in the manufacturer’s original electronic parts catalogue (EPC) for this vehicle — the official dealer catalogue first, then trusted EPC copies (e.g. 7zap, Partsouq, Amayama, Megazip, catcar.info, RockAuto). Never guess a number.',
    vin ? 'Check that every part fits this exact VIN: production date splits, options, left/right, front/rear. Name any split or alternative.' : 'Check fitment: production date splits, options, left/right, front/rear. Name any split or alternative.',
    'Give the OEM part number(s) for each part: the current number and any superseded one, and the quantity per vehicle.',
    'Take the exact factory exploded diagram for each part and mark the part on it clearly (circle or arrow and its callout number).',
    'Add a real photo of each part (the manufacturer’s, or a seller’s photo of the genuine part).',
    `Find up to ${NEAR_SHOPS} real shops nearest to the garage that can supply these parts for this vehicle — spare-parts shops and dealers’ parts counters (genuine or aftermarket), and used-parts yards for a used part: the shop’s name, its area, the distance from the garage, its phone and WhatsApp number, its Google Maps link, which of the parts it deals in. Only contacts you can check (Google Maps, the shop’s own site or listing) — never invent a name or a number; fewer than ${NEAR_SHOPS} found — give those.`,
  ];
  steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  lines.push('');
  lines.push('RESULT 1 — one PDF in English for the mechanic');
  lines.push('- One page per part: part name, OEM number(s), quantity, fits this VIN — yes/no and why.');
  lines.push('- The factory diagram large and clear, the part marked on it.');
  lines.push('- A real photo of the part.');
  lines.push('- Minimal text. No prices, no advertising, no shops or contacts.');
  lines.push('- One table — No. · Part · OEM number · Qty · Fits VIN.');
  lines.push('');
  lines.push(`RESULT 2 — the nearest shops, as plain text in your reply (NOT in the PDF, not as an image or a file)`);
  lines.push(`- Up to ${NEAR_SHOPS}, the nearest first, numbered, one short block each: shop name — area, distance; phone / WhatsApp in full with +971; Google Maps link; which of the parts.`);
  lines.push('- No table: the numbers and links must be easy to tap and copy on a phone.');
  lines.push('');
  lines.push('If something cannot be confirmed for this vehicle, say so plainly on its page (or in the text) instead of guessing.');
  return lines.join('\n');
}
