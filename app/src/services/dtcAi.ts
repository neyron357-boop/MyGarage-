import { codesOf, dtcAiOf, dtcKey, type DtcExplain } from '../domain/dtcAi';
import { carOf, diagCar } from '../domain/scanDiag';
import type { ScanDiag } from '../domain/types';
import { aiOn, askAi } from './ai';
import { aiTrust } from './aiTrust';

/*
 * The fault codes of an opened session explained by the garage's AI (v1.104). Only when a person opens the session — nothing reads
 * codes by itself. A code explained once is kept on this device (and for a year on the server, by its make, code and words): the
 * same code on the same make never costs another question, on any device or session.
 */

const KEY = 'mygarage.dtcAi.v1';
const MAX = 3000;
let memory: Map<string, DtcExplain> | undefined;

function mem(): Map<string, DtcExplain> {
  if (memory) return memory;
  memory = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as [string, DtcExplain][];
    for (const [k, v] of raw) {
      const ok = dtcAiOf(v);
      if (ok) memory.set(k, ok);
    }
  } catch {
    // a broken store — asked again
  }
  return memory;
}

function keep() {
  try {
    const all = [...mem().entries()];
    localStorage.setItem(KEY, JSON.stringify(all.slice(-MAX)));
  } catch {
    // the device's storage full — the server keeps them anyway
  }
}

const makeOf = (d: ScanDiag) => diagCar(d).make || carOf(d).make;

/** What this device already knows about the session's codes: the scanner's words of a code → its explanation. */
export function knownExplains(d: ScanDiag, lang: string): Map<string, DtcExplain> {
  const out = new Map<string, DtcExplain>();
  const m = mem();
  for (const c of codesOf(d)) {
    const e = m.get(dtcKey(lang, makeOf(d), c.code, c.text));
    if (e) out.set(`${c.code}|${c.text.toLowerCase()}`, e);
  }
  return out;
}

/** The key a code row finds its explanation by. */
export const rowKey = (code?: string | null, text?: string | null) => `${(code ?? '').trim().toUpperCase()}|${(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase()}`;

/** Asks for the codes this device does not know yet (one question); what came — kept. `left` — codes the AI did not explain. */
export async function explainDiag(d: ScanDiag, lang: string): Promise<{ got: Map<string, DtcExplain>; left: number }> {
  const make = makeOf(d);
  const missing = codesOf(d).filter((c) => !mem().has(dtcKey(lang, make, c.code, c.text)));
  let left = 0;
  if (missing.length && aiOn()) {
    const car = diagCar(d);
    const raw = carOf(d);
    const r = await askAi<{ codes?: unknown[]; left?: number }>(
      'dtc',
      { make, model: car.model, year: raw.year.raw ?? '', engine: raw.engine || raw.displacement, lang, codes: missing },
      `dtc:${d.id}`,
      100_000,
    );
    let n = 0;
    for (const a of r.codes ?? []) {
      const e = dtcAiOf(a);
      if (!e) continue;
      // the code it answers: its code and the scanner's words as the server read them (cut at 160), else the first of that code
      const said = String((a as { text?: string })?.text ?? '').toLowerCase();
      const c = missing.find((m) => m.code === e.code && m.text.slice(0, 160).toLowerCase() === said) ?? missing.find((m) => m.code === e.code);
      if (!c) continue;
      mem().set(dtcKey(lang, make, c.code, c.text), e);
      n++;
    }
    left = Number(r.left) || Math.max(0, missing.length - n);
    if (n) {
      keep();
      aiTrust('dtc', 'taken', n);
    }
  }
  return { got: knownExplains(d, lang), left };
}

/** Tests: the device's memory forgotten. */
export function forgetDtcMemory() {
  memory = undefined;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // none
  }
}
