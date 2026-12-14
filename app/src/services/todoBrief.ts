import { briefItems, type BriefPick } from '../domain/todoBrief';
import type { Lang } from '../domain/types';
import { askAi } from './ai';

/*
 * v1.78.1 (the owner: «где озвучка — должно работать на основе ИИ, ИИ должен озвучить не полностью, а короткую версию, только
 * важные, без дублей»): the to-do list as a short briefing — the garage's AI picks what matters now and says each thing once
 * (`/api/ai/todo-voice`: its words, the lines they cover, and Gemini's own voice saying them). Nothing is kept: the words and the
 * voice live while they are said. No voice came — the words alone (the device says them with its own voice).
 */

export interface TodoBrief {
  /** The words of the briefing. */
  speech: string;
  /** The to-dos it covers (every one of a thing written twice). */
  ids: string[];
  /** How many of the things sent it left out. */
  left: number;
  /** Gemini's voice saying it — none when the voice did not come. */
  audio?: Blob;
}

interface Answer {
  speech?: string;
  said?: string[];
  left?: number;
  audio?: { type?: string; data?: string };
}

function blobOf(a: Answer['audio']): Blob | undefined {
  if (!a?.data) return undefined;
  try {
    const bin = atob(a.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: a.type || 'audio/wav' });
  } catch {
    return undefined;
  }
}

/** The briefing of these things — by the garage's AI; it failed — the error (the screen says the short one itself). */
export async function todoBrief(picks: BriefPick[], now: string, lang: Lang, opts: { voice?: boolean } = {}): Promise<TodoBrief> {
  const r = await askAi<Answer>('todo-voice', { items: briefItems(picks, now), lang, voice: opts.voice ?? true }, 'todo:brief', 90_000);
  const speech = String(r?.speech ?? '').trim();
  if (!speech) throw new Error('nothing said');
  const ids = (Array.isArray(r.said) ? r.said : []).flatMap((k) => picks[Number(/^t(\d+)$/.exec(String(k))?.[1]) - 1]?.ids ?? []);
  return { speech, ids: [...new Set(ids)], left: Math.max(0, Number(r.left) || 0), audio: blobOf(r.audio) };
}
