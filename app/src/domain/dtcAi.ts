import type { ScanDiag } from './types';

/*
 * A fault code explained by the garage's AI (v1.104, the owner: «использовать ИИ мастерской для расшифровки кодов и понятное
 * описание каждой ошибки, но только те, которые открываю»): what the app takes of an answer and how a code is known again. Asked only
 * for a session a person opened (services/dtcAi.ts); the scanner's own words stay on the screen above it — the AI's are under them,
 * with its mark, never instead of them.
 */

export type DtcSeverity = 'high' | 'medium' | 'low';

export interface DtcExplain {
  code: string;
  title: string;
  meaning: string;
  causes: string[];
  check: string;
  severity: DtcSeverity;
  /** 0..1 — how sure the AI is that this is what the code means on this make. */
  sure: number;
}

/** Below it the AI's words are shown with «ИИ не уверен». */
export const DTC_SURE = 0.5;

const SEVERITY: DtcSeverity[] = ['high', 'medium', 'low'];
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** An answer as the app takes it: a title is a must; a number the AI made up for money — nothing of the kind is asked. */
export function dtcAiOf(raw: unknown): DtcExplain | undefined {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return undefined;
  const code = str(r.code, 16).toUpperCase();
  const title = str(r.title, 120);
  if (!code || !title) return undefined;
  const sure = Number(r.sure);
  return {
    code,
    title,
    meaning: str(r.meaning, 400),
    causes: (Array.isArray(r.causes) ? r.causes : []).map((c) => str(c, 100)).filter(Boolean).slice(0, 4),
    check: str(r.check, 240),
    severity: SEVERITY.includes(r.severity as DtcSeverity) ? (r.severity as DtcSeverity) : 'medium',
    sure: Number.isFinite(sure) ? Math.max(0, Math.min(1, sure)) : 0,
  };
}

/** A code known again by its make, its code, the scanner's words and the language (as the server keeps it). */
export const dtcKey = (lang: string, make: string, code: string, text?: string | null): string =>
  `${lang}|${make.trim().toLowerCase()}|${code.trim().toUpperCase()}|${(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase()}`;

/** The codes of a session to explain — each once, with its unit's name and the scanner's words. */
export function codesOf(d: ScanDiag): { code: string; text: string; unit: string }[] {
  const units = new Map(d.systems.map((s) => [s.id, s.name ?? s.nameId ?? '']));
  const seen = new Set<string>();
  const out: { code: string; text: string; unit: string }[] = [];
  for (const x of d.dtcs) {
    const code = (x.code ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{1,15}$/.test(code)) continue;
    const text = (x.description ?? '').replace(/\s+/g, ' ').trim();
    const k = `${code}|${text.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ code, text, unit: x.unknownSystem ? '' : units.get(x.systemId) ?? '' });
  }
  return out;
}
