/** Who belongs to which side, and who may shoot at whom. Pure data + one rule. */
import type { UnitType } from '../sim/templates';

export type Faction = 'warden' | 'town' | 'union';

/** Unit types not listed belong to the town (civilians). */
export const FACTION_OF: Partial<Record<UnitType, Faction>> = {
  ranger: 'warden',
  guard: 'warden',
  jeep: 'warden',
  soldier: 'union',
};

export const factionOf = (type: UnitType): Faction => FACTION_OF[type] ?? 'town';

/** Which factions each faction treats as enemies (attack orders are only accepted on these). */
export const HOSTILE: Record<Faction, Faction[]> = {
  warden: ['union'],
  union: ['warden'],
  town: [],
};

export const areHostile = (a: UnitType, b: UnitType) => HOSTILE[factionOf(a)].includes(factionOf(b));
