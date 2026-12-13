/**
 * What earns (and later costs) money. Game events call these; tune the amounts here.
 */
import type { Pt } from '../sim/pathfinding';
import { transact, type Economy, type Transaction } from './economy';

export const PRICES = {
  admission: 2,    // $ per traveller who passes inspection and is let into town
  carAdmission: 4, // $ per car that clears the road checkpoint
  seizure: 15,     // $ reward for contraband found in a car
  smuggled: 20,    // $ penalty when a smuggler's car gets through
} as const;

/** A traveller passed inspection at the booth. `at`: where the "+$2" should appear (the inspector). */
export function travellerAdmitted(eco: Economy, at: Pt | null): Transaction | null {
  return transact(eco, PRICES.admission, 'admission', { at });
}

/** A car cleared the road checkpoint and is let through. `at`: where the "+$4" should appear (the car). */
export function carAdmitted(eco: Economy, at: Pt | null): Transaction | null {
  return transact(eco, PRICES.carAdmission, 'admission', { at, note: 'car' });
}

/** A search turned up contraband: reward, "+$15" over the car. */
export function contrabandSeized(eco: Economy, at: Pt | null): Transaction | null {
  return transact(eco, PRICES.seizure, 'seizure', { at });
}

/** A car with hidden contraband got through: penalty, "-$20" over the car. */
export function smugglerThrough(eco: Economy, at: Pt | null): Transaction | null {
  return transact(eco, -PRICES.smuggled, 'smuggling', { at });
}
