/**
 * «Зам» on this device — three switches in «Оформление», each on unless turned off:
 *  — alive or still (v1.84, замечание владельца №63: «хочу, чтобы персонаж был живым, анимированным, с живыми и постоянными
 *    мимиками») — «Мимика Зама». Its face does not ask the system's «less motion»: the garage's PC has Windows' animations off, Chrome
 *    says «reduce» there, and the face stood dead — not a blink. Its moves are small, inside a nut; this switch is what stops them.
 *  — its sounds (v1.92, №80: «чтобы Зам звук издавал, разные звуки робототехника») — «Звуки Зама»;
 *  — it speaks by itself when its screen opens (v1.92, №81: «озвучка автоматическим должна быть») — «Зам говорит сам».
 */
const KEYS = { alive: 'mygarage.zamAlive', sound: 'mygarage.zamSound', voice: 'mygarage.zamVoice' } as const;
type Which = keyof typeof KEYS;

const subs = new Set<() => void>();
function read(w: Which): boolean {
  try {
    return localStorage.getItem(KEYS[w]) !== '0';
  } catch {
    return true;
  }
}
const now: Record<Which, boolean> = { alive: read('alive'), sound: read('sound'), voice: read('voice') };
function set(w: Which, v: boolean): void {
  now[w] = v;
  try {
    localStorage.setItem(KEYS[w], v ? '1' : '0');
  } catch {
    // ignore
  }
  subs.forEach((f) => f());
}

export const zamAlive = (): boolean => now.alive;
export const setZamAlive = (v: boolean): void => set('alive', v);
export const zamSoundOn = (): boolean => now.sound;
export const setZamSoundOn = (v: boolean): void => set('sound', v);
export const zamVoiceOn = (): boolean => now.voice;
export const setZamVoiceOn = (v: boolean): void => set('voice', v);

export function subscribeZamAlive(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}
