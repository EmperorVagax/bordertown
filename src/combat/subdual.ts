/**
 * Subdual: non-lethal hits build up (shown as a blue bar that drains from full); at max the person drops,
 * knocked down but alive. Kept beside health (`health.ts`) and just as small, so recovery over time,
 * restraints or arrests can be added here later.
 */
import type { UnitType } from '../sim/templates';

export interface Resistance { value: number; max: number }
export interface SubdualResult { dealt: number; downed: boolean }

/** How much a person can take before dropping. Types not listed use the default. */
export const RESISTANCE_MAX: Partial<Record<UnitType, number>> & { default: number } = { default: 100 };
export const resistanceMax = (type: UnitType) => RESISTANCE_MAX[type] ?? RESISTANCE_MAX.default;

export const newResistance = (type: UnitType): Resistance => ({ value: 0, max: resistanceMax(type) });
export const isSubdued = (r: Resistance | undefined) => !!r && r.value >= r.max;
export const resistanceFraction = (r: Resistance) => Math.max(0, Math.min(1, r.value / r.max));

/** Fill the bar. Someone already down takes no more. */
export function applySubdual(r: Resistance, amount: number): SubdualResult {
  if (isSubdued(r)) return { dealt: 0, downed: false };
  const dealt = Math.min(r.max - r.value, Math.max(0, Math.round(amount)));
  r.value += dealt;
  return { dealt, downed: r.value >= r.max };
}
