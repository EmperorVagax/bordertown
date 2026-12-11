/** Who belongs to which side, and who may shoot at whom. Pure data + one rule. */
import type { UnitType } from '../sim/templates';
import type { Unit } from '../sim/units';

/** `fugitive`: someone refused at the border who runs for it anyway (they don't fight back). */
export type Faction = 'warden' | 'town' | 'union' | 'fugitive';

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
  warden: ['union', 'fugitive'],
  union: ['warden'],
  town: [],
  fugitive: [],
};

export const areHostile = (a: UnitType, b: UnitType) => HOSTILE[factionOf(a)].includes(factionOf(b));

/** A unit's side right now: its own override (set by behaviours such as fleeing) or its type's. */
export const unitFaction = (u: Unit): Faction => u.faction ?? factionOf(u.type);
export const areHostileUnits = (a: Unit, b: Unit) => HOSTILE[unitFaction(a)].includes(unitFaction(b));
