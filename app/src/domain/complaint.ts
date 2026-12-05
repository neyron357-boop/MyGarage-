/*
 * The customer's complaint on the job card (v1.54, the owner: «там, где жалоба клиента, нужно добавить голосовой ввод, чтобы я на
 * русском всё это сказал, а там всё прописано было на английском, чётко… дословно сказал жалобу клиента, всё это должно
 * расшифроваться, перевести на английский и грамотно всё там прописаться»). The garage's AI writes it (server `P.complaint`); here —
 * only where it goes: after what is in the field, on a line of its own; and whether the field still has words to put in English.
 */

/** Letters the job card is not written in (Russian, Arabic): the field may be put in English by one tap. */
export function needsEnglish(text: string): boolean {
  return /[Ѐ-ӿ؀-ۿ]/.test(text);
}

/**
 * The AI's English put in the field: after what is there (a point of its own on a new line), not twice; an empty field — it alone.
 * The field still in Russian and nothing else in it is taken over by the same words in English (`replace`).
 */
export function withSaid(current: string, english: string, { replace = false }: { replace?: boolean } = {}): string {
  const said = english.trim();
  if (!said) return current;
  const was = current.trim();
  if (replace || !was) return said;
  if (was.toLowerCase().includes(said.toLowerCase())) return was;
  return `${was}\n${said}`;
}
