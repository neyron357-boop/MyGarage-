import type { DamageType } from '../../domain/types';

/**
 * A damage point's colour by its kind — on the drawings, the 3D car, its PDF and the customer's page of the car (v1.46: kept
 * apart from the drawings' React part, so the page of the car takes the 3D car without React).
 */
export const DAMAGE_COLORS: Record<DamageType, string> = {
  scratch: '#f08c00',
  dent: '#1c7ed6',
  chip: '#e8b600',
  crack: '#e03131',
  rust: '#a0522d',
  other: '#868e96',
};
