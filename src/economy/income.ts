/**
 * What earns (and later costs) money. Game events call these; tune the amounts here.
 */
import type { Pt } from '../sim/pathfinding';
import { transact, type Economy, type Transaction } from './economy';

export const PRICES = {
  admission: 2, // $ per traveller who passes inspection and is let into town
} as const;

/** A traveller passed inspection at the booth. `at`: where the "+$2" should appear (the inspector). */
export function travellerAdmitted(eco: Economy, at: Pt | null): Transaction | null {
  return transact(eco, PRICES.admission, 'admission', { at });
}
