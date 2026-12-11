/**
 * How a traveller behaves at the checkpoint. Plain data: add an entry to make a new kind.
 *
 *   papers    tweaks to how their papers are generated (e.g. always expired)
 *   onDenied  what they do when refused: walk back north ('goBack'), or make a run for it across
 *             the border ('flee': sprint south; the Warden's people treat them as fair game)
 */
import type { PapersOptions } from './papers';

export interface TravellerBehavior {
  id: string;
  label: string;
  papers?: Partial<PapersOptions>;
  onDenied: 'goBack' | 'flee';
}

export const TRAVELLER_BEHAVIORS = {
  normal: { id: 'normal', label: 'Migrant', onDenied: 'goBack' },
  fleeing: { id: 'fleeing', label: 'Fleeing migrant', papers: { expiredChance: 1 }, onDenied: 'flee' },
} satisfies Record<string, TravellerBehavior>;

export type TravellerBehaviorId = keyof typeof TRAVELLER_BEHAVIORS;

/** Running for it: how fast (x their walking speed). */
export const FLEE = { speedMul: 1.75 };
