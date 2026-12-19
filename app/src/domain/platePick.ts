import type { Emirate } from './types';

/*
 * v1.99 (the owner: «точность только 4 из 10 фотографий… мне нужно 10 из 10… если не будет справляться само приложение, подключать
 * AI-агента… если человеческий глаз видит номер, чтобы приложение тоже»): the plate of a check-in photo from its readers — the phone's
 * own (services/plateReader.ts: the characters, the lines) and the garage's AI (server `plate`: two of its stronger models, each on its
 * own). Measured 19/12 on the garage's 113 cover photos (111 with a plate the eye can read, the cards put right where the photo showed
 * another plate): the phone alone 41 right (44 once trained on them — the code beside a short Dubai number is not DUBAI's D) — and of
 * the numbers it called sure, one in four wrong; the two models agreed on 108, right every time (a code no eye could see left out
 * once); they differed twice. So: two readers agreeing make a plate sure — the two models, or one of them and the phone; otherwise it
 * is shown to be checked (orange). A plate with no code read is never sure of its code: every plate of the emirates has one.
 * v1.99.1 (the owner, after trying it: «само приложение… справляется… в большинстве случаев правильно… пускай приложение само без ИИ
 * распознает, а ИИ оставить по кнопке… минимизировать расходы токенов»): the phone alone is shown as sure as it says; the AI is asked
 * only by «Проверить ИИ» — one of its stronger models (server `plate`, `one`): sure when the phone read the same, or when the model
 * doubts no character of it and is sure of it (`ONE_SURE`; measured 19/12: one stronger model alone 109 of 111, never sure and wrong).
 */

/** One model's reading (the server cleans it: digits, letters, an emirate's code). */
export interface AiPlateRead {
  emirate: Emirate | '';
  code: string;
  number: string;
  /** Positions in code + number written together (1-based) the model could not read for certain. */
  unsure: number[];
  confidence: number;
  model?: string;
}

/** The phone's own reading (services/plateReader.ts `PlateFound`, the camera's frames' tally). */
export interface PhonePlate {
  emirate?: Emirate;
  code: string;
  number: string;
  sure: boolean;
  codeSure: boolean;
}

export interface PlateChoice {
  emirate?: Emirate;
  code: string;
  number: string;
  /** Two readers gave this number. */
  sure: boolean;
  /** Two readers gave this code with it (an empty code never). */
  codeSure: boolean;
  /** Whose reading it is: the AI's (agreed by its two models), the phone's, or one of each agreeing. */
  by: 'ai' | 'phone' | 'both';
}

const EMIRATES: readonly string[] = ['DXB', 'AUH', 'SHJ', 'AJM', 'RAK', 'UAQ', 'FUJ'];

/** How sure one model must say it is of its reading to be taken as sure alone (none of its characters doubted). */
export const ONE_SURE = 0.9;

/** The server's answer as readings (anything else — none). */
export function aiPlateReads(answer: unknown): AiPlateRead[] {
  const reads = (answer as { reads?: unknown } | undefined)?.reads;
  if (!Array.isArray(reads)) return [];
  const out: AiPlateRead[] = [];
  for (const r of reads as Record<string, unknown>[]) {
    const number = String(r?.number ?? '').replace(/\D/g, '');
    if (!/^\d{1,5}$/.test(number) || /^0+$/.test(number)) continue;
    const code = String(r?.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const emirate = String(r?.emirate ?? '').toUpperCase();
    out.push({
      emirate: EMIRATES.includes(emirate) ? (emirate as Emirate) : '',
      code: /^([A-Z]{1,3}|\d{1,2})$/.test(code) ? code : '',
      number,
      unsure: (Array.isArray(r?.unsure) ? r.unsure : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0),
      confidence: Math.max(0, Math.min(1, Number(r?.confidence) || 0)),
      ...(typeof r?.model === 'string' ? { model: r.model } : {}),
    });
  }
  return out;
}

/** The surer of two readings: fewer characters it doubted, then its own confidence. */
const surer = (a: AiPlateRead, b: AiPlateRead) => (a.unsure.length !== b.unsure.length ? (a.unsure.length < b.unsure.length ? a : b) : b.confidence > a.confidence ? b : a);

/**
 * The plate a check-in photo shows, from the phone's reading and the AI's (`ai` undefined — the AI was not asked or did not answer;
 * `[]` — it answered and read no plate). Nothing — no plate.
 */
export function pickPlateRead(phone: PhonePlate | undefined, ai: AiPlateRead[] | undefined): PlateChoice | undefined {
  const reads = ai?.filter((r) => r.number) ?? [];
  const phoneNum = phone?.number ?? '';
  // The AI not asked (v1.99.1: only by its button) or not there: the phone alone, as sure as it says — a code not read never sure.
  if (!ai) return phone && phoneNum ? { emirate: phone.emirate, code: phone.code, number: phoneNum, sure: phone.sure, codeSure: phone.sure && phone.codeSure && !!phone.code, by: 'phone' } : undefined;
  // The AI saw no plate of this car (the car far off, its plate cut off by the photo's edge, none on it): what the phone read stays —
  // to be checked.
  if (!reads.length) return phone && phoneNum ? { emirate: phone.emirate, code: phone.code, number: phoneNum, sure: false, codeSure: false, by: 'phone' } : undefined;
  const [a, b] = reads;
  const phoneSays = (r: AiPlateRead) => !!phoneNum && r.number === phoneNum;
  const phoneCode = (r: AiPlateRead) => !!r.code && !!phone?.code && r.code === phone.code && phoneSays(r);
  const done = (r: AiPlateRead, sure: boolean, codeSure: boolean, by: PlateChoice['by'], emirate = r.emirate): PlateChoice => ({
    emirate: emirate || phone?.emirate || undefined,
    code: r.code,
    number: r.number,
    sure,
    codeSure: codeSure && !!r.code,
    by,
  });
  if (b) {
    if (a.number === b.number) {
      // The two models agree on the number. Its code: theirs when they agree; one of theirs the phone read too; else the surer one's,
      // to be checked. The emirate: theirs when they agree, else the one with the agreed code.
      if (a.code === b.code) return done(a, true, true, phoneSays(a) ? 'both' : 'ai', a.emirate === b.emirate ? a.emirate : a.emirate || b.emirate);
      const byPhone = [a, b].find(phoneCode);
      if (byPhone) return done(byPhone, true, true, 'both');
      const pick = a.code && !b.code ? a : b.code && !a.code ? b : surer(a, b);
      return done(pick, true, false, 'ai');
    }
    // The two models differ: the one the phone read the same is the plate (two readers agree); else the surer one, to be checked.
    const byPhone = [a, b].find(phoneSays);
    if (byPhone) return done(byPhone, true, phoneCode(byPhone), 'both');
    return done(surer(a, b), false, false, 'ai');
  }
  // One model answered (v1.99.1: the button asks one): sure with the phone beside it — or alone, when it doubts none of the characters
  // and is sure of them (its doubts: positions in code + number written together).
  if (phoneSays(a)) return done(a, true, phoneCode(a) || selfSure(a).code, 'both');
  const own = selfSure(a);
  return done(a, own.number, own.code, 'ai');
}

/** One model's reading as sure as the model itself is: no character of the number (and of the code) doubted, said sure enough. */
function selfSure(r: AiPlateRead): { number: boolean; code: boolean } {
  const sure = r.confidence >= ONE_SURE;
  const number = sure && !r.unsure.some((p) => p > r.code.length);
  return { number, code: number && !!r.code && !r.unsure.some((p) => p <= r.code.length) };
}
