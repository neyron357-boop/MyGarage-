import type { OutPart } from './waOutbox';

/** A part kept without its bytes (room short, v1.18.7 Е14): with a recipe to make it again — fine; without — lost. */
export const lightPart = (p: OutPart): OutPart => (p.data ? { ...p, data: undefined, ...(p.remake ? {} : { lost: true }) } : p);
