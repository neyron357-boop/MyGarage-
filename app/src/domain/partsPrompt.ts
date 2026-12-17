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

const BODY: Record<string, string> = { pickup: 'Pickup', van: 'Van', bus: 'Bus', truck: 'Truck', suv: 'SUV', mpv: 'MPV / minivan', sedan: 'Sedan', hatch: 'Hatchback' };

export function partsAgentPrompt(car: PromptCar, parts: PromptPart[]): string {
  const vin = car.vin?.trim().toUpperCase();
  const name = [car.make, car.model].filter(Boolean).join(' ').trim();
  const lines: string[] = [];
  lines.push('You are an automotive parts research agent. Find the exact original (OEM) parts for the vehicle below and prepare ONE PDF for a mechanic.');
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
  ];
  steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  lines.push('');
  lines.push('RESULT — one PDF in English for the mechanic');
  lines.push('- One page per part: part name, OEM number(s), quantity, fits this VIN — yes/no and why.');
  lines.push('- The factory diagram large and clear, the part marked on it.');
  lines.push('- A real photo of the part.');
  lines.push('- Minimal text. No prices, no shops, no advertising.');
  lines.push('- Last page: one table — No. · Part · OEM number · Qty · Fits VIN.');
  lines.push('If something cannot be confirmed for this vehicle, say so plainly on its page instead of guessing.');
  return lines.join('\n');
}
