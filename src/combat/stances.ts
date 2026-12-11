/**
 * Stances: how an armed unit behaves when the player has not told it to attack anything.
 * Add a stance by adding an entry to `STANCES`; the toolbar builds its buttons from this list.
 *
 *   pickTarget  called now and then while the unit is idle (no orders): return an enemy to engage
 *               on its own, or null.
 *   retaliate   when shot at, it fights back against the shooter (if it is not busy already).
 */
import type { Unit } from '../sim/units';

export interface StanceContext {
  self: Unit;
  units: Unit[];
  range: number;                     // the unit's weapon range
  isEnemy: (u: Unit) => boolean;     // a living enemy it may attack
  clearShot: (u: Unit) => boolean;   // nothing solid in the way
}

export interface StanceDef {
  id: string;
  label: string;
  icon: string;
  hint: string;
  retaliate: boolean;
  pickTarget: (ctx: StanceContext) => Unit | null;
}

/** The nearest enemy within range that it can see (clear line of fire). */
export function nearestVisibleEnemy(ctx: StanceContext): Unit | null {
  let best: Unit | null = null, bd = Infinity;
  for (const u of ctx.units) {
    if (!ctx.isEnemy(u)) continue;
    const d = Math.hypot(u.x - ctx.self.x, u.y - ctx.self.y);
    if (d > ctx.range || d >= bd || !ctx.clearShot(u)) continue;
    best = u; bd = d;
  }
  return best;
}

export const STANCES = {
  defensive: {
    id: 'defensive', label: 'Defensive', icon: '⛨',
    hint: 'Only fires when ordered, or back at someone shooting at them.',
    retaliate: true, pickTarget: () => null,
  },
  aggressive: {
    id: 'aggressive', label: 'Aggressive', icon: '⚔',
    hint: 'Opens fire on any enemy in range and in view.',
    retaliate: true, pickTarget: nearestVisibleEnemy,
  },
} satisfies Record<string, StanceDef>;

export type StanceId = keyof typeof STANCES;
export const STANCE_IDS = Object.keys(STANCES) as StanceId[];
export const DEFAULT_STANCE: StanceId = 'aggressive';
/** Seconds between looks around for an idle unit (keeps the line-of-fire checks cheap). */
export const SCAN_EVERY = 0.25;
