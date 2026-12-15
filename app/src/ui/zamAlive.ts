/**
 * «Зам» alive or still (v1.84, замечание владельца №63: «хочу, чтобы персонаж был живым, анимированным, с живыми и постоянными
 * мимиками») — this device, «Оформление → Мимика Зама», on unless turned off.
 *
 * Its face does not ask the system's «less motion»: the garage's PC has Windows' animations off, Chrome says «reduce» there, and the face
 * stood dead — not a blink. Its moves are small, inside a nut; this switch is what stops them.
 */
const KEY = 'mygarage.zamAlive';

let on = read();
const subs = new Set<() => void>();
function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}
export const zamAlive = (): boolean => on;
export function setZamAlive(v: boolean): void {
  on = v;
  try {
    localStorage.setItem(KEY, v ? '1' : '0');
  } catch {
    // ignore
  }
  subs.forEach((f) => f());
}
export function subscribeZamAlive(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}
